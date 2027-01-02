import { useEffect, useState, type ReactNode } from 'react'
import { LinkedText } from './LinkedText'
import { modelLabel } from '../../catalog'
import { compactProgress } from '../../feed/compact'
import { plainLine } from '../../feed/markdown'
import { formatTokens } from '../../feed/build'
import { limitWindowName } from '../../feed/usage'
import { carryOnShown } from '../../feed/carryOn'
import { fastReasonText } from '../../feed/fastMode'
import { useNow } from '../../hooks/useNow'
import { useLocale, useT } from '../../i18n'
import type { Dict } from '../../i18n/en'
import type {
  CheckpointItem,
  CompactItem,
  CrashItem,
  ErrorItem,
  LimitItem,
  MetaItem,
  ModLogItem,
  ModelStuckItem,
  FastModeItem,
  SessionInfoItem,
  ModelSwitchItem,
  OutrankedItem,
  RetryItem,
  ThinkItem,
} from '../../feed/types'
import s from '../feed.module.css'
import { Caret } from './Caret'
import { CopyButton } from './CopyButton'
import { FORK_WHOLE, forkCodeOf } from '../../feed/rewind'
import { refusalWords } from '../RewindDialog'

/**
 * The thoughts of one piece of a turn go into one card, with the last of them showing outside.
 *
 * Outside it is always one line (with an ellipsis after it): this is a train of thought along the way
 * rather than what one comes to the panel for. The whole thought is read with a click - together with
 * every thought that came before it in this same piece of the turn; how many there are the counter says.
 * While a thought is still streaming the chip breathes with the same pulse as CONTEXT during a compaction
 * - the same language of "under way, not finished".
 *
 * The model thinks in the same markdown it writes its answer in, while a line has nothing to make bold:
 * asterisks and hashes in it mean nothing and merely stick out mid-sentence (see plainLine).
 */
export const ThinkRow = ({ item, open, onToggle }: { item: ThinkItem; open: boolean; onToggle: () => void }) => {
  const t = useT()
  const last = item.thoughts.at(-1) ?? ''

  return (
    <div className={s.think}>
      <button type="button" className={s.thinkHead} onClick={onToggle}>
        <Caret open={open} />
        <span className={`${s.toolChip} ${s.chipThink} ${item.pending ? s.thinkPending : ''}`}>{t.feed.think.chip}</span>
        {/* An expanded card names itself with a number rather than with the last thought: that thought
            stands a line below, and repeating it as a heading serves nothing. */}
        <span className={s.thinkText}>
          {open ? t.feed.think.thoughts(item.thoughts.length) : plainLine(last)}
        </span>
        {item.thoughts.length > 1 && !open ? <span className={s.thinkCount}>{item.thoughts.length}</span> : null}
      </button>

      {open ? (
        <div className={s.thinkBody}>
          {/* Keyed by index: thoughts are only appended at the end and never change places - their order
              is what tells them apart. */}
          {item.thoughts.map((thought, index) => (
            <p key={index} className={s.thinkFull}>
              {plainLine(thought)}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/**
 * `onLoadEarlier` turns the mark into a button - only ever given for the EARLIER chip (see Feed.tsx), the
 * one that names a genuine gap rather than a moment in the conversation (FORK, CLEAR). A tap fetches the
 * next page of what came before it; the row stays a plain mark until there is something to fetch with.
 */
export const CheckpointRow = ({
  item,
  onLoadEarlier,
  onOpenConversation,
}: {
  item: CheckpointItem
  onLoadEarlier?: () => void
  /** Opens a conversation by its id - what the original's name in a fork's seam does (see ForkSeamEvent). */
  onOpenConversation?: (conversationId: string, title: string) => void
}) => {
  const t = useT()
  // A mark the panel worded itself says it in today's language; one carrying the conversation's own
  // words (a compaction's summary) says them as they are. A fork's mark is both: the panel's sentence
  // around the original's title, which is the conversation's (see CheckpointKey) - and the title in it is
  // a way back to the original, wherever the sentence of the language puts it.
  const key = item.targetKey
  const source = item.source
  const target: ReactNode =
    key === 'forked' || key === 'forkedAt'
      ? source && onOpenConversation
        ? aroundTitle(t.feed.checkpoint[key], (
            <button
              type="button"
              className={s.checkpointLink}
              data-tooltip={t.feed.checkpoint.openSource}
              onClick={() => onOpenConversation(source, item.target)}
            >
              {item.target}
            </button>
          ))
        : t.feed.checkpoint[key](item.target)
      : key
        ? t.feed.checkpoint[key]
        : item.target

  return onLoadEarlier ? (
    // The row sits inside the button rather than being it: a fingertip's worth of height belongs to the
    // target, and the mark itself has to stand in the middle of that height, not at its top.
    <button type="button" className={s.checkpointButton} onClick={onLoadEarlier}>
      <span className={s.checkpoint}>
        <span className={s.checkpointChip}>{item.chip}</span>
        <span className={s.checkpointTarget}>{t.feed.checkpoint.loadEarlier}</span>
        <span className={s.dashed} />
      </span>
    </button>
  ) : (
    <div className={s.checkpoint}>
      <span className={s.checkpointChip}>{item.chip}</span>
      <span className={s.checkpointTarget}>{target}</span>
      <span className={s.dashed} />
    </div>
  )
}

/**
 * A sentence worded around a title, with the title replaced by [title] - wherever the language puts it. The
 * dictionary's function is asked with a mark no title contains, and the sentence is cut at it.
 */
const aroundTitle = (sentence: (title: string) => string, title: ReactNode): ReactNode => {
  const [before, ...after] = sentence(TITLE_MARK).split(TITLE_MARK)
  return (
    <>
      {before}
      {title}
      {after.join('')}
    </>
  )
}

/** Stands in for a title while a sentence is cut around it - see [aroundTitle]. */
const TITLE_MARK = '\u0000'

/** How often the compaction bar grows: more often serves nothing, the curve is gentle as it is. */
const COMPACT_TICK_MS = 500

/**
 * How much of a compaction is behind - counted from the moment it began (see CompactItem.startedAt).
 *
 * From the mark in the feed rather than from a stopwatch started when this card was drawn. A stopwatch
 * belongs to the card on screen, and the card is rebuilt whenever the feed is: coming back to the IDE
 * after a break, a panel restored from the journal, a phone joining mid-compaction. Every one of those
 * used to send the percentage back to zero while the compaction it describes carried on.
 *
 * `now` comes from the clock the mark was written by (see hooks/useNow) - on a phone that is a different
 * machine, and the difference read against the wrong one is however much the two disagree.
 */
const useCompactProgress = (item: CompactItem): number => {
  const now = useNow()
  const [percent, setPercent] = useState(() => compactProgress(now() - item.startedAt))

  useEffect(() => {
    if (!item.pending) return

    const tick = () => setPercent(compactProgress(now() - item.startedAt))
    tick()

    const timer = window.setInterval(tick, COMPACT_TICK_MS)
    return () => window.clearInterval(timer)
  }, [item.pending, item.startedAt, now])

  return percent
}

/**
 * A context compaction. While it runs, a percentage stands after the caption - the whole panel's only
 * account of what is happening (the status line under the feed stays silent at that moment, so as not to
 * say the same thing twice).
 *
 * The percentage is computed from the time elapsed: how much of a compaction is behind the CLI tells
 * nobody, its own terminal interface included - that one draws the same curve (see compactProgress). So
 * the figure promises no exact share but
 * shows that work is under way and roughly how long it has been going.
 */
export const CompactRow = ({ item }: { item: CompactItem }) => {
  const t = useT()
  const percent = useCompactProgress(item)

  return (
    <div className={s.compact}>
      <span className={`${s.compactLabel} ${item.pending ? s.pending : ''}`}>{t.feed.compact.label}</span>
      <span className={s.compactText}>{compactText(t, item)}</span>
      {item.pending ? <span className={s.compactPercent}>{percent}%</span> : null}
      <div className={s.spacer} />
    </div>
  )
}

/**
 * How often the countdown to the next attempt is recomputed. More often than once a second serves
 * nothing: the figure itself moves in seconds, and extra repaints of the feed during an answer cost
 * dearly.
 */
const RETRY_TICK_MS = 1000

/**
 * How many seconds are left until the next attempt - never below zero.
 *
 * `now` comes from the clock the moment of the attempt was written by rather than from this device's
 * (see hooks/useNow): on a phone those are two different machines, and the countdown read against the
 * wrong one is off by however much the two disagree.
 */
const secondsLeft = (retryAt: number, now: number): number => Math.max(0, Math.ceil((retryAt - now) / 1000))

/**
 * The countdown to the next attempt. While the pause lasts, this is the one figure in the whole panel
 * that says the conversation has not died but is waiting.
 */
const useRetryCountdown = (item: RetryItem): number => {
  const now = useNow()
  const [left, setLeft] = useState(() => secondsLeft(item.retryAt, now()))

  useEffect(() => {
    if (!item.pending) return

    const tick = () => setLeft(secondsLeft(item.retryAt, now()))
    tick()

    const timer = window.setInterval(tick, RETRY_TICK_MS)
    return () => window.clearInterval(timer)
  }, [item.pending, item.retryAt, now])

  return left
}

/** The attempts as a number: "1 attempt", but "4 attempts". */
/** How a chain of retries ended - in words rather than in colour: colour is not read by everyone. */
const retryOutcomeText = (t: Dict, item: RetryItem): string => {
  switch (item.outcome) {
    case 'recovered':
      return t.feed.retry.recovered(item.attempt)
    case 'failed':
      return t.feed.retry.failed(item.attempt)
    default:
      return t.feed.retry.stopped(item.attempt)
  }
}

/**
 * The pause before a repeated API request (see RetryItem).
 *
 * It is built like the context compaction row and stands in the same place in the feed: this is the same
 * conversation about "nothing is happening right now, and here is why". While the pause lasts the label
 * breathes and a countdown ticks on the right; once it is all over, how long the whole chain took stays
 * in its place.
 */
export const RetryRow = ({ item }: { item: RetryItem }) => {
  const t = useT()
  const left = useRetryCountdown(item)
  const attemptOf = item.maxRetries
    ? t.feed.retry.attemptOf(item.attempt, item.maxRetries)
    : t.feed.retry.attempt(item.attempt)

  return (
    <div className={s.retry}>
      <span className={`${s.retryLabel} ${item.pending ? s.pending : ''}`}>{t.feed.retry.label}</span>
      <span className={s.retryText}>
        {t.feed.retry.reason[item.reason]} · {item.pending ? attemptOf : retryOutcomeText(t, item)}
      </span>
      {/* The countdown has run out - the attempt is under way, and what we wait for now is an answer rather than a pause. */}
      <span className={s.retryCount}>
        {item.pending ? (left > 0 ? t.feed.retry.retryingIn(left) : t.feed.retry.retrying) : item.duration}
      </span>
      <div className={s.spacer} />
    </div>
  )
}

/** A turn's result - an interrupted one included: it differs by its caption rather than by the row's look. */
export const MetaRow = ({ item }: { item: MetaItem }) => {
  const t = useT()
  // Drawn from `outcome`, never from `stats`: that one is the English marker the IDE reads, and it is
  // the same string in every language on purpose (see MetaItem).
  const text = item.outcome
    ? item.outcome.state === 'stopped'
      ? t.feed.result.stopped(item.outcome.duration)
      : item.outcome.state === 'movedAccount'
        ? t.feed.result.movedAccount(item.outcome.duration)
        : item.outcome.state === 'restarted'
          ? t.feed.result.restarted
          : t.feed.result.worked(item.outcome.duration)
    : ''

  return <div className={s.meta}>{text ? <span>{text}</span> : null}</div>
}

/**
 * The conversation was moved to another model by the CLI itself (see ModelSwitchItem).
 *
 * The row is built like the compaction and the retry ones - the same conversation about something that
 * happened to the conversation rather than in it - and it is deliberately not red: nothing has broken,
 * the work goes on, merely on a different model.
 *
 * The reason stands in the CLI's own words, with its link left alive: that link is the one thing that can
 * be done about it (the article explains what the safeguards flagged and how to send feedback). Without a
 * reason - a swap noticed by the signature under an answer rather than announced - the row says only what
 * it honestly knows: the model has changed, and the person did not do it.
 */
export const ModelSwitchRow = ({
  item,
  onOpenLink,
}: {
  item: ModelSwitchItem
  onOpenLink: (url: string) => void
}) => {
  const t = useT()

  return (
  <div className={s.modelSwitch}>
    <span className={s.modelSwitchLabel}>{t.feed.modelSwitch.label}</span>
    <div className={s.modelSwitchBody}>
      <p className={s.modelSwitchLine}>
        {item.from ? (
          <>
            <span className={s.modelSwitchFrom}>{modelLabel(item.from)}</span>
            <span className={s.modelSwitchArrow}>→</span>
          </>
        ) : null}
        <span className={s.modelSwitchTo}>{modelLabel(item.to)}</span>
        <span className={s.modelSwitchNote}>{t.feed.modelSwitch.note}</span>
      </p>
      {item.reason ? (
        <p className={s.modelSwitchReason}>
          <LinkedText text={item.reason} onOpenLink={onOpenLink} />
        </p>
      ) : null}
    </div>
  </div>
  )
}

/**
 * The model the person picked never came into force (see ModelStuckItem).
 *
 * The same shape as the swap row above and deliberately so: both are news about which model the answers
 * are coming from, and two shapes for one subject would only be read twice. The words are the opposite
 * ones - here the person did choose, and the choice is what did not happen.
 *
 * Not red either. Nothing has broken: the conversation works, on the model it was on before. What it
 * costs is trust in the chip, and that is what the second line answers - the one thing that can be done
 * about it is picking again.
 */
export const ModelStuckRow = ({ item }: { item: ModelStuckItem }) => {
  const t = useT()

  return (
    <div className={s.modelSwitch}>
      <span className={s.modelSwitchLabel}>{t.feed.modelStuck.label}</span>
      <div className={s.modelSwitchBody}>
        <p className={s.modelSwitchLine}>
          <span className={s.modelSwitchTo}>{modelLabel(item.picked)}</span>
          <span className={s.modelSwitchNote}>{t.feed.modelStuck.note(modelLabel(item.running))}</span>
        </p>
        <p className={s.modelSwitchReason}>{t.feed.modelStuck.hint}</p>
      </div>
    </div>
  )
}

/**
 * Fast mode was asked for, and the CLI says it cannot serve (see FastModeItem): why, in the panel's words, and what
 * that means for the turns going on - the same quiet shape as the row above it.
 */
export const FastModeRow = ({ item }: { item: FastModeItem }) => {
  const t = useT()

  return (
    <div className={s.modelSwitch}>
      <span className={s.modelSwitchLabel}>{t.fast.row.label}</span>
      <div className={s.modelSwitchBody}>
        <p className={s.modelSwitchLine}>
          <span className={s.modelSwitchTo}>{t.fast.row.title}</span>
          <span className={s.modelSwitchNote}>{fastReasonText(t, item.reason)}</span>
        </p>
        <p className={s.modelSwitchReason}>{t.fast.row.hint}</p>
      </div>
    </div>
  )
}

/**
 * What a compaction card says: the panel's own words, built from the figures the CLI gave.
 *
 * `target` is only ever the CLI's own line (the error of a failed compaction) and is shown as it came.
 */
const compactText = (t: Dict, item: CompactItem): string => {
  if (!item.outcome) return item.target
  if (item.outcome.state === 'running') return t.feed.compact.running

  const { manual = false, before, after, took = '' } = item.outcome
  return before === undefined
    ? t.feed.compact.done(manual)
    : t.feed.compact.doneWith(manual, formatTokens(before), after === undefined ? '' : formatTokens(after), took)
}

/** How often the waiting row checks whether the window has reset: to the minute is close enough. */
const LIMIT_TICK_MS = 10_000

/** How long is left until the reset, in words. Null once the moment has passed. */
const untilReset = (resetsAt: number | undefined, now: number): string | null => {
  if (resetsAt === undefined) return null

  const minutes = Math.ceil((resetsAt - now) / 60_000)
  if (minutes <= 0) return null
  if (minutes < 60) return `${minutes}m`

  const hours = Math.floor(minutes / 60)
  return `${hours}h ${minutes % 60}m`
}

/** The reset time as a clock reading: what one compares against one's own day. */
const resetClock = (resetsAt: number, locale: string): string =>
  new Date(resetsAt).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })

/**
 * The subscription limit ran out (see LimitItem). Deliberately not red: nothing has broken.
 *
 * `extra` says the work goes on for money - the row is the mark of the moment that started, and it stays
 * in the feed for good. `waiting` says the work has stopped until the window resets, and that row
 * removes itself the moment it does: what it promised has happened, and standing there afterwards it
 * would be claiming the opposite of the truth.
 */
export const LimitRow = ({ item }: { item: LimitItem }) => {
  const t = useT()
  const locale = useLocale()
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (item.state !== 'waiting' || item.resetsAt === undefined) return

    const timer = window.setInterval(() => setNow(Date.now()), LIMIT_TICK_MS)
    return () => window.clearInterval(timer)
  }, [item.state, item.resetsAt])

  const left = untilReset(item.resetsAt, now)
  if (item.state === 'waiting' && item.resetsAt !== undefined && left === null) return null

  const named = limitWindowName(t, item.window)

  return (
    <div className={`${s.limit} ${item.state === 'extra' ? s.limitExtra : ''}`}>
      <span className={s.limitLabel}>{item.state === 'extra' ? t.feed.limit.extraLabel : t.feed.limit.label}</span>
      <span className={s.limitText}>
        {item.state === 'extra' ? t.feed.limit.extra(named) : t.feed.limit.waiting(named)}
      </span>
      {item.state === 'waiting' && item.resetsAt !== undefined && left ? (
        <span className={s.limitWhen}>{t.feed.limit.resetAt(resetClock(item.resetsAt, locale), left)}</span>
      ) : null}
      <div className={s.spacer} />
    </div>
  )
}

/**
 * When the IDE carries this conversation on by itself (see PanelState.carryOn): a limit refused the turn,
 * and the work resumes once the window resets - or at once, if the tab is moved to an account with room.
 *
 * Said where the next turn will begin rather than on the limit's own row: it is about what comes next, and
 * the row about the limit goes away at the reset, which is exactly when this happens. Not a warning colour:
 * nothing is wrong, the panel is saying what it will do. And a way to say no, because what it will do is
 * start work in a conversation the person may have walked away from.
 */
export const CarryOnRow = ({
  carryOn,
  running,
  onCancel,
}: {
  carryOn: { at: number; guess: boolean }
  /** A turn is running - the row stands down over it (see carryOnShown). */
  running: boolean
  /** Absent where the screen cannot answer the IDE - then the row only tells. */
  onCancel?: () => void
}) => {
  const t = useT()
  const locale = useLocale()
  // The moment is the IDE's clock, so it is measured against the IDE's clock - a phone's runs apart (see useNow).
  const clockNow = useNow()
  const [now, setNow] = useState(clockNow)

  // The same tick as the limit's row beside it: enough to stand down within seconds of the moment.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(clockNow()), LIMIT_TICK_MS)
    return () => window.clearInterval(timer)
  }, [clockNow])

  if (!carryOnShown(carryOn, running, now)) return null

  const clock = resetClock(carryOn.at, locale)

  return (
    <div className={s.carryOn}>
      <span className={s.carryOnLabel}>{t.feed.auto.label}</span>
      <span className={s.carryOnText}>{carryOn.guess ? t.feed.carryOn.guessed(clock) : t.feed.carryOn.planned(clock)}</span>
      <div className={s.spacer} />
      {onCancel ? (
        <button type="button" className={s.carryOnCancel} onClick={onCancel}>
          {t.feed.carryOn.cancel}
        </button>
      ) : null}
    </div>
  )
}

/**
 * A line a mod put into the transcript - dim, under the mod's name, the way the terminal draws it
 * ("● my-mod: build finished"). The model never reads it, and the feed keeps it just as quiet.
 */
export const ModLogRow = ({ item }: { item: ModLogItem }) => (
  <div className={s.modLog}>
    <span className={s.modLogName}>{item.plugin}</span>
    <span className={s.modLogText}>{item.text}</span>
  </div>
)

/** The process died on its own - an unambiguous mark rather than a silent "idle". */
export const CrashRow = ({ item }: { item: CrashItem }) => {
  const t = useT()

  return (
    <div className={s.crash}>
      <span className={s.crashLabel}>{t.feed.crash.label}</span>
      <span className={s.crashText}>
        {item.exitCode === undefined ? t.feed.crash.text : t.feed.crash.textWithCode(item.exitCode)}
      </span>
    </div>
  )
}

/**
 * The repository's settings overrule the account this conversation runs on (see OutrankedItem).
 *
 * A warning rather than an error, and it carries the one thing a warning is worth: the way out. The
 * names are printed as they stand in the settings file - they are identifiers, and whoever reads this row
 * is about to go and look for them in it.
 *
 * The button is absent on a phone and in a replay, for the reason the sign-in button beside it is: there
 * is no settings screen to open there, and a record of a past conversation must not ask anybody to fix
 * anything.
 */
export const OutrankedRow = ({ item, onOpen }: { item: OutrankedItem; onOpen?: () => void }) => {
  const t = useT()

  return (
    <div className={s.outranked}>
      <span className={s.outrankedLabel}>{t.feed.outranked.label}</span>
      <span className={s.outrankedText}>
        {t.feed.outranked.text}
        <span className={s.outrankedNames}>{item.names.join(', ')}</span>
      </span>
      {onOpen ? (
        <button type="button" className={s.outrankedButton} onClick={onOpen}>
          {t.feed.outranked.open}
        </button>
      ) : null}
    </div>
  )
}

/**
 * `/status`: the conversation's id, and the command that resumes it in a terminal opened in the project's
 * folder - where the CLI looks for its transcript.
 *
 * A title and fields under it rather than a table: each field is a caption saying what the value is for, and
 * the value itself as a plate that copies whole on a click - copying is all these lines are for, and a plate is
 * a bigger target than a square beside a long id. Stacked, the card reads the same at any width.
 */
export const SessionInfoRow = ({
  item,
  onTerminal,
}: {
  item: SessionInfoItem
  /**
   * Continue in terminal - the same conversation in a terminal of the IDE, on the tab's account, and back to the
   * chat afterwards (see TerminalDesk.kt). Absent on the phone and in a step log: there is no terminal there.
   */
  onTerminal?: () => void
}) => {
  const t = useT()
  const words = t.feed.session

  // The IDE's line when it built one - on the tab's account (see ResumeLine.kt); the plain one from an IDE a
  // version behind, which says nothing about accounts at all.
  const line = item.command ?? (item.conversationId ? `claude --resume ${item.conversationId}` : '')
  const note =
    item.account === undefined
      ? words.terminalNote
      : item.onDefault
        ? words.terminalNoteDefault(item.account)
        : words.terminalNoteAccount(item.account)

  return (
    <div className={s.sessionInfo}>
      <span className={s.sessionInfoTitle}>{words.label}</span>
      {item.conversationId ? (
        <>
          <SessionInfoField name={words.id} value={item.conversationId} />
          <SessionInfoField name={words.terminal} note={note} value={line} />
          {onTerminal ? (
            <div className={s.sessionInfoActions}>
              <button type="button" className={s.secondary} onClick={onTerminal}>
                {t.terminal.continue}
              </button>
            </div>
          ) : null}
        </>
      ) : (
        <p className={s.sessionInfoEmpty}>{words.none}</p>
      )}
    </div>
  )
}

/** One field of SessionInfoRow: what the value is, what it is for, and the value as a plate that copies. */
const SessionInfoField = ({ name, note, value }: { name: string; note?: string; value: string }) => {
  const t = useT()

  return (
    <div className={s.sessionInfoField}>
      <p className={s.sessionInfoCaption}>
        <span className={s.sessionInfoName}>{name}</span>
        {note ? <span className={s.sessionInfoNote}>{note}</span> : null}
      </p>
      <CopyButton
        text={value}
        className={s.sessionInfoValue}
        iconClassName={s.sessionInfoIcon}
        title={t.feed.copy.click}
      >
        <code className={s.sessionInfoText}>{value}</code>
      </CopyButton>
    </div>
  )
}

/**
 * The way back from a turn that died on the sign-in - what the panel offers on the error row itself.
 *
 * A whole object rather than a bare handler because the press does not answer at once: the sign-in
 * happens in the IDE's terminal, and what comes of it is either a wait or one of two refusals (see
 * ClaudeLogin.Outcome). Absent on the phone, which has no terminal to send anybody to - the same way
 * the button that takes a message back into the field is absent there.
 */
export interface SignInOffer {
  onSignIn: () => void
  /** To the accounts screen - handed in only when the machine has another account to move to. */
  onAccounts?: () => void
  /** The terminal is open and the sign-in is being made in it. */
  waiting: boolean
  /** Why it could not even be started, when it could not - the `authProblem` codes. */
  problem: 'no-drawer' | 'no-terminal' | ''
}

/**
 * A refusal from the agent or the process - in its place in the chronology (see ErrorItem). The cross
 * stays: an error that has been read can be removed at once rather than waiting for it to travel upwards
 * by itself.
 */
export const ErrorRow = ({
  item,
  onDismiss,
  onOpenLink,
  signIn,
  onSettingSources,
}: {
  item: ErrorItem
  onDismiss: () => void
  /** Open an address out of an error's text in the system browser. */
  onOpenLink: (url: string) => void
  /** The way back out of a dead sign-in, when this screen has one to offer - see SignInOffer. */
  signIn?: SignInOffer
  /**
   * To the screen that says where this machine's requests are routed - offered under a refusal that came
   * from somewhere along that route (see ErrorItem.sampling).
   *
   * Absent on a phone and in a replay, exactly as the button on the row about an overruled account is:
   * there is no settings screen there, and a record of a past conversation asks nobody to fix anything.
   */
  onSettingSources?: () => void
}) => {
  const t = useT()
  const offered = item.signIn && signIn

  return (
    <div className={s.error}>
      <div className={s.errorBody}>
        {/* An address inside an error is usually the one thing that can be done about it: "check
            https://status.claude.com" asks one to go and look. So it stays a link, as in the agent's
            answer (see LinkedText). */}
        <span className={s.errorText}>
          {/* The two refusals the IDE says as codes - the panel words them (see FORK_WHOLE, FORK_CODE). */}
          <LinkedText text={errorWords(t, item.message)} onOpenLink={onOpenLink} />
        </span>

        {offered ? (
          <>
            <div className={s.errorActions}>
              <button type="button" className={s.primary} onClick={signIn.onSignIn}>
                {signIn.waiting ? t.login.openTerminalAgain : t.login.logIn}
              </button>
              {/* Only when there is somewhere to switch TO: a second button leading to a screen with one
                  row on it offers a choice that does not exist. */}
              {signIn.onAccounts ? (
                <button type="button" className={s.secondary} onClick={signIn.onAccounts}>
                  {t.login.switchAccount}
                </button>
              ) : null}
            </div>

            {/* What the press came to, right under it - the same two refusals the login screen says out
                loud (see the `authProblem` message). */}
            {signIn.problem !== '' ? (
              <span className={s.errorNote}>
                {signIn.problem === 'no-drawer' ? t.login.noDrawer : t.login.noTerminal}
              </span>
            ) : null}

            {/* Not "this closes by itself", as on the login screen: nothing here can notice the sign-in
                (the CLI answers "signed in" for the dead token all along), and the conversation carries
                on from the message that is sent next - on a process raised anew (see ClaudeSessions). */}
            {signIn.waiting && signIn.problem === '' ? (
              <span className={s.errorNote}>{t.login.sendAgainAfter}</span>
            ) : null}
          </>
        ) : null}

        {/* A refusal in the API's own words says nothing about who put that parameter into the request -
            and the answer is never "the panel", which is what everybody reading it assumes. So the row
            says it in words, and points at the screen where the route is set (see ErrorItem.sampling). */}
        {item.sampling ? (
          <>
            <span className={s.errorNote}>{t.feed.sampling.note}</span>
            {onSettingSources ? (
              <div className={s.errorActions}>
                <button type="button" className={s.secondary} onClick={onSettingSources}>
                  {t.feed.outranked.open}
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <button type="button" className={s.errorDismiss} onClick={onDismiss}>
        ×
      </button>
    </div>
  )
}

/** An error row's text: the IDE's own words, or the panel's for the codes it says instead (see feed/rewind.ts). */
const errorWords = (t: ReturnType<typeof useT>, message: string): string => {
  if (message === FORK_WHOLE) return t.feed.forkWhole
  const code = forkCodeOf(message)
  return code ? t.feed.forkCode(refusalWords(t, code)) : message
}
