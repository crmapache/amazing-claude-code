package io.github.crmapache.amazingclaudecode.webview

import java.util.concurrent.Executor
import java.util.concurrent.atomic.AtomicBoolean

/**
 * The queue into the page, and the one thread every call into the browser is made on.
 *
 * The browser lives in a process of its own, and some calls into it wait for its answer with no deadline -
 * while every other one waits for the same connection. Made under a lock that the IDE's thread takes as
 * well, one such call froze the whole IDE: a browser that never answered held the lock, two hundred threads
 * queued up behind it, and switching back to the IDE's window was enough to add its own thread to them
 * (seen live, 2026-12-25).
 *
 * So a caller never touches the browser and never waits for it: it leaves the message or the call here and
 * goes on. Whatever the browser does, the one thread stuck in it is [worker]'s.
 *
 * Nothing here knows the browser: the calls arrive as functions, so a browser that never answers can be
 * played by a test.
 */
internal class PageChannel(
    /** Runs one task at a time, in the order they were given. */
    private val worker: Executor,
    private val isAlive: () -> Boolean,
    /** Carries one batch into the page. Always on [worker], like the two below. */
    private val deliver: (List<String>) -> Unit,
    /** Asks the page for a word back, without waiting for it: whatever it says next is the answer - see [heard]. */
    private val ask: () -> Unit,
    private val reload: () -> Unit,
    /** The browser has stopped answering, or answers again. Must not wait for anything. */
    private val onStall: (stalled: Boolean) -> Unit,
    private val maxWaitingChars: Int = MAX_WAITING_CHARS,
) {

    /**
     * Messages that have not yet travelled into the page: both those accumulated before it was ready
     * (otherwise the agent's first events fly into nothing - the receiver is not declared yet) and those
     * gathered into a batch over the last frame.
     */
    private val outbox = ArrayDeque<String>()
    private var waitingChars = 0
    private var pageReady = false
    private var flushScheduled = false

    /** Which loading of the page this is - see [bridge]. */
    private var load = 0

    /** How many looks in a row the page has been silent for, and whether that has been called a stall - see [check]. */
    private var silentLooks = 0
    private var stalled = false

    /** Messages for a page that was there were let go of: it has to be loaded anew to catch up - see [offer]. */
    private var missedSome = false

    private val askWaiting = AtomicBoolean()

    /**
     * Leave a message for the page. True when the caller has to arrange a [flush]: the first message of a
     * batch does, and the ones after it travel along.
     */
    fun offer(json: String): Boolean = synchronized(outbox) {
        // Only what nobody takes is bounded. A page that loads asks for everything anew the moment it is ready
        // (see ClaudeSessionHub.attach), so nothing in here is the only copy of a conversation. A page that
        // answers is never short of anything, however much it is handed at once.
        // A single message heavier than the whole limit waits all the same - see batchOf.
        if ((!pageReady || stalled) && outbox.isNotEmpty() && waitingChars + json.length > maxWaitingChars) {
            empty()
            missedSome = pageReady
        }
        if (missedSome) return false

        outbox.addLast(json)
        waitingChars += json.length
        if (!pageReady || stalled || flushScheduled) return false

        flushScheduled = true
        true
    }

    /** The page is gone or a new one is on its way: until that one is in place, everything waits here. */
    fun pageLoading() {
        synchronized(outbox) {
            pageReady = false
            missedSome = false
            load++
        }
        // It is the browser itself that says so.
        heard()
    }

    /**
     * Put the bridge into the page that has just loaded, and hand it everything that has accumulated.
     *
     * The page may be loading again by the time the call gets its turn. The receiver put in place is then
     * gone, and calling the page ready would send the next messages into nothing.
     */
    fun bridge(install: () -> Unit) {
        val installedInto = synchronized(outbox) { load }
        call {
            if (synchronized(outbox) { load != installedInto }) return@call
            install()
            synchronized(outbox) { if (load == installedInto) pageReady = true }
            flush()
        }
    }

    /**
     * Hand the page everything that has accumulated. Always on [worker]: two threads taking the queue apart
     * would carry their batches into the page in reverse order, and an agent's event arriving ahead of its
     * predecessor is no longer a stutter but a scrambled feed.
     *
     * The batch is limited by weight and message count: a past conversation's replay arrives all at once,
     * and the interface finds it easier to parse in portions rather than whole. The remainder travels as the
     * next batch within the same trip, without extra waiting. The string's own length is handled by
     * receiveCalls - it is what cuts it into parts.
     */
    fun flush() {
        while (isAlive()) {
            val batch = synchronized(outbox) {
                flushScheduled = false
                if (!pageReady || stalled || outbox.isEmpty()) return
                batchOf(outbox).also { taken -> waitingChars -= taken.sumOf { it.length } }
            }
            deliver(batch)
        }
    }

    /** Make a call into the browser. Not made at all if the panel has closed by the time its turn comes. */
    fun call(action: () -> Unit) = worker.execute { if (isAlive()) action() }

    /** The same, for a call that is asked for often and does not add up: at most one of them waits its turn. */
    fun callOnce(waiting: AtomicBoolean, action: () -> Unit) {
        if (!waiting.compareAndSet(false, true)) return
        call {
            // Let go of before the call rather than after it: what is asked for during it deserves a call of its own.
            waiting.set(false)
            action()
        }
    }

    /**
     * One look at whether the browser still answers, every few seconds.
     *
     * Most calls into it are written into a socket and come back at once whether anybody reads them or not,
     * so a stuck browser is not noticed by calling it. The page is asked for a word instead. Silence is the
     * one sign there is, whatever is stuck: the page, the browser or our own thread inside a call.
     *
     * Looks are counted rather than time measured: a computer that slept has not been waiting for an answer.
     */
    fun check() {
        synchronized(outbox) {
            // A page that is not there has nothing to say.
            if (!pageReady) return

            silentLooks++
            if (silentLooks > SILENT_LOOKS && !stalled) {
                stalled = true
                onStall(true)
            }
        }
        callOnce(askWaiting, ask)
    }

    /**
     * The page has said something, or the browser has said something of it. After a stall the queue goes on
     * from where it stood: a page that was merely busy has lost nothing and needs no loading again.
     */
    fun heard() {
        val catchUp = synchronized(outbox) {
            silentLooks = 0
            if (!stalled) return

            answers()
            if (missedSome) {
                missedSome = false
                pageReady = false
                reload
            } else {
                ::flush
            }
        }
        call(catchUp)
    }

    /**
     * Give the browser's resources back, once the panel has closed.
     *
     * Behind the call in progress, so nothing is released from under it - and here rather than on the thread
     * that closes the panel: that is the IDE's own, and releasing asks the browser questions too. A browser
     * that never answers keeps its resources until the IDE restarts, and the project closes all the same.
     */
    fun release(action: () -> Unit) {
        synchronized(outbox) {
            pageReady = false
            // A bridge being put in right now is late as well.
            load++
            empty()
        }
        worker.execute {
            try {
                action()
            } finally {
                // It got this far, so the browser answers. There is no page left to say so, and the other panels wait to hear it.
                synchronized(outbox) { if (stalled) answers() }
            }
        }
    }

    private fun answers() {
        stalled = false
        onStall(false)
    }

    private fun empty() {
        outbox.clear()
        waitingChars = 0
    }

    companion object {
        /** How often [check] is asked for, and how many looks in a row may find the page silent. */
        const val CHECK_PERIOD_SECONDS = 5L
        const val SILENT_LOOKS = 3

        /** How much waits for a page that does not take it - see [offer]. */
        private const val MAX_WAITING_CHARS = 32 * 1024 * 1024
    }
}
