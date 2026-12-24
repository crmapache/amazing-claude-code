import { expandModel, normalizeMode } from '../catalog'
import { reducePanel, replayBoundary } from '../feed/build'
import { initialPanelState, type PanelAction, type PanelState } from '../feed/panelState'
import type { ModelInfo, ShellMessage } from '../protocol'
import type { UserToken } from '../feed/types'

/**
 * Turning the shell's messages into a conversation, on the phone.
 *
 * The same reducer the panel uses, fed the same messages. That is the whole point of the journal being
 * a list of ready messages rather than a format of its own: a second client does not need a second
 * understanding of what a conversation is, and two understandings would disagree the first week.
 *
 * What is not here is everything the panel does around the feed - the composer's draft, the sound
 * watch, the tabs. Those belong to a screen rather than to a conversation.
 */

export interface MobileFeed {
  state: PanelState
  /**
   * The last journal number applied, which is what a reconnect asks to continue from.
   *
   * Applied rather than received. A restore is held until it is complete (see restoring), and a line that
   * broke in the middle of one used to leave this at the last entry that had ARRIVED: the phone came back
   * asking to continue from there, the IDE began a restore from that number, and the half that had been
   * held was thrown away with the old restore - the conversation came up missing its first part, for good.
   */
  seq: number
  /** True between restoreStarted and restoreFinished: the entries are collected, then applied at once. */
  restoring: boolean
  /**
   * When the last piece of that restore arrived, on the IDE's clock - what stops it lasting for ever.
   *
   * A restore shows nothing until its closing half arrives, and that half is one frame like any other:
   * a queue that gave up on this device, a frame over the relay's ceiling, a send the socket refused
   * mid-batch. Lost, it used to leave the conversation blank on this phone with no sign anywhere of
   * why, until somebody thought to leave the screen and come back. So the restore ends by itself when
   * nothing more comes - which costs nothing when it was merely slow, because the pieces are held and
   * applied together either way.
   */
  restoringSince: number
  /**
   * Whether the IDE has said anything about this conversation yet.
   *
   * An empty feed means two different things - "this conversation is empty" and "nothing has arrived
   * yet" - and a screen that shows them alike sends someone looking for a bug that is not there. It
   * did exactly that: a conversation whose journal never made it across came up looking like a fresh
   * one, with an invitation to say something.
   */
  loaded: boolean
  /**
   * Whether the restore under way was cut short - it holds the end of the conversation with a gap above
   * it. What decides whose word about that gap counts: a replay's own (see replayFinished) only when the
   * phone was handed all of it.
   */
  restoreCut: boolean
  /** A restore's entries, held until it is complete - each with its number, applied together with it. */
  pending: Array<{ action: PanelAction; at?: number; seq?: number }>
  /**
   * The last number already on screen when a restore began over what was kept - nothing when it began
   * from scratch.
   *
   * The IDE hands a restore everything after the number the phone asked with, and that number is taken
   * before the request leaves. Whatever arrived live in between is on screen already and comes again in
   * the restore - and was drawn twice. The window used to be a person writing in the first second after a
   * reconnect; it is every reconnect now that a message sent into a dead line goes out again by itself at
   * that very moment (see outbox.ts), its echo arriving live just ahead of the restore that repeats it.
   */
  keptUpTo: number
  /**
   * The journal number of the latest entry this feed holds, a restore's held entries included - undefined
   * while it holds none of them.
   *
   * What a rewind needs when the message it cut at is not on this phone (see the rewound message in
   * protocol.ts): a phone handed the end of a conversation, rewound at the desk to a message older than that
   * end, was handed part of the dropped stretch and drops it all; a phone that read the journal after the cut
   * holds only what was kept, and drops nothing. Not [seq]: that one is what a reconnect asks to continue
   * from, and outlives a feed replaced.
   */
  lastHeld?: number
}

/**
 * How long a restore may go without a word before it is treated as over - see MobileFeed.restoringSince.
 *
 * Generous, because the pieces of one arrive back to back and being early would mean drawing half a
 * conversation; short next to the alternative, which is a screen that never draws it at all.
 */
export const RESTORE_PATIENCE_MS = 20_000

/**
 * A restore that has gone quiet for longer than [RESTORE_PATIENCE_MS] - see MobileFeed.restoringSince.
 *
 * Asked by the screen on a timer of its own as well as by every message that arrives. Asked by the
 * messages alone, it waited for one: a restore whose closing half was lost in a conversation where
 * nothing else was happening stood on "Loading the conversation…" for as long as the screen was open.
 */
export const restoreOverdue = (feed: MobileFeed, now: number): boolean =>
  feed.restoring && now - feed.restoringSince > RESTORE_PATIENCE_MS

/**
 * End a restore with what it has - everything held is applied, and its numbers with it.
 *
 * Returns the same feed when there is no restore to end, so a timer that fires late renders nothing.
 */
export const settleRestore = (feed: MobileFeed, now: number): MobileFeed => {
  if (!feed.restoring) return feed

  const state = feed.pending.reduce((panel, entry) => reducePanel(panel, entry.action, entry.at ?? now), feed.state)
  const seq = feed.pending.reduce((last, entry) => entry.seq ?? last, feed.seq)

  return { ...feed, state, seq, loaded: true, restoring: false, restoringSince: 0, pending: [], keptUpTo: 0 }
}

export const emptyFeed = (): MobileFeed => ({
  state: initialPanelState,
  seq: 0,
  restoring: false,
  restoringSince: 0,
  loaded: false,
  restoreCut: false,
  pending: [],
  keptUpTo: 0,
})

/**
 * Whether anything in this feed is measured against the clock and so has to be moved once a second.
 *
 * The same question the panel asks before its own tick (see the interval in App.tsx): a turn under way,
 * calls still running, a chain of retries counting down to the next attempt. Asked at all because the
 * answer is usually "no" - a phone spends most of its time looking at a conversation that has finished,
 * and a timer waking a React tree every second over a still picture is a battery bill for nothing.
 */
export const feedTicks = (feed: MobileFeed): boolean =>
  !feed.restoring &&
  (feed.state.turnStartedAt !== undefined ||
    feed.state.retry !== undefined ||
    Object.keys(feed.state.startedAt).length > 0)

/**
 * Move every running counter to `now`.
 *
 * Without this the phone had no tick at all: the durations of the calls and the counter beside "Claude
 * is thinking" only ever moved when the next message happened to arrive, so a long call sat at the
 * figure it had when it started and a quiet turn looked frozen. `now` is the IDE's time rather than the
 * device's - everything being counted from was stamped by that machine (see clock.ts).
 *
 * Returns the same feed when nothing moved, so a screen renders only on the seconds that changed
 * something.
 */
export const tickFeed = (feed: MobileFeed, now: number): MobileFeed => {
  const state = reducePanel(feed.state, { kind: 'tick' }, now)
  return state === feed.state ? feed : { ...feed, state }
}

/**
 * Apply one message from the shell.
 *
 * Returns the same feed when nothing changed, so a screen can skip a render on the many messages that
 * are about other conversations or about the project rather than the feed.
 *
 * `now` is what the IDE's clock is thought to say at this moment (see clock.ts) and stands in for the
 * messages that carry no time of their own - the answer being printed, a page of older messages fetched
 * on request. It matters that it is the IDE's rather than the device's: the whole of this state is
 * measured in the IDE's time, and a single moment let in off the local clock is a duration counted
 * across two of them.
 *
 * `models` is that machine's catalogue, as its inventory last carried it - the reducer has none of its own,
 * and a pick is judged by what the catalogue expands it into (see the `model` case below).
 */
export const applyMessage = (
  feed: MobileFeed,
  message: ShellMessage,
  now: number = Date.now(),
  models: ModelInfo[] | null = null,
): MobileFeed => {
  const at = message.at ?? now
  const seq = message.seq ?? feed.seq

  // Counted as it arrives rather than as it is applied: a restore's entries are held, and they are what the
  // feed will hold - see MobileFeed.lastHeld.
  const lastHeld = message.seq ?? feed.lastHeld

  const collect = (action: PanelAction): MobileFeed => {
    if (feed.restoring) {
      // On screen already - it arrived live ahead of the restore that repeats it (see keptUpTo).
      if (message.seq !== undefined && message.seq <= feed.keptUpTo) return { ...feed, restoringSince: now }

      // Still arriving: held with the rest, and the clock of the wait moves with it. Its number waits with
      // it - see MobileFeed.seq.
      if (!restoreOverdue(feed, now)) {
        return { ...feed, lastHeld, restoringSince: now, pending: [...feed.pending, { action, at, seq: message.seq }] }
      }

      // Nothing came for long enough that the closing half is not coming at all - see restoringSince.
      const settled = settleRestore(feed, now)
      return { ...settled, lastHeld, seq: Math.max(settled.seq, seq), state: reducePanel(settled.state, action, at) }
    }

    return { ...feed, lastHeld, seq, loaded: true, state: reducePanel(feed.state, action, at) }
  }

  switch (message.type) {
    case 'restoreStarted': {
      // `from` of zero means this client had nothing, so whatever is on screen is not a shorter version
      // of what is coming - it is a different conversation's remains.
      //
      // And a restore that is cut short replaces the screen too, whatever number it continues from. It is
      // the end of the conversation with a gap before it, and kept under what was already on screen, the
      // gap stood in the middle of the feed - a mark between yesterday's messages and today's, with no
      // way to fill it: the pages above come from the top of the feed, not from its middle. Replaced, the
      // feed is the end again with the mark on top, and everything the phone had is a page away.
      const fresh = message.from === 0 || message.truncated === true
      const state = fresh ? initialPanelState : feed.state
      // Worded differently from the panel's mark on purpose: at the desk the beginning is genuinely
      // gone, while here it usually still exists on the machine and simply was not sent - a phone is
      // handed the end of a conversation rather than a working day of it (see ClaudeSessionHub.CatchUp).
      const pending: Array<{ action: PanelAction; at?: number }> = message.truncated
        ? [
            {
              action: {
                kind: 'checkpoint',
                chip: 'EARLIER',
                target: '',
                targetKey: 'notOnPhone',
              },
            },
          ]
        : []

      return {
        ...feed,
        state,
        restoring: true,
        restoringSince: now,
        restoreCut: message.truncated === true,
        pending,
        keptUpTo: fresh ? 0 : feed.seq,
        // A feed replaced holds none of what it held - see MobileFeed.lastHeld.
        lastHeld: fresh ? undefined : feed.lastHeld,
      }
    }

    case 'restoreFinished': {
      // A restore only begins with restoreStarted, and a closing half with no beginning is the end of one
      // that has already been settled by its silence - applied, and there is nothing left to hold.
      return { ...settleRestore({ ...feed, restoring: true }, now), seq: message.upTo }
    }

    case 'agent':
      return collect({ kind: 'agent', event: message.event, replay: message.replay })

    /**
     * A page of older messages. Applied by the shared reducer, boundary and all (see historyPage in
     * build.ts): the panel turns the same pages, and two understandings of "what is above this" would
     * disagree the first week.
     */
    case 'historyPage':
      return collect({
        kind: 'historyPage',
        entries: message.entries,
        cursor: message.cursor,
        before: message.before,
      })

    case 'promptEcho':
      return collect({
        kind: 'prompt',
        tokens: (message.tokens ?? []) as UserToken[],
        quotes: message.quotes ?? [],
        steering: message.steering,
        // What the desk's editor showed when it was sent - the same line under the card as at the desk.
        ...(message.editor ? { editor: message.editor } : {}),
        // The name it went into the conversation under - what a rewind from here names it by.
        ...(message.uuid ? { uuid: message.uuid } : {}),
        // Said by the desk's IDE itself, PANEL over it as at the desk (see UserItem.auto).
        ...(message.auto ? { auto: message.auto } : {}),
      })

    // The conversation was cut back - from the desk or from here (see the rewound message).
    case 'rewound':
      // Handed part of the dropped stretch, this feed holds only what came after the message - see lastHeld,
      // as it stood before this entry.
      return collect({
        kind: 'rewound',
        uuid: message.uuid,
        all: message.fromSeq !== undefined && feed.lastHeld !== undefined && feed.lastHeld >= message.fromSeq,
      })

    // Files of a turn put back from the desk - the rows on this screen show it too (see changesReverted).
    case 'changesReverted':
      return collect({ kind: 'changesReverted', id: message.id, files: message.files, restore: message.restore })

    case 'status':
      return collect({ kind: 'status', status: message.state })

    /*
     * The IDE stopped this turn to move the conversation to another account (see turnStopped).
     *
     * The phone needs it as much as the desk does, and rather more: the switch was made somewhere it
     * cannot see. Without it the turn is captioned as one that worked through and the tool cards it was
     * in the middle of keep their clocks running against a process that is gone.
     */
    case 'turnStopped':
      return collect({ kind: 'stoppedForAccount' })

    // The desk's plan to carry this conversation on after a limit - the same row and the same "no" as there.
    case 'carryOnWait':
      return collect({ kind: 'carryOnWait', at: message.until, guess: message.guess })

    case 'error':
      return collect({ kind: 'error', message: message.message })

    /**
     * The repository's settings overrule the account this conversation came up on (see OutrankedItem).
     * Worth a row here too: whose subscription is paying is exactly the kind of thing a phone is looked
     * at for. The way out is not offered - the screen it leads to is on the machine at the desk.
     */
    case 'accountOutranked':
      return collect({ kind: 'outranked', names: message.names })

    case 'permission':
      return collect({
        kind: 'permission',
        id: message.id,
        target: message.target,
        command: message.command,
        mode: message.mode,
        reason: message.reason,
        rememberable: message.rememberable,
        taskId: message.agentId,
      })

    case 'permissionResolved':
      return collect({ kind: 'permissionResolved', id: message.id, decision: message.decision })

    // A model chosen by hand - at the desk, or as the model a conversation of one's own is started on -
    // and the same message announcing what a tab simply runs on, which is what `born` tells apart (see
    // the modelApplied action). The phone has no model button, so there is nothing here for it to show;
    // what it needs is to know that the change was somebody's doing. Without this the tab's memory of
    // what the stream last named stays on the old model, and the first answer signed with the new one is
    // announced in the feed as a swap made behind one's back (see noteStreamModel).
    //
    // Expanded through the catalogue for the same reason as at the desk: "opus" names no generation, and a
    // pick of the latest Opus made from Opus 4.8 would otherwise arrive looking like the agent's swap.
    case 'model':
      return collect({
        kind: 'modelApplied',
        model: message.model,
        error: message.error,
        born: message.born,
        resolved: expandModel(models, message.model),
      })

    /*
     * What this conversation works at (see ClaudeSessionHub.sendEffort). Nobody but the IDE knows it -
     * the CLI says nothing about the effort anywhere - so a phone that does not take this message shows
     * a sheet with none of the seven marked, which reads as "this conversation runs at nothing".
     *
     * Live rather than journalled, like the queue below it: it is what the conversation runs at now, not
     * something it said. A phone joining is handed it in the catch-up batch (see the attach in the hub).
     */
    case 'effort':
      return collect({ kind: 'effortApplied', effort: message.effort })

    // Fast mode asked for or not - live like the effort, and told ahead of a restore's tail (see attach in the hub).
    case 'fastMode':
      return collect({ kind: 'fastModeApplied', on: message.on })

    /*
     * The permission mode, applied at the desk (the MODE selector, Shift+Tab, an approved plan) or chosen
     * for a conversation of one's own started from here and said before its first message (see
     * plannedMessages in the hub). The phone used to drop this message altogether, so its chip went on
     * naming the mode a conversation was born in after the desk had moved it. No error is shown: the phone
     * cannot change the mode, and a refusal belongs to whoever asked - it only keeps the mode in force.
     */
    case 'mode':
      return collect({ kind: 'modeApplied', mode: normalizeMode(message.mode), applied: message.applied })

    // What this conversation is waiting to say. Held and fired by the IDE, so both screens show the same
    // list and a phone put back in a pocket does not take it along (see SessionQueue.kt).
    case 'queue':
      return collect({ kind: 'queue', items: message.items, held: message.held })

    // Whether a terminal at the desk holds this conversation - what is written here waits in the queue till then.
    case 'terminal':
      return collect({ kind: 'terminal', state: message.state })

    case 'context':
      return collect({ kind: 'context', used: message.used, max: message.max })

    case 'processExited':
      return collect({ kind: 'processExited', exitCode: message.exitCode })

    /*
     * The tab's process was replaced while the tab was idle (see processReplaced). The phone needs this
     * for the same reason as the desk and rather more: a workflow's fleet is the one thing here that
     * runs for half an hour with nobody looking, and the switch that killed it was made somewhere this
     * screen cannot see.
     */
    case 'processReplaced':
      return collect({ kind: 'processReplaced' })

    /*
     * A past conversation opened in the tab has finished replaying, and the IDE says what lies above the
     * page it replayed (see replayTranscript in the hub) - the boundary the next page is asked for by, or
     * that the beginning is already there.
     *
     * The phone used to throw that word away and rely on a mark of its own, which a restore sets only when
     * the journal was cut: a conversation opened from the history into a fresh tab has a whole journal, so
     * the phone showed the replayed page with nothing above it and no way to load the rest, while the desk
     * beside it offered exactly that. Taken only from a restore that handed over all of the replay - one
     * cut short holds its end, and the top of the page it was cut from is not the top of what is on screen.
     */
    case 'replayFinished':
      return collect({
        kind: 'replayFinished',
        cursor: feed.restoring && !feed.restoreCut ? replayBoundary(message) : undefined,
      })

    case 'streamingText':
      return collect({ kind: 'streamPrimed', text: message.text, thinking: message.thinking })

    case 'sessionReset':
      // Still loaded: the conversation was wiped rather than never heard about, and saying "loading"
      // over a tab that is genuinely empty now would wait for something that is not coming.
      return { ...emptyFeed(), seq, loaded: feed.loaded }

    default:
      // Everything else is about the project or about a screen the phone does not have. Skipped rather
      // than mishandled: the protocol grows, and a client that guesses at what it does not know is a
      // client that breaks on the next release.
      return feed
  }
}
