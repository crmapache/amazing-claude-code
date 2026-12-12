package io.github.crmapache.amazingclaudecode.claude

import com.intellij.execution.configurations.GeneralCommandLine
import com.intellij.execution.process.OSProcessHandler
import com.intellij.openapi.application.PathManager
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.util.SystemInfo
import com.intellij.testFramework.fixtures.BasePlatformTestCase
import java.io.File
import java.nio.file.Path
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/**
 * The conversation against a real process and real pipes (see [FakeAgentProcess]) - what no line fed by hand can
 * show: a write into the agent that does not go through while the agent is not reading.
 *
 * Seen in a live IDE on Windows: a long message let out of the queue at the end of a turn never reached the agent,
 * the tab stood "running" for nine minutes, Stop did nothing and Force stop never ran.
 */
class AgentPipesTest : BasePlatformTestCase() {

    // Every test here waits on a process; the interface thread has no business doing that.
    override fun runInDispatchThread(): Boolean = false

    /**
     * The queue drains at the end of a turn, and the end of a turn is read in the agent's output. The message
     * written then has to get through while the agent is still writing - it reads its input only once that
     * is done, the way the CLI does when it has more to say after its result.
     */
    fun testAMessageWrittenAtTheEndOfATurnGetsThroughWhileTheAgentStillWrites() {
        val heard = CountDownLatch(1)
        val sends = AtomicInteger()
        lateinit var session: ClaudeSession

        session = conversation(
            onEvent = { line -> if (line.contains("\"subtype\":\"${FakeAgentProcess.HEARD}\"")) heard.countDown() },
            // What the hub does on a turn's end with a message waiting in the queue (see ClaudeSessionHub.runQueued).
            onTurnEnded = { if (sends.getAndIncrement() == 0) session.sendPrompt(LONG) },
        )
        session.adopt(fakeAgent(FakeAgentProcess.FLOOD))

        assertTrue("the message never reached the agent", heard.await(30, TimeUnit.SECONDS))
    }

    /**
     * An agent that never reads again: a write into it stands for good. Stop is not to wait behind that write -
     * the panel's messages are handled one at a time, and Force stop comes after it - and taking the process down
     * is what lets the write go, with nothing said about a breakage nobody but us caused.
     */
    fun testStopDoesNotWaitForAWriteTheAgentNeverTakesAndForceStopEndsIt() {
        val errors = CopyOnWriteArrayList<String>()
        val ends = AtomicInteger()
        val session = conversation(onError = { errors += it }, onTurnEnded = { ends.incrementAndGet() })
        val process = session.adopt(fakeAgent(FakeAgentProcess.DEAF))

        var sent: Boolean? = null
        val sender = thread(name = "the message") { sent = session.sendPrompt(LONG) }
        awaitWriting(sender)

        val stopping = thread(name = "Stop") { session.interrupt() }
        stopping.join(STOP_PATIENCE_MS)
        assertFalse("Stop waited for a write the agent never takes", stopping.isAlive)

        session.stop()
        sender.join(TimeUnit.SECONDS.toMillis(10))

        assertFalse("the write outlived the process it was stuck in", sender.isAlive)
        assertEquals(false, sent)
        assertTrue("the process was not taken down", process.waitFor(TimeUnit.SECONDS.toMillis(10)))
        assertEquals("a process taken down on purpose is no breakage", emptyList<String>(), errors.toList())
        assertEquals("a write into a process taken down ends no turn", 0, ends.get())
    }

    /**
     * A process taken down while its output is still being handled - a handler held up, the way a write the agent
     * does not take holds it: what it had said and was not handled yet goes with it. Handled later, a turn's end
     * from it would reach whatever the tab holds by then.
     */
    fun testWhatATakenDownProcessSaidAndWasNotHandledGoesWithIt() {
        val seen = CopyOnWriteArrayList<String>()
        val first = CountDownLatch(1)
        val release = CountDownLatch(1)
        val finished = CountDownLatch(1)
        val ends = AtomicInteger()
        val session = conversation(
            onEvent = { line ->
                seen += line
                if (seen.size == 1) {
                    first.countDown()
                    release.await(10, TimeUnit.SECONDS)
                }
            },
            onTurnEnded = { ends.incrementAndGet() },
            onFinished = { finished.countDown() },
        )
        session.adopt(fakeAgent(FakeAgentProcess.TWO_CHUNKS))

        assertTrue("the process said nothing", first.await(30, TimeUnit.SECONDS))
        // The second chunk comes a moment after the first: given time, it is read and waits behind the held handler.
        Thread.sleep(1_500)
        session.stop()
        release.countDown()

        // Told after the last of what was handled, so by now nothing else is on its way.
        assertTrue("the process's end was never told", finished.await(10, TimeUnit.SECONDS))
        assertEquals(1, seen.size)
        assertEquals(0, ends.get())
    }

    /**
     * Stop that comes after the turn has ended writes nothing. It is written apart from the caller now, and the
     * message sent right after it could reach the agent first and start the very turn the request would stop.
     */
    fun testStopAfterTheTurnHasEndedWritesNothing() {
        val heard = CopyOnWriteArrayList<String>()
        val answered = CountDownLatch(1)
        val session = conversation(
            onEvent = { line ->
                if (line.contains("\"subtype\":\"${FakeAgentProcess.HEARD}\"")) {
                    heard += line
                    answered.countDown()
                }
            },
        )
        session.adopt(fakeAgent(FakeAgentProcess.ECHO))

        session.interrupt()
        // Time enough for a request written apart to go in before the message below.
        Thread.sleep(500)
        session.sendPrompt("hello")

        assertTrue("the message never reached the agent", answered.await(30, TimeUnit.SECONDS))
        assertTrue("a Stop with no turn running went into the agent", heard.first().contains("\"of\":\"message\""))
    }

    /**
     * Stop goes into the agent ahead of whatever is said after it, as it did when it was written on the caller's
     * thread. Here both wait behind a write the agent is not taking yet, and whichever gets the turn to write first,
     * the request goes in before the message.
     */
    fun testStopGoesInAheadOfWhatIsSaidAfterIt() {
        val heard = CopyOnWriteArrayList<String>()
        val all = CountDownLatch(3)
        val session = conversation(
            onEvent = { line ->
                if (line.contains("\"subtype\":\"${FakeAgentProcess.HEARD}\"")) {
                    heard += if (line.contains("\"of\":\"control\"")) "control" else "message"
                    all.countDown()
                }
            },
        )
        session.adopt(fakeAgent(FakeAgentProcess.LATE_ECHO))

        // A turn under way, its message standing in the pipe until the agent starts reading.
        val first = thread(name = "the message") { session.sendPrompt(LONG) }
        awaitWriting(first)

        session.interrupt()
        val next = thread(name = "the message after Stop") { session.sendPrompt("and then this") }
        awaitBlocked(next)

        assertTrue("the agent did not hear all three", all.await(30, TimeUnit.SECONDS))
        assertEquals(listOf("message", "control", "message"), heard.toList())
    }

    private fun conversation(
        onEvent: (String) -> Unit = {},
        onError: (String) -> Unit = {},
        onTurnEnded: () -> Unit = {},
        onFinished: () -> Unit = {},
    ): ClaudeSession = ClaudeSession(
        workingDirectory = null,
        onEvent = onEvent,
        onError = onError,
        onFinished = onFinished,
        onTurnEnded = onTurnEnded,
        titleWanted = { false },
        nameWanted = false,
        suggestionsWanted = false,
    ).also { Disposer.register(testRootDisposable, it) }

    /** [FakeAgentProcess] on the JVM running this test. */
    private fun fakeAgent(mode: String): OSProcessHandler {
        val java = Path.of(System.getProperty("java.home"), "bin", if (SystemInfo.isWindows) "java.exe" else "java")
        // Its own classes and Kotlin's, and nothing else.
        val classpath = listOf(FakeAgentProcess::class.java, Unit::class.java)
            .joinToString(File.pathSeparator) { checkNotNull(PathManager.getJarPathForClass(it)) { "no path for $it" } }

        return OSProcessHandler(
            GeneralCommandLine(java.toString(), "-cp", classpath, FakeAgentProcess::class.java.name, mode)
                .withCharset(Charsets.UTF_8),
        )
    }

    /** Until [writer] stands inside the write into the pipe rather than on its way to it. */
    private fun awaitWriting(writer: Thread) {
        val until = System.currentTimeMillis() + TimeUnit.SECONDS.toMillis(10)

        while (System.currentTimeMillis() < until) {
            val writing = writer.stackTrace.any { it.className == "java.io.FileOutputStream" && it.methodName == "writeBytes" }
            if (writing) return
            Thread.sleep(20)
        }

        fail("the message never started going into the process")
    }

    /** Until [writer] waits for the write lock held by another write. */
    private fun awaitBlocked(writer: Thread) {
        val until = System.currentTimeMillis() + TimeUnit.SECONDS.toMillis(10)

        while (System.currentTimeMillis() < until) {
            if (writer.state == Thread.State.BLOCKED) return
            Thread.sleep(20)
        }

        fail("the message never came to wait for its turn to write")
    }

    private companion object {
        /** A megabyte: more than any pipe holds, so the write stands until the other side reads. */
        val LONG = "a".repeat(1 shl 20)

        /** How long Stop may take to return - a moment, since it waits for nothing now. */
        const val STOP_PATIENCE_MS = 2_000L
    }
}
