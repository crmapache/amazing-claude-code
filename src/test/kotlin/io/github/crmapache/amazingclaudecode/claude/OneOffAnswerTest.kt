package io.github.crmapache.amazingclaudecode.claude

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

class OneOffAnswerTest {

    private fun resultOf(output: String): String? =
        (OneOffAnswer.envelope(output)?.get("result") as? JsonPrimitive)?.contentOrNull

    /** A streamed run: the model's working first, the outcome last, and only the outcome counts. */
    @Test
    fun `a streamed answer is read from its last result line`() {
        val output = """
            {"type":"system","subtype":"init"}
            {"type":"assistant","message":{"content":[{"type":"text","text":"{\"type\":\"result\"}"}]}}
            {"type":"result","is_error":false,"result":"early"}
            not a line of the stream
            {"type":"result","is_error":false,"result":"last"}
        """.trimIndent()

        assertEquals("last", resultOf(output))
    }

    /** `--output-format json` answers with one object, and nothing promises it stays on one line. */
    @Test
    fun `a single envelope is read whole, on one line or several`() {
        assertEquals("one", resultOf("""{"type":"result","is_error":false,"result":"one"}"""))
        assertEquals("several", resultOf("{\n  \"type\": \"result\",\n  \"result\": \"several\"\n}\n"))
    }

    /** A CLI that does not know the flag prints the model's text alone - there is no envelope to find. */
    @Test
    fun `no envelope is no envelope`() {
        assertNull(OneOffAnswer.envelope("Here you go:\n{\"name\":\"R\"}"))
        assertNull(OneOffAnswer.envelope("""{"type":"assistant"}"""))
        assertNull(OneOffAnswer.envelope(""))
    }

    @Test
    fun `the error is the CLI's own words, and only when it says it failed`() {
        assertEquals("Not logged in", OneOffAnswer.errorIn("""{"type":"result","is_error":true,"result":"Not logged in"}"""))
        assertNull(OneOffAnswer.errorIn("""{"type":"result","is_error":false,"result":"fine"}"""))
        assertNull(OneOffAnswer.errorIn("""{"type":"result","result":"no flag at all"}"""))
        assertNull(OneOffAnswer.errorIn("Credit balance is too low"))
    }

    /** The model is asked for JSON and answers like a person: prose around it, fences and all. */
    @Test
    fun `the object is found inside whatever the model wrapped it in`() {
        val text = "Here you go:\n```json\n{\"hits\":[{\"uuid\":\"u\"}]}\n```\nAnything else?"

        assertEquals("""{"hits":[{"uuid":"u"}]}""", OneOffAnswer.objectIn(text).toString())
    }

    @Test
    fun `a text with no whole object in it holds none`() {
        assertNull(OneOffAnswer.objectIn("I could not find anything."))
        assertNull(OneOffAnswer.objectIn("} backwards {"))
        assertNull(OneOffAnswer.objectIn("{\"hits\": [}"))
        assertNull(OneOffAnswer.objectIn("[1, 2]"))
    }

    /** A verbose failure - blank lines, indentation, a whole page after it - reads as its first real line. */
    @Test
    fun `a failure reads as its first line that says anything`() {
        val message = "\n   \n  Rate limit reached for the five-hour window  \n  at the usage page\nmore\n"

        assertEquals("Rate limit reached for the five-hour window", OneOffAnswer.shortError(message, "Failed.", 240))
    }

    @Test
    fun `a failure with no words in it reads as the fallback`() {
        assertEquals("The search failed.", OneOffAnswer.shortError("", "The search failed.", 160))
        assertEquals("The search failed.", OneOffAnswer.shortError(" \n\t\n  ", "The search failed.", 160))
    }

    /** The limit is counted on the trimmed line, and only a line past it is cut and marked as cut. */
    @Test
    fun `a failure past the limit is cut to it with an ellipsis`() {
        val exact = "x".repeat(10)

        assertEquals(exact, OneOffAnswer.shortError("  $exact  ", "Failed.", 10))
        assertEquals("${exact}…", OneOffAnswer.shortError("${exact}y\nsecond line", "Failed.", 10))
    }
}
