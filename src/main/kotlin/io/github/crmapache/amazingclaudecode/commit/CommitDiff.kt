package io.github.crmapache.amazingclaudecode.commit

import com.intellij.diff.comparison.ComparisonManager
import com.intellij.diff.comparison.ComparisonPolicy
import com.intellij.diff.comparison.DiffTooBigException
import com.intellij.openapi.application.ReadAction
import com.intellij.openapi.diff.impl.patch.IdeaTextPatchBuilder
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.io.FileUtil
import com.intellij.openapi.vcs.FilePath
import com.intellij.openapi.vcs.VcsException
import com.intellij.openapi.vcs.changes.Change
import com.intellij.openapi.vcs.changes.ChangeListChange
import com.intellij.openapi.vcs.changes.ChangeListManager
import com.intellij.openapi.vcs.changes.ContentRevision
import com.intellij.openapi.vcs.changes.CurrentContentRevision
import com.intellij.openapi.vcs.ex.PartialLocalLineStatusTracker
import com.intellij.openapi.vcs.impl.PartialChangesUtil
import io.github.crmapache.amazingclaudecode.commit.UnifiedHunks.Replacement
import java.nio.file.Files
import java.nio.file.Path

/**
 * What the Commit window has ticked, as the diff a message is written from.
 *
 * It asks the platform for what the commit will contain rather than for what changed on disk, and the
 * two differ in exactly the cases a message gets wrong: a file with only some of its changes ticked
 * commits only those lines, and with Git staging on a file commits what is staged. The commit window's
 * own list of included changes already answers both, so this reads that list and not the working tree.
 *
 * Content is read and compared here, so it runs on a background thread - never the one that brought the
 * click in.
 */
internal object CommitDiff {

    /**
     * Past this a version of a file is not compared at all: the comparison costs more than the answer is
     * worth, and a diff that size is cut to a few lines of the budget anyway. The file is still named.
     */
    private const val MAX_COMPARED_CHARS = 2_000_000

    /** An untracked file larger than this is named and not read - it is not text anybody wrote a message for. */
    private const val MAX_UNTRACKED_BYTES = 1_000_000L

    /**
     * [files] is every ticked file, in the order the window lists them, binary ones included as a header
     * alone. [paths] is the same files for whoever needs to know which repositories the commit touches.
     */
    class Collected(val files: List<FileDiff>, val paths: List<FilePath>, val binary: Int) {

        /** Everything ticked is binary, so there is nothing a message could be written from. */
        val onlyBinary: Boolean get() = binary > 0 && binary == files.size

        fun render(budget: Int = DiffText.BUDGET): DiffText.Rendered = DiffText.render(files, budget)
    }

    /**
     * [changes] are the ticked changes of the window and [untracked] its ticked files not yet under
     * version control - which a commit adds, and which are therefore part of what the message is about.
     */
    fun collect(
        project: Project,
        indicator: ProgressIndicator,
        changes: Collection<Change>,
        untracked: Collection<FilePath>,
    ): Collected {
        val files = mutableListOf<FileDiff>()
        val paths = mutableListOf<FilePath>()
        var binary = 0

        for (change in changes) {
            indicator.checkCanceled()
            val path = (change.afterRevision ?: change.beforeRevision)?.file ?: continue
            paths += path

            val diff = describe(project, indicator, change)
            if (diff.binary) binary++
            files += diff.file
        }

        for (path in untracked) {
            indicator.checkCanceled()
            val diff = describeUntracked(project, path) ?: continue
            paths += path
            if (diff.binary) binary++
            files += diff.file
        }

        return Collected(files, paths, binary)
    }

    private class Described(val file: FileDiff, val binary: Boolean = false)

    private fun describe(project: Project, indicator: ProgressIndicator, change: Change): Described {
        val before = change.beforeRevision
        val after = change.afterRevision
        val shown = relative(project, (after ?: before)!!.file)
        val renamedFrom = if (before != null && after != null && before.file.path != after.file.path) {
            relative(project, before.file)
        } else {
            null
        }
        val kind = when {
            before == null -> FileDiff.Kind.ADDED
            after == null -> FileDiff.Kind.DELETED
            renamedFrom != null -> FileDiff.Kind.RENAMED
            else -> FileDiff.Kind.MODIFIED
        }

        fun bare(note: String, binary: Boolean = false) =
            Described(FileDiff(FileDiff.header(kind, shown, renamedFrom, note = note), ""), binary)

        if (isBinary(before) || isBinary(after)) return bare("binary, content not shown", binary = true)

        // A link on disk is committed as the path it points to, and that path is all that is sent.
        val link = (after as? CurrentContentRevision)?.let { linkTarget(it.file) }
        val partial = if (link == null) partial(project, change) else null
        val oldLines: List<String>
        val replacements: List<Replacement>

        if (partial != null) {
            oldLines = partial.first
            replacements = partial.second
        } else {
            // A revision that exists but cannot be read is not an empty file: taken as one, it would turn
            // into a diff that adds or deletes the whole of it.
            val (oldText, newText) = try {
                val old = if (before == null) "" else before.content ?: return bare("content unavailable")
                val new = link ?: if (after == null) "" else after.content ?: return bare("content unavailable")
                old to new
            } catch (e: VcsException) {
                return bare("content unavailable")
            }
            if (oldText.length > MAX_COMPARED_CHARS || newText.length > MAX_COMPARED_CHARS) {
                return bare("too large to compare, content not shown")
            }
            oldLines = UnifiedHunks.lines(oldText)
            replacements = compare(indicator, oldLines, UnifiedHunks.lines(newText))
        }

        val body = UnifiedHunks.write(oldLines, replacements)
        val note = when {
            link != null -> "symbolic link"
            body.isNotEmpty() -> null
            renamedFrom != null -> "text unchanged"
            else -> "no change to the text"
        }
        return Described(
            FileDiff(
                FileDiff.header(
                    kind,
                    shown,
                    renamedFrom,
                    added = replacements.sumOf { it.lines.size },
                    removed = replacements.sumOf { it.removed },
                    note = note,
                ),
                body,
            ),
        )
    }

    /**
     * The old lines and what replaced which of them, for a file with only some of its changes ticked -
     * or null when the whole file is, and the ordinary comparison says everything.
     *
     * The tracker knows which ranges go into the commit, and each range says both where it stood in the
     * committed version and where in the working one. Taking them as they are, rather than building the
     * would-be committed file and comparing it again, is both cheaper and the only way to be certain that
     * what is described is what the commit will contain.
     */
    private fun partial(project: Project, change: Change): Pair<List<String>, List<Replacement>>? {
        val tracker = ReadAction.computeBlocking<PartialLocalLineStatusTracker?, RuntimeException> {
            PartialChangesUtil.getPartialTracker(project, change)
        } ?: return null

        // A tracker that is not ready cannot say which lines are ticked, and the whole file in its place
        // would send the lines the person left out. Better no message than those.
        fun notReady() = IllegalStateException(
            "The ticked lines of ${change.virtualFile?.name ?: "a file"} are not ready yet - try again in a moment.",
        )
        if (!tracker.isOperational()) throw notReady()
        if (!tracker.hasPartialChangesToCommit()) return null

        val list = (change as? ChangeListChange)?.changeListId
            ?: ChangeListManager.getInstance(project).getChangeList(change)?.id
            ?: throw notReady()
        val content = tracker.getPartialCommitContent(listOf(list), true) ?: throw notReady()

        val oldLines = UnifiedHunks.lines(content.vcsContent.toString())
        val newLines = UnifiedHunks.lines(content.currentContent.toString())
        val replacements = content.rangesToCommit.map {
            Replacement(
                from = it.vcsLine1,
                to = it.vcsLine2,
                lines = newLines.subList(it.line1.coerceIn(0, newLines.size), it.line2.coerceIn(0, newLines.size)),
            )
        }
        return oldLines to replacements.sortedBy { it.from }
    }

    /**
     * What turned [oldLines] into [newLines], by the IDE's own line comparison - the one that draws the
     * diff on screen, so the model reads the same changes the person would.
     *
     * A comparison that gives up on a file too large for it is not a reason to lose the file: the whole
     * of it is taken as replaced, and the budget cuts it down like any other.
     */
    private fun compare(indicator: ProgressIndicator, oldLines: List<String>, newLines: List<String>): List<Replacement> {
        val fragments = try {
            ComparisonManager.getInstance().compareLines(
                oldLines.joinToString("\n"),
                newLines.joinToString("\n"),
                ComparisonPolicy.DEFAULT,
                indicator,
            )
        } catch (e: DiffTooBigException) {
            return listOf(Replacement(0, oldLines.size, newLines))
        }

        // A fragment can name the empty line after a final line break, which neither list has.
        return fragments.map {
            Replacement(
                from = it.startLine1.coerceIn(0, oldLines.size),
                to = it.endLine1.coerceIn(0, oldLines.size),
                lines = newLines.subList(it.startLine2.coerceIn(0, newLines.size), it.endLine2.coerceIn(0, newLines.size)),
            )
        }
    }

    private fun describeUntracked(project: Project, path: FilePath): Described? {
        val file = path.virtualFile ?: return null
        // Asked before anything else: a link to a folder is one file to Git, and reading a link reads
        // whatever it points to, inside the repository or not.
        val link = linkTarget(path)
        if (link == null && file.isDirectory) return null

        val shown = relative(project, path)

        fun bare(note: String, binary: Boolean = false) =
            Described(FileDiff(FileDiff.header(FileDiff.Kind.ADDED, shown, note = note), ""), binary)

        if (link == null && file.fileType.isBinary) return bare("binary, content not shown", binary = true)
        if (link == null && file.length > MAX_UNTRACKED_BYTES) return bare("too large, content not shown")

        val lines = UnifiedHunks.lines(link ?: String(file.contentsToByteArray(), file.charset))
        val replacements = listOf(Replacement(0, 0, lines))
        return Described(
            FileDiff(
                FileDiff.header(
                    FileDiff.Kind.ADDED,
                    shown,
                    added = lines.size,
                    note = if (link != null) "untracked, symbolic link" else "untracked",
                ),
                UnifiedHunks.write(emptyList(), replacements),
            ),
        )
    }

    /**
     * Where [path] points when it is a symbolic link on disk, or null when it is not one. Git commits a link
     * as this text and never as what it points to - which may well be a file outside the repository.
     */
    private fun linkTarget(path: FilePath): String? = runCatching {
        val file = Path.of(path.path)
        if (Files.isSymbolicLink(file)) Files.readSymbolicLink(file).toString().replace('\\', '/') else null
    }.getOrNull()

    private fun isBinary(revision: ContentRevision?): Boolean =
        revision != null && IdeaTextPatchBuilder.isBinaryRevision(revision)

    /** From the project's root, with forward slashes; the full path for a file outside it. */
    private fun relative(project: Project, path: FilePath): String {
        val base = project.basePath ?: return path.path
        val relative = FileUtil.getRelativePath(base, path.path, '/')
        return if (relative == null || relative.startsWith("..")) path.path else relative
    }
}
