package io.github.crmapache.amazingclaudecode.commit

import com.intellij.openapi.extensions.ExtensionPointName
import com.intellij.openapi.project.Project
import com.intellij.openapi.vcs.FilePath

/**
 * Where the recent commit messages of a repository come from.
 *
 * The messages are what teaches a generated one the repository's own way of writing - its language, its
 * prefixes, how much a body says - so they are worth the trouble of fetching, and they are fetched from
 * the version control system, which this plugin does not depend on. Git is the only one that answers
 * today, from a module that is loaded only when the Git plugin is there (see GitCommitHistory and
 * acc-git.xml): the core of this feature names none of Git's classes, and an IDE where Git is switched off
 * simply generates without history rather than failing to load a class.
 */
interface CommitHistory {

    /**
     * The messages of the latest commits of the repository all of [paths] belong to, newest first - empty
     * when that repository has none or when the paths span several repositories - or null when [paths] are
     * not under this system at all, so that another may answer.
     *
     * Blocking: it runs a command. Never called on the thread of the interface.
     */
    fun recent(project: Project, paths: Collection<FilePath>): List<String>?

    companion object {

        val EP = ExtensionPointName.create<CommitHistory>("io.github.crmapache.amazingclaudecode.commitHistory")

        /** How many commits the model is shown. Enough to show a habit; more is only more to read. */
        const val COUNT = 10

        /**
         * A message longer than this is cut. The habit is in the first lines - a long body of one old
         * commit is not part of it, and ten of them would crowd out the changes the message is about.
         */
        const val MAX_MESSAGE_CHARS = 500

        /**
         * The messages out of what `git log -z --format=%B` printed: each one ends with a NUL, which no
         * message can contain, so they are told apart without guessing where a body stops and the next
         * subject starts.
         */
        fun fromLog(output: String): List<String> = output
            .split('\u0000')
            .map { it.replace("\r\n", "\n").trim() }
            .filter { it.isNotEmpty() }
            .take(COUNT)
            .map(::shorten)

        private fun shorten(message: String): String =
            if (message.length <= MAX_MESSAGE_CHARS) message else message.take(MAX_MESSAGE_CHARS).trimEnd() + "..."
    }
}
