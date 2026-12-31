package io.github.crmapache.amazingclaudecode.editor

import java.io.File
import kotlin.system.measureTimeMillis
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Which of the files called by a name are the one the agent wrote - the part of opening a path that can
 * be asked without an IDE.
 *
 * The trap is the one every "ends with" has: a folder whose name merely ends the same way. `src/Button.js`
 * must not find `xsrc/Button.js`, and the pieces of a path have to be compared whole rather than as a
 * string.
 */
class OpenInEditorTest {

    private val files = listOf(
        "/app/lib/Button.js",
        "/app/src/components/Button.js",
        "/app/src/legacy/Button.js",
        "/app/xsrc/Button.js",
        "/app/src/components/Button.test.js",
    )

    @Test
    fun `a bare name finds the file in whatever folder it is in`() {
        assertEquals(
            listOf("/app/lib/Button.js", "/app/xsrc/Button.js", "/app/src/components/Button.js", "/app/src/legacy/Button.js"),
            OpenInEditor.rank("Button.js", files),
        )
    }

    @Test
    fun `the folders written in front narrow it down`() {
        assertEquals(
            listOf("/app/src/components/Button.js"),
            OpenInEditor.rank("components/Button.js", files),
        )
    }

    @Test
    fun `a folder that merely ends the same way does not count`() {
        assertEquals(
            listOf("/app/src/Button.js", "/app/legacy/src/Button.js"),
            OpenInEditor.rank("src/Button.js", listOf("/app/src/Button.js", "/app/legacy/src/Button.js", "/app/xsrc/Button.js")),
        )
    }

    @Test
    fun `with nothing under the folders written, every file of that name is offered instead`() {
        assertEquals(
            listOf("/app/lib/Button.js", "/app/xsrc/Button.js", "/app/src/components/Button.js", "/app/src/legacy/Button.js"),
            OpenInEditor.rank("moved/Button.js", files),
        )
    }

    @Test
    fun `the shallowest file comes first, then the alphabet`() {
        assertEquals(
            listOf("/app/Button.js", "/app/a/Button.js", "/app/b/Button.js", "/app/a/deep/Button.js"),
            OpenInEditor.rank("Button.js", listOf("/app/b/Button.js", "/app/a/deep/Button.js", "/app/Button.js", "/app/a/Button.js")),
        )
    }

    @Test
    fun `either separator is a separator, and a dot means here`() {
        assertEquals(
            listOf("/app/src/components/Button.js"),
            OpenInEditor.rank("./src\\components/Button.js", files),
        )
    }

    @Test
    fun `case follows the file system`() {
        assertEquals(emptyList(), OpenInEditor.rank("button.js", files, caseSensitive = true))
        assertEquals(
            listOf("/app/lib/Button.js", "/app/xsrc/Button.js", "/app/src/components/Button.js", "/app/src/legacy/Button.js"),
            OpenInEditor.rank("button.js", files, caseSensitive = false),
        )
    }

    @Test
    fun `a tail cannot climb`() {
        assertEquals(emptyList(), OpenInEditor.rank("../Button.js", files))
    }

    @Test
    fun `nothing written is nothing found`() {
        assertEquals(emptyList(), OpenInEditor.rank("", files))
        assertEquals(emptyList(), OpenInEditor.rank("/", files))
    }

    /**
     * The other half that can be asked without an IDE: `~/.claude/settings.json` is the path the agent
     * names most often outside any project, and until it was expanded it resolved from the project's root,
     * found nothing, and went looking for `settings.json` among the project's own files.
     */
    @Test
    fun `a tilde becomes the home directory`() {
        assertEquals("/home/ivan/.claude/settings.json", OpenInEditor.expandHome("~/.claude/settings.json", "/home/ivan"))
        assertEquals("/home/ivan", OpenInEditor.expandHome("~", "/home/ivan"))
        assertEquals("C:\\Users\\Ivan\\.claude", OpenInEditor.expandHome("~\\.claude", "C:\\Users\\Ivan"))
    }

    /** A home written with a separator at the end must not leave two of them in the middle. */
    @Test
    fun `the separators do not double up`() {
        assertEquals("/home/ivan/.claude", OpenInEditor.expandHome("~/.claude", "/home/ivan/"))
    }

    /**
     * Everything else is left exactly as written - including another person's home, which is not this
     * one's and is not somewhere to guess at.
     */
    @Test
    fun `only this home is expanded`() {
        assertEquals("~ivan/.claude", OpenInEditor.expandHome("~ivan/.claude", "/home/ivan"))
        assertEquals("~stuff", OpenInEditor.expandHome("~stuff", "/home/ivan"))
        assertEquals("src/App.tsx", OpenInEditor.expandHome("src/App.tsx", "/home/ivan"))
    }

    /**
     * No home to expand to is the answer for a project on a WSL share: the `~` there is the
     * distribution's, and this machine's home may well have a `.claude` of its own in it (see ClaudeHome).
     */
    @Test
    fun `without a home nothing is expanded`() {
        assertEquals("~/.claude", OpenInEditor.expandHome("~/.claude", null))
        assertEquals("~/.claude", OpenInEditor.expandHome("~/.claude", "  "))
    }

    private fun headingAt(section: String, vararg lines: String): Int = OpenInEditor.headingLine(lines.joinToString("\n"), section)

    @Test
    fun `a section is the heading its name was made of`() {
        val plan = arrayOf("# The plan", "", "- [Steps](#first-steps)", "", "## First steps", "text", "### 1.2 Paths & `paths.ts` ##")

        assertEquals(4, headingAt("first-steps", *plan))
        assertEquals(4, headingAt("First Steps", *plan))
        assertEquals(6, headingAt("12-paths--pathsts", *plan))
        assertEquals(6, headingAt("12-paths-paths.ts", *plan))
        assertEquals(0, headingAt("nowhere", *plan))
        assertEquals(0, headingAt("", *plan))
    }

    @Test
    fun `a section is found in any language`() {
        val log = arrayOf("# Bitácora", "## 14. Integración y diagnóstico", "## Первые шаги", "## ハク", "## バグ")

        assertEquals(1, headingAt("14-integración-y-diagnóstico", *log))
        assertEquals(2, headingAt("первые-шаги", *log))
        assertEquals(4, headingAt("バグ", *log))
    }

    @Test
    fun `headings of one name are counted, past a name already taken`() {
        val log = arrayOf("# Log", "## Fixed", "## Step 1", "## Fixed", "## Step", "## Step", "## Step 11")

        assertEquals(1, headingAt("fixed", *log))
        assertEquals(3, headingAt("fixed-1", *log))
        assertEquals(0, headingAt("fixed-2", *log))
        assertEquals(2, headingAt("step-1", *log))
        assertEquals(5, headingAt("step-2", *log))
        assertEquals(6, headingAt("step-11", *log))
    }

    /** Another section, opened with confidence, is worse than the top of the right file. */
    @Test
    fun `headings that differ by a picture or an underscore are two`() {
        val log = arrayOf("# Log", "## \uD83D\uDD27 Fixed", "## Fixed", "## \uD83D\uDE80 Added \u2014 later", "## foobar", "## foo_bar")

        assertEquals(1, headingAt("-fixed", *log))
        assertEquals(2, headingAt("fixed", *log))
        assertEquals(0, headingAt("fixed-1", *log))
        assertEquals(3, headingAt("added-later", *log))
        assertEquals(5, headingAt("foo_bar", *log))
        assertEquals(0, headingAt("foob_ar", *log))
    }

    @Test
    fun `a comment inside a block of code is no heading`() {
        val page = arrayOf("# Page", "````sh", "# Install", "```", "# Install", "````", "~~~", "# Install", "~~~", "``` one ``` line", "## Install")

        assertEquals(10, headingAt("install", *page))
        assertEquals(0, headingAt("install", "# Page", "```", "# Install"))
    }

    /** Four spaces make a line code by themselves: a fence there neither opens a block nor closes one. */
    @Test
    fun `a fence behind four spaces is no fence`() {
        assertEquals(5, headingAt("install", "# Page", "```", "    ```", "# Install", "```", "## Install"))
        assertEquals(3, headingAt("install", "# Page", "    ```sh", "    # Install", "## Install"))
    }

    /** The file is anybody's: two hundred thousand brackets in a line once took two minutes. */
    @Test
    fun `a line made to be slow is not`() {
        val lines = listOf("[", "[a](", "`", "\u0301").map { "# a" + it.repeat(200_000) }.toTypedArray()
        val spent = measureTimeMillis { assertEquals(4, headingAt("install", *lines, "## Install")) }

        assertTrue(spent < 2_000, "took $spent ms")
    }

    @Test
    fun `a heading that is a link goes by its words, whatever the line breaks are`() {
        assertEquals(1, OpenInEditor.headingLine("# Changes\r\n## [1.2.0](https://example.com/v1.2.0) - today\r\n", "120---today"))
    }

    /*
     * Where a written path points before the project is asked by name - one answer for the click and for the
     * preview of the same chip (see ImagePreviews), which used to look for the file each its own way.
     */
    @Test
    fun `a relative path is the project's, even when the project lives on a share`() {
        val wsl = "//wsl\$/Ubuntu/home/me/app"

        assertEquals(OpenInEditor.Written(File(wsl, "shots/a.png"), byName = true), OpenInEditor.written("shots/a.png", wsl, null))
        assertEquals(OpenInEditor.Written(File("/p", "a.png"), byName = true), OpenInEditor.written(" a.png ", "/p", "/Users/me"))
    }

    @Test
    fun `a path from the home is the home's and is never looked up by name`() {
        // As written, and with a drive on Windows, where a path without one is not absolute.
        val home = File("/Users/me").absolutePath
        val elsewhere = File("/abs/a.png").absolutePath

        assertEquals(
            OpenInEditor.Written(File(home, "Desktop/a.png"), byName = false),
            OpenInEditor.written("~/Desktop/a.png", "/p", home),
        )
        assertEquals(OpenInEditor.Written(File(elsewhere), byName = false), OpenInEditor.written(elsewhere, "/p", home))
    }

    @Test
    fun `a network path written in the chip is refused, and so is nothing at all`() {
        assertNull(OpenInEditor.written("//host/share/a.png", "/p", "/Users/me"))
        assertNull(OpenInEditor.written("\\\\host\\share\\a.png", "/p", "/Users/me"))
        // Java on Windows reads the separators mixed as the very same address.
        assertNull(OpenInEditor.written("/\\host\\share\\a.png", "/p", "/Users/me"))
        assertNull(OpenInEditor.written("\\/host/share/a.png", "/p", "/Users/me"))
        assertNull(OpenInEditor.written("a\u0000.png", "/p", "/Users/me"))
        assertNull(OpenInEditor.written("   ", "/p", "/Users/me"))
    }

    private fun shownOutside(path: String, mac: Boolean): List<String> {
        val done = mutableListOf<String>()
        OpenInEditor.showOutside(File(path), mac, pickOut = { done += "picked out ${it.name}" }, enter = { done += "opened ${it.name}" })
        return done
    }

    /** A program on a Mac is a folder, and opening that folder starts it. */
    @Test
    fun `a folder outside the project is never opened on a Mac, only picked out`() {
        assertEquals(listOf("picked out Some.app"), shownOutside("/tmp/Some.app", mac = true))
        assertEquals(listOf("picked out logs"), shownOutside("/tmp/logs", mac = true))
    }

    @Test
    fun `a folder outside the project opens where a folder is only a folder`() {
        assertEquals(listOf("opened logs"), shownOutside("/tmp/logs", mac = false))
    }
}
