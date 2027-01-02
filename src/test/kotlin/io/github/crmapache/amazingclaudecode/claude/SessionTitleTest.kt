package io.github.crmapache.amazingclaudecode.claude

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * A tab's name is asked for by the first message of a conversation (see ClaudeSession.requestTitle),
 * and the question is asked once. So it matters which message is allowed to be that one: named after
 * "/compact", a conversation carries the name of what was done to it rather than of what it is about.
 */
class SessionTitleTest {

    // A phone sends the CLI's own /rename, and the tab has to learn what it was renamed to.
    @Test
    fun `the CLI's rename is told apart, with a name or without`() {
        assertTrue(SessionTitle.isRename("/rename"))
        assertTrue(SessionTitle.isRename("  /rename Parser fixes\nand more "))
        assertFalse(SessionTitle.isRename("/renamed"))
        assertFalse(SessionTitle.isRename("please /rename it"))
    }

    // What was done TO the conversation names nothing - and a model's name asked for by it would race
    // the name the command is giving.
    @Test
    fun `a rename names nothing by itself`() {
        assertNull(SessionTitle.describe("/rename Parser fixes"))
    }

    @Test
    fun `a name typed into a tab is one trimmed line`() {
        assertEquals("Parser - edge cases", SessionTitle.own("  Parser\n-\tedge   cases \u0000"))
    }

    @Test
    fun `a name of nothing leaves the tab as it was`() {
        assertNull(SessionTitle.own(""))
        assertNull(SessionTitle.own(" \n\t "))
    }

    // Counted in characters a person sees: a cut in the middle of an emoji would leave half of one.
    @Test
    fun `a name too long is cut, and never inside a character`() {
        val long = "😀".repeat(SessionTitle.OWN_MAX_LENGTH + 5)

        val own = SessionTitle.own(long)!!

        assertEquals(SessionTitle.OWN_MAX_LENGTH, own.codePointCount(0, own.length))
        assertEquals("😀".repeat(SessionTitle.OWN_MAX_LENGTH), own)
    }

    @Test
    fun `a message is what the name is asked for`() {
        assertEquals("Fix the parser on empty input", SessionTitle.describe("Fix the parser on empty input"))
    }

    @Test
    fun `the message is trimmed first`() {
        assertEquals("Fix the parser", SessionTitle.describe("  Fix the parser\n\n"))
    }

    @Test
    fun `too short to name anything by`() {
        assertNull(SessionTitle.describe("да"))
        assertNull(SessionTitle.describe("  ok  "))
    }

    // The panel's "carry on" is often the first message of the process it raises - and a tab still waiting
    // for its name would be named after the switch or the limit rather than after its work.
    @Test
    fun `the panel's own carry-on names nothing`() {
        for (reason in CarryOns.Reason.entries) {
            assertNull(SessionTitle.describe(CarryOnWords.forAgent(reason, CarryOnWords.afterAccountSwitch("en"))))
        }
    }

    // "/compact" says what was done to the conversation, not what it is about - and the question may
    // only be asked once, so it goes to the next message instead. With arguments too: "/compact keep the
    // API decisions" is still housekeeping, however much it says.
    @Test
    fun `a housekeeping command names nothing`() {
        assertNull(SessionTitle.describe("/compact"))
        assertNull(SessionTitle.describe("  /clear  "))
        assertNull(SessionTitle.describe("/compact keep the API decisions"))
    }

    // A skill or a command is what the person came to do - and a tab opened on one used to stay "new
    // session" for the whole run, because it carries no arguments to be recognised by.
    @Test
    fun `a command of its own names the conversation`() {
        assertEquals("the /code-review command", SessionTitle.describe("/code-review"))
        assertEquals("the /cp command", SessionTitle.describe("  /cp  "))
    }

    // A plugin's own command is that plugin's work, whatever the CLI calls its own command of the same
    // name.
    @Test
    fun `a plugin command is not the CLI command it shares a name with`() {
        assertEquals("the /acme:status command", SessionTitle.describe("/acme:status"))
    }

    // A command with arguments does say what is going on, and waiting for a further message would leave
    // the tab a stand-in for the whole conversation - or name it after that message instead.
    @Test
    fun `a command with arguments does name something`() {
        assertEquals("the /fix command: REVIEW-v1.md", SessionTitle.describe("/fix REVIEW-v1.md"))
        assertEquals(
            "the /plan command: Fix the parser\r\n\r\nand its tests",
            SessionTitle.describe("/plan\r\nFix the parser\r\n\r\nand its tests\r\n"),
        )
    }

    // The CLI gives no name to a description that begins with a slash, and says nothing about it - see
    // SessionTitle.describe. A path at the start of a message reads as a command here, and is no exception.
    @Test
    fun `no description begins with a slash or outgrows the sample`() {
        val messages = listOf(
            "/code-review",
            "/fix REVIEW-v1.md",
            "/etc/hosts has a stale entry",
            "/" + "x".repeat(5000),
            "/fix " + "x".repeat(5000),
        )

        for (message in messages) {
            val description = SessionTitle.describe(message).orEmpty()

            assertTrue(description.startsWith("the /"), description.take(40))
            assertTrue(description.length <= SessionTitle.SAMPLE_LENGTH, "${description.length}")
        }
    }

    // A pasted log or a specification: what the conversation is about stands in its opening lines, and
    // the rest is tokens paid for nothing.
    @Test
    fun `only the beginning of a long message is sent`() {
        val description = SessionTitle.describe("Review this: " + "x".repeat(5000))

        assertEquals(SessionTitle.SAMPLE_LENGTH, description?.length)
    }
}
