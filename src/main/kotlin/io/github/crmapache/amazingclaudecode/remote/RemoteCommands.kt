package io.github.crmapache.amazingclaudecode.remote

/**
 * What a client that is not this IDE is allowed to ask for.
 *
 * A channel that can send a message to the agent is a channel that can run commands on the work
 * machine - the agent has a shell. So the question is not "what should we block" but "what is worth
 * allowing", and the answer is written as a list rather than as a set of exceptions: a list that
 * forgets an entry refuses something harmless, while exceptions that forget one hand a phone the
 * ability to install plugins.
 *
 * Anything not named here is refused, including a message type that does not exist yet. That is the
 * part that actually holds: the protocol grows, and a new kind of message must not become reachable
 * from outside merely because nobody remembered this file. RemoteCommandsTest enforces exactly that -
 * it reads the protocol and fails until every type in it has been decided on here.
 */
internal object RemoteCommands {

    /**
     * Reading the feed needs nothing: it arrives on its own. What is here is what a person does with
     * it - answer, ask, stop, and open a tab to start something new.
     */
    val ALLOWED = setOf(
        // Being caught up on joining. Without it a remote client is a blank screen.
        "ready",
        "prompt",
        /**
         * The same door as "prompt" above and nothing wider: a message said when the agent comes free
         * rather than this second, and taking one back or putting the list in another order.
         *
         * The queue is exactly what a phone needs to be trusted with. A message queued from a sofa used
         * to wait inside that page, and a page in a pocket is thrown out by the browser without warning -
         * so the one thing the button promised was the one thing it could not do (see SessionQueue).
         */
        "queuePrompt",
        "unqueuePrompt",
        "reorderQueue",
        /**
         * "Don't carry on" under a limit's wait - narrower than everything above: it only takes back a message
         * the panel itself was going to say into this conversation (see ClaudeSessionHub.cancelCarryOn). A
         * limit running out at night is exactly what a phone sees first, and saying no to the morning's
         * carry-on from it is the point.
         */
        "cancelCarryOn",
        "permissionDecision",
        "planDecision",
        "askAnswer",
        "askDismiss",
        "stop",
        "kill",
        "stopTask",
        /**
         * A question beside the conversation (`/btw`) and taking one back - narrower than `prompt` above,
         * not wider: the answer comes out of the conversation this device may already write into, with no
         * tools at all, nothing is written into the transcript, and it goes back to the one phone that
         * asked (see ClaudeSessionHub.askAside). A long run watched from a sofa is exactly where "what are
         * you on right now?" is worth asking without stopping anything.
         */
        "sideQuestion",
        "sideQuestionCancel",
        /**
         * Rewinding a conversation to one of the person's messages, and the dialog's question before it
         * (see Rewind). No wider than `prompt` above: it changes what this same conversation remembers,
         * which a message changes too, and the code part puts back only what the agent's own tools wrote -
         * work a phone was already allowed to set going. The phone has the dialog at the message's three
         * dots, where a quote and a fork already live.
         */
        "rewindPreview",
        "rewind",
        /**
         * Starting a conversation of one's own. Confirmed deliberately: a freshly started IDE has no
         * conversations at all, and a phone that cannot open one would show an empty project and be
         * useless precisely when it is wanted. It starts no more than sending a message does - that
         * starts a process too.
         *
         * It carries the model, the effort and the permission mode the conversation is to begin in
         * (see SessionLaunch), and that includes the loose modes - which is a decision, not an
         * oversight. `setMode` below is still refused: the difference is between choosing how a
         * conversation of one's own begins and reaching into one somebody is working in at the desk.
         * The choice applies to that conversation and writes nothing into this machine's settings, so
         * a tab started from a sofa decides nothing about the next one opened at the keyboard.
         */
        /**
         * The project's past conversations, and opening one of them.
         *
         * Reading the list is no more than the channel already carries: it is titles and dates of
         * conversations whose whole contents this device may already ask for. Opening one starts a
         * process with that transcript - the same act as sending a message, which starts one too.
         *
         * A phone opens it in a tab of its own rather than in whichever tab is on screen at the desk
         * (see the mobile client): from across the city there is no telling whether somebody is in the
         * middle of using that one.
         */
        "history",
        // A page further back in a conversation the device may already open in full through
        // "resumeSession" below - reading it a page at a time rather than opening a whole second tab
        // for it is no wider a door.
        "historyPage",
        "resumeSession",
        /**
         * Searching the conversations - the same words "historyPage" already hands out, found rather
         * than paged. The answer is a list of snippets small enough for a relay frame, and nothing about
         * it runs anything: the index is built on this side whether a phone asks or not. The model's
         * search is a `claude -p` with read-only tools inside a folder of plain text (see AiSearch) -
         * the same act as the improve button would be, and narrower than "prompt", which is allowed.
         * Cancelling one is taking back one's own request.
         */
        "search",
        "searchAi",
        "searchCancel",
        "newSession",
        "renameSession",
        /**
         * Dictating from a phone.
         *
         * The one voice message a device may send, and it asks for a token rather than for a
         * microphone: the phone records with its own (a phone in a hand is closer to a mouth than a
         * laptop across the room ever is) and talks to Deepgram directly, so nothing about this reaches
         * the microphone on the work machine - `voiceStart` and the rest stay refused below.
         *
         * What comes back expires in a minute and transcribes only (see VoiceGrant): it cannot read the
         * account, cannot make keys, and is worthless by the time a phone left on a train is opened.
         * The key itself never leaves the keychain. It is refused outright unless voice input has been
         * switched on at the desk and a key left there, so a plugin nobody has configured hands out
         * nothing at all.
         *
         * The audio deliberately does not travel through the relay. A live voice crossing a server whose
         * whole design is that it carries only sealed envelopes would be the one thing it must never
         * carry - and it would arrive late, having gone twice as far.
         */
        "voiceToken",
        /**
         * How this conversation thinks: the model it runs and how long it deliberates.
         *
         * Both are about the cost and the quality of the next turn and about nothing else - neither one
         * widens what the agent may touch, which is what every other refusal on this list is guarding.
         * A person who picks up a phone to unblock a run and finds it grinding through a refactor on
         * Haiku, or burning a subscription on `max` for a one-line fix, is looking at the one thing
         * about the run they can neither see nor change from here.
         *
         * `setMode` stays refused right below, and the difference is the whole line: the mode decides
         * whether the agent asks before it writes, and the conversation may have somebody sitting in
         * front of it. Choosing how a conversation of one's OWN begins - mode included - travels with
         * `newSession` above.
         *
         * Neither writes this machine's settings when it comes from here. At the desk both are also a
         * choice about what the next tab starts on; from a sofa that would be deciding the shape of
         * work somebody else may be about to begin at the keyboard, and it is the same objection
         * `setDefaultMode` is refused for (see SessionCommands, which passes `remember = local`).
         */
        "setModel",
        "setEffort",
        /**
         * Fast mode for the conversation on screen, on the same terms as the effort beside it: it is about what
         * a turn costs and how soon it answers, it widens nothing the agent may touch, and it writes no setting
         * at all - not even at the desk (see SessionLaunch.fast).
         */
        "setFastMode",
        /**
         * The MCP servers of the conversation on screen: which are up, which want a sign-in, which
         * failed and why - and adding and removing one.
         *
         * The reading half needs no argument: `/mcp` is a question asked of a running conversation, and
         * this device may already send that conversation anything at all. Reconnecting is the same
         * question asked twice.
         *
         * Adding is the one on this list that genuinely runs code on the work machine - the config it
         * writes is read at the next launch, and a `stdio` server IS a command line. It is allowed
         * anyway, and the reason is the one that governs the whole channel: what is on the other end is
         * not "a phone" but this machine's owner, holding a device they paired by carrying a fingerprint
         * across the room and confirming it at the keyboard. `prompt`, allowed since the first day,
         * hands that same person a shell through the agent - a door incomparably wider than a line in
         * `.mcp.json`. Refusing this one bought no safety; it bought a screen that could see a server
         * was down and nothing else.
         *
         * `mcpAuthenticate` is allowed with a condition the IDE checks rather than the phone: the CLI
         * answers a sign-in with an address and says whether it expects the browser's callback on a port
         * of its own on THIS machine. For an OAuth server it does, and a page opened on a phone would be
         * redirected to a port the phone does not have - so that answer is refused out loud and the row
         * stays "at the desk". A claude.ai connector is signed in on claude.ai itself
         * (`callbackExpected: false`, measured on 2.1.263), and its address is handed to the phone to
         * open (see ProjectCatalog.authenticateMcp).
         *
         * What comes back is cut down on the way out - a server's command line is a path on that machine
         * and sometimes a secret in an argument, and the phone is never shown either (see
         * RemoteFeed.forPhone).
         */
        "mcpList",
        "mcpReconnect",
        "mcpAuthenticate",
        "mcpAdd",
        "mcpRemove",
        /**
         * The installed plugins and the marketplaces they came from - reading only.
         *
         * What it buys is the question a person actually has in front of a conversation: which skills
         * and commands this agent has at all. Installing, enabling and disabling stay refused below -
         * they fetch and run somebody else's code, and unlike an MCP line in a config that is not a
         * decision with a visible blast radius.
         *
         * A marketplace names where it came from, and that is sometimes a folder on the machine - it is
         * replaced on the way out, and the catalogue is cut to the frame's budget (see
         * RemoteFeed.forPhone): a frame over the cap is thrown away whole rather than shortened, so a
         * machine with two hundred plugins available would leave the screen with nothing at all.
         */
        "pluginList",
        "marketplaceList",
        /**
         * Which Claude account the work is billed to.
         *
         * This used to be refused whole, on three arguments. Two of them survive and keep their own
         * messages refused below - adding an account opens a terminal and a browser sign-in on that
         * machine, which a sofa cannot finish. The third was that choosing an account decides what
         * every future conversation runs on, and that one was simply the wrong comparison: an account
         * is not a preference like the permission mode, it is the answer to "whose subscription is
         * paying", and the person paying is the person holding the phone. Running out of a five-hour
         * window mid-evening with a second account signed in and no way to reach it is the exact
         * situation this channel exists for.
         *
         * The list travels with it, which is the part that changed on this side: it carries addresses
         * and plans (see AccountInfo), and until now the phone was told about a conversation's account
         * by an opaque id alone. It is the owner's own address on the owner's own paired device, sealed
         * end to end - and without it the screen cannot say which account it is about to switch away
         * from. `accounts` and `accountOutcome` are on RemoteFeed.PROJECT_FACTS to match.
         *
         * `accountForget` and `accountLogout` are destructive and are allowed, with the difference said
         * out loud on the screen that offers them: forgetting drops a credential drawer from THAT
         * machine and leaves the account alone, while logging out revokes the credential everywhere the
         * person is signed in. The phone asks before either (see mobile/screens/Accounts).
         */
        /**
         * The scenarios, whole: watching a round of work, unblocking it, and writing the next one.
         *
         * A scenario runs for hours with nobody in front of it - that is what it is for - and the two
         * things that happen while nobody is there are the two the watching half opens: it stops on a
         * question, and it goes wrong. Neither could be seen from anywhere but the desk, so a run begun
         * in the morning and stopped at ten past waited until somebody walked back to the machine.
         * `scenarioAnswer`, `scenarioPause`, `scenarioResume` and `scenarioStop` are that half; the
         * first is narrower than `permissionDecision`, allowed since the first day, and the other three
         * only ever make a run do LESS. `scenarioContinue` is `scenarioResume` over a run that ended
         * rather than paused - the same two conversations raised again over their own transcripts.
         *
         * The writing half used to be refused, on the argument that a scenario writes a file into the
         * repository and pressing play raises agents that work unattended over somebody's working copy.
         * Both facts are true and neither is the comparison that matters: `prompt` has been allowed
         * since the first day and hands the person on the other end a shell through the agent, which is
         * a door incomparably wider than a JSON file under `.claude/`. And the refusal bought nothing
         * anybody wanted - a screen that could watch a round of work go wrong at three in the morning
         * and not start the fixed one, or set the hour for tomorrow, or read what the card was actually
         * told. What is on the other end is not "a phone" but this machine's owner, holding a device
         * they paired by carrying a fingerprint across the room.
         *
         * So: `scenarioSave`, `scenarioDelete`, `scenarioDuplicate` and `scenarioFetch` are the editor;
         * `scenarioPlace` is a row dragged to a new place on the shelves, which is the editor's own "Kept in"
         * without the rest of the form;
         * `scenarioDraft` and `scenarioDraftCancel` are a model writing one out of a sentence (a run
         * with read-only tools inside the project - see ScenarioAuthor); `scenarioRun` is play;
         * `scenarioTell` is words for the main thread of a run that is going, which is the same door as
         * `prompt` into a conversation that happens to be a run's;
         * `scenarioSchedule` and `scenarioUnschedule` are the hours; `scenarioRunDelete` and `scenarioRunStar`
         * are the history;
         * and `scenarioLog` is what one step actually said, handed over a page at a time at the size a
         * phone can carry (see ScenarioDesk.sendLog) rather than refused for being large.
         *
         * The two destructive ones - deleting a scenario, stopping a run - are asked about first on the
         * screen that offers them (see mobile/screens/Scenarios).
         */
        "scenarios",
        "scenarioFetch",
        "scenarioOpen",
        "scenarioAnswer",
        "scenarioTell",
        "scenarioPause",
        "scenarioResume",
        "scenarioContinue",
        "scenarioStop",
        "scenarioSave",
        "scenarioDelete",
        "scenarioDuplicate",
        "scenarioPlace",
        "scenarioDraft",
        "scenarioDraftCancel",
        "scenarioRun",
        "scenarioSchedule",
        "scenarioUnschedule",
        "scenarioRunDelete",
        "scenarioRunStar",
        "scenarioLog",
        /*
         * The queue - rounds of work taken one at a time over one working copy (see ScenarioQueue).
         *
         * Allowed by the same argument as the rest of this block, and by a sharper one of its own: a queue
         * exists to be filled in the evening and to run through the night, which means every moment worth
         * touching it happens when nobody is at the desk. It stops on a run that did not finish well, and
         * the only two answers to that - carry on from here, or drop what is left - are answers a person
         * gives from wherever they happen to be. `scenarioQueue` adds a turn, which raises agents no
         * differently from `scenarioRun` above; the rest only ever reorder or REMOVE work.
         */
        "scenarioQueue",
        "scenarioQueueRemove",
        "scenarioQueueMove",
        "scenarioQueueMode",
        "scenarioQueueGoOn",
        "scenarioQueueClear",
        "accountList",
        "accountUse",
        "accountRename",
        "accountForget",
        "accountLogout",
    )

    /**
     * Named rather than left to fall through, so that the test above can tell "decided against" from
     * "never looked at". The reasons differ and are worth keeping:
     *
     * - `bash`, `setExecutablePath`, `plugin*` (bar the list), `marketplaceAdd`/`marketplaceRemove` run
     *   or install code on the work machine outright;
     * - `clipboardRead`/`clipboardWrite`, `pick`, `dropped`, `openExternal`, `openDevTools`, `cursor`
     *   reach for the machine's own surfaces - a phone asking to open a URL on someone's desktop is a
     *   small primitive of remote control;
     * - `setMode`/`setDefaultMode`/`setDefaultModel`/`setDefaultEffort` reach a conversation somebody
     *   may be working in at the desk, or decide what every future one starts with. Choosing how a
     *   conversation of one's own begins is a different act and travels with `newSession` above, and
     *   the model and the effort of the one on screen travel above too - they change what a turn costs,
     *   not what it may touch;
     * - `closeSession` kills a live process, and destroying work from another device is not among the
     *   things a phone is for;
     * - `login`/`logout`, `accountAdd` and `designLogin` open a terminal on that machine and hand it a
     *   browser sign-in - a thing a sofa cannot finish, whoever asked for it;
     * - a sign-in whose callback the CLI catches on a port of that machine is refused by the IDE at the
     *   moment the CLI says so, not by this list - see `mcpAuthenticate` above.
     */
    val DENIED = setOf(
        /**
         * What one agent of a workflow said, read off its transcript on disk (see WorkflowAgents).
         *
         * Refused for the plain reason that nothing over there asks for it: a fold on the phone shows
         * what the run's own report carries, and the panel that reads the disk is the one standing on
         * the machine the files are on. On its merits the door is narrow - one file the CLI wrote about
         * a run this device may already read the feed of - so this is a door left shut until something
         * needs to walk through it, not a refusal on principle.
         */
        "agentTranscript",
        "bash",
        /**
         * Deleting a past conversation from the history (see ProjectCatalog.deleteConversation). It goes to
         * the trash of the machine the IDE stands on, where nobody holding the phone can take it back out -
         * so it is a press for the desk only, like closing a tab.
         */
        "deleteConversation",
        "renameConversation",
        "closeSession",
        "reorderGroups",
        // The same list, one step finer: the order the tabs at the desk are drawn in, which a phone has
        // no picture of and no reason to rearrange.
        "reorderTabs",
        /**
         * A name typed into a tab at the desk (see ClaudeSessionHub.nameSession).
         *
         * Refused for the reason `agentTranscript` is: nothing on the phone asks for it - its list has no
         * field to type a name into. On its merits the door is narrow - a line in the transcript of a
         * conversation this device may already write into - so it moves up to ALLOWED the day the phone
         * grows the field, rather than being refused on principle.
         */
        "nameSession",
        "setMode",
        "setDefaultMode",
        /**
         * The other two thirds of the same screen: what a new tab starts ON.
         *
         * Refused for the reason `setDefaultMode` is, and it is the reason `setModel` and `setEffort` are
         * allowed with `remember = local`: a pick made from a sofa is about the conversation on screen,
         * while these settle the shape of work somebody is about to begin at the keyboard. What they
         * resolve to the phone is told - it starts its own conversations from that (see the inventory's
         * `prefs`) - and writing them is not its to do.
         */
        "setDefaultModel",
        "setDefaultEffort",
        "setComposerLayout",
        /**
         * How a pasted text behaves in the input field - a machine-wide setting like the layout above,
         * and about the panel on the desk. The phone does not fold pastes at all: it has no clipboard
         * chip to fold them into.
         */
        "setPasteCollapse",
        /**
         * Which key sends a message - the same kind of setting as the two above, and about a keyboard the
         * phone does not have: there a message goes by a button held under the thumb (see sendKey.ts).
         */
        "setSendKey",
        /**
         * Which of Claude Code's settings layers the project loads, and the screen's question about what
         * the repository sets right now (see SettingSources).
         *
         * Refused harder than the machine-wide settings around it, and for a different reason: this one
         * decides which account is billed and which address the requests of a machine nobody is sitting
         * at go to. A wrong press here does not make a panel look odd on the desk - it moves the work
         * onto somebody else's gateway, quietly, in a repository the person on the sofa cannot see.
         *
         * The question is refused along with the answer: the phone has no such screen, and its answer
         * costs a `claude --help` on the machine at the desk.
         */
        "setSettingSources",
        "askSettingSources",
        /**
         * Claude Code's own settings (see ClaudeConfigDesk) - the machine's CLI, for every project and the
         * terminal too, like the defaults refused above: what the next session at the keyboard starts with
         * is not a sofa's to settle. The question goes with the change: the phone has no such screen, and
         * its answer costs a run of the CLI on the machine at the desk.
         */
        "askClaudeConfig",
        "setClaudeConfig",
        /**
         * How much colour the gauges keep - a machine-wide setting beside the ones above, and settled the
         * same way as the language below it: the phone obeys it without being able to set it. It is handed
         * the figure as a fact of the project (see RemoteFeed), so somebody who damped the red at the desk
         * does not meet it again on the sofa.
         */
        "setCalmColors",
        /**
         * Which indicators around the input field are shown - a machine-wide setting about the desk's own
         * row: the context bar, the rings, the token counter, the bubble and the heart. The phone has
         * neither the counter nor the buttons, and it is not even told the setting (see
         * ProjectCatalog.sendIndicators) - its strip is drawn for a thumb, not trimmed for a panel.
         */
        "setHiddenIndicators",
        /**
         * The models added by hand (see CustomModels.tsx) - a machine-wide setting beside the ones above,
         * and settled the same way: the phone is handed the list as a fact of the project (see
         * RemoteFeed) and offers it in the run sheet, but a model is added on the machine whose Claude
         * Code will be launched with the name, in front of the provider it was set up for.
         */
        "setCustomModels",
        /**
         * The language of the interface, which is a machine-wide setting like the ones above it: the panel
         * on the desk speaks it too, and so do the push notifications this side writes. A phone that could
         * change it would be changing the language of a screen its owner is not looking at.
         *
         * The phone is not left in English by it - it is handed the language in force as a fact of the
         * project (see RemoteFeed) and speaks it without being able to set it.
         */
        "setLanguage",
        /**
         * The panel's theme and its text size - machine-wide settings about the screen on the desk, one of
         * them its zoom. Refused like the language above, and unlike the language the phone is not even
         * handed them: it follows its own light or dark the way every app on it does (see
         * mobile/main.tsx), and its type is drawn for a thumb rather than scaled from a console font.
         */
        "setTheme",
        "setTextSize",
        "setFontFamily",
        // The machine's font families, for the desk's own font screen.
        "fontFamilies",
        /**
         * The tabs coming back after a restart: the desk's drafts and pins, the tab on the desk's screen, and
         * the switch for the whole thing. A phone has an input field, pins and a screen of its own, and
         * reporting any of them as the desk's would put its half-typed words into the panel, its pins over the
         * desk's conversation, and pull the desk's panel onto whatever tab the sofa is looking at. The switch is
         * machine-wide like the ones above.
         */
        "saveDraft",
        "savePins",
        "tabShown",
        "setRestoreTabs",
        /**
         * A closed tab opened again, and one of the desk panel's own tabs reported closed (see ClosedTabs).
         * A phone cannot close a tab (`closeSession` above), so it has nothing to undo; and opening one again
         * puts a tab on the desk's strip, with the draft that was in it, which is the desk's to decide.
         */
        "reopenTab",
        "panelTabClosed",
        /**
         * The pencil on a queued message: the whole message back into the asker's field (see
         * ClaudeSessionHub.takeQueued). Refused because the phone has no such button, not on principle -
         * the door is no wider than "unqueuePrompt", which is allowed. What stands in the way of the button
         * is the answer: it carries the message in the desk field's pieces, the bytes of a pasted image
         * among them, and the phone's field is plain text with photos of its own, while a frame back to it
         * holds 256 kilobytes - a queued photo alone can be more.
         */
        "takeQueued",
        /**
         * Whether a message carries what the desk's editor shows (see EditorContext) - a machine-wide
         * setting, like the ones above, and about an editor the phone is nowhere near. The `editor` flag on
         * a phone's own message is ignored for the same reason (see SessionCommands).
         */
        "setShareEditor",
        /**
         * Whether the desk panel's text fields check spelling (see ClaudePreferences.spellcheck) - a machine
         * setting about the desk's keyboard. A phone's field is checked by the phone's own keyboard, which
         * this switch does not reach and should not.
         */
        "setSpellcheck",
        /**
         * Whether the desk panel's feed has its timeline (see ClaudePreferences.timeline) - a machine setting
         * about a strip the phone does not draw at all.
         */
        "setTimeline",
        /**
         * Putting back the files a turn changed. The phone draws the list and nothing on it to press: a revert
         * is decided looking at the file, and the file is on the desk. The rows show there as put back all the
         * same, because the outcome is said to every client.
         */
        "revertChanges",
        /**
         * The sparkle button beside the paperclip and the text it asks by.
         *
         * `setImproveInstructions` writes a machine-wide setting, and belongs with `setDefaultMode` above
         * it for the same reason: a decision about every future press is not one to make from a sofa.
         *
         * `improvePrompt` is refused for a plainer reason - the phone has no such button, and a door is
         * opened when something needs to walk through it, not in advance. On its merits it is a narrow one:
         * a run with no tools, no conversation and nothing written anywhere (see PromptImprover), which is
         * less than `prompt` already grants. When the phone grows the button, this moves up to ALLOWED.
         */
        "improvePrompt",
        "setImproveInstructions",
        "setExecutablePath",
        // Turning remote access on or off, and choosing the relay, are decisions about the channel
        // itself. A device that could make them could also point this IDE at a relay of its own.
        "setRemoteEnabled",
        "setRelayUrl",
        // Pairing is the panel's business alone. A device that could start one, approve one, or revoke
        // another device would be answering the single question it must never answer: whether to trust
        // itself.
        "startPairing",
        "cancelPairing",
        "approvePairing",
        "refusePairing",
        "revokeDevice",
        "revokeAllDevices",
        "refreshUsage",
        "checkAuth",
        "login",
        "logout",
        /*
         * Adding an account, and stopping halfway through adding one.
         *
         * The rest of that screen is allowed above; these two are not, and it is not a matter of degree.
         * Adding opens a terminal on the work machine and runs `claude auth login` in it, which sends a
         * browser there for the sign-in - and a person on a sofa has no way to finish it. What they would
         * get for the press is a terminal tab waiting on somebody's desk, a credential drawer on
         * somebody's disk and a screen stuck on "Signing in…" for ten minutes. Cancelling has no meaning
         * without it.
         */
        "accountAdd",
        "accountCancel",
        /*
         * Signing a row in again when its drawer has lost the credential, and stopping the wait for it. The
         * same terminal and browser on the work machine as adding one, into that row's own drawer.
         */
        "accountSignIn",
        "accountSignInStop",
        /*
         * Authorizing Claude Design. A terminal and a browser sign-in on somebody's machine, in that
         * account's credential drawer - the same thing `accountAdd` above is denied for, and the phone
         * has no terminal to finish it in either.
         */
        "designLogin",
        "trace",
        "sound",
        "soundSettings",
        "pick",
        "dropped",
        "openDevTools",
        // The IDE's own settings dialog, raised over somebody's desk, about keys a phone has none of.
        "openKeymap",
        "openExternal",
        /**
         * Opening a file in the editor at the desk. It reaches the machine's own surfaces exactly as
         * `openExternal` above does - a phone asking to raise a file in somebody's IDE is remote control
         * of that IDE - and it names a path, which is the one thing this side deliberately never sends
         * outwards (see RemoteFeed).
         */
        "openFile",
        "cursor",
        "clipboardRead",
        "clipboardWrite",
        // A report that a batch did not survive the trip into an embedded browser. It describes the road
        // between this IDE and its own panel, and a device across the network has no such road to speak
        // about - it is handled by the window itself in any case (see ClaudePanel).
        "channelLoss",
        // The conversation on screen for the right-click menu, and `/status` asking about it: both answered by
        // the window itself (see ClaudePanel) - a menu only an IDE window has, and a card for its own feed.
        "sessionMenu",
        "sessionInfo",
        /*
         * A conversation into a terminal of the IDE, the terminal brought to the front, and the terminal closed to
         * give it back (see TerminalDesk). All three act on THIS machine's screen: a terminal opened over somebody's
         * desk is work nobody on a sofa can do, and closing one ends whatever its CLI was doing. The phone sees the
         * state - the tab waits, and says why - and writes into the queue as before.
         */
        "toTerminal",
        "showTerminal",
        "fromTerminal",
        // Writing a file onto the machine at the asking of whoever is on the line. The picture itself is
        // harmless; a message that makes the IDE write files is not, and the statistics tab it comes from
        // is the panel's alone anyway.
        "saveImage",
        // The same, for anything pasted into the panel: it writes a file on this machine, and the path it
        // answers with names a folder on it. A phone attaches its pictures through its own screen and
        // needs no file of ours to point at.
        "savePastedFile",
        // The picture behind a chip, read off this machine's disk by a path the request names - and a
        // phone has no pointer to hover with, so it never shows one anyway (see ImagePreviews).
        "previewImage",
        // The same picture opened in the editor at the desk, after writing it to this machine's disk - the
        // phone's editor is not this one, as with openFile.
        "openPicture",
        /*
         * The feedback screen. feedbackReport builds a report out of a conversation's journal, which is the
         * conversation; feedbackOpen is harmless on its own and is refused with it, so that the screen is
         * one thing rather than a screen with a reachable edge.
         *
         * They are handled by the panel's own window in any case (see ClaudePanel), which a remote client
         * never reaches - this list says so out loud rather than relying on that.
         */
        "feedbackOpen",
        "feedbackReport",
        /*
         * Voice input, refused whole (see VoiceDesk).
         *
         * The microphone belongs to the machine with the IDE on it, and a message that opens it from
         * across the network is a listening device, whatever it was meant for. The settings around it are
         * refused for the reasons their neighbours above are: the key is a secret in this machine's
         * keychain, and the hotkeys are decided at the keyboard they will be pressed on.
         *
         * The words themselves need nothing here: a dictation ends as an ordinary draft in the input
         * field, and what is done with it travels as `prompt` like anything else somebody typed.
         */
        "voiceStart",
        "voiceStop",
        "voiceCancel",
        "voiceConfig",
        "voiceEnabled",
        "voiceLanguage",
        "voiceDevice",
        "voiceTrainingOptOut",
        "voiceKey",
        "voiceBalance",
        "voiceCaptureHotkey",
        "voiceStopCapture",
        "voiceClearHotkey",
        /*
         * Installing a plugin, and adding the marketplace that supplies them.
         *
         * These fetch and run somebody else's code on the work machine - hooks and skills execute - so
         * they belong with `bash` rather than with the list above them. Uninstalling, enabling and
         * disabling are refused alongside them: they run nothing, but they silently change what the
         * agent at the desk can do, and the person there would learn of it from a broken workflow rather
         * than from any line on any screen. Reading the list is allowed (see `pluginList` above) - that
         * is the question somebody in front of a conversation actually has.
         */
        "pluginInstall",
        "pluginUninstall",
        "pluginEnable",
        "pluginDisable",
        "marketplaceAdd",
        "marketplaceRemove",
        // The statistics are about the whole machine - every project by name, the phones paired, the
        // hours kept - and the tab that shows them lives in the panel alone. A phone neither reads the
        // book nor writes into it: what it does is counted on this side, where it is seen arriving.
        "statistics",
        "stat",
        // The anonymous usage report: the answer to whether it may go, and the report shown before it is
        // allowed. The answer is the machine's and its owner's, given at the desk - a phone saying yes on
        // somebody's behalf is exactly the consent the question exists to avoid. The panel's own window
        // handles both, which a phone's message never reaches in the first place (see ClaudePanel).
        "setUsageStats",
        "usageStatsPreview",
    )

    /**
     * Whether a remote client may ask for this.
     *
     * Deliberately not "is it in DENIED": an unknown type is refused as well. The two lists exist so
     * that a new message has to be thought about, not so that one of them can be consulted.
     */
    fun allows(type: String): Boolean = type in ALLOWED

    /**
     * Whether the payload is allowed as well as the type.
     *
     * "Always allow" is not an answer to a question - it writes a permanent rule into the machine's
     * settings, and the agent's reach grows by it for good. Granting that from a sofa is a different
     * act from unblocking one step, so a remote "always" is served as a plain "once" and the client is
     * told why.
     */
    fun soften(type: String, decision: String): String =
        if (type == "permissionDecision" && decision == "always") "once" else decision
}
