package io.github.crmapache.amazingclaudecode.commit

import com.intellij.openapi.project.Project
import com.intellij.openapi.vcs.FilePath
import git4idea.commands.Git
import git4idea.commands.GitCommand
import git4idea.commands.GitLineHandler
import git4idea.repo.GitRepositoryManager

/**
 * The commit history of a Git repository, asked of the IDE's own Git rather than of whatever `git` the
 * search path holds: it is the executable the person configured, and the one that works from an IDE
 * started from a launcher that never saw their shell's path.
 *
 * Lives in the module that is loaded only when the Git plugin is (acc-git.xml).
 */
internal class GitCommitHistory : CommitHistory {

    override fun recent(project: Project, paths: Collection<FilePath>): List<String>? {
        val manager = GitRepositoryManager.getInstance(project)
        val repositories = paths.mapNotNull { manager.getRepositoryForFileQuick(it) }.distinct()

        // Not Git: another system may answer.
        if (repositories.isEmpty()) return null
        // Several repositories: each has its own manner, and one message cannot follow two.
        val repository = repositories.singleOrNull() ?: return emptyList()
        // Nothing to learn from, and `git log` would only fail.
        if (repository.isFresh) return emptyList()

        val handler = GitLineHandler(project, repository.root, GitCommand.LOG).apply {
            setSilent(true)
            addParameters("-${CommitHistory.COUNT}", "--no-merges", "--format=%B", "-z")
        }
        val result = Git.getInstance().runCommand(handler)
        return if (result.success()) CommitHistory.fromLog(result.outputAsJoinedString) else emptyList()
    }
}
