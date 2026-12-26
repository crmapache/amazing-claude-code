package io.github.crmapache.amazingclaudecode.claude

import com.intellij.testFramework.fixtures.BasePlatformTestCase
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * A question the agent stops a turn for is remembered until someone answers it - and a great many are
 * never answered: the tab is closed over them, the conversation is wiped, the process dies. Remembered
 * anyway, they pile up for as long as the project is open.
 *
 * There is no process at all here, so nothing is answerable - which is exactly the state a closed tab
 * leaves behind. It is also enough for the second thing tested here: whether one question can be
 * answered twice, which is what two clients pressing the same button comes down to.
 */
class SessionPermissionsTest : BasePlatformTestCase() {

    private fun hub() = ClaudeSessionHub.getInstance(project)

    private fun request(
        id: String,
        tool: String = "Bash",
        input: JsonObject = buildJsonObject { put("command", "ls") },
        agentId: String? = null,
    ) = PermissionChannel.ToolPermission(
        requestId = id,
        toolName = tool,
        toolUseId = id,
        input = input,
        requiresUserInteraction = true,
        agentId = agentId,
    )

    private val question = buildJsonObject {
        put("questions", JsonArray(listOf(buildJsonObject { put("question", "Which fruit?") })))
    }

    fun testQuestionsNobodyCanAnswerAreNotKept() {
        val permissions = hub().permissions

        repeat(50) { permissions.ask("kept", request("perm-$it")) }

        // Each new question throws out what died before it, so what is kept is what is genuinely alive
        // plus the one that has only just arrived.
        assertTrue("kept ${permissions.keptCount()}", permissions.keptCount() <= 1)
    }

    // Plans are kept apart from ordinary permissions - the card with the buttons is the plan's own - so
    // they need the cleanup just as much.
    fun testAbandonedPlansAreNotKeptEither() {
        val permissions = hub().permissions

        repeat(50) {
            permissions.ask(
                "plans",
                request("plan-$it", tool = "ExitPlanMode", input = buildJsonObject { put("plan", "- a step") }),
            )
        }

        assertTrue("kept ${permissions.keptCount()}", permissions.keptCount() <= 1)
    }

    /**
     * Two devices show one question and both are pressed. The first press unblocks the turn; the second
     * must change nothing at all - not answer the agent again, and not put a second "answered" into the
     * feed everyone is reading.
     *
     * Counted by the journal rather than by a spy: the journal is what a client is rebuilt from, so a
     * duplicate that leaves no entry there leaves no trace anywhere.
     */
    fun testOneQuestionIsAnsweredOnce() {
        val hub = hub()
        hub.permissions.ask("twice", request("perm-twice"))

        hub.permissions.decide("perm-twice", "once")
        val afterFirst = hub.lastSeq("twice")

        hub.permissions.decide("perm-twice", "deny")

        assertEquals(afterFirst, hub.lastSeq("twice"))
    }

    /**
     * The card is gone from everyone's screen, not only from the one it was pressed on. With a single
     * client this message would be pointless - that client had already drawn the decision on the click.
     */
    fun testAnsweringTellsEveryoneTheCardIsGone() {
        val hub = hub()
        hub.permissions.ask("shared", request("perm-shared"))
        val afterAsk = hub.lastSeq("shared")

        hub.permissions.decide("perm-shared", "once")

        assertTrue(hub.lastSeq("shared") > afterAsk)
        assertFalse(hub.snapshotOf("shared").awaitsYou)
    }

    /**
     * The agent takes its question back - Stop pressed over a card waiting for a decision cancels the
     * question along with the turn.
     *
     * Before this was handled the card stayed on screen with live buttons, the conversation went on
     * saying "waiting for you" in every list, and a press wrote "allowed" into the feed while the agent
     * threw the answer away. So a withdrawal has to close the card exactly as a decision does - the
     * difference being that nobody decided anything.
     */
    fun testAWithdrawnQuestionStopsWaiting() {
        val hub = hub()
        hub.permissions.ask("withdrawn", request("perm-withdrawn"))
        val afterAsk = hub.lastSeq("withdrawn")

        hub.permissions.withdraw("withdrawn", "perm-withdrawn")

        assertTrue(hub.lastSeq("withdrawn") > afterAsk)
        assertFalse(hub.snapshotOf("withdrawn").awaitsYou)
    }

    /** And pressing it afterwards - on this device or the other one - changes nothing. */
    fun testPressingAWithdrawnCardChangesNothing() {
        val hub = hub()
        hub.permissions.ask("pressed", request("perm-pressed"))
        hub.permissions.withdraw("pressed", "perm-pressed")
        val afterWithdrawal = hub.lastSeq("pressed")

        hub.permissions.decide("perm-pressed", "once")

        assertEquals(afterWithdrawal, hub.lastSeq("pressed"))
    }

    /**
     * A plan is held apart from ordinary permissions - the card with the buttons is the plan's own - and
     * a withdrawal names the request rather than the card, so the plan has to be found by the number of
     * the question standing under it.
     */
    fun testAWithdrawnPlanIsNoLongerWaitedOn() {
        val hub = hub()
        hub.permissions.ask(
            "withdrawnPlan",
            request("plan-withdrawn", tool = "ExitPlanMode", input = buildJsonObject { put("plan", "- a step") }),
        )
        assertTrue(hub.snapshotOf("withdrawnPlan").awaitsYou)

        hub.permissions.withdraw("withdrawnPlan", "plan-withdrawn")

        assertFalse(hub.snapshotOf("withdrawnPlan").awaitsYou)
        assertEquals(0, hub.permissions.keptCount())
    }

    /**
     * An answer to a question nobody waits for any more goes as an ordinary message - into the tab it was written
     * in, and only if that tab is there. A phone away while its tab was answered and closed came back still showing
     * the question, and its answer opened a new tab under the old name: a conversation that started with
     * "question / answer" and knew nothing of either.
     */
    fun testAnAnswerToAQuestionOfAClosedTabOpensNothing() {
        val hub = hub()

        hub.permissions.answerAsk("gone-ask", "toolu-gone", JsonObject(emptyMap()), fallbackText = "Which fruit?\nApple")

        assertFalse(hub.tabs.contains("gone-ask"))
        assertEquals(0L, hub.lastSeq("gone-ask"))

        // Nor for a conversation the phone started itself, which a message of its own may still open (see
        // ClaudeSessionHub.phoneMayWrite): an answer to a card is never the message that opens a tab.
        hub.permissions.answerAsk("phone-gone-ask", "toolu-phone-gone", JsonObject(emptyMap()), fallbackText = "Which fruit?\nApple")

        assertFalse(hub.tabs.contains("phone-gone-ask"))
        assertEquals(0L, hub.lastSeq("phone-gone-ask"))
    }

    /**
     * A tab that takes an answer without a process being raised for it: its turn is said to be running and the
     * answer is a command, so it waits in the queue (see SessionFanOutTest).
     */
    private fun leftoverTab(tab: String): ClaudeSessionHub {
        val hub = hub()
        hub.openSession(tab, parentId = null, title = "", quote = "")
        hub.sendStatus(tab, SessionSnapshot.STATUS_RUNNING)
        return hub
    }

    private val queuedAnswer = "/compact"

    private fun answer(hub: ClaudeSessionHub, tab: String, itemId: String, onTabClosed: (String) -> Unit = {}) =
        hub.permissions.answerAsk(tab, itemId, JsonObject(emptyMap()), fallbackText = queuedAnswer, onTabClosed = onTabClosed)

    /** How many times the journal says a question of [tab] was closed with [outcome] - what a reloaded page is rebuilt from. */
    private fun closings(hub: ClaudeSessionHub, tab: String, outcome: String): Int =
        hub.journalTail(tab, 50, 100_000L).count {
            "\"type\":\"askResolved\"" in it.json && "\"outcome\":\"$outcome\"" in it.json
        }

    /**
     * A question come back with a conversation from the history has no record here, and its answer still has to
     * take it off every screen - and to be said once, however many devices the card was pressed on.
     */
    fun testAnAnswerToALeftoverQuestionClosesItEverywhereAndGoesOnce() {
        val hub = leftoverTab("leftover-answer")
        val phone = object : SessionClient {
            override val id = "leftover-answer-phone"
            val received = CopyOnWriteArrayList<String>()
            override fun deliver(messages: List<String>) {
                received += messages
            }
            fun count(type: String) = received.count { "\"type\":\"$type\"" in it && "leftover-answer" in it }
        }
        hub.register(phone)
        try {
            answer(hub, "leftover-answer", "toolu-leftover")

            assertEquals(1, phone.count("askResolved"))
            assertEquals(1, closings(hub, "leftover-answer", "answered"))
            val queued = phone.count("queue")
            assertTrue(queued > 0)

            answer(hub, "leftover-answer", "toolu-leftover")

            assertEquals(queued, phone.count("queue"))
            assertEquals(1, closings(hub, "leftover-answer", "answered"))
        } finally {
            hub.detach(phone.id)
            hub.closeSession("leftover-answer")
        }
    }

    /** The answer as the feed draws it - what the page sends beside the answer itself. */
    private val drawn = JsonArray(listOf(buildJsonObject {
        put("kind", "text")
        put("value", "Apple")
    }))

    /** The card pressed on a phone - any client the hub does not know for its own panel is one. */
    private fun press(hub: ClaudeSessionHub, tab: String, itemId: String, tokens: JsonElement?) =
        hub.commands.handle("phone", buildJsonObject {
            put("type", "askAnswer")
            put("sessionId", tab)
            put("id", itemId)
            put("answers", buildJsonObject { put("Which fruit?", "Apple") })
            put("text", queuedAnswer)
            if (tokens != null) put("tokens", tokens)
        })

    /** A tab whose turn stands on a question. */
    private fun liveQuestion(tab: String, itemId: String): ClaudeSessionHub {
        val hub = leftoverTab(tab)
        // Any setting of a conversation makes a record of it, and this one writes nothing anywhere.
        hub.conversations.setFastMode(tab, false)
        askLive(hub, tab, itemId)
        return hub
    }

    /** A question the way the CLI asks it, so its request is awaited - with no process raised behind it. */
    private fun askLive(hub: ClaudeSessionHub, tab: String, itemId: String) =
        hub.conversations.conversation(tab)!!.heard(buildJsonObject {
            put("type", "control_request")
            put("request_id", "request-$itemId")
            put("request", buildJsonObject {
                put("subtype", "can_use_tool")
                put("tool_name", ClaudeLaunch.ASK_TOOL)
                put("tool_use_id", itemId)
                put("input", question)
            })
        }.toString() + "\n")

    /** What the journal of [tab] holds about an answer, in its order: its line in the feed and the card's end. */
    private fun answered(hub: ClaudeSessionHub, tab: String): List<JsonObject> =
        hub.journalTail(tab, 50, 100_000L).map { Json.parseToJsonElement(it.json).jsonObject }
            .filter { type(it) == "promptEcho" || type(it) == "askResolved" }

    private fun type(entry: JsonObject): String? = entry["type"]?.jsonPrimitive?.content

    /**
     * The answer used to be drawn only by the panel it was given on: a phone's was on no screen at all, and the
     * desk's was gone with a reload. Said once, however many screens the card was pressed on.
     */
    fun testTheAnswerToALiveQuestionIsSaidToEveryScreenOnce() {
        val hub = liveQuestion("live-answer", "toolu-live")
        try {
            assertTrue(hub.snapshotOf("live-answer").awaitsYou)

            press(hub, "live-answer", "toolu-live", drawn)
            press(hub, "live-answer", "toolu-live", drawn)

            val said = answered(hub, "live-answer")
            assertEquals(listOf("promptEcho", "askResolved"), said.map(::type))
            // Into the turn it was asked in, and with no name: it is no message of the conversation to rewind to. Nor
            // does it carry the question's id, which a screen would take for the name of a message of its own.
            val line = said.first()
            assertEquals(drawn, line["tokens"])
            assertEquals("true", line["steering"]?.jsonPrimitive?.content)
            assertNull(line["uuid"])
            assertNull(line["id"])
            assertFalse(hub.snapshotOf("live-answer").awaitsYou)
        } finally {
            hub.closeSession("live-answer")
        }
    }

    /**
     * Both screens pressed in the same instant: one answer is taken, and the other says nothing to anybody. Many
     * questions, because the instant is a short one: with the question taken and remembered as decided in two
     * steps, about one in a thousand was answered twice.
     */
    fun testTwoScreensPressedAtOnceAnswerOnce() {
        val tab = "live-at-once"
        val hub = liveQuestion(tab, "toolu-at-once-0")
        val screens = Executors.newFixedThreadPool(2)
        val closed = AtomicInteger()
        val screen = object : SessionClient {
            override val id = "live-at-once-screen"
            override fun deliver(messages: List<String>) {
                closed.addAndGet(messages.count { "\"type\":\"askResolved\"" in it })
            }
        }
        hub.register(screen)
        try {
            repeat(ROUNDS) { round ->
                val itemId = "toolu-at-once-$round"
                if (round > 0) askLive(hub, tab, itemId)
                // Spun rather than waited on: woken from a wait, the two set off microseconds apart.
                val ready = AtomicInteger()
                val presses = List(2) {
                    screens.submit {
                        ready.incrementAndGet()
                        while (ready.get() < 2) Thread.onSpinWait()
                        answer(hub, tab, itemId)
                    }
                }
                presses.forEach { it.get(10, TimeUnit.SECONDS) }
            }

            assertEquals(ROUNDS, closed.get())
        } finally {
            screens.shutdownNow()
            hub.detach(screen.id)
            hub.closeSession(tab)
        }
    }

    /** A phone's page from before the answer was drawn from here sends no pieces: answered all the same, undrawn. */
    fun testAnAnswerWithNothingToDrawItFromIsStillAnswered() {
        val hub = liveQuestion("live-old-page", "toolu-old-page")
        try {
            press(hub, "live-old-page", "toolu-old-page", tokens = null)

            assertEquals(listOf("askResolved"), answered(hub, "live-old-page").map(::type))
        } finally {
            hub.closeSession("live-old-page")
        }
    }

    /** Pieces that are not a list are not kept: the journal would hand them to every page that reloads. */
    fun testPiecesThatAreNotAListAreNotEchoed() {
        val hub = liveQuestion("live-bad-pieces", "toolu-bad-pieces")
        try {
            press(hub, "live-bad-pieces", "toolu-bad-pieces", JsonPrimitive("Apple"))

            assertEquals(listOf("askResolved"), answered(hub, "live-bad-pieces").map(::type))
        } finally {
            hub.closeSession("live-bad-pieces")
        }
    }

    /** With nobody behind the card the answer is an ordinary message, and carries its pieces as any message does. */
    fun testTheAnswerToALeftoverQuestionCarriesWhatItIsDrawnFrom() {
        val hub = leftoverTab("leftover-drawn")
        val phone = object : SessionClient {
            override val id = "leftover-drawn-phone"
            val received = CopyOnWriteArrayList<String>()
            override fun deliver(messages: List<String>) {
                received += messages
            }
        }
        hub.register(phone)
        try {
            press(hub, "leftover-drawn", "toolu-drawn", drawn)

            val queue = phone.received.map { Json.parseToJsonElement(it).jsonObject }
                .last { type(it) == "queue" && it["sessionId"]?.jsonPrimitive?.content == "leftover-drawn" }
            assertEquals(drawn, queue["items"]!!.jsonArray.single().jsonObject["tokens"])
        } finally {
            hub.detach(phone.id)
            hub.closeSession("leftover-drawn")
        }
    }

    /** An answer that found no tab is handed back rather than remembered as given: the tab may come back. */
    fun testAnAnswerThatFoundNoTabCanBeGivenAgain() {
        val hub = hub()
        val handedBack = mutableListOf<String>()

        answer(hub, "leftover-retry", "toolu-retry") { handedBack += it }
        assertEquals(listOf(queuedAnswer), handedBack)

        leftoverTab("leftover-retry")
        try {
            answer(hub, "leftover-retry", "toolu-retry")

            assertEquals(1, closings(hub, "leftover-retry", "answered"))
        } finally {
            hub.closeSession("leftover-retry")
        }
    }

    /**
     * The cross takes such a question off every screen too, and leaves it answerable: nothing is written into the
     * conversation, so the question may be back once its tab is closed and opened again.
     */
    fun testClosingALeftoverQuestionTellsEveryScreenAndItCanStillBeAnswered() {
        val hub = leftoverTab("leftover-cross")
        try {
            hub.permissions.dismissAsk("leftover-cross", "toolu-cross")
            assertEquals(1, closings(hub, "leftover-cross", "dismissed"))

            answer(hub, "leftover-cross", "toolu-cross")
            assertEquals(1, closings(hub, "leftover-cross", "answered"))
        } finally {
            hub.closeSession("leftover-cross")
        }
    }

    fun testClosingALeftoverQuestionOfAClosedTabLeavesNothing() {
        val hub = hub()

        hub.permissions.dismissAsk("gone-cross", "toolu-gone-cross")

        assertFalse(hub.tabs.contains("gone-cross"))
        assertEquals(0L, hub.lastSeq("gone-cross"))
    }

    /** A question whose process died under it: there is no process here at all, so its record is a dead one. */
    fun testClosingAQuestionOfADeadProcessStopsTheWaiting() {
        val hub = hub()
        hub.openSession("leftover-dead", parentId = null, title = "", quote = "")
        try {
            hub.permissions.ask("leftover-dead", request("ask-dead", tool = ClaudeLaunch.ASK_TOOL, input = question))
            assertTrue(hub.snapshotOf("leftover-dead").awaitsYou)

            hub.permissions.dismissAsk("leftover-dead", "ask-dead")

            assertFalse(hub.snapshotOf("leftover-dead").awaitsYou)
            assertEquals(1, closings(hub, "leftover-dead", "dismissed"))
        } finally {
            hub.closeSession("leftover-dead")
        }
    }

    /** And a remark about a plan of such a tab - the same leftover card, the same fallback. */
    fun testARemarkOnAPlanOfAClosedTabOpensNothing() {
        val hub = hub()

        hub.permissions.decidePlan("gone-plan", "plan-gone", "keepPlanning", message = "smaller steps", local = false)

        assertFalse(hub.tabs.contains("gone-plan"))
        assertEquals(0L, hub.lastSeq("gone-plan"))
    }

    /** And a question that has been asked is a conversation waiting for you - that is what a list shows. */
    fun testAnAskedQuestionIsVisibleInTheSnapshot() {
        val hub = hub()

        hub.permissions.ask("waiting", request("perm-waiting"))

        assertTrue(hub.snapshotOf("waiting").awaitsYou)
    }

    /**
     * A message written while the turn stands on a question closes the question: the turn would otherwise
     * hold the message for as long as the card stands, and a phone had no way to close a question at all.
     * The card leaves every screen, and the conversation stops saying it waits for you.
     */
    fun testAMessageClosesTheQuestionItWasWrittenOver() {
        val hub = hub()
        hub.permissions.ask("chatAsk", request("ask-chat", tool = ClaudeLaunch.ASK_TOOL, input = question))
        assertTrue(hub.snapshotOf("chatAsk").awaitsYou)
        val afterAsk = hub.lastSeq("chatAsk")

        hub.permissions.answeredInChat("chatAsk")

        assertTrue(hub.lastSeq("chatAsk") > afterAsk)
        assertFalse(hub.snapshotOf("chatAsk").awaitsYou)
        assertEquals(0, hub.permissions.keptCount())
    }

    /*
     * The same for a plan and for a permission - all three hold the turn the same way.
     *
     * One card per test: with no process behind them, every new card throws out the ones before it (see
     * testQuestionsNobodyCanAnswerAreNotKept), so a second card here would be testing that instead.
     */
    fun testAMessageClosesAPlan() {
        val hub = hub()
        hub.permissions.ask(
            "chatPlan",
            request("plan-chat", tool = "ExitPlanMode", input = buildJsonObject { put("plan", "- a step") }),
        )

        hub.permissions.answeredInChat("chatPlan")

        assertFalse(hub.snapshotOf("chatPlan").awaitsYou)
        assertEquals(0, hub.permissions.keptCount())
    }

    fun testAMessageClosesAPermission() {
        val hub = hub()
        hub.permissions.ask("chatPerm", request("perm-chat"))
        val afterAsk = hub.lastSeq("chatPerm")

        hub.permissions.answeredInChat("chatPerm")

        assertTrue(hub.lastSeq("chatPerm") > afterAsk)
        assertFalse(hub.snapshotOf("chatPerm").awaitsYou)
        assertEquals(0, hub.permissions.keptCount())
    }

    /** And once closed it is closed: a press on the card arriving late from another device changes nothing. */
    fun testACardClosedByAMessageIgnoresALatePress() {
        val hub = hub()
        hub.permissions.ask("chatLate", request("perm-late"))
        hub.permissions.answeredInChat("chatLate")
        val afterMessage = hub.lastSeq("chatLate")

        hub.permissions.decide("perm-late", "once")

        assertEquals(afterMessage, hub.lastSeq("chatLate"))
    }

    /** Only the cards the conversation's own turn stands on: a subagent's permission is not what the message answers. */
    fun testAMessageLeavesASubagentsPermissionAlone() {
        val hub = hub()
        hub.permissions.ask("chatSubagent", request("perm-subagent", agentId = "agent-1"))

        hub.permissions.answeredInChat("chatSubagent")

        assertTrue(hub.snapshotOf("chatSubagent").awaitsYou)
        assertEquals(1, hub.permissions.keptCount())
    }

    /** And another conversation's card has nothing to do with it at all. */
    fun testAMessageLeavesAnotherConversationsCardAlone() {
        val hub = hub()
        hub.permissions.ask("chatElsewhere", request("perm-elsewhere"))

        hub.permissions.answeredInChat("chatHere")

        assertTrue(hub.snapshotOf("chatElsewhere").awaitsYou)
        assertEquals(1, hub.permissions.keptCount())
    }

    private companion object {
        /** How many questions two screens answer at once - see [testTwoScreensPressedAtOnceAnswerOnce]. */
        const val ROUNDS = 5000
    }
}
