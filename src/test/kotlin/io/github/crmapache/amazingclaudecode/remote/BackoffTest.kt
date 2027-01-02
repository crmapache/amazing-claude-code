package io.github.crmapache.amazingclaudecode.remote

import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Three kinds of failure, three behaviours. Collapsing them into one retry loop shows up twice: an IDE
 * hammering a relay that is deliberately refusing it, and a person staring at "reconnecting…" when the
 * true answer is "this plugin is too old and always will be".
 */
class BackoffTest {

    /** A fixed source of randomness, so the jitter can be reasoned about rather than guessed at. */
    private fun backoff() = Backoff(Random(1))

    @Test
    fun `the pause grows with the attempts`() {
        val backoff = backoff()

        val first = backoff.next(Backoff.Failure.NETWORK)!!
        val second = backoff.next(Backoff.Failure.NETWORK)!!
        val third = backoff.next(Backoff.Failure.NETWORK)!!

        assertTrue(first < second && second < third, "$first then $second then $third")
    }

    @Test
    fun `a blinking network is retried for a minute at most`() {
        val backoff = backoff()
        repeat(30) { backoff.next(Backoff.Failure.NETWORK) }

        val pause = backoff.next(Backoff.Failure.NETWORK)!!

        assertTrue(pause <= Backoff.NETWORK_CEILING_MS, "$pause")
    }

    /** Hammering a struggling server is how a bad minute becomes a bad hour. */
    @Test
    fun `a relay that is unwell is left alone for longer`() {
        val network = backoff()
        val relay = backoff()
        repeat(30) {
            network.next(Backoff.Failure.NETWORK)
            relay.next(Backoff.Failure.RELAY)
        }

        assertTrue(relay.next(Backoff.Failure.RELAY)!! > network.next(Backoff.Failure.NETWORK)!!)
    }

    /** Retrying changes nothing when the server has looked at the request and said no. */
    @Test
    fun `a refusal on the merits stops the retrying`() {
        assertNull(backoff().next(Backoff.Failure.FATAL))
    }

    @Test
    fun `a connection that held resets the count`() {
        val backoff = backoff()
        repeat(5) { backoff.next(Backoff.Failure.NETWORK) }

        backoff.succeeded()

        assertEquals(0, backoff.attempts())
        assertTrue(backoff.next(Backoff.Failure.NETWORK)!! < 2 * Backoff.BASE_MS)
    }

    /**
     * Without jitter every IDE that lost the same relay comes back at the same instant and knocks it
     * over again the moment it recovers.
     */
    @Test
    fun `two agents do not come back at the same instant`() {
        val pauses = (1..20).map { seed ->
            Backoff(Random(seed.toLong())).let { backoff ->
                repeat(3) { backoff.next(Backoff.Failure.NETWORK) }
                backoff.next(Backoff.Failure.NETWORK)!!
            }
        }

        assertTrue(pauses.distinct().size > 1, "all equal: $pauses")
    }

    @Test
    fun `the relay's own refusals are read as final`() {
        val backoff = backoff()

        for (code in Backoff.FATAL_CODES) {
            assertEquals(Backoff.Failure.FATAL, backoff.classify(code, hadHttpResponse = false))
        }
    }

    /**
     * Being displaced is not a refusal on the merits: the address travels in the QR code and the relay
     * sees it on every connect, so anybody who learned it can take this line away. Treating one such
     * frame as final meant a stranger could switch somebody's remote access off until they noticed.
     */
    @Test
    fun `being displaced is retried, and not forever`() {
        val backoff = backoff()

        assertEquals(Backoff.Failure.DISPLACED, backoff.classify(Backoff.DISPLACED, hadHttpResponse = false))

        repeat(Backoff.DISPLACED_LIMIT) {
            assertNotNull(backoff.next(Backoff.Failure.DISPLACED), "gave up after $it")
        }

        // Two IDEs started from one configuration take each other's place in turn, and the honest end
        // of that is to stop rather than to churn.
        assertNull(backoff.next(Backoff.Failure.DISPLACED))
    }

    @Test
    fun `a line that stood counts a later displacement as a new event`() {
        val backoff = backoff()
        repeat(Backoff.DISPLACED_LIMIT) { backoff.next(Backoff.Failure.DISPLACED) }

        backoff.heldOn()

        assertNotNull(backoff.next(Backoff.Failure.DISPLACED))
    }

    /**
     * Deliberately not part of `succeeded`, which is called the instant a socket opens - before whoever
     * is taking this address has had time to take it again.
     */
    @Test
    fun `a socket that merely opened does not count as one that stood`() {
        val backoff = backoff()
        repeat(Backoff.DISPLACED_LIMIT) { backoff.next(Backoff.Failure.DISPLACED) }

        backoff.succeeded()

        assertNull(backoff.next(Backoff.Failure.DISPLACED))
    }

    /**
     * The relay closes a line over its rate with the same code as a wrong version. Read as final, a
     * phone watching a few busy conversations switched remote access off until somebody noticed and
     * switched it back on - seven times in two months on one machine.
     */
    @Test
    fun `a line over the relay's rate is retried rather than refused`() {
        val backoff = backoff()

        // The relay's own words (relay/src/server.ts) rather than this class's constants, so that a slip
        // in either is caught here.
        val failure = backoff.classify(4002, hadHttpResponse = false, reason = "too many frames")

        assertEquals(Backoff.Failure.RATE_LIMITED, failure)
        assertNotNull(backoff.next(failure))
    }

    /**
     * A newer relay says the same with the standard "try again later": still the rate limit, and still a
     * minute's pause rather than the backoff of a relay that is down.
     */
    @Test
    fun `a newer relay's try-again-later over its rate is the same limit`() {
        val backoff = backoff()

        assertEquals(Backoff.Failure.RATE_LIMITED, backoff.classify(1013, hadHttpResponse = false, reason = "too many frames"))
        // Without the reason it is still a relay asking to be left alone, as before.
        assertEquals(Backoff.Failure.RELAY, backoff.classify(1013, hadHttpResponse = false))
        assertEquals(Backoff.Failure.RELAY, backoff.classify(1013, hadHttpResponse = false, reason = "restarting"))
    }

    /** Only that exact reason: any other 4002 is still a version this relay does not speak. */
    @Test
    fun `every other use of the shared code is still final`() {
        val backoff = backoff()

        assertEquals(Backoff.Failure.FATAL, backoff.classify(4002, hadHttpResponse = false))
        assertEquals(Backoff.Failure.FATAL, backoff.classify(4002, hadHttpResponse = false, reason = "frames are binary"))
        assertEquals(
            Backoff.Failure.FATAL,
            backoff.classify(4001, hadHttpResponse = false, reason = Backoff.RATE_LIMITED_REASON),
        )
    }

    /**
     * Coming straight back would bring the line into the same traffic, and a socket that opens resets
     * the ordinary count to a second - so the pause is the relay's minute every time, not a growing one
     * that starts again from nothing.
     */
    @Test
    fun `a line over its rate waits about a minute every time`() {
        val backoff = backoff()
        val low = Backoff.RATE_LIMITED_PAUSE_MS * 3 / 4
        val high = Backoff.RATE_LIMITED_PAUSE_MS * 5 / 4

        // Started from a count that is not zero, so that both growing it and resetting it would show.
        repeat(3) { backoff.next(Backoff.Failure.NETWORK) }

        repeat(10) {
            val pause = backoff.next(Backoff.Failure.RATE_LIMITED)!!
            assertTrue(pause in low..high, "$pause")
            assertEquals(3, backoff.attempts())
        }
    }

    @Test
    fun `a server error is read as the relay being unwell`() {
        val backoff = backoff()

        assertEquals(Backoff.Failure.RELAY, backoff.classify(1006, hadHttpResponse = true, httpStatus = 503))
        assertEquals(Backoff.Failure.RELAY, backoff.classify(1006, hadHttpResponse = true, httpStatus = 429))
        assertEquals(Backoff.Failure.RELAY, backoff.classify(Backoff.TRY_AGAIN_LATER, hadHttpResponse = false))
    }

    @Test
    fun `a socket that simply died is read as the network`() {
        val backoff = backoff()

        assertEquals(Backoff.Failure.NETWORK, backoff.classify(1006, hadHttpResponse = false))
        assertNotNull(backoff.next(backoff.classify(1006, hadHttpResponse = false)))
    }
}
