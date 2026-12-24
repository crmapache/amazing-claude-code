package io.github.crmapache.amazingclaudecode.claude

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * What a one-off `claude -p` run answered (AiSearch, ScenarioAuthor, PromptImprover).
 *
 * The answer arrives as the CLI's own JSON envelope with the model's text inside it, and the text is
 * asked to be JSON but read as a person would read it. The reads live here once, so the runs read the
 * envelope the same way and the next one-off run reuses them instead of copying them a third time - the
 * same reason [addIfSupported] lives next to [ClaudeExecutable.supportsFlag].
 */
internal object OneOffAnswer {

    /**
     * The envelope the CLI wraps its outcome in, when there is one.
     *
     * Whole first, then line by line. `--output-format json` answers with one object (measured on 2.1.261,
     * a single line, but nothing promises it stays one). A streamed run answers with a stack of lines -
     * every step the model took - with the outcome last, so it is taken from the end: everything before it
     * is the working, and only this line says how it ended. A CLI that does not know the flag answers with
     * the model's text alone, and then there is no envelope at all.
     */
    fun envelope(output: String): JsonObject? {
        val whole = runCatching { Json.parseToJsonElement(output.trim()).jsonObject }.getOrNull()
        if (whole?.get("type")?.jsonPrimitive?.contentOrNull == "result") return whole

        return output.lineSequence()
            .filter { it.startsWith("{") }
            .mapNotNull { runCatching { Json.parseToJsonElement(it).jsonObject }.getOrNull() }
            .lastOrNull { it["type"]?.jsonPrimitive?.contentOrNull == "result" }
    }

    /** The error the CLI put into its envelope, when it did - for the strip by the field. */
    fun errorIn(output: String): String? {
        val envelope = envelope(output) ?: return null
        if (envelope["is_error"]?.jsonPrimitive?.booleanOrNull != true) return null
        return (envelope["result"] as? JsonPrimitive)?.contentOrNull
    }

    /** The first JSON object inside a text - whatever the model wrapped it in. */
    fun objectIn(text: String): JsonObject? {
        val start = text.indexOf('{')
        val end = text.lastIndexOf('}')
        if (start < 0 || end <= start) return null
        return runCatching { Json.parseToJsonElement(text.substring(start, end + 1)).jsonObject }.getOrNull()
    }

    /**
     * A failed run as one line for the strip it is read in (the prompt rewrite, the model search). The CLI
     * can be verbose when it is unhappy - a stack of a rate limit, a whole usage page - and none of that
     * fits there: the first line that says anything, cut to [limit] with an ellipsis, and [fallback] when
     * no line does.
     */
    fun shortError(message: String, fallback: String, limit: Int): String {
        val line = message.lineSequence().map { it.trim() }.firstOrNull { it.isNotEmpty() } ?: fallback
        return if (line.length > limit) "${line.take(limit)}…" else line
    }
}
