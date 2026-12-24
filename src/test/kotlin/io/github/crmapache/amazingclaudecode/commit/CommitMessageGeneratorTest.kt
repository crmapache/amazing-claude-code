package io.github.crmapache.amazingclaudecode.commit

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * The parts of a run that can be told without a model: how a failure is worded for the person, and what
 * cancelling does.
 */
class CommitMessageGeneratorTest {

    @Test
    fun `a timeout is told as one, not as the command line that timed out`() {
        val failure = "claude -p --tools  --model sonnet --system-prompt You write a git commit message timed out."

        assertEquals("Claude did not answer in time.", CommitMessageGenerator.explain(failure))
    }

    @Test
    fun `a failure is told by its first line`() {
        assertEquals("Not logged in", CommitMessageGenerator.explain("\n  Not logged in\nRun claude login to sign in\n"))
    }

    @Test
    fun `a long first line is held to a sentence`() {
        assertEquals("e".repeat(300) + "…", CommitMessageGenerator.explain("e".repeat(1_000)))
    }

    @Test
    fun `a failure of nothing is still a failure`() {
        assertEquals("Claude failed.", CommitMessageGenerator.explain("   \n "))
    }

    @Test
    fun `cancelling a job is final and can be said twice`() {
        val job = CommitMessageGenerator.Job()
        assertFalse(job.cancelled)
        assertFalse(job.indicator.isCanceled)

        job.cancel()
        job.cancel()

        assertTrue(job.cancelled)
        assertTrue(job.indicator.isCanceled)
    }
}
