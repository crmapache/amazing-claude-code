package io.github.crmapache.amazingclaudecode.commit

import com.intellij.icons.AllIcons
import com.intellij.ide.trustedProjects.TrustedProjects
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.Disposable
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.util.IconLoader
import com.intellij.openapi.vcs.VcsDataKeys
import com.intellij.openapi.vcs.changes.CommitExecutor
import com.intellij.util.IconUtil
import com.intellij.vcs.commit.CommitExecutorListener
import com.intellij.vcs.commit.CommitWorkflowUi
import java.util.concurrent.ConcurrentHashMap
import javax.swing.Icon

/**
 * The button on the commit message field: a message for the ticked changes, written by Claude Code in the way
 * the repository words its commits.
 *
 * Two states and one button. At rest it generates; while it generates the field shows the platform's own
 * loading state and the same button stops it. A message already in the field is replaced without asking and
 * comes back with the field's own undo, which is what makes asking unnecessary. Nothing is ever committed:
 * the message is a draft in a field the person is looking at.
 *
 * It is the IDE's own action in the IDE's own group, so the person gives it a key in Settings | Keymap like
 * any other, and gets it in every Commit window - the tool window, the dialog, the staging view - with no
 * code of ours for any of them.
 */
internal class GenerateCommitMessageAction : AnAction(), DumbAware {

    /**
     * On the interface thread because what it asks of the window - the ticked changes - is answered by the
     * tree of the window, which is not for another thread to read.
     */
    override fun getActionUpdateThread(): ActionUpdateThread = ActionUpdateThread.EDT

    override fun update(event: AnActionEvent) {
        val project = event.project
        val ui = event.getData(VcsDataKeys.COMMIT_WORKFLOW_UI)
        if (project == null || ui == null) {
            event.presentation.isEnabledAndVisible = false
            return
        }
        event.presentation.isVisible = true

        if (Runs.isRunning(ui)) {
            event.presentation.icon = AllIcons.Actions.Suspend
            event.presentation.text = "Stop Generating Commit Message"
            event.presentation.description = "Stop writing the commit message"
            event.presentation.isEnabled = true
            return
        }

        event.presentation.icon = idleIcon
        event.presentation.text = "Generate Commit Message"
        when {
            // The diff and the history of a project go to Claude Code: not from one the person has not said
            // they trust.
            !TrustedProjects.isProjectTrusted(project) -> {
                event.presentation.description = "Trust the project to write a commit message with Claude Code"
                event.presentation.isEnabled = false
            }
            !anythingTicked(ui) -> {
                event.presentation.description = "Tick the changes to write a commit message for"
                event.presentation.isEnabled = false
            }
            else -> {
                event.presentation.description = "Write a commit message for the ticked changes with Claude Code"
                event.presentation.isEnabled = true
            }
        }
    }

    override fun actionPerformed(event: AnActionEvent) {
        val project = event.project ?: return
        val ui = event.getData(VcsDataKeys.COMMIT_WORKFLOW_UI) ?: return

        // Pressed again while it writes: that is "stop".
        if (stop(ui)) return
        if (!anythingTicked(ui)) return

        start(project, ui)
    }

    private fun start(project: Project, ui: CommitWorkflowUi) {
        val changes = ui.getIncludedChanges()
        val untracked = ui.getIncludedUnversionedFiles()

        // Whatever ends the run from outside - the window closing, a commit starting - ends it through this.
        val guard = Disposer.newDisposable("Commit message generation")
        Disposer.register(ui, guard)
        Disposer.register(guard, Disposable { Runs.take(ui)?.job?.cancel() })
        ui.addExecutorListener(
            object : CommitExecutorListener {
                override fun executorCalled(executor: CommitExecutor?) {
                    stop(ui)
                }
            },
            guard,
        )

        // The answer changes a document, so it comes back in the modality of the window it was asked from.
        // ModalityState.any() is for painting only: the platform reports a document changed under it as a
        // write-unsafe context.
        val modality = ModalityState.current()
        val run = Run(guard)
        Runs.put(ui, run)
        ui.commitMessageUi.startLoading()

        run.job = CommitMessageGenerator.start(project, changes, untracked) { outcome ->
            ApplicationManager.getApplication().invokeLater({ conclude(project, ui, run, outcome) }, modality)
        }
    }

    /** Ends the run of this window, if there is one, and puts the field back. True when there was one. */
    private fun stop(ui: CommitWorkflowUi): Boolean {
        val run = Runs.take(ui) ?: return false

        run.job?.cancel()
        Disposer.dispose(run.guard)
        if (!Disposer.isDisposed(ui)) ui.commitMessageUi.stopLoading()
        return true
    }

    private fun conclude(project: Project, ui: CommitWorkflowUi, run: Run, outcome: CommitMessageGenerator.Outcome) {
        // Stopped, or the window gone, while the answer was on its way: it belongs to nobody.
        if (!Runs.finish(ui, run)) return
        Disposer.dispose(run.guard)
        if (Disposer.isDisposed(ui)) return

        ui.commitMessageUi.stopLoading()

        when (outcome) {
            is CommitMessageGenerator.Outcome.Message -> {
                // A commit that went through while the model wrote leaves a window with nothing ticked, and
                // a message put there would be the first line of the next commit, about this one.
                if (anythingTicked(ui)) ui.commitMessageUi.setText(outcome.text)
            }
            CommitMessageGenerator.Outcome.OnlyBinary -> tell(
                project,
                "Nothing to read",
                "Only binary files are ticked, so there is no text for Claude to describe.",
                NotificationType.INFORMATION,
            )
            CommitMessageGenerator.Outcome.NothingToDescribe -> tell(
                project,
                "Nothing to read",
                "None of the ticked changes has any text to describe.",
                NotificationType.INFORMATION,
            )
            is CommitMessageGenerator.Outcome.Failed -> tell(
                project,
                "Could not write the commit message",
                "${outcome.reason}\nThe message in the field was left as it was.",
                NotificationType.WARNING,
            )
        }
    }

    private fun anythingTicked(ui: CommitWorkflowUi): Boolean =
        ui.getIncludedChanges().isNotEmpty() || ui.getIncludedUnversionedFiles().isNotEmpty()

    private fun tell(project: Project, title: String, content: String, type: NotificationType) {
        NotificationGroupManager.getInstance()
            .getNotificationGroup(NOTIFICATIONS)
            .createNotification(title, content, type)
            .notify(project)
    }

    private companion object {

        /** The id of the group in plugin.xml: the key the person's notification settings are filed under. */
        const val NOTIFICATIONS = "Amazing Claude Code"

        /**
         * The monogram, at the size of a toolbar button. The icon is drawn for 20 pixels, the size of a tool
         * window's stripe; a toolbar button is 16, and an icon that is too large is drawn over its
         * neighbours.
         */
        val idleIcon: Icon by lazy {
            IconUtil.scale(IconLoader.getIcon("/icons/toolWindow.svg", GenerateCommitMessageAction::class.java), null, 0.8f)
        }
    }
}

/** A run under way in one Commit window. */
private class Run(val guard: Disposable) {
    @Volatile
    var job: CommitMessageGenerator.Job? = null
}

/**
 * The runs under way, one for each Commit window - the window being the thing a run belongs to, not the
 * project, which may have several.
 */
private object Runs {

    private val runs = ConcurrentHashMap<CommitWorkflowUi, Run>()

    fun isRunning(ui: CommitWorkflowUi): Boolean = runs.containsKey(ui)

    fun put(ui: CommitWorkflowUi, run: Run) {
        runs[ui] = run
    }

    /** Takes this window's run out, whichever it is. */
    fun take(ui: CommitWorkflowUi): Run? = runs.remove(ui)

    /**
     * Takes [run] out, but only if it is still the window's: an answer that was queued before the run was
     * stopped must not take out a run that was started after.
     */
    fun finish(ui: CommitWorkflowUi, run: Run): Boolean = runs.remove(ui, run)
}
