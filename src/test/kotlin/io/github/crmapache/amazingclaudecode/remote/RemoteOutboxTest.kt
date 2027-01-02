package io.github.crmapache.amazingclaudecode.remote

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class RemoteOutboxTest {

    private val phone = "phone"

    private val tablet = "tablet"

    private fun frame(size: Int = 10) = ByteArray(size)

    private fun resync(deviceId: String): ByteArray = "resync-$deviceId".toByteArray()

    private fun RemoteOutbox.words(): List<String> = drain(::resync).map { String(it.frame) }

    @Test
    fun `what went in comes out in order`() {
        val outbox = RemoteOutbox()
        outbox.offer(phone, "first".toByteArray())
        outbox.offer(phone, "second".toByteArray())

        assertEquals(listOf("first", "second"), outbox.words())
    }

    @Test
    fun `draining empties it`() {
        val outbox = RemoteOutbox()
        outbox.offer(phone, frame())

        outbox.drain(::resync)

        assertEquals(0, outbox.size())
    }

    /**
     * The decision this class exists for. Dropping the oldest and carrying on leaves a feed with a hole
     * neither side can see; collapsing says "ask again", and the journal has all of it anyway.
     */
    @Test
    fun `a queue that overflows collapses into one marker`() {
        val outbox = RemoteOutbox(maxFrames = 3)
        repeat(5) { outbox.offer(phone, "frame-$it".toByteArray()) }

        assertTrue(outbox.needsResync(phone))
        assertEquals(listOf("resync-phone"), outbox.words())
    }

    /**
     * The reason the queues are apart at all. A phone in a tunnel used to fill the one queue everybody
     * shared, and the collapse threw away the frames of the laptop on the desk - which had lost nothing
     * and was then told to ask for it again.
     */
    @Test
    fun `one device overflowing leaves the others alone`() {
        val outbox = RemoteOutbox(maxFrames = 2)
        repeat(5) { outbox.offer(phone, frame()) }
        outbox.offer(tablet, "for-the-tablet".toByteArray())

        assertTrue(outbox.needsResync(phone))
        assertFalse(outbox.needsResync(tablet))
        assertTrue(outbox.words().contains("for-the-tablet"))
    }

    /** And the marker that replaced what was thrown away is addressed to the one that lost it. */
    @Test
    fun `the device that lost its frames is the one told to ask again`() {
        val outbox = RemoteOutbox(maxFrames = 2)
        repeat(5) { outbox.offer(phone, frame()) }
        outbox.offer(tablet, frame())

        val notes = outbox.drain(::resync).filter { String(it.frame).startsWith("resync") }

        assertEquals(listOf(phone), notes.map { it.deviceId })
    }

    @Test
    fun `it overflows by weight as well as by count`() {
        val outbox = RemoteOutbox(maxFrames = 1000, maxBytes = 100)
        repeat(3) { outbox.offer(phone, frame(60)) }

        assertTrue(outbox.needsResync(phone))
    }

    /**
     * A night without signal must cost the same memory as a minute without it - that is the whole
     * reason for collapsing rather than trimming.
     */
    @Test
    fun `a very long outage costs no more than a short one`() {
        val outbox = RemoteOutbox(maxFrames = 10)
        repeat(100_000) { outbox.offer(phone, frame(1024)) }

        assertEquals(1, outbox.drain(::resync).size)
    }

    /**
     * A phone that lost its keys can read neither the answers a collapse kept nor the marker: what it
     * waits on is the handshake's answer, and that goes ahead of both.
     */
    @Test
    fun `what jumps the queue goes ahead of a collapse too`() {
        val outbox = RemoteOutbox(maxFrames = 2)
        outbox.offer(phone, "answer".toByteArray(), answer = true)
        outbox.offerUrgent(phone, "handshake".toByteArray())
        repeat(5) { outbox.offer(phone, frame()) }

        assertEquals(listOf("handshake", "answer", "resync-phone"), outbox.words())
    }

    @Test
    fun `what jumps the queue is bounded too`() {
        val outbox = RemoteOutbox()
        repeat(RemoteOutbox.MAX_URGENT + 50) { outbox.offerUrgent(phone, frame()) }

        assertEquals(RemoteOutbox.MAX_URGENT, outbox.size())
    }

    @Test
    fun `a drained marker is not sent twice`() {
        val outbox = RemoteOutbox(maxFrames = 1)
        outbox.offer(phone, frame())
        outbox.offer(phone, frame())

        outbox.drain(::resync)

        assertFalse(outbox.needsResync(phone))
        assertEquals(0, outbox.drain(::resync).size)
    }

    /**
     * The transport hands frames to a socket that can refuse them mid-batch. What it could not send has
     * to come back, in the order it was in: thrown away, it is a conversation quietly missing a minute
     * of itself on a connection that never looked broken.
     */
    @Test
    fun `what could not be sent goes back where it came from`() {
        val outbox = RemoteOutbox()
        outbox.offer(phone, "first".toByteArray())
        outbox.offer(phone, "second".toByteArray())
        outbox.offer(tablet, "third".toByteArray())

        val taken = outbox.drain(::resync)
        outbox.putBack(taken.subList(1, taken.size))

        // Devices take turns in a drain, so the order across them is the drain's own; within a device
        // it is the order the frames were queued in.
        assertEquals("first", String(taken.first().frame))
        assertEquals(taken.drop(1).map { String(it.frame) }, outbox.words())
    }

    @Test
    fun `frames given back still go out before the ones queued after them`() {
        val outbox = RemoteOutbox()
        outbox.offer(phone, "first".toByteArray())

        val taken = outbox.drain(::resync)
        outbox.offer(phone, "later".toByteArray())
        outbox.putBack(taken)

        assertEquals(listOf("first", "later"), outbox.words())
    }

    /** Giving back more than the queue holds is still bounded - it collapses like anything else. */
    @Test
    fun `giving back too much collapses rather than grows`() {
        val outbox = RemoteOutbox(maxFrames = 3)
        repeat(3) { outbox.offer(phone, frame()) }

        val taken = outbox.drain(::resync)
        repeat(3) { outbox.offer(phone, frame()) }
        outbox.putBack(taken)

        assertTrue(outbox.needsResync(phone))
    }

    /** The line paces itself: a drain with a limit takes no more, and the rest waits its turn. */
    @Test
    fun `a limited drain leaves the rest waiting in order`() {
        val outbox = RemoteOutbox()
        repeat(5) { outbox.offer(phone, "frame-$it".toByteArray()) }

        val first = outbox.drain(::resync, limit = 2).map { String(it.frame) }

        assertEquals(listOf("frame-0", "frame-1"), first)
        assertTrue(outbox.hasWaiting())
        assertEquals(listOf("frame-2", "frame-3", "frame-4"), outbox.words())
        assertFalse(outbox.hasWaiting())
    }

    /**
     * With a limit, whole queues one after another would let the first device take every frame while a
     * busy conversation lasts, and the others would wait until their queues collapsed.
     */
    @Test
    fun `a limited drain takes from every device in turn`() {
        val outbox = RemoteOutbox()
        repeat(5) { outbox.offer(phone, "phone-$it".toByteArray()) }
        outbox.offer(tablet, "tablet-0".toByteArray())

        val first = outbox.drain(::resync, limit = 2).map { String(it.frame) }

        assertEquals(listOf("phone-0", "tablet-0"), first)
    }

    /** The turn carries over: drains of one frame each that always began at the top would serve only the top. */
    @Test
    fun `the turn carries over from one drain to the next`() {
        val outbox = RemoteOutbox()
        repeat(3) { outbox.offer(phone, "phone-$it".toByteArray()) }
        repeat(3) { outbox.offer(tablet, "tablet-$it".toByteArray()) }

        val taken = (1..4).map { outbox.drain(::resync, limit = 1).single().deviceId }

        assertEquals(listOf(phone, tablet, phone, tablet), taken)
    }

    /** What jumps the queue and the marker keep their place ahead of the feed when only part of it goes. */
    @Test
    fun `a limited drain still starts with what jumps the queue and the marker`() {
        val outbox = RemoteOutbox(maxFrames = 2)
        repeat(5) { outbox.offer(phone, frame()) }
        outbox.offerUrgent(phone, "handshake".toByteArray())

        assertEquals(listOf("handshake"), outbox.drain(::resync, limit = 1).map { String(it.frame) })
        assertEquals(listOf("resync-phone"), outbox.drain(::resync, limit = 1).map { String(it.frame) })

        // Queued once the marker is out - while it waits, the collapsed queue takes no feed.
        outbox.offer(phone, "after".toByteArray())

        assertEquals(listOf("after"), outbox.words())
    }

    /** A collapse waiting to be told is something waiting, even with no frames behind it. */
    @Test
    fun `a pending marker counts as waiting`() {
        val outbox = RemoteOutbox(maxFrames = 1)
        repeat(3) { outbox.offer(phone, frame()) }

        assertEquals(0, outbox.size())
        assertTrue(outbox.hasWaiting())
        assertEquals(1, outbox.waiting())
    }

    /** Given back as a feed frame, one that jumped the queue would go out after those still waiting. */
    @Test
    fun `what jumped the queue keeps its place when given back`() {
        val outbox = RemoteOutbox()
        outbox.offerUrgent(phone, "first-urgent".toByteArray())
        outbox.offerUrgent(phone, "second-urgent".toByteArray())
        outbox.offer(phone, "feed".toByteArray())

        outbox.putBack(outbox.drain(::resync, limit = 1))

        assertEquals(listOf("first-urgent", "second-urgent", "feed"), outbox.words())
    }

    /** And it survives a collapse, as it would have had it never left. */
    @Test
    fun `what jumped the queue survives a collapse when given back`() {
        val outbox = RemoteOutbox(maxFrames = 2)
        outbox.offerUrgent(phone, "handshake".toByteArray())

        val taken = outbox.drain(::resync, limit = 1)
        repeat(5) { outbox.offer(phone, frame()) }
        outbox.putBack(taken)

        assertEquals(listOf("handshake", "resync-phone"), outbox.words())
    }

    /**
     * A marker given back is a collapse again, not a frame: the queue must not start filling with the
     * feed the marker is there to replace.
     */
    @Test
    fun `a marker given back is a collapse again`() {
        val outbox = RemoteOutbox(maxFrames = 1)
        repeat(3) { outbox.offer(phone, frame()) }

        outbox.putBack(outbox.drain(::resync, limit = 1))
        outbox.offer(phone, "meanwhile".toByteArray())

        assertTrue(outbox.needsResync(phone))
        assertEquals(listOf("resync-phone"), outbox.words())
    }

    /**
     * The device whose turn is next can run dry in the same drain and go; the turn passes to the next
     * one still waiting, not back to the top of the map.
     */
    @Test
    fun `the turn skips a device that ran dry`() {
        val laptop = "laptop"
        val outbox = RemoteOutbox()
        repeat(3) { outbox.offer(phone, frame()) }
        outbox.offer(tablet, frame())
        repeat(3) { outbox.offer(laptop, frame()) }

        // phone, tablet (now dry), laptop, then phone again - which leaves the tablet as next in line.
        outbox.drain(::resync, limit = 4)

        assertEquals(laptop, outbox.drain(::resync, limit = 1).single().deviceId)
    }

    /**
     * The outbox outlives the link. A send failing on a link that was already stopped must not put its
     * frames - or, as a marker, a collapse - into the queue the next link is filling.
     */
    @Test
    fun `nothing taken before a clear comes back after it`() {
        val outbox = RemoteOutbox(maxFrames = 1)
        repeat(3) { outbox.offer(phone, frame()) }
        val taken = outbox.drain(::resync, limit = 1)

        outbox.clear()
        outbox.offer(phone, "new-line".toByteArray())
        outbox.putBack(taken)

        assertFalse(outbox.needsResync(phone))
        assertEquals(listOf("new-line"), outbox.words())
    }

    /**
     * The marker recovers the conversation and nothing else. An answer swept away with the feed - a
     * project opened, a page of history - left the screen that asked waiting for good.
     */
    @Test
    fun `a collapse keeps the answers in order and sends them before the marker`() {
        val outbox = RemoteOutbox(maxFrames = 3)
        outbox.offer(phone, "feed-0".toByteArray())
        outbox.offer(phone, "opened".toByteArray(), answer = true)
        outbox.offer(phone, "feed-1".toByteArray())
        outbox.offer(phone, "history".toByteArray(), answer = true)

        assertTrue(outbox.needsResync(phone))
        assertEquals(listOf("opened", "history", "resync-phone"), outbox.words())
    }

    /** Nobody can ask for an answer again, so a collapsed queue still takes one - and only answers. */
    @Test
    fun `a collapsed queue still takes answers but not the feed`() {
        val outbox = RemoteOutbox(maxFrames = 1)
        repeat(3) { outbox.offer(phone, frame()) }

        outbox.offer(phone, "later-feed".toByteArray())
        outbox.offer(phone, "later-answer".toByteArray(), answer = true)

        assertEquals(listOf("later-answer", "resync-phone"), outbox.words())
    }

    /** Uncollapsed, an answer is just another frame in its place - it does not jump the queue. */
    @Test
    fun `an answer keeps its place in a healthy queue`() {
        val outbox = RemoteOutbox()
        outbox.offer(phone, "feed".toByteArray())
        outbox.offer(phone, "answer".toByteArray(), answer = true)

        val taken = outbox.drain(::resync)

        assertEquals(listOf("feed", "answer"), taken.map { String(it.frame) })
        assertEquals(listOf(RemoteOutbox.Kind.FRAME, RemoteOutbox.Kind.ANSWER), taken.map { it.kind })
    }

    /** Bounded like everything else here, by count and by weight, and the oldest answers go first. */
    @Test
    fun `the answers a collapsed queue keeps are bounded`() {
        val byCount = RemoteOutbox(maxFrames = 1)
        repeat(3) { byCount.offer(phone, frame()) }
        repeat(RemoteOutbox.MAX_ANSWERS + 5) { byCount.offer(phone, "answer-$it".toByteArray(), answer = true) }

        val kept = byCount.words().dropLast(1)
        assertEquals(RemoteOutbox.MAX_ANSWERS, kept.size)
        assertEquals("answer-5", kept.first())

        val byWeight = RemoteOutbox(maxFrames = 1)
        repeat(3) { byWeight.offer(phone, frame()) }
        repeat(10) { byWeight.offer(phone, frame(RelayLink.MAX_FRAME_BYTES), answer = true) }

        assertEquals(RemoteOutbox.MAX_ANSWER_BYTES / RelayLink.MAX_FRAME_BYTES, byWeight.size())
    }

    /** An answer that failed to go out goes back as an answer - kept even by a queue that has collapsed. */
    @Test
    fun `an answer given back survives the collapse it comes back to`() {
        val outbox = RemoteOutbox(maxFrames = 2)
        outbox.offer(phone, "opened".toByteArray(), answer = true)

        val taken = outbox.drain(::resync, limit = 1)
        repeat(5) { outbox.offer(phone, frame()) }
        outbox.putBack(taken)

        assertEquals(listOf("opened", "resync-phone"), outbox.words())
    }

    /**
     * A steady stream of answers must not hold the marker back for ever. The first drain after the
     * collapse fixes the order: what was queued before goes first, the marker next, the rest after it.
     */
    @Test
    fun `answers arriving after the marker is sealed wait behind it`() {
        // Room for the answers that follow, so the one collapse is the one made on purpose here.
        val outbox = RemoteOutbox(maxFrames = 3)
        outbox.offer(phone, "before".toByteArray(), answer = true)
        repeat(4) { outbox.offer(phone, frame()) }
        assertTrue(outbox.needsResync(phone))

        val sent = ArrayList<String>()
        repeat(4) {
            outbox.offer(phone, "during-$it".toByteArray(), answer = true)
            sent += outbox.drain(::resync, limit = 1).map { String(it.frame) }
        }
        sent += outbox.words()

        assertEquals(listOf("before", "during-0", "resync-phone", "during-1", "during-2", "during-3"), sent)
    }

    /** The marker given back is the one sealed, not a second one - the answers ahead of it were sealed before it. */
    @Test
    fun `a marker given back is not sealed again`() {
        val outbox = RemoteOutbox(maxFrames = 1)
        repeat(3) { outbox.offer(phone, frame()) }
        var sealed = 0
        val counting = { _: String -> "marker-${++sealed}".toByteArray() }

        outbox.putBack(outbox.drain(counting, limit = 1))

        assertEquals(listOf("marker-1"), outbox.drain(counting).map { String(it.frame) })
        assertEquals(1, sealed)
    }

    /**
     * Letting a device go: what waited for it is dropped, the farewell is the one frame left, and a batch
     * taken for it before cannot come back in front of the farewell after a failed send.
     */
    @Test
    fun `a retired device is sent its farewell and nothing taken before`() {
        val outbox = RemoteOutbox()
        outbox.offer(phone, "taken".toByteArray(), answer = true)
        outbox.offer(phone, "waiting".toByteArray())
        val taken = outbox.drain(::resync, limit = 1)

        outbox.retire(phone) { "farewell".toByteArray() }
        outbox.putBack(taken)

        assertEquals(listOf("farewell"), outbox.words())
    }

    /** A push sealed after the farewell has nothing to seal with, and the farewell stays the last frame. */
    @Test
    fun `nothing jumps in after a farewell once the keys are gone`() {
        val outbox = RemoteOutbox()
        var keys = true

        outbox.retire(phone) { keys = false; "farewell".toByteArray() }
        val pushed = outbox.offerUrgentSealed(phone) { if (keys) "push".toByteArray() else null }

        assertFalse(pushed)
        assertEquals(listOf("farewell"), outbox.words())
    }

    /** Feed for a collapsed queue would only be thrown away, so it is not even sealed - no cipher, no counter. */
    @Test
    fun `feed for a collapsed queue is not sealed at all`() {
        val outbox = RemoteOutbox(maxFrames = 1)
        repeat(3) { outbox.offer(phone, frame()) }
        var sealed = 0

        assertTrue(outbox.offerSealed(phone) { sealed++; frame() })
        assertTrue(outbox.offerSealed(phone, answer = true) { sealed++; "answer".toByteArray() })

        assertEquals(1, sealed)
    }

    /** The ceiling holds for frames that jump the queue as well. */
    @Test
    fun `a frame over the relay's ceiling does not jump the queue either`() {
        val outbox = RemoteOutbox()
        outbox.offerUrgent(phone, frame(RelayLink.MAX_FRAME_BYTES + 1))

        assertEquals(0, outbox.size())
    }

    /** A sealed marker that failed to go out goes back with the answers that were in front of it. */
    @Test
    fun `a marker given back keeps the answers ahead of it in front`() {
        val outbox = RemoteOutbox(maxFrames = 1)
        outbox.offer(phone, "before".toByteArray(), answer = true)
        repeat(3) { outbox.offer(phone, frame()) }

        val taken = outbox.drain(::resync, limit = 2)
        outbox.offer(phone, "after".toByteArray(), answer = true)
        outbox.putBack(taken)

        assertEquals(listOf("before", "resync-phone", "after"), outbox.words())
    }

    /** One batch can hold answers from both sides of the marker, and each goes back to its own side. */
    @Test
    fun `answers from both sides of a marker are given back around it`() {
        val outbox = RemoteOutbox(maxFrames = 3)
        outbox.offer(phone, "gone".toByteArray(), answer = true)
        outbox.offer(phone, "before".toByteArray(), answer = true)
        repeat(4) { outbox.offer(phone, frame()) }

        // The first drain seals the marker, so the answer queued next belongs behind it.
        outbox.drain(::resync, limit = 1)
        outbox.offer(phone, "after".toByteArray(), answer = true)
        outbox.putBack(outbox.drain(::resync, limit = 3))

        assertEquals(listOf("before", "resync-phone", "after"), outbox.words())
    }

    /** The bound can drop an answer from ahead of a sealed marker; those behind it must not move up. */
    @Test
    fun `dropping an answer ahead of a sealed marker leaves the rest behind it`() {
        val outbox = RemoteOutbox(maxFrames = 3)
        outbox.offer(phone, "gone".toByteArray(), answer = true)
        outbox.offer(phone, "dropped".toByteArray(), answer = true)
        repeat(4) { outbox.offer(phone, frame()) }
        outbox.drain(::resync, limit = 1)

        repeat(RemoteOutbox.MAX_ANSWERS) { outbox.offer(phone, "after-$it".toByteArray(), answer = true) }

        assertEquals(listOf("resync-phone", "after-0"), outbox.words().take(2))
    }

    /** A frame the relay would never take is not kept - least of all as an answer pushing others out. */
    @Test
    fun `a frame over the relay's ceiling is not queued`() {
        val outbox = RemoteOutbox()
        outbox.offer(phone, frame(RelayLink.MAX_FRAME_BYTES + 1), answer = true)

        assertEquals(0, outbox.size())
    }

    /** Nothing to seal with is nothing queued, and the caller is told. */
    @Test
    fun `sealing and queueing are one step`() {
        val outbox = RemoteOutbox()

        assertTrue(outbox.offerSealed(phone, answer = true) { "sealed".toByteArray() })
        assertFalse(outbox.offerSealed(phone) { null })

        val taken = outbox.drain(::resync)
        assertEquals(listOf("sealed"), taken.map { String(it.frame) })
        assertEquals(RemoteOutbox.Kind.ANSWER, taken.single().kind)
    }

    /** A revoked device is not worth holding frames for: nothing there can open them any more. */
    @Test
    fun `forgetting a device drops what was on its way`() {
        val outbox = RemoteOutbox()
        outbox.offer(phone, frame())
        outbox.offer(tablet, "for-the-tablet".toByteArray())

        outbox.forget(phone)

        assertEquals(listOf("for-the-tablet"), outbox.words())
    }
}
