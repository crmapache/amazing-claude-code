package io.github.crmapache.amazingclaudecode.remote

import com.intellij.openapi.diagnostic.thisLogger
import java.util.ArrayDeque

/**
 * What is waiting to go out while there is nothing to send it over.
 *
 * A phone's connection breaks constantly - a lift, a tunnel, a laptop asleep - and the events do not
 * stop for it. Something has to hold them, and it has to hold them without letting a night without
 * signal turn into a gigabyte of heap in someone's IDE.
 *
 * The interesting decision is what happens when it fills up. Dropping the oldest and carrying on
 * produces a feed with a hole in it that neither side can see. So instead the queue collapses into a
 * single marker meaning "ask again from your last number": the client then catches up from the
 * journal, which has all of it anyway, and the memory this can hold is bounded by construction rather
 * than by how long the network was down.
 *
 * A QUEUE PER DEVICE, which is the part that had to change. One queue meant one fate: a phone in a
 * tunnel filled the queue that belonged to everybody, and the collapse threw away the frames of the
 * laptop sitting on the desk with a perfectly good connection - and told it to ask again for a feed it
 * had never lost. With a conversation open in three places that stopped being an edge case and became
 * the ordinary day. The ceilings are per device for the same reason: what one device may cost this
 * IDE's memory should not depend on how many others are paired.
 */
internal class RemoteOutbox(
    private val maxFrames: Int = MAX_FRAMES,
    private val maxBytes: Int = MAX_BYTES,
) {

    /**
     * One frame and who it is for, so that what could not be sent goes back where it came from - and
     * as what it was: an answer or a marker given back as an ordinary frame would lose its place ahead
     * of the feed, and could be swept away by the next collapse.
     *
     * [generation] and [retired] are the outbox's and the device's at the moment it was taken - see
     * [putBack].
     */
    class Sent(val deviceId: String, val frame: ByteArray, val kind: Kind, val generation: Int, val retired: Int)

    enum class Kind {
        /** The collapse marker - see [drain]. */
        RESYNC,

        /** Jumps the queue - see [offerUrgent]. */
        URGENT,

        /** An answer that cannot be asked for again, in its place in the queue - see [offer]. */
        ANSWER,

        /** The feed. */
        FRAME,
    }

    /** A frame in the queue, and whether it is an answer a collapse must keep (see [offer]). */
    private class Entry(val frame: ByteArray, val answer: Boolean)

    private class Queue {
        val frames = ArrayDeque<Entry>()

        var bytes = 0

        /** Set when this queue collapsed: the marker goes out, after the answers it kept (see [takeOne]). */
        var resyncNeeded = false

        /**
         * The marker, once sealed - on the first drain after the collapse that gets past what jumps the
         * queue - and until it goes out. Sealed then rather than when it is sent, because that moment is
         * the boundary: everything queued until then was sealed before it and goes before it, everything
         * after goes after.
         */
        var marker: ByteArray? = null

        /** How many of the answers at the front of [frames] were queued before [marker] was sealed. */
        var answersAhead = 0

        /**
         * What goes ahead of everything else: a frame in the open, a push, a revocation's farewell. Not
         * part of the feed, and not swept away with it.
         */
        val urgent = ArrayDeque<ByteArray>()

        fun isEmpty(): Boolean = frames.isEmpty() && urgent.isEmpty() && !resyncNeeded
    }

    private val devices = LinkedHashMap<String, Queue>()

    /** Whose turn it is at the start of the next drain - see [drain]. */
    private var nextUp: String? = null

    /** Moved on by every [clear], so that a batch taken before it can be told apart - see [putBack]. */
    private var generation = 0

    /**
     * The same for one device, moved on by [forget]: a batch taken before a device was let go of must
     * not put its frames back in front of the farewell (see [retire]), nor in front of what is sealed with
     * newer keys. Only devices ever forgotten have a row, and [clear] empties it.
     */
    private val retirements = HashMap<String, Int>()

    /**
     * A frame for this device, in its turn.
     *
     * [answer] marks what the journal cannot give back: the answer to something the device asked - a
     * project opened, a page of history, a command's output, the outcome of an action on the MCP or
     * accounts screen. The marker a collapse leaves behind recovers the conversation and nothing else,
     * so an answer swept away with the feed left the screen that asked waiting for good. The line now
     * paces itself (see SendBudget), so a queue can collapse on a perfectly healthy connection, and
     * that stopped being only a night without signal.
     *
     * An answer stays where it was put rather than jumping the queue: it was sealed after the frames in
     * front of it, and the phone refuses a frame that arrives 64 counters or more behind the highest it
     * has seen - so the older frames sent after it would be refused instead (see link.ts, accept).
     */
    @Synchronized
    fun offer(deviceId: String, frame: ByteArray, answer: Boolean = false) {
        // Over the relay's ceiling it will never go out (see RelayLink.flush), and kept as an answer it
        // would only push real answers out of their bound.
        if (frame.size > RelayLink.MAX_FRAME_BYTES) {
            thisLogger().info("A frame of ${frame.size} bytes is over what the relay takes - not queued")
            return
        }

        val queue = devices.getOrPut(deviceId) { Queue() }

        // Once it has collapsed there is nothing to gain by filling it again with the feed: this device
        // will be told to ask from its last number, and the journal answers that. Carrying on queueing
        // would put the memory straight back that the collapse just gave up. An answer is the exception -
        // nobody can ask for it again - and is kept within its own bound.
        if (queue.resyncNeeded) {
            if (answer) {
                add(queue, Entry(frame, answer = true))
                trimAnswers(queue)
            }
            return
        }

        add(queue, Entry(frame, answer))

        if (queue.frames.size > maxFrames || queue.bytes > maxBytes) collapse(queue)
    }

    /**
     * Seal a frame and queue it as one step - false if there was nothing to seal it with.
     *
     * One step because the order frames are sealed in is the order the phone will take them in: it
     * refuses one that arrives 64 counters or more behind the highest it has seen. Sealed by one thread
     * and queued a moment later, a frame could find the collapse marker - sealed meanwhile, under this
     * lock, on a drain - already ahead of it, and with a catch-up sealing on another thread that moment
     * is enough to be 64 behind. Under the same lock as the marker, the order of the counters and the
     * order of the queue are the same order.
     */
    @Synchronized
    fun offerSealed(deviceId: String, answer: Boolean = false, seal: () -> ByteArray?): Boolean {
        // Feed for a collapsed queue would only be thrown away: not sealed at all, so it costs neither a
        // cipher under this lock nor a counter. True means handled, not necessarily queued.
        if (!answer && devices[deviceId]?.resyncNeeded == true) {
            return true
        }

        val frame = seal() ?: return false
        offer(deviceId, frame, answer)
        return true
    }

    /** [offerSealed] for a frame that jumps the queue - false if there was nothing to seal it with. */
    @Synchronized
    fun offerUrgentSealed(deviceId: String, seal: () -> ByteArray?): Boolean {
        val frame = seal() ?: return false
        offerUrgent(deviceId, frame)
        return true
    }

    @Synchronized
    fun offerUrgent(deviceId: String, frame: ByteArray) {
        // The same ceiling as [offer]: such a frame would never go out.
        if (frame.size > RelayLink.MAX_FRAME_BYTES) {
            thisLogger().info("A frame of ${frame.size} bytes is over what the relay takes - not queued")
            return
        }

        val queue = devices.getOrPut(deviceId) { Queue() }

        // Bounded too, but far smaller: a handshake or a push nobody came back for is worth nothing after
        // a while.
        if (queue.urgent.size >= MAX_URGENT) queue.urgent.removeFirst()
        queue.urgent.addLast(frame)
    }

    /**
     * Up to [limit] frames waiting, oldest first per device; what is taken leaves the queues.
     *
     * [resyncFrame] is asked for only where a queue collapsed, and it is asked per device because the
     * marker has to be sealed and addressed to that one: a frame addressed to nobody is routed nowhere
     * and read by no one, so a collapse used to be silent on both ends.
     *
     * Taken a frame per device in turn rather than one device's whole queue after another: with a
     * [limit] (the line paces itself, see SendBudget) the device first in the map would otherwise take
     * every frame there is while a busy conversation lasts, and the others would wait until their
     * queues collapsed. The turn carries over from one drain to the next ([nextUp]) for the same
     * reason: a drain of one frame at a time that always started at the top would serve only the top.
     * Within a device: what jumps the queue, the answers a collapse kept, the marker, the rest in order.
     */
    @Synchronized
    fun drain(resyncFrame: (String) -> ByteArray?, limit: Int = Int.MAX_VALUE): List<Sent> {
        val out = ArrayList<Sent>()

        val listed = devices.keys.toList()
        val first = listed.indexOf(nextUp).coerceAtLeast(0)
        val order = listed.drop(first) + listed.take(first)

        var took = true

        while (took && out.size < limit) {
            took = false

            for ((index, deviceId) in order.withIndex()) {
                if (out.size >= limit) {
                    break
                }

                val next = takeOne(deviceId, devices.getValue(deviceId), resyncFrame) ?: continue
                out += next
                took = true
                nextUp = order[(index + 1) % order.size]
            }
        }

        // A device with nothing waiting is a row this map does not need: pairing and a revocation both
        // leave addresses behind, and this is where they stop being remembered.
        devices.entries.removeIf { it.value.isEmpty() }

        // The device whose turn is next may have just run dry and gone with the rows above; the turn then
        // passes to the next one still here, rather than back to the top of the map.
        nextUp = nextStillWaiting(order)

        return out
    }

    /** [nextUp], or the first device after it in [order] that still has something waiting. */
    private fun nextStillWaiting(order: List<String>): String? {
        val from = order.indexOf(nextUp)
        if (from < 0) {
            return null
        }

        for (step in order.indices) {
            val deviceId = order[(from + step) % order.size]
            if (devices.containsKey(deviceId)) {
                return deviceId
            }
        }
        return null
    }

    /** Whether anything at all is still waiting - a collapse marker counts. */
    @Synchronized
    fun hasWaiting(): Boolean = devices.values.any { !it.isEmpty() }

    /** How many frames a full drain would give right now, a collapse marker counted as one. */
    @Synchronized
    fun waiting(): Int = devices.values.sumOf { it.frames.size + it.urgent.size + if (it.resyncNeeded) 1 else 0 }

    /**
     * What could not go out after all, back at the front of its own queue.
     *
     * The transport hands a frame to a socket that may refuse it - the JDK's client will not take a
     * second send before the first has finished - and a batch already taken out of here would then be
     * lost with nothing anywhere saying so. That is the shape of the worst kind of defect in this
     * feature: the connection stands, the screen looks alive, and one message of the conversation is
     * simply not on it. Given back, it goes out on the next beat.
     *
     * Each back where it came from ([Sent.kind]). A drain that takes only part of the queue leaves
     * answers behind it, so an answer given back as a feed frame went out after the ones queued later,
     * and a collapse could throw it away. A marker given back is a collapse again rather than a frame:
     * the queue must not start filling with the feed the marker is there to replace. The marker itself is
     * kept, not sealed again - the answers given back with it were sealed before it and go before it.
     *
     * Not across a [clear]: the outbox outlives the link (remote access switched off and on again), and
     * a send still failing on the old one would otherwise put its frames - or, as a marker, a collapse -
     * into the queue of the new one.
     */
    @Synchronized
    fun putBack(given: List<Sent>) {
        val rest = given.filter { it.generation == generation && it.retired == retiredOf(it.deviceId) }

        // The rows are made in the order the frames stood in, and only then filled from the back: the
        // drain takes empty rows away, so filling alone would bring the devices back in reverse.
        for (item in rest) devices.getOrPut(item.deviceId) { Queue() }

        for (item in rest.asReversed()) {
            val queue = devices.getOrPut(item.deviceId) { Queue() }

            when (item.kind) {
                Kind.RESYNC -> {
                    // The sealed marker itself goes back, rather than a collapse that would seal another:
                    // the answers given back with it were sealed before it and still go before it.
                    collapse(queue)
                    queue.marker = item.frame
                    queue.answersAhead = 0
                }

                Kind.URGENT -> {
                    queue.urgent.addFirst(item.frame)
                    // The same bound as offerUrgent, and the same choice: the oldest goes.
                    if (queue.urgent.size > MAX_URGENT) {
                        queue.urgent.removeFirst()
                    }
                }

                Kind.ANSWER -> {
                    queue.frames.addFirst(Entry(item.frame, answer = true))
                    queue.bytes += item.frame.size
                    // At the front, so ahead of a marker already sealed - which it was sealed before. The
                    // walk is from the back: an answer that stood behind the marker in this batch was given
                    // back before the marker was, while there was no marker to be ahead of.
                    if (queue.marker != null) {
                        queue.answersAhead += 1
                    }
                    if (queue.resyncNeeded) {
                        trimAnswers(queue)
                    }
                }

                Kind.FRAME -> {
                    if (queue.resyncNeeded) {
                        continue
                    }
                    queue.frames.addFirst(Entry(item.frame, answer = false))
                    queue.bytes += item.frame.size
                }
            }
        }

        for (queue in devices.values) {
            if (queue.frames.size > maxFrames || queue.bytes > maxBytes) collapse(queue)
        }
    }

    /**
     * A device is gone, or the keys its frames were sealed with are - what was on its way to it is not
     * worth holding, nor worth giving back.
     */
    @Synchronized
    fun forget(deviceId: String) {
        devices.remove(deviceId)
        retirements[deviceId] = retiredOf(deviceId) + 1
    }

    /**
     * Let a device go with one last frame: what was waiting for it dropped, [last] asked for the frame,
     * and that frame queued to jump the feed - as one step.
     *
     * One step under this lock because everything else is sealed under it (see [offerSealed]): [last] is
     * where the caller seals the farewell and closes the device's keys, so nothing can be sealed for it
     * after the farewell, and nothing taken for it before can be given back after (see [forget]).
     */
    @Synchronized
    fun retire(deviceId: String, last: () -> ByteArray?) {
        forget(deviceId)
        val frame = last() ?: return
        offerUrgent(deviceId, frame)
    }

    private fun retiredOf(deviceId: String): Int = retirements[deviceId] ?: 0

    @Synchronized
    fun size(): Int = devices.values.sumOf { it.frames.size + it.urgent.size }

    @Synchronized
    fun needsResync(deviceId: String): Boolean = devices[deviceId]?.resyncNeeded ?: false

    @Synchronized
    fun clear() {
        devices.clear()
        nextUp = null
        generation += 1
        retirements.clear()
    }

    /** The next frame for this device, or null if it has none left. */
    private fun takeOne(deviceId: String, queue: Queue, resyncFrame: (String) -> ByteArray?): Sent? {
        // Ahead of a collapse's answers and marker too: a phone that lost its keys can read none of those,
        // and the handshake's answer is what it waits on. Nothing here counts against the phone's window -
        // a frame in the open has counter zero, a push never reaches the page, and a farewell is queued
        // alone (see [retire]).
        val urgent = queue.urgent.pollFirst()
        if (urgent != null) {
            return Sent(deviceId, urgent, Kind.URGENT, generation, retiredOf(deviceId))
        }

        if (queue.resyncNeeded) {
            // The first drain to get here since the collapse seals the marker, and that fixes the order. The answers
            // already queued were sealed before it and go before it: sent after it they could be refused
            // as too far behind (see [offer]) - the feed the collapse dropped used up counters too. The
            // answers that arrive later were sealed after it and wait behind it, so a steady stream of
            // them cannot hold the marker back for ever.
            if (queue.marker == null) {
                queue.marker = resyncFrame(deviceId)
                queue.answersAhead = queue.frames.size
            }

            val marker = queue.marker
            if (marker == null) {
                // Nothing to seal it with: that device has a handshake to finish first, and that ends in a
                // fresh subscription anyway (see RemoteAgent.resyncFrame).
                queue.resyncNeeded = false
            } else if (queue.answersAhead > 0) {
                queue.answersAhead -= 1
                val kept = queue.frames.pollFirst()
                queue.bytes -= kept.frame.size
                return Sent(deviceId, kept.frame, Kind.ANSWER, generation, retiredOf(deviceId))
            } else {
                queue.marker = null
                queue.resyncNeeded = false
                return Sent(deviceId, marker, Kind.RESYNC, generation, retiredOf(deviceId))
            }
        }

        val entry = queue.frames.pollFirst() ?: return null
        queue.bytes -= entry.frame.size
        val kind = if (entry.answer) Kind.ANSWER else Kind.FRAME
        return Sent(deviceId, entry.frame, kind, generation, retiredOf(deviceId))
    }

    private fun add(queue: Queue, entry: Entry) {
        queue.frames.addLast(entry)
        queue.bytes += entry.frame.size
    }

    /** The feed goes - the journal has it - and the answers stay, in order (see [offer]). */
    private fun collapse(queue: Queue) {
        queue.frames.removeIf { !it.answer }
        queue.bytes = queue.frames.sumOf { it.frame.size }
        queue.resyncNeeded = true
        trimAnswers(queue)
    }

    /**
     * The answers a collapsed queue keeps are bounded too, and the oldest go first: a device that asks
     * and never comes back must not hold this IDE's memory, and of two answers the newer is the one a
     * screen is more likely still waiting on.
     */
    private fun trimAnswers(queue: Queue) {
        var dropped = 0

        while (queue.frames.size > MAX_ANSWERS || queue.bytes > MAX_ANSWER_BYTES) {
            queue.bytes -= queue.frames.removeFirst().frame.size
            // The oldest is the first of those ahead of a sealed marker, if any are.
            if (queue.answersAhead > 0) {
                queue.answersAhead -= 1
            }
            dropped += 1
        }

        if (dropped > 0) {
            thisLogger().info("A collapsed queue was over its bound for answers - $dropped dropped")
        }
    }

    companion object {
        /**
         * Enough to cover a few minutes of a busy turn. Past that, catching up from the journal is both
         * cheaper and more honest than replaying a queue.
         */
        const val MAX_FRAMES = 2000

        const val MAX_BYTES = 8 * 1024 * 1024

        const val MAX_URGENT = 64

        /** How many answers a collapsed queue keeps (see [trimAnswers]). */
        const val MAX_ANSWERS = 64

        /** And how much they may weigh - eight frames at the relay's ceiling. */
        const val MAX_ANSWER_BYTES = 2 * 1024 * 1024
    }
}
