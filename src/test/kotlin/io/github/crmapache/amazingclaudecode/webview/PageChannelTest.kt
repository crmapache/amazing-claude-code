package io.github.crmapache.amazingclaudecode.webview

import com.intellij.openapi.util.Disposer
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import javax.swing.SwingUtilities
import kotlin.concurrent.thread
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * The browser is played by a function that may never return, which is what the real one did on 2026-12-25:
 * its answer was waited for under a lock, and the IDE's own thread went to wait for the lock.
 */
class PageChannelTest {

    private val browserThread = Executors.newSingleThreadExecutor { task -> Thread(task, "browser calls").apply { isDaemon = true } }

    /** Tasks given to the browser's thread that have not started: what piles up while it is stuck. */
    private val tasksWaiting = AtomicInteger()

    private val delivered = CopyOnWriteArrayList<String>()
    private val stalls = CopyOnWriteArrayList<Boolean>()
    private val asked = AtomicInteger()
    private val reloads = AtomicInteger()

    /** Lets a stuck browser answer. Always let go of in the end, or the thread would outlive the test. */
    private val answer = CountDownLatch(1)
    private val stuck = CountDownLatch(1)

    @AfterTest
    fun tearDown() {
        answer.countDown()
        browserThread.shutdown()
        assertTrue(browserThread.awaitTermination(10, TimeUnit.SECONDS))
    }

    @Test
    fun `a browser that never answers does not hold the threads that send`() {
        val channel = channel(deliver = ::neverAnswer)
        channel.bridge {}
        send(channel, "first")
        assertTrue(stuck.await(10, TimeUnit.SECONDS), "the browser was never called")

        val sent = CountDownLatch(200)
        repeat(200) { number ->
            thread(isDaemon = true) {
                send(channel, "message $number")
                sent.countDown()
            }
        }

        assertTrue(sent.await(10, TimeUnit.SECONDS), "${sent.count} senders wait for the browser")
        // One flush for all of them, not a task for each.
        assertTrue(tasksWaiting.get() <= 1, "${tasksWaiting.get()} tasks wait for the browser")
    }

    @Test
    fun `a browser that never answers does not hold the IDE's thread, closing the project included`() {
        val host = Disposer.newDisposable()
        val lifetime = WebviewLifetime()
        Disposer.register(host, lifetime)
        val channel = channel(isAlive = { lifetime.isAlive }, deliver = ::neverAnswer)
        val released = CountDownLatch(1)
        val repaint = AtomicBoolean()
        channel.bridge {}
        lifetime.ifAlive { send(channel, "first") }
        assertTrue(stuck.await(10, TimeUnit.SECONDS), "the browser was never called")

        onIdeThread {
            // Switching back to the window, over and over, and the mouse moving over the panel.
            repeat(500) {
                channel.callOnce(repaint) {}
                lifetime.ifAlive { send(channel, "from the IDE's thread") }
            }
            Disposer.dispose(host)
            channel.release(released::countDown)
        }
        // A flush, a repaint and the release: not one task for each of the hundreds of requests.
        assertTrue(tasksWaiting.get() <= 3, "${tasksWaiting.get()} tasks wait for the browser")
        assertEquals(1, released.count, "the browser was released from under a call in progress")

        answer.countDown()
        assertTrue(released.await(10, TimeUnit.SECONDS), "the browser was never released")
        assertEquals(listOf("first"), delivered, "a closed panel went on sending")
    }

    @Test
    fun `messages arrive once each and in order, however they meet the flush`() {
        val channel = channel()
        channel.bridge {}
        val sent = (1..20_000).map { "$it" }

        sent.forEach { send(channel, it) }

        settle()
        assertEquals(sent, delivered)
    }

    @Test
    fun `nothing travels until the bridge is in, and then everything does`() {
        val channel = channel()

        assertFalse(channel.offer("early"), "a page that is not there needs no flush")
        channel.bridge { assertTrue(delivered.isEmpty()) }
        settle()

        assertEquals(listOf("early"), delivered)
    }

    @Test
    fun `a bridge overtaken by another loading does not make the page ready`() {
        val channel = channel()
        channel.offer("message")

        channel.call {
            assertTrue(stuck.await(10, TimeUnit.SECONDS))
        }
        val installed = AtomicInteger()
        channel.bridge { installed.incrementAndGet() }
        // The page starts loading again while the bridge of the previous loading still waits for its turn.
        channel.pageLoading()
        stuck.countDown()
        settle()
        assertEquals(0, installed.get(), "the bridge went into a page that is still loading")
        assertTrue(delivered.isEmpty(), "the message went into a page that is gone")

        channel.bridge {}
        settle()
        assertEquals(listOf("message"), delivered)
    }

    @Test
    fun `what waits for an absent page is bounded, and a page that is there loses nothing`() {
        val channel = channel(maxWaitingChars = 10)

        channel.offer("12345")
        channel.offer("67890")
        // Over the limit: the page asks for everything anew when it is ready, so the old ones may go.
        channel.offer("last")
        channel.bridge {}
        settle()
        assertEquals(listOf("last"), delivered)

        val heavy = "x".repeat(100)
        send(channel, heavy)
        settle()
        assertEquals(listOf("last", heavy), delivered)
    }

    @Test
    fun `a page that falls silent is reported once, and goes on from where it stood`() {
        val channel = channel()
        channel.bridge {}
        settle()

        repeat(PageChannel.SILENT_LOOKS) { channel.check() }
        assertTrue(stalls.isEmpty(), "reported too early")
        repeat(5) { channel.check() }
        assertEquals(listOf(true), stalls)

        // Nothing is poured into a browser nobody reads, and nothing is lost either.
        send(channel, "one")
        send(channel, "two")
        settle()
        assertTrue(delivered.isEmpty())

        channel.heard()
        settle()
        assertEquals(listOf(true, false), stalls)
        assertEquals(listOf("one", "two"), delivered)
        assertEquals(0, reloads.get(), "a page that was merely busy was loaded again")
    }

    @Test
    fun `a page that answers is never called silent, and is asked again and again`() {
        val channel = channel()
        channel.bridge {}
        settle()

        repeat(50) {
            channel.check()
            settle()
            channel.heard()
        }

        assertTrue(stalls.isEmpty())
        assertEquals(50, asked.get())
    }

    @Test
    fun `a call that does not come back is silence too, and the questions do not pile up behind it`() {
        val channel = channel(deliver = ::neverAnswer)
        channel.bridge {}
        send(channel, "message")
        assertTrue(stuck.await(10, TimeUnit.SECONDS))

        repeat(100) { channel.check() }

        assertEquals(listOf(true), stalls)
        assertTrue(tasksWaiting.get() <= 1, "${tasksWaiting.get()} tasks wait for the browser")
    }

    @Test
    fun `a page that is not there is not expected to answer`() {
        val channel = channel()

        repeat(10) { channel.check() }
        settle()

        assertTrue(stalls.isEmpty())
        assertEquals(0, asked.get())
    }

    @Test
    fun `what waits for a silent page is bounded, and a page that missed some of it is loaded again`() {
        val channel = channel(maxWaitingChars = 10)
        channel.bridge {}
        settle()
        repeat(PageChannel.SILENT_LOOKS + 1) { channel.check() }

        send(channel, "12345")
        send(channel, "67890")
        send(channel, "last")
        channel.heard()
        settle()

        assertEquals(1, reloads.get())

        // The page asks for everything anew as soon as it is there (see ClaudeSessionHub.attach): what is left
        // of the queue with a hole in it is of no use to it, and what comes since is.
        channel.pageLoading()
        channel.offer("since")
        channel.bridge {}
        settle()
        assertEquals(listOf("since"), delivered)
        assertEquals(1, reloads.get())
    }

    @Test
    fun `a single message over the limit waits for a silent page, which misses nothing`() {
        val channel = channel(maxWaitingChars = 10)
        channel.bridge {}
        settle()
        repeat(PageChannel.SILENT_LOOKS + 1) { channel.check() }

        val heavy = "x".repeat(100)
        send(channel, heavy)
        channel.heard()
        settle()

        assertEquals(listOf(heavy), delivered)
        assertEquals(0, reloads.get())
    }

    @Test
    fun `a panel closed while the bridge is being put in does not count as having a page`() {
        val channel = channel()
        channel.bridge {
            stuck.countDown()
            answer.await()
        }
        assertTrue(stuck.await(10, TimeUnit.SECONDS))

        channel.release {}
        answer.countDown()
        settle()

        // Otherwise a closed panel would go on asking, and nobody would be left to take its silence back.
        repeat(10) { channel.check() }
        settle()
        assertEquals(0, asked.get())
        assertTrue(stalls.isEmpty())
    }

    @Test
    fun `a panel closed over a silent browser still says when it answers`() {
        val alive = AtomicBoolean(true)
        val channel = channel(isAlive = alive::get)
        channel.bridge {}
        settle()
        repeat(PageChannel.SILENT_LOOKS + 1) { channel.check() }

        // Otherwise every other panel would go on believing that the browser does not answer.
        alive.set(false)
        channel.release { answer.await() }
        assertEquals(listOf(true), stalls)
        answer.countDown()
        settle()
        // A word from the page that was still on its way.
        channel.heard()

        assertEquals(listOf(true, false), stalls)
    }

    @Test
    fun `a repaint asked for during a repaint gets a turn of its own`() {
        val channel = channel()
        val waiting = AtomicBoolean()
        val repaints = AtomicInteger()

        channel.callOnce(waiting) {
            channel.callOnce(waiting) { repaints.incrementAndGet() }
            repaints.incrementAndGet()
        }
        settle()

        assertEquals(2, repaints.get())
    }

    @Test
    fun `one panel's page speaking does not speak for another's`() {
        assertFalse(BrowserLoss.unresponsive)
        try {
            BrowserLoss.stalled(true)
            BrowserLoss.stalled(true)
            BrowserLoss.stalled(false)
            assertTrue(BrowserLoss.unresponsive)
        } finally {
            BrowserLoss.stalled(false)
        }
        assertFalse(BrowserLoss.unresponsive)
    }

    private fun channel(
        isAlive: () -> Boolean = { true },
        deliver: (List<String>) -> Unit = { delivered += it },
        maxWaitingChars: Int = 10_000_000,
    ) = PageChannel(
        worker = { task ->
            tasksWaiting.incrementAndGet()
            browserThread.execute {
                tasksWaiting.decrementAndGet()
                runCatching(task::run)
            }
        },
        isAlive = isAlive,
        deliver = deliver,
        ask = { asked.incrementAndGet() },
        reload = { reloads.incrementAndGet() },
        onStall = stalls::add,
        maxWaitingChars = maxWaitingChars,
    )

    /** The way WebviewHost sends, with the timer left out. */
    private fun send(channel: PageChannel, json: String) {
        if (channel.offer(json)) channel.call(channel::flush)
    }

    private fun neverAnswer(batch: List<String>) {
        stuck.countDown()
        answer.await()
        delivered += batch
    }

    /** Everything given to the browser's thread so far has been done, what those tasks gave it included. */
    private fun settle() {
        repeat(3) { browserThread.submit {}.get(10, TimeUnit.SECONDS) }
    }

    private fun onIdeThread(action: () -> Unit) {
        val done = CountDownLatch(1)
        SwingUtilities.invokeLater {
            action()
            done.countDown()
        }
        assertTrue(done.await(10, TimeUnit.SECONDS), "the IDE's thread waits for the browser")
    }
}
