package io.github.crmapache.amazingclaudecode.claude

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

class JsonFieldsTest {

    private fun parse(text: String): JsonObject = Json.parseToJsonElement(text).jsonObject

    /** The shapes a field of the CLI's answers has been seen in, one per name. */
    private val answer = parse(
        """
        {
          "word": "assistant",
          "empty": "",
          "escaped": "line one\nline \"two\" ✓",
          "nothing": null,
          "count": 5,
          "ratio": 1.50,
          "yes": true,
          "object": {"type": "text"},
          "list": [1, 2]
        }
        """.trimIndent(),
    )

    @Test
    fun `a field written as a word is read as that word`() {
        assertEquals("assistant", answer.text("word"))
        assertEquals("", answer.text("empty"))
        assertEquals("line one\nline \"two\" ✓", answer.text("escaped"))
    }

    /** Callers compare and show what was said, so a number or a yes is kept exactly as it was written. */
    @Test
    fun `a number or a boolean is read as it was written`() {
        assertEquals("5", answer.text("count"))
        assertEquals("1.50", answer.text("ratio"))
        assertEquals("true", answer.text("yes"))
    }

    /** None of these may throw: the read runs on the thread that parses the rest of the CLI's output. */
    @Test
    fun `a missing, null or nested field is read as empty text`() {
        assertEquals("", answer.text("absent"))
        assertEquals("", answer.text("nothing"))
        assertEquals("", answer.text("object"))
        assertEquals("", answer.text("list"))
    }

    @Test
    fun `a child is an object or nothing`() {
        assertEquals(parse("""{"type": "text"}"""), answer.child("object"))
        assertNull(answer.child("absent"))
        assertNull(answer.child("nothing"))
        assertNull(answer.child("word"))
        assertNull(answer.child("list"))
    }

    @Test
    fun `items are a list or nothing`() {
        assertEquals(2, answer.items("list")?.size)
        assertNull(answer.items("absent"))
        assertNull(answer.items("nothing"))
        assertNull(answer.items("count"))
        assertNull(answer.items("object"))
    }
}
