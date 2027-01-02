import type { FastModeReport } from './fastMode'
import type { SavedPin } from './pins'
import { NO_UNLOADED, type UnloadedPrompt } from './timeline'
import type {
  AgentEvent,
  AgentStatus,
  AgentUsage,
  EditorRef,
  QueuedMessage,
  RevertOutcome,
  TerminalHoldState,
  TerminalRefusal,
} from '../protocol'
import type {
  BackgroundTask,
  CheckpointItem,
  FeedItem,
  FileChange,
  ModPane,
  ModToast,
  PermDecision,
  RetryReason,
  TodoEntry,
  UserItem,
  UserToken,
} from './types'

/**
 * Everything one tab holds, and everything that may happen to it.
 *
 * The shape lives apart from the reducer that changes it (see build.ts): the state is read by half the
 * interface - the feed, the status line, the composer, the sound watcher - while changing it is one
 * file's business. Kept together, the description of what a tab is drowned in the rules of how it moves
 * from one state to the next.
 */

/**
 * The project as one conversation sees it - its name and the folder the agent works in, by which the paths
 * in the cards are shortened. The branch and its pull request are not here: they are the folder's, not the
 * conversation's (see feed/branch.ts).
 */
export interface PanelProject {
  name: string
  workingDirectory: string
}

/**
 * A chain of repeated API requests that is running right now.
 *
 * It lives beside the card in the feed rather than only inside it: by this field the status line under
 * the feed replaces "Claude is thinking" with the truth about what is happening (see streamStatus in
 * App.tsx), and by it the next attempt finds the card already created instead of putting a second one
 * just like it into the feed.
 */
export interface ApiRetry {
  /** This chain's card in the feed. */
  itemId: string
  reason: RetryReason
  attempt: number
  maxRetries: number
  retryAt: number
  /** When the first request failed - the whole chain's duration is counted from it. */
  startedAt: number
}

export interface PanelState {
  items: FeedItem[]
  /**
   * The messages pinned to the top of this conversation, by their number in the feed and in the order
   * they were pinned - see feed/pins.ts.
   *
   * A pin brought back by the IDE (see savedPins) goes by the transcript's name for the message instead:
   * the numbers of the feed it was put up in are gone, and a pin outliving its feed by its number would
   * point at a different message with a straight face. Both answer for the same row (see isPinned).
   *
   * Here rather than in a state of App's own for the sake of two things that come free with it: the pins
   * belong to a tab and travel with it while other tabs print into their own feeds, and they are gone the
   * moment the conversation is (a tab closed, /clear).
   */
  pins: readonly string[]
  /**
   * The pins that came back from the IDE, with the line each shows while its message is above what is
   * loaded (see SavedPin in feed/pins.ts).
   */
  savedPins: readonly SavedPin[]
  /**
   * Whether the pins here are a word worth reporting to the IDE: put up or taken off here, dropped with the
   * conversation (/clear, a rewind), or handed back by the IDE itself.
   *
   * What it guards against is a feed reset - a reload of the page, a tab opened again, a terminal giving
   * the conversation back: the state starts over with no pins at all, and that empty list is not anybody's
   * decision. Reported, it would wipe the very pins the IDE is about to hand back (see the `pins` message).
   */
  pinsKnown: boolean
  /** The text of the answer being printed right now. It lives until the finished message arrives. */
  streamingText: string
  /**
   * The number the printing answer will take in the feed when it arrives as a finished block. It is
   * handed out in advance, on the very first delta, so that the printing card and the finished one are
   * one and the same node to React: otherwise it would throw one card away and create a second, and with
   * it the reveal animation would break off - right on the answer's last words.
   */
  streamingId?: string
  /** The same, but for a thought - until the finished thinking block arrives. */
  streamingThinking: string
  status: AgentStatus
  sessionId?: string
  model?: string
  /**
   * The model this tab is meant to run on: chosen in it, inherited by a fork, or the one a conversation
   * from the history came up on (see the `model` message). What the choice is measured against, where
   * `model` above is what the stream last named - the two part ways when the agent swaps models on its
   * own. Absent, the tab follows the setting, as a fresh tab does.
   */
  ownModel?: string
  /**
   * What the catalogue expands [ownModel] into ("opus" -> "claude-opus-5-5"), when it knows. A pick is
   * judged by it rather than by its own name, which may carry no generation (see carriesPick).
   */
  ownModelResolved?: string
  permissionMode?: string
  /**
   * A mode chosen but not yet confirmed. The button and the menu show it until the agent answers:
   * otherwise the choice looks lost, and after a refusal, accepted.
   */
  pendingMode?: string
  /**
   * A model chosen but not yet confirmed - for the same reason as the mode: the agent's answer does not
   * arrive instantly, and it can genuinely refuse.
   */
  pendingModel?: string
  /**
   * The effort THIS conversation works at.
   *
   * It lives in the tab for the same reason the mode and the model do: the neighbouring tab has a
   * conversation of its own, and a choice made here must not move it. The saved setting stays what it
   * always was - what the NEXT tab starts on - and it is the fallback here only while this conversation
   * has not started yet.
   *
   * Nothing but the shell can tell us this: the CLI announces the effort nowhere and answers no question
   * about it, so the value arrives as a message and is remembered here.
   */
  effort?: string
  /** A chosen effort until the shell confirms it - as with the model and the mode. */
  pendingEffort?: string

  /**
   * Whether this conversation asks for fast mode - the IDE's word (the `fastMode` message), drawn at once on a
   * pick of one's own. Whether it is ON is [fastReport]'s: see feed/fastMode.ts for why it takes both.
   */
  fastMode?: boolean
  /** What the CLI last said about fast mode, at a turn's start or end - live turns only. */
  fastReport?: FastModeReport
  /**
   * The reason the feed has already been told fast mode is unavailable for, since it was last asked for - so
   * that every turn after it does not say the same thing again (see noteFastReport).
   */
  fastNoted?: string

  /**
   * The model the agent moved this conversation OFF by itself, when it did - and nothing while nobody
   * has moved it.
   *
   * This is what the accent on the MODEL button is drawn by (see Selectors). It used to be worked out by
   * comparing the running model against the chosen one, and that comparison answers a different
   * question: the choice is one setting for every tab and project (see ClaudePreferences), while a model
   * applies to the tab it was chosen in. Two tabs on two models - an ordinary thing - and the one whose
   * model was not chosen last wore the accent, as though the agent had wandered off on its own.
   *
   * Cleared as soon as the person chooses a model for this tab themselves: whatever the agent did before
   * that has been answered.
   */
  switchedFrom?: string
  /**
   * The model the stream itself has named last - the full identifier out of an answer's signature
   * ("claude-fable-5"), never a choice ("fable", "default").
   *
   * It is kept apart from [model] precisely because [model] holds both kinds: a choice until the agent
   * has answered, an identifier afterwards. Comparing those two against each other would call every
   * ordinary first answer a switch ("opus" is not "claude-opus-5"), while comparing one signature with
   * the previous signature answers exactly the question asked: has the conversation moved to another
   * model without anyone choosing it (see ModelSwitchItem).
   *
   * A choice of the person's own does NOT reset it, and used to: see [ownSwap] for what that cost.
   */
  streamModel?: string
  /**
   * The person has chosen another model for this tab and the stream has not caught up yet.
   *
   * A model chosen in the middle of a turn is applied by the CLI at once, but the request already in
   * flight is not recalled: one, two, three more answers arrive signed by the model being left. So the
   * choice used to clear [streamModel] - "the count starts anew" - and the count started with that very
   * echo: the old model was written down as the last one named, and the first genuine answer on the new
   * one was then read as a swap behind the person's back. Recorded live: a model picked while a turn ran
   * put "Fable 5.1 -> Opus 5, switched by Claude Code, not by you" into the feed of the person who had
   * just picked Opus by hand.
   *
   * So what is remembered is the request rather than a clean slate: while it stands, the first signature
   * that names something other than the model being left is the answer to it, and it is that signature
   * that clears the flag. Everything after is judged as before, so a real swap right after a choice is
   * still announced.
   */
  ownSwap?: boolean
  /**
   * Since that pick, a request that could carry it has actually begun - so the next signature is a
   * verdict on it rather than an echo of the one in flight.
   *
   * Without this there is nothing to judge a pick by: while the old request keeps answering, a signature
   * naming the model being left proves nothing at all. Two things raise it, and both mean "whatever comes
   * next is a new request": a tool call that has come back (the agent goes to the model again with its
   * result) and a turn of one's own beginning. Measured against a live CLI 2.1.263: a model set in the
   * middle of a turn is taken at once, the request in flight answers on the old one, and the very next
   * step - straight after the tool result - is signed by the new model, about 2.6s later.
   */
  ownSwapDue?: boolean
  /**
   * The model that was picked and never arrived, while the conversation keeps answering on another one.
   *
   * The other half of [ownSwap]: silence about a pick of one's own is right only while the pick is on its
   * way. A pick that never took is exactly the case the silence used to swallow - the panel showed one
   * model, Claude Code worked on another, and nothing on the screen said so (recorded live: Fable picked
   * mid-turn, every answer that hour signed by Opus). It lights the accent on the MODEL button and puts a
   * row in the feed, and it is cleared by the next pick or by the picked model finally arriving.
   */
  stuckPick?: string
  project?: PanelProject
  usage: Required<AgentUsage>
  /**
   * The taken context window - as a figure from the CLI itself (see protocol, the context message).
   * Arithmetic of our own over usage stays as the fallback: it knows neither the window's real size
   * (with "1M" models it is five times the usual) nor what sits in the context besides the conversation
   * - the system prompt, the tool descriptions, the project's memory.
   */
  context?: { used: number; max: number }
  /**
   * How much of the window is taken right now, by the agent's latest answer.
   *
   * The CLI's figure arrives only at a turn's end: while the first - and longest - request runs there
   * would simply be nothing to show, and the bar would stand at zero exactly where the context is being
   * watched. Every answer from the agent, meanwhile, carries a usage of its own, and its input part is
   * literally what went to the model, that is, the window taken at that step. We count by it until the
   * exact figure arrives, and clear it when it does: that one knows about the system prompt and the tool
   * descriptions, which a turn's usage does not show.
   */
  liveContextUsed?: number
  /**
   * The window each model of this conversation has, by the CLI's model id, as the CLI says it at the end of
   * every turn (`modelUsage` of the result).
   *
   * The size the meter divides by when no exact figure is at hand (see contextOf): the estimate during a
   * turn, and the phone handed a journal's end with no figure in it. A size guessed from the model's name
   * was wrong there in the worst direction - Opus 5.5 has a million where the name read two hundred
   * thousand, so a conversation at 29% stood at a red 100%.
   */
  contextWindows?: Record<string, number>
  cost: number
  /** The slash command list arrives from the agent itself when a session starts. */
  slashCommands: string[]
  /** The start time of every unfinished call - its duration is counted from it. */
  startedAt: Record<string, number>
  /**
   * When the current turn began - undefined when none is running. The live counter beside "Claude is
   * thinking" grows out of it (see streamStatus in App.tsx): "Worked Ns" under the answer itself arrives
   * only with its end, and until then how long it has been going was invisible.
   */
  turnStartedAt?: number
  /**
   * When the work asked for by the person began - and it outlives a single turn.
   *
   * One request is not one turn. An agent that started background subagents falls silent at that: its
   * turn ends, and each time one of them reports back the CLI starts a turn of its own accord (see
   * isTurnAnnouncement in AgentStream.kt). A review of a branch measured on a live run went that way
   * fourteen times over: one message from the person, thirty-eight minutes of work, and the caption
   * under the answer said "Worked 3m 38s" - the last of those turns, truthfully, and nothing at all
   * about the work.
   *
   * So the count belongs to the request rather than to the turn: it starts with the person's message
   * and is cleared when everything has genuinely stopped - no turn running and not one background agent
   * left (see workGoesOn in build.ts, the same reading the finished sound and the status line go by).
   * A turn that comes up on its own with no work under way starts a stint of its own.
   */
  stintStartedAt?: number
  /**
   * How much of the current stint has gone into waiting for a person's decision - a permission,
   * ExitPlanMode, AskUserQuestion. It is subtracted from elapsed in streamStatus (App.tsx): while such a
   * card hangs there, the turn is not thinking but standing, and after the decision those seconds must
   * not retroactively become "Claude is thinking". It accumulates through attentionStarted/
   * attentionEnded - App.tsx sends those, having noticed by awaitsYou that the main stream's cards
   * changed state.
   *
   * It lives as long as the stint does, not as long as one turn: the caption at the end counts by it
   * too, and cleared at every turn's end it would charge the agent with the minutes spent waiting for
   * the person somewhere in the middle of the work.
   */
  pausedMs: number
  /** When the current wait for a person's decision began - undefined when we are not waiting. */
  waitStartedAt?: number
  /**
   * What was written while the agent was busy and will be said the moment it comes free, in order.
   *
   * Part of the conversation rather than of the window that typed it: the IDE holds the queue and fires
   * it, and every client is told the list as it stands (see SessionQueue.kt). Here rather than beside
   * the draft for the same reason the feed is here - two screens show it, and a second copy of it would
   * disagree with the first the moment either of them changed anything.
   */
  queue: QueuedMessage[]
  /**
   * The queue waits for the person's next message rather than for the turn: it came back with a tab closed
   * while it worked and opened again, and the turn it was queued behind died with the close (see
   * SessionQueue.hold on the plugin's side).
   */
  queueHeld: boolean
  /**
   * A terminal holds this conversation (see TerminalDesk.kt): one the panel opened for it, or somebody else's
   * process over the same transcript. While it does, nothing raises a process here - what is written waits in the
   * queue - and the card over the field says why and how to come back. A state of the tab, told live by the IDE,
   * like the queue.
   */
  terminal?: TerminalHoldState
  /** Why the last Continue in terminal did not go - shown on the same card until it is closed or the next try. */
  terminalRefused?: TerminalRefusal
  /**
   * The files the turn going on now has changed so far - laid into the feed as one row when it ends (see
   * closeChanges in feed/changes.ts), and empty again after that.
   *
   * Gathered as the results come rather than read back out of the feed at the end, because a subagent's
   * edits never become cards of this feed: its calls are lines in its own log, and the result's diff is
   * the one moment its changes can be counted.
   */
  turnChanges: FileChange[]
  /**
   * A subagent's card by the tool_use_id of the Task/Agent call that spawned it - out of the task_started
   * system event. The subagent's own messages carry only a tool_use_id in parent_tool_use_id, while the
   * card may live under a task_id: without this map there is nothing to tie them together with.
   */
  taskByToolUseId: Record<string, string>
  /**
   * A subagent's card by task_id - the other side of the same link. One and the same subagent arrives by
   * two routes: as a tool_use block in the agent's answer (with the call's own identifier) and as task_*
   * system events (with a task_id of their own). The card is created by whichever came first, and the
   * second finds the existing one through this map - otherwise one subagent would have two of them and
   * take up two chips in the header at once.
   */
  taskCards: Record<string, string>
  /**
   * Commands launched in the background and running right now. From then on they live as a chip in the
   * header: while a dev server is up, that is the only place this is visible.
   */
  background: BackgroundTask[]
  seq: number
  /**
   * When Stop was pressed - until that moment the status changes only by an event that genuinely
   * arrived rather than optimistically: lying "free" is cheaper than later explaining why the agent
   * still does not answer.
   */
  stopRequestedAt?: number
  /**
   * The IDE is stopping this turn so the conversation can move to another Claude account.
   *
   * Kept apart from [stopRequestedAt] rather than folded into it, and the reason is on screen: that one
   * also arms the red "kill the process" button once the stop has gone unanswered for eight seconds -
   * which is the very deadline the move itself waits out. Folded together, a person who pressed nothing
   * would be offered a frightening button for a stop they did not ask for, and in the case that matters
   * most - a switch made in another IDE window entirely - they would have no idea what it was about.
   *
   * What it does share is everything else: the turn is captioned as stopped rather than finished, the
   * sound and the phone's push are held back, and the tool calls it was in the middle of are closed
   * instead of being left running against a process that is gone.
   */
  stoppedForAccount?: boolean
  /**
   * When the IDE carries this conversation on by itself - a limit refused its turn and the work resumes once
   * the window resets (see the carryOnWait message). Drawn as a row at the end of the feed with a way to say
   * no (see CarryOnRow); absent when nothing is planned. `guess`: the limit did not say when it resets.
   */
  carryOn?: { at: number; guess: boolean }
  /**
   * What the CLI guesses the person will type next (see PromptSuggestionEvent) - the gray text of the empty
   * input field, put into it by Tab. Taken only while no turn runs: one that arrives after a queued message
   * has already started the next turn answers the turn before. Gone with anything that moves the
   * conversation on - a message, a turn starting by itself, /clear, a rewind, the process dying or replaced
   * - and with the person's first keystroke in the field after the turn (suggestionDismissed). Kept per tab
   * like the rest of the state, so a turn that ended in the background has its guess waiting when the tab is
   * opened. The rules live in feed/suggestion.ts.
   */
  suggestion?: string
  /**
   * The field was touched since the last turn ended, so that turn's guess is not wanted any more - also when it
   * had not arrived yet (see editDeclines in feed/suggestion.ts). Cleared where the next turn starts.
   */
  suggestionDeclined?: boolean
  /** The conversation's process has died on its own since the last turn - the tab has something to point at. */
  crashed: boolean
  /** A context compaction is running right now - the status line should name that rather than "working". */
  compacting: boolean
  /**
   * A request to the model failed, and the CLI is waiting the refusal out before repeating it. While
   * this field is set, nothing at all happens in the conversation (see RetryItem), and saying "Claude is
   * thinking" is untrue.
   */
  retry?: ApiRetry
  /**
   * Local commands such as /clear do not call the model, but the CLI still closes the turn with an
   * internal "(no content)" message and a result - in a terminal they are invisible, while here the
   * copy capsule and the turn duration line would be empty noise. Set on that placeholder, cleared on
   * the next result.
   */
  suppressNextMeta: boolean
  /**
   * The conversation's process has just come up and has not got down to business yet.
   *
   * Set on system/init and cleared by the first turn result. Needed to tell the internal "zero" turn the
   * CLI closes its own start-up with from a real turn that genuinely ended with nothing - see case
   * 'result'.
   */
  starting: boolean
  /**
   * The new tracker's task list (TaskCreate/TaskUpdate), by its number - the same one TaskUpdate calls it
   * by. Unlike the former TodoWrite there is no single call carrying the whole list: the list has to be
   * assembled out of separate create and update calls (see applyToolUse/applyTaskCreated).
   *
   * The tool itself does not separate one conversation's different requests - from its point of view
   * this is one list for the whole session, and so it is kept here: the dictionary is never emptied by a
   * message from the person (see tasksCarried below for why), only by /clear, where the conversation
   * itself starts over.
   */
  tasks: Record<string, TodoEntry>
  /**
   * The list on screen was left by the previous request - a new message from the person has come in and
   * the agent has not touched a task since.
   *
   * The list over the input field has to answer "how is what I have just asked for going" rather than
   * grow forever with the items of the request before last, so a boundary is needed; the person's
   * message is the real one (the tasks' own state is a deceptive signal - a list may briefly be entirely
   * closed in the middle of one piece of work, if the agent runs its tasks one at a time). What the
   * boundary must NOT do is throw the dictionary away, and that is what it used to do: an answer inside
   * the same piece of work ("yes, go on") is a new message too, and after it every TaskUpdate by the old
   * numbers found nothing and silently did nothing - the list vanished for good, in the middle of nine
   * tasks with three still open, and came back only if the agent ever started planning afresh. So the
   * boundary is a mark rather than a loss: the old tasks are dropped by the first batch of TaskCreate
   * that follows the message (the agent is planning anew), and stay whole the moment the agent edits one
   * of them instead (it is carrying on with the same list).
   */
  tasksCarried: boolean
  /**
   * A task's subject by the id of its TaskCreate call - until the number assigned to it becomes known.
   * The tool does not hand the numbers over in any structured form at all, only in the words of its
   * answer's text ("Task #3 created…"), and learning it is impossible before that answer arrives.
   */
  pendingTasks: Record<string, { subject: string; activeForm?: string }>
  /**
   * The identifier of the oldest message on screen, and what a page of older ones is asked for by.
   *
   * A tab is opened with the end of a conversation rather than the whole of it (see
   * ClaudeHistory.opening), so this is the seam between what is drawn and what is still on disk. It is a
   * uuid out of Claude Code's own transcript rather than a position, because the live journal and that
   * file share no numbering: the journal interleaves status and permission events that never touch disk
   * at all, and a count would drift on the very first status change.
   *
   * Set once from the first event the transcript keeps and moved further back only by a page that
   * arrives - everything coming in live afterwards is by definition newer.
   */
  oldestEventUuid?: string
  /**
   * Whether the conversation's own beginning is on screen - there is nothing further back to ask for.
   *
   * Kept apart from [oldestEventUuid] rather than read off it. The guard against applying a page twice
   * compares the answer with the boundary standing on screen, and that boundary moves with every page
   * applied - except the last one, where there is no new boundary to move to. It then stopped
   * discriminating: whoever asked twice over a lost frame saw the conversation's first messages appear
   * twice. Nor can the boundary be cleared instead: an empty one means "nothing has arrived yet", and the
   * next live message would take it for itself, offering to load what is already on screen.
   */
  reachedStart: boolean
  /**
   * How many of the person's messages stand above the mark over the feed, still on disk - what the ones on
   * screen are numbered on from (see promptsBefore in build.ts).
   *
   * Said once by the end of the replay and counted down by every page that arrives. Means something only under
   * the mark: a feed without one holds the conversation from its first message. Undefined when nobody counted -
   * a long fork, a journal that let its head go - and then nothing is numbered until the beginning is loaded.
   */
  promptsAbove?: number
  /**
   * Those messages themselves, as far as the IDE named them, oldest first - see UnloadedPrompt. Shortened by every
   * page that arrives, and like the count it means something only under the mark (see unloadedBefore in build.ts).
   */
  unloadedPrompts: readonly UnloadedPrompt[]
  /**
   * How many answers about earlier pages have arrived. A screen unlocks its own "load more" by this
   * rather than by the feed growing: a page that came back empty - the beginning reached, a boundary that
   * answered nothing - is an answer too, and leaving the control dead after it looks exactly like the
   * request being ignored.
   */
  earlierPages: number
  /**
   * How many rows the last page of earlier messages actually put on screen - see drawnInFeed.
   *
   * Rows rather than entries, and that is the whole point. A page is a slab of the transcript, and half
   * of what is in it draws nothing: a call's result only closes a card that already stands, a burst of
   * calls is one folded row however many it holds, a subagent's launch lives in a tab of its own. So a
   * page could arrive in full and move the screen by a single line or by nothing at all - the press
   * looked ignored. A screen that sees too few rows here asks for the next page itself (see
   * useEarlierPages).
   *
   * Zero also for an answer that was dropped as stale or as a repeat: nothing was added, and pretending
   * otherwise would stop the asking exactly where it should go on.
   */
  lastPageRows: number
  /**
   * What this conversation's mods have on the screen - none of it exists without a mod, and none of it is
   * set until one speaks (see feed/mods.ts). A status line per mod, by its name; the panes they hold open,
   * which the panel can only name; and the last toast, while it lasts.
   */
  modStatus?: Record<string, string>
  modPanes?: ModPane[]
  modToast?: ModToast
}

export type PanelAction =
  /**
   * steering marks a message written into a turn already running: the agent will pick it up between
   * steps rather than start a new turn with it. Such a message is only added to the feed and interrupts
   * nothing in it.
   */
  | {
      kind: 'prompt'
      tokens: UserToken[]
      quotes: string[]
      steering?: boolean
      editor?: EditorRef
      uuid?: string
      /** The panel said it, not the person - see UserItem.auto. */
      auto?: UserItem['auto']
    }
  /**
   * The conversation was cut back to before the message `uuid` - see the rewound message in protocol.ts and
   * applyRewound in feed/build.ts. `all`: the feed does not hold the message and everything it holds came
   * after it, which the client works out from the journal numbers (see lastHeld in mobile/feed.ts).
   */
  | { kind: 'rewound'; uuid: string; all?: boolean }
  /** The IDE's answer to putting back a turn's files - see changesReverted in protocol.ts. */
  | { kind: 'changesReverted'; id: string; files: { path: string; outcome: RevertOutcome }[]; restore?: boolean }
  /**
   * replay marks an event of a past conversation's replay rather than a live turn: it lands in the feed
   * the same way but tells nothing about the conversation right now (see 'assistant').
   */
  | { kind: 'agent'; event: AgentEvent; replay?: boolean }
  /**
   * The replay is over - from here on this tab holds a live conversation only. Everything the replay
   * left unfinished is closed here: there is nobody left to wait for its result from (see
   * applyReplayFinished).
   */
  | {
      kind: 'replayFinished'
      /**
       * The boundary of what was replayed, when the conversation goes on above it - see
       * PanelState.oldestEventUuid.
       *
       * Three answers rather than two, hence the null: a uuid is the seam, null says the conversation's
       * beginning is on screen, and undefined says nothing about the boundary at all and leaves it as it
       * stands (see withEarlier in build.ts). Undefined is what a phone sends: the replay was never
       * forwarded there, so its boundary is not the phone's to take - it is handed the end of the result
       * instead (see RemoteFeed.isReplayLine).
       */
      cursor?: string | null
      /** How many messages of the person stand above the replay - see replayFinished in protocol.ts. */
      promptsAbove?: number
      /** Those messages themselves - see replayFinished in protocol.ts. */
      unloadedPrompts?: [uuid: string, text: string, number?: number][]
    }
  /**
   * A page of messages older than what is on screen, read off the transcript on disk (see
   * ClaudeHistory.page). It is put ABOVE everything the feed holds, which is the one place in the reducer
   * where that happens: everywhere else a conversation only grows downwards.
   */
  | { kind: 'historyPage'; entries: AgentEvent[]; cursor?: string; before?: string }
  /**
   * The answer being printed right now, as far as it had got when this client joined.
   *
   * The deltas it is made of never reach a client that was not there for them: they are not kept in the
   * shell's journal, because the finished block repeats the same words a moment later (see
   * SessionStream on the plugin's side). Without this the conversation would look frozen for the whole
   * length of a long answer.
   */
  | { kind: 'streamPrimed'; text: string; thinking: string }
  | { kind: 'status'; status: AgentStatus }
  | { kind: 'error'; message: string }
  /**
   * The repository's settings overrule the account this conversation came up on - see OutrankedItem.
   * `names` are variable names, never values.
   */
  | { kind: 'outranked'; names: string[] }
  | { kind: 'init'; project: PanelProject }
  /**
   * A past conversation has just been handed to this tab - it holds that conversation from this moment,
   * before its process has come up and said so itself.
   *
   * The identifier survives resuming: the CLI carries on the same conversation under the same name (a
   * fork is the one that gets a new one). Written down here rather than waited for, because the answer
   * to "is this conversation already open somewhere" is asked the second after the press - and until the
   * process announced itself the honest answer was "no", which is how the same conversation ended up in
   * two tabs at once.
   */
  | { kind: 'resumed'; conversationId: string }
  /** This conversation's taken context window - a figure from the CLI itself. */
  | { kind: 'context'; used: number; max: number }
  /** A bash-mode command: first the card with it, then its output. */
  | { kind: 'bashStarted'; id: string; command: string }
  | { kind: 'bashFinished'; id: string; output: string; exitCode: number }
  | {
      kind: 'permission'
      id: string
      target: string
      command: string
      mode: string
      reason?: string
      rememberable?: boolean
      taskId?: string
    }
  | { kind: 'permissionResolved'; id: string; decision: PermDecision }
  | { kind: 'modeRequested'; mode: string }
  | { kind: 'modeApplied'; mode: string; applied: boolean; error?: string }
  | { kind: 'modelRequested'; model: string }
  /**
   * The model now in force: on the agent's refusal the previous one rather than the chosen one.
   *
   * [born] says the shell is NAMING the tab's model rather than reporting a choice - at a conversation's
   * birth, to a client that has just joined, after a reset, on a fork (see the `model` message in
   * protocol.ts). Both kinds draw the chip, and only a choice is judged afterwards: read as a pick, an
   * announcement of the model a tab has been working on all along accused it of not arriving (see
   * [ownSwap]), and a re-attach was enough to put that in the feed of a conversation nobody had touched.
   *
   * [resolved] is what the tab's catalogue expands the model into, when the client has one: the reducer
   * has no catalogue of its own, and without it a pick of "opus" cannot be told from a stay on Opus 4.8.
   */
  | { kind: 'modelApplied'; model: string; error?: string; born?: boolean; resolved?: string }
  | { kind: 'effortRequested'; effort: string }
  /**
   * The effort this conversation works at, as the shell says it does. There is no "applied" beside it
   * and no refusal to report: the CLI takes an effort change without an answer either way, so what the
   * shell sends is simply what is (see ClaudeSessionHub.changeEffort).
   */
  | { kind: 'effortApplied'; effort: string }
  /** Whether this conversation asks for fast mode - the shell's word, or a pick of one's own drawn at once. */
  | { kind: 'fastModeApplied'; on: boolean }
  /** `/status` answered: a row with the conversation's id, and the line for a terminal when the IDE built one. */
  | { kind: 'sessionInfo'; conversationId?: string; command?: string; account?: string; onDefault?: boolean }
  /** The queue as the IDE now holds it - the whole list, from whichever window last changed it. */
  | { kind: 'queue'; items: QueuedMessage[]; held?: boolean }
  /** Whether a terminal holds the conversation now - the IDE's word (see the `terminal` message). */
  | { kind: 'terminal'; state?: TerminalHoldState }
  /** Continue in terminal did not go, and why; `undefined` takes the note away (closed, or a new try). */
  | { kind: 'terminalRefused'; reason?: TerminalRefusal }
  /** A mark from the panel in the feed: that this conversation was branched off another, for instance. */
  | { kind: 'checkpoint'; chip: string; target: string; targetKey?: CheckpointItem['targetKey'] }
  /** Once a second it pulls up the duration of the calls that have not finished. */
  | { kind: 'tick' }
  /** Stop was pressed - the status is genuinely awaited rather than assumed. */
  | { kind: 'stopRequested' }
  /** The IDE is stopping this turn to move the conversation to another account - see stoppedForAccount. */
  | { kind: 'stoppedForAccount' }
  /** When the IDE carries this conversation on by itself, or that it no longer will - see PanelState.carryOn. */
  | { kind: 'carryOnWait'; at?: number; guess?: boolean }
  /**
   * The tab's process is being replaced while the tab itself was saying nothing - see processReplaced in
   * protocol.ts. Everything the process was holding apart from a turn (a workflow's fleet, a background
   * subagent, a background command) dies with it, and nothing else would ever say so.
   */
  | { kind: 'processReplaced' }
  /**
   * The process died on its own. Everything that was "running" would hang like that forever unless it is
   * closed outright and the user told what happened.
   */
  | { kind: 'processExited'; exitCode: number }
  /** An error was removed from the feed by hand - it has been read, and keeping it serves nothing. */
  | { kind: 'dismissError'; id: string }
  /** A message pinned to the top of the conversation, or unpinned - see togglePin in feed/pins.ts. */
  | { kind: 'pin'; id: string }
  /** The pins the IDE kept for this tab, handed back after a restart or a reset of its feed - see SavedPin. */
  | { kind: 'pinsRestored'; pins: SavedPin[] }
  /**
   * The turn has stopped on a person's decision (a permission/ask/plan of the main stream) - from this
   * moment on the time goes into pausedMs rather than into the "Claude is thinking" counter.
   */
  | { kind: 'attentionStarted' }
  /** The decision has been taken - the waiting time goes into the current turn's pausedMs. */
  | { kind: 'attentionEnded' }
  /** The person edited the field after the turn, Tab putting the guess in included - see PanelState.suggestionDeclined. */
  | { kind: 'suggestionDismissed' }

export const initialPanelState: PanelState = {
  items: [],
  pins: [],
  savedPins: [],
  pinsKnown: false,
  streamingText: '',
  streamingThinking: '',
  status: 'idle',
  usage: {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  },
  cost: 0,
  startedAt: {},
  taskByToolUseId: {},
  taskCards: {},
  background: [],
  slashCommands: [],
  seq: 1,
  crashed: false,
  compacting: false,
  suppressNextMeta: false,
  starting: false,
  tasks: {},
  tasksCarried: false,
  pendingTasks: {},
  pausedMs: 0,
  queue: [],
  queueHeld: false,
  turnChanges: [],
  reachedStart: false,
  unloadedPrompts: NO_UNLOADED,
  earlierPages: 0,
  lastPageRows: 0,
}

/** A new item in the feed, with the next number of its own. */
export const push = (state: PanelState, make: (id: string) => FeedItem): PanelState => ({
  ...state,
  seq: state.seq + 1,
  items: [...state.items, make(`i-${state.seq}`)],
})
