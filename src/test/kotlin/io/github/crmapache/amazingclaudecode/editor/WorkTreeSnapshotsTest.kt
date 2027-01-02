package io.github.crmapache.amazingclaudecode.editor

import io.github.crmapache.amazingclaudecode.claude.HostOs
import java.io.File
import java.nio.file.Files
import java.security.MessageDigest
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

/**
 * The store a turn's snapshots are kept in, on a real git repository - the parts [TurnFootprintTest] never reaches:
 * a lock a stopped git left behind, stores nobody opened for weeks, contents too big to read or not there at all, a
 * git that is missing or never answers, and where on disk a project's store is.
 */
class WorkTreeSnapshotsTest {

    private val temp: File = Files.createTempDirectory("acc-snapshots").toFile()
    private val repo = File(temp, "repo").apply { mkdirs() }
    private val storage = File(temp, "store")

    @AfterTest
    fun cleanUp() {
        temp.deleteRecursively()
    }

    private fun git(vararg args: String, cwd: File = repo): String {
        val process = ProcessBuilder(listOf("git", *args)).directory(cwd).redirectErrorStream(true)
            .also { it.environment().keys.removeIf { key -> key.startsWith("GIT_") } }
            .start()
        val out = process.inputStream.readAllBytes().toString(Charsets.UTF_8)
        assertTrue(process.waitFor(30, TimeUnit.SECONDS))
        assertEquals(0, process.exitValue(), "git ${args.joinToString(" ")}: $out")
        return out
    }

    private fun write(path: String, text: String) = File(repo, path).apply { parentFile.mkdirs() }.writeText(text)

    private fun committed(vararg files: Pair<String, String>) {
        git("init", "-q")
        files.forEach { (path, text) -> write(path, text) }
        git("add", "-A")
        git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "start")
    }

    private fun WorkTreeSnapshots.Content?.text(): String? = (this as? WorkTreeSnapshots.Content.Bytes)?.bytes?.toString(Charsets.UTF_8)

    @Test
    fun `tabs waiting before a scan share it but even a single later edit needs a new scan`() = overlappingScans(false)

    @Test
    fun `a transient git failure leaves the other tabs a chance to take their snapshot`() = overlappingScans(true)

    private fun overlappingScans(failFirst: Boolean) {
        if (failFirst) File(temp, "fail-once").createNewFile()
        git("init", "-q")
        write("a.ts", "first\n")
        // Hold the first git before it locates the repository, then again after add has read the file.
        // The gates live outside the work tree, so opening one cannot change a snapshot.
        val shim = File(temp, "git-gate").apply {
            writeText(
                """
                #!/bin/sh
                case "$3" in
                  add)
                    if [ -f ../fail-once ]; then mv ../fail-once ../failed; exit 1; fi ;;
                  rev-parse|write-tree)
                    touch "../entered-$3"
                    while [ ! -f "../release-$3" ]; do sleep 0.02; done ;;
                esac
                exec git "$@"
                """.trimIndent(),
            )
            assertTrue(setExecutable(true))
        }
        // Windows starts no script by its first line: there git runs it, with the shell it brings along. An alias runs
        // at the top of the repository, and that is where the script counts its gates from.
        val launcher = if (HostOs.isWindows) {
            File(temp, "git-gate.cmd").apply { writeText("@git -c \"alias.gate=!sh ../git-gate\" gate %*\r\n") }
        } else {
            shim
        }
        // As patient as the waits below: a git given up on sooner would fail this test for being slow.
        val store = WorkTreeSnapshots(storage, git = launcher.path, timeoutMs = 30_000)
        val jobs = List(4) { FutureTask { store.take(repo) } }
        val tabs = jobs.map { job -> thread(start = false, isDaemon = true) { job.run() } }
        fun waitFor(message: String, ready: () -> Boolean) {
            val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(30)
            while (!ready() && System.nanoTime() < deadline) Thread.sleep(2)
            assertTrue(ready(), message)
        }
        fun release(command: String) = File(temp, "release-$command").createNewFile()
        try {
            tabs.first().start()
            waitFor("no repository lookup") { File(temp, "entered-rev-parse").exists() }
            for (tab in tabs.slice(1..2)) {
                tab.start()
                waitFor("the tab did not join the lookup") { tab.state == Thread.State.BLOCKED }
            }
            release("rev-parse")
            waitFor("git did not read the first version") { File(temp, "entered-write-tree").exists() }
            write("a.ts", "second version\n")
            tabs.last().start()
            waitFor("the last tab did not wait for the index") { tabs.last().state == Thread.State.BLOCKED }
            release("write-tree")

            val results = jobs.map { it.get(30, TimeUnit.SECONDS) }
            val early = assertNotNull(results[1])
            if (failFirst) assertNull(results[0]) else assertSame(early, results[0])
            assertSame(early, results[2])
            val late = assertNotNull(results[3])
            assertEquals(listOf("a.ts"), store.changes(early, late)?.map { it.file.name })
            write("b.ts", "another edit\n")
            val next = assertNotNull(store.take(repo))
            assertEquals(listOf("b.ts"), store.changes(late, next)?.map { it.file.name })
        } finally {
            release("rev-parse")
            release("write-tree")
            for (tab in tabs) tab.join(10_000)
        }
    }

    @Test
    fun `a lock a stopped git left in the store does not stop the next snapshot`() {
        committed("a.ts" to "a\n")
        val snapshots = WorkTreeSnapshots(storage)
        val before = assertNotNull(snapshots.take(repo))

        // What a git stopped half way through an `add` leaves behind; git itself refuses to touch the index past it.
        File(before.repo.store, "index.lock").writeText("")
        write("a.ts", "changed\n")

        val after = assertNotNull(snapshots.take(repo), "the lock is in a store nobody else writes, so it is cleared")
        assertEquals(listOf("a.ts"), snapshots.changes(before, after)?.map { it.file.name })
    }

    @Test
    fun `stores not opened for two weeks are cleared, once a run, and the rest kept`() {
        committed("a.ts" to "a\n")
        val day = 24L * 60 * 60 * 1000
        val now = System.currentTimeMillis()
        fun store(name: String, age: Long) = File(storage, name).apply {
            File(this, "objects/ab").mkdirs()
            File(this, "index").writeText("index")
            assertTrue(setLastModified(now - age))
        }
        val stale = store("stale", 15 * day)
        val recent = store("recent", 13 * day)

        val snapshots = WorkTreeSnapshots(storage)
        val snapshot = assertNotNull(snapshots.take(repo))
        assertFalse(stale.exists(), "a project not opened for two weeks")
        assertTrue(recent.exists(), "a project opened within two weeks")
        assertTrue(snapshot.repo.store.isDirectory, "the project's own store")

        // One that goes stale while the IDE is open waits for its next run.
        val later = store("later", 15 * day)
        assertNotNull(snapshots.take(repo))
        assertTrue(later.exists())
        WorkTreeSnapshots(storage).take(repo)
        assertFalse(later.exists())
    }

    @Test
    fun `contents are read in one go - the bytes, or why not - in the order asked`() {
        committed("small.ts" to "small\n")
        File(repo, "big.bin").writeBytes(ByteArray(WorkTreeSnapshots.MAX_FILE_BYTES.toInt() + 1) { 'x'.code.toByte() })
        write("after.ts", "read after the big one\n")
        val snapshots = WorkTreeSnapshots(storage)
        val snapshot = assertNotNull(snapshots.take(repo))

        // Ids from git itself: a committed file's blob is in the repository, an untracked one's in our store only.
        val small = git("hash-object", "small.ts").trim()
        val big = git("hash-object", "big.bin").trim()
        val after = git("hash-object", "after.ts").trim()
        val missing = "1234567890abcdef1234567890abcdef12345678"

        val read = assertNotNull(snapshots.contents(snapshot, listOf(small, big, after, missing)))
        // The big one's bytes were stepped over exactly: the answer after it still lines up, and no stray line of
        // them was taken for an answer of its own.
        assertEquals(setOf(small, big, after, missing), read.keys)
        assertEquals("small\n", read[small].text())
        assertIs<WorkTreeSnapshots.Content.TooBig>(read[big])
        assertEquals("read after the big one\n", read[after].text())
        assertIs<WorkTreeSnapshots.Content.Unreadable>(read[missing])
        assertEquals(emptyMap(), snapshots.contents(snapshot, emptyList()))
    }

    @Test
    fun `no git, or one that never answers, is no snapshot - and is not waited on past the timeout`() {
        committed("a.ts" to "a\n")
        assertNull(WorkTreeSnapshots(storage, git = File(temp, "no-such-git").path).take(repo))

        // `exec`, so the process stopped is the one holding the output open, not a shell waiting on its child. On
        // Windows a batch file that counts by itself, for the same reason - for minutes, far past the limit below, but
        // not for good.
        val hanging = File(temp, if (HostOs.isWindows) "hanging-git.cmd" else "hanging-git").apply {
            writeText(if (HostOs.isWindows) "@for /l %%i in (1,1,1000000000) do @rem\r\n" else "#!/bin/sh\nexec sleep 30\n")
            assertTrue(setExecutable(true))
        }
        val started = System.nanoTime()
        assertNull(WorkTreeSnapshots(storage, git = hanging.path, timeoutMs = 200).take(repo))
        val took = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started)
        assertTrue(took >= 200, "it did not hang, so nothing was given up: ${took} ms")
        assertTrue(took < 10_000, "given up after the timeout, not after the git: ${took} ms")
    }

    @Test
    fun `one project folder, one store - found again by its name in the next run`() {
        committed("a.ts" to "a\n", "app/b.ts" to "b\n")
        val app = File(repo, "app")
        val snapshots = WorkTreeSnapshots(storage)
        val whole = assertNotNull(snapshots.take(repo))
        val part = assertNotNull(snapshots.take(app))

        // The name is on disk: a new scheme would leave every store under the old one to wait out its two weeks.
        // Hex written out by hand here, as an independent reference for the plugin's own.
        val name = MessageDigest.getInstance("SHA-256").digest(repo.absolutePath.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }.take(16)
        assertEquals(File(storage, name), whole.repo.store)
        assertEquals(whole.repo.store, WorkTreeSnapshots(storage).repoOf(repo)?.store)
        assertNotEquals(whole.repo.store, part.repo.store)

        // Two stores' trees are not two moments of one project.
        assertNull(snapshots.changes(whole, part))
        assertEquals(emptyList(), snapshots.changes(whole, whole))
    }
}
