import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ComponentProps,
  type Dispatch,
  type SetStateAction,
} from 'react'
import { createPortal } from 'react-dom'
import { send, subscribe } from './bridge'
import { copyToClipboard, installClipboardBridge, pasteFromKeys, resolveClipboard } from './clipboard'
import { cssFamily } from './fontFamilies'
import { resolvePastedFile } from './pasted'
import { openPicture, resolveImagePreview, resolvePictureUnopened } from './imagePreviewLoad'
import {
  ADD_MODEL,
  LAST_USED,
  effortOptions,
  expandModel,
  modeMenuOptions,
  modelMenu,
  type ModeAvailability,
  newTabEffortOptions,
  newTabModelOptions,
  nextMode,
  resolvePanelModel,
  modelInForce,
  normalizeMode,
  withRefusedMode,
} from './catalog'
import { AgentStreamView } from './components/AgentStreamView'
import { WorkflowAgentView } from './components/items/WorkflowAgentView'
import { AskPanel } from './components/AskPanel'
import { Composer } from './components/Composer'
import {
  composerLayoutOptions,
  isSideComposerLayout,
  layoutForRoom,
  normalizeComposerLayout,
  type ComposerLayout,
} from './composerLayout'
import { CALM_VIVID_FULL, calmColorsSummary, calmVividOf } from './calmColors'
import { pasteCollapseSummary } from './pasteCollapse'
import { Confirm } from './components/Confirm'
import type { RevertChanges } from './components/items/ChangesRow'
import { RewindDialog } from './components/RewindDialog'
import { Feed, type FeedNavigation } from './components/Feed'
import type { FeedMemory, FeedPlace } from './feed/place'
import { Feedback, FeedbackLog } from './components/Feedback'
import { Header, type PanelTab, type Session, type SessionState } from './components/Header'
import { History } from './components/History'
import { Garland, Snowfall } from './components/Holiday'
import { LoginGate, type AuthState } from './components/LoginGate'
import { Mcp } from './components/Mcp'
import { Menu, type MenuOption } from './components/Menu'
import { ImprovePrompt } from './components/ImprovePrompt'
import { VoiceDevices, VoiceInput, VoiceLanguages, type VoiceSettings } from './components/VoiceInput'
import {
  NewChatScreen,
  SettingsScreen,
  SideMenu,
  parentOf,
  type MenuScreen,
  type MenuSummary,
} from './components/SideMenu'
import { KeysScreen } from './components/KeysScreen'
import { Language } from './components/Language'
import { LocaleProvider, activeLocale, nativeName, useDict } from './i18n'
import type { Dict } from './i18n/en'
import { StatisticsTab, type StatisticsView } from './components/stats/StatisticsTab'
import { dressAll, summarize } from './stats/achievements'
import { ChoiceList, LayoutChoice } from './components/Choices'
import { Appearance, appearanceSummary, FontFamilies } from './components/Appearance'
import { CalmColors } from './components/CalmColors'
import { RestoreTabs } from './components/RestoreTabs'
import { ShareEditor } from './components/ShareEditor'
import { Spellcheck } from './components/Spellcheck'
import { UsageConsentCard, UsageReportScreen, UsageScreen } from './components/UsageStats'
import { Indicators } from './components/Indicators'
import {
  indicatorsSummary,
  normalizeHidden,
  sameHidden,
  shownIndicators,
  toggleIndicator,
  type HiddenIndicators,
  type IndicatorId,
  type ShownIndicators,
} from './indicators'
import { CustomModels } from './components/CustomModels'
import { PasteCollapse } from './components/PasteCollapse'
import { SettingSources } from './components/SettingSources'
import { ClaudeConfig, EMPTY_CLAUDE_CONFIG, type ClaudeConfigState } from './components/ClaudeConfig'
import { PermissionPanel } from './components/PermissionPanel'
import { Plugins } from './components/Plugins'
import { Queue } from './components/Queue'
import { editorChoice, editorGoes, editorKey, type EditorOnce } from './feed/editorContext'
import { Quotes, type Quote } from './components/Quotes'
import { SelectionMenu } from './components/SelectionMenu'
import { Tooltips } from './components/Tooltips'
import { ImagePreview } from './components/ImagePreview'
import { Remote, RemoteAbout, remoteState, type RemoteStatus } from './components/Remote'
import { Accounts, accountState, currentAccountName, type AccountsState } from './components/Accounts'
import { Sounds } from './components/Sounds'
import { metersShown, StatusBar, UsageMeters, type Anchor, type SelectorKind } from './components/StatusBar'
import { countsAsThanks, SHARE, shareText, thanksMenu, thanksUrl } from './components/Thanks'
import { EDITOR_ALWAYS, EDITOR_ONCE, editorMenu } from './components/EditorChip'
import { SideQuestionCard } from './components/SideQuestion'
import { ASIDE_COMMAND, NO_THREAD, sideHistory, sideThread, type SideAction, type SideThread } from './feed/side'
import { markPanelReady } from './components/Splash'
import { Welcome } from './components/Welcome'
import { useCalmColors } from './hooks/useCalmColors'
import { useHoliday } from './hooks/useHoliday'
import { useHoverTarget } from './hooks/useHoverTarget'
import { useLowPanel } from './hooks/useLowPanel'
import { StreamSwitcher } from './components/StreamSwitcher'
import { TaskListPanel } from './components/TaskListPanel'
import { TerminalCard } from './components/TerminalCard'
import { ModDock } from './components/ModDock'
import composer from './components/composer.module.css'
import s from './components/shell.module.css'
import { askReply, EMPTY_ASK_DRAFT, type AskDraft } from './feed/askDraft'
import { bashCommand, shellText, type ShellRun } from './feed/bash'
import {
  contextOf,
  initialPanelState,
  promptsBefore,
  reducePanel,
  replayBoundary,
  unloadedBefore,
  type PanelAction,
  type PanelState,
} from './feed/build'
import { initialPanels, reducePanels, type Panels, type PanelsAction, type TimedAction } from './feed/panels'
import { deferFollowUpForCompact } from './feed/compact'
import { editDeclines } from './feed/suggestion'
import { FAST_MARK, FAST_MODE, fastAsked, fastModeShown, fastModeSub, modelHasFastMode, type FastModeShown } from './feed/fastMode'
import { waitsForTheTurn } from './feed/delivery'
import { PASTE_COLLAPSE_DEFAULT, PASTE_COLLAPSE_NEVER, pasteCollapseLines, referenceChip } from './feed/reference'
import { normalizeSendKey, sendKeyOptions, sendKeySummary, type SendKey } from './sendKey'
import { DESIGN_SIZE, TEXT_SIZE_FOLLOW, normalizeTextSize, type TextSize } from './textSize'
import { applyTheme, normalizeThemeChoice, resolveTheme, type ThemeChoice } from './theme'
import {
  normalizeSettingSources,
  settingSourcesSummary,
  type SettingSources as SettingSourcesValue,
} from './settingSources'
import { reusableMessage } from './feed/reuse'
import { forkPointAfter, forkTakesCode, lastSeenUuid, newMessageUuid, type RewindChoice } from './feed/rewind'
import { draftKey, restoredDraft, savableDraft, type SavedDraft } from './feed/draftMemory'
import { isPinnable, restoredPins, savedPins } from './feed/pins'
import { isUntouchedTab, tabHolding, tabTakesConversation } from './feed/resume'
import { chatHits, rowOf, searchTabBeside } from './feed/search'
import { openedAgentOf } from './feed/workflow'
import { deriveSessionTitle, resumedTitle, searchHitTitleSource } from './feed/title'
import {
  appendChip,
  appendText,
  buildCommands,
  captureWrittenCommand,
  localCommand,
  plainText,
  sameHints,
  withAdded,
  type CommandEntry,
  type LocalCommand,
} from './feed/slash'
import {
  agentLabel,
  agentsWaiting,
  askerOf,
  awaitsYou,
  buildAgentTabs,
  mainStatusOf,
  pendingAsk,
  pendingPermission,
  pendingPlan,
  streamStatus,
} from './feed/streamStatus'
import {
  improveLanded,
  improveNote,
  improveResult,
  improveShown,
  improveStarted,
  improveTakenBack,
  type ImproveNote,
  type ImproveRequest,
  type ImproveSource,
} from './feed/improve'
import { voiceAppend, voiceGhost, voiceMessage } from './feed/voice'
import { composePrompt, countSessionImages, imageAttachments, tokensText, trimTrailingSpace } from './feed/tokens'
import type { DraftEdit, FeedItem, FileChange, TaskItem, TodoItem, UserItem, UserToken } from './feed/types'
import { emptyUsageBook, mergeUsageBook, usageOf, type UsageBook } from './feed/usage'
import type {
  AvailablePluginInfo,
  ClosedTab,
  HistoryDeleteOutcome,
  HistoryEntry,
  InstalledPluginInfo,
  PaintedTerm,
  SearchHit,
  SearchProgressStep,
  SearchScope,
  McpServerInfo,
  ModelInfo,
  PluginMarketplaceInfo,
  Scenario,
  ScenarioRun,
  ScenarioQueueState,
  ScenarioRunSummary,
  ScenarioSchedule,
  SoundId,
  VoiceBalance,
  VoiceHotkeySlot,
  StatisticsData,
  EditorRef,
  RewindCode,
  RewindRefusal,
  ShellMessage,
  UsageStatsConsent,
  PanelKeyCommand,
} from './protocol'
import { keyText, reachesPastMenu, type PanelKeys } from './panelKeys'
import {
  NO_SOUND_PREFS,
  SOUND_IDS,
  answersCall,
  callAnswered,
  callsStanding,
  isMuted,
  rememberPanel,
  setVolume,
  soundForPanel,
  toggleSound,
  toneOf,
  volumeOf,
  type SoundMemory,
  type SoundPrefs,
  type TabCall,
} from './sounds'
import {
  AgentTranscriptContext,
  type AgentTranscript,
  type AgentTranscripts,
} from './hooks/useAgentTranscript'
import { OpenAgentContext, type OpenedAgent } from './hooks/useOpenAgent'
import { planDecisionOf, useCardState, type CardState } from './hooks/useCardState'
import { useEarlierPages } from './hooks/useEarlierPages'
import { Search, type SearchTab } from './components/Search'
import { SearchCapsule, type CapsuleNote } from './components/SearchCapsule'
import {
  KnownFilesContext,
  MissingFilesContext,
  OpenFileContext,
  OpenPictureContext,
  type OpenFileRequest,
} from './hooks/useOpenFile'
import { SaidImagesContext } from './hooks/useSaidImages'
import { knownFiles } from './feed/paths'
import {
  groupOrder,
  moveTab,
  moveWithinGroup,
  placeAtEnd,
  placeFromWire,
  placeIn,
  runOfTab,
  runTabId,
  SCENARIOS_GROUP,
  STATISTICS_GROUP,
  isPanelTab,
  stripTabs,
  tabAfterClosing,
  tabAfterElsewhere,
  tabBeside,
  type PanelTabPlace,
  type TabPlace,
} from './tabs'
import {
  ScenariosTab,
  AT_FIRST as SCENARIOS_AT_FIRST,
  SHOWN_AT_FIRST,
  type ScenariosShown,
  type ScenariosView,
} from './components/scenarios/ScenariosTab'
import { liveDot, pressedAgain, runDot, runMarks, type Presses } from './scenarios/runs'
import { toldTokens } from './scenarios/timeline'
import { ScenarioRunTab } from './components/scenarios/ScenarioRunTab'
import { forgetRunPlace } from './components/scenarios/useRunPlace'
import { useSelection } from './hooks/useSelection'

const MAIN_SESSION = 'main'

/**
 * The stripes over the tabs that hold no conversation.
 *
 * Out of the same cool arc the conversation groups draw from, but fixed rather than hashed: the
 * statistics is always the statistics, and a scenario tab is always a scenario tab. The runs share one
 * colour with the hub they were started from - they are one subject, and a rainbow of runs in the strip
 * would say a difference that is not there.
 */
const STATISTICS_COLOR = 'hsl(220, 62%, 70%)'
const SCENARIO_COLOR = 'hsl(268, 52%, 72%)'

/**
 * The runs the strip currently has a tab for, each as it is known right now.
 *
 * What the labels on those tabs are worked out over (see runMarks), and what their dots are drawn from.
 * Not every run of the project: a scenario run every morning for a month has thirty of them, and the tab
 * open on tonight's would carry a ticket beside its name for no reason anybody could see.
 *
 * The live list comes first and the disk's list stands behind it, one entry per run. Live is the only
 * source of truth about what is going (see ScenarioDesk.sendLive) - the disk's copy is written every
 * couple of seconds and only sent when something else happens, so a run started at nine stands there at
 * "starting" until it ends. Behind it because it is the half that still knows a run that has finished,
 * or one opened out of the history, which live has let go of.
 */
const watchedRuns = (
  tabs: PanelTabPlace[],
  live: ScenarioRunSummary[],
  past: ScenarioRunSummary[],
): ScenarioRunSummary[] => {
  const open = new Set(tabs.map((tab) => runOfTab(tab.id)).filter(Boolean))
  const found = new Map<string, ScenarioRunSummary>()

  for (const run of [...live, ...past]) {
    if (open.has(run.id) && !found.has(run.id)) found.set(run.id, run)
  }

  return [...found.values()]
}

/**
 * What the dot on the scenarios hub says under the pointer.
 *
 * The run's own words, because the hub's dot is about the runs and nothing else: it is one of them
 * calling for an answer, or one of them working. A shelf where nothing is going says nothing at all -
 * an empty hint is no hint, and the row already has the word "Scenarios" beside it.
 */
const hubHint = (t: Dict, state: SessionState): string => {
  if (state === 'attention') return t.scenarios.runStates.blocked

  return state === 'running' ? t.scenarios.runStates.running : ''
}

/**
 * Where a Deepgram key comes from. The console rather than the marketing page: somebody sent here is
 * here to sign up and copy a key, and the front page is two clicks further from that than this is.
 */
const DEEPGRAM_URL = 'https://console.deepgram.com/signup'

/** A tab's placeholder title - before the first message and right after /clear. */
const defaultTitle = (sessionId: string): string => (sessionId === MAIN_SESSION ? 'main session' : 'new session')

/**
 * The IDE's fonts go straight into the document's root rather than into React state: dozens of rules
 * across every module's styles read them, and driving that through props would mean dragging a font size
 * through half the tree for something the cascade settles anyway. The defaults stay in tokens.css - the
 * panel lives by them in a browser and in the harness, where no IDE stands nearby.
 */
const applyTypography = (monoFamily: string, uiFamily: string, lineHeight: number): void => {
  const root = document.documentElement.style

  if (monoFamily) root.setProperty('--acc-mono', `${cssFamily(monoFamily)}, ui-monospace, monospace`)
  if (uiFamily) root.setProperty('--acc-font', `${cssFamily(uiFamily)}, system-ui, sans-serif`)
  if (lineHeight > 0) root.setProperty('--acc-leading', String(lineHeight))
}

/** How long a Stop's confirmation is waited for before offering to kill the process by force. */
const STOP_GRACE_MS = 8000

/**
 * After how long a loaded list of MCP servers or plugins is due for a refresh.
 *
 * Opened a tab, closed it, opened it again - asking anew serves nothing: this list changes rarely (and
 * edits from the tab itself update it on their own), while the request costs dearly - `claude mcp list`
 * honestly brings up every server, the plugin catalogue walks the marketplaces, and that takes seconds.
 * Coming back to the tab later, though, one sees the genuine state of affairs even if the config was
 * edited from a terminal.
 */
const LIST_STALE_MS = 60_000

/** How often the figures are asked for again while the statistics tab is being looked at. */
const STATISTICS_REFRESH_MS = 30_000

/** The same while the transcripts are being read for the tokens (see StatisticsData.tokensReading). */
const STATISTICS_READING_MS = 2_000

/**
 * How often the accounts screen asks for the list again while it is open.
 *
 * Twenty seconds because that is about how long an answer takes to travel: a process per account, and
 * the IDE's own pace under it holds each account to one question in fifteen (see UsageProbes). Asking
 * faster would only queue requests behind that pace.
 */
const ACCOUNTS_REFRESH_MS = 20_000

/** How often at most a hand on the keyboard is reported - the ledger counts by the minute anyway. */
const ACTIVITY_REPORT_MS = 30_000

/** "27/50" - the achievements earned, for the menu's row. */
const achievementsCount = (data: StatisticsData): string => {
  const summary = summarize(dressAll(data.achievements))
  return `${summary.earned}/${summary.total}`
}

/**
 * What a message went out with, for the statistics: the files and folders attached, and the selections
 * carried in - a quote of the agent's words or a reference from the editor. Only the page knows what a
 * chip is; the IDE counts the rest (see the stat message in protocol.ts).
 *
 * Images are the IDE's to count, not this page's, and that is the whole rule of the split: a picture
 * travels with the message as bytes, so the IDE sees it and counts it there. Counted here as well, one
 * screenshot went into the book as two - the achievement for attachments came at half its price and the
 * figure on the tab was simply wrong. A file or a folder reaches the agent as text in the message and
 * the IDE cannot tell it from any other word, which is why those two stay here - and so does a picture with
 * no bytes (picked in the dialog, or come back from the history as `@design/sheet.png`): it travels as its
 * path, the way a file does.
 */
const reportChips = (tokens: UserToken[], quotesBeside: number): void => {
  let attachments = 0
  let quotes = quotesBeside
  for (const token of tokens) {
    if (token.kind !== 'chip') continue
    if (token.chip.kind === 'file' || token.chip.kind === 'dir' || (token.chip.kind === 'img' && !token.chip.data)) attachments++
    if (token.chip.kind === 'quote' || token.chip.kind === 'ref') quotes++
  }
  if (attachments > 0 || quotes > 0) send({ type: 'stat', kind: 'prompt', attachments, quotes })
}

/**
 * How long to wait for the fiddling with a slider to end before writing the choice down. Two of them go
 * through it now - the volume of a sound and the colour of the gauges - and both fire on every per cent.
 */
const SLIDER_SAVE_DELAY_MS = 250

/** Keys that do nothing on their own - pressed alone, they do not answer a tab's call (see `activeCalling`). */
const MODIFIER_KEYS = new Set(['Meta', 'Control', 'Alt', 'Shift', 'CapsLock'])

/**
 * How long the text size waits for the presses to stop before it is sent - and the page zooms.
 *
 * Longer than a slider's quarter second, and for a reason a slider does not have: the size is applied by
 * zooming the whole page, the settings screen included, so every applied step moves the button under the
 * pointer. Zoomed on each press, the third quick press of "larger" would land beside the button. The
 * figure on the screen answers at once; the panel follows once the hand is still.
 */
const TEXT_SIZE_SAVE_DELAY_MS = 600

/**
 * How long a draft waits for the typing to pause before it goes to the IDE (see draftMemory.ts). Long
 * enough that a sentence is one save rather than forty, short enough that a crash takes a word or two at
 * most. An emptied field is said at once - a message sent and then restored after a restart would be the
 * one thing worse than a lost draft.
 */
const DRAFT_SAVE_DELAY_MS = 700

/**
 * For how long after pressing "sign out" a lost login counts as one's own doing rather than as news. With
 * room to spare for the sign-out itself: it goes through the IDE's terminal, where the person has yet to
 * see how it ended.
 */
const SIGN_OUT_GRACE_MS = 2 * 60 * 1000

/**
 * The draft, the attachments and the quotes belong to a conversation rather than to the panel as a whole.
 *
 * The text and the attachments are one sequence of tokens rather than text with a separate list of chips
 * on top: that way an attachment stays exactly where it was inserted rather than always in front of the
 * whole text.
 */
interface Draft {
  tokens: UserToken[]
  quotes: Quote[]
}

const EMPTY_DRAFT: Draft = { tokens: [], quotes: [] }

/**
 * What the field on a run's tab goes without (see the composer handed to ScenarioRunTab): no commands to
 * hint at, no models of its own, and none of the conversation's gauges - the run's figures are its own strip.
 */
const NO_COMMANDS: CommandEntry[] = []
const NO_MODELS: string[] = []
const NO_INDICATORS: Pick<ShownIndicators, 'contextBar' | 'contextFigure' | 'feedback' | 'thanks'> = {
  contextBar: false,
  contextFigure: false,
  feedback: false,
  thanks: false,
}

/** Nothing to send: no text, no attachment and no quote. A tab never written into has no draft at all. */
const draftEmpty = (draft: Draft | undefined): boolean =>
  !draft ||
  (draft.quotes.length === 0 &&
    !draft.tokens.some((token) => token.kind === 'chip') &&
    plainText(draft.tokens).trim().length === 0)

/** The search folded into a feed's corner - see the capsule state in App and SearchCapsule.tsx. */
interface SearchCapsuleState {
  /** The tab it stands over. */
  session: string
  /** The words to paint across the feed, and how far (see Feed.paint). */
  terms: PaintedTerm[]
  /** What the feed is doing about the hit: still on its way to it, or unable to reach it - see CapsuleNote. */
  note: CapsuleNote
  /** The hits of this conversation in the order they stand in it, and which one the feed is on - see chatHits. */
  hits: SearchHit[]
  at: number
}

/** What a search that has not been asked anything yet has found. */
const EMPTY_COUNTS = { chat: 0, project: 0, conversations: 0 }

/** How long the typing pauses before a query goes out - short enough to feel live, long enough to skip most keystrokes. */
const SEARCH_DEBOUNCE_MS = 160

/**
 * How many pages above a jump may fetch on its own before giving up. Sixty messages a page (see
 * ClaudeHistory.OPENING_PAGE_MESSAGES): forty pages is a very long conversation loaded whole, and past
 * that the feed itself - drawn without virtualisation - is what suffers.
 */
const JUMP_PAGE_LIMIT = 40

/**
 * A jump to a row that is not on screen yet - see `jumping` in App. What it goes to is a question asked of
 * the feed after every change of it ([rowIn]) rather than a row's number, because the row does not exist
 * yet: it comes with a replay or a page from above.
 */
interface Jump {
  session: string
  /** The conversation the row is in - a tab that came to hold another one in the meantime is not asked. */
  conversationId: string
  rowIn: (items: readonly FeedItem[]) => string | undefined
  /** Pages fetched so far - see JUMP_PAGE_LIMIT. */
  pages: number
  /** The conversation is still being opened in the tab, and its replay has not said where it starts. */
  awaitReplay: boolean
  /** How it ended: at the row, or not - with the conversation's beginning on screen, or at the limit. */
  settle?: (found: boolean, reachedStart: boolean) => void
}

/**
 * Voice input before the IDE has said anything about it - which is also what it looks like on a machine
 * where nobody has switched it on. Switched off means no microphone button at all, so an unanswered panel
 * shows exactly what a panel without the feature shows.
 */
const NO_VOICE: VoiceSettings = {
  enabled: false,
  language: 'en',
  languages: [],
  device: '',
  devices: [],
  trainingOptOut: false,
  keyHint: '',
  hotkeys: {
    push: { caps: [] },
    hold: { caps: [] },
    pushMouse: { caps: [] },
    holdMouse: { caps: [] },
  },
}

// Only the visible conversation reads the printing line. Keep the reducer above the desk so that a
// background chunk can be applied in order without running the whole interface or its effects.
const Printing = createContext(initialPanelState)

type LiveFeedProps = Omit<ComponentProps<typeof Feed>, 'streamingText' | 'streamingId' | 'streamingThinking' | 'onCancelCarryOn'>

const LiveFeed = memo(function LiveFeed({ session, ...props }: LiveFeedProps & { session: string }) {
  const { streamingText, streamingId, streamingThinking } = useContext(Printing)
  return (
    <Feed
      {...props}
      streamingText={streamingText}
      streamingId={streamingId}
      streamingThinking={streamingThinking}
      onCancelCarryOn={() => send({ type: 'cancelCarryOn', sessionId: session })}
    />
  )
})

export const App = () => {
  const [active, setActive] = useState(MAIN_SESSION)
  const [{ live, desk }, dispatchPanel] = useReducer(reducePanels, MAIN_SESSION, initialPanels)
  const [showing, setShowing] = useState(true)

  // When the IDE hides the tool window, follow ordinary updates only. Everything still reaches the
  // reducer, including results and requests for attention. Showing it again catches up in one render.
  const printing = (showing ? live : desk)[active] ?? initialPanelState
  return (
    <Printing.Provider value={printing}>
      <Desk
        panels={desk}
        dispatchPanel={dispatchPanel}
        active={active}
        setActive={setActive}
        showing={showing}
        setShowing={setShowing}
      />
    </Printing.Provider>
  )
}

interface DeskProps {
  panels: Panels
  dispatchPanel: Dispatch<PanelsAction>
  active: string
  setActive: Dispatch<SetStateAction<string>>
  showing: boolean
  setShowing: (showing: boolean) => void
}

const Desk = memo(function Desk({ panels, dispatchPanel, active, setActive, showing, setShowing }: DeskProps) {
  const [sessions, setSessions] = useState<Session[]>([
    { id: MAIN_SESSION, title: defaultTitle(MAIN_SESSION), state: 'idle', groupId: MAIN_SESSION, depth: 0, titleSource: 'default' },
  ])
  /**
   * The strip as it stands right now, for a reader that has no render of its own.
   *
   * The same reason as panelsRef further down: [openPanelTab] is reached from the subscription to the
   * shell's messages, which is held once at mount, so the list it closed over is the one this screen
   * opened with - a single chat. A started run's tab was placed after that one chat rather than after all
   * of them, however many had been opened since, which is what its own comment already promises.
   */
  const sessionsRef = useRef(sessions)
  sessionsRef.current = sessions
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  /**
   * A queued message taken out into this tab's field to be edited, by tab - and where it goes back to:
   * before `before`, or at the end when that is null (see takeQueued in protocol.ts).
   *
   * The panel's own rather than the IDE's: the message itself is simply out of the queue, and what is
   * remembered here is only the place it left. It lasts while the field holds something - a field emptied
   * by sending, or by hand, has let go of that message one way or another (see the effect over drafts).
   */
  const [queueEdits, setQueueEdits] = useState<Record<string, { before: string | null }>>({})
  /**
   * The shell's tabs as its last list named them - read by the message that follows that list in the
   * same batch (see `activeTab`), before any render has put the list into state.
   */
  const shellTabs = useRef<string[]>([MAIN_SESSION])
  /**
   * Whether the IDE has said which tab to show, and handed over its drafts. Until it has, this panel
   * reports neither: the tab on screen at the first render is the default rather than a choice, and an
   * empty field at the first render is a field not given its draft yet - reported, either would overwrite
   * what the IDE was about to hand back (see TabMemory on the plugin's side).
   */
  const [shellNamedTab, setShellNamedTab] = useState(false)
  const draftsKnown = useRef(false)
  /** What each tab's draft was when it was last sent, and the saves waiting for the typing to pause. */
  const draftsSent = useRef<Record<string, string>>({})
  const draftSaves = useRef<Record<string, { timer: number; draft: SavedDraft }>>({})
  /** The tab last reported as on screen - a status change re-renders the strip, and says nothing new. */
  const tabReported = useRef('')
  /**
   * What has been ticked and written into the agent's question, by tab and by the call that asked it.
   *
   * Here beside the drafts rather than inside the card, and for the same reason the drafts are here: this
   * is the person's unsent words, and the card that shows them is taken down by ordinary things - a look
   * at the next tab (the panel above the field belongs to the tab on screen), the composer changing its
   * layout, which moves the whole stack of cards between the dock and the side rail. What they had
   * already assembled went with it. The rules themselves live in feed/askDraft with a test.
   */
  const [askDrafts, setAskDrafts] = useState<Record<string, Record<string, AskDraft>>>({})

  /**
   * What the person has run in bash mode since their last message - per tab, each with a conversation of
   * its own.
   *
   * It travels to the agent as an attachment to the next message, exactly as Claude Code itself does it:
   * such a command is not worth a turn of its own (otherwise a "!git status" would drive the model for the
   * sake of two lines), but its output must not vanish either - without it the next request of the "fix
   * this here" kind hangs in the air.
   */
  const [shellRuns, setShellRuns] = useState<Record<string, ShellRun[]>>({})
  /**
   * The side questions of each tab - `/btw` (see feed/side). The panel's alone: the agent never sees them
   * and the CLI writes none of them into the transcript, so nothing else anywhere could bring them back.
   */
  const [sideThreads, setSideThreads] = useState<Record<string, SideThread>>({})
  // Read by the asking itself, which needs the thread as it stands to send its history along - and sends
  // from outside a state update, where React may call an updater twice.
  const sideThreadsRef = useRef(sideThreads)
  sideThreadsRef.current = sideThreads
  /**
   * A file dragged from the IDE or from a file manager is being held over the panel (see fileDrag). The
   * drag itself never reaches the page, so the input field's highlight is lit by the shell's message
   * rather than by the browser's events.
   */
  const [fileDragOver, setFileDragOver] = useState(false)
  /* One popup for every button of the bottom row: the three selectors and the heart beside them (see
     Thanks.tsx). One state rather than one per button - two open menus at once is not a state the row can
     be in, and separate flags would have to be taught that about each other. */
  /*
   * The panel's own node, and the hover mark over the whole of it (see useHoverTarget): inside the IDE
   * the browser draws offscreen, and there :hover alone loses the moment the cursor crosses from one
   * button straight into its neighbour - the selectors' row and the buttons beside it are exactly such a
   * run of neighbours. Kept in state rather than in a ref: the panel is not rendered until the login has
   * been checked, and a ref filled later never reaches the effect.
   */
  const [panelNode, setPanelNode] = useState<HTMLElement | null>(null)
  useHoverTarget(panelNode)

  const [menu, setMenu] = useState<{ kind: SelectorKind | 'thanks' | 'editor'; anchor: Anchor } | null>(null)
  /** Whether the line about the plugin is in the clipboard - the thanks menu's only way of saying so. */
  const [shared, setShared] = useState(false)
  /**
   * The choice of model, effort and mode. It arrives from the shell at startup and is saved there too: a
   * new tab, a fork and the IDE's next start begin from it.
   */
  /**
   * What a new tab starts with, in halves that are deliberately not one.
   *
   * `newTabModel` and `newTabEffort` are the pins from the "New chats" screen, and empty - the usual case
   * - means "whatever was last picked". `model` and `effort` are what that comes to right now, and
   * `startingModel`/`startingEffort` the answer an untouched tab is drawn by. The last four are the IDE's
   * and only the IDE's: they read the account in use, what it remembers and which models it can run (see
   * StartingChoice), and a formula of the panel's own, a pin over the machine's last pick, drew Sonnet
   * over a tab that came up on Opus whenever the account remembered otherwise. So a pick here writes
   * none of them - the IDE remembers it and tells every window what a new tab starts on now.
   */
  const [prefs, setPrefs] = useState({
    model: '',
    effort: 'high',
    mode: 'manual',
    newTabModel: '',
    newTabEffort: '',
    startingModel: '',
    startingEffort: 'high',
  })
  /**
   * What language the panel speaks, in two halves: the choice somebody made and what the IDE itself is
   * set to. An empty choice means the second one - a Chinese IDE gets a Chinese panel without anyone
   * having to find the switch first, which is the whole reason the setting exists (see i18n).
   */
  const [language, setLanguage] = useState({ chosen: '', ide: '' })

  /**
   * The language everything below is drawn in, and its words.
   *
   * Read here rather than through the hook because this component is the one that owns the setting: a
   * context reaches children, and App is above its own provider. Everything under it uses `useT()`.
   *
   * Right beside the state rather than by its first use: the words are wanted by the memos further down
   * as well as by the render, and those run before any of it.
   */
  const locale = activeLocale(language.chosen, language.ide)
  const t = useDict(locale)
  const [auth, setAuth] = useState<AuthState | null>(null)
  // The IDE's first word about the CLI and the sign-in is what the opening splash waits for: from here on
  // what lies under it is a real screen - the panel or the gate saying what is missing - not "Checking…".
  useEffect(() => {
    if (auth) markPanelReady()
  }, [auth])
  /**
   * Whether the "no questions" mode is allowed on this machine. The shell finds that out from the CLI
   * itself and answers with a message of its own, so until the answer comes we assume it is not: leading
   * someone by one key into a mode that refuses at once is worse than not letting them in there for a
   * second at all.
   */
  const [bypassAvailable, setBypassAvailable] = useState(false)
  /**
   * The modes the agent has already refused (at present only bypass). Nobody knows about it in advance -
   * neither the panel nor the shell: whether it is available is decided by the organisation's policy,
   * answered by the agent itself, and answered the only way it can - by refusing the request to switch. A
   * refusal once heard is remembered for the whole panel: this is about the account rather than the tab.
   */
  const [refusedModes, setRefusedModes] = useState<string[]>([])
  /**
   * The models on which the agent has already refused to switch to auto. This refusal used to live in
   * refusedModes too, as a "for the whole panel" flag - but the mode's own caption in MODE_OPTIONS says
   * plainly "Not on every model": the unavailability depends on the model rather than on the machine or
   * the account alone, and one refusal on Haiku must not silently dim auto on Sonnet as well. The list is
   * shared across every tab (the same logic as refusedModes) - only keyed by model.
   */
  const [autoRefusedModels, setAutoRefusedModels] = useState<string[]>([])
  /** The screen's side the panel is pressed to - it decides where the border towards the editor is drawn. */
  const [dockAnchor, setDockAnchor] = useState<'left' | 'right' | 'top' | 'bottom'>('right')
  /** Where the input field sits, as the person chose it. It arrives from the shell at startup and is saved there too. */
  const [chosenLayout, setComposerLayoutState] = useState<ComposerLayout>('bottom')
  /**
   * From how many lines a pasted text folds into a chip. The panel's own default until the IDE says
   * otherwise: the harness has no IDE behind it at all, and a field that folded nothing there would be
   * a different field from the one in the plugin.
   */
  const [pasteCollapse, setPasteCollapseState] = useState(PASTE_COLLAPSE_DEFAULT)
  /**
   * The number the folding goes back to when it is switched on again.
   *
   * "Never fold" is saved as a zero, and a zero cannot remember the threshold it replaced - so the screen
   * would offer the default rather than the number that was set, and the one thing a person is sure to do
   * after switching folding off is switch it back on. Kept beside the setting rather than inside the
   * screen: the screen is thrown away every time the menu goes back a step.
   */
  const [pasteCollapseLast, setPasteCollapseLast] = useState(PASTE_COLLAPSE_DEFAULT)
  /**
   * Which key sends a message out of the input field - Enter, or Cmd/Ctrl+Enter (see sendKey.ts).
   *
   * Enter until the IDE says otherwise, for the same reason the folding above starts at its default: the
   * harness has no IDE behind it, and a field that sent on a different key there would be a different
   * field from the one in the plugin.
   */
  const [sendKey, setSendKeyState] = useState<SendKey>('enter')
  /**
   * Which of Claude Code's settings layers this project's conversations load, and what the repository
   * sets that would override the account (see settingSources.ts).
   *
   * The only setting on the panel's screens that belongs to the project rather than to the machine, so
   * it does not travel in `preferences` - the IDE sends it beside them. `repository` and `supported` are
   * answered by the IDE when the screen asks: the first is two files off disk, the second costs a
   * process, and neither is worth doing before anybody has opened that screen.
   */
  const [settingSources, setSettingSourcesState] = useState<SettingSourcesValue>('')
  /**
   * Claude Code's own settings, as the IDE last read them - the screen `/config` opens (see ClaudeConfig).
   * Asked for when the screen opens: the list costs a run of the CLI the first time, and the values are
   * files anybody may have edited since.
   */
  const [claudeConfig, setClaudeConfigState] = useState<ClaudeConfigState>(EMPTY_CLAUDE_CONFIG)
  /**
   * The setting a change is on its way for - one at a time (see ClaudeConfig). A ref beside the state for
   * the message handler, which is set up once and has to see the key of the change it is answering.
   */
  const [claudeConfigPending, setClaudeConfigPending] = useState<string | null>(null)
  const claudeConfigPendingRef = useRef<string | null>(null)
  claudeConfigPendingRef.current = claudeConfigPending
  /** What the CLI said about a change it did not take, by setting - see ClaudeConfig's `failures`. */
  const [claudeConfigFailures, setClaudeConfigFailures] = useState<Record<string, string>>({})
  const [settingSourcesFacts, setSettingSourcesFacts] = useState<{ repository: string[]; supported?: boolean }>({
    repository: [],
  })
  /**
   * How much colour the gauges keep - the whole green-to-red ladder, one calm tone, or anything between.
   *
   * The full ladder until the IDE says otherwise, for the same reason as the two settings above: the
   * harness has no IDE behind it, and the ladder is what the panel has always shown.
   */
  const [calmVivid, setCalmVividState] = useState(CALM_VIVID_FULL)
  /**
   * Whether the tabs come back after a restart, drafts and all (see TabMemory on the plugin's side). On
   * until the IDE says otherwise: it is the default, and the harness has no IDE to say it.
   */
  const [restoreTabs, setRestoreTabsState] = useState(true)
  /**
   * Whether a message carries what the editor shows (see EditorContext on the plugin's side). On until the
   * IDE says otherwise, like the switch above.
   */
  const [shareEditor, setShareEditorState] = useState(true)
  /**
   * Whether the text fields underline misspelled words (see ClaudePreferences.spellcheck). On until the IDE
   * says otherwise: it is what the browser does by itself, and the harness has no IDE to say it.
   */
  const [spellcheck, setSpellcheckState] = useState(true)
  /** Whether the feed has its timeline (see ConversationTimeline.tsx). Off until the IDE says otherwise. */
  const [timeline, setTimelineState] = useState(false)
  /**
   * What the editor beside the panel shows right now - the file in front of the person and the lines
   * selected in it. Null with no text editor open, and always in the harness until a scenario says otherwise.
   */
  const [editorContext, setEditorContext] = useState<EditorRef | null>(null)
  /**
   * Each tab's next message going the other way from the setting, chosen in the chip's menu (see
   * EditorOnce). Keyed by what was on screen rather than a plain flag, so selecting other lines - a new
   * thing to show - puts the chip back to the setting by itself; and forgotten when the message goes.
   */
  const [editorOnce, setEditorOnce] = useState<Record<string, EditorOnce>>({})
  /**
   * The indicators around the input field switched off by hand - see indicators.ts. None until the IDE
   * says otherwise, for the same reason as the settings above: the harness has no IDE behind it, and
   * everything shown is what the panel has always drawn.
   */
  const [hiddenIndicators, setHiddenIndicatorsState] = useState<HiddenIndicators>([])
  const indicators = useMemo(() => shownIndicators(hiddenIndicators), [hiddenIndicators])
  /**
   * The models somebody added by hand, because Claude Code does not offer them (see CustomModels.tsx).
   *
   * Beside the settings above rather than inside the model catalogue: the catalogue belongs to an
   * account and is answered by the CLI, while this list is the machine's and is answered by nobody but
   * the person. They meet in the menu (see modelOptions) and nowhere else.
   */
  const [customModels, setCustomModelsState] = useState<string[]>([])
  /**
   * And what the panel is drawn with: a panel dragged down to a strip has no height for the default
   * layout, and compact is what exists for that room (see layoutForRoom). The choice above is what the
   * menu shows and what the shell keeps - this is only how it is rendered right now.
   */
  const lowPanel = useLowPanel()
  const composerLayout = layoutForRoom(chosenLayout, lowPanel)
  /** The turn of the year: the garland, the snow and the frozen Send button - see holiday.ts. */
  const holiday = useHoliday()
  // The whole of what the calm mode does to the screen: the gauges are painted through roles the root
  // swaps under this attribute (see useCalmColors and tokens.css).
  useCalmColors(calmVivid)
  /**
   * The theme as the IDE states it: the choice in the settings and whether the IDE is dark (see
   * theme.ts). Nothing until the IDE has said it - the page opened in the theme the address named (see
   * main.tsx), and a default here would repaint that first frame on the way to the real answer.
   */
  const [theme, setThemeState] = useState<{ choice: ThemeChoice; ideDark: boolean } | null>(null)
  useEffect(() => {
    if (theme) applyTheme(resolveTheme(theme.choice, theme.ideDark))
  }, [theme])
  /**
   * The panel's own text size and the console's, for the settings screen - the zoom itself is the IDE's
   * (see textSize.ts). The console's size is the design's until the IDE says otherwise, which is what
   * the harness shows.
   */
  const [textSize, setTextSizeState] = useState<TextSize>({ chosen: TEXT_SIZE_FOLLOW, console: DESIGN_SIZE })
  /**
   * The panel's own font (empty while it follows the console's) and the console's, for the settings screen -
   * what the feed is set in arrives with the typography and goes into the document's root (see
   * applyTypography). The console's is the design's until the IDE says otherwise, which is what the harness
   * shows.
   */
  const [fontInfo, setFontInfo] = useState<{ chosen: string; console: string }>({ chosen: '', console: 'JetBrains Mono' })
  /** Every font family the machine has, asked when the font screen opens - null until the IDE answers. */
  const [fontFamilies, setFontFamilies] = useState<string[] | null>(null)
  const [loginWaiting, setLoginWaiting] = useState(false)
  /**
   * Why the sign-in could not even be started, when it could not (see protocol.ts).
   *
   * Held beside the waiting rather than inside the gate: the gate is an early return, so it is built
   * afresh on every render and has nowhere of its own to keep an answer that arrives seconds later.
   */
  const [loginProblem, setLoginProblem] = useState<'no-drawer' | 'no-terminal' | ''>('')
  /** Grows whenever the input field has to be given the focus back: after a link from the editor, say. */
  const [focusToken, setFocusToken] = useState(0)
  const returnToInput = useCallback(() => setFocusToken((current) => current + 1), [])
  /** Grows with every press of the panel's queue key - the field presses Queue on it (see Composer). */
  const [queueToken, setQueueToken] = useState(0)
  /**
   * The panel's own keys as Settings | Keymap binds them now (see PanelKeys.kt) - for the hover hints and
   * the cheat sheet. Empty until the IDE says: the harness never does, and nothing is guessed meanwhile.
   */
  const [panelKeys, setPanelKeys] = useState<PanelKeys>({})
  /**
   * What a press of one of those keys does, as of the last render (see pressPanelKey). A ref because the
   * message handler is built once, and the strip, the open tab and the field all change under it.
   */
  const pressPanelKeyRef = useRef<(command: PanelKeyCommand) => void>(() => {})
  /**
   * The tabs closed by hand that can be opened again, the latest first, as the IDE keeps them (see
   * ClosedTabs.kt) - the rows of "Recently closed" on the history screen.
   */
  const [closedTabs, setClosedTabs] = useState<ClosedTab[]>([])
  /** What a closed tab coming back does, as of the last render (see takeReopened) - for the same handler. */
  const takeReopenedRef = useRef<(sessionId: string | undefined, panel: string | undefined, place: TabPlace | undefined) => void>(
    () => {},
  )
  /**
   * The usage figures of every account, not just one set.
   *
   * Two accounts can be running at once - a conversation carries its account for its whole life - and
   * both answer about their own subscription. Held as one picture they interleave: one account's
   * five-hour window beside the other's weekly one (see UsageBook). The rings draw the account of the
   * tab in front of the person.
   */
  const [usageBook, setUsageBook] = useState<UsageBook>(emptyUsageBook)
  /**
   * Which Claude account each conversation runs on, by tab - it is said at the tab's birth and again
   * whenever a client joins (see ClaudeSessionHub.sendAccount). Empty is the CLI's ordinary sign-in,
   * which is what every machine that never touches this feature has.
   */
  const [tabAccounts, setTabAccounts] = useState<Record<string, string>>({})
  /** The machine's accounts, as the screen behind the menu draws them - null until the IDE says. */
  const [accounts, setAccounts] = useState<AccountsState | null>(null)
  /** How the last account request went, as a code. Cleared by the next answer, never by a timer. */
  const [accountNote, setAccountNote] = useState('')
  /**
   * A `/design-login` was typed into the field, so the answer to it has nowhere to be read.
   *
   * Every other request on the accounts screen is answered onto that screen, where the person already is.
   * This one comes from the input field, and a Claude Design sign-in that refuses itself would otherwise
   * be a message that vanished on Enter: the terminal never appeared, and nothing said why. So the screen
   * where the refusal is written - and where the button to try again lives - is opened along with it.
   *
   * Only a failure is ever answered (see the `designLogin` message), which is what leaves the flag raised
   * on the ordinary road. It costs nothing: every other answer here follows a press made ON that screen,
   * so opening it again is opening what is already open.
   */
  const designAsked = useRef(false)
  /**
   * The account whose logout is waiting to be confirmed.
   *
   * Asked before sending, because this one is genuinely irreversible: it revokes the credential, and
   * coming back means a browser sign-in. The panel already asks before stopping a background task, and
   * this is a good deal further than that.
   */
  const [loggingOut, setLoggingOut] = useState<{ id: string; label: string } | null>(null)
  /**
   * The menu behind the burger: whether it is out, and which of its screens is showing.
   *
   * The screen is kept while it is shut so that closing does not make the contents jump on the way out -
   * a fresh opening resets it to the root itself (see openMenu).
   */
  const [sideMenu, setSideMenu] = useState<{ open: boolean; screen: MenuScreen }>({ open: false, screen: 'menu' })
  /**
   * The anonymous usage statistics on this machine: the answer to their question and when a report last
   * went. Null until the IDE says - the card that asks is drawn only on an answer of "never asked", so a
   * panel that has heard nothing yet (the harness, a page reloaded mid-flight) asks nothing.
   */
  const [usageStats, setUsageStatsState] = useState<{ consent: UsageStatsConsent; lastSent: number } | null>(null)
  /** The report shown whole on its screen - null while it is being built (see UsageReportScreen). */
  const [usageStatsReport, setUsageStatsReport] = useState<string | null>(null)
  /** The panel's own version, for the foot of the menu. Absent until the shell's `init` arrives. */
  const [pluginVersion, setPluginVersion] = useState('')

  /**
   * Whether this IDE can be reached from outside, and how that is going. Off until someone turns it on,
   * which is the shape the plugin ships in.
   */
  const [remote, setRemote] = useState<RemoteStatus>({
    state: 'idle',
    enabled: false,
    relay: '',
    agentId: '',
  })
  /** The tick boxes and the volume of the sound alerts - see sounds.ts. */
  const [soundPrefs, setSoundPrefs] = useState<SoundPrefs>(NO_SOUND_PREFS)
  /**
   * The tabs that called with a sound and have not been opened since, and what about - they glow in the
   * strip until they are (see TabGlow in Header). The sound says that something happened; with a dozen
   * tabs open only this says where.
   */
  const [calls, setCalls] = useState<Record<string, TabCall>>({})
  /** The project's past conversations: null means the list has not arrived yet (see the startup requests). */
  const [history, setHistory] = useState<HistoryEntry[] | null>(null)
  /** Whether the IDE can delete a past conversation - only into a trash (see ClaudeHistory.canTrash). */
  const [historyCanDelete, setHistoryCanDelete] = useState(false)
  /**
   * Why the last delete from the history did not happen - said above the list until the screen is opened again
   * or another row is deleted. The title is the row's as it was pressed: the list that follows names it again
   * only when it is back.
   */
  const [historyRefusal, setHistoryRefusal] = useState<{ id: string; title: string; outcome: HistoryDeleteOutcome } | null>(null)
  /** The rows on their way to the trash, by id, with the title a refusal would say. */
  const deletingHistory = useRef<Record<string, string>>({})
  /**
   * The statistics tab's figures: null until the IDE answers the first request. Asked for at startup
   * (the menu's row shows the achievements' count without the tab being opened), again whenever the tab
   * is opened, and every half-minute while it is being looked at (see the effect below).
   */
  const [statistics, setStatistics] = useState<StatisticsData | null>(null)
  /**
   * The statistics tab itself: whether it stands in the strip, where in it, and which of its two screens
   * is showing. Kept apart from `sessions` on purpose - that list is the shell's and is overwritten whole
   * (see the `sessions` message), while this tab is this screen's alone and holds no conversation.
   *
   * Its place is dragged like any other tab's, and is kept as neighbours rather than as a number so that
   * a conversation closing beside it does not shove it along - see TabPlace.
   */
  const [statsTab, setStatsTab] = useState<{ open: boolean; view: StatisticsView }>({
    open: false,
    view: 'overview',
  })
  /**
   * The tabs of the strip that hold no conversation, in the order the strip draws them.
   *
   * One list for all of them - the statistics, the scenarios, every run being watched - because the strip
   * treats them as one kind of thing and a second list would be a second set of places to keep in step
   * (see tabs.ts). Their places are kept as neighbours rather than as numbers, so a conversation closing
   * beside one does not shove it along.
   */
  const [panelTabs, setPanelTabs] = useState<PanelTabPlace[]>([])
  // Read from the message handler, which is subscribed once and would otherwise close over an empty strip.
  const panelTabsRef = useRef(panelTabs)
  panelTabsRef.current = panelTabs

  /**
   * Change the strip, and let the ref know NOW rather than at the next render.
   *
   * Every change goes through here, because the ref is not a copy kept for convenience - it is what the
   * message handler answers "is there a tab for this run?" with, and the answer can be needed inside the
   * very send that opened the tab. A finished run has no second beat to correct a wrong answer: its whole
   * record arrives once, and dropped once is dropped for good - an empty tab that stays empty.
   */
  const applyPanelTabs = (next: PanelTabPlace[]) => {
    panelTabsRef.current = next
    setPanelTabs(next)
  }

  /**
   * Put one of the panel's own tabs into the strip and look at it.
   *
   * A tab already there keeps the place it was dragged to; a fresh one opens at the end, after every
   * conversation. One door for all of them, because opening the statistics and opening a run are the same
   * act as far as the strip is concerned.
   *
   * Declared here, above the message handler, rather than beside the other openers below it. A run
   * started from the hub opens its tab when the IDE answers, and in the harness that answer comes back
   * inside the very send that asked - a handler reaching down the file for this would find it not yet
   * initialised.
   */
  const openPanelTab = (id: string) => {
    const current = panelTabsRef.current
    applyPanelTabs(
      current.some((tab) => tab.id === id)
        ? current
        : [...current, { id, place: placeAtEnd(groupOrder(sessionsRef.current)) }],
    )
    setActive(id)
  }

  const closePanelTab = (id: string) => {
    // Written down in the IDE before it goes, so the key that opens closed tabs again reaches it in its turn
    // among the conversations (see ClosedTabs.kt) - with its name and place, which only this page knows.
    const closing = panelTabsRef.current.find((tab) => tab.id === id)
    if (closing) send({ type: 'panelTabClosed', id, title: panelTabTitle(id), place: closing.place })

    applyPanelTabs(panelTabsRef.current.filter((tab) => tab.id !== id))
    if (id === STATISTICS_GROUP) setStatsTab({ open: false, view: 'overview' })
    // The record of a run is kept only while something shows it: it is the heaviest thing this page
    // holds, and a run watched for an hour and closed would otherwise sit here till the panel reloads.
    const watched = runOfTab(id)
    if (watched) setRunRecords(({ [watched]: gone, ...rest }) => rest)
    // The neighbour in the strip, whatever kind of tab it is - see tabAfterClosing - with the keyboard, as
    // after closing a conversation (see closeSession).
    if (active === id) pickTab(tabAfterClosing(sessions, panelTabs, id) || MAIN_SESSION)
  }

  /**
   * The name one of the panel's own tabs wears - on the strip, and in "Recently closed" once it is closed (a run
   * by its scenario and its mark, as the strip tells two runs of one scenario apart).
   *
   * The strip passes the runs and their marks the run's screen is drawn with (see runLabels): worked out apart,
   * the two could name one run differently, and it is the heaviest sum of a render while a run beats. A close
   * works them out for itself, once.
   */
  const panelTabTitle = (id: string, watching = watchedRuns(panelTabsRef.current, liveRuns, scenarioRuns), marks = runMarks(watching)): string => {
    if (id === STATISTICS_GROUP) return t.header.statistics
    if (id === SCENARIOS_GROUP) return t.header.scenarios

    const run = watching.find((one) => one.id === runOfTab(id))
    return run ? [run.scenarioName, marks[run.id]].filter(Boolean).join(' · ') : t.scenarios.run.title
  }

  /**
   * One of the panel's own tabs, closed and opened again (see reopenTab): put back where it stood rather than at
   * the end, and asked for what it shows the way it is on its first opening - the hub's list, a run's record.
   * The statistics open on the overview, as they do after any close; the hub keeps whatever it was showing,
   * since that is kept up here (see scenariosView); a run comes back to where it was being read.
   */
  const reopenPanelTab = (id: string, place: TabPlace | undefined) => {
    const current = panelTabsRef.current
    if (!current.some((tab) => tab.id === id)) {
      applyPanelTabs([...current, { id, place: place ?? placeAtEnd(groupOrder(sessionsRef.current)) }])
    }

    if (id === STATISTICS_GROUP) setStatsTab((stats) => (stats.open ? stats : { ...stats, open: true }))
    else if (id === SCENARIOS_GROUP) send({ type: 'scenarios' })
    else if (runOfTab(id)) send({ type: 'scenarioOpen', runId: runOfTab(id) })

    setActive(id)
    setFocusToken((token) => token + 1)
  }

  /**
   * Open a closed tab again - the one closed last, or the row of "Recently closed" named by `key`. The IDE keeps
   * the list (see ClosedTabs.kt) and answers with the tab (see `tabReopened`); the panel's own tabs on the strip
   * travel with the ask, since the IDE cannot know them and one of them is not to be opened twice.
   */
  const reopenTab = (key?: string) => {
    send({ type: 'reopenTab', open: panelTabsRef.current.map((tab) => tab.id), ...(key ? { key } : {}) })
  }

  /**
   * The scenarios and the runs that came of them: null means the list has never arrived.
   *
   * Asked for when the hub is first opened rather than at startup, unlike the MCP servers and the
   * plugins beside it: those cost a run of `claude` each and are wanted the instant a screen opens, while
   * this is two directories read off the disk and a project that has no scenarios should not read them at
   * all. The IDE keeps the latest list and hands it to a panel that opens later, so it is asked once.
   */
  const [scenarios, setScenarios] = useState<Scenario[] | null>(null)
  const [scenarioRuns, setScenarioRuns] = useState<ScenarioRunSummary[]>([])
  /**
   * The runs going right now, as summaries.
   *
   * Several of them, because one scenario may be started as many times as somebody wants. They arrive on
   * a message of their own, once a second while anything runs: what is going changes constantly and the
   * shelves beside it do not, and the whole record of a run is far too heavy to be the answer to "what is
   * happening" (see ScenarioDesk.sendLive).
   */
  const [liveRuns, setLiveRuns] = useState<ScenarioRunSummary[]>([])
  /** The runs these scenarios have waiting for their hour - see ScenarioSchedule in protocol.ts. */
  const [scenarioSchedules, setScenarioSchedules] = useState<ScenarioSchedule[]>([])
  /** Whether the hours could not be read off the disk at all - see the `scenarios` message. */
  const [schedulesUnread, setSchedulesUnread] = useState(false)
  /**
   * What is lined up to run one after another (see ScenarioQueue in protocol.ts).
   *
   * Null until the IDE has said anything at all, which the band draws as neither a list nor "nothing is
   * lined up": before the first message there is no answer to give, and drawing the empty one would say
   * a night somebody lined up is gone every time a panel opens.
   */
  const [scenarioQueue, setScenarioQueue] = useState<ScenarioQueueState | null>(null)
  /** Whether the queue could not be read off the disk at all - see the `scenarioQueue` message. */
  const [queueUnread, setQueueUnread] = useState(false)
  const [canShareScenarios, setCanShareScenarios] = useState(false)
  const [scenarioOutcome, setScenarioOutcome] = useState('')
  /**
   * The scenario a model is writing right now, and what came of the last one it wrote.
   *
   * The request carries a number of its own so that a late answer is nobody's: Cancel and a second press
   * both leave an earlier run's answer on its way, and a draft opening over a form somebody has started
   * filling in is the one thing this button must not do. `scenario` is handed to the hub once and taken
   * from here the moment it opens the editor (see ScenariosTab).
   *
   * `at` is when the request went out, and it is kept here rather than in the form for the reason the
   * form's own draft is: a glance at a chat unmounts the tab, and a start remembered inside it would
   * begin counting again on the way back, under a model that has been working the whole time.
   */
  const [scenarioDraft, setScenarioDraft] = useState<{
    id: string
    at: number
    error: string
    scenario: Scenario | null
  }>({ id: '', at: 0, error: '', scenario: null })
  /**
   * What the scenarios tab is showing, and how much of its past runs is unfolded.
   *
   * Kept here rather than inside the tab because the tab is unmounted the moment another one is looked
   * at: a description typed into the new-scenario form, or a scenario half written in the editor, used
   * to be lost to a glance at a chat - while the model asked to write it went on working behind an empty
   * screen.
   */
  /**
   * When each Run button was last pressed - see startScenario and pressedAgain.
   *
   * One moment per scenario rather than one for the panel: the guard is against a finger bouncing on ONE
   * button, and a single moment swallowed the ordinary "start this, then start that" without a word.
   *
   * A ref rather than state, and up here with the rest of the screen's own memory rather than beside the
   * function that reads it: below this point the file has early returns (the sign-in gate, the crash
   * notice), and a hook after one of those is called on some renders and not on others.
   */
  const lastStart = useRef<Presses>({})

  const [scenariosView, setScenariosView] = useState<ScenariosView>(SCENARIOS_AT_FIRST)
  const [scenariosShown, setScenariosShown] = useState<ScenariosShown>(SHOWN_AT_FIRST)
  /**
   * The runs whose tabs are open, whole, by their own identifier.
   *
   * A map rather than one at a time: the run going now and the one from last night somebody is reading
   * are two tabs at once, and each is pushed and answered on its own.
   *
   * Only the ones with a tab. A record carries the scenario's whole snapshot and every card's prompt -
   * hundreds of kilobytes for a night of work - and the IDE broadcasts every live one to every window,
   * including runs the clock raised that nobody has opened. Kept as they arrived, the map grew all day
   * and was never emptied; the list of live runs and the timeline of an open one are two different
   * questions, and only the second needs this.
   */
  const [runRecords, setRunRecords] = useState<Record<string, ScenarioRun>>({})
  /**
   * The log of the one step somebody has opened - see scenarioLog in protocol.ts.
   *
   * A feed of its own rather than the events as they arrived: a step is an ordinary conversation, and it
   * is read the way one is - the end first, the older pages when the mark over it is pressed. Putting a
   * page in is the very reducer case an ordinary tab uses for the same journey (`historyPage`), so the
   * state it works on is a PanelState even though nothing here is live.
   *
   * `conversationId` is kept because the pages after the first one need it: the click that opened the log
   * is long over by then.
   */
  const [runLog, setRunLog] = useState<{
    runId: string
    key: string
    conversationId: string
    found: boolean
    /** Whether the answer arrived - apart from `found`, or "reading" and "no record" become one screen. */
    loaded: boolean
    state: PanelState
  } | null>(null)
  /**
   * The work someone asked to kill with the cross on a chip - still without an answer to "are you sure?".
   * We ask because a miss on that cross costs dearly: for an agent it is tens of minutes of work, for a
   * background command a live process such as a server.
   */
  const [stopping, setStopping] = useState<{ id: string; title: string; subject: string } | null>(null)
  /**
   * A tab the close key was pressed on while its agent was at work - asked about before it goes (see
   * pressPanelKey). The cross on the tab does not ask: a click is aimed at that tab, while the key is
   * pressed by a hand that may well believe it is closing a file in the editor.
   */
  const [closingWorking, setClosingWorking] = useState<string | null>(null)

  /**
   * The rewind dialog over one of the person's messages, while it is open (see RewindDialog). `code` is the
   * IDE's answer about the files, absent until it comes; `working` is a press on its way; `refusal` is why
   * the last one did not happen - the dialog stays, saying it, rather than closing on nothing.
   */
  const [rewinding, setRewinding] = useState<RewindState | null>(null)
  /** The same for the subscription, which is held once at mount (see activeRef for the reason). */
  const rewindingRef = useRef<RewindState | null>(null)
  rewindingRef.current = rewinding

  /**
   * A conversation chosen in the history, while the question about it goes unanswered: taking a tab for it
   * means killing the process of the conversation currently in it, and with it the turn running at that
   * moment. We ask only about a busy tab: a free one has nothing to lose, its conversation goes nowhere -
   * it stays in the very history this one was opened from.
   */
  /**
   * A finished agent disappears from the tabs by itself as soon as nobody is looking at it (see the effect
   * below) - rather than instantly before the eyes of whoever is reading it right then: in that case it
   * holds on until the switch to something else. clearFinishedAgents below additionally hides them all at
   * once before a new message in main. It lives here rather than in PanelState: the durable event log
   * loses nothing, and the hiding is purely a matter of display.
   */
  const [hiddenTaskIds, setHiddenTaskIds] = useState<Set<string>>(new Set())
  const [activeStream, setActiveStream] = useState('main')
  /**
   * The lists of MCP servers and plugins: null means they have never arrived, an empty array that they
   * arrived and are genuinely empty. The difference is visible to the eye: in the first case the tab shows
   * a skeleton, in the second an honest "nothing is configured".
   *
   * Both lists are asked for right at startup rather than waiting for their tab to be opened (see the
   * effect with the startup requests): every such request is a separate run of claude taking several
   * seconds, and there is no reason to wait for them on a click.
   */
  const [mcpServers, setMcpServers] = useState<McpServerInfo[] | null>(null)
  /**
   * Starts DOWN, because "nothing has been asked" is now an ordinary state.
   *
   * It used to start up: the startup request always went out and always came back, so the flag was only
   * ever waiting for an answer already on its way. The startup request no longer raises a conversation
   * for the asking (see loadMcp below), which means on an untouched panel there is no answer coming at
   * all - and a flag stuck up is a flag that never lets the screen ask for itself. Nobody sees the
   * difference: opening the screen raises it before the request goes.
   */
  const [mcpLoading, setMcpLoading] = useState(false)
  const [mcpFetchedAt, setMcpFetchedAt] = useState(0)
  const [mcpMessage, setMcpMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [pluginsInstalled, setPluginsInstalled] = useState<InstalledPluginInfo[] | null>(null)
  const [pluginsAvailable, setPluginsAvailable] = useState<AvailablePluginInfo[] | null>(null)
  const [marketplaces, setMarketplaces] = useState<PluginMarketplaceInfo[] | null>(null)
  const [pluginsLoading, setPluginsLoading] = useState(true)
  const [pluginsFetchedAt, setPluginsFetchedAt] = useState(0)
  const [pluginMessage, setPluginMessage] = useState<{ ok: boolean; text: string } | null>(null)
  /**
   * The debug report the feedback screen offers to copy. Null means "not built yet": it is asked for
   * afresh every time its screen is opened (see openScreen) and shown as the IDE built it.
   */
  const [feedbackReport, setFeedbackReport] = useState<string | null>(null)
  /**
   * The catalogue of models from the CLI itself, per account - the same shape and the same reason as the
   * usage figures beside it (see UsageBook).
   *
   * Which models exist is decided by the plan and by the organisation's policy, so the answer belongs to
   * the account it was asked about. Held as one list, the last answer to arrive overwrote every other:
   * switch the current account and the tab of another one offered its neighbour's models - at best names
   * that are not there, at worst a pick the CLI refuses before the first turn.
   *
   * Missing means the answer for that account has not arrived, and then the menu shows the built-in list
   * (see modelOptions) - exactly what it did before any answer at all.
   */
  const [modelBook, setModelBook] = useState<Record<string, ModelInfo[]>>({})
  /** The project's files for the "@" hint - they arrive by themselves, the panel asks for nothing. */
  const [files, setFiles] = useState<string[]>([])
  /** The slash commands' descriptions and argument syntax - of the same nature as files. */
  const [commandHints, setCommandHints] = useState<Record<string, { description: string; argumentHint: string }>>({})
  /** The commands a conversation came to know after its catalogue - a mod's (see `addedCommands`). */
  const [addedCommands, setAddedCommands] = useState<Record<string, { description: string; argumentHint: string }>>({})
  /**
   * The names of the commands the agent knows, as it named them last time round (see the `commands`
   * message). Stands in for the conversation's own list until the first message of the tab brings it:
   * an MCP server's commands exist in no file, so without this they could not be hinted at all before
   * the process came up.
   */
  const [knownCommands, setKnownCommands] = useState<string[]>([])

  const feedRef = useRef<HTMLElement | null>(null)
  /** The keys that walk the conversation, answered by the feed on screen - see pressPanelKey. */
  const feedNavigation = useRef<FeedNavigation | null>(null)
  const [selection, clearSelection] = useSelection(feedRef)
  const cards = useCardState()

  /**
   * Where each tab's feed was left standing - see feed/place.ts.
   *
   * Kept here rather than inside the feed because the feed is exactly what does not survive a switch of
   * tabs: it is keyed by the tab and built from nothing every time, which used to mean every return
   * landed at the end of the conversation instead of at the line being read.
   */
  const feedPlaces = useRef(new Map<string, FeedPlace>())
  const feedPlace = useMemo<FeedMemory>(
    () => ({
      read: () => feedPlaces.current.get(active),
      write: (place) => feedPlaces.current.set(active, place),
    }),
    [active],
  )

  /**
   * The left/right side rail's node - an empty <div> in the markup below, into which Composer draws
   * MODEL/EFFORT/MODE and the buttons through a portal (see Composer.railContainer). State rather than an
   * ordinary ref: the portal itself is drawn in an effect after this node's first render, and React has to
   * learn about that in order to repaint Composer with a container that is no longer null.
   */
  const [railNode, setRailNode] = useState<HTMLDivElement | null>(null)

  /**
   * A rewrite of the draft under way (see feed/improve.ts): which press it is, whose tab it belongs to,
   * the request the answer will be read back against, and the field exactly as it stood at the press.
   *
   * The field is kept because the answer arrives seconds later and nothing is frozen in the meantime: a
   * rewrite applied over a message that has since been sent would put that sent message back into an empty
   * field, and over one edited by hand would throw the editing away. One slot only - the button refuses a
   * second press while this one is full.
   */
  const [improving, setImproving] = useState<
    { id: string; sessionId: string; request: ImproveRequest; tokens: UserToken[] } | null
  >(null)
  const improvingRef = useRef(improving)
  improvingRef.current = improving

  /**
   * Why the last rewrite came to nothing - one line above the input field, cleared by the next edit.
   *
   * A code rather than a finished sentence (see ImproveNote): this is set from a subscription made once
   * for the panel's whole life, and a sentence built there would keep the language of the first render.
   */
  const [improveError, setImproveError] = useState<ImproveNote | null>(null)

  /**
   * What a tab's rewrites are about - the words they were made from, the takes already seen, and the way
   * back to those words. The rules of it live in feed/improve.ts (see ImproveSource), because they are the
   * kind that break without showing; what the panel adds is where they start and when they end.
   *
   * They end the moment a hand touches the field (see onTokensChange below): an edited rewrite is a draft
   * of one's own again, and reaching back behind it would throw that editing away.
   *
   * The way back is held here rather than left to Cmd+Z, which cannot do this job: the field's undo
   * history is cleared when the tab changes, so a rewrite looked at in the next tab along would have
   * nothing behind it, and after three presses Cmd+Z walks back through the takes one at a time rather
   * than to what was written.
   */
  const [improveSources, setImproveSources] = useState<Record<string, ImproveSource>>({})

  /**
   * The search window and what stands in it (see Search.tsx): which tab, the typed query - one for
   * both of its scopes - and the description for the model. Kept while the window is shut, so the
   * capsule can bring it back exactly as it was.
   */
  const [search, setSearch] = useState<{
    open: boolean
    tab: SearchTab
    query: string
    aiQuery: string
    /** The field's two switches - the pair Find in Files has (see TextIndex.search on the IDE's side). */
    matchCase: boolean
    wholeWords: boolean
    /** The tab the window was last opened over - what the search belongs to until a hit moves it (see the effect over sessions). */
    openedIn: string
  }>({
    open: false,
    tab: 'chat',
    query: '',
    aiQuery: '',
    matchCase: false,
    wholeWords: false,
    openedIn: '',
  })

  /**
   * The answer to the latest typed query, and the number of the query out and unanswered. An answer
   * is matched to a query by number and applied only to the one still waited on: a word typed on
   * after the request went out has an answer of its own coming, and an earlier one arriving late must
   * not overwrite it.
   */
  const [searchAnswer, setSearchAnswer] = useState<{
    hits: SearchHit[]
    terms: PaintedTerm[]
    /** What each scope found, for the window's tabs, and how much of the shown scope the list holds. */
    counts: { chat: number; project: number; conversations: number }
    total: number
    error: string
    /** Whether this is an answer at all, or the empty state a cleared field puts back (see emptyLine in Search). */
    answered: boolean
    /** The scope the hits were found for - the list is drawn under that tab and no other (see Search.answerScope). */
    scope: SearchScope | ''
  }>({ hits: [], terms: [], counts: EMPTY_COUNTS, total: 0, error: '', answered: false, scope: '' })
  const [searchLoading, setSearchLoading] = useState(false)
  const searchAsked = useRef('')
  /** The scope the query out and unanswered was asked for - what its answer is stamped with. */
  const askedScope = useRef<SearchScope>('project')
  const searchSeq = useRef(0)

  /** The model's search: its run's number while it runs, and what it answered (see AiSearch on the IDE's side). */
  const [aiSearch, setAiSearch] = useState<{
    id: string
    hits: SearchHit[]
    error: string
    answered: boolean
    /** What the model has done so far, oldest first (see searchProgress in protocol.ts). */
    steps: SearchProgressStep[]
    /** When the run began, by this window's own clock: what the seconds beside the spinner count from. */
    startedAt: number
  }>({ id: '', hits: [], error: '', answered: false, steps: [], startedAt: 0 })
  const aiSearchRef = useRef(aiSearch)
  aiSearchRef.current = aiSearch

  /**
   * The search folded into the corner of a feed after a hit was chosen (see SearchCapsule): the hits of
   * that conversation in the order they stand in it, which one the feed is on, and the words to paint.
   * It belongs to a tab and goes with it when the tabs change.
   */
  const [capsule, setCapsule] = useState<SearchCapsuleState | null>(null)

  /**
   * The seconds the model's run has taken, moved once a second while it runs and left alone otherwise.
   *
   * By this window's own clock rather than the IDE's: what it measures is how long the person has been
   * waiting, which each screen counts from its own request (see the phone's own copy of this).
   */
  const [aiSeconds, setAiSeconds] = useState(0)

  useEffect(() => {
    if (!aiSearch.id) return

    const tick = () => setAiSeconds(Math.max(0, Math.round((Date.now() - aiSearch.startedAt) / 1000)))
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [aiSearch.id, aiSearch.startedAt])

  /** The row a feed is asked to bring on screen, by tab - see Feed.focus. */
  const [feedFocus, setFeedFocus] = useState<{ session: string; row: string; nonce: number } | undefined>(undefined)

  /**
   * A jump still on its way: a search's hit in a conversation being opened, or a message above what the tab
   * holds - a hit, or a pin brought back from disk (see findPin). Watched by an effect below, which fetches
   * pages until the row is there or the beginning is reached.
   */
  const jumping = useRef<Jump | null>(null)
  const [jumpTick, setJumpTick] = useState(0)

  /**
   * A rewrite is being put into the field by us right now. The field reports that edit outwards exactly as
   * it reports a keystroke, and the two have to be told apart: one means the person has moved on from what
   * they wrote, the other is the answer to their asking not to.
   */
  const applyingImprove = useRef(false)

  /**
   * What the improve button asks by: the person's own text, and the built-in one it falls back to. Both
   * arrive with init and are shown on the screen behind the menu (see ImprovePrompt).
   */
  const [improveInstructions, setImproveInstructions] = useState({ instructions: '', builtIn: '' })

  /**
   * Voice input, as the panel holds it: the settings behind the screen, and what a running dictation is
   * doing right now.
   *
   * The settings arrive whole from the IDE (see VoiceDesk) rather than being assembled here, because most
   * of them are things only that side can answer - which microphones exist, what the hotkeys were bound
   * to, whether a key is in the keychain. The key itself never arrives, only its last four characters.
   */
  const [voice, setVoice] = useState<VoiceSettings>(NO_VOICE)

  /**
   * What a dictation is doing.
   *
   * The phase only. How loud the room is arrives ten times a second and is written straight onto the page
   * instead (see the `voiceState` handler): in state it was a render of the whole panel per reading, and
   * neither the feed nor the composer is memoised.
   */
  const [voiceRun, setVoiceRun] = useState<'idle' | 'listening' | 'finishing'>('idle')

  /** The same phase, for the window's key handler - which is built once and would hold a stale one. */
  const voiceRunRef = useRef(voiceRun)
  voiceRunRef.current = voiceRun

  /**
   * The phrase being said right now, drawn in grey after the draft.
   *
   * Held apart from the draft on purpose: it is replaced wholesale by the next interim result and is not
   * a part of the message until Deepgram settles on it. A tail written into the draft and rewritten
   * twice a second would fill the undo history with words nobody typed.
   */
  const [voiceInterim, setVoiceInterim] = useState('')

  /** Why a dictation came to nothing - one line above the field, beside the improve button's own. */
  const [voiceError, setVoiceError] = useState('')

  const [voiceBalance, setVoiceBalance] = useState<VoiceBalance>({ state: 'none' })

  /** Which hotkey the IDE is waiting for a press on, and why the last wait ended with nothing. */
  const [voiceCapturing, setVoiceCapturing] = useState<VoiceHotkeySlot | null>(null)
  const [voiceCaptureProblem, setVoiceCaptureProblem] = useState('')

  /**
   * Where a dictated phrase is landing. A ref rather than state because it is read inside the message
   * handler, which is built once: the words arrive while somebody is talking, and a handler holding a
   * stale tab would put the last sentence into the conversation they left.
   */
  const voiceTargetRef = useRef('')

  const panel = panels[active] ?? initialPanelState
  const draft = drafts[active] ?? EMPTY_DRAFT
  /**
   * The account of the tab on screen, and the figures that belong to it.
   *
   * The rings answer "how much of MY subscription is left", and with two accounts running that question
   * has two answers at once: the one that belongs here is the one paying for the tab being looked at.
   */
  const activeAccount = tabAccounts[active] ?? accounts?.current ?? ''
  const usage = usageOf(usageBook, activeAccount)
  /** And its models: the catalogue belongs to the account, exactly as the figures do. */
  const models = modelBook[activeAccount] ?? null
  // New chats already use the selected account while a busy tab finishes its move.
  const startingModels = modelBook[accounts?.current ?? ''] ?? null
  const sessionQueue = panel.queue
  const running = panel.status === 'running'
  /**
   * The context gauge: the number comes from the CLI itself, and the calculation from usage stays as a
   * fallback for when it is not there yet (see contextOf).
   */
  const context = contextOf(panel, usage.contextWindow)
  const imageBaseCount = useMemo(
    () => countSessionImages(panel.items, sessionQueue.reduce((sum, item) => sum + item.images, 0)),
    [panel, sessionQueue],
  )

  // A Stop honestly waits for a confirmation; if it has not come for longer than is reasonable, we offer
  // to kill the process by force rather than stand with a spinning button forever.
  const stopStalled = Boolean(
    running && panel.stopRequestedAt && Date.now() - panel.stopRequestedAt > STOP_GRACE_MS,
  )

  // One source of truth for the button and for the menu: until the agent confirms the change we show what
  // was chosen, and after that what it genuinely applied.
  const mode = panel.pendingMode ?? panel.permissionMode ?? prefs.mode

  /**
   * What a tab that has not started yet will start on - as the IDE worked it out (see StartingChoice).
   *
   * Taken rather than computed, and that is the whole of it: the chip over an empty tab is a promise
   * about the process that tab will raise, and only the IDE knows everything that process is launched by
   * - the pin, the account in use, what it was last left on, which models it can run.
   */
  const startingModel = prefs.startingModel
  const startingEffort = prefs.startingEffort

  // Which model is genuinely running - see resolvePanelModel, and there too why it was split out into a
  // function of its own. Measured against this tab's own model where it has one (see PanelState.ownModel):
  // the setting is what a tab that has not started yet will start on.
  const model = resolvePanelModel(panel, models, panel.ownModel ?? startingModel)

  // And the effort of this tab rather than of the window: the setting is only what a tab that has not
  // started yet will start on (see PanelState.effort).
  const effort = panel.pendingEffort ?? panel.effort ?? startingEffort

  // Which of the optional things the Shift+Tab cycle may reach: the permission for bypass arrives from
  // the shell, auto through a refusal of its own on the current model (see autoRefusedModels).
  const availableModes = useMemo(
    () => ({
      bypass: bypassAvailable && !refusedModes.includes('bypassPermissions'),
      auto: !autoRefusedModels.includes(model),
    }),
    [bypassAvailable, refusedModes, autoRefusedModels, model],
  )

  /**
   * The model this tab genuinely works on, when it is not the one the setting names - the menu ticks it
   * (see modelInForce). It lives in the tab rather than in the shared setting: the neighbouring one has a
   * conversation and a model of its own.
   */
  const tickedModel = modelInForce(models, panel.ownModel ?? startingModel, panel.model)

  /**
   * Fast mode for this tab: what is asked and what the CLI said of it, read together (see feed/fastMode.ts).
   * Offered in the model menu on a model that has it - and wherever it is asked for, so that it can always be
   * turned off again.
   */
  const fastShown = fastModeShown(panel.fastMode, panel.fastReport)
  const fastOffered = panel.fastMode === true || modelHasFastMode(models, panel.ownModel ?? startingModel)

  /**
   * The drafts as they stand right now, for the shell's messages: that subscription is set up once for the
   * panel's whole life and never sees a fresh render's state (see the message handler below).
   */
  const draftsRef = useRef(drafts)
  draftsRef.current = drafts

  const editDraft = useCallback(
    (session: string, change: Partial<Draft>) => {
      // Written down here as well as into state, and the "right now" above is why. The shell hands a
      // whole batch of messages over in one synchronous pass (see bridge), so a second message in that
      // batch reads this ref before any render has happened. Two settled phrases in one frame is not
      // exotic - Deepgram may answer `Finalize` with several - and the second used to be built on the
      // draft from before the first, dropping a whole phrase with nothing in the undo history to get it
      // back with.
      draftsRef.current = {
        ...draftsRef.current,
        [session]: { ...(draftsRef.current[session] ?? EMPTY_DRAFT), ...change },
      }

      setDrafts((current) => ({
        ...current,
        [session]: { ...(current[session] ?? EMPTY_DRAFT), ...change },
      }))
    },
    [],
  )

  /**
   * Every change of a draft goes to the IDE, which keeps it across a restart of itself and a reload of
   * this page (see draftMemory.ts). After a pause in the typing rather than on every key, and an emptied
   * field at once: a message sent must not come back as a draft because the save of its last keystroke
   * was still waiting when the IDE went down.
   */
  useEffect(() => {
    if (!draftsKnown.current) return

    for (const [session, draft] of Object.entries(drafts)) {
      const saved = savableDraft(draft)
      const key = draftKey(saved)

      window.clearTimeout(draftSaves.current[session]?.timer)
      delete draftSaves.current[session]

      // Cancelled above before this check, not after it. A message typed into an empty field and sent
      // inside the pause brings the draft straight back to what the IDE already holds - nothing - and a
      // check first left the save of its last keystroke waiting, to land after the send: the message came
      // back as a draft on the next start, and a command in it went out a second time glued to the next.
      if ((draftsSent.current[session] ?? '') === key) continue

      const flush = () => {
        delete draftSaves.current[session]
        draftsSent.current[session] = key
        send({ type: 'saveDraft', sessionId: session, draft: saved })
      }

      if (!saved) flush()
      else draftSaves.current[session] = { timer: window.setTimeout(flush, DRAFT_SAVE_DELAY_MS), draft: saved }
    }
  }, [drafts])

  // The saves still waiting go out before the page does - a reload of the page is exactly the moment a
  // draft is supposed to survive.
  useEffect(() => {
    const flush = () => {
      for (const [session, pending] of Object.entries(draftSaves.current)) {
        window.clearTimeout(pending.timer)
        draftsSent.current[session] = draftKey(pending.draft)
        send({ type: 'saveDraft', sessionId: session, draft: pending.draft })
      }
      draftSaves.current = {}
    }

    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [])

  /**
   * What the IDE was last told of each tab's pins, and the pins and feed that was worked out from - so that a
   * feed printing an answer does not work it out again on every chunk.
   */
  const pinsSent = useRef<Record<string, { pins: readonly string[]; items: readonly FeedItem[]; key: string }>>({})

  /**
   * Every change of a tab's pins goes to the IDE, which keeps them across a restart of itself and a reload of
   * this page (see SavedPin). At once rather than after a pause: a pin is one press, not a burst of keys.
   *
   * Only once the pins are this panel's word (see PanelState.pinsKnown): a feed that has just been reset holds
   * none, and telling the IDE so would wipe the pins it is about to hand back. A pin that does not have its
   * name yet - an answer still being printed - goes the moment it gets it, which is a change of the feed.
   */
  useEffect(() => {
    for (const [session, state] of Object.entries(panels)) {
      if (!state.pinsKnown) continue

      const last = pinsSent.current[session]
      if (last && last.pins === state.pins && last.items === state.items) continue

      const saved = savedPins(state.items, state.pins, state.savedPins)
      const key = JSON.stringify(saved)
      pinsSent.current[session] = { pins: state.pins, items: state.items, key }
      if (last?.key !== key) send({ type: 'savePins', sessionId: session, pins: saved })
    }
  }, [panels])

  /**
   * The tab on screen, told to the IDE: it is the tab put back on screen after a restart, and a restored
   * tab's conversation comes up the first time it is shown (see ClaudeSessionHub.showTab). Only the
   * shell's tabs - statistics and a run being watched are this screen's own and mean nothing there.
   */
  useEffect(() => {
    if (!shellNamedTab || active === tabReported.current) return
    if (!sessions.some((session) => session.id === active)) return

    tabReported.current = active
    send({ type: 'tabShown', sessionId: active })
  }, [shellNamedTab, active, sessions])

  /** A tick or a word put into the agent's question - see askDrafts. */
  const editAskDraft = useCallback((session: string, askId: string, next: AskDraft) => {
    setAskDrafts((current) => ({ ...current, [session]: { ...current[session], [askId]: next } }))
  }, [])

  /**
   * A question that is over: answered here, answered from the phone, or taken back by the agent. What was
   * being written into it has nobody left to travel to.
   */
  const forgetAskDraft = useCallback((session: string, askId: string) => {
    setAskDrafts((current) => {
      const held = current[session]
      if (!held || held[askId] === undefined) return current

      const next = { ...held }
      delete next[askId]
      return { ...current, [session]: next }
    })
  }, [])

  /** And the whole tab's worth of them: it was closed, or now holds a different conversation. */
  const forgetAskDrafts = useCallback((session: string) => {
    setAskDrafts((current) => {
      if (current[session] === undefined) return current

      const next = { ...current }
      delete next[session]
      return next
    })
  }, [])

  /**
   * "Replace the whole field", handed over by the composer (see Composer.registerApply). A rewritten draft
   * goes in through it rather than through the drafts above, so that it becomes one step of the field's own
   * undo history: pressing the sparkle and disliking the answer must be one Cmd+Z away.
   */
  const applyToComposer = useRef<((tokens: UserToken[]) => void) | null>(null)
  const registerApply = useCallback((apply: ((tokens: UserToken[]) => void) | null) => {
    applyToComposer.current = apply
  }, [])

  /** A press of the sparkle is told from the previous one by this - two in one millisecond otherwise share a number. */
  const improveSeq = useRef(0)

  /**
   * Ask for the lists anew. Quietly when there is already something on the screen to show: then the tab
   * opens instantly on what is ready, and the fresh data rolls in by itself, without a skeleton and
   * without a "Refreshing..." on the button.
   */
  const loadMcp = useCallback(
    (quiet = false, ifRunning = false) => {
      if (!quiet) setMcpLoading(true)
      // We ask the conversation: the servers are held by its process, and only it knows their live state
      // (see mcpList in the protocol). `ifRunning` is the form that will not raise one for the asking.
      send({ type: 'mcpList', sessionId: activeRef.current, ifRunning })
    },
    [],
  )

  const loadPlugins = useCallback((quiet = false) => {
    if (!quiet) setPluginsLoading(true)
    send({ type: 'pluginList' })
    send({ type: 'marketplaceList' })
  }, [])

  /**
   * What the menu is showing right now - for those who reach it from a closure that outlived its render
   * (see [openHistory]).
   */
  const sideMenuRef = useRef(sideMenu)
  sideMenuRef.current = sideMenu

  /**
   * The history is a toggle for a pinned panel, like the neighbouring open* ones below. But it lives here
   * rather than beside them: it is also called by the `/resume` command from the input field (see
   * [runLocal]), and that one is declared higher up the file.
   *
   * It genuinely used to be declared beside its neighbours - that is, AFTER the early return to the login
   * screen - and `/resume` did not work at all: the panel's first render always leaves through that return
   * (the login is not confirmed by then), and `runLocal` from that same render stayed closed over a
   * variable that render never got as far as declaring. After that React handed out exactly that one:
   * `runLocal`'s dependencies did not change by the next render.
   */
  const openHistory = useCallback(() => {
    setMenu(null)

    // A second `/resume` on an open history closes it, the way pressing the same button twice does.
    if (sideMenuRef.current.open && sideMenuRef.current.screen === 'history') {
      setSideMenu({ open: false, screen: 'history' })
      return
    }

    setSideMenu({ open: true, screen: 'history' })
    setHistoryRefusal(null)
    send({ type: 'history' })
  }, [])

  // Past conversations, MCP servers and plugins are asked for right at the start, together with the
  // panel's readiness: by the time their tab is opened they are already loaded.
  useEffect(() => {
    send({ type: 'ready', since: seen.current })
    send({ type: 'history' })
    // The menu's row names the achievements' count before the tab is ever opened - so the figures are
    // asked for here, once, along with everything else the menu shows.
    send({ type: 'statistics' })
    // Whether there is a microphone button at all is decided by a setting in the IDE, so the button
    // cannot draw itself until this comes back. Asked for here rather than relied upon: the IDE does send
    // it when the panel opens, but that happens while this page is still loading.
    send({ type: 'voiceConfig' })
    // Quietly, and only out of a process that is already up. This one is a head start for a screen, not
    // a thing anybody is looking at, and the ordinary form of it raises the whole conversation with every
    // MCP server it carries - before a single word has been written (see mcpList in the protocol). The
    // panel opens far more often than that screen does.
    loadMcp(true, true)
    loadPlugins()
  }, [loadMcp, loadPlugins])

  /**
   * The accounts screen is open and the shares under it move: a turn ends on one of them, a five-hour
   * window resets. Asked for again while it is on screen, because the answers cost a process each and
   * are therefore not kept warm - opened once and left open, the screen used to hold whatever it learned
   * at the moment it was opened, which on a screen people open to read shares is the whole of it.
   *
   * How often an account is really asked is not decided here: the IDE holds one pace for every window
   * (see UsageProbes), so this is a request to look again rather than an order to start a process.
   */
  useEffect(() => {
    if (!sideMenu.open || sideMenu.screen !== 'accounts') return

    const timer = setInterval(() => send({ type: 'accountList' }), ACCOUNTS_REFRESH_MS)
    return () => clearInterval(timer)
  }, [sideMenu.open, sideMenu.screen])

  /**
   * What the settings-sources screen cannot be drawn honestly without: the names the repository sets
   * right now, and whether this Claude Code knows the flag at all.
   *
   * Asked when the screen opens rather than carried in `init`, because the second half costs a process
   * (`claude --help`) and the first reads two files that anybody may have edited since the panel started.
   * Once per opening: neither answer changes while somebody looks at three options.
   */
  useEffect(() => {
    if (sideMenu.open && sideMenu.screen === 'settingSources') send({ type: 'askSettingSources' })
    // Claude Code's settings the same way, and for the same two reasons: the list costs a run of the CLI
    // the first time, and the values are files that may have changed since the screen was last open.
    if (sideMenu.open && sideMenu.screen === 'claudeConfig') send({ type: 'askClaudeConfig' })
  }, [sideMenu.open, sideMenu.screen])

  /**
   * The statistics tab is looked at and the figures grow under it: a turn ends, a minute passes. Asked
   * for again every half-minute while it is the active tab - the ticker on the IDE's side marks minutes
   * at the same pace, so asking more often would show nothing new.
   *
   * Except while the IDE is reading the transcripts for the tokens: the first reading takes a while, and
   * the chart should fill the moment it is done rather than up to half a minute later.
   */
  const statisticsReading = statistics?.tokensReading === true
  useEffect(() => {
    if (active !== STATISTICS_GROUP) return

    send({ type: 'statistics' })
    const every = statisticsReading ? STATISTICS_READING_MS : STATISTICS_REFRESH_MS
    const timer = setInterval(() => send({ type: 'statistics' }), every)
    return () => clearInterval(timer)
  }, [active, statisticsReading])

  /**
   * A hand on the keyboard or the wheel counts as time in the panel - the IDE cannot see that by itself,
   * so the page says so, once in a while rather than on every keystroke: the ledger counts by the minute
   * and hears nothing new in between (see StatsCollector on the IDE's side).
   */
  useEffect(() => {
    let lastReported = 0

    const onActivity = () => {
      const now = Date.now()
      if (now - lastReported < ACTIVITY_REPORT_MS) return
      lastReported = now
      const sessionId = activeRef.current
      send({ type: 'stat', kind: 'activity', ...(sessionId === STATISTICS_GROUP ? {} : { sessionId }) })
    }

    window.addEventListener('keydown', onActivity, true)
    window.addEventListener('mousedown', onActivity, true)
    window.addEventListener('wheel', onActivity, { capture: true, passive: true })
    return () => {
      window.removeEventListener('keydown', onActivity, true)
      window.removeEventListener('mousedown', onActivity, true)
      window.removeEventListener('wheel', onActivity, { capture: true })
    }
  }, [])

  /**
   * The cursor under the mouse goes to the shell, so that it sets it on the IDE's window.
   *
   * By its own means the page cannot do that: the embedded browser is drawn offscreen, in a separate
   * process (see protocol, the cursor message), and the pointer the CSS asks for never reaches the window -
   * over the buttons an ordinary arrow would remain.
   *
   * On mouseover rather than on every movement: the cursor changes at the elements' borders rather than
   * inside one. The value is inherited, so we ask the node under the mouse itself - for a caption inside a
   * button it is the same as for the button.
   */
  useEffect(() => {
    let last = ''

    const report = (cursor: string) => {
      if (cursor === last) return
      last = cursor
      send({ type: 'cursor', cursor })
    }

    const onOver = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null
      report(target ? getComputedStyle(target).cursor : 'default')
    }
    // The mouse has left the panel entirely - the cursor beyond it is not ours.
    const onLeave = () => report('default')

    document.addEventListener('mouseover', onOver)
    document.addEventListener('mouseleave', onLeave)

    return () => {
      document.removeEventListener('mouseover', onOver)
      document.removeEventListener('mouseleave', onLeave)
    }
  }, [])

  /**
   * The bash-mode commands that have been started, by their number: the shell's answer brings only the
   * output, while the agent needs the command itself too. The tab is remembered beside the command - by it
   * we cross out everything that must not outlive a `/clear` or a closed conversation. A ref rather than
   * state: nothing repaints because of it, and the subscription to the shell's messages, which lives once
   * for the panel's whole life, would not see fresh state anyway.
   */
  const shellCommands = useRef<Record<string, { session: string; command: string }>>({})

  /** Forget a tab's still-running commands: this conversation no longer needs their output. */
  const forgetShellCommands = (session: string) => {
    for (const [id, run] of Object.entries(shellCommands.current)) {
      if (run.session === session) delete shellCommands.current[id]
    }
  }
  /** A run's sequence number - the id's uniqueness comes from it, see runShell. */
  const shellSeq = useRef(0)

  /** One step of a tab's side-question thread (see feed/side). */
  const sideStep = useCallback((session: string, action: SideAction) => {
    setSideThreads((current) => {
      // An answer for a thread already forgotten - a closed tab, a cleared conversation - stays forgotten.
      if (action.kind === 'progress' || action.kind === 'end') {
        if (!current[session]) return current
      }
      const next = sideThread(current[session] ?? NO_THREAD, action)
      return next === current[session] ? current : { ...current, [session]: next }
    })
  }, [])

  /**
   * A tab's side questions belong to the conversation they were asked about. A cleared or replaced one is
   * a different conversation, and its first follow-up would carry the old thread's answers as context.
   */
  const forgetSide = (session: string) => {
    setSideThreads((current) => {
      if (!(session in current)) return current
      const next = { ...current }
      delete next[session]
      return next
    })
  }
  /** A side question's sequence number - see askAside. */
  const sideSeq = useRef(0)

  /**
   * A paste into the input field with whatever came from the IDE: a link from the editor, a file from a
   * dialog, a folder dropped with the mouse.
   *
   * It goes to the caret's place rather than to the draft's end: the person may have hit a new line and
   * gone off into the editor for the link - it has to stand where they expect it. The place itself lives in
   * the input field, so the field is what inserts it (see Composer) and the panel only hands the attachment
   * over. While there is no field at all - no chat is open - we append to the draft's end: it will wait for
   * the first tab.
   */
  const insertIntoComposer = useRef<((token: UserToken) => void) | null>(null)
  const registerInsert = useCallback((insert: ((token: UserToken) => void) | null) => {
    insertIntoComposer.current = insert
  }, [])

  const addToDraft = (token: UserToken) => {
    const insert = insertIntoComposer.current
    if (insert) {
      insert(token)
      return
    }

    setDrafts((current) => {
      const session = current[activeRef.current] ?? EMPTY_DRAFT
      return {
        ...current,
        [activeRef.current]: {
          ...session,
          tokens:
            token.kind === 'chip'
              ? appendChip(session.tokens, token.chip)
              : appendText(session.tokens, token.value),
        },
      }
    })
  }

  /**
   * Otherwise a running tool's duration stands still right up to the result - beside finished cards that
   * appear instantly, that reads as a hang. A ref rather than an effect dependency on panels: otherwise
   * every tick would recreate the interval.
   */
  const panelsRef = useRef(panels)
  panelsRef.current = panels

  /**
   * The same reason as panelsRef: the subscription to the shell's messages is held once at mount and has no
   * render of its own, while which model genuinely runs in a tab that got refused (see autoRefusedModels)
   * has to be known fresh rather than as it was at the moment of subscribing.
   *
   * The whole book and the tabs' accounts rather than the active tab's catalogue: the refusal names a
   * conversation, and that conversation may be running on another account than the one on screen.
   */
  const modelBookRef = useRef(modelBook)
  modelBookRef.current = modelBook
  const tabAccountsRef = useRef(tabAccounts)
  tabAccountsRef.current = tabAccounts
  /** The catalogue of the account a given tab runs on, as it is now - for the subscription (see above). */
  const catalogueOfTab = (sessionId: string): ModelInfo[] | null =>
    modelBookRef.current[tabAccountsRef.current[sessionId] ?? ''] ?? null
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs

  /**
   * The sound alerts: what each tab has managed to tell the onlooker. Memory between frames rather than
   * state - nothing repaints because of it.
   */
  const soundMemory = useRef<Record<string, SoundMemory>>({})

  /**
   * The last journal number seen in each conversation. It goes back to the shell on the next 'ready'
   * (see the handshake below): the conversations outlive this page now, so a reload over a running turn
   * is worth catching up on rather than starting from nothing.
   */
  const seen = useRef<Record<string, number>>({})
  /**
   * Per conversation, the journal number of the latest entry its feed holds - what a rewind to a message this
   * feed does not have is judged by (see lastHeld in mobile/feed.ts, which keeps the same for the phone). Not
   * [seen]: that one outlives a feed replaced (a reset, a restore from nothing), and is what a reconnect asks
   * to continue from rather than what is on screen.
   */
  const held = useRef<Record<string, number>>({})

  /**
   * The feeds being restored right now, by conversation. A conversation is in here between
   * restoreStarted and restoreFinished, and everything that arrives for it in between is collected
   * instead of being applied - a couple of thousand entries applied one at a time is a couple of
   * thousand renders.
   */
  const restoring = useRef<Record<string, TimedAction[]>>({})

  // Both the pin cache (the actual rows) and a restore in progress can outlive the reducer's copy.
  // Drop them on either close path, whether the close was made here or in another window.
  const forgetFeed = useCallback((session: string) => {
    delete pinsSent.current[session]
    delete soundMemory.current[session]
    delete restoring.current[session]
    delete held.current[session]
    delete seen.current[session]
    feedPlaces.current.delete(session)
    dispatchPanel({ session, closed: true })
  }, [dispatchPanel])

  /**
   * Messages this screen sent and has already drawn. Their echo comes back from the shell (it is what
   * a second client and a restored feed are built from) and would double the card here.
   */
  const ownPrompts = useRef<Set<string>>(new Set())

  /** Two messages inside one millisecond are rare but possible - the counter keeps their ids apart. */
  const promptCounter = useRef(0)
  /** The effect below reads the sound settings, but has no reason to restart because of them. */
  const soundPrefsRef = useRef(soundPrefs)
  soundPrefsRef.current = soundPrefs

  /**
   * Call with a sound, if this occasion is not switched off by a tick box.
   *
   * The tab the call comes from decides whether a sound is needed at all: nobody is watching a background
   * one, while the open one the person is most likely looking at right now - and calling them to what is
   * already before their eyes serves nothing. The "most likely" is refined by the shell: the panel may be
   * hidden from sight and the IDE's window minimised (see onlyIfAway).
   */
  const alert = useCallback((sound: SoundId, sessionId: string) => {
    const prefs = soundPrefsRef.current
    if (isMuted(prefs, sound)) return

    send({
      type: 'sound',
      sound,
      volume: volumeOf(prefs, sound),
      onlyIfAway: sessionId === activeRef.current,
      sessionId,
    })

    // The tab the sound came from lights up, so that "which one was that" has an answer in the strip.
    // Only a call that sounds: the light answers the sound, and an occasion switched off asked nothing.
    // The open tab waits for the shell's word instead: it sounds only if nobody is looking at it, and only
    // the shell knows whether that is so (see `calledAway`).
    if (sessionId === activeRef.current) return
    setCalls((current) => ({ ...current, [sessionId]: { tone: toneOf(sound), at: Date.now() } }))
  }, [])

  /**
   * Opening a tab answers its call, and the light goes (fading - see TabGlow). A closed tab takes its call
   * with it, from whichever client it was closed.
   *
   * Opening is the CHANGE to a tab, not being the one on screen: the open tab has a call only because its
   * sound played to somebody who was away, and this effect runs on every change to the list of tabs - a
   * turn starting in another one would otherwise put the light out before anybody came back to see it.
   */
  const openedBefore = useRef(active)
  useEffect(() => {
    const open = new Set(sessions.map((session) => session.id))
    const opened = active === openedBefore.current ? '' : active
    openedBefore.current = active
    setCalls((current) => callsStanding(current, opened, open))
  }, [active, sessions])

  /**
   * The open tab's call is answered by the first thing done in it: a click, a key, a turn of the wheel - or
   * a click on the lit tab itself.
   *
   * Not by the window coming back into focus, and not by the pointer crossing the panel on its way
   * somewhere: the light is there so that a person who was away can see WHERE something happened, and a
   * light that went out the moment the IDE was brought forward would be gone before anybody looked. Not by
   * the rest of the tab strip either - picking another tab there leaves this one calling in the background,
   * where opening it again is what answers it (see answersCall). Listening only while there is a call to
   * answer.
   */
  const activeCalling = calls[active] !== undefined
  useEffect(() => {
    if (!activeCalling) return

    const acted = (event: Event) => {
      if (event.target instanceof Element) {
        const inStrip = event.target.closest('[data-tab-strip]') !== null
        const tab = event.target.closest('[data-tab]')?.getAttribute('data-tab') ?? ''
        if (!answersCall({ inStrip, tab }, activeRef.current)) return
      }
      // A modifier on its own is a hand on its way somewhere else - Cmd+Tab to another window starts here.
      if (event instanceof KeyboardEvent && MODIFIER_KEYS.has(event.key)) return
      setCalls((current) => callAnswered(current, activeRef.current))
    }

    const options = { capture: true, passive: true }
    window.addEventListener('pointerdown', acted, options)
    window.addEventListener('keydown', acted, options)
    window.addEventListener('wheel', acted, options)
    return () => {
      window.removeEventListener('pointerdown', acted, options)
      window.removeEventListener('keydown', acted, options)
      window.removeEventListener('wheel', acted, options)
    }
  }, [activeCalling])

  /** The deferred write of the sound settings - see changeSoundPrefs. */
  const soundSaveTimer = useRef<number | undefined>(undefined)

  /**
   * Show the new setting at once and write it down a little later.
   *
   * The volume slider fires an event on every percent: without the delay one drag would turn into a hundred
   * trips to the IDE's settings.
   */
  const changeSoundPrefs = (next: SoundPrefs) => {
    setSoundPrefs(next)

    window.clearTimeout(soundSaveTimer.current)
    soundSaveTimer.current = window.setTimeout(() => {
      soundSaveTimer.current = undefined
      send({ type: 'soundSettings', muted: next.muted, volumes: next.volumes as Record<string, number> })
    }, SLIDER_SAVE_DELAY_MS)
  }

  /**
   * The deferred write is flushed before the page disappears.
   *
   * Otherwise the last quarter second of fiddling with the slider would be lost every time the panel is
   * reloaded: the setting would look as though it had been set, and would come back as it was.
   */
  useEffect(() => {
    const flush = () => {
      if (soundSaveTimer.current === undefined) return

      window.clearTimeout(soundSaveTimer.current)
      soundSaveTimer.current = undefined

      const prefs = soundPrefsRef.current
      send({ type: 'soundSettings', muted: prefs.muted, volumes: prefs.volumes as Record<string, number> })
    }

    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [])

  /** Whether the shell's previous answer had a login: a sign-out is visible only through the change. */
  const wasLoggedIn = useRef<boolean | null>(null)
  /**
   * When "sign out" was pressed: a login lost right after that is one's own doing rather than news. A time
   * rather than a mere flag: the sign-out may not happen at all (the terminal window was closed, the
   * polling gave up), and an everlasting flag would later swallow a genuine sign-out - precisely the one
   * thing the sound is here for.
   */
  const signedOutAt = useRef(0)

  /**
   * The sound calls the person from any tab rather than only from the open one: a background tab has only a
   * dot on its label, and that is looked at exactly when one already knows something is happening there.
   */
  useEffect(() => {
    for (const sessionId of Object.keys(panels)) {
      const panel = panels[sessionId]
      if (!panel) continue

      const memory = soundMemory.current[sessionId]
      // The first look at a tab is only an introduction: nothing that already lies in it should sound
      // (see rememberPanel).
      if (!memory) {
        soundMemory.current[sessionId] = rememberPanel(panel)
        continue
      }

      const sound = soundForPanel(panel, memory)
      if (sound) alert(sound, sessionId)
    }
  }, [panels, alert])

  /**
   * Before a new message genuinely leaves for main, we hide from the dropdown every agent that has finished
   * its work by then - otherwise over a long session a long tail of the unneeded would pile up there. An
   * agent that has not finished we leave alone: it must not disappear by itself, only when it is done.
   */
  const clearFinishedAgents = (session: string) => {
    const items = panelsRef.current[session]?.items ?? []
    const finishedIds = items
      .filter((item): item is TaskItem => item.kind === 'task' && !item.pending)
      .map((item) => item.id)
    if (finishedIds.length === 0) return

    setHiddenTaskIds((current) => {
      const next = new Set(current)
      for (const id of finishedIds) next.add(id)
      return next
    })
  }

  /**
   * A background agent nobody is watching right now is hidden as soon as it finishes - there is no reason to
   * wait for the next message in main just so it stops taking up a tab. The one being read right now
   * (activeStream) we leave alone: work must not be yanked out from under the cursor - it hides by itself
   * as soon as the reading switches to something else (the effect restarts on activeStream and picks it up).
   */
  useEffect(() => {
    const finishedIds = panel.items
      .filter((item): item is TaskItem => item.kind === 'task' && !item.pending && item.id !== activeStream)
      .map((item) => item.id)
    if (finishedIds.length === 0) return

    setHiddenTaskIds((current) => {
      let changed = false
      const next = new Set(current)
      for (const id of finishedIds) {
        if (next.has(id)) continue
        next.add(id)
        changed = true
      }
      return changed ? next : current
    })
  }, [panel.items, activeStream])

  useEffect(() => {
    const id = setInterval(() => {
      for (const sessionId of Object.keys(panelsRef.current)) {
        const panel = panelsRef.current[sessionId]
        // We tick both while a Stop's confirmation is awaited and while a turn runs without a single
        // tool call (turnStartedAt exists by then, while startedAt is still empty) - otherwise the
        // "Claude is thinking" would stand there with a zero counter until the first call began.
        // panel.retry is the countdown to the next attempt in the status line: it ticks even when there
        // is no work in the panel at all (the turn may have ended while a background subagent's request
        // waits for a retry).
        if (
          Object.keys(panel.startedAt).length > 0 ||
          panel.stopRequestedAt ||
          panel.turnStartedAt ||
          panel.retry
        ) {
          dispatchPanel({ session: sessionId, action: { kind: 'tick' } })
        }
      }
    }, 1000)

    return () => clearInterval(id)
  }, [])

  /**
   * A permission/ask/plan can be decided only by whoever is looking at this very tab - the decision cards
   * are rendered out of the active session's panel.items (see permission/ask just below and Feed's
   * onPlanDecision), so watching one active session is enough rather than driving this across every open
   * tab. We react to a change in awaitsYou and carry it into the panel (attentionStarted / attentionEnded -
   * see build.ts) so that streamStatus can subtract the waiting time from "Claude is thinking - Xm Ys"
   * rather than charge it to the agent. A subagent's decision is waited for the same way: the card stands
   * over the field on every screen (see pendingPermission), and the work does not move until it is answered.
   */
  useEffect(() => {
    const awaiting = panel.items.some((item) => awaitsYou(item, cards))
    dispatchPanel({ session: active, action: { kind: awaiting ? 'attentionStarted' : 'attentionEnded' } })
  }, [active, panel.items, cards])

  useEffect(
    () =>
      subscribe((message) => {
        const at = message.at

        /**
         * Everything that lands in a conversation's feed goes through here rather than straight into the
         * reducer: while a feed is being restored from the shell's journal (see restoreStarted) the
         * entries are collected instead, to be applied in one go at the end.
         */
        const feed = (event: { session: string; action: PanelAction }): void => {
          const buffered = restoring.current[event.session]
          if (buffered) {
            buffered.push({ action: event.action, at })
            return
          }
          dispatchPanel({ ...event, at })
        }

        // What the feed held before this message - a rewind is judged by it (see `case 'rewound'`).
        const heldBefore = 'sessionId' in message && typeof message.sessionId === 'string' ? held.current[message.sessionId] : undefined
        if (message.seq !== undefined && 'sessionId' in message && typeof message.sessionId === 'string') {
          seen.current[message.sessionId] = message.seq
          held.current[message.sessionId] = message.seq
        }

        switch (message.type) {
          case 'init':
            if (message.pluginVersion) setPluginVersion(message.pluginVersion)
            if (message.sounds) {
              setSoundPrefs({
                muted: message.sounds.muted as SoundId[],
                volumes: message.sounds.volumes as Partial<Record<SoundId, number>>,
              })
            }
            if (message.preferences) {
              setPrefs((current) => ({
                model: message.preferences?.model || current.model,
                effort: message.preferences?.effort || current.effort,
                mode: normalizeMode(message.preferences?.mode || current.mode),
                // Read as they come, empty included: empty is the answer here - "nothing pinned, follow
                // the last pick" - and falling back to what stands would keep a pin somebody has just
                // cleared (see newTabDefaults below, which is the same read).
                newTabModel: message.preferences?.newTabModel ?? '',
                newTabEffort: message.preferences?.newTabEffort ?? '',
                startingModel: message.preferences?.startingModel ?? current.startingModel,
                startingEffort: message.preferences?.startingEffort || current.startingEffort,
              }))
              if (message.preferences.composerLayout) {
                setComposerLayoutState(normalizeComposerLayout(message.preferences.composerLayout))
              }
              // Read unconditionally, unlike the layout above: an absent value is a meaningful answer
              // here - it is what puts the default back after the setting has been cleared.
              const folds = pasteCollapseLines(message.preferences.pasteCollapse)
              setPasteCollapseState(folds)
              if (folds !== PASTE_COLLAPSE_NEVER) setPasteCollapseLast(folds)
              // Read unconditionally as well: an empty value means Enter, which is an answer rather than
              // a silence - it is what a panel nobody has asked already does.
              setSendKeyState(normalizeSendKey(message.preferences.sendKey))
              // Beside the preferences rather than inside them: this one belongs to the repository that
              // is open (see settingSources.ts). Unknown values read as "all layers" - a panel must never
              // narrow what a conversation loads on the strength of a word it does not know.
              setSettingSourcesState(normalizeSettingSources(message.settingSources))
              // The same: a hundred is an answer, and it is the one that puts the ladder back.
              setCalmVividState(calmVividOf({ vivid: message.preferences.calmVivid }))
              // And the same once more: an empty list is "everything shown", the answer that puts a
              // switched-off indicator back.
              setHiddenIndicatorsState(normalizeHidden(message.preferences.hiddenIndicators))
              setLanguage({
                chosen: message.preferences.language ?? '',
                ide: message.preferences.ideLanguage ?? '',
              })
              setRestoreTabsState(message.preferences.restoreTabs !== false)
              setShareEditorState(message.preferences.shareEditor !== false)
              setSpellcheckState(message.preferences.spellcheck !== false)
              setTimelineState(message.preferences.timeline === true)
            }
            if (message.improve) setImproveInstructions(message.improve)
            feed({
              session: MAIN_SESSION,
              action: {
                kind: 'init',
                project: { name: message.projectName, workingDirectory: message.workingDirectory },
              },
            })
            if (message.workingDirectory) setProjectRoot(message.workingDirectory)
            break

          /**
           * The language, told again outside `init`.
           *
           * The setting is machine-wide, so a second window of the same project has to hear about a
           * change it did not make; and a phone is never sent `init` at all (it carries the working
           * directory - see RemoteFeed), so this is the only way it learns the language.
           */
          case 'locale':
            setLanguage({ chosen: message.language ?? '', ide: message.ideLanguage ?? '' })
            break

          /**
           * The settings-sources screen, answered in full: the choice, what the repository sets, and -
           * when it was asked for - whether this Claude Code knows the flag at all.
           *
           * `supported` is kept from the previous answer when this one leaves it out, rather than reset
           * to "unknown": the IDE sends this message on every change of the choice too, and a warning
           * about an old CLI must not blink out and back on every press.
           */
          /**
           * Claude Code's own settings, read afresh - on opening the screen and after every change. The
           * outcome is read only for the change this page is waiting on: the hub hands this message to a
           * page that joins later as well, and an old failure must not appear under a row nobody touched.
           */
          case 'claudeConfig': {
            // While the CLI is being asked for the list, what the screen already shows stays on it.
            setClaudeConfigState((current) => ({
              settings: message.loading && message.settings.length === 0 ? current.settings : message.settings,
              loading: Boolean(message.loading),
              error: message.error ?? '',
            }))
            const outcome = message.outcome
            if (outcome && outcome.key === claudeConfigPendingRef.current) {
              setClaudeConfigPending(null)
              setClaudeConfigFailures((current) => {
                const next = { ...current }
                if (outcome.ok) delete next[outcome.key]
                else next[outcome.key] = outcome.message ?? ''
                return next
              })
            }
            break
          }

          case 'settingSources':
            setSettingSourcesState(normalizeSettingSources(message.value))
            setSettingSourcesFacts((current) => ({
              repository: message.repository,
              supported: message.supported ?? current.supported,
            }))
            break

          /**
           * A conversation came up on an account the repository's settings overrule (see OutrankedItem).
           * A row in that conversation's feed rather than a notice over the panel: it belongs to the
           * launch it happened at, and every other tab may be running on something else entirely.
           */
          case 'accountOutranked':
            feed({ session: message.sessionId, action: { kind: 'outranked', names: message.names } })
            break

          /** The no-stress colour mode, told again outside `init` and for the same two reasons. */
          case 'calmColors': {
            const vivid = calmVividOf(message)
            // Our own answer, come back round: the IDE tells every window about the change (see
            // setCalmColors in ClaudePanel), and the write is deferred - so the echo can land after the
            // finger has moved on, and would drag the slider back under it. Anything else is the other
            // window, and that is obeyed at once.
            if (calmSent.current === vivid) calmSent.current = undefined
            else setCalmVividState(vivid)
            break
          }

          /**
           * The switched-off indicators, told again outside `init`: the setting is the machine's, so a
           * second window must apply a change it did not make - and a window that joins later is handed
           * this right after the `init` it was cached with (see PROJECT_ORDER in ClaudeSessionHub).
           */
          case 'indicators': {
            const hidden = normalizeHidden(message.hidden)
            // Our own answers, come back round in the order they were sent: the IDE tells every window,
            // this one included (see setHiddenIndicators in ClaudePanel). Taken at face value, the echo of
            // the first of two quick presses would flip the second switch back for a moment. Anything
            // that is not one of ours is the other window, and that is obeyed at once.
            const ours = indicatorsSent.current.findIndex((sent) => sameHidden(sent, hidden))
            if (ours >= 0) {
              indicatorsSent.current = indicatorsSent.current.slice(ours + 1)
            } else {
              indicatorsSent.current = []
              setHiddenIndicatorsState(hidden)
            }
            break
          }

          /**
           * The hand-added models, on the same route as the two above and for the same two reasons: a
           * phone never sees `init`, and a list changed in one window has to reach the other one.
           */
          case 'customModels':
            setCustomModelsState(message.models)
            break

          // A list sent during attach can be older than a conversation already on screen. Only an
          // explicit close can discard another window's feed.
          case 'sessionClosed':
            forgetFeed(message.tabId)
            break

          /**
           * The list of tabs as the shell keeps it - and it is the shell that owns it now. What is kept
           * here is only what the shell has no opinion about: which tab this particular screen has open,
           * and the dot's state, which is worked out from the feed below (see sessionState).
           *
           * The optimistic list this page builds on a "+" is overwritten by this one. That is the point:
           * with two clients, one of them guessing an identifier the other already took has to see the
           * truth rather than a tab that exists on its screen alone.
           */
          case 'sessions': {
            const known = message.sessions.map((info) => info.id)
            shellTabs.current = known
            // The strip as it stands NOW, before the news is applied: the neighbour of a tab that has
            // been closed cannot be found in a list the tab is already gone from (see tabAfterElsewhere).
            const before = sessionsRef.current
            setSessions(
              message.sessions.map((info) => ({
                id: info.id,
                title: info.title,
                state: 'idle' as const,
                groupId: info.groupId,
                depth: info.depth,
                titleSource: info.titleSource,
              })),
            )
            // The tab this screen had open may have been closed from another one. This screen's own tabs
            // are on no such list and never will be - statistics, the scenarios hub, a run being watched -
            // so they stay put. Naming only the statistics one here threw a person off a running scenario
            // every time a chat elsewhere was renamed, opened or forked, which is several times a minute.
            // Closed from another screen: the neighbour it had here, which may well be a tab of this
            // panel's own. Several may have gone at once, so what is still open is what this list says
            // plus the tabs the list has no line for (see tabAfterElsewhere).
            setActive(
              (current) => tabAfterElsewhere(before, panelTabsRef.current, known, current) || MAIN_SESSION,
            )
            break
          }

          /**
           * The tab to put on screen - the one that was there when the panel was last closed or
           * reloaded. It follows `sessions` in the same batch, so the tab it names is on that list already
           * (see shellTabs); an empty name, or one the list no longer has, leaves the screen as it is.
           */
          case 'activeTab':
            if (message.sessionId && shellTabs.current.includes(message.sessionId)) setActive(message.sessionId)
            setShellNamedTab(true)
            break

          /**
           * The drafts the IDE held - after a restart off disk, after a reload of the page from its memory.
           * A field that already holds something keeps it: whatever is in it now was typed after the draft
           * being restored was saved. Written down as already sent, so it does not travel straight back.
           */
          case 'drafts': {
            for (const [session, raw] of Object.entries(message.drafts)) {
              const restored = restoredDraft(raw)
              if (!restored) continue

              const current = draftsRef.current[session]
              if (current && (current.tokens.length > 0 || current.quotes.length > 0)) continue

              draftsSent.current[session] = draftKey(savableDraft(restored))
              editDraft(session, restored)
            }
            draftsKnown.current = true
            break
          }

          /**
           * The pins the IDE kept for a tab - after a restart off disk, after a reset of the feed from its memory.
           * Written down as already told, so they do not travel straight back (see the effect over `panels`).
           */
          case 'pins': {
            const pins = restoredPins(message.pins)
            pinsSent.current[message.sessionId] = { pins: [], items: [], key: JSON.stringify(pins) }
            feed({ session: message.sessionId, action: { kind: 'pinsRestored', pins } })
            break
          }

          /** The switch for all of the above, flipped in another window. */
          case 'restoreTabs':
            setRestoreTabsState(message.on)
            break

          // Whether a message carries what the editor shows - flipped here or in another window.
          case 'shareEditor':
            setShareEditorState(message.on)
            break

          // Whether the text fields check spelling - flipped here or in another window.
          case 'spellcheck':
            setSpellcheckState(message.on)
            break

          // Whether the feed has its timeline - flipped here or in another window.
          case 'timeline':
            setTimelineState(message.on)
            break

          // The usage statistics' question, answered here or in any other IDE on the machine.
          case 'usageStats':
            setUsageStatsState({ consent: message.consent, lastSent: message.lastSent })
            break

          case 'usageStatsReport':
            setUsageStatsReport(message.text)
            break

          // What the editor beside this panel shows now (see EditorContext.kt).
          case 'editorContext':
            setEditorContext(message.context ?? null)
            break

          /**
           * A feed is about to be handed over from the shell's journal. Everything up to restoreFinished
           * is collected rather than applied (see feed above).
           *
           * `from` of zero means the client had nothing, so whatever stands in the tab now is not a
           * shorter version of what is coming - it is a different conversation's remains, and it goes.
           */
          case 'restoreStarted':
            restoring.current[message.sessionId] = []
            if (message.from === 0) {
              delete pinsSent.current[message.sessionId]
              dispatchPanel({ session: message.sessionId, reset: true })
              delete held.current[message.sessionId]
            }
            if (message.truncated) {
              restoring.current[message.sessionId]?.push({
                action: {
                  kind: 'checkpoint',
                  chip: 'EARLIER',
                  target: '',
                  targetKey: 'notKept',
                },
              })
            }
            break

          case 'restoreFinished': {
            const collected = restoring.current[message.sessionId]
            delete restoring.current[message.sessionId]
            seen.current[message.sessionId] = message.upTo
            if (collected && collected.length > 0) {
              dispatchPanel({ session: message.sessionId, batch: collected })
            }
            break
          }

          // The answer being printed at the moment this client joined - the deltas that built it are not
          // kept anywhere, so without this the conversation looks frozen until the answer ends.
          case 'streamingText':
            feed({
              session: message.sessionId,
              action: { kind: 'streamPrimed', text: message.text, thinking: message.thinking },
            })
            break

          // A past conversation has been opened in this tab: what the feed held describes something else
          // now.
          case 'remoteState':
            setRemote({
              state: message.state,
              enabled: message.enabled ?? false,
              relay: message.relay,
              agentId: message.agentId,
              fingerprint: message.fingerprint,
              keysKept: message.keysKept,
              devices: message.devices,
              pairing: message.pairing,
              pending: message.pending,
            })
            break

          case 'sessionReset':
            delete pinsSent.current[message.sessionId]
            dispatchPanel({ session: message.sessionId, reset: true })
            delete held.current[message.sessionId]
            // The tab holds a different conversation now, and a question of the old one is not in it.
            forgetAskDrafts(message.sessionId)
            break

          // The conversation the tab holds, said by the shell after the reset above wiped the panel's own
          // note of it (see the `conversation` message in protocol.ts).
          case 'conversation':
            dispatchPanel({ session: message.sessionId, action: { kind: 'resumed', conversationId: message.conversationId } })
            break

          // The answer to `/status` - a row in the feed of the tab it was asked in.
          case 'sessionInfo':
            dispatchPanel({
              session: message.sessionId,
              action: {
                kind: 'sessionInfo',
                conversationId: message.conversationId,
                command: message.command,
                account: message.account,
                onDefault: message.onDefault,
              },
            })
            break

          // Whether a terminal holds the conversation, and why it did not go into one - see TerminalDesk.kt.
          // Through `feed` like the queue: a state said while the feed is being restored lands after it, not under it.
          case 'terminal':
            feed({ session: message.sessionId, action: { kind: 'terminal', state: message.state } })
            break

          case 'terminalRefused':
            feed({ session: message.sessionId, action: { kind: 'terminalRefused', reason: message.reason } })
            break

          /**
           * The card has been answered - possibly on another device, possibly on this one a moment ago.
           * Applying it twice changes nothing (the decision is already there), and that is what makes the
           * optimistic local update safe to keep.
           */
          case 'permissionResolved':
            feed({
              session: message.sessionId,
              action: { kind: 'permissionResolved', id: message.id, decision: message.decision },
            })
            break

          /**
           * A person's message, as the shell kept it. Our own we skip: it was drawn on the press, and
           * this is the same card arriving a second time. Everyone else's - and our own after a reload -
           * is what makes the feed a conversation rather than a monologue.
           */
          case 'promptEcho': {
            if (message.id && ownPrompts.current.has(message.id)) {
              ownPrompts.current.delete(message.id)
              break
            }
            // A message this window did not draw: one fired out of the queue, written from a phone or a
            // second panel, or the answer to a question (see sendAnswers). One that begins a turn clears the
            // chips of the agents that finished in the last one, exactly as a message typed here does (see
            // submit); one said into a running turn leaves them, and the stream on screen, alone.
            //
            // Not while a feed is being restored: the journal hands over the very same messages as
            // history, and every one of them would hide the agents of the turn it began - a panel merely
            // reloaded would come back with an empty strip of chips.
            if (!restoring.current[message.sessionId] && !message.steering) {
              clearFinishedAgents(message.sessionId)
              if (message.sessionId === activeRef.current) setActiveStream('main')
            }
            feed({
              session: message.sessionId,
              action: {
                kind: 'prompt',
                tokens: (message.tokens ?? []) as UserToken[],
                quotes: message.quotes ?? [],
                steering: message.steering,
                ...(message.editor ? { editor: message.editor } : {}),
                ...(message.uuid ? { uuid: message.uuid } : {}),
                ...(message.auto ? { auto: message.auto } : {}),
              },
            })
            break
          }

          // What this conversation is waiting to say, as the IDE holds it - see SessionQueue.kt.
          case 'queue':
            feed({ session: message.sessionId, action: { kind: 'queue', items: message.items, held: message.held } })
            break

          // The pencil on a queued message was pressed here - the message, whole, for the field.
          case 'queuedTaken':
            takeBackQueued(message.sessionId, message.before ?? null, message.text, message.tokens, message.quotes ?? [])
            break

          case 'planResolved':
            cards.decidePlan(message.id, planDecisionOf(message.decision))
            break

          case 'askResolved':
            cards.answerAsk(message.id)
            // Answered from the phone, or taken back by the agent (Stop over the card, a hook that
            // decided first): what was being written into it has nowhere left to go.
            forgetAskDraft(message.sessionId, message.id)
            break

          case 'status':
            feed({ session: message.sessionId, action: { kind: 'status', status: message.state } })
            break

          // The name the model picked for the conversation - it replaces the guess made from the first
          // message (see submit) whatever that guess was, the placeholder included: the shell asks for
          // the name and throws away an answer about a conversation that a /clear has wiped in the
          // meantime, so anything arriving here is about the conversation the tab is holding now.
          //
          // Except over a name the person typed: the shell refuses the model's answer there too (see
          // SessionRegistry.rename), but one already on its way when the person renamed the tab arrives
          // after the name was put on this strip, and would stand until the list came back.
          case 'sessionTitle':
            setSessions((current) =>
              current.map((session) =>
                session.id === message.sessionId && session.titleSource !== 'user'
                  ? { ...session, title: message.title, titleSource: 'llm' }
                  : session,
              ),
            )
            break

          /**
           * The draft, rewritten (see feed/improve.ts). Everything here is a reason not to apply it: the
           * whole point of the button is that it replaces what somebody wrote, and replacing the wrong
           * thing is worse than not replacing anything.
           */
          case 'promptImproved': {
            const pending = improvingRef.current
            // An answer to a press this panel is no longer waiting on - one from before a reload, or a
            // neighbouring window's.
            if (!pending || pending.id !== message.id) break

            setImproving(null)

            const rewritten = message.error ? null : improveResult(pending.request, message.text ?? '')
            if (!rewritten) {
              complain(message.error ? { kind: 'said', text: message.error } : { kind: 'empty' }, '')
              break
            }

            const current = draftsRef.current[pending.sessionId] ?? EMPTY_DRAFT
            if (current.tokens !== pending.tokens) {
              complain({ kind: 'changed' }, '')
              break
            }

            applyTokens(pending.sessionId, rewritten, true)

            // What was just shown joins what this source has produced: it is not turned down yet, but the
            // next press is exactly the person saying it was (see improveSources).
            setImproveSources((current) => {
              const entry = current[pending.sessionId]
              if (!entry) return current

              return { ...current, [pending.sessionId]: improveLanded(entry, message.text ?? '') }
            })
            break
          }

          case 'voiceConfig':
            setVoice({
              enabled: message.enabled,
              language: message.language,
              languages: message.languages,
              device: message.device,
              devices: message.devices,
              trainingOptOut: message.trainingOptOut,
              keyHint: message.keyHint,
              hotkeys: message.hotkeys,
            })
            // A binding that landed arrives as a fresh config rather than as an answer of its own, so
            // this is also where the "press a key" state ends.
            setVoiceCapturing(null)
            setVoiceCaptureProblem('')
            break

          case 'voiceState': {
            // Where the words go is decided when the dictation starts, not when they arrive: a tab
            // switched to mid-sentence must not catch the tail of what was said about another one.
            if (message.phase === 'listening' && !voiceTargetRef.current) {
              voiceTargetRef.current = activeRef.current
            }
            if (message.phase === 'idle') voiceTargetRef.current = ''

            setVoiceRun(message.phase)
            // The ring's size follows the room's loudness, and is written onto the page rather than kept
            // in state: it arrives ten times a second, and state here is a render of the whole panel for
            // each of them. Inherited from the root by the button's own rule (see .voiceLive).
            document.documentElement.style.setProperty(
              '--acc-voice-level',
              String(message.phase === 'listening' ? message.level : 0),
            )

            // Nothing is being said any more, so nothing is left half-said: a ghost outliving its
            // dictation hangs in the field with no way to select it or delete it.
            if (message.phase === 'idle') setVoiceInterim('')

            if (message.error) {
              complain(null, message.error)
            } else if (message.phase !== 'idle') {
              // A dictation that started is an answer to whatever went wrong last time.
              setVoiceError('')
            }
            break
          }

          case 'voiceText': {
            if (!message.final) {
              setVoiceInterim(voiceGhost(message.text))
              break
            }

            // The settled phrase replaces the grey tail it was drawn as.
            setVoiceInterim('')

            const target = voiceTargetRef.current || activeRef.current
            const current = draftsRef.current[target] ?? EMPTY_DRAFT
            const next = voiceAppend(current.tokens, message.text)
            // Deepgram sends an empty final result for a pause it decided was the end of a phrase.
            if (next === current.tokens) break

            applyTokens(target, next)
            break
          }

          case 'voiceBalanceIs':
            setVoiceBalance(message)
            break

          case 'voiceCapture':
            setVoiceCapturing(null)
            // Escape means the person changed their mind, and saying so back to them is noise.
            setVoiceCaptureProblem(message.problem === 'button' ? 'button' : '')
            break

          case 'error':
            feed({ session: message.sessionId, action: { kind: 'error', message: message.message } })
            break

          case 'agent':
            feed({
              session: message.sessionId,
              action: { kind: 'agent', event: message.event, replay: message.replay },
            })
            // The conversation has been wiped: the command output that never made it to the agent has
            // nothing to do with the new conversation - it leaves along with the feed. Together with what
            // has been collected we forget what is still running too: otherwise the output of a command
            // started in the previous conversation would arrive in the new one and travel to the agent
            // with its very first message.
            if (message.event.type === 'conversation_reset') {
              forgetShellCommands(message.sessionId)
              forgetSide(message.sessionId)
              setShellRuns((current) => ({ ...current, [message.sessionId]: [] }))
              // The tab's title is part of the conversation that has just been wiped too: without a
              // reset it would hang on from the previous subject, and the next message would no longer
              // rename the tab (see submit).
              setSessions((current) =>
                current.map((session) =>
                  session.id === message.sessionId
                    ? { ...session, title: defaultTitle(session.id), titleSource: 'default' }
                    : session,
                ),
              )
            }
            break

          /**
           * A tab is opened with the end of a past conversation, and the cursor is the seam: the rest of it
           * is asked for by pressing the mark above the feed (see loadEarlier). An absent cursor is an answer
           * too - "the beginning is on screen" - except after the terminal's tail (see replayBoundary).
           */
          case 'replayFinished': {
            // A jump into a conversation being opened waits for this: pages above the replay are asked
            // for only once the replay has said where it starts (see the effect over `jumping`).
            const pending = jumping.current
            if (pending && pending.session === message.sessionId && pending.awaitReplay) {
              pending.awaitReplay = false
              setJumpTick((tick) => tick + 1)
            }

            feed({
              session: message.sessionId,
              action: {
                kind: 'replayFinished',
                cursor: replayBoundary(message),
                promptsAbove: message.promptsAbove,
                unloadedPrompts: message.unloadedPrompts,
              },
            })
            break
          }

          /** A page of messages older than what this tab holds - read off the transcript on disk. */
          case 'historyPage':
            feed({
              session: message.sessionId,
              action: {
                kind: 'historyPage',
                entries: message.entries,
                cursor: message.cursor,
                before: message.before,
              },
            })
            break

          /** What one agent of a workflow did, read off its own transcript - see WorkflowAgents.kt. */
          case 'agentTranscript':
            setAgentTranscripts((current) => ({
              ...current,
              // `of` is carried over from the request this answers - it is what keeps a finished agent
              // from being read again on every repaint.
              [message.agentId]: {
                of: current[message.agentId]?.of,
                ...(message.found
                  ? {
                      state: 'ready' as const,
                      prompt: message.prompt,
                      steps: message.steps,
                      output: message.output,
                      truncated: message.truncated,
                    }
                  : { state: 'missing' as const }),
              },
            }))
            break

          case 'processExited':
            feed({
              session: message.sessionId,
              action: { kind: 'processExited', exitCode: message.exitCode },
            })
            break

          /**
           * The tab's process was swapped under it while it was saying nothing - see processReplaced.
           *
           * Not the same as a stopped turn beside it: there was no turn. What it closes is the work that
           * outlives a turn and dies with the process - a workflow's fleet above all.
           */
          case 'processReplaced':
            feed({ session: message.sessionId, action: { kind: 'processReplaced' } })
            break

          case 'picked':
            addToDraft({ kind: 'chip', chip: { kind: message.kind, value: message.value } })
            break

          case 'fileDrag':
            setFileDragOver(message.over)
            break

          case 'history':
            setHistory(message.conversations)
            setHistoryCanDelete(message.canDelete === true)
            break

          case 'historyDeleted': {
            const title = deletingHistory.current[message.id] ?? ''
            delete deletingHistory.current[message.id]
            setHistoryRefusal(message.outcome === 'trashed' ? null : { id: message.id, title, outcome: message.outcome })
            break
          }

          case 'searchResults': {
            if (message.id === searchAsked.current) {
              searchAsked.current = ''
              setSearchLoading(false)
              setSearchAnswer({
                hits: message.hits,
                terms: message.terms,
                counts: message.counts ?? EMPTY_COUNTS,
                total: message.total ?? message.hits.length,
                error: message.error ?? '',
                answered: true,
                scope: askedScope.current,
              })
              break
            }
            if (message.id === aiSearchRef.current.id) {
              setAiSearch((current) => ({
                ...current,
                id: '',
                hits: message.hits,
                error: message.error ?? '',
                answered: true,
              }))
            }
            break
          }

          // One step of the model's search, while it is still searching (see AiStep on the IDE's side).
          case 'searchProgress': {
            if (message.id !== aiSearchRef.current.id) break
            setAiSearch((current) => ({
              ...current,
              steps: [...current.steps, { kind: message.kind, subject: message.subject }],
            }))
            break
          }

          /**
           * Both shelves and the runs that came of them (see ScenarioDesk).
           *
           * Told to everyone in the project rather than answered to whoever asked, so a second window on
           * the same project sees a scenario just written and knows which run is live.
           */
          case 'scenarios':
            setScenarios(message.scenarios)
            setScenarioRuns(message.runs)
            setScenarioSchedules(message.schedules ?? [])
            setSchedulesUnread(message.schedulesUnread === true)
            setCanShareScenarios(message.canShare)
            break

          /*
           * One run's whole record, for the tab that is showing it - and for nothing else.
           *
           * Dropped on arrival when no tab is open on that run. The IDE tells every window about every
           * live run, including the ones its clock raised while somebody was working elsewhere, and each
           * of those is the scenario's whole snapshot plus every card's prompt. Kept, they piled up all
           * day and were never let go of; what the hub actually draws is the list of summaries, which is
           * a message of its own.
           */
          case 'scenarioRun':
            setRunRecords((current) =>
              panelTabsRef.current.some((tab) => runOfTab(tab.id) === message.run.id)
                ? { ...current, [message.run.id]: message.run }
                : current,
            )
            break

          /*
           * What is going right now, as summaries: the light half of the scenarios.
           *
           * The only source of "which runs are live". It arrives about once a second while anything runs
           * and carries a state of its own, so a run that has just ended cannot be drawn as going by one
           * screen while another says it is over.
           */
          case 'scenarioLive':
            setLiveRuns(message.runs)
            break

          /*
           * What is lined up to run one after another (see ScenarioQueue on the IDE's side).
           *
           * Its own message rather than a field of the shelves, because it moves when a run ENDS - which
           * has nothing to do with the shelves - and because the shelves cost two directories read off a
           * disk every time they are sent.
           */
          case 'scenarioQueue':
            setScenarioQueue(message.queue)
            setQueueUnread(message.queueUnread === true)
            break

          /*
           * A run has been started, and its tab opens on the answer rather than on the press.
           *
           * The identifier is the IDE's to give - it is what files the run on disk - so there is nothing
           * to open a tab for until it answers. A refusal comes back as an outcome instead, and then no
           * tab opens at all.
           */
          case 'scenarioStarted':
            /*
             * A run somebody pressed play on opens in front of them; one the clock started does not.
             *
             * At nine in the morning the person is in the middle of something else, and a tab that takes
             * the screen for work they set up yesterday is the panel interrupting rather than reporting.
             * The hub's row says a run is going, and the IDE's own notification says it out loud.
             */
            if (!message.scheduled) {
              openPanelTab(runTabId(message.runId))
              send({ type: 'scenarioOpen', runId: message.runId })
            }
            break

          case 'scenarioSaved':
            break

          /*
           * What a model wrote out of a described round of work - or why it did not.
           *
           * An answer to a request nobody is waiting for any more is dropped without a word: the person
           * pressed Cancel, or asked again, and the screen has moved on (see ScenarioDesk.draft).
           */
          case 'scenarioDrafted':
            setScenarioDraft((current) => {
              if (message.id !== current.id) return current
              if (message.scenario) return { id: '', at: 0, error: '', scenario: message.scenario }
              return { id: '', at: 0, error: message.error ?? '', scenario: null }
            })
            break

          /**
           * A page of an open step's log - the end of it first, then whatever the mark asks for.
           *
           * Both go in through the reducer's `historyPage`, which is what an ordinary tab uses for this
           * very journey: it prepends the page, closes the calls it leaves dangling, and rebuilds the
           * mark over the feed from the cursor. The first ask carries no boundary, and a page with no
           * boundary applies to an empty state unconditionally - so the two need no branch of their own
           * beyond which state they are applied to.
           *
           * `found` is taken from the FIRST answer alone. It says "the transcript is not on this machine",
           * and a page of the way up legitimately comes back empty the moment the beginning is reached -
           * read as `found: false`, that emptiness would replace a log somebody is reading with "there is
           * no record of this step".
           */
          case 'scenarioLog':
            setRunLog((current) => {
              if (!current || current.runId !== message.runId || current.key !== message.key) return current

              const first = message.before === undefined
              const state = reducePanel(first ? initialPanelState : current.state, {
                kind: 'historyPage',
                entries: message.events,
                cursor: message.cursor,
                before: message.before,
              })

              return { ...current, found: first ? message.found : current.found, loaded: true, state }
            })
            break

          case 'scenarioOutcome':
            setScenarioOutcome(message.ok ? '' : message.code)
            // A press that was refused started nothing, so there is nothing left to guard against -
            // otherwise the same button is dead for a second and a half with nothing on screen saying so.
            // Any refusal, not only a refused start: every one of them travels through the disk and a
            // process, so it lands long after the bounce this guards against could still be in flight.
            if (!message.ok) lastStart.current = {}
            break

          case 'mcpServers':
            setMcpServers(message.servers)
            setMcpLoading(false)
            setMcpFetchedAt(Date.now())
            break

          case 'mcpActionResult':
            setMcpMessage({ ok: message.ok, text: message.message })
            // A failure is an outcome too: without this a list that failed to load would stay with a
            // skeleton and a dimmed button forever.
            if (!message.ok) setMcpLoading(false)
            break

          case 'plugins':
            setPluginsInstalled(message.installed)
            setPluginsAvailable(message.available)
            setPluginsLoading(false)
            setPluginsFetchedAt(Date.now())
            break

          case 'pluginActionResult':
            setPluginMessage({ ok: message.ok, text: message.message })
            if (!message.ok) setPluginsLoading(false)
            break

          case 'marketplaces':
            setMarketplaces(message.marketplaces)
            break

          case 'models':
            // Filed under the account it belongs to. The field is the shell's own (see ProjectUsage
            // sendModels); a catalogue that names nobody is the ordinary sign-in's, whose id is empty.
            setModelBook((current) => ({ ...current, [message.account ?? '']: message.models }))
            break

          case 'context':
            feed({
              session: message.sessionId,
              action: { kind: 'context', used: message.used, max: message.max },
            })
            break

          case 'sideProgress':
            sideStep(message.sessionId, {
              kind: 'progress',
              id: message.id,
              status: message.status,
              attempt: message.attempt,
              maxRetries: message.maxRetries,
              delayMs: message.delayMs,
              errorStatus: message.errorStatus,
              at: Date.now(),
            })
            break

          // The rewind dialog's question about the code, answered (see RewindDialog). The first answer picks
          // the choice: both when there is code to put back - the terminal's own first option - and the
          // conversation alone otherwise. A second answer for the same dialog leaves a choice already made.
          case 'rewindPreview':
            setRewinding((current) =>
              current && current.session === message.sessionId && current.item.uuid === message.uuid
                ? {
                    ...current,
                    code: message.code,
                    choice: current.code ? current.choice : message.code.state === 'ready' ? 'both' : 'conversation',
                  }
                : current,
            )
            break

          case 'rewindOutcome':
            rewindOutcome.current(message)
            break

          // A conversation was cut back - here or from another window, a phone included. Every window takes
          // the dropped part off its feed; the message goes back into the field of whoever pressed the
          // button alone (see rewindOutcome).
          case 'rewound': {
            // A feed without the message that was handed part of the dropped stretch holds only what came after
            // the message (see the rewound message in protocol.ts).
            const all = message.fromSeq !== undefined && heldBefore !== undefined && heldBefore >= message.fromSeq
            feed({ session: message.sessionId, action: { kind: 'rewound', uuid: message.uuid, all } })
            break
          }

          case 'fileMissing':
            setMissingFiles((current) => (current.has(message.path) ? current : new Set([...current, message.path])))
            break

          case 'changesReverted':
            feed({
              session: message.sessionId,
              action: { kind: 'changesReverted', id: message.id, files: message.files, restore: message.restore },
            })
            break

          case 'sideAnswer':
            sideStep(message.sessionId, {
              kind: 'end',
              id: message.id,
              outcome: message.outcome,
              text: message.text,
              notice: message.notice,
              reason: message.reason,
              message: message.message,
            })
            break

          case 'bashResult': {
            // Into the card as in a terminal, as one stream: the errors are mixed in with the ordinary
            // output exactly where the command itself printed them.
            const output = [message.stdout, message.stderr].filter((part) => part.trim().length > 0).join('\n')

            feed({
              session: message.sessionId,
              action: { kind: 'bashFinished', id: message.id, output, exitCode: message.exitCode },
            })

            // To the agent separately, under tags of their own (see shellText): by them one can see the
            // command complained even when the return code is zero.
            //
            // The command itself is taken BEFORE setState rather than inside it: React calls an updater
            // function not exactly once (in strict mode twice), and crossing the record out from there
            // would eat its own result - the output would not reach the agent at all.
            const ran = shellCommands.current[message.id]
            if (ran) {
              delete shellCommands.current[message.id]

              setShellRuns((current) => ({
                ...current,
                [ran.session]: [
                  ...(current[ran.session] ?? []),
                  { command: ran.command, stdout: message.stdout, stderr: message.stderr, exitCode: message.exitCode },
                ],
              }))
            }
            break
          }

          case 'files':
            setFiles(message.files)
            break

          case 'commandHints':
            // The same map keeps the same object, so nothing under it repaints. The IDE already holds
            // its tongue while the disk is unchanged, but it says so once a minute regardless (that
            // unconditional round is what heals a lost frame), and this is the half of the promise the
            // panel can keep on its own rather than borrow.
            setCommandHints((current) => (sameHints(current, message.hints) ? current : message.hints))
            break

          case 'commands':
            setKnownCommands(message.commands)
            break

          case 'addedCommands':
            setAddedCommands((current) => (sameHints(current, message.hints) ? current : message.hints))
            break

          case 'panelVisibility':
            setShowing(message.showing)
            break

          case 'dockAnchor':
            setDockAnchor(message.anchor)
            break

          // The open tab's sound played, so nobody was looking at it: it lights up like a background one,
          // and stays lit until something is done in it (see the effect over `activeCalling`). A tab that
          // was closed while the sound was on its way has nobody left to call.
          case 'calledAway':
            if (!sessionsRef.current.some((session) => session.id === message.sessionId)) break
            setCalls((current) => ({
              ...current,
              [message.sessionId]: { tone: toneOf(message.sound), at: Date.now() },
            }))
            break

          case 'fontFamilies':
            setFontFamilies(message.families)
            break

          case 'typography': {
            applyTypography(message.monoFamily, message.uiFamily, message.lineHeight)
            setFontInfo({ chosen: message.fontFamily ?? '', console: message.consoleMonoFamily ?? message.monoFamily })
            const chosen = normalizeTextSize(message.textSize)
            // Our own sizes, come back round in the order they were sent - the same care as the
            // indicators': the echo of the first of three presses must not pull the figure back two
            // points while the other two are on their way. Anything else is the other window, or a
            // change of font in the IDE, and that is taken as it stands.
            const ours = textSizeSent.current.indexOf(chosen)
            textSizeSent.current = ours >= 0 ? textSizeSent.current.slice(ours + 1) : []
            setTextSizeState((current) => ({
              chosen: ours >= 0 ? current.chosen : chosen,
              console: message.consoleSize ?? current.console,
            }))
            break
          }

          case 'theme':
            setThemeState({ choice: normalizeThemeChoice(message.theme), ideDark: message.ideDark })
            break

          case 'statistics': {
            const { type: _type, seq: _seq, at: _at, ...figures } = message
            setStatistics(figures)
            break
          }

          case 'usage':
            // Folded rather than replaced whole, and by the same rules as on the phone - see mergeUsage.
            // Into the account it names, so two accounts running at once do not mix their windows.
            setUsageBook((current) => mergeUsageBook(current, message))
            break

          /** Which account a tab runs on - live state, like the effort beside it. */
          case 'turnStopped':
            feed({ session: message.sessionId, action: { kind: 'stoppedForAccount' } })
            break

          // When the IDE carries this tab on by itself after a limit, or that it no longer will (see CarryOnRow).
          case 'carryOnWait':
            feed({ session: message.sessionId, action: { kind: 'carryOnWait', at: message.until, guess: message.guess } })
            break

          case 'account':
            setTabAccounts((current) => ({ ...current, [message.sessionId]: message.accountId }))
            break

          case 'accounts':
            setAccounts({
              accounts: message.accounts,
              capability: message.capability,
              current: message.current,
              pending: message.pending === true,
            })
            // An answer has arrived, so whatever the previous request had to say is spent.
            setAccountNote('')
            break

          case 'accountOutcome':
            setAccountNote(message.code)
            // A Claude Design sign-in asked for from the input field has no screen to be answered on - see
            // designAsked.
            if (designAsked.current) {
              designAsked.current = false
              setSideMenu({ open: true, screen: 'accounts' })
            }
            break

          case 'feedbackLog':
            setFeedbackReport(message.text)
            break

          case 'permission':
            feed({
              session: message.sessionId,
              action: {
                kind: 'permission',
                id: message.id,
                target: message.target,
                command: message.command,
                mode: message.mode,
                reason: message.reason,
                rememberable: message.rememberable,
                taskId: message.agentId,
              },
            })
            break

          case 'auth':
            setAuth({
              installed: message.installed,
              loggedIn: message.loggedIn,
              email: message.email,
              plan: message.plan,
              executablePath: message.executablePath,
              searched: message.searched,
            })
            if (message.loggedIn) setLoginWaiting(false)
            // The login fell away by itself: until one signs in again the agent answers any request with
            // a brush-off about /login, and that is worth noticing at once rather than after three useless
            // answers. About one's own sign-out and about the very first answer (when there is no previous
            // state yet) we stay silent. About a lost login the panel speaks by itself, with a whole login
            // screen: for whoever is looking at it a sound adds nothing here.
            if (
              !message.loggedIn &&
              wasLoggedIn.current === true &&
              Date.now() - signedOutAt.current > SIGN_OUT_GRACE_MS
            ) {
              alert('trouble', activeRef.current)
            }
            if (message.loggedIn) signedOutAt.current = 0
            wasLoggedIn.current = message.loggedIn
            break

          // No terminal, no sign-in: the waiting is called off along with saying why, or the screen
          // would go on promising that it closes by itself.
          case 'authProblem':
            setLoginWaiting(false)
            setLoginProblem(message.code)
            break

          /**
           * What a new tab starts with, changed somewhere else - another window of this machine, a pick
           * in a tab, an account switched to, or the screen in this one answering back. Machine-wide
           * settings arrive this way rather than only in `init` (see calmColors and customModels), and
           * this one has a second reader beside the screen: the chip over an untouched tab draws itself
           * from the answer it carries.
           */
          case 'newTabDefaults':
            setPrefs((current) => ({
              ...current,
              newTabModel: message.model,
              newTabEffort: message.effort,
              mode: normalizeMode(message.mode),
              model: message.unpinnedModel,
              effort: message.unpinnedEffort || current.effort,
              startingModel: message.startingModel,
              startingEffort: message.startingEffort || current.startingEffort,
            }))
            break

          case 'modeAvailability':
            setBypassAvailable(message.bypassPermissions)
            break

          case 'model':
            // What this answer means for the NEXT tab is the IDE's to say, and it says so with
            // `newTabDefaults` once the pick is remembered - a rejected one is not, a phone's never is,
            // and the account in use decides what the next tab reads it against (see StartingChoice).
            feed({
              // `born` travels on: the shell names a tab's model to a client that has just joined as
              // well as at a birth, and read as a choice that announcement accused a conversation of
              // running on a model nobody picked (see the modelApplied action).
              session: message.sessionId,
              action: {
                kind: 'modelApplied',
                model: message.model,
                error: message.error,
                born: message.born,
                // The pick as the CLI means it: "opus" names no generation, and judged by its name alone a
                // pick of the latest Opus made from Opus 4.8 arrived looking like the agent's swap (see
                // carriesPick).
                resolved: expandModel(catalogueOfTab(message.sessionId), message.model),
              },
            })
            break

          // What the shell says about this conversation, and never about the others: the setting the
          // choice also wrote (see pickEffort) is what the NEXT tab starts on, not what this one runs at.
          case 'effort':
            feed({
              session: message.sessionId,
              action: { kind: 'effortApplied', effort: message.effort },
            })
            break

          case 'fastMode':
            feed({ session: message.sessionId, action: { kind: 'fastModeApplied', on: message.on } })
            break

          case 'mode': {
            // auto is unavailable through nobody's fault and not just this once - it is a property of the
            // model, and there is nowhere to learn it in advance (see ModeAvailability): the only way is to
            // try and look at the refusal. Until the first attempt Shift+Tab and the menu consider it
            // available, so the very first refusal is unavoidable for every new model. After that
            // autoRefusedModels remembers it and neither the menu nor the cycle will land on auto again -
            // and this first, expected refusal we do not show as a red card in the conversation: it is an
            // internal check of what is possible rather than something to read and dismiss by hand.
            const routineAutoRefusal = !message.applied && normalizeMode(message.mode) === 'auto'

            if (!message.applied) {
              if (routineAutoRefusal) {
                // The model of this very tab at the moment of the refusal rather than the active one
                // (one may switch to another tab before the answer comes) - see autoRefusedModels.
                // Resolved by the same formula as in the render (see resolvePanelModel), otherwise
                // "did the agent name a model" would be decided differently in two places.
                const sessionPanel = panelsRef.current[message.sessionId]
                const sessionModels = catalogueOfTab(message.sessionId)
                const refusedModel = resolvePanelModel(sessionPanel ?? {}, sessionModels, sessionPanel?.ownModel ?? prefsRef.current.model)
                setAutoRefusedModels((current) => (current.includes(refusedModel) ? current : [...current, refusedModel]))
              } else {
                setRefusedModes((current) => withRefusedMode(current, message.mode))
              }
            }
            feed({
              session: message.sessionId,
              action: {
                kind: 'modeApplied',
                mode: normalizeMode(message.mode),
                applied: message.applied,
                error: routineAutoRefusal ? undefined : message.error,
              },
            })
            break
          }

          case 'clipboard':
            resolveClipboard(message)
            break

          case 'pasteKeys':
            pasteFromKeys(message.letter)
            break

          // The panel's own keys: the IDE caught the press (see PanelKeys.kt), the page decides what it
          // does - through a ref, because this handler is built once and the strip changes under it.
          case 'panelKey':
            pressPanelKeyRef.current(message.command)
            break

          case 'closedTabs':
            setClosedTabs(message.tabs)
            break

          case 'tabReopened':
            takeReopenedRef.current(message.sessionId, message.panel, message.place)
            break

          case 'panelKeys':
            setPanelKeys(message.keys)
            break

          // Where the shell put something pasted into the panel - whoever pasted it is waiting for the
          // path (see savePastedFile).
          case 'pastedFile':
            resolvePastedFile(message)
            break

          // A picture behind a chip, read by the shell for the preview under the pointer (see imagePreview.ts).
          case 'imagePreview':
            resolveImagePreview(message)
            break

          // A click on a picture opened nothing - the preview over the chip says so (see openPicture).
          case 'pictureUnopened':
            resolvePictureUnopened(message)
            break

          case 'selection':
            // A reference to a piece of a file from the editor: we do not drag the text along, the agent
            // reads the file itself and sees it whole. As a chip both for a path from the project's root
            // and for an absolute one: the input field is no place for a raw path fifty characters long,
            // and the full path travels to the agent either way (see referenceText).
            addToDraft({ kind: 'chip', chip: referenceChip(message) })
            setFocusToken((current) => current + 1)
            break
        }
      }),
    [],
  )

  /**
   * The embedded browser's clipboard on Linux is connected to nothing: what was copied in a code tab never
   * reaches the panel, and the other way round too. The bridge fixes that through the shell - see
   * clipboard.ts.
   */
  useEffect(() => installClipboardBridge(), [])

  /**
   * The subscription lives once while the active tab changes - so we hold it in a ref.
   *
   * Updated right during the render rather than in an effect: the alerts effect is declared above and in
   * the same frame would fire earlier - that is, it would decide whether to sound by the tab that was open
   * before the switch.
   */
  const activeRef = useRef(active)
  activeRef.current = active

  // An open stream belongs to the tab it was opened in: another session almost certainly has no agent
  // with such an id. Without the reset a tab switch could carry an orphaned activeStream into someone
  // else's panel and run into an empty screen with no dropdown and no way back to main.
  useEffect(() => {
    setActiveStream('main')
  }, [active])

  /**
   * The mode is changed by the shell through a control message: the agent applies it to the very next tool
   * calls, and the conversation needs no restart.
   */
  /**
   * The mode of THIS tab, and of no other. The MODE selector and Shift+Tab both come here.
   *
   * prefs.mode is deliberately left alone: it is what new tabs start in, and choosing to spend one tab
   * in plan mode says nothing about the next one. The two used to be the same action, and a single pick
   * quietly became the starting mode in every project and after every restart. Changing that is its own
   * decision now - see [setDefaultMode].
   */
  const setMode = useCallback(
    (next: string) => {
      send({ type: 'setMode', sessionId: active, mode: next })
      dispatchPanel({ session: active, action: { kind: 'modeRequested', mode: next } })
    },
    [active],
  )

  /**
   * What new tabs start in - chosen from the header's menu and nowhere else, so that it never changes by
   * itself. The open tabs are left as they are on purpose: this is a decision about the next tab rather
   * than about the one being worked in, and reaching into a running conversation to apply it would be
   * exactly the surprise this separation removes.
   */
  const setDefaultMode = useCallback((next: string) => {
    send({ type: 'setDefaultMode', mode: next })
    setPrefs((current) => ({ ...current, mode: next }))
  }, [])

  /**
   * And what a new tab starts ON: the model and the effort it is pinned to.
   *
   * The sentinel means "no pin at all" and travels as an empty string - that is how the setting spells it
   * (see LAST_USED in catalog.ts). Set here as well as sent, like every machine-wide preference: the row
   * under the finger has to answer on the press rather than on the round trip, and the IDE's own answer
   * (`newTabDefaults`) follows and agrees.
   *
   * The open tabs are left alone, exactly as the default mode leaves them: this decides how the NEXT
   * conversation begins, and reaching into a running one to apply it would be the surprise the separate
   * screen exists to remove.
   */
  const setDefaultModel = useCallback((next: string) => {
    const pinned = next === LAST_USED ? '' : next
    send({ type: 'setDefaultModel', model: pinned })
    setPrefs((current) => ({ ...current, newTabModel: pinned }))
  }, [])

  const setDefaultEffort = useCallback((next: string) => {
    const pinned = next === LAST_USED ? '' : next
    send({ type: 'setDefaultEffort', effort: pinned })
    setPrefs((current) => ({ ...current, newTabEffort: pinned }))
  }, [])

  /**
   * The mode in force is an optional one (auto/bypass) and has become unavailable in this very tab, while
   * nobody asked the tab anything: auto was chosen under one model, say, and then the model was changed to
   * one where the agent had already rejected it (see autoRefusedModels). It will not right itself - mode's
   * sources (see above) do not recompute it backwards, it simply stands as the last thing requested or
   * inherited from prefs - so we roll back to Ask permissions by the same route it is chosen by hand. The
   * rollback is this tab's alone (see setMode): should the saved default itself be a mode this machine
   * cannot do, every new tab corrects itself the same way on opening, and what to start in stays the
   * person's own answer rather than something the panel quietly rewrote. We leave it alone while an
   * answer to a change is still awaited (pendingMode) - our refusal has not happened yet, we wait for a
   * real one.
   */
  useEffect(() => {
    if (panel.pendingMode) return
    const stale = (mode === 'auto' && !availableModes.auto) || (mode === 'bypassPermissions' && !availableModes.bypass)
    if (stale) setMode('manual')
  }, [mode, availableModes, panel.pendingMode, setMode])

  /** The input field's placement is the shell's choice too: a new start of the IDE begins from it. */
  const setComposerLayout = useCallback((next: ComposerLayout) => {
    send({ type: 'setComposerLayout', layout: next })
    setComposerLayoutState(next)
  }, [])

  /** How a pasted text behaves in the field - kept by the IDE beside the layout, for the same reason. */
  const setPasteCollapse = useCallback((lines: number) => {
    send({ type: 'setPasteCollapse', lines: String(lines) })
    setPasteCollapseState(lines)
    if (lines !== PASTE_COLLAPSE_NEVER) setPasteCollapseLast(lines)
  }, [])

  /** And which key sends it - the third setting the field itself is made of. */
  const setSendKey = useCallback((key: SendKey) => {
    send({ type: 'setSendKey', key })
    setSendKeyState(key)
  }, [])

  /**
   * Which of Claude Code's settings layers this project loads.
   *
   * Applied here at once and sent: the IDE answers with a `settingSources` of its own, and waiting for
   * it would leave the tick standing on the old option under the finger. What the answer does bring is
   * the repository's names read again - the choice does not change them, but the file may have.
   */
  const setSettingSources = useCallback((value: string) => {
    const chosen = normalizeSettingSources(value)
    send({ type: 'setSettingSources', value: chosen })
    setSettingSourcesState(chosen)
  }, [])

  /**
   * One of Claude Code's own settings changed, by the CLI itself (see ClaudeConfigDesk). Shown changed at
   * once, the way a switch has to answer a press; the IDE answers with the files read again a few seconds
   * later, and that answer - not this guess - is what stays on the screen.
   */
  const setClaudeConfigValue = useCallback((key: string, value: string) => {
    if (claudeConfigPendingRef.current !== null) return

    setClaudeConfigPending(key)
    setClaudeConfigFailures((current) => {
      const next = { ...current }
      delete next[key]
      return next
    })
    setClaudeConfigState((current) => ({
      ...current,
      settings: current.settings.map((setting) => (setting.key === key ? { ...setting, value } : setting)),
    }))
    send({ type: 'setClaudeConfig', key, value })
  }, [])

  /** The screen `/config` opens - declared up here because the command runs from [runLocal]. */
  const openClaudeConfig = useCallback(() => {
    setMenu(null)
    setSideMenu({ open: true, screen: 'claudeConfig' })
  }, [])

  /**
   * The screen behind the warning row in the feed - opened from the row itself.
   *
   * A stable function, like the sign-in offer beside it: a fresh closure in a memoized card's props
   * would undo the memo on every card of the feed (see ItemView).
   */
  const openSettingSources = useCallback(() => {
    setSideMenu({ open: true, screen: 'settingSources' })
  }, [])

  /**
   * The files a turn changed, put back by the IDE (see ChangesRow and ChangeRevert) - or brought back after that.
   * Nothing asks first, the whole list included: every revert has its way back on the same row. What came of it
   * arrives as changesReverted, to every window.
   */

  /**
   * The project's folder as the IDE names it - the list of changed files shows a file inside it from there,
   * and any other in full. The IDE's word rather than the agent's working directory: a tab learns that only
   * when its process says it, and until then every path on its list stood in full.
   */
  const [projectRoot, setProjectRoot] = useState<string | undefined>(undefined)

  const sendRevert = useCallback((session: string, id: string, files: FileChange[], restore = false) => {
    const asked = files.flatMap((file) => (file.edits ? [{ path: file.path, edits: file.edits }] : []))
    if (asked.length > 0) send({ type: 'revertChanges', sessionId: session, id, files: asked, ...(restore ? { restore } : {}) })
  }, [])

  const revertChanges = useCallback<RevertChanges>(
    (id, files, restore) => sendRevert(active, id, files, restore),
    [active, sendRevert],
  )

  /** The lists sent and not yet heard back - see the 'indicators' case above. */
  const indicatorsSent = useRef<HiddenIndicators[]>([])

  /**
   * One indicator switched on or off. Applied here at once and sent whole: the IDE keeps the list and
   * tells every window, but the switch under the finger must move on the press rather than on the trip.
   */
  const toggleShownIndicator = useCallback(
    (id: IndicatorId) => {
      const hidden = toggleIndicator(hiddenIndicators, id)
      indicatorsSent.current = [...indicatorsSent.current, hidden]
      send({ type: 'setHiddenIndicators', hidden: [...hidden] })
      setHiddenIndicatorsState(hidden)
    },
    [hiddenIndicators],
  )

  /**
   * The theme, chosen in the settings. Applied here at once and sent: the IDE tells every window, this
   * one included, but the panel under the pointer must turn on the press rather than on the round trip.
   * Until the IDE has spoken the IDE is taken for dark - the only case is the harness, which says it at
   * once anyway.
   */
  const setTheme = useCallback((choice: ThemeChoice) => {
    send({ type: 'setTheme', theme: choice })
    setThemeState((current) => ({ choice, ideDark: current?.ideDark ?? true }))
  }, [])

  /** The sizes sent and not yet heard back, and the one waiting to be sent - see setTextSize. */
  const textSizeSent = useRef<number[]>([])
  const textSizeTimer = useRef<number | undefined>(undefined)
  const textSizePending = useRef<number | undefined>(undefined)

  /**
   * The panel's own text size, or TEXT_SIZE_FOLLOW for the console's.
   *
   * The figure changes at once and the size is sent once the presses stop (TEXT_SIZE_SAVE_DELAY_MS): the
   * IDE zooms the page on it, and a page zooming between two presses moves the button from under the
   * second one.
   */
  const setTextSize = useCallback((size: number) => {
    const chosen = normalizeTextSize(size)
    setTextSizeState((current) => ({ ...current, chosen }))

    textSizePending.current = chosen
    window.clearTimeout(textSizeTimer.current)
    textSizeTimer.current = window.setTimeout(() => {
      textSizeTimer.current = undefined
      textSizePending.current = undefined
      textSizeSent.current = [...textSizeSent.current, chosen]
      send({ type: 'setTextSize', size: chosen })
    }, TEXT_SIZE_SAVE_DELAY_MS)
  }, [])

  // The same flush as the sliders' below: a size pressed in the last moment before a reload is a size
  // that was set, and it must not come back as it was.
  useEffect(() => {
    const flush = () => {
      if (textSizeTimer.current === undefined || textSizePending.current === undefined) return
      window.clearTimeout(textSizeTimer.current)
      textSizeTimer.current = undefined
      send({ type: 'setTextSize', size: textSizePending.current })
      textSizePending.current = undefined
    }

    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [])

  /**
   * The panel's own font, or the console's again for an empty one - drawn here at once, and every window is
   * told: the IDE answers with a typography of its own, the same as for the size.
   */
  const setFontFamily = useCallback(
    (font: string) => {
      const next = font.trim()
      applyTypography(next || fontInfo.console, '', 0)
      setFontInfo((current) => ({ ...current, chosen: next }))
      send({ type: 'setFontFamily', font: next })
    },
    [fontInfo.console],
  )

  /** Whether the tabs come back after a restart - applied here at once, and every window is told. */
  const setRestoreTabs = useCallback((on: boolean) => {
    send({ type: 'setRestoreTabs', on })
    setRestoreTabsState(on)
  }, [])

  /** Whether a message carries what the editor shows - applied here at once, and every window is told. */
  const setShareEditor = useCallback((on: boolean) => {
    send({ type: 'setShareEditor', on })
    setShareEditorState(on)
  }, [])

  // Every tab's one-message exception was to the setting as it stood (see EditorOnce). Changed - from the
  // chip's menu, the settings, another window - it leaves them meaning the opposite of what was asked: "not
  // with this one" under a setting that now sends nothing would be the one message that goes with it.
  useEffect(() => {
    setEditorOnce({})
  }, [shareEditor])

  /**
   * The conversation on screen, told to the IDE for the right-click menu to offer its id (see
   * PanelContextMenu.kt) - on every change of tab or of its conversation, since the menu is built by the
   * browser on a thread of its own and cannot wait to ask. With the words for the entry: the browser draws it.
   */
  const menuConversation = isPanelTab(active) ? undefined : panel.sessionId
  const copySessionWords = t.feed.session.copyId
  useEffect(() => {
    send({ type: 'sessionMenu', conversationId: menuConversation ?? null, label: copySessionWords })
  }, [menuConversation, copySessionWords])

  /** Whether the text fields check spelling - applied here at once, and every window is told. */
  const setSpellcheck = useCallback((on: boolean) => {
    send({ type: 'setSpellcheck', on })
    setSpellcheckState(on)
  }, [])

  /** Whether the feed has its timeline - applied here at once, and every window is told. */
  const setTimeline = useCallback((on: boolean) => {
    send({ type: 'setTimeline', on })
    setTimelineState(on)
  }, [])

  /**
   * The spell check, for every text field of the panel at once: the attribute on the document's root is
   * inherited by each field that does not say otherwise, and the ones that do say "false" are the fields for
   * names, paths and keys, where an underline is never wanted. Removed rather than set to "true" when on, so
   * the browser's own default holds, and on the root rather than on the input field alone because the
   * same person writes the answer to a question, a scenario and the improve-prompt text too.
   *
   * The browser drops the underlines already drawn when the attribute changes, so switching it off clears
   * a field mid-sentence rather than at the next word.
   */
  useEffect(() => {
    if (spellcheck) document.documentElement.removeAttribute('spellcheck')
    else document.documentElement.setAttribute('spellcheck', 'false')
  }, [spellcheck])

  /** The deferred write of the gauges' colour, and the last figure sent - see setCalmColors. */
  const calmSaveTimer = useRef<number | undefined>(undefined)
  const calmSent = useRef<number | undefined>(undefined)

  /**
   * How much colour the gauges keep, kept by the IDE beside the settings above.
   *
   * Set here as well as sent, like every other machine-wide preference: the IDE answers by telling every
   * window (see setCalmColors in ClaudePanel), but the gauges under the finger must move on the drag
   * rather than on the round trip.
   *
   * And written a little later, like the volume slider beside it: the range fires on every per cent, so
   * one drag would be a hundred trips to the IDE's settings and a hundred broadcasts to every window and
   * every phone on the line.
   */
  const setCalmColors = useCallback((vivid: number) => {
    setCalmVividState(vivid)

    window.clearTimeout(calmSaveTimer.current)
    calmSaveTimer.current = window.setTimeout(() => {
      calmSaveTimer.current = undefined
      calmSent.current = vivid
      send({ type: 'setCalmColors', vivid })
    }, SLIDER_SAVE_DELAY_MS)
  }, [])

  /**
   * The deferred write is flushed before the page disappears - the same reason as for the sounds above:
   * otherwise the last quarter second of dragging is lost on every reload, and the setting comes back as
   * it was while looking as though it had been set.
   */
  useEffect(() => {
    const flush = () => {
      if (calmSaveTimer.current === undefined) return
      window.clearTimeout(calmSaveTimer.current)
      calmSaveTimer.current = undefined
      send({ type: 'setCalmColors', vivid: calmVivid })
    }

    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [calmVivid])

  /**
   * The hand-added models, kept by the IDE beside the settings above and set here as well for the same
   * reason: the row the finger just pressed has to answer before the round trip does.
   */
  const setCustomModels = useCallback(
    (models: string[]) => {
      send({ type: 'setCustomModels', models })
      setCustomModelsState(models)

      // A model taken off the list stops being the pin behind "New chats", exactly as it stops being one
      // in the IDE (see setCustomModels in ClaudePanel) - the row on that screen answers on the press, as
      // every pin does. What an untouched tab is drawn by follows from the IDE's answer (see
      // newTabDefaults): it clears the account's memory and the last pick there too. Only what was on
      // THIS list is touched - a model out of the CLI's own catalogue is none of its business.
      const gone = customModels.filter((name) => !models.includes(name))
      if (gone.includes(prefs.newTabModel)) setPrefs((current) => ({ ...current, newTabModel: '' }))
    },
    [customModels, prefs.newTabModel],
  )

  /**
   * The decision on a plan card - one point for both buttons: it marks the plan decided (after that the
   * card is not drawn, see Feed) and answers the agent, which stands at this very place.
   *
   * The panel does not choose the mode here itself - that is the shell's business (see
   * ClaudePanel.decidePlan): an approval switches the conversation into bypass so that the plan's further
   * steps do not ask for permission one by one; the new mode arrives as an ordinary system event, as it
   * does with a manual choice.
   */
  const decidePlan = useCallback(
    (itemId: string, decision: 'approve' | 'keepPlanning', message?: string) => {
      cards.decidePlan(itemId, decision)
      send({ type: 'planDecision', sessionId: active, id: itemId, decision, message })
    },
    [cards, active],
  )

  /**
   * Everything that travels into the feed lives as one and the same reference from render to render.
   * Otherwise the cards would be repainted anew on every frame of a typing answer: to React a new function
   * in the props is as good a reason as new text (see Feed).
   */
  const attachFeed = useCallback((element: HTMLElement | null) => {
    feedRef.current = element
  }, [])

  const openLink = useCallback((url: string) => send({ type: 'openExternal', url }), [])

  /**
   * A path named in the feed, opened in the editor beside the panel.
   *
   * Handed down through a context rather than through the props of every card between here and the leaf
   * that draws the path (see useOpenFile). It exists at the desk and nowhere else: on the phone the same
   * feed shows the same paths, and there is no editor there to open them in.
   */
  /**
   * What the project has, for the same leaves: a name the list answers for is a link whatever its shape
   * (see KnownFiles). The list is the one the "@" hint is drawn from, rebuilt only when the shell sends a
   * new one - the feed repaints on every chunk of an answer, and the lookup must not.
   */
  const known = useMemo(() => knownFiles(files), [files])

  /** Paths a press found no file at - see MissingFilesContext. */
  const [missingFiles, setMissingFiles] = useState<ReadonlySet<string>>(new Set())

  const openFile = useCallback((request: OpenFileRequest) => {
    // Pressed again, the disk answers again: the file may be back.
    setMissingFiles((current) => {
      if (!current.has(request.path)) return current
      const next = new Set(current)
      next.delete(request.path)
      return next
    })
    send({ type: 'openFile', ...request })
  }, [])

  /**
   * What the fleet's agents said, for the lines that show them (see useAgentTranscript).
   *
   * Kept by agent rather than by tab: the identifier is the CLI's own and unique across the machine, so
   * a card read again - in this tab, in another one, after the workflow has long finished - is answered
   * out of what was already read. Asked for one line at a time and never in advance: a fleet of forty
   * holds forty transcripts of a megabyte each, and what is worth reading is the one somebody opened.
   */
  const [agentTranscripts, setAgentTranscripts] = useState<Record<string, AgentTranscript>>({})

  /**
   * The agent whose window is open over the output area, named by where it stands - see OpenedAgent.
   *
   * By the tab as well, like the search capsule beside it: a window opened in one conversation has no
   * business standing over another, and the numbers a card is named by start again in every feed.
   */
  const [openedAgent, setOpenedAgent] = useState<OpenedAgent | undefined>(undefined)

  const openAgent = useCallback(
    (card: string, index: number) => setOpenedAgent({ session: active, card, index }),
    [active],
  )

  const closeAgent = useCallback(() => setOpenedAgent(undefined), [])

  const shownAgent = useMemo(
    () => openedAgentOf(panel.items, openedAgent?.session === active ? openedAgent : undefined),
    [panel.items, openedAgent, active],
  )

  const transcripts = useMemo<AgentTranscripts>(
    () => ({
      of: (agentId: string) => agentTranscripts[agentId],
      request: (agentId: string, state: string) => {
        const known = agentTranscripts[agentId]
        // Not while an answer is on its way, and not twice for the same state of the same agent: the
        // caller's effect re-runs on every answer that arrives for anybody (see AgentLine).
        if (known && (known.state === 'loading' || known.of === state)) return
        setAgentTranscripts((current) => ({
          ...current,
          [agentId]: { ...current[agentId], state: 'loading', of: state },
        }))
        send({ type: 'agentTranscript', sessionId: active, agentId })
      },
    }),
    [agentTranscripts, active],
  )

  const dismissError = useCallback(
    (id: string) => dispatchPanel({ session: active, action: { kind: 'dismissError', id } }),
    [active],
  )

  /**
   * Pin a message over the conversation, or take the pin off - see feed/pins.ts.
   *
   * Through the tab's own state rather than a state of App's own: the pins belong to a conversation, they
   * are gone when it is, and the numbers they name start over when its feed is replayed afresh (see
   * PanelState.pins).
   */
  const togglePinned = useCallback(
    (id: string) => {
      send({ type: 'stat', kind: 'feature', id: 'pin' })
      dispatchPanel({ session: active, action: { kind: 'pin', id } })
    },
    [active],
  )

  /**
   * The question was dismissed without choosing a single option: the person will say it in their own words.
   * To the agent that travels as a refusal to its call - by the same route as a "deny" on a permission
   * request: the turn goes on while the question stops holding the panel. Staying silent is not an option -
   * the agent would go on waiting for a choice.
   */
  const dismissAsk = useCallback(
    (itemId: string) => {
      cards.answerAsk(itemId)
      forgetAskDraft(active, itemId)
      send({ type: 'askDismiss', sessionId: active, id: itemId })
    },
    [cards, active, forgetAskDraft],
  )

  /**
   * The answer to the agent's question returns through the very tool call that asked it: the turn stands
   * precisely on it and carries on from the same place rather than starting anew with the next message.
   *
   * Unless there is no turn left to stand on it - a conversation abandoned on a question and opened
   * again from the history (see revivedAsk in build.ts). Then the very same answer travels as an
   * ordinary message, which is what the shell does with it when nobody is waiting (see answerAsk in
   * SessionPermissions).
   *
   * Into the feed the answer goes as the person's own line - otherwise the conversation would keep a
   * question with not a trace of an answer to it - but it is not drawn here: the IDE echoes it to every
   * screen, this one included (see promptEcho). Only the IDE knows whether this answer was taken, rather
   * than one given on a phone a moment earlier, and whether it went into the turn or began one.
   */
  const sendAnswers = useCallback(
    (itemId: string, answers: { question: string; answer: string }[]) => {
      // The answer goes under the feed, as a message does (see submit).
      feedNavigation.current?.giveUp()
      // Marked answered either way - otherwise a card without a single question (from an empty or broken
      // tool call, say) cannot be closed at all: there is nothing to send, and the button would then do
      // nothing forever.
      cards.answerAsk(itemId)
      forgetAskDraft(active, itemId)

      // The pairs, and the same as text for when nobody is left to wait for them - one shape for the desk
      // and the phone (see askReply).
      const reply = askReply(answers)
      if (reply.answered.length === 0) return

      send({
        type: 'askAnswer',
        sessionId: active,
        id: itemId,
        answers: reply.answers,
        text: reply.text,
        tokens: reply.tokens,
      })
    },
    [cards, active, forgetAskDraft],
  )

  const decidePermission = useCallback(
    (id: string, decision: 'once' | 'always' | 'deny') => {
      send({ type: 'permissionDecision', id, decision })
      dispatchPanel({ session: active, action: { kind: 'permissionResolved', id, decision } })
    },
    [active],
  )

  // Shift+Tab drives around the circle of modes - the same habit and the same circle as in a terminal.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // A key an input method is assembling a character out of belongs to it rather than to the panel:
      // Escape throws the half-typed character away and Tab walks the candidate list, and neither is a
      // "stop the agent" or a "change the mode". The field dims its own Escape (see Composer), but Tab it
      // never sees - this handler is the only guard for it. Reads the flag off the event, so nothing here
      // can stay raised after a composition that ended with the focus elsewhere.
      if (event.isComposing) return

      // The developer tools live on a key rather than on a button: they are not worth room in the header,
      // and without them the panel cannot be debugged.
      if (event.code === 'KeyD' && event.shiftKey && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        send({ type: 'openDevTools' })
        return
      }

      // Escape = Stop while the agent genuinely works - the same gesture as in a terminal (Ctrl+C) and
      // the same honesty about the status as the button itself: we do not put up a "free" of our own but
      // wait for a real event. Composer dims this event itself (stopPropagation) while Escape is busy with
      // its own business - closing the command or file hint - so it reaches here only when there is
      // nothing left to close above.
      if (event.key === 'Escape') {
        // A dictation started from the button is thrown away first: it is the newer thing on screen, and
        // the words nobody wants must not land in the field while the agent is being stopped. One started
        // from a hotkey never reaches here - the IDE takes that Escape for itself (see HotkeyEngine).
        if (voiceRunRef.current !== 'idle') {
          event.preventDefault()
          send({ type: 'voiceCancel' })
          return
        }

        // An open side-question card is closed before anything is stopped: it was asked precisely so as
        // not to stop the agent, and the key that dismisses it must not do the very thing it avoided.
        if (sideThreadsRef.current[active]?.open) {
          event.preventDefault()
          sideStep(active, { kind: 'hide' })
          return
        }

        if (!running) return
        event.preventDefault()
        send({ type: 'stop', sessionId: active })
        dispatchPanel({ session: active, action: { kind: 'stopRequested' } })
        return
      }

      // The search, by the key every application opens its search with. By the key's position first, as
      // the developer tools above: under a Cyrillic layout the same key types another letter, and a
      // shortcut read off the letter did not open the search at all for two of the panel's ten languages.
      // The letter is still honoured for the layouts that keep it somewhere else (Dvorak puts F where
      // QWERTY has Y).
      if ((event.code === 'KeyF' || event.key === 'f' || event.key === 'F') && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
        event.preventDefault()
        setSearch((current) => ({ ...current, open: true }))
        return
      }

      if (event.key !== 'Tab' || !event.shiftKey) return

      event.preventDefault()
      setMode(nextMode(mode, availableModes))
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mode, availableModes, setMode, running, active, sideStep])

  /**
   * A fork: the agent carries on in a new conversation, and the original stays as it was.
   *
   * Three doors lead here. The fork button on the right of the header and `/fork` fork the conversation whole. A selection's
   * "Fork from here" forks it up to the turn the selection is in, and the selection travels as a quote above
   * the input field (not editable, and not cluttering the field). The rewind dialog's "In a new tab" forks it
   * up to before a message of the person's, and that message goes into the fork's field to be said again.
   *
   * [point.before] is the message the fork stops short of (see ForkOrigin.resolve in the plugin) - absent, the
   * whole conversation. The fork's seam says which of the two it carries, so a fork that could not be cut where
   * asked is never mistaken for one that was (see feed/rewind.ts, forkPointAfter). [point.from] is the tab
   * forked - the one on screen unless said: the button stands on every tab (see Header.onFork). [point.code]
   * puts the code back in that tab as well (see rewindInFork).
   */
  const fork = useCallback(
    (
      quote = '',
      point: { before?: string; tokens?: UserToken[]; quotes?: string[]; from?: string; code?: boolean } = {},
    ) => {
      // An instant guess from the quote itself is already more meaningful than a generic "fork N"; the
      // first message in the fork replaces it with the LLM's answer (see sessionTitle).
      const short = deriveSessionTitle(quote, 48)
      const id = `branch-${Date.now()}`
      const parentId = point.from ?? active
      const parent = sessions.find((session) => session.id === parentId)

      // A fork stays in its conversation's group - and a fork of a fork too. That way one subject's tabs
      // hold together and differ from other people's at a glance.
      const groupId = parent?.groupId ?? MAIN_SESSION
      const depth = (parent?.depth ?? 0) + 1
      const inGroup = sessions.filter((session) => session.groupId === groupId).length

      setSessions((current) => {
        const next = [...current]
        // Placed right after its group's last tab rather than at the list's end.
        const lastOfGroup = next.map((session) => session.groupId).lastIndexOf(groupId)
        next.splice(lastOfGroup + 1, 0, {
          id,
          title: short || `fork ${inGroup}`,
          state: 'idle',
          groupId,
          depth,
          titleSource: short ? 'heuristic' : 'default',
        })
        return next
      })

      send({
        type: 'newSession',
        kind: 'branch',
        sessionId: id,
        parentId,
        title: short,
        quote,
        ...(point.before ? { before: point.before } : {}),
        ...(point.before && point.code ? { code: true } : {}),
      })

      if (quote) {
        setDrafts((current) => ({
          ...current,
          [id]: { ...EMPTY_DRAFT, quotes: [{ id: `q-${Date.now()}`, text: quote }] },
        }))
      }
      // The message the fork stops short of, back in a field - this fork's - to be said again there. Into the
      // draft directly: the fork's field is not on screen yet, and that is all the reuse road would do with a
      // tab off screen (see applyTokens).
      const carried = point.tokens
      if (carried) {
        setDrafts((current) => ({
          ...current,
          [id]: {
            ...EMPTY_DRAFT,
            tokens: reusableMessage({ tokens: carried }).tokens,
            quotes: (point.quotes ?? []).map((text, index) => ({ id: `r-${Date.now()}-${index}`, text })),
          },
        }))
      }

      // The fork's mark is not drawn here: the IDE plays what the fork carries into its tab and puts the seam
      // under it, where the fork's own part begins (see ClaudeSessionHub.replayFork). Drawn here, it would
      // stand on top of the history it is meant to close.

      /**
       * The context gauge starts where the parent's stands: a fork carries its parent's whole transcript,
       * so the window it occupies is the parent's window, from the very first second and before a single
       * message is sent.
       *
       * Left to work it out for itself, the new tab knew neither figure - not how much is taken and not
       * how large the window is - and fell back to the shared guess of two hundred thousand. On a
       * conversation of any size that guess is smaller than what the fork actually inherited, and the
       * meter opened at a red 100% (see contextOf). The exact figure from the CLI arrives at the end of
       * this tab's first turn and replaces this one; until then the parent's is the truest there is.
       */
      const parentPanel = parent ? panelsRef.current[parent.id] : undefined
      const inherited = parentPanel?.context
      if (inherited && inherited.max > 0) {
        dispatchPanel({
          session: id,
          action: { kind: 'context', used: inherited.used, max: inherited.max },
        })
      }

      /**
       * The selectors say what this tab runs on from the first second, and a fork runs on what its parent
       * runs on (see ClaudeSessions.branchFrom, which starts the process on exactly these).
       *
       * Without it the chips under a fresh fork showed the machine's saved default - that is, a choice
       * made in some other tab - until the fork's process came up and named the truth in its `system/init`.
       * The effort needs nothing here: the shell announces it as the conversation is born (see onBorn),
       * which is the only route it has at all.
       */
      if (parentPanel?.model) {
        // As a fact about the fork rather than as a pick made in it: nobody chose anything here, and the
        // parent's model is simply what this tab came up on (see the modelApplied action).
        dispatchPanel({ session: id, action: { kind: 'modelApplied', model: parentPanel.model, born: true } })
      }
      if (parentPanel?.permissionMode) {
        dispatchPanel({
          session: id,
          action: { kind: 'modeApplied', mode: parentPanel.permissionMode, applied: true },
        })
      }

      setActive(id)
      setFocusToken((current) => current + 1)
    },
    [active, sessions],
  )

  /** A tab's whole conversation, forked - the button on the right of the header (see Header). */
  const forkWhole = useCallback((sessionId: string) => fork('', { from: sessionId }), [fork])

  /**
   * The rewind dialog's "In a new tab": the same cut, made in a fork, while this tab stays as it is. The code
   * part, when it was chosen, is put back here all the same - the files are one for both tabs - by the IDE on
   * the same command (see `code` of newSession).
   */
  const rewindInFork = useCallback(() => {
    const current = rewindingRef.current
    if (!current?.item.uuid || current.working) return

    setRewinding(null)
    fork('', {
      before: current.item.uuid,
      tokens: current.item.tokens,
      quotes: current.item.quotes,
      from: current.session,
      code: forkTakesCode(current.choice, current.code),
    })
  }, [fork])

  /**
   * A new tab from scratch - both the ordinary one from the "+" button and the single one that greets the
   * user after they have closed every one of them.
   *
   * The keyboard goes to the new tab's field at once, as it does after a fork. A new tab is opened to be
   * written into, and left where the click put it the focus stayed on the "+" itself - so the first space
   * of the first sentence pressed the button again and opened a second tab (reported as "an 'n' creates a
   * new tab": the sentence began with "Can").
   */
  const startSession = useCallback((id: string) => {
    setSessions((current) => [
      ...current,
      { id, title: defaultTitle(id), state: 'idle', groupId: id, depth: 0, titleSource: 'default' },
    ])
    setActive(id)
    setFocusToken((current) => current + 1)
    // Without a name rather than with the stand-in this screen draws: a non-empty title is what the shell
    // reads as "somebody has already named this tab" (see SessionRegistry.open), and a tab marked as named
    // is never renamed by its first message afterwards - neither by the guess made here nor by the model's
    // own answer. The phone has always sent an empty one for exactly this reason (see mobile/App.tsx).
    send({ type: 'newSession', kind: 'main', sessionId: id, title: '' })
  }, [])

  /**
   * The strip's new order after a drag - see moveTab, which decides it for conversations and for the
   * statistics alike.
   *
   * The shell hears only about the conversations, and only when their order really changed: it keeps that
   * list and nothing else, while the statistics standing before or after a neighbour is this screen's own
   * business (there is one panel per IDE window, and the tab is a tab of that panel).
   */
  const reorderGroups = useCallback(
    (groupId: string, beforeGroupId: string | null) => {
      // From the ref rather than the state, like the other two writers: it leads the state by a step,
      // and a reorder computed from a strip a tab was just added to would put the tab back.
      const moved = moveTab(sessions, panelTabsRef.current, groupId, beforeGroupId)

      setSessions(moved.sessions)
      applyPanelTabs(moved.panels)

      if (moved.shell) {
        // The order lives on the shell's side too: it is what a second client lists the tabs in.
        send({
          type: 'reorderGroups',
          groupId: moved.shell.groupId,
          ...(moved.shell.beforeGroupId ? { beforeGroupId: moved.shell.beforeGroupId } : {}),
        })
      }
    },
    [sessions, panelTabs],
  )

  /**
   * A fork rearranged inside its own group - the other half of the same gesture (see moveWithinGroup).
   *
   * The shell hears about it for the same reason it hears about the groups: it keeps the order the tabs
   * are listed in, and a second client reads that list rather than building one of its own.
   */
  const reorderTabs = useCallback(
    (sessionId: string, beforeSessionId: string | null) => {
      const moved = moveWithinGroup(sessions, sessionId, beforeSessionId)
      if (moved === sessions) return

      setSessions(moved)
      send({
        type: 'reorderTabs',
        sessionId,
        ...(beforeSessionId ? { beforeSessionId } : {}),
      })
    },
    [sessions],
  )

  /**
   * A name the person typed into a tab - see TabNameField in Header. Put on the strip at once, as a guessed
   * name is (see submit): the shell answers with the same list a moment later, and waiting for it would
   * leave the old name standing under the hand that has just replaced it. Which name wins is the shell's
   * to decide (see SessionRegistry.rename) - this one outranks every other there, so the answer agrees.
   */
  /** The tab whose name is being typed - see Header's `naming`. */
  const [namingTab, setNamingTab] = useState<string | null>(null)

  const nameSession = useCallback((id: string, title: string) => {
    setSessions((current) =>
      current.map((session) => (session.id === id ? { ...session, title, titleSource: 'user' } : session)),
    )
    send({ type: 'nameSession', sessionId: id, title })
  }, [])

  /**
   * A past conversation opens in the tab named here - the one on screen when there is nothing in it to
   * lose, a tab of its own otherwise (see [resume], which decides which).
   *
   * The name travels with the request rather than being set here alone. Resuming drops the tab's own
   * name on the shell's side - it describes a conversation no longer in it - and the list of tabs comes
   * straight back from there, so a name written only into this screen's copy lived until that answer and
   * no longer: a tab opened from the history sat called "New chat" until somebody wrote into it.
   */
  const openResumed = useCallback(
    (entry: HistoryEntry, target: string, wasScenarioHead = false) => {
      const { title, titleSource } = resumedTitle(entry.title, entry.titleSource)

      setSideMenu({ open: false, screen: 'menu' })
      setSessions((current) =>
        current.some((session) => session.id === target)
          ? current.map((session) => (session.id === target ? { ...session, title, titleSource } : session))
          : [...current, { id: target, title, state: 'idle', groupId: target, depth: 0, titleSource }],
      )
      setActive(target)

      /**
       * Everything the panel remembered about this tab is about a conversation no longer in it: the feed,
       * the subagent chips, the bash-mode command output, the deferred messages, the snapshot for the
       * sound alerts. Leaving any of it means mixing it into the replay of someone else's conversation
       * about to arrive on top.
       */
      forgetFeed(target)
      // The tab holds this conversation from now on - said here rather than waited for from the process,
      // which is what makes a second press on the same row find it (see tabHolding).
      dispatchPanel({ session: target, action: { kind: 'resumed', conversationId: entry.id } })
      setActiveStream('main')
      forgetShellCommands(target)
      forgetSide(target)
      setShellRuns((current) => ({ ...current, [target]: [] }))

      send({
        type: 'resumeSession',
        sessionId: target,
        conversationId: entry.id,
        title,
        titleSource,
        // What the conversation used to be - known here and nowhere else (see the message's own note).
        wasScenarioHead,
      })
    },
    [forgetFeed],
  )

  /**
   * Which tab a conversation chosen from the history opens in.
   *
   * The tab on screen when it is untouched - an empty feed and an empty field - and a tab of its own
   * otherwise. Both halves of that are the point. Reusing an untouched tab is what people expect from a
   * history: they closed everything, or pressed "+", and picking a conversation there should not leave a
   * blank tab behind. And a tab with anything in it is somebody's work - a running turn, an answer worth
   * rereading, or a request half typed into the field - which opening a past conversation would end
   * without asking.
   *
   * It used to be the tab on screen either way, with a question over a busy one whose only two answers
   * were "cancel" and "kill the turn". The question is gone: there is nothing to weigh when the other
   * answer costs nothing.
   */
  const resume = useCallback(
    (entry: HistoryEntry, wasScenarioHead = false) => {
      // Already open somewhere - then this press is "take me there": the tab comes to the front and
      // nothing is replayed. In the tab on screen that is simply closing the menu.
      const open = tabHolding(entry.id, sessions, (tab) => panelsRef.current[tab]?.sessionId)

      // Either way the keyboard goes with it, as with a tab picked on the strip (see pickTab): every road
      // here is a press - the history, a hit of the search, the name in a fork's seam, a run's chat.
      setFocusToken((current) => current + 1)

      if (open) {
        setActive(open)
        setSideMenu({ open: false, screen: 'menu' })
        return open
      }

      // What is on screen may not be a conversation at all - the statistics, the scenarios hub and a run
      // being watched are tabs of the strip too, and none of them has an input field (see
      // tabTakesConversation, which is where the reasoning lives).
      const onConversation = tabTakesConversation(active, sessions)
      const untouched =
        onConversation &&
        isUntouchedTab({
          panel: panelsRef.current[active],
          draft: draftsRef.current[active],
          shellRuns: shellRuns[active],
        })

      const target = untouched ? active : `session-${Date.now()}`
      openResumed(entry, target, wasScenarioHead)
      return target
    },
    [active, openResumed, sessions, shellRuns],
  )

  /**
   * The original of a fork, opened by its name in the fork's seam - the history's own rule decides where
   * (see resume): the tab already holding it, else an untouched tab on screen, else a tab of its own.
   *
   * Stable on purpose: every card of the feed is memoised on its props (see Feed), and resume changes with
   * every change of the strip.
   */
  const resumeRef = useRef(resume)
  resumeRef.current = resume
  const openOriginal = useCallback((conversationId: string, title: string) => {
    resumeRef.current({ id: conversationId, title, updatedAt: 0, messages: 0, titleSource: 'heuristic' })
  }, [])

  /**
   * The conversation above what this tab holds - asked for by pressing the mark over the feed.
   *
   * A tab opens a past conversation with its end rather than the whole of it (see ClaudeHistory.opening),
   * and this is how the rest of it arrives, a page at a time. The same hook serves the phone: what a
   * press is worth and when it is over is one behaviour, not two (see useEarlierPages).
   */
  const { loadEarlier, loadPage, loading: loadingEarlier } = useEarlierPages(panel, active, (before) =>
    send({ type: 'historyPage', sessionId: active, before }),
  )

  /**
   * And the same for an open step's log, which is a past conversation as much as any other.
   *
   * A second instance of the one hook rather than a second understanding of what a press is worth: the
   * conversation it belongs to is the step rather than the tab, so a log left half-read and reopened on
   * another step does not inherit the press of the first (see useEarlierPages).
   */
  const { loadEarlier: loadEarlierLog } = useEarlierPages(
    runLog?.state ?? initialPanelState,
    runLog ? `${runLog.runId}:${runLog.key}` : '',
    (before) => {
      // A step's log names its boundary from its first page on (see withEarlier), and a request without
      // one is that first page - it would put the log back to its end over whatever has been read above.
      if (!runLog || before === undefined) return
      send({
        type: 'scenarioLog',
        runId: runLog.runId,
        key: runLog.key,
        conversationId: runLog.conversationId,
        before,
      })
    },
  )

  // --- The search --------------------------------------------------------------------

  /*
   * A typed query goes out a moment after the typing pauses, scoped to the tab on screen. An emptied
   * field clears the list at once rather than asking for nothing.
   */
  useEffect(() => {
    if (!search.open || search.tab === 'ai') return
    const query = search.query.trim()
    if (!query) {
      searchAsked.current = ''
      setSearchLoading(false)
      setSearchAnswer({ hits: [], terms: [], counts: EMPTY_COUNTS, total: 0, error: '', answered: false, scope: '' })
      return
    }

    const scope = search.tab
    const { matchCase, wholeWords } = search
    const timer = setTimeout(() => {
      const id = `s-${(searchSeq.current += 1)}`
      searchAsked.current = id
      askedScope.current = scope
      setSearchLoading(true)
      send({ type: 'search', id, sessionId: active, scope, query, matchCase, wholeWords })
    }, SEARCH_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [search.open, search.tab, search.query, search.matchCase, search.wholeWords, active])

  /**
   * The jump has been made, and the feed says so: the request is dropped, so the feed built for the next
   * visit to the tab restores the place the reading was left at rather than jumping again (see
   * Feed.onFocused).
   */
  const forgetFeedFocus = useCallback(() => setFeedFocus(undefined), [])

  const openSearch = useCallback(() => setSearch((current) => ({ ...current, open: true })), [])
  /** The same, over this conversation and with words typed somewhere else - in the timeline's list. */
  const searchFor = useCallback(
    (query: string) =>
      setSearch((current) => ({ ...current, open: true, tab: 'chat', query: query.trim() ? query : current.query })),
    [],
  )
  const closeSearch = useCallback(() => setSearch((current) => ({ ...current, open: false })), [])

  const runAiSearch = useCallback(() => {
    const query = search.aiQuery.trim()
    if (!query) return
    const id = `a-${(searchSeq.current += 1)}`
    setAiSearch({ id, hits: [], error: '', answered: false, steps: [], startedAt: Date.now() })
    setAiSeconds(0)
    send({ type: 'searchAi', id, sessionId: active, query })
  }, [search.aiQuery, active])

  const cancelAiSearch = useCallback(() => {
    const id = aiSearchRef.current.id
    if (!id) return
    send({ type: 'searchCancel', id })
    setAiSearch((current) => ({ ...current, id: '' }))
  }, [])

  /**
   * Bring a hit on screen in the tab it belongs to: at once when its row is there, otherwise by way of
   * the effect below, which fetches the pages above until it is (see rowOf in feed/search.ts).
   */
  const showHit = useCallback((session: string, hit: SearchHit, awaitReplay: boolean) => {
    const row = awaitReplay ? undefined : rowOf(panelsRef.current[session]?.items ?? [], hit)
    if (row) {
      jumping.current = null
      setFeedFocus({ session, row, nonce: Date.now() })
      setCapsule((current) => (current && current.session === session ? { ...current, note: 'none' } : current))
      return
    }

    feedNavigation.current?.giveUp()
    jumping.current = {
      session,
      conversationId: hit.conversationId,
      rowIn: (items) => rowOf(items, hit),
      pages: 0,
      awaitReplay,
      // The capsule says how it went: nothing once the row is on screen, "not among what is loaded" otherwise.
      settle: (found) =>
        setCapsule((current) =>
          current && current.session === session ? { ...current, note: found ? 'none' : 'missing' } : current,
        ),
    }
    setCapsule((current) => (current && current.session === session ? { ...current, note: 'loading' } : current))
    setJumpTick((tick) => tick + 1)
  }, [])

  /**
   * Go to a pinned message above what the tab holds - a pin brought back from disk, standing on its
   * remembered line (see SavedPin): the pages above come in until its row does, the way a search's hit
   * above the loaded part is reached.
   *
   * A pin whose message the whole conversation turns out not to hold - the beginning reached and no row -
   * names nothing any more (rewound away in a terminal, say), and it comes off rather than stand there
   * leading nowhere. The page limit is not that answer: the message may still be further up.
   */
  const findPin = useCallback(
    (uuid: string) => {
      const session = active
      const conversationId = panelsRef.current[session]?.sessionId
      if (!conversationId) return

      const rowIn = (items: readonly FeedItem[]) => items.find((item) => isPinnable(item) && item.uuid === uuid)?.id
      feedNavigation.current?.giveUp()
      jumping.current = {
        session,
        conversationId,
        rowIn,
        pages: 0,
        awaitReplay: false,
        settle: (found, reachedStart) => {
          if (!found && reachedStart) dispatchPanel({ session, action: { kind: 'pin', id: uuid } })
        },
      }
      setJumpTick((tick) => tick + 1)
    },
    [active],
  )

  /**
   * A hit chosen in the window: the window folds into the capsule and the feed goes to the hit.
   *
   * The conversation opens by the history's own rule (see resume) - the tab already holding it, else
   * an untouched tab on screen, else a tab of its own - so a search never lands on somebody's work. A
   * conversation that has to be opened is jumped into only once its replay has been played: the rows
   * of the tab being reused would otherwise answer for it.
   *
   * The capsule takes the whole list along and keeps this conversation's part of it, in conversation
   * order - what its arrows walk (see stepHit).
   */
  const jumpToHit = useCallback(
    (hit: SearchHit, terms: PaintedTerm[], all: readonly SearchHit[]) => {
      const held = tabHolding(hit.conversationId, sessions, (tab) => panelsRef.current[tab]?.sessionId)
      const target = resume({
        id: hit.conversationId,
        title: hit.title,
        updatedAt: hit.at,
        messages: 0,
        titleSource: searchHitTitleSource(hit),
      })

      const hits = chatHits(all, hit.conversationId)
      setSearch((current) => ({ ...current, open: false }))
      setCapsule({ session: target, terms, note: 'none', hits, at: Math.max(0, hits.findIndex((one) => one.uuid === hit.uuid)) })
      showHit(target, hit, held === undefined)
    },
    [resume, sessions, showHit],
  )

  /**
   * One hit up or down this conversation - the capsule's arrows. Wraps around at either end, as every
   * find-next does; a hit above what the tab holds goes the same way a chosen one does (see showHit).
   */
  const stepHit = useCallback(
    (direction: -1 | 1) => {
      if (!capsule || capsule.hits.length < 2) return
      const at = (capsule.at + direction + capsule.hits.length) % capsule.hits.length
      setCapsule({ ...capsule, at, note: 'none' })
      showHit(capsule.session, capsule.hits[at]!, false)
    },
    [capsule, showHit],
  )

  /** The person has gone elsewhere on the timeline: a jump still fetching its pages must not take them back later. */
  const dropJump = useCallback(() => {
    const pending = jumping.current
    if (!pending) return
    jumping.current = null
    setCapsule((current) =>
      current && current.session === pending.session && current.note === 'loading' ? { ...current, note: 'none' } : current,
    )
  }, [])

  /**
   * The search over and done with: the window shut, the capsule gone, both fields emptied and the answers
   * dropped - what the cross does, the capsule's and the window's own alike. As against Escape and a click
   * beside the window (see closeSearch), which only put the window away and keep everything for the capsule
   * to bring back: a cross says "done with this", a step back says "not now".
   */
  const resetSearch = useCallback(() => {
    jumping.current = null
    setCapsule(null)
    cancelAiSearch()
    setSearch((current) => ({ ...current, open: false, query: '', aiQuery: '', openedIn: '' }))
    setSearchAnswer({ hits: [], terms: [], counts: EMPTY_COUNTS, total: 0, error: '', answered: false, scope: '' })
    setAiSearch({ id: '', hits: [], error: '', answered: false, steps: [], startedAt: 0 })
  }, [cancelAiSearch])

  // Which tab the window stands over, written down as it opens - whichever way it was opened.
  useEffect(() => {
    if (search.open) setSearch((current) => (current.openedIn === active ? current : { ...current, openedIn: active }))
  }, [search.open, active])

  /**
   * The tab the search stands on is gone - closed here, from the phone or by the IDE - and the search
   * goes with it, the way the cross takes it (see resetSearch). A capsule that outlived its tab would
   * come back over the next conversation opened, and a query typed over a conversation that no longer
   * exists is nobody's. The capsule's tab counts once there is a capsule; before a hit was chosen, the
   * tab the window was opened over.
   */
  useEffect(() => {
    const alive = (id: string) => sessions.some((session) => session.id === id)
    const gone = capsule ? !alive(capsule.session) : search.openedIn !== '' && !alive(search.openedIn)
    if (gone) resetSearch()
  }, [sessions, capsule, search.openedIn, resetSearch])

  /*
   * A jump still on its way (see jumping). Once the tab holds the conversation and the replay is over,
   * the row is looked for after every change of the feed; while it is not there, one more page is
   * asked for - up to a limit, because a day-long conversation loaded whole is the very thing the
   * pages exist to avoid - and at the beginning, or the limit, the capsule says the hit is not among
   * what is loaded. The hit is still readable in the window.
   */
  useEffect(() => {
    const pending = jumping.current
    if (!pending || pending.session !== active || pending.awaitReplay) return
    if (panel.sessionId !== pending.conversationId) return

    const row = pending.rowIn(panel.items)
    if (row) {
      jumping.current = null
      setFeedFocus({ session: active, row, nonce: Date.now() })
      pending.settle?.(true, panel.reachedStart)
      return
    }

    if (panel.reachedStart || pending.pages >= JUMP_PAGE_LIMIT) {
      jumping.current = null
      pending.settle?.(false, panel.reachedStart)
      return
    }

    if (loadEarlier) {
      pending.pages += 1
      loadEarlier()
    }
  }, [active, panel.sessionId, panel.items, panel.reachedStart, loadEarlier, jumpTick])

  /**
   * Choosing a model from the menu in the bottom row and by a command in the field is one and the same
   * action, so its route is one as well. Through the shell rather than as a turn to the agent: the choice
   * passes on to new tabs and outlives a restart of the IDE.
   */
  const pickModel = useCallback(
    (model: string) => {
      send({ type: 'setModel', sessionId: active, model })
      // Until the agent answers we show what was chosen - otherwise the choice looks lost; the answer
      // either confirms it or brings the previous model back.
      dispatchPanel({ session: active, action: { kind: 'modelRequested', model } })
    },
    [active],
  )

  /**
   * The effort of THIS conversation - and, as with the model, the one the next tab will start on. Both
   * at once, and deliberately: the choice applies where it was made, while the tabs already open keep
   * working at whatever they were started at (see ClaudeSessionHub.changeEffort). The second half is the
   * IDE's to announce (see newTabDefaults).
   */
  const pickEffort = useCallback(
    (effort: string) => {
      send({ type: 'setEffort', sessionId: active, effort })
      // Shown as chosen until the shell answers - for the same reason as the model: without it the
      // choice looks lost for as long as the message travels.
      dispatchPanel({ session: active, action: { kind: 'effortRequested', effort } })
    },
    [active],
  )

  /**
   * Fast mode for THIS conversation - and, unlike the effort, for no tab after it: it is paid from usage credits
   * (see SessionLaunch.fast in the IDE). Drawn at once: the IDE answers with the same word.
   */
  const pickFastMode = useCallback(
    (on: boolean) => {
      send({ type: 'setFastMode', sessionId: active, on })
      dispatchPanel({ session: active, action: { kind: 'fastModeApplied', on } })
    },
    [active],
  )

  /**
   * A side question - `/btw` (see feed/side). It stands in the tab's thread at once as "thinking" and goes
   * to the IDE with the thread's earlier answers, so a follow-up has them; [replaces] asks one that ended
   * without an answer again, in its own place.
   */
  const askAside = useCallback(
    (session: string, question: string, replaces?: string) => {
      sideSeq.current += 1
      const id = `side-${Date.now()}-${sideSeq.current}`
      const history = sideHistory(sideThreadsRef.current[session] ?? NO_THREAD, replaces)

      sideStep(session, { kind: 'ask', id, question, at: Date.now(), ...(replaces ? { replaces } : {}) })
      send({ type: 'sideQuestion', sessionId: session, id, question, history })
    },
    [sideStep],
  )

  /**
   * Continue in terminal (see TerminalDesk.kt) - the tab's right-click menu, `/terminal` and the button on the
   * `/status` row all come here. A tab a terminal of ours already holds brings that terminal forward rather than
   * asking again; one held by somebody else's has nothing here to press.
   *
   * Whether the conversation may go now (a turn, a card, background work) the IDE decides, and says why when it
   * may not: it is the one that sees the process, and the panel's picture of it is a moment old.
   */
  const continueInTerminal = useCallback((sessionId: string) => {
    const held = panelsRef.current[sessionId]?.terminal
    if (held === 'here') {
      send({ type: 'showTerminal', sessionId })
      return
    }
    if (held === 'elsewhere') return

    // A new try takes the note about the last refusal away; a refusal again brings a fresh one.
    dispatchPanel({ session: sessionId, action: { kind: 'terminalRefused' } })
    send({ type: 'toTerminal', sessionId })
  }, [])

  /** The `/status` row's button - for the tab on screen, steady between its renders (see FeedProps.onTerminal). */
  const terminalHere = useCallback(() => continueInTerminal(active), [continueInTerminal, active])

  const runLocal = useCallback(
    ({ name, argument }: LocalCommand) => {
      // Asked at once whatever the agent is doing - that is the whole of it: the question goes beside the
      // turn rather than into it, and a bare `/btw` brings the thread back up, as in the terminal.
      if (name === ASIDE_COMMAND) {
        if (argument) askAside(active, argument)
        else sideStep(active, { kind: 'show' })
        return
      }

      if (name === 'model') {
        pickModel(argument)
        return
      }

      if (name === 'effort') {
        pickEffort(argument)
        return
      }

      // The same switch as the model menu's: the CLI's own `/fast` refuses under a stream (see panelCommands).
      if (name === 'fast') {
        pickFastMode(fastAsked(argument, panelsRef.current[active]?.fastMode))
        return
      }

      if (name === 'login') {
        send({ type: 'login' })
        setLoginWaiting(true)
        return
      }

      if (name === 'logout') {
        // We signed out ourselves - there is nobody to disturb with that sound (see the auth handling).
        signedOutAt.current = Date.now()
        send({ type: 'logout' })
        return
      }

      if (name === 'design-login') {
        designAsked.current = true
        send({ type: 'designLogin' })
        return
      }

      if (name === 'resume') {
        openHistory()
        return
      }

      // A name renames the tab on screen the way a double click does; no name opens the field on it,
      // which is what a bare rename is asking for (see panelCommands for why the CLI's is not used).
      if (name === 'rename') {
        const title = argument.trim()
        if (title) nameSession(active, title)
        else setNamingTab(active)
        return
      }

      // The panel's own screen of Claude Code's settings - the CLI prints a usage text here instead of
      // the screen a terminal gets (see panelCommands). With `key=value` after it the command is not ours
      // and never reaches this (see localCommand).
      if (name === 'config') {
        openClaudeConfig()
        return
      }

      // The panel's own: the CLI refuses its `/status` under a stream, and what is asked for here is the
      // conversation's id and the name other sessions reach it by (see SessionInfoRow).
      if (name === 'status') {
        send({ type: 'sessionInfo', sessionId: active })
        return
      }

      // The panel's own: the CLI has no such command - it IS the terminal (see continueInTerminal).
      if (name === 'terminal') {
        continueInTerminal(active)
        return
      }

      if (name === 'fork') fork()
    },
    [fork, pickModel, pickEffort, pickFastMode, nameSession, active, openClaudeConfig, askAside, sideStep, continueInTerminal],
  )

  /** The Alt+B from the selection menu. The key is drawn in the menu, so it has to work. */
  useEffect(() => {
    if (!selection) return

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'KeyB' || !event.altKey) return

      event.preventDefault()
      fork(selection.text, forkPointAfter(panelsRef.current[activeRef.current]?.items ?? [], selection.itemId))
      clearSelection()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selection, fork, clearSelection])

  /**
   * A bash-mode command: it is run by the shell in the project's working directory rather than by the agent
   * (see feed/bash). The card goes into the feed at once, before any output - a long command takes seconds,
   * and all that time it has to be visible that it is running.
   */
  const runShell = useCallback(
    (command: string) => {
      // A counter rather than the time alone: two commands started within the same millisecond (that is
      // how the harness plays them) would get one number - and by it the feed looks the card up and
      // recalls the command's text for the agent.
      shellSeq.current += 1
      const id = `bash-${Date.now()}-${shellSeq.current}`
      shellCommands.current[id] = { session: active, command }

      dispatchPanel({ session: active, action: { kind: 'bashStarted', id, command } })
      send({ type: 'bash', sessionId: active, id, command })
    },
    [active],
  )

  /**
   * The sparkle beside the paperclip: the draft goes off to be rewritten and comes back through
   * [applyToComposer] (see the promptImproved case above).
   *
   * The chips never leave the panel - what travels is the text with a marker where each one stands, plus a
   * line saying what each marker is (see feed/improve.ts). An image's bytes in particular stay here: they
   * have nothing to do with how a sentence should be worded.
   */
  const improvePrompt = (request: ImproveRequest) => {
    // One at a time. The state has a single slot, and a second press would orphan the first answer - which
    // would then arrive and be dropped as unrecognised, looking to the person like nothing happened.
    if (improving) return

    improveSeq.current += 1
    const id = `improve-${Date.now()}-${improveSeq.current}`

    // A press over a rewrite nobody has touched carries on the chain this tab is already in rather than
    // starting a new one (see improveStarted): the same words to rewrite, and every take they have already
    // produced as something the person has now pressed past.
    const chain = improveStarted(improveSources[active], request, draft.tokens)

    setImproveError(null)
    setImproveSources((current) => ({ ...current, [active]: chain }))
    setImproving({ id, sessionId: active, request: chain.source, tokens: draft.tokens })
    send({
      type: 'improvePrompt',
      sessionId: active,
      id,
      draft: chain.source.draft,
      attachments: chain.source.attachments,
      rejected: chain.attempts,
    })
  }

  /**
   * This tab's chain of rewrites is over - the draft it was about is not on the screen any more.
   *
   * One home for the transition rather than the same three lines wherever it happens: a draft leaves the
   * chain by several different doors (typed over, sent, a quote dropped into it), and a door that forgot
   * to close it leaves the panel offering a way back to words nobody is looking at.
   */
  const forgetImproveSource = (sessionId: string) => {
    setImproveSources((current) => {
      if (!(sessionId in current)) return current

      const { [sessionId]: _dropped, ...rest } = current
      return rest
    })
  }

  /**
   * Put a whole draft into a tab, ours rather than the person's: a rewrite that has come back, or the way
   * back out of one.
   *
   * Through the field itself while it is the one on screen - that is what makes it a step in that field's
   * undo history. A tab switched away from in the meantime has no field to speak of, and its draft is
   * simply replaced.
   *
   * The flag is up for exactly the length of that call: the field reports the change straight back out,
   * and without it our own writing would read as the person editing and would end the chain it belongs to
   * (see improveSources).
   */
  /** The codes above, said in the panel's own language (see feed/voice.ts and feed/improve.ts). */
  const voiceErrorText = voiceError ? voiceMessage(t, voiceError) : ''
  const improveErrorText = improveError ? improveNote(t, improveError) : ''

  /**
   * Tokens into the field, by the one road that leaves the undo history intact.
   *
   * Through the composer while the tab is the one on screen (see Composer.registerApply), so that what
   * lands becomes a step of the field's own undo history and a Cmd+Z takes it back; straight into the
   * draft otherwise, because a tab nobody is looking at has no field to put anything into.
   *
   * [ours] says whose writing this is, and only a rewrite is ours: it is the panel's answer to somebody
   * asking not to have written what they wrote, so the field must not take it for a hand on the keyboard.
   * A dictation is the opposite case - it IS them writing - so it reads as an ordinary edit and ends an
   * improve chain (see improveSources), which is right: the draft is no longer the one that was
   * rewritten.
   */
  const applyTokens = useCallback((sessionId: string, tokens: UserToken[], ours = false) => {
    const apply = applyToComposer.current

    if (!apply || sessionId !== activeRef.current) {
      editDraft(sessionId, { tokens })
      return
    }

    applyingImprove.current = ours
    try {
      apply(tokens)
    } finally {
      applyingImprove.current = false
    }
  }, [editDraft])

  /**
   * A sent message, taken back into the input field to be corrected and sent again (the button in its
   * card - see UserCard and feed/reuse.ts).
   *
   * It goes in through the field, like a rewrite, so it is one step of the undo history: a press over a
   * half-written draft is a Cmd+Z away rather than a loss. What was in the field before is not merged
   * with it - the two are different messages, and glueing them together would make a third nobody wrote.
   *
   * A stable callback because the feed memoizes its rows by their props (see ItemView): a fresh handler
   * on every render would rebuild every card of the conversation on every chunk of a printing answer,
   * which is the very cost that memo is there to avoid.
   */
  const intoField = useCallback(
    (session: string, tokens: UserToken[], quotes: string[]) => {
      // The quotes travel beside the tokens rather than inside them (see the composer's own quotes
      // above the field), so they are put back the same way - as a draft of this tab's.
      editDraft(session, {
        quotes: quotes.map((text, index) => ({ id: `r-${Date.now()}-${index}`, text })),
      })
      applyTokens(session, reusableMessage({ tokens }).tokens)
    },
    [applyTokens, editDraft],
  )

  const reuseMessage = useCallback(
    (item: UserItem) => {
      send({ type: 'stat', kind: 'feature', id: 'message_reuse' })
      intoField(activeRef.current, item.tokens, item.quotes)
    },
    [intoField],
  )

  /**
   * The rewind entry in the menu of a message of one's own: the dialog opens at once, and the IDE is asked what the
   * code part would touch (see RewindDialog). Stable, for the memoized feed - the same reason as above.
   */
  const openRewind = useCallback((item: UserItem) => {
    if (!item.uuid) return
    const session = activeRef.current
    setRewinding({ session, item, choice: 'conversation', working: false })
    send({ type: 'rewindPreview', sessionId: session, uuid: item.uuid })
  }, [])

  /** The dialog's main button: the rewind itself, with what was chosen. */
  const confirmRewind = useCallback(() => {
    const current = rewindingRef.current
    if (!current?.item.uuid || current.working) return

    const files = current.choice !== 'conversation' && current.code?.state === 'ready'
    const conversation = current.choice !== 'code'
    if (!files && !conversation) return

    send({
      type: 'rewind',
      sessionId: current.session,
      uuid: current.item.uuid,
      lastSeen: lastSeenUuid(panelsRef.current[current.session]?.items ?? []),
      conversation,
      files,
    })
    setRewinding({ ...current, working: true, refusal: undefined })
  }, [])

  /**
   * How a rewind ended (see the rewindOutcome message) - read through a ref by the subscription, which is
   * held once at mount, so that it always sees the dialog as it stands now.
   *
   * Done: the dialog closes and the message goes back into the field, chips, quotes and pictures and all,
   * by the road "edit and send again" takes - one step of the undo history over whatever was being written. Its
   * card is gone from the feed by now: the `rewound` message travels ahead of this answer. A code part that
   * failed after the conversation went says so in the feed, where the person is looking once the dialog is
   * gone. Refused: the dialog stays, and says why.
   */
  const rewindOutcome = useRef<(message: Extract<ShellMessage, { type: 'rewindOutcome' }>) => void>(() => {})
  rewindOutcome.current = (message) => {
    const current = rewindingRef.current
    if (!current || current.session !== message.sessionId || current.item.uuid !== message.uuid) return

    if (!message.ok) {
      setRewinding({ ...current, working: false, refusal: { reason: message.reason ?? 'other', detail: message.detail } })
      return
    }

    setRewinding(null)
    if (message.conversation) intoField(current.session, current.item.tokens, current.item.quotes)
    if (message.files === 'failed') {
      dispatchPanel({
        session: current.session,
        action: { kind: 'error', message: t.chrome.rewind.filesFailed(message.detail ?? '') },
      })
    }
    setFocusToken((value) => value + 1)
  }

  /** The dialog closes when its tab leaves the screen: the question is about a feed nobody is looking at. */
  useEffect(() => {
    setRewinding((current) => (current && current.session !== active && !current.working ? null : current))
  }, [active])

  /**
   * A queued message the IDE took out at the pencil's press, into the field it was pressed in (see
   * takeQueued in protocol.ts) - by the same road a sent message takes back (see reuseMessage), so it is
   * one step of the undo history over whatever was being written.
   *
   * Its place is remembered alongside, and the send key and Queue put it back there. Without tokens - a
   * message that came with none - the text is all there is, and it goes in as it stands.
   */
  const takeBackQueued = useCallback(
    (session: string, before: string | null, text: string, tokens: unknown, quotes: string[]) => {
      const pieces = Array.isArray(tokens) && tokens.length > 0 ? (tokens as UserToken[]) : [{ kind: 'text' as const, value: text }]

      setQueueEdits((current) => ({ ...current, [session]: { before } }))
      intoField(session, pieces, quotes)
    },
    [intoField],
  )

  /** The place of a message taken out to be edited is kept only while the field still holds something. */
  useEffect(() => {
    setQueueEdits((current) => {
      const kept = Object.entries(current).filter(([session]) => !draftEmpty(drafts[session]))
      return kept.length === Object.keys(current).length ? current : Object.fromEntries(kept)
    })
  }, [drafts])

  /**
   * The way back: what stands in the field is a rewrite nobody has touched, and this puts the person's own
   * words back in its place (see the line the composer draws above the field).
   *
   * It goes in through the field itself, exactly as the rewrite did, so that it is one step of the undo
   * history - the take just turned down is a Cmd+Z away rather than gone, which is what makes pressing
   * this safe enough to try.
   *
   * What this tab's rewrites started from is deliberately kept: taking one's own words back is the
   * plainest way of saying the take was not wanted, and the next press has to carry that (see
   * improveSources) rather than throw the same dice against the same words again.
   */
  const restoreDraft = () => {
    const entry = improveSources[active]
    if (!entry?.applied) return

    applyTokens(active, entry.before, true)

    setImproveError(null)
    setImproveSources((current) => {
      const held = current[active]
      return held ? { ...current, [active]: improveTakenBack(held) } : current
    })
  }

  /** A complaint about one tab's draft has nothing to say about the next tab's. */
  useEffect(() => {
    setImproveError(null)
    setVoiceError('')
  }, [active])

  /**
   * One line above the field, one complaint in it - the newest.
   *
   * The two share that line and the microphone's used to win it outright, which was fine until it turned
   * out nothing ever took it down: pressing the microphone with no key left a note that outlived the
   * session and quietly swallowed every "the draft changed while it was being rewritten" after it.
   */
  const complain = (rewrite: ImproveNote | null, voice: string) => {
    setImproveError(rewrite)
    setVoiceError(voice)
  }

  /**
   * Sending a message: straight into the work or into the queue.
   *
   * "Straight" works during a turn too: the agent is started with streaming input, and a message written
   * into it is picked up at the nearest step without starting the turn anew - the very same thing Enter
   * does in a terminal. The queue is the opposite: an explicit request to finish the current thing first
   * and take this one next.
   *
   * The exception is compacting the context: /compact swallows stdin, and anything written there is lost.
   * While it runs, Enter behaves like Queue (see deferFollowUpForCompact).
   */
  const commands = useMemo(
    // The tab's own catalogue while it has one, and the project's remembered one until then: this tab's
    // process may not have come up yet, and the two disagree only about a server switched on or off
    // since - where the live one is the truth.
    () =>
      buildCommands(
        t,
        panel.slashCommands.length > 0 ? panel.slashCommands : knownCommands,
        withAdded(commandHints, addedCommands),
      ),
    [t, panel.slashCommands, knownCommands, commandHints, addedCommands],
  )

  const submit = useCallback((queued: boolean, overrideText?: string) => {
    // The panel's commands never travel to the agent: signing in and out are out of its reach in streaming
    // mode, and forking is about the panel's own workings altogether.
    // Quotes and attachments do not stand in a command's way: they stay in the field and travel with the
    // next message - losing them over one command would be a shame.
    // A strict type check rather than a plain "overrideText !== undefined": this function is called from
    // click handlers too, into which React passes an event object - a comparison with undefined would take
    // it for substituted text.
    const isOverride = typeof overrideText === 'string'
    // A message on its way out is a draft nobody is going to rewrite again: what it started from has
    // nothing left to be compared against (see improveSources). The field is emptied further down by
    // several different paths, and this stands ahead of all of them.
    if (!isOverride) forgetImproveSource(active)
    // The empty tail is taken off at once: it is invisible in the field (the last line there takes no
    // space, at most the caret stands on it) while in the feed it would show as a spare empty line. To the
    // agent composePrompt does not send it anyway.
    const typed = isOverride
      ? [{ kind: 'text' as const, value: overrideText }]
      : trimTrailingSpace(draft.tokens)
    const quotes = isOverride ? [] : draft.quotes

    // A "!" at the start is a terminal command rather than a message to the agent: the panel runs it and
    // shows the output in a card of its own (see runShell).
    const command = bashCommand(typed)
    if (command) {
      runShell(command)
      if (!isOverride) editDraft(active, { tokens: [] })
      return
    }

    // Through tokensText rather than plainText: a command in the field is a chip, and plain text does not
    // see it at all (see captureCommand). To the agent it means exactly "/name" anyway, and that is what we
    // recognise it by.
    const local = localCommand(t, tokensText(typed), models, customModels)
    if (local) {
      runLocal(local)
      if (!isOverride) editDraft(active, { tokens: [] })
      return
    }

    // A command that stayed plain text - pasted from the clipboard, or sent with Enter right after its own
    // name - becomes a chip before it travels anywhere: the card in the feed, the echo for a second client
    // and the phone are all drawn out of these very tokens (see captureWrittenCommand).
    const tokens = captureWrittenCommand(typed, commands) ?? typed

    const written = isOverride ? overrideText : composePrompt(draft, imageBaseCount)
    if (!written) return

    // The first message of this tab's run - we put a human-readable guess in place of "new session" or
    // "fork N" at once, without waiting for the LLM's answer (see sessionTitle): that comes next and
    // replaces it if it can.
    setSessions((current) =>
      current.map((session) =>
        session.id === active && session.titleSource === 'default'
          ? { ...session, title: deriveSessionTitle(written), titleSource: 'heuristic' }
          : session,
      ),
    )
    // And the shell is told the same guess: a second client did not see this message and would otherwise
    // list the tab as "new session" for as long as the conversation lasts.
    if (sessions.find((session) => session.id === active)?.titleSource === 'default') {
      send({ type: 'renameSession', sessionId: active, title: deriveSessionTitle(written) })
    }

    // The output of the commands run since the last message travels ahead of this one - and leaves the
    // accumulator: the agent has no use for it twice. Into the feed it does not go: there it already
    // stands as a card of its own, in its own place in time.
    const runs = shellRuns[active] ?? []
    const text = runs.length > 0 ? `${shellText(runs)}\n\n${written}` : written
    if (runs.length > 0) setShellRuns((current) => ({ ...current, [active]: [] }))

    const images = isOverride ? [] : imageAttachments(draft.tokens)

    // What the editor shows goes along - as the setting says, unless the chip's menu said otherwise for this
    // one message (see editorOnce). The IDE reads it itself the moment the message arrives; the flag only
    // asks for it. A text the panel puts in on the person's behalf (isOverride) is not something they wrote
    // while looking at the editor, and a slash command is an order to the conversation rather than a
    // question about code - the IDE leaves it out of one anyway (see ClaudeSessionHub.editorSeen), and the
    // card must not claim otherwise.
    const withEditor =
      !isOverride &&
      !written.trimStart().startsWith('/') &&
      editorContext !== null &&
      editorGoes(shareEditor, editorOnce[active], editorContext)
    // The menu's "this one" was about this message, and this message is on its way.
    if (editorOnce[active] !== undefined) {
      setEditorOnce((current) => {
        const { [active]: _gone, ...rest } = current
        return rest
      })
    }

    // A queued message that was taken out to be edited goes back to where it stood (see queueEdits).
    const place = isOverride ? undefined : queueEdits[active]?.before ?? undefined

    // Into the queue while the agent is busy and someone explicitly asked to wait, or while compacting
    // runs: /compact swallows stdin and does not run these messages once it ends (see
    // deferFollowUpForCompact). A free agent has nothing to wait for.
    const intoTheQueue = () => {
      send({
        type: 'queuePrompt',
        sessionId: active,
        id: `q-${Date.now()}-${promptCounter.current++}`,
        ...(place ? { before: place } : {}),
        ...(withEditor ? { editor: true } : {}),
        text,
        // The pieces the card will be drawn from travel with it, exactly as they do with a message sent
        // outright: what fires out of the queue arrives back here as an ordinary echo (see promptEcho).
        tokens,
        quotes: quotes.map((quote) => quote.text),
        images,
      })
      if (!isOverride) setDrafts((current) => ({ ...current, [active]: EMPTY_DRAFT }))
    }

    if ((queued && running) || deferFollowUpForCompact(panel.compacting, running, lastUserText(panel.items))) {
      intoTheQueue()
      return
    }

    // A terminal holds the conversation (see TerminalCard): no turn can start here until it comes back, so the
    // message waits in the queue rather than standing in the feed over a "thinking" nothing answers. Found in the
    // sandbox: sent as an ordinary message, the card and the spinner went up while the IDE quietly queued it.
    if (panel.terminal) {
      intoTheQueue()
      return
    }

    /**
     * While a plan card waits for a decision, the turn stands precisely on it: the agent called
     * ExitPlanMode and will not budge, whatever is written to it. As an ordinary message such text simply
     * vanished - it went into a standing process, and the panel looked hung: the message is in the feed,
     * the "Claude is thinking" shimmers, and nothing happens.
     *
     * So whatever is written while a plan is alive is the answer on the plan: the very same "Keep
     * planning", only with the remark the plan was not accepted over. That is exactly how it works in a
     * terminal too.
     */
    const plan = pendingPlan(panel, cards.planDecisions)
    if (plan) {
      const echoId = `p-${Date.now()}-${promptCounter.current++}`
      ownPrompts.current.add(echoId)
      // A name only when the remark goes as a message of its own - with pictures, below. Said as the plan's
      // answer it never becomes a message of the conversation, and there is nothing to rewind to.
      const uuid = images.length > 0 ? newMessageUuid() : undefined
      feedNavigation.current?.giveUp()
      dispatchPanel({
        session: active,
        action: {
          kind: 'prompt',
          tokens,
          quotes: quotes.map((quote) => quote.text),
          steering: true,
          ...(uuid ? { uuid } : {}),
        },
      })
      // An image cannot be carried by a permission answer: exactly one string travels there (see
      // ClaudePanel.decidePlan). So a remark with attachments goes as an ordinary message afterwards - by
      // then the turn has been released and will accept it - while the plan gets a generic "still
      // planning". That way both the text and the image reach the agent, each exactly once.
      if (images.length > 0) {
        decidePlan(plan.id, 'keepPlanning')
        send({
          type: 'prompt',
          sessionId: active,
          id: echoId,
          uuid,
          tokens,
          quotes: quotes.map((quote) => quote.text),
          steering: true,
          text,
          images,
        })
      } else {
        decidePlan(plan.id, 'keepPlanning', text)
      }

      if (!isOverride) setDrafts((current) => ({ ...current, [active]: EMPTY_DRAFT }))
      return
    }

    /**
     * A command written into a running turn is not carried out at all, so the shell holds it back until
     * the turn ends (see waitsForTheTurn). The panel obeys the same rule rather than sending and hoping:
     * drawn optimistically, such a message stands in the feed as though it had been said while it is
     * still waiting in the queue above the field, and when its turn finally comes its card is left
     * sitting in the middle of somebody else's turn.
     *
     * Below the plan branch on purpose. A plan holds the turn open until it is answered, and a command
     * put in the queue there would wait for an end that only an answer can bring - the one message that
     * would have released it, gone.
     */
    if (waitsForTheTurn(text, running)) {
      intoTheQueue()
      return
    }

    // A follow-up continues what was begun, so the feed stays as it is: there is nothing to hide this
    // same turn's subagent cards for, they are still at work.
    if (!running) {
      clearFinishedAgents(active)
      setActiveStream('main')
    }

    const promptId = `p-${Date.now()}-${promptCounter.current++}`
    ownPrompts.current.add(promptId)
    // The name the message goes into the conversation under, given on the press so the card can be rewound
    // to from its first second (see feed/rewind.ts).
    const uuid = newMessageUuid()
    // Said at the conversation's end, and the feed stays there with it: a page the timeline is still waiting for
    // must not take it away from the answer.
    feedNavigation.current?.giveUp()
    dispatchPanel({
      session: active,
      action: {
        kind: 'prompt',
        tokens,
        quotes: quotes.map((quote) => quote.text),
        steering: running,
        uuid,
        ...(withEditor && editorContext ? { editor: editorContext } : {}),
      },
    })

    send({
      type: 'prompt',
      sessionId: active,
      id: promptId,
      uuid,
      ...(withEditor ? { editor: true } : {}),
      // The pieces the card is drawn from travel with it: the shell keeps them for whoever was not here
      // (a second client, or this same page after a reload) - see promptEcho.
      tokens,
      quotes: quotes.map((quote) => quote.text),
      steering: running,
      text,
      images,
    })
    reportChips(tokens, quotes.length)
    if (!isOverride) setDrafts((current) => ({ ...current, [active]: EMPTY_DRAFT }))
  }, [
    draft,
    running,
    active,
    runLocal,
    runShell,
    editDraft,
    imageBaseCount,
    models,
    customModels,
    panel,
    cards.planDecisions,
    decidePlan,
    shellRuns,
    commands,
    improveSources,
    queueEdits,
    shareEditor,
    editorContext,
    editorOnce,
  ])

  /**
   * The field of the tab on screen changed - the conversation's, or a run's words for its main thread (see
   * runComposer). One handler for both, so a rewrite and a dictation behave the same in either.
   */
  const changeDraft = (tokens: UserToken[], from: DraftEdit) => {
    // Renumbered image captions are not an edit at all - nothing was said, and a complaint about
    // the last rewrite is still worth reading.
    if (from !== 'renumber') {
      setImproveError(null)
      setVoiceError('')
      // The first keystroke after a turn, Tab putting the guess in included, ends that turn's guess at the
      // next message - also one still on its way. Only the first press needs an action (see editDeclines).
      const panel = panels[active]
      if (panel && editDeclines(panel)) {
        dispatchPanel({ session: active, action: { kind: 'suggestionDismissed' } })
      }
    }

    if (!applyingImprove.current && improveSources[active]) {
      // A hand on the keyboard makes this a draft of one's own again: the next press of the
      // sparkle starts from what is in the field rather than from what stood before the last
      // rewrite.
      if (from === 'hand') forgetImproveSource(active)
      // Cmd+Z over a rewrite is the person going back to their own words rather than moving on
      // from them: the chain stands, and only whether a take is on the screen changes with it.
      else if (from === 'history') {
        setImproveSources((current) => {
          const held = current[active]
          return held ? { ...current, [active]: improveShown(held, tokens) } : current
        })
      }
    }

    // A renumbering while a rewrite is in flight: the draft did not change, only the number in a
    // caption did, so the answer must not be turned away as landing on a different draft (see
    // the promptImproved case above).
    if (from === 'renumber') {
      setImproving((current) =>
        current && current.sessionId === active ? { ...current, tokens } : current,
      )
    }

    editDraft(active, { tokens })
  }

  const sendNow = useCallback(() => submit(false), [submit])
  const queueNext = useCallback(() => submit(true), [submit])

  /**
   * How many pictures the person has already shown the main thread of the run on screen - the new ones are
   * numbered on from here, so "Image #3" in a later message is not the "Image #1" of an earlier one.
   */
  const tellImageBase = useMemo(() => {
    const run = runRecords[runOfTab(active)]
    return run ? countSessionImages(run.notes.map((note) => ({ kind: 'user', tokens: toldTokens(note) }))) : 0
  }, [runRecords, active])

  /**
   * Words for the main thread of the run on screen, out of the same field a chat has (see runComposer and
   * `scenarioTell`).
   *
   * Composed exactly as a chat message is - a file goes as its path, a folded paste unfolded, a pasted picture
   * as its bytes beside the words - and the field's tokens go along, for the timeline to draw the message the
   * way the feed draws a sent one. The draft is this tab's, kept by the panel like any other.
   */
  const tellNow = () => {
    const runId = runOfTab(active)
    if (!runId) return
    const tokens = trimTrailingSpace(draft.tokens)
    const text = composePrompt({ tokens, quotes: [] }, tellImageBase)
    const images = imageAttachments(tokens)
    if (!text && images.length === 0) return

    forgetImproveSource(active)
    send({ type: 'scenarioTell', runId, text, images, tokens })
    editDraft(active, { tokens: [], quotes: [] })
  }

  /**
   * Whether there is anything to send: text, an attachment or a quote. An empty field means both buttons
   * are dimmed, and Enter does nothing either.
   */
  const draftReady = useMemo(() => !draftEmpty(draft), [draft])

  // For the local harness page only (webview/src/harness) - it imitates a genuine send of a message from
  // the input field. Vite statically substitutes import.meta.env.DEV with false on a vite build, so this
  // code physically will not be in the assembled plugin.
  useEffect(() => {
    if (!import.meta.env.DEV) return

    window.__accHarnessSend = (text: string) => submit(false, text)
    return () => {
      window.__accHarnessSend = undefined
    }
  }, [submit])

  // The same trick as above: the harness imitates a genuine click on a plan card's button (rather than
  // only the backend's reaction to it) so that stepping through the checkpoints shows the card
  // disappearing by itself.
  useEffect(() => {
    if (!import.meta.env.DEV) return

    window.__accHarnessResolvePlan = decidePlan
    return () => {
      window.__accHarnessResolvePlan = undefined
    }
  }, [decidePlan])

  // The harness opens the statistics tab the way the menu's row does - dev builds only, like the hooks
  // above. Here, before the sign-in gate below, so the count of hooks does not change when it opens.
  // Through the strip's own door (see openPanelTab): opened past it, the screen showed with no tab for it.
  useEffect(() => {
    if (!import.meta.env.DEV) return

    window.__accHarnessOpenStatistics = (view) => {
      setSideMenu((current) => ({ ...current, open: false }))
      setMenu(null)
      setStatsTab({ open: true, view })
      openPanelTab(STATISTICS_GROUP)
    }
    return () => {
      window.__accHarnessOpenStatistics = undefined
    }
  }, [])

  // And the search window, as the magnifier beside the slash opens it - dev builds only, like the rest.
  useEffect(() => {
    if (!import.meta.env.DEV) return

    window.__accHarnessOpenSearch = () => setSearch((current) => ({ ...current, open: true }))
    return () => {
      window.__accHarnessOpenSearch = undefined
    }
  }, [])

  const agentTabs = useMemo(
    () => buildAgentTabs(panel, cards.answeredAsks, hiddenTaskIds),
    [panel, cards.answeredAsks, hiddenTaskIds],
  )
  const mainStatus = useMemo(() => mainStatusOf(panel, cards.answeredAsks), [panel, cards.answeredAsks])

  // activeStream outlives a session switch or a `/clear` by one frame more than the effect needs to reset
  // it to 'main' (and after a /clear the effect does not fire at all - active has not changed). Since the
  // task it points at is not found in this panel, we count it as main rather than draw an empty screen.
  const activeTask = panel.items.find((item): item is TaskItem => item.kind === 'task' && item.id === activeStream)
  const resolvedStream = activeStream === 'main' || activeTask ? activeStream : 'main'
  /**
   * What is holding the turn right now and waiting for the person. Both panels are computed here rather
   * than in place: their digit hotkeys are shared, and whose they are can be decided only by knowing both
   * at once.
   */
  const permission = pendingPermission(panel.items, resolvedStream)
  const ask = pendingAsk(panel.items, cards.answeredAsks, resolvedStream)
  /** The agent the permission card came from, named on it - the card stands on every screen (see pendingPermission). */
  const permissionAsker = permission ? askerOf(permission, panel.items) : undefined
  const tabs = useMemo(
    () =>
      sessions.map((session) => ({
        ...session,
        state: sessionState(panels[session.id], session.id === active, cards),
      })),
    [sessions, panels, active, cards.planDecisions, cards.answeredAsks],
  )

  /**
   * "27/51" for the menu's row.
   *
   * Remembered until the figures themselves change, because arriving at those five characters means
   * building the whole catalogue of achievements - every group, every one of them dressed in its words -
   * and then folding it. Nothing in it moves between one statistics message and the next, while the panel
   * repaints dozens of times a second with an answer printing, over a menu that is usually shut.
   *
   * Above the login gate rather than beside its own use further down: everything before that gate runs on
   * every render, and a hook after it would not (see the rules of hooks).
   */
  const achievementsEarned = useMemo(() => (statistics ? achievementsCount(statistics) : ''), [statistics])

  /**
   * Have a model write a scenario out of a sentence (see ScenarioAuthor on the IDE's side).
   *
   * The request is numbered here and the number is what the answer is matched against: this runs for half
   * a minute, and in half a minute somebody presses Cancel, describes it differently and asks again. An
   * answer that names an older request is dropped rather than opened over what is on the screen now.
   */
  const draftScenario = useCallback((description: string) => {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
    setScenarioDraft({ id, at: Date.now(), error: '', scenario: null })
    send({ type: 'scenarioDraft', id, description })
  }, [])

  /** Stopped waiting: the process ends, and an answer already on its way answers nobody (see AiRuns). */
  const cancelScenarioDraft = useCallback(() => {
    setScenarioDraft((current) => {
      if (current.id) send({ type: 'scenarioDraftCancel', id: current.id })
      return { id: '', at: 0, error: '', scenario: null }
    })
  }, [])

  /** The hub has opened what the model wrote; it is not to be opened a second time. */
  const takeScenarioDraft = useCallback(() => {
    setScenarioDraft((current) => (current.scenario ? { ...current, scenario: null } : current))
  }, [])

  /**
   * Whether there is anywhere to switch TO - another account of this machine holding a credential.
   *
   * The same reading the login screen goes by: an account whose drawer is empty cannot carry a turn, and
   * offering it as a way out of a dead sign-in only spends the press.
   */
  const canSwitchAccount = (accounts?.accounts ?? []).some(
    (one) => one.id !== accounts?.current && one.health !== 'absent',
  )

  /**
   * The way back from a turn that died on the sign-in - a button on the error row in the feed itself
   * (see ErrorRow and ErrorItem.signIn).
   *
   * The login screen cannot do this job: it stands on the CLI's own answer about the sign-in, and that
   * answer is "signed in" for as long as a token merely LIES in the store - a refresh the server refused
   * leaves it exactly where it was. So for an expired session that screen never comes up at all, and the
   * conversation is a dead end until the panel offers a door beside the refusal.
   *
   * Memoized because the feed's cards are: a fresh object every render would undo the memo on every one
   * of them while an answer is printing.
   */
  const signInOffer = useMemo(
    () => ({
      waiting: loginWaiting,
      problem: loginProblem,
      onSignIn: () => {
        send({ type: 'login' })
        setLoginWaiting(true)
        setLoginProblem('')
      },
      onAccounts: canSwitchAccount ? () => setSideMenu({ open: true, screen: 'accounts' }) : undefined,
    }),
    [loginWaiting, loginProblem, canSwitchAccount],
  )

  // Without a login the input field is meaningless: the agent answers any question with a line about
  // /login, and that command itself is out of reach in streaming mode.
  if (!auth || !auth.loggedIn) {
    // No tabs and no field behind the sign-in, so the panel's keys do nothing here - rather than whatever
    // the last signed-in draw left in the ref (see pressPanelKey, which is set further down).
    pressPanelKeyRef.current = () => {}
    return (
      <LocaleProvider locale={locale}>
        <div className={s.panel} data-anchor={dockAnchor} data-acc-hidden={!showing || undefined}>
          <LoginGate
            auth={auth}
            waiting={loginWaiting}
            problem={loginProblem}
            // Which account the button fills. The sign-in goes into the drawer of the account in force
            // (see ClaudeLogin), and on a machine with several of them that is the one thing the screen
            // has to say: otherwise "Log in" over a list of names reads as a choice nobody made.
            account={currentAccountName(t, accounts)}
            onLogin={() => {
              send({ type: 'login' })
              setLoginWaiting(true)
              setLoginProblem('')
            }}
            onRecheck={() => send({ type: 'checkAuth' })}
            // The way out when the account in force has lost its credential: this gate stands in front
            // of the side menu, so without these buttons the screen that fixes it is unreachable.
            otherAccounts={(accounts?.accounts ?? [])
              .filter((one) => one.id !== accounts?.current && one.health !== 'absent')
              .map((one) => ({ id: one.id, label: one.alias.trim() !== '' ? one.alias : one.email }))}
            onSwitchAccount={(id) => send({ type: 'accountUse', id })}
            onSetExecutablePath={(path) => send({ type: 'setExecutablePath', path })}
          />
        </div>
      </LocaleProvider>
    )
  }

  /**
   * The session tabs and the burger are shared by the whole panel rather than tied to one column, and
   * stand at the top under any layout: the feed (and beside it, in left/right, the side rail) takes
   * everything left below.
   *
   * Everything the burger used to open as five separate overlays is one panel now, with a screen apiece
   * (see SideMenu). Opening it always lands on the root: a menu that reopened wherever it was left would
   * hide the other six entries from someone who came looking for them.
   *
   * A screen opens on what has been loaded in advance. We ask anew only if the previous request has
   * already come back while what is shown has had time to go stale.
   */
  const openMenu = () => {
    setMenu(null)
    if (!sideMenuRef.current.open) send({ type: 'stat', kind: 'feature', id: 'screen:menu' })
    setSideMenu((current) => ({ open: !current.open, screen: 'menu' }))
  }

  const closeMenu = () => {
    stopCapturingHotkey()
    setSideMenu((current) => ({ ...current, open: false }))
  }

  /** A step back: out of "what travels" to remote access, out of any other screen to the root. */
  const backMenu = () => {
    stopCapturingHotkey()
    setSideMenu((current) => ({ ...current, screen: parentOf(current.screen) }))
  }

  /**
   * A hotkey recording ends when the screen it belongs to is left, whichever way.
   *
   * It has to: while it runs, the IDE swallows the next key or button press for it (see VoiceHotkeys), so
   * a recording left behind would eat a keystroke somewhere else entirely and bind the panel to it.
   */
  const stopCapturingHotkey = () => {
    if (!voiceCapturing) return

    setVoiceCapturing(null)
    send({ type: 'voiceStopCapture' })
  }

  /**
   * The statistics as a tab of the strip rather than a screen of the menu: a chart of a month wants the
   * whole panel, not 350 pixels of a sheet. Opened from the menu's row - the menu closes behind it.
   *
   * A tab already in the strip keeps the place it was dragged to; a fresh one opens at the end.
   */
  /**
   * The hub, and the list behind it.
   *
   * Asked for on the first opening only: the IDE keeps the latest and tells everyone when it changes, so
   * asking again on every press would be a directory read for a list already on the screen. Pressing it
   * with the tab already open still asks - that is the way back for a scenario written into the folder
   * from outside the panel, by a git checkout or by an editor window.
   */
  const openScenarios = () => {
    setSideMenu((current) => ({ ...current, open: false }))
    setMenu(null)
    send({ type: 'stat', kind: 'feature', id: 'scenarios_tab' })
    send({ type: 'scenarios' })
    /*
     * The button opens the hub on its runs (see AT_FIRST), not on whichever band it was left on - with two
     * exceptions. A form somebody is filling in, or a scenario half written in the editor, stays where it is:
     * the view is kept up here precisely so that those survive (see scenariosView). And a press with the hub
     * already on the screen is the way to re-read the list (above), so it does not move anybody off the band
     * they are looking at.
     */
    if (active !== SCENARIOS_GROUP) {
      setScenariosView((view) => (view.kind === 'list' && view.over.kind === 'none' ? { ...view, band: 'runs' } : view))
    }
    openPanelTab(SCENARIOS_GROUP)
  }

  /**
   * Press play - the one door a run goes out of, whichever button was pressed.
   *
   * Two presses inside a moment are one intention, and that guard has to live here rather than on either
   * button: a scenario with questions is started from its form, one without them straight off its row.
   * It matters more than it used to. The refusal "a run is already going" is gone - starting the same
   * round of work several times over is the point of all this - so a finger that bounces on the button
   * now buys two more agents in the working copy and a second bill, with nothing to say it was not meant.
   */
  const startScenario = (scenario: Scenario, inputs: Record<string, string>) => {
    const pressed = pressedAgain(lastStart.current, `${scenario.id}:${scenario.scope}`, Date.now())
    if (!pressed) return
    lastStart.current = pressed

    setScenarioOutcome('')
    send({ type: 'scenarioRun', id: scenario.id, scope: scenario.scope, inputs })
  }

  /**
   * Put a round of work on the end of the queue (see ScenarioQueue in protocol.ts).
   *
   * No guard against a bouncing finger, unlike Run beside it. Two turns of one scenario is a thing people
   * genuinely ask for - the same round of work against two tickets - and here a second press costs a row
   * in a list that is removed with one click, rather than a second set of agents in the working copy.
   */
  const queueScenario = (scenario: Scenario, inputs: Record<string, string>, afterSuccess: boolean) => {
    setScenarioOutcome('')
    send({ type: 'scenarioQueue', id: scenario.id, scope: scenario.scope, inputs, afterSuccess })
  }

  /**
   * One run, in a tab of its own.
   *
   * Every run gets its own rather than sharing one that swaps its contents: a run goes on for hours
   * whether or not anybody is looking, and the one going now and the one from last night being read are
   * two different things to have open at once.
   */
  const openRun = (runId: string) => {
    // The tab first, then the asking. The record is filed only into a tab that is already there, and a run
    // that has ended answers once and never again - asked first, its whole timeline is dropped on arrival
    // and the tab stays empty for as long as it is open.
    // Opened, not come back to: it opens on what is happening, not where it was read last (see useRunPlace).
    forgetRunPlace(runId)
    openPanelTab(runTabId(runId))
    send({ type: 'scenarioOpen', runId })
  }

  const openStatistics = () => {
    setSideMenu((current) => ({ ...current, open: false }))
    setMenu(null)
    send({ type: 'stat', kind: 'feature', id: 'statistics_tab' })
    setStatsTab((current) => (current.open ? current : { ...current, open: true }))
    openPanelTab(STATISTICS_GROUP)
  }

  /**
   * Which conversation a debug report would be about: the tab open right now.
   *
   * The statistics are a tab of the strip too but not a conversation, so from there the report falls back
   * to the first one in the list. Either way the screen names the tab it means out loud rather than
   * leaving it to be guessed (see Feedback).
   */
  const reportedSession = () => sessions.find((session) => session.id === active) ?? sessions[0]

  const openScreen = (screen: MenuScreen) => {
    setSideMenu({ open: true, screen })
    // Which screens of the menu people open - the one feature count only this page can see (see
    // UsageFeatures.isPanelFeature on the plugin's side, which is the list the IDE accepts).
    send({ type: 'stat', kind: 'feature', id: `screen:${screen}` })

    // Built afresh every time, like the feedback's report: yesterday's figures shown as today's would be
    // exactly the thing this screen exists to rule out.
    if (screen === 'usageStatsReport') {
      setUsageStatsReport(null)
      send({ type: 'usageStatsPreview' })
    }

    if (screen === 'history') {
      setHistoryRefusal(null)
      send({ type: 'history' })
    }

    // Asked afresh every time it is opened: the health of each account and its remaining share both cost
    // a process, so they are not kept warm - and both are exactly what somebody opens this screen to read.
    if (screen === 'accounts') send({ type: 'accountList' })

    if (screen === 'mcp') {
      setMcpMessage(null)
      // A server left connecting is asked about however fresh the list is: whoever was waiting for it may be gone.
      const connecting = mcpServers?.some((server) => server.status === 'pending')
      if (!mcpLoading && (connecting || Date.now() - mcpFetchedAt > LIST_STALE_MS)) loadMcp(mcpServers !== null)
    }

    if (screen === 'plugins') {
      setPluginMessage(null)
      if (!pluginsLoading && Date.now() - pluginsFetchedAt > LIST_STALE_MS) {
        loadPlugins(pluginsInstalled !== null)
      }
    }

    // The IDE starts reading the CLI's version as the screen opens, so that the report one step further
    // already has it rather than saying it is still being read (see FeedbackEnvironment).
    if (screen === 'feedback') send({ type: 'feedbackOpen' })

    // Built afresh every time it is opened, never remembered: a report from ten minutes ago would be
    // shown as if it described what just went wrong.
    if (screen === 'feedbackLog') {
      setFeedbackReport(null)
      send({ type: 'feedbackReport', sessionId: reportedSession()?.id ?? active })
    }

    // The devices are read afresh every time: a headset plugged in since the panel opened has to be in
    // the list, and nothing else on this screen would have noticed it.
    if (screen === 'voice') {
      setVoiceCaptureProblem('')
      send({ type: 'voiceConfig' })
    }

    // A hotkey recording left running would swallow the very keys this screen is being left by.
    if (screen !== 'voice' && voiceCapturing) {
      setVoiceCapturing(null)
      send({ type: 'voiceStopCapture' })
    }
  }

  /** The bubble beside the heart opens the very same screen the menu's own row does. */
  const openFeedback = () => {
    setMenu(null)
    openScreen('feedback')
  }

  /**
   * What every entry of the menu says without being opened.
   *
   * These are the answers people open the screens for - how many servers are up, which mode the next tab
   * starts in, whether a phone can reach this IDE at all. Cheap to compute and worth the trip saved.
   */
  const menuSummary: MenuSummary = {
    history: history?.length ?? null,
    statistics: achievementsEarned,
    mcp: mcpServers
      ? {
          connected: mcpServers.filter((server) => server.status === 'connected').length,
          total: mcpServers.length,
        }
      : null,
    plugins: pluginsInstalled?.length ?? null,
    appearance: appearanceSummary(t, theme?.choice ?? '', textSize),
    sounds: t.common.countOn(SOUND_IDS.filter((sound) => !isMuted(soundPrefs, sound)).length),
    // The three values behind "New chats", each named the way its own list names it. "As last chosen" is
    // an answer here rather than a blank: it IS what is set, and it is what most of these rows say.
    newChat: {
      model: prefs.newTabModel
        ? newTabModelOptions(t, startingModels, customModels, prefs.model).find(
            (option) => option.id === prefs.newTabModel,
          )?.label ?? prefs.newTabModel
        : t.newChat.lastUsed,
      effort: prefs.newTabEffort || t.newChat.lastUsed,
      mode: modeMenuOptions(t, availableModes).find((option) => option.id === normalizeMode(prefs.mode))?.label ?? '',
    },
    restoreTabs: restoreTabs ? t.restoreTabs.on : t.restoreTabs.off,
    shareEditor: shareEditor ? t.shareEditor.on : t.shareEditor.off,
    spellcheck: spellcheck ? t.spellcheck.on : t.spellcheck.off,
    composerLayout: composerLayoutOptions(t).find((option) => option.id === chosenLayout)?.label ?? '',
    pasteCollapse: pasteCollapseSummary(t, pasteCollapse),
    sendKey: sendKeySummary(sendKey),
    settingSources: settingSourcesSummary(settingSources, t),
    calmColors: calmColorsSummary(t, calmVivid),
    indicators: indicatorsSummary(t, hiddenIndicators),
    improvePrompt: improveInstructions.instructions.trim()
      ? t.settings.improveSummary.custom
      : t.settings.improveSummary.builtIn,
    customModels: customModels.length > 0 ? t.customModels.count(customModels.length) : t.customModels.none,
    // The language it listens in, written in itself as in the picker - or that there is nothing to
    // listen with yet, which is the answer somebody opening this row for the first time needs.
    voice: voice.enabled
      ? voice.languages.find((entry) => entry.code === voice.language)?.native ?? voice.language
      : t.voice.off,
    // Written in itself, as in the picker: the row is read by somebody who may be looking for a way out
    // of a language they cannot read.
    language: nativeName(locale),
    usageStats:
      usageStats?.consent === 'granted'
        ? t.usageStats.on
        : usageStats?.consent === 'declined'
          ? t.usageStats.off
          : t.usageStats.unasked,
    // The word alone, and its colour. The sentence that used to stand under it belongs to the screen
    // behind the row - see RemoteSummary.
    remote: {
      label: remoteState(t, remote.state).label,
      tone: remoteState(t, remote.state).tone,
    },
    // The same shape as remote above, and for the same reason: the row and the screen must not disagree
    // about which account is in force (see accountState).
    accounts: accountState(t, accounts),
    version: pluginVersion,
  }

  /**
   * Open the MODEL/EFFORT/MODE selector - or close it with a second click on the same button. The menu's
   * scrim deliberately does not cover the header and, in left/right, the top of the side rail, where these
   * buttons stand (see .menuScrim and Header.onOpenMenu - the same trick already stands there): otherwise
   * the button would not be clickable while its own popup is open. A second click on the button itself the
   * scrim does not catch, so we toggle ourselves rather than rely on a click outside the menu.
   */
  const openSelector = (kind: SelectorKind, anchor: Anchor) => {
    if (menu?.kind === kind) {
      setMenu(null)
      return
    }
    setSideMenu((current) => ({ ...current, open: false }))
    setMenu({ kind, anchor })
  }

  /**
   * What the editor's chip in the field shows (see EditorChip): there whenever the editor has something to
   * show, the setting off included - then muted, unless this tab's next message goes with it all the same.
   */
  const editorShown = editorContext
    ? (() => {
        const on = editorGoes(shareEditor, editorOnce[active], editorContext)
        return { ref: editorContext, on, muted: !shareEditor && !on, open: menu?.kind === 'editor' }
      })()
    : null

  /** The same toggle for the editor's chip in the field, and for the same reason (see [openSelector]). */
  const openEditorMenu = (anchor: Anchor) => {
    if (menu?.kind === 'editor') {
      setMenu(null)
      return
    }
    setSideMenu((current) => ({ ...current, open: false }))
    setMenu({ kind: 'editor', anchor })
  }

  /**
   * An entry of the chip's menu (see editorMenu). The setting either way is the setting itself, the same
   * switch as in the settings, and it takes this tab's exception away with it; the middle entry is this one
   * message the other way, for the file and lines on screen now.
   */
  const pickEditor = (id: string) => {
    if (!editorContext) return
    if (id === EDITOR_ONCE) {
      const once = { key: editorKey(editorContext), on: !shareEditor }
      setEditorOnce((current) => ({ ...current, [active]: once }))
      return
    }
    setEditorOnce((current) => {
      const { [active]: _gone, ...rest } = current
      return rest
    })
    const on = id === EDITOR_ALWAYS
    if (on !== shareEditor) setShareEditor(on)
  }

  /**
   * What the open menu holds. The editor's has nothing to say once the editor has nothing to show - the
   * file closed while it was open - and then it is not drawn at all.
   */
  const menuWords = !menu
    ? null
    : menu.kind === 'thanks'
      ? thanksMenu(t, shared)
      : menu.kind === 'editor'
        ? editorContext
          ? editorMenu(t, shareEditor, editorChoice(shareEditor, editorOnce[active], editorContext), editorContext)
          : null
        : menuProps(
            t,
            menu.kind,
            models,
            customModels,
            panel.ownModel ?? startingModel,
            tickedModel,
            effort,
            mode,
            availableModes,
            fastOffered ? fastShown : null,
          )

  /** The same toggle for the heart at the row's far end, and for the same reason (see [openSelector]). */
  const openThanks = (anchor: Anchor) => {
    if (menu?.kind === 'thanks') {
      setMenu(null)
      return
    }
    setSideMenu((current) => ({ ...current, open: false }))
    // The tick on "share" belongs to the menu that is open, not to the panel: opened again, it asks again.
    setShared(false)
    setMenu({ kind: 'thanks', anchor })
  }

  /**
   * The panel's own tabs as the strip wants them: a name, a colour and how many conversation groups stand
   * to the left of each.
   *
   * Worked out rather than memoised, and that is not an oversight: this stands below the screen's early
   * returns (the login gate, the crash notice), where a hook would be called on some renders and not on
   * others. It is a handful of entries mapped over a handful of tabs.
   *
   * A run carries the name of the scenario it is a run of rather than a word of its own: two runs of two
   * scenarios open at once are told apart by nothing else, and "Run" twice in the strip says nothing.
   *
   * And with two runs of ONE scenario the name is not enough either, so it is followed by whatever tells
   * them apart - the first answer each was given, or the minute it started (see runMarks). Worked out
   * over all the runs at once rather than for each tab on its own, because the commonest second start is
   * the same round of work against the same ticket, and two labels computed alone would be the same
   * words.
   */
  /*
   * The labels, worked out ONCE for both places that draw one.
   *
   * The tab in the strip and the header of the run's own screen say the same thing about the same run,
   * and a set worked out twice is two chances to say different things - the rule is over the whole set,
   * so it is not enough that both call the same function. It is also work: the panel redraws several
   * times a second while a run beats, and this is quadratic in the number of runs open.
   *
   * A plain value rather than a remembered one, for the reason the tabs below are: this is past the
   * file's early returns, where a hook would be called on some renders and not on others.
   */
  const watched = watchedRuns(panelTabs, liveRuns, scenarioRuns)
  const runLabels = runMarks(watched)

  const headerPanelTabs = ((): PanelTab[] => {
    const groups = groupOrder(sessions)

    return panelTabs.map((tab) => {
      const runId = runOfTab(tab.id)
      const run = runId ? watched.find((one) => one.id === runId) : undefined

      return {
        id: tab.id,
        at: placeIn(tab.place, groups),
        active: active === tab.id,
        title: panelTabTitle(tab.id, watched, runLabels),
        color: tab.id === STATISTICS_GROUP ? STATISTICS_COLOR : SCENARIO_COLOR,
        closeLabel:
          tab.id === STATISTICS_GROUP
            ? t.header.closeStatistics
            : tab.id === SCENARIOS_GROUP
              ? t.header.closeScenarios
              : t.header.closeRun,
        /*
         * The dot, for the two tabs that are about work rather than about a screen.
         *
         * A run answers for itself; the hub answers for every run of this project, because a run the
         * clock raised at nine opens no tab of its own and the hub's row is the only place it shows.
         * The words are the run's own states - the same ones its pill is written with, so the strip and
         * the screen behind it do not describe the same run in two vocabularies.
         */
        state:
          tab.id === SCENARIOS_GROUP ? liveDot(liveRuns) : run ? runDot(run) : undefined,
        hint:
          tab.id === SCENARIOS_GROUP
            ? hubHint(t, liveDot(liveRuns))
            : run
              ? t.scenarios.runStates[run.state]
              : undefined,
      }
    })
  })()

  /**
   * The tabs holding a conversation to fork - see Header.forkable. A tab nobody has written into has nothing
   * to carry; one restored or opened from the history is named by the shell before it is ever looked at (the
   * `conversation` message), so its button is live while its feed is still empty.
   *
   * Worked out on every draw rather than memoised: this stands below the sign-in screen's early return, where
   * a hook would change the count of hooks between draws. The test stops at the first message of the person's.
   */
  const forkable = new Set(
    sessions
      .filter((session) => {
        const state = panels[session.id]
        return Boolean(state?.sessionId) || Boolean(state?.items.some((item) => item.kind === 'user'))
      })
      .map((session) => session.id),
  )

  /**
   * The closed tabs "Recently closed" offers - those not open again by some other road: a conversation picked
   * in the history since, the statistics opened from the menu. The IDE skips them the same way when the key is
   * pressed (see ClosedTabs.take), so the list and the key agree on what comes back next. The panel's own tabs
   * wear their names in today's language, as on the strip; a run keeps the name it had.
   */
  const reopenable = ((): (ClosedTab & { name: string })[] => {
    const held = new Set(sessions.map((session) => panels[session.id]?.sessionId).filter(Boolean))

    return closedTabs
      .filter((tab) =>
        tab.kind === 'panel'
          ? !panelTabs.some((open) => open.id === tab.id)
          : !(tab.conversationId && held.has(tab.conversationId)),
      )
      .map((tab) => ({
        ...tab,
        name:
          tab.id === STATISTICS_GROUP
            ? t.header.statistics
            : tab.id === SCENARIOS_GROUP
              ? t.header.scenarios
              : tab.title,
      }))
  })()

  /**
   * Closing a conversation's tab - the cross on the tab and the panel's close key both come here.
   *
   * Any tab closes like an ordinary one, the last one included - then there is nothing to show, but the
   * header and its buttons (history, MCP, plugins) stay: they are not tied to whether a conversation is
   * open.
   */
  const closeSession = (id: string) => {
    // The last words typed into its field go before the close does, rather than dying with the pause that was
    // waiting to save them: the IDE keeps the closed tab to be opened again, field and all (see ClosedTabs.kt).
    const pending = draftSaves.current[id]
    if (pending) {
      window.clearTimeout(pending.timer)
      delete draftSaves.current[id]
      send({ type: 'saveDraft', sessionId: id, draft: pending.draft })
    }
    // What the IDE was last told about this field is about a tab that is going; the field it may come back
    // with is told afresh (see `drafts`).
    delete draftsSent.current[id]
    send({ type: 'closeSession', sessionId: id })
    forgetFeed(id)
    // Both the collected output and what is still running: without the second, a later answer from
    // the shell would start the record up again - for a conversation that no longer exists.
    forgetShellCommands(id)
    forgetSide(id)
    setShellRuns((current) => {
      if (!(id in current)) return current
      const next = { ...current }
      delete next[id]
      return next
    })
    // The draft of a conversation that no longer exists, and what its rewrites were about: both are
    // about a field nobody can open again, and both hold on to whatever was attached to that draft.
    setDrafts((current) => {
      if (!(id in current)) return current

      const next = { ...current }
      delete next[id]
      return next
    })
    forgetImproveSource(id)
    // And what was being answered to a question of that conversation - see askDrafts.
    forgetAskDrafts(id)
    const next = sessions.filter((session) => session.id !== id)
    setSessions(next)
    // The neighbour in the strip, and one of this panel's own tabs just as readily as a chat: the
    // empty screen is for an empty strip (see tabAfterClosing). It takes the keyboard as a picked tab does
    // (see pickTab): the field that had it is gone with its tab.
    if (active === id) pickTab(tabAfterClosing(sessions, panelTabs, id) || MAIN_SESSION)
  }

  /**
   * A tab the person chose - a click on the strip, Enter on a tab, the panel's keys, the neighbour of the
   * open tab they closed - and the keyboard goes with it into the tab's field, the way it does after "+" and
   * a fork (see startSession) and after a conversation picked in the history or the search (see resume).
   *
   * Reported (0.13.25): switching to another conversation left the keys with nobody, and every switch cost
   * a click into the field before the next prompt could be typed. The press on the strip keeps the focus
   * where it was (see startDrag in Header), which is the field only if the person had been typing - not
   * after reading the feed or coming back from the editor. A tab with no field - the statistics, the hub -
   * has nothing to take it; a run being watched has the main thread's field, and that one does.
   *
   * Only on a real change, so the second press of a double click - the tab's rename - finds nothing to
   * take the keyboard away from the name. The IDE switching tabs on its own (a restore, a tab closed from
   * the phone) does not come here: nobody in this panel asked for the field.
   */
  const pickTab = (id: string) => {
    if (id === active) return
    setActive(id)
    setFocusToken((current) => current + 1)
  }

  /**
   * One of the panel's own keys (see PanelKeys.kt). They are the IDE's actions, so they never arrive here
   * as key presses - the IDE caught the press with the focus in the panel and says which command it was.
   *
   * A key does what the mouse could do from where it is: with a question or the menu open over the strip,
   * the tabs are out of the mouse's reach, and they are out of the keys' too.
   */
  const pressPanelKey = (command: PanelKeyCommand) => {
    if (sideMenu.open) {
      // As a press of the row it names would: the menu over the strip the tab comes back to goes away first.
      if (reachesPastMenu(command, sideMenu.screen, reopenable.length) && !document.querySelector('[aria-modal="true"]')) {
        setSideMenu({ open: false, screen: 'menu' })
        reopenTab()
      }
      return
    }

    // Over the search window the tab keys walk its own tabs - the ones the mouse reaches there. Only when it is
    // the one window up: a question standing over it keeps every key off what lies under it.
    const windows = document.querySelectorAll('[aria-modal="true"]')
    if (windows.length === 1 && windows[0]?.hasAttribute('data-acc-search')) {
      if (command === 'nextTab' || command === 'previousTab') {
        setSearch((current) => ({ ...current, tab: searchTabBeside(current.tab, command === 'nextTab' ? 1 : -1) }))
      }
      return
    }
    if (windows.length > 0) return

    switch (command) {
      case 'nextTab':
      case 'previousTab': {
        const target = tabBeside(stripTabs(sessions, panelTabs), active, command === 'nextTab' ? 1 : -1)
        // Straight into the field (see pickTab): the hand that switched tabs with a key is on the keyboard,
        // and the next thing it does is type.
        if (target) pickTab(target)
        return
      }

      case 'newTab':
        startSession(`session-${Date.now()}`)
        return

      // The one closed last, whatever kind - the IDE knows which (see ClosedTabs.kt).
      case 'reopenTab':
        reopenTab()
        return

      case 'closeTab':
        if (isPanelTab(active)) {
          closePanelTab(active)
          return
        }
        if (!sessions.some((session) => session.id === active)) return
        if (stillWorking(panels[active])) setClosingWorking(active)
        else closeSession(active)
        return

      case 'queue':
        setQueueToken((current) => current + 1)
        return

      // Nothing on a tab with no conversation in it, or over an agent's log: there is no feed to answer.
      case 'previousPrompt':
      case 'nextPrompt':
        feedNavigation.current?.step(command === 'nextPrompt' ? 1 : -1)
        return

      case 'firstPrompt':
        feedNavigation.current?.first()
        return

      case 'toBottom':
        feedNavigation.current?.bottom()
        return

      // The tab on screen, when it holds a conversation that exists - the tab's menu offers it on the same terms.
      case 'terminal':
        if (sessions.some((session) => session.id === active) && panels[active]?.sessionId) continueInTerminal(active)
        return
    }
  }
  pressPanelKeyRef.current = pressPanelKey

  /**
   * A closed tab is back (see reopenTab). A conversation's tab is on the strip by now - the IDE sent the list
   * first, and its field before this - so it only has to be put on screen, with the keyboard in its field as
   * after any tab picked by hand (see pickTab). One of the panel's own tabs the page opens itself.
   */
  const takeReopened = (sessionId: string | undefined, panel: string | undefined, place: TabPlace | undefined) => {
    if (sessionId) {
      setActive(sessionId)
      setFocusToken((current) => current + 1)
      return
    }
    if (panel && isPanelTab(panel)) reopenPanelTab(panel, placeFromWire(place))
  }
  takeReopenedRef.current = takeReopened

  /**
   * The hint on the open tab's cross: its key, and the one that brings it back - said where a close is made,
   * which is where somebody who closed the wrong tab looks first.
   */
  const closeTabHint = ((): string => {
    const close = keyText(panelKeys.closeTab)
    const reopen = keyText(panelKeys.reopenTab)
    return close && reopen ? t.header.closeHint(close, reopen) : close
  })()

  const header = (
    <Header
        sessions={tabs}
        layout={composerLayout}
        activeSession={active}
        onPickSession={pickTab}
        onCloseSession={closeSession}
        onNewSession={() => startSession(`session-${Date.now()}`)}
        onFork={forkWhole}
        forkable={forkable}
        onReorderGroups={reorderGroups}
        onReorderTabs={reorderTabs}
        onNameSession={nameSession}
        naming={namingTab}
        onNaming={setNamingTab}
        conversationOf={(tab) => panelsRef.current[tab]?.sessionId}
        onCopySessionId={(tab) => {
          const conversation = panelsRef.current[tab]?.sessionId
          if (!conversation) return
          void copyToClipboard(conversation)
          // Counted like the browser menu's entry and /status (see PanelContextMenu.kt).
          send({ type: 'stat', kind: 'feature', id: 'session_info' })
        }}
        terminalOf={(tab) => panelsRef.current[tab]?.terminal}
        onContinueInTerminal={continueInTerminal}
        onReturnToInput={returnToInput}
        onOpenMenu={openMenu}
        panelTabs={headerPanelTabs}
        onPickPanelTab={pickTab}
        onClosePanelTab={closePanelTab}
        newTabKey={keyText(panelKeys.newTab)}
        closeTabKey={closeTabHint}
        calls={calls}
      />
  )

  /**
   * The usage rings and the day's tokens, built once for whoever draws them.
   *
   * Where they stand depends on the layout and nowhere on what they say: the status line under the field
   * in the ordinary layout (see StatusBar), the row of buttons in compact, a row of their own in the side
   * rail (both see Composer). Only one of those is on the screen at a time, so this node is drawn once
   * however many places are handed it.
   */
  const metersNode = metersShown(indicators) ? (
    <UsageMeters todayTokens={usage.todayTokens ?? '…'} usage={usage} shown={indicators} />
  ) : null

  /**
   * A permission, a question, the task list with the branch and the PR, the queue, the quotes - the whole
   * stack of cards above the input field. In bottom and compact it stands right in the dock (see below),
   * while in left/right it travels through a portal into the side rail spanning the panel's full height
   * (see railNode) - for the same reasons as Composer's MODEL/EFFORT/MODE: the field and the feed are left
   * as a clean pair of two blocks one above the other, with no cards wedged in between.
   */
  /**
   * The usage statistics' question is answered from the card or from the switch - one road for both, so
   * the card goes the moment either is used. Shown as answered at once rather than after the IDE confirms:
   * the answer is written in a second, and a card that lingers under the press reads as a press that did
   * not take. A plain function rather than a hook: it stands below the sign-in screen's early return.
   */
  const answerUsageStats = (granted: boolean) => {
    send({ type: 'setUsageStats', granted })
    setUsageStatsState((current) => ({ consent: granted ? 'granted' : 'declined', lastSent: current?.lastSent ?? 0 }))
  }

  const dockCards = (
    <>
      <PermissionPanel
        item={permission}
        asker={permissionAsker ? { label: agentLabel(permissionAsker), meta: permissionAsker.meta } : undefined}
        composerEmpty={!draftReady}
        onDecide={decidePermission}
      />

      {/* The usage question waits its turn: while the agent is asking something of the person, that is
          the card they should be reading, and a request of ours on top of it would be in the way. */}
      {usageStats?.consent === 'unknown' && !permission && !ask ? (
        <UsageConsentCard onAnswer={answerUsageStats} onMore={() => openScreen('usageStats')} />
      ) : null}

      <AskPanel
        key={ask?.id ?? 'none'}
        item={ask}
        // The ticks and the words live outside the card, so being built again over them - a tab switched,
        // the layout moved this whole stack - costs nothing (see askDrafts).
        draft={(ask ? askDrafts[active]?.[ask.id] : undefined) ?? EMPTY_ASK_DRAFT}
        onDraft={(next) => {
          if (ask) editAskDraft(active, ask.id, next)
        }}
        composerEmpty={!draftReady}
        // While an unanswered permission hangs beside it, the digits belong to that one: two panels
        // listening to the same key would both answer at once.
        hotkeys={!permission}
        onSubmit={sendAnswers}
        onDismiss={dismissAsk}
      />

      <TaskListPanel item={latestTodo(panel.items)} layout={composerLayout} />

      {/* What the conversation's mods say - nothing without a mod (see ModDock). */}
      <ModDock status={panel.modStatus} panes={panel.modPanes} toast={panel.modToast} />

      {/* Nearest the field of everything that answers: it answers what was typed in it a moment ago. */}
      <SideQuestionCard
        thread={sideThreads[active] ?? NO_THREAD}
        onCancel={(id) => send({ type: 'sideQuestionCancel', sessionId: active, id })}
        onAskAgain={(exchange) => askAside(active, exchange.question, exchange.id)}
        onAskInChat={(question) => {
          // Through the composer, so it is one step of the undo history over whatever was being written.
          applyTokens(active, [{ kind: 'text', value: question }])
          setFocusToken((current) => current + 1)
        }}
        onClose={() => sideStep(active, { kind: 'hide' })}
        onOpenLink={openLink}
      />

      {/* Right over the queue it explains: while a terminal holds the conversation, what is typed waits there. */}
      <TerminalCard
        state={panel.terminal}
        refused={panel.terminalRefused}
        onShow={() => send({ type: 'showTerminal', sessionId: active })}
        onBack={() => send({ type: 'fromTerminal', sessionId: active })}
        onDismiss={() => dispatchPanel({ session: active, action: { kind: 'terminalRefused' } })}
      />

      <Queue
        items={sessionQueue}
        sessionId={active}
        onReorder={(from, to) => {
          const next = [...sessionQueue]
          const [moved] = next.splice(from, 1)
          if (moved) next.splice(to, 0, moved)
          send({ type: 'reorderQueue', sessionId: active, ids: next.map((item) => item.id) })
        }}
        onRemove={(id) => send({ type: 'unqueuePrompt', sessionId: active, id })}
        onEdit={(id) => send({ type: 'takeQueued', sessionId: active, id })}
        // Only while there is a turn to wait out: with none, the message in the field simply goes when sent,
        // and a place in a queue that has nothing to wait for would promise an order that does not exist.
        editing={running ? (queueEdits[active] ?? null) : null}
        sendKey={sendKey}
        held={panel.queueHeld}
        terminal={panel.terminal !== undefined}
      />

      <Quotes
        items={draft.quotes}
        onRemove={(id) => editDraft(active, { quotes: draft.quotes.filter((quote) => quote.id !== id) })}
      />
    </>
  )

  return (
    <LocaleProvider locale={locale}>
    <OpenFileContext.Provider value={openFile}>
    <OpenPictureContext.Provider value={openPicture}>
    <KnownFilesContext.Provider value={known}>
    <MissingFilesContext.Provider value={missingFiles}>
    <AgentTranscriptContext.Provider value={transcripts}>
    <OpenAgentContext.Provider value={openAgent}>
    <div
      className={s.panel}
      ref={setPanelNode}
      data-anchor={dockAnchor}
      data-acc-hidden={!showing || undefined}
      data-layout={composerLayout}
      /* One attribute for the whole holiday layer, in the manner of data-layout beside it: what it
         switches on is the Send button's ice, which is that button's own fill rather than a node
         anyone could render here (see composer.module.css). */
      data-holiday={holiday ? '' : undefined}
    >
      {/* The hover hints of every marked control at once - drawn into the body, so its place in this
          tree carries no meaning beyond being mounted with the panel. */}
      <Tooltips />
      {/* The picture behind an image chip, under the pointer - the same kind of layer as the hints. */}
      <ImagePreview />

      {header}

      {/* Killed only when asked - the work itself is stopped by the CLI, and it reports the end through
          an ordinary notification: the chip leaves by itself, and faking its end on our side serves
          nothing. */}
      {stopping ? (
        <Confirm
          title={stopping.title}
          subject={stopping.subject}
          confirmLabel={t.chrome.confirm.stop}
          onCancel={() => setStopping(null)}
          onConfirm={() => {
            send({ type: 'stopTask', sessionId: active, taskId: stopping.id })
            setStopping(null)
          }}
        />
      ) : null}

      {/* The close key over a tab whose agent is working: closing stops the work and drops the tab's queue,
          and the key may have been meant for the editor. Enter closes, as asked; Escape keeps the tab. */}
      {closingWorking && sessions.some((session) => session.id === closingWorking) ? (
        <Confirm
          title={t.chrome.confirm.closeWorking}
          subject={sessions.find((session) => session.id === closingWorking)?.title ?? ''}
          note={t.chrome.confirm.closeWorkingNote(keyText(panelKeys.reopenTab))}
          confirmLabel={t.chrome.confirm.close}
          onCancel={() => {
            setClosingWorking(null)
            setFocusToken((current) => current + 1)
          }}
          onConfirm={() => {
            const id = closingWorking
            setClosingWorking(null)
            closeSession(id)
          }}
        />
      ) : null}

      {rewinding && rewinding.session === active ? (
        <RewindDialog
          item={rewinding.item}
          code={rewinding.code}
          choice={rewinding.choice}
          onChoice={(choice) => setRewinding((current) => (current ? { ...current, choice, refusal: undefined } : current))}
          running={running}
          queued={panel.queue.length}
          working={rewinding.working}
          refusal={rewinding.refusal}
          onRewind={confirmRewind}
          onFork={rewindInFork}
          onCancel={() => setRewinding(null)}
        />
      ) : null}

      {loggingOut ? (
        <Confirm
          title={t.accounts.logoutConfirm}
          subject={loggingOut.label}
          confirmLabel={t.accounts.logout}
          onCancel={() => setLoggingOut(null)}
          onConfirm={() => {
            send({ type: 'accountLogout', id: loggingOut.id })
            setLoggingOut(null)
          }}
        />
      ) : null}

      {search.open ? (
        <Search
          tab={search.tab}
          onTab={(tab) => setSearch((current) => ({ ...current, tab }))}
          query={search.query}
          onQuery={(query) => setSearch((current) => ({ ...current, query }))}
          matchCase={search.matchCase}
          wholeWords={search.wholeWords}
          onMatchCase={(matchCase) => setSearch((current) => ({ ...current, matchCase }))}
          onWholeWords={(wholeWords) => setSearch((current) => ({ ...current, wholeWords }))}
          hits={searchAnswer.hits}
          answerScope={searchAnswer.scope}
          counts={searchAnswer.counts}
          total={aiSearch.answered && search.tab === 'ai' ? aiSearch.hits.length : searchAnswer.total}
          loading={searchLoading}
          answered={searchAnswer.answered}
          error={searchAnswer.error}
          aiQuery={search.aiQuery}
          onAiQuery={(aiQuery) => setSearch((current) => ({ ...current, aiQuery }))}
          aiHits={aiSearch.hits}
          aiRunning={aiSearch.id !== ''}
          aiError={aiSearch.error}
          aiAnswered={aiSearch.answered}
          aiSteps={aiSearch.steps}
          aiSeconds={aiSeconds}
          onRunAi={runAiSearch}
          onCancelAi={cancelAiSearch}
          hasChat={Boolean(panel.sessionId)}
          onPick={(hit) =>
            search.tab === 'ai' ? jumpToHit(hit, [], aiSearch.hits) : jumpToHit(hit, searchAnswer.terms, searchAnswer.hits)
          }
          onClose={resetSearch}
          onDismiss={closeSearch}
        />
      ) : null}

      {active === STATISTICS_GROUP && statsTab.open ? (
        <StatisticsTab
          data={statistics}
          view={statsTab.view}
          onView={(view) => setStatsTab((current) => ({ ...current, view }))}
          version={pluginVersion}
        />
      ) : active === SCENARIOS_GROUP ? (
        <ScenariosTab
          scenarios={scenarios}
          runs={scenarioRuns}
          liveRuns={liveRuns}
          schedules={scenarioSchedules}
          schedulesUnread={schedulesUnread}
          onSchedule={(scenario, scheduleId, hour, inputs) =>
            send({
              type: 'scenarioSchedule',
              scenarioId: scenario.id,
              scope: scenario.scope,
              scheduleId,
              at: hour.at,
              repeat: hour.repeat,
              weekday: hour.weekday,
              inputs,
            })
          }
          onUnschedule={(scheduleId) => send({ type: 'scenarioUnschedule', scheduleId })}
          queue={scenarioQueue}
          queueUnread={queueUnread}
          onQueue={queueScenario}
          onDequeue={(entryId) => send({ type: 'scenarioQueueRemove', entryId })}
          onMoveQueued={(entryId, by) => send({ type: 'scenarioQueueMove', entryId, by })}
          onQueueMode={(entryId, afterSuccess) => send({ type: 'scenarioQueueMode', entryId, afterSuccess })}
          onQueueGoOn={() => send({ type: 'scenarioQueueGoOn' })}
          onQueueClear={() => send({ type: 'scenarioQueueClear' })}
          canShare={canShareScenarios}
          models={models}
          customModels={customModels}
          outcome={scenarioOutcome}
          onDismissOutcome={() => setScenarioOutcome('')}
          view={scenariosView}
          onView={setScenariosView}
          shown={scenariosShown}
          onShown={setScenariosShown}
          draftingSince={scenarioDraft.at}
          draftError={scenarioDraft.error}
          drafted={scenarioDraft.scenario}
          onDraft={draftScenario}
          onCancelDraft={cancelScenarioDraft}
          onDraftTaken={takeScenarioDraft}
          onSave={(scenario, scope) => send({ type: 'scenarioSave', scenario, scope })}
          onDelete={(id, scope) => send({ type: 'scenarioDelete', id, scope })}
          onDuplicate={(id, scope) => send({ type: 'scenarioDuplicate', id, scope })}
          onPlace={(move) => send({ type: 'scenarioPlace', ...move })}
          onRun={(scenario, inputs) => startScenario(scenario, inputs)}
          onOpenRun={openRun}
          onDeleteRun={(runId) => send({ type: 'scenarioRunDelete', runId })}
          onStarRun={(runId, starred) => send({ type: 'scenarioRunStar', runId, starred })}
          onPauseRun={(runId) => send({ type: 'scenarioPause', runId })}
          onResumeRun={(runId) => send({ type: 'scenarioResume', runId })}
          onStopRun={(runId) => send({ type: 'scenarioStop', runId })}
        />
      ) : runOfTab(active) ? (
        <ScenarioRunTab
          run={runRecords[runOfTab(active)] ?? null}
          // The same label the tab carries, from the same set - it is empty unless another run of this
          // scenario is open too (see runMarks).
          mark={runLabels[runOfTab(active)] ?? ''}
          log={
            runLog && runLog.runId === runOfTab(active)
              ? {
                  key: runLog.key,
                  found: runLog.found,
                  loaded: runLog.loaded,
                  earlierPages: runLog.state.earlierPages,
                  items: runLog.state.items,
                }
              : null
          }
          // The record is opened rather than emptied: the answer has to find the step it belongs to when
          // it arrives, and the pages after the first one are asked for with the conversation named here.
          onOpenLog={(key, conversationId) => {
            setRunLog({
              runId: runOfTab(active),
              key,
              conversationId,
              found: false,
              loaded: false,
              state: initialPanelState,
            })
            send({ type: 'scenarioLog', runId: runOfTab(active), key, conversationId })
          }}
          onCloseLog={() => setRunLog(null)}
          onLoadEarlier={loadEarlierLog}
          onPause={() => send({ type: 'scenarioPause', runId: runOfTab(active) })}
          onResume={() => send({ type: 'scenarioResume', runId: runOfTab(active) })}
          onStop={() => send({ type: 'scenarioStop', runId: runOfTab(active) })}
          onContinue={() => send({ type: 'scenarioContinue', runId: runOfTab(active) })}
          // The main thread's conversation opened the way a past conversation is opened from the history:
          // the same rule about which tab (see resume), and the run's name on it.
          onOpenChat={() => {
            const run = runRecords[runOfTab(active)]
            if (!run?.headConversationId) return
            resume(
              {
                id: run.headConversationId,
                title: run.scenarioName,
                updatedAt: run.finishedAt || run.startedAt,
                messages: 0,
                titleSource: 'heuristic',
              },
              // The tab has to be told what it is taking on: every message of that transcript says the
              // agent is the main thread of a run, and an agent that goes on believing it answers this
              // button's promise with "I do not write files in this role" (see AFTER_SCENARIO_HEAD).
              true,
            )
          }}
          onAnswer={(allow, text) => send({ type: 'scenarioAnswer', runId: runOfTab(active), allow, text })}
          onOpenLink={openLink}
          composer={
            /*
             * The same field a chat has, for the run's main thread: files, pictures, pasted text, dictation
             * and the sparkle all behave as they do in a conversation, because it is the same component on the
             * same draft machinery - keyed by this tab. What it has no use for stays out: commands, the shell
             * through "!", the side question and the queue (see forConversation - the main thread only reads),
             * the model and the meters (the run's, not the field's), the editor's chip and Stop.
             */
            <div
              className={`${composer.dock} ${composer.dockAlone}`}
              data-layout={composerLayout === 'compact' ? 'compact' : 'bottom'}
            >
            <Composer
              sessionId={active}
              tokens={draft.tokens}
              streaming={false}
              planMode={false}
              contextPercent={0}
              pasteCollapseLines={pasteCollapse}
              sendKey={sendKey}
              commands={NO_COMMANDS}
              models={null}
              customModels={NO_MODELS}
              meters={null}
              indicators={NO_INDICATORS}
              files={files}
              imageBaseCount={tellImageBase}
              focusToken={focusToken}
              // No queue here: the queue key is this field's Send (see Composer.pressQueueKey).
              queueToken={queueToken}
              // Its own place at the foot of the run, whatever the chat's layout: the side rail of left/right
              // belongs to a conversation's screen.
              layout={composerLayout === 'compact' ? 'compact' : 'bottom'}
              placeholder={t.scenarios.run.tellPlaceholder}
              forConversation={false}
              fileDragOver={fileDragOver}
              onTokensChange={changeDraft}
              onAttach={() => send({ type: 'pick' })}
              onDropFiles={(paths) => send({ type: 'dropped', paths })}
              registerInsert={registerInsert}
              registerApply={registerApply}
              onImprove={improvePrompt}
              improving={improving !== null}
              improveRetry={improveSources[active] !== undefined}
              improveError={improveErrorText}
              improveRestore={improving?.sessionId !== active && Boolean(improveSources[active]?.applied)}
              onImproveRestore={restoreDraft}
              voice={{ enabled: voice.enabled, phase: voiceRun }}
              onVoiceStart={() => send({ type: 'voiceStart', mode: 'hold' })}
              onVoiceStop={() => send({ type: 'voiceStop' })}
              voiceGhost={voiceTargetRef.current === active || !voiceTargetRef.current ? voiceInterim : ''}
              voiceError={voiceErrorText}
              onSubmit={tellNow}
              onQueue={tellNow}
              canSubmit={draftReady}
              onStop={() => undefined}
              stopStalled={false}
              onForceStop={() => undefined}
            />
            </div>
          }
        />
      ) : sessions.length === 0 ? (
        <Welcome onStart={() => startSession(MAIN_SESSION)} />
      ) : (
        <div className={s.workArea} data-layout={composerLayout}>
        <div className={s.content}>
        {/* One line directly under the header, where it reads as a shelf ornament rather than as UI.
            Inside .content rather than over .panel: under the left/right layouts the panel is a grid
            whose rail spans its whole height, and a strip drawn across it would cross the chips. */}
        {holiday ? <Garland /> : null}

        <StreamSwitcher
          tabs={agentTabs}
          background={panel.background}
          mainStatus={mainStatus}
          active={resolvedStream}
          onPick={setActiveStream}
          onStop={setStopping}
        />

        <div className={s.body}>
          {/* The flakes take the room behind the feed - .body is already the positioned box that paints
              the feed's background, so the layer covers the feed and nothing above or below it. */}
          {holiday ? <Snowfall /> : null}

          {capsule && capsule.session === active ? (
            <SearchCapsule
              note={capsule.note}
              count={capsule.hits.length}
              at={capsule.at}
              onStep={stepHit}
              onOpen={openSearch}
              onClose={resetSearch}
            />
          ) : null}

          {resolvedStream === 'main' ? (
            /*
             * A feed of its own per tab, rather than one feed shown a different conversation.
             *
             * What it remembers between renders is about a particular chat and its geometry - where the
             * reading was, how tall the feed stood, how many pages of earlier messages have gone in. Kept
             * across a switch of tabs, those measurements described one conversation and were applied to
             * another: a tab where earlier messages had been loaded made the next tab restore a position
             * worked out from a chat it knew nothing about, and it opened neither at the end nor where it
             * was left. Told apart by the tab's own identity, each starts clean.
             *
             * Starting clean is not the same as starting at the end, though, and for a while it was: the
             * one thing worth carrying across a switch - the line being read - travels outside the feed,
             * by the tab it belongs to (see [feedPlace] and feed/place.ts).
             */
            /* The tab's own feed is the one whose messages can be read back out of its transcript - a
               picture the feed no longer holds is previewed from there (see useSaidImages). */
            <SaidImagesContext.Provider value={active}>
            <LiveFeed
              key={active}
              session={active}
              paused={!showing}
              items={panel.items}
              streaming={running}
              streamStatus={streamStatus(t, panel, cards)}
              statusStalled={panel.retry !== undefined}
              cards={cards}
              scrollRef={attachFeed}
              onPlanDecision={decidePlan}
              onDismissError={dismissError}
              onOpenLink={openLink}
              signIn={signInOffer}
              onSettingSources={openSettingSources}
              onTerminal={terminalHere}
              onRevertChanges={revertChanges}
              projectRoot={projectRoot}
              onReuse={reuseMessage}
              onRewind={openRewind}
              onLoadEarlier={loadEarlier}
              onOpenConversation={openOriginal}
              earlierPages={panel.earlierPages}
              focus={feedFocus?.session === active ? feedFocus : undefined}
              onFocused={forgetFeedFocus}
              paint={capsule?.session === active ? capsule.terms : undefined}
              place={feedPlace}
              pins={panel.pins}
              savedPins={panel.savedPins}
              onFindPin={findPin}
              onPin={togglePinned}
              timeline={timeline}
              navigation={feedNavigation}
              onLoadPage={loadPage}
              loadingEarlier={loadingEarlier}
              onNavigate={dropJump}
              onSearch={searchFor}
              onReturnToInput={returnToInput}
              promptsBefore={promptsBefore(panel)}
              unloadedPrompts={unloadedBefore(panel)}
              carryOn={panel.carryOn}
            />
            </SaidImagesContext.Provider>
          ) : (
            <AgentStreamView
              item={activeTask}
              waiting={activeTask ? agentsWaiting(panel.items, cards.answeredAsks).has(activeTask.id) : false}
            />
          )}

          {/* One agent of a fleet, over the whole output area - the feed and the agent screen alike, since
              a workflow's card is read in both (see WorkflowAgentView). */}
          {shownAgent ? (
            <WorkflowAgentView agent={shownAgent.agent} live={shownAgent.live} onClose={closeAgent} />
          ) : null}

          {selection && resolvedStream === 'main' ? (
            <SelectionMenu
              selection={selection}
              onFork={() => {
                // Up to the turn the selection is in, and no further - see forkPointAfter.
                fork(selection.text, forkPointAfter(panel.items, selection.itemId))
                clearSelection()
              }}
              onQuote={() => {
                // As a chip right in the input field, like a file or an image, rather than as a separate
                // block above it: a quote from the agent's output is no worse than an attachment. Through
                // the field, as a reference from the editor goes: there it lands where the caret stood
                // before the words were marked in the feed (see noteCaret), and it is a hand on the field,
                // which also closes the chain of a rewrite - a way back still on offer would take the
                // quote away with it. The field renumbers quotes by their place (see relabelChips); the
                // number here is right for the one road that does not pass the field, the end of the draft.
                const ordinal = draft.tokens.filter((token) => token.kind === 'chip' && token.chip.kind === 'quote').length + 1
                addToDraft({ kind: 'chip', chip: { kind: 'quote', value: `ref${ordinal}`, text: selection.text } })
                clearSelection()
              }}
            />
          ) : null}
        </div>
        </div>

        {/* An empty node - all the markup inside it is drawn through portals: dockCards itself (see
            above) and Composer (see railContainer) - the state and the handlers each stay in their own
            place, while the node stands here so that the .workArea grid can stretch it over the panel's
            full height. */}
        {isSideComposerLayout(composerLayout) ? <div className={s.railColumn} ref={setRailNode} /> : null}
        {isSideComposerLayout(composerLayout) && railNode ? createPortal(dockCards, railNode) : null}

        <div className={composer.dock} data-layout={composerLayout}>
          {isSideComposerLayout(composerLayout) ? null : dockCards}

          <Composer
            sessionId={active}
            tokens={draft.tokens}
            streaming={running}
            planMode={mode === 'plan'}
            contextPercent={context.percent}
            pasteCollapseLines={pasteCollapse}
            sendKey={sendKey}
            commands={commands}
            models={models}
            customModels={customModels}
            meters={metersNode}
            indicators={indicators}
            files={files}
            imageBaseCount={imageBaseCount}
            focusToken={focusToken}
            queueToken={queueToken}
            queueKey={keyText(panelKeys.queue)}
            layout={composerLayout}
            model={model}
            switchedFrom={panel.switchedFrom}
            stuckPick={panel.stuckPick}
            suggestion={panel.suggestion}
            fast={fastShown}
            effort={effort}
            mode={mode}
            onOpenSelector={openSelector}
            onOpenThanks={openThanks}
            onOpenFeedback={openFeedback}
            onOpenSearch={openSearch}
            onOpenScenarios={openScenarios}
            railContainer={railNode}
            fileDragOver={fileDragOver}
            onTokensChange={changeDraft}
            onAttach={() => send({ type: 'pick' })}
            // The chips are assembled by the shell and come back as an ordinary picked - by the same route
            // as a choice through a dialog: only it knows whether this is a file or a folder.
            onDropFiles={(paths) => send({ type: 'dropped', paths })}
            registerInsert={registerInsert}
            registerApply={registerApply}
            onImprove={improvePrompt}
            improving={improving !== null}
            improveRetry={improveSources[active] !== undefined}
            improveError={improveErrorText}
            /* While THIS tab's next take is on its way there is nothing to offer: what the way back leads
               to is about to be decided again, and the answer landing under a line that says otherwise is
               worse than a moment without one. A rewrite running in another tab has nothing to do with
               this one - the slot it occupies is shared, the draft is not. */
            improveRestore={improving?.sessionId !== active && Boolean(improveSources[active]?.applied)}
            onImproveRestore={restoreDraft}
            voice={{ enabled: voice.enabled, phase: voiceRun }}
            /* The button toggles: it starts the hands-free mode, which is the only one a button can mean -
               holding a button down with the mouse while talking is nobody's idea of dictation. */
            onVoiceStart={() => send({ type: 'voiceStart', mode: 'hold' })}
            onVoiceStop={() => send({ type: 'voiceStop' })}
            /* Only in the tab the words are going to: the tail of a sentence being said about another
               conversation has no business hanging under this one's draft. */
            voiceGhost={voiceTargetRef.current === active || !voiceTargetRef.current ? voiceInterim : ''}
            voiceError={voiceErrorText}
            onSubmit={sendNow}
            onQueue={queueNext}
            keyQueues={queueEdits[active] !== undefined}
            editor={editorShown}
            onEditorMenu={openEditorMenu}
            canSubmit={draftReady}
            stopStalled={stopStalled}
            onStop={() => {
              // We are in no hurry to go idle: the status is honestly awaited from a real event rather
              // than put up by ourselves - otherwise a Stop could lie "free" at exactly the moment the
              // agent has genuinely hung.
              send({ type: 'stop', sessionId: active })
              dispatchPanel({ session: active, action: { kind: 'stopRequested' } })
            }}
            onForceStop={() => {
              send({ type: 'kill', sessionId: active })
              dispatchPanel({ session: active, action: { kind: 'status', status: 'idle' } })
            }}
          />

          {/* The tight layouts (compact and left/right) keep MODEL/EFFORT/MODE in the input field itself
              or in the side rail (see Composer) - they have no status row of their own under the field,
              the height is given to the feed. The branch and its PR live in the header (see Header),
              the same under any layout. */}
          {composerLayout === 'compact' || isSideComposerLayout(composerLayout) ? null : (
            <StatusBar
              model={model}
              switchedFrom={panel.switchedFrom}
              stuckPick={panel.stuckPick}
              fast={fastShown}
              effort={effort}
              mode={mode}
              models={models}
              meters={metersNode}
              indicators={indicators}
              onOpen={openSelector}
              onOpenThanks={openThanks}
              onOpenFeedback={openFeedback}
            />
          )}
        </div>
        </div>
      )}

      <SideMenu
        open={sideMenu.open}
        screen={sideMenu.screen}
        summary={menuSummary}
        onPick={openScreen}
        onOpenStatistics={openStatistics}
        onBack={backMenu}
        onClose={closeMenu}
        onOpenLink={openLink}
      >
        {/* Only what is being looked at is built: the MCP and plugin screens are whole lists, and the
            menu is shut far more of the time than it is open. */}
        {sideMenu.open && sideMenu.screen === 'history' ? (
          <History
            conversations={history}
            onOpen={resume}
            closed={reopenable}
            onReopen={(key) => {
              // The tab comes back on the strip, and the menu over it would hide exactly that.
              setSideMenu({ open: false, screen: 'menu' })
              reopenTab(key)
            }}
            reopenKey={keyText(panelKeys.reopenTab)}
            onDelete={
              historyCanDelete
                ? (entry) => {
                    // Off the list at once; the IDE's answer is the list again, with the row gone for good
                    // or back when it was refused - and then a word above the list on why (historyDeleted).
                    deletingHistory.current[entry.id] = entry.title
                    setHistoryRefusal(null)
                    setHistory((current) => current?.filter((item) => item.id !== entry.id) ?? current)
                    send({ type: 'deleteConversation', id: entry.id })
                  }
                : undefined
            }
            onRename={(entry, title) => {
              // Shown at once; the list that comes back after a name put on disk says the last word, so a
              // name the file refused goes back to what it was (see ProjectCatalog.renameConversation).
              setHistory(
                (current) =>
                  current?.map((item) => (item.id === entry.id ? { ...item, title, titleSource: 'user' } : item)) ??
                  current,
              )
              // Open in a tab or not is the IDE's to tell: the tab list here can be a step behind it.
              send({ type: 'renameConversation', id: entry.id, title })
            }}
            isOpen={(id) => tabHolding(id, sessions, (tab) => panelsRef.current[tab]?.sessionId) !== undefined}
            refusal={historyRefusal}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'mcp' ? (
          <Mcp
            servers={mcpServers}
            loading={mcpLoading}
            message={mcpMessage}
            onRefresh={() => {
              setMcpMessage(null)
              loadMcp()
            }}
            onReconnect={(name) => {
              setMcpMessage(null)
              send({ type: 'mcpReconnect', sessionId: active, name })
            }}
            // The login address is opened by the shell in the system browser, and the code from it is
            // caught by the CLI itself: the panel is left waiting for a new status.
            onAuthenticate={(name) => {
              setMcpMessage(null)
              send({ type: 'mcpAuthenticate', sessionId: active, name })
            }}
            onRemove={(name) => {
              setMcpMessage(null)
              send({ type: 'mcpRemove', sessionId: active, name })
            }}
            onAdd={(name, command, transport) => {
              setMcpMessage(null)
              send({ type: 'mcpAdd', sessionId: active, name, command, transport })
            }}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'plugins' ? (
          <Plugins
            installed={pluginsInstalled}
            available={pluginsAvailable}
            marketplaces={marketplaces}
            loading={pluginsLoading}
            message={pluginMessage}
            onRefresh={() => {
              setPluginMessage(null)
              loadPlugins()
            }}
            onInstall={(plugin) => {
              setPluginMessage(null)
              send({ type: 'pluginInstall', plugin })
            }}
            onUninstall={(plugin) => {
              setPluginMessage(null)
              send({ type: 'pluginUninstall', plugin })
            }}
            onEnable={(plugin) => {
              setPluginMessage(null)
              send({ type: 'pluginEnable', plugin })
            }}
            onDisable={(plugin) => {
              setPluginMessage(null)
              send({ type: 'pluginDisable', plugin })
            }}
            onAddMarketplace={(source) => {
              setPluginMessage(null)
              send({ type: 'marketplaceAdd', source })
            }}
            onRemoveMarketplace={(name) => {
              setPluginMessage(null)
              send({ type: 'marketplaceRemove', name })
            }}
            onDismissMessage={() => setPluginMessage(null)}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'settings' ? (
          <SettingsScreen summary={menuSummary} onPick={openScreen} />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'voice' ? (
          <VoiceInput
            settings={voice}
            balance={voiceBalance}
            capturing={voiceCapturing}
            captureProblem={voiceCaptureProblem ? t.voice.badButton : ''}
            onToggle={(enabled) => send({ type: 'voiceEnabled', enabled })}
            onKey={(key) => send({ type: 'voiceKey', key })}
            onRefreshBalance={() => send({ type: 'voiceBalance' })}
            onCapture={(slot) => {
              setVoiceCapturing(slot)
              setVoiceCaptureProblem('')
              send({ type: 'voiceCaptureHotkey', slot })
            }}
            onStopCapture={() => {
              setVoiceCapturing(null)
              send({ type: 'voiceStopCapture' })
            }}
            onClear={(slot) => send({ type: 'voiceClearHotkey', slot })}
            onOpenLanguages={() => openScreen('voiceLanguage')}
            onOpenDevices={() => openScreen('voiceDevice')}
            onTrainingOptOut={(optOut) => send({ type: 'voiceTrainingOptOut', optOut })}
            onOpenSite={() => send({ type: 'openExternal', url: DEEPGRAM_URL })}
            onOpenLink={openLink}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'voiceLanguage' ? (
          <VoiceLanguages
            settings={voice}
            onPick={(language) => {
              send({ type: 'voiceLanguage', language })
              // Back to the screen that sent us here: the list is a step of the voice screen rather than a
              // place to stay, and a choice made is the end of that step.
              setSideMenu({ open: true, screen: 'voice' })
            }}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'voiceDevice' ? (
          <VoiceDevices
            settings={voice}
            onPick={(device) => {
              send({ type: 'voiceDevice', device })
              setSideMenu({ open: true, screen: 'voice' })
            }}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'language' ? (
          <Language
            chosen={language.chosen}
            ide={language.ide}
            onPick={(next) => {
              // Kept here as well as sent: the IDE answers with a `locale` message of its own, but the
              // screen must not sit in the old language for the length of that round trip.
              setLanguage((current) => ({ ...current, chosen: next }))
              send({ type: 'setLanguage', language: next })
            }}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'sounds' ? (
          <Sounds
            prefs={soundPrefs}
            onToggle={(sound) => changeSoundPrefs(toggleSound(soundPrefs, sound))}
            onVolume={(sound, volume) => changeSoundPrefs(setVolume(soundPrefs, sound, volume))}
            // A muted sound plays too: hearing exactly what one is switching off is precisely what the
            // button is pressed for. The volume is taken as it stands right now: otherwise there is
            // nothing to check the slider against.
            onPreview={(sound) => send({ type: 'sound', sound, volume: volumeOf(soundPrefs, sound) })}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'remote' ? (
          <Remote
            status={remote}
            onToggle={(enabled) => send({ type: 'setRemoteEnabled', enabled })}
            onRelay={(url) => send({ type: 'setRelayUrl', url })}
            onPair={() => send({ type: 'startPairing' })}
            onCancelPairing={() => send({ type: 'cancelPairing' })}
            onApprove={() => send({ type: 'approvePairing' })}
            onRefuse={() => send({ type: 'refusePairing' })}
            onRevoke={(deviceId) => send({ type: 'revokeDevice', deviceId })}
            onAbout={() => setSideMenu({ open: true, screen: 'remoteAbout' })}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'accounts' ? (
          <Accounts
            state={accounts}
            // Each account's own figures, drawn beside its name. They are keyed by account already -
            // the rings above the field read the very same book (see UsageBook).
            usage={(id) => usageOf(usageBook, id)}
            note={accountNote}
            onUse={(id) => send({ type: 'accountUse', id })}
            onAdd={() => send({ type: 'accountAdd' })}
            onCancelAdd={() => send({ type: 'accountCancel' })}
            onForget={(id) => send({ type: 'accountForget', id })}
            onLogout={(id) => {
              const account = accounts?.accounts.find((one) => one.id === id)
              setLoggingOut({ id, label: account?.alias.trim() || account?.email || '' })
            }}
            onSignInAgain={(id) => send({ type: 'accountSignIn', id })}
            onStopSignIn={(id) => send({ type: 'accountSignInStop', id })}
            onRename={(id, alias) => send({ type: 'accountRename', id, alias })}
            onDesignLogin={() => send({ type: 'designLogin' })}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'remoteAbout' ? <RemoteAbout /> : null}

        {sideMenu.open && sideMenu.screen === 'newChat' ? (
          <NewChatScreen summary={menuSummary} onPick={openScreen} />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'newChatModel' ? (
          <ChoiceList
            // The starting account's models and the custom ones. What the first entry currently amounts
            // to is said under it: a pin of "as last chosen" that will not name the model is a promise
            // about something unnamed.
            options={newTabModelOptions(t, startingModels, customModels, prefs.model)}
            selected={prefs.newTabModel || LAST_USED}
            onPick={setDefaultModel}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'newChatEffort' ? (
          <ChoiceList
            options={newTabEffortOptions(t, prefs.effort)}
            selected={prefs.newTabEffort || LAST_USED}
            onPick={setDefaultEffort}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'newChatMode' ? (
          <ChoiceList
            // The same list, availability marks and all: a mode this machine or this model cannot do is
            // no better a default than it is a current mode, and saying so in one place but not the
            // other would only puzzle.
            options={modeMenuOptions(t, availableModes)}
            // The saved default rather than what the tab is in right now. They part ways the moment the
            // tab's mode is changed, and that is the whole point of having two controls.
            selected={normalizeMode(prefs.mode)}
            onPick={setDefaultMode}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'composerLayout' ? (
          <LayoutChoice
            options={composerLayoutOptions(t)}
            selected={chosenLayout}
            // The menu steps aside on the choice, unlike the lists beside it. What is chosen here is the
            // shape of the panel itself, and the menu covers exactly the place that changes: staying open
            // would mean picking a layout and then having to dismiss the menu to find out whether it was
            // the one wanted. A sound or a default mode has nothing to look at underneath, so those lists
            // stay where they are.
            onPick={(id) => {
              setComposerLayout(normalizeComposerLayout(id))
              closeMenu()
            }}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'pasteCollapse' ? (
          <PasteCollapse t={t} lines={pasteCollapse} last={pasteCollapseLast} onPick={setPasteCollapse} />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'appearance' ? (
          <Appearance
            t={t}
            size={textSize}
            fontFamily={fontInfo.chosen}
            consoleFont={fontInfo.console}
            theme={theme?.choice ?? ''}
            ideDark={theme?.ideDark ?? true}
            onTextSize={setTextSize}
            onFontFamily={setFontFamily}
            onOpenFonts={() => {
              // Asked every time: a font installed since the last look belongs on the list.
              send({ type: 'fontFamilies' })
              openScreen('font')
            }}
            onTheme={setTheme}
            timeline={timeline}
            onTimeline={setTimeline}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'font' ? (
          <FontFamilies
            t={t}
            families={fontFamilies}
            fontFamily={fontInfo.chosen}
            consoleFont={fontInfo.console}
            onPick={(font) => {
              setFontFamily(font)
              // Back to the screen that sent us here, as the microphone's list does: a choice made ends the step.
              setSideMenu({ open: true, screen: 'appearance' })
            }}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'restoreTabs' ? (
          <RestoreTabs t={t} on={restoreTabs} onToggle={setRestoreTabs} />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'shareEditor' ? (
          <ShareEditor t={t} on={shareEditor} onToggle={setShareEditor} />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'spellcheck' ? (
          <Spellcheck t={t} on={spellcheck} onToggle={setSpellcheck} />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'calmColors' ? (
          <CalmColors vivid={calmVivid} onChange={setCalmColors} />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'indicators' ? (
          <Indicators
            hidden={hiddenIndicators}
            modelLabel={usage.models?.[0]?.label}
            onToggle={toggleShownIndicator}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'customModels' ? (
          <CustomModels models={customModels} onChange={setCustomModels} />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'sendKey' ? (
          <ChoiceList
            options={sendKeyOptions(t)}
            selected={sendKey}
            note={t.sendKey.note}
            onPick={(id) => setSendKey(normalizeSendKey(id))}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'keys' ? (
          <KeysScreen
            keys={panelKeys}
            sendKey={sendKey}
            voice={voice.enabled ? { push: voice.hotkeys.push.caps, hold: voice.hotkeys.hold.caps } : null}
            onOpenKeymap={() => send({ type: 'openKeymap' })}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'claudeConfig' ? (
          <ClaudeConfig
            state={claudeConfig}
            pending={claudeConfigPending}
            failures={claudeConfigFailures}
            onSet={setClaudeConfigValue}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'settingSources' ? (
          <SettingSources
            t={t}
            value={settingSources}
            repository={settingSourcesFacts.repository}
            supported={settingSourcesFacts.supported}
            onPick={setSettingSources}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'improvePrompt' ? (
          <ImprovePrompt
            instructions={improveInstructions.instructions}
            builtIn={improveInstructions.builtIn}
            onChange={(text) => {
              // Kept here as well as sent: the IDE does not answer this with a fresh init, and the screen
              // would otherwise snap back to the old text the moment it is reopened.
              setImproveInstructions((current) => ({ ...current, instructions: text }))
              send({ type: 'setImproveInstructions', text })
            }}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'feedback' ? (
          <Feedback onOpenLink={openLink} onReport={() => openScreen('feedbackLog')} />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'usageStats' ? (
          <UsageScreen
            consent={usageStats?.consent ?? 'unknown'}
            lastSent={usageStats?.lastSent ?? 0}
            onToggle={answerUsageStats}
            onPreview={() => openScreen('usageStatsReport')}
            onOpenLink={openLink}
          />
        ) : null}

        {sideMenu.open && sideMenu.screen === 'usageStatsReport' ? <UsageReportScreen text={usageStatsReport} /> : null}

        {sideMenu.open && sideMenu.screen === 'feedbackLog' ? (
          <FeedbackLog
            text={feedbackReport}
            conversation={reportedSession()?.title ?? ''}
            onCopy={() => {
              if (feedbackReport) send({ type: 'clipboardWrite', text: feedbackReport, html: '' })
            }}
          />
        ) : null}
      </SideMenu>

      {menu && menuWords ? (
        <Menu
          {...menuWords}
          anchor={menu.anchor}
          onClose={() => setMenu(null)}
          onPick={(id) => {
            const kind = menu.kind
            // Every entry but "share" is done with once it is pressed; that one answers inside the menu,
            // so the menu has to still be there to answer in.
            if (kind !== 'thanks' || id !== SHARE) setMenu(null)

            // The last entry of the model menu is a way out of it, not a model: it leads to the screen
            // where one is added (see ADD_MODEL), and choosing it as a model would launch the CLI with
            // the sentinel's own name.
            if (kind === 'model' && id === ADD_MODEL) setSideMenu({ open: true, screen: 'customModels' })
            else if (kind === 'model' && id === FAST_MODE) pickFastMode(fastShown.kind === 'off')
            else if (kind === 'model') pickModel(id)
            if (kind === 'effort') pickEffort(id)
            if (kind === 'mode') setMode(id)
            if (kind === 'editor') pickEditor(id)
            // The page has no browser of its own to open anything with: the address goes out to the shell,
            // and the IDE opens it in the system browser - the same route the PR link takes.
            if (kind === 'thanks') {
              const url = thanksUrl(id)
              if (url) send({ type: 'openExternal', url })
              if (id === SHARE) void copyToClipboard(shareText(t)).then((ok) => setShared(ok))
              // Which way was taken, not that the menu was opened: the achievement counts the different
              // free ways (see Achievements.kt, "thanks"), and the tip is not one of them - see countsAsThanks.
              if (countsAsThanks(id)) send({ type: 'stat', kind: 'thanks', way: id })
            }
          }}
        />
      ) : null}
    </div>
    </OpenAgentContext.Provider>
    </AgentTranscriptContext.Provider>
    </MissingFilesContext.Provider>
    </KnownFilesContext.Provider>
    </OpenPictureContext.Provider>
    </OpenFileContext.Provider>
    </LocaleProvider>
  )
})

// --- Session state ----------------------------------------------------------

/**
 * Whether the agent is still at work in this conversation - what the tab's dot calls "running", and what
 * the panel's close key asks about before it closes the tab (see pressPanelKey in App).
 *
 * The main turn can end while a skill's background subagent (launched outside the ordinary turn cycle,
 * e.g. by /code-review) keeps going - streamStatus already knows to say "Waiting for N subagents" for the
 * same reason. The dot has to agree, or it calls a conversation done while work is still visibly running.
 */
const stillWorking = (panel: PanelState | undefined): boolean =>
  panel !== undefined &&
  (panel.status === 'running' || panel.items.some((item) => item.kind === 'task' && item.pending))

/**
 * What a tab's dot shows. A crashed process matters most: the turn was cut short against its will, and even
 * a tab nobody is looking at has to say so. Next comes waiting for the person, and only then ordinary work.
 */
const sessionState = (panel: PanelState | undefined, active: boolean, cards: CardState): SessionState => {
  if (!panel) return 'idle'

  if (panel.crashed) return 'crashed'

  // An unanswered permission request always calls: without the person the turn will not budge.
  if (panel.items.some((item) => item.kind === 'perm' && item.decision === null)) return 'attention'

  // The agent's question and a shown plan hold the turn just as fast, and until now only the open tab's
  // status line could say so: a background one span "working" endlessly. We look only at a running turn -
  // the same cards arrive with a conversation raised from the history, but there is nothing left to decide
  // there.
  if (panel.status === 'running' && panel.items.some((item) => awaitsYou(item, cards))) return 'attention'

  /**
   * An error calls only a background tab and only while it is the last thing that happened: in the open tab
   * the person sees it in the feed anyway, and a dot that pulses on to the conversation's end after that is
   * simply noise. The turn's outcome (meta) does not count: it comes right after the failure and tells about
   * the very same broken turn.
   */
  const last = [...panel.items].reverse().find((item) => item.kind !== 'meta')
  if (!active && last?.kind === 'error') return 'attention'

  if (stillWorking(panel)) return 'running'

  // We count as finished a conversation in which the agent brought a turn to its end at least once: a fork
  // marker by itself is not work yet.
  return panel.items.some((item) => item.kind === 'meta') ? 'done' : 'idle'
}

// --- Derived data -----------------------------------------------------------

/** The rewind dialog while it is open - see `rewinding` in App and RewindDialog. */
interface RewindState {
  /** The tab whose message it is. The dialog closes when another tab is put on screen. */
  session: string
  item: UserItem
  code?: RewindCode
  choice: RewindChoice
  working: boolean
  refusal?: { reason: RewindRefusal; detail?: string }
}

/**
 * The last task list the agent sent - the panel above the input field mirrors only that one.
 *
 * A list out of a past conversation's replay is not one of them (see TodoItem.replayed): the panel
 * says what is being worked on now, and in a conversation opened for reading nothing is. It comes back
 * the moment the agent writes a list of its own into the tab.
 */
const latestTodo = (items: FeedItem[]): TodoItem | undefined =>
  [...items].reverse().find((item): item is TodoItem => item.kind === 'todo' && !item.replayed)

/** The text of the person's last line - to work out whether this is a compaction right now. */
const lastUserText = (items: FeedItem[]): string => {
  const last = [...items].reverse().find((item): item is UserItem => item.kind === 'user')
  return last ? tokensText(last.tokens).trim() : ''
}

const menuProps = (
  t: Dict,
  kind: SelectorKind,
  models: ModelInfo[] | null,
  /** The models added by hand - they stand in this menu beside the catalogue (see modelOptions). */
  customModels: string[],
  /** The chosen value rather than what the agent resolved it into: the tick has to stand on the choice. */
  selectedModel: string,
  /** The model the agent moved the conversation to itself - then the tick stands on it (see modelMenu). */
  switched: string | undefined,
  effort: string,
  mode: string,
  availableModes: ModeAvailability,
  /** Fast mode, when the menu offers its switch at all - see fastOffered. */
  fast: FastModeShown | null,
): { title: string; hint?: string; width: number; options: MenuOption[]; selected: string; tick?: boolean } => {
  if (kind === 'model') {
    const menu = modelMenu(t, models, customModels, selectedModel, switched)
    if (!fast) return { title: t.selectors.model, width: 344, ...menu }

    // A switch rather than a model, so it wears its own mark where the tick would stand: lit while it serves,
    // the warning colour when it was asked for and cannot, dim while off. Before the last entry, which is the
    // way out of the menu to adding a model.
    const entry: MenuOption = {
      id: FAST_MODE,
      label: t.fast.label,
      icon: FAST_MARK,
      iconTone: fast.kind === 'unavailable' ? 'warn' : fast.kind === 'off' ? 'dim' : 'accent',
      sub: fastModeSub(t, fast),
    }
    const options = [...menu.options.slice(0, -1), entry, ...menu.options.slice(-1)]
    return { title: t.selectors.model, width: 344, options, selected: menu.selected }
  }

  if (kind === 'effort') {
    return {
      title: t.selectors.effort,
      width: 320,
      options: effortOptions(t),
      selected: effort,
    }
  }

  return {
    title: t.selectors.mode,
    // The one hint left of the three: the others named what the menu already says by its own title, while
    // this one is a key nothing on screen mentions. The circle it walks is the terminal's, and the
    // unavailable it simply steps over (see nextMode).
    hint: t.selectors.modeHint,
    width: 372,
    options: modeMenuOptions(t, availableModes),
    selected: mode,
  }
}
