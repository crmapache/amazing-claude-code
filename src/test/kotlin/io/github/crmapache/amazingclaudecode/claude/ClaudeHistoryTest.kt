package io.github.crmapache.amazingclaudecode.claude

import java.io.File
import kotlin.io.path.createTempDirectory
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ClaudeHistoryTest {

    /**
     * A scenario run's own conversations are left out of the list of past conversations, and left out
     * BEFORE the newest are taken (see ScenarioConversations for why they are in that folder at all).
     *
     * Cut afterwards, a night of runs leaves a page of two rows and the person's own conversations under
     * them stay just as unreachable - the same complaint with a shorter list.
     */
    @Test
    fun `a run's conversations are dropped before the newest are counted`() {
        val folder = createTempDirectory("history").toFile()
        val files = listOf("mine-old", "run-3", "run-2", "run-1", "mine-new").mapIndexed { at, name ->
            File(folder, "$name.jsonl").also { it.writeText("{}"); it.setLastModified(1_000L + at * 1_000L) }
        }

        val kept = ClaudeHistory.newest(files, hidden = setOf("run-1", "run-2", "run-3"), limit = 2)

        assertEquals(listOf("mine-new.jsonl", "mine-old.jsonl"), kept.map { it.name })
    }

    // A person's bare text message with no attachments - Claude Code keeps it in message.content as a
    // string rather than an array of blocks. The live stream hands the panel arrays only, so such a
    // string has to turn into a single text block, or the feed breaks on a .filter call (a real bug:
    // picking such a conversation out of the history killed the whole panel).
    @Test
    fun `a bare text message is wrapped into a text block`() {
        val line = """{"type":"user","message":{"role":"user","content":"hello"}}"""

        val normalized = Json.parseToJsonElement(ClaudeHistory.normalizeContent(line)).jsonObject
        val content = normalized["message"]!!.jsonObject["content"]!!.jsonArray

        assertEquals(1, content.size)
        assertEquals("text", content[0].jsonObject["type"]?.jsonPrimitive?.contentOrNull)
        assertEquals("hello", content[0].jsonObject["text"]?.jsonPrimitive?.contentOrNull)
    }

    // tool_result and similar records are already stored as an array of blocks - no need to touch them.
    @Test
    fun `content that is already an array is left unchanged`() {
        val line = """{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"ok"}]}}"""

        assertEquals(line, ClaudeHistory.normalizeContent(line))
    }

    // The API always hands over assistant answers as an array of blocks - we leave those alone too.
    @Test
    fun `an assistant's message is left unchanged`() {
        val line = """{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"hello"}]}}"""

        assertEquals(line, ClaudeHistory.normalizeContent(line))
    }

    // A line without valid JSON or without message.content is returned as it is - this guards against a
    // damaged history file rather than being a reason to break while reading.
    @Test
    fun `a broken or incomplete line is returned unchanged`() {
        assertEquals("not json", ClaudeHistory.normalizeContent("not json"))

        val withoutContent = """{"type":"user","message":{"role":"user"}}"""
        assertEquals(withoutContent, ClaudeHistory.normalizeContent(withoutContent))
    }

    @Test
    fun `null content is left alone`() {
        val line = """{"type":"user","message":{"role":"user","content":null}}"""

        assertEquals(line, ClaudeHistory.normalizeContent(line))
        assertTrue(ClaudeHistory.normalizeContent(line).contains("\"content\":null"))
    }

    // A slash command's wrapping is written with the tags in two orders: built-in commands put the name
    // first, skills and plugins the caption. The parsing expected only the first, and a conversation
    // started by a skill was listed as a raw tag - exactly what was visible in the panel
    // ("<command-message>task</command-message>").
    @Test
    fun `a conversation started by a skill is named by the command itself`() {
        val lines = sequenceOf(
            """{"type":"user","isMeta":true,"message":{"role":"user","content":"<local-command-caveat>Caveat: …</local-command-caveat>"}}""",
            """{"type":"user","message":{"role":"user","content":"<command-message>task</command-message>\n<command-name>/task</command-name>\n<command-args>fix the history</command-args>"}}""",
            """{"type":"user","isMeta":true,"message":{"role":"user","content":[{"type":"text","text":"Base directory for this skill: /Users/max/.claude/skills/task"}]}}""",
        )

        assertEquals("/task fix the history", ClaudeHistory.scan(lines).title)
    }

    // The CLI's built-in commands write the wrapping in the opposite order - those were parsed before
    // too, and this check keeps both orders together.
    @Test
    fun `a built-in command with the name first is recognised too`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":"<command-name>/compact</command-name>\n            <command-message>compact</command-message>\n            <command-args></command-args>"}}""",
        )

        assertEquals("/compact", ClaudeHistory.scan(lines).title)
    }

    // The title is what the person wrote rather than what the shell dressed their words in: a called
    // skill's body, a background task's notification and an image's caption ended up in the list instead
    // of the message itself.
    @Test
    fun `internal messages give the title up to a real one`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":"<task-notification> <task-id>bmkth5kqm</task-id> </task-notification>"}}""",
            """{"type":"user","isMeta":true,"message":{"role":"user","content":"[Image: original 2048x1536]"}}""",
            """{"type":"user","message":{"role":"user","content":[{"type":"text","text":"Work out what is wrong with the agent timer"}]}}""",
        )

        assertEquals("Work out what is wrong with the agent timer", ClaudeHistory.scan(lines).title)
    }

    // The CLI's own name (the ai-title event in the transcript) is read as a separate field - entryFor
    // prefers it to the heuristic when there is one.
    @Test
    fun `ai-title is read as a separate field of the scan`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":"Tell me what you see in the picture."}}""",
            """{"type":"ai-title","aiTitle":"Describing the image contents","sessionId":"abc"}""",
        )

        val scan = ClaudeHistory.scan(lines)

        assertEquals("Tell me what you see in the picture.", scan.title)
        assertEquals("Describing the image contents", scan.aiTitle)
    }

    // The event repeats through the file - if the topic has changed since, we keep the last value seen
    // rather than the one the CLI picked at the very beginning.
    // The order the CLI's own resume list has: a rename stands above the model's name.
    @Test
    fun `a name the person gave stands above the model's`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":"Describe this image"}}""",
            """{"type":"ai-title","aiTitle":"Describing the image contents","sessionId":"abc"}""",
            """{"type":"custom-title","customTitle":"Картинка \"до\"","sessionId":"abc"}""",
            """{"type":"ai-title","aiTitle":"Describing the image contents","sessionId":"abc"}""",
        )

        val scan = ClaudeHistory.scan(lines)

        assertEquals("Картинка \"до\"", scan.customTitle)
        assertEquals(SessionSnapshot.TITLE_USER, scan.titleSource)
    }

    // The CLI writes an empty name to take a rename back; the model's name counts again from there.
    @Test
    fun `the last name the person gave is the one, and an empty one takes it back`() {
        val renamed = sequenceOf(
            """{"type":"custom-title","customTitle":"First","sessionId":"abc"}""",
            """{"type":"custom-title","customTitle":"Second","sessionId":"abc"}""",
        )
        assertEquals("Second", ClaudeHistory.scan(renamed).customTitle)

        val takenBack = renamed + """{"type":"custom-title","customTitle":"","sessionId":"abc"}"""
        assertNull(ClaudeHistory.scan(takenBack).customTitle)
        assertEquals(SessionSnapshot.TITLE_HEURISTIC, ClaudeHistory.scan(takenBack).titleSource)
    }

    // A conversation nobody is running is named by a line appended to its file - the record the CLI
    // writes itself, and the one the history reads back.
    @Test
    fun `a conversation is renamed by a record the history reads back`() {
        val file = File(createTempDirectory("rename").toFile(), "abc.jsonl")
        file.writeText("""{"type":"user","message":{"role":"user","content":"Describe this image"}}""" + "\n")

        assertTrue(ClaudeHistory.rename(file, "abc", "Моя «картинка» \"q\""))

        val lines = file.readLines()
        assertEquals(2, lines.size)
        assertEquals("Моя «картинка» \"q\"", ClaudeHistory.scan(lines.asSequence()).customTitle)
        assertEquals("abc", Json.parseToJsonElement(lines[1]).jsonObject["sessionId"]?.jsonPrimitive?.contentOrNull)
    }

    // A process killed mid-write leaves a line without its end; glued onto it, the name would take the
    // torn line and itself down together.
    @Test
    fun `a name goes after a torn last line rather than onto it`() {
        val file = File(createTempDirectory("rename").toFile(), "abc.jsonl")
        file.writeText("""{"type":"user","message":{"role":"user","content":"Describe this image"}}""" + "\n" + """{"type":"assist""")

        assertTrue(ClaudeHistory.rename(file, "abc", "Named"))

        assertEquals("Named", ClaudeHistory.scan(file.readLines().asSequence()).customTitle)
    }

    // What a /rename that reached the CLI named the conversation - the last word in the file.
    @Test
    fun `the name the CLI wrote last is read back`() {
        val file = File(createTempDirectory("rename").toFile(), "abc.jsonl")
        file.writeText(
            listOf(
                """{"type":"user","message":{"role":"user","content":"/rename"}}""",
                """{"type":"custom-title","customTitle":"First","sessionId":"abc"}""",
                """{"type":"custom-title","customTitle":"rename-command-name","sessionId":"abc"}""",
            ).joinToString("\n", postfix = "\n"),
        )

        assertEquals("rename-command-name", ClaudeHistory.ownTitleOf(file))

        file.appendText("""{"type":"custom-title","customTitle":"","sessionId":"abc"}""" + "\n")
        assertNull(ClaudeHistory.ownTitleOf(file))
        assertNull(ClaudeHistory.ownTitleOf(File(file.parentFile, "gone.jsonl")))
    }

    // The file is the CLI's: one that is not there is not one to start.
    @Test
    fun `a conversation with no file is not renamed into a new one`() {
        val file = File(createTempDirectory("rename").toFile(), "gone.jsonl")

        assertFalse(ClaudeHistory.rename(file, "gone", "Named"))
        assertFalse(file.exists())
    }

    @Test
    fun `with several ai-titles the last one stays`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":"go ahead"}}""",
            """{"type":"ai-title","aiTitle":"The first topic","sessionId":"abc"}""",
            """{"type":"ai-title","aiTitle":"The topic changed","sessionId":"abc"}""",
        )

        assertEquals("The topic changed", ClaudeHistory.scan(lines).aiTitle)
    }

    // A short first line must not become the whole title - it used to be taken exactly as it was
    // ("Right"), although the substance of the question was a line below.
    @Test
    fun `a short first line is joined with what follows`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":"Right\nlet us make a proper dialog with buttons"}}""",
        )

        assertEquals("Right let us make a proper dialog with buttons", ClaudeHistory.scan(lines).title)
    }

    // The composer inserts `[Image #N]` in the middle of a sentence rather than only on a line of its
    // own ("look [Image #1] here") - the tag has to be cut out rather than leak into the title along
    // with the words.
    @Test
    fun `an inline image tag in the middle of a sentence is cut out`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":[{"type":"text","text":"look [Image #1] here, what is wrong"}]}}""",
        )

        assertEquals("look here, what is wrong", ClaudeHistory.scan(lines).title)
    }

    // The panel puts bash-mode output at the start of the person's next message - it has no place in a
    // conversation's title: the list showed raw tags instead of the question the conversation was
    // started for.
    @Test
    fun `bash-mode output does not get into the title`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":[{"type":"text","text":"<bash-input>git pull</bash-input>\n<bash-stdout>Already up to date.\nfrom origin/main</bash-stdout>\n\nLet us move on to this task"}]}}""",
        )

        assertEquals("Let us move on to this task", ClaudeHistory.scan(lines).title)
    }

    // A message holding nothing but commands does not describe the conversation - the title has to go to
    // the next, real one.
    @Test
    fun `a message of commands alone gives the title up to a person's words`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":"<bash-input>git status</bash-input>\n<bash-stdout>clean</bash-stdout>"}}""",
            """{"type":"user","message":{"role":"user","content":"bring the sandbox up"}}""",
        )

        assertEquals("bring the sandbox up", ClaudeHistory.scan(lines).title)
    }

    // A real message from the person overrides a command even when the command came first: a /clear at
    // the start of a conversation must not become its name.
    @Test
    fun `a person's message outweighs the command it started with`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":"<command-name>/clear</command-name>"}}""",
            """{"type":"user","message":{"role":"user","content":"bring the sandbox up"}}""",
        )

        val scan = ClaudeHistory.scan(lines)

        assertEquals("bring the sandbox up", scan.title)
        assertEquals(2, scan.messages)
    }

    // Sent with a picture, a built-in command keeps its wrapping as a block beside it rather than as a bare
    // string - and it is a command all the same: neither its tags nor the picture's placeholder is a name.
    @Test
    fun `a command sent with a picture is still a command`() {
        val clear = """{"type":"user","message":{"role":"user","content":[{"type":"image","source":{"type":"base64","media_type":"image/png","data":"AA"}},""" +
            """{"type":"text","text":"<command-name>/clear</command-name>\n            <command-message>clear</command-message>\n            <command-args>[Image #1]</command-args>"}]}}"""

        assertEquals("/clear", ClaudeHistory.scan(sequenceOf(clear)).title)
        assertEquals(
            "bring the sandbox up",
            ClaudeHistory.scan(
                sequenceOf(clear, """{"type":"user","message":{"role":"user","content":"bring the sandbox up"}}"""),
            ).title,
        )
    }

    // A person's own command keeps only its wrapping under the message: the pictures go into the record below.
    @Test
    fun `a picture's placeholder stays out of the command a conversation is named by`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":"<command-message>task</command-message>\n<command-name>/task</command-name>\n<command-args>fix the footer [Image #1] here</command-args>"}}""",
        )

        assertEquals("/task fix the footer here", ClaudeHistory.scan(lines).title)
    }

    // A card holds as many messages as the person wrote - not as many entries as the file happens to
    // have. The transcript records every tool result and every command's wrapping as the person's
    // messages: counting by those parted ways with what was on screen tenfold.
    @Test
    fun `only the person's messages are counted`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":[{"type":"text","text":"bring the sandbox up"}]}}""",
            """{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"bringing it up"}]}}""",
            """{"type":"user","message":{"role":"user","content":[{"tool_use_id":"t1","type":"tool_result","content":"done"}]}}""",
            """{"type":"user","isMeta":true,"message":{"role":"user","content":"<local-command-caveat>Caveat: …</local-command-caveat>"}}""",
            """{"type":"user","message":{"role":"user","content":"<local-command-stdout>done</local-command-stdout>"}}""",
            """{"type":"user","message":{"role":"user","content":"<task-notification>\n<task-id>bmkth5kqm</task-id>\n</task-notification>"}}""",
            """{"type":"user","message":{"role":"user","content":[{"type":"text","text":"thanks"}]}}""",
        )

        assertEquals(2, ClaudeHistory.scan(lines).messages)
    }

    // A command is something the person said too, and a conversation made entirely of one has to stay in
    // the list: otherwise it disappears from the history entirely.
    @Test
    fun `a command counts as a message`() {
        val lines = sequenceOf(
            """{"type":"user","isMeta":true,"message":{"role":"user","content":"<local-command-caveat>Caveat: …</local-command-caveat>"}}""",
            """{"type":"user","message":{"role":"user","content":"<command-name>/compact</command-name>"}}""",
        )

        val scan = ClaudeHistory.scan(lines)

        assertEquals(1, scan.messages)
        assertEquals("/compact", scan.title)
    }

    // The conversations folder's name is not ours to invent - it has to match the one Claude Code makes
    // itself, or the panel and the terminal cannot see each other's conversations. The CLI's rule is one
    // for every character: not a letter and not a digit becomes a hyphen.
    @Test
    fun `the conversations folder is named exactly as the CLI names it`() {
        assertEquals(
            "-Users-max-Documents-Projects-amazing-claude-code",
            ClaudeHistory.slugFor("/Users/max/Documents/Projects/amazing-claude-code"),
        )
    }

    // Exactly the cases the history used to drift on: an underscore and a space in a folder's name - and
    // a Windows path, where the colon after the drive letter stayed where it was, because of which not a
    // single conversation was visible in the panel.
    @Test
    fun `an underscore, a space and a Windows path become hyphens too`() {
        assertEquals("-home-ivan-dev-my-project", ClaudeHistory.slugFor("/home/ivan/dev/my_project"))
        assertEquals("-home-ivan-my-app-v2", ClaudeHistory.slugFor("/home/ivan/my app.v2"))
        assertEquals("C--Users-Ivan-dev-proj", ClaudeHistory.slugFor("C:/Users/Ivan/dev/proj"))
        assertEquals("C--Users-Ivan-dev-proj", ClaudeHistory.slugFor("C:\\Users\\Ivan\\dev\\proj"))
    }

    // Only ASCII letters and digits survive, as in the CLI's own `[^a-zA-Z0-9]`: a folder named in Chinese,
    // Russian or with an accent turns into hyphens, one per UTF-16 unit, or the panel looks into a folder
    // the CLI never made and cannot find a single conversation of the project.
    @Test
    fun `letters outside ASCII become hyphens as the CLI makes them`() {
        assertEquals("-srv----", ClaudeHistory.slugFor("/srv/\u9879\u76ee\u4e8c"))
        assertEquals("-srv-------", ClaudeHistory.slugFor("/srv/\u043f\u0440\u043e\u0435\u043a\u0442"))
        assertEquals("-srv-caf-", ClaudeHistory.slugFor("/srv/caf\u00e9"))
        assertEquals("-srv---x", ClaudeHistory.slugFor("/srv/\ud83d\ude80x"))
    }

    // The CLI brings its working directory to the composed form before naming anything: an accent kept on
    // disk apart from its letter is still one character to it, and one hyphen.
    @Test
    fun `a decomposed letter is one hyphen, as the CLI composes the path first`() {
        assertEquals("-srv-caf-", ClaudeHistory.slugFor("/srv/cafe\u0301"))
    }

    // A folder's name has a length limit, and the CLI keeps under it: past two hundred characters the name is
    // cut and a hash of the whole path follows. The hashes are the CLI's own, worked out by its code on the
    // same paths. The second path hashes to the lowest Int, whose absolute value Kotlin keeps negative and
    // JavaScript does not - a folder name with a minus the CLI never makes.
    @Test
    fun `a long path is cut at two hundred characters and followed by the CLI's hash`() {
        val cli = Regex("[^a-zA-Z0-9]")
        val deep = "/home/ivan/" + "very-long-folder-name/".repeat(10)

        val long = deep + "repo"
        assertEquals(long.replace(cli, "-").take(200) + "-i0mn98", ClaudeHistory.slugFor(long))

        val lowest = deep + "repo-anxizmjh"
        assertEquals(Int.MIN_VALUE, lowest.hashCode())
        assertEquals(lowest.replace(cli, "-").take(200) + "-zik0zk", ClaudeHistory.slugFor(lowest))

        val edge = "/" + "a".repeat(199)
        assertEquals("-" + "a".repeat(199), ClaudeHistory.slugFor(edge))
        assertEquals("-" + "a".repeat(199) + "-b6ymvl", ClaudeHistory.slugFor(edge + "a"))
    }

    // An older CLI build hashed a long path differently, and its resume list still looks into those folders -
    // but only into the ones whose transcripts were written in this very directory: projects deep in one tree
    // share the cut name, and only the hash told them apart.
    @Test
    fun `a long path's folders under another hash count when their transcripts were written there`() {
        val config = createTempDirectory("long-path").toFile()
        val deep = "/home/ivan/" + "very-long-folder-name/".repeat(10)
        val path = deep + "repo"
        val home = ClaudeHome(
            configDirectory = config,
            managedSettingsDirectory = File(config, "etc"),
            projectPaths = listOf(path),
            remote = false,
            toHost = { it },
        )
        val cut = ClaudeHistory.slugFor(path).take(200)

        fun folder(name: String, cwd: String): File = File(config, "projects/$name").also {
            it.mkdirs()
            File(it, "a.jsonl").writeText("""{"type":"user","cwd":"$cwd","message":{"role":"user","content":"hi"}}""" + "\n")
        }

        val today = folder(ClaudeHistory.slugFor(path), path)
        val older = folder("$cut-1a2b3c", path)
        folder("$cut-4d5e6f", deep + "other")

        assertEquals(setOf(today, older), ClaudeHistory.directoriesFor(home).toSet())
    }

    // A conversation moved to another directory says so at its end, and that is where it belongs now.
    @Test
    fun `a moved conversation's working directory is where it was moved`() {
        val file = File(createTempDirectory("relocated").toFile(), "a.jsonl")
        file.writeText(
            """{"type":"user","cwd":"/old","message":{"role":"user","content":"hi"}}""" + "\n" +
                """{"type":"relocated","relocatedCwd":"/new"}""" + "\n",
        )

        assertEquals("/new", ClaudeHistory.workingDirectoryOf(file))
        file.writeText("""{"type":"user","cwd":"/old","message":{"role":"user","content":"hi"}}""" + "\n")
        assertEquals("/old", ClaudeHistory.workingDirectoryOf(file))
    }

    // Only what the feed can draw: the transcript also holds summaries, service records and the file
    // snapshots the CLI keeps beside them, and none of those are a message.
    @Test
    fun `the replay keeps messages and replies and nothing else`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":"fix the tests"}}""",
            """{"type":"summary","summary":"a compacted conversation"}""",
            """{"type":"assistant","message":{"content":[{"type":"text","text":"done"}]}}""",
            "not json at all",
        )

        val replayed = ClaudeHistory.replayable(lines).toList()

        assertEquals(2, replayed.size)
        assertTrue(replayed[0].contains("fix the tests"))
        assertTrue(replayed[1].contains("done"))
    }

    // The lines come out in the shape the live stream hands them over, not the shape the disk keeps them
    // in - the feed parses one of the two and breaks on the other (see the bare-text-message test above).
    @Test
    fun `the replay normalizes what it hands over`() {
        val lines = sequenceOf("""{"type":"user","message":{"role":"user","content":"hello"}}""")

        val content = Json.parseToJsonElement(ClaudeHistory.replayable(lines).first())
            .jsonObject["message"]!!.jsonObject["content"]!!.jsonArray

        assertEquals("hello", content[0].jsonObject["text"]!!.jsonPrimitive.contentOrNull)
    }

    // A slash command the CLI carries out itself (`/code-review`, `/cost`) reaches the panel live as an
    // ordinary answer, while the transcript files the same output away as a system entry. Without turning
    // it back, a conversation opened from the history showed the command with nothing after it - the
    // review's findings above all (see ClaudeHistory.commandOutput).
    @Test
    fun `the output of a command the CLI ran itself comes back as an answer`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":"/code-review"}}""",
            """{"type":"system","subtype":"local_command","content":"<local-command-stdout>3 findings</local-command-stdout>"}""",
        )

        val replayed = ClaudeHistory.replayable(lines).toList()

        assertEquals(2, replayed.size)
        val answer = Json.parseToJsonElement(replayed[1]).jsonObject
        assertEquals("assistant", answer["type"]!!.jsonPrimitive.contentOrNull)
        assertEquals(
            "3 findings",
            answer["message"]!!.jsonObject["content"]!!.jsonArray[0].jsonObject["text"]!!.jsonPrimitive.contentOrNull,
        )
    }

    // Older CLIs filed that same output as the person's own message with the output in a tag - and the
    // feed, which cuts such tags out of a message, was left with an empty one.
    @Test
    fun `the same output filed as the person's message comes back as an answer too`() {
        val lines = sequenceOf(
            """{"type":"user","message":{"role":"user","content":"<local-command-stdout>done</local-command-stdout>"}}""",
        )

        val answer = Json.parseToJsonElement(ClaudeHistory.replayable(lines).first()).jsonObject

        assertEquals("assistant", answer["type"]!!.jsonPrimitive.contentOrNull)
    }

    // A command that printed nothing has nothing to show, and an entry that holds more than the output
    // is not merely output - reducing it to the part inside the wrapping would throw the rest away.
    @Test
    fun `only what a command actually printed is turned into an answer`() {
        assertNull(
            ClaudeHistory.commandOutput(
                """{"type":"system","subtype":"local_command","content":"<local-command-stdout></local-command-stdout>"}""",
            ),
        )
        assertNull(
            ClaudeHistory.commandOutput(
                """{"type":"user","message":{"role":"user","content":"and now <local-command-stdout>done</local-command-stdout>"}}""",
            ),
        )
        assertNull(ClaudeHistory.commandOutput("""{"type":"assistant","message":{"content":[]}}"""))
    }

    // With no boundary at all, a page is the file's own tail - the only case where that is the right
    // answer: a conversation whose live journal has never sent anything of it yet (see ClaudeHistory.page).
    @Test
    fun `the page names the model that last answered, and never a placeholder`() {
        val lines = listOf(
            """{"type":"assistant","uuid":"a1","message":{"model":"claude-sonnet-5","content":[{"type":"text","text":"one"}]}}""",
            """{"type":"user","uuid":"u2","message":{"role":"user","content":[{"type":"text","text":"two"}]}}""",
            """{"type":"assistant","uuid":"a3","message":{"model":"claude-opus-5","content":[{"type":"text","text":"three"}]}}""",
            """{"type":"assistant","uuid":"a4","message":{"model":"<synthetic>","content":[{"type":"text","text":"Unknown command"}]}}""",
            // A proxy signing part of its answers with a placeholder (PR #25).
            """{"type":"assistant","uuid":"a5","message":{"model":"custom","content":[{"type":"text","text":"four"}]}}""",
        )

        assertEquals("claude-opus-5", ClaudeHistory.lastModel(lines))
        assertEquals("", ClaudeHistory.lastModel(listOf(lines[1])))
        assertEquals("", ClaudeHistory.lastModel(emptyList()))
    }

    // The signature under an answer never carries the window mark: an answer on "Opus (1M context)" is
    // signed `claude-opus-5`, exactly like one on plain Opus (verified on CLI 2.1.268 with the launch flag
    // `claude-opus-5[1m]`, and across two hundred thousand answers on this machine). The mark lives in a
    // line of the CLI's own - an attachment of type `model` - and nowhere else.
    @Test
    fun `the CLI's own identity line names the model with its window mark`() {
        val identity = """{"parentUuid":"p","isSidechain":false,"attachment":{"type":"model","identity":{"modelId":"claude-opus-5[1m]","marketingName":"Opus 5 (1M context)","knowledgeCutoff":"May 2026"}},"type":"attachment","uuid":"i1","timestamp":"2026-09-08T18:30:55.332Z","version":"2.1.263"}"""

        assertEquals("claude-opus-5[1m]", ClaudeHistory.modelIdentity(identity))
        // The shape decides, not the substrings: an attachment of another kind naming the field is not that.
        assertNull(ClaudeHistory.modelIdentity("""{"type":"attachment","uuid":"i2","attachment":{"type":"edited_text_file","identity":{"modelId":"claude-opus-5[1m]"}}}"""))
        // An answer is an answer, whatever it quotes.
        assertNull(ClaudeHistory.modelIdentity("""{"type":"assistant","uuid":"a1","message":{"model":"claude-opus-5","content":[{"type":"text","text":"the line reads \"type\":\"attachment\" and \"modelId\""}]}}"""))
        // A line cut short does not parse, and a mark it cannot read is no mark.
        assertNull(ClaudeHistory.modelIdentity("""{"type":"attachment","attachment":{"type":"model","identity":{"modelId":"""))
        assertNull(ClaudeHistory.modelIdentity("""{"type":"attachment","attachment":{"type":"model","identity":{"modelId":""}}}"""))
    }

    @Test
    fun `the answer decides which model, the identity line supplies the mark`() {
        assertEquals("claude-opus-5[1m]", ClaudeHistory.modelOf(signature = "claude-opus-5", identity = "claude-opus-5[1m]"))
        // Another model in the identity line is one the conversation has since moved off: the answer is never behind.
        assertEquals("claude-sonnet-5", ClaudeHistory.modelOf(signature = "claude-sonnet-5", identity = "claude-opus-5[1m]"))
        // No answer yet is still a conversation opened on a model.
        assertEquals("claude-opus-5[1m]", ClaudeHistory.modelOf(signature = "", identity = "claude-opus-5[1m]"))
        // Older CLIs write no identity line at all.
        assertEquals("claude-opus-5", ClaudeHistory.modelOf(signature = "claude-opus-5", identity = ""))
        assertEquals("", ClaudeHistory.modelOf(signature = "", identity = ""))
    }

    // The identity line is written once at the start and again on every change, so the last of them may
    // lie thousands of lines above the window - and it is not a message, so the window never holds it. It
    // is read off the whole file on the way to the tail (the case behind the whole thing: a conversation
    // on "Opus (1M context)" reopened at 44% rather than 8%, in a window a fifth the size).
    @Test
    fun `the window mark is read off the whole file, not off the page`() {
        val lines = listOf(identity("i1", "claude-opus-5[1m]")) +
            (1..20).flatMap { listOf(said("u$it"), signed("a$it", "claude-opus-5")) }

        val scanned = ClaudeHistory.tailOf(lines.asSequence(), before = null, pageSize = 2)

        assertTrue(scanned.window.lines.none { it.contains("modelId") })
        assertTrue(scanned.window.moreAbove)
        assertEquals("claude-opus-5[1m]", scanned.identity)
        assertEquals("claude-opus-5[1m]", ClaudeHistory.modelOf(ClaudeHistory.lastModel(scanned.window.lines), scanned.identity))
    }

    // A switch writes a new identity line - the mark alone changing included - and the last one stands.
    @Test
    fun `the last identity line is the one that counts`() {
        val lines = listOf(
            identity("i1", "claude-opus-5[1m]"), said("u1"), signed("a1", "claude-opus-5"),
            identity("i2", "claude-opus-5"), said("u2"), signed("a2", "claude-opus-5"),
        )

        val scanned = ClaudeHistory.tailOf(lines.asSequence(), before = null, pageSize = 10)

        assertEquals("claude-opus-5", scanned.identity)
        assertEquals("claude-opus-5", ClaudeHistory.modelOf(ClaudeHistory.lastModel(scanned.window.lines), scanned.identity))
    }

    @Test
    fun `a page with no boundary is the file's own last page`() {
        val all = (1..5).map { """{"type":"user","uuid":"u$it","message":{"role":"user","content":"m$it"}}""" }

        val page = ClaudeHistory.pageOf(all, before = null, pageSize = 3)

        assertEquals(listOf("u3", "u4", "u5"), page.lines.map { uuidIn(it) })
        assertEquals("u3", page.cursor)
    }

    // The ordinary case: asked for what came before a message already on screen, by its uuid.
    @Test
    fun `a page stops right before the message it was asked for`() {
        val all = (1..5).map { """{"type":"user","uuid":"u$it","message":{"role":"user","content":"m$it"}}""" }

        val page = ClaudeHistory.pageOf(all, before = "u4", pageSize = 2)

        assertEquals(listOf("u2", "u3"), page.lines.map { uuidIn(it) })
        assertEquals("u2", page.cursor)
    }

    // Two consecutive pages must tile the file exactly - no message repeated, none skipped, which is
    // what a phone scrolling up a page at a time relies on.
    @Test
    fun `consecutive pages do not repeat or skip a message`() {
        val all = (1..5).map { """{"type":"user","uuid":"u$it","message":{"role":"user","content":"m$it"}}""" }

        val first = ClaudeHistory.pageOf(all, before = "u4", pageSize = 2)
        val second = ClaudeHistory.pageOf(all, before = first.cursor, pageSize = 2)

        assertEquals(listOf("u2", "u3"), first.lines.map { uuidIn(it) })
        assertEquals(listOf("u1"), second.lines.map { uuidIn(it) })
        assertEquals(null, second.cursor)
    }

    // The file's very beginning has been reached - there is nothing further to ask for, and the caller
    // is told so by a null cursor rather than an empty page indistinguishable from "try again".
    @Test
    fun `reaching the start of the file clears the cursor`() {
        val all = (1..2).map { """{"type":"user","uuid":"u$it","message":{"role":"user","content":"m$it"}}""" }

        val page = ClaudeHistory.pageOf(all, before = "u2", pageSize = 10)

        assertEquals(listOf("u1"), page.lines.map { uuidIn(it) })
        assertEquals(null, page.cursor)
    }

    /**
     * The limit that decides whether a phone sees anything at all. A page travels in one frame capped at
     * 256 KB, and an oversized frame is dropped by the relay with a line in its log and nothing else - so
     * a working day's worth of file reads made "load more" a button that did nothing, every time.
     */
    @Test
    fun `a page stops at the size limit rather than at the message count`() {
        val heavy = (1..10).map {
            """{"type":"user","uuid":"u$it","message":{"role":"user","content":"${"x".repeat(400)}"}}"""
        }

        // Room for three of them exactly, out of ten.
        val budget = heavy.takeLast(3).sumOf { it.length }
        val page = ClaudeHistory.pageOf(heavy, before = null, pageSize = 10, maxChars = budget)

        // The end of the conversation is what survives a tight budget - it is the part standing right
        // above what is already on screen.
        assertEquals(listOf("u8", "u9", "u10"), page.lines.map { uuidIn(it) })
        // And there is more behind it, said out loud - otherwise the placeholder would disappear as
        // though the conversation began here.
        assertEquals("u8", page.cursor)
    }

    // One message on its own may be over any budget - a file read whole. Returning nothing at all in that
    // case would leave the cursor where it was and the button dead, which is the very thing the budget is
    // there to prevent.
    @Test
    fun `a single outsized message is still handed over`() {
        val lines = listOf(
            """{"type":"user","uuid":"u1","message":{"role":"user","content":"small"}}""",
            """{"type":"user","uuid":"u2","message":{"role":"user","content":"${"x".repeat(5000)}"}}""",
        )

        val page = ClaudeHistory.pageOf(lines, before = null, pageSize = 10, maxChars = 100)

        assertEquals(listOf("u2"), page.lines.map { uuidIn(it) })
        assertEquals("u2", page.cursor)
    }

    // Consecutive pages must still tile exactly when it is the budget rather than the count that ends
    // them: a phone scrolling up relies on the cursor picking up precisely where the page stopped.
    @Test
    fun `pages cut by the size limit tile without a gap`() {
        val heavy = (1..6).map {
            """{"type":"user","uuid":"u$it","message":{"role":"user","content":"${"x".repeat(400)}"}}"""
        }

        val budget = heavy.first().length * 3
        val first = ClaudeHistory.pageOf(heavy, before = null, pageSize = 10, maxChars = budget)
        val second = ClaudeHistory.pageOf(heavy, before = first.cursor, pageSize = 10, maxChars = budget)

        assertEquals(listOf("u4", "u5", "u6"), first.lines.map { uuidIn(it) })
        assertEquals(listOf("u1", "u2", "u3"), second.lines.map { uuidIn(it) })
        assertNull(second.cursor)
    }

    /**
     * A phone's page is weighed in what its frame is weighed in. The text of a Russian conversation is two
     * bytes a character, and a page within its budget in characters came out at twice that on the wire -
     * over the frame, dropped whole, and "load earlier" dead on the conversations with the longest
     * messages.
     */
    @Test
    fun `a page weighed in bytes holds half as much Cyrillic`() {
        val lines = (1..10).map {
            """{"type":"user","uuid":"u$it","message":{"role":"user","content":"${"я".repeat(400)}"}}"""
        }
        val budget = lines.takeLast(4).sumOf { it.length }

        val inChars = ClaudeHistory.pageOf(lines, before = null, pageSize = 10, maxChars = budget)
        val inBytes = ClaudeHistory.pageOf(lines, before = null, pageSize = 10, maxChars = budget, weigh = ClaudeHistory::utf8Bytes)

        assertEquals(4, inChars.lines.size)
        assertEquals(2, inBytes.lines.size)
        assertTrue(inBytes.lines.sumOf { ClaudeHistory.utf8Bytes(it) } <= budget)
    }

    @Test
    fun `bytes are counted the way UTF-8 counts them`() {
        assertEquals(1, ClaudeHistory.utf8Bytes("a"))
        assertEquals(2, ClaudeHistory.utf8Bytes("я"))
        assertEquals(3, ClaudeHistory.utf8Bytes("€"))
        assertEquals(4, ClaudeHistory.utf8Bytes("😀"))
        assertEquals("a я € 😀".toByteArray(Charsets.UTF_8).size, ClaudeHistory.utf8Bytes("a я € 😀"))
    }

    // A boundary that does not exist in this file - a stale uuid from before a resume, say - is treated
    // as "no boundary at all" rather than as an empty page: see the reasoning on ClaudeHistory.page.
    @Test
    fun `an unknown boundary falls back to the file's last page`() {
        val all = (1..3).map { """{"type":"user","uuid":"u$it","message":{"role":"user","content":"m$it"}}""" }

        val page = ClaudeHistory.pageOf(all, before = "does-not-exist", pageSize = 2)

        assertEquals(listOf("u2", "u3"), page.lines.map { uuidIn(it) })
    }

    /**
     * The rebuilt line has to keep the transcript's own name for it. A phone asks for the page above what
     * it already has by naming its topmost line, and an anchor that matches nothing in the file was
     * answered with the end of the conversation - what was on the screen already.
     */
    @Test
    fun `a command's output keeps the name the transcript gave the line`() {
        val lines = sequenceOf(
            """{"type":"system","subtype":"local_command","uuid":"sys-7","content":"<local-command-stdout>3 findings</local-command-stdout>"}""",
        )

        assertEquals("sys-7", uuidIn(ClaudeHistory.replayable(lines).first()))
    }

    /**
     * A page has to begin on a line the next request can name. One that could not be named was handed
     * over as "there is nothing further back": the button disappeared, and everything above it in a long
     * conversation became unreachable. The boundary falls where the budget puts it, so any line could be
     * the one.
     */
    @Test
    fun `a page reaches past a line that has no name of its own`() {
        val all = listOf(
            """{"type":"user","uuid":"u0","message":{"role":"user","content":"m0"}}""",
            """{"type":"user","uuid":"u1","message":{"role":"user","content":"m1"}}""",
            """{"type":"assistant","message":{"content":[{"type":"text","text":"nameless"}]}}""",
            """{"type":"user","uuid":"u3","message":{"role":"user","content":"m3"}}""",
            """{"type":"user","uuid":"u4","message":{"role":"user","content":"m4"}}""",
        )

        val page = ClaudeHistory.pageOf(all, before = "u4", pageSize = 2)

        // The nameless line comes along rather than standing at the head of the page, so the cursor is a
        // real one and there is still a page above this to ask for.
        assertEquals("u1", page.cursor)
        assertEquals(3, page.lines.size)
    }

    @Test
    fun `a page that reaches the beginning still says there is nothing further back`() {
        val all = listOf(
            """{"type":"assistant","message":{"content":[{"type":"text","text":"nameless"}]}}""",
            """{"type":"user","uuid":"u2","message":{"role":"user","content":"m2"}}""",
        )

        assertNull(ClaudeHistory.pageOf(all, before = "u2", pageSize = 5).cursor)
    }

    /**
     * The window a page is cut out of. Read in one pass and never wider than a page, because a tab
     * opening a conversation from the history goes through this: the whole file used to be gathered into
     * a list first, which is tens of megabytes for the sake of the forty messages at its end.
     */
    @Test
    fun `the window is the end of the conversation, and says the rest is above it`() {
        val all = (1..50).map { """{"type":"user","uuid":"u$it","message":{"role":"user","content":"m$it"}}""" }

        val window = ClaudeHistory.windowOf(all.asSequence(), before = null, pageSize = 5)

        assertTrue(window.moreAbove)
        assertEquals("u50", uuidIn(window.lines.last()))
        assertTrue(window.lines.size <= 5 + 8, "the window held ${window.lines.size} lines for a page of 5")
    }

    @Test
    fun `the window stops right before the message it was asked for`() {
        val all = (1..10).map { """{"type":"user","uuid":"u$it","message":{"role":"user","content":"m$it"}}""" }

        val window = ClaudeHistory.windowOf(all.asSequence(), before = "u7", pageSize = 3)

        assertEquals("u6", uuidIn(window.lines.last()))
    }

    /** A short conversation fits whole, and then there is genuinely nothing above it. */
    @Test
    fun `a conversation shorter than a page has nothing above it`() {
        val all = (1..3).map { """{"type":"user","uuid":"u$it","message":{"role":"user","content":"m$it"}}""" }

        val window = ClaudeHistory.windowOf(all.asSequence(), before = null, pageSize = 10)

        assertFalse(window.moreAbove)
        assertEquals(3, window.lines.size)
    }

    /**
     * A window that dropped lines has to begin on one the next request can name. A nameless line at its
     * head would come back as a page with no cursor - "the conversation begins here" - and everything
     * genuinely above it would become unreachable.
     */
    @Test
    fun `a window that dropped lines begins on a line with a name`() {
        // Long enough that the window genuinely has to drop its head, with a nameless line falling exactly
        // where the head ends up.
        val all = (1..15).map { number ->
            if (number == 6) {
                """{"type":"assistant","message":{"content":[{"type":"text","text":"nameless"}]}}"""
            } else {
                """{"type":"user","uuid":"u$number","message":{"role":"user","content":"m$number"}}"""
            }
        }

        val window = ClaudeHistory.windowOf(all.asSequence(), before = null, pageSize = 2)

        assertTrue(window.moreAbove)
        assertEquals("u7", uuidIn(window.lines.first()))
    }

    /**
     * The window is read line by line rather than gathered up first - the same claim as for [replayable]
     * below, and the reason this exists at all.
     */
    @Test
    fun `the window holds a page's worth of lines, not the file's`() {
        var read = 0
        val long = generateSequence(1) { if (it < 20_000) it + 1 else null }.map { number ->
            read += 1
            """{"type":"user","uuid":"u$number","message":{"role":"user","content":"${"x".repeat(200)}"}}"""
        }

        val window = ClaudeHistory.windowOf(long, before = null, pageSize = 10)

        assertEquals(20_000, read, "the file has to be walked to reach its end")
        assertTrue(window.lines.size <= 18, "the window kept ${window.lines.size} lines out of 20000")
    }

    /**
     * The window holds the transcript's lines as they are on disk, and a line on disk is a tool's result
     * whole - half a megabyte each on a day of heavy reads. Counted in lines alone, a window of those was
     * gigabytes, on exactly the conversations the paging exists for. So it is capped by weight too, and
     * gives up its oldest messages first: what has to survive is the end of the conversation.
     */
    @Test
    fun `the window is capped by weight, and the oldest messages go first`() {
        val heavy = "x".repeat(1000)
        val all = (1..20).map { """{"type":"user","uuid":"u$it","message":{"role":"user","content":"$heavy"}}""" }

        val window = ClaudeHistory.windowOf(all.asSequence(), before = null, pageSize = 50, maxChars = 5_000)

        assertTrue(window.moreAbove)
        assertEquals("u20", uuidIn(window.lines.last()))
        assertTrue(window.lines.size in 1..5, "the window held ${window.lines.size} lines under a budget of five")
        assertTrue(window.lines.sumOf { it.length } <= 5_000)
    }

    /**
     * One message can outweigh the whole budget by itself - a run of calls with a build log in each. It
     * gives up its oldest lines rather than itself, and never its last: a window with nothing in it is a
     * page with nothing in it, and the button over the feed dead.
     */
    @Test
    fun `a single message over the weight gives up its oldest lines, never its last`() {
        val heavy = "x".repeat(1000)
        val call = { number: Int ->
            """{"type":"assistant","uuid":"a$number","message":{"content":[{"type":"tool_use","input":"$heavy"}]}}"""
        }
        val all = (1..10).map(call)

        val window = ClaudeHistory.windowOf(all.asSequence(), before = null, pageSize = 50, maxChars = 2_500)

        assertTrue(window.moreAbove)
        assertEquals("a10", uuidIn(window.lines.last()))
        assertTrue(window.lines.size in 1..2, "the window held ${window.lines.size} lines")

        val single = ClaudeHistory.windowOf(all.take(1).asSequence(), before = null, pageSize = 50, maxChars = 10)
        assertEquals(1, single.lines.size)
    }

    /**
     * A page cut out of a window is not the conversation's beginning just because it reached the window's
     * first line: without this the mark over the feed would vanish on the very first page, and the rest of
     * the conversation with it.
     */
    @Test
    fun `a page out of a window keeps a cursor for what lies above the window`() {
        val all = (1..3).map { """{"type":"user","uuid":"u$it","message":{"role":"user","content":"m$it"}}""" }

        val page = ClaudeHistory.pageOf(all, before = null, pageSize = 10, moreAbove = true)

        assertEquals("u1", page.cursor)
    }

    // --- A page is counted in messages, not in lines ------------------------------

    /**
     * The whole point of counting in messages. One step of the agent is two lines on disk, and a burst of
     * them is a single folded row on screen - so a page of two hundred lines used to add one row to the
     * feed and the press looked like it had done nothing.
     */
    @Test
    fun `a burst of calls and their results counts as one message`() {
        val all = listOf(
            said("u1"),
            called("a1"),
            returned("r1"),
            called("a2"),
            returned("r2"),
            answered("t1"),
        )

        val page = ClaudeHistory.pageOf(all, before = null, pageSize = 2)

        // Two messages: the answer, and the whole burst standing above it.
        assertEquals(listOf("a1", "r1", "a2", "r2", "t1"), page.lines.map { uuidIn(it) })
        assertEquals("a1", page.cursor)
    }

    /**
     * The lines the feed drops on the floor - an empty thinking block (the CLI writes plenty, a signature
     * and nothing else), the shell's own mark, a reminder written to itself - draw no row and must not
     * break a burst into pieces either, or a page would be spent on them.
     */
    @Test
    fun `lines that draw nothing join the burst instead of ending it`() {
        val all = listOf(
            said("u1"),
            called("a1"),
            thoughtNothing("k1"),
            meta("m1"),
            reminder("s1"),
            returned("r1"),
            answered("t1"),
        )

        val page = ClaudeHistory.pageOf(all, before = null, pageSize = 2)

        assertEquals(listOf("a1", "k1", "m1", "s1", "r1", "t1"), page.lines.map { uuidIn(it) })
        assertEquals("a1", page.cursor)
    }

    /** A page asked for ten messages holds ten of them, however many lines that comes to. */
    @Test
    fun `a page holds the asked-for number of messages, whatever they weigh in lines`() {
        val all = (1..10).flatMap { number ->
            listOf(said("u$number"), called("a$number"), returned("r$number"))
        }

        val page = ClaudeHistory.pageOf(all, before = null, pageSize = 6, maxChars = 1024 * 1024)

        // Six messages: three of the person's, three bursts between them.
        assertEquals("u8", page.cursor)
        assertEquals(9, page.lines.size, "six messages came to ${page.lines.size} lines")
    }

    /** Counted in messages, consecutive pages must still tile the file exactly - see the same claim above. */
    @Test
    fun `consecutive pages counted in messages do not repeat or skip anything`() {
        val all = (1..6).flatMap { number -> listOf(said("u$number"), called("a$number"), returned("r$number")) }

        val first = ClaudeHistory.pageOf(all, before = null, pageSize = 4, maxChars = 1024 * 1024)
        val second = ClaudeHistory.pageOf(all, before = first.cursor, pageSize = 4, maxChars = 1024 * 1024)
        val third = ClaudeHistory.pageOf(all, before = second.cursor, pageSize = 4, maxChars = 1024 * 1024)

        // Four messages a page - a person's line, then the burst that answered it, twice over.
        assertEquals(6, first.lines.size, "a page of four messages came to ${first.lines.size} lines")
        assertEquals(
            all.map { uuidIn(it) },
            (third.lines + second.lines + first.lines).map { uuidIn(it) },
            "the pages have to tile the file exactly",
        )
        assertNull(third.cursor)
    }

    /** And the window that page is cut out of holds messages too, not lines. */
    @Test
    fun `the window keeps a page's worth of messages, not of lines`() {
        val all = (1..40).flatMap { number -> listOf(said("u$number"), called("a$number"), returned("r$number")) }

        val window = ClaudeHistory.windowOf(all.asSequence(), before = null, pageSize = 4)

        assertTrue(window.moreAbove)
        assertEquals("r40", uuidIn(window.lines.last()))
        // Four messages plus the slack, each of them up to two lines - and nowhere near the 120 lines a
        // window counted in lines would have kept.
        assertTrue(window.lines.size in 12..30, "the window held ${window.lines.size} lines for 4 messages")
    }

    /**
     * One message can be an unbroken run of hundreds of calls, and the window is held in memory whole. The
     * ceiling in lines is what keeps that from becoming tens of megabytes - the very thing reading a
     * transcript by lines exists to avoid.
     */
    @Test
    fun `a single endless burst does not grow the window past its ceiling`() {
        val burst = (1..5_000).map { called("a$it") }

        val window = ClaudeHistory.windowOf(burst.asSequence(), before = null, pageSize = 30, maxLines = 100)

        assertTrue(window.moreAbove)
        assertTrue(window.lines.size <= 100, "the window held ${window.lines.size} lines")
        // Cut down to the ceiling it may be, but it is still the end of the conversation and still usable.
        assertEquals("a5000", uuidIn(window.lines.last()))
        assertNotNull(uuidIn(window.lines.first()))
    }

    /**
     * A page of history is shortened harder than the live journal shortens the same entry. The journal is
     * catching the rare monster; a page is spending a budget in characters, and one file read whole used
     * to be the whole of it - especially on a phone, where the budget is a quarter of the desk's.
     */
    @Test
    fun `a page of history shortens a long result harder than the live journal does`() {
        val result = """{"type":"user","uuid":"r1","message":{"content":[{"type":"tool_result","content":"${"x".repeat(40_000)}"}]}}"""

        val journal = JournalTrim.trim(result)
        val history = ClaudeHistory.shortened(result)

        assertEquals(result, journal, "the journal leaves an entry of this size alone")
        assertTrue(history.length < result.length / 4, "the page kept ${history.length} of ${result.length}")
        assertTrue(history.contains("more characters"), "what was left out has to be said out loud")
    }

    /**
     * The report this came from: "the last message is often truncated when I reopen a chat from history",
     * with "21237 more characters are not kept" under an answer of some thirty thousand. The same answer
     * stood whole in the feed while it was being written - only its page of history cut it.
     */
    @Test
    fun `a long answer comes back from the history whole`() {
        val text = "word ".repeat(6_000)
        val answer = """{"type":"assistant","uuid":"a1","message":{"content":[{"type":"text","text":"$text"}]}}"""
        val asked = """{"type":"user","uuid":"u1","message":{"role":"user","content":"$text"}}"""

        assertEquals(answer, ClaudeHistory.shortened(answer))
        assertEquals(asked, ClaudeHistory.shortened(asked))
    }

    private fun said(uuid: String) =
        """{"type":"user","uuid":"$uuid","message":{"role":"user","content":"what about it?"}}"""

    private fun answered(uuid: String) =
        """{"type":"assistant","uuid":"$uuid","message":{"content":[{"type":"text","text":"here it is"}]}}"""

    private fun signed(uuid: String, model: String) =
        """{"type":"assistant","uuid":"$uuid","message":{"model":"$model","content":[{"type":"text","text":"here it is"}]}}"""

    /** The CLI's own word on the model it runs, the way it is written since 2.1.257 - see ClaudeHistory.modelIdentity. */
    private fun identity(uuid: String, model: String) =
        """{"type":"attachment","uuid":"$uuid","isSidechain":false,"attachment":{"type":"model","identity":{"modelId":"$model","marketingName":"x","knowledgeCutoff":"May 2026"}}}"""

    private fun called(uuid: String) =
        """{"type":"assistant","uuid":"$uuid","message":{"content":[{"type":"tool_use","name":"Read","input":{}}]}}"""

    private fun returned(uuid: String) =
        """{"type":"user","uuid":"$uuid","message":{"content":[{"type":"tool_result","content":"done"}]}}"""

    private fun thoughtNothing(uuid: String) =
        """{"type":"assistant","uuid":"$uuid","message":{"content":[{"type":"thinking","thinking":"","signature":"s"}]}}"""

    private fun meta(uuid: String) =
        """{"type":"user","uuid":"$uuid","isMeta":true,"message":{"role":"user","content":"the shell wrote this"}}"""

    private fun reminder(uuid: String) =
        """{"type":"user","uuid":"$uuid","message":{"role":"user","content":"<system-reminder>never shown</system-reminder>"}}"""

    private fun uuidIn(line: String): String? =
        Json.parseToJsonElement(line).jsonObject["uuid"]?.jsonPrimitive?.contentOrNull

    // The point of the whole thing: a transcript is read as it is handed over rather than gathered up
    // first. A long conversation's file runs to tens of megabytes, and gathering it costs three copies of
    // it in memory for a tab that is merely being opened - so taking one line has to cost one line.
    //
    // Finite on purpose: a sequence with no end would prove the same thing by hanging, and a test that
    // hangs tells whoever broke it far less than one that fails.
    @Test
    fun `the conversation is read as it is handed over, not gathered up first`() {
        var read = 0
        val long = generateSequence(0) { if (it < 100_000) it + 1 else null }.map {
            read += 1
            """{"type":"user","message":{"role":"user","content":"go on"}}"""
        }

        val first = ClaudeHistory.replayable(long).first()

        assertTrue(first.contains("go on"))
        assertTrue(read <= 2, "read $read lines to hand over one")
    }

    // A compaction on disk is a system line with its figures in camel case, and the summary for the model is a
    // message in the person's name. The history hands over the boundary as the live stream announced it - the feed
    // draws its mark from that - and leaves the summary out, as the live feed never showed it.
    @Test
    fun `a compaction comes back as its mark, and its summary for the model does not come back at all`() {
        val lines = sequenceOf(
            """{"parentUuid":null,"logicalParentUuid":"r1","isSidechain":false,"type":"system","subtype":"compact_boundary","content":"Conversation compacted","uuid":"cb","compactMetadata":{"trigger":"manual","preTokens":51204,"durationMs":24598,"postTokens":5778,"preservedSegment":{"headUuid":"r1"}}}""",
            """{"parentUuid":"cb","isSidechain":false,"type":"user","isVisibleInTranscriptOnly":true,"isCompactSummary":true,"message":{"role":"user","content":"This session is being continued from a previous conversation."},"uuid":"sum"}""",
            """{"parentUuid":"sum","isSidechain":false,"type":"user","message":{"role":"user","content":"Next"},"uuid":"u2"}""",
        )

        val replayed = ClaudeHistory.replayable(lines).toList()

        assertEquals(2, replayed.size)
        val boundary = Json.parseToJsonElement(replayed[0]).jsonObject
        assertEquals("compact_boundary", boundary["subtype"]?.jsonPrimitive?.contentOrNull)
        assertEquals("cb", boundary["uuid"]?.jsonPrimitive?.contentOrNull)
        val meta = boundary["compact_metadata"]!!.jsonObject
        assertEquals("manual", meta["trigger"]?.jsonPrimitive?.contentOrNull)
        assertEquals("51204", meta["pre_tokens"]?.jsonPrimitive?.contentOrNull)
        assertEquals("5778", meta["post_tokens"]?.jsonPrimitive?.contentOrNull)
        assertEquals("24598", meta["duration_ms"]?.jsonPrimitive?.contentOrNull)
        assertTrue(replayed[1].contains("Next"))
    }

    // A rewind leaves its dropped turns in the file (see TranscriptRewinds). A pass that met its mark says
    // so, and the page and the count are read again without them - a file without a mark is read once.
    @Test
    fun `a rewound conversation is paged and counted without what the rewind took out`() {
        val lines = listOf(
            """{"parentUuid":null,"isSidechain":false,"type":"user","message":{"role":"user","content":"APPLE"},"uuid":"a1"}""",
            """{"parentUuid":"a1","isSidechain":false,"message":{"role":"assistant","content":[{"type":"text","text":"OK"}]},"type":"assistant","uuid":"r1"}""",
            """{"parentUuid":"r1","isSidechain":false,"type":"user","message":{"role":"user","content":"BANANA"},"uuid":"b1"}""",
            """{"parentUuid":"b1","isSidechain":false,"message":{"role":"assistant","content":[{"type":"text","text":"OK"}]},"type":"assistant","uuid":"r2"}""",
            """{"type":"last-prompt","leafUuid":"r1","explicit":true,"rewound":true,"sessionId":"s"}""",
            """{"parentUuid":"r1","isSidechain":false,"type":"user","message":{"role":"user","content":"CHERRY"},"uuid":"c1"}""",
        )

        val first = ClaudeHistory.tailOf(lines.asSequence(), before = null, pageSize = 60)
        assertTrue(first.rewound)
        assertEquals(3, ClaudeHistory.scan(lines.asSequence()).messages)

        val alive = TranscriptRewinds.alive(lines.asSequence(), TranscriptRewinds.cutLines(lines.asSequence()))
        val page = ClaudeHistory.tailOf(alive, before = null, pageSize = 60).window.lines

        assertTrue(page.none { it.contains("BANANA") })
        assertTrue(page.any { it.contains("APPLE") } && page.any { it.contains("CHERRY") })
        assertEquals(2, ClaudeHistory.tailOf(alive, before = null, pageSize = 60).prompts)
        assertEquals(2, ClaudeHistory.scan(TranscriptRewinds.alive(lines.asSequence(), TranscriptRewinds.cutLines(lines.asSequence()))).messages)
        assertTrue(ClaudeHistory.scan(lines.asSequence()).rewound)
        assertTrue(!ClaudeHistory.tailOf(lines.take(4).asSequence(), before = null, pageSize = 60).rewound)
    }

    // The panel numbers the person's messages without having them all, so the count covers the file rather than
    // the page - and only a pass that read to the end may give one.
    @Test
    fun `the person's messages are counted over the whole file, not over the page`() {
        val lines = (1..20).flatMap { listOf(said("u$it"), called("c$it"), returned("r$it"), answered("a$it")) }

        val end = ClaudeHistory.tailOf(lines.asSequence(), before = null, pageSize = 2)

        assertTrue(end.window.moreAbove)
        assertEquals(20, end.prompts)
        assertNull(ClaudeHistory.tailOf(lines.asSequence(), before = "u10", pageSize = 2).prompts)
    }

    // The timeline stands a dot for every one of them before it is loaded. One with no words to show keeps its place
    // in the list, or the page's own messages would be taken off the end of it one short.
    @Test
    fun `the person's messages are named along with being counted`() {
        val picture = """{"type":"user","uuid":"p","message":{"role":"user","content":[{"type":"image","source":{}}]}}"""
        val lines = listOf(said("u1"), answered("a1"), picture, answered("a2"), said("u2"), answered("a3"))

        val end = ClaudeHistory.tailOf(lines.asSequence(), before = null, pageSize = 2)

        assertEquals(3, end.prompts)
        assertEquals(listOf("u1", null, "u2"), end.named.map { it?.uuid })
        // Looking into them is parsing them, and a page asked for by a boundary has no use for it.
        assertEquals(emptyList(), ClaudeHistory.tailOf(lines.asSequence(), before = "u2", pageSize = 2).named)
    }

    @Test
    fun `an unloaded message is one line of the person's own words`() {
        assertEquals("fix the totals and test", ClaudeHistory.promptExcerpt("fix the totals\n\n  and test"))
        assertEquals("why?", ClaudeHistory.promptExcerpt("> what the agent said\n> and more of it\nwhy?"))
        // Nothing but a quote is the whole of the message, without the marks its lines are quoted by.
        assertEquals("what the agent said and more", ClaudeHistory.promptExcerpt("> what the agent said\n> and more\n"))

        val limit = ClaudeHistory.PROMPT_EXCERPT_CHARS
        assertEquals("a".repeat(limit), ClaudeHistory.promptExcerpt("a".repeat(limit + 1)))
        // The cut falls into the middle of an emoji, which is two chars here.
        assertEquals("a".repeat(limit - 1), ClaudeHistory.promptExcerpt("a".repeat(limit - 1) + "\uD83D\uDE00"))
    }

    // They go to a phone too, inside a relay's frame that is measured in bytes: a Russian letter is two of them.
    @Test
    fun `only the unloaded messages nearest to the page travel when there are too many`() {
        val prompts = (1..1000).map { ClaudeHistory.UnloadedPrompt("u$it", "\u0436".repeat(ClaudeHistory.PROMPT_EXCERPT_CHARS)) }

        val sent = ClaudeHistory.nearest(prompts)

        assertEquals("u1000", sent.last().uuid)
        assertEquals(prompts.takeLast(sent.size), sent)
        assertTrue(sent.sumOf { ClaudeHistory.utf8Bytes(it.uuid) + ClaudeHistory.utf8Bytes(it.text) } <= ClaudeHistory.MAX_UNLOADED_BYTES)
        assertEquals(prompts.take(3), ClaudeHistory.nearest(prompts.take(3)))

        // As many as may go still pass the journal whole: it shortens what is too heavy for it.
        val json = ClaudeSessionHub.replayFinishedJson("s1", ClaudeHistory.Page(emptyList(), cursor = "c", unloadedPrompts = sent))
        assertEquals(json, JournalTrim.trim(json))
    }

    // The end of a replay lies in the journal, which finds a message's own entry by the uuid written in it: under
    // that key the messages above would answer for lines the journal never held (see replayFinishedJson).
    @Test
    fun `the end of a replay names the messages above it without passing for one of them`() {
        val above = listOf(
            ClaudeHistory.UnloadedPrompt("u1", """say "uuid":"u7" twice""", number = 1),
            ClaudeHistory.UnloadedPrompt("u2", "/deploy staging"),
        )
        val page = ClaudeHistory.Page(emptyList(), cursor = "a2", promptsAbove = 3, unloadedPrompts = above)

        val json = ClaudeSessionHub.replayFinishedJson("s1", page)

        assertNull(ClaudeHistory.uuidOf(json))
        assertEquals(json, JournalTrim.trim(json))
        assertTrue(json.contains(""""unloadedPrompts":[["u1","say \"uuid\":\"u7\" twice",1],["u2","/deploy staging"]]"""))
        assertFalse(ClaudeSessionHub.replayFinishedJson("s1", page.copy(unloadedPrompts = emptyList())).contains("unloadedPrompts"))

        // A rewind to one of them: everything in the journal came after it, and all of it goes.
        val journal = SessionJournal()
        journal.append("""{"type":"agent","replay":true,"event":{"type":"assistant","uuid":"a2"}}""", at = 1)
        journal.append(json, at = 2)
        assertEquals(1L, journal.cutFrom(""""uuid":"u1""""))
        assertEquals(0, journal.size())
    }

    // Everything filed under the person's name that the feed draws no message of theirs for - see
    // addReplayedPrompt in feed/build.ts, which has to agree line by line.
    @Test
    fun `only what the person sent counts as their message`() {
        fun prompt(content: String, more: String = "") =
            ClaudeHistory.isPrompt("""{"type":"user","uuid":"u",$more"message":{"role":"user","content":$content}}""")

        assertTrue(prompt(""" "what about it?" """.trim()))
        assertTrue(prompt("""[{"type":"image","source":{}},{"type":"text","text":"look"}]"""))
        assertTrue(prompt(""" "<command-name>/deploy</command-name>" """.trim()))
        assertTrue(prompt(""" "typed in a terminal" """.trim(), more = """"origin":{"kind":"human"},"""))
        // Quoting the marks is not being one.
        assertTrue(prompt(""" "why does it say \"[Request interrupted by user]\"?" """.trim()))
        assertTrue(prompt(""" "what is <panel-carry-on> for?" """.trim()))

        assertFalse(prompt("""[{"type":"text","text":"[Request interrupted by user]"}]"""))
        assertFalse(prompt(""" "<panel-carry-on reason=\"limit\">go on</panel-carry-on>" """.trim()))
        assertFalse(prompt(""" "a report" """.trim(), more = """"origin":{"kind":"task-notification"},"""))
        assertFalse(prompt(""" "This session is being continued" """.trim(), more = """"isCompactSummary":true,"""))
        assertFalse(ClaudeHistory.isPrompt(returned("r")))
        assertFalse(ClaudeHistory.isPrompt(meta("m")))
        assertFalse(ClaudeHistory.isPrompt(reminder("s")))
        assertFalse(ClaudeHistory.isPrompt(answered("a")))
    }

    /** A trash for the tests: takes what it [accepts] and lists it, or throws as a real one does on failure. */
    private class TestTrash(private val accepts: (File) -> Boolean = { true }, private val fails: Boolean = false) :
        ClaudeHistory.Trash {
        val taken = mutableListOf<File>()

        override fun accepts(file: File): Boolean = accepts.invoke(file)

        override fun take(file: File) {
            if (fails) throw java.io.IOException("the trash said no")
            taken += file
        }
    }

    // Deleting from the history moves the transcript and the folder the CLI keeps beside it - subagents,
    // tool output - and nothing else of the project's.
    @Test
    fun `deleting a conversation trashes its transcript and the folder beside it`() {
        val dir = createTempDirectory("acc-trash").toFile()
        val transcript = File(dir, "abc-123.jsonl").apply { writeText("{}\n") }
        val beside = File(dir, "abc-123").apply { mkdirs() }
        val other = File(dir, "other.jsonl").apply { writeText("{}\n") }
        val trash = TestTrash()

        assertTrue(ClaudeHistory.trashIn(listOf(dir), "abc-123", trash))

        assertEquals(listOf(transcript, beside), trash.taken)
        assertTrue(other.isFile)
    }

    // The identifier is the panel's and is part of a path: one that could step out of the folder is refused
    // before anything is looked up. One with no transcript to its name touches nothing and counts as gone -
    // it is not on the disk, which is all the history asks.
    @Test
    fun `an identifier that is not a plain name deletes nothing, and one that names nothing is gone already`() {
        val dir = createTempDirectory("acc-trash").toFile()
        File(dir, "real.jsonl").writeText("{}\n")
        val trash = TestTrash()

        assertFalse(ClaudeHistory.trashIn(listOf(dir), "../real", trash))
        assertFalse(ClaudeHistory.trashIn(listOf(dir), "", trash))
        assertTrue(ClaudeHistory.trashIn(listOf(dir), "missing", trash))
        assertEquals(emptyList(), trash.taken)
    }

    // A trash that would not take the file is never asked to: on Windows that is a deletion for good without a
    // word (a WSL project's conversations, read over a network path). One that fails leaves it where it was.
    @Test
    fun `a trash that would not take a conversation, or failed to, leaves it where it was`() {
        val dir = createTempDirectory("acc-trash").toFile()
        val transcript = File(dir, "real.jsonl").apply { writeText("{}\n") }

        val unwilling = TestTrash(accepts = { false })
        assertFalse(ClaudeHistory.trashIn(listOf(dir), "real", unwilling))
        assertEquals(emptyList(), unwilling.taken)

        assertFalse(ClaudeHistory.trashIn(listOf(dir), "real", TestTrash(fails = true)))
        assertTrue(transcript.isFile)
    }
}
