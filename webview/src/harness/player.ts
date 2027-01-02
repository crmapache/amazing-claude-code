import type {
  AccountInfo,
  ClaudeConfigSetting,
  PaintedTerm,
  PanelKeyCommand,
  PanelKeyName,
  QueuedMessage,
  RewindCode,
  SearchHit,
  SessionInfo,
  ShellMessage,
  TabPlace,
  TitleSource,
  VoiceHotkey,
  VoiceHotkeyCap,
  VoiceHotkeySlot,
  WebviewMessage,
} from '../protocol'
import { flushSync } from 'react-dom'
import { answerScenarios } from './scenarioDesk'
import { bootstrap, SESSION } from './events'
import { SHOWCASE_HISTORY } from './scenarios/showcase'
import type { Scenario, ScenarioStep } from './types'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** How many steps of a jump go one after another before the browser gets a turn - see jumpTo. */
const BREATH_STEPS = 20

/**
 * The clock the panel reads while a frame is photographed.
 *
 * The panel measures work by the wall clock - the time under an answer runs from the person's message
 * (see stintElapsed in feed/build.ts), a call's from its start to its result - and it reads the clock
 * when it reduces an event, that is, when it renders. A jump plays a whole turn within a few milliseconds
 * and React renders it once at the end, so every frame of the listing said "Worked 0.0s" beside calls
 * of 0.0s each. In shot mode the player therefore renders every event as it delivers it (flushSync) and
 * moves the clock on in between: a little for every event, the pause a `wait` step stands for, and up
 * to the CLI's own figure for the turn at its result - so a frame reads as the minute of work it depicts.
 * Live playback keeps the real clock (its pauses are real), and an ordinary jump keeps React's batching:
 * a long scenario rendered event by event would take seconds to step through.
 */
const realNow = Date.now.bind(Date)
let clockShift = 0
let promptedAt = realNow()

/** How long one event of a photographed turn seems to take: enough for a call to read as work, not as a blink. */
const SHOT_STEP_MS = 1_300

const advanceClock = (step: ScenarioStep): void => {
  if (step.kind === 'wait') {
    clockShift += step.ms
    return
  }
  if (step.kind === 'user') {
    promptedAt = Date.now()
    return
  }
  if (step.kind !== 'agent') return

  const event = step.event as { type?: string; duration_ms?: number }
  // The pieces of a typed answer are skipped by a jump altogether (see dispatch), so they take no time.
  if (event.type === 'stream_event') return
  if (event.type === 'result' && typeof event.duration_ms === 'number') {
    clockShift += Math.max(0, promptedAt + event.duration_ms - Date.now())
    return
  }
  clockShift += SHOT_STEP_MS
}

/**
 * The number of the command the panel has just sent to the "shell".
 *
 * In a browser there is no shell, and its side of the bridge is played by the harness: a bash-mode command
 * the panel sends genuinely, and it has to be answered under the same number - otherwise the card in the
 * feed stays "running". The bridge is installed once per page: the panel sends into it both before and
 * after <App/> is recreated.
 */
let lastShellRequest: { id: string; command: string } | undefined

/** The last side question the panel sent (`/btw`) - what the 'sideRetry' and 'sideAnswer' steps answer. */
let lastSideRequest: { sessionId: string; id: string } | undefined

/**
 * The model the harness's own stream is signing answers with, and how many picks have been made.
 *
 * The IDE is the only one who can answer a pick (see ClaudeSessionHub.changeModel), and here the harness
 * plays that part. It plays the second half too - the stream that follows - because that is where the
 * whole difference lives: a pick that takes is answered by the new model, and a pick that does not take
 * by the old one, with the CLI having said yes to both. The second is what happens in life (recorded:
 * Fable picked mid-turn, every answer that hour signed by Opus), and it is the only state on this screen
 * with nothing else to look at - a row in the feed and an accent on the chip.
 */
let streamSignature = ''
let modelPicks = 0

/** Whether a turn is running, as far as the scenario has played - what the echo of an answer says of itself. */
let turnRuns = false

/**
 * What a new tab starts on, as the IDE keeps it (see StartingChoice): the pins, the last pick and the
 * default mode. The IDE works the answer out and the panel only draws it, so the harness has to answer
 * too - without it a pick here would never reach the chip over an untouched tab. There are no accounts
 * in the harness, so the answer is the pin over the last pick: what the IDE says on a machine whose
 * account remembers nothing of its own.
 */
const newTab = { pinnedModel: '', pinnedEffort: '', lastModel: '', lastEffort: '', mode: '' }
/** The hand-added list as it last came in - what a removal is measured against (see setCustomModels). */
let customList: string[] = []

const announceNewTabDefaults = (): void => {
  window.__accReceive?.({
    type: 'newTabDefaults',
    model: newTab.pinnedModel,
    effort: newTab.pinnedEffort,
    mode: newTab.mode,
    startingModel: newTab.pinnedModel || newTab.lastModel,
    startingEffort: newTab.pinnedEffort || newTab.lastEffort,
    unpinnedModel: newTab.lastModel,
    unpinnedEffort: newTab.lastEffort,
  })
}
/** Which settings layers this "project" loads - the harness plays the IDE's own store for that setting. */
let settingSourcesChoice = ''

/**
 * Claude Code's own settings as the IDE would read them (see ClaudeConfigDesk) - a slice of the real list,
 * with every kind of row the screen draws: switches, values to pick, a free one, one the project's
 * settings hold, one whose value nobody has written and one a newer CLI added that the panel does not
 * know by name.
 */
let claudeConfigSettings: ClaudeConfigSetting[] = [
  { key: 'autoCompact', options: ['true', 'false'], value: 'true', group: 'work' },
  { key: 'thinking', options: ['true', 'false'], value: 'true', group: 'work' },
  { key: 'checkpoints', options: ['true', 'false'], value: 'true', group: 'work' },
  { key: 'language', options: [], free: true, value: 'Russian', group: 'work' },
  { key: 'outputStyle', options: ['default', 'Proactive', 'Concise', 'Explanatory', 'Learning'], value: 'default', group: 'work', projectOnly: true },
  { key: 'workflows', options: ['true', 'false'], group: 'work' },
  { key: 'workflowSizeGuideline', options: ['unrestricted', 'small', 'medium', 'large'], group: 'work' },
  { key: 'switchModelsOnFlag', options: ['Switch automatically', 'Ask each time'], group: 'work' },
  { key: 'worktreeBaseRef', options: ['fresh', 'head'], value: 'fresh', group: 'work', lockedBy: 'project' },
  { key: 'model', options: ['default', 'sonnet', 'opus', 'haiku', 'fable', 'best', 'sonnet[1m]', 'opus[1m]', 'fable[1m]', 'opusplan'], value: 'default', group: 'terminal' },
  { key: 'permissionMode', options: ['default', 'plan', 'acceptEdits', 'auto', 'dontAsk'], value: 'default', group: 'terminal' },
  { key: 'theme', options: ['auto', 'dark', 'light', 'light-daltonized', 'dark-daltonized', 'light-ansi', 'dark-ansi'], value: 'dark', group: 'terminal' },
  { key: 'verbose', options: ['true', 'false'], value: 'false', group: 'terminal' },
  { key: 'tips', options: ['true', 'false'], value: 'false', group: 'terminal', projectOnly: true },
  { key: 'brandNewSetting', options: ['on', 'off'], group: 'other' },
]

/** A pick ("fable", "opus[1m]") as the stream would sign it - enough for the harness, not for the IDE. */
const signatureOf = (pick: string): string => {
  const family = pick.toLowerCase().replace(/\[.*\]$/, '')
  return family && family !== 'default' ? `claude-${family}-5` : ''
}

/** A file the panel produced, handed to the browser the way the shell hands it to the IDE. */
const download = (name: string, base64: string): void => {
  const link = document.createElement('a')
  link.href = `data:image/png;base64,${base64}`
  link.download = name
  link.click()
}

/*
 * The IDE's half of the feedback screen, played by the harness: the debug report it offers to copy. The
 * report is a sample of the real shape (see FeedbackReport on the plugin's side) - without an answer here
 * its screen would sit on "Building it…" and could not be looked at.
 */
const SAMPLE_REPORT = [
  'Amazing Claude Code GUI 0.8.1',
  'WebStorm 2026.2 (WS-262.19173.4)',
  'macOS 26.6 - aarch64',
  'Claude Code 2.1.4',
  '',
  '--- this conversation, in outline ---',
  '',
  '+0.0s  turn started',
  '+0.4s  Read  ok    4.1 KB  f:9f2ac4',
  '+1.9s  Edit  ok    96 B    f:9f2ac4',
  '+2.3s  Bash  fail  exit 1',
  '+4.8s  turn ended  4.8s  3 tools',
  '',
  '--- what the plugin ran into ---',
  '',
  '11:04:22 session  claude exited (code 1)',
  '11:04:22 stderr   ERR_STREAM_PREMATURE_CLOSE',
  '11:04:23 panel    uncaught TypeError',
].join('\n')


/**
 * The accounts screen, played by the harness.
 *
 * Three invented accounts so every state on the screen is reachable without an IDE: the one in use, a
 * second healthy one to switch to and move a chat onto, and a third whose credential is gone. Adding a
 * fourth takes a moment and every third attempt fails, so the waiting state and the failure line are
 * both visible. Their figures ride the ordinary `usage` messages, keyed by account, exactly as they do
 * in the plugin - which is what makes the per-account limits on the rows real here too.
 */
let harnessAccounts: AccountInfo[] = [
  // The sign-in Claude Code already had, first and always: it is what a person who has never touched this
  // screen is actually running on, and leaving it out is what made the screen claim they had no account.
  { id: '', alias: '', email: 'you@company.com', plan: 'max', health: 'present', isDefault: true },
  { id: 'a2', alias: 'Personal', email: 'you@personal.com', plan: 'pro', health: 'present' },
  { id: 'a3', alias: 'Old client', email: 'me@client.com', plan: 'pro', health: 'absent' },
]

let harnessCurrent = ''
/** How many rows have been signed in again - every third one is played as a terminal that would not open. */
let harnessSignIns = 0
let harnessAdds = 0
let harnessAdding = false
/** How many Claude Design sign-ins have been asked for - every second one is played as a refusal. */
let harnessDesignLogins = 0

/**
 * Invented shares, so the rows carry real-looking figures rather than a bare tick. The third account's
 * plan keeps no model week of its own, so the "no ring" case is on the screen too. The second one has run
 * through its five hours, so the row that says when it takes work again is on the screen as well (see
 * usableAgainIn).
 */
const ACCOUNT_USAGE: Record<string, { session: number; week: number; fable?: number }> = {
  '': { session: 34, week: 61, fable: 47 },
  a2: { session: 100, week: 12, fable: 9 },
  a3: { session: 5, week: 5 },
}

const sendAccounts = (): void => {
  window.__accReceive?.({
    type: 'accounts',
    accounts: harnessAccounts,
    capability: 'supported',
    current: harnessCurrent,
    pending: harnessAdding,
  })

  // The figures arrive the way they really do - one `usage` message per account.
  for (const account of harnessAccounts) {
    const share = ACCOUNT_USAGE[account.id] ?? { session: 20, week: 20 }
    window.__accReceive?.({
      type: 'usage',
      account: account.id,
      session: { percent: share.session, resets: new Date(Date.now() + (2 * 60 + 14) * 60_000).toISOString() },
      week: { percent: share.week, resets: new Date(Date.now() + 4 * 86_400_000).toISOString() },
      // Always the whole list, as the plugin sends it: an empty one is "this plan keeps none".
      models:
        share.fable === undefined
          ? []
          : [{ label: 'Fable', percent: share.fable, resets: new Date(Date.now() + 2 * 86_400_000).toISOString() }],
    })
  }
}

/** How many sign-ins have been asked for - every third one is played as a refusal (see below). */
let harnessLogins = 0

/**
 * The sign-in screen's button, played the way the IDE plays it.
 *
 * Two answers, because there are two in life. Usually the person comes back from the browser and the
 * panel notices by itself - that is the whole promise the screen makes. Every third press refuses
 * instead: a terminal that would not open, or an account whose credential store is out of reach, which
 * is the state that used to leave this screen waiting on a terminal that never existed.
 */
const answerLogin = (message: WebviewMessage): void => {
  if (message.type !== 'login') return

  harnessLogins += 1

  if (harnessLogins % 3 === 0) {
    window.setTimeout(() => {
      window.__accReceive?.({
        type: 'authProblem',
        code: harnessLogins % 2 === 0 ? 'no-drawer' : 'no-terminal',
      })
    }, 900)
    return
  }

  window.setTimeout(() => {
    window.__accReceive?.({ type: 'auth', installed: true, loggedIn: true, email: 'you@personal.com', plan: 'Pro' })
  }, 1800)
}

const answerAccounts = (message: WebviewMessage): void => {
  if (message.type === 'accountList') sendAccounts()

  if (message.type === 'accountUse') {
    harnessCurrent = message.id
    sendAccounts()
  }

  if (message.type === 'accountRename') {
    harnessAccounts = harnessAccounts.map((one) => (one.id === message.id ? { ...one, alias: message.alias } : one))
    sendAccounts()
  }

  // Logging out removes the CLI's own sign-in and moves to whatever else is signed in here.
  if (message.type === 'accountLogout') {
    harnessAccounts = harnessAccounts.filter((one) => one.id !== message.id)
    if (harnessCurrent === message.id) harnessCurrent = harnessAccounts[0]?.id ?? ''
    sendAccounts()
  }

  if (message.type === 'accountForget') {
    harnessAccounts = harnessAccounts.filter((one) => one.id !== message.id)
    if (harnessCurrent === message.id) harnessCurrent = harnessAccounts[0]?.id ?? ''

    sendAccounts()
  }

  /*
   * Signing a lost row in again. In the IDE a terminal opens in that row's drawer and the drawer is asked
   * every few seconds; here the row says "signing in" for a moment and then lands - every third press
   * instead answers like a terminal that would not open, so the refusal line is on the screen too.
   */
  if (message.type === 'accountSignIn') {
    harnessSignIns += 1
    if (harnessSignIns % 3 === 0) {
      window.__accReceive?.({ type: 'accountOutcome', code: 'no-terminal' })
      return
    }

    const id = message.id
    harnessAccounts = harnessAccounts.map((one) => (one.id === id ? { ...one, signingIn: true } : one))
    sendAccounts()

    window.setTimeout(() => {
      // Stopped while this was in flight: the row is not waiting any more, so nothing lands.
      if (harnessAccounts.find((one) => one.id === id)?.signingIn !== true) return

      harnessAccounts = harnessAccounts.map((one) =>
        one.id === id ? { ...one, signingIn: false, health: 'present', plan: one.plan || 'max' } : one,
      )
      sendAccounts()
    }, 2_400)
  }

  if (message.type === 'accountSignInStop') {
    harnessAccounts = harnessAccounts.map((one) => (one.id === message.id ? { ...one, signingIn: false } : one))
    sendAccounts()
  }

  // Giving up on a sign-in halfway: the drawer goes, the list comes back without it.
  if (message.type === 'accountCancel') {
    harnessAdding = false
    sendAccounts()
  }

  if (message.type === 'accountAdd') {
    harnessAdding = true
    harnessAdds += 1
    sendAccounts()

    const failing = harnessAdds % 3 === 0
    const mine = harnessAdds

    window.setTimeout(() => {
      // Cancelled while this was in flight, or another sign-in started since: neither one is this one.
      if (!harnessAdding || harnessAdds !== mine) return

      harnessAdding = false

      if (failing) {
        sendAccounts()
        window.__accReceive?.({ type: 'accountOutcome', code: 'did-not-land' })
        return
      }

      harnessAccounts = [
        ...harnessAccounts,
        {
          id: `new${harnessAdds}`,
          alias: '',
          email: `added${harnessAdds}@example.com`,
          plan: 'pro',
          health: 'present' as const,
        },
      ]
      sendAccounts()
    }, 1_800)
  }

  /*
   * Authorizing Claude Design. In the IDE this opens a terminal and says nothing back when it works, so
   * the only thing there is to play here is the road where it does not: every second press answers with
   * a refusal, which is what opens the accounts screen when the command was typed into the field.
   */
  if (message.type === 'designLogin') {
    harnessDesignLogins += 1
    if (harnessDesignLogins % 2 === 0) {
      window.__accReceive?.({ type: 'accountOutcome', code: 'no-terminal' })
    }
  }
}

/**
 * The usage statistics, played by the harness: an answer to the card is taken and said back, and the
 * report is a made-up one in the exact shape UsageReport.kt builds - so the screen that shows it can be
 * looked at without an IDE, and what it shows is what a real one would.
 */
const SAMPLE_USAGE_REPORT = JSON.stringify(
  {
    schema: 1,
    install: '(a random id, made when you allow this)',
    env: { plugin: '0.14.0', ide: 'WS', ideVersion: '2026.2', os: 'mac', arch: 'arm64', cli: '2.3.1', lang: 'en' },
    settings: { remote: false, voice: false, layout: 'bottom', sendKey: 'enter', restoreTabs: true, theme: 'auto', accounts: 1 },
    days: [
      {
        day: new Date().toISOString().slice(0, 10),
        minutes: 94,
        conversations: 3,
        prompts: 21,
        turns: 20,
        turnSeconds: 1480,
        edits: 34,
        linesAdded: 612,
        linesRemoved: 188,
        filesEdited: 9,
        sittings: [48, 12, 34],
        tools: { Read: 61, Edit: 34, Bash: 22, Grep: 14, MCP: 3 },
        models: { Opus: 20 },
        slash: { compact: 1 },
        features: { 'screen:history': 1, improve_prompt: 2, fork: 1, copy: 4 },
      },
    ],
  },
  null,
  2,
)

const answerUsageStats = (message: WebviewMessage): void => {
  if (message.type === 'setUsageStats') {
    window.__accReceive?.({ type: 'usageStats', consent: message.granted ? 'granted' : 'declined', lastSent: message.granted ? Date.now() : 0 })
  }
  if (message.type === 'usageStatsPreview') {
    setTimeout(() => window.__accReceive?.({ type: 'usageStatsReport', text: SAMPLE_USAGE_REPORT }), 300)
  }
}

/**
 * The families a Mac names, monospaced and not, the IDE's own among them - the page sorts out which it can
 * draw and which are monospaced (see fontFamilies.ts), so a browser without some of them shows a shorter list.
 */
const FONT_FAMILIES = [
  'Andale Mono',
  'Arial',
  'Courier New',
  'Fira Code',
  'Georgia',
  'Helvetica',
  'JetBrains Mono',
  'JetBrains Mono NL',
  'Menlo',
  'Monaco',
  'PT Mono',
  'SF Mono',
  'Source Code Pro',
  'Times New Roman',
]

const answerFonts = (message: WebviewMessage): void => {
  if (message.type !== 'fontFamilies') return
  // A beat late, as the IDE is, so the list's loading line can be seen.
  setTimeout(() => window.__accReceive?.({ type: 'fontFamilies', families: FONT_FAMILIES }), 200)
}

const answerFeedback = (message: WebviewMessage): void => {
  // A beat late on purpose, so that the screen's "Building it…" can be looked at too.
  if (message.type === 'feedbackReport') {
    setTimeout(() => window.__accReceive?.({ type: 'feedbackLog', text: SAMPLE_REPORT }), 300)
  }
}

/*
 * The improve button, played by the harness.
 *
 * In the IDE this is a `claude -p` run of its own (see PromptImprover); here the answer is made up, but it
 * is made up the way the real one comes back - with the [[n]] markers moved rather than left where they
 * were. That is the half of the feature worth looking at without an IDE: the attachments have to come back
 * as chips, in their new place, and none of them may go missing.
 *
 * Every third press fails on purpose: the strip that explains a failed rewrite is otherwise a piece of
 * interface nobody ever sees.
 */
let improveRuns = 0

const answerImprove = (message: WebviewMessage): void => {
  if (message.type !== 'improvePrompt') return

  improveRuns += 1
  const failing = improveRuns % 3 === 0

  const markers = message.draft.match(/\[\[\d+\]\]/g) ?? []
  const words = message.draft.replace(/\[\[\d+\]\]/g, ' ').replace(/\s+/g, ' ').trim()
  // A press past an answer says that answer was not wanted, and the real rewriter is given every one of
  // them to steer away from (see PromptImprover). Here that is played by counting them: each take opens
  // differently, so pressing again visibly produces something else rather than the same words back.
  const takes = message.rejected?.length ?? 0
  const openings = [
    markers.length > 0 ? `Working in ${markers.join(' and ')}:` : 'In this repository:',
    'Here is what needs doing:',
    'The task, put another way:',
    'Shortest version:',
  ]
  const rewritten = [
    openings[takes % openings.length],
    '',
    `${words.charAt(0).toUpperCase()}${words.slice(1)}.`,
    '',
    takes === 0
      ? 'Say what you changed and why. If anything above is ambiguous, ask before you start.'
      : `Ask before you start if anything is unclear. (Take ${takes + 1}.)`,
  ].join('\n')

  setTimeout(() => {
    window.__accReceive?.(
      failing
        ? {
            type: 'promptImproved',
            sessionId: message.sessionId,
            id: message.id,
            error: 'Claude Code exited with code 1: not logged in.',
          }
        : { type: 'promptImproved', sessionId: message.sessionId, id: message.id, text: rewritten },
    )
  }, 1200)
}

/*
 * Voice input, played by the harness.
 *
 * In the IDE this is a microphone and a socket to Deepgram (see the voice package on the plugin's side);
 * here the speech is invented, but it arrives the way real speech does - a grey tail that grows word by
 * word and then settles into the field as a phrase. That is the half of the feature worth looking at
 * without an IDE and without a key: the tail must never end up in the message, and the settled phrases
 * must join the draft with exactly one space between them.
 *
 * Every third dictation fails, as the improve button above does: the line that explains a failed
 * dictation is otherwise a piece of interface nobody ever sees.
 */
let voiceRuns = 0
let voiceTimers: ReturnType<typeof setTimeout>[] = []
let voiceSettings = {
  enabled: true,
  language: 'en',
  device: '',
  trainingOptOut: false,
  keyHint: '…9f2c',
  hotkeys: {
    push: { caps: [{ glyph: 'option', text: '', side: 'right' }] },
    hold: {
      caps: [
        { glyph: '', text: 'Ctrl', side: '' },
        { glyph: '', text: 'Shift', side: '' },
        { glyph: '', text: 'V', side: '' },
      ],
    },
    pushMouse: { caps: [{ glyph: 'mouse', text: '4', side: '' }] },
    holdMouse: { caps: [] },
  } as Record<VoiceHotkeySlot, VoiceHotkey>,
}

/** A few of the sixty-odd nova-3 takes, enough for the list and the search above it to be tried. */
const VOICE_LANGUAGES = [
  { code: 'multi', native: 'Multilingual', english: 'Follows a language change mid-sentence' },
  { code: 'en', native: 'English', english: 'English' },
  { code: 'de', native: 'Deutsch', english: 'German' },
  { code: 'es', native: 'Español', english: 'Spanish' },
  { code: 'fr', native: 'Français', english: 'French' },
  { code: 'ja', native: '日本語', english: 'Japanese' },
  { code: 'ru', native: 'Русский', english: 'Russian' },
  { code: 'zh', native: '中文', english: 'Chinese (Simplified)' },
]

const VOICE_DEVICES = [
  { id: 'MacBook Pro Microphone', label: 'MacBook Pro Microphone' },
  { id: 'Shure MV7', label: 'Shure MV7' },
]

/** What gets dictated. Two phrases, so the space between them can be checked on screen. */
const VOICE_PHRASES = [
  'add a spinner to the export button',
  'and keep it disabled while the file is being written',
]

const voiceConfig = (): ShellMessage => ({
  type: 'voiceConfig',
  enabled: voiceSettings.enabled,
  language: voiceSettings.language,
  languages: VOICE_LANGUAGES,
  device: voiceSettings.device,
  devices: VOICE_DEVICES,
  trainingOptOut: voiceSettings.trainingOptOut,
  keyHint: voiceSettings.keyHint,
  hotkeys: voiceSettings.hotkeys,
})

const voiceLater = (ms: number, run: () => void): void => {
  voiceTimers.push(setTimeout(run, ms))
}

const voiceSilence = (): void => {
  for (const timer of voiceTimers) clearTimeout(timer)
  voiceTimers = []
}

/**
 * The settings, answered a beat later rather than at once.
 *
 * The panel asks for them while it is mounting, before its own subscription is in place - in the IDE the
 * answer comes back from another process and lands well after that, while here it would be handed over
 * inside the same call and drop into a bridge that is not listening yet. The delay is what makes the
 * harness behave like the shell rather than like a function call.
 */
const sendVoiceConfig = (): void => {
  voiceLater(60, () => window.__accReceive?.(voiceConfig()))
}

const answerVoice = (message: WebviewMessage): void => {
  if (message.type === 'voiceConfig') {
    sendVoiceConfig()
    return
  }

  if (message.type === 'voiceEnabled') {
    voiceSettings = { ...voiceSettings, enabled: message.enabled }
    sendVoiceConfig()
    return
  }

  if (message.type === 'voiceLanguage') {
    voiceSettings = { ...voiceSettings, language: message.language }
    sendVoiceConfig()
    return
  }

  if (message.type === 'voiceDevice') {
    voiceSettings = { ...voiceSettings, device: message.device }
    sendVoiceConfig()
    return
  }

  if (message.type === 'voiceTrainingOptOut') {
    voiceSettings = { ...voiceSettings, trainingOptOut: message.optOut }
    sendVoiceConfig()
    return
  }

  if (message.type === 'voiceKey') {
    voiceSettings = { ...voiceSettings, keyHint: message.key ? `…${message.key.slice(-4)}` : '' }
    sendVoiceConfig()
    return
  }

  if (message.type === 'voiceBalance') {
    window.__accReceive?.({ type: 'voiceBalanceIs', state: 'checking' })
    // Not instant, so the "asking Deepgram" line is something one can actually see.
    voiceLater(600, () =>
      window.__accReceive?.(
        voiceSettings.keyHint
          ? { type: 'voiceBalanceIs', state: 'ok', amount: 182.4, units: 'usd' }
          : { type: 'voiceBalanceIs', state: 'none' },
      ),
    )
    return
  }

  // The recording of a hotkey: in the IDE the next real press is taken (see VoiceHotkeys), here one is
  // invented after a beat, so that the "press a key" state is visible on the way past.
  if (message.type === 'voiceCaptureHotkey') {
    const slot = message.slot
    voiceLater(900, () => {
      const bound: VoiceHotkey =
        slot === 'pushMouse' || slot === 'holdMouse'
          ? { caps: [{ glyph: 'mouse', text: '5', side: '' }] }
          : {
              caps: [
                { glyph: 'option', text: '', side: '' },
                { glyph: '', text: 'Shift', side: '' },
                { glyph: '', text: 'D', side: '' },
              ],
            }
      voiceSettings = { ...voiceSettings, hotkeys: { ...voiceSettings.hotkeys, [slot]: bound } }
      window.__accReceive?.(voiceConfig())
      return
    })
    return
  }

  if (message.type === 'voiceClearHotkey') {
    voiceSettings = {
      ...voiceSettings,
      hotkeys: { ...voiceSettings.hotkeys, [message.slot]: { caps: [] } },
    }
    sendVoiceConfig()
    return
  }

  if (message.type === 'voiceCancel') {
    voiceSilence()
    window.__accReceive?.({ type: 'voiceText', text: '', final: false })
    window.__accReceive?.({ type: 'voiceState', phase: 'idle', mode: 'hold', level: 0, error: '' })
    return
  }

  if (message.type === 'voiceStop') {
    voiceSilence()
    window.__accReceive?.({ type: 'voiceState', phase: 'finishing', mode: 'hold', level: 0, error: '' })
    // The tail Deepgram still owes after the key is released - a couple of tenths of a second in life.
    voiceLater(320, () => {
      window.__accReceive?.({ type: 'voiceText', text: '', final: false })
      window.__accReceive?.({ type: 'voiceState', phase: 'idle', mode: 'hold', level: 0, error: '' })
    })
    return
  }

  if (message.type !== 'voiceStart') return

  voiceSilence()
  voiceRuns += 1

  if (voiceRuns % 3 === 0) {
    window.__accReceive?.({ type: 'voiceState', phase: 'listening', mode: message.mode, level: 20, error: '' })
    voiceLater(700, () =>
      window.__accReceive?.({ type: 'voiceState', phase: 'idle', mode: message.mode, level: 0, error: 'mic' }),
    )
    return
  }

  window.__accReceive?.({ type: 'voiceState', phase: 'listening', mode: message.mode, level: 12, error: '' })

  const phrase = VOICE_PHRASES[(voiceRuns - 1) % VOICE_PHRASES.length] ?? VOICE_PHRASES[0]!
  const words = phrase.split(' ')
  let elapsed = 0

  words.forEach((_, index) => {
    elapsed += 260
    const tail = words.slice(0, index + 1).join(' ')
    voiceLater(elapsed, () => {
      window.__accReceive?.({ type: 'voiceText', text: tail, final: false })
      // The ring answers the voice rather than sitting still - a level that never moves is exactly how a
      // dead microphone looks, and this is the state that has to be told apart from it.
      window.__accReceive?.({
        type: 'voiceState',
        phase: 'listening',
        mode: message.mode,
        level: 25 + ((index * 37) % 60),
        error: '',
      })
    })
  })

  // The phrase settles: the grey tail is replaced by the words themselves in the draft.
  voiceLater(elapsed + 320, () => {
    window.__accReceive?.({ type: 'voiceText', text: '', final: false })
    window.__accReceive?.({ type: 'voiceText', text: phrase, final: true })
  })
}

/**
 * Pages of a conversation older than what is on screen.
 *
 * In the IDE these are read off Claude Code's transcript (see ClaudeHistory.page); here they are made up,
 * so that the mark above the feed is a working button rather than a caption: a tab opens a past
 * conversation with its end, and the way back through it is worth being able to try without an IDE.
 *
 * Four pages, and deliberately of two different kinds. The first and the last hold a conversation - the
 * ordinary press, over as soon as it is answered. The two in between hold nothing but a burst of tool
 * calls, which the feed folds into a single row: that is the page that arrives in full and moves the
 * screen by almost nothing, and the panel is supposed to ask for the next one itself rather than leave
 * the press looking ignored (see useEarlierPages). The last answer comes back without a cursor - the
 * conversation's beginning, where the mark has to disappear.
 */
let earlierPages = 0

/** The pages themselves, in the order they are asked for - the newest first, as one reads back. */
const EARLIER_PAGES: ('talk' | 'calls' | 'start')[] = ['talk', 'calls', 'calls', 'start']

const answerHistoryPage = (message: WebviewMessage): void => {
  if (message.type !== 'historyPage') return

  earlierPages += 1
  const page = earlierPages
  const shape = EARLIER_PAGES[page - 1] ?? 'start'
  const last = shape === 'start'
  const uuid = (line: number): string => `h${page}-${line}`

  const asked = (line: number, text: string) => ({
    type: 'user',
    uuid: uuid(line),
    message: { role: 'user', content: [{ type: 'text', text }] },
  })

  const replied = (line: number, text: string) => ({
    type: 'assistant',
    uuid: uuid(line),
    message: { content: [{ type: 'text', text }] },
  })

  const called = (line: number, name: string, input: unknown) => ({
    type: 'assistant',
    uuid: uuid(line),
    message: { content: [{ type: 'tool_use', id: `p${page}-${line}`, name, input }] },
  })

  const returned = (line: number, text: string) => ({
    type: 'user',
    uuid: uuid(line),
    message: { content: [{ type: 'tool_result', tool_use_id: `p${page}-${line - 1}`, content: text }] },
  })

  // A stretch of a working day: on disk it is a dozen lines, on screen one folded row.
  const burst = [
    called(1, 'Read', { file_path: 'src/checkout/summary.tsx' }),
    returned(2, 'export const Summary = () => {'),
    called(3, 'Grep', { pattern: 'discountTotal', path: 'src' }),
    returned(4, 'src/checkout/summary.tsx:41'),
    called(5, 'Read', { file_path: 'src/checkout/totals.ts' }),
    returned(6, 'export const totals = (lines: Line[]) => {'),
    called(7, 'Bash', { command: 'pnpm vitest run checkout' }),
    returned(8, '12 passed'),
  ]

  const talk =
    shape === 'start'
      ? [
          asked(1, 'Where did this whole thing start?'),
          replied(2, 'That is where this conversation begins - there is nothing above it.'),
          asked(3, 'Right, I remember now.'),
          replied(4, 'The order of the sections was left alone; only the look was fixed.'),
          asked(5, 'And the totals?'),
          replied(6, 'Rounded once, at the end, so the line items still add up.'),
        ]
      : [
          asked(1, `And what did we settle on back then? (page ${page})`),
          replied(2, 'On leaving the order of the sections alone and only fixing the look.'),
          asked(3, 'What about the discount line?'),
          replied(4, 'It stays under the subtotal - moving it up made the tax read as part of it.'),
          asked(5, 'Good.'),
          replied(6, 'Then the look is the whole of it.'),
        ]

  const entries = shape === 'calls' ? burst : talk

  setTimeout(() => {
    window.__accReceive?.({
      type: 'historyPage',
      sessionId: message.sessionId,
      entries: entries as never,
      before: message.before,
      ...(last ? {} : { cursor: uuid(1) }),
    })
  }, 400)
}

/** How many agents of a fleet have been unfolded here - the third one has no transcript, see below. */
let agentsRead = 0

/**
 * One agent of a workflow, unfolded.
 *
 * In the IDE the shell reads that agent's own transcript off the disk (see WorkflowAgents.kt) - here
 * there is no disk, so the harness invents an answer long enough to see it wrap, and refuses every third
 * one: a swept run is a state the card has words for, and words nobody ever sees are words nobody checks.
 */
const answerAgentTranscript = (message: WebviewMessage): void => {
  if (message.type !== 'agentTranscript') return

  agentsRead += 1
  const missing = agentsRead % 3 === 0

  setTimeout(() => {
    window.__accReceive?.({
      type: 'agentTranscript',
      sessionId: message.sessionId,
      agentId: message.agentId,
      found: !missing,
      ...(missing
        ? {}
        : {
            prompt: [
              '## Review the checkout, one angle only',
              '',
              'Diff command: git diff main...HEAD',
              'Changed files (12): src/checkout/totals.ts, src/checkout/summary.tsx, …',
              '',
              'Report every finding as an object with file, line, summary and a failure scenario.',
            ].join('\n'),
            steps: [
              'Bash git diff main...HEAD --stat',
              'Read src/checkout/totals.ts',
              'Grep discount',
              'Read src/checkout/summary.tsx',
              'StructuredOutput',
            ],
            output: JSON.stringify(
              {
                findings: [
                  {
                    file: 'src/checkout/totals.ts',
                    line: 41,
                    summary: 'A discount larger than the subtotal makes the total negative.',
                    failure_scenario:
                      'Cart of 900, a 1000-off coupon: the total comes out at -100 and the charge is created for it.',
                  },
                  {
                    file: 'src/checkout/summary.tsx',
                    line: 66,
                    summary: 'The summary rounds twice, so the line items do not add up to the total shown.',
                    failure_scenario: 'Three items at 3.335 each: the lines read 3.34 and the total reads 10.00.',
                  },
                ],
              },
              null,
              2,
            ),
          }),
    } as never)
  }, 350)
}

/** What the harness remembers while it plays the IDE's terminal desk. */
const terminalDesk = { statusAsked: 0, asked: 0 }

/**
 * Continue in terminal (see TerminalDesk.handOver): held at once, as the IDE holds a tab before the terminal is
 * even open - and every third press refused, because the panel's process is "busy".
 */
const answerToTerminal = (sessionId: string): void => {
  terminalDesk.asked += 1
  setTimeout(() => {
    if (terminalDesk.asked % 3 === 0) {
      window.__accReceive?.({ type: 'terminalRefused', sessionId, reason: 'busy' })
      return
    }
    window.__accReceive?.({ type: 'terminal', sessionId, state: 'here' })
  }, 200)
}

/**
 * Return to chat: the terminal is closed, its process ends, and the turn made there is played into the feed
 * after what the feed held (see ClaudeSessionHub.replayTerminalTail) - a replay marked as a tail, so the mark
 * over the feed stays where it was.
 */
const answerFromTerminal = (sessionId: string): void => {
  const line = (event: unknown): void => {
    window.__accReceive?.({ type: 'agent', sessionId, event, replay: true } as never)
  }

  setTimeout(() => {
    window.__accReceive?.({ type: 'terminal', sessionId })
    line({
      type: 'user',
      uuid: `t-${sessionId}-1`,
      message: { role: 'user', content: [{ type: 'text', text: 'Run the migrations against staging once more.' }] },
    })
    line({
      type: 'assistant',
      uuid: `t-${sessionId}-2`,
      message: { content: [{ type: 'text', text: 'Done in the terminal: both migrations applied, no drift left.' }] },
    })
    window.__accReceive?.({ type: 'replayFinished', sessionId, tail: true } as never)
  }, 400)
}

/**
 * A conversation chosen in the history screen.
 *
 * In the IDE the shell opens the tab when there is none under this id, replays the transcript's end into
 * it and declares the replay over. Here the harness plays that part - so the rule that decides WHICH tab
 * a past conversation lands in (see resume in App.tsx) can be tried out without an IDE: pick one on an
 * untouched tab and it opens right there, type a word into the field first and the next one opens in a
 * tab of its own.
 */
const answerResume = (message: WebviewMessage): void => {
  if (message.type !== 'resumeSession') return

  const name = message.title || 'a past conversation'
  const uuid = (line: number): string => `r-${message.conversationId}-${line}`

  const line = (event: unknown): void => {
    window.__accReceive?.({ type: 'agent', sessionId: message.sessionId, event, replay: true } as never)
  }

  setTimeout(() => {
    line({
      type: 'user',
      uuid: uuid(1),
      // With a pasted image in it, because a transcript keeps only the caption for one: the bytes stayed
      // in the panel that sent them. That is what the menu's "edit and send again" has to warn about before
      // it is pressed (see feed/reuse.ts), and a replay is the only place to see the warning.
      message: {
        role: 'user',
        content: [{ type: 'text', text: `Where did we leave off on ${name}? [Image #1]` }],
      },
    })
    line({
      type: 'assistant',
      uuid: uuid(2),
      message: { content: [{ type: 'text', text: 'On the last change of that day - it is all still here.' }] },
    })

    window.__accReceive?.({ type: 'replayFinished', sessionId: message.sessionId, cursor: uuid(1) } as never)
  }, 250)
}

/**
 * A fork just made: the IDE plays what it carries into its tab and puts the seam under it (see
 * ClaudeSessionHub.replayFork). The harness has no transcripts to read, so it plays a short stand-in for
 * the inherited end - enough to see the seam stand between it and the fork's own messages, its name open
 * the original (answered like a pick from the history, see answerResume) and the mark above ask for more.
 */
const answerFork = (message: WebviewMessage): void => {
  if (message.type !== 'newSession' || message.kind !== 'branch') return

  const source = `harness-original-${message.parentId ?? 'main'}`
  const uuid = (line: number): string => `f-${message.sessionId}-${line}`

  const line = (event: unknown): void => {
    window.__accReceive?.({ type: 'agent', sessionId: message.sessionId, event, replay: true } as never)
  }

  setTimeout(() => {
    line({
      type: 'user',
      uuid: uuid(1),
      message: { role: 'user', content: [{ type: 'text', text: 'Can the discount line move above the subtotal?' }] },
    })
    line({
      type: 'assistant',
      uuid: uuid(2),
      message: {
        content: [{ type: 'text', text: 'It can, but then the tax reads as part of the discount. I would leave it where it is.' }],
      },
    })
    line({ type: 'fork_seam', source, title: 'the original chat', cut: Boolean(message.before) })

    window.__accReceive?.({ type: 'replayFinished', sessionId: message.sessionId, cursor: uuid(1) } as never)
  }, 200)
}

/**
 * The search, answered by the harness (see SearchDesk on the IDE's side for the real thing).
 *
 * Two corpora. The showcase's past conversations are given a few messages each, so "all chats" and the
 * model's search have something to find and a hit can open one of them. And whatever the scenario on
 * screen typed into the field is remembered as it goes past, so a hit in "this chat" lands on a row that
 * is really there - a live message of one's own is found by its words (see rowOf in feed/search.ts).
 * The words are matched by plain inclusion: the harness shows the window, not the ranking.
 */
const LIVE_CONVERSATION = 'demo-session'

let typedIntoFeed: { text: string; at: number }[] = []

let aiSearches = 0

const cancelledSearches = new Set<string>()

const pastMessage = (
  conversationId: string,
  uuid: string,
  speaker: 'you' | 'claude',
  text: string,
  minutesAgo: number,
): Omit<SearchHit, 'snippet' | 'spans' | 'truncated' | 'title' | 'named'> => ({
  conversationId,
  uuid,
  speaker,
  text,
  at: Date.now() - minutesAgo * 60_000,
  // How long the conversation is, and the message: what the group heading and an unfolded hit say.
  messages: 20 + (uuid.length % 7) * 9,
  length: text.length,
})

const SEARCH_PAST = [
  pastMessage('5e0c81d4-3b7a-4f62-9c15-d20a7be64f13', 'p1-1', 'you', 'The Apple Pay button never shows in the checkout sheet on Safari 17 - merchant validation fails silently.', 14),
  pastMessage('5e0c81d4-3b7a-4f62-9c15-d20a7be64f13', 'p1-2', 'claude', 'The validation call goes through the proxy, and the proxy strips the Origin header; Apple rejects it without a word.', 13),
  pastMessage('b27f4a90-61de-4c38-8a04-7e51c9f3d268', 'p2-1', 'you', 'Refund webhooks are retried every 30 seconds and the queue explodes by lunchtime.', 3 * 60),
  pastMessage('b27f4a90-61de-4c38-8a04-7e51c9f3d268', 'p2-2', 'claude', 'Every retry re-enqueues the whole batch. A per-event backoff with a ceiling of an hour stops the storm.', 3 * 60 - 2),
  pastMessage('c81a25fe-907c-4d53-a6b2-f04e8d71396a', 'p4-1', 'you', 'Why does the Adyen sandbox reject our 3DS challenge every single time?', 2 * 24 * 60),
  pastMessage('c81a25fe-907c-4d53-a6b2-f04e8d71396a', 'p4-2', 'claude', 'The challenge window size is wrong: 05 means full page, and the sheet sends 02.', 2 * 24 * 60 - 3),
  pastMessage('e4701c3d-82b9-4e06-97fa-1d6c50b8a32e', 'p6-1', 'you', 'Postgres deadlock on concurrent refunds again, twice this morning.', 5 * 24 * 60),
  pastMessage('e4701c3d-82b9-4e06-97fa-1d6c50b8a32e', 'p6-2', 'claude', 'Two transactions lock the order row and the refund row in opposite order. Lock the order first in both.', 5 * 24 * 60 - 4),
  pastMessage('a16e3d48-5f90-4b27-8ec3-9b04d2f7615c', 'p9-1', 'you', 'Idempotency keys on the intent endpoint - what do we store with them, and for how long?', 11 * 24 * 60),
  pastMessage('a16e3d48-5f90-4b27-8ec3-9b04d2f7615c', 'p9-2', 'claude', 'The key, the request hash and the first response, for 24 hours. A second request with the same key and a different hash is a 409.', 11 * 24 * 60 - 5),
]

/** A query's words as typed, quotation marks dropped - the harness matches by inclusion. */
const searchWords = (query: string): string[] =>
  query
    .replace(/["«»“”„]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 0)

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The words the feed paints, as the IDE names them (see Painted in TextIndex.kt): every word of the
 * matched texts that a typed word begins, folded, painted as far as it was typed - so "dee" lights the
 * "Dee" of Deepgram in the feed the way the real index does.
 */
const paintedTerms = (texts: string[], words: string[], matchCase: boolean, wholeWords: boolean): PaintedTerm[] =>
  words.flatMap((word) => {
    const needle = matchCase ? word : word.toLowerCase()
    const found = new Set<string>()
    for (const text of texts) {
      for (const token of text.match(/[\p{L}\p{N}]+/gu) ?? []) {
        const probe = matchCase ? token : token.toLowerCase()
        if (wholeWords ? probe === needle : probe.startsWith(needle)) found.add(token.toLowerCase())
      }
    }
    return [...found].map((term) => ({
      term,
      paint: word.length,
      ...(matchCase ? { text: word } : {}),
      ...(wholeWords ? { whole: true } : {}),
    }))
  })

/** Whether a word stands in a text under the field's two switches - an inclusion, case-blind or word-bound. */
const wordStands = (text: string, word: string, matchCase: boolean, wholeWords: boolean): boolean =>
  new RegExp(wholeWords ? `\\b${escapeRegExp(word)}\\b` : escapeRegExp(word), matchCase ? '' : 'i').test(text)

/** The hit for a message that matched: a window of it around the first word, the words' places in it. */
const searchHit = (
  message: (typeof SEARCH_PAST)[number],
  words: string[],
  matchCase: boolean,
  title: string,
  named: boolean,
): SearchHit => {
  const fold = (text: string): string => (matchCase ? text : text.toLowerCase())
  const folded = fold(message.text)
  const first = Math.min(...words.map((word) => folded.indexOf(fold(word))).filter((at) => at >= 0), message.text.length)
  const start = message.text.length <= 220 ? 0 : Math.max(0, first - 60)
  const end = Math.min(message.text.length, start + 220)
  const lead = start > 0 ? '…' : ''
  const snippet = lead + message.text.slice(start, end) + (end < message.text.length ? '…' : '')

  const spans: [number, number][] = []
  const window_ = fold(snippet)
  for (const word of words) {
    const needle = fold(word)
    for (let at = window_.indexOf(needle); at >= 0; at = window_.indexOf(needle, at + 1)) spans.push([at, at + word.length])
  }
  spans.sort((a, b) => a[0] - b[0])

  return { ...message, title, named, snippet, spans: spans.filter((span, index) => index === 0 || span[0] >= spans[index - 1]![1]), truncated: false }
}

const answerSearch = (message: WebviewMessage): void => {
  if (message.type === 'prompt') {
    if (message.text.trim()) typedIntoFeed.push({ text: message.text, at: Date.now() })
    return
  }

  if (message.type === 'searchCancel') {
    cancelledSearches.add(message.id)
    return
  }

  if (message.type === 'search') {
    const words = searchWords(message.query)
    const matchCase = message.matchCase === true
    const wholeWords = message.wholeWords === true
    const live = typedIntoFeed.map((typed, index) =>
      pastMessage(LIVE_CONVERSATION, `live-${index}`, 'you', typed.text, (Date.now() - typed.at) / 60_000),
    )
    const matched = [...live, ...SEARCH_PAST].filter((one) => words.every((word) => wordStands(one.text, word, matchCase, wholeWords)))
    const hits = (message.scope === 'chat' ? matched.filter((one) => one.conversationId === LIVE_CONVERSATION) : matched)
      .map((one) => {
        const past = SHOWCASE_HISTORY.find((entry) => entry.id === one.conversationId)
        return searchHit(one, words, matchCase, past?.title ?? 'This conversation', past?.titleSource === 'llm')
      })
      .sort((a, b) => b.at - a.at)

    // Both counts whichever scope was asked for - the window's tabs carry one each (see SearchDesk).
    const counts = {
      chat: matched.filter((one) => one.conversationId === LIVE_CONVERSATION).length,
      project: matched.length,
      conversations: new Set(matched.map((one) => one.conversationId)).size,
    }

    setTimeout(() => {
      window.__accReceive?.({
        type: 'searchResults',
        id: message.id,
        hits,
        terms: paintedTerms(matched.map((one) => one.text), words, matchCase, wholeWords),
        counts,
        total: message.scope === 'chat' ? counts.chat : counts.project,
      } as never)
    }, 180)
    return
  }

  if (message.type === 'searchAi') {
    aiSearches += 1
    const failing = aiSearches % 3 === 0

    /*
     * What the model does on the way, one step at a time (see AiStep on the IDE's side): it greps for
     * words of its own, opens what looked promising, and only then answers. Played out over the seconds
     * the real run takes, so the progress panel can be looked at without an IDE.
     */
    const steps = [
      { kind: 'list' as const, subject: '' },
      { kind: 'grep' as const, subject: 'refund|retry|deadlock' },
      { kind: 'read' as const, subject: 'Refund webhooks retry storm' },
      { kind: 'grep' as const, subject: 'lock order' },
      { kind: 'read' as const, subject: 'Postgres deadlock on concurrent refunds' },
    ]
    steps.forEach((step, index) => {
      setTimeout(() => {
        if (cancelledSearches.has(message.id)) return
        window.__accReceive?.({ type: 'searchProgress', id: message.id, ...step } as never)
      }, 260 * (index + 1))
    })
    const reasons = [
      'This is where the retry storm was traced to the batch being re-enqueued whole.',
      'The deadlock on refunds - the two lock orders are named here.',
      'The 3DS challenge rejection and its cause, the window size code.',
    ]
    const picked = [SEARCH_PAST[3]!, SEARCH_PAST[7]!, SEARCH_PAST[5]!].map((one, index) => ({
      ...searchHit(one, [], false, SHOWCASE_HISTORY.find((entry) => entry.id === one.conversationId)?.title ?? '', true),
      reason: reasons[index],
    }))

    setTimeout(() => {
      if (cancelledSearches.delete(message.id)) return
      window.__accReceive?.(
        failing
          ? ({ type: 'searchResults', id: message.id, hits: [], terms: [], error: 'The model could not be reached - try again.' } as never)
          : ({ type: 'searchResults', id: message.id, hits: picked, terms: [] } as never),
      )
    }, 2200)
  }
}

/**
 * The queue of each conversation, held here as the IDE holds it (see SessionQueue.kt) - with the pieces a
 * message was typed in, because the pencil hands them back to the field whole.
 */
type HeldQueued = QueuedMessage & { tokens: unknown; quotes: string[]; bytes: { mediaType: string; data: string }[] }

const queues = new Map<string, HeldQueued[]>()

/** Queues waiting for the person's next message - the ones that came back with a reopened tab (see answerClosedTabs). */
const heldQueues = new Set<string>()

/**
 * A queued message's pieces as the IDE hands them to a row (see QueueRows.kt): without the bytes - the row
 * asks for a picture by the message when the pointer is on it (see answerPreview).
 */
const rowTokens = (tokens: unknown): unknown =>
  Array.isArray(tokens)
    ? tokens.map((token) => {
        if (typeof token !== 'object' || token === null || !('chip' in token)) return token
        const { data: _bytes, ...chip } = (token as { chip: Record<string, unknown> }).chip
        return { ...token, chip }
      })
    : undefined

const sayQueue = (sessionId: string): void => {
  const items = (queues.get(sessionId) ?? []).map(({ id, text, images, tokens, quotes }) => ({
    id,
    text,
    images,
    ...(Array.isArray(tokens) ? { tokens: rowTokens(tokens) } : {}),
    ...(quotes.length > 0 ? { quotes: quotes.map((quote) => quote.slice(0, 200)) } : {}),
  }))
  const held = heldQueues.has(sessionId) && items.length > 0
  window.__accReceive?.({ type: 'queue', sessionId, items, ...(held ? { held } : {}) })
}

/**
 * A picture behind a chip, answered the way the IDE answers it (see ImagePreviews.kt). There is no disk
 * here, and no transcript: a file and a message's line are drawn up on the spot - a card with the name on
 * it, enough to see the preview stand, place itself and wait. A queued picture the harness holds the bytes
 * of comes back as itself. A path with "missing" in it is a file swept off the disk: nothing comes back.
 *
 * A line out of the transcript answers slower than the rest, as a pass over a working day's file does in
 * the IDE - which is what puts the waiting frame on screen.
 */
const answerPreview = (message: WebviewMessage): void => {
  if (message.type !== 'previewImage') return

  const { place } = message
  const held =
    place.kind === 'queued'
      ? queues.get(place.sessionId)?.find((item) => item.id === place.id)?.bytes[place.image]
      : undefined
  const label = place.kind === 'file' ? place.path : place.kind === 'queued' ? `queued · picture ${place.image + 1}` : `said · picture ${place.image + 1}`
  const data = held
    ? `data:${held.mediaType};base64,${held.data}`
    : place.kind === 'file' && place.path.includes('missing')
      ? ''
      : mockPicture(label)

  // A line of the transcript stands for a screenshot of a large display: what comes is its smaller copy, with the
  // picture's own size beside it, as the IDE sends one past a megabyte and a half (see ImagePreviews.fitted).
  const size = place.kind === 'said' ? { width: 3840, height: 2400 } : {}
  setTimeout(
    () => window.__accReceive?.({ type: 'imagePreview', id: message.id, data, ...size }),
    place.kind === 'said' ? 700 : 60,
  )
}

/**
 * A click on a picture, answered the way ClaudeSessionHub.openPicture answers it: there is no editor here, so
 * an opened picture is said out loud, as openFile is. One that would not open - a file with "missing" or
 * "unopened" in its path (the second still previews, to see the caption change under a picture), a queued
 * message no longer in the queue - is answered `pictureUnopened`.
 */
const answerPicture = (message: WebviewMessage): void => {
  if (message.type !== 'openPicture') return

  const { place } = message
  const gone =
    place.kind === 'file'
      ? place.path.includes('missing') || place.path.includes('unopened')
      : place.kind === 'queued' && !queues.get(place.sessionId)?.some((item) => item.id === place.id)

  if (!gone) {
    console.info('openPicture', place.kind === 'file' ? place.path : place.kind)
    return
  }
  setTimeout(() => window.__accReceive?.({ type: 'pictureUnopened', id: message.id }), 60)
}

/** A made-up screenshot: a window with a sheet in it, and the name of what it stands for. */
const mockPicture = (label: string): string => {
  const name = label.replace(/[<>&"]/g, '')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b3a55"/><stop offset="1" stop-color="#5b3f6e"/></linearGradient></defs>
<rect width="960" height="600" fill="url(#g)"/>
<rect x="60" y="50" width="840" height="500" rx="18" fill="#f4f1ea"/>
<rect x="60" y="50" width="840" height="56" rx="18" fill="#e3ddd1"/>
<circle cx="96" cy="78" r="9" fill="#e06c5f"/><circle cx="124" cy="78" r="9" fill="#e0b15f"/><circle cx="152" cy="78" r="9" fill="#78b36a"/>
<rect x="110" y="150" width="380" height="26" rx="6" fill="#c9c1b2"/>
<rect x="110" y="196" width="520" height="18" rx="5" fill="#ddd6c8"/>
<rect x="110" y="228" width="460" height="18" rx="5" fill="#ddd6c8"/>
<rect x="110" y="300" width="740" height="150" rx="14" fill="#1f1f24"/>
<rect x="140" y="340" width="220" height="70" rx="12" fill="#fff"/>
<text x="480" y="520" text-anchor="middle" font-family="Menlo, monospace" font-size="24" fill="#6d6455">${name}</text>
</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/**
 * A sound over the open tab, answered the way ClaudePanel.playAlert answers it: it "plays" only when nobody
 * is looking, and then the panel is told so and the open tab lights up. Nobody looking, here, is this browser
 * tab hidden or in the background - switch to another one while a turn runs, and come back.
 */
const answerSound = (message: WebviewMessage): void => {
  if (message.type !== 'sound' || !message.onlyIfAway || !message.sessionId) return
  if (document.visibilityState === 'visible' && document.hasFocus()) return

  window.__accReceive?.({ type: 'calledAway', sessionId: message.sessionId, sound: message.sound })
}

/**
 * The panel's own keys, played the way the IDE plays them (see PanelKeys.kt): their keymap told once the
 * page is up, and the presses caught before the page sees them, then handed over as commands. The IDE's
 * default keymap of this machine's kind - a Mac's or everyone else's - is what stands in for a person's.
 */
// In the order the IDE draws them (see HotkeyBinding.caps): Ctrl, Option, Shift, then Cmd.
const PANEL_KEYS = ((): {
  keys: Partial<Record<PanelKeyName, VoiceHotkeyCap[][]>>
  press: (event: KeyboardEvent) => PanelKeyCommand | null
} => {
  const cap = (text: string, glyph: VoiceHotkeyCap['glyph'] = ''): VoiceHotkeyCap => ({ glyph, text, side: '' })
  const mac = /mac/i.test(navigator.userAgent)
  const alt = mac ? cap('', 'option') : cap('Alt')
  const enter = cap('Enter')

  if (mac) {
    const cmd = cap('', 'command')
    return {
      keys: {
        nextTab: [[cap('Shift'), cmd, cap(']')]],
        previousTab: [[cap('Shift'), cmd, cap('[')]],
        newTab: [[cmd, cap('T')]],
        closeTab: [[cmd, cap('W')]],
        reopenTab: [[cap('Shift'), cmd, cap('T')]],
        queue: [[alt, enter]],
        // Unbound on a Mac: Option with an arrow is the caret's there (see plugin.xml).
        previousPrompt: [],
        nextPrompt: [],
        firstPrompt: [],
        toBottom: [],
        openPanel: [],
      },
      press: (event) => {
        if (event.metaKey && event.shiftKey && event.code === 'BracketRight') return 'nextTab'
        if (event.metaKey && event.shiftKey && event.code === 'BracketLeft') return 'previousTab'
        if (event.metaKey && !event.shiftKey && event.code === 'KeyT') return 'newTab'
        if (event.metaKey && event.shiftKey && event.code === 'KeyT') return 'reopenTab'
        if (event.metaKey && !event.shiftKey && event.code === 'KeyW') return 'closeTab'
        if (event.altKey && event.key === 'Enter') return 'queue'
        return null
      },
    }
  }

  return {
    keys: {
      nextTab: [[alt, cap('', 'right')]],
      previousTab: [[alt, cap('', 'left')]],
      newTab: [[cap('Ctrl'), cap('T')]],
      closeTab: [[cap('Ctrl'), cap('F4')]],
      reopenTab: [[cap('Ctrl'), cap('Shift'), cap('T')]],
      queue: [[alt, enter]],
      previousPrompt: [[alt, cap('', 'up')]],
      nextPrompt: [[alt, cap('', 'down')]],
      firstPrompt: [],
      toBottom: [],
      openPanel: [],
    },
    press: (event) => {
      if (event.altKey && event.key === 'ArrowRight') return 'nextTab'
      if (event.altKey && event.key === 'ArrowLeft') return 'previousTab'
      if (event.ctrlKey && !event.shiftKey && event.code === 'KeyT') return 'newTab'
      if (event.ctrlKey && event.shiftKey && event.code === 'KeyT') return 'reopenTab'
      if (event.ctrlKey && event.key === 'F4') return 'closeTab'
      if (event.altKey && event.key === 'Enter') return 'queue'
      if (event.altKey && event.key === 'ArrowUp') return 'previousPrompt'
      if (event.altKey && event.key === 'ArrowDown') return 'nextPrompt'
      return null
    },
  }
})()

let panelKeysCaught = false

const answerPanelKeys = (message: WebviewMessage): void => {
  if (message.type !== 'ready') return

  // A beat later, for the reason the voice settings wait (see sendVoiceConfig).
  setTimeout(() => window.__accReceive?.({ type: 'panelKeys', keys: PANEL_KEYS.keys }), 60)

  if (panelKeysCaught) return
  panelKeysCaught = true
  // Capturing, and on the window: the IDE has the keyboard before anything in the page does.
  window.addEventListener(
    'keydown',
    (event) => {
      const command = PANEL_KEYS.press(event)
      if (!command) return
      event.preventDefault()
      event.stopImmediatePropagation()
      window.__accReceive?.({ type: 'panelKey', command })
    },
    true,
  )
}

/**
 * Closed tabs, played the way ClaudeSessionHub plays them (see ClosedTabs.kt): a tab closed by hand is kept,
 * the key or a row of "Recently closed" brings it back where it stood, with its field and its queue held.
 *
 * The IDE owns the strip and the harness does not, so the harness mirrors it from both ends - what a scenario
 * says (`sessions`) and what the page asks for (a tab opened, closed, named). Bringing a tab back is then the
 * IDE's answer as it is: the list with the tab in it, its field, a short stand-in for its transcript (the
 * harness has none to read, as in answerResume), and which tab to show.
 */
type MirroredTab = { id: string; title: string; titleSource: TitleSource; groupId: string; depth: number; parentId?: string; conversationId?: string }

type ClosedRecord =
  | { kind: 'chat'; tab: MirroredTab; at: number; draft?: unknown; queue: HeldQueued[]; talked: boolean; closedAt: number }
  | { kind: 'panel'; id: string; title: string; place: TabPlace; closedAt: number }

const MAIN_TAB: MirroredTab = { id: SESSION, title: 'main session', titleSource: 'default', groupId: SESSION, depth: 0 }
let strip: MirroredTab[] = [MAIN_TAB]
let closedTabs: ClosedRecord[] = []
const heldDrafts = new Map<string, unknown>()
/** Tabs with something in their feed - a scenario's, a message sent, a past conversation opened. */
const talked = new Set<string>([SESSION])

const keyOfClosed = (record: ClosedRecord): string =>
  record.kind === 'panel' ? `panel:${record.id}` : `chat:${record.tab.id}`

const sayClosedTabs = (): void => {
  window.__accReceive?.({
    type: 'closedTabs',
    tabs: closedTabs.map((record) =>
      record.kind === 'panel'
        ? { key: keyOfClosed(record), kind: 'panel', id: record.id, title: record.title, closedAt: record.closedAt }
        : {
            key: keyOfClosed(record),
            kind: record.tab.depth > 0 ? 'fork' : 'chat',
            title: record.tab.title,
            closedAt: record.closedAt,
            conversationId: record.tab.conversationId,
          },
    ),
  })
}

const keepClosed = (record: ClosedRecord): void => {
  closedTabs = [record, ...closedTabs.filter((other) => keyOfClosed(other) !== keyOfClosed(record))].slice(0, 20)
  sayClosedTabs()
}

const sayStrip = (): void => {
  window.__accReceive?.({
    type: 'sessions',
    sessions: strip.map((tab) => ({
      ...tab,
      kind: tab.depth > 0 ? 'branch' : 'main',
      status: 'idle',
      awaitsYou: false,
    })),
  })
}

/** What a scenario says the strip is, from then on the harness's mirror of it. */
const mirrorStrip = (sessions: SessionInfo[]): void => {
  strip = sessions.map(({ id, title, titleSource, groupId, depth, parentId }) => ({
    id,
    title,
    titleSource,
    groupId,
    depth,
    ...(parentId ? { parentId } : {}),
  }))
  sessions.forEach((session) => talked.add(session.id))
}

const bringBack = (record: ClosedRecord): void => {
  if (record.kind === 'panel') {
    window.__accReceive?.({ type: 'tabReopened', panel: record.id, place: record.place })
    return
  }

  const { tab } = record
  strip = [...strip.slice(0, record.at), tab, ...strip.slice(record.at)]
  sayStrip()

  if (record.draft) {
    heldDrafts.set(tab.id, record.draft)
    window.__accReceive?.({ type: 'drafts', drafts: { [tab.id]: record.draft as { tokens?: unknown } } })
  }
  if (record.queue.length > 0) {
    queues.set(tab.id, record.queue)
    heldQueues.add(tab.id)
    sayQueue(tab.id)
  }

  window.__accReceive?.({ type: 'tabReopened', sessionId: tab.id })

  if (!record.talked) return
  setTimeout(() => {
    const line = (event: unknown): void => {
      window.__accReceive?.({ type: 'agent', sessionId: tab.id, event, replay: true } as never)
    }
    line({
      type: 'user',
      uuid: `c-${tab.id}-1`,
      message: { role: 'user', content: [{ type: 'text', text: `Back to ${tab.title}.` }] },
    })
    line({
      type: 'assistant',
      uuid: `c-${tab.id}-2`,
      message: { content: [{ type: 'text', text: 'Right where the tab was closed - nothing was lost.' }] },
    })
    window.__accReceive?.({ type: 'replayFinished', sessionId: tab.id } as never)
  }, 200)
}

const answerClosedTabs = (message: WebviewMessage): void => {
  switch (message.type) {
    case 'ready':
      // A beat later, for the reason the voice settings wait (see sendVoiceConfig).
      setTimeout(() => {
        sayClosedTabs()
        // The drafts it holds, always, as the IDE does (see ClaudePanel.sendDrafts): the page reports its own
        // fields only once it has heard this, so without it no draft would reach a tab closed to come back.
        window.__accReceive?.({ type: 'drafts', drafts: Object.fromEntries(heldDrafts) as Record<string, { tokens?: unknown }> })
      }, 60)
      return

    case 'newSession': {
      const parent = message.parentId ? strip.find((tab) => tab.id === message.parentId) : undefined
      const tab: MirroredTab = parent
        ? { id: message.sessionId, title: message.title || 'fork', titleSource: 'default', groupId: parent.groupId, depth: parent.depth + 1, parentId: parent.id }
        : { id: message.sessionId, title: message.title || 'new session', titleSource: 'default', groupId: message.sessionId, depth: 0 }
      if (strip.some((one) => one.id === tab.id)) return

      const last = parent ? strip.map((one) => one.groupId).lastIndexOf(parent.groupId) : -1
      strip = last >= 0 ? [...strip.slice(0, last + 1), tab, ...strip.slice(last + 1)] : [...strip, tab]
      if (parent) talked.add(tab.id)
      return
    }

    case 'resumeSession':
      if (!strip.some((tab) => tab.id === message.sessionId)) {
        strip = [...strip, { id: message.sessionId, title: message.title ?? '', titleSource: message.titleSource ?? 'heuristic', groupId: message.sessionId, depth: 0, conversationId: message.conversationId }]
      } else if (message.title) {
        strip = strip.map((tab) => (tab.id === message.sessionId ? { ...tab, title: message.title!, titleSource: message.titleSource ?? 'heuristic', conversationId: message.conversationId } : tab))
      }
      talked.add(message.sessionId)
      return

    case 'prompt':
    case 'queuePrompt':
      talked.add(message.sessionId)
      heldQueues.delete(message.sessionId)
      return

    case 'renameSession':
    case 'nameSession':
      strip = strip.map((tab) =>
        tab.id === message.sessionId
          ? { ...tab, title: message.title, titleSource: message.type === 'nameSession' ? 'user' : tab.titleSource }
          : tab,
      )
      return

    case 'saveDraft':
      if (message.draft) heldDrafts.set(message.sessionId, message.draft)
      else heldDrafts.delete(message.sessionId)
      return

    case 'closeSession': {
      const at = strip.findIndex((tab) => tab.id === message.sessionId)
      const tab = strip[at]
      if (!tab) return

      strip = strip.filter((one) => one.id !== tab.id)
      const draft = heldDrafts.get(tab.id)
      const queue = queues.get(tab.id) ?? []
      heldDrafts.delete(tab.id)
      queues.delete(tab.id)
      // An empty "New chat" is not kept, as in the IDE: there is nothing of it to bring back.
      if (!talked.has(tab.id) && !draft && tab.titleSource !== 'user' && queue.length === 0) return
      keepClosed({ kind: 'chat', tab, at, draft, queue, talked: talked.has(tab.id), closedAt: Date.now() })
      return
    }

    case 'panelTabClosed':
      keepClosed({ kind: 'panel', id: message.id, title: message.title, place: message.place, closedAt: Date.now() })
      return

    case 'reopenTab': {
      const open = (record: ClosedRecord) => record.kind === 'panel' && message.open.includes(record.id)
      let record: ClosedRecord | undefined
      if (message.key) {
        record = closedTabs.find((one) => keyOfClosed(one) === message.key)
        closedTabs = closedTabs.filter((one) => one !== record)
        if (record && open(record)) record = undefined
      } else {
        while (closedTabs.length > 0 && !record) {
          const [next, ...rest] = closedTabs
          closedTabs = rest
          if (next && !open(next)) record = next
        }
      }
      sayClosedTabs()
      if (record) bringBack(record)
      return
    }
  }
}

/**
 * Queue, the cross, a drag and the pencil, answered the way ClaudeSessionHub answers them - so the queue
 * above the field can be worked by hand here. Nothing is ever fired out of it: the harness has no turn
 * that ends by itself, and a scenario that wants one plays it.
 */
const answerQueue = (message: WebviewMessage): void => {
  if (message.type === 'queuePrompt') {
    const list = queues.get(message.sessionId) ?? []
    if (list.some((item) => item.id === message.id)) return

    const entry: HeldQueued = {
      id: message.id,
      text: message.text,
      images: message.images?.length ?? 0,
      tokens: message.tokens,
      quotes: message.quotes ?? [],
      bytes: message.images ?? [],
    }
    const at = message.before ? list.findIndex((item) => item.id === message.before) : -1
    queues.set(message.sessionId, at >= 0 ? [...list.slice(0, at), entry, ...list.slice(at)] : [...list, entry])
    sayQueue(message.sessionId)
    return
  }

  // "Don't carry on" under a limit's wait: the IDE lets the wait go and says so (see ClaudeSessionHub.cancelCarryOn).
  if (message.type === 'cancelCarryOn') {
    window.__accReceive?.({ type: 'carryOnWait', sessionId: message.sessionId })
    return
  }

  if (message.type === 'unqueuePrompt') {
    queues.set(message.sessionId, (queues.get(message.sessionId) ?? []).filter((item) => item.id !== message.id))
    sayQueue(message.sessionId)
    return
  }

  if (message.type === 'reorderQueue') {
    const list = queues.get(message.sessionId) ?? []
    const named = message.ids.flatMap((id) => list.filter((item) => item.id === id))
    queues.set(message.sessionId, [...named, ...list.filter((item) => !message.ids.includes(item.id))])
    sayQueue(message.sessionId)
    return
  }

  if (message.type === 'takeQueued') {
    const list = queues.get(message.sessionId) ?? []
    const at = list.findIndex((item) => item.id === message.id)
    const taken = list[at]
    if (!taken) return

    const rest = list.filter((item) => item.id !== message.id)
    queues.set(message.sessionId, rest)
    sayQueue(message.sessionId)
    window.__accReceive?.({
      type: 'queuedTaken',
      sessionId: message.sessionId,
      id: taken.id,
      ...(rest[at] ? { before: rest[at]!.id } : {}),
      text: taken.text,
      tokens: taken.tokens,
      quotes: taken.quotes,
    })
  }
}

/**
 * The rewind dialog, answered the way ClaudeSessionHub answers it: the code part's preview a moment after
 * the dialog opens, and the rewind itself after a pause the CLI really takes - the cut going out to every
 * window first, then the outcome to the asker.
 *
 * What the preview says can be steered from the console, so every state of the dialog can be looked at:
 * `window.__accHarnessRewindCode = { state: 'off' }` (or 'none', 'notTracked', 'noCheckpoint',
 * `{ state: 'unavailable', detail: '…' }`), and `window.__accHarnessRewindRefuse = 'moved'` to have the next
 * rewind refused for that reason. Unset, there are files to put back and the rewind goes through.
 */
/**
 * Putting back a turn's files (see ChangeRevert in the IDE): the harness has no disk, so it answers the way the
 * IDE does when the file is where the turn left it - put back - except for a manifest, which it says was
 * changed since. That way both kinds of row can be looked at in the scenario "The files a turn changed".
 * Bringing changes back always works here.
 */
const answerRevert = (message: WebviewMessage): void => {
  if (message.type !== 'revertChanges') return
  const { sessionId, id, files } = message
  window.setTimeout(() => {
    window.__accReceive?.({
      type: 'changesReverted',
      sessionId,
      id,
      ...(message.restore ? { restore: true } : {}),
      files: files.map((file) => ({
        path: file.path,
        outcome: message.restore ? 'restored' : file.path.endsWith('AndroidManifest.xml') ? 'changed' : 'reverted',
      })),
    })
  }, 400)
}

const answerRewind = (message: WebviewMessage): void => {
  if (message.type === 'rewindPreview') {
    const code: RewindCode = window.__accHarnessRewindCode ?? {
      state: 'ready',
      files: [
        'apps/web/src/cart/discount.ts',
        'apps/web/src/cart/CartSummary.tsx',
        'apps/web/src/cart/discount.test.ts',
        // The agent's memory is written with the same edit tools, so it comes back too - said from "~".
        '~/.claude/projects/-Users-dev-work-shop/memory/discount_rules.md',
      ],
      count: 4,
      insertions: 48,
      deletions: 11,
    }
    const { sessionId, uuid } = message
    window.setTimeout(() => window.__accReceive?.({ type: 'rewindPreview', sessionId, uuid, code }), 350)
    return
  }

  if (message.type !== 'rewind') return

  const { sessionId, uuid, conversation, files } = message
  const refusal = window.__accHarnessRewindRefuse
  window.setTimeout(() => {
    if (refusal) {
      window.__accHarnessRewindRefuse = undefined
      window.__accReceive?.({ type: 'rewindOutcome', sessionId, uuid, ok: false, reason: refusal })
      return
    }
    if (conversation) window.__accReceive?.({ type: 'rewound', sessionId, uuid })
    window.__accReceive?.({
      type: 'rewindOutcome',
      sessionId,
      uuid,
      ok: true,
      conversation,
      prefill: '',
      files: files ? 'restored' : 'skipped',
    })
  }, 700)
}

const listenToPanel = () => {
  // A scenario replayed from the top reads its history from the top too. The counter is a module's own,
  // so without this the mark stayed dead after the pages ran out once, for the rest of the browser tab.
  earlierPages = 0
  lastSideRequest = undefined
  turnRuns = false
  typedIntoFeed = []
  queues.clear()
  heldQueues.clear()
  strip = [MAIN_TAB]
  closedTabs = []
  heldDrafts.clear()
  talked.clear()
  talked.add(SESSION)

  if (window.__accSend) return

  window.__accSend = (payload: string) => {
    const message = ((): WebviewMessage | null => {
      try {
        return JSON.parse(payload) as WebviewMessage
      } catch {
        return null
      }
    })()

    if (message?.type === 'bash') lastShellRequest = { id: message.id, command: message.command }

    // A side question is taken at once, as the CLI takes one - its "started" comes back before anything
    // else - and a cancel is answered the way the CLI answers it, so the card's Cancel works here too.
    if (message?.type === 'sideQuestion') {
      lastSideRequest = { sessionId: message.sessionId, id: message.id }
      const { sessionId, id } = message
      setTimeout(() => window.__accReceive?.({ type: 'sideProgress', sessionId, id, status: 'started' }), 0)
    }
    if (message?.type === 'sideQuestionCancel') {
      const { sessionId, id } = message
      setTimeout(() => window.__accReceive?.({ type: 'sideAnswer', sessionId, id, outcome: 'cancelled' }), 0)
    }

    // In the IDE an external address is opened by the shell in the system browser; here the browser is
    // the harness's own, so a link (the PR in the header, the thanks menu) genuinely opens instead of
    // quietly going nowhere.
    if (message?.type === 'openExternal') window.open(message.url, '_blank', 'noopener')

    /*
     * A path clicked in the feed. In the IDE it opens in the editor beside the panel; here there is no
     * editor at all, so the harness says out loud what it was asked for - that is enough to see that the
     * link fired, and which line it named.
     */
    if (message?.type === 'openFile') {
      const at = [message.line, message.column].filter(Boolean).join(':')
      const to = [message.endLine, message.endColumn].filter(Boolean).join(':')
      console.info('openFile', message.path, [at, to].filter(Boolean).join('-') || message.section || message.find || '')
    }

    // The picture of the statistics screen: in the IDE the shell writes it into the downloads folder,
    // here the browser has downloads of its own and does it itself - so the button can be tried out.
    if (message?.type === 'saveImage') download(message.name, message.data)

    /*
     * The system clipboard. On Linux the panel's own is private to the browser and reaches nothing, so
     * the shell keeps the real one on its behalf (see clipboard.ts); here the harness keeps one just
     * like it - a clipboard of its own, apart from the browser's.
     *
     * Apart is the whole point: that is the one thing an ordinary browser cannot show, and it is where
     * the report came from - a copy made inside the panel stays in the browser's private clipboard and
     * every later paste got it back instead of what had since been copied elsewhere.
     */
    if (message?.type === 'clipboardWrite') {
      window.__accHarnessClipboard = { text: message.text, html: message.html }
    }

    if (message?.type === 'clipboardRead') {
      const held = window.__accHarnessClipboard
      window.__accReceive?.({
        type: 'clipboard',
        id: message.id,
        text: held?.text ?? '',
        html: held?.html ?? '',
        image: '',
      })
    }

    // Something pasted into the panel: in the IDE the shell writes it out and answers with the path (see
    // PastedFiles.kt), so a copied message carries the file rather than "Image #3". Here there is no disk
    // to write to, so the harness invents a path - enough to see that a copy comes out with one.
    if (message?.type === 'savePastedFile') {
      const suffix = message.mediaType.split('/')[1] ?? 'png'
      const name = message.name || `${message.id}.${suffix}`
      window.__accReceive?.({
        type: 'pastedFile',
        id: message.id,
        path: `/Users/demo/Library/Caches/amazing-claude-code/pasted/${name}`,
      } as never)
    }

    // The history screen asks the shell for this project's past conversations. In the IDE they are read
    // off Claude Code's own folder; here they are the showcase's invented ones, so the screen can be
    // looked at - and photographed - without an IDE.
    if (message?.type === 'history') {
      setTimeout(() => window.__accReceive?.({ type: 'history', conversations: SHOWCASE_HISTORY }), 200)
    }

    if (message?.type === 'setModel') answerModel(message)

    // An answer to a question, echoed as the IDE echoes it: the panel draws nothing on the press (see
    // sendAnswers in App.tsx), so without this the line would never appear here.
    if (message?.type === 'askAnswer') {
      window.__accReceive?.({
        type: 'promptEcho',
        sessionId: message.sessionId,
        tokens: message.tokens,
        steering: turnRuns,
      })
    }

    // The shell is the only one who can say what effort a conversation works at (see
    // ClaudeSessionHub.changeEffort), so here the harness plays that part: without the answer the chip
    // would stand "chosen" forever and the applied state would never be seen. And what the next tab
    // starts at, which the same pick decides (see newTab above).
    if (message?.type === 'setEffort') {
      window.__accReceive?.({ type: 'effort', sessionId: message.sessionId, effort: message.effort })
      newTab.lastEffort = message.effort
      announceNewTabDefaults()
    }

    // Fast mode, answered as the IDE answers it: the ask comes back as said, and nothing about the next tab -
    // it writes no setting. Whether it serves the CLI says at the next turn (see the fast-mode scenario).
    if (message?.type === 'setFastMode') {
      window.__accReceive?.({ type: 'fastMode', sessionId: message.sessionId, on: message.on })
    }

    // `/status`, answered as the IDE answers it: the conversation's id - made up here, as there is no CLI
    // behind the harness to have given one. Every second answer is a tab on an added account, so the line with
    // the account's drawer in front of it and its note can be seen as well (see ResumeLine.kt).
    if (message?.type === 'sessionInfo') {
      const conversationId = 'b6f4c0de-71a2-4c3e-9d1f-5a7e2c8b9f10'
      const onAccount = (terminalDesk.statusAsked += 1) % 2 === 0
      window.__accReceive?.({
        type: 'sessionInfo',
        sessionId: message.sessionId,
        conversationId,
        ...(onAccount
          ? {
              command: `CLAUDE_SECURESTORAGE_CONFIG_DIR=/Users/you/.amazing-claude-code/accounts/k3v9 ANTHROPIC_API_KEY= ANTHROPIC_AUTH_TOKEN= CLAUDE_CODE_OAUTH_TOKEN= claude --resume ${conversationId}`,
              account: 'Work',
            }
          : {}),
      })
    }

    // Continue in terminal, answered as the IDE answers it (see TerminalDesk.kt): the tab is held at once, and
    // every third press is refused, so the refusal's card can be seen too.
    if (message?.type === 'toTerminal') answerToTerminal(message.sessionId)

    // Closing the terminal gives the conversation back, with what was done there played into the feed.
    if (message?.type === 'fromTerminal') answerFromTerminal(message.sessionId)

    // The three halves of the "New chats" screen, answered as the IDE answers them.
    if (message?.type === 'setDefaultModel') {
      newTab.pinnedModel = message.model
      announceNewTabDefaults()
    }

    if (message?.type === 'setDefaultEffort') {
      newTab.pinnedEffort = message.effort
      announceNewTabDefaults()
    }

    if (message?.type === 'setDefaultMode') {
      newTab.mode = message.mode
      announceNewTabDefaults()
    }

    // The hand-added models are kept by the IDE and told back to every window (see ClaudePanel), so the
    // harness plays that half too: without the answer the screen would still fill - the panel sets its
    // own state on the press - and the one thing that could go wrong, a list that never comes back,
    // would be invisible here. A model taken off the list stops being a pin and a last pick with it.
    if (message?.type === 'setCustomModels') {
      window.__accReceive?.({ type: 'customModels', models: message.models })
      const gone = customList.filter((name) => !message.models.includes(name))
      customList = message.models
      if (gone.includes(newTab.pinnedModel)) newTab.pinnedModel = ''
      if (gone.includes(newTab.lastModel)) newTab.lastModel = ''
      announceNewTabDefaults()
    }

    /*
     * The settings-sources screen, answered the way the IDE answers it (see ProjectCatalog): the choice
     * comes back, and with it what the repository sets and whether the CLI knows the flag.
     *
     * A repository that DOES override the account is what the harness shows, because that is the state
     * the screen was built for and the one nobody can reach by hand here - a panel with nothing to warn
     * about is the easy half. The flag is known: an out-of-date CLI has its own line, reachable by
     * flipping this to false.
     */
    if (message?.type === 'setSettingSources' || message?.type === 'askSettingSources') {
      const value = message.type === 'setSettingSources' ? message.value : settingSourcesChoice
      settingSourcesChoice = value
      window.__accReceive?.({
        type: 'settingSources',
        value,
        repository: ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL'],
        supported: true,
      })
    }

    /*
     * Claude Code's own settings: the list at once, a change a moment later - the real one is a run of
     * the CLI and takes a few seconds, which is exactly the wait the screen has to hold its rows through.
     * A value the CLI would refuse ("Learning" style, in this play) comes back unchanged with its sentence.
     */
    if (message?.type === 'askClaudeConfig') {
      window.__accReceive?.({ type: 'claudeConfig', settings: claudeConfigSettings })
    }

    if (message?.type === 'setClaudeConfig') {
      const { key, value } = message
      window.setTimeout(() => {
        const refused = key === 'outputStyle' && value === 'Learning'
        if (!refused) {
          claudeConfigSettings = claudeConfigSettings.map((setting) =>
            setting.key === key ? { ...setting, value } : setting,
          )
        }
        window.__accReceive?.({
          type: 'claudeConfig',
          settings: claudeConfigSettings,
          outcome: refused
            ? { key, ok: false, message: 'Couldn\'t save Output style: Learning is not available on this plan.' }
            : { key, ok: true, message: `Set ${key} to ${value}` },
        })
      }, 1500)
    }

    if (message) answerFeedback(message)
    if (message) answerUsageStats(message)
    if (message) answerFonts(message)
    if (message) answerHistoryPage(message)
    if (message) answerAgentTranscript(message)
    if (message) answerResume(message)
    if (message) answerFork(message)
    if (message) answerImprove(message)
    if (message) answerVoice(message)
    if (message) answerSearch(message)
    if (message) answerAccounts(message)
    if (message) answerLogin(message)
    if (message) answerScenarios(message)
    if (message) answerQueue(message)
    if (message) answerPreview(message)
    if (message) answerPicture(message)
    if (message) answerSound(message)
    if (message) answerRewind(message)
    if (message) answerRevert(message)
    if (message) answerPanelKeys(message)
    if (message) answerClosedTabs(message)
  }

  window.dispatchEvent(new Event('acc:ready'))
}

/**
 * A model pick, answered the way the IDE answers it - and then the stream the answer is judged by.
 *
 * Every third pick does not take: the CLI says yes and the next step comes back signed by the model being
 * left. Nothing else on this screen shows that state, and by hand it cannot be reached at all.
 *
 * The step matters as much as the signature: the panel judges a pick only once a request that could have
 * carried it has begun (see PanelState.ownSwapDue), and a tool coming back is exactly that. So the pair
 * goes out whichever way the pick ends - the difference is the name under the answer, and nothing else.
 */
const answerModel = (message: Extract<WebviewMessage, { type: 'setModel' }>): void => {
  modelPicks += 1
  const carried = signatureOf(message.model) || streamSignature
  // A pick of the model already at work cannot fail to arrive - it is already here - and the panel
  // rightly says nothing about it (see expectingOwnSwap in feed/build.ts). Stepping over such a pick keeps
  // the promise of this cycle honest: every third pick that asks for something ELSE does not take.
  const stuck = modelPicks % 3 === 0 && carried !== streamSignature
  const signature = stuck ? streamSignature : carried

  // Answered a beat later, never in the same tick. The panel marks the pick as "asked for" straight after
  // handing it outwards, so an answer given synchronously lands BEFORE that mark and the mark then stands
  // for ever - the chip keeps naming a pick that was answered long ago. The IDE is always a round trip
  // away, so this is the harness being wrong rather than a state anything real can reach.
  setTimeout(() => {
    window.__accReceive?.({
      type: 'model',
      sessionId: message.sessionId,
      model: message.model,
      applied: true,
    } as never)
    // Remembered as the IDE remembers an applied pick, and the next tab's answer told to the panel.
    newTab.lastModel = message.model
    announceNewTabDefaults()
  }, 120)

  if (!signature) return

  const id = `model-step-${modelPicks}`
  setTimeout(() => {
    window.__accReceive?.({
      type: 'agent',
      sessionId: SESSION,
      event: { type: 'assistant', message: { model: streamSignature, content: [{ type: 'tool_use', id, name: 'Read', input: { file_path: 'webview/src/catalog.ts' } }] } },
    } as never)
  }, 400)

  setTimeout(() => {
    window.__accReceive?.({
      type: 'agent',
      sessionId: SESSION,
      event: { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'const MODEL_FAMILIES = [' }] } },
    } as never)
    window.__accReceive?.({
      type: 'agent',
      sessionId: SESSION,
      event: { type: 'assistant', message: { model: signature, content: [{ type: 'text', text: 'Read it.' }] } },
    } as never)
    streamSignature = signature
  }, 1100)
}

/** Waits for the panel to hand a command to the bridge - and returns it together with its number. */
const waitForShellRequest = async (realPacing: boolean): Promise<{ id: string; command: string } | undefined> => {
  for (let i = 0; i < 50; i += 1) {
    if (lastShellRequest) return lastShellRequest
    await sleep(realPacing ? 10 : 0)
  }

  console.warn('[harness] panel never sent the shell command; the card will stay pending')
  return undefined
}

/**
 * After <App/>'s key changes, React unmounts the old instance and mounts a new one - its own subscribe()
 * rewrites window.__accReceive afresh, but not instantly. We wait until a genuinely NEW function appears
 * there rather than the one that was there before the remount (otherwise on a repeated click the events
 * would fly for the first half second to the old, already unmounted instance).
 */
const waitForFreshBridge = async (previous: Window['__accReceive']): Promise<void> => {
  for (let i = 0; i < 50; i += 1) {
    if (window.__accReceive && window.__accReceive !== previous) return
    await sleep(10)
  }

  console.warn('[harness] bridge never refreshed after remount; scenario events may be lost')
}

export interface PlayerProgress {
  checkpointIndex: number
  total: number
}

export class ScenarioPlayer {
  private runId = 0

  /** Shot mode: every event rendered as it arrives, on a clock that moves (see SHOT_STEP_MS). */
  private photographed = false

  photograph(): void {
    this.photographed = true
    Date.now = () => realNow() + clockShift
  }

  /** In shot mode a step reaches the panel and is rendered at once, so it is reduced at its own moment. */
  private deliver(apply: () => void): void {
    if (this.photographed) flushSync(apply)
    else apply()
  }

  cancel(): void {
    this.runId += 1
  }

  /** Live auto playback with genuine pauses and a typing effect. */
  async playAuto(scenario: Scenario, onProgress?: (progress: PlayerProgress) => void): Promise<void> {
    const myRun = (this.runId += 1)
    const previousBridge = window.__accReceive
    listenToPanel()
    await waitForFreshBridge(previousBridge)

    for (const step of bootstrap) {
      if (this.runId !== myRun) return
      await this.dispatch(step, true)
    }

    const total = scenario.checkpoints.length

    for (let index = 0; index < total; index += 1) {
      if (this.runId !== myRun) return

      onProgress?.({ checkpointIndex: index, total })

      for (const step of scenario.checkpoints[index]!.steps) {
        if (this.runId !== myRun) return
        await this.dispatch(step, true)
      }
    }
  }

  /**
   * Step mode: it instantly plays out every checkpoint from the first through targetIndex inclusive - the
   * pauses and the pieces of typing text are skipped. It works the same forwards and backwards: events
   * already applied cannot be "undone", so <App/> is always rebuilt afresh by the caller beforehand.
   */
  async jumpTo(scenario: Scenario, targetIndex: number): Promise<void> {
    const myRun = (this.runId += 1)
    // The panel is rebuilt before every jump, so its clock may start over with it instead of drifting
    // further ahead with each one.
    clockShift = 0
    const previousBridge = window.__accReceive
    listenToPanel()
    await waitForFreshBridge(previousBridge)

    for (const step of bootstrap) {
      if (this.runId !== myRun) return
      await this.dispatch(step, false)
    }

    let played = 0
    for (let index = 0; index <= targetIndex; index += 1) {
      if (this.runId !== myRun) return

      for (const step of scenario.checkpoints[index]!.steps) {
        if (this.runId !== myRun) return
        await this.dispatch(step, false)

        // Every event is drawn before the next one is handed over (see deliver), and fifty of those with
        // nothing in between is what React takes for an endless loop - and it stops the panel there.
        played += 1
        if (played % BREATH_STEPS === 0) await sleep(0)
      }
    }
  }

  private async dispatch(step: ScenarioStep, realPacing: boolean): Promise<void> {
    if (this.photographed && !realPacing) advanceClock(step)

    if (step.kind === 'wait') {
      if (realPacing) await sleep(step.ms)
      return
    }

    // The pieces of typing text are an effect for auto playback only: the final text block restores the
    // feed's state in full without them.
    if (!realPacing && step.kind === 'agent' && step.event.type === 'stream_event') return

    if (step.kind === 'user') {
      this.deliver(() => window.__accHarnessSend?.(step.text))
      return
    }

    if (step.kind === 'resolvePlan') {
      window.__accHarnessResolvePlan?.(step.itemId, step.decision)
      return
    }

    if (step.kind === 'openStatistics') {
      window.__accHarnessOpenStatistics?.(step.view ?? 'overview')
      return
    }

    if (step.kind === 'openSearch') {
      window.__accHarnessOpenSearch?.()
      return
    }

    if (step.kind === 'bash') {
      await this.runShell(step, realPacing)
      return
    }

    if (step.kind === 'sideRetry' || step.kind === 'sideAnswer') {
      // The "started" the bridge sends back for the question goes out on the next tick; step mode runs these
      // steps without a pause, and a retry delivered before it would be wiped by it - the CLI's own order is
      // "started" first.
      await sleep(0)
      const request = lastSideRequest
      if (!request) {
        console.warn('[harness] no side question to answer; was a /btw typed before this step?')
        return
      }

      window.__accReceive?.(
        step.kind === 'sideRetry'
          ? {
              type: 'sideProgress',
              sessionId: request.sessionId,
              id: request.id,
              status: 'api_retry',
              attempt: step.attempt,
              maxRetries: step.maxRetries,
              delayMs: step.delayMs,
              errorStatus: step.errorStatus,
            }
          : {
              type: 'sideAnswer',
              sessionId: request.sessionId,
              id: request.id,
              outcome: step.outcome,
              text: step.text,
              notice: step.notice,
              reason: step.reason,
              message: step.message,
            },
      )
      return
    }

    const message: ShellMessage =
      step.kind === 'shell' ? step.message : { type: 'agent', sessionId: SESSION, event: step.event }

    // What the stream is signing with right now: a pick is answered against it, and the harness cannot
    // ask the panel (see answerModel).
    if (step.kind === 'agent') {
      const event = step.event as { type?: string; model?: string; message?: { model?: string } }
      streamSignature = event.message?.model ?? (event.type === 'system' ? event.model : undefined) ?? streamSignature
      turnRuns = event.type !== 'result'
    }
    if (message.type === 'replayFinished') turnRuns = false

    // A strip a scenario puts up is the strip the harness mirrors from then on (see answerClosedTabs).
    if (message.type === 'sessions') mirrorStrip(message.sessions)

    // And the accounts a scenario puts up are the ones the harness holds from then on: the screen asks for
    // the list when it opens, and an answer out of the harness's own book would undo the scenario.
    if (message.type === 'accounts') {
      harnessAccounts = message.accounts
      harnessCurrent = message.current
    }

    // A queue a scenario puts up is the queue the harness holds from then on (see answerQueue).
    if (message.type === 'queue') {
      queues.set(
        message.sessionId,
        message.items.map((item) => ({
          ...item,
          tokens: item.tokens ?? [{ kind: 'text', value: item.text }],
          quotes: item.quotes ?? [],
          bytes: [],
        })),
      )
    }

    this.deliver(() => window.__accReceive?.(message))
  }

  /**
   * Sends a command exactly as a person would - by typing it into the field through a "!" - and answers it
   * with the prepared output.
   */
  private async runShell(
    step: Extract<ScenarioStep, { kind: 'bash' }>,
    realPacing: boolean,
  ): Promise<void> {
    lastShellRequest = undefined
    window.__accHarnessSend?.(`!${step.command}`)

    // The send goes through the bridge, and that is asynchronous: we wait for the panel genuinely to hand
    // the command outwards, and only then learn its number.
    const request = await waitForShellRequest(realPacing)
    if (!request) return

    // A command does not run instantly - it is during this pause that the "running" card the scenario holds
    // it for is visible in the feed.
    if (realPacing) await sleep(step.runMs ?? 900)

    window.__accReceive?.({
      type: 'bashResult',
      sessionId: SESSION,
      id: request.id,
      exitCode: step.exitCode ?? 0,
      stdout: step.stdout,
      stderr: step.stderr ?? '',
    })
  }
}
