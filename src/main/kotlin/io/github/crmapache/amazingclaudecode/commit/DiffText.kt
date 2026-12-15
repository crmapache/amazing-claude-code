package io.github.crmapache.amazingclaudecode.commit

/**
 * One file of a commit as the model reads it: a line saying what happened to the file, and the hunks
 * that say how.
 *
 * The header stands outside the size budget and the body inside it. A file whose diff had to be cut
 * must still be named, with what happened to it - "a lock file was regenerated" is a fact about the
 * commit even when none of its lines are shown - and a header is a line, not a diff.
 */
internal class FileDiff(val header: String, val body: String) {

    companion object {

        /**
         * The header of a file with text to show. [note] says what the body cannot: that there is none, or
         * why.
         */
        fun header(
            kind: Kind,
            path: String,
            renamedFrom: String? = null,
            added: Int = 0,
            removed: Int = 0,
            note: String? = null,
        ): String = buildString {
            append("### ").append(kind.word).append(' ')
            if (renamedFrom != null) append(renamedFrom).append(" -> ")
            append(path)
            if (added > 0 || removed > 0) append(" (+").append(added).append(" -").append(removed).append(')')
            if (note != null) append(" (").append(note).append(')')
        }
    }

    enum class Kind(val word: String) {
        ADDED("added"),
        DELETED("deleted"),
        MODIFIED("modified"),
        RENAMED("renamed"),
    }
}

/**
 * What the model is given of a commit that is too long to give whole.
 *
 * The budget is characters rather than lines or files, and shared out by what each file needs rather than
 * evenly: see [DiffBudget.allocate]. Nothing here knows a language, an extension or a file name - a
 * generated file and a lock file are told from a hand-written one by being large, which is all the model
 * needs to be told about them.
 */
internal object DiffText {

    /** Across every file of one commit, headers not counted. */
    const val BUDGET = 50_000

    /** [text] is the whole of it, and [cut] is how many of the files had their diff shortened. */
    class Rendered(val text: String, val cut: Int)

    /**
     * Every file, in the order given, each with as much of its diff as the budget leaves it.
     *
     * A commit that fits is handed over whole and byte for byte. One that does not loses lines only from
     * the files that are large - and says so in the place where it happened, so the model does not read
     * the end of a cut diff as the end of the change and write about it as if it were.
     */
    fun render(files: List<FileDiff>, budget: Int = BUDGET): Rendered {
        val shares = DiffBudget.allocate(files.map { it.body.length }, budget)
        var cut = 0

        val text = buildString {
            files.forEachIndexed { index, file ->
                append(file.header).append('\n')
                // Asked of the share, not of the result: the line that says a diff was cut can be longer than
                // a short diff it replaced.
                if (shares[index] < file.body.length) cut++
                append(DiffBudget.cut(file.body, shares[index]))
            }
        }
        return Rendered(text, cut)
    }
}

internal object DiffBudget {

    /**
     * How much of each diff to keep, given how large each is: whoever needs less than an equal share keeps
     * all of it, and what they leave over is shared out among the rest.
     *
     * Smallest first, each taking at most an equal slice of what is still left. A commit of a hundred small
     * edits and one lock file then loses only lines from the lock file, where a flat limit per file would
     * have cut the edits that explain the commit to make room for the one that does not. Integer remainders
     * fall to the larger files, which can afford them.
     *
     * 200, 800, 3000, 6000, 30000 and 80000 characters against 50000 keep 200, 800, 3000, 6000, 20000 and
     * 20000.
     */
    fun allocate(sizes: List<Int>, budget: Int): List<Int> {
        if (sizes.sumOf { it.toLong() } <= budget) return sizes

        val shares = IntArray(sizes.size)
        var left = budget
        var remaining = sizes.size

        for (index in sizes.indices.sortedBy { sizes[it] }) {
            val share = minOf(sizes[index], left / remaining)
            shares[index] = share
            left -= share
            remaining--
        }
        return shares.toList()
    }

    /**
     * [body] shortened to [limit] characters, at the end of a line and with a line saying so. A body that
     * fits comes back as it is.
     *
     * The saying is part of the result and not counted against the limit: it is one line, and a model that
     * is not told a diff ends early reads it as finished.
     */
    fun cut(body: String, limit: Int): String {
        if (body.length <= limit) return body

        val end = if (limit <= 0) 0 else body.lastIndexOf('\n', limit - 1) + 1
        return body.substring(0, end) + "[... cut: the first $end of ${body.length} characters of this diff are shown]\n"
    }
}

/**
 * Unified diff text, written from what replaced what rather than from two whole files.
 *
 * Both sources of a diff come to this one shape: the platform's line comparison of two versions of a file,
 * and a file with only some of its changes ticked for the commit, where the lines to commit are known
 * directly and there is no "after" file to compare against. One writer for both is what keeps a partly
 * committed file from being described by different rules than a whole one.
 */
internal object UnifiedHunks {

    /** Lines of the unchanged text kept on each side of a change, as `git diff` does. */
    private const val CONTEXT = 3

    /** The lines [from] up to [to] of the old text were replaced by [lines]. */
    class Replacement(val from: Int, val to: Int, val lines: List<String>) {
        val removed: Int get() = to - from
    }

    /** The lines of [text], whatever it ends its lines with; the empty one a final line break leaves is no line. */
    fun lines(text: String): List<String> {
        if (text.isEmpty()) return emptyList()
        val lines = text.replace("\r\n", "\n").replace('\r', '\n').split('\n')
        return if (lines.last().isEmpty()) lines.dropLast(1) else lines
    }

    /**
     * The hunks that turn [before] into what [replacements] say, in order and not overlapping. Empty when
     * nothing actually changes.
     *
     * Changes whose context would touch share one hunk, as in git.
     */
    fun write(before: List<String>, replacements: List<Replacement>, context: Int = CONTEXT): String {
        val changes = replacements
            .map { Replacement(it.from.coerceIn(0, before.size), it.to.coerceIn(0, before.size), it.lines) }
            .filter { it.removed > 0 || it.lines.isNotEmpty() }
        if (changes.isEmpty()) return ""

        return buildString {
            var delta = 0
            var index = 0

            while (index < changes.size) {
                var last = index
                while (
                    last + 1 < changes.size &&
                    changes[last + 1].from - context <= minOf(before.size, changes[last].to + context)
                ) last++
                val group = changes.subList(index, last + 1)

                val start = maxOf(0, group.first().from - context)
                val end = minOf(before.size, group.last().to + context)
                val removed = group.sumOf { it.removed }
                val added = group.sumOf { it.lines.size }

                append("@@ -").append(range(start, end - start))
                append(" +").append(range(start + delta, end - start - removed + added))
                append(" @@\n")

                var position = start
                for (change in group) {
                    for (line in before.subList(position, change.from)) append(' ').append(line).append('\n')
                    for (line in before.subList(change.from, change.to)) append('-').append(line).append('\n')
                    for (line in change.lines) append('+').append(line).append('\n')
                    position = change.to
                }
                for (line in before.subList(position, end)) append(' ').append(line).append('\n')

                delta += added - removed
                index = last + 1
            }
        }
    }

    /**
     * `start,count` of a hunk header: lines count from one, an empty side points at the line before it,
     * and a side of one line leaves the count out.
     */
    private fun range(start: Int, count: Int): String = when (count) {
        0 -> "$start,0"
        1 -> "${start + 1}"
        else -> "${start + 1},$count"
    }
}
