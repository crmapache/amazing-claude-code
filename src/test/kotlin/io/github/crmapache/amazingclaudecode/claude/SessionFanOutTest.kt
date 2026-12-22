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

    private class Recorder(override val id: String) : SessionClient {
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
