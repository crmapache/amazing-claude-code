/**
 * Everything the panel says, in English - and the source of truth for every other language.
 *
 * The shape is the contract. Every other dictionary is declared as `Dict`, which is `typeof en`, so the
 * compiler - not a reviewer - is what fails when a key is missing, a key is spelled differently, or a
 * string that takes a number is translated as a plain string. A dictionary cannot be half-finished here
 * the way a properties file can.
 *
 * Rules for writing entries:
 *
 * - Anything with a value in it is a function, not a template with `{0}` in it. The argument gets a name,
 *   the compiler checks the call, and a translator sees what they are given rather than a numbered hole.
 * - Grouped by where it is read, not by what type of word it is: everything the menu says is under
 *   `menu`, everything the composer says is under `composer`. Somebody translating works screen by
 *   screen, and a screen scattered across the file is a screen translated inconsistently.
 * - Product names stay as they are in every language: Claude Code, MCP, Opus, Sonnet, Haiku, Git, PR.
 *   So do the names of the CLI's own tools (READ, EDIT, BASH) - they are identifiers, not words.
 * - The house dash is a plain hyphen with spaces around it, as the English copy has always written it.
 *   Every translation keeps that rather than reaching for its own typographic dash.
 */

export const en = {
  common: {
    back: 'Back',
    close: 'Close',
    closeMenu: 'Close menu',
    loading: 'Loading…',
    cancel: 'Cancel',
    /** The percentage a switched-off sound shows instead of its volume. */
    muted: 'muted',
    /** "7 on" beside the sound row - how many of the alerts are still switched on. */
    countOn: (n: number): string => `${n} on`,
  },

  menu: {
    /** The head of every screen: the word in caps, and the line under it saying what is inside. */
    titles: {
      menu: { title: 'MENU', hint: 'everything the panel keeps out of the way' },
      history: { title: 'HISTORY', hint: 'past conversations of this project' },
      mcp: { title: 'MCP SERVERS', hint: 'status · sign in · reconnect' },
      plugins: { title: 'PLUGINS', hint: 'installed · browse · marketplaces' },
      settings: { title: 'SETTINGS', hint: 'how the panel behaves and sounds' },
      appearance: { title: 'APPEARANCE', hint: 'theme, text size and font' },
      font: { title: 'FONT', hint: 'what the panel is set in' },
      sounds: { title: 'SOUND ALERTS', hint: 'when the panel calls you' },
      calmColors: { title: 'NO-STRESS COLORS', hint: 'how the gauges are painted' },
      indicators: { title: 'INDICATORS', hint: 'what stays around the field' },
      remote: { title: 'REMOTE ACCESS', hint: 'state · relay · paired devices' },
      remoteAbout: { title: 'WHAT TRAVELS', hint: 'read this before you turn it on' },
      newChat: { title: 'NEW CHATS', hint: 'what a new tab starts with' },
      restoreTabs: { title: 'TABS ON START', hint: 'what comes back after a restart' },
      shareEditor: { title: 'EDITOR IN MESSAGES', hint: 'what goes along with a message' },
      newChatModel: { title: 'DEFAULT MODEL', hint: 'what a new tab starts on' },
      newChatEffort: { title: 'DEFAULT EFFORT', hint: 'how hard a new tab thinks' },
      newChatMode: { title: 'DEFAULT MODE', hint: 'what new tabs start in' },
      composerLayout: { title: 'COMPOSER LAYOUT', hint: 'where the input sits' },
      pasteCollapse: { title: 'PASTED TEXT', hint: 'when a paste folds into a chip' },
      spellcheck: { title: 'SPELL CHECK', hint: 'underlines under misspelled words' },
      sendKey: { title: 'SENDING A MESSAGE', hint: 'which key sends it' },
      keys: { title: 'KEYBOARD SHORTCUTS', hint: 'every key the panel answers to' },
      settingSources: { title: 'WHERE SETTINGS COME FROM', hint: 'which layers Claude Code loads' },
      claudeConfig: { title: 'CLAUDE CODE SETTINGS', hint: 'what /config changes' },
      improvePrompt: { title: 'IMPROVE PROMPT', hint: 'what the sparkle button asks for' },
      voice: { title: 'VOICE INPUT', hint: 'dictate instead of typing' },
      voiceLanguage: { title: 'SPOKEN LANGUAGE', hint: 'what dictation listens for' },
      voiceDevice: { title: 'MICROPHONE', hint: 'which one to listen through' },
      customModels: { title: 'CUSTOM MODELS', hint: 'ones Claude Code does not offer' },
      language: { title: 'LANGUAGE', hint: 'what the panel speaks' },
      accounts: { title: 'CLAUDE ACCOUNTS', hint: 'which subscription pays for the work' },
      feedback: { title: 'FEEDBACK', hint: 'how to get something changed' },
      feedbackLog: { title: 'DEBUG REPORT', hint: 'the whole report, to copy' },
      usageStats: { title: 'USAGE STATISTICS', hint: 'anonymous counts, only if you allow' },
      usageStatsReport: { title: 'WHAT GETS SENT', hint: 'the whole report, as it would go' },
    },

    rows: {
      history: { label: 'History', sub: 'Past conversations of this project' },
      statistics: { label: 'Statistics', sub: 'Hours, habits, achievements' },
      mcp: { label: 'MCP servers', sub: 'Status, sign-in, reconnect' },
      plugins: { label: 'Plugins', sub: 'Installed, browse, marketplaces' },
      remote: { label: 'Remote access', sub: 'State, relay, paired devices' },
      accounts: { label: 'Claude accounts', sub: 'Switch without signing out' },
      settings: { label: 'Settings', sub: 'Theme, sounds, new chats, language' },
      feedback: { label: 'Feedback', sub: 'How to get something changed' },
    },

    /**
     * The one advertisement in the panel: the author's other product, at the foot of the menu. The
     * name is not here on purpose - "Snakein" is a name, and a name is the same in every language.
     */
    author: {
      title: 'Got an interview coming up?',
      body: 'Ace it with an AI assistant. Try it free',
      tagline: 'real-time interview copilot',
    },

    /** The plugin's own name at the foot of the list, beside its version. Never translated. */
    footer: 'Amazing Claude Code GUI',
  },

  settings: {
    rows: {
      appearance: { label: 'Appearance', sub: 'Theme and text size' },
      sounds: { label: 'Sound alerts', sub: 'When the panel calls you' },
      calmColors: { label: 'No-stress colors', sub: 'How much colour the gauges keep' },
      indicators: { label: 'Indicators', sub: 'Which readings stay around the field' },
      newChat: { label: 'New chats', sub: 'Model, effort and permission mode' },
      restoreTabs: { label: 'Tabs on start', sub: 'Reopen what was open, drafts included' },
      shareEditor: { label: 'Open file and selection', sub: 'What goes along with each message' },
      composerLayout: { label: 'Composer layout', sub: 'Where the input sits' },
      pasteCollapse: { label: 'Pasted text', sub: 'When a paste folds into a chip' },
      spellcheck: { label: 'Spell check', sub: 'Underline misspelled words' },
      sendKey: { label: 'Sending a message', sub: 'Which key sends it' },
      keys: { label: 'Keyboard shortcuts', sub: 'Tabs, queue, search and the rest' },
      settingSources: { label: 'Settings sources', sub: "Which of Claude Code's layers load here" },
      claudeConfig: { label: 'Claude Code settings', sub: 'Its own - what /config changes' },
      improvePrompt: { label: 'Improve prompt', sub: 'What the sparkle button asks for' },
      voice: { label: 'Voice input', sub: 'Dictate with your own Deepgram key' },
      customModels: { label: 'Custom models', sub: 'Ones Claude Code does not offer' },
      language: { label: 'Language', sub: 'What the panel speaks' },
      usageStats: { label: 'Usage statistics', sub: 'Anonymous counts that help the plugin' },
    },

    /** The value beside the "Improve prompt" row: whose words the button asks by. */
    improveSummary: { builtIn: 'Default', custom: 'Custom' },
  },

  /**
   * What a new tab is born with. The three rows lead to three lists; the model and the effort share a
   * first entry that pins nothing at all.
   */
  newChat: {
    rows: {
      model: { label: 'Model', sub: 'What a new tab starts on' },
      effort: { label: 'Effort', sub: 'How hard a new tab thinks' },
      mode: { label: 'Mode', sub: 'What new tabs start in' },
    },
    /** The first entry of the model and effort lists, and the value beside their rows. */
    lastUsed: 'As last chosen',
    /**
     * Under that entry: what it amounts to right now. Without it the entry promises something unnamed -
     * the same reason "Automatic" in the language picker says which language the IDE is set to.
     */
    lastUsedNow: (value: string): string => `Follows the last pick - ${value}`,
  },

  /**
   * The screen where a model Claude Code does not offer is added by hand.
   *
   * It exists for one setup and says so: a proxy router or a gateway, where the models on the other end
   * are not the ones the CLI lists. On an ordinary sign-in the list Claude Code gives is the whole
   * truth, and a name added here is simply refused before the first turn - which the note has to say
   * before anybody types one in, not after.
   */
  customModels: {
    note: 'Claude Code names the models it knows about, and the menu shows exactly those. Working through a proxy or a gateway, add the identifiers it serves here and they will stand in the menu beside the rest.',
    warn: 'On an ordinary Claude sign-in there is nothing to add: a name Claude Code does not know is refused before the first turn.',
    placeholder: 'model identifier',
    add: 'Add',
    remove: 'Remove',
    /** Over the list of what has been added. */
    added: 'ADDED',
    /** The value beside the row in the settings list, and the screen with nothing on it yet. */
    none: 'None',
    count: (n: number): string => (n === 1 ? '1 model' : `${n} models`),
  },

  language: {
    note: 'The panel only. What language Claude answers in is a setting of Claude Code itself, shared with the terminal, and this does not touch it.',
    /** The first entry of the list: whatever the IDE itself is set to. */
    followIde: 'Automatic',
    followIdeSub: (language: string): string => `Follow the IDE - ${language} right now`,
    followIdeUnknown: 'Follow the IDE',
  },

  sounds: {
    turnFinished: { label: 'Turn finished', hint: 'Claude answered and is waiting for you' },
    permission: { label: 'Permission asked', hint: 'a tool call needs your approval' },
    question: { label: 'Question asked', hint: 'Claude asked you to pick an answer' },
    plan: { label: 'Plan ready', hint: 'a plan is waiting for your approval' },
    rateLimit: { label: 'Limit reached', hint: 'the subscription limit stopped the turn' },
    extraUsage: {
      label: 'Extra usage started',
      hint: 'the plan is used up - the work is now billed on top',
    },
    trouble: { label: 'Something broke', hint: 'an error, a dead process or a signed-out session' },
    play: 'Play it',
    playNamed: (sound: string): string => `Play ${sound}`,
    volumeOf: (sound: string): string => `${sound} volume`,
  },

  /**
   * The theme and the text size, on one screen: both are about how the panel looks rather than how it
   * behaves, and a person who came for one is likely to want the other. The unit of a size ("13 pt") is
   * the IDE's own and is written by the code in every language (see formatPoints).
   */
  appearance: {
    /** Over the two halves of the screen. */
    size: 'TEXT SIZE',
    theme: 'THEME',
    followConsole: 'As the console font',
    followConsoleSub: (size: string): string => `Follow the IDE's console font - ${size} right now`,
    own: 'A size of its own',
    ownSub: 'The panel alone - the editor, the terminal and the console stay as they are',
    smaller: 'Smaller',
    larger: 'Larger',
    followIde: 'As in the IDE',
    followIdeSub: (theme: string): string => `Follow the IDE - ${theme} right now`,
    dark: 'Dark',
    darkSub: 'Always dark, even in a light IDE',
    light: 'Light',
    lightSub: 'Always light, even in a dark IDE',
    /** The IDE's theme in the middle of the line above. */
    darkWord: 'dark',
    lightWord: 'light',
    /** The value beside the row in the settings list when nothing is chosen - "Auto · 13 pt". */
    auto: 'Auto',
    font: 'FONT',
    followConsoleFont: 'As the console font',
    followConsoleFontSub: (font: string): string => `Follow the IDE's console font - ${font} right now`,
    ownFont: 'A font of its own',
    ownFontSub: 'The panel alone - the editor and the terminal stay as they are',
    /** Under "A font of its own" once one is chosen. */
    ownFontChosen: (font: string): string => `${font}, in the panel alone`,
    /** Above the list of fonts: why only monospaced ones are offered. */
    fontsNote: 'Monospaced fonts this computer has. The feed is set like a terminal, so code and tables keep their columns.',
    /** Over the one switch about the feed itself (see ConversationTimeline). */
    conversation: 'CONVERSATION',
    timeline: 'Show conversation timeline',
    timelineHint: 'A dot for each of your messages, down the left of the feed',
  },

  /**
   * The tabs coming back after a restart - one switch, and the two sentences people ask about: what
   * comes back, and what it costs (nothing starts on its own, and the drafts stay on this machine).
   */
  restoreTabs: {
    label: 'Bring the tabs back',
    hint: 'The tabs, their conversations and what was being typed in them come back when the project opens again - after a crash of the IDE too',
    note: 'Nothing is started again: an agent comes up only when its tab is opened or written into. Drafts are kept on this machine, in the IDE’s own folder, and nowhere else.',
    on: 'On',
    off: 'Off',
  },

  shareEditor: {
    label: 'Send the editor along',
    hint: 'Each message carries the file open in the editor, and the lines selected in it - the way Claude Code does it in a terminal',
    note: 'Only from this panel: a message written on a phone carries nothing of the editor. The file’s chip in the input field has this same switch, and there a single message can go without it, or with it.',
    on: 'On',
    off: 'Off',
  },

  /**
   * The spell check of the panel's text fields - one switch. The note says who it is for (people writing in
   * several languages, whose every word in the others came up underlined) and that a phone is not touched.
   */
  spellcheck: {
    label: 'Check spelling',
    hint: 'Words the checker does not know get a red underline - in the message field and in the panel’s other text fields',
    note: 'Turn it off if you write in several languages and words in the others come up underlined. A message written on a phone is checked by the phone’s own keyboard, which this switch does not change.',
    on: 'On',
    off: 'Off',
  },

  /**
   * The anonymous usage statistics: the card that asks once, the switch in the settings, and the
   * report shown whole. The lists say exactly what UsageReport.kt sends and what it never reads -
   * change one and the other, and PRIVACY.md, change with it.
   */
  usageStats: {
    label: 'Send anonymous usage statistics',
    hint: 'While you use the panel, a few times a day: which features are used, how often, and how long sessions last',
    /** Under the switch once a report has gone - the moment written the machine's own way. */
    lastSent: (when: string): string => `Last sent ${when}`,
    notYet: 'Nothing has gone yet - the first report goes the next time you send a message.',
    sentTitle: 'WHAT IS SENT',
    sent: [
      'Counts for each day: minutes in the panel, messages, answers, conversations, edits',
      'How long each sitting lasted - never when it began',
      'Which features were used, and how often',
      'Built-in tools, model families and built-in commands, by name',
      'The versions of the plugin, the IDE and Claude Code, the operating system, the panel language and how the settings are set',
      'A random id made on this machine, so that one machine’s days can be told from another’s',
    ],
    neverTitle: 'NEVER SENT',
    never: [
      'Your messages, the answers, code, file names or paths',
      'Project names, or the names of your own commands, MCP servers and models',
      'Your Claude account or email - and your IP address is not stored',
      'Tokens, costs, or the hours of the day you work',
    ],
    offNote: 'Turning it off stops the reports and asks the service to delete everything already sent under this machine’s id.',
    seeReport: 'See exactly what gets sent',
    privacy: 'Privacy policy',
    reportNote: 'The whole report, as it would go next. Nothing else travels with it.',
    building: 'Building the report…',
    /** The value beside the row in the settings list. */
    on: 'On',
    off: 'Off',
    unasked: 'Not asked',
    /** The card above the input field. No close cross: closing without an answer would ask again. */
    card: {
      label: 'ANONYMOUS',
      title: 'Help make the plugin better?',
      body: 'Send anonymous counts of how the panel is used - which features, how often, how long. Never your code, messages, file names or anything that says who you are. You can turn it off in Settings at any time.',
      allow: 'Allow',
      decline: 'No thanks',
      more: 'What is sent',
    },
  },

  calmColors: {
    /** Over the sample: four gauges, one per step of the ladder. */
    sample: 'A GAUGE AT EVERY LEVEL',
    label: 'Colour in the gauges',
    hint: 'The whole ladder at 100%, one calm tone at 0%',
    keeps: 'Nothing else changes: an error stays red, a permission stays what it is. Those are things that happened, not a mood.',
    /**
     * The two ends of the slider, named beside the row in the settings list. Only the ends: everything
     * between them is the figure itself, and a per cent is a reading rather than a word - the same in
     * all ten languages, like `ctx 87%` over the input field (see calmColorsSummary).
     */
    full: 'Full colour',
    none: 'One tone',
  },

  indicators: {
    contextBar: { label: 'Context bar', hint: 'The strip over the field that fills as the conversation grows' },
    contextFigure: {
      label: 'Context figure',
      hint: '“ctx 42%” at the end of the bar - in the ordinary layout only; in the narrow ones it is the bar’s hover hint',
    },
    fiveHour: { label: '5-hour limit', hint: 'The ring for the plan’s five-hour window' },
    week: { label: 'Weekly limit', hint: 'The ring for the plan’s weekly window' },
    modelWeek: {
      label: 'A model’s weekly limit',
      /** Named by the model once the figures have said which - the server's own name, never translated. */
      named: (model: string): string => `${model} weekly limit`,
      hint: 'A model’s own week, as on the account page - shown only while the plan keeps one',
    },
    tokens: { label: 'Tokens today', hint: 'Spent today, across every project' },
    feedback: { label: 'Feedback button', hint: 'The bubble that opens the feedback screen - the menu keeps its own way in' },
    thanks: { label: 'Heart', hint: 'A star, a review, a word to a friend, or a tip' },
  },

  history: {
    empty: 'No past conversations here yet.',
    today: 'TODAY',
    earlier: 'EARLIER',
    /** The tabs closed by hand above the past conversations - see ClosedTabs.kt. */
    closed: 'RECENTLY CLOSED',
    /** On a row of them; the key is named on the latest one alone, the one it brings back. */
    reopen: (key: string): string => (key ? `Open again where it stood · ${key}` : 'Open again where it stood'),
    /** Beside the time on a closed fork's row. */
    fork: 'fork',
    messages: (n: number): string => (n === 1 ? `${n} message` : `${n} messages`),
    /** On a past conversation's row, under the hover; only where the IDE's trash takes this project's conversations. */
    delete: 'Delete',
    deleteTitle: 'Delete this conversation?',
    deleteNote: 'It goes to the trash, and can be put back from there.',
    /** Above the list when a delete did not happen: the conversation is open in a tab, or the trash would not take it. */
    deleteOpen: (title: string): string => `“${title}” is open in a tab. Close the tab to delete it.`,
    deleteRefused: (title: string): string => `“${title}” could not be moved to the trash, so it was not deleted.`,
  },

  search: {
    title: 'Search',
    /** The tooltip of the magnifier beside the slash. */
    button: 'Search the conversations',
    /** "Claude" is a name and is not translated - see the note on AUTHOR_PRODUCT in SideMenu. */
    tabs: { chat: 'This chat', project: 'All chats', ai: 'Ask Claude' },
    placeholder: 'Words, or a phrase "in quotes"…',
    aiPlaceholder: 'Describe what you are looking for - what it was about, roughly when…',
    /** Under the field of the model's tab: what pressing Find actually does, and what it costs. */
    aiNote: 'Claude reads this project\'s conversations · a run of its own, counts against your usage',
    find: 'Find',
    cancel: 'Cancel',
    retry: 'Retry',
    copy: 'Copy',
    /** The pill on the row under the pointer: pressing the row opens that message in its conversation. */
    openInChat: 'Open in chat',
    aiSearching: 'Reading the conversations…',
    /** "This chat" on a tab that has not said anything yet. */
    noChat: 'This tab holds no conversation yet - try all chats.',
    typeToSearch: 'Results will show up here.',
    aiEmpty: 'Describe it above and press Find.',
    nothing: 'Nothing found.',
    nothingHere: 'Nothing in this chat.',
    aiNothing: 'The model found nothing that fits.',
    results: (n: number): string => (n === 1 ? '1 result' : `${n} results`),
    /** At the foot, across the project: how many matched, and in how many conversations. */
    inChats: (n: number, chats: number): string =>
      `${n} in ${chats === 1 ? '1 chat' : `${chats} chats`}`,
    /** The status at the foot of the window, when the list holds only the best of what matched. */
    showing: (shown: number, total: number): string => `showing ${shown} of ${total}`,
    /** The same status for a list the model chose. */
    places: (n: number): string => (n === 1 ? '1 place the model points at' : `${n} places the model points at`),
    /** The keys the foot of the window offers - the words beside ⏎, → and ←. */
    you: 'You',
    more: 'Show the whole message',
    less: 'Show less',
    /** The × inside a field, there while it holds anything. */
    clear: 'Clear',
    /** The field's two switches, the pair Find in Files has - their tooltips; the caps on them (Cc, W) are not words. */
    matchCase: 'Match case',
    wholeWords: 'Whole words',
    /** Under an unfolded message that was cut to its budget: how much of it is on screen. */
    chars: (shown: number, total: number): string => `${shown} of ${total} chars`,
    failed: 'The search failed.',
    /** The label on the red strip - a word, so the sentence beside it can be the CLI's own. */
    failedLabel: 'FAILED',
    /** What the model has done so far, one line per step (see AiStep on the IDE's side). */
    steps: {
      grep: (subject: string): string => `searched for “${subject}”`,
      read: (subject: string): string => `read “${subject}”`,
      list: 'read the list of conversations',
      other: 'looked through the files',
      count: (n: number): string => (n === 1 ? '1 step' : `${n} steps`),
    },
    capsule: {
      /** The capsule in the feed's corner: the way back into the window it folded into. */
      reopen: 'Back to search',
      close: 'Close the search',
      /** On the veil over the feed while it is still on its way to the hit - a conversation opening, pages loading. */
      loading: 'Finding the message…',
      missing: 'not among the loaded messages',
      /** The arrows: one hit up or down THIS conversation, whatever the search was over. */
      previous: 'Previous match in this chat',
      next: 'Next match in this chat',
    },
  },

  /**
   * The scenarios: the hub where a round of work is written down, and the timeline of one run of one.
   *
   * The words for a state are chosen here rather than carried in the record, so a run opened in the
   * morning speaks whatever language the panel is set to now (see the note about the reducer above).
   */
  scenarios: {
    title: 'Scenarios',
    hint: 'rounds of work written down once',
    /** The tooltip of the button beside the magnifier. */
    button: 'Scenarios',
    /**
     * The three questions the hub answers, one band each: what exists, what is happening, what will
     * happen. Each carries its own count, so nothing has to be hunted for by scrolling.
     */
    bands: {
      scenarios: 'Scenarios',
      runs: 'Runs',
      queue: 'Queue',
      schedule: 'Schedule',
    },
    create: 'New scenario',
    /** What a scenario and its first stage are called before anybody renames them. */
    newName: 'New scenario',
    stage: 'Stage',
    /**
     * The strip above the shelves when a card has stopped to ask something.
     *
     * A run standing on a question is the one thing on this screen that is waiting for a person, and it
     * used to be a row like any other, found by scrolling. Now it is said at the top with the way into it.
     */
    asks: {
      one: 'One run has stopped to ask you something',
      many: (n: number): string => `${n} runs have stopped to ask you something`,
      answer: 'Answer it',
    },
    /**
     * A new scenario begins with a sentence rather than an empty form (see ScenarioAuthor on the IDE's
     * side). The form is what nobody wants to meet first; saying what the work is, anybody can do.
     */
    draft: {
      title: 'New scenario',
      subtitle: 'say what the round of work is - Claude writes it down',
      label: 'WHAT THE WORK IS',
      hint: 'Describe the round of work and Claude writes it down: what to do, in what order, and what has to be true at the end.',
      /** Under the field: why the wait is what it is. */
      keys: 'It reads the project and your skills first; at a high effort this can take a few minutes.',
      write: 'Write it for me',
      byHand: 'Build it myself',
      going: 'Reading the project and writing it…',
      /** The line under the title while a model is at it - the field takes no keystrokes meanwhile. */
      reading: 'reading the project',
    },
    play: 'Run',
    /** Under the name of a scenario written by a model and not yet kept. */
    unsaved: 'written by Claude · not saved yet',
    unsavedNote: 'Read it before you keep it: you asked in one sentence and got back stages of instructions to agents.',
    discard: 'Discard',
    /**
     * The hour a scenario starts at by itself (see ScenarioSchedule on the IDE's side). The row says the
     * rhythm and the clock; the words for "missed" have to carry, because nothing is ever started late.
     */
    when: {
      change: 'Change this scheduled run',
      /** On the button itself, where the row already says what it is about. */
      changeShort: 'Change',
      clear: 'Delete this scheduled run',
      at: 'At',
      hours: 'Hour',
      minutes: 'Minute',
      repeat: 'Repeat',
      onDay: 'On',
      repeats: {
        once: 'Once',
        daily: 'Every day',
        weekdays: 'Weekdays',
        weekly: 'Weekly',
      },
      weeklyOn: (day: string): string => `Every ${day}`,
      next: (when: string): string => `next ${when}`,
      /** On a row that carries more than one arrangement: the soonest, then the one after it. */
      then: (when: string): string => `then ${when}`,
      missed: (when: string): string => `missed ${when}`,
      /** In the gutter of the timetable, beside the hour itself. */
      missedShort: 'missed',
      /** How far off an hour is, the reading coming from the timetable rather than from a dictionary. */
      inTime: (reading: string): string => `in ${reading}`,
      /** The heading over the arrangements of one day. */
      today: 'TODAY',
      tomorrow: 'TOMORROW',
      /** And the same two days inside a row, where a date would have to be counted to be understood. */
      todayAt: (clock: string): string => `today ${clock}`,
      yesterdayAt: (clock: string): string => `yesterday ${clock}`,
      /** A scenario that asks nothing, so the arrangement carries no answers with it. */
      noAnswers: 'no answers needed',
      /** The clock on a scenario's row: it always adds one more (see Shelf). */
      another: 'Schedule a run',
      /** Over the form, so that adding one and changing one are not the same screen. */
      newTitle: 'adding one',
      editTitle: 'changing one',
      clearTitle: 'Delete this scheduled run?',
      /** A scheduled run whose scenario is on neither shelf - all that is left to do is drop it. */
      orphan: 'Its scenario is not on either shelf',
      /** On a scenario's row, when it has more than one arrangement and no single rhythm to name. */
      scheduled: (count: number): string => `${count} scheduled`,
      /**
       * The file of hours could not be read at all, which is not the same as having none in it.
       *
       * Said where the list would be, because an empty section says the wrong thing here: it reads as
       * "my mornings are gone", and the ones set up again do not save either - nothing is ever written
       * over a list that could not be read.
       */
      unread: 'The scheduled runs could not be read - the file on this machine may be damaged. Nothing is lost: nothing is ever written over a list that could not be read.',
      needsIde: 'It starts only while this IDE is open. An hour that passes with it closed is not run late - the row says it was missed.',
      /** The same fact, short, beside the tabs of the schedule band. */
      needsIdeShort: 'starts only while this IDE is open',
      runNow: 'Run it now',
      /** Above the answers in the form: at that hour there is nobody at the keyboard to give them. */
      itAsksFor: 'IT ASKS FOR',
      answeredNow: 'Answered now, because at that hour there is nobody at the keyboard to answer.',
      save: 'Set the time',
      nothing: 'Nothing is waiting for an hour in this project.',
    },
    /**
     * The queue: rounds of work taken one at a time over one working copy (see ScenarioQueue on the IDE's
     * side). Runs go side by side, which is what Run means; this is the other answer to the same wish.
     */
    queue: {
      /** On the button on a scenario's row, and on the one that submits the form it opens. */
      add: 'Add to the queue',
      /** Beside the tabs: the one fact that makes a queue a queue. */
      oneAtATime: 'one at a time, in order',
      /** On that button when this scenario already has turns waiting. */
      waitingHere: (n: number): string => (n === 1 ? '1 turn waiting in the queue' : `${n} turns waiting in the queue`),
      /** In the foot of the form: where this turn will land. */
      placeFirst: 'It goes first in the queue.',
      /** The same place, but something is going: the turn waits for it, and that is said here rather than found out. */
      placeBehind: (name: string): string => `It goes first in the queue and starts when ${name} is out of the way.`,
      place: (ahead: number): string =>
        ahead === 1 ? 'One turn is ahead of it.' : `${ahead} turns are ahead of it.`,
      /** The choice a queued turn has, as two sentences rather than a tick box. */
      startWhen: 'START IT',
      afterSuccess: 'After the one before it is done',
      afterSuccessNote: 'If that one fails or is stopped, the queue stops here and waits for you.',
      afterAnything: 'After the one before it, whatever happened',
      afterAnythingNote: 'Starts even if the one before it failed. For work that does not depend on it.',
      /** On a waiting row, where the same choice can be changed without opening a form. */
      waitsForSuccess: 'after a clean run',
      waitsForAnything: 'after anything',
      switchToAny: 'Start it even if the one before fails',
      switchToSuccess: 'Start it only after a clean run',
      /** A turn that could not be raised keeps its place and wears the reason. */
      wouldNotStart: (why: string): string => `would not start: ${why}`,
      moveUp: 'Move up the queue',
      moveDown: 'Move down the queue',
      remove: 'Take it off the queue',
      /** The state the whole band is arranged around: nothing more starts until a person says. */
      stopped: 'The queue has stopped',
      stoppedOn: (name: string, why: string): string => `${name} ended: ${why}. Nothing after it will start.`,
      /** A run whose record is not on this machine - an IDE killed in the middle of it leaves exactly that. */
      stoppedUnknown: 'it is not known how it ended',
      goOn: 'Start the next one',
      /**
       * The same button while a run is going beside the stopped queue: pressing it starts nothing, the queue
       * stands behind that run (see QueueRules.step on the Kotlin side), and "start" would promise a second
       * set of agents in one working copy.
       */
      goOnBehind: 'Go on after the current run',
      goOnBehindHint: (name: string): string => `The next one starts when ${name} is out of the way.`,
      clear: 'Empty the queue',
      clearTitle: 'Empty the queue?',
      clearSubject: (n: number): string =>
        n === 1 ? '1 turn waiting' : `${n} turns waiting`,
      /** The turn the queue raised, while it is going. */
      goingNow: 'Running now',
      empty: 'Nothing is lined up',
      emptyNote: 'Put a round of work here and it starts when the one before it is out of the way.',
      /** The file could not be read at all, which is not an empty queue - see the hours' own note. */
      unread: 'The queue could not be read - the file on this machine may be damaged. Nothing is lost: nothing is ever written over a list that could not be read.',
    },
    duplicate: 'Duplicate',
    /** The grip on a scenario's row, for whoever cannot see it: it picks the row up (see Shelves). */
    moveRow: 'Drag to another place or onto the other shelf',
    delete: 'Delete',
    deleteTitle: 'Delete this scenario?',
    deleteRun: 'Delete this run',
    starRun: 'Star this run',
    unstarRun: 'Remove the star',
    deleteRunTitle: 'Delete this run?',
    /** The two bands of the runs tab: what is going, and what came of it. */
    running: 'RUNNING NOW',
    /** Under that heading, when there is more than one: they share a working copy and nothing warns them. */
    runningNote: 'all of them on this working copy',
    /** On a scenario's row, the way into the runs it has going. */
    runningHere: (n: number): string => (n === 1 ? '1 running now' : `${n} running now`),
    /** Under the name of a scenario that cannot be run as it stands - the editor says what is wrong. */
    needsFixing: 'needs fixing before it can run',
    problemsCount: (n: number): string => (n === 1 ? '1 problem' : `${n} problems`),
    fix: 'Fix it',
    stages: (n: number): string => (n === 1 ? '1 stage' : `${n} stages`),
    cards: (n: number): string => (n === 1 ? '1 card' : `${n} cards`),
    /** Beside the counts, for a scenario one of whose stages goes round more than once. */
    hasLoop: 'has a loop',
    /** And what it will ask before it starts, as one chip: "asks: ticket, branch". */
    asksFor: (names: string): string => `asks: ${names}`,
    /** In the foot of the start form, when this would not be the only run over the working copy. */
    besideGoing: (n: number): string =>
      n === 1
        ? 'It will start a second run beside the one already going. Both work on the same working copy.'
        : `It will start a run beside the ${n} already going. All of them work on the same working copy.`,
    pastRuns: 'PAST RUNS',
    newestFirst: 'newest first',
    noRuns: 'Nothing has been run yet.',
    nothingRunning: 'Nothing is running in this project right now.',
    /** What the runs of this project have cost today, beside the tabs. */
    spentToday: (amount: string): string => `${amount} today`,
    runsKept: (n: number): string => (n === 1 ? '1 run kept' : `${n} runs kept`),
    /** The head of the table of past runs. Columns, so twelve runs compare without being read. */
    table: {
      run: 'RUN',
      started: 'STARTED',
      finished: 'FINISHED',
      took: 'TOOK',
      cost: 'COST',
      state: 'STATE',
    },
    /** The row at the foot of the past runs: the table is shown a screenful at a time (see RUNS_PAGE). */
    moreRuns: (count: number): string => `Show ${count} more`,
    /** Beside it once more than a screenful is open: the whole table back to its first screenful at once. */
    fewerRuns: 'Show fewer',
    shelves: {
      project: 'IN THIS REPOSITORY',
      /** Beside the heading: what the shelf means, in half a line. */
      projectNote: 'travels with the repo · everyone working here has it',
      user: 'IN EVERY PROJECT',
      userNote: 'yours alone · follows you from project to project',
      projectEmpty: 'No shared scenario yet',
      projectEmptyNote: 'Put one here and it sits beside the project’s own commands and skills.',
      /** When there is no project folder to write into at all. */
      noProject: 'This window has no project folder',
      noProjectNote: 'There is nowhere to put a scenario the repository would carry.',
      userEmpty: 'Nothing of your own yet',
      userEmptyNote: 'A scenario put here is yours alone and follows you from project to project.',
    },
    runStates: {
      starting: 'Starting',
      running: 'Running',
      paused: 'Paused',
      blocked: 'Waiting for you',
      done: 'Done',
      failed: 'Failed',
      stopped: 'Stopped by you',
    },
    stepStates: {
      waiting: 'Not yet',
      running: 'Running',
      asking: 'Asking',
      /** The head's turn rather than the card's: choosing its slots, or judging what came back. */
      judging: 'With the main thread',
      paused: 'Paused',
      done: 'Done',
      failed: 'Failed',
      skipped: 'Never ran',
    },
    /** A failure with a name of its own says it instead of the plain word "failed". */
    failures: {
      noHead: 'The main thread never came up',
      noStart: 'It would not start',
      tooLong: 'Ran past its time',
      headSilent: 'The main thread stopped answering',
      crashed: 'The process went away',
      refused: 'Refused',
      noVerdict: 'No verdict',
      retries: 'Out of goes',
      stopped: 'Cut short by you',
      undone: 'Not done',
      headGaveUp: 'The main thread could not finish it either',
      longList: 'The list was too long',
    },
    /** What the IDE said it could not do. */
    outcomes: {
      scenarioBroken: 'This scenario cannot be run as it stands - open it and see what is wrong.',
      scenarioNotWritten: 'The scenario could not be written to disk.',
      scenarioNotDeleted: 'The scenario could not be deleted.',
      schedulesNotWritten: 'The scheduled runs could not be written to disk.',
      scenarioGone: 'That scenario is no longer there.',
      runBusy: 'That run is still going - stop it first.',
      scenarioMissingInput: 'Something it asks for was left empty.',
      noClaude: 'Claude Code was not found on this machine.',
      runGone: 'That run is no longer there.',
      /** Words for the main thread of a run that ended a moment before they arrived. */
      runOver: 'That run has finished, and its main thread no longer reads messages - open it as a chat to carry on.',
      runNotResumable: 'This run cannot be picked up again: its main thread never came up.',
      /** Said out loud, like the hours': a row drawn and then gone reads as the panel forgetting it. */
      queueNotWritten: 'The queue could not be written to disk.',
      /** A row dragged onto the other shelf, whose file would not move (see ScenarioStore.place). */
      scenarioNotMoved: 'The scenario could not be moved to the other shelf.',
      /** Refused rather than written over: either of the two could be the one somebody meant to keep. */
      scenarioOnBothShelves: 'The other shelf already holds a scenario under the same identifier, so this one stayed where it was.',
      /** Nothing is lost: every row is still on a shelf, only not in the place it was put. */
      orderNotWritten: 'The new order of the shelf could not be written to disk.',
      unknown: 'Something went wrong.',
    },
    run: {
      title: 'RUN',
      startedAt: (when: string): string => `started ${when}`,
      /** The head is the only participant with no row of its own on the timeline. */
      head: 'Main thread',
      pause: 'Pause',
      resume: 'Resume',
      stop: 'Stop',
      open: 'Open',
      stopTitle: 'Stop this run?',
      stopSubject: 'Whatever a card is doing right now is cut short, and the stages after it never happen.',
      /**
       * What a finished run says at the top of its timeline, and what can be done with it from there.
       *
       * A run that ended is not the end of the work: one that was stopped or fell over can be picked up where
       * it stood (see ScenarioEngine.carryOn), and one that finished leaves a main thread that remembers the
       * whole night and can be talked to in an ordinary chat.
       */
      after: {
        stopped: (card: string): string =>
          card ? `You stopped it at ${card}. Nothing after that card was started.` : 'You stopped it before the first card began.',
        failed: (card: string): string =>
          card ? `It stopped on a failure at ${card}.` : 'It stopped on a failure before the first card began.',
        done: 'Every card is done.',
        carryOn: 'Continue the run',
        carryOnHint: 'Picks up where it stood: the same main thread with everything it remembers, and the card that was cut short is told to carry on.',
        chat: 'Continue in a chat',
        chatHint: 'Opens the main thread’s conversation in a tab of its own. It remembers the whole run, so you can go on from there.',
      },
      cards: (done: number, total: number): string => `${done}/${total} cards`,
      /**
       * How long it has genuinely worked - pauses, questions waiting for you and an IDE that went away are not
       * in it (see runWorked). The same word whether it is going, paused or standing on a question.
       */
      active: 'active',
      /** The road of cards on the card of a going run, for whoever cannot see it (see Roadmap). */
      road: 'Cards in order',
      /** A stretch of the road folded to make it fit, from which card to which. */
      roadFolded: (from: number, to: number): string => `cards ${from}-${to}`,
      took: 'took',
      cost: 'cost',
      tokens: 'tokens',
      /** The heading of a pass of a stage that runs a set number of times, and of one that may stop early. */
      passOf: (pass: number, passes: number): string => `pass ${pass} of ${passes}`,
      passOfUpTo: (pass: number, passes: number): string => `pass ${pass} of up to ${passes}`,
      /** On a pass of a stage that runs once per item of a list: which item of how many. */
      itemOf: (index: number, count: number): string => `item ${index} of ${count}`,
      /** On a pass that is the second go at its item, put off after the first until the rest of the list was done. */
      secondGo: 'second go',
      /** On the one pass of such a stage while the main thread has not given its list yet. */
      listPending: 'waiting for the list',
      /** On that pass once the list came back empty and the stage was skipped. */
      listEmpty: 'nothing on the list',
      /** On a pass whose item the main thread put off until the rest of the list was done. */
      putOff: 'comes back after the rest',
      /** What the heading of a stage that runs once per item says about its list. */
      itemsShort: (n: number): string => (n === 1 ? '1 item' : `${n} items`),
      listAheadShort: 'list not given yet',
      listEmptyShort: 'empty list',
      /** In front of what the head said, between the cards. */
      headSaid: 'MAIN THREAD',
      sentBack: (n: number): string => (n === 1 ? 'sent back once' : `sent back ${n} times`),
      /** A card the main thread finished itself, and why its own session could not. */
      takenOver: (why: string): string => `The main thread took it over: ${why}`,
      allow: 'Allow',
      deny: 'Refuse',
      send: 'Send',
      answerPlaceholder: 'What to tell it…',
      /** The question the run is standing on, at the top of the timeline where reading begins. */
      asking: 'IT IS ASKING',
      nothingSpent: 'nothing is being spent while this stands',
      /** What a stage's own heading says about itself: a chapter rather than a caption. */
      stageDone: (took: string): string => `done · ${took}`,
      stageHere: 'here now',
      stageNotReached: 'not reached',
      /** In the corner of a step that has not been reached yet. */
      notYet: 'not yet',
      /** The way into a step's own conversation. */
      log: 'Log',
      /** Above what the person wrote to the main thread, in the timeline. */
      youSaid: 'YOU',
      tellPlaceholder: 'Write to the main thread…',
      /** Under the person's words while the main thread is busy judging a card. */
      tellWaiting: 'waits until the main thread is free',
      answering: 'The main thread is writing a reply…',
      /** Over what the main thread passed on to the card at work. */
      passedOn: 'Passed on to the card',
      /** Over what the panel itself did to keep the run going: moved it to another account, or put it to wait for a limit. */
      panelSaid: 'PANEL',
      /** The run followed the account the person chose (see ScenarioRunMove). `to` is the account's name. */
      movedByChoice: (to: string): string =>
        `Moved the run to ${to} - the account you chose.`,
      /** The account's limit refused the run and it went on on another one. `window` is the window's name and may be empty. */
      limitMoved: (from: string, window: string, to: string): string =>
        `${window ? `The ${window} limit` : 'The usage limit'} of ${from} ran out. Moved the run to ${to}.`,
      /** No account had room: the run waits. `clock` is when it looks again, and may be empty. */
      limitWait: (from: string, window: string, clock: string): string =>
        `${window ? `The ${window} limit` : 'The usage limit'} of ${from} ran out, and no other account has room. The run waits${clock ? ` and goes on by itself at ${clock}` : ''}.`,
      /** Over the line on a run's card and screen while it waits out a limit. */
      limitLabel: 'LIMIT',
      limitResting: (account: string, window: string, clock: string): string =>
        `${window ? `The ${window} limit` : 'The usage limit'} of ${account} ran out - the run goes on by itself at ${clock}`,
      /** An account the run had moved to by itself failed before a turn went through, and the run went on on another. */
      unfitMoved: (from: string, to: string): string =>
        `${from} could not take the run. Moved the run to ${to}.`,
      /** The same, and no account had room: the run waits. `clock` may be empty. */
      unfitWait: (from: string, clock: string): string =>
        `${from} could not take the run, and no other account has room. The run waits${clock ? ` and goes on by itself at ${clock}` : ''}.`,
      /** The line on a run waiting because the account it had moved to could not take it and no other had room. */
      unfitResting: (account: string, clock: string): string =>
        `${account} could not take the run, and no other account has room - the run goes on by itself at ${clock}`,
      /** The `clock` of the four lines above when it is not today's: it stands after the same preposition. */
      clockOnDay: (clock: string, day: string): string => `${clock} on ${day}`,
    },
    help: {
      button: 'What scenarios are',
      title: 'Scenarios, briefly',
      what: { lead: 'A scenario', text: 'is a round of work you repeat, written down once: a few cards, each said to a Claude session of its own, one after another.' },
      asks: { lead: 'It can ask you something first', text: 'a ticket number, a branch, whatever changes from one run to the next - so the same round of work goes against something different each time.' },
      run: { lead: 'Press Run', text: 'and the main thread walks them for you - it tells each card what the ones before found out, decides whether it is done, and answers the questions they stop on.' },
      kept: { lead: 'Kept in the repository', text: 'a scenario travels with it and everyone working there has it; kept in every project it is yours alone and follows you around.' },
      watch: { lead: 'A run opens in a tab of its own', text: 'with every step in order. Pause it, carry on, or stop it - and press any step to read the whole conversation it had.' },
    },
    log: {
      loading: 'Reading what it said…',
      step: 'Step',
      head: 'Main thread',
      /** The transcript is not on this machine, or the run was swept. */
      missing: 'There is no record of this step on this machine.',
      /**
       * What stands over every sent message in this log instead of "YOU".
       *
       * Nothing here was typed by a person: a step is talked to by the run's main thread (the head), and
       * the label says so. The same conversation opened as an ordinary chat says "YOU" again, because
       * there a person really can type into it.
       */
      main: 'MAIN',
    },
    editor: {
      title: 'SCENARIO',
      newTitle: 'NEW SCENARIO',
      save: 'Save',
      problems: 'This cannot be run until these are fixed:',
      /** Everything wrong with it is only untidy - it will still run. */
      warnings: 'WORTH TIDYING',
      /** In the header, as a count: the list of them stands at the foot of the outline. */
      issues: (n: number): string => (n === 1 ? '1 issue' : `${n} issues`),
      /** The outline down the left: the map of the scenario, and the pin in it. */
      outline: 'THE SCENARIO',
      nameAndShelf: 'Name and shelf',
      name: 'NAME',
      shelf: 'KEPT IN',
      inRepository: 'This repository',
      mine: 'Every project',
      head: 'Main thread',
      headNote: 'it reads this and judges every card by it',
      briefingHint: 'What this round of work is for, in your own words. The main thread reads this and judges every card by it.',
      defaultModel: 'As a new tab would',
      defaultEffort: 'As a new tab would',
      sameAsHead: 'Same as the main thread',
      onQuestion: 'ON A QUESTION',
      questionHead: 'It answers',
      questionStop: 'Stand still and wait',
      /** What happens to a card its own session could not finish (see HeadSettings.onGiveUp). */
      onGiveUp: 'WHEN A CARD CANNOT FINISH',
      giveUpStop: 'Stop the run',
      giveUpHead: 'It finishes the card',
      retries: 'SEND BACK',
      noRetries: 'Never',
      retriesCount: (n: number): string => (n === 1 ? 'Once' : n === 2 ? 'Twice' : `${n} times`),
      inputs: 'Asks for',
      inputsLabel: 'ASKED BEFORE IT STARTS',
      addInput: 'Add a question',
      noInputs: 'Nothing is asked before this scenario starts.',
      inputName: 'name',
      inputLabel: 'What to call it on the form',
      required: 'must be filled',
      stages: 'STAGES',
      addStage: 'Add a stage',
      stageNumber: (n: number): string => `Stage ${n}`,
      /** Over the pane that holds one stage: "STAGE 3 · SECOND ROUND". */
      stageHead: (n: number, title: string): string => `STAGE ${n} · ${title}`,
      passes: 'RUNS',
      once: 'once',
      times: (n: number): string => `${n} times`,
      /** What a looping stage says about itself beside its heading. */
      goesRound: (n: number): string => `goes round ×${n}`,
      goesRoundUntil: (n: number): string => `goes round ×${n}, until done`,
      /** And the same in the outline, under the stage's name. */
      roundsShort: (n: number): string => `×${n}`,
      roundsUntilShort: (n: number): string => `×${n}, until done`,
      /** A loop that ends as soon as the head decides there is nothing left to do. */
      untilDone: 'or fewer, if the main thread says it is done',
      /** A stage that runs once for each item of a list the main thread gives as it begins, rather than a number of times. */
      perItem: 'once per item of a list',
      /** The same in the outline, under the stage's name. */
      perItemShort: 'per item',
      /** The list such a stage runs once per item of: what its item is called in the prompts, and what the list is. */
      listLabel: 'THE LIST',
      itemName: 'name',
      listHint:
        'What the list is and what one item of it looks like. The main thread gives the whole list as the stage begins, and the stage runs once for each item.',
      itemNote: (name: string): string => `Each pass gets its own item wherever a prompt says [[${name}]] - it needs no slot.`,
      cards: 'CARDS',
      addCard: 'Add a card',
      addCardHere: 'Add a card to this stage',
      cardTitle: 'What this card is called',
      /** The one field here that is genuinely code, so it is the one that keeps the console font. */
      prompt: 'WHAT ITS SESSION IS TOLD',
      promptHint: 'What this card\'s own session is told. {{name}} is answered before the run; [[name]] is filled by the main thread from what the cards above found out.',
      promptNote: 'Slot names are highlighted. This is the only field in the console font.',
      slots: 'SLOTS IT FILLS',
      noSlots: 'None. Write [[name]] in the prompt and describe it here.',
      slotName: 'name',
      slotHint: 'What the main thread is to put here',
      addSlot: 'Add a slot',
      dod: 'DONE WHEN',
      dodHint: 'How the main thread is to tell this card is finished. Empty means the turn ending is enough.',
      after: 'HAND ON',
      afterHint: 'What the main thread should do once this card is done - check something, note something down.',
      overrides: 'IT RUNS ON',
      moveUp: 'Move up',
      moveDown: 'Move down',
      remove: 'Remove',
      untitledCard: 'An untitled card',
      /** In the outline, for a stage nobody has named yet. */
      untitledStage: 'An untitled stage',
    },
    problems: {
      noStages: 'There are no stages in it.',
      emptyStage: 'A stage has no cards in it.',
      noPrompt: (card: string): string => `${card}: nothing is written for its session to do.`,
      unknownInput: (card: string, name: string): string =>
        `${card}: {{${name}}} is not something this scenario asks for.`,
      undeclaredSlot: (card: string, name: string): string =>
        `${card}: [[${name}]] is in the prompt but nobody is asked to fill it.`,
      unusedSlot: (card: string, name: string): string =>
        `${card}: the slot ${name} is described but never used in the prompt.`,
      duplicateInput: (name: string): string => `Two questions are both called ${name}.`,
      duplicateSlot: (card: string, name: string): string => `${card}: two slots are both called ${name}.`,
      badInputName: (name: string): string => `"${name}" is not a name - use letters, digits, - and _.`,
      badItemName: (stage: string, name: string): string =>
        `${stage}: "${name}" is not a name for the item - use letters, digits, - and _.`,
      noItemList: (stage: string): string => `${stage}: nothing says what the list is.`,
      itemSlotClash: (card: string, name: string): string =>
        `${card}: the slot ${name} has the name of the stage's item, which the panel fills itself.`,
      unusedItem: (stage: string, name: string): string =>
        `${stage}: no prompt writes [[${name}]], so every pass is told the same.`,
      badSlotName: (card: string, name: string): string =>
        `${card}: "${name}" is not a name - use letters, digits, - and _.`,
    },
  },

  composerLayout: {
    bottom: 'Default',
    compact: 'Compact',
    left: 'Left',
    right: 'Right',
  },

  pasteCollapse: {
    note: 'A long paste folds into a chip so that a wall of text does not fill the input field. Lines are counted as they would fall in the field itself, so text pasted as one endless line folds too. Nothing is lost either way - a folded paste holds the text whole and unfolds back into the field by the pencil button on it.',
    never: 'Never fold',
    /**
     * Says the one exception out loud, because it is the row the exception applies to.
     *
     * A paste past the size guard folds whatever this row says (see PASTE_ALWAYS_FOLDS_CHARS): a
     * megabyte in the field costs an eighth of a second per keystroke, and nobody switching the folding
     * off was asking for a field one cannot type in. Unsaid, it reads as the setting quietly not working.
     *
     * In characters, because that is what is counted. Said in kilobytes it was true of English alone -
     * the same text in Russian or Chinese weighs two or three times more per character, so the number on
     * the screen promised a threshold two or three times lower than the one that fires. Each language
     * spells the thousands the way it spells them; the number itself comes from the guard (see
     * GUARD_THOUSANDS in PasteCollapse.tsx).
     */
    neverSub: (thousands: number): string =>
      `Everything stays in the field, except a paste over ${thousands},000 characters`,
    /** "From 5 lines" - the threshold a paste has to reach to be folded. Beside the row in the settings. */
    from: (lines: number): string => `From ${lines} lines`,
    /** The other row of that screen: the one carrying the number field. */
    foldLabel: 'Fold long pastes',
    foldSub: (min: number, max: number): string => `From how many lines - ${min} to ${max}`,
  },

  sendKey: {
    note: 'Which key lets a message go. The other one breaks the line - so a message written as several paragraphs is typed with the same key either way.',
    enter: 'Enter',
    enterSub: 'Shift+Enter breaks the line',
    /** The modifier is named by the system - Cmd on a Mac, Ctrl elsewhere (see modifierName). */
    modEnter: (mod: string): string => `${mod}+Enter`,
    modEnterSub: 'Enter breaks the line',
  },

  /**
   * The cheat sheet of every key the panel answers to (see KeysScreen). The keys themselves are not
   * words: they are drawn as caps, by the IDE for its own actions and by the page for the rest.
   */
  keys: {
    note: 'The keys work while the focus is in the panel. The tab keys are the ones that switch and close editor tabs in your IDE keymap.',
    notSet: 'Not set',
    keymapNote: 'The keys for tabs, Queue, your messages and opening the panel are IDE actions - rebind them in Settings | Keymap.',
    openKeymap: 'Change in Keymap',
    groups: { tabs: 'Tabs', message: 'Message field', agent: 'Agent', panel: 'Panel' },
    rows: {
      nextTab: 'Next tab',
      previousTab: 'Previous tab',
      newTab: 'New tab',
      closeTab: 'Close tab',
      searchTabsWhen: 'in the search window, its tabs',
      closeTabWhen: 'asks first if the agent is working',
      reopenTab: 'Reopen closed tab',
      reopenTabWhen: 'the last 20, also in History',
      openPanel: 'Open the panel',
      openPanelWhen: 'from anywhere in the IDE',
      send: 'Send',
      newLine: 'New line',
      queue: 'Queue',
      queueWhen: 'sent once the agent finishes',
      history: 'Browse sent messages',
      historyWhen: 'in an empty field',
      commands: 'Commands',
      files: 'Files',
      shell: 'Shell command',
      shellWhen: 'at the start of a message',
      deleteWord: 'Delete a word',
      undo: 'Undo',
      redo: 'Redo',
      stop: 'Stop',
      stopWhen: 'while the agent works',
      mode: 'Next permission mode',
      answer: 'Answer by number',
      answerWhen: 'a permission or a question, with the field empty',
      search: 'Search conversations',
      fork: 'Fork from the selection',
      forkWhen: 'with text selected in the feed',
      terminal: 'Continue in terminal',
      terminalWhen: 'an IDE action, unbound until you bind it',
      previousPrompt: 'Your previous message',
      nextPrompt: 'Your next message',
      firstPrompt: 'Your first message',
      firstPromptWhen: 'among those loaded',
      toBottom: 'Bottom of the conversation',
    },
  },

  settingSources: {
    note: "Claude Code reads its settings from several files, and a repository's own win over yours: an env block committed to it decides the address and the key every request goes out with. Leaving a layer out drops its permissions, hooks and MCP servers along with it. Managed settings from your organization apply either way.",
    all: 'Everything',
    allSub: "Yours, the repository's and its local file - what Claude Code does by itself",
    withoutLocal: 'Without the local file',
    withoutLocalSub: "Skips settings.local.json, keeps the repository's shared settings",
    userOnly: 'Only my own',
    userOnlySub: 'Skips both files in the repository - your sign-in and your settings decide',
    repositorySets: 'This repository sets',
    repositoryMeans: 'While its layers load, these win over the account and the address chosen here.',
    repositoryQuiet: 'This repository sets nothing that would override your account or your address.',
    needsNewer: 'This Claude Code does not know the flag this needs - every layer loads whatever is chosen here. Update it.',
  },

  improvePrompt: {
    note: 'The sparkle button beside the paperclip rewrites what stands in the input field. This is what it asks for. It goes out as a Claude Code run of its own - no tools, no files, no conversation - and counts against your usage.',
    label: 'INSTRUCTIONS',
    emptyMeans: 'Empty means the grey text above - what the button uses out of the box.',
    /**
     * The built-in instructions stay English whatever the panel speaks, so this says so out loud: they are
     * a prompt to a model rather than interface copy, and they already ask for the draft's own language
     * back. Somebody who wants them in their language rewrites them - that is what the field is for.
     */
    builtInLanguage:
      'It is English because it is a prompt to the model, not interface copy - it already asks for an answer in the language of the draft. Yours can be in any language.',
    editBuiltIn: 'Edit the built-in text',
    backToBuiltIn: 'Back to the built-in text',
  },

  voice: {
    note: 'Hold a key and talk - the words land in the input field as you say them. It runs on your own Deepgram key: the audio goes to Deepgram and nowhere else, and the plugin has no server in between.',
    /** The value beside the row in the settings list when the feature is off. */
    off: 'Off',
    enable: 'Voice input',

    key: 'DEEPGRAM API KEY',
    keyPlaceholder: 'Paste your key',
    /** What stands in the field once a key is stored - its last four characters, never the key. */
    keySet: (tail: string): string => `Key stored, ending ${tail}`,
    keySave: 'Save',
    keyForget: 'Forget this key',

    balanceLeft: (amount: string): string => `${amount} left on the account`,
    balanceChecking: 'Asking Deepgram…',
    balanceNoKey: 'No key yet.',
    /** Not a failure: reading a balance needs the owner or admin role at Deepgram. */
    balanceNoAccess: 'The key works. Reading the balance needs a key with the Owner or Admin role.',
    balanceRejected: 'Deepgram does not recognise this key.',
    balanceFailed: 'Could not reach Deepgram. Check the network and try again.',
    balanceRefresh: 'Refresh',

    getKey: 'No key yet?',
    getKeyHint: 'Sign up at deepgram.com and create an API key. $200 of credit without a card.',
    openSite: 'Open deepgram.com',

    hotkeys: 'HOTKEYS',
    push: 'Push to talk',
    pushHint: 'Records while you hold it, stops when you let go.',
    hold: 'Hands free',
    holdHint: 'One press starts it, the next one stops it.',
    keyboard: 'KEY',
    mouse: 'MOUSE',
    record: 'Set',
    recording: 'Press a key…',
    /** The same wait, in the half of the row that only takes a mouse button. */
    recordingMouse: 'Press a button…',
    notSet: 'Not set',
    clear: 'Clear',
    /** The side of the keyboard, for a binding that is one bare modifier. */
    sideLeft: 'Left',
    sideRight: 'Right',
    badButton: 'Only the side buttons of a mouse can be used - the main three already mean something everywhere in the IDE.',

    language: 'Spoken language',
    languageHint: 'What dictation listens for',
    searchLanguages: 'Search languages…',
    multiHint: 'Multilingual follows speech that changes language mid-sentence. Measured against a named language it does worse on both - pick it only if you genuinely mix two languages in one breath.',

    device: 'Microphone',
    deviceHint: 'Which one to listen through',
    deviceDefault: 'System default',
    deviceDefaultHint: 'Follows whatever the system is set to',
    deviceNote: 'Changing this takes effect on the next dictation.',

    /** A switch for Deepgram's `mip_opt_out`. Since March 2026 it does not change the listed price on those two plans. */
    trainingOptOut: 'Opt out of model training',
    trainingOptOutHint: 'Asks Deepgram not to keep your dictations or use them to improve its models. On the Pay as you go and Growth plans the price is the same either way.',

    /** The card at the foot of this screen - the author's other app. The product's name is not here: it
        is written the same in every language (see DICTATION_PRODUCT). */
    promo: {
      title: 'Enjoying dictating here?',
      body: 'Hold a key and talk in any other window too - my other app types your voice into whatever you are in. Sign up now and it stays free for you.',
      tagline: 'dictation for Mac and Windows',
    },

    errorNoKey: 'Add a Deepgram key first - Settings, then Voice input.',
    errorNoKeyRemote: 'No Deepgram key on the machine this conversation runs on - add one there, in Settings, Voice input.',
    errorOff: 'Voice input is switched off on the machine this conversation runs on - switch it on there, in Settings.',
    errorMicrophone: 'The microphone would not open. Another application may be holding it.',
    errorKey: 'Deepgram refused the key. Check it on the Voice input screen.',
    errorGrant: 'Deepgram would not issue a token for the phone. On the machine this conversation runs on, add a key with the Member role or higher - Settings, Voice input.',
    errorNetwork: 'Could not reach Deepgram. Check the network and try again.',
    errorGeneral: 'The dictation stopped. Try again.',
  },

  modes: {
    manual: {
      label: 'Ask permissions',
      sub: 'Reads freely, asks before every write and every command.',
      short: 'Ask',
    },
    acceptEdits: {
      label: 'Accept edits',
      sub: 'Auto-approves file edits in the working dir. Still asks for shell.',
      short: 'Accept',
    },
    plan: {
      label: 'Plan',
      sub: 'Researches and proposes a plan. Touches nothing until you approve.',
      short: 'Plan',
    },
    auto: {
      label: 'Auto',
      sub: 'No prompts - a classifier vets each risky action. Not on every model.',
      short: 'Auto',
    },
    dontAsk: {
      label: "Don't ask",
      sub: 'Never prompts; denies anything not pre-approved. For unattended runs.',
      short: "Don't ask",
    },
    bypassPermissions: {
      label: 'Bypass permissions',
      sub: 'Skips almost every check. Dangerous deletions still ask. Containers and throwaway VMs only.',
      short: 'Bypass',
    },
    tags: {
      default: 'default',
      readOnly: 'read-only',
      preview: 'preview',
      settings: 'settings',
      danger: 'danger',
    },
  },

  effort: {
    auto: { sub: "Resets to the model's default effort for this session." },
    ultracode: { sub: 'xhigh reasoning plus automatic multi-agent workflows when a task calls for one.' },
    max: { sub: 'Everything it has. Architecture and gnarly bugs.' },
    xhigh: { sub: 'More of the same, for changes that span many files.' },
    high: { sub: 'Long reasoning before acting. Multi-file changes.' },
    medium: { sub: 'Balanced. Good default for feature work.' },
    low: { sub: 'Minimal thinking. Mechanical edits and quick answers.' },
    tags: { ultra: 'ultra', slow: 'slow', default: 'default' },
  },

  models: {
    default: { label: 'Default (recommended)', sub: 'Use the model Claude Code picks by default.' },
    opus: { sub: 'Best for everyday, complex tasks' },
    opus1m: { label: 'Opus (1M context)', sub: 'For long sessions with large codebases' },
    fable: { sub: 'The hardest and longest-running tasks' },
    sonnet: { sub: 'Efficient for routine tasks' },
    sonnet1m: {
      label: 'Sonnet (1M context)',
      sub: 'For long sessions with large codebases',
    },
    haiku: { sub: 'Fastest for quick answers' },
    opusplan: { label: 'Opus Plan Mode', sub: 'Use Opus in plan mode, Sonnet otherwise' },
    unavailable: 'unavailable',
    /** The line under a model the agent moved to by itself - see modelMenu. */
    switchedItself: 'Claude Code switched to this model on its own.',
    /** And under one somebody typed in themselves - it is in no catalogue, so it says where it is from. */
    custom: 'Added by you',
    /** The last entry of the menu: the way to the screen where that is done (see ADD_MODEL). */
    add: 'Add a model…',
    addSub: 'One Claude Code does not offer',
  },

  /**
   * Fast mode - Opus at up to two and a half times the speed, paid from usage credits (see feed/fastMode.ts).
   * The switch in the model menu, the mark on MODEL, the row when it does not turn on, and the phone's sheet.
   */
  fast: {
    label: 'Fast mode',
    offSub: 'Off · Opus up to 2.5× faster, paid from usage credits',
    waitingSub: 'On from the next message · paid from usage credits',
    onSub: 'On · paid from usage credits',
    cooldownSub: 'Paused after a rate limit - comes back on by itself',
    unavailableSub: (reason: string): string => `Unavailable. ${reason}`,
    chipOn: 'Fast mode is on',
    chipWaiting: 'Fast mode turns on with the next message',
    chipCooldown: 'Fast mode is paused after a rate limit',
    chipUnavailable: (reason: string): string => `Fast mode is unavailable. ${reason}`,
    row: { label: 'FAST', title: 'Fast mode did not turn on', hint: 'This conversation goes on at standard speed.' },
    reasons: {
      extraUsageDisabled: 'It is paid from usage credits, which are off for this account.',
      free: 'It needs a paid plan.',
      preference: 'Your organization has turned it off.',
      networkError: 'Claude Code could not check it: a network problem.',
      notFirstParty: 'It works only with the Anthropic API directly.',
      disabledByEnv: 'It is switched off on this machine.',
      modelNotAllowed: 'Opus is not among the models your organization allows.',
      unknown: 'It is unavailable right now.',
    },
    phone: { on: 'On', off: 'Off', note: 'Opus up to 2.5× faster, paid from usage credits - for this conversation only.' },
  },

  composer: {
    placeholder: 'Ask, or describe a change…',
    placeholderPlan: 'Describe what to plan…',
    attach: 'Attach files or folders',
    slash: 'Slash commands',
    improve: 'Improve the prompt',
    /** The tooltip while the field still holds an untouched rewrite - see improveSources in App. */
    improveAgain: 'Another take, from what you wrote',
    restore: 'Back to what you wrote',
    stop: 'Stop',
    forceStop: 'Not responding · Force stop',
    forceStopHint: 'Claude isn’t confirming the stop',
    queue: 'Queue',
    queueHint: 'Send after the current run finishes',
    send: 'Send',
    run: 'Run',
    runHint: 'Run in your shell - Claude sees the output with your next message',
    /** Send while the field holds `/btw ...`: the question goes beside the work rather than into it. */
    askAside: 'Ask aside',
    askAsideHint: 'Claude answers from the conversation and keeps working',
    improveEmpty: 'Claude Code answered with nothing to put in the field.',
    improveChanged: 'The draft changed while it was being rewritten, so it was left alone.',
    /** The sparkle over a draft that begins with "!" - see runShellCommand. */
    improveTerminal: 'A terminal command is not rewritten',
    voice: 'Dictate',
    voiceStop: 'Stop dictating',
    editor: {
      /** Hover over the file's chip in the field: it goes with this message, it is left out of it, or sending the editor is off. */
      on: (place: string): string => `Claude sees ${place} with this message · click to choose`,
      off: (place: string): string => `${place} is left out of this message · click to choose`,
      muted: (place: string): string => `${place} is not sent - sending the editor is off · click to choose`,
      /** The chip's menu (see editorMenu): the setting either way, and this one message the other way. */
      menu: {
        always: 'Send with every message',
        alwaysSub: 'The open file and the selected lines, in every tab',
        skip: 'Leave out of this message',
        skipSub: 'The next message takes it again',
        only: 'Send with this message only',
        onlySub: 'The next message goes without it again',
        never: 'Never send',
        neverSub: 'In every tab, until turned back on - the same switch as in Settings',
      },
    },
  },

  header: {
    idle: 'Idle',
    running: 'Claude is working',
    done: 'Turn finished',
    attention: 'Waiting for you',
    crashed: 'Session stopped unexpectedly',
    statistics: 'Statistics',
    closeStatistics: 'Close statistics',
    /** The hub's tab, and one for every run being watched - the run carries its scenario's name. */
    scenarios: 'Scenarios',
    closeScenarios: 'Close scenarios',
    closeRun: 'Close this run',
    /** The hint on the open tab's cross: its key, and the one that opens it again once closed. */
    closeHint: (close: string, reopen: string): string => `${close} · ${reopen} opens it again`,
    conversations: 'Conversations',
    newSession: 'New session',
    /** A fork of the open tab's conversation, whole - the button on the right of the header (see App.fork). */
    fork: 'Fork this conversation: a new tab that carries on from here, while this one stays as it is',
    /** The same button on a tab nobody has written into yet - there is no conversation to carry. */
    forkEmpty: 'Nothing to fork yet: this tab has no conversation',
    /** The field a double click on a conversation's tab opens in place of its name. */
    renameTab: 'Rename conversation',
    /** The heading of a tab's right-click menu, and of a history row's (see ContextMenu). */
    tabMenu: 'THIS CONVERSATION',
    menu: 'Menu',
  },

  /** Continue in terminal (see TerminalDesk.kt): the card over the field while a terminal holds the conversation. */
  terminal: {
    label: 'TERMINAL',
    /** The tab's menu, the `/status` row's button. */
    continue: 'Continue in terminal',
    show: 'Show terminal',
    back: 'Return to chat',
    here: 'This conversation continues in the terminal',
    hereBody:
      'What you write here waits in the queue and goes when the conversation is back. Return to chat closes the terminal, and whatever Claude is doing there stops.',
    elsewhere: 'This conversation is open in another terminal',
    elsewhereBody: 'Close it there to continue here. What you write here waits in the queue until then.',
    /** hereBody on a phone, which has no terminal to show or close. */
    atDesk: 'The conversation is in a terminal at the desk. What you write here waits in the queue and goes when it is back in the chat.',
    refused: "Couldn't continue in the terminal",
    reasons: {
      noConversation: 'This tab has no conversation yet - send a message first.',
      busy: 'Claude is working or waiting for your answer. Try again when the turn is over.',
      background: 'Background agents or commands are still running in this conversation, and they would stop with it.',
      notFound: 'Claude Code was not found on this machine.',
      account: "This tab's account could not be used. Check it on the accounts screen.",
      noTerminal: 'The IDE terminal could not be opened.',
    },
    dismiss: 'Close',
  },

  /** The card of side questions over the field - `/btw` (see SideQuestion.tsx). */
  side: {
    title: 'SIDE QUESTION',
    /** Beside the title: the answer is the model's, but the agent at work never sees the thread. */
    unseen: 'Claude doesn\'t see this',
    /** While the answer is coming - the seconds follow it. */
    thinking: 'Thinking aside',
    retrying: (attempt: number, max: number, seconds: number): string =>
      `API error, retry ${attempt} of ${max} in ${seconds}s`,
    cancel: 'Cancel',
    cancelled: 'Cancelled',
    askAgain: 'Ask again',
    empty: 'No answer came back',
    /** Why one ended without an answer - by the IDE's reason (see SideQuestion.Reason). */
    failed: { ended: 'The conversation stopped before answering', timeout: 'No answer in ten minutes', refused: 'Claude Code turned it down' },
    copy: 'Copy the answer',
    close: 'Close (Esc)',
    notSaved: 'Not saved to the chat',
    askInChat: 'Ask in the chat',
    askInChatHint: 'Put the question into the field as an ordinary message - there Claude can read files and run tools',
    /** A bare `/btw` with nothing asked yet: the card says what it is for. */
    hint: 'Type /btw and a question. Claude answers from this conversation without stopping its work, and the answer stays out of the chat.',
  },

  thanks: {
    button: 'Enjoying the plugin? Say thanks',
    title: 'SAY THANKS',
    star: 'Star on GitHub',
    starSub: 'Helps other people find the plugin',
    rate: 'Rate it on the plugin page',
    rateSub: 'A review in the JetBrains Marketplace',
    share: 'Share with friends',
    shareSub: 'Copies a line about it and the link',
    shareCopied: 'Copied - paste it wherever you like',
    /** The tip page: the author's Ko-fi, where the amount and once-or-monthly are chosen. */
    tip: 'Leave a tip',
    tipSub: 'On Ko-fi, once or monthly',
    /**
     * What lands in the clipboard. It is pasted into somebody else's chat under this person's name, so it
     * is written the way one writes to a friend rather than the way one writes an advertisement - and in
     * the language the person is reading the panel in, because that is very likely their friends' too.
     */
    shareText:
      'Check out Amazing Claude Code GUI - Claude Code as a proper panel inside JetBrains IDEs: https://plugins.jetbrains.com/plugin/33255-amazing-claude-code',
  },

  login: {
    checking: 'Checking Claude Code…',
    notFound: 'Claude Code not found',
    notFoundText:
      'The panel drives the claude CLI. If it is installed, point the panel at it - the IDE does not always see the same PATH as your terminal.',
    useThis: 'Use this',
    whereLooked: 'Where the panel looked',
    checkAgain: 'Check again',
    orSwitch: 'Or switch to another account:',
    signIn: 'Sign in to Claude Code',
    /** Which account the button fills: the sign-in goes into that account's drawer. */
    signInAs: (account: string): string => `Sign in as ${account}`,
    signInText:
      'Signing in happens once, in the IDE terminal: Claude opens a browser and waits for you to come back. The panel picks it up on its own.',
    logIn: 'Log in',
    openTerminalAgain: 'Open the terminal again',
    finishInTerminal: 'Finish the login in the terminal - this screen closes by itself.',
    /** The sign-in could not even start - see the `authProblem` message. */
    noDrawer:
      'The panel cannot reach the credential store of this account, so a sign-in here has nowhere to land. Switch to another account below.',
    noTerminal: 'This IDE would not open a terminal, and the sign-in happens in one.',
    /**
     * The way back from a turn that died on the sign-in, offered on the error row itself (see ErrorRow).
     *
     * Not "this screen closes by itself", as the line above says: nothing here can notice the sign-in -
     * the CLI answers "signed in" for a dead token all along - so the conversation carries on from the
     * next message, which comes up on a process raised anew.
     */
    switchAccount: 'Switch account',
    sendAgainAfter: 'Finish the login in the terminal, then send your message again.',
  },

  stream: {
    waitingForYou: 'Waiting for you',
    waitingForSubagent: 'Waiting for subagent',
    waitingForSubagents: (n: number): string => `Waiting for ${n} subagents`,
    thinking: 'Claude is thinking',
    retryWaiting: (label: string, waited: string): string => `${label} · waiting ${waited}`,
    /** The thinking caption with the turn's stopwatch beside it. */
    withElapsed: (label: string, elapsed: string): string => `${label} · ${elapsed}`,
  },

  agentTask: {
    failedBeforeFinishing: 'Failed before it finished.',
    stoppedBeforeFinishing: 'Stopped before it finished.',
    backgroundEnded: (outcome: string, duration: string): string =>
      duration ? `Background command ${outcome} after ${duration}.` : `Background command ${outcome}.`,
    outcomeFailed: 'failed',
    outcomeStopped: 'was stopped',
    outcomeFinished: 'finished',
    trimmed: (n: number): string => `…${n} earlier steps trimmed`,
  },

  feed: {
    empty: { title: 'Ask Claude about this project', hint: '@ for files · / for commands' },
    you: 'YOU',
    /**
     * Over a message the panel said itself instead of YOU - see UserItem.auto. The hint says why the work had
     * stopped, and that nobody would have come back to say "carry on".
     */
    auto: {
      label: 'PANEL',
      /** Over the label, the reason - one for each road (see CarryOnReason). */
      why: {
        accountSwitch: 'Not written by you: switching the account cut the turn short, and the panel carried it on by itself',
        limit: 'Not written by you: the usage limit stopped the turn, and the panel carried it on once it could go on',
        restart: 'Not written by you: Claude Code was restarted under the conversation and its background agents were lost, so the panel told it to carry on',
      },
    },
    /**
     * The row at the end of the feed while the IDE waits out a limit to carry the conversation on by itself
     * (see CarryOnRow) - PANEL stands before these words, so they are the panel's own sentence.
     */
    carryOn: {
      planned: (clock: string): string => `Carries this conversation on by itself at ${clock}, once the limit resets`,
      guessed: (clock: string): string => `Tries to carry this conversation on by itself at ${clock} - the limit did not say when it resets`,
      cancel: "Don't carry on",
    },
    /** The button that appears once the feed has been scrolled away from the newest message. */
    jumpToLatest: 'Jump to latest',
    /** The name of the strip of dots, for whoever hears the panel rather than sees it. */
    timeline: 'Conversation timeline',
    /** At the chevrons of that strip, for what stands beyond it. */
    timelineEarlier: 'Earlier messages',
    timelineLater: 'Later messages',
    timelineLoading: 'Loading…',
    /** In the field over the list of the person's messages, which resting the pointer on the strip opens. */
    timelineFind: 'Search your messages',
    /** At the end of that field, once something is typed: how many of the messages hold it. */
    timelineFound: (n: number, total: number): string => `${n} of ${total}`,
    timelineNothing: 'None of your messages has that in it.',
    /** Under the list: the same words in the panel's search, which reads what the agent said as well. */
    timelineFurther: 'Search the answers too',
    copyBlock: 'Copy this block',
    copyReply: 'Copy the whole reply',
    /** The three dots on a card, which open everything else it can do - the phone's sheet, or the desk's menu. */
    moreActions: 'More',
    /** The heading of the menu behind those dots on a message of one's own, at the desk (see CardMenu). */
    messageMenu: 'THIS MESSAGE',
    /** The one button left standing in the head of a message of one's own - see UserCard. */
    copyMessage: 'Copy this message, with the paths of what was attached',
    editor: {
      /** Under a sent message: the lines selected in the editor that went to the agent with it. */
      selected: (n: number, name: string): string => (n === 1 ? `1 line from ${name}` : `${n} lines from ${name}`),
      /** The same when nothing was selected: the file that stood open. */
      opened: (name: string): string => `In ${name}`,
      /** On hover over that line: where it points, and what a click does. */
      open: (place: string): string => `${place} · open in the editor`,
    },
    reuse: {
      label: 'Edit and send again',
      /**
       * Said under the menu's entry when a pasted picture cannot come back: only the caption for it is
       * left in a conversation read off the disk, and the bytes are what the agent was actually shown.
       */
      lostImages: (n: number): string =>
        n === 1
          ? 'Back into the input field - but the pasted image cannot come with it, attach it again'
          : `Back into the input field - but the ${n} pasted images cannot come with it, attach them again`,
    },
    /**
     * The last entry of the menu on a message of one's own - it opens the rewind dialog (see RewindDialog).
     * `hint` is said under it: what goes, before anything does.
     */
    rewind: {
      label: 'Rewind to here',
      hint: 'This message and everything after it leave the conversation',
      /** On a message written while a turn was running: there is no clean point before it to go back to. */
      steering: 'Written while Claude was working - rewind to the message that started that turn',
    },
    /** A fork asked to stop at a message came up with all of the parent instead - see ClaudeSession.forkPoint. */
    forkWhole: "This fork couldn't be cut at the chosen message, so it carries the whole conversation.",
    /** The code a fork was to take along, not put back - see FORK_CODE in feed/rewind.ts. */
    forkCode: (why: string): string => `The fork is open, but the code here could not be put back: ${why}`,
    /**
     * The pin - a button in the corner of an answer, an entry in the menu of a message of one's own - and
     * the strip it puts the message into (see feed/pins.ts). `crowded` is said on a pin gone dead because
     * three are pinned already - it is the one line that says why it will not work and what to do about it.
     */
    pin: {
      add: 'Pin it to the top of the chat',
      crowded: 'Three is the most - unpin one of them before pinning this',
      remove: 'Unpin it',
    },
    pastedLines: (n: number): string => `${n} ${n === 1 ? 'line' : 'lines'} pasted`,
    /** A collapsed paste opens on a click - the hover hint shows only its first lines. */
    pasteClose: 'Collapse it back',
    copyPaste: 'Copy the pasted text',
    /** Said only when a paste is too long to be drawn whole - the copy button still copies all of it. */
    pasteShown: (shown: number, total: number): string => `First ${shown} lines of ${total} · copying takes all of it`,
    fromOutput: 'from output',
    /**
     * The picture under the pointer on an image chip (see ImagePreview). `missing` stands in its place when
     * there is nothing to show; `opens` follows its size on a chip a click opens in the editor.
     */
    imagePreview: {
      missing: 'The picture could not be read - the file is gone, or the message no longer holds it',
      opens: 'click to open',
      unopened: 'could not be opened - click to try again',
    },

    think: { chip: 'THINK', thoughts: (n: number): string => `${n} ${n === 1 ? 'thought' : 'thoughts'}` },

    /** The inside of a Workflow call: its phases and the fleet of agents in them (see WorkflowRun). */
    workflow: {
      agents: (n: number): string => `${n} ${n === 1 ? 'agent' : 'agents'}`,
      running: (n: number): string => `${n} running`,
      done: (n: number): string => `${n} done`,
      failed: (n: number): string => `${n} failed`,
      /** Waiting for a slot: a fleet larger than the concurrency cap mostly stands in a queue. */
      queued: 'queued',
      skipped: 'skipped',
      /**
       * An agent the report still calls running or queued, in a run that is over: its process was
       * taken down under it (see WorkflowRun's `live`).
       */
      dropped: 'dropped',
      /** Shown only past the first - see workflowView. */
      attempt: (n: number): string => `try ${n}`,
      /** A resumed run gave this one back out of the journal instead of running it again. */
      cached: 'cached',
      /** The heading over the tool calls an unfolded agent made - see AgentBody. */
      steps: 'WHAT IT DID',
      /** And over what it came back with: its structured answer, or its closing words. */
      returned: 'WHAT IT RETURNED',
      cut: 'Cut here - the answer runs on past what fits.',
      /** The agent's own transcript is not on disk: a swept run, or somebody else's machine. */
      noTranscript: "Its own record is gone from disk - this is the run report's own preview.",
      reading: 'Reading its record…',
    },

    tool: {
      running: '· running',
      waitingForYou: '· waiting for you',
      failed: '· failed',
      lines: (n: number): string => `· ${n} ${n === 1 ? 'line' : 'lines'}`,
      matches: (n: number): string => (n > 0 ? `· ${n} ${n === 1 ? 'match' : 'matches'}` : '· no matches'),
      output: (empty: boolean): string => (empty ? '· no output' : '· output'),
      /** The minus is a real minus sign, not a hyphen - it is set beside a plus and has to match it. */
      diff: (added: number, removed: number): string => `· +${added} −${removed}`,
      moreLines: (n: number): string => `… ${n} more ${n === 1 ? 'line' : 'lines'}`,
      /** The same row once the whole diff is open: it collapses it back - see ToolCard. */
      fewerLines: '… collapse',
      count: (n: number): string => `${n} ${n === 1 ? 'tool' : 'tools'}`,
      /** Why a call that never answered was closed anyway - see ClosedReason. */
      closed: {
        replay: 'The saved conversation keeps no result for this call.',
        exited: 'Claude Code stopped responding before this finished.',
        stopped: 'Stopped before it finished.',
        turnEnded: 'The turn ended before this finished.',
        untracked: 'Still running in the background - the panel no longer follows it.',
        restarted: 'Claude Code was restarted here, and this did not survive it.',
      },
      /** The same four seen from a subagent's card: it returns rather than finishes. */
      closedMeta: {
        replay: '· not in the transcript',
        exited: '· interrupted',
        stopped: '· interrupted',
        turnEnded: '· unfinished',
        untracked: '· let go',
        restarted: '· lost in the restart',
      },
    },

    /** The counter under a subagent's own log while it runs. */
      agentWorking: (duration: string): string => `Working · ${duration}`,
    task: {
      /** The heading over a subagent's errand inside its card in the feed (see TaskCard). */
      errand: 'WHAT IT WAS ASKED',
      closed: {
        replay: 'How this one ended is not part of the saved conversation.',
        exited: 'Session ended before this returned.',
        stopped: 'Stopped before it returned.',
        turnEnded: 'The turn ended before this returned.',
        untracked: 'Still running - the panel no longer follows it.',
        restarted: 'Claude Code was restarted here, and this agent did not survive it.',
      },
    },

    bash: { running: 'running', noOutput: 'no output' },

    checkpoint: {
      cleared: 'conversation cleared - nothing above this is remembered anymore',
      earlier: 'earlier messages',
      loadEarlier: 'load earlier messages',
      /** The transcript on disk no longer holds the beginning of this conversation. */
      notKept: 'earlier messages are no longer kept',
      /**
       * Worded differently from the one above on purpose: at the desk the beginning is genuinely gone,
       * while a phone is simply handed the end of a conversation rather than a working day of it (see
       * ClaudeSessionHub.CatchUp).
       */
      notOnPhone: 'earlier messages are not shown on the phone',
      /** Where a conversation was cut back to - the messages that stood below it are gone from it. */
      rewound: 'rewound to here · what came after is no longer part of the conversation',
      /**
       * Where a fork's own part begins - above it what it inherited, below it what was said in it alone: the
       * original's title, and that nothing below reaches it.
       */
      forked: (title: string): string => `new branch from ${title} · what follows stays in this branch`,
      /** The same for a fork made at a chosen point: it carries the original only up to there. */
      forkedAt: (title: string): string => `new branch from ${title} at the chosen point · what follows stays in this branch`,
      /** The hint over the original's name in a fork's mark - the name opens that conversation. */
      openSource: 'Open the original conversation',
    },

    compact: {
      label: 'CONTEXT',
      running: 'Compacting conversation…',
      /** No figures came with the boundary - all that is honestly known is that it happened. */
      done: (manual: boolean): string => `context ${manual ? 'manually' : 'automatically'} compacted`,
      /** With the figures: what went in, what came out, and how long it took when the CLI said. */
      doneWith: (manual: boolean, before: string, after: string, took: string): string =>
        `${manual ? 'manually' : 'automatically'} compacted ${before} of context into ${after ? `a ${after} summary` : 'a summary'}${took ? ` in ${took}` : ''}`,
    },

    retry: {
      label: 'RETRY',
      /**
        * Why the request was refused, said in the panel's own words.
        *
        * These used to be the terminal's English, on the grounds that one overload should not be called
        * two different things in two places. But it lands inside a translated frame (see
        * stream.retryWaiting), so a Russian panel drew half a Russian sentence - and the list of what
        * deliberately stays English (see CLAUDE.md) never had this on it.
        */
      reason: {
        rateLimited: 'Rate limited',
        overloaded: 'API overloaded',
        auth: 'Authentication failed',
        error: 'API error',
      },
      attempt: (n: number): string => `attempt ${n}`,
      attemptOf: (n: number, max: number): string => `attempt ${n}/${max}`,
      retryingIn: (seconds: number): string => `retrying in ${seconds}s`,
      retrying: 'retrying…',
      recovered: (attempts: number): string => `went through after ${attempts} ${attempts === 1 ? 'attempt' : 'attempts'}`,
      failed: (attempts: number): string => `gave up after ${attempts} ${attempts === 1 ? 'attempt' : 'attempts'}`,
      stopped: (attempts: number): string => `stopped after ${attempts} ${attempts === 1 ? 'attempt' : 'attempts'}`,
    },

    /**
     * The caption under a finished turn.
     *
     * The row is drawn from these words; the English marker the IDE reads lives beside them in
     * MetaItem.stats and is never translated.
     */
    result: {
      worked: (duration: string): string => (duration ? `Worked ${duration}` : 'Worked'),
      stopped: (duration: string): string => (duration ? `Stopped by you · ${duration}` : 'Stopped by you'),
      /**
       * The IDE stopped the turn itself, to move the conversation to the account now chosen.
       *
       * A separate wording from `stopped` because nobody pressed anything: the same sentence would
       * be a lie locally, and doubly so when the switch was made in another IDE window.
       */
      movedAccount: (duration: string): string =>
        duration ? `Stopped to switch account · ${duration}` : 'Stopped to switch account',
      /**
       * The tab's process was replaced under it while nothing was being said - see
       * processReplaced. No turn was cut short, so there is no duration to name.
       */
      restarted: 'Claude Code restarted - whatever was still running was dropped',
    },

    modelSwitch: { label: 'MODEL', note: 'switched by Claude Code, not by you' },

    /**
     * The other half of the story above: the person picked a model and the answers went on coming from
     * the old one (see ModelStuckItem). The running model is named in the note rather than in a second
     * chip - the row answers "what am I actually talking to", and that is one sentence, not a diagram.
     */
    modelStuck: {
      label: 'MODEL',
      note: (running: string): string => `picked, but the answers keep coming on ${running}`,
      hint: 'The change did not reach Claude Code - try picking the model again.',
    },

    crash: {
      label: 'SESSION',
      text: 'Claude Code stopped unexpectedly.',
      textWithCode: (code: number): string => `Claude Code stopped unexpectedly (exit code ${code}).`,
    },

    /** `/status` (see SessionInfoRow) and the right-click menu's entry, which the browser draws with these words. */
    session: {
      label: 'SESSION',
      id: 'Session ID',
      terminal: 'In a terminal',
      copyId: 'Copy Session ID',
      terminalNote: 'Continues this conversation in a terminal opened in the project folder',
      /** `/status` on an added account: the line names that account's drawer (see ResumeLine.kt). */
      terminalNoteAccount: (name: string): string =>
        name
          ? `Continues this conversation on ${name}, in a terminal opened in the project folder`
          : "Continues this conversation on this tab's account, in a terminal opened in the project folder",
      /** The same on Windows, where the line cannot carry the account - it says so. */
      terminalNoteDefault: (name: string): string =>
        `Continues on the ordinary Claude Code sign-in rather than on ${name || "this tab's account"}. Continue in terminal keeps the account`,
      none: 'No ID yet - the conversation gets one with its first message',
    },
    outranked: {
      label: 'SETTINGS',
      text: 'This repository overrides the account chosen here:',
      open: 'Settings sources',
    },

    /**
     * Under a request Anthropic would not take because of a sampling parameter - see ErrorItem.sampling.
     * The button beside it is the one above: the same screen deserves the same name in every language.
     */
    sampling: {
      note: 'The newest models no longer accept a sampling parameter, and this request carried one. Claude Code adds none of its own, so it comes from whatever the requests are routed through - usually a gateway or proxy set by an address in the settings.',
    },

    limit: {
      label: 'LIMIT',
      extraLabel: 'EXTRA USAGE',
      /**
       * `window` is the window's name and may be empty - the CLI does not always say which one ran out.
       * The whole sentence is built here rather than glued together outside, so a language can put the
       * name wherever its grammar wants it.
       */
      extra: (window: string): string =>
        `The ${window ? `${window} limit` : 'usage limit'} is used up - the work goes on as extra usage, billed on top of the plan`,
      waiting: (window: string): string =>
        `The ${window ? `${window} limit` : 'usage limit'} is used up - waiting for it to reset`,
      resetAt: (clock: string, left: string): string => `${clock} · in ${left}`,
    },

    plan: {
      label: 'PLAN READY',
      steps: (n: number): string => `· ${n} ${n === 1 ? 'step' : 'steps'}`,
      approve: 'Approve & run',
      keepPlanning: 'Keep planning',
      withdrawn: 'The agent stopped waiting for a decision',
    },

    /**
     * A mod speaking (Claude Code 2.1.287 and later; see feed/mods.ts). The mod's own words are shown as it
     * wrote them - only what the panel says about them is here.
     */
    mods: {
      /** The label of a question a mod asked through the CLI - "CLAUDE ASKS" stands on the model's own. */
      asks: 'A MOD ASKS',
      /** The label of the card over the field that holds a mod's toast, status lines and open windows. */
      label: 'MODS',
      /** A pane a mod holds open, which the panel cannot draw; [name] is its title and the mod's name. */
      pane: (name: string): string =>
        `${name} opened its own window. The panel can't show mod windows yet: if the turn is standing still, that window is holding it, and Stop cancels it.`,
    },
    ask: {
      label: 'CLAUDE ASKS',
      blocks: (n: number): string => `${n} ${n === 1 ? 'question' : 'questions'} · blocks the run`,
      /**
       * And the same for a question a conversation was abandoned on (see AskItem.reopened): nothing is
       * running, so there is nothing for it to block - it simply never got an answer.
       */
      leftOver: (n: number): string => `${n} ${n === 1 ? 'question' : 'questions'} · never answered`,
      pickAny: 'pick any',
      other: 'Other',
      /** The field beside "Other" - it is a placeholder, so it is written in lower case. */
      ownAnswer: 'type your own answer…',
      send: 'Send answers',
      pickToContinue: 'Pick to continue',
      note: 'the run continues right where it asked',
      /** And the same for a question left over from a conversation that ended on it. */
      leftOverNote: 'that run is long over - your answer goes on as a new message',
      expand: 'Expand the question',
      collapse: 'Collapse the question',
      dismiss: 'Close the question',
      dismissHint: 'Close and answer in your own words',
    },

    findings: {
      label: 'REVIEW',
      fixed: 'fixed',
      skipped: 'skipped',
      noChange: 'no change needed',
      unconfirmed: 'unconfirmed',
    },

    copy: { copied: 'Copied', click: 'Click to copy', openFile: 'Open in the editor', openFolder: 'Show the folder', missing: 'No such file on disk - press to look again' },
    /**
     * The list of files a turn changed (see ChangesRow): a row's buttons both ways, the list's own, and what came
     * of a revert or of bringing it back.
     */
    changes: {
      all: (n: number): string => `Show all (${n})`,
      fewer: 'Show fewer',
      files: (n: number): string => (n === 1 ? '1 file' : `${n} files`),
      revert: 'Revert this file',
      revertAll: 'Revert all',
      reverting: 'Reverting…',
      restore: 'Bring the changes back',
      restoreAll: 'Bring all back',
      restoring: 'Bringing back…',
      reverted: 'Reverted',
      deleted: 'Deleted',
      changed: 'Changed since, left as is',
      missing: 'The file is gone',
      failed: "Couldn't write the file",
    },
  },

  chrome: {
    tasks: {
      label: 'TASKS',
      listLabel: 'TASK LIST',
      progress: (done: number, total: number): string => `${done} / ${total} done`,
      collapse: 'Collapse the task list',
      expand: 'Show the rest of the task list',
    },
    queue: {
      label: 'QUEUED',
      hint: (n: number): string =>
        `${n} will fire in order when the run finishes · drag to reorder`,
      /** A queue that came back with a tab opened again after it was closed while it worked (see SessionQueue.hold). */
      held: (n: number): string =>
        `${n} will fire in order after your next message - the turn they waited for was stopped · drag to reorder`,
      /** A queue waiting for the conversation to come back from the terminal that holds it (see TerminalCard). */
      terminal: (n: number): string =>
        `${n} will fire in order once the conversation is back from the terminal · drag to reorder`,
      /** On the pencil beside a queued message: it goes back into the field to be corrected. */
      edit: 'Edit in the field',
      /**
       * In the place of a message taken out to be edited. The send key and the Queue button go in: both put
       * it back (see Composer's keyQueues).
       */
      editing: (key: string, button: string): string => `Being edited in the field · ${key} or ${button} puts it back here`,
    },
    selection: { quote: 'Quote', fork: 'Fork from here' },
    /** The dialog behind the rewind button on a message of one's own - see RewindDialog. */
    rewind: {
      title: 'Rewind to this message',
      lead: 'This message and everything after it leave the conversation. Its text comes back into the field.',
      /** What to put back - the three the terminal's /rewind offers. */
      what: 'Rewind',
      conversation: 'Conversation',
      code: 'Code',
      both: 'Both',
      codeLead: 'The code goes back to how it was before this message.',
      checking: 'Checking what Claude changed since…',
      files: (count: number): string => `${count} ${count === 1 ? 'file' : 'files'} changed since`,
      more: (n: number): string => `and ${n} more`,
      none: 'Claude changed no files since this message.',
      off: 'Code is not kept: "Rewind code (checkpoints)" is off in the Claude Code settings.',
      notTracked: 'Code is not kept for this conversation yet - its Claude Code was started without keeping copies of files.',
      noCheckpoint: 'No copy of the code was kept when this message was sent.',
      unavailable: (detail: string): string => `Claude Code can't restore the code here: ${detail}`,
      queued: (n: number): string =>
        n === 1 ? 'The queued message is dropped too.' : `The ${n} queued messages are dropped too.`,
      running: 'The turn that is running stops.',
      /** Code alone while a turn runs: the agent would go on changing the very files being put back. */
      codeWhileRunning: 'Claude is still working - stop the turn before restoring code alone.',
      forkWhileRunning: "While Claude works here, the code can't be put back alongside a fork - choose Conversation to fork without it, or stop the turn first.",
      cancel: 'Cancel',
      go: 'Rewind',
      goCode: 'Restore code',
      fork: 'In a new tab',
      forkHint: 'Leave this tab as it is and open a fork without this message and what came after',
      working: 'Rewinding…',
      /** Why it did not happen - Rewind.Refusal. */
      refused: {
        busy: 'Claude is busy with something that cannot be stopped from here. Try again in a moment.',
        gone: 'Claude no longer holds this message - a compaction folded it away. Only messages after the last compaction can be rewound to.',
        moved: 'The conversation moved on while this was open - a message arrived that this window has not shown yet. Look again and retry.',
        midCall: "This message sits inside a tool call and its answer, so the conversation can't be cut there.",
        notSaved: "Claude Code couldn't record the rewind, so it didn't make it.",
        unsupported: 'This version of Claude Code cannot rewind. Update Claude Code and try again.',
        noProcess: "Claude Code couldn't be started for this conversation.",
        ended: 'Claude Code stopped while the rewind was under way, so it is not known whether the cut was made. To see what the conversation holds now, open it again from the history.',
        other: (detail: string): string => `Claude Code refused: ${detail}`,
      },
      /** The conversation went back, the code part did not - said in the feed, where the person is looking. */
      filesFailed: (detail: string): string => `The conversation was rewound, but the code could not be restored: ${detail}`,
    },
    streams: {
      main: 'main',
      background: 'bg',
      stopAgent: 'Stop this agent',
      stopAgentNamed: (name: string): string => `Stop ${name}`,
      stopAgentTitle: 'Stop this agent?',
      stopCommand: 'Stop this command',
      stopCommandTitle: 'Stop this command?',
    },
    confirm: {
      cancel: 'Cancel',
      stop: 'Stop',
      /** The panel's close key over a tab whose agent is still working - see closingWorking in App. */
      close: 'Close',
      closeWorking: 'Close a tab that is still working?',
      closeWorkingNote: (key: string): string =>
        key
          ? `The agent stops. ${key} brings the tab back, its queue waiting for your next message.`
          : 'The agent stops. The tab can be opened again from History, its queue waiting for your next message.',
    },
    noChats: { title: 'Excited to work together!', button: "Let's start" },
    crash: {
      title: 'The panel hit an error',
      text: 'Reloading is safe: your conversations live in the Claude Code processes behind the panel and survive it.',
      button: 'Reload the panel',
    },
  },

  /**
   * Several Claude accounts on one machine.
   *
   * The plan names (`max`, `pro`, `team`), the address and the organisation's name are DATA and are
   * deliberately absent from here: they are the same word in every language, and putting them in a
   * dictionary would mean nine entries in SHARED_WITH_ENGLISH for each (see the note on AUTHOR_PRODUCT).
   */
  accounts: {
    /** Nothing added yet: what the feature buys, and one thing to press. */
    empty: { title: 'Work and personal, side by side', body: 'Switch between Claude accounts without signing out. Skills, hooks, settings and history stay shared.' },
    intro:
      'Everything runs on the account chosen here - every open chat and every running scenario moves onto it, and one in the middle of a turn is stopped so it can move.',
    /** An account whose sign-in has not landed, so nobody knows its address yet. */
    unnamed: 'Signing in…',
    /**
     * The row for the sign-in the CLI already had, when its address cannot be told from the added
     * accounts' - see ClaudeAccounts.defaultIdentity. Naming it by what it is beats naming it by an
     * address that belongs to the row below.
     */
    defaultName: 'Claude Code sign-in',
    current: 'in use',
    signingIn: 'signing in',
    use: 'Select',
    switching: 'Switching…',
    rename: 'Rename',
    save: 'Save',
    /** The default sign-in has no drawer to drop, so the only removal it has is ending the session. */
    logout: 'Log out',
    logoutConfirm: 'Log out of Claude Code?',
    forget: 'Forget',
    signInAgain: 'Sign in again',
    add: 'Add an account',
    adding: 'Waiting for the sign-in…',
    /** The way out of a wait that lasts ten minutes - see AddButton. */
    cancel: 'Cancel',
    addHint: 'A terminal opens for the sign-in. Your existing account is not touched.',
    mcpNote: 'MCP servers sign in per account, so a new one authenticates them once. Skills, hooks, settings and history are shared.',
    /**
     * Claude Design's sign-in, which lives here because its credential lives in the account's drawer -
     * and which only a terminal can run (see DesignLogin).
     */
    designAuthorize: 'Authorize Claude Design',
    designNote: 'Claude Design signs in per account too, and only a terminal can do it. This opens one for the account in use; DesignSync then works in the panel by itself.',
    aliasPlaceholder: 'Work, Home, a client…',
    /**
     * Presence, not validity: the CLI answers "signed in" for any credential it can read, including one
     * revoked last week. So the words say what is actually known.
     */
    absent: 'No stored credential. Sign in again to use this account.',
    /** The figures beside a row - short, because they sit on one line under the name. */
    fiveHour: '5h',
    weekly: 'week',
    /** Under the figures of an account at its limit: when it can be used again (see usableAgainIn). */
    usableAgainIn: (left: string): string => `At the limit · usable again in ${left}`,
    row: {
      /** The value on the menu row when there is nothing to switch between. */
      one: 'One account',
      adding: 'Signing in…',
    },
    /**
     * Why the machine cannot keep two sign-ins apart. One sentence each, and each names the real reason
     * rather than "unavailable" - a person who reads why can usually do something about it.
     */
    unavailable: {
      ignored: 'This Claude Code cannot keep two sign-ins apart. Update it and open this screen again.',
      wsl: 'Not available for a project inside WSL: Claude Code runs there, not on this machine.',
      not_signed_in: 'Sign in to Claude Code first, then add a second account here.',
      api_key: 'This machine signs in with an API key, which applies to every conversation. Accounts cannot be switched while it is set.',
    },
    /** How a request went. Codes rather than sentences from the IDE, which speaks one language. */
    outcome: {
      'did-not-land': 'That sign-in did not finish, so nothing was added.',
      'no-terminal': 'The terminal would not open, so the sign-in was not started.',
      'no-executable': 'Claude Code was not found on this machine.',
      'no-store': 'A folder for the new account could not be created.',
      'design-no-account': 'The account in use could not be resolved, so nothing was opened.',
      'not-supported': 'This Claude Code cannot keep two sign-ins apart, so nothing was added.',
      'already-here': 'That account is already here: it is the sign-in Claude Code itself has, so nothing was added.',
      'logout-failed': 'Logging out did not work. Try it in a terminal.',
      'already-running': 'A sign-in is already under way.',
      'no-drawer': 'This account cannot be reached from this project, so the sign-in was not started.',
      unknown: 'That did not work.',
    } as Record<string, string>,
  },

  remote: {
    /** The square of dots itself - there is nothing to read there, so it is named instead. */
    codeLabel: 'Pairing code',
    /** The remote row in the side menu, once a device is on the other end. */
    states: {
      idle: { label: 'Off', hint: 'This IDE cannot be reached from outside.' },
      connecting: { label: 'Connecting…', hint: 'Reaching the relay for the first time.' },
      connected: { label: 'Connected', hint: 'A paired device can see this project.' },
      reconnecting: {
        label: 'Reconnecting…',
        hint: 'The line dropped. This is ordinary - it comes back by itself.',
      },
      unreachable: {
        label: 'Relay unreachable',
        hint: 'The relay is not answering. Your work is unaffected; only the phone is.',
      },
      refused: {
        label: 'Refused',
        hint: 'The relay would not have this plugin - it may be too old, or another IDE took this address.',
      },
    },
    agent: (id: string): string => `agent ${id}`,
    thisIde: 'THIS IDE',
    relay: 'RELAY',
    device: 'DEVICE',
    allow: 'Allow this IDE to be reached remotely',
    allowHint: 'Off until you turn it on, and off again the moment you turn it back.',
    relayAddress: 'RELAY ADDRESS',
    noSafe:
      'This IDE is set not to remember passwords, so a pairing will not survive a restart. Turn on the IDE’s password safe if you want it to stick.',
    wantsToPair: (device: string): string => `${device} wants to pair`,
    checkFingerprint: 'The device calls itself that - check the fingerprint below matches the one on its screen.',
    allowDevice: 'Allow',
    refuse: 'Refuse',
    scanThis: 'Scan this with the phone',
    codeNote: (left: string): string =>
      `${left} · works once. The secret is in the part of the address after the hash, which browsers never send to a server.`,
    minutesLeft: (minutes: number): string => `${minutes} min left`,
    secondsLeft: (seconds: number): string => `${seconds}s left`,
    stopOffering: 'Stop offering',
    pairDevice: 'Pair a device',
    pairedDevices: 'PAIRED DEVICES',
    revoke: 'Revoke',
    whatTravels: 'What travels, and what a phone may do',
    whatTravelsSub: 'Read this before you turn it on',
    fingerprint: 'This IDE’s fingerprint',
    about: {
      first:
        'With this on, your conversations travel through a relay so a paired phone can read them and answer. That includes what the agent reads and writes: source code, file paths, the output of commands.',
      second:
        'The relay cannot read any of it - the contents are sealed between this IDE and your phone. It does see when you are connected and how much goes by, which is roughly your working hours. You can run a relay of your own instead.',
      can: 'A paired phone can answer permissions, send messages and stop a turn.',
      cannot:
        'It cannot run shell commands, install plugins, change the permission mode, or touch this machine’s clipboard.',
      third:
        'A pairing is proved by a code shown once on this screen. Comparing the two fingerprints catches the one thing the code cannot: someone who photographed the screen and scanned it first.',
    },
  },

  feedback: {
    button: 'Want something changed?',
    lead:
      "I build this plugin on my own, and it takes a large share of my Claude subscription and a lot of my time. So I no longer take requests and bug reports here. If you'd like something changed, there are two ways:",
    ways: {
      tip: {
        title: 'Support and ask',
        body: "Tip on Ko-fi and write in the message what you'd like. I'll build it.",
      },
      code: {
        title: 'Build it yourself',
        body: "The code is open: make the change and open a pull request. I'll review it and may merge it.",
      },
    },
    thanks: 'Thank you for using the plugin',
    report: 'Debug report for this tab',
    reportNote: (tab: string): string =>
      `For a pull request about a bug, or for when I ask. This is the whole report${tab ? ` for the tab ${tab}` : ''}, built here in your IDE from what the plugin itself saw: versions, the shape of the conversation and anything that failed - none of what was said. File names appear as short hashes.`,
    building: 'Building it…',
    copy: 'Copy',
    copied: 'Copied',
  },

  mcp: {
    empty: 'No MCP servers configured.',
    addServer: 'ADD SERVER',
    namePlaceholder: 'name',
    commandPlaceholder: 'command, or URL for sse/http',
    refreshAll: 'Refresh all',
    refreshing: 'Refreshing…',
    add: 'Add',
    adding: 'Adding…',
    authenticate: 'Authenticate',
    opening: 'Opening…',
    reconnect: 'Reconnect',
    retry: 'Retry',
    reconnecting: 'Reconnecting…',
    remove: 'Remove',
    removing: 'Removing…',
    status: {
      connected: 'connected',
      needsAuth: 'needs authentication',
      failed: 'failed',
      pending: 'connecting…',
      disabled: 'disabled',
    },
  },

  plugins: {
    tabInstalled: 'Installed',
    tabBrowse: 'Browse',
    tabMarkets: 'Markets',
    emptyInstalled: 'No plugins installed.',
    searchPlaceholder: 'Search plugins by name or description…',
    noMarketplaces: 'No marketplaces connected.',
    noMatches: 'No matches.',
    emptyMarketplaces: 'No marketplaces configured.',
    addMarketplace: 'ADD MARKETPLACE',
    marketplacePlaceholder: 'URL, path, or owner/repo on GitHub',
    refresh: 'Refresh',
    refreshing: 'Refreshing…',
    install: 'Install',
    installing: 'Installing…',
    uninstall: 'Uninstall',
    uninstalling: 'Uninstalling…',
    enable: 'Enable',
    enabling: 'Enabling…',
    disable: 'Disable',
    disabling: 'Disabling…',
    add: 'Add',
    adding: 'Adding…',
    remove: 'Remove',
    removing: 'Removing…',
  },

  mobile: {
    pair: 'Pair',
    /** The cross beside a message waiting its turn - see the queue on the phone's thread screen. */
    removeFromQueue: 'Remove from the queue',
    /** What a tab is called before the IDE's list says otherwise - the same words the panel uses. */
    newSessionTitle: 'new session',

    sessions: {
      nothingYet: 'Nothing to show yet. Open a project in the IDE, or pair another one.',
      nonePaired: 'No IDE is paired with this phone yet. Tap Pair to add one.',
      recentlyOpened: 'Recently opened',
      projectClosed: 'Not open in the IDE right now.',
      noConversations: 'No conversations yet.',
      hidden: (n: number): string => `${n} hidden · show`,
      /** The button uncovered by swiping a conversation aside - it stops taking up a row, nothing more. */
      hide: 'Hide',
      pastConversations: 'Past conversations',
      newChat: 'New chat',
      /** On a project the IDE has closed: the tap opens the project as well as starting something in it. */
      openAndStart: 'Open & start',
      /** The band at the top: everything stopped waiting for a person, out of its project. */
      waitingForYou: 'Waiting for you',
      answer: 'Answer',
      /** The corner of a project's card: what is stopped, else what is merely open. */
      countWaiting: (n: number): string => `${n} waiting`,
      countOpen: (n: number): string => `${n} open`,
      /** What a stopped conversation is stopped for, in the two words the band has room for. */
      kind: {
        permission: 'Permission',
        question: 'Question',
        plan: 'Plan',
        unknown: 'Waiting',
      },
      /**
       * The line under a conversation's title - what it is doing.
       *
       * The times beside them are two different kinds and are added by the row: work in progress is
       * measured ("2m 40s") because the question is how long it has been going, work that is over is
       * named ("14:02") because the question is when it stopped.
       */
      state: {
        crashed: 'stopped - the process died',
        waiting: 'waiting on you',
        waitingPermission: 'waiting on you · permission',
        waitingQuestion: 'waiting on you · question',
        waitingPlan: 'waiting on you · plan',
        working: 'working',
        /** The conversation's own turn is over and only the background agents it raised are still at it. */
        agents: (n: number): string => (n === 1 ? 'subagent working' : `${n} subagents working`),
        done: 'done',
      },
      /** Why the list looks the way it does - said about the phone's whole situation. */
      reach: {
        connecting: 'Connecting…',
        asleep: 'Connected to the relay, but no IDE is answering.',
        silent: 'Nothing has answered for several minutes. The machine may be off, or this device’s access was revoked on it.',
        revoked: 'That IDE no longer knows this device. Pair it again, or forget it.',
        elsewhere: 'Also open in another tab or in the installed app - that copy holds the connection.',
        reconnecting: 'Reconnecting… the list below may be out of date.',
        offline: 'Cannot reach the relay. Nothing is lost - this comes back on its own.',
      },
      /** The same thing said about one IDE. */
      agent: {
        connecting: 'connecting…',
        asleep: 'not answering',
        silent: 'no answer for a while',
        revoked: 'access revoked',
        elsewhere: 'open elsewhere',
        reconnecting: 'reconnecting…',
        offline: 'offline',
      },
    },

    history: { title: 'History', empty: 'No past conversations in this project yet.' },

    decision: {
      planWaiting: 'A plan is waiting',
      questionOf: (n: number, total: number): string => `Question ${n} of ${total}`,
      tabClosed: { title: 'The tab is closed', message: 'Your reply wasn’t sent.' },
      nothingWaiting: 'Nothing is waiting for you here any more.',
      openConversation: 'Open the conversation',
      nextQuestion: 'Next question',
      allowOnce: 'Allow once',
      deny: 'Deny',
    },

    thread: {
      loading: 'Loading the conversation…',
      waitingPerm: 'Permission needed - answer it',
      waitingAsk: 'A question is waiting - answer it',
      waitingPlan: 'A plan is waiting - decide',
      /** Asked before a subagent or a background command is killed - it cannot be undone. */
      stopAgent: (what: string): string => `Stop ${what}?`,
    },

    /** The side menu, behind the burger on the first screen. */
    drawer: {
      menu: 'Menu',
      projects: 'Projects',
      tasks: 'Tasks & agents',
      mcp: 'MCP servers',
      plugins: 'Plugins',
      accounts: 'Claude accounts',
      pair: 'Pair an IDE',
      /** Only on an IDE that has stopped answering - see the note on the row. */
      forget: 'Forget',
      waiting: (n: number): string => `${n} waiting`,
      live: (n: number): string => `${n} live`,
      sealed: 'Sealed between your IDE and this phone.',
    },

    /**
     * The rounds of work a project has written down, and the one that may be going (see ScenarioDesk).
     *
     * Almost everything this screen says is borrowed from the panel's own scenario words - the same
     * states, the same clocks, the same verdicts - because two sets of words for one thing are two
     * things to keep in step. What is here is what is true on a phone and nowhere else.
     */
    scenarios: {
      /** Over the card of the run that is happening right now. */
      running: 'RUNNING NOW',
      /** The heading over the repository's own shelf, named - the screen is always about one project. */
      inRepository: (name: string): string => `In ${name}`,
      /** Under a closed repository in the pickers: choosing it opens the project in the IDE first. */
      opensProject: 'Not open in the IDE - picking it opens it there',
      nothingRunning: 'Nothing is running in this project right now.',
      none: 'No rounds of work have been written down in this project.',
      /** The button in the header: one door to both ways of making a scenario. */
      create: 'New',
      /** The sheet behind a scenario's row - everything one does to it, as words rather than icons. */
      row: {
        runNow: 'Run it now',
        /** Beside it, when the scenario has questions to answer first. */
        asksFirst: (names: string): string => `asks for ${names}`,
        schedule: 'Schedule a run',
        scheduled: (n: number): string => (n === 1 ? '1 set' : `${n} set`),
        editor: 'Open the editor',
        duplicate: 'Duplicate',
        delete: 'Delete this scenario',
      },
      /** The sheet in front of a run, where the scenario asks its questions. */
      start: {
        title: 'Run it now',
        required: 'required',
        /** Said before the button, when this would not be the only run going over the working copy. */
        beside: (n: number): string =>
          n === 1
            ? 'It will start a second run beside the one already going. Both work on the same working copy.'
            : `It will start a run beside the ${n} already going. All of them work on the same working copy.`,
        run: 'Run it',
      },
      /** The editor, as a screen rather than a pane: stages fold, a card takes the whole screen. */
      editor: {
        tidy: (n: number): string => (n === 1 ? '1 thing worth tidying' : `${n} things worth tidying`),
        /**
         * A scenario too large to carry over the wire.
         *
         * It is not shortened on the way, and that is deliberate: what an editor is shown is what it
         * saves back, so a prompt cut to fit a frame would take a paragraph out of the repository the
         * moment Save was pressed. So it is not sent at all, and this says where to open it.
         */
        tooBig: 'This scenario is too large to open from here. It can be edited at the desk.',
        card: (stage: number, at: number, total: number): string => `stage ${stage} · card ${at} of ${total}`,
        done: 'Done',
      },
      /** What one step said, one tap from its row on the run. */
      step: {
        told: 'WHAT IT WAS TOLD',
        verdict: 'VERDICT',
        of: (at: number, took: string): string => `step ${at} · ${took}`,
      },
    },

    /** The strip of tabs above the feed, and the sheet behind it. */
    tabs: {
      title: 'Conversations',
      /** The second button under the list: a fork of the conversation on screen, with everything said so far. */
      fork: 'Fork this conversation',
      note: 'A fork keeps its group: the color bar and the indent say which conversation it grew out of. Reordering stays at the desk.',
    },

    /** The task list, the subagents and the background commands of one conversation. */
    tasks: {
      title: 'Tasks & agents',
      label: 'Task list',
      doneOf: (done: number, total: number): string => `${done} / ${total} done`,
      running: 'RUNNING',
      agents: 'Agents',
      agent: 'Subagent',
      background: 'Background',
      nothing: 'Nothing is running in this conversation.',
      agentGone: 'This agent is no longer in the conversation on screen.',
    },

    /** How the turn on screen runs - the sheet behind the chip beside the two rings. */
    run: {
      title: 'How this turn runs',
      subtitle: 'applies to this conversation only',
      apply: 'Apply',
      locked: 'locked',
      inForce: 'in force right now',
      modeNote:
        'This conversation was started at the desk, and somebody may be sitting in front of it - so its permission mode is not reachable from here. A conversation you start from the phone begins in any mode you pick.',
    },

    /** One message's own actions, behind the three dots on its card. */
    message: {
      title: 'This message',
      quote: 'Quote into my next message',
      fork: 'Fork from here',
      forkHint: 'A new conversation with everything up to this point.',
      rewind: 'Rewind to here',
      rewindHint: 'This message and everything after it leave the conversation.',
      copy: 'Copy',
      pin: 'Pin over the feed',
      unpin: 'Unpin',
      pinsFull: 'Three are already pinned - unpin one first.',
    },

    /** The MCP servers of the project on screen. */
    mcp: {
      /** A sign-in ends in a browser on the machine with the IDE - see the screen's own note. */
      addServer: 'Add a server',
      atDesk: 'At the desk',
      /** The button a connector's row grows once the IDE has answered with the address - the press that opens it. */
      continueSignIn: 'Continue on claude.ai',
      removeAsk: (name: string): string =>
        `Remove ${name}? The conversation restarts to pick that up, and whatever is running in it stops.`,
      restartNote:
        'A server is read at launch, so the conversation restarts to pick it up - whatever is running in it stops.',
      deskNote:
        'A claude.ai connector is signed in on claude.ai and can be finished from here. Any other server’s sign-in ends in a browser on the machine with the IDE, so it stays at the desk.',
    },

    /** The plugins of the project on screen - read only. */
    plugins: {
      tabs: { installed: 'Installed', browse: 'Browse', markets: 'Markets' },
      readOnly:
        'Installing a plugin and switching one off stay at the desk - they run somebody else’s code on that machine. What this is for is seeing which skills and commands a conversation actually has.',
      noneInstalled: 'No plugins installed.',
      nothingFound: 'Nothing matches.',
      noMarkets: 'No marketplaces connected.',
      search: 'Search the catalogue',
      on: 'on',
      off: 'off',
      trimmed: 'The catalogue is cut to what one message can carry - the rest is at the desk.',
    },

    /** Which Claude account pays for the work. */
    accounts: {
      subtitle: 'which subscription pays for the work',
      paying: 'Paying for this conversation',
      none: 'Only the sign-in Claude Code already had.',
      switchAsk: (name: string): string =>
        `Work on ${name} from now on? Every open conversation on that machine moves onto it, and a turn in the middle of running is stopped.`,
      switchNote:
        'Switching moves every open conversation on that machine onto the new account and stops any turn mid-run.',
      addNote:
        'Adding an account and authorizing Claude Design stay at the desk: both open a terminal and a browser sign-in on that machine.',
      forgetAsk: (name: string): string =>
        `Forget ${name}? Its credential is removed from that machine - the account itself is untouched, and signing in again brings it back.`,
      logoutAsk:
        'Sign out of Claude Code? This revokes the credential at Anthropic - every machine you are signed in on goes with it.',
      signInAtDesk: 'No stored credential. Signing it in again takes a terminal and a browser on that machine, so it is done at the desk.',
      forgetSignedOutAsk: (name: string): string =>
        `Take ${name} off the list? It is signed out already, so nothing is revoked - signing in again at the desk brings it back.`,
    },

    newSession: {
      title: 'New conversation',
      asConfigured: 'As configured',
      asConfiguredSub: 'However Claude Code is set up on that machine.',
      model: 'Model',
      effort: 'Effort',
      mode: 'Mode',
      closedProject: 'This project is closed - the IDE will open it before starting.',
      start: 'Start',
      opening: 'Opening the project…',
    },

    pairing: {
      title: 'Pair with an IDE',
      fromCode: 'Pairing with the IDE that showed this code. It is now asking someone at the machine to allow it.',
      how: 'In the IDE, open the panel’s menu → Remote access → Pair a device. Scan the code with the camera, or type it in below.',
      fingerprintAsk: 'The IDE is showing a fingerprint. Allow it only if it reads:',
      fingerprintNote: 'The IDE will then ask you to confirm, and show a fingerprint. This app will show the same one - allow it only if they match.',
      waiting: 'Waiting for the IDE…',
      done: 'Paired.',
      failed: 'Pairing did not work.',
      notACode: 'That does not look like a pairing code.',
      iphone: 'An iPhone',
      ipad: 'An iPad',
      android: 'An Android phone',
      browser: 'A browser',
    },

    composer: {
      commands: 'Commands',
      closeList: 'Close the list',
      usageLimits: 'Usage limits',
      removeImage: (name: string): string => `Remove ${name}`,
      say: 'Say something…',
      reconnecting: 'Reconnecting…',
      slash: 'Slash commands',
      attachPhoto: 'Attach a photo',
      voice: 'Dictate',
      voiceStop: 'Stop dictating',
      stop: 'Stop',
      send: 'Send',
      queue: 'Queue',
      /** The row that appears only while a turn is running. */
      running: 'running',
      queued: (n: number): string => `${n} queued`,
      dropQuote: 'Remove the quote',
      whatTravels: 'What travels between your IDE and this phone',
      projectFiles: 'Project files',
      ofTotal: (shown: number, total: number): string => `${shown} of ${total}`,
      photosDropped: (n: number): string => `${n} more would not fit in one message - send these first.`,
      photoTooBig: 'This photo is too large to send, even made smaller.',
      /** The IDE on the other end predates photos sent in parts and takes only what fits one frame. */
      photoTooBigOldIde: 'The plugin on your computer takes only small photos. Update it to send this one.',
      photoUnreadable: 'That file could not be opened as a picture.',
      /** A message sent and not yet confirmed by the IDE - see mobile/outbox.ts. */
      sending: 'Sending…',
      notDelivered: 'Not delivered',
      retry: 'Retry',
      discardUnsent: 'Discard this message',
    },

    limits: {
      title: 'Limits and context',
      fiveHourWindow: 'Five-hour window',
      weeklyWindow: 'Weekly window',
      modelWindow: (model: string): string => `${model} weekly window`,
      paceNote: (percent: number): string =>
        `The dim arc is an even pace: ${percent}% of the week is already “due” by today. While the bright arc is shorter than it, the week is on plan.`,
      context: 'This conversation’s context',
      ofTotal: (used: string, total: string): string => `${used} of ${total}`,
      spentToday: 'Spent today',
      acrossProjects: 'across every project',
      noWindows: 'The IDE has not reported the subscription windows yet.',
      extraUsage: 'Extra usage',
      extraUsed: (window: string): string =>
        `${window ? `the ${window} limit` : 'the limit'} is used up, billed on top of the plan`,
      resetUnknown: 'reset time unknown yet',
      resetsIn: (left: string): string => `resets in ${left}`,
    },
  },

  status: {
    todayTokens: 'Tokens spent today, across all projects',
    effortHint: (effort: string): string => `Reasoning effort: ${effort}`,
    modelHint: (model: string): string => `Model: ${model}`,
    /** The CLI moved the conversation to another model by itself - see SwitchItem. */
    modelHintSwitched: (model: string, from: string): string =>
      `Model: ${model} - Claude Code switched to it on its own, off ${from}`,
    /** The model picked never took, and the chip has to name what is at work - see PanelState.stuckPick. */
    modelHintStuck: (model: string, picked: string): string =>
      `Model: ${model} - ${picked} was picked and did not take`,
    modeHint: (mode: string): string => `Permission mode: ${mode}`,
    sessionLimit: '5-hour limit',
    weekLimit: 'Weekly limit',
    modelWeekLimit: (model: string): string => `${model} weekly limit`,
    windowUsed: (title: string, percent: number): string => `${title}: ${percent}% used`,
    /**
     * The figure itself - "2h 15m", "3d 4h" - is written the same way in every language on purpose: it is
     * a reading off a dial rather than a sentence, and it stands in tiles measured to the character.
     */
    resetsIn: (left: string): string => `Resets in ${left}`,
    paceBudget: (percent: number): string => `Dim ring: ${percent}% even-pace budget for today`,
    extraUsage: (limit: string): string => `Extra usage: ${limit} is used up, the work is billed on top of the plan`,
    extraSpent: (percent: number): string => `${percent}% of the monthly extra usage spent`,
    limitNamed: (window: string): string => `the ${window} limit`,
    limitUnnamed: 'the limit',
  },

  limits: {
    fiveHour: '5-hour',
    weekly: 'weekly',
    weeklyOpus: 'weekly Opus',
    weeklySonnet: 'weekly Sonnet',
    weeklyApps: 'weekly apps',
    weeklyFable: 'weekly Fable',
    extra: 'extra usage',
  },

  permission: {
    label: 'PERMISSION',
    decisions: { once: 'Allow once', always: 'Always allow', deny: 'Deny' },
    /** Which permission mode the question was asked under - `mode` is the short caption of that mode. */
    underMode: (mode: string): string => `${mode} mode`,
    /** Which subagent's call it is, when it is not the conversation's own turn - `agent` is its chip's name. */
    askedBy: (agent: string): string => `Asked by ${agent}`,
  },

  selectors: {
    model: 'MODEL',
    effort: 'EFFORT',
    /**
     * One word rather than "PERMISSION MODE". The label is the widest fixed thing on the button, and
     * eleven columns of it bought nothing: the value beside it already names the mode, and the hover
     * tooltip says "Permission mode:" in full. Those columns are what made the three selectors wrap onto
     * a second line in an ordinary panel.
     */
    mode: 'MODE',
    /** A key nothing else on screen names. The word is the keyboard's, not ours - it stays as it is. */
    modeHint: 'shift+tab',
  },

  /**
   * The screen of Claude Code's own settings - what `/config` changes in a terminal (see ClaudeConfig.tsx).
   * The values of the settings are the CLI's own words and stay as it spells them; the names are ours.
   */
  claudeConfig: {
    intro: "Claude Code's own settings - the ones /config changes in a terminal, and they apply there too. Claude Code writes every change itself.",
    loading: 'Asking Claude Code for its settings…',
    noCli: 'Claude Code was not found on this machine.',
    unreadable: 'This Claude Code listed its settings in a form the panel cannot read. /config in a terminal still works.',
    groups: { work: 'How Claude works', terminal: 'Terminal only', other: 'Other' },
    on: 'On',
    off: 'Off',
    saving: 'Saving…',
    notSet: 'Not set - Claude Code decides',
    lockedPolicy: "Set by your organization's policy - it cannot be changed here.",
    lockedProject: "Set in the project's settings - a change here would not win over them.",
    lockedLocal: "Set in the project's local settings - a change here would not win over them.",
    chips: 'In the panel the MODEL and MODE chips under the input field decide this.',
    projectOnly: "This project only - Claude Code keeps it in the project's local settings.",
    failed: 'Claude Code did not take this change.',
    save: 'Save',
    /** By the key `/config` names a setting with; a key missing here is shown as the key itself. */
    labels: {
      autoCompact: 'Auto-compact',
      checkpoints: 'Rewind code (checkpoints)',
      thinking: 'Thinking mode',
      language: 'Language Claude answers in',
      outputStyle: 'Output style',
      workflows: 'Dynamic workflows',
      workflowKeywordTriggerEnabled: 'Ultracode keyword trigger',
      workflowSizeGuideline: 'Dynamic workflow size',
      useAutoModeDuringPlan: 'Use auto mode during plan',
      worktreeBaseRef: 'Worktree base ref',
      switchModelsOnFlag: 'Switch models when a message is flagged',
      chrome: 'Claude in Chrome by default',
      remoteControl: 'Remote Control for all sessions',
      inputNeededNotifEnabled: 'Push when actions are required',
      agentPushNotifEnabled: 'Push when Claude decides',
      model: 'Model',
      permissionMode: 'Default permission mode',
      theme: 'Theme',
      editor: 'Editor mode',
      verbose: 'Verbose output',
      tips: 'Show tips',
      reduceMotion: 'Reduce motion',
      promptSuggestionEnabled: 'Prompt suggestions',
      recap: 'Session recap',
      timeFormat: 'Time format',
      turnDuration: 'Show turn duration',
      progressBar: 'Terminal progress bar',
      notifChannel: 'Notification channel',
      autoScroll: 'Auto-scroll',
      copyFullResponse: 'Skip the /copy picker',
      copyOnSelect: 'Copy on select',
      gitignore: 'Respect .gitignore in the file picker',
      defaultToAgentsView: 'Open the agents view by default',
      leftArrowOpensAgents: '← opens agents',
      externalEditorContext: 'Show the last response in the external editor',
      prStatus: 'Show the PR status footer',
      autoInstallIdeExtension: 'Auto-install the IDE extension',
    },
  },

  commands: {
    resume: 'open a past conversation of this project',
    fork: 'continue this conversation in a new tab',
    login: 'sign in to Claude Code in the IDE terminal',
    logout: 'sign out - opens the IDE terminal',
    designLogin: 'authorize Claude Design in the IDE terminal',
    /** The panel's own `/rename` (see runLocal) - the CLI's makes up a slug when no name is given. */
    rename: 'rename this tab; without a name, opens the field on it',
    /** Grey after `/rename ` until the name is typed. */
    renameArgument: '[new name]',
    /** The panel's own `/config` with no settings named: it opens the screen of Claude Code's settings. */
    config: 'Claude Code settings - opens them in the menu',
    /** The panel's `/btw` - a question beside the work (see feed/side). */
    btw: 'ask a quick side question - the work goes on',
    /** Grey after `/btw ` until the question is typed. */
    btwArgument: '<question>',
    fast: 'toggle fast mode - Opus up to 2.5× faster, paid from usage credits',
    status: "this conversation's ID and the command to resume it in a terminal",
    terminal: 'continue this conversation in the IDE terminal, then come back to the chat',
    model: 'switch the model for this session',
    effort: 'set how long Claude thinks before acting',
    context: 'what fills the context window right now',
    cost: 'spend and usage windows of this session',
    usage: 'subscription windows and when they reset',
    codeReview: 'review a pull request',
  },
}

/**
 * The shape every dictionary has to have.
 *
 * Deliberately `typeof en` rather than a hand-written interface: a hand-written one is a second thing to
 * keep in step, and the day it drifts from the English file it stops checking anything.
 */
export type Dict = typeof en
