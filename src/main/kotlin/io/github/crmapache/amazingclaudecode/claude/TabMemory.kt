package io.github.crmapache.amazingclaudecode.claude

import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.PathManager
import com.intellij.openapi.diagnostic.thisLogger
import com.intellij.openapi.util.Disposer
import com.intellij.util.Alarm
import java.io.File
import java.nio.file.FileSystemException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.HexFormat
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonUnquotedLiteral
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray

/**
 * The tabs a project had open, kept on disk so that they come back when it is opened again.
 *
 * Asked for in so many words: close the IDE - or lose it to a crash, a force-quit, a dead battery - and the
 * conversations that were open, and the half-written prompt in one of them, are gone from the panel. The
 * conversations themselves never were gone (the CLI keeps every transcript), only the list of which ones
 * were on the strip, and the draft, which lived in the page and nowhere else.
 *
 * Written on every change rather than when the project closes, and that is the whole point of the
 * design: a close is the one moment of a crash that never comes. A change is remembered at once and put
 * on disk a moment later ([WRITE_DELAY_MS]), so a burst of changes - a tab opened, named, given a model -
 * is one write, and what is lost to a kill is at most the last fraction of a second. The one change that does
 * not wait is a new conversation's name: without it the tab is not brought back at all (see [remember]).
 *
 * The file is replaced whole through a sibling and a move, never written over in place: a process killed
 * halfway through a write in place leaves half a file, and half a file restores nothing.
 *
 * It lives in the plugin's folder in the home directory rather than in the project: a list of one's open
 * conversations and a draft of what one was about to ask are nobody else's business, and a plugin writing
 * into a working copy is a plugin one notices in `git status`. Not in the IDE's system folder either, which
 * is named after the IDE's version and so is a new, empty one after every update: the tabs of every project
 * were left behind with it. The folder here is named after the product alone (see [productOf]), so an update
 * finds what the version before it kept - and two different IDEs open on one project still keep their own.
 */
internal class TabMemory(
    private val file: File,
    parentDisposable: Disposable,
    /**
     * Where this IDE version's system folder kept the same list, which is where every plugin version before this
     * one put it (see [legacyFileFor]). Read when [file] is not there yet, and deleted with it by [forget].
     */
    private val legacy: File? = null,
    /**
     * The same list as an earlier version of this IDE left it, newest first (see [earlierFilesFor]) - asked for
     * only when neither [file] nor [legacy] exists, so that an ordinary start does not look through folders.
     */
    private val earlier: () -> List<File> = { emptyList() },
) : Disposable {

    /** One tab as it is kept - enough to put it back where it stood, holding what it held. */
    data class Tab(
        val id: String,
        /** The tab it was forked from, if it was and that tab is kept too - see [restorable]. */
        val parentId: String?,
        /**
         * Where the fork in this tab comes from and the line it ends on (see ForkOrigin) - kept with it, or the
         * first message after a restart forked the parent whole: the turns "In a new tab" and "Fork from here"
         * were pressed to leave behind, the waiting message said a second time, and a feed showing one thing
         * while the agent remembered another. Self-contained: the tab it was made from need not come back.
         */
        val forkOrigin: ForkOrigin? = null,
        /**
         * What an older panel kept instead of [forkOrigin]: the parent's message the fork was cut short of. Read
         * so that such a fork still comes back cut, and worked out against the parent then (see
         * ClaudeSessionHub.restoreTabs).
         */
        val forkBefore: String? = null,
        val title: String,
        val titleSource: String,
        /** The conversation it held, if one had been born in it. */
        val conversationId: String?,
        /** What it ran on - put back rather than re-read from the transcript (see ClaudeSessionHub.restoreTabs). */
        val model: String,
        val effort: String,
        val mode: String,
        /** Whether it asked for fast mode - it comes back asking (see SessionLaunch.fast). */
        val fast: Boolean = false,
        /** What was being written in its input field, as the panel sent it (see draftMemory.ts). */
        val draft: JsonObject?,
        /** The messages pinned over its conversation (see [Pin]). */
        val pins: List<Pin> = emptyList(),
    )

    /**
     * A message pinned over a tab's conversation, as the panel sent it (see SavedPin in feed/pins.ts): the
     * transcript's name for the message, which a restart does not change, and what the strip shows of it while
     * the message is above what the tab has loaded - a tab comes back holding only the end of its conversation.
     */
    data class Pin(
        val uuid: String,
        /** Who said it - "you", "auto" (the panel, on the person's behalf) or "claude". */
        val who: String,
        val line: String,
    )

    /**
     * A tab closed by hand, kept so that it can be opened again where it stood (see ClosedTabs) - and kept
     * here too, so that the tab closed by mistake a minute before the IDE went down is not lost with it.
     */
    data class Closed(
        val tab: Tab,
        /** The group it stood in - a fork goes back into it while it still stands (see SessionRegistry.reopen). */
        val groupId: String,
        val depth: Int,
        /** The groups that stood to its left on the strip, its own not counted. */
        val groupsLeft: List<String>,
        /** The tabs of its own group that stood to its left. */
        val tabsLeft: List<String>,
        val closedAt: Long,
    ) {
        /**
         * The record as it goes into the file, made once. A closed tab never changes - it is taken back or let go -
         * while the file is written on every pause in typing, every tab switched and every turn ended, and twenty
         * drafts of up to a million characters were serialised again each time (see [encode]).
         */
        internal val encoded: String by lazy { closedJson(this).toString() }
    }

    data class State(
        /** The tab the panel had on screen - it comes back on screen. */
        val active: String?,
        val tabs: List<Tab>,
        /** The tabs closed by hand, the latest first - see [Closed]. */
        val closed: List<Closed> = emptyList(),
    )

    private val alarm = Alarm(Alarm.ThreadToUse.POOLED_THREAD, this)

    /** What is to be written next, and what the file holds now - so an unchanged list costs nothing. */
    private var pending: String? = null
    private var written: String? = null

    /** The project is closing: nothing more is taken, and what is waiting goes to disk now. */
    @Volatile
    private var closed = false

    init {
        Disposer.register(parentDisposable, this)
    }

    /**
     * The tabs as they stand now, to be put on disk a moment later.
     *
     * Encoded here, on the caller's thread and at the moment of the change, rather than when the write
     * comes round: by then the project may be closing and the conversations already taken down, and a
     * list read off them in that state is a list of empty tabs written over the real one.
     *
     * [atOnce] puts it on disk before returning. For a new conversation's name: the CLI has the transcript on
     * disk about a tenth of a second after saying it, and a kill within the delay would leave that transcript
     * with no tab to come back in.
     */
    fun remember(state: State, atOnce: Boolean = false) {
        if (closed) return

        val text = encode(state)
        synchronized(this) {
            if (pending == null && text == written) return
            // Already waiting for its turn - which is not soon enough for what has to be there at once.
            if (text == pending && !atOnce) return
            pending = text
        }

        alarm.cancelAllRequests()
        if (atOnce) {
            flush()
        } else {
            alarm.addRequest(::flush, WRITE_DELAY_MS)
        }
    }

    /**
     * What the file holds - nothing when there is no file, or none this version can read.
     *
     * No file yet is the first start after the plugin began keeping it here, or after an IDE update that
     * the old place did not survive: then the list the IDE's own system folder holds comes instead, this
     * version's and failing that the newest earlier one's, and goes to disk at its new place at once. The old
     * files are left where they are, so that going back to an older plugin finds what it knew. A file that
     * is there but cannot be read is not a reason to look further: it is the current one.
     */
    fun load(): State? {
        if (file.isFile) {
            val state = runCatching { decode(file.readText()) }
                .onFailure { thisLogger().warn("The remembered tabs could not be read", it) }
                .getOrNull()
            return state?.also { synchronized(this) { written = encode(it) } }
        }

        val state = (listOfNotNull(legacy) + runCatching(earlier).getOrDefault(emptyList()))
            .firstNotNullOfOrNull { old ->
                runCatching { if (old.isFile) decode(old.readText()) else null }
                    .onFailure { thisLogger().warn("The tabs an earlier version remembered could not be read", it) }
                    .getOrNull()
            } ?: return null

        // Not marked as written: nothing is at the new place yet, and an unchanged list would otherwise cost no write.
        synchronized(this) { pending = encode(state) }
        alarm.addRequest(::flush, WRITE_DELAY_MS)
        return state
    }

    /**
     * Forget the tabs altogether - the setting has just been switched off. Deleted rather than left
     * standing: "don't bring my tabs back" is also "don't keep what I was typing", and a file of drafts
     * nobody will ever be shown is exactly what should not be lying about.
     *
     * The copy in this IDE version's system folder goes too, or the next start would find it and bring the
     * tabs back (see [load]). Earlier versions' copies are not looked for: they are other installations'
     * files, and a list there is no longer read as long as this one has been written.
     */
    fun forget() {
        alarm.cancelAllRequests()
        synchronized(this) {
            pending = null
            written = null
            runCatching { file.delete() }
            runCatching { legacy?.delete() }
        }
    }

    /**
     * Taken and written in one step: let go in between, a list taken here could be written after a newer one that
     * another thread put on disk meanwhile, and would stand there until the next change.
     */
    private fun flush() {
        synchronized(this) {
            val text = pending ?: return
            pending = null
            if (text == written) return

            runCatching { replace(text) }
                .onSuccess { written = text }
                .onFailure { thisLogger().warn("The open tabs could not be remembered", it) }
        }
    }

    private fun replace(text: String) {
        file.parentFile?.mkdirs()
        val next = File(file.parentFile, "${file.name}.next")
        next.writeText(text)

        try {
            Files.move(next.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
        } catch (_: FileSystemException) {
            // Not every disk can do it in one step, and on Windows none can while somebody holds the file open - a
            // virus scanner looking at what was written a moment before. The plain move gets through there.
            Files.move(next.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING)
        }
    }

    override fun dispose() {
        closed = true
        alarm.cancelAllRequests()
        flush()
    }

    companion object {

        /** Long enough to fold a burst of changes into one write, short enough that a kill loses nothing felt. */
        private const val WRITE_DELAY_MS = 400

        /**
         * The largest draft kept on disk. A pasted log folded into a chip can be long, and that is fine;
         * a draft past this is a paste of a whole file of data, which the panel keeps for as long as it is
         * open but which is not worth a file of megabytes rewritten on every keystroke.
         */
        private const val MAX_DRAFT_CHARS = 1_000_000

        private const val VERSION = 1

        /** As many pins as the strip holds (PIN_LIMIT in feed/pins.ts). */
        private const val MAX_PINS = 3

        /** The longest line the panel makes of a pin (PIN_LINE_CHARS in feed/pins.ts), and its ellipsis. */
        private const val MAX_PIN_LINE_CHARS = 201

        /**
         * The file for a project: its name, readable in a listing, and a hash of its path, which is what
         * tells two checkouts of one repository apart.
         */
        fun fileFor(basePath: String?, root: File = liveRoot()): File {
            val path = basePath.orEmpty()
            val name = File(path).name.replace(Regex("[^A-Za-z0-9._-]"), "_").take(40).ifEmpty { "project" }
            val hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(path.toByteArray()), 0, 8)
            return File(root, "$name-$hash.json")
        }

        /**
         * Where the files are: the plugin's folder in the home directory, one folder per product. Not per version of
         * it - that is the point (see [TabMemory]) - and not shared between products either: two IDEs open on one
         * project would write one file over each other, and a draft typed in one would turn up in the other.
         */
        fun defaultRoot(system: File = File(PathManager.getSystemPath()), home: File = File(System.getProperty("user.home"))): File =
            File(home, ".amazing-claude-code/tabs/${productOf(system.name)}")

        /**
         * Where the hub's memory goes: [defaultRoot], except in an IDE raised by the platform's tests, which keeps the
         * files in its own system folder, where they lived before the move. A test that opens a project raises the
         * session hub and this memory with it, and each test project has a random name: written into the home
         * directory, every run of the tests would leave one more file of a make-believe project next to the person's
         * own tabs. The statistics and the account registry stay out of the home directory under tests for the same
         * reason (see StatsLedger.directory and AccountsState).
         */
        internal fun liveRoot(): File =
            if (ApplicationManager.getApplication()?.isUnitTestMode == true) {
                File(PathManager.getSystemPath(), "amazing-claude-code/tabs")
            } else {
                defaultRoot()
            }

        /**
         * The file this IDE version's system folder holds for a project - where the plugin kept it until it moved
         * to [defaultRoot], and so where an existing installation's tabs are on the first start after the move.
         */
        fun legacyFileFor(basePath: String?, system: File = File(PathManager.getSystemPath())): File =
            fileFor(basePath, File(system, "amazing-claude-code/tabs"))

        /**
         * The files the IDE's earlier versions hold for a project, the most recently written first. The system
         * folders of all versions of an IDE stand side by side (`AndroidStudio2026.2.2`, `AndroidStudio2026.2.3`),
         * and the plugin's own folder is in each. Only the same product is looked at: the tabs of a WebStorm are
         * not those of a Rider, whatever year they are.
         */
        fun earlierFilesFor(basePath: String?, system: File = File(PathManager.getSystemPath())): List<File> {
            val product = productOf(system.name)
            val folders = system.absoluteFile.parentFile?.listFiles { folder -> folder.isDirectory && folder.name != system.name }.orEmpty()

            return folders
                .filter { productOf(it.name) == product }
                .map { legacyFileFor(basePath, it) }
                .filter { it.isFile }
                .sortedByDescending { it.lastModified() }
        }

        /**
         * The product a system folder belongs to: its name without the version the IDE puts at the end of it
         * (`AndroidStudio2026.2.3` is `AndroidStudio`, `Rider2026.3` is `Rider`). Worked out from the folder, which is
         * also what [earlierFilesFor] compares, so that where the tabs go and which folders they are fetched from
         * can not come apart. A folder without a version in its name - a sandbox's is just `system` - is its own product.
         */
        fun productOf(systemFolder: String): String =
            systemFolder.replace(Regex("\\d{4}\\.\\d+(\\.\\d+)*$"), "").replace(Regex("[^A-Za-z0-9._-]"), "_").ifEmpty { "ide" }

        @OptIn(ExperimentalSerializationApi::class)
        fun encode(state: State): String = buildJsonObject {
            put("version", VERSION)
            state.active?.let { put("active", it) }
            putJsonArray("tabs") {
                for (tab in state.tabs) add(tabJson(tab))
            }
            if (state.closed.isNotEmpty()) put("closed", JsonUnquotedLiteral(state.closed.joinToString(",", "[", "]") { it.encoded }))
        }.toString()

        private fun closedJson(closed: Closed): JsonObject = buildJsonObject {
            tabJson(closed.tab).forEach { (key, value) -> put(key, value) }
            put("groupId", closed.groupId)
            put("depth", closed.depth)
            putJsonArray("groupsLeft") { closed.groupsLeft.forEach { add(JsonPrimitive(it)) } }
            putJsonArray("tabsLeft") { closed.tabsLeft.forEach { add(JsonPrimitive(it)) } }
            put("closedAt", closed.closedAt)
        }

        private fun tabJson(tab: Tab): JsonObject = buildJsonObject {
            put("id", tab.id)
            tab.parentId?.let { put("parentId", it) }
            tab.forkOrigin?.let { put("forkOrigin", it.json()) }
            tab.forkBefore?.let { put("forkBefore", it) }
            put("title", tab.title)
            put("titleSource", tab.titleSource)
            tab.conversationId?.let { put("conversationId", it) }
            if (tab.model.isNotEmpty()) put("model", tab.model)
            if (tab.effort.isNotEmpty()) put("effort", tab.effort)
            if (tab.mode.isNotEmpty()) put("mode", tab.mode)
            if (tab.fast) put("fast", true)
            tab.draft?.takeIf { it.toString().length <= MAX_DRAFT_CHARS }?.let { put("draft", it) }
            if (tab.pins.isNotEmpty()) {
                putJsonArray("pins") {
                    for (pin in tab.pins) {
                        add(
                            buildJsonObject {
                                put("uuid", pin.uuid)
                                put("who", pin.who)
                                put("line", pin.line)
                            },
                        )
                    }
                }
            }
        }

        /**
         * The file read back - leniently. A field this version does not know is skipped, a tab without an
         * identifier is dropped, and a file that is not JSON at all is no state rather than an error: a
         * list of tabs is a convenience, and a broken one must never stand between a person and the panel.
         */
        fun decode(text: String): State? {
            val root = runCatching { Json.parseToJsonElement(text).jsonObject }.getOrNull() ?: return null
            val tabs = (root["tabs"] as? JsonArray).orEmpty().mapNotNull { element -> (element as? JsonObject)?.let(::tabOf) }
            val closed = (root["closed"] as? JsonArray).orEmpty().mapNotNull { element ->
                val body = element as? JsonObject ?: return@mapNotNull null
                val tab = tabOf(body) ?: return@mapNotNull null

                Closed(
                    tab = tab,
                    groupId = body.string("groupId").ifEmpty { tab.id },
                    depth = (body["depth"] as? JsonPrimitive)?.intOrNull ?: 0,
                    groupsLeft = body.strings("groupsLeft"),
                    tabsLeft = body.strings("tabsLeft"),
                    closedAt = (body["closedAt"] as? JsonPrimitive)?.longOrNull ?: 0,
                )
            }

            return State(active = root.string("active").takeIf { it.isNotEmpty() }, tabs = tabs, closed = closed)
        }

        /** One tab read back, or null for one without an identifier - see [decode]. */
        private fun tabOf(tab: JsonObject): Tab? {
            val id = tab.string("id").takeIf { it.isNotEmpty() } ?: return null

            return Tab(
                id = id,
                parentId = tab.string("parentId").takeIf { it.isNotEmpty() },
                forkOrigin = ForkOrigin.decode(tab["forkOrigin"] as? JsonObject),
                forkBefore = tab.string("forkBefore").takeIf { it.isNotEmpty() },
                title = tab.string("title"),
                titleSource = tab.string("titleSource").ifEmpty { SessionSnapshot.TITLE_DEFAULT },
                conversationId = tab.string("conversationId").takeIf { it.isNotEmpty() },
                model = tab.string("model"),
                effort = tab.string("effort"),
                mode = tab.string("mode"),
                fast = (tab["fast"] as? JsonPrimitive)?.booleanOrNull == true,
                draft = tab["draft"] as? JsonObject,
                pins = pinsOf(tab["pins"] as? JsonArray),
            )
        }

        /**
         * Pins read back - from the file, or from the panel (see ClaudeSessionHub.savePins) - leniently: one that
         * does not read is dropped rather than taking the others with it, and no more are kept than the strip holds.
         * The line is cut where the panel cuts it: it is a line of a strip, and the file is rewritten on every change.
         */
        fun pinsOf(array: JsonArray?): List<Pin> = array.orEmpty()
            .mapNotNull { element ->
                val pin = element as? JsonObject ?: return@mapNotNull null
                val uuid = pin.string("uuid").takeIf { it.isNotEmpty() } ?: return@mapNotNull null
                Pin(uuid = uuid, who = pin.string("who"), line = pin.string("line").take(MAX_PIN_LINE_CHARS))
            }
            .take(MAX_PINS)

        /**
         * The tabs worth bringing back, in their order, and the one to show.
         *
         * A tab comes back for one of four reasons: it held a conversation, it is a fork (which shows what
         * it carries before a word is said in it), something was being written in it, or the person named it
         * by hand - a tab set up for a job before a word of it was said is as much the person's work as a
         * draft is. A tab with none of these is an empty "New chat", and bringing back a strip of those
         * restores nothing anybody lost.
         *
         * Whether the conversation's transcript is still on disk is not asked here: finding it can take a
         * process on a WSL project (see ClaudeHome), and this runs while the panel is being built. It is
         * asked where the transcript is read anyway, off that thread (see ClaudeSessionHub.lostTranscript).
         *
         * A fork whose parent is not coming back stands on its own: its conversation is its own either
         * way, and a group headed by a tab that is not there is a group nothing on the strip can show. Its
         * origin stays - it names the source's conversation, not the parent's tab - while an older panel's
         * point to cut at goes with the parent: it names one of the parent's messages and needs the parent
         * to be worked out against.
         */
        fun restorable(state: State): State {
            val kept = ArrayList<Tab>()

            for (tab in state.tabs) {
                val named = tab.titleSource == SessionSnapshot.TITLE_USER
                if (tab.conversationId == null && tab.forkOrigin == null && !hasDraft(tab.draft) && !named) continue

                val parent = tab.parentId?.takeIf { parent -> kept.any { it.id == parent } }
                kept += tab.copy(parentId = parent, forkBefore = tab.forkBefore.takeIf { parent != null })
            }

            return State(
                active = state.active?.takeIf { active -> kept.any { it.id == active } },
                tabs = kept,
                closed = state.closed,
            )
        }

        /** Whether a draft holds anything at all - a word, an attachment or a quote. */
        fun hasDraft(draft: JsonObject?): Boolean {
            if (draft == null) return false

            val tokens = (draft["tokens"] as? JsonArray).orEmpty()
            val quotes = (draft["quotes"] as? JsonArray).orEmpty()
            return quotes.isNotEmpty() || tokens.any { token ->
                val body = token as? JsonObject ?: return@any false
                body["kind"]?.jsonPrimitive?.contentOrNull != "text" ||
                    body["value"]?.jsonPrimitive?.contentOrNull.orEmpty().isNotBlank()
            }
        }

        private fun JsonObject.string(key: String): String =
            (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content.orEmpty()

        private fun JsonObject.strings(key: String): List<String> =
            (this[key] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.takeIf { value -> value.isString }?.content }
    }
}
