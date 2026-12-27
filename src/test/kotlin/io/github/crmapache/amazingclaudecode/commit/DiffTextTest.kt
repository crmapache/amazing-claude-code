package io.github.crmapache.amazingclaudecode.commit

import io.github.crmapache.amazingclaudecode.commit.UnifiedHunks.Replacement
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * What the model is given of a commit: the size budget shared among the files, and the hunks themselves.
 *
 * A diff wrong here is wrong silently - a hunk header off by one line still reads as a diff, and a
 * message is then written about changes that are not quite the ones that were made.
 */
class DiffTextTest {

    private fun file(name: String, size: Int) =
        FileDiff("### modified $name", "+".repeat(size - 1) + "\n")

    // The budget.

    @Test
    fun `a commit that fits is kept whole`() {
        assertEquals(listOf(200, 800, 3_000), DiffBudget.allocate(listOf(200, 800, 3_000), 50_000))
        assertEquals(listOf(10, 20), DiffBudget.allocate(listOf(10, 20), 30))
    }

    @Test
    fun `small diffs keep everything and the large ones share what is left`() {
        val sizes = listOf(200, 800, 3_000, 6_000, 30_000, 80_000)

        assertEquals(listOf(200, 800, 3_000, 6_000, 20_000, 20_000), DiffBudget.allocate(sizes, 50_000))
    }

    @Test
    fun `the answer follows the order given and not the size`() {
        assertEquals(listOf(20_000, 200, 20_000), DiffBudget.allocate(listOf(80_000, 200, 30_000), 40_200))
    }

    @Test
    fun `the shares never add up to more than the budget`() {
        for (budget in listOf(0, 1, 7, 100, 1_001)) {
            val sizes = listOf(3, 50, 50, 400, 999, 2_000)
            val shares = DiffBudget.allocate(sizes, budget)

            assertTrue(shares.sum() <= budget, "$budget: $shares")
            shares.forEachIndexed { index, share -> assertTrue(share in 0..sizes[index]) }
        }
    }

    @Test
    fun `a remainder is not lost to the integer division`() {
        // 10 split three ways: 3, 3, 4 - not 3, 3, 3.
        assertEquals(10, DiffBudget.allocate(listOf(100, 100, 100), 10).sum())
    }

    @Test
    fun `nothing to share is not a problem`() {
        assertEquals(emptyList(), DiffBudget.allocate(emptyList(), 50_000))
        assertEquals(listOf(0, 0), DiffBudget.allocate(listOf(0, 0), 0))
    }

    // Cutting one diff.

    @Test
    fun `a diff that fits is returned as it is`() {
        assertEquals("+a\n+b\n", DiffBudget.cut("+a\n+b\n", 6))
    }

    @Test
    fun `a longer one is cut at the end of a line and says so`() {
        val cut = DiffBudget.cut("+aaa\n+bbb\n+ccc\n", 11)

        assertEquals("+aaa\n+bbb\n[... cut: the first 10 of 15 characters of this diff are shown]\n", cut)
    }

    @Test
    fun `a limit inside the first line keeps none of it`() {
        assertTrue(DiffBudget.cut("+aaaaaaaa\n", 4).startsWith("[... cut: the first 0 of 10"))
        assertTrue(DiffBudget.cut("+aaaaaaaa\n", 0).startsWith("[... cut: the first 0 of 10"))
    }

    // Rendering.

    @Test
    fun `a commit within the budget is rendered byte for byte`() {
        val files = listOf(FileDiff("### added a.txt", "@@ -0,0 +1 @@\n+x\n"), FileDiff("### deleted b.txt", "@@ -1 +0,0 @@\n-y\n"))

        val rendered = DiffText.render(files, 1_000)

        assertEquals("### added a.txt\n@@ -0,0 +1 @@\n+x\n### deleted b.txt\n@@ -1 +0,0 @@\n-y\n", rendered.text)
        assertEquals(0, rendered.cut)
    }

    @Test
    fun `every file is named even when its diff is cut away`() {
        val files = listOf(file("small.kt", 20), file("huge.lock", 10_000), file("other.kt", 30))

        val rendered = DiffText.render(files, 100)

        assertEquals(1, rendered.cut)
        for (name in listOf("small.kt", "huge.lock", "other.kt")) assertTrue("### modified $name\n" in rendered.text, name)
        assertTrue("[... cut:" in rendered.text)
    }

    @Test
    fun `a short diff replaced by the line that says it was cut is still counted as cut`() {
        val rendered = DiffText.render(listOf(FileDiff("### modified a", "+x\n+y\n")), 4)

        assertEquals(1, rendered.cut)
    }

    // Hunks.

    private fun lines(vararg lines: String) = lines.toList()

    @Test
    fun `a changed line comes with its context`() {
        val before = lines("a", "b", "c", "d", "e")

        assertEquals(
            "@@ -1,5 +1,5 @@\n a\n b\n-c\n+C\n d\n e\n",
            UnifiedHunks.write(before, listOf(Replacement(2, 3, lines("C")))),
        )
    }

    @Test
    fun `context is three lines and no more`() {
        val before = (1..20).map { "l$it" }

        val hunk = UnifiedHunks.write(before, listOf(Replacement(9, 10, lines("X"))))

        assertEquals("@@ -7,7 +7,7 @@\n l7\n l8\n l9\n-l10\n+X\n l11\n l12\n l13\n", hunk)
    }

    @Test
    fun `a new file is one hunk of additions`() {
        assertEquals("@@ -0,0 +1,2 @@\n+x\n+y\n", UnifiedHunks.write(emptyList(), listOf(Replacement(0, 0, lines("x", "y")))))
    }

    @Test
    fun `a deleted file is one hunk of removals`() {
        assertEquals("@@ -1,2 +0,0 @@\n-x\n-y\n", UnifiedHunks.write(lines("x", "y"), listOf(Replacement(0, 2, emptyList()))))
    }

    @Test
    fun `a side of one line leaves its count out`() {
        assertEquals("@@ -1 +1 @@\n-a\n+b\n", UnifiedHunks.write(lines("a"), listOf(Replacement(0, 1, lines("b")))))
    }

    @Test
    fun `an insertion in the middle moves nothing before it`() {
        assertEquals(
            "@@ -1,3 +1,4 @@\n a\n+new\n b\n c\n",
            UnifiedHunks.write(lines("a", "b", "c"), listOf(Replacement(1, 1, lines("new")))),
        )
    }

    @Test
    fun `changes far apart are two hunks and the second counts the first's growth`() {
        val before = (1..20).map { "l$it" }

        val hunks = UnifiedHunks.write(
            before,
            listOf(Replacement(2, 3, lines("X", "Y")), Replacement(15, 16, lines("Z"))),
        )

        assertEquals(
            "@@ -1,6 +1,7 @@\n l1\n l2\n-l3\n+X\n+Y\n l4\n l5\n l6\n" +
                "@@ -13,7 +14,7 @@\n l13\n l14\n l15\n-l16\n+Z\n l17\n l18\n l19\n",
            hunks,
        )
    }

    @Test
    fun `changes whose context touches share a hunk`() {
        val before = (1..12).map { "l$it" }

        val hunks = UnifiedHunks.write(before, listOf(Replacement(2, 3, lines("X")), Replacement(8, 9, lines("Y"))))

        assertEquals(
            "@@ -1,12 +1,12 @@\n l1\n l2\n-l3\n+X\n l4\n l5\n l6\n l7\n l8\n-l9\n+Y\n l10\n l11\n l12\n",
            hunks,
        )
    }

    @Test
    fun `nothing that changes nothing is written`() {
        assertEquals("", UnifiedHunks.write(lines("a"), emptyList()))
        assertEquals("", UnifiedHunks.write(lines("a"), listOf(Replacement(0, 0, emptyList()))))
    }

    @Test
    fun `a range running past the text is held to it`() {
        assertEquals("@@ -1 +1 @@\n-a\n+b\n", UnifiedHunks.write(lines("a"), listOf(Replacement(0, 5, lines("b")))))
    }

    // Lines.

    @Test
    fun `lines are told apart whatever ends them`() {
        assertEquals(lines("a", "b", "c"), UnifiedHunks.lines("a\r\nb\rc\n"))
    }

    @Test
    fun `a final line break does not make a last empty line`() {
        assertEquals(lines("a", "b"), UnifiedHunks.lines("a\nb\n"))
        assertEquals(lines("a", "b", ""), UnifiedHunks.lines("a\nb\n\n"))
        assertEquals(emptyList(), UnifiedHunks.lines(""))
    }

    // Headers.

    @Test
    fun `a header says what happened and how much`() {
        assertEquals("### modified src/A.kt (+3 -1)", FileDiff.header(FileDiff.Kind.MODIFIED, "src/A.kt", added = 3, removed = 1))
        assertEquals(
            "### renamed old/A.kt -> new/A.kt (text unchanged)",
            FileDiff.header(FileDiff.Kind.RENAMED, "new/A.kt", renamedFrom = "old/A.kt", note = "text unchanged"),
        )
        assertEquals(
            "### added logo.png (binary, content not shown)",
            FileDiff.header(FileDiff.Kind.ADDED, "logo.png", note = "binary, content not shown"),
        )
    }
}
