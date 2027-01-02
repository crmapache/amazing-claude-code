package io.github.crmapache.amazingclaudecode.claude

import com.intellij.testFramework.fixtures.BasePlatformTestCase
import io.github.crmapache.amazingclaudecode.claude.accounts.AccountsState
import io.github.crmapache.amazingclaudecode.claude.accounts.ClaudeAccounts
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * A conversation's settings answer two different questions, and they are allowed to disagree: what THIS
 * conversation works at, and what a new tab starts at. Answering both with one control is expensive in a
 * way nobody notices at the time - the panel simply starts every next tab, in every project, in whatever
 * was chosen once for one tab.
 *
 * The permission mode answers only the first question, the effort answers both at once, and neither of
 * them ever reaches a conversation that is already open.
 *
 * No process comes up here: a conversation with no process applies both straight away, because both
 * travel as flags at launch.
 */
class ClaudeSessionsTest : BasePlatformTestCase() {

    private fun sessions(onBorn: (String, String, String, String, Boolean) -> Unit = { _, _, _, _, _ -> }) = ClaudeSessions(
        workingDirectory = null,
        parentDisposable = testRootDisposable,
        onEvent = { _, _ -> },
        onError = { _, _ -> },
        onFinished = {},
        onBorn = onBorn,
    )

    // The MODE selector, Shift+Tab and an approved plan all come down this way, and none of them is an
    // answer to "how do I want to work from now on": spending one tab in bypass says nothing about the
    // next one. What new tabs start in is written only from the header's menu (see ClaudePanel).
    fun testAConversationModeIsNotASavedDefault() {
        ClaudePreferences.mode = PermissionModes.ASK

        val sessions = sessions()
        var applied = false
        sessions.setPermissionMode("main", PermissionModes.BYPASS) { applied = it.applied }

        assertTrue(applied)
        // The conversation itself did switch - that is what was asked for.
        assertEquals(PermissionModes.BYPASS, sessions.permissionMode("main"))
        // And nothing else did.
        assertEquals(PermissionModes.ASK, ClaudePreferences.mode)
    }

    // Two tabs, two modes, and neither one is the other's business.
    fun testConversationsKeepTheirOwnModes() {
        val sessions = sessions()
        sessions.setPermissionMode("main", PermissionModes.BYPASS) {}
        sessions.setPermissionMode("branch-1", PermissionModes.PLAN) {}

        assertEquals(PermissionModes.BYPASS, sessions.permissionMode("main"))
        assertEquals(PermissionModes.PLAN, sessions.permissionMode("branch-1"))
    }

    // A tab nobody has touched has no mode of its own to report: whoever asks falls back to the setting.
    fun testAConversationThatDoesNotExistReportsNoModeOfItsOwn() {
        assertNull(sessions().permissionMode("never-opened"))
    }

    // The effort is the other half: it does become what new tabs start at - that is what was asked for -
    // and it still applies to the one conversation it was chosen in.
    fun testAnEffortIsAppliedHereAndRememberedForTheNextTab() {
        val sessions = sessions()
        sessions.setEffort("main", "low")

        assertEquals("low", sessions.effort("main"))
        assertEquals("low", ClaudePreferences.effort)
    }

    // Two tabs, two efforts - and the choice in one reaches neither the other's conversation nor its
    // chip: that is the whole complaint this was built for.
    fun testConversationsKeepTheirOwnEfforts() {
        val sessions = sessions()
        sessions.setEffort("main", "low")
        sessions.setEffort("branch-1", "ultracode")

        assertEquals("low", sessions.effort("main"))
        assertEquals("ultracode", sessions.effort("branch-1"))
    }

    /**
     * And the whole point of it: a conversation is born at whatever was chosen by then, and a choice made
     * afterwards in another tab does not reach back to it.
     *
     * Its birth is announced, because nothing else could tell: the CLI says nothing about the effort ever
     * (see ClaudeSession.setEffort), so a panel left to guess would draw every untouched tab by the
     * current setting - that is, by a choice made somewhere else entirely.
     */
    /**
     * The model is announced at birth beside the effort, and for the same reason. A conversation opened
     * from the history then adopts the model its transcript names, before its process is up - what it
     * carries on at is its own model, not the setting's (see ClaudeSessionHub.resumeConversation).
     */
    fun testAResumedConversationAdoptsItsOwnModelBeforeItWakes() {
        ClaudePreferences.model = "haiku"
        val born = mutableMapOf<String, String>()
        val sessions = sessions { sessionId, _, model, _, _ -> born[sessionId] = model }

        sessions.resume("old", "conversation-1")
        assertEquals("haiku", born["old"])
        assertEquals("haiku", sessions.model("old"))

        sessions.adoptModel("old", "claude-opus-5")
        assertEquals("claude-opus-5", sessions.model("old"))
        // Adopting is no choice: the next tab still starts on the setting.
        assertEquals("haiku", ClaudePreferences.model)

        sessions.adoptModel("old", "")
        assertEquals("claude-opus-5", sessions.model("old"))
    }

    fun testEachConversationIsBornAtWhatWasChosenByThen() {
        val born = mutableMapOf<String, String>()
        val sessions = sessions { sessionId, effort, _, _, _ -> born[sessionId] = effort }

        ClaudePreferences.effort = "high"
        sessions.setPermissionMode("first", PermissionModes.PLAN) {}

        sessions.setEffort("second", "low")

        assertEquals("high", born["first"])
        assertEquals("low", born["second"])
        // And the first one stayed where it was born, though the setting has moved on since.
        assertEquals("high", sessions.effort("first"))
    }

    /**
     * A fork carries on the same conversation, so it carries on it the same way: on the parent's model,
     * at the parent's effort and in the parent's permission mode.
     *
     * The saved setting is not the answer here, and the difference is not theoretical: every selector
     * writes the machine's default as well as changing its own tab, so a model chosen in a neighbouring
     * tab decided what a fork made from this one started on.
     */
    fun testAForkStartsOnWhatItsParentRunsOn() {
        ClaudePreferences.model = "opus"
        ClaudePreferences.effort = "high"
        ClaudePreferences.mode = PermissionModes.ASK

        val sessions = sessions()
        sessions.setModel("parent", "sonnet") {}
        sessions.setEffort("parent", "low")
        sessions.setPermissionMode("parent", PermissionModes.PLAN) {}

        // The settings move on afterwards - in another tab, as they do.
        ClaudePreferences.model = "haiku"
        ClaudePreferences.effort = "ultracode"

        sessions.branchFrom("parent", "branch-1")

        assertEquals("sonnet", sessions.model("branch-1"))
        assertEquals("low", sessions.effort("branch-1"))
        assertEquals(PermissionModes.PLAN, sessions.permissionMode("branch-1"))
    }

    /**
     * A parent nobody has touched hands down nothing: an empty field means "as the settings have it",
     * which is exactly what such a tab is itself running on.
     */
    fun testAForkOfAnUntouchedTabFollowsTheSettings() {
        ClaudePreferences.model = "opus"
        ClaudePreferences.effort = "high"

        val sessions = sessions()
        sessions.branchFrom("parent", "branch-1")

        assertEquals("opus", sessions.model("branch-1"))
        assertEquals("high", sessions.effort("branch-1"))
    }

    /**
     * A fork asked for with a model of its own is still a fork: the model comes from the request, and
     * everything the request said nothing about still comes from the parent.
     *
     * Nobody sends such a request today - the panel forks without a choice, and a phone cannot fork at all
     * - so this is the first thing that would break the moment one did, and it would break in silence.
     */
    fun testAForkKeepsItsParentWhereTheRequestSaidNothing() {
        ClaudePreferences.model = "opus"
        ClaudePreferences.effort = "high"

        val sessions = sessions()
        sessions.setModel("parent", "sonnet") {}
        sessions.setEffort("parent", "low")
        sessions.setPermissionMode("parent", PermissionModes.PLAN) {}

        sessions.rememberLaunch("branch-1", SessionLaunch(model = "haiku"))
        sessions.branchFrom("parent", "branch-1")

        assertEquals("haiku", sessions.model("branch-1"))
        assertEquals("low", sessions.effort("branch-1"))
        assertEquals(PermissionModes.PLAN, sessions.permissionMode("branch-1"))
    }

    /**
     * Choosing an account is not only about the next conversation: the ones already open move onto it.
     *
     * A conversation cannot be told to change account - the CLI reads its credentials once, at start - so
     * this is a new process over the same transcript, and everything the tab was set to has to be carried
     * across by hand. Missed, the moved tab falls back to the machine's defaults and the model changes
     * out from under the person, which is not what pressing Select says.
     */
    fun testChoosingAnAccountMovesTheTabsAlreadyOpen() {
        ClaudePreferences.model = "haiku"
        ClaudePreferences.effort = "high"

        val sessions = sessions()
        sessions.setModel("main", "sonnet") {}
        sessions.setEffort("main", "low")
        sessions.setPermissionMode("main", PermissionModes.PLAN) {}

        register("work")
        sessions.switchAllTo()

        assertEquals("work", sessions.accountOf("main"))
        assertEquals("sonnet", sessions.model("main"))
        assertEquals("low", sessions.effort("main"))
        assertEquals(PermissionModes.PLAN, sessions.permissionMode("main"))
    }

    /**
     * Fast mode is billed to usage credits, so it is the conversation's alone: it writes no setting, and a tab
     * opened after it starts without it - unlike the effort, whose last choice is what the next tab starts on.
     */
    fun testFastModeBelongsToItsConversationAndNoNewTabStartsWithIt() {
        val sessions = sessions()
        sessions.setFastMode("main", true)
        sessions.setEffort("other", "low")

        assertEquals(true, sessions.fastMode("main"))
        assertEquals(false, sessions.fastMode("other"))
        assertNull(sessions.fastMode("never-opened"))
    }

    /** A fork is the same conversation, and a move to another account is the same conversation too. */
    fun testFastModeTravelsWithTheConversationIntoAForkAndOntoAnotherAccount() {
        val sessions = sessions()
        sessions.setFastMode("parent", true)
        sessions.setFastMode("plain", false)

        sessions.branchFrom("parent", "branch-1")
        sessions.branchFrom("plain", "branch-2")
        assertEquals(true, sessions.fastMode("branch-1"))
        assertEquals(false, sessions.fastMode("branch-2"))

        register("work")
        sessions.switchAllTo()
        assertEquals(true, sessions.fastMode("parent"))
        assertEquals(true, sessions.fastMode("branch-1"))
    }

    /**
     * A model without fast mode turns it off, as a terminal does, and it stays off when the next model has it
     * again - coming back on by itself would be a charge nobody asked for. Only on the catalogue's word: a model
     * the catalogue has not described keeps what was asked.
     */
    fun testAModelWithoutFastModeTurnsItOffOnlyOnTheCataloguesWord() {
        val sessions = sessions()
        val account = sessions.accountOf("main")
        val accounts = ClaudeAccounts.getInstance()
        try {
            sessions.setFastMode("main", true)
            sessions.setModel("main", "sonnet") {}
            assertEquals(true, sessions.fastMode("main"))

            accounts.noteFastModels(
                account,
                listOf(
                    Triple("opus", "claude-opus-5-5", true),
                    Triple("claude-opus-4-7", "claude-opus-4-7", false),
                    Triple("sonnet", "claude-sonnet-5", false),
                ),
            )
            sessions.setModel("main", "opus") {}
            assertEquals(true, sessions.fastMode("main"))
            // A name the menu does not offer is judged by the full names, the window mark aside.
            assertEquals(true, accounts.hasFastMode(account, "claude-opus-5-5[1m]"))
            assertEquals(false, accounts.hasFastMode(account, "claude-opus-4-7[1m]"))

            sessions.setModel("main", "claude-opus-4-7") {}
            assertEquals(false, sessions.fastMode("main"))

            sessions.setModel("main", "opus") {}
            assertEquals(false, sessions.fastMode("main"))
        } finally {
            accounts.noteFastModels(account, null)
        }
    }

    /**
     * A process does not die at once, and what it says after its tab is closed arrives under the tab's id - into
     * the same tab opened again, under its replayed transcript. A conversation that goes on in its tab under a new
     * process is another matter: its old process's last words are part of it.
     */
    fun testAClosedTabHearsNothingMoreFromItsProcessAndAMovedOneDoes() {
        val heard = mutableListOf<String>()
        val sessions = ClaudeSessions(
            workingDirectory = null,
            parentDisposable = testRootDisposable,
            onEvent = { sessionId, _ -> heard += sessionId },
            onError = { _, _ -> },
            onFinished = {},
        )
        val line = "{\"type\":\"assistant\",\"message\":{\"content\":[]}}\n"

        sessions.setEffort("closed", "low", remember = false)
        val closing = sessions.conversation("closed")!!
        closing.heard(line)
        sessions.close("closed")
        closing.heard(line)
        assertEquals(listOf("closed"), heard)

        sessions.setEffort("main", "low", remember = false)
        val moving = sessions.conversation("main")!!
        register("work")
        sessions.switchAllTo()
        assertNotSame(moving, sessions.conversation("main"))
        moving.heard(line)
        assertEquals(listOf("closed", "main"), heard)
    }

    /** What a message goes to the CLI as, block by block: a text as it is, a picture by its data. */
    private fun blocksSent(text: String, images: List<ImageAttachment>, context: String? = null): List<String?> {
        val sessions = sessions()
        sessions.setEffort("main", "low", remember = false)
        val message = Json.parseToJsonElement(sessions.conversation("main")!!.userMessage(text, images, context, uuid = null))

        return message.jsonObject["message"]!!.jsonObject["content"]!!.jsonArray.map { block ->
            val source = block.jsonObject["source"]?.jsonObject
            (source?.get("data") ?: block.jsonObject["text"])?.jsonPrimitive?.contentOrNull
        }
    }

    private val pictures = listOf(ImageAttachment("image/png", "first"), ImageAttachment("image/png", "second"))

    // The CLI expands a command only when its text is the last block: with the pictures after it, the command
    // reached the agent as bare text, and the agent said it had no such skill.
    fun testACommandGoesAfterItsPictures() {
        assertEquals(
            listOf("first", "second", "/deploy [Image #1] [Image #2]"),
            blocksSent("/deploy [Image #1] [Image #2]", pictures),
        )
    }

    // A command to us with a space before it is not one to the CLI, with pictures or without.
    fun testACommandStartsWithItsSlash() {
        assertEquals(listOf("/deploy now "), blocksSent("  /deploy now ", emptyList()))
    }

    fun testAnOrdinaryMessageGoesBeforeItsPictures() {
        assertEquals(
            listOf(" look [Image #1]", "first", "second", "note"),
            blocksSent(" look [Image #1]", pictures, context = "note"),
        )
    }

    /**
     * A tab whose process is replaced while it says nothing has to announce it all the same.
     *
     * A turn would be interrupted and every client told; a silent swap used to say nothing at all - and
     * a workflow's fleet, a background subagent and a background command all outlive the TURN that
     * started them and none of them outlives the process. Their cards were left ticking against a CLI
     * that no longer existed. A tab with no process is the other half of the same rule: nothing to lose,
     * so nothing to say.
     */
    fun testATabWithNoProcessAnnouncesNothingWhenTheAccountChanges() {
        var dropped = 0
        val sessions = ClaudeSessions(
            workingDirectory = null,
            parentDisposable = testRootDisposable,
            onEvent = { _, _ -> },
            onError = { _, _ -> },
            onFinished = {},
            onProcessDropping = { dropped += 1 },
        )
        sessions.setEffort("main", "low")

        register("work")
        sessions.switchAllTo()

        assertEquals(0, dropped)
    }

    /**
     * Only a turn the switch interrupted is carried on afterwards (see CarryOns). A tab that was
     * saying nothing when the account changed has no turn to finish, and a "carry on" into it would start work
     * nobody asked for - in every idle tab of every project at once.
     */
    fun testAQuietMoveOwesNoCarryOn() {
        val sessions = sessions()
        sessions.setEffort("main", "low")

        register("work")
        sessions.switchAllTo()

        assertNull(sessions.takeCarryOn("main"))
    }

    /** A tab with no process has nothing to move, and no process is raised to move it. */
    fun testATabThatWasNeverOpenedIsLeftAlone() {
        val sessions = sessions()

        register("work")
        sessions.switchAllTo()

        // No conversation was made for it: a tab nobody has written into reads the register itself
        // whenever it does start, which by then says exactly this.
        assertNull(sessions.model("main"))
    }

    /**
     * The sweep reads a conversation on one thread and takes its process on another, so what it read is
     * asked again at the moment of taking (see ClaudeSessions.sleep). A conversation with no process is
     * settled before any of that: there is nothing to take, and asking would put a look at the state of
     * every long-closed tab on the sweep's path for nothing.
     */
    fun testATabWithNoProcessIsSettledWithoutAskingAnything() {
        var asked = false

        assertFalse(sessions().sleep("never-opened") { asked = true; true })
        assertFalse(asked)
    }

    /**
     * A restart throws the process away exactly as a swap does - an added MCP server is read at launch
     * and reaches a conversation no other way - so it owes the same word: the fleet, the background
     * command and the pinned question all die with that process, and nothing else would say so.
     *
     * A tab with no process owes nothing and must stay silent: a restart there raises nothing and drops
     * nothing, and a row in the feed about it would appear every time somebody adds a server while an
     * untouched tab sits next door. What it still owes is the answer to whoever asked - the MCP screen
     * questions the process next, and without that word it would go on showing the list from before.
     */
    fun testARestartWithNoProcessAnnouncesNothingAndStillAnswers() {
        var dropped = 0
        var answered = 0
        val sessions = ClaudeSessions(
            workingDirectory = null,
            parentDisposable = testRootDisposable,
            onEvent = { _, _ -> },
            onError = { _, _ -> },
            onFinished = {},
            onProcessDropping = { dropped += 1 },
        )

        assertFalse(sessions.restart("never-opened") { answered += 1 })
        assertEquals(0, dropped)
        assertEquals(1, answered)
    }

    /** Nothing was waiting, so the end of a turn has nothing to apply - and must not stumble over it. */
    fun testTheEndOfATurnAppliesNoRestartNobodyAskedFor() {
        sessions().applyPendingRestart("main")
    }

    /**
     * The rule that keeps a waiting restart from taking down the wrong process. A turn does not always
     * end by saying so - a crash, a Stop, an account chosen - and whatever came up after the process the
     * note was written about already read the config at launch. Fired blindly, the note would cost a
     * fleet or a dev server raised long afterwards.
     */
    fun testAWaitingRestartIsOwedOnlyByTheProcessItWaitedFor() {
        assertTrue(ClaudeSessions.stillOwed(running = true, startedAt = 1_000, waitedFor = 1_000))
        // Something else came up in its place: it read the config when it started.
        assertFalse(ClaudeSessions.stillOwed(running = true, startedAt = 2_000, waitedFor = 1_000))
        // Nothing is standing there at all.
        assertFalse(ClaudeSessions.stillOwed(running = false, startedAt = 1_000, waitedFor = 1_000))
    }

    /**
     * Sessions that note every conversation said to be born - and check, at that very moment, that the tab
     * already holds it: said a step before it is set, the remembered list would ask too early all over again.
     */
    private fun announcing(born: MutableList<String>): ClaudeSessions {
        lateinit var sessions: ClaudeSessions
        sessions = ClaudeSessions(
            workingDirectory = null,
            parentDisposable = testRootDisposable,
            onEvent = { _, _ -> },
            onError = { _, _ -> },
            onFinished = {},
            onConversationBorn = { sessionId ->
                assertNotNull(sessions.conversationIdOf(sessionId))
                born += sessionId
            },
        )
        return sessions
    }

    /**
     * A new tab's conversation is said the moment its process names it, not at the end of the turn that
     * started it. The tab is remembered across a restart by this name alone, and the first turn may run for
     * many minutes: a machine restarted in the middle of it brought the tab back without its conversation,
     * and dropped it as an empty one (see ClaudeSessionHub.rememberTabs, TabMemory.restorable).
     */
    fun testANewConversationIsSaidOnceTheMomentItsProcessNamesIt() {
        val born = mutableListOf<String>()
        val sessions = announcing(born)
        sessions.setEffort("main", "low", remember = false)
        val conversation = sessions.conversation("main")!!

        conversation.heard("{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"conv-1\"}\n")
        assertEquals(listOf("main"), born)
        assertEquals("conv-1", sessions.conversationIdOf("main"))

        // The name comes again in every event, and again when a turn announces itself: nothing new is said.
        conversation.heard("{\"type\":\"assistant\",\"message\":{\"content\":[]},\"session_id\":\"conv-1\"}\n")
        conversation.heard("{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"conv-1\"}\n")
        assertEquals(listOf("main"), born)
    }

    // Whichever event names it first: the name is taken from any of them, not from the process's announcement alone.
    fun testANewConversationIsSaidEvenBeforeItsFirstInit() {
        val born = mutableListOf<String>()
        val sessions = announcing(born)
        sessions.setEffort("main", "low", remember = false)
        val conversation = sessions.conversation("main")!!

        conversation.heard("{\"type\":\"assistant\",\"message\":{\"content\":[]},\"session_id\":\"conv-1\"}\n")
        assertEquals(listOf("main"), born)

        conversation.heard("{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"conv-1\"}\n")
        assertEquals(listOf("main"), born)
    }

    // A conversation opened from the history already has the name the tab is remembered by.
    fun testAContinuedConversationIsNotSaidAgain() {
        val born = mutableListOf<String>()
        val sessions = announcing(born)
        sessions.resume("main", "conv-1")

        sessions.conversation("main")!!.heard("{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"conv-1\"}\n")
        assertEquals(emptyList<String>(), born)
    }

    /**
     * A continuation that came up under another identifier is said into the diagnostics, not to the remembered
     * tabs: the transcript it was asked to continue is still on disk, and that announcement alone must not
     * replace the tab's link to it.
     */
    fun testAContinuationThatComesUpUnderAnotherIdIsNotSaid() {
        val born = mutableListOf<String>()
        val sessions = announcing(born)
        sessions.resume("main", "conv-A")

        sessions.conversation("main")!!.heard("{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"conv-B\"}\n")

        assertEquals(emptyList<String>(), born)
        // The line was taken all the same: the session knows what it is now writing to.
        assertEquals("conv-B", sessions.conversationIdOf("main"))
    }

    // A /clear before the first announcement ends the continuation it was waiting for: what comes up after it is new.
    fun testAClearBeforeTheFirstInitEndsThePendingContinuation() {
        val born = mutableListOf<String>()
        val sessions = announcing(born)
        sessions.resume("main", "conv-A")
        val conversation = sessions.conversation("main")!!

        conversation.heard("{\"type\":\"conversation_reset\"}\n")
        conversation.heard("{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"conv-B\"}\n")

        assertEquals(listOf("main"), born)
        assertEquals("conv-B", sessions.conversationIdOf("main"))
    }

    // A process replaced by a move to another account says nothing about what the tab holds now.
    fun testAReplacedProcessDoesNotSayWhatTheTabHolds() {
        val born = mutableListOf<String>()
        val sessions = announcing(born)
        sessions.setEffort("main", "low", remember = false)
        val replaced = sessions.conversation("main")!!
        register("work")
        sessions.switchAllTo()
        assertNotSame(replaced, sessions.conversation("main"))

        replaced.heard("{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"conv-1\"}\n")
        assertEquals(emptyList<String>(), born)
    }

    /** The account register is machine-wide and outlives a test, so what a test adds it takes away. */
    private fun register(id: String) {
        AccountsState.getInstance().remember(AccountsState.Account().apply { this.id = id })
        ClaudeAccounts.getInstance().currentId = id
    }

    override fun tearDown() {
        ClaudePreferences.mode = ""
        ClaudePreferences.effort = ""
        ClaudePreferences.model = ""
        runCatching {
            AccountsState.getInstance().accounts().forEach { AccountsState.getInstance().forget(it.id) }
            ClaudeAccounts.getInstance().currentId = ""
        }
        super.tearDown()
    }
}
