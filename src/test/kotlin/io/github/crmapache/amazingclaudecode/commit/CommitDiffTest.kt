package io.github.crmapache.amazingclaudecode.commit

import com.intellij.openapi.progress.EmptyProgressIndicator
import com.intellij.openapi.util.io.FileUtil
import com.intellij.openapi.vcs.FilePath
import com.intellij.openapi.vcs.changes.Change
import com.intellij.openapi.vcs.changes.SimpleContentRevision
import com.intellij.openapi.vfs.LocalFileSystem
import com.intellij.openapi.vfs.newvfs.impl.VfsRootAccess
import com.intellij.testFramework.fixtures.BasePlatformTestCase
import com.intellij.vcsUtil.VcsUtil
import java.io.File

/**
 * What the Commit window's ticked changes become on their way to the model.
 *
 * Not covered here: a file with only some of its lines ticked. That needs the editor's line tracker and a
 * change list behind it, which a light test does not have; it is seen in the sandbox IDE.
 */
class CommitDiffTest : BasePlatformTestCase() {

    private fun path(relative: String): FilePath =
        VcsUtil.getFilePath("${project.basePath}/$relative", false)

    private fun revision(relative: String, text: String) = SimpleContentRevision(text, path(relative), "1")

    private fun collect(vararg changes: Change, untracked: List<FilePath> = emptyList()) =
        CommitDiff.collect(project, EmptyProgressIndicator(), changes.toList(), untracked)

    fun testAModifiedFileIsADiffWithItsContext() {
        val change = Change(revision("src/A.txt", "a\nb\nc\n"), revision("src/A.txt", "a\nB\nc\n"))

        val rendered = collect(change).render()

        assertEquals("### modified src/A.txt (+1 -1)\n@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n", rendered.text)
        assertEquals(0, rendered.cut)
    }

    fun testANewFileIsAllAdditions() {
        val rendered = collect(Change(null, revision("New.txt", "x\ny\n"))).render()

        assertEquals("### added New.txt (+2 -0)\n@@ -0,0 +1,2 @@\n+x\n+y\n", rendered.text)
    }

    fun testADeletedFileIsAllRemovals() {
        val rendered = collect(Change(revision("Old.txt", "x\ny\n"), null)).render()

        assertEquals("### deleted Old.txt (+0 -2)\n@@ -1,2 +0,0 @@\n-x\n-y\n", rendered.text)
    }

    fun testARenameSaysFromWhereAndAdmitsToHavingNothingElseToShow() {
        val rendered = collect(Change(revision("old/A.txt", "same\n"), revision("new/A.txt", "same\n"))).render()

        assertEquals("### renamed old/A.txt -> new/A.txt (text unchanged)\n", rendered.text)
    }

    fun testARenameWithEditsShowsTheEdits() {
        val rendered = collect(Change(revision("old/A.txt", "one\n"), revision("new/A.txt", "two\n"))).render()

        assertEquals("### renamed old/A.txt -> new/A.txt (+1 -1)\n@@ -1 +1 @@\n-one\n+two\n", rendered.text)
    }

    fun testALineBreakStyleAloneIsNotAChange() {
        val rendered = collect(Change(revision("A.txt", "a\r\nb\r\n"), revision("A.txt", "a\nb\n"))).render()

        assertEquals("### modified A.txt (no change to the text)\n", rendered.text)
    }

    fun testABinaryFileIsNamedAndNotRead() {
        val collected = collect(Change(null, revision("logo.png", "not really a picture")))

        assertEquals("### added logo.png (binary, content not shown)\n", collected.render().text)
        assertEquals(1, collected.binary)
        assertTrue(collected.onlyBinary)
    }

    fun testABinaryFileBesideTextIsNotTheWholeCommit() {
        val collected = collect(
            Change(null, revision("logo.png", "")),
            Change(revision("A.txt", "a\n"), revision("A.txt", "b\n")),
        )

        assertEquals(1, collected.binary)
        assertFalse(collected.onlyBinary)
        assertEquals(2, collected.files.size)
    }

    fun testEveryTickedFileIsReportedForWorkingOutTheRepositories() {
        val collected = collect(
            Change(null, revision("a/New.txt", "x\n")),
            Change(revision("b/Old.txt", "y\n"), null),
        )

        assertEquals(listOf("New.txt", "Old.txt"), collected.paths.map { it.name })
    }

    fun testAnUntrackedFileIsAnAddedOne() {
        val folder = FileUtil.createTempDirectory("acc-commit-diff", null)
        try {
            VfsRootAccess.allowRootAccess(testRootDisposable, folder.path)
            val file = File(folder, "Fresh.txt").apply { writeText("one\ntwo\n") }
            LocalFileSystem.getInstance().refreshAndFindFileByIoFile(file)

            val rendered = collect(untracked = listOf(VcsUtil.getFilePath(file.path, false))).render()

            assertTrue(rendered.text, rendered.text.contains("added "))
            assertTrue(rendered.text, rendered.text.contains("Fresh.txt (+2 -0) (untracked)\n@@ -0,0 +1,2 @@\n+one\n+two\n"))
        } finally {
            FileUtil.delete(folder)
        }
    }

    fun testWhatIsNotFoundOnDiskIsLeftOut() {
        val collected = collect(untracked = listOf(path("Nowhere.txt")))

        assertTrue(collected.files.isEmpty())
    }
}
