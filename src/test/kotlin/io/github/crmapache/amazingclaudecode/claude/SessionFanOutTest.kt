package io.github.crmapache.amazingclaudecode.claude

import com.intellij.openapi.util.Disposer
import com.intellij.testFramework.fixtures.BasePlatformTestCase
import io.github.crmapache.amazingclaudecode.claude.accounts.AccountsState
import io.github.crmapache.amazingclaudecode.remote.RemoteLimits
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Two clients watching one project.
 *
 * Until now there was exactly one - the panel's browser - and everything was sent straight to it. The
 * moment a second one exists (a browser window in phase 1, a phone in phase 2), three things have to
 * hold, and none of them held before: everyone sees the same feed, a client that arrives late is
 * caught up rather than left with a blank tab, and one that comes back after a break is given only
 * what it missed.
 *
 * No process is started anywhere here. The journal is fed directly, which is exactly what a
 * conversation's own stream does to it.
 */
class SessionFanOutTest : BasePlatformTestCase() {

    private class Recorder(override val id: String, override val isLocal: Boolean = false) : SessionClient {
        // Written from whatever thread the hub delivers on while the test reads it on its own: a plain list
        // failed `any { }` with ConcurrentModificationException now and then (caught in a release run). This
        // one is read as a snapshot.
        val received = CopyOnWriteArrayList<String>()

        override fun deliver(messages: List<String>) {
            received += messages
        }
    }

    private fun hub() = ClaudeSessionHub.getInstance(project)

    private fun status(hub: ClaudeSessionHub, sessionId: String, state: String) {
        hub.sendStatus(sessionId, state)
    }

    private fun newSession(sessionId: String) = buildJsonObject {
        put("type", "newSession")
        put("kind", "main")
        put("sessionId", sessionId)
        put("title", "")
    }

    private fun registerAccount(id: String) {
        val registry = AccountsState.getInstance()
        registry.remember(AccountsState.Account().apply { this.id = id })
        Disposer.register(testRootDisposable) { registry.forget(id) }
    }

    fun testModelCataloguesReplayPerAccountAndRepeatedAnswersStillReachThePanel() {
        registerAccount("a")
        registerAccount("b")
        val hub = hub()
        val first = """{"type":"models","account":"a","models":[{"value":"opus"}]}"""
        val second = """{"type":"models","account":"b","models":[{"value":"sonnet"}]}"""
        val empty = """{"type":"models","account":"a","models":[]}"""
        hub.broadcastProject(first)
        hub.broadcastProject(second)
        hub.broadcastProject(empty)

        val desk = Recorder("catalogues")
        hub.register(desk)
        hub.attach(desk.id)
        assertFalse(first in desk.received)
        assertTrue(empty in desk.received && second in desk.received)
        assertEquals(0, hub.modelsFor("a")?.size)
        assertEquals(1, hub.modelsFor("b")?.size)
        assertNull(hub.modelsFor("unknown"))

        hub.broadcastProject(second)
        assertEquals(2, desk.received.count { it == second })
    }

    fun testForgottenAccountIsNotReplayedOrBroughtBackByALateCatalogue() {
        registerAccount("gone")
        val hub = hub()
        val old = """{"type":"models","account":"gone","models":[{"value":"opus"}]}"""
        val current = """{"type":"models","account":"","models":[{"value":"sonnet"}]}"""
        hub.broadcastProject(old)
        assertNotNull(hub.modelsFor("gone"))
        AccountsState.getInstance().forget("gone")
        hub.broadcastProject(current)

        val desk = Recorder("after-forget")
        hub.register(desk)
        hub.attach(desk.id)
        assertTrue(current in desk.received)
        assertFalse(old in desk.received)
        assertNull(hub.modelsFor("gone"))

        hub.broadcastProject(old)
        assertNull(hub.modelsFor("gone"))
        assertFalse(old in desk.received)
        assertFalse(old in hub.projectFacts())
    }

    fun testEveryoneSeesTheSameMessage() {
        val hub = hub()
        val desk = Recorder("desk")
        val phone = Recorder("phone")
        hub.register(desk)
        hub.attach(desk.id)
        hub.register(phone)
        hub.attach(phone.id)

        status(hub, "shared", SessionSnapshot.STATUS_RUNNING)

        assertTrue(desk.received.any { it.contains("\"state\":\"running\"") })
        assertTrue(phone.received.any { it.contains("\"state\":\"running\"") })
    }

    /**
     * The point of the journal. A client that was not there for the turn is handed it on joining -
     * before, its tab would simply have been empty while the agent worked on.
     */
    fun testALateClientIsCaughtUp() {
        val hub = hub()
        status(hub, "late", SessionSnapshot.STATUS_RUNNING)
        status(hub, "late", SessionSnapshot.STATUS_IDLE)

        val latecomer = Recorder("latecomer")
        hub.register(latecomer)
        hub.attach(latecomer.id)

        val forSession = latecomer.received.filter { it.contains("\"sessionId\":\"late\"") }
        assertTrue("got ${forSession.size} messages", forSession.count { it.contains("\"type\":\"status\"") } == 2)
        assertTrue(forSession.any { it.contains("\"type\":\"restoreStarted\"") })
        assertTrue(forSession.any { it.contains("\"type\":\"restoreFinished\"") })
    }

    /**
     * A phone in a lift reconnects constantly. Without this it would reload the whole feed every time;
     * with it, it names the last number it saw and is given the tail alone.
     */
    fun testAReturningClientIsGivenOnlyTheTail() {
        val hub = hub()
        status(hub, "tail", SessionSnapshot.STATUS_RUNNING)
        val afterFirst = hub.lastSeq("tail")
        status(hub, "tail", SessionSnapshot.STATUS_IDLE)

        val returning = Recorder("returning")
        hub.register(returning)
        hub.attach(returning.id, since = mapOf("tail" to afterFirst))

        val statuses = returning.received.filter {
            it.contains("\"sessionId\":\"tail\"") && it.contains("\"type\":\"status\"")
        }
        assertEquals(1, statuses.size)
        assertTrue(statuses.single().contains("\"state\":\"idle\""))
    }

    /** Numbers are what a client comes back with - they have to be on the messages themselves. */
    fun testMessagesCarryTheirNumber() {
        val hub = hub()
        val watcher = Recorder("watcher")
        hub.register(watcher)
        hub.attach(watcher.id)

        status(hub, "numbered", SessionSnapshot.STATUS_RUNNING)

        val message = watcher.received.last { it.contains("\"sessionId\":\"numbered\"") }
        assertTrue(message, message.startsWith("{\"seq\":"))
        assertTrue(message, message.contains("\"at\":"))
    }

    fun testAClientThatLeftIsNoLongerSentTo() {
        val hub = hub()
        val leaving = Recorder("leaving")
        hub.register(leaving)
        hub.attach(leaving.id)
        val before = leaving.received.size

        hub.detach(leaving.id)
        status(hub, "gone", SessionSnapshot.STATUS_RUNNING)

        assertEquals(before, leaving.received.size)
    }

    /**
     * The project's own facts come first and only once: a client cannot draw a tab before it knows the
     * project, and asking for them again would mean starting CLI processes over.
     */
    fun testTheProjectComesBeforeTheTabs() {
        val hub = hub()
        hub.broadcastProject("""{"type":"init","projectName":"demo"}""")

        val joining = Recorder("joining")
        hub.register(joining)
        hub.attach(joining.id)

        val init = joining.received.indexOfFirst { it.contains("\"type\":\"init\"") }
        val sessions = joining.received.indexOfFirst { it.contains("\"type\":\"sessions\"") }
        assertTrue("init at $init, sessions at $sessions", init >= 0 && init < sessions)
    }

    /**
     * The settings as they stand when the client joins, not as they stood when the project opened. A page
     * reloaded after a switch was flipped used to be handed the warm-up's copy of `init` and showed the old
     * answer until the IDE restarted.
     */
    fun testAJoiningClientIsHandedTheSettingsAsTheyStandNow() {
        val hub = hub()
        val kept = ClaudePreferences.spellcheck
        try {
            ClaudePreferences.spellcheck = true
            hub.catalog.sendInit()
            ClaudePreferences.spellcheck = false

            val reloaded = Recorder("reloaded")
            hub.register(reloaded)
            hub.attach(reloaded.id)

            val init = reloaded.received.single { it.contains("\"type\":\"init\"") }
            assertTrue(init, init.contains("\"spellcheck\":false"))
        } finally {
            ClaudePreferences.spellcheck = kept
        }
    }

    /** Only the latest of each kind is kept - a joining client wants the present state, not a history of it. */
    fun testOnlyTheFreshestProjectFactIsKept() {
        val hub = hub()
        hub.broadcastProject("""{"type":"project","gitBranch":"old"}""")
        hub.broadcastProject("""{"type":"project","gitBranch":"new"}""")

        val joining = Recorder("branch-watcher")
        hub.register(joining)
        hub.attach(joining.id)

        val branches = joining.received.filter { it.contains("\"type\":\"project\"") }
        assertEquals(1, branches.size)
        assertTrue(branches.single().contains("new"))
    }

    /**
     * What a phone is handed when it opens one conversation.
     *
     * Not the project's other tabs, and not the whole of this one: between the hub and a phone sits a
     * queue that holds a bounded number of frames (see RemoteOutbox), and a working day's journal
     * overflowed it - which throws the queue away whole. On the phone that looked like a conversation
     * that opened blank and stayed blank, while a short one worked perfectly.
     */
    fun testAPhoneIsHandedTheEndOfOneConversation() {
        val hub = hub()
        repeat(20) { status(hub, "watched", SessionSnapshot.STATUS_RUNNING) }
        status(hub, "elsewhere", SessionSnapshot.STATUS_RUNNING)

        val phone = Recorder("phone")
        hub.register(phone)
        hub.attach(phone.id, catchUp = ClaudeSessionHub.CatchUp(sessions = setOf("watched"), maxEntries = 5))

        val watched = phone.received.filter { it.contains("\"sessionId\":\"watched\"") }
        assertEquals(5, watched.count { it.contains("\"type\":\"status\"") })
        // The other tab is not this phone's business at all - it asked for one conversation.
        assertFalse(phone.received.any { it.contains("\"sessionId\":\"elsewhere\"") })
        // And what was left out is said out loud rather than shown as a stump.
        assertTrue(watched.any { it.contains("\"type\":\"restoreStarted\"") && it.contains("\"truncated\":true") })
    }

    private fun context(sessionId: String, used: Int, max: Int) = buildJsonObject {
        put("type", "context")
        put("sessionId", sessionId)
        put("used", used)
        put("max", max)
    }.toString()

    /**
     * The exact figure of the window comes at a turn's end, and the end of a long turn handed to a phone held
     * none: its meter divided the agent's latest answer by a window guessed from the model's name and stood at
     * a red 100% over a conversation at 29%. A feed built from nothing gets the last figure first, ahead of
     * the tail, so that what the tail says still lands over it.
     */
    fun testAFeedBuiltFromNothingIsHandedTheWindowsLastFigureFirst() {
        val hub = hub()
        hub.broadcast("long", context("long", 21_000, 1_000_000))
        repeat(10) { status(hub, "long", SessionSnapshot.STATUS_RUNNING) }

        val phone = Recorder("phone-mid-turn")
        hub.register(phone)
        hub.attach(phone.id, catchUp = ClaudeSessionHub.CatchUp(sessions = setOf("long"), maxEntries = 3))

        val feed = phone.received.filter { it.contains("\"sessionId\":\"long\"") }
        val started = feed.indexOfFirst { it.contains("\"type\":\"restoreStarted\"") }
        val figure = feed.indexOfFirst { it.contains("\"type\":\"context\"") }
        val firstEntry = feed.indexOfFirst { it.contains("\"type\":\"status\"") }

        assertTrue(feed.toString(), started in 0 until figure && figure < firstEntry)
        assertTrue(feed[figure], feed[figure].contains("\"used\":21000") && feed[figure].contains("\"max\":1000000"))
    }

    /** One holding the conversation holds the figure too, and a stale one after its estimate would set it back. */
    fun testAClientCatchingUpIsNotHandedTheFigureAgain() {
        val hub = hub()
        hub.broadcast("held", context("held", 21_000, 1_000_000))
        val seen = hub.lastSeq("held")
        status(hub, "held", SessionSnapshot.STATUS_RUNNING)

        val returning = Recorder("returning-held")
        hub.register(returning)
        hub.attach(returning.id, since = mapOf("held" to seen))

        assertFalse(returning.received.any { it.contains("\"sessionId\":\"held\"") && it.contains("\"type\":\"context\"") })
    }

    /** `/clear` starts the conversation over, and the figure about the one that went must not come back. */
    fun testACleanSlateHandsNoFigureOfTheConversationThatWent() {
        val hub = hub()
        hub.broadcast("cleared", context("cleared", 400_000, 1_000_000))
        hub.resetJournal("cleared")
        status(hub, "cleared", SessionSnapshot.STATUS_IDLE)

        val joining = Recorder("joining-cleared")
        hub.register(joining)
        hub.attach(joining.id)

        assertFalse(joining.received.any { it.contains("\"sessionId\":\"cleared\"") && it.contains("\"type\":\"context\"") })
    }

    private fun said(sessionId: String) = buildJsonObject {
        put("type", "agent")
        put("sessionId", sessionId)
        put("event", buildJsonObject {
            put("type", "assistant")
            put("message", buildJsonObject { put("role", "assistant") })
        })
    }.toString()

    private fun joinMidTurn(sessionId: String, client: Recorder, maxEntries: Int = 3): String {
        hub().register(client)
        hub().attach(client.id, catchUp = ClaudeSessionHub.CatchUp(sessions = setOf(sessionId), maxEntries = maxEntries))
        return client.received.single { it.contains("\"type\":\"restoreFinished\"") && it.contains("\"sessionId\":\"$sessionId\"") }
    }

    /**
     * A phone handed the end of a long turn - the entry that opened it left behind the cut. It drew the
     * conversation at rest, with no Stop and no time under the answer, while the agent worked on. It is
     * told which entry opened the turn and since when the work runs, beside the entries rather than as a
     * `status` of its own (see RunningTurn in mobile/feed.ts).
     */
    fun testAPhoneJoiningALongTurnIsToldWhichEntryOpenedIt() {
        val hub = hub()
        status(hub, "long-turn", SessionSnapshot.STATUS_RUNNING)
        val opening = hub.lastSeq("long-turn")
        val since = hub.snapshotOf("long-turn").changedAt
        repeat(5) { hub.broadcast("long-turn", said("long-turn")) }
        // A message written into the turn says `running` again - which is not where the turn began.
        status(hub, "long-turn", SessionSnapshot.STATUS_RUNNING)
        repeat(5) { hub.broadcast("long-turn", said("long-turn")) }
        val last = hub.lastSeq("long-turn")

        val finished = joinMidTurn("long-turn", Recorder("phone-long-turn"))

        assertTrue(finished, finished.contains("\"runningSeq\":$opening"))
        assertTrue(finished, finished.contains("\"runningSince\":$since"))
        // A turn of its own is the whole of the work here: the work began with it.
        assertTrue(finished, finished.contains("\"workingSince\":$since"))
        assertTrue(finished, finished.contains("\"upTo\":$last"))
        // Told beside the entries: nothing is written into the journal for it.
        assertEquals(last, hub.lastSeq("long-turn"))
    }

    /** Work an agent kept open began before the turn its report raised: the phone is told the two moments apart. */
    fun testAPhoneIsToldWhenTheWorkBeganApartFromTheTurn() {
        val hub = hub()
        status(hub, "agent-turn", SessionSnapshot.STATUS_RUNNING)
        val began = hub.snapshotOf("agent-turn").changedAt
        hub.onAgentLine("agent-turn", """{"type":"system","subtype":"task_started","task_id":"a1"}""")
        status(hub, "agent-turn", SessionSnapshot.STATUS_IDLE)
        // The two moments are compared below, and the clock may not have moved between them.
        while (System.currentTimeMillis() == began) Thread.sleep(1)
        status(hub, "agent-turn", SessionSnapshot.STATUS_RUNNING)
        val since = hub.snapshotOf("agent-turn").changedAt
        repeat(5) { hub.broadcast("agent-turn", said("agent-turn")) }

        val finished = joinMidTurn("agent-turn", Recorder("phone-agent-turn"))

        assertTrue("$began $since", began < since)
        assertTrue(finished, finished.contains("\"runningSince\":$since"))
        assertTrue(finished, finished.contains("\"workingSince\":$began"))
    }

    /**
     * The turn ends after the phone's restore was put together and before it went: what ended it reached the phone
     * ahead of the restore and was wiped by it, and the restore says the turn runs. Nothing more was coming to put
     * that right - the phone stood "running" for good. It is handed the conversation once more, at rest.
     */
    fun testATurnEndedWhileItsRestoreWasHandedOverIsNotLeftRunning() {
        val hub = hub()
        status(hub, "ending-turn", SessionSnapshot.STATUS_RUNNING)
        repeat(10) { hub.broadcast("ending-turn", said("ending-turn")) }

        val restores = restoresWhen("ending-turn", maxEntries = 3) { status(hub, "ending-turn", SessionSnapshot.STATUS_IDLE) }

        assertEquals(restores.toString(), 2, restores.size)
        assertTrue(restores.first().toString(), restores.first().last().contains("\"runningSeq\""))
        assertFalse(restores.last().toString(), restores.last().last().contains("\"runningSeq\""))
        assertTrue(restores.last().toString(), restores.last().last().contains("\"upTo\":${hub.lastSeq("ending-turn")}"))
    }

    /** The same with a turn short enough to be handed over whole: its opening is in the restore, its end was not. */
    fun testAShortTurnEndedWhileItsRestoreWasHandedOverIsNotLeftRunning() {
        val hub = hub()
        status(hub, "short-turn", SessionSnapshot.STATUS_RUNNING)
        hub.broadcast("short-turn", said("short-turn"))

        val restores = restoresWhen("short-turn") { status(hub, "short-turn", SessionSnapshot.STATUS_IDLE) }

        assertEquals(restores.toString(), 2, restores.size)
        assertFalse(restores.first().toString(), restores.first().first().contains("\"truncated\":true"))
        assertFalse(restores.first().toString(), restores.first().any { it.contains("\"state\":\"idle\"") })
        assertTrue(restores.last().toString(), restores.last().first().contains("\"from\":0"))
        assertTrue(restores.last().toString(), restores.last().any { it.contains("\"state\":\"idle\"") })
    }

    /** And the other way round: a turn that began in that moment was wiped, and the phone showed work at rest. */
    fun testATurnBegunWhileTheRestoreWasHandedOverIsShown() {
        val hub = hub()
        hub.broadcast("beginning-turn", said("beginning-turn"))

        val restores = restoresWhen("beginning-turn") { status(hub, "beginning-turn", SessionSnapshot.STATUS_RUNNING) }

        assertEquals(restores.toString(), 2, restores.size)
        assertFalse(restores.first().toString(), restores.first().any { it.contains("\"state\":\"running\"") })
        assertTrue(restores.last().toString(), restores.last().any { it.contains("\"state\":\"running\"") })
    }

    /**
     * One turn ended and the next began in that moment, as with a message waiting in the queue: running still, but not
     * the same turn.
     */
    fun testATurnReplacedByTheNextWhileItsRestoreWasHandedOverIsNotShownInItsPlace() {
        val hub = hub()
        status(hub, "next-turn", SessionSnapshot.STATUS_RUNNING)
        repeat(10) { hub.broadcast("next-turn", said("next-turn")) }

        val restores = restoresWhen("next-turn", maxEntries = 1) {
            status(hub, "next-turn", SessionSnapshot.STATUS_IDLE)
            status(hub, "next-turn", SessionSnapshot.STATUS_RUNNING)
        }

        assertEquals(restores.toString(), 2, restores.size)
        assertTrue(restores.last().toString(), restores.last().last().contains("\"runningSeq\":${hub.lastSeq("next-turn")}"))
    }

    /**
     * A restore that goes on from what the phone holds does not replace the screen: a turn's end that came ahead of it
     * stays there, and there is nothing to hand over again.
     */
    fun testARestoreThatContinuesAFeedIsNotHandedOverAgain() {
        val hub = hub()
        status(hub, "continued-turn", SessionSnapshot.STATUS_RUNNING)
        val held = hub.lastSeq("continued-turn")
        hub.broadcast("continued-turn", said("continued-turn"))

        val restores = restoresWhen("continued-turn", since = held) {
            status(hub, "continued-turn", SessionSnapshot.STATUS_IDLE)
        }

        assertEquals(SessionSnapshot.STATUS_IDLE, hub.snapshotOf("continued-turn").status)
        assertEquals(restores.toString(), 1, restores.size)
        assertTrue(restores.first().toString(), restores.first().first().contains("\"from\":$held"))
        assertFalse(restores.first().toString(), restores.first().first().contains("\"truncated\":true"))
    }

    /** One that goes on but is cut short does replace the screen (see restoreStarted in mobile/feed.ts). */
    fun testACutRestoreThatContinuesAFeedIsHandedOverAgain() {
        val hub = hub()
        status(hub, "cut-turn", SessionSnapshot.STATUS_RUNNING)
        val held = hub.lastSeq("cut-turn")
        repeat(10) { hub.broadcast("cut-turn", said("cut-turn")) }

        val restores = restoresWhen("cut-turn", maxEntries = 3, since = held) {
            status(hub, "cut-turn", SessionSnapshot.STATUS_IDLE)
        }

        assertEquals(restores.toString(), 2, restores.size)
        assertTrue(restores.first().toString(), restores.first().first().contains("\"truncated\":true"))
    }

    /**
     * Turns that change on every hand-over: each one costs a phone the end of the conversation again, and the thread
     * handing it over reads everything the phones say. Tried again twice, and then left to what comes live.
     */
    fun testTurnsThatKeepChangingAreNotHandedOverForGood() {
        val hub = hub()
        hub.broadcast("restless-turn", said("restless-turn"))
        var changes = 0

        val restores = restoresWhen("restless-turn", everyTime = true) {
            // An end to it all the same, or a failure here would never come back.
            if (changes < 20) {
                status(hub, "restless-turn", if (changes++ % 2 == 0) SessionSnapshot.STATUS_RUNNING else SessionSnapshot.STATUS_IDLE)
            }
        }

        assertEquals(3, restores.size)
    }

    /** A client that takes the whole project names no conversation, and is handed none of them twice. */
    fun testAClientOfTheWholeProjectIsHandedItOnce() {
        val hub = hub()
        status(hub, "whole-project", SessionSnapshot.STATUS_RUNNING)

        val restores = restoresWhen("whole-project", catchUp = ClaudeSessionHub.CatchUp.EVERYTHING) {
            status(hub, "whole-project", SessionSnapshot.STATUS_IDLE)
        }

        assertEquals(restores.toString(), 1, restores.size)
    }

    /**
     * What a phone joining [sessionId] is handed, restore by restore, when [meanwhile] happens after the first was put
     * together and before it went - or after each of them, [everyTime].
     */
    private fun restoresWhen(
        sessionId: String,
        maxEntries: Int = 50,
        since: Long = 0,
        catchUp: ClaudeSessionHub.CatchUp = ClaudeSessionHub.CatchUp(sessions = setOf(sessionId), maxEntries = maxEntries),
        everyTime: Boolean = false,
        meanwhile: () -> Unit,
    ): List<List<String>> {
        val restores = CopyOnWriteArrayList<List<String>>()
        val phone = object : SessionClient {
            override val id = "phone-$sessionId"

            override fun deliver(messages: List<String>) {
                val of = { type: String ->
                    messages.indexOfFirst { it.contains("\"type\":\"$type\"") && it.contains("\"sessionId\":\"$sessionId\"") }
                }
                if (of("restoreStarted") < 0) return

                val first = restores.isEmpty()
                restores += messages.subList(of("restoreStarted"), of("restoreFinished") + 1)
                if (first || everyTime) meanwhile()
            }
        }
        hub().register(phone)
        try {
            hub().attach(phone.id, since = mapOf(sessionId to since), catchUp = catchUp)
        } finally {
            hub().detach(phone.id)
        }
        return restores
    }

    /** A turn that has ended, a tail that holds everything, and the panel are told nothing of the kind. */
    fun testOnlyAPhoneCutShortOfARunningTurnIsToldOfIt() {
        val hub = hub()
        status(hub, "ended-turn", SessionSnapshot.STATUS_RUNNING)
        repeat(5) { hub.broadcast("ended-turn", said("ended-turn")) }
        status(hub, "ended-turn", SessionSnapshot.STATUS_IDLE)
        assertFalse(joinMidTurn("ended-turn", Recorder("phone-ended")).contains("runningSeq"))

        status(hub, "whole-turn", SessionSnapshot.STATUS_RUNNING)
        hub.broadcast("whole-turn", said("whole-turn"))
        assertFalse(joinMidTurn("whole-turn", Recorder("phone-whole"), maxEntries = 50).contains("runningSeq"))

        status(hub, "desk-turn", SessionSnapshot.STATUS_RUNNING)
        repeat(5) { hub.broadcast("desk-turn", said("desk-turn")) }
        assertFalse(joinMidTurn("desk-turn", Recorder("desk", isLocal = true)).contains("runningSeq"))
    }

    /** `/clear` ends the turn with the conversation: the journal starts over with its mark, and nothing runs. */
    fun testACleanSlateLeavesNoTurnToTellAPhoneOf() {
        val hub = hub()
        status(hub, "cleared-turn", SessionSnapshot.STATUS_RUNNING)
        hub.onAgentLine("cleared-turn", """{"type":"conversation_reset"}""")
        repeat(5) { hub.broadcast("cleared-turn", said("cleared-turn")) }

        assertEquals(SessionSnapshot.STATUS_IDLE, hub.snapshotOf("cleared-turn").status)
        assertEquals(0L, hub.snapshotOf("cleared-turn").runningSeq)
        assertFalse(joinMidTurn("cleared-turn", Recorder("phone-cleared")).contains("runningSeq"))
    }

    /** The number to come back with is the journal's last, not the last one handed over. */
    fun testAPhoneIsCaughtUpToTheJournalsEndEvenWhenTrimmed() {
        val hub = hub()
        repeat(10) { status(hub, "trimmed", SessionSnapshot.STATUS_RUNNING) }

        val phone = Recorder("phone-tail")
        hub.register(phone)
        hub.attach(phone.id, catchUp = ClaudeSessionHub.CatchUp(sessions = setOf("trimmed"), maxEntries = 2))

        val finished = phone.received.single { it.contains("\"type\":\"restoreFinished\"") }
        assertTrue(finished, finished.contains("\"upTo\":${hub.lastSeq("trimmed")}"))
    }

    /**
     * A tab running a workflow, opened on a phone.
     *
     * The fleet re-sends its whole report on every change and bare progress between reports, and an
     * afternoon of that used to be the whole of a phone's tail: copies of one report, a mark saying the
     * beginning was not shown, and nothing of the conversation under it - not even a message to anchor a
     * request for the rest on. The phone is handed the conversation and the fleet's last report instead.
     */
    fun testAPhoneOpeningARunningWorkflowIsHandedTheConversation() {
        val hub = hub()
        hub.onAgentLine("fleet", """{"type":"assistant","message":{"content":[{"type":"text","text":"launching"}]},"parent_tool_use_id":null,"uuid":"u-said"}""")
        val agents = (1..60).joinToString(",") { """{"type":"workflow_agent","index":$it,"label":"agent $it","promptPreview":"${"p".repeat(400)}","resultPreview":"${"r".repeat(400)}"}""" }
        repeat(200) { round ->
            hub.onAgentLine("fleet", """{"type":"system","subtype":"task_progress","task_id":"wf","description":"round $round","workflow_progress":[$agents]}""")
            repeat(5) { hub.onAgentLine("fleet", """{"type":"system","subtype":"task_progress","task_id":"wf","last_tool_name":"agent $it"}""") }
        }

        val phone = Recorder("phone-fleet")
        hub.register(phone)
        hub.attach(phone.id, catchUp = ClaudeSessionHub.CatchUp.tailOf("fleet"))

        val fleet = phone.received.filter { it.contains("\"sessionId\":\"fleet\"") }
        assertTrue(fleet.any { it.contains("\"uuid\":\"u-said\"") })
        assertEquals(1, fleet.count { it.contains("workflow_progress") })
        assertTrue(fleet.single { it.contains("workflow_progress") }.contains("round 199"))
        assertFalse(fleet.any { it.contains("\"truncated\":true") })
    }

    /** Nothing left out means nothing to warn about - the mark in the feed has to stay honest. */
    fun testAShortConversationIsNotMarkedTruncated() {
        val hub = hub()
        status(hub, "short", SessionSnapshot.STATUS_RUNNING)

        val phone = Recorder("phone-short")
        hub.register(phone)
        hub.attach(phone.id, catchUp = ClaudeSessionHub.CatchUp(sessions = setOf("short"), maxEntries = 50))

        assertFalse(phone.received.any { it.contains("\"truncated\":true") })
    }

    /**
     * How fast someone may ask for things is a question about one phone.
     *
     * Every phone paired with this IDE arrives through a single client of this hub, so counting their
     * requests together meant one of them using up its allowance stopped the others - and the way a
     * refused "open a conversation" showed itself was a conversation that opened empty.
     */
    fun testOnePhoneUsingUpItsAllowanceDoesNotStopAnother() {
        val hub = hub()
        val relay = Recorder("relay-fanout")
        hub.register(relay)

        val allowance = RemoteLimits.PER_MINUTE.getValue("newSession")
        repeat(allowance + 1) { index ->
            hub.commands.handle(relay.id, newSession("first-$index"), asker = "phone-one")
        }
        hub.commands.handle(relay.id, newSession("second-phone"), asker = "phone-two")

        // The one over the allowance is refused, as it should be...
        assertFalse(hub.tabs.contains("first-$allowance"))
        // ...and the other phone is untouched by it.
        assertTrue(hub.tabs.contains("second-phone"))
    }

    fun testOnlyAnActualCloseAsksOtherWindowsToReleaseTheFeed() {
        val hub = hub()
        val other = Recorder("watching-close")
        val closed = """{"type":"sessionClosed","tabId":"temporary"}"""
        hub.register(other)
        try {
            hub.openSession("temporary", parentId = null, title = "", quote = "")
            hub.attach(other.id)
            assertFalse(other.received.contains(closed))

            other.received.clear()
            hub.closeSession("temporary", byPerson = true)
            assertEquals(1, other.received.count { it == closed })
            assertTrue(other.received.indexOf(closed) < other.received.indexOfFirst { it.contains("\"type\":\"sessions\"") })

            other.received.clear()
            hub.openSession("temporary", parentId = null, title = "", quote = "")
            hub.attach(other.id)
            assertFalse(other.received.contains(closed))
        } finally {
            hub.detach(other.id)
            if (hub.tabs.contains("temporary")) hub.closeSession("temporary")
        }
    }

    /**
     * A tab closed and opened again comes back under its own identifier, with a journal of its own. A phone that
     * was away across both returns with a number from the old journal - and is handed the new one afresh, not
     * "nothing after your number" from a journal that counts from one again. So too while the journal of the tab
     * that came back is still empty: kept, the phone's screen would go on showing the tab that was closed.
     */
    fun testAPhoneAwayWhileATabWasClosedAndOpenedAgainIsHandedItAfresh() {
        val hub = hub()
        hub.openSession("again", parentId = null, title = "", quote = "")
        repeat(4) { status(hub, "again", SessionSnapshot.STATUS_RUNNING) }
        val away = hub.lastSeq("again")
        hub.saveDraft(
            "again",
            buildJsonObject {
                put("tokens", kotlinx.serialization.json.buildJsonArray { add(buildJsonObject { put("kind", "text"); put("value", "words") }) })
            },
        )

        hub.closeSession("again", byPerson = true)
        assertEquals("again", (hub.reopenTab(emptySet()) as ClaudeSessionHub.Reopened.Chat).sessionId)

        fun restoreFor(name: String): List<String> {
            val phone = Recorder(name)
            hub.register(phone)
            hub.attach(phone.id, since = mapOf("again" to away))
            return phone.received.filter { it.contains("\"sessionId\":\"again\"") }
        }

        assertTrue(restoreFor("away-early").first { it.contains("\"type\":\"restoreStarted\"") }.contains("\"from\":0"))

        status(hub, "again", SessionSnapshot.STATUS_IDLE)
        assertTrue(hub.lastSeq("again") > away)
        val later = restoreFor("away-later")
        assertTrue(later.first { it.contains("\"type\":\"restoreStarted\"") }.contains("\"from\":0"))
        assertTrue(later.any { it.contains("\"type\":\"status\"") && it.contains("\"state\":\"idle\"") })
    }

    /**
     * A phone away while its tab was closed comes back asking for that tab by name. Answered with nothing, it
     * kept the old feed, and a question still open on it was answered into a new conversation of the same name.
     * It is handed an empty restore instead - and asking leaves no journal behind: a reopening that follows
     * still carries on the closed tab's numbering.
     */
    fun testAPhoneAskingForAClosedTabIsHandedAnEmptyFeed() {
        val hub = hub()
        hub.openSession("closed", parentId = null, title = "", quote = "")
        repeat(4) { status(hub, "closed", SessionSnapshot.STATUS_RUNNING) }
        val away = hub.lastSeq("closed")
        // Something to keep, or the closed tab is not remembered for opening again (see keepClosed).
        hub.saveDraft(
            "closed",
            buildJsonObject {
                put("tokens", kotlinx.serialization.json.buildJsonArray { add(buildJsonObject { put("kind", "text"); put("value", "words") }) })
            },
        )
        hub.closeSession("closed", byPerson = true)

        val phone = Recorder("away-while-closed")
        hub.register(phone)
        hub.attach(phone.id, since = mapOf("closed" to away), catchUp = ClaudeSessionHub.CatchUp.tailOf("closed"))

        val restore = phone.received.filter { it.contains("\"sessionId\":\"closed\"") }
        assertEquals(2, restore.size)
        assertTrue(restore[0].contains("\"type\":\"restoreStarted\"") && restore[0].contains("\"from\":0"))
        assertTrue(restore[1].contains("\"type\":\"restoreFinished\"") && restore[1].contains("\"upTo\":0"))
        // Nobody opened a tab for it by asking, nor a journal: one would be handed to every client that joins.
        assertFalse(hub.tabs.contains("closed"))
        val desk = Recorder("desk-after-the-ask")
        hub.register(desk)
        hub.attach(desk.id)
        assertFalse(desk.received.any { it.contains("\"sessionId\":\"closed\"") })

        assertEquals("closed", (hub.reopenTab(emptySet()) as ClaudeSessionHub.Reopened.Chat).sessionId)
        status(hub, "closed", SessionSnapshot.STATUS_IDLE)
        assertTrue(hub.lastSeq("closed") > away)
    }

    /**
     * The tab came back while the empty restore was on its way - opened again at the desk - and said something in
     * that moment. What it said reached the phone ahead of the empty feed and was wiped by it; the phone is handed
     * the tab once more, whole, behind the empty feed.
     */
    fun testATabBackWhileItsEmptyFeedWasHandedOverIsHandedOverAgain() {
        val hub = hub()
        hub.openSession("back-meanwhile", parentId = null, title = "", quote = "")
        repeat(3) { status(hub, "back-meanwhile", SessionSnapshot.STATUS_RUNNING) }
        val away = hub.lastSeq("back-meanwhile")
        hub.saveDraft(
            "back-meanwhile",
            buildJsonObject {
                put("tokens", kotlinx.serialization.json.buildJsonArray { add(buildJsonObject { put("kind", "text"); put("value", "words") }) })
            },
        )
        hub.closeSession("back-meanwhile", byPerson = true)

        // Opens the tab again as its empty feed is on the way, and has it say something - which reaches the phone
        // ahead of the empty feed, as it would have while the batch was put together.
        val phone = object : SessionClient {
            override val id = "phone-back-meanwhile"
            val received = CopyOnWriteArrayList<String>()
            override fun deliver(messages: List<String>) {
                val emptied = messages.any {
                    it.contains("\"type\":\"restoreFinished\"") && it.contains("\"sessionId\":\"back-meanwhile\"") &&
                        it.contains("\"upTo\":0")
                }
                if (emptied && !hub.tabs.contains("back-meanwhile")) {
                    hub.reopenTab(emptySet())
                    status(hub, "back-meanwhile", SessionSnapshot.STATUS_IDLE)
                }
                received += messages
            }
        }
        hub.register(phone)
        try {
            hub.attach(phone.id, since = mapOf("back-meanwhile" to away), catchUp = ClaudeSessionHub.CatchUp.tailOf("back-meanwhile"))
        } finally {
            hub.detach(phone.id)
        }

        val mine = phone.received.filter { it.contains("\"sessionId\":\"back-meanwhile\"") }
        val started = mine.indices.filter { mine[it].contains("\"type\":\"restoreStarted\"") }
        val finished = mine.indices.filter { mine[it].contains("\"type\":\"restoreFinished\"") }
        assertEquals(2, started.size)
        assertEquals(2, finished.size)
        assertTrue(mine[finished[0]].contains("\"upTo\":0"))
        // What the tab said before the empty feed came is inside the second restore, behind it.
        val handedAgain = mine.subList(started[1], finished[1])
        assertTrue(handedAgain.any { it.contains("\"type\":\"status\"") && it.contains("\"state\":\"idle\"") })
    }

    /**
     * The same phone, writing into that closed tab before the empty feed reached it - or after, into the empty chat.
     * The message used to open a new tab under the old name: a conversation with nothing of the closed one in it.
     * Now it is not taken and not confirmed, so the phone shows it as not delivered and keeps the words.
     */
    fun testAPhoneWritingIntoAClosedTabOpensNothing() {
        val hub = hub()
        hub.openSession("closed-write", parentId = null, title = "", quote = "")
        status(hub, "closed-write", SessionSnapshot.STATUS_IDLE)
        hub.closeSession("closed-write", byPerson = true)

        val relay = Recorder("relay-closed-write")
        hub.register(relay)
        for (type in listOf("prompt", "queuePrompt")) {
            hub.commands.handle(
                relay.id,
                buildJsonObject {
                    put("type", type)
                    put("sessionId", "closed-write")
                    put("text", "the answer, from a stale feed")
                    put("id", "sent-$type")
                },
                asker = "phone-closed-write",
            )
        }

        assertFalse(hub.tabs.contains("closed-write"))
        assertFalse(relay.received.any { it.contains("\"type\":\"promptReceived\"") })
        // Nor put in a queue beside the tab that is gone, to be said into whatever comes under its name.
        assertFalse(relay.received.any { it.contains("\"type\":\"queue\"") && it.contains("\"sessionId\":\"closed-write\"") })
    }

    /**
     * Which missing tabs a phone's message may still open: only a conversation the phone started itself, whose
     * opening request was lost on the way (see ClaudeSessionHub.deliverPrompt) - and not once that tab was closed.
     * "main" and the IDE's own tabs were never the phone's to open.
     */
    fun testOnlyAPhonesOwnNewTabMayBeOpenedByItsMessage() {
        val hub = hub()

        assertTrue(hub.phoneMayWrite("phone-lost-opening"))
        assertFalse(hub.phoneMayWrite("main-never-here"))
        assertFalse(hub.phoneMayWrite("session-1"))

        hub.openSession("phone-closed-since", parentId = null, title = "", quote = "")
        assertTrue(hub.phoneMayWrite("phone-closed-since"))
        status(hub, "phone-closed-since", SessionSnapshot.STATUS_IDLE)
        hub.closeSession("phone-closed-since", byPerson = true)
        assertFalse(hub.phoneMayWrite("phone-closed-since"))
        // Asking for its journal while it is gone (the inventory does) takes the closed journal's mark - not this.
        hub.lastSeq("phone-closed-since")
        assertFalse(hub.phoneMayWrite("phone-closed-since"))

        // Closed before anything was said in it: no journal, so no journal's mark - and still known as closed.
        hub.openSession("phone-closed-silent", parentId = null, title = "", quote = "")
        hub.closeSession("phone-closed-silent", byPerson = true)
        assertFalse(hub.phoneMayWrite("phone-closed-silent"))

        // Opened again it is written into as any open tab, and closed once more it is closed again.
        hub.openSession("phone-back", parentId = null, title = "", quote = "")
        hub.saveDraft(
            "phone-back",
            buildJsonObject {
                put("tokens", kotlinx.serialization.json.buildJsonArray { add(buildJsonObject { put("kind", "text"); put("value", "words") }) })
            },
        )
        hub.closeSession("phone-back", byPerson = true)
        assertEquals("phone-back", (hub.reopenTab(emptySet()) as ClaudeSessionHub.Reopened.Chat).sessionId)
        assertTrue(hub.phoneMayWrite("phone-back"))
        hub.closeSession("phone-back", byPerson = true)
        assertFalse(hub.phoneMayWrite("phone-back"))
    }

    /**
     * The hub answers the same on its own, for the tab closed after SessionCommands looked: the message is not said,
     * and the caller is told so - SessionCommands then does not confirm what was dropped.
     */
    fun testAMessageForATabClosedOnTheWayIsNotSaid() {
        val hub = hub()
        hub.openSession("closed-on-the-way", parentId = null, title = "", quote = "")
        hub.closeSession("closed-on-the-way", byPerson = true)

        assertFalse(hub.prompt("closed-on-the-way", "late words", remote = true))
        assertFalse(hub.queuePrompt("closed-on-the-way", "queued-late", "late words", remote = true))
        assertFalse(hub.prompt("closed-on-the-way", "Which fruit?\nApple", intoOpenTab = true))
        assertFalse(hub.tabs.contains("closed-on-the-way"))
    }

    /**
     * An answer to a leftover card that had to wait in the queue (a command while the turn runs) keeps its rule when
     * it fires: the tab closed after it was taken out of the queue and before it was said is not opened for it.
     */
    fun testAQueuedAnswerToACardDoesNotOpenATabClosedBeforeItFires() {
        val hub = hub()
        hub.openSession("closed-while-queued", parentId = null, title = "", quote = "")
        status(hub, "closed-while-queued", SessionSnapshot.STATUS_RUNNING)
        assertTrue(hub.prompt("closed-while-queued", "/compact", intoOpenTab = true))

        // Closes the tab the moment the queue is sent out emptied - after the entry was taken, before it is said.
        val closer = object : SessionClient {
            override val id = "closer"
            override fun deliver(messages: List<String>) {
                val emptied = messages.any {
                    it.contains("\"type\":\"queue\"") && it.contains("\"sessionId\":\"closed-while-queued\"") &&
                        !it.contains("/compact")
                }
                if (emptied && hub.tabs.contains("closed-while-queued")) {
                    hub.closeSession("closed-while-queued")
                }
            }
        }
        hub.register(closer)
        try {
            status(hub, "closed-while-queued", SessionSnapshot.STATUS_IDLE)
        } finally {
            hub.detach(closer.id)
        }

        assertFalse(hub.tabs.contains("closed-while-queued"))
    }

    /**
     * The same answer said at once, into a tab whose queue came back held (see SessionQueue.hold): letting that queue
     * go tells every client, and a client closing the tab right then must not have a tab opened back for the answer.
     */
    fun testAnAnswerToACardDoesNotOpenATabClosedWhileItsQueueIsLetGo() {
        val hub = hub()
        hub.openSession("closed-on-release", parentId = null, title = "", quote = "")
        status(hub, "closed-on-release", SessionSnapshot.STATUS_RUNNING)
        assertTrue(hub.queuePrompt("closed-on-release", "queued-before-close", "and then the invoices"))
        hub.closeSession("closed-on-release", byPerson = true)
        assertEquals("closed-on-release", (hub.reopenTab(emptySet()) as ClaudeSessionHub.Reopened.Chat).sessionId)

        val closer = object : SessionClient {
            override val id = "closer-on-release"
            override fun deliver(messages: List<String>) {
                val letGo = messages.any {
                    it.contains("\"type\":\"queue\"") && it.contains("\"sessionId\":\"closed-on-release\"") &&
                        !it.contains("\"held\":true")
                }
                if (letGo && hub.tabs.contains("closed-on-release")) {
                    hub.closeSession("closed-on-release")
                }
            }
        }
        hub.register(closer)
        try {
            assertFalse(hub.prompt("closed-on-release", "Which fruit?\nApple", intoOpenTab = true))
        } finally {
            hub.detach(closer.id)
        }
        assertFalse(hub.tabs.contains("closed-on-release"))
    }

    /**
     * The phone's side of a message the hub did not say: the tab passed SessionCommands' look and closed before the
     * message went in. Nothing is confirmed, so the phone keeps the words. And the identifier is not left marked as
     * said: a copy sent later is weighed afresh - refused while the tab is gone, taken once it is back - rather than
     * dropped as a duplicate. Here the close itself forgets the tab's identifiers (see closeSession); SessionCommands
     * forgets this one too, for the close that ends before the message is marked.
     */
    fun testAPhoneMessageNotSaidIsNotConfirmedAndItsIdIsNotKept() {
        val hub = hub()
        hub.openSession("phone-gone-on-the-way", parentId = null, title = "", quote = "")
        status(hub, "phone-gone-on-the-way", SessionSnapshot.STATUS_RUNNING)
        assertTrue(hub.queuePrompt("phone-gone-on-the-way", "queued-before-close", "and then the invoices"))
        hub.closeSession("phone-gone-on-the-way", byPerson = true)
        assertEquals("phone-gone-on-the-way", (hub.reopenTab(emptySet()) as ClaudeSessionHub.Reopened.Chat).sessionId)

        // Writes as a phone, and closes the tab when the held queue it reopened with is let go by the message.
        val relay = object : SessionClient {
            override val id = "relay-gone-on-the-way"
            val received = CopyOnWriteArrayList<String>()
            override fun deliver(messages: List<String>) {
                received += messages
                val letGo = messages.any {
                    it.contains("\"type\":\"queue\"") && it.contains("\"sessionId\":\"phone-gone-on-the-way\"") &&
                        !it.contains("\"held\":true")
                }
                if (letGo && hub.tabs.contains("phone-gone-on-the-way")) {
                    hub.closeSession("phone-gone-on-the-way")
                }
            }
        }
        hub.register(relay)
        try {
            hub.commands.handle(
                relay.id,
                buildJsonObject {
                    put("type", "prompt")
                    put("sessionId", "phone-gone-on-the-way")
                    put("text", "words from the sofa")
                    put("id", "sent-once")
                },
                asker = "phone-gone-on-the-way",
            )
        } finally {
            hub.detach(relay.id)
        }

        assertFalse(hub.tabs.contains("phone-gone-on-the-way"))
        assertFalse(relay.received.any { it.contains("\"type\":\"promptReceived\"") })
        // Not marked as arrived: the next copy is a first arrival.
        assertTrue(hub.arrived.first("phone-gone-on-the-way", "sent-once"))
    }

    fun testAPhoneQueueEntryTakenJustBeforeCloseComesBackHeld() = closeDuringHandoff(reopenNow = false)

    fun testAnImmediateReopenKeepsTheEntryHeldUntilTheNextTurn() = closeDuringHandoff(reopenNow = true)

    private fun closeDuringHandoff(reopenNow: Boolean) {
        val hub = hub()
        val tab = "closing-after-take-$reopenNow"
        hub.openSession(tab, parentId = null, title = "", quote = "")
        status(hub, tab, SessionSnapshot.STATUS_RUNNING)
        val phone = Recorder("sender-on-take")
        hub.register(phone)
        val closer = object : SessionClient {
            override val id = "close-on-take"
            override fun deliver(messages: List<String>) {
                if (messages.any { "\"sessionId\":\"$tab\"" in it && "\"type\":\"queue\"" in it && "\"items\":[]" in it }) {
                    hub.closeSession(tab, byPerson = true)
                    if (reopenNow) hub.reopenTab(emptySet())
                }
            }
        }
        try {
            hub.commands.handle(phone.id, buildJsonObject {
                put("type", "queuePrompt")
                put("sessionId", tab)
                put("id", "first-in-flight")
                put("text", "a queued message")
            })
            assertTrue(phone.received.any { "promptReceived" in it })
            hub.register(closer)
            phone.received.clear()
            status(hub, tab, SessionSnapshot.STATUS_IDLE)
            assertEquals(reopenNow, hub.tabs.contains(tab))
            assertFalse(phone.received.any { "promptEcho" in it })
            if (!reopenNow) hub.reopenTab(emptySet())
            val queues = phone.received.filter { "first-in-flight" in it && "\"type\":\"queue\"" in it }
            assertEquals(1, queues.size)
            assertTrue("\"held\":true" in queues.single())
        } finally {
            hub.detach(closer.id)
            hub.detach(phone.id)
            if (hub.tabs.contains(tab)) hub.closeSession(tab)
        }
    }

    fun testOnlyTheSenderHearsThatAClosedTabCouldNotTakeAnAnswer() {
        val hub = hub()
        val replies = CopyOnWriteArrayList<Pair<String, String>>()
        val relay = object : SessionClient {
            override val id = "relay-for-answers"
            override fun deliver(messages: List<String>) = answerOne("everyone", messages)
            override fun answerOne(asker: String, messages: List<String>) {
                messages.forEach { replies += asker to it }
            }
        }
        hub.register(relay)
        try {
            val answers = mapOf("askAnswer" to "Which fruit?\n\"Orange\"", "planDecision" to "Smaller steps")
            for ((type, text) in answers) {
                hub.commands.handle(relay.id, buildJsonObject {
                    put("type", type)
                    put("sessionId", "closed-before-answer")
                    put("id", "card-$type")
                    put(if (type == "askAnswer") "text" else "message", text)
                }, asker = "phone-$type")
            }
            assertEquals(answers.map { (type, text) ->
                "phone-$type" to buildJsonObject {
                    put("type", "answerTabClosed")
                    put("text", text)
                }.toString()
            }, replies)
            assertTrue(hub.journalTail("closed-before-answer", 10, 10_000L).isEmpty())
            assertFalse(hub.tabs.contains("closed-before-answer"))
        } finally {
            hub.detach(relay.id)
        }
    }

    /**
     * A conversation that has been wiped or replaced must not come back from the journal: the feed it
     * left describes something that no longer exists.
     */
    fun testAResetFeedIsNotHandedOut() {
        val hub = hub()
        status(hub, "wiped", SessionSnapshot.STATUS_RUNNING)
        hub.resetJournal("wiped")

        val joining = Recorder("after-reset")
        hub.register(joining)
        hub.attach(joining.id)

        assertFalse(
            joining.received.any { it.contains("\"sessionId\":\"wiped\"") && it.contains("\"type\":\"status\"") },
        )
    }
}
