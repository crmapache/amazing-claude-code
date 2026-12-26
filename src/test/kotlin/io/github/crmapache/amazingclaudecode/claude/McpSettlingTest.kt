package io.github.crmapache.amazingclaudecode.claude

import com.intellij.testFramework.fixtures.BasePlatformTestCase
import java.io.File
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * The MCP list follows the servers up. A process that has just been raised calls every one of them `pending`, and
 * the CLI says nothing when that changes: asked once, the screen stood on "connecting…" over servers that worked.
 *
 * Against a real process (see [FakeAgentProcess.MCP]), with the client standing for the panel and the phone alike.
 */
class McpSettlingTest : BasePlatformTestCase() {

    private class Recorder(override val id: String) : SessionClient {
        val received = CopyOnWriteArrayList<String>()

        override fun deliver(messages: List<String>) {
            received += messages
        }
    }

    /** A tab of this test's own: the hub outlives a test (see CarryOnFlowTest). */
    private val tab = "mcp-${UUID.randomUUID()}"
    private val recorder = Recorder(tab)
    private lateinit var executableBefore: String
    private val clis = mutableListOf<File>()

    /** The other tab of the same project, with a CLI of its own. */
    private val otherTab = "$tab-other"

    override fun runInDispatchThread(): Boolean = false

    override fun setUp() {
        super.setUp()
        project.basePath?.let { File(it).mkdirs() }
        executableBefore = ClaudePreferences.executablePath
        hub().register(recorder)
        hub().attach(recorder.id)
        // What the tests before this one left on the project is handed over on joining.
        recorder.received.clear()
    }

    override fun tearDown() {
        try {
            for (one in listOf(tab, otherTab)) runCatching { hub().closeSession(one) }
            hub().detach(recorder.id)
            ClaudePreferences.executablePath = executableBefore
            clis.forEach { it.delete() }
        } finally {
            super.tearDown()
        }
    }

    fun testAServerStillConnectingIsLookedAtAgainUntilItIsUp() {
        ask("pending+pending+connected")

        awaitStates("pending", "pending", "connected")
    }

    /** The CLI answers nothing while it reconnects a server that is silent, so one look may well come to nothing. */
    fun testALookThatIsRefusedIsNeitherTheLastNorSaidToAnyone() {
        ask("pending+${FakeAgentProcess.REFUSED}+connected")

        awaitStates("pending", "connected")
        assertEquals(0, refusals())
    }

    /** The first look is somebody's request: its refusal is said, and the list still comes. */
    fun testTheFirstLookRefusedIsSaidAndAskedAgain() {
        ask("${FakeAgentProcess.REFUSED}+connected")

        awaitStates("connected")
        assertEquals(1, refusals())
    }

    fun testServersThatHaveSettledAreNotAskedAgain() {
        ask("failed")

        awaitStates("failed")
        Thread.sleep(2_000)
        assertEquals(listOf("failed"), states())
    }

    /** A conversation put to sleep between two looks stays asleep. */
    fun testALookNeverRaisesAProcess() {
        ask("pending")
        awaitStates("pending")

        hub().conversations.conversation(tab)!!.stop()
        Thread.sleep(2_000)

        assertFalse(hub().conversations.isRunning(tab))
    }

    /** Two tabs, one list on the screens: what the first was asked for does not land over the second's. */
    fun testAnAnswerHeldUpDoesNotLandOverALaterOne() {
        ask(FakeAgentProcess.LATE)
        ask("connected", of = otherTab)

        awaitStates("connected")
        Thread.sleep(4_000)
        assertEquals(listOf("connected"), states())
    }

    /** Nor does the wait the first one left standing keep the second from being asked again. */
    fun testTheLatestAskIsFollowedWhateverAnotherTabIsWaitingFor() {
        // Late the second time, so that a slow machine does not see it before the other tab is asked.
        ask("pending+${FakeAgentProcess.LATE}")
        awaitStates("pending")
        ask("${FakeAgentProcess.REFUSED}+connected", of = otherTab)

        awaitStates("pending", "connected")
    }

    /** The panel's head start on the way in is nobody's request, so its refusal is not said. */
    fun testAQuietLookRefusedIsNotSaid() {
        ask("connected+${FakeAgentProcess.REFUSED}+connected")
        awaitStates("connected")

        hub().catalog.refreshMcp(tab, ifRunning = true)

        awaitStates("connected", "connected")
        assertEquals(0, refusals())
    }

    /** And with no process to ask it asks nobody, leaving the wait of another tab alone. */
    fun testAQuietLookAtASleepingTabDisturbsNobody() {
        ask("pending+connected")
        awaitStates("pending")

        hub().catalog.refreshMcp(otherTab, ifRunning = true)

        awaitStates("pending", "connected")
        assertFalse(hub().conversations.isRunning(otherTab))
    }

    /** What a reconnect that failed left the server in is on the screens, not what it was in before the attempt. */
    fun testAReconnectThatFailedIsSaidOnceAndTheListAskedForAgain() {
        ask("connected+${FakeAgentProcess.REFUSED}+failed")
        awaitStates("connected")

        hub().catalog.reconnectMcp(tab, "docs")

        awaitStates("connected", "failed")
        assertEquals(1, refusals("refused"))
        assertEquals(1, refusals())
    }

    /** One that worked is followed by a look nobody asked for, so nothing that look runs into is said. */
    fun testTheLookAfterAReconnectThatWorkedIsQuiet() {
        ask("failed+connected+${FakeAgentProcess.REFUSED}+connected")
        awaitStates("failed")

        hub().catalog.reconnectMcp(tab, "docs")

        awaitStates("failed", "connected")
        assertEquals(0, refusals())
    }

    /** The row waits for an answer, and a process put away takes with it the only one who could give it. */
    fun testAReconnectWhoseProcessIsPutAwayIsAnsweredAtOnce() {
        ask("connected+${FakeAgentProcess.SILENT}")
        awaitStates("connected")

        hub().catalog.reconnectMcp(tab, "docs")
        hub().conversations.conversation(tab)!!.stop()

        // Answered from a thread of its own.
        val until = System.currentTimeMillis() + TimeUnit.SECONDS.toMillis(10)
        while (System.currentTimeMillis() < until && refusals() == 0) Thread.sleep(50)
        assertEquals(1, refusals(AwaitedControls.PROCESS_ENDED))
        assertFalse(hub().conversations.isRunning(tab))
    }

    private fun hub() = ClaudeSessionHub.getInstance(project)

    private fun ask(answers: String, of: String = tab) {
        val file = fakeCli(FakeAgentProcess.MCP + answers)
        clis += file
        ClaudePreferences.executablePath = file.absolutePath
        hub().catalog.refreshMcp(of)
    }

    private fun refusals(reason: String = ""): Int = recorder.received
        .map { Json.parseToJsonElement(it).jsonObject }
        .filter { it["type"]?.jsonPrimitive?.content == "mcpActionResult" && !it["ok"]!!.jsonPrimitive.boolean }
        .count { reason in it["message"]!!.jsonPrimitive.content }

    private fun states(): List<String> = recorder.received
        .map { Json.parseToJsonElement(it).jsonObject }
        .filter { it["type"]?.jsonPrimitive?.content == "mcpServers" }
        .map { it["servers"]!!.jsonArray.single().jsonObject["status"]!!.jsonPrimitive.content }

    private fun awaitStates(vararg expected: String) {
        val until = System.currentTimeMillis() + TimeUnit.SECONDS.toMillis(30)
        var seen = states()
        while (System.currentTimeMillis() < until && seen.size < expected.size) {
            Thread.sleep(50)
            seen = states()
        }

        assertEquals(expected.toList(), seen.take(expected.size))
    }
}
