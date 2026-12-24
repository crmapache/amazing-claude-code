package io.github.crmapache.amazingclaudecode.commit

import com.intellij.execution.process.ProcessHandler
import com.intellij.openapi.diagnostic.thisLogger
import com.intellij.openapi.progress.EmptyProgressIndicator
import com.intellij.openapi.progress.ProcessCanceledException
import com.intellij.openapi.project.Project
import com.intellij.openapi.vcs.FilePath
import com.intellij.openapi.vcs.changes.Change
import com.intellij.util.concurrency.AppExecutorUtil
import io.github.crmapache.amazingclaudecode.claude.ClaudeCli
import io.github.crmapache.amazingclaudecode.claude.ClaudeExecutable
import io.github.crmapache.amazingclaudecode.claude.OneOffAnswer
import io.github.crmapache.amazingclaudecode.claude.SettingSources
import io.github.crmapache.amazingclaudecode.claude.accounts.ClaudeAccounts
import io.github.crmapache.amazingclaudecode.claude.addIfSupported
import java.util.concurrent.Callable
import java.util.concurrent.Future

/**
 * The button in the Commit window: the ticked changes, and the way the repository words its commits, turned
 * into a message by Claude Code.
 *
 * It is done in a one-off `claude -p` run of its own, exactly as PromptImprover does it and for the same
 * reasons: a message written inside one of the open conversations would land in its transcript as a turn
 * nobody asked for, and would be answered by whatever model and effort that conversation is set to. The run
 * is stripped bare in the same way - each flag below is explained at PromptImprover, where it was measured.
 *
 * Ends only with one of [Outcome], and says nothing at all once [Job.cancel] has been called: a reply that
 * arrives after the person has pressed the button again, or changed the window, belongs to nobody.
 */
internal object CommitMessageGenerator {

    /**
     * Sonnet at the lowest effort, and no fallback model.
     *
     * Writing one message from a diff is not the task that needs the strongest model, and Sonnet answers in
     * a few seconds. A fallback is left out on purpose: the one that exists for an overloaded Sonnet is
     * Haiku, which spent half a minute on a task this small when it was measured for the prompt button - a
     * fallback that outlasts the timeout is not one.
     */
    private const val MODEL = "sonnet"

    /**
     * Longer than a person would wait for a message of a few words, and for the reason given at
     * PromptImprover: this run pays the CLI's start-up before it says a word. The diff itself is capped
     * (see DiffText.BUDGET), so a long wait is not the model working through a big commit.
     */
    private const val TIMEOUT_MS = 45_000

    /** How much of the CLI's own words a notification has room for. */
    private const val ERROR_LIMIT = 300

    sealed interface Outcome {
        class Message(val text: String) : Outcome

        /** Every ticked file is binary: there is no text for a message to be about. */
        data object OnlyBinary : Outcome

        /** Nothing ticked has a text to describe. */
        data object NothingToDescribe : Outcome

        class Failed(val reason: String) : Outcome
    }

    /** A run under way, for whoever may want it ended. */
    class Job {
        @Volatile
        var cancelled = false
            private set

        internal val indicator = EmptyProgressIndicator()

        @Volatile
        internal var process: ProcessHandler? = null

        /**
         * Ends the run and silences it. Safe from any thread and safe to call twice. The model is no longer
         * waited for, the process is killed, and nothing - not even a failure - is reported afterwards.
         */
        fun cancel() {
            cancelled = true
            indicator.cancel()
            process?.destroyProcess()
        }
    }

    /**
     * Starts the run and returns at once. [onOutcome] is called once, on a background thread, unless the
     * job is cancelled first - then never.
     *
     * [changes] and [untracked] are what the Commit window has ticked (see CommitDiff).
     */
    fun start(
        project: Project,
        changes: Collection<Change>,
        untracked: Collection<FilePath>,
        onOutcome: (Outcome) -> Unit,
    ): Job {
        val job = Job()
        AppExecutorUtil.getAppExecutorService().submit {
            run(project, job, changes, untracked) { outcome -> if (!job.cancelled) onOutcome(outcome) }
        }
        return job
    }

    private fun run(
        project: Project,
        job: Job,
        changes: Collection<Change>,
        untracked: Collection<FilePath>,
        finish: (Outcome) -> Unit,
    ) {
        try {
            // The history is a command of its own and the diff is a comparison of files; neither waits for
            // the other, and the pair of them is the whole of the time before the model is asked.
            val paths = changes.mapNotNull { (it.afterRevision ?: it.beforeRevision)?.file } + untracked
            val history = AppExecutorUtil.getAppExecutorService().submit(Callable { recentCommits(project, paths) })

            val collected = CommitDiff.collect(project, job.indicator, changes, untracked)
            when {
                collected.onlyBinary -> return finish(Outcome.OnlyBinary)
                collected.files.isEmpty() -> return finish(Outcome.NothingToDescribe)
            }

            val body = CommitMessagePrompt.body(await(history), collected.render())
            job.indicator.checkCanceled()
            ask(project, job, body, finish)
        } catch (e: ProcessCanceledException) {
            // Reported like any failure, so the field never stays in its loading state: when it was the person
            // who cancelled, finish says nothing anyway.
            finish(Outcome.Failed("Generating the message was interrupted - try again."))
        } catch (e: Throwable) {
            thisLogger().warn("Generating a commit message failed", e)
            finish(Outcome.Failed(e.message ?: "Generating the message failed."))
        }
    }

    private fun ask(project: Project, job: Job, body: String, finish: (Outcome) -> Unit) {
        val executable = ClaudeExecutable.find()
        if (executable == null) {
            finish(Outcome.Failed("Claude Code executable not found."))
            return
        }

        // Without this flag the run is an agent with tools and a permission question nobody can answer.
        if (!ClaudeExecutable.supportsFlag(executable, "--tools")) {
            finish(Outcome.Failed("This needs a newer Claude Code - update it and try again."))
            return
        }

        val args = buildList {
            add("-p")
            add("--tools")
            add("")
            addIfSupported(executable, "--model", MODEL)
            addIfSupported(executable, "--effort", "low")
            addIfSupported(executable, "--system-prompt", CommitMessagePrompt.SYSTEM_PROMPT)
            addIfSupported(executable, "--safe-mode")
            addIfSupported(executable, "--strict-mcp-config")
            addIfSupported(executable, "--no-session-persistence")
            // The run goes where the project's own settings send a conversation: a gateway checked into
            // the repository, which the person has told the panel to ignore, is ignored here too.
            SettingSources.flagValue(SettingSources.of(project))?.let {
                addIfSupported(executable, SettingSources.FLAG, it)
            }
        }

        ClaudeCli.run(
            workingDirectory = project.basePath,
            args = args,
            input = body,
            timeoutMs = TIMEOUT_MS,
            // The account that is current - there is no tab whose account this could be.
            accountId = ClaudeAccounts.getInstance().currentId,
            onStarted = { process ->
                job.process = process
                // Cancelled in the instant between asking and the process existing.
                if (job.cancelled) process.destroyProcess()
            },
            onError = { finish(Outcome.Failed(explain(it))) },
            onResult = { output ->
                finish(CommitMessagePrompt.message(output)?.let(Outcome::Message) ?: Outcome.Failed("Claude returned an empty message."))
            },
        )
    }

    /**
     * The messages, or none: a history that could not be read is no reason to give up on the message. It
     * only means writing it blind.
     */
    private fun recentCommits(project: Project, paths: Collection<FilePath>): List<String> = try {
        CommitHistory.EP.extensionList.firstNotNullOfOrNull { it.recent(project, paths) }.orEmpty()
    } catch (e: ProcessCanceledException) {
        throw e
    } catch (e: Exception) {
        thisLogger().info("Could not read the recent commits: ${e.message}")
        emptyList()
    }

    /** Waits for the history, and takes none if it failed in a way that is not worth the whole run. */
    private fun await(history: Future<List<String>>): List<String> = try {
        history.get()
    } catch (e: Exception) {
        emptyList()
    }

    /**
     * What the person is told of a failure: the CLI's own words reach here as a whole command line and a
     * page of output, and the notification has room for a sentence.
     */
    internal fun explain(failure: String): String = when {
        "timed out" in failure -> "Claude did not answer in time."
        else -> OneOffAnswer.shortError(failure, "Claude failed.", ERROR_LIMIT)
    }
}
