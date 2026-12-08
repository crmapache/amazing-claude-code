package io.github.crmapache.amazingclaudecode.claude

import java.io.File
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
}
