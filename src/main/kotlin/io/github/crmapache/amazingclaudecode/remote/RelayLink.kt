package io.github.crmapache.amazingclaudecode.remote

import com.intellij.openapi.diagnostic.thisLogger
import com.intellij.util.concurrency.AppExecutorUtil
import io.github.crmapache.amazingclaudecode.feedback.DiagnosticsLog
import java.net.URI
import java.net.http.HttpClient
import java.net.http.WebSocket
import java.nio.ByteBuffer
import java.time.Duration
import java.util.concurrent.CompletionStage
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * The one connection out to the relay, and everything that keeps it standing.
 *
 * Outgoing on purpose: an IDE sits behind a home router, and nothing from the outside can reach it.
 * Every remote arrangement that works works this way round - the machine dials out and holds the line.
 *
 * One socket per IDE process, with every project multiplexed inside it. The alternative - a connection
 * per project - would multiply the reconnect storms by the number of windows someone happens to have
 * open, for no gain at all: the relay routes by address, and the address is the process's.
 *
 * The client is the JDK's own. Adding a websocket library to a plugin's archive risks a class clash
 * with the IDE itself and buys nothing here.
 */
internal class RelayLink(
    private val address: ByteArray,
    private val relayUrl: String,
    private val outbox: RemoteOutbox,
    /** Frames arriving from the other side, already parsed down to the envelope. */
    private val onFrame: (Frame.Envelope) -> Unit,
    private val onState: (State) -> Unit,
    /**
     * A collapse marker has gone out to this device - the moment to forget what it was last sent (see
     * RemoteAgent.resyncFrame). On the socket taking it rather than on its sealing, because the marker
     * may wait behind the answers its queue kept.
     */
    private val onResyncSent: (String) -> Unit,
    private val clientOf: () -> HttpClient,
) {

    enum class State {
        /** Nothing has been tried yet, or the feature is off. */
        IDLE,

        CONNECTING,

        CONNECTED,

        /** The line dropped and will be tried again - the ordinary weather of a laptop and a train. */
        RECONNECTING,

        /** The relay is up but unwell, or unreachable. Different words for a person than the above. */
        RELAY_DOWN,

        /** A refusal on the merits: the version is not spoken, or another instance took this address. */
        REFUSED,
    }

    private val backoff = Backoff()

    /**
     * The pace frames go out at - one budget for the whole line, because the relay counts per
     * connection and this one connection carries every device and project (see SendBudget).
     */
    private val budget = SendBudget()

    /** Set while a flush is scheduled for when the budget allows, so that only one ever is. */
    private val flushPending = AtomicBoolean(false)

    /**
     * The socket whose failed send has already been given its one retry - see [flush]. A socket rather
     * than a flag, so that a failure on a line that then dropped does not cost the next line its own
     * retry. Only read and written inside [flush], under its lock.
     */
    private var retriedSocket: WebSocket? = null

    private val socket = AtomicReference<WebSocket?>(null)

    private val running = AtomicBoolean(false)

    /** The last frame received: the heartbeat is measured from it rather than from a timer of its own. */
    @Volatile
    private var lastHeard = 0L

    /** When the line in hand came up - see [checkAlive] for the only thing it is used for. */
    @Volatile
    private var connectedAt = 0L

    /**
     * Frames arrive in pieces. A websocket message can be split across several callbacks, and putting
     * an envelope together out of them is the receiver's job, not the sender's.
     */
    private var partial = ByteArray(0)

    @Volatile
    var state: State = State.IDLE
        private set

    fun start() {
        if (!running.compareAndSet(false, true)) return
        connect()
    }

    fun stop() {
        running.set(false)
        socket.getAndSet(null)?.sendClose(WebSocket.NORMAL_CLOSURE, "stopping")
        move(State.IDLE)
    }

    /**
     * Send what is waiting.
     *
     * The JDK's client refuses a second send before the first has completed - "Send pending" - so
     * everything goes through this one place rather than from whichever thread produced the frame.
     *
     * No more than the budget allows (see SendBudget): what is left stays in the queue, and one flush
     * is scheduled for when there is room again, rather than leaving it to the heartbeat twenty seconds
     * away or to whatever happens to be sent next.
     */
    @Synchronized
    fun flush(resyncFrame: (String) -> ByteArray?) {
        val live = socket.get() ?: return

        // Asked for no more than is waiting: credit taken and not used is not given back.
        val waitingNow = outbox.waiting()
        if (waitingNow == 0) {
            return
        }

        val allowed = budget.take(minOf(waitingNow, FLUSH_BATCH))
        if (allowed <= 0) {
            flushLater(resyncFrame)
            return
        }

        val waiting = outbox.drain(resyncFrame, allowed)

        for ((index, item) in waiting.withIndex()) {
            // A frame over the ceiling is one the relay will refuse anyway, and now that it refuses by
            // closing the socket rather than by dropping the message, sending it would cost every
            // device on this line a reconnect. Dropped here, the outcome is the one it always was -
            // that frame does not arrive - minus the collateral.
            if (item.frame.size > MAX_FRAME_BYTES) {
                thisLogger().info("A frame of ${item.frame.size} bytes is over what the relay takes - dropped")
                continue
            }

            runCatching { live.sendBinary(ByteBuffer.wrap(item.frame), true).join() }
                .onFailure {
                    thisLogger().info("The relay would not take a frame: ${it.message}")

                    // Everything from the one that failed onwards goes back rather than out of
                    // existence. The queue was already emptied to build this list, so an early return
                    // used to throw the rest of it away in silence - and the ordinary cause is not a
                    // dead line at all but a send that overlapped the heartbeat's ping, which the JDK's
                    // client refuses outright. A conversation quietly missing a minute of itself, on a
                    // connection that never looked broken, is the worst way for this to fail.
                    outbox.putBack(waiting.subList(index, waiting.size))

                    // One retry soon rather than waiting for the heartbeat: a paced catch-up now takes
                    // seconds, and what was given back would otherwise sit for twenty of them with the
                    // phone halfway through a restore. Only one per run of failures - a socket that is
                    // published but refuses every send would otherwise be tried ten times a second
                    // until something noticed it was dead.
                    if (retriedSocket !== live && socket.get() === live && !live.isOutputClosed) {
                        retriedSocket = live
                        flushLater(resyncFrame)
                    }
                    return
                }

            retriedSocket = null

            if (item.kind == RemoteOutbox.Kind.RESYNC) {
                onResyncSent(item.deviceId)
            }
        }

        if (outbox.hasWaiting()) {
            flushLater(resyncFrame)
        }
    }

    /**
     * One flush for when the budget has room again.
     *
     * Not sooner than [FLUSH_PAUSE_MS]: the budget frees a frame every few milliseconds, and a flush
     * per frame would be a thread hop per frame for nothing. A line that is gone by then is simply not
     * flushed - [flush] asks for the socket first.
     */
    private fun flushLater(resyncFrame: (String) -> ByteArray?) {
        if (!flushPending.compareAndSet(false, true)) {
            return
        }

        val pause = maxOf(budget.millisUntilNext(), FLUSH_PAUSE_MS)

        AppExecutorUtil.getAppScheduledExecutorService().schedule(
            {
                flushPending.set(false)
                flush(resyncFrame)
            },
            pause,
            TimeUnit.MILLISECONDS,
        )
    }

    /**
     * The line has been quiet for too long. The JDK's client answers a ping but never sends one, so
     * this is what tells a sleeping socket from a quiet one - after a laptop wakes, the socket is
     * usually dead and nothing has said so.
     */
    fun checkAlive(now: Long) {
        val live = socket.get() ?: return

        // A line that has stood this long is not a fight over the address: whoever took it last time
        // is not taking it now. Counted here rather than at the moment the socket opened, because a
        // connection about to be displaced looks exactly like a healthy one for its first seconds.
        if (connectedAt != 0L && now - connectedAt > STEADY_MS) backoff.heldOn()

        // The JDK's client answers a ping but never sends one, and a relay with nothing to say says
        // nothing - so without this the line would look silent while being perfectly healthy, and get
        // torn down and rebuilt every minute.
        runCatching { live.sendPing(ByteBuffer.allocate(0)) }

        if (lastHeard == 0L || now - lastHeard < SILENCE_MS) return

        thisLogger().info("The relay has been silent for too long - reconnecting")
        runCatching { live.abort() }
        socket.set(null)
        retry(Backoff.Failure.NETWORK)
    }

    private fun connect() {
        if (!running.get()) return

        move(if (backoff.attempts() == 0) State.CONNECTING else state)

        val url = "${relayUrl.trimEnd('/')}/v1/agent?id=${Frame.encodeAddress(address)}"

        runCatching {
            clientOf().newWebSocketBuilder()
                .connectTimeout(Duration.ofSeconds(CONNECT_TIMEOUT_SECONDS))
                .buildAsync(URI(url), Listener())
                .whenComplete { connected, error ->
                    if (error != null) {
                        thisLogger().info("The relay would not connect: ${error.message}")
                        retry(classify(error))
                        return@whenComplete
                    }

                    socket.set(connected)
                    lastHeard = System.currentTimeMillis()
                    connectedAt = lastHeard
                    backoff.succeeded()
                    move(State.CONNECTED)
                }
        }.onFailure { retry(Backoff.Failure.NETWORK) }
    }

    /**
     * Hang up on a relay that is misbehaving.
     *
     * `abort` closes both halves at once and calls nothing back afterwards - no onClose, no onError -
     * so the bookkeeping that those two would have done has to happen here. As the ordinary weather
     * rather than as a refusal: one bad message must not cost somebody their remote access until they
     * notice and switch it back on.
     */
    private fun drop(webSocket: WebSocket) {
        runCatching { webSocket.abort() }
        socket.set(null)
        retry(Backoff.Failure.NETWORK)
    }

    private fun retry(failure: Backoff.Failure) {
        if (!running.get()) return

        val pause = backoff.next(failure)

        if (pause == null) {
            // Trying again would change nothing: the relay looked at the request and said no.
            move(State.REFUSED)
            running.set(false)
            return
        }

        move(if (failure == Backoff.Failure.RELAY) State.RELAY_DOWN else State.RECONNECTING)

        AppExecutorUtil.getAppScheduledExecutorService()
            .schedule({ connect() }, pause, TimeUnit.MILLISECONDS)
    }

    /**
     * What kind of failure this was, as far as an exception says. A refusal on the merits arrives as a
     * close code rather than as an exception, so this side of it is mostly "the network".
     */
    private fun classify(error: Throwable): Backoff.Failure {
        val message = error.message.orEmpty()

        return when {
            message.contains("503") || message.contains("502") || message.contains("500") ->
                Backoff.Failure.RELAY
            else -> Backoff.Failure.NETWORK
        }
    }

    private fun move(next: State) {
        if (state == next) return
        state = next
        // Kept for a debug report as well (see DiagnosticsLog): "the phone stopped seeing this IDE" is
        // almost always a story about this line changing, and only the order of the changes tells it.
        DiagnosticsLog.note(DiagnosticsLog.RELAY, next.name.lowercase())
        onState(next)
    }

    private inner class Listener : WebSocket.Listener {

        override fun onOpen(webSocket: WebSocket) {
            // Whatever the last line left half-said is not the beginning of what this one says.
            partial = ByteArray(0)
            webSocket.request(1)
        }

        override fun onBinary(webSocket: WebSocket, data: ByteBuffer, last: Boolean): CompletionStage<*>? {
            lastHeard = System.currentTimeMillis()

            // Past the ceiling this can no longer become a frame of ours, and waiting for the sender to
            // say it has finished means holding as many bytes as it cares to send. The relay carries
            // this IDE's traffic; it is not trusted with its memory.
            if (partial.size.toLong() + data.remaining() > MAX_FRAME_BYTES) {
                thisLogger().info("The relay sent more than a frame's worth without ending it - dropping the line")
                partial = ByteArray(0)
                drop(webSocket)
                return null
            }

            val chunk = ByteArray(data.remaining()).also { data.get(it) }
            partial = if (partial.isEmpty()) chunk else partial + chunk

            if (last) {
                val whole = partial
                partial = ByteArray(0)

                runCatching { Frame.parse(whole, MAX_FRAME_BYTES) }
                    .onSuccess(onFrame)
                    // The reason, never the frame: a malformed envelope is exactly where the bytes get
                    // attached "just to see", and they are not ours to write down.
                    .onFailure { thisLogger().info("A frame from the relay could not be read: ${it.message}") }
            }

            webSocket.request(1)
            return null
        }

        override fun onPong(webSocket: WebSocket, message: ByteBuffer): CompletionStage<*>? {
            lastHeard = System.currentTimeMillis()
            webSocket.request(1)
            return null
        }

        override fun onClose(webSocket: WebSocket, statusCode: Int, reason: String): CompletionStage<*>? {
            socket.set(null)
            thisLogger().info("The relay closed the line: $statusCode $reason")
            retry(backoff.classify(statusCode, hadHttpResponse = false, reason = reason))
            return null
        }

        override fun onError(webSocket: WebSocket, error: Throwable) {
            socket.set(null)
            thisLogger().info("The line to the relay failed: ${error.message}")
            retry(classify(error))
        }
    }

    companion object {
        private const val CONNECT_TIMEOUT_SECONDS = 15L

        /** Past this much silence the line is treated as dead - see [checkAlive]. */
        const val SILENCE_MS = 45_000L

        /** How long a line has to stand before a displacement counts as a new event rather than a fight. */
        const val STEADY_MS = 60_000L

        /** The shortest wait before a flush the budget held back - see [flushLater]. */
        const val FLUSH_PAUSE_MS = 100L

        /**
         * The most one flush takes from the budget. Credit is taken before the batch goes out, so a batch
         * held up after taking it lands in the relay's next minute on top of that minute's own credit: kept
         * small, that overlap is eighty frames rather than the whole saving (see SendBudget.BURST).
         *
         * A cap on one call, not a gap between calls: another flush can follow at once, so a quiet line can
         * still hand out its whole saving within moments. It makes a single batch smaller - it does not
         * promise the phone, which decrypts out of order against a window of 64 (see accept in
         * webview/src/mobile/link.ts), that frames never arrive close together.
         */
        const val FLUSH_BATCH = 80

        /** The relay's own ceiling is higher; ours is what we are willing to take in. */
        const val MAX_FRAME_BYTES = 256 * 1024
    }
}
