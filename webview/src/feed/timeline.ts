import { isPinned } from './pins'
import { rowAtEdge } from './place'
import { chipLabel } from './reference'
import type { Chip, ChipKind, FeedItem, UserItem } from './types'

/**
 * The conversation's timeline: one dot per message of the person, down the left of the feed.
 *
 * Everything it decides is here and nothing of it is drawn here, because every one of these rules breaks
 * silently: a dot numbered one off, a window that stops a prompt short of the end or a wrong message taken for
 * the one being read all look perfectly plausible on screen.
 */

/** A dot of the timeline - a message of the person that is loaded, and what of its exchange is pinned. */
export interface TimelinePrompt {
  item: UserItem
  /** The message itself is pinned. */
  promptPinned: boolean
  /** Something said after it, before the person's next message, is pinned. */
  replyPinned: boolean
}

/**
 * Whether this item is a message the person started an exchange with.
 *
 * Not the panel's own "carry on", and not what was written into a running turn or picked on a question's card:
 * those belong to the exchange they were said in. The IDE counts the messages still on disk by the same rule
 * (see ClaudeHistory.isPrompt), and the numbers hold only while the two agree.
 */
export const isPrompt = (item: FeedItem): item is UserItem => item.kind === 'user' && !item.auto && !item.steering

export const countPrompts = (items: readonly FeedItem[]): number =>
  items.reduce((count, item) => (isPrompt(item) ? count + 1 : count), 0)

/**
 * The dots of a feed, in its own order.
 *
 * A pin on an answer marks the message it answers: an exchange has one dot, however much of it is pinned. An
 * answer whose message is not loaded - a page is cut by size, and may begin mid-exchange - marks nothing until
 * the message arrives.
 *
 * The answer being printed is not among the items yet, and can be pinned all the same: [streamingId] is the name
 * it is pinned by (see PanelState.streamingId), and the exchange it belongs to is always the last one.
 */
export const timelinePrompts = (
  items: readonly FeedItem[],
  pins: readonly string[],
  streamingId?: string,
): TimelinePrompt[] => {
  const prompts: TimelinePrompt[] = []

  for (const item of items) {
    const pinned = pins.length > 0 && isPinned(pins, item)
    if (isPrompt(item)) prompts.push({ item, promptPinned: pinned, replyPinned: false })
    else if (pinned && prompts.length > 0) prompts[prompts.length - 1].replyPinned = true
  }
  if (streamingId !== undefined && pins.includes(streamingId) && prompts.length > 0) {
    prompts[prompts.length - 1].replyPinned = true
  }

  return prompts
}

/** Whether two lists of dots are the same ones: the same messages, untouched, with the same pins. */
export const samePrompts = (left: readonly TimelinePrompt[], right: readonly TimelinePrompt[]): boolean =>
  left.length === right.length &&
  left.every(
    ({ item, promptPinned, replyPinned }, index) =>
      item === right[index].item &&
      promptPinned === right[index].promptPinned &&
      replyPinned === right[index].replyPinned,
  )

/** The loaded prompts that have a dot right now, as indexes into them: from [start] up to, not including, [end]. */
export interface TimelineWindow {
  start: number
  end: number
}

/**
 * How many dots stand in [height], given a row's height.
 *
 * While everything fits, the whole height is theirs. Once something is left out - more prompts than rows, or a
 * conversation going on above what is loaded - a row at each end is kept for the chevrons, both of them whether
 * or not both are shown: a chevron that came and went with its row would move under the hand pressing it.
 */
export const timelineCapacity = (height: number, row: number, count: number, midway: boolean): number => {
  const rows = Math.max(0, Math.floor(height / row))
  return !midway && count <= rows ? rows : Math.max(0, rows - 2)
}

/**
 * The dots around the active prompt: it stands in the middle, and once the window has reached either end of what
 * is loaded the window stays there and the active one walks on through it.
 */
export const timelineWindow = (count: number, capacity: number, active: number): TimelineWindow => {
  const size = Math.max(0, Math.min(count, capacity))
  const start = Math.max(0, Math.min(active - Math.floor(size / 2), count - size))
  return { start, end: start + size }
}

/** What one press of a chevron walks: half of what is on screen, so that the eye keeps a part of it to hold on to. */
export const chevronStep = (capacity: number): number => Math.max(1, Math.floor(capacity / 2))

/** A walk past the first loaded prompt, waiting for the page it asked for. */
export interface TimelineWait {
  /** The first loaded prompt at the moment of asking, or undefined when what is loaded holds none. */
  first: string | undefined
  /** How many prompts above it the walk was going to - above everything loaded, when there is none. */
  short: number
}

/**
 * Where a walk past the loaded part ends once its page is here, as an index into the prompts there are now.
 *
 * The oldest one that arrived when the page fell short: one gesture asks for one page, and never loads its way
 * down to where it was aimed. Undefined when the page brought no prompt at all, or the conversation is not the one
 * that was asked about any more - the reading then stays where it is.
 */
export const landing = (prompts: readonly TimelinePrompt[], { first, short }: TimelineWait): number | undefined => {
  const added = first === undefined ? prompts.length : prompts.findIndex((prompt) => prompt.item.id === first)
  return added > 0 ? Math.max(0, added - short) : undefined
}

/** What the wheel has turned so far without a step coming of it, and when the last step was. */
export interface WheelTurn {
  turned: number
  steppedAt: number
}

/**
 * How far the wheel turns for one prompt, in pixels. Meant to be under what one notch of a mouse gives, so that a
 * notch is always a step by itself; a trackpad gets there in several small movements.
 */
const WHEEL_STEP_PX = 40

/** Steps come no closer together than this: a flick on a trackpad goes on by itself long after the hand is gone. */
const WHEEL_PAUSE_MS = 80

/**
 * The wheel over the timeline, one event of it: the direction to step in, or 0.
 *
 * One event is one step at most, whatever its size, and what is left of it is dropped rather than saved: a notch is
 * 100 pixels on one machine and 120 on another, and a remainder would add up to a prompt nobody asked for.
 */
export const turnWheel = (turn: WheelTurn, delta: number, now: number): { turn: WheelTurn; step: -1 | 0 | 1 } => {
  if (now - turn.steppedAt < WHEEL_PAUSE_MS) return { turn: { ...turn, turned: 0 }, step: 0 }

  const turned = delta * turn.turned < 0 ? delta : turn.turned + delta
  if (Math.abs(turned) < WHEEL_STEP_PX) return { turn: { ...turn, turned }, step: 0 }

  return { turn: { turned: 0, steppedAt: now }, step: turned < 0 ? -1 : 1 }
}

/** How far down the visible part of the feed the line stands that a message has to reach to be the one read. */
export const READING_LINE = 0.33

/**
 * Slack for that line, in pixels: a message brought exactly to it lands a fraction off - the browser rounds a
 * scroll offset, and zoom makes every height fractional - and would hand the mark to the one before it.
 */
const READING_SLACK = 1

/** Where the feed stands, as far as finding the active prompt goes. */
export interface ReadingPlace {
  /** The reading line, in the same coordinates the prompts' tops are measured in. */
  line: number
  atTop: boolean
  atBottom: boolean
}

/**
 * The prompt being read, as an index into the loaded ones, or undefined when there are none.
 *
 * The last one whose top has reached the reading line, so an answer several screens long keeps its prompt for as
 * long as it is read. The ends are answered outright, because there the feed cannot scroll far enough to bring
 * every message to the line. The bottom goes first: a conversation that fits on one screen stands at both ends
 * at once, and what one is at then is its latest message.
 */
export const activePrompt = (
  count: number,
  topOf: (index: number) => number,
  { line, atTop, atBottom }: ReadingPlace,
): number | undefined => {
  if (count === 0) return undefined
  if (atBottom) return count - 1
  if (atTop) return 0

  return Math.max(0, rowAtEdge(count, topOf, line + READING_SLACK) - 1)
}

/** One line standing for a message in the timeline's summary. */
export interface PromptExcerpt {
  text: string
  /** The message is nothing but attachments: [text] names the first, [more] counts the others. */
  attachment?: ChipKind
  more?: number
}

/** Files and places in them - what a message can consist of without a word being said. */
const ATTACHMENTS: readonly ChipKind[] = ['file', 'img', 'dir', 'ref']

/** The guard under the browser's own one-line cut, as in the pinned strip (see PIN_LINE_CHARS in pins.ts). */
const EXCERPT_CHARS = 200

/**
 * A message as one line of the summary: what was typed, the chips in it by their captions, on one line.
 *
 * The quotes over a message are left out while there is anything else to show - they are the agent's words, and
 * what one recognises a message by is one's own.
 */
export const promptExcerpt = (item: UserItem): PromptExcerpt => {
  const attachments: Chip[] = []
  let said = false
  let text = ''

  for (const token of item.tokens) {
    if (token.kind === 'chip') {
      if (ATTACHMENTS.includes(token.chip.kind)) attachments.push(token.chip)
      else said = true
      text += chipLabel(token.chip)
    } else if (!token.echo) {
      said ||= token.value.trim() !== ''
      text += token.value
    }
  }

  if (!said && attachments.length > 0) {
    return { text: chipLabel(attachments[0]), attachment: attachments[0].kind, more: attachments.length - 1 }
  }

  return { text: oneLine(said ? text : item.quotes.join(' ')) }
}

const oneLine = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > EXCERPT_CHARS ? `${line.slice(0, EXCERPT_CHARS)}…` : line
}
