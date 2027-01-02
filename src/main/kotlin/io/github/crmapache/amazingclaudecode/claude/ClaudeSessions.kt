package io.github.crmapache.amazingclaudecode.claude

import com.intellij.openapi.Disposable
import com.intellij.openapi.util.Disposer
import com.intellij.util.concurrency.AppExecutorUtil
import io.github.crmapache.amazingclaudecode.claude.accounts.ClaudeAccounts
import io.github.crmapache.amazingclaudecode.feedback.DiagnosticsLog
import io.github.crmapache.amazingclaudecode.scenario.ScenarioConversations
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.JsonObject

/**
 * One panel's set of conversations.
 *
 * There are several of them for two reasons: session tabs and side branches. Each branch has a process
 * of its own, so its context physically cannot leak into the main conversation - which is exactly what
 * the panel promises the user.
 */
internal class ClaudeSessions(
    private val workingDirectory: String?,
    private val parentDisposable: Disposable,
    private val onEvent: (sessionId: String, line: String) -> Unit,
    private val onError: (sessionId: String, message: String) -> Unit,
    /** The process said something past the event stream - see ClaudeSession.onDiagnostic. */
    private val onDiagnostic: (sessionId: String, message: String) -> Unit = { _, _ -> },
    private val onFinished: (sessionId: String) -> Unit,
    /** A conversation's process died on its own - the panel has something to close and explain. */
    private val onCrashed: (sessionId: String, exitCode: Int) -> Unit = { _, _ -> },
    /** The agent asks the panel for permission: until someone answers, the turn stands still. */
    private val onToolPermission: (sessionId: String, request: PermissionChannel.ToolPermission) -> Unit = { _, _ -> },
    /** The agent took its question back - see ClaudeSession.onPermissionWithdrawn. */
    private val onPermissionWithdrawn: (sessionId: String, requestId: String) -> Unit = { _, _ -> },
    /** An LLM picked the conversation's name by its first message - see ClaudeSession.onTitle. */
    private val onTitle: (sessionId: String, title: String) -> Unit = { _, _ -> },
    /** Whether this conversation still needs a name of its own - see ClaudeSession.titleWanted. */
    private val titleWanted: (sessionId: String) -> Boolean = { true },
    /** The name the person gave the tab by hand, if any - see ClaudeSession.ownTitle. */
    private val ownTitle: (sessionId: String) -> String? = { null },
    /** The CLI renamed the conversation itself by `/rename` - see ClaudeSession.onRenamed. */
    private val onRenamed: (sessionId: String, title: String) -> Unit = { _, _ -> },
    /** The turn ended - the panel should clear its work; see ClaudeSession.onTurnEnded. */
    private val onTurnEnded: (sessionId: String) -> Unit = {},
    /** The turn started on its own, without a send from the panel; see ClaudeSession.onTurnStarted. */
    private val onTurnStarted: (sessionId: String) -> Unit = {},
    /** A new conversation in the tab has just received its identifier; see ClaudeSession.onConversationBorn. */
    private val onConversationBorn: (sessionId: String) -> Unit = {},
    /**
     * Which of Claude Code's settings layers this project loads - see SettingSources.
     *
     * A question rather than a value, and asked at every launch: the setting belongs to the project and
     * is changed on a screen while conversations are already open (see ClaudeSession.settingSources).
     */
    private val settingSources: () -> String = { SettingSources.ALL },
    /**
     * The repository's settings outrank the account a conversation came up on, and these are the names
     * doing it - see ClaudeSession.onAccountOutranked.
     */
    private val onAccountOutranked: (sessionId: String, names: List<String>) -> Unit = { _, _ -> },
    /** A process of this conversation has just come up - see ClaudeSession.onProcessStarted. */
    private val onProcessStarted: (sessionId: String) -> Unit = {},
    /**
     * A conversation has just been born, and this is the effort it was born with.
     *
     * Said out loud because nobody else can say it later: the CLI never announces the effort and cannot
     * be asked about it (see ClaudeSession.setEffort), so a tab whose effort nobody has touched would
     * otherwise be drawn by whatever the setting holds NOW - that is, by a choice made in a neighbouring
     * tab after this conversation had already started on something else.
     */
    private val onBorn: (sessionId: String, effort: String, model: String, accountId: String, fast: Boolean) -> Unit =
        { _, _, _, _, _ -> },
    /**
     * A conversation is being stopped so that it can move to another account.
     *
     * Said out loud because the clients cannot tell: an interrupt the IDE issues looks to them exactly
     * like a turn that finished by itself, so the feed captioned it "Worked 3s", the finished sound
     * played and a push went to the phone about work nobody completed (see ClaudeSessionHub).
     */
    private val onMoveStopping: (sessionId: String) -> Unit = {},
    /**
     * The interrupt was not answered in time and the process is about to be taken down anyway.
     *
     * Everything it was holding dies with it: a permission card, a plan, a question with options. They
     * are pinned above the input field and nothing else would ever take them off it.
     */
    private val onMoveForced: (sessionId: String) -> Unit = {},
    /**
     * A live process is about to be replaced while nothing is being said in it.
     *
     * The quiet half of a move, and the half that used to go unannounced. A tab whose turn is running is
     * interrupted, and every client is told (see [onMoveStopping]); a tab standing idle is simply swapped,
     * and nobody hears a word - which is right about the turn and wrong about everything else the process
     * was holding. A workflow's fleet, a background subagent, a background command all outlive the turn
     * that started them and none of them outlives the process: forty agents launched an hour ago die on
     * the swap, and the cards for them went on ticking for the rest of the day, with a clock counting
     * against a CLI that no longer existed. That is the complaint this exists for.
     *
     * Fired for a renewal too (see [relaunchOn]): the account is the same on both sides of it, but the
     * process is not, and what dies is exactly the same.
     *
     * And for a restart (see [restart]), which is why it is no longer named after the move: adding an MCP
     * server takes the process down and puts it back up, and what that costs is not one bit different -
     * the same fleet, the same dev server, the same cards left ticking. It was announced on one road and
     * not on the other, and the difference between the two roads is nothing a person could see.
     */
    private val onProcessDropping: (sessionId: String) -> Unit = {},
    /**
     * The conversation has been replaced and stands ready on the account now chosen.
     *
     * The tab is idle from this moment, and on the forced path there is nobody else to say it: a message
     * queued while the old turn ran is waiting for exactly that word, and the only other thing that would
     * have said it - the old process dying - is deliberately ignored while the swap is in progress (see
     * [isMoving]). Every other way into a move has a caller that speaks a line later, so this is NOT
     * fired there: said twice, the queue drains twice.
     */
    private val onMoved: (sessionId: String) -> Unit = {},
    /**
     * A tab's process was replaced while the tab stood idle - a quiet move, a renewal, a restart - and the new
     * one is in the register now.
     *
     * Nobody speaks for the tab on these roads: no turn ended, so no status goes out. Yet this is the moment a
     * "carry on" can be owed - the background agents that died with the old process, a limit wait that the
     * move to another account has just ended (see [carryOns]).
     */
    private val onReplacedQuietly: (sessionId: String) -> Unit = {},
    /** What the panel owes a tab has changed - read it anew with [carryOnOf] (see CarryOns.onChange). */
    private val onCarryOnChanged: (sessionId: String) -> Unit = {},
    /**
     * Whether a tab's conversation is held by a terminal and may not be raised here now - see
     * terminal/TerminalDesk and ClaudeSession.heldElsewhere. [own] are the pids that conversation raised itself.
     */
    private val heldElsewhere: (sessionId: String, conversationId: String, own: Set<Long>) -> Boolean = { _, _, _ -> false },
) : Disposable {

    private val sessions = ConcurrentHashMap<String, ClaudeSession>()

    /**
     * What a conversation is to start on when it was not the settings that decided - see SessionLaunch.
     *
     * Written down when the tab is opened and read when its process is first raised, because those are
     * two different moments: an empty tab starts nothing, and the choice made in the request has to
     * survive until somebody writes into it.
     */
    private val launches = ConcurrentHashMap<String, SessionLaunch>()

    /**
     * The tabs holding a conversation that was a scenario run's main thread - see
     * [ClaudeLaunch.AFTER_SCENARIO_HEAD].
     *
     * Per TAB rather than per process, because a process is not the life of this: a tab put to sleep by
     * the idle sweep, a crash, a restart for an added MCP server and a move to another account all raise
     * a new one over the same transcript, and the role would come back with every one of them.
     */
    private val afterScenarioHead = ConcurrentHashMap.newKeySet<String>()

    /**
     * The same tabs, until the role has been lifted IN the conversation - see [releasedRole].
     *
     * Two sets rather than one because they answer at different moments and stop at different ones. The
     * system prompt above is said to every process this tab raises, for as long as it holds that
     * conversation; this is said once, inside the conversation, and then the transcript carries it
     * itself.
     */
    private val roleStillHeld = ConcurrentHashMap.newKeySet<String>()

    /** A restart waiting for the turn that was running when it was asked for - see [restart]. */
    private data class DeferredRestart(val processStartedAt: Long, val then: () -> Unit)

    private val pendingRestarts = ConcurrentHashMap<String, DeferredRestart>()

    /**
     * The pids every process of a tab has had, across the sessions it went through (see [ownPids]).
     *
     * Per tab rather than per session: a move to another account replaces the session outright, and the process
     * it took down is still alive for a moment while the new one comes up. Known only to the old session, it
     * would read as somebody else's process over the same conversation, and the tab would wait for itself.
     */
    private val tabPids = ConcurrentHashMap<String, MutableSet<Long>>()

    init {
        Disposer.register(parentDisposable, this)
    }

    fun prompt(
        sessionId: String,
        text: String,
        images: List<ImageAttachment> = emptyList(),
        /** What the editor showed, for the agent alone - see ClaudeSession.userMessage. */
        context: String? = null,
        /** The name the message goes in under - see ClaudeSession.sendPrompt. */
        uuid: String? = null,
    ) {
        // Before anything is said into it: a move this tab was asked to make and has not made yet
        // happens now, so the words below are billed to the account the person chose (see
        // [applyPendingAccount]).
        applyPendingAccount(sessionId)
        // And a restart it was asked for and has not made either - so that what is said below goes into
        // a process holding the servers as they stand now (see [applyPendingRestart]).
        applyPendingRestart(sessionId)
        session(sessionId).sendPrompt(releasedRole(sessionId, text), images, context, uuid)
    }

    /**
     * The first message into a tab continuing a run's main thread, with the role lifted above it.
     *
     * The system prompt alone does not do it, and that was measured rather than assumed: with
     * ClaudeLaunch.AFTER_SCENARIO_HEAD in the launch and nothing else, the agent refused the same
     * request three times over - "I do not write files in this role, a new run is needed". It is not
     * stubbornness but arithmetic: the transcript it comes up over is hundreds of kilobytes of being
     * told exactly that, every message ending in a demand for JSON, and one paragraph appended to the
     * system prompt is outvoted. Said as the last thing in the conversation, it is the most recent
     * instruction there, and it holds.
     *
     * Once. After this the transcript carries the release itself, so every later message - and every
     * later process over this conversation, from any door - reads it as part of the conversation.
     *
     * Ahead of the person's words rather than instead of them: the turn they asked for is the turn they
     * get. What the panel shows is their own message, because the echo has already gone out by now (see
     * ClaudeSessionHub.prompt) - the frame belongs to the agent, not to the screen.
     */
    private fun releasedRole(sessionId: String, text: String): String {
        if (!roleStillHeld.remove(sessionId)) return text

        /*
         * And the conversation goes back into the history with it. It was left out of that list as a
         * conversation of the plugin's rather than of anybody's (see ScenarioConversations), which it
         * was until this moment: somebody has now opened it in a tab of their own and written into it,
         * and what they write next is theirs. Hidden still, their own work would be reachable only
         * through the run it began as - and going on with something the run never did is the whole
         * reason that door is there.
         */
        sessions[sessionId]?.conversationId?.let { ScenarioConversations(workingDirectory).release(it) }

        return "${ClaudeLaunch.AFTER_SCENARIO_HEAD}\n\n$text"
    }

    /**
     * A branch off another conversation: the branch gets its transcript as it stands at this moment - to
     * the end, or to the message it was cut at (see ForkOrigin) - and an identifier of its own. Continuing
     * in the branch leaves the parent untouched, and if the parent has never answered yet, there is nothing
     * to branch off - we start an ordinary conversation.
     *
     * It starts on what the PARENT runs on - its model, its effort, its permission mode - rather than on
     * what the settings hold. The two disagree more often than it seems: every selector writes the
     * machine's default as well as changing its own tab, so a model picked in a neighbouring tab decided
     * what a fork made here started on. Carrying on the same conversation on another model and at another
     * effort is not what "fork" says on the button.
     *
     * The mode travels along for the same reason and with the same limit as the rest: it applies to this
     * conversation and writes nothing into the settings (see SessionLaunch), so an approved plan frees
     * the fork of the conversation it continues without deciding anything about the next tab opened from
     * "+".
     */
    fun branchFrom(
        parentId: String,
        branchId: String,
        /**
         * The parent's message the branch stops short of - everything before it, nothing from it on (see
         * ForkOrigin.resolve). Null for the whole conversation.
         */
        before: String? = null,
        /** The parent's name, for the seam in the branch's feed (see ForkOrigin.title). */
        title: String = "",
    ) {
        if (sessions.containsKey(branchId)) return

        val parent = sessions[parentId]
        // Field by field rather than one or the other: a request that names a model is still a fork, and
        // the effort and the mode it said nothing about are still the parent's. Written whole, the
        // request's silence would have meant "the settings decide", which is the one answer neither side
        // asked for. An empty field of the parent's means the same thing and is right there: that is what
        // a tab nobody has touched is itself running on.
        val chosen = launches[branchId] ?: SessionLaunch()
        launches[branchId] = SessionLaunch(
            model = chosen.model.ifEmpty { parent?.model.orEmpty() },
            effort = chosen.effort.ifEmpty { parent?.effort.orEmpty() },
            mode = chosen.mode.ifEmpty { parent?.permissionMode.orEmpty() },
            // The same conversation in another tab, and so at the same speed: fast mode was asked for this
            // conversation, and a fork of it is no new one (see SessionLaunch.fast).
            fast = chosen.fast ?: parent?.fastMode,
        )
        // The account does NOT travel with it, unlike the three above. A fork starts on the account
        // everything else on this machine is on: that is the whole of the rule now, and a fork of a tab
        // launched last week was the last thing still quietly beating it.

        sessions[branchId] = newSession(branchId, origin = originOf(parent, title, before)).also {
            Disposer.register(this, it)
        }
    }

    /**
     * Where a branch off [parent] forks from - worked out when first asked (see ClaudeSession.origin), which is
     * a moment after the press, on the thread playing the inherited history into the tab.
     *
     * A parent that is itself a fork nobody has spoken in yet has no transcript of its own: everything it holds
     * is its source's, up to its line, and a branch of it is a branch of that source - the whole of it at that
     * same line, or cut at a message inside it. A parent with neither a transcript nor a source has nothing to
     * branch off, and the branch starts an ordinary conversation.
     */
    private fun originOf(parent: ClaudeSession?, title: String, before: String?): Lazy<ForkOrigin.Resolved?> {
        if (parent == null) return lazyOf(null)

        return lazy {
            val book = ForkBook(workingDirectory)
            val transcript = { id: String -> ClaudeHistory.transcriptFile(workingDirectory, id) }
            val own = parent.conversationId?.takeIf { transcript(it) != null }
            val inherited = if (own == null) parent.forkOrigin else null

            when {
                own != null -> ForkOrigin.resolve(transcript, book::origin, own, title, before)
                inherited == null -> null
                before == null -> ForkOrigin.Resolved(inherited)
                else -> ForkOrigin.resolve(transcript, book::origin, inherited.source, inherited.title, before)
            }
        }
    }

    /**
     * A fork not born yet, brought back with its tab after a restart - the same fork, ending on the same line
     * (see TabMemory.Tab.forkOrigin), whatever has become of the tab it was made from.
     */
    fun restoreFork(sessionId: String, origin: ForkOrigin) {
        if (sessions.containsKey(sessionId)) return

        sessions[sessionId] = newSession(sessionId, origin = lazyOf(ForkOrigin.Resolved(origin))).also {
            Disposer.register(this, it)
        }
    }

    /**
     * Continuing a past conversation: it comes up with its own transcript.
     *
     * A past conversation opens in the tab it was chosen from (see App.resume), and that tab may
     * already hold a process of its own - with a transcript this tab no longer needs to continue.
     * Continuing the chosen conversation inside it is impossible: a conversation is given to a process
     * at launch. So the previous one is closed and a new one raised, exactly as when a tab is closed.
     */
    fun resume(sessionId: String, conversationId: String, wasScenarioHead: Boolean = false) {
        // Taken across the close on purpose. `close` drops an unspent choice, which is right when a tab
        // is abandoned and wrong here: this tab is being repurposed, and a choice made FOR this resume -
        // a model, an effort, a mode - would otherwise be wiped a line before it is read.
        val chosen = launches[sessionId]

        close(sessionId)
        chosen?.let { launches[sessionId] = it }
        // Written AFTER the close, which clears it: what the tab held before this has nothing to do with
        // what it is being given now, and a tab that once continued a head would otherwise go on lifting
        // a role from every conversation opened in it afterwards.
        if (wasScenarioHead) {
            afterScenarioHead.add(sessionId)
            roleStillHeld.add(sessionId)
        }

        sessions[sessionId] = newSession(sessionId, resumeFrom = conversationId).also {
            Disposer.register(this, it)
        }
    }

    /**
     * Every conversation in this project onto another account - the whole point of choosing one.
     *
     * A conversation cannot be told to change account: the CLI reads its credentials once, when the
     * process comes up. So each one is replaced the way a resume replaces it - a new process over the
     * same transcript - and everything else about it is carried across by hand, or the new process would
     * fall back to the machine's defaults and quietly change the model out from under the person.
     *
     * A tab whose turn is running is INTERRUPTED for it, the way Stop interrupts it, and moves on the
     * result that follows (see [pendingAccounts] and ClaudeSessionHub, onTurnEnded). A turn runs for
     * minutes, and a conversation billed all that time to the account the person has just left is not
     * what pressing Select says. Nothing written is lost by it: the CLI closes the interrupted call and
     * puts a "[Request interrupted by user]" line into the transcript, so the process raised on the new
     * account resumes onto everything that was said - and is then told to carry on, because that line is
     * all the agent sees of the stop, and it reads as the person's (see [carryOns]).
     *
     * Unless the account chosen is the one the tab is already on under another row - the CLI's own
     * sign-in holding the very account of an added row, which is what a merge leaves behind (see
     * ClaudeAccounts.sameAccount). Nobody is billed differently by that, so the turn is let finish and
     * the process is replaced after it, the way a renewal waits (see [relaunchOn]).
     *
     * A tab with no process at all is left alone: it has nothing to move, and whenever it does start it
     * reads the register itself - which by then says exactly this.
     */
    fun switchAllTo() {
        sessions.keys.toList().forEach(::moveTo)
    }

    /**
     * Every LIVE conversation of this account, raised again over its own transcript.
     *
     * Signing in a second time as an account already on the list does not double it: the new credential
     * drawer becomes the live one and the old one is deleted (see ClaudeAccounts.completeSignIn). A
     * process reads its credential once, at start, so the processes from before that go on pointing at a
     * drawer that no longer exists. They work for exactly as long as the token they are already holding
     * does, and then fail at a moment nobody connects with a sign-in that happened an hour ago.
     *
     * Only the live ones. A tab with no process has nothing pointing anywhere: it reads the register when
     * it starts, which by then names the new drawer - and raising it here would cost a birth announcement
     * to every client for a conversation that has not changed in any way.
     *
     * A turn in flight is NOT interrupted for this, and that is the difference from a move between
     * accounts: the money is going to the same subscription either way, so the honest thing is to let the
     * turn finish on the token it already holds and raise the process afterwards (see [moveTo] and
     * [applyPendingAccount]).
     */
    fun relaunchOn(accountId: String) {
        sessions.filterValues { it.accountId == accountId && it.isRunning }
            .keys.toList()
            .forEach { moveTo(it, renew = true) }
    }

    /**
     * The tab's turn died because the sign-in did: the next message comes up on a fresh process.
     *
     * A process reads its credential once, when it starts, so the one that met a refused refresh will
     * meet it again however the sign-in is repaired in the meantime - and repairing it is exactly what
     * the person is being offered beside the refusal (see ErrorItem.signIn in the panel). Nothing here
     * can tell whether they went through with it: `claude auth status` answers "signed in" for a token
     * that merely lies in the store, which is the very state this refusal leaves behind. So the process
     * is not renewed on a confirmation that cannot be had - it is renewed on the next message, which is
     * the moment the fresh credential is actually needed.
     *
     * The renewal itself is the road a repeated sign-in already travels (see [relaunchOn]): the same
     * account, the same transcript, a new process. Marked only while there is a session to mark - a tab
     * whose process is already gone raises its own on the next message anyway.
     */
    fun renewAfterSignIn(sessionId: String) {
        if (!sessions.containsKey(sessionId)) return
        pendingRenewals.add(sessionId)
    }

    /**
     * The account a conversation is to move onto once the turn it is in has been stopped.
     *
     * Kept beside the sessions rather than inside them: a session that is mid-turn is precisely the one
     * that will be replaced, and a note held by the thing being thrown away is a note that is lost.
     */
    private val pendingAccounts = ConcurrentHashMap<String, String>()

    /**
     * The tabs whose process has to be raised again on the account it is ALREADY on - see [relaunchOn].
     *
     * Apart from [pendingAccounts] because it is not a move and must not be read as one: nothing about
     * the subscription is changing, so there is no turn to interrupt and no deadline to arm. It only has
     * to happen before the conversation says anything else.
     */
    private val pendingRenewals = ConcurrentHashMap.newKeySet<String>()

    /**
     * The "carry on" each tab is owed - see CarryOns.
     *
     * An account switch's is marked at the interrupt rather than when the move lands, because the interrupt is
     * the fact. A switch changed back inside the eight seconds voids the move and not the stop: that has
     * already gone to the CLI, and the feed under the turn says "Stopped to switch account" all the same.
     *
     * Dropped by everything that ends what there was to carry on and runs through here: a rewind of the
     * conversation, the tab closed or given another conversation. A person's Stop or kill says no to the words
     * and keeps a limit's wait for the queue (see CarryOns.cancel). A person's own message drops it too, at the
     * hub, which is the one that knows a message of theirs from the panel's (see ClaudeSessionHub.deliverPrompt).
     */
    private val carryOns = CarryOns(onChange = { sessionId -> onCarryOnChanged(sessionId) })

    /** What this tab is owed now, settled - null when nothing is or it is not due yet (see CarryOns.take). */
    fun takeCarryOn(sessionId: String, now: Long = System.currentTimeMillis()): CarryOns.Owed? =
        carryOns.take(sessionId, now)

    /** The tabs whose "carry on" is due at [now] - see CarryOns.due. */
    fun dueCarryOns(now: Long): List<String> = carryOns.due(now)

    /** What this tab is owed, due or not - see CarryOns. */
    fun carryOnOf(sessionId: String): CarryOns.Owed? = carryOns.of(sessionId)

    /** The "carry on" the panel said last in this tab, while nobody else has spoken there since. */
    fun lastCarryOn(sessionId: String): CarryOns.Owed? = carryOns.lastSaid(sessionId)

    fun oweCarryOn(sessionId: String, owed: CarryOns.Owed) {
        // Only for a tab there is: a note about one closed a moment ago would be found by a tab opened under
        // the same id later.
        if (sessions.containsKey(sessionId)) carryOns.owe(sessionId, owed)
    }

    /** [next] in place of [read], only if [read] still stands - see CarryOns.replace. */
    fun replaceCarryOn(sessionId: String, read: CarryOns.Owed, next: CarryOns.Owed?): Boolean =
        carryOns.replace(sessionId, read, next)

    fun dropCarryOn(sessionId: String) {
        carryOns.drop(sessionId)
    }

    /** The person said no to the carry-on - see CarryOns.cancel. */
    fun cancelCarryOn(sessionId: String) {
        carryOns.cancel(sessionId)
    }

    /** A turn of this tab went through - see CarryOns.answered. */
    fun carryOnAnswered(sessionId: String) {
        carryOns.answered(sessionId)
    }

    /**
     * The deadline under a move that is waiting for a turn to stop.
     *
     * Keyed to the tab and checked against the account it was armed for: two switches in a row, or a
     * switch racing a turn that ends by itself, would otherwise leave a timer that force-kills a live
     * turn for a move nobody is making any more.
     */
    private val forcedMoves = ConcurrentHashMap<String, ScheduledFuture<*>>()

    /**
     * The tabs whose conversation is being replaced this instant.
     *
     * A move takes the old process down and puts a new one up, and the gap between those two is a real
     * moment on a real thread. Taking the process down ends its turn, which tells the panel the tab is
     * free, which sends whatever was queued into it - and there is nothing there to send it into: the
     * old conversation is gone from the register and the new one is not in yet, so the queue would raise
     * a bare third session of its own, on no transcript, and the message would go into that.
     */
    private val moving = ConcurrentHashMap.newKeySet<String>()

    /** Whether this tab is between its two processes right now - see [moving]. */
    fun isMoving(sessionId: String): Boolean = sessionId in moving

    /**
     * A conversation that was asked to move while it worked moves now.
     *
     * Called at the end of a turn (see ClaudeSessionHub, RESULT_MARKER) and again wherever a
     * conversation is about to live: a prompt, a wake, a restart. The end of a turn alone was not
     * enough, because a turn does not always end with one - a crashed process, a killed one, the
     * restart that reconnects an MCP server all leave the last word unsaid, and the note then waited
     * for a `result` that was never coming while the tab went on working, and being billed, on the
     * account the person had just left.
     */
    fun applyPendingAccount(sessionId: String) {
        forcedMoves.remove(sessionId)?.cancel(false)
        // A renewal left waiting by a turn that was running (see [relaunchOn]). Both can be outstanding
        // at once - a drawer replaced while a move was already waiting for the same turn - and one move
        // settles both: what it does is raise the process on whatever the register says now.
        val renew = pendingRenewals.remove(sessionId)
        // A move that was waiting for a turn is a move the clients have already been told about: the turn
        // was interrupted for it and [onMoveStopping] said so. A renewal has told them nothing - no turn
        // was taken from anybody - so it still owes them the word about what dies with the process.
        val told = pendingAccounts.remove(sessionId) != null
        if (!told && !renew) return

        moveTo(sessionId, renew = renew, told = told)
    }

    /**
     * One conversation onto the account chosen now.
     *
     * The account is read here rather than handed in, and that is deliberate: [newSession] reads it too,
     * a moment later, from the same place. Passed as an argument it would be a second opinion, and the
     * window between the two is exactly where a sibling IDE's switch lands (see ClaudeAccounts).
     */
    private fun moveTo(
        sessionId: String,
        force: Boolean = false,
        /**
         * Raise the process again even though the account is not changing - its credential drawer has
         * been replaced under it (see [relaunchOn]).
         */
        renew: Boolean = false,
        /**
         * The clients have already been told that this conversation is losing its process - because a
         * turn was interrupted for the move (see [onMoveStopping] and [onMoveForced]). Said twice, the
         * feed would carry two lines about one swap: an interrupted turn AND a dropped process.
         */
        told: Boolean = false,
    ) {
        val session = sessions[sessionId] ?: return
        val accounts = ClaudeAccounts.getInstance()
        val accountId = accounts.currentId

        if (session.accountId == accountId && !renew) {
            // Already where it should be, so any move still outstanding for it is void - and the deadline
            // under that move has to go with it. Left armed, it fired eight seconds later against a turn
            // that is still running: the cards it was holding were taken off the screen while the CLI
            // went on waiting for an answer nothing could supply, and every client was told the turn had
            // been stopped for a change that never happened. The way in is ordinary: press Select on
            // another account, change your mind inside the eight seconds, press Select on this one.
            forcedMoves.remove(sessionId)?.cancel(false)
            pendingAccounts.remove(sessionId)
            return
        }

        if (session.isBusy && !force) {
            // A renewal waits for the turn instead of taking it away, and the test is the account rather
            // than the flag: nothing is being billed anywhere it should not be - it is the same
            // subscription on both sides of this - so a turn stopped mid-sentence would cost the person
            // an answer to buy nothing at all. It runs on the token the process is already holding, and
            // the new drawer is waiting for the process after it (see [relaunchOn]).
            //
            // And "the account" is the subscription, not the row. A merge moves a tab off an added row onto
            // the CLI's own sign-in holding that very account (see AccountDesk.mergeTwin); the ids differ,
            // the bill does not, and a turn stopped for it - "Stopped to switch account" under work nobody
            // had touched - bought nothing either. It waits with the renewals: the row it is leaving is
            // gone, so the process after the turn has to come up over the drawer that stays.
            if (accounts.sameAccount(session.accountId, accountId)) {
                pendingRenewals.add(sessionId)
                return
            }

            // Asked to stop rather than waited out. A turn can run for minutes, and a conversation going
            // on being billed to the account the person has just left for that long is not what pressing
            // Select says - so the turn is interrupted exactly as the Stop button interrupts it, and the
            // move lands on the result that follows (see ClaudeSessionHub, onTurnEnded).
            //
            // The partial answer is not lost by it: the CLI closes the interrupted call and writes a
            // "[Request interrupted by user]" line into the transcript, so the process raised on the new
            // account resumes onto everything that was said.
            if (pendingAccounts.put(sessionId, accountId) == accountId) return

            // Nobody asked for this stop, so nobody will ask for the rest of the turn either: the work is
            // carried on by the panel once the tab stands on the new account (see [carryOns]).
            carryOns.owe(sessionId, CarryOns.Owed(CarryOns.Reason.ACCOUNT_SWITCH))
            onMoveStopping(sessionId)
            session.interrupt()
            armForcedMove(sessionId, accountId)
            return
        }

        forcedMoves.remove(sessionId)?.cancel(false)

        // The process is alive and about to be thrown away, and it is holding work that will not survive
        // it - see [onProcessDropping]. Only a live one: a tab that never started a process, or whose
        // process is already gone, has nothing to lose and nothing to announce. And only when nobody has
        // said it yet - see [told].
        if (session.isRunning && !told) onProcessDropping(sessionId)

        // Continued only if there is something to continue. The CLI mints an identifier the moment a
        // process comes up, before a single word has been said, and asking it to resume that identifier
        // fails outright - "No conversation found with session ID", exit code 1, on the person's first
        // message after choosing an account. The transcript on disk is what tells the two apart: a tab
        // that has said nothing has no file, and moves as the empty tab it is.
        val conversationId = session.conversationId
            ?.takeIf { ClaudeHistory.transcriptFile(workingDirectory, it) != null }

        // A fork nobody has spoken in yet has no transcript of its own, and everything it is about
        // belongs to its source: raised as an ordinary tab it would come up empty, which is the same
        // loss as a fork starting on the machine's defaults. And it ends where it was made to end: carried
        // whole, it would bring back the turns the person forked to get away from, and turns its feed
        // never showed.
        val origin = if (conversationId == null) session.forkOrigin else null

        val carried = SessionLaunch(
            // Clamped to what the account it is moving ONTO can actually run - see StartingChoice.clamp. Carried
            // whole, a tab left an account whose plan had the model and arrived at one whose plan does
            // not, looking perfectly well and dying on the next message.
            model = StartingChoice.clamp(accountId, session.model),
            effort = session.effort,
            mode = session.permissionMode.orEmpty(),
            // Asked for this conversation, so it moves with it. Whether the new account can serve it is the
            // CLI's to say - it needs that account's usage credits - and it says so on the next turn.
            fast = session.fastMode,
        )

        moving.add(sessionId)
        try {
            close(sessionId, goesOn = true)
            launches[sessionId] = carried

            sessions[sessionId] = newSession(
                sessionId,
                origin = lazyOf(origin?.let { ForkOrigin.Resolved(it) }),
                resumeFrom = conversationId,
            ).also {
                Disposer.register(this, it)
            }
        } finally {
            moving.remove(sessionId)
        }

        // A move that cut a turn short is spoken for by the end of that turn, or by the deadline under it (see
        // [onMoved]); every other one is not, and it may be exactly what a "carry on" was waiting for.
        if (!told) onReplacedQuietly(sessionId)
    }

    /**
     * What to do when the interrupt is never answered: take the process down and move anyway.
     *
     * A wall-clock deadline rather than the control request's own timeout, which measures something
     * else - the CLI answering "yes, I will interrupt" is explicitly not "the turn is over". Eight
     * seconds is the panel's own precedent for the same wait (STOP_GRACE_MS), and the wait exists at all
     * because a tab that cannot be stopped is a tab left on a subscription the person has walked away
     * from.
     *
     * Armed against the account it was asked for, so a second switch, or a turn that ends on its own in
     * the meantime, cannot leave a kill standing for a move that no longer exists.
     */
    private fun armForcedMove(sessionId: String, accountId: String) {
        forcedMoves.remove(sessionId)?.cancel(false)

        forcedMoves[sessionId] = AppExecutorUtil.getAppScheduledExecutorService().schedule(
            {
                forcedMoves.remove(sessionId)
                if (pendingAccounts[sessionId] != accountId) return@schedule
                pendingAccounts.remove(sessionId)

                DiagnosticsLog.note(DiagnosticsLog.AGENT, "a turn would not stop for an account change")
                // Whatever it was holding is about to die with it, and only this says so.
                onMoveForced(sessionId)
                moveTo(sessionId, force = true, told = true)
                // And only here: every other way into a move has a caller that speaks for the tab a line
                // later - the end of a turn sends the status itself, a prompt sends the message. Said
                // twice, the queue drains twice, and the second message is written into the turn the
                // first one has just started.
                onMoved(sessionId)
            },
            FORCED_MOVE_SECONDS,
            TimeUnit.SECONDS,
        )
    }

    /**
     * Which account this conversation's process runs on.
     *
     * A tab with no process yet answers with the account it WOULD start on rather than with the empty
     * string. Empty is not "nothing yet" here - it names the CLI's ordinary sign-in - so an untouched
     * tab used to claim the default account to every client, and the prompt-improve button and the
     * model catalogue asked about it too.
     */
    fun accountOf(sessionId: String): String =
        sessions[sessionId]?.accountId ?: ClaudeAccounts.getInstance().currentId

    /**
     * Bring a conversation up without sending anything into it - see [ClaudeSession.wake]. Needed by a
     * resumed conversation: it has something to say about itself from the first second, and only a live
     * process with its transcript can say it.
     */
    fun wake(sessionId: String) {
        applyPendingAccount(sessionId)
        applyPendingRestart(sessionId)
        sessions[sessionId]?.wake()
    }

    /**
     * The model a conversation opened from the history carries on at - its own, read off the transcript,
     * rather than the setting (see ClaudeSessionHub.resumeConversation for why). Only before the process
     * is up: a launch flag is all this is, and a running conversation changes its model by [setModel].
     * The setting is left alone on purpose: this is what the conversation was on, not a choice anybody
     * made for the next tab.
     */
    fun adoptModel(sessionId: String, model: String): String {
        // Nothing said is nothing to adopt: a transcript whose model could not be read leaves the
        // conversation on whatever it was born with, which is the setting's.
        if (model.isEmpty()) return sessions[sessionId]?.model.orEmpty()

        val session = sessions[sessionId] ?: return model
        // Clamped to what the account paying for it can run, and the answer is what was ACTUALLY adopted
        // so the caller tells the panel the truth. A transcript's model is a fact about the account it
        // used to run on, and since everything now runs on the account chosen today, that is regularly a
        // different one - a model it may have no access to at all (see StartingChoice.clamp).
        val adopted = StartingChoice.clamp(session.accountId, model)

        session.adoptModel(adopted)
        return adopted
    }

    /**
     * The person's answer to the agent's permission question. The conversation may already be gone -
     * then there is nobody to answer, and the question died along with the process.
     */
    fun answerPermission(
        sessionId: String,
        requestId: String,
        allow: Boolean,
        message: String = "",
        extraInput: JsonObject? = null,
        remember: Boolean = false,
    ) {
        sessions[sessionId]?.answerPermission(requestId, allow, message, extraInput, remember)
    }

    /**
     * Whether the conversation is waiting for an answer to this very request.
     *
     * A card in the feed outlives a process: the conversation may have been restarted (an MCP
     * reconnect, a mode change), and then the old question died along with the previous process - the
     * new one will not recognise an answer to it and will silently throw it away. We ask in advance, so
     * that instead of a silent loss we take the fallback path.
     */
    fun isAwaitingPermission(sessionId: String, requestId: String): Boolean =
        sessions[sessionId]?.isAwaitingPermission(requestId) == true

    /** Kill one of the conversation's tasks - see [ClaudeSession.stopTask]. */
    fun stopTask(sessionId: String, taskId: String, onFailure: (String) -> Unit = {}) {
        if (taskId.isEmpty()) return
        // The conversation is already gone - there is nothing to kill: its tasks went with it.
        sessions[sessionId]?.stopTask(taskId, onFailure)
    }

    /**
     * This conversation's MCP - status, sign-in, reconnect (see [ClaudeSession]).
     *
     * The conversation is brought up for this if it is still asleep: MCP servers live inside the
     * process, and a sleeping one simply has none - no status, and nothing to connect to. The terminal
     * behaves exactly the same way: `/mcp` there is asked of a running session.
     *
     * [ifRunning] is the exception, and the whole of it is about what raising one costs. A conversation
     * is not one process but the agent plus a copy of every MCP server configured on the machine -
     * measured in the sandbox: 8 processes and 554 MB for a tab nobody had written a word into, 16 and
     * 1.58 GB for two. The panel asks for this list on the way in, so that the screen behind the menu
     * opens on something ready; asked the ordinary way, that head start raised the entire conversation
     * before a single message, in every window, every time. So the head start is taken only where it is
     * free - out of a process that is already there - and everything that a person actually opens asks
     * the ordinary way.
     *
     * Nothing is reported when there is no process: an answer would have to invent a status for servers
     * that are genuinely not running. The panel's menu row then carries no count at all, which is the
     * truth, and opening the screen asks for real.
     */
    fun mcpStatus(
        sessionId: String,
        onResult: (JsonObject) -> Unit,
        onFailure: (String) -> Unit = {},
        ifRunning: Boolean = false,
    ) {
        if (ifRunning) {
            // Never through [awake]: a process gone between the look and the call would be raised by it.
            sessions[sessionId]?.takeIf { it.isRunning }?.requestMcpStatus(onResult, onFailure)
            return
        }

        awake(sessionId).requestMcpStatus(onResult, onFailure)
    }

    fun mcpAuthenticate(
        sessionId: String,
        server: String,
        onResult: (JsonObject) -> Unit,
        onFailure: (String) -> Unit = {},
    ) {
        awake(sessionId).authenticateMcp(server, onResult, onFailure)
    }

    fun mcpReconnect(
        sessionId: String,
        server: String,
        onResult: (JsonObject) -> Unit,
        onFailure: (String) -> Unit = {},
    ) {
        awake(sessionId).reconnectMcp(server, onResult, onFailure)
    }

    /** A conversation that definitely has a process: we start one and wake it if need be. */
    private fun awake(sessionId: String): ClaudeSession = session(sessionId).also { it.wake() }

    /**
     * A question beside the conversation - see [ClaudeSession.askAside].
     *
     * The conversation is brought up for it, as for MCP: the answer comes out of the context the process
     * holds, and a sleeping one holds none. Woken from the history, it answers from the transcript it
     * loads at start (checked live on 2.1.280: the code word from a resumed conversation came back with
     * no turn in between).
     */
    fun askAside(
        sessionId: String,
        id: String,
        question: String,
        history: List<SideQuestion.Exchange>,
        onProgress: (SideQuestion.Progress) -> Unit,
        onEnd: (SideQuestion.Answer) -> Unit,
    ) {
        awake(sessionId).askAside(id, question, history, onProgress, onEnd)
    }

    /**
     * What restoring the code to before a message would put back - see ClaudeSession.previewRewind. A
     * sleeping tab is woken for it: the answer is the process's, and the rewind it is the first step of
     * needs the process anyway.
     */
    fun previewRewind(sessionId: String, target: String, onCode: (Rewind.Code) -> Unit) {
        awake(sessionId).previewRewind(target, onCode)
    }

    /** Cut a conversation back and/or put its files back - see ClaudeSession.rewind. */
    fun rewind(
        sessionId: String,
        target: String,
        lastSeen: String?,
        conversation: Boolean,
        files: Boolean,
        onOutcome: (Rewind.Outcome) -> Unit,
    ) {
        // What was to be carried on is about to be cut back with the rest, or kept by somebody who has just
        // shown they are here and deciding (see [carryOns]).
        if (conversation) carryOns.drop(sessionId)
        awake(sessionId).rewind(target, lastSeen, conversation, files, onOutcome)
    }

    /** Nothing to cancel in a conversation that is gone: its questions went with it, already answered as such. */
    fun cancelAside(sessionId: String, id: String) {
        sessions[sessionId]?.cancelAside(id)
    }

    /**
     * Interrupting a turn: the conversation stays alive, unlike closing the session.
     *
     * The person's Stop - a move interrupts the session itself (see [moveTo]) - so whatever the panel was
     * going to carry on here is now stopped by somebody who meant it (see [carryOns]).
     */
    fun interrupt(sessionId: String, onTimeout: () -> Unit = {}) {
        carryOns.cancel(sessionId)
        // The conversation is already gone - the panel will show it as free anyway, nothing to explain.
        sessions[sessionId]?.interrupt(onTimeout = onTimeout)
    }

    fun stop(sessionId: String) {
        carryOns.cancel(sessionId)
        sessions[sessionId]?.stop()
    }

    /**
     * Every conversation with a live process, and when that process came up.
     *
     * For the idle sweep (see IdleSleep): the moment is the fallback for a conversation whose status has
     * never changed - a process raised to answer about MCP servers and left alone has no turn behind it
     * and therefore no other moment to count from.
     *
     * Sessions the scenarios run are not here and cannot be: a run's head and its cards build their own
     * ClaudeSession outright rather than through this register (see ScenarioEngine.openHead). A head
     * spends a whole run silent between cards, so anything sweeping by "left alone" would have taken it -
     * and the run with it.
     */
    fun liveSince(): Map<String, Long> =
        sessions.filterValues { it.isRunning }.mapValues { (_, session) -> session.startedAt }

    /**
     * Give a conversation's process back, keeping the conversation.
     *
     * The same [stop] underneath, named apart because the two mean different things to everything that
     * watches: a stop is a person ending a conversation, this is the machine tidying up behind one
     * nobody is using. The transcript stays on disk and the identifier stays here, so the next message
     * raises the process again with `--resume` and the whole of what it knew (see ClaudeSession.start).
     *
     * [stillIdle] is asked here, at the last moment, and it is the whole reason this is not a bare
     * [stop]. The sweep reads the conversation on one thread and takes the process down on another, and
     * between the two a turn can begin: a background task reporting back starts one of the CLI's own
     * accord (see AgentStream.isTurnAnnouncement), and a message can arrive from a phone. Asking only
     * "is the process alive" answers the wrong question - it is alive precisely because somebody has
     * just spoken in it, and the turn would be killed on its first words with nothing said: the panel
     * counts the death as requested, so there is no crash line and no sound, only an answer that never
     * came.
     *
     * The turn is asked of the session itself rather than through the caller's picture of it: [isBusy]
     * is raised by the write and by the CLI's own announcement, both of them before the status this
     * conversation reports outwards. What remains after this is the moment between the last look and the
     * kill, and what falls into it is a message that has not been written yet - and that raises the
     * process again by itself (see ClaudeSession.sendPrompt, which starts one when the handler is gone).
     *
     * False means there was nothing to take: the process had already gone, or the conversation turned
     * out not to be idle after all.
     */
    fun sleep(sessionId: String, stillIdle: () -> Boolean): Boolean {
        val session = sessions[sessionId] ?: return false
        if (!session.isRunning) return false
        if (session.isBusy) return false
        if (!stillIdle()) return false

        session.stop(goesOn = true)
        return true
    }

    /**
     * Restarting a conversation's process without losing the transcript - an added or removed MCP server
     * is read at launch and reaches a conversation no other way (see ProjectCatalog.addMcp). False means
     * there was no process: there is nothing to connect to yet.
     *
     * Announced exactly as a swap is, and for exactly the same reason (see [onProcessDropping]). A
     * restart is a swap by another name: the old process is thrown away with everything living inside
     * it - a review's fleet, a background subagent, the dev server the agent raised - and a person who
     * added a server from the MCP screen has no way of knowing any of that happened. On the move's road
     * this was fixed; on this one the same loss went on being silent, and silent in three ways at once:
     * the cards kept ticking against a CLI that was gone, the counts of that work stayed standing in the
     * conversation's snapshot for good (so the phone's "the work is done" fell quiet for that tab and the
     * idle sweep stopped taking its process back - see SessionSnapshot.pendingAgents and pendingCommands),
     * and a question card pinned over the input field went on promising an answer nobody could give.
     */
    fun restart(sessionId: String, then: () -> Unit = {}): Boolean {
        // A restart takes the process down and puts it back up, which is what a move does as well - so
        // an outstanding move is honoured here rather than undone by a process coming back on the
        // account it was asked to leave. Nothing to bring up afterwards is an honest "false": the
        // servers connect by themselves with the first message.
        applyPendingAccount(sessionId)

        // Nothing to restart, and the one who asked still wants their answer: the MCP screen questions
        // the process next, and a tab with none raises one for that question anyway - holding the word
        // back here would leave the screen showing the list from before the change.
        val session = sessions[sessionId] ?: run { then(); return false }

        // A turn is running: it waits. Taking the process now costs the answer being written, and
        // nothing about an added server asks for that - a server is read at launch, so the turn already
        // running could not have used it however fast we were. The same reasoning as a renewal on the
        // account already in use (see [relaunchOn]), and the same waiting room next to it.
        if (session.isBusy) {
            pendingRestarts[sessionId] = DeferredRestart(session.startedAt, then)
            return true
        }

        return restartNow(sessionId, session, then)
    }

    /**
     * Every live conversation of this project, raised again over its own transcript.
     *
     * For a change that a process can only read at launch and that belongs to the project rather than to
     * one tab: which of Claude Code's settings layers are loaded (see SettingSources). Left to the next
     * launch, the choice would look like a setting that does nothing - the tabs already open are exactly
     * the ones somebody has just been watching talk to the wrong gateway.
     *
     * Through [restart], so a running turn is not cut short: the layers are read when a process starts,
     * so the turn in flight could not have used the new choice however fast we were.
     *
     * Only the live ones, as in [relaunchOn]: a tab with no process reads the setting when it raises one,
     * and touching it here would cost every client a birth announcement for a conversation that has not
     * changed.
     */
    fun restartAll() {
        sessions.filterValues { it.isRunning }.keys.toList().forEach { restart(it) }
    }

    /**
     * The restart a running turn was holding - see [restart].
     *
     * Applied at the end of a turn and wherever a conversation is about to live, exactly as a waiting
     * move is (see [applyPendingAccount]), because a turn does not always end by saying so: a process
     * that crashes or is killed leaves the last word unsaid.
     *
     * Which process was waited for is part of the note, and that is what keeps a stale one harmless.
     * The process may be gone by now - it crashed, it was stopped, an account was chosen - and whatever
     * came up in its place read the config when it started, so there is nothing left to restart. Fired
     * blindly, the note would take down a process that had done nothing wrong, and with it a fleet or a
     * dev server raised long after the server was added.
     */
    fun applyPendingRestart(sessionId: String) {
        val waiting = pendingRestarts.remove(sessionId) ?: return
        val session = sessions[sessionId]
        val owed = session != null &&
            stillOwed(session.isRunning, session.startedAt, waiting.processStartedAt)

        if (!owed) {
            waiting.then()
            return
        }

        restartNow(sessionId, session, waiting.then)
    }

    private fun restartNow(sessionId: String, session: ClaudeSession, then: () -> Unit): Boolean {
        // Asked after the move above, not before: that one may have replaced the process already and
        // said so, and the process standing here now is the one about to be thrown away.
        if (session.isRunning) onProcessDropping(sessionId)

        val raised = session.restart()
        // Whoever asked for the restart is told at the moment it happens rather than at the moment it
        // was asked for: the MCP screen questions the process next, and questioning the one that is
        // being replaced answers with the very list the person has just changed.
        then()
        // And the agents that worked in the background are gone with the old process (see [onReplacedQuietly]).
        onReplacedQuietly(sessionId)

        return raised
    }

    /** Whether the process is alive right now - without creating one, unlike [session]. */
    fun isRunning(sessionId: String): Boolean = sessions[sessionId]?.isRunning == true

    /** The pids of the processes this tab has raised, in every session it has had - see ConversationHolders.holderOf. */
    fun ownPids(sessionId: String): Set<Long> = tabPids[sessionId].orEmpty() + sessions[sessionId]?.ownPids.orEmpty()

    /**
     * Which of Claude Code's settings layers this project's conversations come up with now - for a launch that
     * is not one of ours (see terminal/TerminalDesk), which has to come up the way the tab's would.
     */
    fun settingSourcesNow(): String = SettingSources.normalize(settingSources())

    /**
     * A conversation with a turn running right now - any of the tabs.
     *
     * This is for the subscription usage: it is shared across the whole account, and any process will
     * answer about it, but only a working one answers meaningfully - a process learns the fresh share
     * from the server's answers to its own requests. Asking the main tab specifically would be a miss:
     * the work may be happening in any of them.
     */
    fun busySession(): String? = sessions.entries.firstOrNull { it.value.isBusy }?.key

    /**
     * The mode applies at once, to the very next tool calls, and to THIS conversation alone. The
     * conversation is started for this even if it does not exist yet: a chosen mode must survive the
     * moment before the first question, or the process would come up with the ordinary one.
     *
     * Nothing is saved here, on purpose. "What I work in right now" and "what new tabs start in" are
     * two different questions, and one control cannot answer both: a mode picked for one tab would
     * become the starting mode everywhere - every other tab, every other project, every launch from
     * then on - with nothing said about it. The second question has a control of its own now, in the
     * header's menu (see ClaudePanel's "setDefaultMode").
     */
    fun setPermissionMode(sessionId: String, mode: String, onApplied: (ClaudeSession.ModeChange) -> Unit) {
        session(sessionId).setPermissionMode(mode, onApplied)
    }

    /**
     * The mode this conversation is genuinely in right now - null when it has no process and no chosen
     * mode of its own yet.
     *
     * Asked rather than taken from the saved preference, because the two are allowed to disagree: after
     * a plan is approved, the tab it was approved in works without questions while the setting stays as
     * the person left it (see [setPermissionMode]). Without creating a conversation, unlike [session]:
     * this is a question about one, not a reason to start one.
     */
    fun permissionMode(sessionId: String): String? = sessions[sessionId]?.permissionMode

    /** The transcript this conversation is filed under, once the CLI has named one - see ClaudeHistory. */
    fun conversationIdOf(sessionId: String): String? = sessions[sessionId]?.conversationId

    /**
     * Where this tab's conversation forks from (see ForkOrigin) - worked out now if nobody has yet, so not for a
     * thread that must not read files; null for a tab that is no fork.
     */
    fun forkOrigin(sessionId: String): ForkOrigin? = sessions[sessionId]?.forkOrigin

    /** The same, only when it is known already - see ClaudeSession.forkOriginIfKnown. */
    fun forkOriginIfKnown(sessionId: String): ForkOrigin? = sessions[sessionId]?.forkOriginIfKnown

    /** The fork was to stop at a message its source does not hold, and carries the whole conversation instead. */
    fun forkMissed(sessionId: String): Boolean = sessions[sessionId]?.forkMissed == true

    /**
     * The name the person gave the tab, into the conversation behind it - see ClaudeSession.rename.
     *
     * Without creating a conversation, unlike [session]: a tab nobody has written into has no transcript
     * to name, and its conversation takes the name with the first message (see ClaudeSession.ownTitle).
     */
    fun rename(sessionId: String, title: String) {
        sessions[sessionId]?.rename(title)
    }

    /**
     * The model and the effort. The choice is remembered: new conversations will start with it.
     *
     * The conversation is started for this even if it does not exist yet - as with the permission mode:
     * a choice made on an empty panel, before the first message, has to survive the launch rather than
     * be lost silently just because the process is not up. No process needs raising for it: a sleeping
     * conversation simply remembers the choice and starts with it (see ClaudeSession.setModel).
     */
    fun setModel(
        sessionId: String,
        model: String,
        /**
         * Whether this also becomes what the NEXT tab starts on.
         *
         * False for a choice made over the wire (see SessionCommands): from a phone the promise is
         * about the conversation on screen and nothing else, and writing the machine's settings from a
         * sofa would decide the shape of work somebody is about to begin at the keyboard.
         */
        remember: Boolean = true,
        onApplied: (ClaudeSession.ModelChange) -> Unit = {},
    ) {
        session(sessionId).setModel(model) { change ->
            // We remember only what the agent genuinely took - as with the permission mode. Writing the
            // wish down straight away would leave a rejected model in the settings forever: every next
            // tab would go into its launch with a flag the CLI refuses before the first turn.
            //
            // Against the account as well as the machine, and the account is the one that matters: plans
            // differ in which models they have, so a pick made on one account must not decide what a tab
            // on another starts with (see newSession).
            if (remember && change.applied) {
                ClaudePreferences.model = change.model
                ClaudeAccounts.getInstance().rememberChoice(accountOf(sessionId), model = change.model)
                // Both are inputs to what the next tab starts on, and every window draws that answer
                // over its untouched tabs (see StartingChoice).
                ClaudeSessionHub.announceNewTabDefaults()
            }
            // A model without fast mode turns it off, as it does in a terminal - and stays off when the next
            // model has it again: fast mode is billed, and coming back on by itself would be a charge nobody
            // asked for. Only on the catalogue's word: a model it has not described keeps what was asked.
            val session = sessions[sessionId]
            if (change.applied && session?.fastMode == true &&
                ClaudeAccounts.getInstance().hasFastMode(accountOf(sessionId), change.model) == false
            ) {
                session.setFastMode(false)
            }
            onApplied(change)
        }
    }

    /**
     * The effort, and unlike the model the setting is written straight away: this channel never refuses
     * (see ClaudeSession.setEffort), so there is nothing to hold it back for.
     *
     * [remember] is the same switch [setModel] carries, and for the same reason.
     */
    fun setEffort(sessionId: String, effort: String, remember: Boolean = true) {
        if (remember) {
            ClaudePreferences.effort = effort
            ClaudeAccounts.getInstance().rememberChoice(accountOf(sessionId), effort = effort)
            ClaudeSessionHub.announceNewTabDefaults()
        }
        session(sessionId).setEffort(effort)
    }

    /**
     * What effort this conversation works at - null when there is no conversation yet, and then the
     * saved setting is the honest answer (that is what such a tab will start on).
     *
     * Asked of the conversation for the same reason as the permission mode: the setting is one for the
     * whole application, while every open tab keeps what it was started with. And unlike the model and
     * the mode there is nobody else to ask at all - the CLI neither announces the effort nor answers
     * questions about it (see ClaudeSession.setEffort).
     */
    fun effort(sessionId: String): String? = sessions[sessionId]?.effort

    /**
     * Fast mode for this conversation - and for no other, nor for the tabs opened after it (see
     * SessionLaunch.fast). Nothing is written to the settings, so there is no `remember` here, unlike [setEffort].
     */
    fun setFastMode(sessionId: String, on: Boolean) {
        session(sessionId).setFastMode(on)
    }

    /** Whether this conversation asks for fast mode - null when there is no conversation yet, which means off. */
    fun fastMode(sessionId: String): Boolean? = sessions[sessionId]?.fastMode

    /**
     * The model this conversation runs on, or null when there is no such conversation - then the saved
     * setting is the honest answer, exactly as with the effort above.
     *
     * Asked for the same reason: the setting is one for the whole application, while a tab keeps what it
     * was started with, and a fork has to be started on its parent's model rather than on a choice made
     * in some third tab (see [branchFrom]).
     */
    fun model(sessionId: String): String? = sessions[sessionId]?.model

    /**
     * This conversation starts on what was chosen for it rather than on what the settings hold.
     *
     * Only before it has begun: past that the process is up on flags already given, and the ordinary
     * ways of changing them ([setModel], [setEffort], [setPermissionMode]) are the ones that reach it.
     */
    fun rememberLaunch(sessionId: String, launch: SessionLaunch) {
        if (launch.isEmpty || sessions.containsKey(sessionId)) return

        launches[sessionId] = launch
    }

    /**
     * What a tab opened with a choice of its own will start on, while it has not started yet - the model
     * and the effort worked out the way its birth works them out (see [newSession]), the mode as chosen.
     * Null for a tab with no such choice, and for one already started: past its birth [model] and [effort]
     * are the answer, and the choice is spent.
     *
     * Asked so that such a tab is drawn by its choice from the first second. Until its first message it was
     * drawn by the setting at the desk and by "default" on the phone: a conversation started from a phone on
     * a model added by hand showed every model but that one, and read as "a custom model cannot be started
     * from the phone" (reported from Windows, 0.13.20) - while the process, once raised, came up on it.
     */
    fun planned(sessionId: String): SessionLaunch? {
        val launch = launches[sessionId] ?: return null
        val account = ClaudeAccounts.getInstance().currentId

        return SessionLaunch(
            model = StartingChoice.model(account, requested = launch.model),
            effort = StartingChoice.effort(account, requested = launch.effort),
            mode = launch.mode,
            fast = launch.fast,
        )
    }

    /**
     * The model catalogue from a live conversation. Asking a sleeping one is pointless: the answer
     * comes from the process itself, and raising one for a list is not worth it - there is a one-off
     * lightweight ping for that (see ClaudeControlPing).
     */
    fun requestModels(sessionId: String, onResult: (JsonObject) -> Unit, onFailure: (String) -> Unit = {}) {
        val session = sessions[sessionId]
        if (session == null || !session.isRunning) {
            onFailure("no live session")
            return
        }
        session.requestModels(onResult, onFailure)
    }

    /** A live conversation's context window usage - a sleeping one's is empty by definition. */
    fun requestContextUsage(
        sessionId: String,
        onResult: (JsonObject) -> Unit,
        onFailure: (String) -> Unit = {},
    ) {
        val session = sessions[sessionId]
        if (session == null || !session.isRunning) {
            onFailure("no live session")
            return
        }
        session.requestContextUsage(onResult, onFailure)
    }

    /**
     * Usage is asked of the conversation, raising it if need be: otherwise the figures would appear
     * only after the first message, while one wants to see them right away.
     */
    fun requestUsage(
        sessionId: String,
        onUsage: (JsonObject) -> Unit,
        onFailure: (String) -> Unit = {},
    ) {
        session(sessionId).requestUsage(onUsage, onFailure)
    }

    /**
     * The tab's conversation taken down. [goesOn] - the same conversation goes on in this tab under a new process
     * (a move to another account), and what the old one still says on its way out is part of it: it happened,
     * and the feed is a record. Otherwise the tab is closed, or is given another conversation, and the old
     * process is muted first (see ClaudeSession.mute).
     */
    fun close(sessionId: String, goesOn: Boolean = false) {
        // A tab closed before anything was written into it takes its unspent choice with it.
        launches.remove(sessionId)
        // And what its conversation used to be: the next one opened here is somebody else's (see
        // [afterScenarioHead]).
        afterScenarioHead.remove(sessionId)
        roleStillHeld.remove(sessionId)
        // And an outstanding move: there is nothing left to move it to. Kept, the note would be found
        // by a tab that happens to be opened under the same id later, and its deadline would take down
        // whatever is running there by then.
        pendingAccounts.remove(sessionId)
        pendingRenewals.remove(sessionId)
        forcedMoves.remove(sessionId)?.cancel(false)
        // What the tab was to be told to carry on, unless this close IS the move it waits for (see [carryOns]).
        if (!goesOn) carryOns.drop(sessionId)
        // And the pids of its processes, unless the tab goes on in a session that replaces this one (see [tabPids]).
        if (!goesOn) tabPids.remove(sessionId)

        sessions.remove(sessionId)?.let { session ->
            if (!goesOn) session.mute()
            session.stop(goesOn)
            Disposer.dispose(session)
        }
    }

    /** The conversation behind a tab - for the tests, which feed it what a process would say. */
    internal fun conversation(sessionId: String): ClaudeSession? = sessions[sessionId]

    override fun dispose() {
        sessions.keys.toList().forEach(::close)
    }

    /** The process comes up lazily: an empty tab should start nothing. */
    private fun session(sessionId: String): ClaudeSession = sessions.getOrPut(sessionId) {
        newSession(sessionId).also { Disposer.register(this, it) }
    }

    private fun newSession(
        sessionId: String,
        origin: Lazy<ForkOrigin.Resolved?> = lazyOf(null),
        resumeFrom: String? = null,
    ): ClaudeSession {
        /*
         * Whether the conversation raising this callback is still the one the tab holds.
         *
         * A move replaces the conversation and takes the old process down, and a process does not die at
         * once: its termination arrives afterwards, on another thread, still carrying this tab's id. Left
         * unguarded it announced the tab idle over the turn the NEW conversation had meanwhile started -
         * and an idle drains the queue, so the message after it went into a turn already running.
         *
         * Only the callbacks that speak about the tab's STATE are held to this. What the dying process
         * still has to say - its last lines, its crash - is said: it happened, and the feed is a record.
         * Unless the tab was closed or given another conversation: then there is nobody it is said to (see
         * [close]).
         */
        val slot = arrayOfNulls<ClaudeSession>(1)
        val current = { sessions[sessionId] === slot[0] }
        // Chosen for this conversation alone, or nothing at all - the usual case, in which the settings
        // decide (see SessionLaunch).
        val launch = launches.remove(sessionId) ?: SessionLaunch()

        val accounts = ClaudeAccounts.getInstance()

        /*
         * Which account pays: the one chosen for this machine, and nothing else.
         *
         * There used to be a chain here - the transcript's own account, then the request's, then the
         * machine's - so that a conversation came back on the subscription it had been billed to. It is
         * gone deliberately. Choosing an account now means "everything I do is on this one", history and
         * forks included, and a chain of exceptions is the same thing as not having chosen.
         */
        val account = accounts.currentId

        // By the one chain everything that shows this answer reads too - the chip over an empty tab, a
        // phone's new chat, a scenario's head (see StartingChoice, and there the order and why). A new
        // conversation starts with whatever is chosen now: re-picking the model in every tab is work over
        // nothing. A conversation opened from the history is the exception, and it is told its own model a
        // moment later, once its transcript has been read (see adoptModel).
        val effort = StartingChoice.effort(account, requested = launch.effort)
        val model = StartingChoice.model(account, requested = launch.model)

        // Off unless this conversation itself asked: no setting carries it into a new tab (see SessionLaunch.fast).
        val fast = launch.fast == true

        onBorn(sessionId, effort, model, account, fast)

        return ClaudeSession(
            workingDirectory = workingDirectory,
            origin = origin,
            onForked = { conversationId, fork -> ForkBook(workingDirectory).remember(conversationId, fork) },
            resumeFrom = resumeFrom,
            model = model,
            effort = effort,
            fastMode = fast,
            accountId = account,
            // A tab is told where it is running; one continuing a finished run's main thread is told one
            // thing more - that the role the transcript keeps insisting on is over (see
            // ClaudeLaunch.AFTER_SCENARIO_HEAD).
            briefing = ClaudeLaunch.panelBriefing(afterScenarioHead = sessionId in afterScenarioHead),
            // Never chosen at all - we start in the same mode a terminal would start in this directory (see
            // PermissionDefaultMode).
            permissionMode = PermissionModes.resolve(
                launch.mode.ifEmpty { ClaudePreferences.mode },
                // Out of the layers this project actually loads: told to skip the repository's settings,
                // the panel must not take a default mode out of them either (see SettingSources).
                fallback = PermissionDefaultMode.of(workingDirectory, settingSources()),
            ),
            onEvent = { line -> onEvent(sessionId, line) },
            onError = { message -> onError(sessionId, message) },
            onDiagnostic = { message -> onDiagnostic(sessionId, message) },
            onFinished = { if (current()) onFinished(sessionId) },
            onCrashed = { exitCode -> onCrashed(sessionId, exitCode) },
            onToolPermission = { request -> onToolPermission(sessionId, request) },
            onPermissionWithdrawn = { requestId -> onPermissionWithdrawn(sessionId, requestId) },
            onTitle = { title -> onTitle(sessionId, title) },
            titleWanted = { titleWanted(sessionId) },
            ownTitle = { ownTitle(sessionId) },
            onRenamed = { title -> onRenamed(sessionId, title) },
            onTurnEnded = { if (current()) onTurnEnded(sessionId) },
            onTurnStarted = { if (current()) onTurnStarted(sessionId) },
            // Only from the conversation the tab still holds: one replaced by a move to another account says
            // nothing about what the tab holds now.
            onConversationBorn = { if (current()) onConversationBorn(sessionId) },
            settingSources = settingSources,
            onAccountOutranked = { names -> onAccountOutranked(sessionId, names) },
            onProcessStarted = {
                slot[0]?.ownPids?.let { tabPids.getOrPut(sessionId) { ConcurrentHashMap.newKeySet() }.addAll(it) }
                if (current()) onProcessStarted(sessionId)
            },
            heldElsewhere = { conversationId, own -> heldElsewhere(sessionId, conversationId, own + ownPids(sessionId)) },
        ).also { slot[0] = it }
    }

    companion object {
        /**
         * The identifier of the tab a panel opens with, and the one a message with no conversation named
         * in it belongs to.
         *
         * Declared once and here rather than beside each of its users: the panel routes incoming
         * messages by it while the permission cards send answers back by it, and the two agreeing is the
         * whole point. Kept apart, a change in one place would quietly send permission cards into a tab
         * the interface has never heard of - and neither the build nor the tests would notice.
         */
        const val MAIN_SESSION = "main"

        /** How long a turn is given to stop of its own accord before it is taken down - see [armForcedMove]. */
        private const val FORCED_MOVE_SECONDS = 8L

        /**
         * Whether a restart that waited for a turn still has anything to take down - see
         * [applyPendingRestart].
         *
         * The note names the process it was waiting for, and the answer is "only if that very one is
         * still standing". A turn does not always end by saying so, so the note outlives the process it
         * was written about more often than one would think: a crash, a Stop, an account chosen. Whatever
         * came up afterwards read the config when it started, so it owes nothing - and taken down anyway
         * it would cost a fleet or a dev server raised long after somebody added a server.
         *
         * Kept apart from the taking, and tested, because it breaks in the direction nobody looks: the
         * restart still happens, on the wrong process, and what dies with it dies quietly.
         */
        fun stillOwed(running: Boolean, startedAt: Long, waitedFor: Long): Boolean =
            running && startedAt == waitedFor
    }
}
