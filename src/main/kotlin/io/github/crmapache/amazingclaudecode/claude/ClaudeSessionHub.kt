package io.github.crmapache.amazingclaudecode.claude

import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.PathManager
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.service
import com.intellij.openapi.diagnostic.thisLogger
import com.intellij.openapi.project.Project
import com.intellij.openapi.project.ProjectManager
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.vfs.VfsUtilCore
import com.intellij.openapi.vfs.VirtualFileManager
import com.intellij.openapi.vfs.newvfs.BulkFileListener
import com.intellij.openapi.vfs.newvfs.events.VFileEvent
import com.intellij.openapi.vfs.newvfs.events.VFileMoveEvent
import com.intellij.openapi.vfs.newvfs.events.VFilePropertyChangeEvent
import com.intellij.util.concurrency.AppExecutorUtil
import io.github.crmapache.amazingclaudecode.claude.accounts.AccountDesk
import io.github.crmapache.amazingclaudecode.claude.accounts.AccountsWatch
import io.github.crmapache.amazingclaudecode.claude.accounts.ClaudeAccounts
import io.github.crmapache.amazingclaudecode.claude.terminal.TerminalDesk
import io.github.crmapache.amazingclaudecode.claude.terminal.TranscriptTail
import io.github.crmapache.amazingclaudecode.editor.ChangeRevert
import io.github.crmapache.amazingclaudecode.editor.DiskRefresh
import io.github.crmapache.amazingclaudecode.editor.EditorContext
import io.github.crmapache.amazingclaudecode.editor.FileReverts
import io.github.crmapache.amazingclaudecode.editor.OpenInEditor
import io.github.crmapache.amazingclaudecode.editor.TurnFootprint
import io.github.crmapache.amazingclaudecode.editor.UndiffedEdits
import io.github.crmapache.amazingclaudecode.editor.UnsavedEdits
import io.github.crmapache.amazingclaudecode.editor.WorkTreeSnapshots
import io.github.crmapache.amazingclaudecode.feedback.DiagnosticsLog
import io.github.crmapache.amazingclaudecode.remote.LocalBridgeServer
import io.github.crmapache.amazingclaudecode.remote.NotificationReasons
import io.github.crmapache.amazingclaudecode.remote.RemoteAgent
import io.github.crmapache.amazingclaudecode.search.SearchDesk
import io.github.crmapache.amazingclaudecode.scenario.LimitRelief
import io.github.crmapache.amazingclaudecode.scenario.ScenarioDesk
import io.github.crmapache.amazingclaudecode.remote.RemoteKeys
import io.github.crmapache.amazingclaudecode.remote.RemoteState
import io.github.crmapache.amazingclaudecode.stats.StatsCollector
import io.github.crmapache.amazingclaudecode.usage.UsageReporter
import io.github.crmapache.amazingclaudecode.webview.ImagePreviews
import io.github.crmapache.amazingclaudecode.webview.PastedFiles
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonArray
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * The project's conversations, and everything anyone needs to know about them.
 *
 * Until now this lived inside the panel: [ClaudeSessions] was created while building the browser and
 * died with the tool window, the feed's state existed only in that browser's memory, and an event that
 * had been forwarded was forgotten on this side. Two things follow from that arrangement, and both are
 * defects rather than choices:
 *
 * - closing the panel over a running turn killed the process along with the whole conversation;
 * - a client that had not been present from the first message had no way to learn what had happened.
 *
 * The second one is what makes a phone impossible, and the first is what makes it pointless. So the
 * conversations move out here, to something whose life is the project's rather than a window's, and
 * the panel becomes one of its clients instead of its owner.
 *
 * Everything a client is sent goes out through one door - see [broadcast]. That is not tidiness: the
 * journal's numbering only means anything if the number a message carries and the order it goes out in
 * are decided in the same place. Twelve senders taking their own numbers would arrive in one order and
 * be numbered in another, and the tail handed out after a reconnect would come with holes in it.
 */
@Service(Service.Level.PROJECT)
internal class ClaudeSessionHub(private val project: Project) : Disposable {

    /**
     * The conversations themselves. Deliberately the same class with the same constructor it always
     * had: this hub is its owner rather than its replacement, and the tests that build one directly go
     * on working.
     */
    val conversations: ClaudeSessions by lazy {
        ClaudeSessions(
            workingDirectory = project.basePath,
            parentDisposable = this,
            onEvent = { sessionId, line -> onAgentLine(sessionId, line) },
            onError = { sessionId, text -> sendError(sessionId, text) },
            onDiagnostic = { sessionId, text -> diagnostics.forEach { it(sessionId, text) } },
            onFinished = { sessionId ->
                letModsGo(sessionId)
                // A turn the process took with it ends here, with no result to settle its files by.
                undiffed.turnOver(conversations.conversationIdOf(sessionId))
                footprint.drop(sessionId)
                sendStatus(sessionId, SessionSnapshot.STATUS_IDLE)
            },
            onCrashed = { sessionId, exitCode -> sendProcessExited(sessionId, exitCode) },
            onToolPermission = { sessionId, request -> permissionListener?.invoke(sessionId, request) },
            // Straight to the owner of the cards rather than through a listener of its own: a question
            // taken back is news for exactly the place that is holding it, and there is nobody else to
            // tell.
            onPermissionWithdrawn = { sessionId, requestId -> permissions.withdraw(sessionId, requestId) },
            onTitle = { sessionId, title -> sendSessionTitle(sessionId, title) },
            // A tab already carrying a name the model picked is left alone - a name outlives the
            // process that asked for it, and asking again would spend a model call to arrive at the
            // same words. One the person typed is left alone all the more: the answer would be thrown
            // away (see SessionRegistry.rename). A stand-in or a guess off the first line is another
            // matter: those are exactly what the question exists to replace.
            titleWanted = { sessionId ->
                tabs.titleSource(sessionId) !in setOf(SessionSnapshot.TITLE_LLM, SessionSnapshot.TITLE_USER)
            },
            ownTitle = { sessionId -> tabs.ownTitle(sessionId) },
            onRenamed = { sessionId, title -> adoptOwnTitle(sessionId, title) },
            onTurnEnded = { sessionId ->
                // A turn may end with no result to settle its files by - stopped, cut back by a rewind - and nothing of it
                // is to be built on after (see UndiffedEdits.turnOver). After a result this has nothing left to do.
                undiffed.turnOver(conversations.conversationIdOf(sessionId))
                footprint.turnOver(sessionId)
                // Before the status goes out, and the order is load-bearing twice over. The status is
                // what drains this tab's queue (see runQueued), and a message queued while the turn ran
                // must go into the process the person's choice named rather than into the one it
                // replaces. And this is the first moment the move can be made at all: the raw-line
                // listener below runs while `busy` is still true, so a move applied from there saw the
                // tab as working and put itself straight back into the waiting list, for ever.
                conversations.applyPendingAccount(sessionId)
                // And the restart an added MCP server asked for while this turn was running - before the
                // status for the same reason the move is: what was queued while it ran must go into the
                // process that holds the servers as the person has just left them.
                conversations.applyPendingRestart(sessionId)
                sendStatus(sessionId, SessionSnapshot.STATUS_IDLE)
            },
            onTurnStarted = { sessionId -> sendStatus(sessionId, SessionSnapshot.STATUS_RUNNING) },
            // The remembered list learns the new conversation now rather than at the end of the turn: the turn
            // may never end - the machine restarted under it, and the tab came back without it (see rememberTabs).
            // And at once: its transcript is on disk sooner than a write that waits (see TabMemory.remember).
            onConversationBorn = { sessionId -> if (tabs.contains(sessionId)) rememberTabs(atOnce = true) },
            onMoveStopping = { sessionId -> sendTurnStopped(sessionId) },
            // The tab stands ready on the new account: idle, and with whatever was queued while the old
            // turn ran now free to go into the process the person's choice named.
            onMoved = { sessionId -> sendStatus(sessionId, SessionSnapshot.STATUS_IDLE) },
            onMoveForced = { sessionId ->
                // The questions it was holding die with the process, and only this takes their cards off
                // the screen: the CLI says nothing when it is killed rather than when it changes its mind.
                permissions.withdrawAll(sessionId)
                sendTurnStopped(sessionId)
            },
            onProcessDropping = { sessionId ->
                // Read before the swap is announced: the announcement is what clears the count (see
                // SessionSnapshot). Agents working in the background die with the process without a word, and
                // the agent that started them goes on waiting for reports that are never coming. Agents nobody
                // has heard from for long are a stuck count rather than work (see CarryOns.helpersAtWork).
                val held = snapshot(sessionId).get()
                val heard = maxOf(helpersHeard[sessionId] ?: 0L, held.changedAt)
                if (CarryOns.helpersAtWork(held.pendingAgents.isNotEmpty(), heard, System.currentTimeMillis())) {
                    conversations.oweCarryOn(sessionId, CarryOns.Owed(CarryOns.Reason.RESTART, helpersLost = true))
                }
                permissions.withdrawAll(sessionId)
                sendProcessReplaced(sessionId)
            },
            onReplacedQuietly = { sessionId -> afterQuietSwap(sessionId) },
            onCarryOnChanged = { sessionId -> carryOnChanged(sessionId) },
            onBorn = { sessionId, effort, model, accountId, fast ->
                sendEffort(sessionId, effort)
                sendFastMode(sessionId, fast)
                sendModel(sessionId, model)
                sendAccount(sessionId, accountId)
                // And the models that account may run. Once per account rather than per tab (see
                // ProjectUsage.refreshModels): a conversation resumed onto the account it was billed to
                // is the ordinary way a tab ends up on one nobody has asked about, and without this its
                // model menu falls back to the built-in list for the rest of the project's life.
                usage.refreshModels(sessionId, accountId)
            },
            // Asked at every launch rather than captured here: the screen behind it can be visited while
            // conversations are open, and the next process must come up the way it was just left.
            settingSources = { SettingSources.of(project) },
            onAccountOutranked = { sessionId, names -> sendAccountOutranked(sessionId, names) },
            onProcessStarted = { sessionId ->
                letModsGo(sessionId)
                catalog.commandsProcessStarted(sessionId)
            },
            heldElsewhere = { sessionId, conversationId, own -> terminal.holds(sessionId, conversationId, own) },
        )
    }

    val tabs = SessionRegistry()

    /**
     * The subscription's usage, today's tokens, the context window and the model catalogue. Its
     * schedules used to belong to the panel; they belong to the project now, because a phone watching
     * it wants the same figures.
     */
    val usage: ProjectUsage = ProjectUsage(project.basePath, this, isLoggedIn = { auth.loggedIn })

    val auth: ProjectAuth = ProjectAuth(
        project,
        this,
        onSignedIn = {
            usage.refreshLimits(urgent = true)
            usage.refreshTodayTokens()
            usage.refreshModels(ClaudeSessions.MAIN_SESSION)
            // The accounts screen already has this sign-in's row - the answer reached it a moment ago (see
            // AccountDesk.heard). What the row still lacks is its figures, and those come with the list.
            accounts.sendList()
        },
        // The figures on the rings belong to the account they were asked about - see ProjectUsage.forget.
        onAccountChanged = { account, identity -> usage.forget(account, identity) },
        onAnswered = { account, status, askedAt -> accounts.heard(account, status, askedAt) },
        // The other projects put the question again themselves rather than being handed this answer: it
        // was asked from this project's directory, and each of them lifts its own gate and draws its own
        // screen.
        onSettled = { everyHub { if (it !== this@ClaudeSessionHub) it.auth.check() } },
    )

    val catalog: ProjectCatalog = ProjectCatalog(project, this)

    /**
     * The accounts screen - which subscription pays for the work (see AccountDesk).
     *
     * It used to belong to the panel, next to the voice and feedback desks, and its own comment said why:
     * the window is the one door a paired phone does not physically reach. That is no longer the rule it
     * is under - the phone drives this screen now (see RemoteCommands) - and the old place was wrong for
     * a second reason besides. A hub exists for every project a phone has attached to, tool window or
     * no tool window, and a desk owned by the window simply did not exist there: the very project a
     * person reaches from a sofa was the one that could not answer about accounts at all.
     *
     * Lazy for the reason [conversations] is: building one probes the CLI, and a hub is created by
     * things that have nothing to do with accounts.
     */
    val accounts: AccountDesk by lazy { AccountDesk(project, this, this) }

    /** Conversations carried on in a terminal of the IDE, and given back to their tabs (see TerminalDesk). */
    val terminal: TerminalDesk = TerminalDesk(project, this)

    /** Permissions, plans and questions - everything that stops a turn to wait for a person. */
    val permissions: SessionPermissions = SessionPermissions(this)

    /** The single entrance every request about a conversation comes through. */
    val commands: SessionCommands = SessionCommands(this)

    /** Claude Code's own settings - the screen `/config` opens in the panel (see ClaudeConfigDesk). */
    val claudeConfig: ClaudeConfigDesk = ClaudeConfigDesk(project, this)

    /** The search over this project's conversations - the three tabs behind the magnifier (see SearchDesk). */
    val search: SearchDesk = SearchDesk(project, this)

    /**
     * The rounds of work somebody wrote down once, and the runs that came of them (see ScenarioDesk).
     *
     * Lazy, unlike the search beside it: the search pays for its index at every project's opening because
     * the first keystroke has to answer, while a project nobody is looking at should not so much as read a
     * directory to find out whether it has any scenarios.
     *
     * "Nobody is looking" is the honest line, and it is drawn at the first client rather than at the
     * scenarios button: [warmUp] builds this desk, so a panel open on the project - or a phone watching it
     * from elsewhere - is enough for the hours and the queue to be watched. Behind the button it was not:
     * a morning alarm needed somebody to have pressed it in that project first.
     */
    // Declared before the property it backs: a delegate is read when the property is initialised.
    private val scenariosDesk = lazy { ScenarioDesk(project, this) }

    val scenarios: ScenarioDesk by scenariosDesk

    /**
     * Everything of this project's that works on an account, onto the one now chosen: its conversations
     * (see ClaudeSessions.switchAllTo) and the runs going in it (see ScenarioEngine.follow).
     *
     * One door for both, because a choice of account that moved the tabs and left a run behind is the one
     * state the choice may not leave: on 8 October a run went on spending the account the person had left for
     * forty minutes, until it ran out under the run. A desk nobody built has no runs, and is not built for this.
     */
    fun followChosenAccount() {
        conversations.switchAllTo()
        // An empty tab got its account on attach but has no session to announce the change.
        for (tab in tabs.tabs()) {
            if (conversations.model(tab.id) == null) sendAccount(tab.id, conversations.accountOf(tab.id))
        }
        if (scenariosDesk.isInitialized()) scenarios.followAccount()
    }

    /**
     * What the agent changes on disk, read back into the IDE - the other half of [UnsavedEdits]. One
     * takes the editor's text to the agent, the other brings the agent's text to the editor.
     */
    private val disk: DiskRefresh = DiskRefresh(project.basePath, this)

    /**
     * Every file a turn changed, found on the disk: its edits, its scripts and `sed`, its subagents (see TurnFootprint).
     * The stores live with the IDE's caches - they are a snapshot of the moment, not anything anybody keeps.
     */
    private val footprint = TurnFootprint(
        root = { project.basePath?.let(::File) },
        snapshots = WorkTreeSnapshots(File(PathManager.getSystemPath(), "amazing-claude-code/turn-snapshots")),
        say = { text -> DiagnosticsLog.note("editor", text) },
    )

    /** The diffs the CLI leaves out of big edits, worked out before the line goes anywhere (see UndiffedEdits). */
    private val undiffed = UndiffedEdits(
        home = { runCatching { ClaudeHome.of(project.basePath) }.getOrNull() },
        transcript = { conversationId -> ClaudeHistory.transcriptFile(project.basePath, conversationId) },
    )

    /**
     * What this project contributes to the statistics tab. It is told about everything below - the
     * stream, the messages, the tabs, the decisions - and writes it into the machine-wide ledger.
     */
    val stats: StatsCollector = StatsCollector(
        projectKey = StatsCollector.keyOf(project.basePath ?: project.name),
        projectName = project.name,
        workingDirectory = project.basePath,
        parentDisposable = this,
        accountOf = { sessionId -> conversations.accountOf(sessionId) },
        // A message sent, an answer finished: the plugin is in use, and a usage report that is due may go.
        onUse = { UsageReporter.getInstance().nudge() },
    )

    private val clients = ConcurrentHashMap<String, SessionClient>()

    private val journals = ConcurrentHashMap<String, SessionJournal>()

    /**
     * The numbering each closed tab's journal stopped at, by tab. A tab comes back under its own identifier (see
     * [reopenTab]), and its new journal carries on from here rather than from one: a phone that was away across the
     * close holds a number from the old journal, and a journal counting from one again had nothing after it - the
     * phone settled on the old feed and never showed what came after the tab was back.
     */
    private val closedJournals = ConcurrentHashMap<String, Long>()

    /**
     * The phone's own tabs (see [PHONE_TAB_PREFIX]) closed since this project opened - see [phoneMayWrite]. Apart from
     * [closedJournals]: a tab closed before anything was said in it has no journal to leave a mark, and the mark is
     * taken by the first reader asking for that tab's journal while it is still gone.
     */
    private val closedPhoneTabs = ConcurrentHashMap.newKeySet<String>()

    /** Tabs being closed right now: still on the strip, and already not to be written into - see [isOpen]. */
    private val closingTabs = ConcurrentHashMap.newKeySet<String>()

    /**
     * Admission into a queue against the start of a close (see [enqueue], [closeSession]). A message is queued
     * either before the close, and cleared with the rest of the queue, or after it, and turned away - never into the
     * queue of a tab that has already gone, confirmed to the phone and said by nobody. Taking the next one out of a
     * queue ([sayNext]) and a joining client's journal ([attach]) stand against the same start of a close.
     */
    private val queueGate = Any()

    // Between taking a row and handing it to the sender, a close still owns it. PassGate allows one per tab.
    private val handingOff = mutableMapOf<String, SessionQueue.Entry>()
    private val snapshots = ConcurrentHashMap<String, AtomicReference<SessionSnapshot>>()
    private val streams = ConcurrentHashMap<String, SessionStream>()

    /** What each conversation's mods have on the screens - see ModStates. */
    private val modStates = ModStates()

    /** What each conversation is waiting to say once the turn in progress ends - see [SessionQueue]. */
    private val queued = SessionQueue()

    /**
     * The conversations a rewind is on its way for - their queue waits for its answer (see [runQueued] and
     * [rewind]). Declared up here, before `init`: restoring the tabs there can already end a turn.
     */
    private val rewinding = RewindsUnderWay()

    /** Which messages each conversation has already taken, so a phone's resend is not said twice - see [ArrivedMessages]. */
    internal val arrived = ArrivedMessages()

    /**
     * One lock per conversation rather than one for the hub. Numbering under a shared lock would make
     * two busy conversations wait on each other for nothing, while numbering with no lock at all is the
     * very hole this exists to close.
     */
    private val locks = ConcurrentHashMap<String, Any>()

    /**
     * The last message of each project-wide kind - what a joining client is caught up with.
     *
     * Without this, a second client opening asks for all of it again, and "asking" here means starting
     * processes: the sign-in check, the MCP list and the plugin list are each a separate run of the
     * CLI. Re-opening the panel does that today for no reason at all; with two clients it would be
     * every time either of them appears.
     */
    private val projectCache = ConcurrentHashMap<String, String>()

    /** Each account can answer list_models, including one the user hasn't switched to. */
    private val modelCatalogues = ConcurrentHashMap<String, JsonObject>()

    private fun dropForgottenCatalogues() {
        val registry = ClaudeAccounts.getInstance()
        modelCatalogues.keys.removeIf { !registry.canSelect(it) }
    }

    /** How many devices are watching over the relay - see [noteRemoteWatchers]. */
    private val remoteWatchers = java.util.concurrent.atomic.AtomicInteger(0)

    /** Whether the project's facts have been collected - see the note in [attach]. */
    private val warmed = java.util.concurrent.atomic.AtomicBoolean(false)

    /** Whoever wants the agent's raw lines - the sign-in watch, the usage counter, later the relay. */
    private val diagnostics = mutableListOf<(String, String) -> Unit>()
    private val rawListeners = mutableListOf<(String, String, Boolean) -> Unit>()

    /** Who draws permission cards. Set by whoever owns them - see SessionPermissions. */
    @Volatile
    private var permissionListener: ((String, PermissionChannel.ToolPermission) -> Unit)? = null

    /** Who is told that something worth a notification happened - see [onNotification]. */
    @Volatile
    private var notificationListener: ((String, String, String) -> Unit)? = null

    /** Who is told that the list a phone draws has changed - see [onInventoryChanged]. */
    @Volatile
    private var inventoryListener: (() -> Unit)? = null

    /** The tabs as they stood when the project last closed, and as they stand now - see [TabMemory]. */
    private val memory = TabMemory(
        file = TabMemory.fileFor(project.basePath),
        parentDisposable = this,
        legacy = TabMemory.legacyFileFor(project.basePath),
        earlier = { TabMemory.earlierFilesFor(project.basePath) },
    )

    /**
     * What each tab was last seen holding - its conversation, model, effort and mode.
     *
     * Asked of the conversations every time rather than kept here, EXCEPT when they no longer know: a
     * project closing takes its conversations down before this hub, and the status those dying processes
     * report would otherwise write a list of empty tabs over the real one a moment before the close.
     */
    private val remembered = ConcurrentHashMap<String, TabMemory.Tab>()

    /**
     * What is being written in each tab's input field, as the panel last sent it (see draftMemory.ts).
     *
     * Kept here rather than only on disk because the page is not the only thing that forgets: a reload
     * of the page alone - the crash screen's button, an update of the plugin - used to take every draft
     * with it, and this is where it comes back from (see ClaudePanel.sendDrafts).
     */
    private val drafts = ConcurrentHashMap<String, JsonObject>()

    /**
     * The messages pinned over each tab's conversation, as the panel last sent them (see SavedPin in
     * feed/pins.ts) - kept here for the same reason as [drafts], and handed back on every reset of a feed,
     * which wipes the panel's copy along with the rest (see [resetJournal], [attach]).
     */
    private val pins = ConcurrentHashMap<String, List<TabMemory.Pin>>()

    /** The tab the panel has on screen - remembered, and handed back to a panel that joins (see [attach]). */
    @Volatile
    private var activeTab: String? = null

    /**
     * Restored tabs whose conversation has not been brought up yet. A process per conversation is several
     * processes and hundreds of megabytes once its MCP servers are counted (see IdleSleep), and a project
     * reopened with ten tabs must not raise ten of them before anybody has looked at one: each comes up
     * when it is first put on screen, or when somebody writes into it.
     */
    private val asleepUntilSeen = ConcurrentHashMap.newKeySet<String>()

    /**
     * Held while a restored tab whose conversation is gone is closed or emptied - see [lostTranscript].
     * Each tab's transcript is looked for on a pooled thread of its own, and two tabs that each saw the
     * other one still standing would close the strip down to nothing.
     */
    private val losing = Any()

    /**
     * Forks whose inherited history is still being played into their tab - see [replayFork]. A message
     * written into such a tab waits for the end of it (see [deliverPrompt]): put into the journal first, it
     * would stand above the history it answers, and the seam under it.
     */
    private val forkOpenings = ConcurrentHashMap<String, CountDownLatch>()

    /** The tabs closed by hand, to be opened again - see [ClosedTabs] and [reopenTab]. */
    private val closedTabs = ClosedTabs()

    /** Held while a closed tab is opened again: two presses of the key are two tabs, one after the other. */
    private val reopening = Any()

    init {
        // Where the CLI keeps its files for this project is a process to find out on a WSL project, and
        // the history, the settings and the hint all ask it soon: paid now, off every thread anybody
        // waits on (see ClaudeHome). A project on this machine returns from this at once.
        ClaudeHome.warmUp(project.basePath)
        // The account register is one book for the whole machine, and a running IDE holds it in memory:
        // without this, a switch made in the window next door would not reach this one until a restart.
        // Started from the hub rather than from the panel - a project a phone attached to has
        // conversations and no tool window, and they follow the account too.
        AccountsWatch.getInstance().start()
        catalog.scheduleUpdates(this, usage)
        usage.scheduleUpdates(this)
        auth.scheduleUpdates(this)
        sweepIdleConversations()
        openLocalBridge()
        onPermissionRequest { sessionId, request -> permissions.ask(sessionId, request) }
        // A lost sign-in is reported past the event stream, before the first answer.
        onDiagnostic { _, text -> auth.noteLoggedOut(text) }
        // What the IDE writes itself - an editor saved, a refactoring, a revert - is the person's, never a turn's: the
        // footprint leaves such a file out of the list, so "Revert all" cannot take it away (see TurnFootprint).
        project.messageBus.connect(this).subscribe(
            VirtualFileManager.VFS_CHANGES,
            object : BulkFileListener {
                override fun after(events: List<VFileEvent>) {
                    for (event in events) {
                        if (event.isFromRefresh) continue
                        footprint.noteIdeWrite(event.path)
                        when (event) {
                            is VFileMoveEvent -> footprint.noteIdeWrite(event.oldPath)
                            is VFilePropertyChangeEvent -> if (event.isRename) footprint.noteIdeWrite(event.oldPath)
                            else -> Unit
                        }
                    }
                }
            },
        )
        onRawLine { sessionId, line, replay ->
            auth.noteLoggedOut(line)

            // A turn the sign-in killed. The panel puts a way back on the row where it happened, and the
            // tab is marked so the message that follows comes up on a process holding the fresh
            // credential (see ClaudeSessions.renewAfterSignIn). Not from a replay: that refusal happened
            // once and is over, and a past conversation must repair nothing.
            if (!replay && AgentStream.isAuthFailure(line)) conversations.renewAfterSignIn(sessionId)

            // A file the agent has just rewritten is still the old one as far as the IDE is concerned
            // until somebody asks it to look again (see DiskRefresh). Not from a replay: that disk
            // caught up months ago.
            if (!replay) runCatching { disk.noteLine(line) }
                .onFailure { thisLogger().warn("The disk refresh could not read a line", it) }

            // The statistics count what happens, not what happened: a past conversation's replay is
            // work already done and already counted, if it was ever ours to count.
            if (!replay) runCatching { stats.noteLine(sessionId, line) }
                .onFailure { thisLogger().warn("The statistics could not read a line", it) }

            /**
             * A process that has just come up: it has loaded a transcript, and how much of the window
             * that transcript takes is known to it alone.
             *
             * Waiting for the end of the first turn is too late for exactly one kind of tab - a fork. It
             * inherits the whole of its parent's conversation, so its window is full from the first
             * second, while the panel, knowing neither the figure nor the window's size, fell back to the
             * shared guess of two hundred thousand and drew a red 100% over an ordinary conversation (see
             * the seed in App.fork, which covers the seconds before this answer arrives).
             */
            if (!replay && line.contains(INIT_MARKER)) usage.refreshContext(sessionId)

            // The end of a turn is the only moment the taken context window has genuinely changed: we
            // ask the very process that has just finished for a fresh figure.
            if (line.contains(RESULT_MARKER)) {
                usage.refreshContext(sessionId)
                // What the turn really did to its files, said before its result goes out and closes their list
                // (see UndiffedEdits.settle). The result itself, not the marker: a tool's output may hold the same
                // words, and settling mid-turn would let go of the edits the rest of the turn is built on.
                //
                // The footprint has the last word on every file it found: it measured the whole turn on the disk, where
                // the settling knows only the files the edit calls named (see TurnFootprint).
                if (!replay && AgentStream.isTurnResult(line)) {
                    val settled = undiffed.settle(conversations.conversationIdOf(sessionId))
                    val found = runCatching { footprint.end(sessionId) }
                        .onFailure { thisLogger().warn("Couldn't measure the turn's files on the disk", it) }
                        .getOrDefault(emptyList())
                    TurnFootprint.settledEvent(settled, found, UUID.randomUUID().toString())
                        ?.let { event -> broadcast(sessionId, agentEnvelope(sessionId, event)) }
                }
                if (!replay) {
                    // The subscription usage: the turn has just cost some of the limit, and the freshest
                    // share is precisely at this process - it got it in the answer. A past conversation's
                    // replay does not count: everything there has already happened.
                    //
                    // Filed under the account THIS conversation runs on rather than the current one. They
                    // differ whenever a tab works on an account that is not the one new tabs start on, and
                    // then the question went to the wrong subscription: the working tab's own figures never
                    // moved, while a process was raised to ask about an account nothing had happened to.
                    //
                    // Asked BEFORE the move below, and the order is the whole of it: the account that just
                    // paid for this turn is the one the tab is on now, not the one it is about to become,
                    // and the process holding the freshest answer is the one the move is about to replace.
                    usage.refreshLimits(preferred = sessionId, account = conversations.accountOf(sessionId))
                }
            }
        }

        // Last, once everything the conversations report to is standing: the tabs the project had open
        // come back before any client joins, so the first list a panel is handed is already the right one.
        restoreTabs()
    }

    /**
     * A second client on this machine, for finding out what two clients do to each other before there
     * is a network between them (see LocalBridgeServer).
     *
     * Off unless asked for explicitly, and asked for the way this project already asks for such things
     * - a system property on the sandbox run (see -Dacc.autoOpen and -Dacc.webview.devUrl). It is
     * scaffolding rather than a setting: a switch for it in the panel belongs to phase 3, along with
     * the pairing that makes it safe to offer.
     */
    private fun openLocalBridge() {
        if (System.getProperty(LocalBridgeServer.ENABLED_PROPERTY) != "true") return

        val address = LocalBridgeServer(this, this).start() ?: return
        thisLogger().warn("The local bridge is open: $address")
    }

    // --- Clients ----------------------------------------------------------------

    /**
     * A client joins and is caught up with everything it has missed.
     *
     * [since] is what it already has, by conversation: the numbers it read off the messages themselves.
     * An empty map means it has nothing and gets the lot.
     *
     * The order is fixed and it matters. The project's own facts first (a client cannot draw a tab
     * before it knows the project), then the list of tabs, then each tab's feed. Inside a tab the
     * restore is bracketed explicitly, so the interface can apply the whole of it as one change rather
     * than re-render on every entry.
     */
    /**
     * Take note of a client without handing it anything yet.
     *
     * The two halves are apart because they happen at different moments: a browser page exists as soon
     * as its stream opens, but what it already has it can only say once it has mounted - and that is
     * what decides whether it gets the whole feed or only the tail (see [attach]).
     */
    fun register(client: SessionClient) {
        clients[client.id] = client
        countWatchers()
    }

    /**
     * A client says what it has and is caught up with the rest. [turnChecks] - how many more times a conversation
     * whose turn changed on the way is handed over again (see the end of it).
     */
    fun attach(
        clientId: String,
        since: Map<String, Long> = emptyMap(),
        catchUp: CatchUp = CatchUp.EVERYTHING,
        turnChecks: Int = TURN_CHECKS,
    ) {
        val client = clients[clientId] ?: return

        val batch = ArrayList<String>()
        refreshInit()
        batch += projectMessages()
        batch += sessionsMessage()
        // Which tab to put on screen: the one that was there when the panel was last closed or reloaded.
        // Said to the panel alone - a phone chooses its own conversation - and said even when there is
        // none to name, because the panel waits for this word before reporting its own (see App).
        if (client.isLocal) batch += activeTabMessage()
        // The tabs that can be opened again, for "Recently closed" - to the desk alone, like the tab on screen.
        if (client.isLocal) batch += closedTabsMessage()

        // The registry's tabs, plus any conversation that has a journal without being in it. The second
        // part should never happen - a tab is opened before anything is said in it - but a feed that
        // exists and is silently not handed over is the worst way for that to go wrong.
        //
        // A tab being closed is neither (see closingTabs): it is still on the strip and may still have a journal, and
        // handed over now its feed - a card on it included - would outlive the close on a phone nobody tells of it
        // afterwards, while a journal asked for here would outlive the tab itself. It is gone, below.
        val known = tabs.tabs().map { it.id }.filterNot { it in closingTabs }
        val present = known + journals.keys.filterNot { it in known || it in closingTabs }
        // Present when listed, closed by the time its turn here came - handed the empty feed with the rest that is gone.
        val closedMeanwhile = mutableListOf<String>()
        // The turn each feed that replaces a phone's screen was cut in, by the entry that opened it; zero at rest.
        val turnAtCut = mutableMapOf<String, Long>()
        for (sessionId in present) {
            if (!catchUp.wants(sessionId)) continue

            // Asked for under the gate a close is first marked by (see closeSession), and only while the tab or its
            // journal is still here: journal() makes one when there is none, and one made after the close took the
            // tab's journal away would stand for the closed tab for good. Taken before the mark, the journal is the
            // one the close then takes away as it always does. Its lock and its snapshot are taken with it, for the
            // same reason - and so that a tab closed and opened again right here is not read half from each.
            val taken = synchronized(queueGate) {
                val stillHere = sessionId !in closingTabs && (tabs.contains(sessionId) || journals.containsKey(sessionId))
                if (stillHere) Triple(journal(sessionId), lock(sessionId), snapshot(sessionId)) else null
            }
            if (taken == null) {
                closedMeanwhile += sessionId
                continue
            }
            val (journal, journalLock, snapshot) = taken
            // One cut, under the lock every entry is written and applied under (see broadcastWith): what the
            // client holds, the turn under way, the tail and the number it ends at. The turn named is the one
            // this tail ends in, and an end of it is in the tail.
            val seen: Long
            val snapshotAtCut: SessionSnapshot
            val tail: SessionJournal.Tail
            val upTo: Long
            synchronized(journalLock) {
                // What a client holds of a feed the journal has started over from is nothing (see SessionJournal.wiped).
                seen = (since[sessionId] ?: 0).takeUnless(journal::wiped) ?: 0
                snapshotAtCut = snapshot.get()
                tail = journal.tail(seen, catchUp.budget())
                upTo = journal.lastSeq()
            }

            batch += restoreStarted(sessionId, from = seen, truncated = tail.truncated)

            // A feed built from nothing gets the window's last exact figure first (see lastContextMessage).
            if (seen == 0L || tail.truncated) lastContextMessage(sessionId, snapshotAtCut)?.let { batch += it }
            // And whether fast mode is asked for, ahead of the tail too: the feed notes "it did not turn on" by
            // what the CLI said at each turn of the tail and by the ask (see noteFastReport in feed/build.ts),
            // and told after the tail, a client would rebuild the feed without the notes the others saw.
            conversations.fastMode(sessionId)?.let { batch += fastModeMessage(sessionId, it) }

            tail.entries.forEach { entry -> batch += SessionMessages.stamp(entry.json, entry.seq, entry.at) }

            // The answer being printed at this very moment: it is not in the journal (see SessionStream)
            // and without it a conversation joined mid-turn looks frozen.
            val stream = streams[sessionId]
            if (stream != null && !stream.isEmpty()) {
                batch += buildJsonObject {
                    put("type", "streamingText")
                    put("sessionId", sessionId)
                    put("text", stream.text())
                    put("thinking", stream.thinking())
                }.toString()
            }

            // Its pins, inside the restore, so they land in one go with the rows they name (see the `pins` message).
            if (client.isLocal) pinsMessage(sessionId)?.let { batch += it }

            // A phone handed only the end of a long turn has no entry left saying the turn runs, nor since
            // when: it drew the conversation at rest, with no Stop and no time under the answer. It is told
            // which entry opened the turn, and when the work began, beside the entries rather than as one
            // of them (see RunningTurn in mobile/feed.ts). The panel is handed the whole journal and has
            // its own Stop to keep.
            val running = snapshotAtCut.takeIf {
                !client.isLocal && tail.truncated && it.status == SessionSnapshot.STATUS_RUNNING && it.runningSeq > 0
            }
            batch += restoreFinished(sessionId, upTo = upTo, running = running)
            // Only for a client that asked for this conversation by name, which is what a phone does.
            if (catchUp.sessions != null && (seen == 0L || tail.truncated)) {
                turnAtCut[sessionId] = snapshotAtCut.runningSeq
            }

            // What its mods have standing now - a status line, the panes they hold open. Not in the journal
            // (see ModStates), so this is the only way a client joining now learns it.
            modStates.of(sessionId).forEach { line -> batch += agentEnvelope(sessionId, line) }

            // What this conversation is waiting to say. Not in the journal (see sendQueue), so a client
            // that was not listening when the list last changed has no other way to learn it - and one
            // that opens the panel over a queue put there from a phone would otherwise show none of it.
            val waiting = queued.of(sessionId)
            if (waiting.isNotEmpty()) batch += queueMessage(sessionId, waiting)

            // And whether a terminal holds it. Live rather than journalled, like the queue: it is a state
            // and not something said in the conversation (see [terminalChanged]).
            terminal.stateOf(sessionId)?.let { batch += terminalMessage(sessionId, it) }

            // And what it works at: the effort is told by nobody but us (see [changeEffort]), so a client
            // joining now has no other way to learn it. A conversation that has not started yet says
            // nothing here - the setting is the honest answer for it - unless it was opened with a choice
            // of its own, and then that choice is (see [plannedMessages]).
            conversations.effort(sessionId)?.let { batch += effortMessage(sessionId, it) }
            conversations.model(sessionId)?.let { batch += modelMessage(sessionId, it) }
            batch += plannedMessages(sessionId)
            conversations.conversationIdOf(sessionId)?.let { batch += conversationMessage(sessionId, it) }
            batch += accountMessage(sessionId, conversations.accountOf(sessionId))
        }

        // A conversation asked for by name that this project no longer has - a tab closed while the phone
        // watching it was away. Left unanswered, the phone kept its old feed and the question on it stood
        // open: answered there, the answer found nobody waiting, went out as an ordinary message and opened
        // a tab of its own under that name - a new conversation with no idea what it was answering (seen in
        // a live IDE). An empty restore replaces that feed. Said without asking for a journal: one created
        // here would take the closed tab's mark (see closedJournals) and stand as present for every attach.
        val gone = catchUp.sessions.orEmpty().filter { it !in present || it in closedMeanwhile }
        for (sessionId in gone) {
            batch += restoreStarted(sessionId, from = 0, truncated = false)
            batch += restoreFinished(sessionId, upTo = 0)
        }

        client.deliver(batch)

        // The tab may have come back while this was put together, and what it said in the meantime would have
        // reached the client ahead of the empty restore and been wiped by it. Asked once more after the batch
        // went: whatever it says from now on comes behind the empty feed, and what it said before is handed
        // over whole.
        //
        // So is a conversation whose turn ended or began in that gap: what said so was wiped the same way, and the
        // phone would show the turn as it was at the cut until something else was said there. Only a restore that
        // replaces the screen, from nothing or cut short: one that goes on from what the phone holds leaves the turn
        // as it came. And not for ever: a hand-over lasts as long as the network takes, and turns can go on changing.
        val returned = gone.filter { it !in closingTabs && (tabs.contains(it) || journals.containsKey(it)) }
        val turned = turnAtCut.filter { (id, turn) -> turnChecks > 0 && snapshots[id]?.get()?.runningSeq != turn }.keys
        if (returned.isNotEmpty() || turned.isNotEmpty()) {
            attach(clientId, catchUp = catchUp.copy(sessions = returned.toSet() + turned), turnChecks = turnChecks - 1)
            return
        }

        // Nobody has asked the CLI anything yet in this project - the facts a client draws its first
        // screen from have to be collected. Every one of them costs a process, which is exactly why it
        // happens once here rather than on every join.
        //
        // By its own flag rather than by "the cache is empty", which is what this was and which was
        // wrong in a way that took a live IDE to notice: the relay connection reports its state through
        // the same cache and does it first, so the cache was never empty by the time the panel asked -
        // and the panel sat on "checking Claude Code…" forever.
        warmUpIfNeeded()
    }

    /**
     * Collect the project's facts, once, if nobody has yet.
     *
     * Called from [attach] for a client that has joined, and from the network agent for a phone that has
     * subscribed to the project without joining as a client. The second is not an edge: a window whose
     * panel was never opened has no client at all, and the phone reaching it from elsewhere is exactly
     * the moment those facts are wanted.
     *
     * By its own flag rather than by "the cache is empty" - see the note at the end of [attach].
     */
    fun warmUpIfNeeded() {
        if (warmed.compareAndSet(false, true)) warmUp()
    }

    /**
     * How much of this project one joining client is handed.
     *
     * The panel takes all of it and should: it is the same machine, the messages are already in that
     * process's memory, and a tab that came back missing its middle would be a worse defect than any
     * amount of copying. A phone is the opposite case in every particular - it asked for one
     * conversation, it is on somebody's mobile data, and what stands between it and the IDE holds a
     * bounded queue (see RemoteOutbox).
     *
     * That queue is why this exists rather than as a kindness about data. Handing a working day's
     * journal - up to two thousand entries and eight megabytes - to a phone overflowed the queue in one
     * go, and an overflowed queue is thrown away whole: a long conversation opened from a phone came up
     * blank and stayed blank, while a short one worked. The budget is what keeps the two ends of that
     * pipe in proportion; the note about what was left out reaches the screen (see restoreStarted).
     */
    internal data class CatchUp(
        /** Which conversations to hand over - null means every one this project has. */
        val sessions: Set<String>? = null,
        val maxEntries: Int = Int.MAX_VALUE,
        val maxChars: Long = Long.MAX_VALUE,
        /** How the traffic beside the conversation is thinned, if at all - see SessionJournal.Thinning. */
        val thinning: SessionJournal.Thinning? = null,
    ) {
        fun wants(sessionId: String): Boolean = sessions?.contains(sessionId) ?: true

        fun budget(): SessionJournal.Budget = SessionJournal.Budget(maxEntries, maxChars, thinning)

        companion object {
            val EVERYTHING = CatchUp()

            /**
             * One conversation, and its end rather than its whole. Three hundred entries is a long
             * evening of work in one tab, and a megabyte is what a phone can take without the screen
             * standing empty while it arrives.
             *
             * Counted in the conversation's own entries, with the subagents' calls and the tasks'
             * progress thinned on a budget of their own: counted together, a subagent at work for an hour
             * spent the whole of it on its own steps, and the phone opened on a card's log with no
             * conversation around it - or on nothing at all, the card itself having fallen off the front.
             */
            fun tailOf(sessionId: String): CatchUp =
                CatchUp(
                    sessions = setOf(sessionId),
                    maxEntries = REMOTE_MAX_ENTRIES,
                    maxChars = REMOTE_MAX_CHARS,
                    thinning = REMOTE_THINNING,
                )

            const val REMOTE_MAX_ENTRIES = 300

            const val REMOTE_MAX_CHARS = 1024L * 1024

            /**
             * Thirty steps of each subagent is the end of its log as a card on a phone shows it; a hundred
             * and fifty and half a megabyte together is five of them at work at once.
             */
            val REMOTE_THINNING = SessionJournal.Thinning(perStrand = 30, maxEntries = 150, maxChars = 512L * 1024)
        }
    }

    /**
     * Collect what the project's first screen is made of. Deliberately not in the constructor: creating
     * the hub must start nothing at all, or merely having the plugin installed would run three CLI
     * processes in every open project.
     */
    private fun warmUp() {
        // Each on its own, because one of them failing must not take the rest with it. They are
        // independent facts, and the sign-in is the one the first screen depends on: a project whose
        // git status happened to throw would otherwise leave the panel on "checking Claude Code…"
        // forever, with nothing to say why.
        for ((what, collect) in listOf<Pair<String, () -> Unit>>(
            "the project" to { catalog.sendInit() },
            "the branch" to { catalog.refreshBranch() },
            "the pull request" to { catalog.refreshPullRequest() },
            "the sign-in" to { auth.check() },
            "the available modes" to { auth.checkModeAvailability() },
            "the file list" to { catalog.refreshFiles() },
            "the command hints" to { catalog.refreshCommandHints() },
            // The catalogue the agent named last time round: without it a panel just opened hints at
            // nothing but what lies on disk (see ProjectCatalog.sendCommands).
            "the commands" to { catalog.sendCommands() },
            "the remote state" to { broadcastRemoteState() },
            // Nobody else says it. `init` carries the language too, but it never leaves this machine
            // (see RemoteFeed), so without this a phone was drawn in English for ever - including on the
            // Chinese IDE the whole setting exists for, where nothing is ever chosen by hand and the
            // only other caller (the language screen) is therefore never reached.
            "the language" to { catalog.sendLocale() },
            // And how much colour the gauges keep, for the same reason and with a sharper edge: outside
            // `init` this is only ever told when somebody changes it, so a phone that connected after
            // the change - or simply reloaded the page - came back to the red its owner had damped, and
            // stayed there until the slider was touched again at the desk.
            "the gauges' colour" to { catalog.sendCalmColors() },
            // And the models added by hand, for the same reason: `init` does not carry them, so without
            // this a phone would never learn them - and the panel would draw an empty settings row over
            // a list that is not empty.
            "the custom models" to { catalog.sendCustomModels() },
            /*
             * The rounds of work this project has written down - and, with them, the clock that watches
             * their hours and the queue's own beat (see ScenarioDesk's constructor).
             *
             * That clock is the reason this line exists rather than the list. The desk is built lazily,
             * and the only thing that used to build it was somebody pressing the scenarios button in
             * this project: until that press, an hour set for nine in the morning came and went with
             * nothing looking at it, and a queue lined up the night before stood still after a restart.
             * Neither said anything - there was no code running to say it.
             *
             * The list is worth collecting here for its own sake too: a phone subscribing to the project
             * is handed the cache as it stands, and an empty cache is a screen on "Loading…".
             */
            "the scenarios" to { scenarios.sendList() },
        )) {
            runCatching(collect).onFailure { thisLogger().warn("Could not collect $what", it) }
        }
    }

    fun detach(clientId: String) {
        clients.remove(clientId)
        countWatchers()
    }

    /**
     * Who is watching this project right now.
     *
     * "It is always visible in the IDE that someone is connected remotely" is a requirement rather than
     * a decoration (see the plan's §3.4), and it is cheaper to build while there are two clients on one
     * machine than to add once there is a phone across the city.
     *
     * The panel itself is counted but not shown: a person does not need telling that the window they
     * are looking at is open.
     */
    /**
     * Whether this IDE can be reached from outside, and how that is going. Asked for by the panel when
     * it opens its remote access screen, and pushed by the agent whenever the connection moves.
     */
    fun broadcastRemoteState() {
        val agent = RemoteAgent.getInstance()
        val remote = RemoteState.getInstance()

        broadcastProject(
            buildJsonObject {
                put("type", "remoteState")
                put("state", agent.state().name.lowercase())
                put("enabled", agent.enabled())
                put("relay", agent.relayUrl())
                put("agentId", remote.agentId())
                agent.fingerprint()?.let { put("fingerprint", it) }
                // Whether a pairing made now would still be there tomorrow. An IDE set not to remember
                // passwords accepts the write and forgets it, which without this reads as an endless
                // cycle of pairing a phone that never stays paired.
                put("keysKept", RemoteKeys.usable(remote.agentId()))
                putJsonArray("devices") {
                    for (device in remote.devices()) {
                        addJsonObject {
                            put("id", device.id)
                            put("label", device.label)
                            put("fingerprint", device.fingerprint)
                            put("pairedAt", device.pairedAt)
                            put("lastSeenAt", device.lastSeenAt)
                        }
                    }
                }
                agent.pairingOffer()?.let { (url, expiresAt) ->
                    putJsonObject("pairing") {
                        put("url", url)
                        put("expiresAt", expiresAt)
                    }
                }
                agent.pendingPairing()?.let { (deviceId, label, fingerprint) ->
                    putJsonObject("pending") {
                        put("deviceId", deviceId)
                        put("label", label)
                        put("fingerprint", fingerprint)
                    }
                }
            }.toString(),
        )
    }

    /**
     * How many devices are watching over the network right now, as the agent counts them.
     *
     * Reported rather than inferred: from here, the whole relay is one client no matter how many
     * phones are behind it, and "one client" is exactly what the count must not say when two people
     * are watching - or when nobody is.
     */
    fun noteRemoteWatchers(count: Int) {
        if (remoteWatchers.getAndSet(count) != count) countWatchers()
    }

    /**
     * Who else is watching this project, for the statistics (see StatsCollector.noteWatchers).
     *
     * Counted and no longer said: the panel's header showed it once as "◉ 2" beside the branch, and both left
     * it for a new tab and a fork (2026-10-21). The phone never read it.
     */
    private fun countWatchers() {
        // The panel is itself a client and is no one else watching. Neither is the relay's own
        // connection - what matters there is the devices behind it, which it counts for us.
        val local = clients.values.count {
            !it.id.startsWith(PANEL_PREFIX) && !it.id.startsWith(RELAY_PREFIX)
        }

        stats.noteWatchers(local + remoteWatchers.get())
    }

    /**
     * Whether this client sits on this machine.
     *
     * What is decided from a phone differs from what is decided at the desk - approving a plan most of
     * all (see SessionPermissions.decidePlan) - and so does the size of what is answered, because a
     * phone's frame is capped and ours is not (see ClaudeHistory.earlier).
     *
     * A client nobody knows is not this IDE. It used to be, on this road, and not on the other one - two
     * ways of asking the same question that answered a vanished client the opposite way, so a page of
     * history for one and the same departed client came out phone-sized or desk-sized depending on which
     * of the two was asked. Being this IDE is what grants the right to ask for anything at all
     * (see SessionCommands.handle); a client that is not in the room does not inherit it.
     */
    fun isLocal(clientId: String): Boolean = clients[clientId]?.isLocal ?: false

    /** Someone is watching right now - see the schedules that are pointless without one. */
    fun hasClients(): Boolean = clients.isNotEmpty()

    // --- Sending ----------------------------------------------------------------

    /**
     * A message about one conversation: numbered, kept, and sent to everyone watching.
     *
     * Everything a client would need to rebuild the feed comes this way. What does not: the deltas of
     * the answer being printed (see [emitLive]) and answers addressed to whoever asked (see [emitTo]).
     */
    fun broadcast(sessionId: String, json: String, strand: SessionJournal.Strand? = null) =
        broadcastWith(sessionId, strand) { json }

    /**
     * [broadcast] of a message made under the journal's lock, from the journal itself - for one that has to
     * be the very next entry after what it did to the journal (see [cutBack]).
     */
    private fun broadcastWith(sessionId: String, strand: SessionJournal.Strand? = null, make: (SessionJournal) -> String) {
        val at = System.currentTimeMillis()

        // The reason a notification might be worth sending is a transition rather than a message: "a
        // permission appeared" rather than "here is a permission". Only this line knows both sides of
        // it, so it is worked out here and handed on - anywhere else it would be guesswork.
        lateinit var before: SessionSnapshot
        lateinit var after: SessionSnapshot

        val (trimmed, stamped) = synchronized(lock(sessionId)) {
            val journal = journal(sessionId)
            val trimmed = JournalTrim.trim(make(journal))
            val entry = journal.append(trimmed, at, strand)
            // Applied under the journal's lock, in the journal's own order. Applied after it, two writers
            // could land in the snapshot the other way round: a `running` repeated into a turn, applied after
            // the `idle` that followed it, read as a turn opening (see SessionSnapshot.runningSeq) - and a
            // phone joining later was told a finished turn still ran. A client joining reads the snapshot
            // and the journal under the same lock (see [attach]).
            after = snapshot(sessionId).updateAndGet { current ->
                before = current
                SessionSnapshots.apply(current, trimmed, at, entry.seq)
            }
            trimmed to SessionMessages.stamp(trimmed, entry.seq, entry.at)
        }

        val reason = NotificationReasons.of(trimmed, before, after)

        deliver(stamped)

        // A turn a rewind is stopping can close with a result of its own before the rewind answers - and that
        // is not work finished, it is work the person has just thrown away (see [rewind]).
        val rewound = reason == NotificationReasons.TURN_FINISHED && sessionId in rewinding
        if (reason != null && !rewound) {
            notificationListener?.invoke(sessionId, reason, targetOf(trimmed))
        }

        // A phone's list is drawn from these fields, and it is not on the receiving end of this message: it
        // watches one conversation and hears nothing about the others. Without this the list only caught up
        // when the phone next asked - up to half a minute later, which on a screen someone is holding reads
        // as a card that simply refuses to say it is working. The agents count too: the work goes on after
        // the turn that raised them, and the row says how many are left (see RemoteAgent.inventoryBody).
        if (
            before.status != after.status ||
            before.awaitsYou != after.awaitsYou ||
            before.pendingAgents.size != after.pendingAgents.size
        ) {
            inventoryChanged()
        }
    }

    /**
     * A message that is true only right now: the deltas of an answer being printed. Nothing is kept and
     * no number is spent - a client that missed them gets the fold instead (see [attach]).
     */
    fun emitLive(json: String) {
        deliver(json)
    }

    /** A project-wide message: kept as the latest of its kind and sent to everyone. */
    fun broadcastProject(json: String) {
        val type = messageType(json)
        if (type == "accounts" || type == "models") dropForgottenCatalogues()
        if (type == "models") {
            val message = Json.parseToJsonElement(json) as JsonObject
            val account = message.text("account")
            if (!ClaudeAccounts.getInstance().canSelect(account)) return
            modelCatalogues[account] = message
        } else if (type.isNotEmpty()) projectCache[type] = json

        deliver(json)
    }

    /**
     * An answer to one client's question - the clipboard, a command's output, the history list. It is
     * of no interest to anyone else and would be noise in the journal.
     */
    fun emitTo(clientId: String, json: String, asker: String = clientId) {
        val client = clients[clientId] ?: return

        if (asker == clientId) client.answer(listOf(json)) else client.answerOne(asker, listOf(json))
    }

    private fun deliver(json: String) {
        for (client in clients.values) {
            runCatching { client.deliver(listOf(json)) }
                .onFailure { thisLogger().warn("A client could not take a message", it) }
        }
    }

    // --- The conversations' own events -------------------------------------------

    /**
     * A line from the agent's stream.
     *
     * [replay] marks a past conversation being read off disk rather than a live turn - the mark travels
     * onwards untouched, because the interface treats the two differently (see feed/build.ts).
     */
    fun onAgentLine(sessionId: String, incoming: String, replay: Boolean = false) {
        // Not an event at all - there is nothing to put into an envelope. A live process does not bring
        // such a line this far (see ClaudeSession.noteDiagnostic), but an old transcript may hold one.
        if (!incoming.startsWith("{")) return

        // A big edit the CLI reported without its diff gets one worked out here, before anybody sees the line
        // (see UndiffedEdits). Only live: a transcript is read long after the copies it would need moved on.
        val line = if (replay) incoming else undiffed.fill(incoming, conversations.conversationIdOf(sessionId))
        // The files the agent's edit calls name, its subagents' too: a file another tab's agent named is that tab's (see
        // TurnFootprint).
        if (!replay) footprint.noteLine(sessionId, line)

        // A mod speaking to a surface: decided before anything else here, because what it says most often -
        // "draw me again", up to ten times a second - must never reach the journal (see ModLines). Only a
        // live process says it; a transcript read off disk goes on as it always has.
        if (!replay) {
            val kind = ModLines.kindOf(line)
            if (kind != null) {
                takeModLine(sessionId, line, kind)
                return
            }
        }

        // A process reporting what it came up with names every command it knows, the MCP servers' ones
        // included - the one place they can be learned from at all (see ProjectCatalog.noteCommands).
        // Not from a replay: an old transcript holds no such event, and a line read off disk says
        // nothing about what is connected right now.
        //
        // The CLI's later catalogue is read there for the commands a mod added, and goes no further: no screen
        // draws it - the feed passes over it - and it is the whole catalogue with descriptions, tens of
        // kilobytes, sent again on every change (measured on 2.1.293). Kept, it was journaled and carried to
        // the phone every time a process came up.
        if (!replay && catalog.noteCommands(sessionId, line)) return

        // The limit picture changes on its own, without anyone asking: extra usage begins the moment a
        // window runs out. Not from a replay for the same reason - an old transcript says nothing about
        // the state of the subscription right now.
        //
        // The moment it begins is also worth a phone: from it on the work is paid for on top of the
        // plan. It is announced from here rather than from the notification rules, because "it has just
        // begun" is a change of state and the state lives there - the event itself repeats on every
        // turn while it holds (see NotificationReasons.EXTRA_USAGE).
        if (!replay && usage.noteRateLimit(sessionId, line)) {
            notificationListener?.invoke(sessionId, NotificationReasons.EXTRA_USAGE, "")
        }

        // A limit that stopped this tab is waited out and the work carried on after it (see [noteLimitRefusal]).
        if (!replay) noticeLimit(sessionId, line)

        rawListeners.forEach { it(sessionId, line, replay) }

        val replayFlag = if (replay) ""","replay":true""" else ""
        val envelope = """{"type":"agent","sessionId":"$sessionId"$replayFlag,"event":$line}"""

        // /clear leaves the conversation without its past, and so should the journal: a client joining
        // later must not be handed a feed of a conversation that no longer exists. The event itself
        // still goes out and into the empty journal - it is the mark in the feed that says what happened.
        if (line.contains(RESET_MARKER)) {
            stream(sessionId).clear()
            tabs.resetTitle(sessionId)
            // The journal, the snapshot and the mark that says so, in one step under the journal's lock: a
            // `running` written in between stood in the journal before the mark and in the snapshot after it,
            // and a phone handed a tail without the mark was told of a turn the reset had ended (see [attach]).
            broadcastWith(sessionId) { journal ->
                journal.reset()
                snapshot(sessionId).set(SessionSnapshot(title = "", titleSource = SessionSnapshot.TITLE_DEFAULT))
                envelope
            }
            // The mods live on in the same process, and so does what they have standing - but the screens
            // have just let go of the conversation's state with everything else (see ModStates).
            modStates.of(sessionId).forEach { kept -> emitLive(agentEnvelope(sessionId, kept)) }
            broadcastSessions()
            return
        }

        if (stream(sessionId).accept(line)) {
            emitLive(envelope)
            return
        }

        // A subagent's step or a task's progress is kept as such, so that the journal can let go of a
        // report the next one repeats and a phone can be handed the conversation rather than the traffic
        // beside it (see SessionJournal.Strand).
        broadcast(sessionId, envelope, JournalStrands.of(line))
    }

    /** One of a mod's lines, sent the way its kind says - see ModLines.Kind. */
    private fun takeModLine(sessionId: String, line: String, kind: ModLines.Kind) {
        when (kind) {
            ModLines.Kind.DROP -> Unit
            ModLines.Kind.STATE -> {
                ModLines.slotOf(line)?.let { slot -> modStates.keep(sessionId, slot, line) }
                emitLive(agentEnvelope(sessionId, line))
            }
            ModLines.Kind.LIVE -> emitLive(agentEnvelope(sessionId, line))
            ModLines.Kind.FEED -> broadcast(sessionId, agentEnvelope(sessionId, line), ModLines.strandOf(line))
        }
    }

    /**
     * The process whose mods put a state on the screens is gone or replaced, and the state with it: take it
     * off every screen. Nothing at all for a conversation whose mods never said anything - which is every
     * conversation without a mod.
     */
    private fun letModsGo(sessionId: String) {
        modStates.clear(sessionId).forEach { slot ->
            ModLines.cleared(slot)?.let { line -> emitLive(agentEnvelope(sessionId, line)) }
        }
    }

    private fun agentEnvelope(sessionId: String, line: String): String =
        """{"type":"agent","sessionId":"$sessionId","event":$line}"""

    fun sendStatus(sessionId: String, state: String) {
        stats.noteStatus(sessionId, running = state == SessionSnapshot.STATUS_RUNNING)

        broadcast(
            sessionId,
            buildJsonObject {
                put("type", "status")
                put("sessionId", sessionId)
                put("state", state)
            }.toString(),
        )

        // The turn is over - whatever was written while it ran gets said now. After the status has gone
        // out rather than before it: what a client sees is the conversation coming free and the queued
        // message starting the next turn, in that order.
        if (state != SessionSnapshot.STATUS_RUNNING) runQueued(sessionId)

        // A turn may have changed what is remembered of the tab. Not the one place a new conversation is learnt,
        // though: the status of the turn that starts it goes out before its process has said its identifier,
        // and the end of that turn may never come - it is learnt the moment it is said (see onConversationBorn).
        rememberTabs()
    }

    fun sendError(sessionId: String, text: String) {
        if (text.isBlank()) return

        diagnostics.forEach { it(sessionId, text) }

        broadcast(
            sessionId,
            buildJsonObject {
                put("type", "error")
                put("sessionId", sessionId)
                put("message", text)
            }.toString(),
        )
    }

    /**
     * A conversation came up on an account the repository's settings overrule - see AccountOverride.
     *
     * Names only, never values: what stands in that `env` block is a key, and this message is written to
     * the panel's log, kept in a journal and replayed to a phone.
     */
    fun sendAccountOutranked(sessionId: String, names: List<String>) {
        if (names.isEmpty()) return

        broadcast(
            sessionId,
            buildJsonObject {
                put("type", "accountOutranked")
                put("sessionId", sessionId)
                putJsonArray("names") { names.forEach { add(it) } }
            }.toString(),
        )
    }

    /**
     * A conversation's process died on its own rather than at our request. Anything that was running at
     * that moment would otherwise hang in the feed forever.
     */
    fun sendProcessExited(sessionId: String, exitCode: Int) {
        broadcast(
            sessionId,
            buildJsonObject {
                put("type", "processExited")
                put("sessionId", sessionId)
                put("exitCode", exitCode)
            }.toString(),
        )
    }

    /**
     * The tab's name as the CLI's own model picked it. It also lands in the registry: the list of tabs
     * is what a phone reads, and a list of "new session" tells nobody anything.
     */
    fun sendSessionTitle(sessionId: String, title: String) {
        if (!tabs.rename(sessionId, title, SessionSnapshot.TITLE_LLM)) return

        broadcast(
            sessionId,
            buildJsonObject {
                put("type", "sessionTitle")
                put("sessionId", sessionId)
                put("title", title)
            }.toString(),
        )

        broadcastSessions()
    }

    // --- Tabs --------------------------------------------------------------------

    /**
     * A tab was opened. The identifier is made up by whoever pressed the button: "+" has to answer
     * instantly, and a round trip here before the tab appears would be felt.
     */
    fun openSession(
        id: String,
        parentId: String?,
        title: String,
        quote: String,
        /**
         * What this conversation is to start on, when the request said so. Empty - the ordinary case -
         * means the settings decide, exactly as before (see SessionLaunch).
         */
        launch: SessionLaunch = SessionLaunch(),
        /** The parent's message a branch stops short of - see ClaudeSessions.branchFrom. */
        before: String? = null,
    ) {
        val opened = tabs.open(
            id = id,
            parentId = parentId,
            title = title,
            titleSource = if (title.isBlank()) SessionSnapshot.TITLE_DEFAULT else SessionSnapshot.TITLE_HEURISTIC,
        )

        // Only for a tab this request genuinely opened. A refused identifier means the tab belongs to
        // somebody else, and starting theirs on a model chosen here would be the one surprise this
        // whole per-conversation business exists to avoid.
        if (opened && !launch.isEmpty) conversations.rememberLaunch(id, launch)

        if (opened && parentId != null) {
            val parentTitle = tabs.tabs().firstOrNull { it.id == parentId }?.title.orEmpty()
            conversations.branchFrom(parentId, id, before, parentTitle)
            replayFork(id)
        }

        // A tab opened on a choice of its own says so now, not at its first message: a phone's new chat
        // on a model added by hand was drawn by "default" there and by the setting at the desk until then
        // (see [plannedMessages]). A branch has nothing to say here - it is raised at once and announces
        // itself at its birth.
        if (opened) plannedMessages(id).forEach(::emitLive)

        if (opened) {
            val tab = tabs.tabs().firstOrNull { it.id == id }
            stats.noteSessionOpened(id, parentId, groupId = tab?.groupId ?: id, depth = tab?.depth ?: 0)
        }

        // Sent even when the identifier was refused: whoever guessed a taken one has to see the truth
        // rather than a tab that exists only on their screen.
        broadcastSessions()
        if (quote.isNotEmpty()) thisLogger().info("Session $id forked from $parentId")
    }

    /**
     * [byPerson] is a close the person made - the cross, the panel's key - and only such a close is kept to be
     * undone (see [reopenTab]). A tab the hub takes down itself, one whose conversation is gone from the disk
     * after a restart (see [lostTranscript]), is not something anybody would want back.
     */
    fun closeSession(id: String, byPerson: Boolean = false) {
        // From here on nothing more is queued or written into the tab (see isOpen, phoneMayWrite) - marked under the
        // gate a queue admits by, and before the queue is copied below: whatever was queued before this goes with the
        // tab, whatever comes after is turned away.
        val unsent = synchronized(queueGate) {
            if (!closingTabs.add(id)) return
            if (id.startsWith(PHONE_TAB_PREFIX)) {
                closedPhoneTabs += id
            }
            handingOff.remove(id)
        }
        try {
            // While everything the tab held is still here: the draft, the queue, the conversation's id.
            if (byPerson) keepClosed(id, unsent)

            // Before the conversation goes: a rewind it leaves unanswered is answered as the process goes (see
            // AwaitedControls), and finding its tab still holding a queue, it would send it - raising a process
            // for a tab nobody has any more.
            rewinding.forget(id)
            // What this conversation was waiting to say goes with it: there is nothing left to say it to.
            queued.clear(id)
            // A terminal holding it goes on: somebody may well be working there (see TerminalDesk.forget).
            terminal.forget(id)
            conversations.close(id)
            forgetCarryOn(id)
            stats.noteSessionClosed(id)
            // Off the strip, and so off the list the next start brings back. What it held - its draft too - is kept
            // with the tabs closed by hand when the person closed it (see keepClosed): it outlives a restart there, and
            // is let go only when twenty newer closes push it out.
            remembered.remove(id)
            drafts.remove(id)
            pins.remove(id)
            asleepUntilSeen.remove(id)
            arrived.forget(id)
            // In one step with the removal: a journal asked for in between would count from one again.
            journals.compute(id) { _, journal ->
                journal?.let { closedJournals[id] = it.lastSeq() }
                null
            }
            snapshots.remove(id)
            streams.remove(id)
            modStates.clear(id)
            catalog.forgetCommands(id)
            locks.remove(id)
            // An older strip (attach, for example) can arrive after a newer one. Tell the other windows
            // explicitly which feed to release, before reopening can reuse its id. This is strip traffic
            // like sessions, outside the journal and outside the phone's subscription to a sessionId.
            deliver(buildJsonObject {
                put("type", "sessionClosed")
                put("tabId", id)
            }.toString())
            tabs.close(id)
        } finally {
            closingTabs -= id
        }
        broadcastSessions()
        if (byPerson) sendClosedTabs()
    }

    /**
     * The heuristic name the interface guessed from the first message. It is worked out there rather
     * than here on purpose: the rule already exists in the interface (see deriveSessionTitle), it is
     * the same rule both clients must use, and a second copy in another language would drift from it.
     */
    fun renameSession(id: String, title: String) {
        if (tabs.rename(id, title, SessionSnapshot.TITLE_HEURISTIC)) broadcastSessions()
    }

    /**
     * The name the person typed into the tab. It outranks every other (see SessionRegistry.rename) and
     * goes into the conversation's transcript as well (see ClaudeSession.rename) - the history list, the
     * search and `claude --resume` in a terminal all read names from there, and a name kept only on the
     * strip would be gone the moment the tab is closed.
     *
     * A tab with no conversation behind it yet keeps the name here alone; its conversation takes it with
     * the first message (see ClaudeSession.ownTitle).
     */
    fun nameSession(id: String, title: String) {
        val name = SessionTitle.own(title) ?: return
        if (!tabs.rename(id, name, SessionSnapshot.TITLE_USER)) return

        conversations.rename(id, name)
        broadcastSessions()
    }

    /**
     * The CLI renamed the conversation itself - a `/rename` that reached it, which today means one typed
     * on a phone (the panel runs its own, see panelCommands in catalog.ts). It is the person's name as
     * surely as one typed into the tab, and the tab takes it. As the CLI wrote it rather than through
     * [SessionTitle.own]: cut here, the shorter name would be handed back to the transcript over the whole
     * one with the next process (see ClaudeSession.nameAfterPerson).
     */
    private fun adoptOwnTitle(id: String, title: String) {
        val name = title.trim().takeIf { it.isNotEmpty() } ?: return
        if (tabs.rename(id, name, SessionSnapshot.TITLE_USER)) broadcastSessions()
    }

    fun reorderGroups(groupId: String, beforeGroupId: String?) {
        if (tabs.moveGroup(groupId, beforeGroupId)) broadcastSessions()
    }

    /** A fork moved among its own group's tabs - see SessionRegistry.moveTab. */
    fun reorderTabs(sessionId: String, beforeSessionId: String?) {
        if (tabs.moveTab(sessionId, beforeSessionId)) broadcastSessions()
    }

    fun broadcastSessions() {
        deliver(sessionsMessage())
        // The tabs themselves are half of what a phone's list shows: one opened, closed or renamed
        // changes it as surely as a status does.
        inventoryChanged()
        rememberTabs()
    }

    // --- Tabs that outlive the IDE -------------------------------------------------

    /**
     * Put the tabs the project had open back on the strip - see [TabMemory].
     *
     * Each comes back the way a conversation picked from the history comes back: its transcript played
     * into the feed, its process left down until it is needed. Two things differ, both on purpose. The
     * tab's own model, effort and mode are put back as they stood rather than re-read from the transcript
     * - the chip is what the person last chose, and the transcript only knows what last answered. And no
     * process is raised at all until the tab is looked at (see [asleepUntilSeen]).
     *
     * Nothing here counts as a statistic: a project opened again is not a conversation reopened from the
     * history, and ten tabs coming back are not ten tabs opened today.
     */
    private fun restoreTabs() {
        if (!ClaudePreferences.restoreTabs) return

        val saved = memory.load() ?: return
        // The tabs closed by hand come back too, as tabs to be opened again: the one closed by mistake a
        // minute before the IDE went down is exactly the one somebody reaches for after it is up.
        closedTabs.load(saved.closed)

        val state = TabMemory.restorable(saved)
        if (state.tabs.isEmpty()) return

        // The opening tab stands on the strip so that a panel never starts on an empty one. A strip that
        // comes back has tabs of its own, and an empty "main session" in front of them is a tab nobody
        // opened - on every start, closed or not the time before. Nothing but its line exists yet: it has
        // no conversation, no draft and no name, or it would have come back with the rest.
        //
        // Before the tabs are opened rather than after: a restored tab whose transcript is gone is closed
        // only while another tab stands (see [lostTranscript]), and it is looked for while this loop is
        // still running - the opening tab still there would count as that other one, and go a moment later.
        if (state.tabs.none { it.id == ClaudeSessions.MAIN_SESSION }) tabs.close(ClaudeSessions.MAIN_SESSION)

        // Every tab on the strip before any transcript is looked for: whether a tab whose transcript is gone
        // closes or is cleared depends on whether another tab stands (see [lostTranscript]), and that is
        // asked on the thread reading the first tab's transcript - which used to win the race against the
        // second tab being opened, and leave an empty nameless tab, the very thing closing it was for.
        for (tab in state.tabs) {
            if (tab.id == ClaudeSessions.MAIN_SESSION) {
                if (tab.titleSource != SessionSnapshot.TITLE_DEFAULT) tabs.rename(tab.id, tab.title, tab.titleSource)
            } else {
                tabs.open(id = tab.id, parentId = tab.parentId, title = tab.title, titleSource = tab.titleSource)
            }

            remembered[tab.id] = tab.copy(draft = null, pins = emptyList())
            tab.draft?.let { drafts[tab.id] = it }
            if (tab.pins.isNotEmpty()) pins[tab.id] = tab.pins
        }

        for (tab in state.tabs) {
            // Written down before the conversation is made, which is when it is read (see
            // ClaudeSessions.newSession) - and read again by the first message of a tab that holds only a
            // draft, which has no conversation to make yet.
            val launch = SessionLaunch(model = tab.model, effort = tab.effort, mode = tab.mode, fast = tab.fast.takeIf { it })
            if (!launch.isEmpty) conversations.rememberLaunch(tab.id, launch)

            val conversation = tab.conversationId
            val fork = tab.forkOrigin
            when {
                conversation != null -> {
                    conversations.resume(tab.id, conversation)
                    replayTranscript(
                        tab.id,
                        conversation,
                        adoptTranscriptModel = tab.model.isEmpty(),
                        wakeAfter = false,
                        // A fork whose process named its conversation and was put away before anybody spoke
                        // in it has an id and no transcript: it is still the fork it was, not a lost tab.
                        whenMissing = { if (fork != null) bringBackFork(tab.id, fork, launch) else lostTranscript(tab.id) },
                    )
                }

                // A fork that had not said anything yet: it is still a fork, ending where it was made to end,
                // and it comes back showing what it carries.
                fork != null -> {
                    conversations.restoreFork(tab.id, fork)
                    replayFork(tab.id)
                }

                // The same kept by a version of the panel that remembered only the parent and the message to
                // stop at: worked out against the parent now, which is the next best thing.
                tab.parentId != null -> {
                    val parentTitle = state.tabs.firstOrNull { it.id == tab.parentId }?.title.orEmpty()
                    conversations.branchFrom(tab.parentId, tab.id, tab.forkBefore, parentTitle)
                    replayFork(tab.id)
                }
            }
        }

        tabs.arrange(state.tabs.map { it.id })
        activeTab = state.active
        thisLogger().info("Restored ${state.tabs.size} tabs of ${saved.tabs.size} remembered")
        broadcastSessions()
    }

    /**
     * A restored tab's conversation is not on disk any more - deleted by hand, or cleaned up by the CLI.
     *
     * Asked here, on the thread that reads the transcript anyway, rather than while the tabs are put back
     * (see TabMemory.restorable). A tab that has nothing else goes; one with a draft or a name the person
     * gave it stays for them, as the empty tab it now is - without the conversation, because a first
     * message into it would ask the CLI to continue a transcript that is gone, and the CLI refuses to
     * start at all.
     *
     * The last tab on the strip is emptied rather than closed, name and all. The opening tab is no longer
     * there to fall back on (see [restoreTabs]), and the CLI clears out old transcripts by itself: a
     * project left alone for a month would otherwise open on a strip with nothing on it.
     */
    private fun lostTranscript(sessionId: String) {
        synchronized(losing) {
            val tab = remembered[sessionId] ?: return
            thisLogger().info("A restored tab's conversation is gone from disk")

            val named = tabs.titleSource(sessionId) == SessionSnapshot.TITLE_USER
            val alone = tabs.tabs().none { it.id != sessionId }

            if (!drafts.containsKey(sessionId) && !named && !alone) {
                closeSession(sessionId)
                return
            }

            remembered[sessionId] = tab.copy(conversationId = null)
            conversations.close(sessionId)
            val launch = SessionLaunch(model = tab.model, effort = tab.effort, mode = tab.mode, fast = tab.fast.takeIf { it })
            if (!launch.isEmpty) conversations.rememberLaunch(sessionId, launch)
            if (!drafts.containsKey(sessionId) && !named) tabs.resetTitle(sessionId)
            // The messages they named went with the transcript.
            pins.remove(sessionId)
            resetJournal(sessionId)
            broadcastSessions()
        }
    }

    /**
     * The tabs as they stand now, handed to the memory. Called on every change that could matter - a tab
     * opened, closed, renamed or moved, a new conversation given its identifier, a turn over, a model,
     * effort or mode applied, a draft, the tab on screen - and cheap when nothing changed, because the
     * memory writes only a list it has not written yet.
     */
    private fun rememberTabs(atOnce: Boolean = false) {
        if (!ClaudePreferences.restoreTabs) return

        // One at a time: a list read on one thread and handed over after a newer one read on another
        // would be written last, and stand on disk until the next change.
        synchronized(memory) { rememberTabsNow(atOnce) }
    }

    private fun rememberTabsNow(atOnce: Boolean) {
        val list = tabs.tabs().map { tab -> tabSnapshot(tab).also { remembered[tab.id] = it.copy(draft = null, pins = emptyList()) } }

        memory.remember(
            TabMemory.State(active = activeTab?.takeIf { tabs.contains(it) }, tabs = list, closed = closedTabs.chats()),
            atOnce,
        )
    }

    /**
     * One tab as it is kept - for the strip remembered across a restart, and for a tab closed by hand (see
     * [keepClosed]): the same record, so that a tab comes back the same way whichever of the two brings it.
     */
    private fun tabSnapshot(tab: SessionRegistry.Tab): TabMemory.Tab {
        val before = remembered[tab.id]
        val conversationId = conversations.conversationIdOf(tab.id) ?: before?.conversationId

        return TabMemory.Tab(
            id = tab.id,
            parentId = tab.parentId,
            // Kept for a born fork too: its process may have named a conversation that never reached the disk
            // (see restoreTabs). Only when already known - this runs on any thread, the panel's included.
            forkOrigin = conversations.forkOriginIfKnown(tab.id) ?: before?.forkOrigin,
            // Only for a fork whose origin is not worked out yet - kept by an older panel, or asked a moment
            // ago and still being resolved.
            forkBefore = before?.forkBefore.takeIf { conversationId == null && before?.forkOrigin == null },
            title = tab.title,
            titleSource = tab.titleSource,
            conversationId = conversationId,
            model = conversations.model(tab.id) ?: before?.model.orEmpty(),
            effort = conversations.effort(tab.id) ?: before?.effort.orEmpty(),
            mode = conversations.permissionMode(tab.id) ?: before?.mode.orEmpty(),
            fast = conversations.fastMode(tab.id) ?: conversations.planned(tab.id)?.fast ?: before?.fast ?: false,
            draft = drafts[tab.id],
            pins = pins[tab.id].orEmpty(),
        )
    }

    /**
     * The panel's draft for one tab - what is in its input field, attachments and quotes included. Null
     * or empty means the field is empty: the message went, or the words were deleted.
     */
    fun saveDraft(sessionId: String, draft: JsonObject?) {
        if (!tabs.contains(sessionId)) return

        if (draft == null || !TabMemory.hasDraft(draft)) drafts.remove(sessionId) else drafts[sessionId] = draft
        rememberTabs()
    }

    /** The drafts held for the panel, to hand to one that has just loaded (see ClaudePanel.sendDrafts). */
    fun heldDrafts(): Map<String, JsonObject> = drafts.filterKeys { tabs.contains(it) }

    /**
     * The panel's pins for one tab, whole - on every change of them: a pin put up or taken off, the
     * conversation cleared or rewound, an answer pinned while it was printed getting its name.
     */
    fun savePins(sessionId: String, list: JsonArray?) {
        if (!tabs.contains(sessionId)) return

        val read = TabMemory.pinsOf(list)
        if (read.isEmpty()) pins.remove(sessionId) else pins[sessionId] = read
        rememberTabs()
    }

    // --- Tabs closed by hand, to open again ------------------------------------------

    /** What came back of a closed tab - see [reopenTab]. */
    sealed interface Reopened {
        /** A conversation's tab, back on the strip - and what was in its field, for the panel that asked. */
        data class Chat(val sessionId: String, val draft: JsonObject?) : Reopened

        /** One of the panel's own tabs, which only the page can open - where it stood, in the page's words. */
        data class Panel(val id: String, val place: JsonObject?) : Reopened
    }

    /**
     * A tab the person is closing, written down to be opened again - see [ClosedTabs].
     *
     * The record is the one the strip is remembered by across a restart (see [tabSnapshot]), and for the same
     * reason: what a tab holds is the conversation, the name, the model, effort and mode it ran on, and the
     * words in its field, and that is everything needed to put it back. Plus where it stood, so that it goes
     * back there rather than to the end, and what it was waiting to say.
     *
     * A tab with none of it - an empty "New chat" - is not kept: opening it again would be a new tab, and a
     * press of the key spent on one would bring back nothing anybody lost.
     */
    private fun keepClosed(id: String, unsent: SessionQueue.Entry?) {
        val all = tabs.tabs()
        val tab = all.firstOrNull { it.id == id } ?: return
        val kept = tabSnapshot(tab)
        val queue = listOfNotNull(unsent) + queued.of(id)

        val named = kept.titleSource == SessionSnapshot.TITLE_USER
        if (kept.conversationId == null && kept.forkOrigin == null && !TabMemory.hasDraft(kept.draft) && !named && queue.isEmpty()) {
            return
        }

        closedTabs.push(
            ClosedTabs.Chat(
                kept = TabMemory.Closed(
                    tab = kept,
                    groupId = tab.groupId,
                    depth = tab.depth,
                    groupsLeft = all.map { it.groupId }.distinct().takeWhile { it != tab.groupId },
                    tabsLeft = all.filter { it.groupId == tab.groupId }.takeWhile { it.id != id }.map { it.id },
                    closedAt = System.currentTimeMillis(),
                ),
                queue = queue,
                countedOn = stats.countedOn(id),
            ),
        )
    }

    /**
     * One of the panel's own tabs was closed - the statistics, the scenarios, a run being watched. Only the page
     * knows it existed, so the page says so; kept here so that it takes its turn among the conversations (see
     * [ClosedTabs]). What it is and where it stood are the page's words, carried back to it as they came.
     */
    fun notePanelTabClosed(id: String, title: String, place: JsonObject?) {
        if (id.isEmpty() || id.length > PANEL_TAB_ID_LIMIT) return

        closedTabs.push(
            ClosedTabs.Panel(
                id = id,
                title = title.take(PANEL_TAB_TITLE_LIMIT),
                place = place?.takeIf { it.toString().length <= PANEL_TAB_PLACE_LIMIT },
                closedAt = System.currentTimeMillis(),
            ),
        )
        sendClosedTabs()
    }

    /**
     * Open a closed tab again - the latest one, or the one named by [key] (a row of "Recently closed" on the
     * history screen). Null when there is nothing to bring back.
     *
     * [openPanels] are the panel's own tabs on the strip right now, which only the page knows: one of them
     * closed and then opened from the menu is not opened a second time - the key moves on to the next tab
     * instead (see ClosedTabs.take). A conversation open again in some tab is found the same way, here.
     *
     * Reads the disk (whether a conversation is still there), so not for the panel's thread. One at a time:
     * a key held down is a row of tabs coming back in order, not two of them fighting over one place.
     */
    fun reopenTab(openPanels: Set<String>, key: String? = null): Reopened? = synchronized(reopening) {
        var back: Reopened? = null

        while (back == null) {
            val entry = closedTabs.take(key) { stillOpen(it, openPanels) } ?: break
            back = when (entry) {
                is ClosedTabs.Panel -> Reopened.Panel(entry.id, entry.place)
                is ClosedTabs.Chat -> bringBackClosed(entry)
            }
            // A row of the list names one tab: if that one cannot come back, the next is not what was asked for.
            if (key != null) break
        }

        sendClosedTabs()
        back
    }

    /** Whether what this entry would bring back is on the strip already - see [reopenTab]. */
    private fun stillOpen(entry: ClosedTabs.Entry, openPanels: Set<String>): Boolean = when (entry) {
        is ClosedTabs.Panel -> entry.id in openPanels
        is ClosedTabs.Chat -> entry.kept.tab.conversationId?.let(::holdsConversation) == true
    }

    /** Whether a tab on the strip holds this conversation - asleep or awake. */
    internal fun holdsConversation(conversation: String): Boolean = tabHolding(conversation) != null

    /** The tab a conversation is open in, if it is - the same reading as [holdsConversation]. */
    internal fun tabHolding(conversation: String): String? = tabs.tabs().firstOrNull { tab ->
        (conversations.conversationIdOf(tab.id) ?: remembered[tab.id]?.conversationId) == conversation
    }?.id

    /**
     * A conversation's tab back on the strip, where it stood and holding what it held - the same road a tab
     * takes back after a restart (see [restoreTabs]): its own model, effort and mode rather than the
     * transcript's, the transcript played in from the end, the process left down until the tab is looked at.
     *
     * Two things differ, and both are about the close it is undoing. Its queue comes back held (see
     * SessionQueue.hold): the turn it was waiting for was killed by the close. And the identifier is the one it
     * had, so its forks, still standing in its group, are its own again; only when that identifier is taken -
     * the opening tab, after a restart that kept nothing else - does it get a new one.
     *
     * Whether its conversation is still on disk is asked first: the CLI clears out old transcripts, and the
     * list remembers up to twenty tabs across restarts. A tab whose conversation is gone comes back if
     * something else of it is worth having - words in its field, a name given by hand, a queue - and empty of
     * the conversation; with none of that it does not come back at all, and the key moves on to the next.
     */
    private fun bringBackClosed(entry: ClosedTabs.Chat): Reopened.Chat? {
        val kept = entry.kept
        val record = kept.tab
        val conversation = record.conversationId
        val fork = record.forkOrigin

        val onDisk = conversation != null && ClaudeHistory.transcriptFile(project.basePath, conversation) != null
        val named = record.titleSource == SessionSnapshot.TITLE_USER
        val held = TabMemory.hasDraft(record.draft) || named || entry.queue.isNotEmpty()
        if (!onDisk && fork == null && !held) {
            thisLogger().info("A closed tab's conversation is gone from disk - not brought back")
            return null
        }

        val id = record.id.takeUnless { tabs.contains(it) } ?: "session-${System.currentTimeMillis()}"
        val own = id == record.id
        // A conversation gone from under a tab takes its name with it, unless the name was the person's.
        val lost = conversation != null && !onDisk && fork == null
        val title = if (lost && !named) "" else record.title
        tabs.reopen(
            id = id,
            title = title,
            titleSource = record.titleSource,
            parentId = record.parentId.takeIf { own },
            groupId = if (own) kept.groupId else id,
            depth = if (own) kept.depth else 0,
            groupsLeft = kept.groupsLeft,
            tabsLeft = kept.tabsLeft,
        )

        remembered[id] = record.copy(
            id = id,
            parentId = tabs.tabs().firstOrNull { it.id == id }?.parentId,
            conversationId = conversation.takeIf { onDisk },
            draft = null,
            pins = emptyList(),
        )
        record.draft?.let { drafts[id] = it }
        // Before the reset below, which hands them to the panel (see [resetJournal]). Only with the conversation
        // they name: a tab coming back empty of it has nothing to pin.
        if (onDisk && record.pins.isNotEmpty()) pins[id] = record.pins

        val launch = SessionLaunch(model = record.model, effort = record.effort, mode = record.mode, fast = record.fast.takeIf { it })
        if (!launch.isEmpty) conversations.rememberLaunch(id, launch)
        when {
            onDisk -> conversations.resume(id, conversation)
            fork != null -> conversations.restoreFork(id, fork)
        }

        // The tab starts from what its transcript holds, and every client lets go of what it held of the closed one.
        // Its process said nothing after the close (see ClaudeSession.mute).
        resetJournal(id)
        if (entry.queue.isNotEmpty()) sendQueue(id, queued.hold(id, entry.queue))
        stats.noteSessionReopened(id, entry.countedOn)
        broadcastSessions()

        when {
            onDisk -> replayTranscript(
                id,
                conversation,
                adoptTranscriptModel = record.model.isEmpty(),
                wakeAfter = false,
                whenMissing = fork?.let { origin -> { bringBackFork(id, origin, launch) } },
            )

            fork != null -> replayFork(id)
        }

        thisLogger().info("A closed tab was opened again")
        return Reopened.Chat(id, record.draft)
    }

    /** The tabs that can be opened again, to the windows at this desk - see [closedTabsMessage]. */
    private fun sendClosedTabs() = emitToDesk(closedTabsMessage())

    /**
     * A conversation deleted from the history (see ProjectCatalog.deleteConversation) goes from "Recently
     * closed" too, held words and all: the row would only fail to bring it back, and the person has just said
     * they want it gone.
     */
    /**
     * A conversation named from the history while no tab held it (see ProjectCatalog.renameConversation): a
     * closed tab of it in "Recently closed" takes the name too, or reopening it would bring the old one back.
     */
    fun renameClosedConversation(conversation: String, title: String) {
        if (!closedTabs.rename(conversation, title)) return

        rememberTabs()
        sendClosedTabs()
    }

    fun forgetClosedConversation(conversation: String) {
        if (!closedTabs.forget(conversation)) return

        rememberTabs()
        sendClosedTabs()
    }

    /**
     * A message for every window at this desk and for no phone: the list of closed tabs, the history after a
     * conversation was deleted from it. Not kept for whoever comes later - each window asks on its own start.
     */
    fun emitToDesk(json: String) {
        for (client in clients.values) {
            if (!client.isLocal) continue
            runCatching { client.deliver(listOf(json)) }
                .onFailure { thisLogger().warn("A client at the desk could not take a message", it) }
        }
    }

    /**
     * The list behind "Recently closed" on the history screen, the latest first. Enough to draw a row and to
     * tell whether the thing is open again - the conversation, or the panel tab's own identifier - and never
     * what was in a field. To the desk alone: closing tabs is not a phone's business (see RemoteCommands).
     */
    private fun closedTabsMessage(): String = buildJsonObject {
        put("type", "closedTabs")
        putJsonArray("tabs") {
            for (entry in closedTabs.list()) {
                addJsonObject {
                    put("key", entry.key)
                    put("title", entry.title)
                    put("closedAt", entry.closedAt)
                    when (entry) {
                        is ClosedTabs.Chat -> {
                            put("kind", if (entry.kept.depth > 0) "fork" else "chat")
                            entry.kept.tab.conversationId?.let { put("conversationId", it) }
                        }

                        is ClosedTabs.Panel -> {
                            put("kind", "panel")
                            put("id", entry.id)
                        }
                    }
                }
            }
        }
    }.toString()

    /**
     * The panel put this tab on screen. Remembered, so that it is the tab on screen after a restart, and
     * the moment a restored tab's conversation comes up (see [asleepUntilSeen]).
     */
    fun showTab(sessionId: String) {
        if (!tabs.contains(sessionId)) return

        activeTab = sessionId
        wakeRestored(sessionId)
        rememberTabs()
    }

    /**
     * A restored tab's transcript has been played in. Its process waits for a look - unless the tab is
     * already the one on screen, which is exactly what the panel shows first after a restart.
     */
    private fun settleRestored(sessionId: String) {
        asleepUntilSeen.add(sessionId)
        if (activeTab == sessionId) wakeRestored(sessionId)
    }

    /**
     * Brought up for the same reason a conversation opened from the history is brought up at once: the
     * context bar has no figure until the process names it, and the transcript does not hold one.
     */
    private fun wakeRestored(sessionId: String) {
        if (!asleepUntilSeen.remove(sessionId)) return

        conversations.wake(sessionId)
        usage.refreshContext(sessionId)
    }

    /**
     * The setting was switched. Off, what is on disk goes (see TabMemory.forget); on, the tabs as they
     * stand now are written at once rather than at the next change.
     */
    fun restoreTabsChanged() {
        if (ClaudePreferences.restoreTabs) rememberTabs() else memory.forget()
    }

    private fun activeTabMessage(): String = buildJsonObject {
        put("type", "activeTab")
        put("sessionId", activeTab?.takeIf { tabs.contains(it) }.orEmpty())
    }.toString()

    /**
     * What a new tab starts on here has changed - see [announceNewTabDefaults], which tells every hub.
     *
     * Both readers at once: the panel draws the chip over an untouched tab by it, and a phone names it
     * in the request that opens a conversation there (see StartingChoice).
     */
    fun newTabDefaultsChanged() {
        catalog.sendNewTabDefaults()
        inventoryChanged()
    }

    /**
     * The list a phone draws is out of date - see [onInventoryChanged].
     *
     * Not private, because a phone's inventory carries more than the tabs: it also carries what a new
     * conversation there starts with, and that is changed from places the hub knows nothing about (see
     * [newTabDefaultsChanged]).
     */
    fun inventoryChanged() {
        runCatching { inventoryListener?.invoke() }
            .onFailure { thisLogger().warn("The inventory listener could not be told", it) }
    }

    private fun sessionsMessage(): String = buildJsonObject {
        put("type", "sessions")
        putJsonArray("sessions") {
            for (tab in tabs.tabs()) {
                val snapshot = snapshot(tab.id).get()
                addJsonObject {
                    put("id", tab.id)
                    put("title", tab.title)
                    put("titleSource", tab.titleSource)
                    put("kind", if (tab.depth == 0) "main" else "branch")
                    tab.parentId?.let { put("parentId", it) }
                    put("groupId", tab.groupId)
                    put("depth", tab.depth)
                    put("status", snapshot.status)
                    // What a list of sessions on a phone is really for: which of them will not move
                    // until you touch it.
                    put("awaitsYou", snapshot.awaitsYou)
                    if (snapshot.crashed) put("crashed", true)
                }
            }
        }
    }.toString()

    // --- What a client asks for ----------------------------------------------------

    /**
     * A message from a person into a conversation.
     *
     * The status is set optimistically, before the process has said a word: the interface has to answer
     * the press at once, and a turn that turns out never to have started is closed by the result that
     * arrives all the same.
     *
     * One kind of message never goes in at once, whatever the person pressed: a slash command while a
     * turn is running. Sent mid-turn it is not expanded into a command at all - the CLI hands the agent
     * the bare text "/compact" as a remark made while it works, the agent rightly does nothing with it,
     * and the panel has nothing to show for the press (measured on a recorded conversation: the record
     * is an `attachment` marked `absorbed_mid_turn`). Ordinary text in that place does work, so Send
     * keeps meaning "reach the agent now" for everything else; a command means "do this to the
     * conversation", and the conversation is busy - so it waits its turn (see [queuePrompt] and
     * PromptDelivery.isCommand).
     */
    fun prompt(
        sessionId: String,
        text: String,
        images: List<ImageAttachment> = emptyList(),
        /**
         * The message as it stands in the feed - the pieces it was assembled from, with their chips and
         * quotes. Kept and passed on without being understood: what a chip is and how it is drawn is the
         * interface's business, and a second description of it in Kotlin would drift from the first.
         *
         * Without this the restored feed would be answers with no questions above them: a person's
         * message reaches the agent as plain text, and nothing in the stream says where it began.
         */
        echo: JsonObject? = null,
        /** The message came from a paired phone rather than from the desk - the statistics tell the two apart. */
        remote: Boolean = false,
        /** Carry what the editor beside the panel shows - see [editorSeen]. */
        withEditor: Boolean = false,
        /** Only into a tab that is there, never one opened for it - see [deliverPrompt]. */
        intoOpenTab: Boolean = false,
    ): Boolean {
        if (text.isBlank()) return true

        val seen = editorSeen(withEditor, text)
        val running = snapshot(sessionId).get().status == SessionSnapshot.STATUS_RUNNING
        // Into the queue as well while a terminal holds the conversation: raising a process now would be a second
        // writer over its transcript, and the message would be lost to a launch that refuses (see TerminalDesk).
        val held = !running && terminal.holding(sessionId)
        if (PromptDelivery.waitsForTheTurn(text, running) || held) {
            // An identifier of our own: the message came as a send rather than as a queued one, so
            // nobody has named it.
            val taken = enqueue(
                sessionId,
                SessionQueue.Entry(
                    id = UUID.randomUUID().toString(),
                    text = text,
                    images = images,
                    echo = echoWith(echo, seen),
                    remote = remote,
                    context = seen?.let(EditorContext::reminder),
                    intoOpenTab = intoOpenTab,
                ),
                before = null,
            )
            // A panel that did not know of the hold yet has put its "thinking" up for this message; the tab is
            // idle, and saying so takes it down. One that knew sent it to the queue itself (see App.submit).
            if (held && taken) {
                sendStatus(sessionId, SessionSnapshot.STATUS_IDLE)
            }
            return taken
        }

        val said = deliverPrompt(
            sessionId,
            text,
            images,
            echoWith(echo, seen),
            remote,
            seen?.let(EditorContext::reminder),
            intoOpenTab = intoOpenTab,
        )
        if (!said) {
            return false
        }
        // A turn standing on a question, a plan or a permission would hold this message for as long as
        // the card stands - and on a phone a question had no way to be closed at all. The message is the
        // person's answer to the card; written first, so the agent reads both in one step (see
        // SessionPermissions.answeredInChat).
        permissions.answeredInChat(sessionId)
        return true
    }

    /**
     * What the editor beside the panel shows, when the message asked for it and the setting allows it - the
     * open file and the lines selected in it (see EditorContext). Read the moment the message arrives, which
     * is the moment Send was pressed: what the person was looking at while they wrote.
     *
     * The setting is asked here as well as by the panel, which already leaves the flag off when it is off:
     * a panel page a version behind would not know the setting exists.
     *
     * Never with a slash command. It is not a question about code but an order to the conversation, the
     * terminal attaches nothing to one either, and the CLI tells a command by the text it was sent - a
     * second block beside "/compact" is not something to find out the hard way that it reads past.
     */
    private fun editorSeen(withEditor: Boolean, text: String): EditorContext.Snapshot? =
        if (withEditor && ClaudePreferences.shareEditor && !PromptDelivery.isCommand(text)) {
            EditorContext.getInstance(project).now()
        } else {
            null
        }

    /**
     * The echo, with what the editor showed beside the rest - the line under the message in the feed, for
     * every window, a reload of this one included. Left alone when there is no echo at all: a message nobody
     * drew a card for is not given one made of nothing but a file name.
     */
    private fun echoWith(echo: JsonObject?, seen: EditorContext.Snapshot?): JsonObject? {
        if (echo == null || seen == null) return echo
        return JsonObject(echo + ("editor" to EditorContext.descriptor(seen)))
    }

    /**
     * Whether a phone's message for [sessionId] may be written: into its tab, or into one opened for it.
     *
     * A missing tab is opened only for a conversation the phone started itself and whose tab was never closed - the
     * case [deliverPrompt] opens tabs for, the request that opens the tab lost on the way. Any other missing tab was
     * closed, and a phone writing into it holds a feed from before the close. Opening the tab again under that id
     * started a conversation with nothing of the old one in it: a stale question answered from the phone went in as
     * the first message of a new conversation, and the agent there knew nothing of the question.
     *
     * Closed is known by [closedPhoneTabs], which lives as long as the project is open. So a phone's own conversation
     * closed before a restart would still be opened again.
     */
    fun phoneMayWrite(sessionId: String): Boolean = isOpen(sessionId) || mayOpenMissing(sessionId, remote = true, intoOpenTab = false)

    /**
     * On the strip and not being closed - see [closingTabs]. The mark is read first: a close that ends between the two
     * reads takes the mark away only after the tab is off the strip, so the strip, read second, says so.
     */
    internal fun isOpen(sessionId: String): Boolean = sessionId !in closingTabs && tabs.contains(sessionId)

    /**
     * The message into the process itself, with nothing decided about it any more.
     *
     * Apart from [prompt] because the queue sends through here: a message let out of the queue has
     * already waited for its turn, and asking again whether it should wait would put it back at the end
     * of a queue it has just left.
     */
    private fun deliverPrompt(
        sessionId: String,
        text: String,
        images: List<ImageAttachment>,
        echo: JsonObject?,
        remote: Boolean,
        /** What the editor showed, as the agent reads it - a block of its own beside the text (see ClaudeSession.userMessage). */
        context: String?,
        /**
         * Said by the panel rather than by anybody - see [carryOn]. It is not the person writing again, so a
         * queue held for their next turn stays held, and it is no message of theirs to count.
         */
        auto: Boolean = false,
        /**
         * Only into a tab that is there: an answer to a card nobody waits for any more (see SessionPermissions). The
         * card may have outlived its tab, and a tab opened for it is a conversation that never saw the card.
         */
        intoOpenTab: Boolean = false,
        fromQueue: SessionQueue.Entry? = null,
    ): Boolean {
        // A message for a tab that is gone and may not be opened again (see mayOpenFor) - checked before the wait for
        // a fork and again after it, the tab may close meanwhile; both before anything is counted or let go for it.
        if (!mayOpenFor(sessionId, remote, intoOpenTab)) {
            thisLogger().info("A message arrived for $sessionId, which has no tab and may not open one - not said")
            return false
        }

        // A fork whose inherited history is still being played in: the message goes under it, not above it.
        val opening = forkOpenings[sessionId]
        if (opening != null) {
            // The fork takes over before its wait, as before. Never hold the queue gate while waiting.
            if (fromQueue != null) synchronized(queueGate) {
                if (handingOff.remove(sessionId) !== fromQueue) return false
            }
            opening.await(FORK_OPENING_WAIT_SECONDS, TimeUnit.SECONDS)
        }

        if (!mayOpenFor(sessionId, remote, intoOpenTab)) {
            thisLogger().info("A message arrived for $sessionId, whose tab was closed meanwhile - not said")
            return false
        }

        // Somebody's own words are the next thing said here, and whatever the panel was going to carry on
        // stands behind them no more (see CarryOns) - a queued message included: it was written by a person too.
        if (!auto) conversations.dropCarryOn(sessionId)

        // The turn a held queue was waiting for (see SessionQueue.hold): the person has written again, and what
        // is queued goes after this turn, as anything queued does.
        // A row taken by sayNext came from an unheld queue. A hold now belongs to a reopened tab.
        if (!auto && fromQueue == null && queued.release(sessionId)) sendQueue(sessionId, queued.of(sessionId))

        // Asked once more, and for a tab still on the strip too: letting the held queue go above has told every client,
        // one of them may have closed the tab since, and a close under way leaves it on the strip until its very end
        // (see closingTabs). One look decides both what is said and whether a tab is opened for it: a tab seen open
        // here is written into, and only one seen missing - and allowed to be opened by who sent the message, without
        // a second look at the strip (see mayOpenMissing) - is opened below. Looked at twice, a tab closing in between
        // would pass as open in one look and be opened again as missing in the other. Before the message is counted:
        // one that is not said is no message of anybody's.
        val tabThere = synchronized(queueGate) {
            // A close may already have saved the entry, even if the same tab has since come back.
            if (opening == null && fromQueue != null && handingOff.remove(sessionId) !== fromQueue) return false
            isOpen(sessionId)
        }
        if (!tabThere && !mayOpenMissing(sessionId, remote, intoOpenTab)) {
            thisLogger().info("A message arrived for $sessionId, whose tab was closed meanwhile - not said")
            return false
        }

        if (!auto) stats.notePrompt(sessionId, text, images = images.size, remote = remote)

        // A message into a conversation nobody opened a tab for.
        //
        // It should not happen - a tab is opened before anything is written into it - but "should not"
        // is doing a lot of work there: two clients, two connections, and the request that opens the tab
        // can be lost while the one that writes into it arrives. What that used to leave was the worst
        // of both: a live process answering into a conversation no list mentions, so neither the panel
        // nor a phone could reach it. The tab is opened here instead - when it may be (see mayOpenMissing, above).
        if (!tabThere && tabs.tabs().none { it.id == sessionId }) {
            thisLogger().info("A message arrived for $sessionId, which has no tab - opening one")
            openSession(id = sessionId, parentId = null, title = "", quote = "")
        }

        // The name the message goes into the conversation under, and the one it is rewound by later (see
        // Rewind). The panel names its own message on the press, so the card it draws has the name from
        // the first second; a message fired out of the queue, or one from a sender that named nothing, is
        // named here. Only a uuid passes: the name goes into the process's stdin and the CLI's matching.
        val uuid = (echo?.get("uuid") as? JsonPrimitive)?.contentOrNull?.takeIf(Rewind::isUuid)
            ?: UUID.randomUUID().toString()
        // Said into a running turn, whoever sent it - the phone's Send works mid-turn too and marks nothing.
        // Such a message has no clean "before" (the CLI files it between the turn's steps): its card's rewind
        // button stands dead, and a fork "from here" does not cut before it (see feed/rewind.ts). Decided here,
        // once for every sender, by the one who knows whether the turn runs.
        val steering = snapshot(sessionId).get().status == SessionSnapshot.STATUS_RUNNING

        // Before the write into the process, not after: the entry's number has to fall where the message
        // genuinely stands in the conversation, or a fast first answer would be numbered ahead of the
        // question it answers.
        if (echo != null) {
            sendPromptEcho(sessionId, echo, uuid, steering)
        }

        sendStatus(sessionId, SessionSnapshot.STATUS_RUNNING)

        // The person's last edit may still be in an editor rather than on disk, and the agent only ever
        // sees the disk - see [UnsavedEdits]. This is the single door every turn goes through: the
        // panel, a phone, a queued message and an answer to a question all arrive here, so saving in
        // this one place covers the lot.
        UnsavedEdits.flush(project)
        // The project as the turn finds it - the editors saved, the agent not told yet (see TurnFootprint). A message
        // into a running turn is part of that turn; one written while a background agent of the last turn still works
        // keeps that turn's start, so what the agent changes meanwhile is reported too. Never on the interface thread:
        // git takes a tenth of a second at best, and a turn without a start is only a list as it was before.
        if (!steering && !ApplicationManager.getApplication().isDispatchThread) {
            runCatching { footprint.begin(sessionId, carryOn = snapshot(sessionId).get().pendingAgents.isNotEmpty()) }
                .onFailure { thisLogger().warn("Couldn't write the project down before the turn", it) }
        }
        conversations.prompt(sessionId, text, images, context, uuid)
        return true
    }

    /**
     * A person's words as the feed draws them - to every screen, and into the journal a reloaded one is rebuilt from.
     *
     * [uuid] is null for words that are no message of the conversation: the answer to a question a turn stands on
     * (see SessionPermissions.answerAsk).
     */
    internal fun sendPromptEcho(sessionId: String, echo: JsonObject, uuid: String?, steering: Boolean) {
        broadcast(
            sessionId,
            buildJsonObject {
                put("type", "promptEcho")
                put("sessionId", sessionId)
                echo.forEach { (key, value) -> if (key != "uuid" && key != "steering") put(key, value) }
                // When there is one, every window's card carries it, so any of them can rewind to it - and the
                // journal cut by a rewind finds the message by it (see [rewind]).
                if (uuid != null) put("uuid", uuid)
                if (steering) put("steering", true)
            }.toString(),
        )
    }

    /**
     * Whether a message for [sessionId] may go on: its tab is there, or it may be opened for it - not for an answer
     * to a leftover card ([intoOpenTab]), and for a phone only as [phoneMayWrite] says.
     */
    private fun mayOpenFor(sessionId: String, remote: Boolean, intoOpenTab: Boolean): Boolean =
        isOpen(sessionId) || mayOpenMissing(sessionId, remote, intoOpenTab)

    /**
     * Whether a tab missing for a message may be opened for it - by who sent it alone, without a look at the strip: never
     * for an answer to a leftover card, always for the desk, and for a phone only for its own new conversation never
     * closed (see [phoneMayWrite]). Kept apart from "is it open" so that a tab seen missing is opened only by this
     * (see [deliverPrompt]): one reopened and closed again in between must not turn a write into an opening.
     */
    private fun mayOpenMissing(sessionId: String, remote: Boolean, intoOpenTab: Boolean): Boolean {
        if (intoOpenTab) {
            return false
        }
        if (!remote) {
            return true
        }

        return sessionId.startsWith(PHONE_TAB_PREFIX) && sessionId !in closedPhoneTabs
    }

    /**
     * A message written while the agent was busy, to be said when it is free.
     *
     * It waits here rather than in the window it was typed in - see [SessionQueue] for why that matters
     * on a phone. The list travels to every client, so the panel at the desk shows what was queued from
     * the sofa and either of them can take it out again.
     *
     * A turn that ended while this was travelling is the ordinary case rather than an edge: the person
     * pressed Queue against what their screen showed a moment ago. It is sent straight away then - the
     * queue is a request to wait for the agent, not for a round trip.
     */
    fun queuePrompt(
        sessionId: String,
        id: String,
        text: String,
        images: List<ImageAttachment> = emptyList(),
        echo: JsonObject? = null,
        remote: Boolean = false,
        /** Where a message taken out for editing goes back to - see [SessionQueue.add]. */
        before: String? = null,
        /** Carry what the editor shows, taken now rather than when the message fires - see SessionQueue.Entry.context. */
        withEditor: Boolean = false,
    ): Boolean {
        if (text.isBlank()) return true

        val seen = editorSeen(withEditor, text)
        return enqueue(
            sessionId,
            SessionQueue.Entry(
                id = id,
                text = text,
                images = images,
                echo = echoWith(echo, seen),
                remote = remote,
                context = seen?.let(EditorContext::reminder),
            ),
            before,
        )
    }

    /** False when the message was not taken - a phone's, for a tab that is gone (see [phoneMayWrite]). */
    private fun enqueue(sessionId: String, entry: SessionQueue.Entry, before: String?): Boolean {
        // A queue held for the person's next turn (see SessionQueue.hold), and a message queued into a tab with
        // nothing running - from a phone, whose Queue does not look at the turn. That message IS the next turn:
        // it goes now, as a queued message to an idle conversation always does, and the held ones follow it.
        // Not one taken out for editing and put back: that one belongs among the held, at its place.
        if (before == null && queued.isHeld(sessionId) && freeToSay(sessionId)) {
            return deliverPrompt(
                sessionId,
                entry.text,
                entry.images,
                entry.echo,
                entry.remote,
                entry.context,
                intoOpenTab = entry.intoOpenTab,
            )
        }

        // Not into a queue beside a tab that is gone: nothing would ever say it, or it would be said into whatever came
        // under that name next. Asked under the gate the close clears the queue under (see queueGate).
        val rows = synchronized(queueGate) {
            if (!mayOpenFor(sessionId, entry.remote, entry.intoOpenTab)) {
                null
            } else {
                queued.add(sessionId, entry, before)
            }
        }
        if (rows == null) {
            thisLogger().info("A message was queued for $sessionId, which has no tab and may not open one - not taken")
            return false
        }

        sendQueue(sessionId, rows)
        runQueued(sessionId)
        return true
    }

    /** The cross on a queued message: it is not going to be said after all. */
    fun unqueuePrompt(sessionId: String, id: String) {
        sendQueue(sessionId, queued.remove(sessionId, id))
    }

    /**
     * The pencil on a queued message: it goes back into the field of whoever pressed it, to be corrected
     * and queued again.
     *
     * The answer carries the message as it was typed - the chips, the quotes and the bytes of a pasted
     * image inside them, the same pieces an echo is drawn from - because the field takes a message back
     * in pieces rather than as the text the agent would have read (see feed/reuse.ts). Only to the asker:
     * it is going into one window's field, and another window's field has nothing to do with it. Everyone
     * sees the list without it.
     *
     * Nothing is answered when the message has already gone: it fired while the press was on its way, the
     * list every window is sent says so, and its card is in the feed by now.
     */
    fun takeQueued(clientId: String, sessionId: String, id: String, asker: String = clientId) {
        val taken = queued.takeOut(sessionId, id) ?: return
        sendQueue(sessionId, taken.rest)

        emitTo(
            clientId,
            buildJsonObject {
                put("type", "queuedTaken")
                put("sessionId", sessionId)
                put("id", id)
                taken.before?.let { put("before", it) }
                put("text", taken.entry.text)
                // Not what the editor showed when it was queued: queued again, it is sent with what the
                // editor shows then, like any other message leaving the field.
                taken.entry.echo?.get("tokens")?.let { put("tokens", it) }
                taken.entry.echo?.get("quotes")?.let { put("quotes", it) }
            }.toString(),
            asker,
        )
    }

    /**
     * The picture behind a chip, for the preview under the pointer (see ImagePreviews) - to the asker alone.
     *
     * [place] says where it is (PreviewPlace in the webview's protocol): a file on disk, a queued message's
     * pasted picture out of the bytes the queue keeps for sending it, or a sent message's picture out of
     * its line in the tab's transcript. Off the interface thread: a file read, a picture shrunk, a pass
     * over a transcript of tens of megabytes. Nothing to show is answered with an empty picture rather than
     * with silence - the preview says so in words instead of waiting out its timeout.
     */
    fun previewImage(clientId: String, id: String, place: JsonObject?, asker: String = clientId) {
        if (id.isEmpty()) return

        ApplicationManager.getApplication().executeOnPooledThread {
            val fitted = place?.let { runCatching { pictureAt(it)?.let(ImagePreviews::fitted) }.getOrNull() }
            emitTo(
                clientId,
                buildJsonObject {
                    put("type", "imagePreview")
                    put("id", id)
                    put("data", fitted?.url.orEmpty())
                    // The picture's own size when what travels is a smaller copy - the caption says how large it is.
                    if (fitted != null && fitted.width > 0 && fitted.height > 0) {
                        put("width", fitted.width)
                        put("height", fitted.height)
                    }
                }.toString(),
                asker,
            )
        }
    }

    /**
     * The picture behind a chip, opened in the editor - a click on the chip (see chipOpening in the webview).
     *
     * A file opens as itself, found the way any path in the feed is found (see OpenInEditor). A picture with no
     * file of its own - read back off the transcript, waiting in the queue, the bytes of a paste the page holds -
     * is kept as a file first (see PastedFiles.keep), whole rather than shrunk: this is the picture itself, not
     * a glance at it, and named by its content, so a second click opens the same file rather than a copy.
     *
     * Opening nothing is answered, to the asker alone: the message has left the queue, the line is not in the
     * transcript, the file is gone or could not be written. The preview over the chip says so - a click that
     * does nothing is the one thing a click may not do.
     */
    fun openPicture(clientId: String, id: String, place: JsonObject?, asker: String = clientId) {
        val unopened = {
            if (id.isNotEmpty()) {
                emitTo(
                    clientId,
                    buildJsonObject {
                        put("type", "pictureUnopened")
                        put("id", id)
                    }.toString(),
                    asker,
                )
            }
        }
        if (place == null) {
            unopened()
            return
        }

        ApplicationManager.getApplication().executeOnPooledThread {
            if ((place["kind"] as? JsonPrimitive)?.contentOrNull == "file") {
                val path = (place["path"] as? JsonPrimitive)?.contentOrNull.orEmpty()
                if (path.isBlank()) unopened() else OpenInEditor.open(project, path, OpenInEditor.Place(), missing = unopened)
                return@executeOnPooledThread
            }

            val file = runCatching { pictureAt(place) }.getOrNull()?.let { PastedFiles.keep(it.bytes, it.mediaType) }
            if (file == null) unopened() else OpenInEditor.open(project, file.path, OpenInEditor.Place(), missing = unopened)
        }
    }

    private fun pictureAt(place: JsonObject): ImagePreviews.Picture? {
        val text = { name: String -> place[name]?.jsonPrimitive?.contentOrNull.orEmpty() }
        val image = place["image"]?.jsonPrimitive?.intOrNull ?: -1

        return when (text("kind")) {
            // The file a click on the chip opens - the first of several, as the chooser lists them.
            "file" -> OpenInEditor.resolve(project, text("path")).firstOrNull { !it.isDirectory }
                ?.let { ImagePreviews.ofFile(VfsUtilCore.virtualToIoFile(it)) }
            "queued" -> queued.of(text("sessionId")).firstOrNull { it.id == text("id") }
                ?.images?.getOrNull(image)
                ?.let { ImagePreviews.ofBase64(it.mediaType, it.data) }
            "said" -> ImagePreviews.ofTranscript(transcriptsOf(text("sessionId")), text("uuid"), image)
            // Only a click sends these: the page holds them, and needs no preview of its own bytes.
            "bytes" -> ImagePreviews.ofDataUrl(text("data"))
            else -> null
        }
    }

    /**
     * The transcripts a tab's messages stand in, the tab's own first: a fork's file holds what it inherited
     * only from its source's last compaction on, and the lines above live in the source's (see ForkLineage) -
     * a fork not born yet has no file of its own at all. Only the files, none of them read: the line is found
     * by its uuid, and working out where each source's share ends is a pass over every source on every hover.
     */
    private fun transcriptsOf(sessionId: String): List<File> {
        val transcript = { id: String -> ClaudeHistory.transcriptFile(project.basePath, id) }
        val forks = ForkBook(project.basePath)
        val start = conversations.conversationIdOf(sessionId) ?: conversations.forkOrigin(sessionId)?.source ?: return emptyList()

        return ForkLineage.files(start, transcript, forks::origin)
    }

    /** The queue dragged into another order - see [SessionQueue.reorder]. */
    fun reorderQueue(sessionId: String, ids: List<String>) {
        sendQueue(sessionId, queued.reorder(sessionId, ids))
    }

    /**
     * The conversation came free - say the next thing that was waiting.
     *
     * One message at a time: the one after it waits for the turn this one starts, exactly as it does at
     * the desk. A conversation that is running is left alone, and that single check is also what keeps a
     * queued message out of a compaction - `/compact` is a turn like any other, and a message written
     * into a running one is taken by the CLI and, more often than not, silently dropped (see
     * PromptDelivery).
     *
     * And one pass at a time per tab (see PassGate). This is asked from several threads - the end of a turn, a
     * quiet swap, a limit's timer, the minute round - and "is it free" and "send, which marks it busy" are two
     * steps: two passes side by side both found the tab free, and two messages went in, the second into the turn
     * the first had just started.
     */
    internal fun runQueued(sessionId: String, now: Long = System.currentTimeMillis()) {
        passes.computeIfAbsent(sessionId) { PassGate() }.request(now) { at -> sayNext(sessionId, at) }
    }

    /** Each tab's gate over [runQueued]. */
    private val passes = ConcurrentHashMap<String, PassGate>()

    /** One pass of [runQueued] - what goes into the tab next, if anything, as things stand at [now]. */
    private fun sayNext(sessionId: String, now: Long) {
        if (!freeToSay(sessionId)) return

        // Work stopped for a reason that was nobody's goes on before anything queued, and before a held queue
        // too: what was queued was written to come after that work, and this is the work finishing. Nobody would
        // come back to say it - the stop was not theirs - so every such tab stood still until somebody went
        // through them writing "carry on" (see CarryOns).
        //
        // Only into a conversation there is something of. A move of a tab that never got as far as its transcript
        // raises a fresh one with no conversation behind it (see ClaudeSessions.moveTo), and "carry on" would send
        // a new agent off after work it has never heard of. Asked of the tab rather than of the disk, and before
        // anything is settled: a lookup that fails - a project in WSL whose Claude Code home is not resolved yet -
        // must not cost the carry-on for good.
        if (conversations.carryOnOf(sessionId)?.isDue(now) == true && conversations.conversationIdOf(sessionId) == null) {
            conversations.dropCarryOn(sessionId)
        }

        val owed = conversations.takeCarryOn(sessionId, now)
        if (owed != null && !owed.silent) {
            carryOn(sessionId, owed)
            return
        }

        // A limit still being waited out holds the queue as well: what is queued would be refused just as the
        // turn before it was, and goes after the panel's "carry on" once the limit has reset - or, when the
        // person said no to the carry-on, at the reset with nothing said before it (see CarryOns.cancel).
        if (conversations.carryOnOf(sessionId)?.reason == CarryOns.Reason.LIMIT) return

        // Waiting for the person rather than for the turn - see SessionQueue.hold. And nothing taken out of the queue of
        // a tab being closed: asked under the gate the close is marked by (see queueGate), so what is still queued at
        // that moment stays for keepClosed and comes back with the tab, instead of going nowhere.
        val guarded: SessionQueue.Entry?
        val (entry, rest) = synchronized(queueGate) {
            if (sessionId in closingTabs || queued.isHeld(sessionId)) return
            val next = queued.take(sessionId) ?: return
            guarded = next.first.takeIf { it.remote || it.intoOpenTab }
            if (guarded != null) handingOff[sessionId] = guarded
            next
        }
        try {
            sendQueue(sessionId, rest)
            deliverPrompt(
                sessionId,
                entry.text,
                entry.images,
                entry.echo,
                entry.remote,
                entry.context,
                intoOpenTab = entry.intoOpenTab,
                fromQueue = guarded,
            )
        } finally {
            if (guarded != null) synchronized(queueGate) { handingOff.remove(sessionId) }
        }
    }

    /**
     * The panel's own "carry on" - see [sayNext] and CarryOns.
     *
     * Said in the panel's language (see CarryOnWords) and drawn as the panel's rather than the person's: the
     * echo is marked `auto` with the reason, and every client puts PANEL over the card where it would put YOU.
     * The agent gets the words inside a tag, which is what keeps that true for a transcript read back later.
     */
    private fun carryOn(sessionId: String, owed: CarryOns.Owed) {
        val words = CarryOnWords.of(owed, IdeLanguage.inForce(ClaudePreferences.language))
        val echo = buildJsonObject {
            putJsonArray("tokens") {
                addJsonObject {
                    put("kind", "text")
                    put("value", words)
                }
            }
            putJsonArray("quotes") {}
            put("auto", owed.reason.wire)
        }

        DiagnosticsLog.note(DiagnosticsLog.AGENT, "the panel carried a conversation on (${owed.reason.wire})")
        deliverPrompt(sessionId, CarryOnWords.forAgent(owed.reason, words), emptyList(), echo, remote = false, context = null, auto = true)
    }

    /**
     * The "Don't carry on" under a limit's wait: the person has seen the plan and wants none of it. The words go,
     * the wait stays for the queue (see CarryOns.cancel); the wait's own message tells every screen the plan is
     * off (see [carryOnChanged]).
     */
    fun cancelCarryOn(sessionId: String) {
        conversations.cancelCarryOn(sessionId)
    }

    /**
     * A tab's process was replaced while it stood idle - see ClaudeSessions.onReplacedQuietly.
     *
     * Two things can be owed from this moment: the background agents that died with the old process, and the
     * end of a limit's wait - a tab moved to an account that is not refusing has nothing left to wait for.
     */
    private fun afterQuietSwap(sessionId: String) {
        val owed = conversations.carryOnOf(sessionId) ?: return
        if (owed.reason == CarryOns.Reason.LIMIT) followLimitAcross(sessionId, owed)

        // Off the thread that made the swap: that is the one an account was chosen on, and what follows raises
        // a process and writes into it - for every tab of every project at once.
        AppExecutorUtil.getAppExecutorService().execute { runQueued(sessionId) }
    }

    /**
     * A tab waiting out a limit has been moved to another account. The wait was about the account it left, so
     * it is timed again by the one it is on (see CarryOns.limitAcross) - and written only over what was read
     * here: a person who wrote into the tab meanwhile has dropped the wait, and putting it back would carry on
     * behind their own message.
     */
    private fun followLimitAcross(sessionId: String, owed: CarryOns.Owed) {
        val from = owed.account ?: return
        val to = conversations.accountOf(sessionId)
        // The same subscription under another row (see ClaudeAccounts.sameAccount): the same limit.
        if (from == to || ClaudeAccounts.getInstance().sameAccount(from, to)) return

        val now = System.currentTimeMillis()
        val refused = AccountUsage.getInstance().standing(to, now).refusedUntil
        conversations.replaceCarryOn(sessionId, owed, CarryOns.limitAcross(owed, to, refused, now))
    }

    /** The last genuine stop of a limit each tab's stream reported - the window, and when it resets. */
    private val lastStops = ConcurrentHashMap<String, ClaudeRateLimit.Verdict>()

    /**
     * When each tab last heard from its background agents - a subagent's step, a task's progress or end (see
     * CarryOns.helpersAtWork).
     */
    private val helpersHeard = ConcurrentHashMap<String, Long>()

    /**
     * What a live line says about this tab's limit and its background: the reset of a stop and the refusal that
     * follows it, a turn that went through, a sign of the agents at work.
     *
     * The refusal itself carries neither the window nor the reset - the CLI says those in the limit event
     * before it (see AgentStream.isLimitRefusal), so the last stop is remembered until the refusal comes.
     */
    private fun noticeLimit(sessionId: String, line: String) {
        if (line.contains(TASK_EVENT) || line.contains(SUBAGENT_LINE)) helpersHeard[sessionId] = System.currentTimeMillis()

        ClaudeRateLimit.of(line)?.let { verdict -> if (verdict.stopped) lastStops[sessionId] = verdict }
        when {
            AgentStream.isLimitRefusal(line) -> noteLimitRefusal(sessionId)
            // A turn that went through: whatever the panel said before it worked, and the next limit is a fresh
            // one rather than another refusal of the same carry-on (see CarryOns.answered).
            AgentStream.isTurnResult(line) && !line.contains(ERROR_RESULT) -> conversations.carryOnAnswered(sessionId)
        }
    }

    /**
     * The limit refused this tab's turn: the work is carried on by itself once the window resets - or as soon
     * as the tab stands on an account with room (see [followLimitAcross]). The five-hour window is the usual
     * case, and the one this was asked for: a long turn running into it at night used to stand there until
     * morning, with the window long since open again. When - and whether at all - is CarryOns.limitWait.
     */
    internal fun noteLimitRefusal(sessionId: String, now: Long = System.currentTimeMillis()) {
        val account = conversations.accountOf(sessionId)
        val said = lastStops.remove(sessionId)?.resetsAt?.takeIf { it > now }
        val known = said ?: AccountUsage.getInstance().standing(account, now).refusedUntil
        val previous = conversations.lastCarryOn(sessionId)

        val wait = CarryOns.limitWait(now, known, previous, account)
        if (wait == null) {
            if (previous?.reason == CarryOns.Reason.LIMIT && previous.tries + 1 >= CarryOns.LIMIT_TRIES) {
                DiagnosticsLog.note(DiagnosticsLog.AGENT, "the limit kept refusing the panel's carry-on - left to the person")
            }
            return
        }

        conversations.oweCarryOn(sessionId, wait)
    }

    /**
     * What the hub kept about a closed tab's carry-on - its timer, its gate, what it heard - let go with the tab
     * (see [closeSession]). The conversation dropped what it owed a moment before (see ClaudeSessions.close).
     */
    private fun forgetCarryOn(sessionId: String) {
        carryOnClocks.remove(sessionId)?.cancel(false)
        shownWaits.remove(sessionId)
        carryOnLocks.remove(sessionId)
        passes.remove(sessionId)
        helpersHeard.remove(sessionId)
        lastStops.remove(sessionId)
    }

    /** What wakes each tab waiting out a limit (see [carryOnChanged]). */
    private val carryOnClocks = ConcurrentHashMap<String, ScheduledFuture<*>>()

    /** The wait each tab's screens were last told about, so that a change nobody can see is not said. */
    private val shownWaits = ConcurrentHashMap<String, Long>()

    /** Each tab's lock over [carryOnChanged]. */
    private val carryOnLocks = ConcurrentHashMap<String, Any>()

    /**
     * What the panel owes a tab has changed: a wait is wound or let go, and every screen is told when the tab
     * goes on by itself - the plan has to be visible, and it has to be possible to say no to it.
     *
     * What is owed is read here, under the tab's own lock, rather than handed in by whoever changed it. Changes
     * come from several threads at once, and a value handed along could be drawn after a newer one: a wait dropped
     * a moment ago drawn back on every screen. Read under the lock, the last of these to run tells the truth.
     */
    private fun carryOnChanged(sessionId: String) {
        synchronized(carryOnLocks.computeIfAbsent(sessionId) { Any() }) {
            val now = System.currentTimeMillis()
            val owed = conversations.carryOnOf(sessionId)
            val due = owed?.dueAt(now)

            carryOnClocks.remove(sessionId)?.cancel(false)
            // Wound for a silent wait too: it is the queue that goes at its end.
            if (due != null) {
                carryOnClocks[sessionId] = AppExecutorUtil.getAppScheduledExecutorService().schedule(
                    {
                        // At the moment it was wound for, whatever the clock says: a timer may come a hair early,
                        // and a wait found "not yet" here would have nothing left to wake it but the minute round.
                        runCatching { runQueued(sessionId, now = due) }
                            .onFailure { thisLogger().warn("A tab could not carry on after its limit", it) }
                    },
                    due - now,
                    TimeUnit.MILLISECONDS,
                )
            }

            sendCarryOnWait(sessionId, owed?.shownAt(now), owed?.guess == true)
        }
    }

    /**
     * When this tab goes on by itself - or that it no longer will - to every screen (see the carryOnWait
     * message in protocol.ts). Into the journal: a panel reloaded during a wait of hours must still show it.
     *
     * The moment travels as `until`, never as `at`: the journal stamps every message with its own `at`, the moment
     * it was written, and a phone reads that one as the time the message happened (see mobile/feed.ts). Two keys
     * of one name were one key to whoever parsed last - the reset taken for the event, or the event for the reset.
     */
    private fun sendCarryOnWait(sessionId: String, at: Long?, guess: Boolean) {
        val before = shownWaits[sessionId]
        if (before == at) return
        if (at == null) shownWaits.remove(sessionId) else shownWaits[sessionId] = at

        broadcast(
            sessionId,
            buildJsonObject {
                put("type", "carryOnWait")
                put("sessionId", sessionId)
                if (at != null) {
                    put("until", at)
                    if (guess) put("guess", true)
                }
            }.toString(),
        )
    }

    /** Whether something may be said into this conversation now, as far as the conversation is concerned. */
    private fun freeToSay(sessionId: String): Boolean {
        if (snapshot(sessionId).get().status == SessionSnapshot.STATUS_RUNNING) return false
        // A terminal holds the conversation: what was queued waits for it to come back (see TerminalDesk), and
        // goes the moment it does (see [terminalReleased]).
        if (terminal.holding(sessionId)) return false
        // Between a tab's two processes there is nothing to send into: the old conversation is gone and
        // the new one is not in yet, so this would raise a bare third one on no transcript at all. The
        // move says so itself the moment it is done (see ClaudeSessions.onMoved).
        if (conversations.isMoving(sessionId)) return false
        // A rewind of a conversation is on its way: what is queued was written after the messages it may be
        // about to drop, and it waits for the answer - dropped with them, or sent once the rewind is refused
        // (see [rewind]). The turn a rewind stops can end before the rewind answers, and that end would
        // otherwise fire the queue into the conversation a moment before it is cut.
        return sessionId !in rewinding
    }

    private fun sendQueue(sessionId: String, items: List<SessionQueue.Entry>) {
        // Live rather than into the journal: this is what a conversation is about to say, not something
        // it has said. Journalled, every add and every removal would sit in a feed's history forever,
        // crowding out the messages a phone is handed (see CatchUp) to describe a list that a single
        // later message makes wrong. A client joining is given the list as it stands - see [attach].
        emitLive(queueMessage(sessionId, items))
    }

    private fun queueMessage(sessionId: String, items: List<SessionQueue.Entry>): String =
        buildJsonObject {
            put("type", "queue")
            put("sessionId", sessionId)
            // Waiting for the person's next turn rather than for the end of this one - see SessionQueue.hold.
            if (queued.isHeld(sessionId)) put("held", true)
            putJsonArray("items") {
                items.forEach { entry ->
                    addJsonObject {
                        put("id", entry.id)
                        put("text", entry.text)
                        // The count rather than the bytes: a photo from a phone is measured in hundreds
                        // of kilobytes, the frame that would carry it back to every client has a limit of
                        // 256, and all a queued row needs of it is that there is one. A picture is shown
                        // only under the pointer, and asked for then (see [previewImage]).
                        put("images", entry.images.size)
                        // The pieces the row draws its chips from, cut down for a row (see QueueRows).
                        QueueRows.tokens(entry.echo)?.let { put("tokens", it) }
                        QueueRows.quotes(entry.echo)?.let { put("quotes", it) }
                    }
                }
            }
        }.toString()

    /**
     * The rewind dialog opening over one of the person's messages: what putting the code back to before
     * it would touch (see Rewind.Code). Only to whoever opened it - it is their dialog.
     *
     * The setting is asked before the process: with `checkpoints` off nothing was ever kept, and raising a
     * sleeping tab's process to be told so would cost a launch for an answer known here.
     */
    fun previewRewind(clientId: String, sessionId: String, uuid: String, asker: String = clientId) {
        if (!Rewind.isUuid(uuid)) return

        // The files are said from the project's folder, or from "~" past it - shorter in a dialog, and a
        // path through somebody's home directory is not something to hand a phone (see RemoteFeed).
        val answer = { code: Rewind.Code ->
            emitTo(clientId, Rewind.previewJson(sessionId, uuid, Rewind.relativeTo(code, project.basePath)), asker)
        }
        if (!ClaudeConfig.fileCheckpointing(project.basePath, SettingSources.of(project))) {
            answer(Rewind.Code.Off)
            return
        }

        conversations.previewRewind(sessionId, uuid, answer)
    }

    /**
     * Cut a conversation back to before one of the person's messages, and/or put the code back the way it
     * was then - the panel's "Rewind to here" (see Rewind for what the CLI does with it).
     *
     * What the cut means here, beside the CLI's own memory:
     * - **The journal is cut too**, from the message on (see SessionJournal.cutFrom), and the cut is said
     *   to every client and written into the journal after it (`rewound`, with where the cut began). A window
     *   that has the dropped part takes it off its feed; one rebuilt from the journal later never sees it.
     * - **What was queued at the press goes.** It was written after the dropped messages and in answer to
     *   them, and it would fire the moment the turn is over - into a conversation that no longer holds what
     *   it answers. The dialog says so before the press. What is queued while the rewind is on its way was
     *   written after the cut, and stays.
     * - **The questions the stopped turn was asking are withdrawn**: the turn that asked them is gone.
     * - **The files the code part put back are read again** by the IDE, the way an agent's own edits are
     *   (see DiskRefresh): an editor showing the text that was just taken away is the one thing worse
     *   than the rewind not happening. What is unsaved in an editor is saved first, as before any turn -
     *   otherwise the restore and the editor fight over the file afterwards.
     *
     * The outcome goes to whoever pressed the button and nobody else: the message comes back into THEIR
     * field (see the rewindOutcome message).
     */
    fun rewind(
        clientId: String,
        sessionId: String,
        uuid: String,
        lastSeen: String?,
        conversation: Boolean,
        files: Boolean,
        asker: String = clientId,
        /**
         * The code put back under a fork the dialog has just opened (see SessionCommands, newSession): nobody
         * is looking at the dialog any more, so a refusal is said in this tab's feed, on every client.
         */
        behindFork: Boolean = false,
    ) {
        if (!Rewind.isUuid(uuid)) return
        if (!conversation && !files) return

        val answer = { outcome: Rewind.Outcome -> emitTo(clientId, Rewind.outcomeJson(sessionId, uuid, outcome), asker) }

        if (files && !ClaudeConfig.fileCheckpointing(project.basePath, SettingSources.of(project))) {
            val off = Rewind.Outcome.Refused(Rewind.Refusal.CODE, Rewind.detailOf(Rewind.Code.Off))
            if (behindFork) sendError(sessionId, Rewind.forkCodeError(off))
            answer(off)
            return
        }
        if (files) UnsavedEdits.flush(project)

        // What is queued at the press was written after the messages the rewind drops, and about them - that
        // goes with them. What is queued while the rewind is on its way (putting the files back takes seconds)
        // was written after the cut, into the conversation that is left, and stays.
        val queuedAtPress = if (conversation) queued.of(sessionId).map { it.id }.toSet() else emptySet()
        if (conversation) rewinding.start(sessionId)
        conversations.rewind(sessionId, uuid, lastSeen?.takeIf(Rewind::isUuid), conversation, files) { outcome ->
            if (outcome is Rewind.Outcome.Done && outcome.conversation) cutBack(sessionId, uuid, queuedAtPress)
            // Only the hold this rewind took: code put back alone took none, and a second rewind of the tab
            // under way keeps its own (see RewindsUnderWay).
            if (conversation) rewinding.end(sessionId)
            if (outcome is Rewind.Outcome.Done && outcome.changed.isNotEmpty()) disk.reread(outcome.changed)
            if (outcome is Rewind.Outcome.Refused) {
                DiagnosticsLog.note(DiagnosticsLog.AGENT, "a rewind was refused (${outcome.refusal.wire}: ${outcome.detail.take(80)})")
                if (behindFork) sendError(sessionId, Rewind.forkCodeError(outcome))
            }
            // What was held back for it goes now, if the conversation is free - a turn the cut stopped ends
            // right after this answer, and its end sends it then. Not into a tab closed meanwhile.
            if (tabs.contains(sessionId)) runQueued(sessionId)
            answer(outcome)
        }
    }


    /**
     * Files a turn changed, put back - a row's button on the list of changed files, or the list's "revert all"
     * (see ChangeRevert) - or, with [restore], brought back after that. [id] names the list in the feed, so
     * every client can mark the rows it answers.
     *
     * What is unsaved in an editor is saved first, as before any turn: the turn's lines are looked for in the
     * file as the person sees it, and a revert written over an unsaved buffer would fight it afterwards. The
     * outcome is said to everyone watching and kept in the journal: a second window and a reloaded panel show
     * the same rows put back, and a refusal is a fact about the file rather than about the screen that asked.
     */
    fun revertChanges(sessionId: String, id: String, files: List<ChangeRevert.FileRequest>, restore: Boolean = false) {
        if (id.isBlank() || files.isEmpty()) return

        AppExecutorUtil.getAppExecutorService().execute {
            UnsavedEdits.flush(project)
            val outcomes = files.map { file -> file.path to FileReverts.apply(project, file.path, file.edits, restore) }
            // Counts only: the paths would leave the machine with a report (see DiagnosticsLog).
            DiagnosticsLog.note(
                DiagnosticsLog.AGENT,
                (if (restore) "brought back" else "reverted") + " a turn's changes: " +
                    outcomes.groupingBy { it.second.wire }.eachCount().entries.joinToString { "${it.key} ${it.value}" },
            )
            broadcast(sessionId, ChangeRevert.outcomeJson(sessionId, id, outcomes, restore))
        }
    }

    /**
     * Everything on this side that held the dropped part, made to agree with the CLI - see [rewind]. Runs
     * before the turn the cut stopped is said to be over (see ClaudeSession.rewind), so what was queued at
     * the press is gone by the time the idle status would fire the queue.
     */
    private fun cutBack(sessionId: String, uuid: String, queuedAtPress: Set<String>) {
        sendQueue(sessionId, queued.removeAll(sessionId, queuedAtPress))
        permissions.withdrawAll(sessionId)

        // The cut and the entry that says so in one step under the journal's lock: a client judges by whether it
        // holds anything numbered from where the cut began (see the rewound message in protocol.ts), and an
        // entry slipped in between would be one it holds.
        broadcastWith(sessionId) { journal -> Rewind.rewoundJson(sessionId, uuid, journal.cutFrom("\"uuid\":\"$uuid\"")) }
        // The answer that was being printed belonged to the turn that is gone.
        stream(sessionId).clear()

        // The window holds less now, and how much less only the process can say.
        usage.refreshContext(sessionId)
    }

    /**
     * We interrupt the turn rather than cut down the process: the conversation must stay. We do not
     * rush into idle - the status will be shown by a real result event, and if the agent does not even
     * confirm the interrupt, we say honestly that things look bad.
     */
    fun interrupt(sessionId: String) {
        conversations.interrupt(sessionId) {
            sendError(sessionId, "Claude didn't confirm the stop - the process may be stuck.")
        }
    }

    /**
     * A forced stop: the user has already seen that the ordinary Stop went unconfirmed and asked
     * outright to kill the process.
     */
    fun kill(sessionId: String) {
        conversations.stop(sessionId)
        sendStatus(sessionId, SessionSnapshot.STATUS_IDLE)
    }

    fun stopTask(sessionId: String, taskId: String) {
        conversations.stopTask(sessionId, taskId) { error ->
            sendError(sessionId, "Couldn't stop the task: $error")
        }
    }

    /**
     * A question beside the conversation, asked from one client - the panel's `/btw` (see SideQuestion).
     *
     * Answered to whoever asked and to nobody else, like a shell command's output (see
     * ProjectCatalog.runShellCommand): the thread lives in the screen it was asked from, the agent never
     * sees it, and a second window or a phone watching the same tab has no question there to put an answer
     * under. Behind the relay [asker] is the one phone among the paired ones (see emitTo).
     */
    fun askAside(
        clientId: String,
        asker: String,
        sessionId: String,
        id: String,
        question: String,
        history: List<SideQuestion.Exchange>,
    ) {
        // Without a name there is nobody to answer: the card finds its question by exactly that.
        if (id.isBlank()) return

        val reply = { json: String -> runCatching { emitTo(clientId, json, asker) } }
        val asked = question.trim().take(SideQuestion.TEXT_LIMIT)
        // An empty one still gets an answer rather than silence: the card is already standing on screen as
        // "thinking", and nothing but an answer takes that away.
        if (asked.isEmpty()) {
            reply(SideQuestion.answerJson(sessionId, id, SideQuestion.Answer.Empty(null)))
            return
        }

        conversations.askAside(
            sessionId,
            id,
            asked,
            history,
            onProgress = { progress -> reply(SideQuestion.progressJson(sessionId, id, progress)) },
            onEnd = { answer -> reply(SideQuestion.answerJson(sessionId, id, answer)) },
        )
    }

    fun cancelAside(sessionId: String, id: String) {
        if (id.isBlank()) return
        conversations.cancelAside(sessionId, id)
    }

    /**
     * The mode of one conversation, and of no other: neither the MODE selector nor Shift+Tab nor an
     * approved plan touches what new tabs start in. That is chosen separately.
     *
     * The panel shows the applied mode, not the chosen one: if the agent refuses, the interface must
     * return to the previous one rather than lie with a tick in the menu.
     */
    fun changeMode(sessionId: String, mode: String) {
        conversations.setPermissionMode(sessionId, mode) { change ->
            broadcast(
                sessionId,
                buildJsonObject {
                    put("type", "mode")
                    put("sessionId", sessionId)
                    put("mode", change.mode)
                    put("applied", change.applied)
                    // A refusal without a reason looks like a broken panel, although the matter is
                    // usually the model: "auto" is not available on every one.
                    if (change.error.isNotEmpty()) put("error", change.error)
                }.toString(),
            )
            rememberTabs()
        }
    }

    /**
     * The panel shows the applied model, not the chosen one - for the same reason as with the mode: the
     * agent can genuinely refuse (a model forbidden by an organization or unavailable on a plan), and
     * then the interface must return to the previous one and say why.
     *
     * The context window is asked for anew only on a real change: another model's is a different size,
     * and waiting for the turn's end for that figure serves nothing.
     */
    fun changeModel(sessionId: String, model: String, remember: Boolean = true) {
        // A model name is not private - it is the same word that stands on the button - and without these
        // two lines a pick that quietly did not work leaves no trace anywhere at all. Established the hard
        // way: a model picked and never applied was reconstructed from transcripts and the panel's own
        // behaviour, because neither the request nor the CLI's answer to it was written down.
        DiagnosticsLog.note(DiagnosticsLog.AGENT, "model asked for: $model")

        conversations.setModel(sessionId, model, remember) { change ->
            val refusal = if (change.error.isEmpty()) "" else " (${change.error})"
            DiagnosticsLog.note(
                DiagnosticsLog.AGENT,
                if (change.applied) "model applied: ${change.model}"
                else "model refused: $model, staying on ${change.model}$refusal",
            )

            broadcast(
                sessionId,
                buildJsonObject {
                    put("type", "model")
                    put("sessionId", sessionId)
                    put("model", change.model)
                    put("applied", change.applied)
                    if (change.error.isNotEmpty()) put("error", change.error)
                }.toString(),
            )

            if (change.applied) usage.refreshContext(sessionId)
            // A model without fast mode has just turned it off (see ClaudeSessions.setModel) - said either way,
            // since the clients keep the switch by this message alone.
            conversations.fastMode(sessionId)?.let { sendFastMode(sessionId, it) }
            rememberTabs()
        }
    }

    /**
     * The effort of one conversation, and of no other - the same promise the MODE and MODEL selectors
     * make. The chosen value does become what the NEXT tab starts on (see ClaudeSessions.setEffort),
     * but a conversation already running is never moved by a choice made in a neighbouring one.
     *
     * Told to the clients rather than left to be worked out, and this is the whole reason the message
     * exists: the CLI says nothing about the effort - not in `system/init`, not in an event of its own,
     * not in an answer to a question (see ClaudeSession.setEffort). What the panel knows about a
     * conversation's effort, it knows from here and from nowhere else.
     */
    fun changeEffort(sessionId: String, effort: String, remember: Boolean = true) {
        conversations.setEffort(sessionId, effort, remember)
        sendEffort(sessionId, effort)
        rememberTabs()
    }

    /**
     * The effort a conversation works at right now - said on a change and at its birth, which is the only
     * moment anyone could learn what an untouched tab started on.
     *
     * Live rather than into the journal, for the same reason as the queue (see [sendQueue]): this is what
     * a conversation IS, not something it has said. Journalled, every pick would sit in the feed's history
     * forever and crowd out the messages a phone is handed to rebuild it - and the one message that
     * mattered would be the first to be trimmed away, leaving a long conversation drawn by a setting
     * chosen in some other tab. A client that was not listening is told on joining (see [attach]).
     */
    private fun sendEffort(sessionId: String, effort: String) {
        emitLive(effortMessage(sessionId, effort))
    }

    private fun effortMessage(sessionId: String, effort: String): String =
        buildJsonObject {
            put("type", "effort")
            put("sessionId", sessionId)
            put("effort", effort)
        }.toString()

    /**
     * Fast mode for one conversation - asked for or not (see ClaudeSession.fastMode). Whether the CLI could
     * honour it, the clients read off its own words in the stream (`fast_mode_state` on `system/init` and
     * `result`); this says what was asked, which nothing in the stream does.
     *
     * From a phone as from the desk: it writes no setting, so there is no `remember` to withhold.
     */
    fun changeFastMode(sessionId: String, on: Boolean) {
        DiagnosticsLog.note(DiagnosticsLog.AGENT, "fast mode asked for: $on")
        conversations.setFastMode(sessionId, on)
        sendFastMode(sessionId, on)
        rememberTabs()
    }

    /** Live, like the effort and for the same reason (see [sendEffort]): it is what the conversation IS. */
    private fun sendFastMode(sessionId: String, on: Boolean) {
        emitLive(fastModeMessage(sessionId, on))
    }

    private fun fastModeMessage(sessionId: String, on: Boolean): String =
        buildJsonObject {
            put("type", "fastMode")
            put("sessionId", sessionId)
            put("on", on)
        }.toString()

    /**
     * The model a conversation came up on - said at its birth, the way the effort is, and for the same
     * reason: a tab whose model nobody has touched would otherwise be drawn by whatever the setting
     * holds now. `born` tells the panel this is a fact about the tab, not a choice to write into the
     * setting (see the `model` message in protocol.ts). Handed to a joining client beside the effort.
     */
    private fun sendModel(sessionId: String, model: String) {
        emitLive(modelMessage(sessionId, model))
    }

    private fun modelMessage(sessionId: String, model: String): String =
        buildJsonObject {
            put("type", "model")
            put("sessionId", sessionId)
            put("model", model)
            put("applied", true)
            put("born", true)
        }.toString()

    /**
     * What a tab that has not started yet will start on, when it was opened with a choice of its own (see
     * ClaudeSessions.planned) - the same three messages its birth will send, said ahead of it. Empty for
     * every other tab: there the setting is the honest answer, and the clients already draw by it.
     *
     * Live, like the effort and the model at a birth: this is what the tab IS. Told on opening, to a
     * client joining (see [attach]) and after a reset (see [resetJournal]) - the three moments a client
     * can be left holding something else.
     */
    private fun plannedMessages(sessionId: String): List<String> {
        val planned = conversations.planned(sessionId) ?: return emptyList()

        return buildList {
            add(modelMessage(sessionId, planned.model))
            add(effortMessage(sessionId, planned.effort))
            planned.fast?.let { add(fastModeMessage(sessionId, it)) }
            if (planned.mode.isNotEmpty()) {
                add(
                    buildJsonObject {
                        put("type", "mode")
                        put("sessionId", sessionId)
                        put("mode", planned.mode)
                        put("applied", true)
                    }.toString(),
                )
            }
        }
    }

    /**
     * Which Claude account a conversation runs on - said at its birth, like the effort and the model,
     * live rather than into the journal and for the same reason: it is what the conversation IS.
     *
     * The opaque id and nothing else. The label, the address and the organisation are not in here on
     * purpose: this message is per-conversation, so a subscribed phone receives it, and a phone has no
     * words for an account and no business with somebody's address. What the accounts screen needs to
     * draw a row travels separately, through the window's own door (see ClaudePanel).
     */
    private fun sendAccount(sessionId: String, accountId: String) {
        emitLive(accountMessage(sessionId, accountId))
    }

    /**
     * This turn is being stopped by the IDE rather than by the person, so that the conversation can move
     * to another account.
     *
     * Every client needs telling, and none of them could work it out. An interrupt looks from the
     * outside exactly like a turn ending early: the feed captioned it "Worked 3s", the finished sound
     * played, a push went to the phone, and the tool cards the turn was in the middle of stayed running
     * with live clocks against a process about to be destroyed.
     *
     * Deliberately NOT the panel's own stop mark. That one also arms the red "kill the process" button
     * after eight seconds - which is the same eight seconds this move's own deadline uses, so a person
     * who pressed nothing would be offered a frightening button for a stop they did not ask for.
     */
    private fun sendTurnStopped(sessionId: String) {
        broadcast(
            sessionId,
            buildJsonObject {
                put("type", "turnStopped")
                put("sessionId", sessionId)
                put("reason", "account")
            }.toString(),
        )
    }

    /**
     * A live process is being replaced under a tab that was not saying anything - see
     * ClaudeSessions.onProcessDropping.
     *
     * Deliberately not `turnStopped`: no turn is being stopped here, and a client that captioned this as
     * an interrupted turn would be inventing one. What this actually says is narrower and enough - the
     * process is gone, so everything that was running inside it is gone with it, whatever the tab's own
     * status happens to be.
     */
    private fun sendProcessReplaced(sessionId: String) {
        broadcast(
            sessionId,
            buildJsonObject {
                put("type", "processReplaced")
                put("sessionId", sessionId)
            }.toString(),
        )
    }

    private fun accountMessage(sessionId: String, accountId: String): String =
        buildJsonObject {
            put("type", "account")
            put("sessionId", sessionId)
            put("accountId", accountId)
        }.toString()

    /**
     * Opening a past conversation: the process comes up with its transcript, and its saved events are
     * replayed into the feed - otherwise the tab would look empty although the agent remembers
     * everything.
     */
    fun resumeConversation(
        sessionId: String,
        conversationId: String,
        /**
         * What this conversation is called, as the history screen shows it - empty when the asking
         * client did not say. The tab wears it from the first second: resuming drops the name the tab
         * carried (it belongs to a conversation no longer in it), and a name that arrives any later than
         * this is a tab called "New chat" for as long as nobody writes into it.
         */
        title: String = "",
        titleSource: String = SessionSnapshot.TITLE_HEURISTIC,
        /**
         * Whether what is being opened is a scenario run's main thread - said by the one button that
         * opens one (see ScenarioRunTab and the phone's ScenarioRun).
         *
         * It decides one thing, and nothing here would decide it otherwise: that the tab tells the agent
         * its part in the run is over (see ClaudeLaunch.AFTER_SCENARIO_HEAD). From this side the
         * conversation is an identifier like any other - what it used to be is known only to whoever
         * pressed the button.
         */
        wasScenarioHead: Boolean = false,
    ) {
        if (conversationId.isEmpty()) return

        // The tab may not exist at all: every client draws its own first and asks afterwards, and this
        // list is what they are all redrawn from (see SessionRegistry.takeOver).
        val opened = tabs.takeOver(sessionId, title, titleSource)
        if (opened) {
            val tab = tabs.tabs().firstOrNull { it.id == sessionId }
            stats.noteSessionOpened(sessionId, parentId = null, groupId = tab?.groupId ?: sessionId, depth = tab?.depth ?: 0)
        }

        stats.noteResumed(sessionId, conversationId)
        // A terminal holding what the tab held before is no longer this tab's business (see TerminalDesk.forget).
        terminal.forget(sessionId)
        conversations.resume(sessionId, conversationId, wasScenarioHead)
        // The pins named messages of the conversation the tab held before.
        pins.remove(sessionId)
        // The feed that was there described a different conversation: every client is told to drop it
        // rather than left showing something that no longer exists.
        resetJournal(sessionId)
        broadcastSessions()

        replayTranscript(sessionId, conversationId, adoptTranscriptModel = true, wakeAfter = true)
    }

    /**
     * A conversation's transcript played into its tab's feed - the tail of it, page by page above that
     * on request - and the process brought up after it, or left for later.
     *
     * Shared by the two ways a past conversation comes into a tab: picked from the history, and brought
     * back with the tabs of a project opened again (see [restoreTabs]). They differ in two answers only.
     * Whether the transcript's model is taken: from the history yes, since nothing else names it; from
     * the remembered tabs no, since the tab's own chip was remembered with it. And whether the process
     * comes up at once: from the history yes, it is the tab on screen and its window has to be measured;
     * a restored tab waits until somebody looks at it (see [settleRestored]).
     */
    private fun replayTranscript(
        sessionId: String,
        conversationId: String,
        adoptTranscriptModel: Boolean,
        wakeAfter: Boolean,
        /** What to do instead when the transcript is not on disk at all - see [lostTranscript]. */
        whenMissing: (() -> Unit)? = null,
        /** What comes after the replay, on its thread - the queue of a tab back from the terminal (see [terminalReleased]). */
        then: () -> Unit = {},
    ) {
        ApplicationManager.getApplication().executeOnPooledThread {
            if (whenMissing != null && ClaudeHistory.transcriptFile(project.basePath, conversationId) == null) {
                whenMissing()
                return@executeOnPooledThread
            }

            // The end of the conversation rather than the whole of it: what comes before is asked for by
            // whoever is looking, page by page (see ClaudeHistory.opening for why the whole of it never
            // arrived at all on Windows).
            val page = ClaudeHistory.opening(project.basePath, conversationId)

            /**
             * The conversation carries on at its own model, not at the setting's. The setting is what a
             * NEW tab starts on; a past conversation was answered by a model of its own, and its messages
             * were sized to that model's window. Launched on the setting's, an old conversation held on a
             * million-token model came up on a two-hundred-thousand one: the CLI honestly reported a
             * window taken one and a half times over, the meter clamped it to a red 100%, and the first
             * message would have compacted a conversation nobody asked to compact. The CLI itself,
             * resumed without a model flag, carries on at the session's model - this does the same and
             * tells the panel which one it is, before the replay names it.
             */
            if (adoptTranscriptModel && page.model.isNotEmpty()) {
                // What was adopted rather than what was written in the transcript: the account paying
                // today may have no access to that model, and then the conversation comes up on another
                // one (see ClaudeSessions.adoptModel). Saying the transcript's would leave the chip
                // naming a model the process is not running.
                sendModel(sessionId, conversations.adoptModel(sessionId, page.model))
            }

            page.lines.forEach { line -> onAgentLine(sessionId, line, replay = true) }

            // How much of the conversation went to the feed, and whether more of it is waiting above. The
            // count and the weight, never a line of it: this buffer travels in bug reports (see
            // DiagnosticsLog). It is here because the alternative was what actually happened - a feed that
            // came up empty on somebody else's machine with nothing anywhere to say whether the transcript
            // had been read at all.
            DiagnosticsLog.note(
                DiagnosticsLog.PANEL,
                "opened a past conversation: ${page.lines.size} messages, " +
                    "${page.lines.sumOf { it.length }} chars, more above: ${page.cursor != null}",
            )

            // The replay is over - the panel closes the work left unfinished inside it. The transcript
            // holds only messages, while a background subagent's result arrives as a separate system
            // event, so for its card it would never come at all: a tab opened from the history showed
            // past agents as working right now.
            //
            // The cursor travels along: it is both the answer to "is there anything above this" - the mark
            // over the feed is drawn by it - and the boundary the next page is asked for by. Worked out
            // here rather than guessed from the lines on screen, because the topmost of them may well be
            // one the transcript keeps no name for.
            broadcast(sessionId, replayFinishedJson(sessionId, page))

            // The taken context window is asked of the conversation itself - and for that we bring it up
            // without waiting for the first message. The replay does not know this figure at all: the
            // transcript holds neither the system prompt with its tools nor the model's window size, and
            // a conversation on a "1M" model looked overflowing by it from the very first second.
            if (wakeAfter) {
                conversations.wake(sessionId)
                usage.refreshContext(sessionId)
            } else {
                settleRestored(sessionId)
            }

            then()
        }
    }

    /**
     * What a fork carries, played into its tab the moment it is made - the end of it, page by page above that
     * on request, with the seam under it where the fork's own part begins.
     *
     * A fork is the same conversation going on: its agent remembers everything up to the line it was made at,
     * and a feed that showed nothing of it (which is how forks opened until now) left the person following a
     * conversation whose first half they could not see. Played as a replay, exactly like a conversation opened
     * from the history, so everything that knows a replay from a live turn treats it the same way (see
     * history.md).
     *
     * The origin is worked out here, off the panel's thread (see ClaudeSession.origin). A message written into
     * the tab before the history is in waits for it (see [forkOpenings]).
     */
    private fun replayFork(sessionId: String) {
        val opening = CountDownLatch(1)
        forkOpenings[sessionId] = opening

        ApplicationManager.getApplication().executeOnPooledThread {
            try {
                val origin = conversations.forkOrigin(sessionId) ?: return@executeOnPooledThread
                val page = ClaudeHistory.forkOpening(project.basePath, origin)

                page.lines.forEach { line -> onAgentLine(sessionId, line, replay = true) }
                broadcast(sessionId, replayFinishedJson(sessionId, page))

                // Under the seam, where it is about: the fork was asked to stop at a message its source does
                // not hold, and carries all of it instead (see ForkOrigin.resolve).
                if (conversations.forkMissed(sessionId)) sendError(sessionId, ForkOrigin.WHOLE)
                // The origin is known now, and it is what brings this fork back after a restart.
                rememberTabs()
            } finally {
                opening.countDown()
                forkOpenings.remove(sessionId, opening)
            }
        }
    }

    /**
     * A restored fork whose process had named a conversation that never reached the disk - see [restoreTabs].
     * The tab goes back to being the fork it was before that process came up: same source, same line.
     */
    private fun bringBackFork(sessionId: String, origin: ForkOrigin, launch: SessionLaunch) {
        remembered[sessionId]?.let { remembered[sessionId] = it.copy(conversationId = null) }
        conversations.close(sessionId)
        if (!launch.isEmpty) conversations.rememberLaunch(sessionId, launch)
        conversations.restoreFork(sessionId, origin)
        replayFork(sessionId)
    }

    /**
     * Where a tab not born yet reads its history from - its fork's origin, or null for a tab that is no fork or
     * has a conversation on disk of its own (see ProjectCatalog.sendHistoryPage). Reads files: not for the
     * panel's thread.
     */
    fun unbornFork(sessionId: String): ForkOrigin? {
        val own = conversations.conversationIdOf(sessionId)?.let { ClaudeHistory.transcriptFile(project.basePath, it) }
        return if (own == null) conversations.forkOrigin(sessionId) else null
    }

    // --- A conversation in the terminal -----------------------------------------

    /**
     * Whether a terminal holds the tab's conversation now - said to every client, live rather than into the
     * journal: it is a state of the tab, like its queue, and not something said in the conversation. A client
     * joining later is told in [attach].
     */
    fun terminalChanged(sessionId: String) {
        emitLive(terminalMessage(sessionId, terminal.stateOf(sessionId)))
    }

    /**
     * The conversation did not go into the terminal, and why - to the clients, which word it (see
     * TerminalDesk.Refusal). Live: an answer to a press, not a line of the conversation.
     */
    fun terminalRefused(sessionId: String, reason: String) {
        emitLive(
            buildJsonObject {
                put("type", "terminalRefused")
                put("sessionId", sessionId)
                put("reason", reason)
            }.toString(),
        )
    }

    private fun terminalMessage(sessionId: String, state: String?): String =
        buildJsonObject {
            put("type", "terminal")
            put("sessionId", sessionId)
            state?.let { put("state", it) }
        }.toString()

    /**
     * The terminal has given the conversation back: what was done there goes into the feed, and what was
     * written into the tab meanwhile goes into the conversation.
     *
     * Only when the tab still holds that conversation - a tab closed or given another one meanwhile has
     * nothing to be told about this one.
     */
    fun terminalReleased(sessionId: String, conversationId: String) {
        terminalChanged(sessionId)
        if (conversations.conversationIdOf(sessionId) != conversationId) return

        ApplicationManager.getApplication().executeOnPooledThread {
            // The queue after the replay rather than beside it: what was written while the terminal held the
            // conversation was written after everything the terminal did, and its card belongs under that.
            runCatching { replayTerminalTail(sessionId, conversationId) { runQueued(sessionId) } }
                .onFailure {
                    thisLogger().warn("What was done in the terminal could not be replayed", it)
                    runQueued(sessionId)
                }
        }
    }

    /**
     * What the terminal added to the conversation, played into the feed after what the feed already holds.
     *
     * Anchored on the lines the journal holds rather than on a position in the file: a conversation taken by
     * somebody else's terminal was not handed over at a moment this side wrote down (see TerminalDesk), and a
     * uuid is unambiguous on either side of it (see TranscriptTail). When no anchor is found, the terminal
     * rewound the conversation past it, or did more than a page's worth, the feed is drawn again from the
     * conversation's end - the way it opens from the history, with nothing of the old feed left to disagree
     * with it.
     *
     * The process is not raised for the replay: the terminal's has only just ended. It comes up the way a
     * restored tab's does - when somebody looks at the tab, or writes into it (see [settleRestored]).
     */
    private fun replayTerminalTail(sessionId: String, conversationId: String, then: () -> Unit) {
        val file = ClaudeHistory.transcriptFile(project.basePath, conversationId) ?: return then()
        val known = synchronized(lock(sessionId)) {
            journal(sessionId).since(0).asReversed().asSequence()
                .mapNotNull { ClaudeHistory.uuidOf(it.json) }
                .take(TranscriptTail.ANCHORS)
                .toList()
        }

        when (val tail = TranscriptTail.after(file, known)) {
            is TranscriptTail.Tail.Lines -> {
                if (tail.lines.isEmpty()) {
                    settleRestored(sessionId)
                    return then()
                }
                tail.lines.forEach { line -> onAgentLine(sessionId, line, replay = true) }
                // Said to be a tail: a missing cursor alone reads as "the beginning is on screen", and the boundary
                // over the feed is where it was (see replayBoundary in feed/build.ts).
                broadcast(
                    sessionId,
                    buildJsonObject {
                        put("type", "replayFinished")
                        put("sessionId", sessionId)
                        put("tail", true)
                    }.toString(),
                )
                DiagnosticsLog.note(DiagnosticsLog.PANEL, "the terminal's turns went into the feed: ${tail.lines.size} messages")
                settleRestored(sessionId)
                then()
            }

            TranscriptTail.Tail.Whole -> {
                // The conversation is the same one: what was queued for it is still meant for it (see resetJournal).
                resetJournal(sessionId, keepQueue = true)
                replayTranscript(sessionId, conversationId, adoptTranscriptModel = false, wakeAfter = false, then = then)
                DiagnosticsLog.note(DiagnosticsLog.PANEL, "the feed was drawn again after the terminal")
            }
        }
    }

    // --- The journal itself -------------------------------------------------------

    /**
     * Start a conversation's feed over - the conversation it described is gone.
     *
     * Called when a past conversation is opened in a tab: the process is torn down and raised again
     * with a transcript of its own (see ClaudeSessions.resume), and the feed that was there belongs to
     * something else now.
     */
    fun resetJournal(
        sessionId: String,
        /**
         * The feed is drawn again over the SAME conversation - back from a terminal that did more than a page's
         * worth (see [replayTerminalTail]) - so what was queued for it still is. The reset wipes the clients' copy of
         * the list with the rest, so it is said again.
         */
        keepQueue: Boolean = false,
    ) {
        // The snapshot with the journal, in one step - see the reset in onAgentLine.
        synchronized(lock(sessionId)) {
            journal(sessionId).reset()
            snapshots[sessionId]?.set(SessionSnapshot())
        }
        streams[sessionId]?.clear()
        // The tab now holds a different conversation: what was queued was meant for the one it replaced,
        // and saying it into this one would be answering a question nobody here asked.
        if (!keepQueue && queued.clear(sessionId)) sendQueue(sessionId, emptyList())

        deliver(
            buildJsonObject {
                put("type", "sessionReset")
                put("sessionId", sessionId)
            }.toString(),
        )

        // A reset wipes what a client holds about this tab, and the effort is state rather than history
        // (see [sendEffort]) - so it has to be said again. Otherwise a tab that has just taken a
        // different conversation would be drawn by the setting, which by then may be somebody else's
        // choice made in another tab.
        conversations.effort(sessionId)?.let { sendEffort(sessionId, it) }
        conversations.fastMode(sessionId)?.let { sendFastMode(sessionId, it) }
        conversations.model(sessionId)?.let { sendModel(sessionId, it) }
        // A tab put back to sleep with a choice of its own (a restored one, a draft and nothing more) is
        // drawn by that choice rather than by the setting - see [plannedMessages].
        plannedMessages(sessionId).forEach(::emitLive)
        // And whose subscription pays for it now - the account chosen on this machine, whatever this
        // conversation was billed to when it was written. Said again because the reset wiped it, and a
        // tab left undrawn here would claim whatever the client happened to hold before.
        sendAccount(sessionId, conversations.accountOf(sessionId))
        // And which conversation the tab holds now - the panel wrote that down the moment the past
        // conversation was picked, and this reset has just wiped it. The process names it again only
        // once it is up, seconds later or never (no executable, a sign-in needed), and until then a
        // second press on the same row of the history opened a second tab on one transcript, and a
        // search's jump into the conversation waited under its veil for a process that might not come.
        conversations.conversationIdOf(sessionId)?.let { emitLive(conversationMessage(sessionId, it)) }
        // And what it is waiting to say, when that was kept - the reset wiped every client's copy of it.
        if (keepQueue) queued.of(sessionId).takeIf { it.isNotEmpty() }?.let { sendQueue(sessionId, it) }
        // And its pins, for the same reason. A reset that gave the tab another conversation dropped them before
        // calling here; one that draws the same conversation again - a terminal handing it back, a tab opened
        // again - keeps them, and the panel finds their messages as the transcript plays in.
        pinsMessage(sessionId)?.let(::emitToDesk)
    }

    /**
     * A tab's pins, for the panel at this desk - nothing when it has none. Never to a phone: it keeps pins of
     * its own, and the panel's are a mark on the desk's screen (see pins.md).
     */
    private fun pinsMessage(sessionId: String): String? {
        val held = pins[sessionId]?.takeIf { it.isNotEmpty() } ?: return null

        return buildJsonObject {
            put("type", "pins")
            put("sessionId", sessionId)
            putJsonArray("pins") {
                for (pin in held) {
                    addJsonObject {
                        put("uuid", pin.uuid)
                        put("who", pin.who)
                        put("line", pin.line)
                    }
                }
            }
        }.toString()
    }

    private fun conversationMessage(sessionId: String, conversationId: String): String =
        buildJsonObject {
            put("type", "conversation")
            put("sessionId", sessionId)
            put("conversationId", conversationId)
        }.toString()

    fun snapshotOf(sessionId: String): SessionSnapshot = snapshot(sessionId).get()

    /**
     * Give back the processes of conversations nobody is using - see [IdleSleep] for what that costs and
     * what it does not.
     *
     * Per project rather than per machine, like everything else here: a hub is what owns conversations,
     * and a sweep that reached across projects would be one window deciding for another.
     *
     * Nothing is announced. A slept conversation is not an event - the tab looks exactly as it did, the
     * feed is the panel's own, and the only visible difference is a second of waiting before the next
     * answer. Saying it out loud would put a line about the plugin's housekeeping into a conversation
     * about somebody's work.
     */
    private fun sweepIdleConversations() {
        val sweep = AppExecutorUtil.getAppScheduledExecutorService().scheduleWithFixedDelay(
            {
                // Off the scheduler's own thread: this pool carries the Stop watchdog and the usage
                // polling, and taking a process down is not instant.
                ApplicationManager.getApplication().executeOnPooledThread {
                    // Carried on first: a tab whose wait has just ended is about to work, and put to sleep a moment
                    // before, it would only be raised again - MCP servers and all - in the same tick.
                    runCatching { carryOnWhatIsDue() }
                        .onFailure { thisLogger().warn("A tab could not carry on", it) }
                    runCatching { putIdleConversationsToSleep() }
                        .onFailure { thisLogger().warn("The idle sweep stumbled", it) }
                    runCatching { noticeOutsideWriters() }
                        .onFailure { thisLogger().warn("The terminals holding conversations could not be read", it) }
                }
            },
            IdleSleep.EVERY_MS,
            IdleSleep.EVERY_MS,
            TimeUnit.MILLISECONDS,
        )

        Disposer.register(this) { sweep.cancel(false) }
    }

    /**
     * Every "carry on" that has come due and not gone - the second door after a wait's own timer (see
     * [carryOnChanged]).
     *
     * The timer counts the machine's awake time, not the clock's: a Mac that slept through the night wakes with
     * the reset long past and its timer still hours away. And a tab busy at the moment its wait ended - a
     * background agent reporting in - goes on from its next idle status, which may never come. This round is
     * a minute at most behind either.
     */
    private fun carryOnWhatIsDue() {
        val now = System.currentTimeMillis()
        conversations.dueCarryOns(now).forEach { runQueued(it, now) }
    }

    /**
     * Every tab asked whether somebody else has taken its conversation meanwhile - a terminal opened on it from
     * `/status`, say (see TerminalDesk.notice).
     *
     * A tab asleep would otherwise learn it only when it next tries to raise a process, and the first thing that does
     * is the person's message: by then the panel has drawn it as sent, with "thinking" over it. A tab awake would not
     * learn it at all - its process and the other one would both write the conversation. Once a minute, so the card
     * saying where the conversation is stands before anybody writes. Reading the register is a listing and a few
     * small files.
     */
    private fun noticeOutsideWriters() {
        tabs.tabs().forEach { tab -> terminal.notice(tab.id) }
    }

    private fun putIdleConversationsToSleep() {
        val now = System.currentTimeMillis()

        for ((sessionId, startedAt) in conversations.liveSince()) {
            // The status changing is the honest moment; the launch is the fallback for a process raised
            // without a turn ever running in it - the MCP screen does exactly that.
            val awake = maxOf(snapshotOf(sessionId).changedAt, startedAt)

            // Asked twice on purpose, and the second time inside the taking - see ClaudeSessions.sleep.
            // The reading and the killing happen a whole loop apart, and a turn that begins in between
            // is a turn this would kill on its first words.
            if (!idleNow(sessionId, startedAt, now)) continue

            if (conversations.sleep(sessionId) { idleNow(sessionId, startedAt, now) }) {
                // The count and the interval, never which conversation or what was in it: this buffer
                // travels in bug reports (see DiagnosticsLog). Worth a line because the symptom it would
                // otherwise produce - "my conversation took a second to answer after lunch" - has no
                // other explanation anywhere.
                DiagnosticsLog.note(
                    DiagnosticsLog.AGENT,
                    "a conversation idle for ${(now - awake) / 60_000} min gave its process back",
                )
            }
        }
    }

    /**
     * Whether this conversation may be put to sleep as things stand this instant - the sweep's own rule
     * (see [IdleSleep]), read fresh rather than off the picture the loop started with.
     */
    private fun idleNow(sessionId: String, startedAt: Long, now: Long): Boolean {
        // About to be carried on - see carryOnWhatIsDue. A tab busy at that moment is not idle either.
        if (conversations.carryOnOf(sessionId)?.isDue(now) == true) return false

        val snapshot = snapshotOf(sessionId)

        return IdleSleep.sleeps(
            snapshot,
            running = true,
            // A held queue waits for the person, not for this process: the next message raises one anyway.
            queued = queued.of(sessionId).isNotEmpty() && !queued.isHeld(sessionId),
            awake = maxOf(snapshot.changedAt, startedAt),
            now = now,
        )
    }

    /** The phone needs only the catalogue of the account that will pay for a new chat. */
    fun modelsFor(account: String): JsonArray? = modelCatalogues[account]?.items("models")

    /** What a client should come back with after a break - see [attach]. */
    fun lastSeq(sessionId: String): Long = journal(sessionId).lastSeq()

    /**
     * The tail of one conversation's journal, for the debug report a person may attach to their feedback.
     *
     * The journal is the conversation itself - every message, every answer, the contents of every file
     * that was read - and none of that leaves this machine. What reads this takes each entry apart for
     * its shape alone and writes a line of its own from it (see FeedbackReport). The budget is small
     * because what is worth looking at is the last few minutes: a report nobody can read through is a
     * report whose promise nobody can check.
     */
    fun journalTail(sessionId: String, maxEntries: Int, maxChars: Long): List<SessionJournal.Entry> =
        synchronized(lock(sessionId)) { journal(sessionId).since(0, maxEntries, maxChars) }

    /**
     * Permission cards are the one part of the snapshot that cannot be read off the messages: plans and
     * questions never travel as messages of their own - the card for them is drawn by the tool call
     * itself (see SessionPermissions).
     */
    fun notePending(sessionId: String, plans: Set<String>, asks: Set<String>) {
        val changed = snapshot(sessionId).getAndUpdate { current ->
            current.copy(pendingPlans = plans, pendingAsks = asks)
        }

        if (changed.pendingPlans != plans || changed.pendingAsks != asks) broadcastSessions()
    }

    // --- Wiring -------------------------------------------------------------------

    fun onPermissionRequest(listener: (String, PermissionChannel.ToolPermission) -> Unit) {
        permissionListener = listener
    }

    /** Lines the process said past the event stream - a lost sign-in arrives that way. */
    fun onDiagnostic(listener: (String, String) -> Unit) {
        synchronized(diagnostics) { diagnostics.add(listener) }
    }

    /**
     * Every line of the agent's stream, before it is wrapped and sent. The usage counter watches turn
     * boundaries by it, and from phase 2 on the network agent will too.
     */
    /**
     * Something happened that a person away from their desk might want to know about - see
     * NotificationReasons. Set by the network agent, which is the only thing that can act on it.
     */
    fun onNotification(listener: (sessionId: String, reason: String, target: String) -> Unit) {
        notificationListener = listener
    }

    /**
     * What a device away from this machine draws its list from has changed: a conversation started or
     * stopped working, one is waiting for a person, a tab was opened or closed.
     *
     * Pushed rather than asked for. The phone does ask, on a timer, because that same question is what
     * proves the line is alive - but a list that only moves when the timer comes round is a list that
     * lags by up to half a minute, and the whole point of the phone is the moment something needs
     * answering.
     */
    fun onInventoryChanged(listener: () -> Unit) {
        inventoryListener = listener
    }

    private fun targetOf(message: String): String =
        Regex("\"target\":\"([^\"]*)\"").find(message)?.groupValues?.get(1).orEmpty()

    fun onRawLine(listener: (String, String, Boolean) -> Unit) {
        synchronized(rawListeners) { rawListeners.add(listener) }
    }

    /**
     * The project-wide facts a joining client is caught up with, in a fixed order: whoever draws them
     * needs the project itself before anything that refers to it.
     */
    private fun projectMessages(): List<String> = buildList {
        dropForgottenCatalogues()
        for (type in PROJECT_ORDER) {
            if (type == "models") modelCatalogues.values.mapTo(this) { it.toString() }
            else projectCache[type]?.let { add(it) }
        }
    }

    /**
     * The `init` a joining client is handed, built again rather than replayed.
     *
     * It carries the machine's settings, and the copy kept since the project opened carried them as they
     * were then: a page reloaded after the spell check, the editor in messages or the send key had been
     * switched got the old answer back, and its screen showed it until the IDE restarted. Only once it has
     * been said at all - the first client's warm-up says it (see [warmUp]), and a copy that fails to build
     * leaves the old one rather than none.
     */
    private fun refreshInit() {
        if (!projectCache.containsKey(INIT)) return
        runCatching { catalog.initMessage() }
            .onSuccess { projectCache[INIT] = it }
            .onFailure { thisLogger().warn("The project's init could not be built again", it) }
    }

    /**
     * The same facts, for a client that is watching the PROJECT rather than a conversation in it.
     *
     * A phone on the scenarios screen is looking at the project and at no chat at all, and the shelves,
     * the runs and the hours all travel as facts - which are addressed by subscription (see
     * RemoteAgent.deliver). Without this it was handed nothing until somebody at the desk changed one of
     * them, so a screen opened straight from the menu sat on "Loading…" for as long as it was left open.
     */
    fun projectFacts(): List<String> = projectMessages()

    /**
     * The bracket a restored feed arrives inside. The interface applies everything between the two as
     * one change: a couple of thousand entries applied one at a time is a couple of thousand redraws,
     * and the panel already struggles with that on a long replay from disk.
     */
    private fun restoreStarted(sessionId: String, from: Long, truncated: Boolean): String =
        buildJsonObject {
            put("type", "restoreStarted")
            put("sessionId", sessionId)
            put("from", from)
            // Showing a stump in silence is not an option: the client draws an explicit mark instead.
            if (truncated) put("truncated", true)
        }.toString()

    /**
     * The exact figure of the window last said in this conversation, for a client building its feed from
     * nothing - or null when none has been said since the conversation began.
     *
     * The CLI is asked for it at the end of a turn (see [ProjectUsage.refreshContext]), and a phone is handed
     * the end of the journal rather than the whole of it (see [CatchUp]). Opened in the middle of a long turn -
     * the one that follows a compaction is the usual case - that end held the agent's answers and not one
     * figure, so the meter fell back to its estimate against a window guessed from the model's name: 287
     * thousand tokens of a million-token window read as a full one.
     *
     * Ahead of the tail rather than after it: what the tail says is newer, so a figure in it replaces this
     * one, and an answer in it sets the estimate over it, as they would have live. Only to a feed being built
     * from nothing - one that holds the conversation already holds this, and a figure arriving after its
     * estimate would take the estimate back to the turn's start. Kept in the snapshot, which starts over
     * with the conversation (`/clear`, another conversation opened in the tab). [known] is the snapshot read
     * with the tail (see [attach]), so the figure is the one that tail ends at.
     */
    private fun lastContextMessage(sessionId: String, known: SessionSnapshot): String? {
        if (known.contextMax <= 0) return null

        return buildJsonObject {
            put("type", "context")
            put("sessionId", sessionId)
            put("used", known.contextUsed)
            put("max", known.contextMax)
        }.toString()
    }

    /**
     * The close of a restore. [running] is the conversation's state when a turn under way has to be told
     * alongside the entries (see [attach]): the number of the entry that opened it, and the moments the
     * turn and the work began - an unknown moment is left out rather than sent as zero.
     */
    private fun restoreFinished(sessionId: String, upTo: Long, running: SessionSnapshot? = null): String =
        buildJsonObject {
            put("type", "restoreFinished")
            put("sessionId", sessionId)
            put("upTo", upTo)
            if (running != null) {
                put("runningSeq", running.runningSeq)
                if (running.changedAt > 0) put("runningSince", running.changedAt)
                if (running.workSince > 0) put("workingSince", running.workSince)
            }
        }.toString()

    private fun journal(sessionId: String): SessionJournal =
        journals.computeIfAbsent(sessionId) { SessionJournal(after = closedJournals.remove(it) ?: 0) }

    private fun snapshot(sessionId: String): AtomicReference<SessionSnapshot> =
        snapshots.getOrPut(sessionId) { AtomicReference(SessionSnapshot()) }

    private fun stream(sessionId: String): SessionStream =
        streams.getOrPut(sessionId) { SessionStream() }

    private fun lock(sessionId: String): Any = locks.getOrPut(sessionId) { Any() }

    private fun messageType(json: String): String {
        val at = json.indexOf(TYPE_FIELD)
        if (at < 0) return ""

        val from = at + TYPE_FIELD.length
        val to = json.indexOf('"', from)
        return if (to < 0) "" else json.substring(from, to)
    }

    /**
     * The set of Claude accounts, or which one is current, changed somewhere on this machine.
     *
     * The register is the machine's while the figures hang off each project's own hub, so a hub that is
     * not told goes on drawing the previous account's rings and plan - for five minutes, until the
     * sign-in round comes round, or indefinitely with nothing else to prompt it.
     */
    fun accountsChanged() {
        accounts.sendList()
        auth.check()
    }

    /**
     * The register was changed in another IDE on this machine - see AccountsWatch.
     *
     * The list as it stands and nothing else. [accountsChanged] above re-asks the CLI who is signed in
     * and puts a usage question to every account, which is right when the change was made here and
     * pointless when it was read out of a file: nothing about this machine's sign-in has moved, and the
     * cost would be a process per account per project per open IDE on every press of Select next door.
     *
     * And what a new tab starts on, which that file holds half of: the account chosen and what each
     * account was last left on (see StartingChoice). A pick made in the other IDE is exactly what the
     * sandbox caught - the chip over an empty tab named this IDE's last pick while the launch took the
     * account's.
     */
    fun accountsChangedElsewhere() {
        accounts.sendList(withHealth = false)
        newTabDefaultsChanged()
    }

    override fun dispose() {
        clients.clear()
    }

    companion object {

        /** How many times a conversation is handed over again for a turn that changed on the way (see [attach]). */
        private const val TURN_CHECKS = 2

        fun getInstance(project: Project): ClaudeSessionHub = project.service()

        /**
         * The end of a replay: where it starts, and what of the conversation stands above it.
         *
         * The messages above go as bare lists and never under a "uuid" of their own. This line lies in the journal,
         * where an entry is taken for the message whose `"uuid":"…"` it holds: a rewind to one of them would cut the
         * journal from here instead of from the message (see SessionJournal.cutFrom), and the terminal's turns would
         * be looked for after a message that was never in the feed (see [replayTerminalTail]).
         */
        internal fun replayFinishedJson(sessionId: String, page: ClaudeHistory.Page): String = buildJsonObject {
            put("type", "replayFinished")
            put("sessionId", sessionId)
            page.cursor?.let { put("cursor", it) }
            page.promptsAbove?.let { put("promptsAbove", it) }
            if (page.unloadedPrompts.isNotEmpty()) {
                putJsonArray("unloadedPrompts") {
                    page.unloadedPrompts.forEach { prompt ->
                        addJsonArray {
                            add(prompt.uuid)
                            add(prompt.text)
                            prompt.number?.let { add(it) }
                        }
                    }
                }
            }
        }.toString()

        /**
         * How a conversation started on a phone names its tab (`newSessionId` in mobile/App.tsx). Only such a tab may
         * be opened by a phone's message that finds it missing - see [phoneMayWrite].
         */
        private const val PHONE_TAB_PREFIX = "phone-"

        /**
         * How long a message into a fork waits for its inherited history to be played in - see [forkOpenings].
         * A working day's source is read in well under this; past it the message goes anyway, a little out of
         * place rather than held up.
         */
        private const val FORK_OPENING_WAIT_SECONDS = 10L

        /** How a turn's result says the turn failed - a refused carry-on, not one that went through. */
        private const val ERROR_RESULT = "\"is_error\":true"

        /** A task's start, progress or end - a sign of the background at work (see [helpersHeard]). */
        private const val TASK_EVENT = "\"subtype\":\"task_"

        /** A subagent's own step, filed under the call that started it. */
        private const val SUBAGENT_LINE = "\"parent_tool_use_id\":\""

        /**
         * What the page may hand over about one of its own closed tabs (see [notePanelTabClosed]). Its words are
         * carried back to it unread, and the limits are only there so that a page out of its mind cannot make
         * this list heavy: a tab's identifier is a word and a run's id, a name is a line, a place a few ids.
         */
        private const val PANEL_TAB_ID_LIMIT = 200
        private const val PANEL_TAB_TITLE_LIMIT = 200
        private const val PANEL_TAB_PLACE_LIMIT = 8_000

        /**
         * Every conversation hub already alive on this machine.
         *
         * For the decisions that belong to the machine rather than to a window - which account pays (see
         * AccountDesk.use) and the no-stress colour mode (see ProjectCatalog.sendCalmColors).
         * ClaudePanels.everyPanel is not enough for them: a hub exists for every project a phone has
         * attached to (see RemoteAgent.attach), tool window or no tool window, and those conversations
         * were walking straight past the switch - being billed to the account just left, and, for the
         * colour, drawing a red gauge on a phone whose owner had just turned the red off.
         *
         * Already alive is the point of getServiceIfCreated: raising a hub for a project nobody has
         * opened the panel in would start its schedules, its warm-up and its bridge for a conversation
         * that does not exist.
         */
        /**
         * What a new tab starts on has changed, told to every window of every project - see
         * [newTabDefaultsChanged].
         *
         * To all of them rather than to whoever asked, exactly like the colour mode and the hand-added
         * models: every input to that answer belongs to the machine (the pins, the last pick, the account
         * chosen and what it remembers), and a second window still drawing an empty tab with yesterday's
         * model is a window showing something that is no longer true. Called from wherever one of those
         * inputs is written, and cheap enough to be called when it turns out nothing moved: one small
         * message per window.
         */
        fun announceNewTabDefaults() = everyHub { it.newTabDefaultsChanged() }

        fun everyHub(tell: (ClaudeSessionHub) -> Unit) {
            for (project in ProjectManager.getInstance().openProjects) {
                if (project.isDisposed) continue

                runCatching { project.getServiceIfCreated(ClaudeSessionHub::class.java)?.let(tell) }
                    .onFailure { thisLogger().warn("A hub could not be told about a machine-wide change", it) }
            }
        }

        private const val RESET_MARKER = "\"type\":\"conversation_reset\""

        /** The end of a turn - the one moment the context window and the usage have genuinely moved. */
        private const val RESULT_MARKER = "\"type\":\"result\""

        /** A conversation's process has come up with its transcript loaded - see the context above. */
        private const val INIT_MARKER = "\"subtype\":\"init\""

        private const val TYPE_FIELD = "\"type\":\""

        /** How the panel's own client names itself - see ClaudePanel. */
        const val PANEL_PREFIX = "panel-"

        /** And the relay's - one client here however many phones sit behind it. */
        const val RELAY_PREFIX = "relay-"

        /** The fact that carries the project and the machine's settings - rebuilt for a joining client. */
        private const val INIT = "init"

        /**
         * The order the project's facts are handed over in. Explicit rather than "whatever the map
         * iterates as": the interface builds its first screen out of these, and a sign-in state
         * arriving before the project it belongs to is a screen drawn twice.
         */
        private val PROJECT_ORDER = listOf(
            // First of all of them: everything after this is drawn in whatever language it names, and a
            // client that joins without it draws the lot in English and then redraws it.
            "locale",
            // And in whatever colour it names. Beside the language for the same reason and with the same
            // consequence for being left off: a fact not listed here never reaches a joining client at
            // all, so a phone opened after the slider was moved - or simply reloaded - came back to the
            // red its owner had damped, and stayed there until somebody at the desk moved it again.
            "calmColors",
            "init",
            // Right after `init`, which carries the same setting. This fact came first, when the `init` a
            // joining window was given was the copy from the hub's warm-up and brought back an indicator
            // its owner had hidden; `init` is built afresh for each client now (see refreshInit), and the
            // two agree. After it all the same, so the newer word is the last one either way.
            "indicators",
            "auth",
            // Right after the sign-in it qualifies: a client that joins without it cannot draw the menu
            // row, and a fact not listed here never reaches one at all. Deliberately NOT in
            // RemoteFeed.PROJECT_FACTS - a phone is not told about accounts, and the default-deny there
            // is what keeps it that way.
            "accounts",
            "modeAvailability",
            "project",
            "models",
            "usage",
            "files",
            "commandHints",
            "commands",
            // The commands a conversation came to know after its catalogue - a mod's (see AddedCommands).
            "addedCommands",
            "remoteState",
            "mcpServers",
            "plugins",
            "marketplaces",
            /*
             * The shelves, what is going right now, and the record of one run - so that a window, or a
             * phone, joining while work is under way is caught up with it rather than told nothing until
             * the next thing happens.
             *
             * Three messages rather than one because they change at three different rates: the shelves
             * when somebody writes a scenario, the live list once a second while anything runs, the
             * record of a run several times a second. Which runs are going is said by the live list and
             * by nothing else - one slot per type means only one RECORD can be cached, and with several
             * runs that one would be whichever happened to beat last (see ScenarioDesk.sendLive). A
             * screen that wants a whole timeline asks for it by name.
             */
            "scenarios",
            "scenarioLive",
            "scenarioRun",
            /*
             * What is lined up to run one after another (see ScenarioQueue).
             *
             * A fourth slot rather than a field of the shelves: the queue moves when a run ends, which is
             * nothing to do with the shelves, and a screen that joins while a night is half done has to be
             * told what is still waiting - a fact not listed here never reaches a joining client at all.
             */
            "scenarioQueue",
        )
    }
}
