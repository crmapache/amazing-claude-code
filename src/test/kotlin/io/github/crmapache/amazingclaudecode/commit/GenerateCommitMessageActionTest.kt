package io.github.crmapache.amazingclaudecode.commit

import com.intellij.openapi.actionSystem.ActionPlaces
import com.intellij.openapi.actionSystem.ActionUiKind
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.CommonDataKeys
import com.intellij.openapi.actionSystem.Presentation
import com.intellij.openapi.actionSystem.impl.SimpleDataContext
import com.intellij.openapi.vcs.FilePath
import com.intellij.openapi.vcs.VcsDataKeys
import com.intellij.openapi.vcs.changes.Change
import com.intellij.openapi.vcs.changes.SimpleContentRevision
import com.intellij.testFramework.fixtures.BasePlatformTestCase
import com.intellij.vcs.commit.CommitWorkflowUi
import com.intellij.vcsUtil.VcsUtil
import java.lang.reflect.Proxy

/**
 * When the button is there and when it can be pressed.
 *
 * Not covered here, because a platform test has no Commit window and no plugin.xml: where the button stands,
 * what pressing it does to a real field, and the Claude Code run behind it. Those are seen in the sandbox IDE.
 */
class GenerateCommitMessageActionTest : BasePlatformTestCase() {

    /**
     * A Commit window that knows only what is ticked in it. Everything else it is asked about is a
     * programming error in the action and answers null, which fails the test where it was asked.
     */
    private fun window(changes: List<Change> = emptyList(), untracked: List<FilePath> = emptyList()): CommitWorkflowUi =
        Proxy.newProxyInstance(javaClass.classLoader, arrayOf(CommitWorkflowUi::class.java)) { proxy, method, args ->
            when (method.name) {
                "getIncludedChanges" -> changes
                "getIncludedUnversionedFiles" -> untracked
                "hashCode" -> System.identityHashCode(proxy)
                "equals" -> proxy === args[0]
                "toString" -> "window"
                else -> null
            }
        } as CommitWorkflowUi

    private fun ticked(name: String) =
        Change(null, SimpleContentRevision("x\n", VcsUtil.getFilePath("${project.basePath}/$name", false), "1"))

    private fun update(ui: CommitWorkflowUi?): Presentation {
        val action = GenerateCommitMessageAction()
        val context = SimpleDataContext.builder().add(CommonDataKeys.PROJECT, project)
        if (ui != null) context.add(VcsDataKeys.COMMIT_WORKFLOW_UI, ui)

        val event = AnActionEvent.createEvent(action, context.build(), Presentation(), ActionPlaces.UNKNOWN, ActionUiKind.NONE, null)
        action.update(event)
        return event.presentation
    }

    fun testNotShownWhereThereIsNoCommitWindow() {
        val presentation = update(null)

        assertFalse(presentation.isVisible)
        assertFalse(presentation.isEnabled)
    }

    fun testShownButNotPressableWithNothingTicked() {
        val presentation = update(window())

        assertTrue(presentation.isVisible)
        assertFalse(presentation.isEnabled)
        assertEquals("Generate Commit Message", presentation.text)
        assertTrue(presentation.description, presentation.description.contains("Tick"))
    }

    fun testPressableWithAChangeTicked() {
        val presentation = update(window(changes = listOf(ticked("A.txt"))))

        assertTrue(presentation.isVisible)
        assertTrue(presentation.isEnabled)
        assertEquals("Generate Commit Message", presentation.text)
        assertNotNull(presentation.icon)
    }

    fun testAFileNotYetUnderVersionControlCountsAsTicked() {
        val presentation = update(window(untracked = listOf(VcsUtil.getFilePath("${project.basePath}/New.txt", false))))

        assertTrue(presentation.isEnabled)
    }
}
