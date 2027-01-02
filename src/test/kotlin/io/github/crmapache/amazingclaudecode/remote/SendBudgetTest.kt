package io.github.crmapache.amazingclaudecode.remote

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * The relay hangs up on a connection that sends more than its limit in a minute, and this IDE's one
 * connection carries every device and project. The budget is what keeps it under.
 */
class SendBudgetTest {

    /** A clock that moves only when told to, in nanoseconds. */
    private class Clock {
        var nanos = 0L

        fun advance(millis: Long) {
            nanos += millis * 1_000_000
        }
    }

    @Test
    fun `it starts with a full burst`() {
        val clock = Clock()
        val budget = SendBudget(perSecond = 10, burst = 5, clock = { clock.nanos })

        assertEquals(0, budget.millisUntilNext())
        assertEquals(5, budget.take(100))
    }

    @Test
    fun `it grants no more than is asked for`() {
        val clock = Clock()
        val budget = SendBudget(perSecond = 10, burst = 5, clock = { clock.nanos })

        assertEquals(2, budget.take(2))
        assertEquals(3, budget.take(100))
    }

    @Test
    fun `spent frames come back at the set pace`() {
        val clock = Clock()
        val budget = SendBudget(perSecond = 10, burst = 5, clock = { clock.nanos })

        budget.take(5)
        assertEquals(0, budget.take(1))
        assertEquals(100, budget.millisUntilNext())

        clock.advance(300)
        assertEquals(3, budget.take(100))
    }

    /** A quiet hour does not buy a flood afterwards: savings stop at the burst. */
    @Test
    fun `savings stop at the burst`() {
        val clock = Clock()
        val budget = SendBudget(perSecond = 10, burst = 5, clock = { clock.nanos })

        clock.advance(3_600_000)

        assertEquals(5, budget.take(100))
    }

    /**
     * The guarantee the whole class is for, with the real numbers: however the frames are asked for, a
     * minute never carries what the relay's default (6000) would hang up on.
     */
    @Test
    fun `a minute of asking for everything stays under the relay's limit`() {
        val clock = Clock()
        val budget = SendBudget(clock = { clock.nanos })
        var sent = 0

        // Asked every 7 ms for a minute, taking everything offered each time.
        repeat(60_000 / 7) {
            sent += budget.take(Int.MAX_VALUE)
            clock.advance(7)
        }

        assertTrue(sent <= SendBudget.BURST + 60 * SendBudget.PER_SECOND, "$sent")
        assertTrue(sent < 6000, "$sent")
        // And it is a pace, not a trickle: most of what was allowed actually went.
        assertTrue(sent > 50 * SendBudget.PER_SECOND, "$sent")
    }
}
