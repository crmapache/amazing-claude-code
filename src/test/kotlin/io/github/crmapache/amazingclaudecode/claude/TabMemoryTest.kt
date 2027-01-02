package io.github.crmapache.amazingclaudecode.claude

import com.intellij.openapi.Disposable
import com.intellij.openapi.util.Disposer
import java.io.File
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.jsonObject

/**
 * The tabs a project had open, as they are kept on disk and read back - the part of it that decides what
 * a person finds after a restart, and fails silently when it is wrong: a tab that should have come back
 * and did not says nothing about why.
 */
class TabMemoryTest {

    private fun draft(json: String) = Json.parseToJsonElement(json).jsonObject

    private fun tab(
        id: String,
        conversation: String? = null,
        parent: String? = null,
        draft: String? = null,
    ) = TabMemory.Tab(
        id = id,
        parentId = parent,
        title = "Tab $id",
        titleSource = SessionSnapshot.TITLE_LLM,
        conversationId = conversation,
        model = "opus",
        effort = "high",
        mode = "acceptEdits",
        draft = draft?.let(::draft),
    )

    @Test
    fun `a list comes back exactly as it was kept`() {
        val state = TabMemory.State(
            active = "b",
            tabs = listOf(
                tab("main", conversation = "c-1"),
                tab("b", conversation = "c-2", parent = "main", draft = """{"tokens":[{"kind":"text","value":"half a"}],"quotes":[]}"""),
                // Fast mode was asked for this conversation, and it comes back asking (see SessionLaunch.fast).
                tab("c", conversation = "c-3").copy(fast = true),
                // Its pins too, by the transcript's names for the messages (see SavedPin in feed/pins.ts).
                tab("d", conversation = "c-4").copy(
                    pins = listOf(TabMemory.Pin("u-1", "you", "fix the build"), TabMemory.Pin("u-2", "claude", "Done.")),
                ),
            ),
        )

        assertEquals(state, TabMemory.decode(TabMemory.encode(state)))
    }

    /*
     * Written by another version of the panel, maybe a newer one, and read back on every start: a pin that does
     * not read is left out alone, and no more are kept than the strip holds.
     */
    @Test
    fun `pins are read leniently and no more than the strip holds`() {
        val pins = TabMemory.pinsOf(
            Json.parseToJsonElement(
                """[{"uuid":"u-1","who":"you","line":"a"},{"who":"you"},42,{"uuid":"u-2","line":"b"},
                   {"uuid":"u-3","line":"c"},{"uuid":"u-4","line":"d"}]""",
            ) as JsonArray,
        )

        assertEquals(listOf("u-1", "u-2", "u-3"), pins.map { it.uuid })

        val long = Json.parseToJsonElement("""[{"uuid":"u","line":"${"x".repeat(500)}"}]""") as JsonArray
        assertEquals(201, TabMemory.pinsOf(long).single().line.length)
    }

    /* A broken list of tabs must never stand between a person and the panel. */
    @Test
    fun `a file that is not a list of tabs is no list rather than an error`() {
        assertNull(TabMemory.decode("not json"))
        assertEquals(emptyList(), TabMemory.decode("""{"tabs":[{"title":"no id"},42]}""")?.tabs)
    }

    @Test
    fun `a tab comes back for its conversation or for its draft, and not for nothing`() {
        val state = TabMemory.State(
            active = null,
            tabs = listOf(
                tab("with-conversation", conversation = "c-1"),
                tab("with-draft", draft = """{"tokens":[{"kind":"text","value":"typing"}],"quotes":[]}"""),
                tab("empty"),
                tab("whitespace", draft = """{"tokens":[{"kind":"text","value":"  "}],"quotes":[]}"""),
            ),
        )

        val kept = TabMemory.restorable(state).tabs.map { it.id }

        assertEquals(listOf("with-conversation", "with-draft"), kept)
    }

    // A tab set up for a job and named before a word was said is the person's work, as a draft is.
    @Test
    fun `a tab named by hand comes back with nothing else in it`() {
        val named = tab("named").copy(title = "Release notes", titleSource = SessionSnapshot.TITLE_USER)
        val state = TabMemory.State(active = null, tabs = listOf(named, tab("empty")))

        assertEquals(listOf("named"), TabMemory.restorable(state).tabs.map { it.id })
    }

    @Test
    fun `a fork whose parent is not coming back stands on its own`() {
        val state = TabMemory.State(
            active = null,
            tabs = listOf(tab("parent"), tab("fork", conversation = "c-2", parent = "parent")),
        )

        assertNull(TabMemory.restorable(state).tabs.single().parentId)
    }

    // A fork made by "In a new tab" or "Fork from here" waits with its message in the field; restored without
    // the point it was cut at, its first message after a restart forked the parent whole - the very turns it
    // was made to leave behind, and that same message a second time.
    @Test
    fun `a fork not yet started comes back cut where it was cut`() {
        val waiting = tab("fork", parent = "main", draft = """{"tokens":[{"kind":"text","value":"again"}],"quotes":[]}""")
            .copy(forkBefore = "u-7")
        val state = TabMemory.State(active = "fork", tabs = listOf(tab("main", conversation = "c-1"), waiting))

        val back = TabMemory.restorable(TabMemory.decode(TabMemory.encode(state))!!).tabs.single { it.id == "fork" }

        assertEquals("main", back.parentId)
        assertEquals("u-7", back.forkBefore)
    }

    // The point names a message of the parent's: with no parent coming back there is nothing to cut.
    @Test
    fun `a fork standing on its own keeps no point to cut at`() {
        val orphan = tab("fork", parent = "gone", draft = """{"tokens":[{"kind":"text","value":"again"}],"quotes":[]}""")
            .copy(forkBefore = "u-7")

        val back = TabMemory.restorable(TabMemory.State(active = null, tabs = listOf(orphan))).tabs.single()

        assertNull(back.parentId)
        assertNull(back.forkBefore)
    }

    // A fork keeps where it comes from and the line it ends on - whatever becomes of the tab it was made from,
    // and before a word is said in it: it shows what it carries from the first second.
    @Test
    fun `a fork comes back with its origin, without a draft and without its parent`() {
        val origin = ForkOrigin(
            source = "0e7e1c5e-0000-4000-8000-000000000001",
            title = "The original",
            cut = true,
            at = "0e7e1c5e-0000-4000-8000-000000000004",
        )
        val fork = tab("fork", parent = "gone").copy(forkOrigin = origin)

        val back = TabMemory.restorable(TabMemory.decode(TabMemory.encode(TabMemory.State(active = "fork", tabs = listOf(fork))))!!)

        assertEquals(origin, back.tabs.single().forkOrigin)
        assertNull(back.tabs.single().parentId)
        assertEquals("fork", back.active)
    }

    @Test
    fun `the tab to show is named only when it is coming back`() {
        val tabs = listOf(tab("a", conversation = "c-1"), tab("b"))

        assertEquals("a", TabMemory.restorable(TabMemory.State("a", tabs)).active)
        assertNull(TabMemory.restorable(TabMemory.State("b", tabs)).active)
    }

    @Test
    fun `an attachment alone is a draft`() {
        assertTrue(TabMemory.hasDraft(draft("""{"tokens":[{"kind":"chip","chip":{"kind":"file","value":"a.ts"}}],"quotes":[]}""")))
        assertFalse(TabMemory.hasDraft(draft("""{"tokens":[],"quotes":[]}""")))
        assertFalse(TabMemory.hasDraft(null))
    }

    /* Two checkouts of one repository have one name and two lists of tabs. */
    @Test
    fun `two checkouts of one repository keep their tabs apart`() {
        val root = File("/tmp/tabs")
        val one = TabMemory.fileFor("/work/repo", root)
        val two = TabMemory.fileFor("/other/repo", root)

        assertNotEquals(one, two)
        assertTrue(one.name.startsWith("repo-"))
        assertEquals(one, TabMemory.fileFor("/work/repo", root))
        // The exact name, worked out apart from the plugin: the first eight bytes of SHA-256 over the path, in
        // lowercase hex. A name that drifted between versions would open every project with no tabs at all.
        assertEquals(File(root, "repo-ddc5e473a09bd156.json"), one)
    }

    /* A tab closed by mistake a minute before the IDE went down is the one somebody reaches for after it is up. */
    @Test
    fun `the tabs closed by hand are kept with the list, where they stood`() {
        val state = TabMemory.State(
            active = "main",
            tabs = listOf(tab("main", conversation = "c-1")),
            closed = listOf(
                TabMemory.Closed(
                    tab = tab("f", conversation = "c-3", parent = "main", draft = """{"tokens":[{"kind":"text","value":"half"}],"quotes":[]}"""),
                    groupId = "main",
                    depth = 1,
                    groupsLeft = listOf("other"),
                    tabsLeft = listOf("main"),
                    closedAt = 1_700_000_000_000,
                ),
            ),
        )

        val back = TabMemory.decode(TabMemory.encode(state))
        assertEquals(state, back)
        // And through the filter of what comes back on the strip: the closed ones are not on it, and are not lost.
        assertEquals(state.closed, TabMemory.restorable(back!!).closed)
    }

    @Test
    fun `a file written before closed tabs were kept reads with none`() {
        assertEquals(emptyList(), TabMemory.decode("""{"version":1,"tabs":[{"id":"main","title":"x"}]}""")?.closed)
    }

    /* The IDE's system folder carries its version, and the folder the tabs live in must not. */
    @Test
    fun `where the tabs are does not depend on the version of the IDE`() {
        val home = File("/home/someone")
        val before = TabMemory.defaultRoot(File("/cache/Google/AndroidStudio2026.2.2"), home)
        val after = TabMemory.defaultRoot(File("/cache/Google/AndroidStudio2026.2.3"), home)

        assertEquals(before, after)
        assertEquals(File(home, ".amazing-claude-code/tabs/AndroidStudio"), after)
        // Two different IDEs on one project keep their own files.
        assertNotEquals(after, TabMemory.defaultRoot(File("/cache/JetBrains/Rider2026.3"), home))
        assertEquals(File(home, ".amazing-claude-code/tabs/Rider"), TabMemory.defaultRoot(File("/cache/JetBrains/Rider2026.3"), home))
        // A folder without a version in its name (a sandbox's) is its own product, not an empty name.
        assertEquals("system", TabMemory.productOf("system"))
        assertEquals("ide", TabMemory.productOf("2026.3"))
    }

    /** A system folder of an IDE version, with a project's tabs file in it - written at the given time. */
    private class Machine(val cache: File) {

        fun system(name: String) = File(cache, name)

        fun leave(name: String, state: TabMemory.State, at: Long? = null): File {
            val file = TabMemory.legacyFileFor("/work/repo", system(name))
            file.parentFile.mkdirs()
            file.writeText(TabMemory.encode(state))
            at?.let { file.setLastModified(it) }
            return file
        }
    }

    private fun state(vararg ids: String) = TabMemory.State(active = ids.first(), tabs = ids.map { tab(it, conversation = "c-$it") })

    private fun withMachine(block: (Machine, File) -> Unit) {
        val cache = Files.createTempDirectory("acc-tabs-cache").toFile()
        val home = Files.createTempDirectory("acc-tabs-home").toFile()
        try {
            block(Machine(cache), home)
        } finally {
            cache.deleteRecursively()
            home.deleteRecursively()
        }
    }

    /** The memory as the hub makes it for the IDE version whose system folder is [system]. */
    private fun memoryOn(system: File, home: File, disposable: Disposable) = TabMemory(
        file = TabMemory.fileFor("/work/repo", TabMemory.defaultRoot(system, home)),
        parentDisposable = disposable,
        legacy = TabMemory.legacyFileFor("/work/repo", system),
        earlier = { TabMemory.earlierFilesFor("/work/repo", system) },
    )

    /* The name of a new conversation does not wait its turn, even when the same list is waiting already. */
    @Test
    fun `a list asked for at once is on disk when the call returns`() = withMachine { machine, home ->
        val system = machine.system("AndroidStudio2026.2.3")
        val disposable = Disposer.newDisposable()
        try {
            val memory = memoryOn(system, home, disposable)
            memory.remember(state("a"))
            memory.remember(state("a"), atOnce = true)

            val kept = TabMemory.fileFor("/work/repo", TabMemory.defaultRoot(system, home))
            assertEquals(listOf("a"), TabMemory.decode(kept.readText())?.tabs?.map { it.id })
        } finally {
            Disposer.dispose(disposable)
        }
    }

    /* On Windows a virus scanner opens what has just been written, and a file held open cannot be replaced in one step. */
    @Test
    fun `a file somebody is reading is replaced all the same`() = withMachine { machine, home ->
        val system = machine.system("AndroidStudio2026.2.3")
        val disposable = Disposer.newDisposable()
        try {
            val memory = memoryOn(system, home, disposable)
            val kept = TabMemory.fileFor("/work/repo", TabMemory.defaultRoot(system, home))
            memory.remember(state("a"), atOnce = true)
            kept.inputStream().use { memory.remember(state("b"), atOnce = true) }

            assertEquals(listOf("b"), TabMemory.decode(kept.readText())?.tabs?.map { it.id })
        } finally {
            Disposer.dispose(disposable)
        }
    }

    /* The update of the IDE is the whole bug: every project opened with an empty strip, the files intact next door. */
    @Test
    fun `the tabs an earlier version of the IDE kept come back, and are moved to where they stay`() = withMachine { machine, home ->
        machine.leave("AndroidStudio2026.2.1", state("older"), at = 1_000)
        machine.leave("AndroidStudio2026.2.2", state("newest"), at = 3_000)
        machine.leave("Rider2026.3", state("other-product"), at = 9_000)

        val disposable = Disposer.newDisposable()
        val memory = memoryOn(machine.system("AndroidStudio2026.2.3"), home, disposable)

        assertEquals(listOf("newest"), memory.load()?.tabs?.map { it.id })

        // Put on disk where it will be found from now on - without waiting for anything to change.
        Disposer.dispose(disposable)
        val kept = TabMemory.fileFor("/work/repo", TabMemory.defaultRoot(machine.system("AndroidStudio2026.2.3"), home))
        assertEquals(listOf("newest"), TabMemory.decode(kept.readText())?.tabs?.map { it.id })
        // And what it came from is left alone, so that going back to an older plugin finds it.
        assertTrue(TabMemory.legacyFileFor("/work/repo", machine.system("AndroidStudio2026.2.2")).isFile)
    }

    @Test
    fun `this version's own folder is read before an earlier one's`() = withMachine { machine, home ->
        machine.leave("AndroidStudio2026.2.2", state("earlier"), at = 9_000)
        machine.leave("AndroidStudio2026.2.3", state("own"), at = 1_000)

        val disposable = Disposer.newDisposable()
        assertEquals(listOf("own"), memoryOn(machine.system("AndroidStudio2026.2.3"), home, disposable).load()?.tabs?.map { it.id })
        Disposer.dispose(disposable)
    }

    @Test
    fun `nothing is imported once the list has a place of its own`() = withMachine { machine, home ->
        machine.leave("AndroidStudio2026.2.2", state("old"))
        val system = machine.system("AndroidStudio2026.2.3")
        val own = TabMemory.fileFor("/work/repo", TabMemory.defaultRoot(system, home))
        own.parentFile.mkdirs()
        own.writeText(TabMemory.encode(state("current")))

        val disposable = Disposer.newDisposable()
        assertEquals(listOf("current"), memoryOn(system, home, disposable).load()?.tabs?.map { it.id })
        Disposer.dispose(disposable)
        assertEquals(listOf("current"), TabMemory.decode(own.readText())?.tabs?.map { it.id })
    }

    @Test
    fun `a project nobody kept tabs for starts with none`() = withMachine { machine, home ->
        machine.leave("AndroidStudio2026.2.2", state("old"))
        val disposable = Disposer.newDisposable()

        assertNull(memoryOn(machine.system("Rider2026.3"), home, disposable).load())
        Disposer.dispose(disposable)
    }

    /* "Tabs on start" off promises that nothing of what was typed stays: the copy that would bring it back goes too. */
    @Test
    fun `forgetting removes the list and the copy this version's system folder holds`() = withMachine { machine, home ->
        val system = machine.system("AndroidStudio2026.2.3")
        val own = TabMemory.fileFor("/work/repo", TabMemory.defaultRoot(system, home))
        own.parentFile.mkdirs()
        own.writeText(TabMemory.encode(state("current")))
        val legacy = machine.leave("AndroidStudio2026.2.3", state("old"))
        val earlier = machine.leave("AndroidStudio2026.2.2", state("older"))

        val disposable = Disposer.newDisposable()
        memoryOn(system, home, disposable).forget()
        Disposer.dispose(disposable)

        assertFalse(own.exists())
        assertFalse(legacy.exists())
        // Another version's files are not this installation's to remove.
        assertTrue(earlier.exists())
    }
}
