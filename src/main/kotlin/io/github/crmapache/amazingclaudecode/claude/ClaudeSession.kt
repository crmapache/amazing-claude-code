package io.github.crmapache.amazingclaudecode.claude

import com.intellij.execution.configurations.GeneralCommandLine
import com.intellij.execution.process.OSProcessHandler
import com.intellij.execution.process.ProcessEvent
import com.intellij.execution.process.ProcessListener
import com.intellij.execution.process.ProcessOutputTypes
import com.intellij.openapi.Disposable
import com.intellij.openapi.diagnostic.thisLogger
import com.intellij.openapi.util.Key
import com.intellij.util.concurrency.AppExecutorUtil
import io.github.crmapache.amazingclaudecode.claude.accounts.AccountOverride
import io.github.crmapache.amazingclaudecode.claude.accounts.ClaudeAccounts
import io.github.crmapache.amazingclaudecode.feedback.DiagnosticsLog
import java.nio.file.Path
import java.util.Collections
import java.util.UUID
import java.util.WeakHashMap
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonArrayBuilder
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/** An image pasted into the input field from the clipboard: bytes, not a path on disk. */
internal data class ImageAttachment(val mediaType: String, val data: String)

/**
 * One conversation with the agent = one long-lived claude process in streaming mode.
 *
 * The process comes up lazily, on the first prompt: an open panel on its own should start nothing.
 * While the process lives, the conversation's context is kept, so the talk can continue without any
 * session-resuming flags.
 *
 * Besides ordinary messages the process has a control channel: requests such as changing the
 * permission mode or reading the subscription windows travel over the same stream. Without it the mode
 * could only be changed by a restart.
 */
internal class ClaudeSession(
    private val workingDirectory: String?,
    /**
     * Where this conversation forks from - the conversation it branches off and the line of it it ends on
     * (see ForkOrigin). A branch gets that much of the other transcript and an identifier of its own, so
     * continuing inside it leaves the other one untouched.
     *
     * Worked out once, against the source's transcript, by whoever asks first: the hub right after the fork
     * is made, while it plays what the fork inherited into the tab, or the first launch if a message beat
     * it there. Lazy rather than computed by the caller because the caller is the thread a panel talks on,
     * and the source may be a working day's transcript.
     */
    private val origin: Lazy<ForkOrigin.Resolved?> = lazyOf(null),
    /**
     * The fork's conversation has been born under this identifier - see ForkBook, which keeps what only this
     * moment knows: which conversation it came from, and where its own part begins.
     */
    private val onForked: (conversationId: String, origin: ForkOrigin) -> Unit = { _, _ -> },
    /** A past conversation being continued: it comes up with its own transcript. */
    resumeFrom: String? = null,
    /**
     * The model and the effort are given to a conversation at launch. They are chosen once, and every
     * new tab should start with the same thing rather than with defaults.
     *
     * var rather than val: the choice is made before the first message too - the process does not exist
     * yet then, and remembering the new value is the conversation's own duty, or it would come up with
     * whatever was chosen at the moment the tab was opened.
     */
    model: String = "",
    effort: String = "",
    permissionMode: String = "",
    /** Whether this conversation asks for fast mode - see [fastMode]. */
    fastMode: Boolean = false,
    /**
     * Which Claude account this conversation runs on. Empty is the CLI's ordinary sign-in.
     *
     * `val`, unlike the model and the effort above, and that is load-bearing rather than tidy: the CLI
     * reads its credentials once, when the process comes up, so this cannot be changed on a running
     * conversation at all. Were it a `var`, [restart] - which happens on its own, after a crash or an
     * MCP reconnect - would raise the new process on whatever account is current NOW, quietly moving a
     * conversation onto another subscription halfway through.
     *
     * Readable from outside for the reason the model is: a fork has to start on what its parent runs on,
     * and the parent's own account lives here rather than in the register - the two disagree the moment
     * the current account is changed while an older tab is still open.
     */
    val accountId: String = "",
    private val onEvent: (String) -> Unit,
    private val onError: (String) -> Unit,
    /**
     * The process said something past the event stream - see [noteDiagnostic]. The feed is not
     * concerned with it, but such a line is how the panel learns, for instance, that the sign-in has
     * stopped working.
     */
    private val onDiagnostic: (String) -> Unit = {},
    private val onFinished: () -> Unit,
    /**
     * The agent asks the panel itself for permission - over the same stream the conversation runs on
     * (see [PermissionChannel]). Until someone answers, the turn stands still.
     */
    private val onToolPermission: (PermissionChannel.ToolPermission) -> Unit = {},
    /**
     * The agent took its question back - see [PermissionChannel.Incoming.Withdrawn]. Whoever drew the
     * card has to stop offering buttons that now answer nobody.
     */
    private val onPermissionWithdrawn: (String) -> Unit = {},
    /** An LLM picked the conversation's name by its first message - see [rememberTitle]. */
    private val onTitle: (String) -> Unit = {},
    /**
     * Whether this conversation still needs a name of its own - see [requestTitle].
     *
     * Asked rather than remembered here, because a name outlives a process: the tab keeps it across a
     * restart, a resume and a reconnect, while this object is built anew every time. Without the
     * question, a conversation opened again would be renamed by whatever message happened to be typed
     * into its middle.
     */
    private val titleWanted: () -> Boolean = { true },
    /**
     * The name the person gave this tab by hand, or null when it carries any other - see [rename].
     *
     * Asked rather than remembered, for the reason [titleWanted] is: the name belongs to the tab and
     * outlives this object, which a restart, a resume or a move to another account builds anew.
     */
    private val ownTitle: () -> String? = { null },
    /**
     * The CLI renamed the conversation itself - a `/rename` that reached it - and this is the name it
     * wrote into the transcript (see [readRename]).
     */
    private val onRenamed: (String) -> Unit = {},
    /**
     * The process died on its own - not because we stopped it. The conversation may have been standing
     * in the middle of a tool at that moment: the cards left "running" would hang there forever if
     * nobody is warned.
     */
    private val onCrashed: (Int) -> Unit = {},
    /**
     * The person's turn has ended - by a result, by the process crashing, or by failing to be sent at
     * all.
     *
     * The panel learns this from the stream as well (the result event travels into the feed), but
     * relying on that alone is not enough: it may never reach the feed, or not be parsed by the
     * interface as the end of a turn. Then "Claude is thinking" with its running counter stays on
     * screen forever while the agent has long been free, and the conversation looks stuck - exactly the
     * breakage this separate signal exists for.
     */
    private val onTurnEnded: () -> Unit = {},
    /**
     * A turn started without a send of ours.
     *
     * That happens exactly where the CLI deferred a message written into a running turn and took it up
     * with the next one: by then the panel has already cleared its work on the previous turn's result
     * and, without a separate signal, would go on standing "free" while the agent answers. The same way
     * the panel learns about a turn the session started by itself, resending a lost message (see
     * [checkDeliveries]).
     */
    private val onTurnStarted: () -> Unit = {},
    /**
     * A new conversation has received its identifier - see [rememberConversation].
     *
     * The status that opens the first turn goes out before the process has said which conversation the tab
     * holds, so the tabs remembered across a restart (TabMemory) are written without it. Nothing else may ask
     * again until the turn ends, and a turn can run for minutes: a machine restarted in the middle of one
     * lost the tab's only link to its transcript.
     */
    private val onConversationBorn: () -> Unit = {},
    /**
     * What this conversation is told about where it is running - see [ClaudeLaunch.arguments].
     *
     * A tab is a person watching an answer being written; a scenario's head and its cards are neither,
     * and the default line would tell them somebody is sitting there ready to press a button. Passed at
     * construction because it is decided once and cannot change under a running process.
     */
    private val briefing: String = ClaudeLaunch.PANEL_BRIEFING,
    /**
     * Whether the CLI is asked to name this conversation by its first message.
     *
     * True for a tab, where the name is what the strip shows. False for anything the panel raises without
     * a tab: a name costs a small model's turn and there is nothing to put it on.
     */
    private val nameWanted: Boolean = true,
    /**
     * Whether the CLI guesses this conversation's next message (see ClaudeLaunch.PROMPT_SUGGESTIONS_FLAG).
     *
     * True for a tab: the guess waits as gray text in its empty field. False for a scenario's head and
     * cards - nobody types there, and a guess is one more request after every turn.
     */
    private val suggestionsWanted: Boolean = true,
    /**
     * Which of Claude Code's settings layers this project's conversations load - see [SettingSources].
     *
     * Asked at every launch rather than kept, and that is the same reason [titleWanted] is a question:
     * the choice is made on a screen while conversations are already open, and a process raised after it
     * - a restart, a resume, a crash recovery - must come up the way the person has just asked, not the
     * way the project stood when this object was built.
     */
    private val settingSources: () -> String = { SettingSources.ALL },
    /**
     * The repository's settings would outrank the account this conversation was started on, and these
     * are the names doing it (see AccountOverride). Values never travel here - they are keys.
     *
     * Said at launch because that is the only moment it is true of a real process, and said out loud
     * because nothing else can: the CLI takes the checked-in key without a word, and the panel would go
     * on showing the account nobody is paying with.
     */
    private val onAccountOutranked: (List<String>) -> Unit = {},
    /**
     * A process of this conversation has just come up. Whatever the previous one's mods had put on the
     * screens went with it - a process that is replaced rather than stopped reports no finish (see
     * processTerminated) - so this is the moment that state is let go of (see ModLines).
     */
    private val onProcessStarted: () -> Unit = {},
    /**
     * Whether [conversationId] is held by a terminal - one the panel opened for it, or a live process somebody
     * else started over the same transcript - so that no process of this conversation may come up now (see
     * terminal/TerminalDesk). [own] are the pids this conversation raised itself: a process just taken down for
     * a restart is still alive for a moment, and it is not somebody else.
     *
     * Asked in [start], because every process of a tab comes up through there - a message, the queue, a phone,
     * the MCP screen, a restored tab being looked at - and a road added tomorrow is held by it as well.
     */
    private val heldElsewhere: (conversationId: String, own: Set<Long>) -> Boolean = { _, _ -> false },
) : Disposable {

    /**
     * Read and written on many threads - the one handling the process's output, the panel's, whoever takes it down
     * - and a write tells by it whether the process it was handed is still this conversation's (see [write]).
     */
    @Volatile
    private var handler: OSProcessHandler? = null

    /** The pids of the processes this conversation has raised - see [heldElsewhere]. */
    private val raised: MutableSet<Long> = ConcurrentHashMap.newKeySet()

    /** The same, read from outside - see ClaudeSessions.ownPids. */
    val ownPids: Set<Long> get() = raised.toSet()

    /**
     * When the process behind this conversation came up.
     *
     * It used to be how a process was told apart from the account it belonged to: raised before a
     * switch, it went on answering about the usage as the previous account. That guess is gone - a
     * conversation now carries its account outright (see [accountId]), which is the honest answer and
     * the only one that works when two accounts run at the same time.
     */
    @Volatile
    var startedAt: Long = 0
        private set

    /**
     * The person's turn is running: a message was sent, there has been no result yet.
     *
     * Needed not for the feed but for the session's own decisions - the delivery check and the spinner
     * above all.
     */
    @Volatile
    private var busy = false

    /** Whether the process's death is our own request rather than a crash. */
    @Volatile
    private var stopRequested = false

    /**
     * Whether this process has already announced a turn - see [noteTurnActivity].
     *
     * Per process rather than per conversation: the first `system:init` is the process itself coming
     * up, and a process comes up for a wake-up (an MCP question, say) as readily as for a message. A
     * new process starts this over, which is why it is reset where the handler is set rather than where
     * a conversation is.
     */
    @Volatile
    private var announcedOnce = false

    /**
     * The model this conversation runs on.
     *
     * Readable from outside for the same reason the effort below is: a fork has to start on what its
     * parent is running, and the parent's own choice lives here rather than in the saved preference -
     * the two disagree the moment a model is picked in one tab and a fork is made from another (see
     * ClaudeSessions.branchFrom).
     */
    var model: String = model
        private set

    /**
     * The effort this conversation works at.
     *
     * Readable from outside for a reason the model and the mode do not have: those two the CLI reports
     * itself, in every `system/init`, so a client can be told what is by whoever heard it last. About
     * the effort the CLI says nothing at all, ever (see [setEffort]) - this field is the only record of
     * it there is, and a client joining is answered from here (see ClaudeSessionHub.attach).
     */
    var effort: String = effort
        private set

    /**
     * Whether this conversation asks for fast mode - Opus at up to two and a half times the speed, billed to
     * usage credits.
     *
     * The ask, not the answer. Whether it is ON the CLI decides and says itself, at the start and the end of
     * every turn (`fast_mode_state` and `fast_mode_disabled_reason` on `system/init` and `result`): it needs
     * usage credits switched on, an organization that allows it and a model that has it, and none of that is
     * ours to know. What only we know is the ask - a process is told it once it is up, and a client joining is
     * answered from here (see ClaudeSessionHub.attach), as with the effort.
     */
    var fastMode: Boolean = fastMode
        private set

    /**
     * This conversation's permission mode. A live process receives it as a control message, but it has
     * to be remembered before the launch too: a mode chosen on an empty panel would otherwise be lost,
     * and the process would come up with the ordinary one.
     *
     * Readable from outside, because this is the only place that knows the truth about THIS
     * conversation: the saved preference is one for the whole application, and after a plan has been
     * approved in one tab the two deliberately disagree (see ClaudeSessions.setPermissionMode).
     */
    var permissionMode: String? = permissionMode.ifEmpty { null }
        private set

    /** Answers to control requests arrive mixed in with the conversation's events - see AwaitedControls. */
    private val awaitingControl = AwaitedControls()

    /**
     * The side questions still out, by the name the client gave each one - see [askAside].
     *
     * Kept apart from [awaitingControl] because these are the only control requests a person sits and
     * watches: the rest are dropped quietly when the process goes (see [stop]), and a question dropped that
     * way would stand on screen as "thinking" for the ten minutes it is given.
     */
    private val asides = ConcurrentHashMap<String, Aside>()

    private class Aside(
        val controlId: String,
        val onProgress: (SideQuestion.Progress) -> Unit,
        val onEnd: (SideQuestion.Answer) -> Unit,
    )

    /** What was sent and has left no trace in the conversation yet - see [PromptDeliveries]. */
    private val undelivered = PromptDeliveries()

    /** Threads writing into the process must not collide with each other - see [write]. */
    private val writeLock = Any()

    /**
     * What to answer the agent with while the person is thinking: the question waits its turn whole.
     * Not only the call's arguments - the answer may also carry a "do not ask again" rule, and the CLI
     * offers that inside the question itself (see PermissionChannel).
     */
    private val awaitingPermission = ConcurrentHashMap<String, PermissionChannel.ToolPermission>()

    /** The lines fed by hand (see [heard]). A process's own output is put together apart from these - see [adopt]. */
    private val lines = StreamLines { line -> consume(line) }

    /**
     * The current process's output on its way to [consume] - see [Reading]. Cut off when it is taken down, and let go
     * of by its own end only while it is still the current one: a restart raises the next before the last has ended.
     */
    private val reading = AtomicReference<Reading?>()

    /**
     * A control request whose caller was let go before it was written, still waiting for the write lock - see
     * [interrupt]. Whoever takes the lock next writes it first: nothing said after it gets into the agent ahead of it,
     * as nothing could while it was written on the caller's own thread.
     */
    private val ahead = AtomicReference<Ahead?>()

    private class Ahead(
        val process: OSProcessHandler,
        val payload: String,
        /** Whether it is still to be written when its turn comes. */
        val wanted: () -> Boolean,
        /** Not written after all: nobody waits for its answer. */
        val dropped: () -> Unit,
    )

    /**
     * How many turns have ended - so that something asked for one turn is not done to the next (see [interrupt]).
     * Counted where every turn ends (see [endTurn]); a steer written into a running turn is part of it, not one more.
     */
    private val turnsEnded = AtomicLong()

    /**
     * The last thing the process said past the event stream - see [noteDiagnostic]. We keep a tail
     * rather than one line: an explanation usually takes several.
     */
    private val diagnostics = ArrayDeque<String>()

    val isRunning: Boolean get() = handler?.isProcessTerminated == false

    /**
     * Whether a turn is running right now. This is needed outside for the subscription usage: while a
     * turn runs, the process gets a fresh share with every answer from the server, whereas an idle
     * one's share freezes at whatever came with the last answer - so there is no point in asking it
     * (see ClaudePanel.refreshLimits).
     */
    val isBusy: Boolean get() = isRunning && busy

    /**
     * The conversation's name that last went upwards - we do not send the same one twice (see
     * [rememberTitle]): the CLI itself repeats the `ai-title` event many times over through the file
     * with one and the same value. null right after /clear as well - a conversation that has started
     * over deserves a new name, even if the CLI happens to pick exactly the same string for it.
     */
    private var lastSentTitle: String? = null

    /**
     * The name has already been asked for in this conversation - see [requestTitle]. One question per
     * conversation: the answer is written into the transcript as well, so a second one would spend a
     * model call to arrive at a name the tab is already carrying.
     */
    private var titleAsked = false

    /**
     * The person's name as this process last took it - see [nameAfterPerson]. Per process rather than per
     * conversation: a name written into the file while no process ran (see [rename]) may have been read
     * before it landed by the one that has just come up, and that one would write its own old name back
     * over it with the rest of the conversation's details. One question per process costs a line in the
     * transcript; a name quietly lost costs the whole of what the person did. Null after /clear too: the
     * new conversation has taken no name yet.
     */
    @Volatile
    private var namedAs: String? = null

    /** A `/rename` went into this process, and its turn has not ended yet - see [readRename]. */
    @Volatile
    private var renameSent = false

    /**
     * The CLI holds a name the person gave it by `/rename`, and the tab has not taken it yet - so the
     * tab's own, older name must not be pushed over it (see [nameAfterPerson]). A message queued behind
     * the command goes in the moment its turn ends, well before the name has been read back.
     */
    @Volatile
    private var renamedByCommand = false

    /**
     * How many conversations this process has held. Only /clear moves it: the transcript changes under
     * the same process, and everything asked about the previous conversation stops being about anything
     * (see [requestTitle]). Counted rather than compared by conversation id on purpose - the id of a
     * conversation just started is not known until its first event arrives, and a question asked in
     * that gap would be thrown away for no reason.
     */
    private var conversationEpoch = 0

    /**
     * [uuid] is the name the message goes into the conversation under - made up by the client that sent
     * it (see ClaudeSessionHub.deliverPrompt), and the one a rewind names it by later (see [rewind]). The
     * CLI takes a client's uuid for its own line in the transcript, so the two are one and the same.
     *
     * Returns whether the message went into a process: false when none would come up or the panel took it down
     * before the message was in (see [setAside]), and then onError has already said why - or when the person
     * stopped it, and then nothing is said. A scenario run reads it to keep what it handed over waiting for the
     * next process rather than marking it given (see ScenarioEngine.askAgain).
     */
    fun sendPrompt(
        text: String,
        images: List<ImageAttachment> = emptyList(),
        context: String? = null,
        uuid: String? = null,
    ): Boolean = sendPrompt(text, images, context, repeat = false, uuid = uuid)

    /**
     * Whether the message went into the process. Outside this is not needed, but a resend tells by it
     * whether a turn has begun (see [resend]).
     */
    private fun sendPrompt(
        text: String,
        images: List<ImageAttachment>,
        context: String?,
        repeat: Boolean,
        uuid: String?,
    ): Boolean {
        // The process did not come up (onError has already said so) - the turn did not begin and cannot
        // begin. Not saying so separately means leaving the panel with the spinner it put up on the
        // send: the error message is in the feed while work still looks like it is happening.
        val process = handler ?: start() ?: run { endTurn(); return false }

        // Writing into a running turn is the only thing the CLI loses: a process we know to be idle
        // takes a message, and re-reading the conversation's file for it is pointless (see
        // [checkDeliveries]). A repeat is watched in any case: vanishing twice in a row is no longer the
        // known race, and that will have to be said out loud.
        //
        // A command is watched whether or not we think a turn is running, and that is the whole
        // difference: "idle" here is our own reckoning, and the CLI starts turns we did not ask for -
        // a background task finishing is one (see [noteTurnActivity]). An ordinary message that lands
        // in such a turn is still delivered; a command lands there as bare text and does nothing, with
        // nothing on the screen to say so.
        val watched = repeat || busy || PromptDelivery.isCommand(text)
        // The time is taken before the write: a record in the conversation cannot turn out to be older
        // than the send itself, and the whole check rests on that.
        val sentAt = System.currentTimeMillis()
        busy = true

        // Registered BEFORE the write rather than after it. A turn ends from the stream's own thread, at
        // any moment, and the check it starts lives from then on by a snapshot of this list (see
        // [scheduleDeliveryCheck]). Registered after the write, a message written into the last instant
        // of a turn is missing from that snapshot: no further turn begins, no later chain ever looks at
        // it, and the loss goes unnoticed forever - which is precisely the moment this whole check
        // exists for.
        val delivery = if (watched) PromptDeliveries.Delivery(text, images, context, sentAt, repeat, uuid) else null
        delivery?.let(undelivered::watch)

        // We only wait for a report on what actually went out: a failed write has already been reported
        // to the panel as an error, and repeating it blindly serves nothing.
        val written = write(process, userMessage(text, images, context, uuid))
        val sent = written == Written.IN
        if (!sent) delivery?.let { undelivered.stopWatching(listOf(it)) }
        // Asked once a restart under way is over: the end of a turn lets the queue out, and the message let out would
        // raise a process of its own beside the one coming up (see [restart]).
        if (written == Written.LEFT_BEHIND && synchronized(restarting) { process in setAside }) {
            // The conversation goes on without the message, and nobody else says so: whoever took the process down
            // did not know of it. Not sent again by ourselves - it may have been stopped since, or have got in.
            onError("Claude didn't take your last message - send it again.")
            endTurn()
        }
        if (sent && SessionTitle.isRename(text)) {
            // The person is naming the conversation right now, through the CLI: the tab's own name sent
            // after it would race the command and could undo it.
            renameSent = true
            renamedByCommand = true
        } else if (sent) {
            requestTitle(text)
            nameAfterPerson()
        }

        return sent
    }

    /**
     * The name the person gave this tab, into the conversation's transcript - where the history list, the
     * search and `claude --resume` in a terminal read names from.
     *
     * Two roads, the same two the CLI's own SDK has. A live process is asked (`rename_session`): it keeps
     * the name in memory and writes it back into the transcript with the rest of the conversation's
     * details, so a line slipped in behind its back would be buried under the old name on its next write.
     * A conversation with no process takes the line straight into its file, the way the SDK renames a
     * session nobody is running (see ClaudeHistory.rename) - raising a process for a name would cost the
     * agent plus a copy of every MCP server. A tab nobody has written into yet has no file at all, and
     * takes the name with its first message (see [nameAfterPerson]).
     */
    fun rename(title: String) {
        // A name typed into the tab is newer than any the CLI was given by `/rename`.
        renamedByCommand = false

        if (handler != null) {
            askRename(title)
            return
        }

        val conversation = conversationId ?: return
        // Off the caller's thread: finding the file may mean running a process of its own on WSL (see
        // ClaudeHome). Nothing is marked as given: the next process asks again with its first message
        // anyway (see [namedAs]), which is what covers a process that read the file a moment too early.
        AppExecutorUtil.getAppExecutorService().execute {
            val file = ClaudeHistory.transcriptFile(workingDirectory, conversation) ?: return@execute
            ClaudeHistory.rename(file, conversation, title)
        }
    }

    /**
     * The person's name, owed to this process and not yet given: named before the first message, while
     * asleep, or in a process raised since. Asked after every message rather than once - cheap when there
     * is nothing owed, and the moment a message has gone in is the moment the conversation surely has a
     * transcript to carry the name.
     */
    private fun nameAfterPerson() {
        if (renamedByCommand) return
        val title = ownTitle()?.takeIf { it.isNotBlank() } ?: return
        if (title == namedAs) return

        askRename(title)
    }

    /**
     * The name a `/rename` gave the conversation, read back once its turn is over and handed upwards, so
     * the tab wears what the CLI now calls it.
     *
     * Read from the transcript because nothing else says it: the stream carries the command's answer as a
     * sentence ("Session renamed to: ..."), and a bare `/rename` makes a name up that nobody on this side
     * has seen. A moment after the result rather than at it, so that the line is surely on disk.
     */
    private fun readRename() {
        val conversation = conversationId ?: return
        val asked = conversationEpoch

        AppExecutorUtil.getAppScheduledExecutorService().schedule(
            {
                val file = ClaudeHistory.transcriptFile(workingDirectory, conversation) ?: return@schedule
                val title = ClaudeHistory.ownTitleOf(file) ?: return@schedule
                if (asked != conversationEpoch) return@schedule

                // Handed upwards before the guard below is lowered: until the tab carries the new name, a
                // message going in would push the old one over it.
                onRenamed(title)
                namedAs = title
                renamedByCommand = false
            },
            RENAME_READ_DELAY_MS,
            TimeUnit.MILLISECONDS,
        )
    }

    /**
     * `source: host` is what makes it the person's: the CLI counts it as a rename made by the user and
     * stops naming the conversation itself (verified on 2.1.280 - a later `generate_session_title` answers
     * with this name). The conversation is named when it is known, so that a /clear racing the request
     * refuses it instead of naming the conversation that has just begun.
     */
    private fun askRename(title: String) {
        val asked = conversationEpoch

        control(
            "rename_session",
            onResult = { if (asked == conversationEpoch) namedAs = title },
            // The tab keeps the name either way; only the transcript goes without it until the next
            // message asks again. A CLI too old to know the request answers with an error every time,
            // which is a line in the log per message rather than anything a person sees.
            onFailure = { message -> thisLogger().info("The conversation could not be renamed: $message") },
        ) {
            put("title", title)
            put("source", "host")
            conversationId?.let { put("session_id", it) }
        }
    }

    /**
     * Ask the CLI to name this conversation by what has just been written into it.
     *
     * The name has to be asked for. In the terminal the CLI names a session itself, but that lives in
     * its interactive loop; the panel runs it as a stream (see ClaudeLaunch), and there the naming is a
     * control request nobody was making - which is why every tab here used to be called "new session"
     * until the interface guessed something out of the first line of the message. That guess is a
     * stand-in and reads like one: a whole sentence, or a command with its arguments, cut at sixty
     * characters. The model's answer is what the name is meant to be - a short noun phrase about the
     * subject, in the language the conversation is held in.
     *
     * Sent after the message rather than before it: the answer takes a second or two of a small model's
     * time, and the turn the person is waiting for should not stand behind it.
     *
     * `persist` writes the name into the conversation's own transcript, exactly where the CLI writes
     * its own. That is not a detail: the history list reads names from there (see ClaudeHistory), and a
     * name kept only in the tab would be lost the moment the panel is closed.
     */
    private fun requestTitle(text: String) {
        if (!nameWanted || titleAsked || lastSentTitle != null || !titleWanted()) return

        // Nothing worth a name in this message - the next one may well be the one (see SessionTitle).
        val description = SessionTitle.describe(text) ?: return

        titleAsked = true
        // The conversation the question was asked about. A /clear in between makes the answer describe
        // something that no longer exists, and the tab would be renamed after a wiped conversation.
        val asked = conversationEpoch

        control(
            "generate_session_title",
            onResult = { response ->
                val title = response["title"]?.jsonPrimitive?.contentOrNull.orEmpty().trim()
                if (asked == conversationEpoch) {
                    if (title.isNotEmpty()) {
                        lastSentTitle = title
                        onTitle(title)
                    } else {
                        // A refusal that comes as a success: said in the log, or a tab left on its guess
                        // has no trace of why.
                        thisLogger().info("The conversation was not named: the CLI answered with no title")
                    }
                }
            },
            onFailure = { message ->
                // Not asked again in this process on purpose: a CLI too old to know the request would
                // otherwise be asked on every single message. A restart of the conversation tries once
                // more, which is enough.
                thisLogger().info("The conversation could not be named: $message")
            },
        ) {
            put("description", description)
            put("persist", true)
        }
    }

    /**
     * Bring a conversation up without sending anything into it.
     *
     * Needed exactly where the panel needs the truth about the conversation rather than about the
     * machine: how much of the context window a resumed conversation occupies is known only to the
     * process that loaded its transcript (see [requestContextUsage]). We bring up the same process the
     * conversation will later continue in, not a second one beside it: two processes on one
     * conversation write into the same transcript and share the queue of its deferred messages.
     */
    fun wake(): Boolean = handler != null || start() != null

    /**
     * The model a conversation opened from the history carries on at (see ClaudeSessions.adoptModel):
     * remembered for the launch flag, and only while there is no process to disagree with - a running
     * conversation changes its model by [setModel], through the agent.
     */
    fun adoptModel(model: String) {
        if (handler != null) return
        this.model = model
    }

    /**
     * How a model change ended. The agent can genuinely say no: a model may be forbidden by an
     * organization or unavailable on a plan, and such a one it will not take. [model] is the one that
     * ends up working: the new one on agreement and the previous one on refusal, so that the panel has
     * something to show without guessing.
     */
    data class ModelChange(val applied: Boolean, val model: String, val error: String = "")

    /**
     * Changing the model. For a live conversation by a control request (`set_model`) rather than a
     * slash command: a command costs a whole turn in the feed and answers it with text about "this
     * session only", although we keep the choice for the future as well.
     *
     * A sleeping conversation has nothing to change: the model will travel as a flag at launch - all
     * that matters is remembering it here, or the process would come up with whatever was chosen when
     * the tab was opened.
     *
     * The outcome is reported upwards, as with the mode change: a rejected model must neither stay in
     * the caption under the panel nor travel as a flag into the next tab - with it the process would
     * not come up at all.
     */
    fun setModel(model: String, onApplied: (ModelChange) -> Unit = {}) {
        // The previous one is kept at hand: on refusal we return to it, or a process restart would
        // bring the conversation up with the one that has already failed.
        val previous = this.model
        this.model = model

        if (handler == null) {
            // There is no process yet: the model will travel as a flag at launch, nothing to change.
            onApplied(ModelChange(applied = true, model = model))
            return
        }

        // "default" is the same name the CLI calls it by: a reset to the default model.
        control(
            "set_model",
            onResult = { onApplied(ModelChange(applied = true, model = model)) },
            onFailure = { message ->
                thisLogger().warn("Agent refused model $model: $message")
                this.model = previous
                onApplied(ModelChange(applied = false, model = previous, error = message))
            },
        ) {
            put("model", model.ifEmpty { "default" })
        }
    }

    /**
     * Changing the effort of THIS conversation - by a control request (`apply_flag_settings`), the same
     * way as the model and the mode.
     *
     * It used to travel as an ordinary turn: the panel wrote `/effort high` into the conversation as
     * though the person had, silenced the agent's reply to it, and while someone else's turn was
     * running held the command back until that turn ended. That is gone, and with it the machinery it
     * needed. Measured on CLI 2.1.247, launched with the panel's own flags: the request is answered at
     * once, works in the middle of a running turn without disturbing it, and overrides the `--effort`
     * the process came up with.
     *
     * Two things this channel does NOT give, and both decide how the rest is built:
     *
     * - **It never says no.** An unknown level, an organization that forbids xhigh, workflows switched
     *   off - all of it is answered with `success` here (the CLI's own explanations for those live on
     *   its Remote Control bridge, which we are not). So there is no refusal to show and nothing to
     *   roll back to, unlike the model and the mode.
     * - **It cannot be read back.** `get_settings` on this version reports the merge of settings files
     *   and nothing about the session; `system/init` carries no effort at all, and no event announces a
     *   change. Hence the effort of a conversation is true only here, in the conversation itself, and
     *   the panel learns it from us (see ClaudeSessionHub.changeEffort).
     *
     * A sleeping conversation has nothing to change: the effort will travel as a flag at launch, and
     * remembering it here is the whole of the work.
     *
     * Nobody waits for the answer, and there is nothing in it to wait for: it carries no payload, and
     * "yes" is the only thing it ever says. What the conversation is set to is decided by the line
     * below, not by the CLI - a failure to write reaches the panel by its own road (see [write]) and
     * would change nothing here anyway, since the next process takes the effort as a flag.
     */
    fun setEffort(effort: String) {
        this.effort = effort
        if (handler == null) return

        control("apply_flag_settings", onFailure = { message ->
            thisLogger().warn("Effort $effort was not applied: $message")
        }) {
            putJsonObject("settings") { effortSettings(effort) }
        }
    }

    /**
     * Fast mode for THIS conversation, on or off - by the same control request as the effort.
     *
     * The flag settings are the only door: under the stream the CLI refuses fast mode altogether until its
     * host has opted in, and `fastMode: true` in that layer is both the opt-in and the ask (measured on CLI
     * 2.1.293 - `/fast on` typed into such a conversation answers "Fast mode is not available in the Agent
     * SDK", and the same `/fast on` after this request answers with the real reason, or turns it on). False
     * turns it off again. The answer arrives with the next turn's `system/init`, not here: the request itself
     * says "yes" whatever happens, like the effort's.
     *
     * A sleeping conversation is told when its process comes up (see [start]).
     */
    fun setFastMode(on: Boolean) {
        fastMode = on
        if (handler == null) return

        sendFastMode(on)
    }

    private fun sendFastMode(on: Boolean) {
        control("apply_flag_settings", onFailure = { message ->
            thisLogger().warn("Fast mode $on was not applied: $message")
        }) {
            putJsonObject("settings") { put("fastMode", on) }
        }
    }

    /**
     * Both keys, every time, whatever was chosen.
     *
     * The flag settings are a layer the CLI merges rather than replaces, so a key left unsaid keeps the
     * value of the previous choice: pick ultracode and then max, and the orchestration would stay on
     * with nobody having asked for it.
     *
     * `ultracode` is the CLI's own name for "xhigh plus standing dynamic-workflow orchestration", and
     * that is exactly how it is spelled out here; `auto` is the absence of a choice, which this layer
     * writes as null - the model's own default then applies.
     */
    private fun JsonObjectBuilder.effortSettings(effort: String) {
        when (effort) {
            EFFORT_ULTRACODE -> {
                put("effortLevel", EFFORT_XHIGH)
                put("ultracode", true)
            }

            EFFORT_AUTO -> {
                put("effortLevel", JsonNull)
                put("ultracode", false)
            }

            else -> {
                put("effortLevel", effort)
                put("ultracode", false)
            }
        }
    }

    /**
     * The model catalogue - the same one `/model` shows in a terminal: the CLI assembles it by the
     * account, the provider and the organization's policy, so inventing a list on our side is out of
     * the question (see ClaudeModels).
     */
    fun requestModels(onResult: (JsonObject) -> Unit, onFailure: (String) -> Unit = {}) {
        control("list_models", onResult = onResult, onFailure = onFailure)
    }

    /**
     * This conversation's MCP servers: who is connected, who is waiting for a sign-in, who failed and
     * why, where each one came from (project, personal config, claude.ai, a plugin).
     *
     * We ask the conversation itself rather than parse the output of `claude mcp list`: that list holds
     * neither the reason for a refusal nor the fact that a server needs a sign-in - and the servers are
     * connected to the conversation's process anyway, not to some separate "MCP state" on disk.
     */
    fun requestMcpStatus(onResult: (JsonObject) -> Unit, onFailure: (String) -> Unit = {}) {
        control("mcp_status", onResult = onResult, onFailure = onFailure)
    }

    /**
     * Signing in to an MCP server that requires it. The CLI answers with an address for the person to
     * open, and raises a local handler of its own for the browser to come back to with a code - which
     * is why the request has to go into the conversation's live process rather than a one-off one: the
     * handler dies with it.
     */
    fun authenticateMcp(server: String, onResult: (JsonObject) -> Unit, onFailure: (String) -> Unit = {}) {
        control("mcp_authenticate", onResult = onResult, onFailure = onFailure) { put("serverName", server) }
    }

    /** Reconnecting one server - without restarting the conversation. */
    fun reconnectMcp(server: String, onResult: (JsonObject) -> Unit, onFailure: (String) -> Unit = {}) {
        control(
            "mcp_reconnect",
            onResult = onResult,
            onFailure = onFailure,
            timeoutSeconds = MCP_RECONNECT_TIMEOUT_SECONDS,
            // The server's row stands on "Reconnecting…" until this is answered.
            watched = true,
        ) { put("serverName", server) }
    }

    /**
     * Kill one of the conversation's tasks - a subagent or a background command - without touching the
     * turn itself: by the same control request the terminal uses for it.
     *
     * A task that is already gone does not alarm the CLI and it answers with success: by the time of
     * the click the task could have finished on its own. Only a real refusal is reported upwards -
     * otherwise the cross would silently do nothing.
     */
    fun stopTask(taskId: String, onFailure: (String) -> Unit = {}) {
        control(
            "stop_task",
            onFailure = { message ->
                thisLogger().warn("Agent refused to stop task $taskId: $message")
                onFailure(message)
            },
        ) { put("task_id", taskId) }
    }

    /**
     * How much of the context window is taken right now - a figure from the CLI itself, the same one
     * `/context` prints. Counting it ourselves from usage is not an option: the window's size depends
     * on the model (with "1M" models it is five times the usual), and what is taken includes things a
     * turn's usage does not show at all.
     */
    fun requestContextUsage(onResult: (JsonObject) -> Unit, onFailure: (String) -> Unit = {}) {
        control("get_context_usage", onResult = onResult, onFailure = onFailure)
    }

    /**
     * How a mode change ended. The agent answers with more than yes or no: it may apply something other
     * than what was asked (a legacy mode name), and it may refuse - the "auto" mode, for instance, is
     * not available on every model.
     */
    data class ModeChange(val applied: Boolean, val mode: String, val error: String = "")

    /**
     * Changing the permission mode on the fly: the agent applies it to the very next tool calls, no
     * process restart needed. The outcome is reported upwards - the panel shows the mode, and what it
     * shows must be the applied one, not the wished-for one.
     */
    fun setPermissionMode(requested: String, onApplied: (ModeChange) -> Unit) {
        // Outside we answer with the same name the CLI understands: the panel shows the applied mode,
        // not what it used to be called in an old conversation.
        val mode = PermissionModes.normalize(requested)

        // The previous mode is kept at hand: on refusal we return to it, or a process restart would
        // bring the conversation up with ordinary permissions.
        val previous = permissionMode
        permissionMode = mode

        if (handler == null) {
            // There is no process yet: the mode will travel as a flag at launch, nothing to change.
            onApplied(ModeChange(applied = true, mode = mode))
            return
        }

        control(
            "set_permission_mode",
            onResult = { response ->
                // We trust the answer rather than our own request: the agent returns what it applied.
                val applied = response["mode"]?.jsonPrimitive?.contentOrNull ?: mode
                permissionMode = applied
                onApplied(ModeChange(applied = true, mode = applied))
            },
            onFailure = { message ->
                thisLogger().warn("Agent refused permission mode $mode: $message")
                permissionMode = previous
                onApplied(ModeChange(applied = false, mode = mode, error = message))
            },
        ) { put("mode", mode) }
    }

    /**
     * Usage is asked for only when the process is already living on its own - control() quietly skips
     * the request anyway when there is no live session. This figure used to bring a process up even
     * without a single message, but that is a full claude launch with all its MCP servers and hooks,
     * competing for resources with a conversation genuinely at work in another tab - a one-off figure
     * is not worth it. Until the first message the panel simply shows nothing.
     */
    fun requestUsage(onUsage: (JsonObject) -> Unit, onFailure: (String) -> Unit = {}) {
        control("get_usage", onResult = onUsage, onFailure = onFailure)
    }

    /**
     * Interrupting a turn. Unlike stopping the process, the conversation stays alive.
     *
     * The agent agreeing to interrupt a turn is not yet "the turn is over": the panel learns that from
     * an ordinary result event in the stream. But if the agent does not confirm even this, that is a
     * clear sign something is wrong with the process, and it is worth offering to kill it by force
     * rather than quietly standing there with a spinning Stop.
     *
     * Returns without waiting for the request to be written. The caller is the panel's one thread for all of
     * its messages (see WebviewHost.inbox), and a write the agent is not taking holds every write behind it:
     * Stop waiting there kept everything the panel said after it waiting too. The request is written only
     * while the turn it was asked for still runs - one that ended meanwhile was the turn to stop, and the next
     * one, let out of the queue by that end, is somebody's work nobody asked to stop.
     *
     * [whenIdle] - written with no turn running as well, and whether or not one has ended meanwhile: what is to stop
     * may be the helpers a turn left working in the background, and the CLI stops them on the same request (see
     * ScenarioEngine.halt).
     */
    fun interrupt(whenIdle: Boolean = false, onTimeout: () -> Unit = {}) {
        // The person asked to stop - so what they wrote into this turn should not be sent again either:
        // that would be work they have just cancelled (see checkDeliveries).
        undelivered.forget()
        // The turn ended while the press was on its way: nothing to stop. Not written all the same, as it used to be -
        // it goes in apart from the caller now, and the message the person sends next could reach the agent first and
        // start the very turn it would stop.
        val turn = turnsEnded.get()
        if (handler != null && !busy && !whenIdle) return
        control("interrupt", onFailure = { onTimeout() }, writeApart = { whenIdle || turnsEnded.get() == turn })
    }

    /**
     * What putting the code back to before [target] would touch - the rewind dialog's question, asked
     * before anything is changed (see Rewind.Code). A `rewind_files` with `dry_run`: nothing is written.
     */
    fun previewRewind(target: String, onCode: (Rewind.Code) -> Unit) {
        control(
            Rewind.FILES,
            onResult = { response -> onCode(Rewind.codeOf(response)) },
            onFailure = { message -> onCode(Rewind.codeOfError(message)) },
            watched = true,
        ) {
            put("user_message_id", target)
            put("dry_run", true)
        }
    }

    /**
     * Cut the conversation back to before [target] - that message and everything after it leave the
     * agent's memory - and/or put the files its tools changed since then back the way they were.
     *
     * The order is chosen so that a refusal touches nothing:
     * - the code is checked first (a dry run), so a code part that cannot be done stops the whole thing
     *   before a word is dropped;
     * - the conversation is cut next - it is the part with refusals no dry run can foresee;
     * - the files are put back last. Measured on 2.1.280: the copies survive the cut, so restoring them
     *   after it works, while the other way round a refused cut would leave the code rolled back under a
     *   conversation that still talks about it.
     *
     * A running turn is stopped by the cut itself (`interrupt_if_running`), and the CLI says nothing more
     * about that turn - no `result` ever comes. So the turn is ended here, AFTER [onOutcome] has run:
     * ending it says "idle", idle sends whatever was queued, and the queue belonged to the turn that was
     * just thrown away (see ClaudeSessionHub.rewind).
     *
     * [lastSeen] is the newest message the asking client has on screen - a later one it has not seen
     * stops the rewind rather than being dropped unread (see Rewind).
     */
    fun rewind(
        target: String,
        lastSeen: String?,
        conversation: Boolean,
        files: Boolean,
        onOutcome: (Rewind.Outcome) -> Unit,
    ) {
        if (!conversation) {
            // Code alone, under a conversation that carries on: not over a turn still writing files.
            if (busy) {
                onOutcome(Rewind.Outcome.Refused(Rewind.Refusal.BUSY, ""))
                return
            }
            previewRewind(target) { code ->
                if (code !is Rewind.Code.Ready) {
                    onOutcome(Rewind.Outcome.Refused(Rewind.Refusal.CODE, Rewind.detailOf(code)))
                    return@previewRewind
                }
                restoreFiles(target) { restored, detail ->
                    onOutcome(
                        if (restored) {
                            Rewind.Outcome.Done(false, "", Rewind.Files.RESTORED, code.files)
                        } else {
                            Rewind.Outcome.Refused(Rewind.Refusal.CODE, detail)
                        },
                    )
                }
            }
            return
        }

        if (!files) {
            cut(target, lastSeen, onOutcome) { prefill, report ->
                report(Rewind.Outcome.Done(true, prefill, Rewind.Files.SKIPPED, emptyList()))
            }
            return
        }

        previewRewind(target) { code ->
            when (code) {
                is Rewind.Code.Ready -> cut(target, lastSeen, onOutcome) { prefill, report ->
                    restoreFiles(target) { restored, detail ->
                        report(
                            Rewind.Outcome.Done(
                                conversation = true,
                                prefill = prefill,
                                files = if (restored) Rewind.Files.RESTORED else Rewind.Files.FAILED,
                                changed = if (restored) code.files else emptyList(),
                                filesDetail = detail,
                            ),
                        )
                    }
                }
                // Nothing to put back after all - the conversation still goes, which is what was asked.
                Rewind.Code.None -> cut(target, lastSeen, onOutcome) { prefill, report ->
                    report(Rewind.Outcome.Done(true, prefill, Rewind.Files.SKIPPED, emptyList()))
                }
                else -> onOutcome(Rewind.Outcome.Refused(Rewind.Refusal.CODE, Rewind.detailOf(code)))
            }
        }
    }

    /**
     * The conversation part. [then] gets the dropped message's text and the way to report the outcome -
     * so the files step after a cut can report once its own answer is in. Reporting ends the stopped turn
     * as well (see [rewind] for why after the report, and never before it).
     */
    private fun cut(
        target: String,
        lastSeen: String?,
        onOutcome: (Rewind.Outcome) -> Unit,
        attempt: Int = 0,
        then: (prefill: String, report: (Rewind.Outcome) -> Unit) -> Unit,
    ) {
        control(
            Rewind.CONVERSATION,
            onResult = { response ->
                when (val cut = Rewind.cutOf(response)) {
                    // A message written into this running turn sits unread in the CLI, and the CLI will not cut
                    // under it (see Rewind.waitsOnUnread). Stopped, the turn hands that message over as a turn of
                    // its own - written after the target, it goes with the rest on the next attempt, which
                    // stops that turn in its turn.
                    is Rewind.Cut.Refused if busy && attempt < CUT_ATTEMPTS && Rewind.waitsOnUnread(response) -> {
                        control("interrupt")
                        AppExecutorUtil.getAppScheduledExecutorService().schedule(
                            { cut(target, lastSeen, onOutcome, attempt + 1, then) },
                            CUT_RETRY_MS,
                            TimeUnit.MILLISECONDS,
                        )
                    }

                    is Rewind.Cut.Refused -> onOutcome(Rewind.Outcome.Refused(cut.refusal, cut.detail))
                    is Rewind.Cut.Done -> {
                        // Nothing that was sent or asked inside the dropped part is waited for any more: a
                        // message the delivery check would resend belongs to a turn that is gone, and so
                        // does a question the agent was holding open.
                        undelivered.forget()
                        awaitingPermission.clear()

                        then(cut.prefill) { outcome ->
                            // Asked before the answer: the answer may send what was queued since the press
                            // (see ClaudeSessionHub.rewind), and the turn that starts is not the one stopped.
                            val stopped = busy
                            onOutcome(outcome)
                            if (stopped) endTurn()
                        }
                    }
                }
            },
            onFailure = { message -> onOutcome(Rewind.Outcome.Refused(Rewind.Refusal.ofError(message), message)) },
            watched = true,
        ) {
            put("target_message_uuid", target)
            lastSeen?.let { put("last_seen_user_message_uuid", it) }
            // Stopped and cut in one go - asking the person to press Stop first is a step that buys nothing.
            put("interrupt_if_running", true)
        }
    }

    /** The files part: true when the CLI put them back, or false with its own words. */
    private fun restoreFiles(target: String, then: (Boolean, String) -> Unit) {
        control(
            Rewind.FILES,
            onResult = { response ->
                val restored = Rewind.restoredOf(response)
                then(restored == null, restored.orEmpty())
            },
            onFailure = { message -> then(false, message) },
            watched = true,
        ) { put("user_message_id", target) }
    }

    /**
     * Restarting the conversation's process while keeping the transcript.
     *
     * For MCP's sake: there is no other way to reconnect a server - the CLI has no subcommand of its
     * own for it (`claude mcp` can only list/add/remove), and the `/mcp` slash command does not run in
     * streaming mode at all, it exists only for the interactive terminal. At startup, though, the
     * process connects to every server itself, and the conversation comes up under the same
     * conversationId (see ClaudeLaunch) - to a person that looks exactly like reconnecting rather than
     * losing the context.
     *
     * Returns false when there was nothing to bring up: the conversation has not started yet, and the
     * servers will connect by themselves with the first message.
     */
    fun restart(): Boolean {
        if (handler == null) return false

        // The requests the old process leaves unanswered are answered once the next one is up: an answer
        // that set the tab's queue going in between would raise a process of its own beside it.
        val abandoned: List<AwaitedControls.Control>
        val started: Boolean
        synchronized(restarting) {
            abandoned = takeDown(goesOn = true)
            started = start() != null
        }
        answer(abandoned)
        return started
    }

    /** Held while [restart] swaps one process for the next - see [sendPrompt] and [terminated], which wait for it. */
    private val restarting = Any()

    /**
     * The processes this conversation took down itself.
     *
     * A set rather than the [stopRequested] flag beside it, because the flag belongs to the conversation
     * while the answer belongs to a process: [restart] kills one and starts the next in the same breath,
     * clearing the flag on the way, and the platform reports the first death only afterwards. Read then,
     * the flag says "nobody stopped anything" - and the feed gets a crash card for a restart that went
     * exactly to plan.
     *
     * Weak keys: a process that died and was never asked about must not be kept alive here by its own
     * funeral notice.
     */
    private val buried: MutableSet<OSProcessHandler> =
        // Synchronized because the two halves run on different threads: the kill comes from whoever asked
        // for it, the funeral from the platform's process listener.
        Collections.synchronizedSet(Collections.newSetFromMap(WeakHashMap()))

    /**
     * Those of [buried] the panel took down by itself while the conversation goes on: a restart, the idle sweep, a
     * move to another account. A message that goes with such a process is owed a word (see [sendPrompt]) - after
     * Force stop or a closed tab it is not, the person asked for exactly that, and nothing older is owed any more.
     */
    private val setAside: MutableSet<OSProcessHandler> =
        Collections.synchronizedSet(Collections.newSetFromMap(WeakHashMap()))

    /**
     * Whether what the process still says is passed on - see [mute]. Read on the thread that reads its output,
     * set on whoever closes the tab.
     */
    @Volatile
    private var muted = false

    /**
     * Nothing this conversation's process says from now on is passed on: its tab is closed, or holds another
     * conversation now. A process does not die at once, and its last lines arrive after the close under the
     * tab's id - into whatever the tab holds by then: the same tab opened again, a past conversation opened in
     * it, the statistics. A conversation that goes on in its tab under a new process is not muted (see
     * ClaudeSessions.close).
     */
    fun mute() {
        muted = true
    }

    /** A process's output fed by hand - for the tests, which raise no process. Its own goes by [Reading]. */
    internal fun heard(text: String) = lines.append(text)

    /**
     * Stopping the conversation entirely: the process is taken down, the context is lost. [goesOn] - it is only the
     * process that goes, by the panel's own decision, and the conversation goes on under the next one (see [setAside]).
     */
    fun stop(goesOn: Boolean = false) {
        val abandoned = takeDown(goesOn)
        // Even with no process standing, and only after looking for one: the panel may have taken it down a moment
        // before the person's stop, or be at it right now.
        if (!goesOn) {
            setAside.clear()
        }
        answer(abandoned)
    }

    /** [stop] without answering the watched requests it leaves - returned instead, for [restart] to answer. */
    private fun takeDown(goesOn: Boolean): List<AwaitedControls.Control> {
        val process = handler ?: return emptyList()
        stopRequested = true
        buried.add(process)
        // Before the conversation lets go of it: a write that finds it gone asks this next.
        if (goesOn) {
            setAside.add(process)
        }
        // Its own reading, cut off before the conversation stands without a process: from then on the next one may
        // be raised, and its reading is not this one's to let go of.
        reading.get()?.takeIf { it.process === process }?.let { output ->
            reading.compareAndSet(output, null)
            output.cut()
        }
        handler = null
        busy = false
        // There is nowhere left to deliver what was swallowed, and no reason to: the conversation with
        // its context is about to be gone.
        undelivered.forget()
        lines.reset()
        abandonAsides()
        val abandoned = awaitingControl.abandonWatched()
        awaitingControl.dropUnwatched()
        // There is no longer anyone or anything to answer the hanging questions with: the process that
        // asked them is about to be gone.
        awaitingPermission.clear()
        process.destroyProcess()
        return abandoned
    }

    /** Not [stop]: a move to another account disposes of this one too, and what it lost is still to be told. */
    override fun dispose() = answer(takeDown(goesOn = false))

    // --- Control channel ------------------------------------------------------

    /**
     * [id] is given from outside only by a caller that has to know it before the answer can arrive (see
     * [askAside]); [cancelOnTimeout] tells the CLI to stop working on a request we no longer wait for,
     * which matters only for one that costs something while it runs. A [watched] request is answered as
     * failed (AwaitedControls.PROCESS_ENDED) when the process goes before answering it - see AwaitedControls.
     *
     * [writeApart] has the request written off the caller's thread - first by whoever writes next (see [ahead]) - and
     * only if it still holds then (see [interrupt]); a request not written is not waited for either.
     */
    private fun control(
        subtype: String,
        onResult: (JsonObject) -> Unit = {},
        onFailure: (String) -> Unit = {},
        id: String = UUID.randomUUID().toString(),
        timeoutSeconds: Long = CONTROL_TIMEOUT_SECONDS,
        cancelOnTimeout: Boolean = false,
        watched: Boolean = false,
        writeApart: (() -> Boolean)? = null,
        request: JsonObjectBuilder.() -> Unit = {},
    ) {
        val process = handler ?: run {
            thisLogger().info("Control request $subtype skipped: no live session")
            onFailure(SideQuestion.NO_SESSION)
            return
        }

        awaitingControl.put(id, AwaitedControls.Control(onResult, onFailure, watched))

        // Without a timeout of its own a forgotten answer hangs this piece of the panel forever - the
        // same risk we already fixed for permissions, but here it concerns any control request: the
        // usage limits, a mode change, Stop.
        AppExecutorUtil.getAppScheduledExecutorService().schedule(
            {
                awaitingControl.take(id)?.let { control ->
                    if (cancelOnTimeout) handler?.let { cancelControl(it, id) }
                    control.onFailure("$subtype timed out")
                }
            },
            timeoutSeconds,
            TimeUnit.SECONDS,
        )

        val payload = buildJsonObject {
            put("request_id", id)
            put("type", "control_request")
            putJsonObject("request") {
                put("subtype", subtype)
                request()
            }
        }.toString()

        if (writeApart == null) {
            write(process, payload)
            return
        }

        // Put down before the caller is let go, so that what it says next goes in after it; written by a thread of its
        // own when nobody else writes first.
        val request = Ahead(process, payload, writeApart) { awaitingControl.take(id) }
        while (true) {
            val standing = ahead.get()
            // A request that no longer holds does not push out one that may - a Stop for a turn that has ended
            // meanwhile, over the stop a move to another account asked for the next one.
            if (handler !== process || !writeApart()) {
                request.dropped()
                return
            }
            if (ahead.compareAndSet(standing, request)) {
                if (standing == null) break
                // The one it takes the place of has a thread on its way to the lock already, and that one writes this.
                standing.dropped()
                return
            }
        }
        AppExecutorUtil.getAppExecutorService().execute { synchronized(writeLock) { writeAhead() } }
    }

    /** Asks the CLI to stop working on a request of ours - the answer then comes back as an error. */
    private fun cancelControl(process: OSProcessHandler, id: String) {
        write(
            process,
            buildJsonObject {
                put("type", "control_cancel_request")
                put("request_id", id)
            }.toString(),
        )
    }

    /**
     * A question beside the conversation - the panel's `/btw` (see SideQuestion): answered from its
     * context, with no tools, without stopping a turn in progress and without a word in the transcript.
     *
     * [id] is the client's name for it - progress and the answer are reported under it, and [cancelAside]
     * takes it. The same id asked again while the first is still out is asked once: a request repeated on
     * the way is still one question. [onEnd] is called exactly once, whatever the ending - an answer, a
     * cancel, a timeout, or the process going away under it.
     */
    fun askAside(
        id: String,
        question: String,
        history: List<SideQuestion.Exchange>,
        onProgress: (SideQuestion.Progress) -> Unit,
        onEnd: (SideQuestion.Answer) -> Unit,
    ) {
        val controlId = UUID.randomUUID().toString()
        val aside = Aside(controlId, onProgress, onEnd)
        // Put down before the request is written: the answer may be read back before control() returns.
        if (asides.putIfAbsent(id, aside) != null) return

        control(
            SideQuestion.SUBTYPE,
            id = controlId,
            timeoutSeconds = SideQuestion.TIMEOUT_SECONDS,
            cancelOnTimeout = true,
            onResult = { response -> if (asides.remove(id, aside)) onEnd(SideQuestion.answerOf(response)) },
            onFailure = { message ->
                if (asides.remove(id, aside)) {
                    val answer = SideQuestion.failureOf(message)
                    if (answer is SideQuestion.Answer.Failed) {
                        DiagnosticsLog.note(DiagnosticsLog.AGENT, "a side question was not answered (${answer.reason.wire})")
                    }
                    onEnd(answer)
                }
            },
        ) { SideQuestion.request(this, question, history) }
    }

    /** Stops a side question still out; its end is reported the ordinary way, as cancelled. */
    fun cancelAside(id: String) {
        val aside = asides[id] ?: return
        val process = handler ?: return
        cancelControl(process, aside.controlId)
    }

    /**
     * Every side question still out is told it will not be answered: the process that was to answer it
     * is going or gone. Without this one stands as "thinking" on screen until its timeout.
     */
    private fun abandonAsides() {
        for ((id, aside) in asides) {
            if (!asides.remove(id, aside)) continue
            awaitingControl.take(aside.controlId)
            runCatching { aside.onEnd(SideQuestion.Answer.Failed(SideQuestion.Reason.ENDED, AwaitedControls.PROCESS_ENDED)) }
                .onFailure { thisLogger().warn("Side question handler failed", it) }
        }
    }

    /**
     * Watched control requests the process left unanswered, told they will not be answered (see
     * AwaitedControls) - a rewind's dialog and its tab's queue wait on them. Off this thread, which may be
     * the process listener's or the one stopping it, neither of which should run a tab's queue.
     */
    private fun answer(abandoned: List<AwaitedControls.Control>) {
        if (abandoned.isEmpty()) return

        AppExecutorUtil.getAppExecutorService().execute {
            for (control in abandoned) {
                runCatching { control.onFailure(AwaitedControls.PROCESS_ENDED) }.onFailure { thisLogger().warn("Control failure handler failed", it) }
            }
        }
    }

    /** A side question's progress, handed to whoever asked it; anybody else's is nothing to us. */
    private fun noteAsideProgress(progress: SideQuestion.Progress) {
        val aside = asides.values.firstOrNull { it.controlId == progress.requestId } ?: return
        runCatching { aside.onProgress(progress) }.onFailure { thisLogger().warn("Side question progress handler failed", it) }
    }

    /**
     * The control channel's answers are not passed upwards: the panel draws the conversation, and this
     * is internal correspondence with the process.
     *
     * [from] is the process that said it - null for a line fed by hand (see [heard]).
     */
    private fun consume(line: String, from: OSProcessHandler? = null) {
        if (muted) return

        // A process this conversation took down (see [takeDown]) may still have lines on their way: its output is
        // handled apart from its reading (see [adopt]), and handling held up by a write catches up only once the
        // process is gone. What it said is a record and goes on like any other line - a move to another account
        // keeps it (see ClaudeSessions.close). What it no longer decides is the conversation's state: whoever took
        // it down has said the tab is free, and a turn it would start or end now is somebody else's.
        val retired = { from != null && from in buried }

        // Not an event, just something said into the shared output: nothing to parse, and the feed has
        // as little use for it as for stderr (see noteDiagnostic).
        if (!line.startsWith("{")) {
            noteDiagnostic(line)
            return
        }

        // An incoming request: not an answer to our own, but the agent's question to the panel - or that
        // same question taken back (see PermissionChannel.Incoming.Withdrawn). Which lines those are is
        // the channel's own knowledge - see PermissionChannel.mayBelong.
        if (PermissionChannel.mayBelong(line)) {
            val payload = runCatching { Json.parseToJsonElement(line).jsonObject }.getOrNull()
            val type = payload?.get("type")?.jsonPrimitive?.contentOrNull

            if (payload != null &&
                (type == PermissionChannel.CONTROL_REQUEST || type == PermissionChannel.CONTROL_CANCEL_REQUEST)
            ) {
                // Whatever it turns out to be goes to askPermission, the unreadable included: a request
                // nobody answers is a turn stopped forever, and the trace it leaves there is the only
                // explanation such a conversation ever gets. Not from a process taken down: nobody is left
                // there to take the answer.
                if (!retired()) askPermission(payload)
                return
            }
        }

        // A request still being worked on - a side question's "started" and its retries. Correspondence
        // with the process as much as the answer below, and kept out of the feed for the same reason: a
        // system line in the journal of a conversation nobody wrote into is a line about nothing.
        if (SideQuestion.isProgress(line)) {
            val progress = SideQuestion.progressOf(line)
            if (progress != null) {
                noteAsideProgress(progress)
                return
            }
        }

        if (line.contains("\"control_response\"")) {
            val response = runCatching {
                Json.parseToJsonElement(line).jsonObject["response"] as? JsonObject
            }.getOrNull()

            val id = response?.get("request_id")?.jsonPrimitive?.contentOrNull
            val control = id?.let { awaitingControl.take(it) } ?: return

            // A slip inside a control answer's handler must not bring down the stream's parsing: it is
            // shared with the conversation's events, and an exception thrown from here takes with it the
            // rest of the output not yet parsed - the panel loses a piece of the feed over a figure in
            // the corner.
            runCatching {
                if (response["subtype"]?.jsonPrimitive?.contentOrNull == "success") {
                    control.onResult(response["response"] as? JsonObject ?: JsonObject(emptyMap()))
                } else {
                    control.onFailure(response["error"]?.jsonPrimitive?.contentOrNull.orEmpty())
                }
            }.onFailure { thisLogger().warn("Control response handler failed", it) }
            return
        }

        // A turn's result is noticed before anything else and reported upwards in every case, whatever
        // becomes of the line itself further on (see onTurnEnded).
        val turnResult = AgentStream.isTurnResult(line)

        // And a turn's start by the very first sign of work: the turn could have begun without a send
        // of ours (see noteTurnActivity).
        if (!turnResult && !retired()) noteTurnActivity(line)

        try {
            consumeEvent(line)
        } finally {
            // Asked again after the line: the process may have been taken down while it was being handled.
            if (turnResult && !retired()) endTurn()
        }
    }

    /** The body of the parsing: everything after which the turn must be closed anyway - see [consume]. */
    private fun consumeEvent(line: String) {
        if (line.contains("\"type\":\"conversation_reset\"")) resetConversation(line)

        rememberTitle(line)
        rememberConversation(line)
        onEvent(line)
    }

    /**
     * The conversation's name, picked by the CLI itself.
     *
     * The event repeats many times over through the file with one and the same value, so it is passed
     * upwards only when it is genuinely new (see [lastSentTitle]).
     */
    private fun rememberTitle(line: String) {
        val title = AgentStream.aiTitle(line) ?: return
        if (title == lastSentTitle) return

        lastSentTitle = title
        onTitle(title)
    }

    /**
     * The conversation was wiped - /clear. The previous conversation is gone, and everything tied to it
     * has nothing to do with the new one.
     *
     * - The name: a conversation that has started over deserves a new one, even if the CLI happens to
     *   pick exactly the same string - otherwise the coincidence looks as though nobody renamed the tab
     *   at all (see [lastSentTitle]).
     * - The undelivered: looking for it in a wiped conversation's journal is meaningless, and failing to
     *   find it, the check would send it again - into an empty chat, without any context. The person has
     *   just wiped the conversation, and work they considered wiped along with it lands on them.
     * - The conversation's identifier: the new one the CLI sends inside this very event. Without it both
     *   the delivery checks would read the previous conversation's journal, and the tab would later
     *   resume the wrong conversation - not the one open in it.
     * - The continuation still to be confirmed: what comes up after a wipe is a new conversation, not the
     *   one asked for gone astray (see [rememberConversation]).
     */
    private fun resetConversation(line: String) {
        lastSentTitle = null
        titleAsked = false
        namedAs = null
        renamedByCommand = false
        continuing = null
        conversationEpoch += 1
        undelivered.forget()
        // The turn that was asking is gone along with the conversation, so its questions are unanswerable
        // - and a card still counted as "waiting" would swallow what the person writes onto it rather
        // than send it on (see the same reasoning at processTerminated).
        awaitingPermission.clear()
        NEW_CONVERSATION_ID.find(line)?.groupValues?.get(1)?.let {
            conversationId = it
        }
    }

    /** The turn has ended: the panel should clear its work. */
    private fun endTurn() {
        // Free before it is counted: a Stop that already sees the new count must not see this turn as still running
        // (see [interrupt]) - it would be taken for the next one's.
        busy = false
        turnsEnded.incrementAndGet()
        onTurnEnded()

        if (renameSent) {
            renameSent = false
            readRename()
        }

        // The end of a turn is the first moment anything can be said about what was sent: until then an
        // accepted message is indistinguishable from a swallowed one.
        startDeliveryCheck()
    }

    /**
     * A turn started on its own - without a send of ours.
     *
     * Two things start one: the CLI taking up a person's deferred message, and a background task
     * reporting that it has finished. Without this signal the panel would stand "free" for the whole of
     * such a turn: no spinner, the counter still, the answer typing itself out of nowhere.
     *
     * Two signs of it, and the order matters. The CLI announces such a turn before anything happens in
     * it (see AgentStream.isTurnAnnouncement) - that is the one that closes the gap: for the seconds
     * between a background task finishing and the agent's first word, a message sent from the panel
     * used to go into a turn nobody knew was running, and a slash command sent there was silently
     * dropped. The agent's own work is the second sign and the surer one: an announcement is a shape of
     * the CLI's protocol and may change, work cannot be anything else.
     */
    private fun noteTurnActivity(line: String) {
        if (AgentStream.isTurnAnnouncement(line)) {
            // The first announcement of a process is the process itself: it says the same thing when it
            // is woken for an MCP question, and a turn lit up by that would never be cleared. An
            // announcement inside a turn of ours is that turn's own - a conversation wiped by /clear
            // announces itself anew.
            val startedItself = announcedOnce && !busy
            announcedOnce = true
            if (!startedItself) return

            busy = true
            onTurnStarted()
            return
        }

        if (busy) return
        if (!AgentStream.isTurnActivity(line)) return

        busy = true
        onTurnStarted()
    }

    /**
     * Check whether the sent messages reached the conversation, and resend the lost ones.
     *
     * Why not straight away: the record of an accepted message appears in the conversation not at the
     * moment of sending but when the CLI takes it up - by measurement, a fraction of a second after the
     * previous turn ends. So we ask not once but several times, and give up only after the last
     * attempt.
     *
     * [watched] is a snapshot of what was waiting when the chain began, and from then on the chain
     * lives by it alone. A message sent in the middle of someone else's chain gets a chain of its own -
     * otherwise it would inherit a foreign attempt counter, that is, wait noticeably less than it
     * should for its record in the conversation, and go to the agent a second time simply because the
     * CLI had not managed to write it yet.
     */
    private fun scheduleDeliveryCheck(
        watched: List<PromptDeliveries.Delivery>,
        attempt: Int,
        delay: Long = DELIVERY_CHECK_DELAY_MS * attempt,
    ) {
        if (watched.isEmpty()) return

        AppExecutorUtil.getAppScheduledExecutorService().schedule(
            // The tick belongs on the scheduler, the work does not. Reading a conversation's file is
            // tens of megabytes of parsing, while this pool is a handful of threads shared with the Stop
            // button's watchdog, the permission mode switch and the usage polling - and the check runs
            // several times over on every end of a turn. Done here, all of those queue behind it: the
            // Stop looks stuck and the usage rings freeze on a long conversation. So the scheduler only
            // wakes up and hands the work on, the same way the token scan does (see
            // PanelUsage.refreshTodayTokens).
            { AppExecutorUtil.getAppExecutorService().submit { checkDeliveries(watched, attempt) } },
            delay,
            TimeUnit.MILLISECONDS,
        )
    }

    /**
     * A new chain of checks - over everything awaiting confirmation right now.
     *
     * Two chains rather than one, because the two kinds of message are decided by different looks and a
     * look is a whole conversation's file read off the disk - tens of megabytes on a working day, and
     * largest of all right after the `/compact` that was typed to make it smaller.
     *
     * Ordinary text is looked at early and repeatedly: its record appears a fraction of a second after
     * the turn ends, an early look settles it, and only its absence at the last look means a resend.
     *
     * A command is decided by the last look alone. Absence of a record says nothing about one - a known
     * command the CLI rewrites with tags, an unknown one it does not write down at all (see
     * PromptDelivery.verdict) - so the only thing any look can find is the `queued_command` record of a
     * command that was absorbed, and by the end of the turn that could have absorbed it, that record is
     * written. The two earlier looks could therefore only ever confirm what the third was going to say,
     * and they said it three times over for every command sent into a tab that was plainly idle. So one
     * look, taken where the chain of three would have arrived at the one that decides: the same grace
     * for a late record, a third of the reading.
     */
    private fun startDeliveryCheck() {
        val (commands, ordinary) = undelivered.snapshot().partition { PromptDelivery.isCommand(it.text) }
        scheduleDeliveryCheck(ordinary, attempt = 1)
        scheduleDeliveryCheck(commands, attempt = DELIVERY_ATTEMPTS, delay = COMMAND_LOOK_DELAY_MS)
    }

    private fun checkDeliveries(watched: List<PromptDeliveries.Delivery>, attempt: Int) {
        val conversation = conversationId

        val pending = undelivered.stillPending(watched)
        if (pending.isEmpty()) return

        // One pass over the file for the whole list at once: re-reading the conversation once per
        // waiting message is megabytes of reading over nothing.
        val lookup = PromptDelivery
            .arrived(workingDirectory, conversation, pending.map { PromptDelivery.Sent(it.text, it.sentAt, it.context) })

        // We could not look into the conversation at all - it is locked, it has just been rotated, or it
        // is not on disk yet. That says nothing about the messages, and treating it as "they are not
        // there" would resend a request that has already run. We look again while attempts remain, and
        // after that stay silent: a doubled `deploy` cannot be taken back, while a message that
        // genuinely vanished the person notices by the silence.
        if (lookup !is PromptDelivery.Lookup.Read) {
            thisLogger().warn("Could not read conversation $conversation to check delivery: not resending")
            if (attempt < DELIVERY_ATTEMPTS) scheduleDeliveryCheck(pending, attempt + 1) else undelivered.stopWatching(pending)
            return
        }

        // The verdict is per message rather than per lookup: one and the same record means different
        // things for a command and for ordinary text, and so does the absence of one (see
        // PromptDelivery.verdict).
        //
        // The last look is the one after the turn has ended, not merely the last attempt. A message
        // taken into a running turn is written into the conversation when the CLI shows it to the agent
        // - at its next step, which is a whole tool call away and may be a minute off. Judged before
        // that, an absorbed command looks like one that left no record, that is, like a command that
        // ran.
        val lastLook = attempt >= DELIVERY_ATTEMPTS && !busy
        val byVerdict = pending.indices.groupBy {
            PromptDelivery.verdict(pending[it].text, lookup.landed[it], lastLook)
        }

        val open = undelivered.settle(
            pending,
            byVerdict[PromptDelivery.Verdict.DELIVERED].orEmpty().map { pending[it] },
        )
        if (open.isEmpty()) return

        // Nothing can be said about these yet. While a turn is running we do not keep looking: nothing
        // is resent into a running turn anyway, and its end starts a chain of its own (see [endTurn]),
        // whereas attempts of our own would re-read a conversation's file - tens of megabytes of it -
        // for as long as the turn lasts.
        val waiting = byVerdict[PromptDelivery.Verdict.WAIT].orEmpty().map { pending[it] }.filter { it in open }
        if (waiting.isNotEmpty() && !busy && attempt < DELIVERY_ATTEMPTS) scheduleDeliveryCheck(waiting, attempt + 1)

        val missing = byVerdict[PromptDelivery.Verdict.LOST].orEmpty().map { pending[it] }.filter { it in open }
        if (missing.isEmpty()) return

        undelivered.resendLost(missing, isTurnRunning = { busy }, resend = ::resend)
    }

    /**
     * Send anew what the CLI swallowed.
     *
     * Blindly, a second time, we do not: if the repeat went missing too, the matter is not the known
     * race, and staying silent about it is worse than speaking up. At least then the person knows the
     * message was not carried out - rather than "I wrote something and nothing happened".
     */
    private fun resend(lost: PromptDeliveries.Delivery) {
        if (lost.repeat) {
            thisLogger().warn("Claude dropped a message twice: not resending again")
            onError("Claude didn't take your last message - send it again.")

            // The first resend declared a turn started (see below), and now nobody is going to end it:
            // the repeat vanished the same way the original did, so no result event will ever come.
            // Without this the panel keeps a spinner and a running counter until the IDE is restarted.
            endTurn()
            return
        }

        thisLogger().info("Claude dropped a message mid-turn: sending it again")

        // The turn begins not by a press in the panel but from here - the panel will not guess it by
        // itself and would go on standing free. But only if the message did go out: a process that
        // failed to come up and a broken channel start no turn, while the panel would be left with a
        // spinner and a running counter over the text of the error, and there would be nothing left to
        // clear them with.
        // Under the same name: it is the same message, and the card in the feed already carries that name.
        if (!sendPrompt(lost.text, lost.images, lost.context, repeat = true, uuid = lost.uuid)) return
        onTurnStarted()

        // The repeat gets a chain of checks of its own right away rather than waiting for the end of a
        // turn (see [endTurn]) that may never begin. A repeat swallowed just like the original starts
        // nothing and ends nothing: this chain is the only thing that will ever notice it.
        startDeliveryCheck()
    }

    /**
     * The agent asks permission for a tool call. We hand the question upwards and wait for the person:
     * answering is our duty, or the turn stands until the very end of the conversation.
     */
    private fun askPermission(payload: JsonObject) {
        when (val incoming = PermissionChannel.parse(payload)) {
            is PermissionChannel.Incoming.Permission -> {
                awaitingPermission[incoming.request.requestId] = incoming.request
                onToolPermission(incoming.request)
            }

            is PermissionChannel.Incoming.Withdrawn -> {
                // Nothing is written back: an answer to a question that has been taken back the CLI
                // discards, and the card that sent it would meanwhile have drawn a decision nobody acted
                // on. Forgetting it here is what lets the panel take the card off the screen - and what
                // lets a remark typed onto a plan afterwards travel as an ordinary message rather than
                // into a request that no longer exists (see SessionPermissions.awaited).
                awaitingPermission.remove(incoming.requestId)
                onPermissionWithdrawn(incoming.requestId)
            }

            is PermissionChannel.Incoming.Unsupported -> {
                // What we do not understand we refuse at once and out loud: silence here is not "missed
                // it" but a turn stopped forever.
                thisLogger().info("Unsupported control request from claude: ${incoming.subtype}")
                answerPermission(
                    incoming.requestId,
                    allow = false,
                    message = "The panel does not handle '${incoming.subtype}' requests.",
                )
            }

            // Neither a request number nor a request: there is literally nowhere to answer, and the
            // turn, if it was waiting for one, will go on waiting. The one useful thing to do here is
            // leave a trace: otherwise a conversation frozen for this reason looks stuck with no
            // explanation.
            null -> thisLogger().warn("Unanswerable control request from claude: $payload")
        }
    }

    /**
     * The person's answer to the agent: the conversation stands on this spot until it arrives.
     *
     * [extraInput] is appended to the call's arguments - that is how answers to a question with options
     * come back: the CLI expects them in the same `updatedInput`, in the `answers` field (see
     * ClaudeLaunch.ASK_TOOL).
     *
     * [remember] is "Always allow": along with the permission a rule travels, after which the CLI will
     * not ask about such a command again - neither the panel nor the terminal.
     */
    fun answerPermission(
        requestId: String,
        allow: Boolean,
        message: String = "",
        extraInput: JsonObject? = null,
        remember: Boolean = false,
    ) {
        val process = handler ?: return
        val request = awaitingPermission.remove(requestId)
        val input = request?.input ?: JsonObject(emptyMap())
        val updated = if (extraInput == null) input else JsonObject(input + extraInput)

        write(
            process,
            if (allow) {
                val rules = if (remember && request != null) {
                    PermissionChannel.rememberRules(request)
                } else {
                    JsonArray(emptyList())
                }
                PermissionChannel.allow(requestId, updated, rules)
            } else {
                PermissionChannel.deny(requestId, message)
            },
        )
    }

    /** Whether this conversation is waiting for an answer to such a request - otherwise there is nobody to answer. */
    fun isAwaitingPermission(requestId: String): Boolean = awaitingPermission.containsKey(requestId)

    /** What became of a line for the process (see [write]). */
    private enum class Written {
        IN,

        /** It broke on the way. Told to the person already, and the turn is ended. */
        FAILED,

        /** The process was taken down first. Nothing is told: what it means depends on whose line it was. */
        LEFT_BEHIND,
    }

    /**
     * A line into the process's input stream.
     *
     * Under a lock: several threads may write here at once - the interface one (a person's message),
     * the process one (an answer to a permission) and a background one (a resend of something lost, see
     * [resend]). Two lines that collide the CLI will not parse at all.
     *
     * Handling the failure, though, happens outside the lock, and that is no detail: [endTurn] reaches
     * both upwards, into the panel, and downwards, into the list of undelivered messages - and that list
     * may at the same moment be holding its own lock and waiting for a write (see
     * [PromptDeliveries.claim]). Two locks taken in different orders is a panel jammed for good, not
     * just an unlucky send.
     *
     * A write the agent is not taking holds the lock until the process goes, and what waited behind it then belongs
     * to a process taken down: it is not written at all.
     */
    private fun write(process: OSProcessHandler, payload: String): Written {
        val written = synchronized(writeLock) {
            writeAhead()
            if (handler !== process) return Written.LEFT_BEHIND

            runCatching {
                process.processInput.write((payload + "\n").toByteArray())
                process.processInput.flush()
            }
        }

        written.onFailure {
            // Taken down while this was going in - Force stop on a write the agent was not taking. Nothing broke
            // that the person did not ask for, and there is no turn of it to end: whoever took it down has said the
            // tab is free, and the turn begun since then, if any, is not this write's. A process the panel took down
            // by itself is the exception, and only for a message (see [sendPrompt]).
            if (handler !== process) return Written.LEFT_BEHIND

            onError("Failed to talk to claude: ${it.message}")
            // The write into the process did not go through - so there will be no answer from it
            // either: neither this turn nor its result. Without this the panel would be left with an
            // eternal "Claude is thinking" beside the message about the breakage itself.
            endTurn()
        }

        return if (written.isSuccess) Written.IN else Written.FAILED
    }

    /**
     * Under [writeLock]: the request put down to go in first (see [ahead]), if it is still wanted. A failure is not
     * told from here - the write after it tells it, or the process's own end, and its answer's wait says the rest.
     */
    private fun writeAhead() {
        val request = ahead.getAndSet(null) ?: return

        if (handler !== request.process || !request.wanted()) {
            request.dropped()
            return
        }

        runCatching {
            request.process.processInput.write((request.payload + "\n").toByteArray())
            request.process.processInput.flush()
        }
    }

    // --- Process diagnostics --------------------------------------------------

    /**
     * The process said something past the event stream: either stderr, or a stdout line that does not
     * parse as an event.
     *
     * Such things do not go into the feed. The CLI writes its libraries' warnings there too - about the
     * MCP token storage, about deprecated Node features and the like - while the conversation carries on
     * as if nothing happened. Showing them as an error means frightening a person with something they
     * did not break and cannot fix.
     *
     * But losing them is not an option either: if the process does die after all, these lines are the
     * only explanation of why. So we keep a tail and show it exactly at the moment it means something
     * (see [start]).
     */
    private fun noteDiagnostic(text: String) {
        val line = text.trim()
        if (line.isEmpty()) return

        thisLogger().info("claude said: $line")
        // Kept for a debug report too (see DiagnosticsLog): when the process does die, these lines are
        // the only account of why, and they are worth standing in the same column as everything else that
        // happened around them.
        DiagnosticsLog.note(DiagnosticsLog.STDERR, line)
        onDiagnostic(line)

        synchronized(diagnostics) {
            diagnostics.addLast(line)
            while (diagnostics.size > DIAGNOSTICS_KEPT) diagnostics.removeFirst()
        }
    }

    private fun diagnosticsTail(): String =
        synchronized(diagnostics) { diagnostics.joinToString("\n") }

    // --- Process --------------------------------------------------------------

    private fun start(): OSProcessHandler? {
        stopRequested = false
        // The previous process may have said things of its own before dying - that has nothing to do
        // with the new one, and explaining its future crash with someone else's words is dishonest.
        synchronized(diagnostics) { diagnostics.clear() }
        val executable = ClaudeExecutable.find()

        if (executable == null) {
            DiagnosticsLog.note(DiagnosticsLog.AGENT, "the claude executable was not found")
            onError("CLAUDE_NOT_FOUND")
            return null
        }

        // Which account pays for this conversation travels in the environment and nowhere else - never
        // in an argument, so the no-newline, no-quote rule ClaudeLaunch enforces is untouched.
        //
        // A refusal stops the launch. There is deliberately no fallback to the ordinary sign-in here: a
        // conversation that started on somebody else's subscription would run, answer and be billed
        // without anything looking wrong, and that is the one failure this must not have.
        val environment = ClaudeAccounts.getInstance().variablesFor(accountId, workingDirectory)

        if (environment == null) {
            DiagnosticsLog.note(DiagnosticsLog.ACCOUNTS, "a conversation was not started: its account would not resolve")
            onError("ACCOUNT_UNAVAILABLE")
            return null
        }

        // What this project's settings are read from, asked now rather than at construction - the screen
        // may have been visited while this conversation sat open.
        val sources = SettingSources.normalize(settingSources())

        // Silently dropped by a CLI too old to know the flag - and noted, because then the project's
        // settings ARE loaded after somebody asked for them not to be, and the only other trace of that
        // is a conversation behaving exactly as it did before.
        val passedSources = when {
            sources.isEmpty() -> sources
            ClaudeExecutable.supportsFlag(executable, SettingSources.FLAG) -> sources
            else -> {
                DiagnosticsLog.note(
                    DiagnosticsLog.AGENT,
                    "this claude does not know ${SettingSources.FLAG}: every settings layer is loaded",
                )
                SettingSources.ALL
            }
        }

        // A key checked into the repository beats the account chosen here, and the CLI says nothing about
        // it (see AccountOverride). Only for a named account: on the ordinary sign-in there are no two
        // answers to disagree, and a gateway configured in a repository is then simply how that project
        // is meant to run.
        if (accountId.isNotEmpty()) {
            // By what is actually being launched rather than by what was chosen: a CLI that dropped the
            // flag reads the repository's settings anyway, and that is exactly when the warning is owed.
            AccountOverride.namesIn(workingDirectory, passedSources)
                .takeIf { it.isNotEmpty() }
                ?.let { names ->
                    DiagnosticsLog.note(
                        DiagnosticsLog.ACCOUNTS,
                        "the project's settings outrank the chosen account: ${names.joinToString(", ")}",
                    )
                    onAccountOutranked(names)
                }
        }

        // A fork comes up off its source until its own conversation is on disk - afterwards it is a
        // conversation of its own, continued by its own id like any other. By the disk rather than by the id:
        // the CLI names a conversation the moment its process comes up, and a fork raised and put away again
        // before anybody spoke in it (the MCP screen wakes a process, the idle sweep puts it back) has an id
        // and no transcript - asked to resume that, the CLI refuses to start at all.
        val unborn = forkOrigin?.takeIf {
            conversationId?.let { id -> ClaudeHistory.transcriptFile(workingDirectory, id) } == null
        }
        val fork = unborn?.let { forkLaunch(executable, it) } ?: ForkPoint(null, null)
        val resumed = conversationId.takeIf { unborn == null }

        // Somebody else is writing this conversation - a terminal it was handed to, or one nobody told us about.
        // A second process now is two writers over one transcript (see [heldElsewhere]); the tab waits instead,
        // and is told so by whoever holds the hold.
        if (resumed != null && heldElsewhere(resumed, raised.toSet())) {
            DiagnosticsLog.note(DiagnosticsLog.AGENT, "a conversation was not started: a terminal holds it")
            return null
        }

        forkLaunched = unborn

        // What this launch is asking to continue - checked against what actually comes up (see
        // [rememberConversation]).
        continuing = resumed

        val commandLine = GeneralCommandLine(executable.absolutePath)
            .withParameters(
                ClaudeLaunch.arguments(
                    model = model,
                    effort = effort,
                    permissionMode = permissionMode,
                    conversationId = resumed,
                    forkFrom = fork.from,
                    allowBypassSwitch = ClaudeExecutable.supportsFlag(
                        executable,
                        ClaudeLaunch.ALLOW_BYPASS_FLAG,
                    ),
                    briefing = briefing,
                    settingSources = passedSources,
                    forkAt = fork.at,
                    promptSuggestions = suggestionsWanted &&
                        ClaudeExecutable.supportsFlag(executable, ClaudeLaunch.PROMPT_SUGGESTIONS_FLAG),
                ),
            )
            .withWorkingDirectory(workingDirectory?.let { Path.of(it) })
            // Over the account's own map, never instead of it: what the conversation needs on top of
            // whose credential it opens lives in ClaudeLaunch, beside everything else decided at launch.
            .withEnvironment(
                ClaudeLaunch.environment(
                    environment,
                    // The person's own `checkpoints` setting, read by the layers this project loads - a
                    // stream ignores it unless asked (see ClaudeLaunch.CHECKPOINTS_VARIABLE).
                    fileCheckpoints = ClaudeConfig.fileCheckpointing(workingDirectory, passedSources),
                ),
            )
            .withCharset(Charsets.UTF_8)

        val process = runCatching { OSProcessHandler(commandLine) }
            .onFailure {
                thisLogger().warn("Failed to start claude", it)
                DiagnosticsLog.note(DiagnosticsLog.AGENT, "claude would not start: ${it.message}")
                onError("Failed to start claude: ${it.message}")
            }
            .getOrNull() ?: return null

        return adopt(process)
    }

    /**
     * [process] becomes this conversation's process: what it says is heard, its end is noticed. Apart from [start]
     * so that the tests can hand it a process of their own (see AgentPipesTest) - the reading is the same one, and
     * the reading is what they check.
     */
    internal fun adopt(process: OSProcessHandler): OSProcessHandler {
        // What the process says is handled on a thread of its own, never on the one reading it (see [Reading]).
        val output = Reading(process)

        process.addProcessListener(
            object : ProcessListener {
                override fun onTextAvailable(event: ProcessEvent, outputType: Key<*>) {
                    when (outputType) {
                        ProcessOutputTypes.STDOUT -> output.add(event.text)
                        ProcessOutputTypes.STDERR -> noteDiagnostic(event.text)
                    }
                }

                // The platform tells the end once everything the process wrote has been read.
                override fun processTerminated(event: ProcessEvent) = output.end(event.exitCode)
            },
        )

        runCatching { process.process.pid() }.getOrNull()?.let(raised::add)
        onProcessStarted()
        startedAt = System.currentTimeMillis()
        announcedOnce = false
        namedAs = null
        renamedByCommand = false
        // A message that missed the last process may have marked a turn that never began (see [sendPrompt]).
        busy = false
        // Before it is heard from rather than after: its first line has to find it this conversation's process,
        // and an end that came first would have been written over by this line - a dead process taken for a live one.
        reading.set(output)
        handler = process
        process.startNotify()
        // Not a launch argument: the setting is JSON, and a quotation mark in an argument is cut off by
        // `cmd.exe` on Windows along with everything after it (see ClaudeLaunch). Written as the process's
        // first line instead, which the CLI takes before the first message (measured on 2.1.293).
        if (fastMode) sendFastMode(true)
        return process
    }

    /** [process] has ended - told after the last of what it said (see [adopt]). */
    private fun terminated(process: OSProcessHandler, exitCode: Int) {
        // Whether we killed this one ourselves - asked of the process rather than of the
        // conversation, and that is the whole point (see [buried]).
        val killedByUs = buried.remove(process)

        // A funeral for a process that has already been replaced: [restart] takes the old one
        // down and raises the next in the same breath, while the platform delivers this event
        // afterwards. Everything below belongs to the process standing here NOW - clearing
        // its handle would leave the conversation thinking it has none and raising a second.
        // Asked once a restart under way is over, for the reason a message is told of then (see [sendPrompt]).
        if (synchronized(restarting) { handler != null && handler !== process }) return

        handler = null
        busy = false
        // The side questions it was answering will not be answered now (see abandonAsides),
        // and nor will the requests somebody watches (see AwaitedControls).
        abandonAsides()
        answer(awaitingControl.abandonWatched())
        // What was undelivered went missing along with the process: raising a new one for
        // its sake is not what anyone expects from a conversation that has just crashed.
        // About the crash itself the panel is told separately, below.
        undelivered.forget()
        // The questions it was asking died with it. Said out loud, because whoever answers a
        // plan or a question card asks first whether the conversation is still waiting (see
        // PanelPermissions.awaited): left as "waiting", a remark typed onto a card after the
        // crash would be written into a process that is gone instead of being sent as an
        // ordinary message - that is, silently lost.
        awaitingPermission.clear()
        // We stopped it ourselves - this is not a crash, there is nothing to explain to the
        // user. But if the process died on its own, any card that was "running" at that
        // moment would otherwise hang like that forever.
        // Ours to explain only if nobody here took it down. `stopRequested` alone could not
        // say so: [restart] clears it the moment the next process starts, and this event for
        // the old one arrives after that - so a restart that went exactly to plan was drawn
        // in the feed as "Claude Code stopped unexpectedly (exit code 137)".
        if (!stopRequested && !killedByUs) {
            // Now everything the process said past the stream has become an error: the
            // conversation is gone, and there is nothing else left to explain it with.
            diagnosticsTail().takeIf { it.isNotEmpty() }?.let(onError)
            DiagnosticsLog.note(DiagnosticsLog.AGENT, "claude exited on its own (code $exitCode)")
            onCrashed(exitCode)
        }
        onFinished()
    }

    /**
     * One process's output, on its way to [consume].
     *
     * Handled on a thread of its own, never on the platform's thread that reads it. Handling a line may write into
     * the process - a turn's end lets the queue out (see ClaudeSessionHub.runQueued), and its message goes straight
     * in - and the agent does not take its input while it is busy writing output of its own. A write it could not
     * take held the reading, the agent stood writing into a pipe nobody emptied, and the two waited for each other
     * for good: on Windows, where a pipe holds 4 KB, a long queued message never reached the agent and the tab stood
     * "running" until the IDE was restarted. One thread per process keeps the lines in order, and its end is told
     * on the same thread, after them. Its own lines too, never glued to the next process's.
     */
    private inner class Reading(val process: OSProcessHandler) {
        private val handling = AppExecutorUtil.createBoundedApplicationPoolExecutor("Amazing Claude Code agent output", 1)

        /** The chunks handed over so far, and the last of them that went with a take-down - see [cut]. */
        private val received = AtomicLong()

        @Volatile
        private var cutThrough = 0L

        /** The chunk being handled, and the cut the lines were last started afresh after - the handling thread's alone. */
        private var chunk = 0L
        private var freshAfter = 0L

        private val lines = StreamLines { line ->
            // Cut off while this chunk was being handled: the rest of it goes with the process.
            if (chunk <= cutThrough) return@StreamLines
            // A process already replaced by the next one says nothing more here - the rule its end goes by.
            val current = handler
            if (current == null || current === process) consume(line, process)
        }

        fun add(text: String) {
            val number = received.incrementAndGet()

            handling.execute {
                val cut = cutThrough
                if (number <= cut) return@execute
                // The first chunk after a cut starts afresh: a line half put together before it went with the process.
                if (cut > freshAfter) {
                    lines.reset()
                    freshAfter = cut
                }
                chunk = number
                lines.append(text)
            }
        }

        fun end(exitCode: Int) = handling.execute {
            reading.compareAndSet(this@Reading, null)
            terminated(process, exitCode)
        }

        /**
         * The process is taken down: what it said up to now and was not handled yet goes with it. Handled as it came
         * in, the reading used to lose only the line half put together; handled apart, it can be lines behind, and
         * those would reach whatever the tab holds by now - a turn's end, a /clear. What it says after this is handled
         * as before (a move to another account keeps it, see ClaudeSessions.close). Nothing here waits for the
         * handling thread: it may be standing in a write.
         */
        fun cut() {
            cutThrough = received.get()
        }
    }

    /** What a fork's first launch is given - see [forkLaunch]. [from] null raises a conversation of nothing. */
    private data class ForkPoint(val from: String?, val at: String?)

    /**
     * Where this conversation forks from (see [origin]) - null for one that is no fork.
     *
     * Readable from outside for one reason: a fork nobody has spoken in yet owes its whole conversation to
     * its source, so a tab replaced under it - an account chosen, say - has to be raised as the same fork
     * again (see ClaudeSessions.moveTo), and the tab remembers it across a restart (see TabMemory.Tab).
     */
    val forkOrigin: ForkOrigin?
        get() = repinned ?: origin.value?.origin

    /** [forkOrigin] when it has been worked out already, without working it out - for a thread that must not read files. */
    val forkOriginIfKnown: ForkOrigin?
        get() = repinned ?: if (origin.isInitialized()) origin.value?.origin else null

    /** The message the fork was to stop at was not found, and it carries the whole conversation (see ForkOrigin.resolve). */
    val forkMissed: Boolean
        get() = origin.value?.missed == true

    /** The origin as a CLI too old to cut actually forked it - see [forkLaunch]. */
    @Volatile
    private var repinned: ForkOrigin? = null

    /** A fork launched and not yet named by its process - see [rememberConversation]. */
    @Volatile
    private var forkLaunched: ForkOrigin? = null

    /**
     * The source a fork comes up over, and the line of it the fork ends on - both fixed when the fork was made
     * (see ForkOrigin), for the whole conversation as much as for a cut one.
     *
     * A fork that carries nothing comes up as a conversation of its own. A CLI that does not know the flag that
     * cuts (see ClaudeExecutable.knowsHiddenOption) carries the source whole as it stands NOW, and the feed is
     * told so when a cut was asked for: a fork that quietly holds the turns the person forked to get away from
     * is the one outcome worse than an explained one. Its seam then moves to where the source really ended.
     */
    private fun forkLaunch(executable: java.io.File, origin: ForkOrigin): ForkPoint {
        val at = origin.at ?: return ForkPoint(null, null)
        if (ClaudeExecutable.knowsHiddenOption(executable, ClaudeLaunch.FORK_AT_FLAG)) return ForkPoint(origin.source, at)

        DiagnosticsLog.note(DiagnosticsLog.AGENT, "this claude cannot fork at a line: the fork carries the whole conversation")
        if (origin.cut) onError(ForkOrigin.WHOLE)
        val leaf = ClaudeHistory.transcriptFile(workingDirectory, origin.source)?.let(ForkOrigin::leafOf)
        repinned = origin.copy(cut = false, at = leaf ?: at)
        return ForkPoint(origin.source, null)
    }

    /** The conversation's identifier: without it there is no resuming it after a restart. */
    var conversationId: String? = resumeFrom
        private set

    /**
     * The conversation this process was asked to continue, until it has said which one it came up with.
     *
     * Only a plain continuation is watched: a branch is asked to fork off its parent and is supposed to
     * come back with an identifier of its own (see [rememberConversation]).
     *
     * Starts as the conversation this one was made to continue; [start] says it again, as what it actually asks.
     */
    @Volatile
    private var continuing: String? = resumeFrom

    /**
     * The agent sends the conversation's identifier in a system event. Parsing the whole stream for one
     * field is pointless - noticing it in the line is enough.
     *
     * The identifier it comes up with is also the only place the panel can catch a continuation that did
     * not happen. Asked to resume, the CLI either continues that very conversation or refuses to start
     * at all - so a process that comes up under a different identifier means the request never reached
     * it, whatever ate it on the way (a launch through a Windows batch wrapper did once, see
     * ClaudeLaunch.oneLine). Nothing about that is visible from the panel: the feed holds the replay it
     * drew itself, and only the agent knows it remembers none of it. So it is said out loud at least
     * into the diagnostics, which travel in a bug report.
     */
    private fun rememberConversation(line: String) {
        if (conversationId != null && !line.contains("\"subtype\":\"init\"")) return

        val match = SESSION_ID.find(line) ?: return
        val started = match.groupValues[1]

        // A new conversation or a fork's own. A continuation that came up under another identifier must not, by
        // that announcement alone, replace the tab's remembered link to the transcript it was asked to continue.
        val born = continuing == null && conversationId != started

        // Said once per process: the identifier arrives in every event, and the answer will not change.
        continuing?.takeIf { it != started }?.let {
            DiagnosticsLog.note(
                DiagnosticsLog.AGENT,
                "asked to continue a past conversation, but the CLI came up with a new one: " +
                    "its context is gone even though the feed shows it",
            )
        }
        continuing = null

        conversationId = started

        // A fork's conversation is born: what it came from is put down by its id, for the seam and for what
        // its transcript does not hold (see ForkBook). Once per launch - the id comes in every event.
        forkLaunched?.let { launched ->
            forkLaunched = null
            onForked(started, repinned ?: launched)
        }

        if (born) onConversationBorn()
    }

    /**
     * [context] - what the editor showed (see EditorContext) - goes as a block of its own after everything
     * the person wrote, rather than glued onto their text. Glued on, it would be their words as far as every
     * reader of the transcript is concerned: the title of the conversation in the history list is its first
     * text block (ClaudeHistory.firstText), the delivery check matches the text block by block
     * (PromptDelivery.match), and the name the model is asked for reads [text] alone. As a block of its own,
     * wrapped the way the CLI wraps its own notes to the model, each of them leaves it out by itself, and the
     * feed draws it as a line under the message rather than as something said (see feed/editorContext.ts).
     *
     * A slash command is the other way round: its images go before it. The CLI expands a command only when its
     * text is the last block of the message and starts with the slash itself (measured on 2.1.357) - with a
     * picture after it "/deploy" reached the agent as bare text, and the agent answered that it knew no such
     * skill.
     */
    internal fun userMessage(text: String, images: List<ImageAttachment>, context: String?, uuid: String?): String = buildJsonObject {
        val command = PromptDelivery.isCommand(text)

        put("type", "user")
        // The CLI files the message under this name rather than one of its own (see [sendPrompt]).
        uuid?.let { put("uuid", it) }
        putJsonObject("message") {
            put("role", "user")
            putJsonArray("content") {
                if (command) {
                    addImages(images)
                }
                addJsonObject {
                    put("type", "text")
                    put("text", if (command) text.trimStart() else text)
                }
                // The order is the CLI's own: the text with its [Image #N] placeholders comes first, and
                // after it the images' bytes in the order they were pasted in.
                if (!command) {
                    addImages(images)
                }
                if (context != null) {
                    addJsonObject {
                        put("type", "text")
                        put("text", context)
                    }
                }
            }
        }
    }.toString()

    private fun JsonArrayBuilder.addImages(images: List<ImageAttachment>) {
        for (image in images) {
            addJsonObject {
                put("type", "image")
                putJsonObject("source") {
                    put("type", "base64")
                    put("media_type", image.mediaType)
                    put("data", image.data)
                }
            }
        }
    }

    private companion object {
        val SESSION_ID = Regex("\"session_id\"\\s*:\\s*\"([^\"]+)\"")
        val NEW_CONVERSATION_ID = Regex("\"new_conversation_id\"\\s*:\\s*\"([^\"]+)\"")

        /**
         * The two effort names that are not levels: one asks for the model's own default, the other for
         * a level plus something besides it (see [effortSettings]). Everything else the panel offers is
         * the level itself, spelled as the CLI spells it.
         */
        const val EFFORT_AUTO = "auto"
        const val EFFORT_ULTRACODE = "ultracode"
        const val EFFORT_XHIGH = "xhigh"

        /** How long any control request is waited for before we give up ourselves. */
        const val CONTROL_TIMEOUT_SECONDS = 20L

        /**
         * A reconnect is answered only once the server is up or given up on, and the CLI gives a silent one thirty
         * seconds (measured on 2.1.358). It takes them one after another, so this is room for two: given up on
         * sooner, the person reads "timed out" from us instead of the reason from the CLI.
         */
        const val MCP_RECONNECT_TIMEOUT_SECONDS = 65L

        /**
         * A cut refused over an unread message is asked again after the turn is stopped (see [cut]) - this many
         * times, this far apart: the stopped turn's result and the turn the message becomes take a moment.
         */
        private const val CUT_ATTEMPTS = 3
        private const val CUT_RETRY_MS = 1500L

        /** How long after a `/rename`'s result its name is read back from the transcript - see [readRename]. */
        const val RENAME_READ_DELAY_MS = 300L

        /**
         * The step between delivery checks: the first after one such interval, the following ones
         * further apart (see [scheduleDeliveryCheck]). By measurement, the record of an accepted message
         * appeared in the conversation in under a second after the turn ended, so there is room to
         * spare here - and only a genuinely lost message pays for it.
         */
        const val DELIVERY_CHECK_DELAY_MS = 700L

        /** How many times we ask before considering a message lost. */
        const val DELIVERY_ATTEMPTS = 3

        /**
         * When a command's one look falls (see [startDeliveryCheck]).
         *
         * Where the chain of three would have arrived at the look that decides - 700 plus 1400 plus 2100
         * - so a record written late has exactly the grace it had before. Added up rather than written
         * down, because a number written down here would stay behind the first time either of the two
         * above is moved.
         */
        const val COMMAND_LOOK_DELAY_MS =
            DELIVERY_CHECK_DELAY_MS * DELIVERY_ATTEMPTS * (DELIVERY_ATTEMPTS + 1) / 2

        /**
         * How many last diagnostic lines are kept. The reason a process died is its last words, not the
         * whole conversation with it: dumping a long conversation's full stderr into the feed serves
         * nothing.
         */
        const val DIAGNOSTICS_KEPT = 20
    }
}
