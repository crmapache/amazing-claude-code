import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { unbase64url } from '../core/crypto'
import { deriveSessionTitle, resumedTitle, searchHitTitleSource } from '../feed/title'
import type {
  AvailablePluginInfo,
  HistoryEntry,
  InstalledPluginInfo,
  McpServerInfo,
  PluginMarketplaceInfo,
  Scenario,
  ShellMessage,
} from '../protocol'
import { ClockContext } from '../hooks/useNow'
import { asideQuestion, NO_THREAD, sideHistory, sideThread, type SideAction, type SideExchange, type SideThread } from '../feed/side'
import { fastAsked, fastCommand, fastModeShown } from '../feed/fastMode'
import { planDecisionOf, useCardState } from '../hooks/useCardState'
import { applyFact, customModelsOf, emptyFacts, factsFor, isFact, liveRunsOf, type ProjectFacts } from './facts'
import { shelfHome, type RepositoryChoice, type ShelfChoice } from './scenarios'
import { CALM_VIVID_FULL } from '../calmColors'
import { useCalmColors } from '../hooks/useCalmColors'
import { LocaleProvider, activeLocale, useT } from '../i18n'
import { RemoteClock } from './clock'
import {
  applyMessage,
  askedFeed,
  emptyFeed,
  feedTicks,
  restoreOverdue,
  RESTORE_PATIENCE_MS,
  resumeSeq,
  settleRestore,
  tickFeed,
  type MobileFeed,
} from './feed'
import { Link, type LinkState, type SessionLaunch } from './link'
import {
  confirmed,
  dropped,
  held,
  loadUnconfirmed,
  resendable,
  resent,
  saveUnconfirmed,
  shownFor,
  uploaded,
  type Unconfirmed,
} from './outbox'
import {
  buildProjects,
  CAP_OPEN_BARE,
  CAP_PARTS,
  CAP_TELL,
  chatKey,
  isWorking,
  projectId,
  waitingFor,
  type AgentEntry,
  type Inventory,
  type ProjectEntry,
  type SessionEntry,
} from './projects'
import { initialPanelState, reducePanel, type PanelState } from '../feed/build'
import { tabHolding } from '../feed/resume'
import { PIN_LIMIT, togglePin } from '../feed/pins'
import type { FeedItem, TaskItem, UserItem } from '../feed/types'
import { clipboardMessage } from '../feed/tokens'
import { forkPointAfter, forkTakesCode, lastSeenUuid, type RewindChoice } from '../feed/rewind'
import { usageOf, type UsageFacts } from '../feed/usage'
import { agentsWaiting } from '../feed/streamStatus'
import { NARROW, ROOMY } from './images'
import type { PhoneAsk } from './askSteps'
import { chatHits, rowOf } from '../feed/search'
import type {
  PaintedTerm,
  RewindCode,
  RewindRefusal,
  ScenarioScope,
  SearchHit,
  SearchProgressStep,
  SearchScope,
} from '../protocol'
import { Search, type SearchTab } from '../components/Search'
import { useEarlierPages } from '../hooks/useEarlierPages'
import { Accounts, type AccountsState } from './screens/Accounts'
import { AgentScreen } from './screens/AgentScreen'
import { Decision } from './screens/Decision'
import { Drawer } from './screens/Drawer'
import { History } from './screens/History'
import { Mcp } from './screens/Mcp'
import { MessageSheet } from './screens/MessageSheet'
import { RewindSheet } from './screens/RewindSheet'
import { NewSession } from './screens/NewSession'
import { Pairing, type PairingOffer } from './screens/Pairing'
import { Plugins } from './screens/Plugins'
import { Projects, type HomeAnchor } from './screens/Projects'
import { ScenarioCardScreen } from './screens/ScenarioCardScreen'
import { ScenarioEditor } from './screens/ScenarioEditor'
import { ScenarioRun } from './screens/ScenarioRun'
import { forgetRunPlace } from '../components/scenarios/useRunPlace'
import { ScenarioStep } from './screens/ScenarioStep'
import { Scenarios } from './screens/Scenarios'
import { RunSheet } from './screens/RunSheet'
import { Sheet as BottomSheet } from './screens/Sheet'
import { TabsSheet } from './screens/TabsSheet'
import { Tasks } from './screens/Tasks'
import { Thread } from './screens/Thread'
import type { OutgoingPrompt } from './screens/Composer'
import { useDictation } from './useDictation'
import { forgetAgent, listAgents, readSetting, writeSetting, type PairedAgent } from './storage'
import m from './mobile.module.css'

/**
 * The phone's whole application.
 *
 * It used to be four screens and a promise that it would never be a second panel: what is waiting, one
 * conversation, one decision, and starting something new. The promise stands - this is still where work
 * is unblocked rather than where it is done - but four screens turned out to be fewer than the promise
 * needs. A conversation with a fork in it had no way to reach the fork. A turn running twelve subagents
 * said "working" and nothing else. A server that fell over stopped the work with no way to see it, and
 * an account whose window ran dry could not be swapped for the one signed in beside it.
 *
 * So there are more screens, and each of them earns its place by a question somebody away from the desk
 * genuinely has. What is still absent is absent on purpose and mostly on the other side of the wire as
 * well (see RemoteCommands): installing plugins, signing in to anything, and every machine-wide setting.
 */

type Screen =
  | { at: 'sessions' }
  | { at: 'new'; agentId: string; projectKey: string }
  | { at: 'history'; agentId: string; projectKey: string }
  | { at: 'thread'; agentId: string; projectKey: string; sessionId: string }
  | { at: 'decide'; agentId: string; projectKey: string; sessionId: string }
  /** The task list, the subagents and the background commands of one conversation. */
  | { at: 'tasks'; agentId: string; projectKey: string; sessionId: string }
  /** One subagent's own stream - reached from the screen above it. */
  | { at: 'agent'; agentId: string; projectKey: string; sessionId: string; taskId: string }
  /**
   * The three screens that are about the machine rather than about a conversation.
   *
   * They still carry a project, because that is who answers: every one of these is asked of an IDE, and
   * a phone talks to several of them.
   */
  | { at: 'mcp'; agentId: string; projectKey: string }
  | { at: 'plugins'; agentId: string; projectKey: string }
  | { at: 'accounts'; agentId: string; projectKey: string }
  /**
   * The project's rounds of work, and one run of one of them.
   *
   * About the project rather than about the machine or a conversation, and they earn their place by the
   * question a scenario creates: it runs unattended for hours, which means the person it belongs to is
   * by definition not in front of it. A run that stopped to ask stood still until somebody walked back
   * to the keyboard.
   */
  | { at: 'scenarios'; agentId: string; projectKey: string }
  /**
   * One run - and where it was opened from, because a run now has two doors.
   *
   * From the list of runs, which is where the next one is; and straight off a project's card on the first
   * screen, which is the door that matters when a round of work went on all night (see projectRuns). The
   * way back is the way in: sent back to a list of runs it was never in, somebody walks out of a screen
   * they have not seen, and the arrow stops meaning "back".
   */
  | { at: 'scenarioRun'; agentId: string; projectKey: string; runId: string; from?: Door }
  /**
   * One step's own conversation, and the editor with one of its cards.
   *
   * Screens rather than sheets because both are long: a step that walked a repository is pages, and a
   * card is a prompt with two answers under it. Everything short about a scenario folds up from the
   * bottom instead (see ScenarioSheets).
   */
  | { at: 'scenarioStep'; agentId: string; projectKey: string; runId: string; key: string; from?: Door }
  | { at: 'scenarioEditor'; agentId: string; projectKey: string }
  | { at: 'scenarioCard'; agentId: string; projectKey: string; stageId: string; cardId: string }
  | { at: 'pairing' }

/**
 * Which door a run was opened by - absent means the list of runs, which is the ordinary one.
 *
 * Carried down to the step screen as well: a step goes back to its run, and the run has to remember its
 * own way out or the second step back lands somewhere nobody came from.
 */
type Door = 'sessions'

/** What is folded up over the screen, if anything - the six sheets and the drawer. */
type Sheet = '' | 'tabs' | 'run' | 'message' | 'rewind'

/** The rewind sheet while it is open - see `rewinding` in App and RewindSheet. */
interface PhoneRewind {
  /** The conversation it is about, as chatKey names it. */
  chat: string
  item: UserItem
  code?: RewindCode
  choice: RewindChoice
  working: boolean
  refusal?: { reason: RewindRefusal; detail?: string }
}

/** A conversation being started in a project that has to be opened first - see [startSession]. */
interface Opening {
  agentId: string
  /** Empty for a project opened bare - for its scenarios, with no conversation started in it. */
  sessionId: string
  error: string
  /**
   * What to do once the window is up, with the key the project is open under - the scenarios screen
   * asks for this, since a closed project's shelf is read through the hub the window brings. Absent,
   * the conversation named above is entered, as "Open & start" does.
   */
  then?: (projectKey: string) => void
}

const EMPTY_LAUNCH: SessionLaunch = { model: '', effort: '', mode: '' }

export const App = () => {
  const [agents, setAgents] = useState<PairedAgent[]>([])
  const [screen, setScreen] = useState<Screen>({ at: 'sessions' })
  const [inventories, setInventories] = useState<Record<string, Inventory>>({})
  /** For the handler of the feed's messages, which is built once: a pick is judged by the catalogue. */
  const inventoriesRef = useRef(inventories)
  inventoriesRef.current = inventories
  const [states, setStates] = useState<Record<string, LinkState>>({})
  const [feed, setFeed] = useState<MobileFeed>(emptyFeed())
  const [opening, setOpening] = useState<Opening | null>(null)
  /** The same, for the handler of the IDE's answer, which is built once (see projectOpened). */
  const openingRef = useRef(opening)
  openingRef.current = opening

  /** Whether the side menu is out, and which sheet is folded up over the screen. */
  const [drawer, setDrawer] = useState(false)
  const [refusals, setRefusals] = useState<{ key: number; answers: string[] }>({ key: 0, answers: [] })
  const [sheet, setSheet] = useState<Sheet>('')

  /** Which message the actions sheet is about - it outlives no conversation but its own. */
  const [acting, setActing] = useState<FeedItem | null>(null)

  /**
   * The rewind sheet over a message of one's own, while it is open (see RewindSheet) - the desk's dialog,
   * with the same parts: the IDE's answer about the code, a press on its way, why the last one did not go.
   * `chat` says which conversation it is about: the answers come back addressed by it.
   */
  const [rewinding, setRewinding] = useState<PhoneRewind | null>(null)
  const rewindingRef = useRef(rewinding)
  rewindingRef.current = rewinding

  /**
   * Text to put back into a chat's field - a message a rewind took out, to be said again (see Thread.refill).
   * By chat, for the reason the quotes are: the field it goes into belongs to one conversation.
   */
  const [refills, setRefills] = useState<Record<string, { text: string; nonce: number }>>({})

  /**
   * What has been quoted out of a conversation and is waiting above the field, by chat.
   *
   * Beside the conversations rather than inside the composer, for the reason the queue is in the IDE:
   * a quote is picked in the feed and used in the field, and those are two different places on this
   * screen. By chat, because a quote taken in one conversation has no business standing over another.
   */
  const [quotes, setQuotes] = useState<Record<string, string[]>>({})

  /**
   * The side questions of each conversation, by chat - `/btw`, with the panel's rules (see feed/side).
   *
   * On this phone and nowhere else, like the desk's: the IDE answers the device that asked and only it, the
   * agent never sees the thread, and the transcript holds none of it - so a page the browser throws out takes
   * the thread along, the way closing a terminal does.
   */
  const [sideThreads, setSideThreads] = useState<Record<string, SideThread>>({})
  const sideThreadsRef = useRef(sideThreads)
  sideThreadsRef.current = sideThreads
  const sideCounter = useRef(0)

  const sideStep = useCallback((key: string, action: SideAction) => {
    setSideThreads((current) => {
      if ((action.kind === 'progress' || action.kind === 'end') && !current[key]) return current
      const next = sideThread(current[key] ?? NO_THREAD, action)
      return next === current[key] ? current : { ...current, [key]: next }
    })
  }, [])

  /**
   * Which messages are held over the top of a conversation, by chat (see feed/pins.ts).
   *
   * On this device rather than in the IDE, and lost when the browser throws the page out - which is the
   * price and it is the right one: a pin is a bookmark in something being read, not work. The panel
   * keeps its own the same way, in the tab's state.
   */
  const [pins, setPins] = useState<Record<string, readonly string[]>>({})

  /**
   * What has been picked and written into one call's questions so far, by the call that asked them (see
   * screens/Decision and askSteps).
   *
   * Here rather than in that screen for the reason the panel keeps its own outside the card: a phone
   * answers one question at a time, and the screen is taken down by everything ordinary - a step back to
   * the conversation, a look at the task list. Six questions answered down to the last one, gone because
   * somebody checked what the agent was doing.
   */
  const [askDrafts, setAskDrafts] = useState<Record<string, PhoneAsk>>({})

  /**
   * The three screens about the machine, by the IDE they were asked of.
   *
   * By agent rather than one of each: this phone talks to several machines, and an MCP list belongs to
   * the one that answered it. Kept between visits for the reason the histories are - each answer costs
   * that machine a process, and a screen that says "Loading…" over something already known is worse
   * than one a minute old.
   */
  const [mcp, setMcp] = useState<Record<string, McpServerInfo[]>>({})
  const [mcpNote, setMcpNote] = useState<{ ok: boolean; text: string } | null>(null)
  /** The addresses connectors are signed in at, by server, once the IDE has answered (see `mcpSignIn`). */
  const [mcpSignIns, setMcpSignIns] = useState<Record<string, string>>({})
  const [plugins, setPlugins] = useState<
    Record<string, { installed: InstalledPluginInfo[]; available: AvailablePluginInfo[] }>
  >({})
  const [markets, setMarkets] = useState<Record<string, PluginMarketplaceInfo[]>>({})
  const [accounts, setAccounts] = useState<Record<string, AccountsState>>({})
  const [accountNote, setAccountNote] = useState('')

  /**
   * What a scenario request came back refused as, by name (see the outcomes block of the dictionary).
   *
   * Here rather than in either scenario screen because both can raise it and neither owns it: asking
   * for a run that has been swept is answered on the list, while a stop that arrived too late is
   * answered on the run.
   */
  const [scenarioNote, setScenarioNote] = useState('')

  /**
   * The scenario the editor on this phone is holding, and how it got there.
   *
   * Held by the app rather than by the screen for the reason everything else on this page is: a screen
   * is unmounted the moment somebody looks at another one, and a scenario half rewritten on a sofa is
   * not a thing to lose to a glance at a chat. `fresh` is one that has never been saved - what a model
   * wrote, or an empty form - and `tooBig` is one the wire would not carry, which is said out loud
   * rather than sent short (see RemoteFeed.wholeScenario).
   */
  const [edit, setEdit] = useState<{
    draft: Scenario | null
    fresh: boolean
    tooBig: boolean
    /** The answer came back without one: it is on neither shelf any more. */
    gone: boolean
    /**
     * Where it was fetched from - which project's shelf - or null for one never saved.
     *
     * Saved somewhere else, the copy there has to go, as the store takes a scenario off its other shelf
     * when it is moved between the two (see ScenarioStore.save): two files under one identifier is a
     * scenario edited in one place and run from another.
     */
    origin: { agentId: string; projectKey: string; scope: ScenarioScope } | null
    /** The project a shared copy is written through - see ShelfChoice and shelfHome. */
    home: { agentId: string; projectKey: string }
  } | null>(null)

  /**
   * A model writing one out of a sentence: which request, when it started, and why the last one failed.
   *
   * The moment rather than a yes-or-no, because the sheet counts the wait out loud - this reads the
   * project before it writes, so it takes half a minute.
   */
  const [drafting, setDrafting] = useState<{
    id: string
    since: number
    error: string
    /** Where what the model writes is to be kept - chosen before it starts, because it reads that project. */
    shelf: ShelfChoice
    /** The project the request went to, and the one a cancel has to go to as well. */
    home: { agentId: string; projectKey: string }
  }>({ id: '', since: 0, error: '', shelf: { scope: 'user' }, home: { agentId: '', projectKey: '' } })

  /** The same, for the handler below, which is built once and would otherwise hold the first value it saw. */
  const draftingRef = useRef(drafting)
  draftingRef.current = drafting

  /**
   * The log of the one step whose screen is open - see scenarioLog in protocol.ts.
   *
   * A feed rather than the events as they arrived, and the same shape the panel keeps: the end of the log
   * comes first and the pages of the way back go in above it through the reducer's `historyPage`. The
   * conversation is kept beside it because those later pages are asked for by name, long after the tap
   * that opened the screen.
   */
  const [stepLog, setStepLog] = useState<{
    runId: string
    key: string
    conversationId: string
    found: boolean
    /** Whether the answer arrived - "reading" and "no record of this step" are one screen without it. */
    loaded: boolean
    state: PanelState
  } | null>(null)

  /**
   * The card on the first screen the scenarios were entered from, and where it stood - see HomeAnchor.
   *
   * Here rather than in the list, because the list is exactly what is gone while somebody is in there:
   * every screen is drawn in place of it. Set by the card's door, used and dropped by the list when it
   * comes back.
   */
  const [homeAnchor, setHomeAnchor] = useState<HomeAnchor | null>(null)

  /** Moves the counters on the list of conversations once a second - see the effect below. */
  const [tick, setTick] = useState(0)

  /**
   * Which plans have been decided and which questions answered - here rather than inside the screen that
   * draws them, because two screens need the same answer and neither of them owns it.
   *
   * The conversation and the decision about it are on separate screens on a phone (see Decision): the
   * thread has to know that something is waiting, the decision screen has to know what. Kept in one
   * place, they cannot disagree - and a decision taken at the desk, which arrives here as a message of
   * its own, takes both of them off the hook at once.
   */
  const cards = useCardState()

  /**
   * The past conversations of each project, by the project they belong to.
   *
   * Kept rather than fetched on every visit: the list is read off that machine's disk, and coming back
   * to a screen that says "Loading…" over something already known is worse than a list a minute old -
   * it is asked for again on opening anyway.
   */
  const [histories, setHistories] = useState<Record<string, HistoryEntry[]>>({})

  /**
   * What each project itself is like, by `agentId:projectKey`: the branch and its pull request, the
   * subscription's windows, the slash commands, the files. The composer is drawn from all four (see
   * mobile/facts).
   *
   * Beside the conversations rather than inside the feed, because that is what they are: they outlive
   * the screen. Walking out of a chat and back into it must not empty the limit rings and blank the
   * branch until the IDE gets round to saying them again - it says them when they change, not when
   * somebody looks.
   */
  const [facts, setFacts] = useState<Record<string, ProjectFacts>>({})

  /**
   * Which Claude account each conversation runs on, by `chatKey`.
   *
   * Needed for one thing and it is not cosmetic: the subscription's figures belong to an account (see
   * ProjectFacts.usage), two of them can be at work on that machine at the same moment, and the rings
   * above this field answer "how much of MY subscription is left" - which has two answers unless the
   * one paying for the conversation on screen is known. The empty string is the CLI's ordinary sign-in.
   */
  const [chatAccounts, setChatAccounts] = useState<Record<string, string>>({})

  /**
   * The conversations this phone has put away, by `agentId:sessionId`.
   *
   * Kept on the device rather than told to the IDE: hiding one changes nothing about it - the process
   * runs, the tab at the desk stays open, the other phone still lists it. What it changes is how much
   * of this screen a project with eight open conversations takes up.
   */
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())

  /**
   * The search (see Search.tsx and, for the rules, feed/search.ts) - the same window as the panel's,
   * opened over a conversation or over a project's history. Which IDE and which project it asks is part
   * of what it holds: a phone talks to several.
   */
  const [search, setSearch] = useState<{
    open: boolean
    tab: SearchTab
    query: string
    aiQuery: string
    /** The field's two switches - the pair Find in Files has (see TextIndex.search on the IDE's side). */
    matchCase: boolean
    wholeWords: boolean
    agentId: string
    projectKey: string
    /** The tab a "this chat" search is kept to; empty over a project's history. */
    sessionId: string
  }>({ open: false, tab: 'project', query: '', aiQuery: '', matchCase: false, wholeWords: false, agentId: '', projectKey: '', sessionId: '' })
  const [searchAnswer, setSearchAnswer] = useState<{
    hits: SearchHit[]
    terms: PaintedTerm[]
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
  const [aiSearch, setAiSearch] = useState<{
    id: string
    hits: SearchHit[]
    error: string
    answered: boolean
    /** What the model has done so far (see searchProgress in protocol.ts), and when the run began. */
    steps: SearchProgressStep[]
    startedAt: number
  }>({ id: '', hits: [], error: '', answered: false, steps: [], startedAt: 0 })
  const aiSearchRef = useRef(aiSearch)
  aiSearchRef.current = aiSearch

  /** The search folded into a thread's corner - by the conversation it stands over (see chatKey). */
  /** The search folded into the thread's corner - the panel's own state (see SearchCapsuleState in App.tsx). */
  const [capsule, setCapsule] = useState<{
    key: string
    terms: PaintedTerm[]
    note: 'none' | 'loading' | 'missing'
    /** This conversation's hits in the order they stand in it, and which one the thread is on - see chatHits. */
    hits: SearchHit[]
    at: number
  } | null>(null)

  /** The seconds the model's run has taken - by this device's own clock, which is what it waits by. */
  const [aiSeconds, setAiSeconds] = useState(0)

  useEffect(() => {
    if (!aiSearch.id) return

    const tick = () => setAiSeconds(Math.max(0, Math.round((Date.now() - aiSearch.startedAt) / 1000)))
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [aiSearch.id, aiSearch.startedAt])
  const [feedFocus, setFeedFocus] = useState<{ key: string; row: string; nonce: number } | undefined>(undefined)
  /** The jump has been made - the request is dropped, so the next visit to the thread does not repeat it (see Feed.onFocused). */
  const forgetFeedFocus = useCallback(() => setFeedFocus(undefined), [])

  /** A jump still on its way - into a conversation being opened, or above what the feed holds. */
  const jumping = useRef<{ key: string; hit: SearchHit; pages: number } | null>(null)
  const [jumpTick, setJumpTick] = useState(0)
  const links = useRef<Record<string, Link>>({})

  /**
   * One reading of each paired IDE's clock, by agent - see clock.ts for why a phone needs one at all.
   *
   * Per IDE because that is what a clock belongs to: two paired machines disagree with this phone by
   * two different amounts, and with each other. Beside the connections rather than inside the feed
   * because it outlives a screen: walking out of a conversation and into another one on the same
   * machine must not throw away what is already known about its clock and start the next turn back at a
   * guess of zero - which is precisely the window the wrong number used to show up in.
   */
  const clocks = useRef<Record<string, RemoteClock>>({})

  const clockOf = useCallback((agentId: string): RemoteClock => {
    const known = clocks.current[agentId]
    if (known) return known

    const made = new RemoteClock()
    clocks.current[agentId] = made
    return made
  }, [])

  /** Whether the IDE being watched was reachable a moment ago - what makes "it came back" a moment. */
  const wasLive = useRef(false)

  /** Numbers the messages this device queues, so two put in the same millisecond are still two. */
  const queueCounter = useRef(0)

  /** The same for the messages it sends outright - every one carries an identifier now (see outbox.ts). */
  const messageCounter = useRef(0)

  /**
   * What this phone has sent and the IDE has not yet confirmed - see outbox.ts.
   *
   * Read back from the page's storage on the way in: a page thrown out of memory in a pocket comes back
   * holding what it never heard about, and sends it again once the line is up (see resendHeld).
   */
  const [outbox, setOutbox] = useState<Unconfirmed[]>(() => loadUnconfirmed())
  /** The same, for the handlers that are built once and would otherwise see the first list forever. */
  const outboxRef = useRef(outbox)
  outboxRef.current = outbox

  useEffect(() => saveUnconfirmed(outbox), [outbox])

  /**
   * This phone's own clock, for the rows of the outbox only: they count from moments this phone stamped,
   * so the machine's clock the rest of the screens run on would measure them against the wrong one. Ticks
   * only while something is waiting.
   */
  const [outboxNow, setOutboxNow] = useState(() => Date.now())
  const outboxWaiting = outbox.length > 0
  useEffect(() => {
    if (!outboxWaiting) return
    setOutboxNow(Date.now())
    const timer = window.setInterval(() => setOutboxNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [outboxWaiting])

  /**
   * The line to an IDE is back with fresh keys: whatever was sent into the gap goes out again.
   *
   * Safe however often it happens - the IDE takes a message once by its identifier and only confirms a
   * second copy (see ArrivedMessages.kt) - and limited to what is recent, so a message from an hour ago
   * waits for the person rather than going out on its own (see resendable).
   */
  const resendHeld = useCallback((agentId: string) => {
    const now = Date.now()
    const due = resendable(outboxRef.current, agentId, now)
    if (due.length === 0) return

    setOutbox((list) => resent(list, new Set(due.map((one) => one.id)), now))
    for (const one of due) {
      void (links.current[agentId]?.command(one.projectKey, one.body) ?? Promise.resolve(false)).then(() =>
        setOutbox((list) => uploaded(list, one.id, Date.now())),
      )
    }
  }, [])

  /** Which conversation the feed on screen belongs to - a late message from another one is dropped. */
  const watching = useRef<{ agentId: string; projectKey: string; sessionId: string } | null>(null)

  /**
   * Which run's timeline is on screen, where the message handler can read it.
   *
   * The handler is subscribed once and would go on seeing the screen this page started at. It decides
   * what happens to the heaviest fact there is: the whole record of a run, pushed for every round of
   * work the machine has going, several times a second (see applyFact).
   */
  const watchedRun = useRef('')
  watchedRun.current = screen.at === 'scenarioRun' ? screen.runId : ''

  /**
   * The journal number the feed on screen has reached, where a callback can read it.
   *
   * The state holds the same number, but the connection's callbacks are made once and would go on
   * seeing the number this screen started at - and "ask again from where you are" would then ask from
   * the beginning every time.
   */
  const seen = useRef(0)

  /**
   * What the camera brought, read once before anything renders.
   *
   * In a ref rather than in state because reading it has a side effect - the secret is wiped from the
   * address bar - and that must happen exactly once, not on every render and not twice under a strict
   * mode that mounts everything twice.
   */
  const scanned = useRef<PairingOffer | null>(readPairingFragment())

  useEffect(() => {
    void (async () => {
      const put = await readSetting<string[]>(HIDDEN_KEY)
      // Keys from before a conversation was named together with its project are dropped rather than
      // guessed at: which project's "main" one of them meant cannot be recovered, and the worst answer
      // would be to go on hiding the wrong one (see chatKey).
      const usable = put?.filter((key) => key.split(':').length >= 3) ?? []
      if (usable.length) setHidden(new Set(usable))

      const paired = await listAgents()
      setAgents(paired)

      // Straight to pairing when there is nobody to talk to: an empty list with no way out of it is the
      // worst first screen an application can have. A scanned code goes there too even when other IDEs
      // are already paired - a scan is somebody asking for this, whatever else is on the list.
      if (paired.length === 0 || scanned.current) setScreen({ at: 'pairing' })
    })()
  }, [])

  // What every later ask continues from - see resumeSeq.
  const resumeFrom = resumeSeq(feed)
  useEffect(() => {
    seen.current = resumeFrom
  }, [resumeFrom])

  /**
   * Move the running counters once a second - the panel has had this from the start (see the interval in
   * App.tsx at the desk), and the phone had nothing of the kind.
   *
   * Without it every duration on this screen only ever moved when the next message happened to arrive:
   * a call that takes a minute sat at "0.0s" for the whole of it, and a turn thinking quietly looked
   * stopped. Which is worse on a phone than at a desk - it is the screen someone picks up precisely to
   * find out whether the machine at home is still working.
   *
   * Counted in the IDE's time rather than this device's, for the reason the whole of clock.ts exists.
   *
   * Only while a conversation is actually on screen: the feed outlives the screen showing it, and a
   * phone left on the list of conversations would otherwise re-render the whole application once a
   * second over counters nobody is looking at.
   */
  const showingFeed = screen.at === 'thread' || screen.at === 'decide' || screen.at === 'tasks' || screen.at === 'agent'
  const ticking = feedTicks(feed) && showingFeed
  useEffect(() => {
    if (!ticking) return

    const id = window.setInterval(() => {
      const current = watching.current
      if (!current) return
      setFeed((previous) => tickFeed(previous, clockOf(current.agentId).now()))
    }, 1000)

    return () => window.clearInterval(id)
  }, [ticking, clockOf])

  /**
   * And the same second on the list of conversations, which counts too.
   *
   * A row says "working · 2m 40s" against the clock of the machine it lives on, and without this it
   * only moved when the IDE next sent an inventory - which it does when something changes and every
   * half minute besides. A counter that jumps thirty seconds at a time reads as a screen that has
   * stopped, on exactly the screen somebody picks up to see whether anything is still going.
   *
   * Only while that screen is up, and only while something is actually running on it: a phone left on a
   * quiet list would otherwise re-render the whole application once a second for nothing.
   */
  const counting =
    screen.at === 'sessions' &&
    Object.values(inventories).some((inventory) =>
      inventory.projects.some((project) => project.sessions.some(isWorking)),
    )

  useEffect(() => {
    if (!counting) return

    const id = window.setInterval(() => setTick((value) => value + 1), 1000)
    return () => window.clearInterval(id)
  }, [counting])

  /**
   * What time it is on one paired IDE, for the list of conversations.
   *
   * Rebuilt on every tick above, and that is the point rather than a side effect: the durations on that
   * screen are worked out while it renders, so nothing moves unless the function that answers "what
   * time is it there" is a new one. `clockOf` returns the same object for the life of the connection.
   */
  const nowOf = useCallback(
    (agentId: string) => clockOf(agentId).now(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clockOf, tick],
  )

  /**
   * The IDE threw away what it had queued for this phone and asked it to come back for it.
   *
   * Everything that was in flight is gone, so both halves of what this screen shows have to be asked
   * for again: the list, and the conversation being watched - the latter from the number already
   * applied, so a conversation that was merely interrupted is not redrawn from its beginning.
   */
  const resync = useCallback((agentId: string) => {
    const link = links.current[agentId]
    if (!link) return

    link.refreshInventory()

    const current = watching.current
    if (current?.agentId === agentId) link.watch(current.projectKey, current.sessionId, seen.current)
  }, [])

  /**
   * Dictation (see useDictation and mobile/dictation.ts).
   *
   * The request for a token goes through a ref rather than through `command` directly, because the
   * address it needs - which agent, which project - is only known once a conversation is on screen,
   * while the hook itself has to exist before the handler below that answers it.
   */
  const askForToken = useRef<(id: string) => void>(() => undefined)
  const dictation = useDictation({ requestToken: useCallback((id: string) => askForToken.current(id), []) })

  /** The same, in reverse: the handler is built once and would otherwise hold the first hook it saw. */
  const grantArrived = useRef(dictation.grant)
  grantArrived.current = dictation.grant

  const receive = useCallback((agentId: string, message: ShellMessage, projectKey: string) => {
    // A side question's progress and its end: answered to this phone alone, about a conversation that may no
    // longer be on screen, and nothing the feed has a place for (see feed/side). Stamped with the IDE's clock,
    // which is the clock the card counts against here (see hooks/useNow).
    if (message.type === 'sideProgress' || message.type === 'sideAnswer') {
      const key = chatKey(agentId, projectKey, message.sessionId)
      sideStep(
        key,
        message.type === 'sideProgress'
          ? {
              kind: 'progress',
              id: message.id,
              status: message.status,
              attempt: message.attempt,
              maxRetries: message.maxRetries,
              delayMs: message.delayMs,
              errorStatus: message.errorStatus,
              at: clockOf(agentId).now(),
            }
          : {
              kind: 'end',
              id: message.id,
              outcome: message.outcome,
              text: message.text,
              notice: message.notice,
              reason: message.reason,
              message: message.message,
            },
      )
      return
    }

    // The rewind sheet's answers - to this phone alone, about the conversation the sheet stands over (see
    // RewindSheet). Ahead of the guards below for the reason the side question's are.
    if (message.type === 'rewindPreview' || message.type === 'rewindOutcome') {
      const key = chatKey(agentId, projectKey, message.sessionId)
      const current = rewindingRef.current
      if (!current || current.chat !== key || current.item.uuid !== message.uuid) return

      if (message.type === 'rewindPreview') {
        setRewinding({
          ...current,
          code: message.code,
          choice: current.code ? current.choice : message.code.state === 'ready' ? 'both' : 'conversation',
        })
        return
      }

      if (!message.ok) {
        setRewinding({ ...current, working: false, refusal: { reason: message.reason ?? 'other', detail: message.detail } })
        return
      }

      setRewinding(null)
      setSheet('')
      // Back into this chat's field as text - the phone's field holds words, not the desk's chips.
      if (message.conversation) {
        setRefills((all) => ({ ...all, [key]: { text: clipboardMessage(current.item), nonce: Date.now() } }))
      }
      return
    }

    // The sender may already be back on the project list, with no conversation selected.
    if (message.type === 'answerTabClosed') {
      setRefusals(({ key, answers }) => ({ key, answers: [...answers, message.text] }))
      return
    }

    // The IDE has a message this phone sent (see outbox.ts). Ahead of every guard below: it may be about a
    // conversation no longer on screen, and the row it settles belongs to that one.
    if (message.type === 'promptReceived') {
      setOutbox((list) => confirmed(list, message.id))
      return
    }

    // The echo of it says the same, and is the one that arrives when the confirmation was the frame lost
    // on the way back. Not taken here - it goes on into the feed like any other.
    if (message.type === 'promptEcho' && message.id) {
      const id = message.id
      setOutbox((list) => confirmed(list, id))
    }

    // The one answer that belongs to a project rather than to a conversation, and the one that arrives
    // while nothing is being watched at all - the screen that asked for it is a list of past
    // conversations, not a feed.
    if (message.type === 'history') {
      setHistories((current) => ({ ...current, [projectId(agentId, projectKey)]: message.conversations }))
      return
    }

    // The search's answer: to a request this phone made, about no conversation in particular (see
    // searchResults in protocol.ts) - taken before the guard below, like the history.
    if (message.type === 'searchResults') {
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
      } else if (message.id === aiSearchRef.current.id) {
        setAiSearch((current) => ({ ...current, id: '', hits: message.hits, error: message.error ?? '', answered: true }))
      }
      return
    }

    // One step of the model's search, while it is still searching.
    if (message.type === 'searchProgress') {
      if (message.id === aiSearchRef.current.id) {
        setAiSearch((current) => ({ ...current, steps: [...current.steps, { kind: message.kind, subject: message.subject }] }))
      }
      return
    }

    // A token for dictating (see VoiceGrant): an answer to something this phone asked for, belonging to
    // no conversation, so it too is taken before the guard below.
    if (message.type === 'voiceGrant') {
      grantArrived.current(message)
      return
    }

    /*
     * The three screens about the machine rather than about a conversation.
     *
     * Taken before the guard below for the same reason the history is: none of these carries a session,
     * so the rule that turns away everything not addressed to the conversation on screen would throw
     * every one of them out. They arrive because the plugin lets them (see RemoteFeed.PROJECT_FACTS) -
     * cut down on the way: a server's command line and a marketplace's local folder never leave that
     * machine, and the plugin catalogue is trimmed to what a frame carries.
     */
    if (message.type === 'mcpServers') {
      setMcp((current) => ({ ...current, [agentId]: message.servers }))
      return
    }

    if (message.type === 'mcpActionResult') {
      setMcpNote({ ok: message.ok, text: message.message })
      return
    }

    // Where a connector's sign-in is finished - to this phone alone, for the row that asked (see Mcp).
    if (message.type === 'mcpSignIn') {
      setMcpSignIns((current) => ({ ...current, [message.name]: message.url }))
      return
    }

    if (message.type === 'plugins') {
      setPlugins((current) => ({
        ...current,
        [agentId]: { installed: message.installed, available: message.available },
      }))
      return
    }

    if (message.type === 'marketplaces') {
      setMarkets((current) => ({ ...current, [agentId]: message.marketplaces }))
      return
    }

    if (message.type === 'accounts') {
      setAccounts((current) => ({
        ...current,
        [agentId]: {
          accounts: message.accounts,
          capability: message.capability,
          current: message.current,
          pending: message.pending === true,
        },
      }))
      // Any answer at all ends the wait a press put up: the list is sent after every one of these
      // requests and already says what became of the row (see Accounts at the desk, same rule).
      setAccountNote('')
      return
    }

    if (message.type === 'accountOutcome') {
      setAccountNote(message.code)
      return
    }

    /*
     * A scenario request that could not be done, as a name this side has words for.
     *
     * Taken here with the screens above and for their reason: it belongs to no conversation, so the
     * guard below would throw it away. The shelves and the runs themselves are project facts and are
     * folded in further down (see isFact).
     */
    if (message.type === 'scenarioOutcome') {
      setScenarioNote(message.ok ? '' : message.code)
      return
    }

    /*
     * One scenario, whole, because this phone asked for it by name.
     *
     * The shelves travel with their prose cut out - it is the entire weight of that message - so the
     * editor asks (see `scenarioFetch`). Absent means it is on neither shelf any more; `tooBig` means it
     * would not fit a frame and was therefore not sent at all rather than sent short, which is the one
     * place on this road where shortening is forbidden: what the editor is shown is what it saves back.
     */
    if (message.type === 'scenarioFetched') {
      // Onto what the editor already knows - where it came from and where it goes (see openEditor).
      setEdit((current) =>
        current
          ? {
              ...current,
              draft: message.scenario ?? null,
              fresh: false,
              tooBig: message.tooBig === true,
              // The answer arrived, so a screen still holding nothing is holding nothing for a reason.
              gone: !message.scenario && message.tooBig !== true,
            }
          : current,
      )
      return
    }

    /*
     * What a model wrote out of a sentence. It opens in the editor unsaved: the person asked for a round
     * of work in one sentence and got back stages of instructions to agents, and Save is where they say
     * it is what they meant.
     */
    if (message.type === 'scenarioDrafted') {
      const asked = draftingRef.current
      if (asked.id !== message.id) return

      setDrafting((current) => ({ ...current, id: '', since: 0, error: message.error ?? '' }))
      if (message.scenario) {
        // On the shelf the sheet chose, whatever the machine's own choice was: the desk keeps a shelf of
        // its own for what a model writes (see ScenarioDesk.shelfFor), and it is not this phone's.
        setEdit({
          draft: { ...message.scenario, scope: asked.shelf.scope },
          fresh: true,
          tooBig: false,
          gone: false,
          origin: null,
          home: asked.home,
        })
        setScreen((current) =>
          current.at === 'scenarios'
            ? { at: 'scenarioEditor', agentId: current.agentId, projectKey: current.projectKey }
            : current,
        )
      }
      return
    }

    /* Saved: the shelves follow by themselves, so all this has to do is close the editor's memory. */
    if (message.type === 'scenarioSaved') {
      setEdit(null)
      return
    }

    /*
     * A page of one step's own conversation - its end first, then the way back up.
     *
     * The same reducer case an ordinary tab uses for this (`historyPage`), and the same rule about
     * `found`: it means "there is no record of this step on this machine", and only the first answer can
     * say that. A page of the way up comes back empty the moment the beginning is reached, and read as
     * `found: false` that emptiness would wipe a log somebody is reading right now.
     */
    if (message.type === 'scenarioLog') {
      setStepLog((current) => {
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
      return
    }

    // The project's own facts, which belong to no conversation at all and so must be taken before the
    // guard below turns everything without a matching sessionId away.
    if (isFact(message)) {
      const key = projectId(agentId, projectKey)
      setFacts((current) => ({
        ...current,
        [key]: applyFact(current[key] ?? emptyFacts(), message, watchedRun.current),
      }))
      return
    }

    const current = watching.current
    if (!current || current.agentId !== agentId) return

    // The project as well as the conversation: an identifier is unique inside a project and nowhere
    // else - every project's first tab is "main" - so a message from another project's main tab would
    // otherwise be applied to the feed on screen.
    if (projectKey && projectKey !== current.projectKey) return

    // Messages about other conversations still arrive - the agent sends what a device subscribed to,
    // and a subscription changes a moment after the screen does.
    if ('sessionId' in message && typeof message.sessionId === 'string' && message.sessionId !== current.sessionId) {
      return
    }

    // A plan decided or a question answered - here rather than in the feed, exactly as at the desk: the
    // agent knows nothing about which cards a screen still counts as open, so it has no place in the
    // conversation's own state. Either device may have been the one that answered, and the other has to
    // stop saying that something is waiting for a person who has already dealt with it.
    // Whose subscription pays for this conversation. It carries a session, so it arrives here rather
    // than among the project's facts - and it is an opaque id, which is all a phone is ever told about
    // an account (see ClaudeSessionHub.sendAccount).
    if (message.type === 'account') {
      const key = chatKey(agentId, projectKey ?? current.projectKey, message.sessionId)
      setChatAccounts((held) => ({ ...held, [key]: message.accountId }))
    }

    if (message.type === 'planResolved') {
      cards.decidePlan(message.id, planDecisionOf(message.decision))
    }
    if (message.type === 'askResolved') {
      cards.answerAsk(message.id)
      // Answered - here, at the desk, or taken back by the agent: what was gathered has nowhere to go.
      setAskDrafts((held) => {
        if (held[message.id] === undefined) return held

        const next = { ...held }
        delete next[message.id]
        return next
      })
    }

    const models = inventoriesRef.current[agentId]?.models ?? null
    setFeed((previous) => applyMessage(previous, message, clockOf(agentId).now(), models))
  }, [clockOf, cards, sideStep])

  /** Watch a conversation from the beginning and show it. */
  const enter = useCallback((agentId: string, projectKey: string, sessionId: string, decide: boolean) => {
    watching.current = { agentId, projectKey, sessionId }
    // Asked again on a resync before the effect over resumeFrom has run, the conversation left behind's
    // number would go with this one's name.
    seen.current = 0
    // Waiting for the restore asked for below - see MobileFeed.awaitingRestore.
    setFeed(askedFeed())
    // A different conversation numbers its cards from the beginning again, so what was answered in the
    // one just left would otherwise be counted as answered here too (see CardState.reset).
    cards.reset()

    // From nothing: this screen has no feed for that conversation yet, so the whole of it is wanted.
    links.current[agentId]?.watch(projectKey, sessionId, 0)

    setScreen({ at: decide ? 'decide' : 'thread', agentId, projectKey, sessionId })
  }, [cards])

  /**
   * How a request to open a closed project ended - see [startSession].
   *
   * Read off the ref and acted on outside the state's updater. What follows is anything but pure - it
   * sets other state and talks to the IDE - and an updater is run twice under StrictMode: the scenarios
   * screen, opened this way off a closed project's card, was subscribed to the project twice for one answer.
   */
  const projectOpened = useCallback(
    (agentId: string, result: { sessionId: string; ok: boolean; projectKey?: string; error?: string }) => {
      const current = openingRef.current
      if (!current || current.agentId !== agentId || current.sessionId !== result.sessionId) return

      if (result.ok && result.projectKey) {
        openingRef.current = null
        setOpening(null)
        if (current.then) current.then(result.projectKey)
        else enter(agentId, result.projectKey, result.sessionId, false)
        return
      }

      setOpening({ ...current, error: result.error || 'The IDE could not open that project.' })
    },
    [enter],
  )

  // One connection per paired IDE, opened once and kept.
  useEffect(() => {
    for (const agent of agents) {
      if (links.current[agent.agentId]) continue

      const link = new Link(agent, {
        onMessage: (message, projectKey) => receive(agent.agentId, message as ShellMessage, projectKey),
        onInventory: (inventory) => {
          const list = inventory as Inventory
          // The inventory is also how this phone reads that machine's clock - it is the one thing the
          // IDE sends that says what time it is there now rather than when something happened, and it
          // arrives whenever a conversation changes state and every half minute besides (see clock.ts).
          if (list.at !== undefined) clockOf(agent.agentId).observe(list.at)
          setInventories((current) => ({ ...current, [agent.agentId]: list }))
        },
        onState: (state) => {
          setStates((current) => ({ ...current, [agent.agentId]: state }))
          // Keys agreed and the machine answering - what was sent into the gap goes out again.
          if (state === 'connected') resendHeld(agent.agentId)
        },
        onProjectOpened: (result) => projectOpened(agent.agentId, result),
        onResync: () => resync(agent.agentId),
      })

      links.current[agent.agentId] = link
      void link.connect()
    }
  }, [agents, receive, projectOpened, resync, clockOf, resendHeld])

  /**
   * A pairing code scanned while this app was already open.
   *
   * The camera opens an address that differs from the one on screen by its fragment alone, and a
   * browser answers that by moving the fragment - not by loading the page again. So nothing read it:
   * the app went on showing the IDE it was already paired with, and the scan appeared to do nothing
   * until the page was reloaded by hand. An installed app makes it likelier still, since it is
   * generally already running.
   */
  useEffect(() => {
    const rescan = () => {
      const offer = readPairingFragment()
      if (!offer) return

      scanned.current = offer
      setScreen({ at: 'pairing' })
    }

    window.addEventListener('hashchange', rescan)
    // Coming back from the browser's own cache: the page was never unloaded, so nothing else fires.
    window.addEventListener('pageshow', rescan)

    return () => {
      window.removeEventListener('hashchange', rescan)
      window.removeEventListener('pageshow', rescan)
    }
  }, [])

  /**
   * Coming back to the app, and coming back to a network.
   *
   * A phone spends most of its life asleep in a pocket, and it wakes with a socket that is dead
   * without having said so. Checking the moment the screen is looked at is what makes the difference
   * between an app that works and one that shows a list from an hour ago - waiting out a backoff of up
   * to half a minute is not an option for something a person is holding.
   */
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState !== 'visible') return
      for (const link of Object.values(links.current)) link.wake()
    }

    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    window.addEventListener('focus', wake)

    return () => {
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      window.removeEventListener('focus', wake)
    }
  }, [])

  /**
   * Ask to watch this conversation again once the line to its IDE is back.
   *
   * A subscription belongs to a connection: the IDE keeps one per device, but a phone that dropped and
   * came back on new keys has to say what it is looking at, and it asks from the number it already has
   * rather than for the whole feed. Without this, coming out of a lift leaves the screen frozen on the
   * last thing that arrived before the signal went - with everything since sitting in the IDE unasked
   * for.
   */
  useEffect(() => {
    const current = watching.current
    const live = current ? states[current.agentId] === 'connected' : false
    const returned = live && !wasLive.current
    wasLive.current = live

    // Only on the way back. Every message changes the number this asks from, and the screen that opened
    // the conversation has already asked once - re-sending that on each of them would be a frame per
    // message for nothing.
    if (!current || !returned) return

    links.current[current.agentId]?.watch(current.projectKey, current.sessionId, resumeFrom)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [states])

  /**
   * A conversation asked for and not answered: ask again, and if the line has gone quiet, dial it again.
   *
   * The IDE answers a subscription at once - the restore starts with its very first frame - so a screen
   * still waiting a few seconds later is waiting for something that is not coming. The request goes out
   * once and nothing about it is confirmed: sent into a socket that died while the phone was in a pocket,
   * it was lost with no sign, and "Loading the conversation…" stood until the beat noticed the silence a
   * minute on, or until somebody gave up and reloaded the page.
   *
   * First the request is said again and the line is knocked on; if nothing at all has come back since the
   * wait began, the line is dead whatever the socket says, and it is dialled afresh - the way back from
   * that asks for the conversation by itself (see the effect above).
   */
  const connectedHere = watching.current ? states[watching.current.agentId] === 'connected' : false
  useEffect(() => {
    const current = watching.current
    if (!current || feed.loaded || feed.restoring || !connectedHere) return

    const since = Date.now()
    let knocked = false

    const timer = window.setInterval(() => {
      const link = links.current[current.agentId]
      if (!link) return

      if (knocked && !link.heardSince(since)) {
        link.redial()
        return
      }

      knocked = true
      link.wake()
      link.watch(current.projectKey, current.sessionId, seen.current)
    }, WATCH_PATIENCE_MS)

    return () => window.clearInterval(timer)
  }, [screen, feed.loaded, feed.restoring, connectedHere])

  /**
   * And a restore that went quiet is ended by the clock, not only by the next message - see
   * restoreOverdue. In a conversation where nothing else is happening there is no next message.
   */
  useEffect(() => {
    if (!feed.restoring) return

    const timer = window.setTimeout(() => {
      const current = watching.current
      if (!current) return
      setFeed((previous) => {
        const now = clockOf(current.agentId).now()
        return restoreOverdue(previous, now) ? settleRestore(previous, now) : previous
      })
    }, RESTORE_PATIENCE_MS + 1_000)

    return () => window.clearTimeout(timer)
  }, [feed.restoring, feed.restoringSince, clockOf])

  /**
   * Whether this phone can reach anything at all.
   *
   * The best of the paired IDEs rather than each one separately: the list already says how each one is
   * doing, and what this answers is the different question of why the screen might be empty. Without it
   * an unreachable relay and a quiet morning look exactly alike - and the empty state says "nothing to
   * show yet", which is a lie in the first case and sends someone looking for the fault in the IDE.
   */
  const reach = useMemo<LinkState | 'none'>(() => {
    if (agents.length === 0) return 'none'

    // Best first, and the two at the end of the list are the two worth acting on: a machine that has
    // said nothing for minutes and one that has said this device is no longer welcome. They sit below
    // the passing troubles because those pass, and above nothing at all.
    const order: LinkState[] = [
      'connected',
      'connecting',
      'reconnecting',
      'asleep',
      'elsewhere',
      'silent',
      'revoked',
      'offline',
    ]
    for (const state of order) {
      if (agents.some((agent) => (states[agent.agentId] ?? 'connecting') === state)) return state
    }

    return 'connecting'
  }, [agents, states])

  const paired = useMemo<AgentEntry[]>(
    () =>
      agents.map((agent) => ({
        agentId: agent.agentId,
        label: agent.label,
        state: states[agent.agentId] ?? 'connecting',
      })),
    [agents, states],
  )

  /**
   * Every project on every paired IDE, in the order it deserves attention - see buildProjects, where
   * the ordering itself lives and is tested.
   */
  const projects = useMemo<ProjectEntry[]>(
    () =>
      buildProjects(
        agents.map((agent) => ({ agentId: agent.agentId, label: agent.label })),
        inventories,
        states,
        hidden,
      ),
    [agents, inventories, states, hidden],
  )

  /** Put a conversation away, or bring back everything put away in one project. */
  const remember = useCallback((next: ReadonlySet<string>) => {
    setHidden(next)
    void writeSetting(HIDDEN_KEY, [...next])
  }, [])

  const hide = useCallback(
    (entry: SessionEntry) => remember(new Set([...hidden, chatKey(entry.agentId, entry.projectKey, entry.sessionId)])),
    [hidden, remember],
  )

  const showHidden = useCallback(
    (project: ProjectEntry) => {
      const inventory = inventories[project.agentId]
      const inThisProject = new Set(
        (inventory?.projects.find((one) => one.key === project.key)?.sessions ?? []).map((session) =>
          chatKey(project.agentId, project.key, session.id),
        ),
      )

      remember(new Set([...hidden].filter((one) => !inThisProject.has(one))))
    },
    [hidden, inventories, remember],
  )

  const open = useCallback((entry: SessionEntry) => enter(entry.agentId, entry.projectKey, entry.sessionId, entry.awaitsYou), [enter])

  /** Resolves once it has left this phone, or could not - see Link.command. */
  const command = useCallback(
    (agentId: string, projectKey: string, message: unknown): Promise<boolean> =>
      links.current[agentId]?.command(projectKey, message) ?? Promise.resolve(false),
    [],
  )

  /**
   * A side question from this phone - the panel's askAside (see App.tsx), with one difference: the moment it
   * was asked is read off the IDE's clock, the one the card counts its seconds against here (see hooks/useNow).
   * Sent outright rather than held: an answer is all that confirms one, and a resend would ask it twice.
   */
  const askAside = useCallback(
    (agentId: string, projectKey: string, sessionId: string, question: string, replaces?: string) => {
      const key = chatKey(agentId, projectKey, sessionId)
      const id = `side-${Date.now().toString(36)}-${sideCounter.current++}-${Math.random().toString(36).slice(2, 6)}`
      const history = sideHistory(sideThreadsRef.current[key] ?? NO_THREAD, replaces)

      sideStep(key, { kind: 'ask', id, question, at: clockOf(agentId).now(), ...(replaces ? { replaces } : {}) })
      command(agentId, projectKey, { type: 'sideQuestion', sessionId, id, question, history })
    },
    [clockOf, command, sideStep],
  )

  /**
   * A message into a conversation, kept until the IDE says it has it - see outbox.ts.
   *
   * The identifier travels inside the message: it is what the IDE answers with, and what it recognises a
   * second copy by.
   */
  const sendHeld = useCallback(
    (agentId: string, projectKey: string, sessionId: string, body: Record<string, unknown> & { id: string }, text: string) => {
      const now = Date.now()
      setOutbox((list) => held(list, { id: body.id, agentId, projectKey, sessionId, body, text, firstAt: now, sentAt: now }))
      // The IDE's confirmation is waited for from the moment the last byte has left - a message with
      // photos takes a while to get that far over a mobile line (see outbox.ts).
      void command(agentId, projectKey, body).then(() => setOutbox((list) => uploaded(list, body.id, Date.now())))
    },
    [command],
  )

  /** Retry on a row that was not delivered: the same message again, identifier and all. */
  const retryHeld = useCallback(
    (id: string) => {
      const one = outboxRef.current.find((item) => item.id === id)
      if (!one) return

      setOutbox((list) => resent(list, new Set([id]), Date.now()))
      void command(one.agentId, one.projectKey, one.body).then(() => setOutbox((list) => uploaded(list, id, Date.now())))
    },
    [command],
  )

  /**
   * Ask an IDE about its MCP servers.
   *
   * The status is a question put to a running conversation - the servers are held by its process, and
   * only it knows their live state, exactly as `/mcp` in a terminal is asked of a session (see
   * ProjectCatalog.refreshMcp). So the request has to name one, and any of the project's will do:
   * whichever it names, the answer is about the project's servers.
   *
   * A project with no conversation at all in it has nothing to ask, and the screen says so by staying
   * empty rather than by sending a request that names a tab which does not exist.
   */
  const askMcp = useCallback(
    (agentId: string, projectKey: string) => {
      const sessionId = anySessionOf(projects, agentId, projectKey)
      if (!sessionId) return

      setMcpNote(null)
      command(agentId, projectKey, { type: 'mcpList', sessionId })
    },
    [projects, command],
  )

  /**
   * Open one of the three screens about the machine, asking for what it draws on the way in.
   *
   * Asked on every visit rather than once: each answer is read off that machine as it stands now - a
   * server that fell over a minute ago, an account whose window has moved - and a screen showing what
   * was true when the app started is the screen somebody came here to get away from. What is already
   * known stays on it meanwhile, so the visit does not begin with a blank.
   */
  /**
   * A fork of a whole conversation - the panel's `/fork`, from the sheet behind the open tab.
   *
   * Named after its parent: what the fork is about is what the parent was about, and the group's colour
   * bar and the indent already say which one grew out of which (see TabsSheet). The panel names a
   * bare fork by its number in the group; here the parent's title says more than "fork 2".
   */
  const forkWhole = useCallback(
    (agentId: string, projectKey: string, parentId: string) => {
      const sessionId = newSessionId()
      const parent = projects
        .find((item) => item.agentId === agentId && item.key === projectKey)
        ?.sessions.find((session) => session.sessionId === parentId)

      command(agentId, projectKey, {
        type: 'newSession',
        kind: 'branch',
        sessionId,
        parentId,
        // Empty when there is no parent to read: the IDE names such a tab itself, as it does a "+".
        title: deriveSessionTitle(parent?.title ?? '', 40),
      })

      enter(agentId, projectKey, sessionId, false)
    },
    [command, enter, projects],
  )

  /**
   * A conversation of one's own, carrying everything up to the message it was forked from - that message's
   * turn included, and nothing after it (see forkPointAfter). With [before] it stops short of that message
   * instead, and [refill] is put into the fork's field: the rewind sheet's "In a new tab".
   *
   * The same request the panel's fork makes, and allowed over the wire for the same reason starting a
   * conversation is: it is no more than sending a message, which starts a process too (see
   * RemoteCommands). The name is guessed from the message it grew out of, by the panel's own rule - a fork
   * called "new session" is one nobody can tell from the next one.
   */
  const forkFrom = useCallback(
    (
      agentId: string,
      projectKey: string,
      parentId: string,
      item: FeedItem,
      items: readonly FeedItem[],
      cut?: { before: string; refill: string; code: boolean },
    ) => {
      const sessionId = newSessionId()
      const point = cut ? { before: cut.before } : forkPointAfter(items, item.id)

      command(agentId, projectKey, {
        type: 'newSession',
        kind: 'branch',
        sessionId,
        parentId,
        title: deriveSessionTitle(forkTitle(item)),
        ...(point.before ? { before: point.before } : {}),
        // The code put back in the parent too - the same one command the desk sends (see forkTakesCode).
        ...(point.before && cut?.code ? { code: true } : {}),
      })

      if (cut) {
        const key = chatKey(agentId, projectKey, sessionId)
        setRefills((all) => ({ ...all, [key]: { text: cut.refill, nonce: Date.now() } }))
      }

      enter(agentId, projectKey, sessionId, false)
    },
    [command, enter],
  )

  /**
   * The project's scenarios, asking for the shelves on the way in.
   *
   * Asked on every visit even though they arrive by themselves: a phone that paired after the last one
   * was broadcast has never been told, and a screen that waits for the next change to a shelf would be
   * blank until somebody wrote a scenario at the desk. The live run needs no asking at all - it is
   * pushed as it moves (see RemoteFeed.PROJECT_FACTS).
   */
  const openScenarios = useCallback(
    (agentId: string, projectKey: string) => {
      setDrawer(false)
      setScenarioNote('')
      setScreen({ at: 'scenarios', agentId, projectKey })

      /*
       * Watching the PROJECT, with no conversation named.
       *
       * Everything this screen draws - the shelves, what is going, the hours - travels as the project's
       * own facts, and those are addressed by whatever a device has subscribed to (see
       * RemoteAgent.deliver). Opened straight from the menu, without a chat ever having been entered,
       * the screen was addressed by nothing and waited on "Loading…" until somebody at the desk changed
       * a shelf. An empty conversation is how a device says "the project itself".
       */
      links.current[agentId]?.watch(projectKey, '', 0)
      command(agentId, projectKey, { type: 'scenarios' })
    },
    [command],
  )

  /**
   * One run, asked for by name, and the door it was opened by.
   *
   * The live one is already here - it arrives by itself - and asking for it again costs nothing and
   * saves the case that matters: a run opened straight from the list of past ones, which is a file on
   * that machine nobody has read yet.
   *
   * Opened off the first screen, the project is watched on the way in as well. A record answers whoever
   * asked for it (see ScenarioDesk.sendRun), so the timeline arrives either way; what does not is every
   * beat after it, because those travel as the project's facts and a phone watches one project at a time.
   * Off the list of runs there is nothing to do - that screen subscribed when it opened (see
   * openScenarios), and subscribing again makes the IDE forget what this device was sent and repeat all
   * of it.
   */
  const openRun = useCallback(
    (agentId: string, projectKey: string, runId: string, from?: Door) => {
      setScenarioNote('')
      // Named before the asking, not at the next render: the answer is what the screen is opened for,
      // and a record that arrives before the screen is known would be let go of as somebody else's.
      watchedRun.current = runId
      // Opened, not come back to: it opens on what is happening, not where it was read last (see useRunPlace).
      forgetRunPlace(runId)
      setScreen({ at: 'scenarioRun', agentId, projectKey, runId, from })
      if (from === 'sessions') links.current[agentId]?.watch(projectKey, '', 0)
      command(agentId, projectKey, { type: 'scenarioOpen', runId })
    },
    [command],
  )

  /**
   * The editor, on a scenario asked for by name.
   *
   * Asked rather than taken off the shelves, because the shelves travel with their prose cut out: a
   * card's prompt is the whole weight of that message and no list draws a word of it. The screen opens
   * on nothing and fills in when the answer lands, which is the honest shape of a fetch.
   */
  const openEditor = useCallback(
    (agentId: string, projectKey: string, scenario: Scenario) => {
      setScenarioNote('')
      setEdit({
        draft: null,
        fresh: false,
        tooBig: false,
        gone: false,
        origin: { agentId, projectKey, scope: scenario.scope },
        home: { agentId, projectKey },
      })
      setScreen({ at: 'scenarioEditor', agentId, projectKey })
      command(agentId, projectKey, { type: 'scenarioFetch', id: scenario.id, scope: scenario.scope })
    },
    [command],
  )

  /**
   * And an empty one, which needs nothing from the machine: it is a form until Save is pressed.
   *
   * Made by the screen rather than here, because a blank scenario carries words - what it and its first
   * stage are called - and the words are chosen where they are drawn (this file has no dictionary; the
   * panel speaks ten languages and every one of its screens picks its own).
   */
  const openBlankEditor = useCallback(
    (agentId: string, projectKey: string, draft: Scenario, shelf: ShelfChoice) => {
      setScenarioNote('')
      setEdit({
        draft,
        fresh: true,
        tooBig: false,
        gone: false,
        origin: null,
        home: shelfHome(shelf, { agentId, projectKey }),
      })
      setScreen({ at: 'scenarioEditor', agentId, projectKey })
    },
    [],
  )

  /**
   * A closed project, opened for its scenarios: the window and nothing in it.
   *
   * A closed project's shelf is read through its hub, and the hub comes with the window - so picking a
   * closed repository on the scenarios screen opens it in the IDE, the way "Open & start" does, but with
   * no conversation started. The IDE answers with the key the project is open under (see
   * RemoteAgent.openProject), and [then] is told it; the closed key is of no use once it is open.
   */
  const openRepository = useCallback((agentId: string, projectKey: string, then: (opened: string) => void) => {
    setOpening({ agentId, sessionId: '', error: '', then })
    links.current[agentId]?.openProject(projectKey, '', '', EMPTY_LAUNCH)
  }, [])

  /**
   * A project's scenarios, off the button on its card.
   *
   * A closed project is opened in the IDE first - its shelves are read through the hub, and the hub comes
   * with the window (see openRepository). The screen goes up at once rather than after the window does:
   * opening takes seconds, and a card that does nothing for that long reads as a missed tap. It says
   * "Opening the project…" meanwhile, and is re-aimed at the key the project is open under once the IDE
   * answers - along with the anchor, since the card is drawn under that key from then on.
   */
  const openProjectScenarios = useCallback(
    (agentId: string, projectKey: string, closed: boolean) => {
      if (!closed) {
        openScenarios(agentId, projectKey)
        return
      }

      setScenarioNote('')
      setScreen({ at: 'scenarios', agentId, projectKey })
      openRepository(agentId, projectKey, (opened) => {
        setHomeAnchor((current) =>
          current?.project === projectId(agentId, projectKey)
            ? { ...current, project: projectId(agentId, opened) }
            : current,
        )
        openScenarios(agentId, opened)
      })
    },
    [openScenarios, openRepository],
  )

  /**
   * Every project of every paired IDE, as a place a scenario may be kept - see RepositoryChoice.
   *
   * Whether one can take a shared scenario is known only once its shelves have arrived; until then it is
   * taken to be able to, and the machine answers with a refusal if it cannot - which is what it would
   * have answered anyway.
   */
  const repositories = useMemo<RepositoryChoice[]>(
    () =>
      projects.map((project) => ({
        agentId: project.agentId,
        projectKey: project.key,
        name: project.name,
        canShare: facts[projectId(project.agentId, project.key)]?.scenarios?.canShare ?? true,
        closed: project.closed,
        // Whether that machine can open it for its shelves - a plugin older than this client answers
        // such a request with a refusal written for another cause (see CAP_OPEN_BARE).
        canOpen: (inventories[project.agentId]?.caps ?? []).includes(CAP_OPEN_BARE),
      })),
    [projects, facts, inventories],
  )

  const openMachineScreen = useCallback(
    (at: 'mcp' | 'plugins' | 'accounts', agentId: string, projectKey: string) => {
      setDrawer(false)
      setScreen({ at, agentId, projectKey })

      // Watching the PROJECT, with no conversation named - the same line as openScenarios and for the
      // same reason: every one of these answers is a fact of the project (see RemoteFeed.PROJECT_FACTS),
      // and a fact is delivered to what a device has subscribed to. Opened from the list of projects,
      // before any conversation had been entered, these three screens were subscribed to nothing and
      // waited on "Loading…" for an answer the IDE had sent to nobody.
      links.current[agentId]?.watch(projectKey, '', 0)

      if (at === 'mcp') askMcp(agentId, projectKey)
      if (at === 'plugins') {
        command(agentId, projectKey, { type: 'pluginList' })
        command(agentId, projectKey, { type: 'marketplaceList' })
      }
      if (at === 'accounts') {
        setAccountNote('')
        command(agentId, projectKey, { type: 'accountList' })
      }
    },
    [askMcp, command],
  )

  /*
   * Where a request for a dictation token goes: to whichever IDE the conversation on screen belongs to.
   *
   * Kept as a ref rather than passed into the hook because the hook is built once, while the address
   * changes with every conversation opened. Off any thread it points at nothing - a press elsewhere has
   * nowhere to put the words anyway.
   */
  useEffect(() => {
    askForToken.current =
      screen.at === 'thread' || screen.at === 'decide'
        ? (id: string) => command(screen.agentId, screen.projectKey, { type: 'voiceToken', id })
        : () => undefined
  }, [screen, command])

  /*
   * A dictation belongs to the conversation it was started in, and ends when that screen is left.
   *
   * It has to end rather than follow: the field it was filling is gone with the screen, so the words
   * would land in whichever draft happens to be mounted next - the phone's version of the mix-up the
   * panel guards against with voiceTargetRef. Ending it also releases the microphone, which a latched
   * dictation would otherwise hold for as long as the tab lived.
   */
  const leaveDictation = dictation.cancel
  /** Which conversation is on screen, as one string - the thing a dictation is tied to. */
  const dictatingIn = showingFeed ? chatKey(screen.agentId, screen.projectKey, screen.sessionId) : ''

  useEffect(() => {
    if (!dictatingIn) return undefined

    return () => leaveDictation()
  }, [dictatingIn, leaveDictation])

  /*
   * The page going away, or going behind another application.
   *
   * `pagehide` is the one that matters on a phone: a browser throws a backgrounded tab out without
   * warning, and everything in it - including an open microphone - would go with it silently. Hidden is
   * treated the same way rather than left running: a panel that goes on listening while somebody is in
   * another app is the behaviour nobody would forgive, whatever the intention was.
   */
  useEffect(() => {
    const stop = () => leaveDictation()
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') stop()
    }

    window.addEventListener('pagehide', stop)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      window.removeEventListener('pagehide', stop)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [leaveDictation])

  /**
   * Start a conversation, opening the project first when it is not open.
   *
   * The identifier is made up here rather than asked for, exactly as the panel does it: the screen has
   * to answer the press at once, and a round trip before a conversation appears would be felt. It is
   * marked as this device's so that two clients inventing one in the same millisecond cannot collide.
   */
  const startSession = useCallback(
    (project: ProjectEntry, launch: SessionLaunch) => {
      const link = links.current[project.agentId]
      if (!link) return

      const sessionId = newSessionId()

      if (project.closed) {
        // The IDE has a window to open first, which takes seconds rather than milliseconds - so this
        // screen waits, says so, and is answered by a frame of its own (see projectOpened).
        setOpening({ agentId: project.agentId, sessionId, error: '' })
        link.openProject(project.key, sessionId, '', launch)
        return
      }

      // No name: an empty one leaves the tab called "new session" and, more to the point, marked as
      // never having been named - which is what makes the first message name it, here as at the desk.
      command(project.agentId, project.key, {
        type: 'newSession',
        kind: 'main',
        sessionId,
        title: '',
        ...launch,
      })

      enter(project.agentId, project.key, sessionId, false)
    },
    [command, enter],
  )

  /**
   * Stop being paired with an IDE.
   *
   * Local and immediate, the mirror of revoking a device from the IDE's side: with the keys gone
   * nothing from that agent opens, so nothing has to reach it and it need not be running. Asked about
   * first - a pairing is a QR code and two confirmations to make again.
   */
  const forget = useCallback((agentId: string) => {
    const agent = agents.find((one) => one.agentId === agentId)
    if (!window.confirm(`Forget ${agent?.label ?? 'this IDE'}? Pairing again needs the QR code.`)) return

    links.current[agentId]?.close()
    delete links.current[agentId]

    void forgetAgent(agentId)
    setAgents((current) => current.filter((one) => one.agentId !== agentId))
    setInventories((current) => {
      const rest = { ...current }
      delete rest[agentId]
      return rest
    })
  }, [agents])

  /**
   * Open a past conversation, in a tab of its own.
   *
   * Always its own, unlike at the desk: the panel reuses the tab in front of it when there is nothing in
   * it to lose (see resume in App.tsx), and from here there is no telling what is in the tab on that
   * screen at all.
   *
   * One request rather than three. The tab is opened by the same side that resumes the conversation, and
   * the name travels inside that request: sent separately it had to go last - resuming drops a tab's
   * name on purpose - and a frame that arrives out of order over the relay was a tab called "New chat".
   */
  const openPast = useCallback(
    (agentId: string, projectKey: string, entry: HistoryEntry, wasScenarioHead = false) => {
      // Already open on that machine - then this is "take me there": the history lists open conversations
      // too, and a second tab on one transcript is two processes writing over each other.
      const project = projects.find((item) => item.agentId === agentId && item.key === projectKey)
      const open = tabHolding(
        entry.id,
        (project?.sessions ?? []).map((session) => ({ id: session.sessionId })),
        (tab) => project?.sessions.find((session) => session.sessionId === tab)?.conversation,
      )

      if (open) {
        enter(agentId, projectKey, open, false)
        return
      }

      const sessionId = newSessionId()
      const { title, titleSource } = resumedTitle(entry.title, entry.titleSource)

      // A project the IDE is not holding open has to be opened first, and the conversation travels with
      // that request rather than after it - the window takes seconds, and a phone waiting to send the
      // second half loses it the moment the screen goes off (see RemoteAgent.openProject). The screen
      // waits the same way it waits for a conversation started in a closed project, and is answered by
      // the same frame (see projectOpened).
      if (project?.closed) {
        setOpening({ agentId, sessionId, error: '' })
        links.current[agentId]?.openProject(projectKey, sessionId, title, EMPTY_LAUNCH, {
          conversationId: entry.id,
          titleSource,
        })
        return
      }

      command(agentId, projectKey, {
        type: 'resumeSession',
        sessionId,
        conversationId: entry.id,
        title,
        titleSource,
        // What the conversation used to be - known here and nowhere else (see the message's own note).
        wasScenarioHead,
      })

      enter(agentId, projectKey, sessionId, false)
    },
    [command, enter, projects],
  )

  /**
   * The conversation above what this phone holds - the same hook the panel uses (see useEarlierPages).
   *
   * Stated up here, before the screens branch off, because a hook cannot hang off which screen is open;
   * off a thread there is simply nothing to anchor a request on, and the mark is a plain caption anyway.
   */
  const thread = screen.at === 'thread' ? screen : undefined
  const { loadEarlier } = useEarlierPages(
    feed.state,
    thread ? chatKey(thread.agentId, thread.projectKey, thread.sessionId) : '',
    (before) => {
      if (!thread) return
      command(thread.agentId, thread.projectKey, {
        type: 'historyPage',
        sessionId: thread.sessionId,
        before,
      })
    },
  )

  /**
   * And the same for an open step's log, which is a past conversation like any other.
   *
   * Stated beside the one above and for the same reason - a hook cannot hang off which screen is open.
   * The step rather than the thread is what a press belongs to here, so leaving one log for another does
   * not carry the unfinished press across.
   */
  const stepScreen = screen.at === 'scenarioStep' ? screen : undefined
  const { loadEarlier: loadEarlierStepLog } = useEarlierPages(
    stepLog?.state ?? initialPanelState,
    stepScreen && stepLog ? `${stepLog.runId}:${stepLog.key}` : '',
    (before) => {
      // A request without a boundary is a log's first page - see the same guard at the desk.
      if (!stepScreen || !stepLog || before === undefined) return
      command(stepScreen.agentId, stepScreen.projectKey, {
        type: 'scenarioLog',
        runId: stepLog.runId,
        key: stepLog.key,
        conversationId: stepLog.conversationId,
        before,
      })
    },
  )

  // --- The search --------------------------------------------------------------------

  /* A typed query goes out a moment after the typing pauses - the panel's own rule (see App.tsx). */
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
      command(search.agentId, search.projectKey, { type: 'search', id, sessionId: search.sessionId, scope, query, matchCase, wholeWords })
    }, SEARCH_DEBOUNCE_MS)

    return () => clearTimeout(timer)
  }, [search.open, search.tab, search.query, search.matchCase, search.wholeWords, search.agentId, search.projectKey, search.sessionId, command])

  const openSearch = useCallback((agentId: string, projectKey: string, sessionId: string) => {
    setSearch((current) => ({
      ...current,
      open: true,
      agentId,
      projectKey,
      sessionId,
      // Over a project's history there is no "this chat" to search; over a thread the tab follows the
      // conversation it was last used on.
      tab: sessionId ? (current.sessionId === sessionId ? current.tab : 'chat') : current.tab === 'chat' ? 'project' : current.tab,
    }))
  }, [])

  const closeSearch = useCallback(() => setSearch((current) => ({ ...current, open: false })), [])

  const runAiSearch = useCallback(() => {
    const query = search.aiQuery.trim()
    if (!query) return
    const id = `a-${(searchSeq.current += 1)}`
    setAiSearch({ id, hits: [], error: '', answered: false, steps: [], startedAt: Date.now() })
    setAiSeconds(0)
    command(search.agentId, search.projectKey, { type: 'searchAi', id, sessionId: search.sessionId, query })
  }, [search.aiQuery, search.agentId, search.projectKey, search.sessionId, command])

  const cancelAiSearch = useCallback(() => {
    const id = aiSearchRef.current.id
    if (!id) return
    command(search.agentId, search.projectKey, { type: 'searchCancel', id })
    setAiSearch((current) => ({ ...current, id: '' }))
  }, [search.agentId, search.projectKey, command])

  /** The conversation on screen, as one string - what a capsule and a jump are tied to. */
  const threadKey = thread ? chatKey(thread.agentId, thread.projectKey, thread.sessionId) : ''

  /** The conversation behind the thread on screen, if the IDE has named one yet (see SessionEntry.conversation). */
  const threadConversation = thread
    ? projects
        .find((project) => project.agentId === thread.agentId && project.key === thread.projectKey)
        ?.sessions.find((one) => one.sessionId === thread.sessionId)?.conversation
    : undefined

  /**
   * A hit chosen: the window folds into the capsule and the thread goes to the hit.
   *
   * A hit in another conversation opens it the way the history does from here - the tab already
   * holding it, else a tab of its own (see openPast) - and the jump waits for that feed to arrive.
   */
  const jumpToHit = useCallback(
    (hit: SearchHit, terms: PaintedTerm[], all: readonly SearchHit[]) => {
      const project = projects.find((item) => item.agentId === search.agentId && item.key === search.projectKey)
      const hits = chatHits(all, hit.conversationId)
      const at = Math.max(0, hits.findIndex((one) => one.uuid === hit.uuid))
      const onScreen =
        thread &&
        thread.agentId === search.agentId &&
        thread.projectKey === search.projectKey &&
        project?.sessions.find((one) => one.sessionId === thread.sessionId)?.conversation === hit.conversationId

      setSearch((current) => ({ ...current, open: false }))

      if (onScreen) {
        const key = chatKey(thread.agentId, thread.projectKey, thread.sessionId)
        setCapsule({ key, terms, note: 'none', hits, at })
        const row = rowOf(feed.state.items, hit)
        if (row) {
          jumping.current = null
          setFeedFocus({ key, row, nonce: Date.now() })
        } else {
          jumping.current = { key, hit, pages: 0 }
          setCapsule((current) => (current ? { ...current, note: 'loading' } : current))
          setJumpTick((tick) => tick + 1)
        }
        return
      }

      const held = tabHolding(
        hit.conversationId,
        (project?.sessions ?? []).map((session) => ({ id: session.sessionId })),
        (tab) => project?.sessions.find((session) => session.sessionId === tab)?.conversation,
      )
      const sessionId = held ?? newSessionId()
      const key = chatKey(search.agentId, search.projectKey, sessionId)
      setCapsule({ key, terms, note: 'loading', hits, at })
      jumping.current = { key, hit, pages: 0 }

      if (held) {
        enter(search.agentId, search.projectKey, held, false)
        return
      }

      command(search.agentId, search.projectKey, {
        type: 'resumeSession',
        sessionId,
        conversationId: hit.conversationId,
        ...resumedTitle(hit.title, searchHitTitleSource(hit)),
      })
      enter(search.agentId, search.projectKey, sessionId, false)
    },
    [projects, search.agentId, search.projectKey, thread, feed.state.items, enter, command],
  )

  /** One hit up or down this conversation - the capsule's arrows, by the panel's rule (see stepHit in App.tsx). */
  const stepHit = useCallback(
    (direction: -1 | 1) => {
      if (!capsule || capsule.hits.length < 2) return
      const at = (capsule.at + direction + capsule.hits.length) % capsule.hits.length
      const hit = capsule.hits[at]!
      const row = rowOf(feed.state.items, hit)
      if (row) {
        jumping.current = null
        setCapsule({ ...capsule, at, note: 'none' })
        setFeedFocus({ key: capsule.key, row, nonce: Date.now() })
        return
      }

      jumping.current = { key: capsule.key, hit, pages: 0 }
      setCapsule({ ...capsule, at, note: 'loading' })
      setJumpTick((tick) => tick + 1)
    },
    [capsule, feed.state.items],
  )

  /** The search over and done with - the panel's own rule (see resetSearch in App.tsx). */
  const resetSearch = useCallback(() => {
    jumping.current = null
    setCapsule(null)
    cancelAiSearch()
    setSearch((current) => ({ ...current, open: false, query: '', aiQuery: '' }))
    setSearchAnswer({ hits: [], terms: [], counts: EMPTY_COUNTS, total: 0, error: '', answered: false, scope: '' })
    setAiSearch({ id: '', hits: [], error: '', answered: false, steps: [], startedAt: 0 })
  }, [cancelAiSearch])

  // The conversation the capsule stands on is gone - the search goes with it, the panel's own rule (see App.tsx).
  useEffect(() => {
    if (!capsule) return
    const alive = projects.some((project) =>
      project.sessions.some((session) => chatKey(project.agentId, project.key, session.sessionId) === capsule.key),
    )
    if (!alive) resetSearch()
  }, [projects, capsule, resetSearch])

  /*
   * A jump still on its way - the panel's own rule (see App.tsx): once the feed on screen holds the
   * conversation, the row is looked for after every change, one more page is asked for while it is not
   * there, and at the beginning or the limit the capsule says so.
   */
  useEffect(() => {
    const pending = jumping.current
    if (!pending || pending.key !== threadKey || !feed.loaded) return
    const onScreen = projects
      .find((project) => thread && project.agentId === thread.agentId && project.key === thread.projectKey)
      ?.sessions.find((one) => thread && one.sessionId === thread.sessionId)?.conversation
    if (onScreen !== pending.hit.conversationId && feed.state.sessionId !== pending.hit.conversationId) return

    const row = rowOf(feed.state.items, pending.hit)
    if (row) {
      jumping.current = null
      setFeedFocus({ key: threadKey, row, nonce: Date.now() })
      setCapsule((current) => (current && current.key === threadKey ? { ...current, note: 'none' } : current))
      return
    }

    if (feed.state.reachedStart || pending.pages >= JUMP_PAGE_LIMIT) {
      jumping.current = null
      setCapsule((current) => (current && current.key === threadKey ? { ...current, note: 'missing' } : current))
      return
    }

    if (loadEarlier) {
      pending.pages += 1
      loadEarlier()
    }
  }, [threadKey, feed.loaded, feed.state.sessionId, feed.state.items, feed.state.reachedStart, loadEarlier, projects, thread, jumpTick])

  const capsuleProps =
    capsule && capsule.key === threadKey
      ? {
          note: capsule.note,
          count: capsule.hits.length,
          at: capsule.at,
          onStep: stepHit,
          onOpen: () => setSearch((current) => ({ ...current, open: true })),
          onClose: resetSearch,
        }
      : undefined

  const searchWindow = search.open ? (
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
      hasChat={search.sessionId !== '' && Boolean(threadConversation)}
      onPick={(hit) =>
        search.tab === 'ai' ? jumpToHit(hit, [], aiSearch.hits) : jumpToHit(hit, searchAnswer.terms, searchAnswer.hits)
      }
      onClose={resetSearch}
      onDismiss={closeSearch}
    />
  ) : null

  const home = useCallback(() => {
    watching.current = null
    setOpening(null)
    setScreen({ at: 'sessions' })

    // The IDE pushes the list whenever it changes, so this is not what keeps the screen up to date. It
    // is for this moment alone: walking back onto a list one has just changed, where a frame in flight
    // and a frame not yet sent look the same and neither deserves a person's doubt.
    for (const link of Object.values(links.current)) link.refreshInventory()
  }, [])

  /**
   * One step back, by where the step is taken from.
   *
   * A stack of screens rather than a list of them, because that is what the back arrow promises: a
   * subagent came from the task list, the task list came from the conversation, the conversation came
   * from the list of projects. Written out rather than kept as a history of visits: a history remembers
   * the way in, and the way in is not always the way out - a conversation opened straight onto its
   * decision from the band at the top of the first screen belongs back at that screen, not at a thread
   * nobody asked for.
   *
   * Nothing here ever puts the side menu back up, and that was worth undoing. The menu is the index of
   * the screens about the machine, so reopening it on the way out looked like keeping somebody's place;
   * what it actually does is answer "back" with a panel that slides over the screen underneath - the
   * screen they were on before they ever opened the menu, and the one the arrow promises. A menu is
   * opened, not returned to.
   */
  const back = useCallback(() => {
    setSheet('')

    setScreen((current) => {
      if (current.at === 'agent') return { ...current, at: 'tasks' }
      if (current.at === 'tasks') return { ...current, at: 'thread' }
      if (current.at === 'decide') return { ...current, at: 'thread' }

      // A run came from the list of them, which is where the next one is - and where the shelves are.
      // Unless it came off a project's card, and then the list of runs is a screen nobody has seen: that
      // one falls through to the first screen, where it was opened (see [Door]).
      if (current.at === 'scenarioRun' && current.from !== 'sessions') return { ...current, at: 'scenarios' }
      // And a step came from the run it belongs to, which keeps its own way out. The log goes with it: a
      // screen opened on the next step must not show the one before it while its own answer is on the way.
      if (current.at === 'scenarioStep') {
        setStepLog(null)
        return {
          at: 'scenarioRun',
          agentId: current.agentId,
          projectKey: current.projectKey,
          runId: current.runId,
          from: current.from,
        }
      }
      // A card came from the editor, which stays open behind it - nothing is saved by walking back.
      if (current.at === 'scenarioCard') {
        return { at: 'scenarioEditor', agentId: current.agentId, projectKey: current.projectKey }
      }
      // And the editor goes back to the shelves, dropping what it was holding: leaving it is the same
      // decision as Cancel at the desk, and a draft kept behind an editor nobody is in would reopen over
      // whatever is there the next time.
      if (current.at === 'scenarioEditor') {
        setEdit(null)
        return { at: 'scenarios', agentId: current.agentId, projectKey: current.projectKey }
      }

      watching.current = null
      setOpening(null)
      for (const link of Object.values(links.current)) link.refreshInventory()

      return { at: 'sessions' }
    })
  }, [])

  /*
   * The language of every screen below.
   *
   * It is not this device's choice: the phone is shown the language chosen at the desk (see
   * facts.locale and RemoteCommands, which refuses `setLanguage` from here). Taken from the
   * project in view, or from whatever project has already said, so that the list of chats speaks
   * the right language before any one of them is opened.
   */
  const spoken = localeOf(facts, screen)
  const locale = activeLocale(spoken?.chosen, spoken?.ide)

  /*
   * And the gauges' paint, by the same rule and for the same reason: the figure belongs to the person, is
   * set at the desk and cannot be set from here (see RemoteCommands). Answered by any project that has
   * said, like the language above - somebody who damped the red on their machine should not meet it on
   * the list of chats, which belongs to no project at all.
   */
  useCalmColors(vividOf(facts, screen) ?? CALM_VIVID_FULL)

  const body = (() => {
    if (screen.at === 'pairing') {
      return (
        <Pairing
          offer={scanned.current}
          onPaired={(agent: PairedAgent) => {
            scanned.current = null
            // A line already up to this IDE stands on the pairing just replaced, and would go on knocking
            // with it: it goes, and the effect above dials a new one.
            links.current[agent.agentId]?.close()
            delete links.current[agent.agentId]
            setAgents((current) => [...current.filter((one) => one.agentId !== agent.agentId), agent])
            setScreen({ at: 'sessions' })
          }}
          onCancel={agents.length > 0 ? () => setScreen({ at: 'sessions' }) : undefined}
        />
      )
    }

    const list = (
      <div className={m.screen}>
        <Projects
          agents={paired}
          projects={projects}
          facts={facts}
          reach={reach}
          now={nowOf}
          onOpen={open}
          onDecide={(entry) => enter(entry.agentId, entry.projectKey, entry.sessionId, true)}
          onNew={(project) => setScreen({ at: 'new', agentId: project.agentId, projectKey: project.key })}
          onMenu={() => setDrawer(true)}
          onSearch={(project) => openSearch(project.agentId, project.key, '')}
          onScenarios={(project, anchor) => {
            setHomeAnchor(anchor)
            openProjectScenarios(project.agentId, project.key, project.closed)
          }}
          canOpenBare={(agentId) => (inventories[agentId]?.caps ?? []).includes(CAP_OPEN_BARE)}
          onRun={(project, runId, anchor) => {
            setHomeAnchor(anchor)
            openRun(project.agentId, project.key, runId, 'sessions')
          }}
          anchor={homeAnchor}
          onAnchored={() => setHomeAnchor(null)}
          onHide={hide}
          onShowHidden={showHidden}
          onHistory={(project) => {
            // Asked for on every visit: it is read off that machine's disk, and a conversation held at the
            // desk five minutes ago should be on the list rather than one refresh away.
            //
            // A closed project asks by a kind of its own: an ordinary command is handed to that project's
            // hub, and a project the IDE is not holding open has none. The disk has the transcripts
            // either way (see RemoteAgent.recentHistory).
            if (project.closed) {
              links.current[project.agentId]?.recentHistory(project.key)
            } else {
              command(project.agentId, project.key, { type: 'history' })
            }

            setScreen({ at: 'history', agentId: project.agentId, projectKey: project.key })
          }}
        />
      </div>
    )

    if (screen.at === 'sessions') return list

    if (screen.at === 'mcp') {
      return (
        <div className={m.screen}>
          <Mcp
            servers={mcp[screen.agentId] ?? null}
            message={mcpNote}
            signIns={mcpSignIns}
            project={projectNameOf(projects, screen.agentId, screen.projectKey)}
            onRefresh={() => askMcp(screen.agentId, screen.projectKey)}
            onReconnect={(name) =>
              command(screen.agentId, screen.projectKey, {
                type: 'mcpReconnect',
                sessionId: anySessionOf(projects, screen.agentId, screen.projectKey),
                name,
              })
            }
            onAuthenticate={(name) => {
              setMcpNote(null)
              command(screen.agentId, screen.projectKey, {
                type: 'mcpAuthenticate',
                sessionId: anySessionOf(projects, screen.agentId, screen.projectKey),
                name,
              })
            }}
            onRemove={(name) =>
              command(screen.agentId, screen.projectKey, {
                type: 'mcpRemove',
                sessionId: anySessionOf(projects, screen.agentId, screen.projectKey),
                name,
              })
            }
            onAdd={(name, cmd, transport) =>
              command(screen.agentId, screen.projectKey, {
                type: 'mcpAdd',
                sessionId: anySessionOf(projects, screen.agentId, screen.projectKey),
                name,
                command: cmd,
                transport,
              })
            }
            onBack={back}
          />
        </div>
      )
    }

    if (screen.at === 'plugins') {
      const held = plugins[screen.agentId]

      return (
        <div className={m.screen}>
          <Plugins
            installed={held?.installed ?? null}
            available={held?.available ?? []}
            marketplaces={markets[screen.agentId] ?? null}
            project={projectNameOf(projects, screen.agentId, screen.projectKey)}
            onBack={back}
          />
        </div>
      )
    }

    if (screen.at === 'accounts') {
      const book = facts[projectId(screen.agentId, screen.projectKey)]?.usage
      const held = accounts[screen.agentId] ?? null

      return (
        <div className={m.screen}>
          <Accounts
            state={held}
            usage={(id): UsageFacts => (book ? usageOf(book, id) : {})}
            note={accountNote}
            paying={paying(held, chatAccounts, projects, screen.agentId)}
            onUse={(id) => command(screen.agentId, screen.projectKey, { type: 'accountUse', id })}
            onRename={(id, alias) =>
              command(screen.agentId, screen.projectKey, { type: 'accountRename', id, alias })
            }
            onForget={(id) => command(screen.agentId, screen.projectKey, { type: 'accountForget', id })}
            onLogout={(id) => command(screen.agentId, screen.projectKey, { type: 'accountLogout', id })}
            onBack={back}
          />
        </div>
      )
    }

    if (screen.at === 'scenarios') {
      const at = screen
      const held = facts[projectId(at.agentId, at.projectKey)]

      return (
        <div className={m.screen}>
          <Scenarios
            shelves={held?.scenarios ?? null}
            live={liveRunsOf(held)}
            queue={held?.queue ?? null}
            project={projectNameOf(projects, at.agentId, at.projectKey)}
            repositories={repositories}
            onOpenRepository={(repo, then) => openRepository(repo.agentId, repo.projectKey, then)}
            opening={{
              going: opening !== null && opening.sessionId === '' && opening.error === '',
              error: opening !== null && opening.sessionId === '' ? opening.error : '',
            }}
            problem={scenarioNote}
            draftingSince={drafting.since}
            draftError={drafting.error}
            onOpenRun={(runId) => openRun(at.agentId, at.projectKey, runId)}
            onRun={(scenario, inputs) =>
              command(at.agentId, at.projectKey, {
                type: 'scenarioRun',
                id: scenario.id,
                scope: scenario.scope,
                inputs,
              })
            }
            onQueue={(scenario, inputs, afterSuccess) =>
              command(at.agentId, at.projectKey, {
                type: 'scenarioQueue',
                id: scenario.id,
                scope: scenario.scope,
                inputs,
                afterSuccess,
              })
            }
            onDequeue={(entryId) =>
              command(at.agentId, at.projectKey, { type: 'scenarioQueueRemove', entryId })
            }
            onMoveQueued={(entryId, by) =>
              command(at.agentId, at.projectKey, { type: 'scenarioQueueMove', entryId, by })
            }
            onQueueMode={(entryId, afterSuccess) =>
              command(at.agentId, at.projectKey, { type: 'scenarioQueueMode', entryId, afterSuccess })
            }
            onQueueGoOn={() => command(at.agentId, at.projectKey, { type: 'scenarioQueueGoOn' })}
            onQueueClear={() => command(at.agentId, at.projectKey, { type: 'scenarioQueueClear' })}
            onSchedule={(scenario, scheduleId, hour, inputs) =>
              command(at.agentId, at.projectKey, {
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
            onUnschedule={(scheduleId) =>
              command(at.agentId, at.projectKey, { type: 'scenarioUnschedule', scheduleId })
            }
            onEdit={(scenario) => openEditor(at.agentId, at.projectKey, scenario)}
            onNew={(draft, shelf) => openBlankEditor(at.agentId, at.projectKey, draft, shelf)}
            onDraft={(description, shelf) => {
              const id = `draft-${Date.now().toString(36)}`
              // Asked of the project it is to be kept in: the model reads that project while it writes
              // (see ScenarioAuthor), and a scenario for one repository written by reading another is a
              // plausible round of work for a project that does not exist.
              const home = shelfHome(shelf, { agentId: at.agentId, projectKey: at.projectKey })
              setDrafting({ id, since: Date.now(), error: '', shelf, home })
              command(home.agentId, home.projectKey, { type: 'scenarioDraft', id, description })
            }}
            onCancelDraft={() => {
              if (drafting.id) {
                command(drafting.home.agentId, drafting.home.projectKey, { type: 'scenarioDraftCancel', id: drafting.id })
              }
              setDrafting((current) => ({ ...current, id: '', since: 0, error: '' }))
            }}
            onDuplicate={(scenario) =>
              command(at.agentId, at.projectKey, {
                type: 'scenarioDuplicate',
                id: scenario.id,
                scope: scenario.scope,
              })
            }
            onDelete={(scenario) =>
              command(at.agentId, at.projectKey, { type: 'scenarioDelete', id: scenario.id, scope: scenario.scope })
            }
            onPause={(runId) => command(at.agentId, at.projectKey, { type: 'scenarioPause', runId })}
            onResume={(runId) => command(at.agentId, at.projectKey, { type: 'scenarioResume', runId })}
            onStop={(runId) => command(at.agentId, at.projectKey, { type: 'scenarioStop', runId })}
            onStarRun={(runId, starred) =>
              command(at.agentId, at.projectKey, { type: 'scenarioRunStar', runId, starred })
            }
            onBack={back}
          />
        </div>
      )
    }

    if (screen.at === 'scenarioRun') {
      const at = screen

      return (
        <div className={m.screen}>
          <ScenarioRun
            run={facts[projectId(at.agentId, at.projectKey)]?.runs?.[at.runId] ?? null}
            problem={scenarioNote}
            onPause={() => command(at.agentId, at.projectKey, { type: 'scenarioPause', runId: at.runId })}
            onResume={() => command(at.agentId, at.projectKey, { type: 'scenarioResume', runId: at.runId })}
            onStop={() => command(at.agentId, at.projectKey, { type: 'scenarioStop', runId: at.runId })}
            onContinue={() => command(at.agentId, at.projectKey, { type: 'scenarioContinue', runId: at.runId })}
            // The main thread's conversation, opened the way one is opened from the history: in a tab of
            // its own on that machine, under the run's name (see openPast).
            onOpenChat={() => {
              const run = facts[projectId(at.agentId, at.projectKey)]?.runs?.[at.runId]
              if (!run?.headConversationId) return
              openPast(
                at.agentId,
                at.projectKey,
                {
                  id: run.headConversationId,
                  title: run.scenarioName,
                  updatedAt: run.finishedAt || run.startedAt,
                  messages: 0,
                  titleSource: 'heuristic',
                },
                // The same thing the desk says, and for the same reason: without it the agent goes on
                // being the run's main thread and refuses to do any work (see AFTER_SCENARIO_HEAD).
                true,
              )
            }}
            onAnswer={(allow, text) =>
              command(at.agentId, at.projectKey, { type: 'scenarioAnswer', runId: at.runId, allow, text })
            }
            onOpenStep={(step) => {
              // Opened rather than emptied: the answer has to find the step it belongs to when it
              // arrives, and the pages after the first are asked for with the conversation named here.
              setStepLog({
                runId: at.runId,
                key: step.key,
                conversationId: step.conversationId,
                found: false,
                loaded: false,
                state: initialPanelState,
              })
              setScreen({
                at: 'scenarioStep',
                agentId: at.agentId,
                projectKey: at.projectKey,
                runId: at.runId,
                key: step.key,
                // The run's own way out travels down with it: two steps back from here is the screen the
                // run was opened from, and a step that forgets the door sends it to the list of runs.
                from: at.from,
              })
              command(at.agentId, at.projectKey, {
                type: 'scenarioLog',
                runId: at.runId,
                key: step.key,
                conversationId: step.conversationId,
              })
            }}
            tell={
              (inventories[at.agentId]?.caps ?? []).includes(CAP_TELL)
                ? {
                    facts: facts[projectId(at.agentId, at.projectKey)] ?? emptyFacts(),
                    photos: (inventories[at.agentId]?.caps ?? []).includes(CAP_PARTS) ? ROOMY : NARROW,
                    connected: states[at.agentId] === 'connected',
                    voice: dictation,
                    dictates: inventories[at.agentId]?.voice,
                  }
                : null
            }
            onTell={(prompt: OutgoingPrompt) =>
              command(at.agentId, at.projectKey, {
                type: 'scenarioTell',
                runId: at.runId,
                text: prompt.text,
                images: prompt.images,
                tokens: prompt.tokens,
              })
            }
            onBack={back}
          />
        </div>
      )
    }

    if (screen.at === 'scenarioStep') {
      const at = screen
      const run = facts[projectId(at.agentId, at.projectKey)]?.runs?.[at.runId] ?? null

      return (
        <div className={m.screen}>
          <ScenarioStep
            step={run?.steps.find((one) => one.key === at.key) ?? null}
            log={
              stepLog && stepLog.runId === at.runId && stepLog.key === at.key
                ? {
                    found: stepLog.found,
                    loaded: stepLog.loaded,
                    earlierPages: stepLog.state.earlierPages,
                    items: stepLog.state.items,
                  }
                : null
            }
            onLoadEarlier={loadEarlierStepLog}
            onOpenLink={(url) => window.open(url, '_blank', 'noopener')}
            onBack={back}
          />
        </div>
      )
    }

    if (screen.at === 'scenarioEditor') {
      const at = screen

      return (
        <div className={m.screen}>
          <ScenarioEditor
            draft={edit?.draft ?? null}
            fresh={edit?.fresh === true}
            tooBig={edit?.tooBig === true}
            gone={edit?.gone === true}
            shelf={
              edit?.draft?.scope === 'project' && edit.home
                ? { scope: 'project', agentId: edit.home.agentId, projectKey: edit.home.projectKey }
                : { scope: 'user' }
            }
            repositories={repositories}
            models={inventories[at.agentId]?.models ?? null}
            customModels={customModelsOf(facts, inventories[at.agentId]?.customModels, at.agentId, at.projectKey)}
            onChange={(draft) => setEdit((current) => (current ? { ...current, draft } : current))}
            onShelf={(shelf) => {
              const keep = (chosen: ShelfChoice) =>
                setEdit((current) =>
                  current && current.draft
                    ? {
                        ...current,
                        draft: { ...current.draft, scope: chosen.scope },
                        home: shelfHome(chosen, { agentId: at.agentId, projectKey: at.projectKey }),
                      }
                    : current,
                )

              // A closed repository is opened first, and kept under the key it is open under. A machine
              // that cannot open one does not offer the row at all (see shelfOptions), so this only
              // guards against being asked anyway.
              const chosen =
                shelf.scope === 'project'
                  ? repositories.find((one) => one.agentId === shelf.agentId && one.projectKey === shelf.projectKey)
                  : undefined
              if (chosen?.closed && !chosen.canOpen) return
              if (shelf.scope === 'project' && chosen?.closed) {
                openRepository(shelf.agentId, shelf.projectKey, (key) =>
                  keep({ scope: 'project', agentId: shelf.agentId, projectKey: key }),
                )
              } else {
                keep(shelf)
              }
            }}
            onOpenCard={(stageId, cardId) =>
              setScreen({ at: 'scenarioCard', agentId: at.agentId, projectKey: at.projectKey, stageId, cardId })
            }
            onSave={(draft) => {
              // Through the project that holds the shelf: a repository's own, or this screen's for the
              // shelf every project shares - which is the same folder from any of that machine's.
              const target =
                draft.scope === 'project' && edit?.home ? edit.home : { agentId: at.agentId, projectKey: at.projectKey }

              command(target.agentId, target.projectKey, { type: 'scenarioSave', scenario: draft, scope: draft.scope })

              /*
               * Moved off another project's shelf: the copy there goes.
               *
               * Only where the store that saves it cannot reach the copy itself. Between its own two
               * shelves it does the moving (see ScenarioStore.save) - and the shared shelf is one folder
               * for every project of a machine, so a copy there is that store's to remove too. A copy in
               * another repository, or on another machine, is not.
               */
              const from = edit?.origin
              const elsewhere =
                from !== null &&
                from !== undefined &&
                (from.agentId !== target.agentId || (from.scope === 'project' && from.projectKey !== target.projectKey))
              if (from && elsewhere) {
                command(from.agentId, from.projectKey, { type: 'scenarioDelete', id: draft.id, scope: from.scope })
              }

              // Landing where it was put, so that the saved scenario is on the screen that opens.
              openScenarios(target.agentId, target.projectKey)
            }}
            onBack={back}
          />
        </div>
      )
    }

    if (screen.at === 'scenarioCard') {
      const at = screen
      // The editor's own draft, which is where the card lives: walking back to it must find the change.
      if (!edit?.draft) return list

      return (
        <div className={m.screen}>
          <ScenarioCardScreen
            draft={edit.draft}
            stageId={at.stageId}
            cardId={at.cardId}
            models={inventories[at.agentId]?.models ?? null}
            customModels={customModelsOf(facts, inventories[at.agentId]?.customModels, at.agentId, at.projectKey)}
            onChange={(draft) => setEdit((current) => (current ? { ...current, draft } : current))}
            onBack={back}
          />
        </div>
      )
    }

    if (screen.at === 'history') {
      const project = projects.find((one) => one.agentId === screen.agentId && one.key === screen.projectKey)
      if (!project) return list

      return (
        <div className={m.screen}>
          <History
            project={project}
            conversations={histories[projectId(screen.agentId, screen.projectKey)] ?? null}
            busy={opening !== null && opening.error === ''}
            error={opening?.error ?? ''}
            onOpen={(entry) => openPast(screen.agentId, screen.projectKey, entry)}
            onBack={back}
            onSearch={
              // A closed project has no hub, so nothing on that machine holds an index of it to search
              // (see SearchDesk): the button is left off rather than left dead.
              project.closed ? undefined : () => openSearch(screen.agentId, screen.projectKey, '')
            }
          />
        </div>
      )
    }

    if (screen.at === 'new') {
      const project = projects.find((one) => one.agentId === screen.agentId && one.key === screen.projectKey)
      const inventory = inventories[screen.agentId]

      // The project has gone from the list while this screen stood open - closed at the desk, or the IDE
      // stopped answering. There is nothing to start in it, and pretending otherwise ends in a request
      // that is refused for reasons this screen cannot explain.
      if (!project) return list

      return (
        <div className={m.screen}>
          <NewSession
            project={project}
            models={inventory?.models ?? null}
            customModels={customModelsOf(facts, inventories[screen.agentId]?.customModels, screen.agentId, screen.projectKey)}
            prefs={inventory?.prefs ?? EMPTY_LAUNCH}
            busy={opening !== null && opening.error === ''}
            error={opening?.error ?? ''}
            onStart={(launch) => startSession(project, launch)}
            onBack={back}
          />
        </div>
      )
    }

    // Inside the project it belongs to rather than across all of them: with one identifier per project
    // ("main" everywhere), a flat search found another project's tab and drew its title and its project's
    // name over this conversation.
    const entry = projects
      .find((project) => project.agentId === screen.agentId && project.key === screen.projectKey)
      ?.sessions.find((one) => one.sessionId === screen.sessionId)

    /** Every conversation of this project - the strip of tabs, and the sheet that holds the rest of it. */
    const siblings =
      projects.find((project) => project.agentId === screen.agentId && project.key === screen.projectKey)
        ?.sessions ?? []

    const key = chatKey(screen.agentId, screen.projectKey, screen.sessionId)

    if (screen.at === 'tasks') {
      return (
        <div className={m.screen}>
          <ClockContext.Provider value={clockOf(screen.agentId).now}>
            <Tasks
              feed={feed.state}
              cards={cards}
              title={entry?.title ?? NEW_SESSION_TITLE}
              onAgent={(taskId) => setScreen({ ...screen, at: 'agent', taskId })}
              onStopTask={(taskId) =>
                command(screen.agentId, screen.projectKey, {
                  type: 'stopTask',
                  sessionId: screen.sessionId,
                  taskId,
                })
              }
              onBack={back}
            />
          </ClockContext.Provider>
        </div>
      )
    }

    if (screen.at === 'agent') {
      const task = feed.state.items.find(
        (item): item is TaskItem => item.kind === 'task' && item.id === screen.taskId,
      )

      return (
        <div className={m.screen}>
          <ClockContext.Provider value={clockOf(screen.agentId).now}>
            <AgentScreen
              task={task}
              waiting={task ? agentsWaiting(feed.state.items, cards.answeredAsks).has(task.id) : false}
              onStop={() => {
                if (!task?.taskId) return
                command(screen.agentId, screen.projectKey, {
                  type: 'stopTask',
                  sessionId: screen.sessionId,
                  taskId: task.taskId,
                })
              }}
              onBack={back}
            />
          </ClockContext.Provider>
        </div>
      )
    }

    if (screen.at === 'decide') {
      return (
        <div className={m.screen}>
          <ClockContext.Provider value={clockOf(screen.agentId).now}>
            <Decision
              feed={feed.state}
              cards={cards}
              title={entry?.title ?? 'A conversation'}
              project={entry?.projectName ?? ''}
              // The answers gathered so far are kept here, so stepping back into the conversation and
              // returning does not start the questions over - see askDrafts.
              answers={askDrafts}
              onAnswers={setAskDrafts}
              onDecide={(id, decision) =>
                command(screen.agentId, screen.projectKey, { type: 'permissionDecision', id, decision })
              }
              onPlan={(id, decision) =>
                command(screen.agentId, screen.projectKey, {
                  type: 'planDecision',
                  sessionId: screen.sessionId,
                  id,
                  decision,
                })
              }
              onAsk={(id, answers, text, tokens) =>
                command(screen.agentId, screen.projectKey, {
                  type: 'askAnswer',
                  sessionId: screen.sessionId,
                  id,
                  answers,
                  text,
                  tokens,
                })
              }
              // Closed here at once rather than when the IDE says so, as at the desk: the card is gone from
              // this screen the moment it is pressed, and the person is taken to the conversation to say
              // it there - which is what the press was for.
              onDismissAsk={(id) => {
                cards.answerAsk(id)
                command(screen.agentId, screen.projectKey, { type: 'askDismiss', sessionId: screen.sessionId, id })
                setScreen({ ...screen, at: 'thread' })
              }}
              onOpenThread={() => setScreen({ ...screen, at: 'thread' })}
              onBack={back}
            />
          </ClockContext.Provider>
        </div>
      )
    }

    return (
      <div className={m.screen}>
        <ClockContext.Provider value={clockOf(screen.agentId).now}>
          <Thread
            feed={feed.state}
            cards={cards}
            chat={chatKey(screen.agentId, screen.projectKey, screen.sessionId)}
            title={entry?.title ?? NEW_SESSION_TITLE}
            project={entry?.projectName ?? ''}
            siblings={siblings}
            sessionId={screen.sessionId}
            facts={factsFor(
              facts[projectId(screen.agentId, screen.projectKey)] ?? emptyFacts(),
              chatAccounts[chatKey(screen.agentId, screen.projectKey, screen.sessionId)] ?? '',
            )}
            // Photos at full size where the machine takes a message in parts, one frame's worth where it
            // predates them - see images.ts.
            photos={(inventories[screen.agentId]?.caps ?? []).includes(CAP_PARTS) ? ROOMY : NARROW}
            connected={states[screen.agentId] === 'connected'}
            loading={!feed.loaded}
            voice={dictation}
            dictates={inventories[screen.agentId]?.voice}
            onSend={(prompt: OutgoingPrompt) => {
              // Fast mode is the conversation's switch rather than a message: the CLI's own `/fast` refuses
              // under a stream (see fastCommand).
              const fast = fastCommand(prompt.text)
              if (fast !== null) {
                command(screen.agentId, screen.projectKey, {
                  type: 'setFastMode',
                  sessionId: screen.sessionId,
                  on: fastAsked(fast, feed.state.fastMode),
                })
                return
              }

              // A side question goes beside the work, the panel's way, and never as a message: the agent
              // would only answer "/btw isn't available in this environment" (see feed/side).
              const aside = asideQuestion(prompt.text)
              if (aside !== null) {
                const key = chatKey(screen.agentId, screen.projectKey, screen.sessionId)
                if (aside) askAside(screen.agentId, screen.projectKey, screen.sessionId, aside)
                else sideStep(key, { kind: 'show' })
                return
              }

              // The first message names the tab, with the panel's own rule and the panel's own function -
              // otherwise a conversation begun from a phone stays "new session" at the desk for as long as
              // it lasts. The better name from the model replaces this one when it arrives.
              if (!entry || entry.titleSource === 'default') {
                command(screen.agentId, screen.projectKey, {
                  type: 'renameSession',
                  sessionId: screen.sessionId,
                  title: deriveSessionTitle(prompt.text),
                })
              }

              sendHeld(screen.agentId, screen.projectKey, screen.sessionId, {
                type: 'prompt',
                sessionId: screen.sessionId,
                // Kept on this phone until the IDE answers with it, and how the IDE tells a resend from a
                // new message - see outbox.ts.
                id: `m-${Date.now().toString(36)}-${messageCounter.current++}-${Math.random().toString(36).slice(2, 6)}`,
                text: prompt.text,
                // The pieces the card is drawn from travel with the message: the shell keeps them and
                // echoes them back, which is how this screen - and the panel at the desk - shows what was
                // asked rather than only what was answered.
                tokens: prompt.tokens,
                // What was quoted out of the conversation before this was written - the same field the
                // panel sends, so the card reads the same on both screens (see feed/tokens).
                quotes: prompt.quotes,
                // Photos from the phone travel as bytes: there is no path on this device the agent could
                // read (see prompt.images in protocol.ts).
                images: prompt.images,
              }, prompt.text)

              setQuotes((current) => ({ ...current, [key]: [] }))
            }}
            // Queued in the IDE rather than on this device: the page holding it is thrown out while the
            // phone sits in a pocket, and that is exactly when a queued message matters (see SessionQueue).
            // Held until the IDE confirms it like a message sent outright - a queued one lost on the way
            // would otherwise simply never appear in the list.
            side={sideThreads[chatKey(screen.agentId, screen.projectKey, screen.sessionId)] ?? NO_THREAD}
            onAsideCancel={(id: string) =>
              command(screen.agentId, screen.projectKey, { type: 'sideQuestionCancel', sessionId: screen.sessionId, id })
            }
            onAsideAgain={(exchange: SideExchange) =>
              askAside(screen.agentId, screen.projectKey, screen.sessionId, exchange.question, exchange.id)
            }
            onAsideClose={() => sideStep(chatKey(screen.agentId, screen.projectKey, screen.sessionId), { kind: 'hide' })}
            onQueue={(prompt: OutgoingPrompt) => {
              // Not a message either way - queued, it would wait for the turn only to be refused by the CLI.
              const fast = fastCommand(prompt.text)
              if (fast !== null) {
                command(screen.agentId, screen.projectKey, {
                  type: 'setFastMode',
                  sessionId: screen.sessionId,
                  on: fastAsked(fast, feed.state.fastMode),
                })
                return
              }

              const aside = asideQuestion(prompt.text)
              if (aside !== null) {
                // Queue is not offered for one (see Composer), but the send key may still bring it here.
                if (aside) askAside(screen.agentId, screen.projectKey, screen.sessionId, aside)
                return
              }

              sendHeld(screen.agentId, screen.projectKey, screen.sessionId, {
                type: 'queuePrompt',
                sessionId: screen.sessionId,
                id: `q-${Date.now().toString(36)}-${queueCounter.current++}`,
                text: prompt.text,
                tokens: prompt.tokens,
                quotes: prompt.quotes,
                images: prompt.images,
              }, prompt.text)

              setQuotes((current) => ({ ...current, [key]: [] }))
            }}
            unsent={shownFor(outbox, screen.agentId, screen.projectKey, screen.sessionId, outboxNow)}
            onRetry={retryHeld}
            onDiscard={(id: string) => setOutbox((list) => dropped(list, id))}
            onUnqueue={(id: string) =>
              command(screen.agentId, screen.projectKey, {
                type: 'unqueuePrompt',
                sessionId: screen.sessionId,
                id,
              })
            }
            onCancelCarryOn={() =>
              command(screen.agentId, screen.projectKey, { type: 'cancelCarryOn', sessionId: screen.sessionId })
            }
            onStop={() =>
              command(screen.agentId, screen.projectKey, { type: 'stop', sessionId: screen.sessionId })
            }
            onStopTask={(taskId) =>
              command(screen.agentId, screen.projectKey, { type: 'stopTask', sessionId: screen.sessionId, taskId })
            }
            earlierPages={feed.state.earlierPages}
            onLoadEarlier={loadEarlier}
            // The original of a fork, on the machine this conversation lives on - opened the way the history
            // opens one (see openPast): the tab already holding it, else a tab of its own.
            onOpenConversation={(conversationId, title) =>
              openPast(screen.agentId, screen.projectKey, { id: conversationId, title, updatedAt: 0, messages: 0 })
            }
            onDecide={() => setScreen({ ...screen, at: 'decide' })}
            onBack={back}
            onTasks={() => setScreen({ ...screen, at: 'tasks' })}
            onTabs={() => setSheet('tabs')}
            onNewChat={() => setScreen({ at: 'new', agentId: screen.agentId, projectKey: screen.projectKey })}
            onPickTab={(session) => enter(session.agentId, session.projectKey, session.sessionId, false)}
            onRun={() => setSheet('run')}
            onMessage={(item) => {
              setActing(item)
              setSheet('message')
            }}
            refill={refills[key]}
            onRefilled={() =>
              setRefills((all) => {
                if (!(key in all)) return all
                const { [key]: _done, ...rest } = all
                return rest
              })
            }
            pins={pins[key] ?? EMPTY_PINS}
            onPin={(id) =>
              setPins((current) => ({ ...current, [key]: togglePin(current[key] ?? EMPTY_PINS, id) }))
            }
            quotes={quotes[key] ?? EMPTY_QUOTES}
            onDropQuote={(index) =>
              setQuotes((current) => ({
                ...current,
                [key]: (current[key] ?? []).filter((_, at) => at !== index),
              }))
            }
            // A piece of an answer, selected - the same list the message sheet's whole-message quote joins.
            onQuote={(text) => setQuotes((current) => ({ ...current, [key]: [...(current[key] ?? []), text] }))}
            onSearch={() => openSearch(screen.agentId, screen.projectKey, screen.sessionId)}
            capsule={capsuleProps}
            focus={feedFocus?.key === threadKey ? feedFocus : undefined}
            onFocused={forgetFeedFocus}
            paint={capsule?.key === threadKey ? capsule.terms : undefined}
          />
        </ClockContext.Provider>
      </div>
    )
  })()

  /**
   * Which conversation the sheets are about.
   *
   * The three of them belong to a thread and are opened from it, but the state that holds them lives
   * here - so a sheet left open while the screen changed would stand over a conversation it says
   * nothing about. Named once rather than narrowed at each of the three.
   */
  const onThread =
    screen.at === 'thread' || screen.at === 'decide' || screen.at === 'tasks' || screen.at === 'agent'
      ? screen
      : undefined

  const sheetSiblings = onThread
    ? (projects.find((one) => one.agentId === onThread.agentId && one.key === onThread.projectKey)?.sessions ??
      [])
    : []

  const sheetKey = onThread ? chatKey(onThread.agentId, onThread.projectKey, onThread.sessionId) : ''

  /** Which project the menu's three machine screens would be about: the one in view, else the first open. */
  const menuProject = onThread
    ? projects.find((one) => one.agentId === onThread.agentId && one.key === onThread.projectKey)
    : (screen.at === 'history' || screen.at === 'new'
        ? projects.find((one) => one.agentId === screen.agentId && one.key === screen.projectKey)
        : undefined) ?? projects.find((one) => !one.closed)

  return (
    <LocaleProvider locale={locale}>
      {body}

      {drawer && (
        <Drawer
          agents={paired}
          waiting={waitingFor(projects).length}
          live={onThread ? feed.state.items.filter((item) => item.kind === 'task' && item.pending).length : 0}
          account={
            menuProject
              ? currentAccountName(accounts[menuProject.agentId] ?? null)
              : ''
          }
          mcpTone={mcpTone(menuProject ? mcp[menuProject.agentId] : undefined)}
          onProjects={() => {
            setDrawer(false)
            home()
          }}
          onTasks={
            onThread
              ? () => {
                  setDrawer(false)
                  setScreen({ ...onThread, at: 'tasks' })
                }
              : undefined
          }
          onMcp={menuProject ? () => openMachineScreen('mcp', menuProject.agentId, menuProject.key) : undefined}
          onPlugins={
            menuProject ? () => openMachineScreen('plugins', menuProject.agentId, menuProject.key) : undefined
          }
          onAccounts={
            menuProject ? () => openMachineScreen('accounts', menuProject.agentId, menuProject.key) : undefined
          }
          onPair={() => {
            setDrawer(false)
            setScreen({ at: 'pairing' })
          }}
          onForget={forget}
          onClose={() => setDrawer(false)}
        />
      )}

      {sheet === 'tabs' && onThread && (
        <TabsSheet
          project={projectNameOf(projects, onThread.agentId, onThread.projectKey)}
          sessions={sheetSiblings}
          sessionId={onThread.sessionId}
          onPick={(session) => {
            setSheet('')
            if (session.sessionId !== onThread.sessionId) {
              enter(session.agentId, session.projectKey, session.sessionId, false)
            }
          }}
          onNew={() => {
            setSheet('')
            setScreen({ at: 'new', agentId: onThread.agentId, projectKey: onThread.projectKey })
          }}
          onFork={() => {
            setSheet('')
            forkWhole(onThread.agentId, onThread.projectKey, onThread.sessionId)
          }}
          onClose={() => setSheet('')}
        />
      )}

      {sheet === 'run' && onThread && (
        <RunSheet
          models={inventories[onThread.agentId]?.models ?? null}
          customModels={customModelsOf(facts, inventories[onThread.agentId]?.customModels, onThread.agentId, onThread.projectKey)}
          model={feed.state.model ?? ''}
          choice={feed.state.switchedFrom || feed.state.stuckPick ? undefined : feed.state.ownModel}
          effort={feed.state.effort ?? ''}
          mode={feed.state.permissionMode ?? ''}
          fast={fastModeShown(feed.state.fastMode, feed.state.fastReport)}
          onApply={(change) => {
            setSheet('')
            if (change.model !== undefined) {
              command(onThread.agentId, onThread.projectKey, {
                type: 'setModel',
                sessionId: onThread.sessionId,
                model: change.model,
              })
            }
            if (change.effort !== undefined) {
              command(onThread.agentId, onThread.projectKey, {
                type: 'setEffort',
                sessionId: onThread.sessionId,
                effort: change.effort,
              })
            }
            if (change.fast !== undefined) {
              command(onThread.agentId, onThread.projectKey, {
                type: 'setFastMode',
                sessionId: onThread.sessionId,
                on: change.fast,
              })
            }
          }}
          onClose={() => setSheet('')}
        />
      )}

      {sheet === 'message' && onThread && acting && (
        <MessageSheet
          item={acting}
          pinned={(pins[sheetKey] ?? EMPTY_PINS).includes(acting.id)}
          pinsFull={(pins[sheetKey] ?? EMPTY_PINS).length >= PIN_LIMIT}
          onQuote={(text) =>
            setQuotes((current) => ({ ...current, [sheetKey]: [...(current[sheetKey] ?? []), text] }))
          }
          onFork={() => {
            setSheet('')
            forkFrom(onThread.agentId, onThread.projectKey, onThread.sessionId, acting, feed.state.items)
          }}
          onRewind={
            acting.kind === 'user' && acting.uuid && !acting.steering
              ? () => {
                  const item = acting
                  setRewinding({ chat: sheetKey, item, choice: 'conversation', working: false })
                  setSheet('rewind')
                  command(onThread.agentId, onThread.projectKey, {
                    type: 'rewindPreview',
                    sessionId: onThread.sessionId,
                    uuid: item.uuid ?? '',
                  })
                }
              : undefined
          }
          onPin={() =>
            setPins((current) => ({
              ...current,
              [sheetKey]: togglePin(current[sheetKey] ?? EMPTY_PINS, acting.id),
            }))
          }
          onClose={() => setSheet('')}
        />
      )}

      {sheet === 'rewind' && onThread && rewinding && rewinding.chat === sheetKey && (
        <RewindSheet
          item={rewinding.item}
          code={rewinding.code}
          choice={rewinding.choice}
          onChoice={(choice) => setRewinding((current) => (current ? { ...current, choice, refusal: undefined } : current))}
          running={feed.state.status === 'running'}
          queued={feed.state.queue.length}
          working={rewinding.working}
          refusal={rewinding.refusal}
          onRewind={() => {
            const current = rewindingRef.current
            if (!current?.item.uuid || current.working) return
            const files = current.choice !== 'conversation' && current.code?.state === 'ready'
            const conversation = current.choice !== 'code'
            command(onThread.agentId, onThread.projectKey, {
              type: 'rewind',
              sessionId: onThread.sessionId,
              uuid: current.item.uuid,
              lastSeen: lastSeenUuid(feed.state.items),
              conversation,
              files,
            })
            setRewinding({ ...current, working: true, refusal: undefined })
          }}
          onFork={() => {
            const current = rewindingRef.current
            if (!current?.item.uuid || current.working) return
            setRewinding(null)
            setSheet('')
            forkFrom(onThread.agentId, onThread.projectKey, onThread.sessionId, current.item, feed.state.items, {
              before: current.item.uuid,
              refill: clipboardMessage(current.item),
              code: forkTakesCode(current.choice, current.code),
            })
          }}
          onClose={() => {
            setRewinding(null)
            setSheet('')
          }}
        />
      )}

      {searchWindow}
      {refusals.answers.length > 0 && (
        <AnswerTabClosed
          key={refusals.key}
          answers={refusals.answers}
          onClose={() => setRefusals((current) => {
            // A swipe closes after the slide. Give later arrivals a fresh sheet without the old transform.
            if (current.key !== refusals.key) return current
            return { key: current.key + 1, answers: current.answers.slice(refusals.answers.length) }
          })}
        />
      )}
    </LocaleProvider>
  )
}

const AnswerTabClosed = ({ answers, onClose }: { answers: string[]; onClose: () => void }) => {
  const { title, message } = useT().mobile.decision.tabClosed
  return (
    <BottomSheet title={title} scrimClassName={m.answerScrim} onClose={onClose}>
      <div role="alert" aria-label={title}>
        <p className={m.noteBad}>{message}</p>
        {answers.map((text, index) => (
          <p className={m.refusedAnswer} key={index}>{text}</p>
        ))}
      </div>
    </BottomSheet>
  )
}

/**
 * A conversation of this project to address a question about the project to.
 *
 * The MCP status is asked of a running conversation rather than of the project (see askMcp), so the
 * request has to name one - and which one does not matter, because the answer is about the project's
 * servers whichever it was. The one already in front of the person would be the tidiest choice and is
 * not available here: this screen is reached from the menu, which does not belong to a conversation.
 */
const anySessionOf = (projects: ProjectEntry[], agentId: string, projectKey: string): string =>
  projects.find((one) => one.agentId === agentId && one.key === projectKey)?.sessions[0]?.sessionId ?? ''

/** What that project is called, for the line under a screen's title. */
const projectNameOf = (projects: ProjectEntry[], agentId: string, projectKey: string): string =>
  projects.find((one) => one.agentId === agentId && one.key === projectKey)?.name ?? ''

/**
 * Which account is paying for the conversation this phone was last in, named the way its row is.
 *
 * The question the accounts screen is opened with, answered at the top of it rather than by reading
 * four rows to find the one marked "in use" - and it is not the same question: the account in force is
 * what the NEXT conversation starts on, while a conversation already open goes on being billed to the
 * one it was born under until somebody switches (see ClaudeSessions.moveTo).
 *
 * Nothing at all when this phone has not been inside a conversation of that machine yet: a line that
 * names an account and no conversation is a line about nothing.
 */
const paying = (
  state: AccountsState | null,
  chatAccounts: Record<string, string>,
  projects: ProjectEntry[],
  agentId: string,
): { account: string; title: string } | null => {
  if (!state) return null

  for (const project of projects) {
    if (project.agentId !== agentId) continue

    for (const session of project.sessions) {
      const id = chatAccounts[chatKey(agentId, project.key, session.sessionId)]
      if (id === undefined) continue

      const account = state.accounts.find((one) => one.id === id)
      if (!account) continue

      return {
        account: account.alias.trim() || account.email.split('@')[0] || account.email,
        title: `${project.name} · ${session.title}`,
      }
    }
  }

  return null
}

/**
 * What to call a fork, out of the message it grew from.
 *
 * The message itself for one's own, the answer's text for the agent's - either way it is the sentence
 * the branch is about, which is what `deriveSessionTitle` is written to shorten (see feed/title.ts).
 */
const forkTitle = (item: FeedItem): string => {
  if (item.kind === 'user') return item.tokens.find((token) => token.kind === 'text')?.value ?? ''
  if (item.kind === 'text') return item.source

  return ''
}

/** Which account this machine is working on, named the way its row is - for the menu's line. */
const currentAccountName = (state: AccountsState | null): string => {
  const account = state?.accounts.find((one) => one.id === state.current)
  if (!account) return ''

  return account.alias.trim() || account.email.split('@')[0] || account.email
}

/**
 * The dot beside the menu's MCP row: the worst state any of that project's servers is in.
 *
 * A dot rather than a count, because the question the row is glanced at with is "is anything wrong
 * there" - and a green one would be one more thing lit up on a menu where everything is fine.
 */
const mcpTone = (servers: McpServerInfo[] | undefined): 'none' | 'warn' | 'bad' => {
  if (!servers) return 'none'
  if (servers.some((server) => server.status === 'failed')) return 'bad'

  return servers.some((server) => server.status === 'needs-auth') ? 'warn' : 'none'
}

/** Stable empties, so a card that reads them is not re-rendered by a new array on every pass. */
const EMPTY_PINS: readonly string[] = []
const EMPTY_QUOTES: string[] = []

/** What a search that has not been asked anything yet has found. */
const EMPTY_COUNTS = { chat: 0, project: 0, conversations: 0 }

/** How long the typing pauses before a query goes out - the panel's figure (see App.tsx). */
const SEARCH_DEBOUNCE_MS = 160

/**
 * How long a conversation asked for may go unanswered before it is asked for again - see the wait for a
 * conversation in App. The IDE answers at once; this is the round trip through the relay with room to
 * spare on a poor signal, and short next to a person looking at "Loading".
 */
const WATCH_PATIENCE_MS = 8_000

/** How many pages above a jump may fetch on its own - the panel's figure (see App.tsx). */
const JUMP_PAGE_LIMIT = 40

/**
 * An identifier for a tab this phone is opening.
 *
 * Made up here rather than asked for, exactly as the panel does it: the screen has to answer the press
 * at once, and a round trip before a conversation appears would be felt. Marked as this device's so
 * that two clients inventing one in the same millisecond cannot collide.
 */
/**
 * The language tag this phone should speak, out of everything the paired IDEs have said.
 *
 * The project in view answers first; when none is - the list of chats, the pairing screen - any project
 * that has already said will do. They are all the same person's machines, and one of their answers is
 * far better than falling back to English on the screen that lists the work.
 */
const localeOf = (facts: Record<string, ProjectFacts>, screen: Screen): ProjectFacts['locale'] => {
  const key = 'agentId' in screen ? projectId(screen.agentId, screen.projectKey) : ''
  return facts[key]?.locale ?? Object.values(facts).find((fact) => fact.locale)?.locale
}

/**
 * How much colour the gauges should keep, out of everything the paired IDEs have said.
 *
 * The same rule as the language above, written out rather than reused because a figure has to be asked
 * for differently: nought is a real answer - it is the calmest one there is - and a search for the first
 * truthy fact would walk straight past the very machine whose gauges were damped all the way.
 */
const vividOf = (facts: Record<string, ProjectFacts>, screen: Screen): number | undefined => {
  const key = 'agentId' in screen ? projectId(screen.agentId, screen.projectKey) : ''
  return facts[key]?.calmVivid ?? Object.values(facts).find((fact) => fact.calmVivid !== undefined)?.calmVivid
}


/** Where the put-away conversations are remembered on this device - see the note on the state. */
const HIDDEN_KEY = 'hiddenChats'

const newSessionId = (): string => `phone-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

/**
 * What a tab is called before the list has said otherwise - the same words the IDE puts on an unnamed
 * one. Only ever seen for the moment between starting a conversation and the list catching up.
 */
const NEW_SESSION_TITLE = 'new session'

/**
 * The pairing details out of the address bar - see the note about the fragment in Pairing.kt.
 *
 * This is the main way in on Android: the camera opens the address and the pairing happens on load.
 * Which relay it is does not come from here - the screen that pairs decides that, so that the origin
 * is worked out in one place rather than two that can disagree.
 */
export const readPairingFragment = (): PairingOffer | null => {
  const fragment = window.location.hash.slice(1)
  if (!fragment) return null

  const [version, agentId, secret, fingerprint] = fragment.split('.')
  if (version !== '1' || !agentId || !secret || !fingerprint) return null

  // Cleared from the address bar before anything else happens: it must not sit in history, and it must
  // not travel anywhere if this page is shared or restored.
  //
  // The FRAGMENT, and only it. The query travels on: in development it carries which relay to talk to
  // (see relayAddress), and this runs before anything asks - so wiping it here left a client paired
  // against a link and then dialling the Vite server it was served from, which answers nothing. The
  // secret is in the fragment; there is nothing in the query worth taking away.
  window.history.replaceState(null, '', window.location.pathname + window.location.search)

  return { agentId, secret: unbase64url(secret), fingerprint }
}
