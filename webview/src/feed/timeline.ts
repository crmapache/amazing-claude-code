import { isPinned } from './pins'
import { rowAtEdge } from './place'
import { chipLabel } from './reference'
import { replayedMessage } from './replayed'
import { foldWord } from './searchText'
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
 * A message of the person that is still on disk: what the IDE says of it before its page is loaded.
 *
 * Its words are read into tokens the way a replayed message's are, so that its line in the list changes as little
 * as possible once the message itself is here. A quotation of the agent stays in its quotation marks until then:
 * what the agent said up there is not loaded either.
 */
export interface UnloadedPrompt extends Pick<UserItem, 'tokens' | 'quotes'> {
  uuid: string
  /** Which of the conversation's messages it is, or undefined when nobody counted - see promptsBefore in build.ts. */
  number?: number
}

/** No such messages - always the same array: the timeline is drawn again for every new one (see useTimelinePrompts). */
export const NO_UNLOADED: readonly UnloadedPrompt[] = []

export const unloadedPrompt = ([uuid, text, number]: readonly [
  uuid: string,
  text: string,
  number?: number,
]): UnloadedPrompt => ({ uuid, number, ...replayedMessage(text) })

/**
 * What is left of [unloaded] once a page holding [items] is on this side of the mark.
 *
 * By name, and everything from the first one found: a page is a solid piece of the conversation, so what stands
 * under its topmost message is loaded or gone. A message the IDE took for the person's and the feed did not draw is
 * dropped by that along with the rest, instead of leaving a dot that leads nowhere.
 */
export const stillUnloaded = (
  unloaded: readonly UnloadedPrompt[],
  items: readonly FeedItem[],
): readonly UnloadedPrompt[] => {
  if (unloaded.length === 0) return unloaded
  const loaded = new Set(items.flatMap((item) => (item.kind === 'user' && item.uuid ? [item.uuid] : [])))
  return unloadedAbove(unloaded, (prompt) => loaded.has(prompt.uuid))
}

/** The messages above the first one [found], or all of them when none is. */
export const unloadedAbove = (
  unloaded: readonly UnloadedPrompt[],
  found: (prompt: UnloadedPrompt) => boolean,
): readonly UnloadedPrompt[] => {
  const at = unloaded.findIndex(found)
  return at < 0 ? unloaded : unloaded.slice(0, at)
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

/** One dot as it is drawn, whether or not its message is loaded. */
export interface TimelineDot {
  /**
   * What the dot is known by. The transcript's name for the message wherever it has one: by the item's id a message
   * would become another one on being loaded, and a line picked out in the list would be lost to the page it came with.
   */
  name: string
  said: Pick<UserItem, 'tokens' | 'quotes'>
  /** Which of the conversation's messages it is, or undefined when nobody counted. */
  number: number | undefined
  loaded: boolean
  pinned: boolean
}

/**
 * Every dot of the conversation, the messages still on disk above the loaded ones.
 *
 * The loaded ones are numbered on from the [above] counted over them, and never from less than the last number
 * given to one of those: a message the feed draws and the IDE did not count takes one off that count as its page
 * arrives (see lessAbove in build.ts), and two dots would stand under one number.
 */
export const timelineDots = (
  unloaded: readonly UnloadedPrompt[],
  prompts: readonly TimelinePrompt[],
  above: number | undefined,
): TimelineDot[] => {
  const from = above === undefined ? undefined : Math.max(above, unloaded.at(-1)?.number ?? 0)

  return [
    ...unloaded.map((prompt) => ({
      name: prompt.uuid,
      said: prompt,
      number: prompt.number,
      loaded: false,
      pinned: false,
    })),
    ...prompts.map(({ item, promptPinned, replyPinned }, index) => ({
      name: item.uuid ?? item.id,
      said: item,
      number: from === undefined ? undefined : from + index + 1,
      loaded: true,
      pinned: promptPinned || replyPinned,
    })),
  ]
}

/**
 * Whether there are messages above the first dot that nobody named - [midway] through a conversation with [above] of
 * them counted and [named] of those known. Nobody having counted is reason enough to think so.
 *
 * Fewer counted than named is not: a rare message the feed draws and the IDE does not count takes one off the count
 * as its page arrives (see lessAbove in build.ts), and every message left above still has its dot.
 */
export const namelessAbove = (midway: boolean, above: number | undefined, named: number): boolean =>
  midway && (above === undefined || above > named)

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

/** A message still on disk that was picked by its dot. */
export interface TimelineSeek {
  uuid: string
  /** How many pages have been asked for on the way to it. */
  pages: number
  /** How many answers there had been when the last of them was asked for - see PanelState.earlierPages. */
  answered: number
}

/**
 * How many pages one pick may bring in - as many as a jump to a search hit may (see JUMP_PAGE_LIMIT in App.tsx), and
 * for its reason: the feed is drawn whole. Picked again, the message is sought on from where this one stopped.
 */
const SEEK_PAGE_LIMIT = 40

/**
 * What to do about a picked message once the request for a page is over: go to it, as an index into the loaded
 * prompts, ask for one more page, or stop.
 *
 * It stops at a message that is in neither list any more - rewound away, cleared, or never drawn - and not only at
 * the conversation's beginning: nothing further up would be it. And at a request nobody [answers]: asked again and
 * again, the dot went on pulsing for ten minutes over an IDE that had nothing to say.
 */
export const sought = (
  prompts: readonly TimelinePrompt[],
  unloaded: readonly UnloadedPrompt[],
  { uuid, pages, answered }: TimelineSeek,
  answers: number,
): number | 'more' | 'stop' => {
  const at = prompts.findIndex((prompt) => prompt.item.uuid === uuid)
  if (at >= 0) return at
  if (answers === answered || pages >= SEEK_PAGE_LIMIT) return 'stop'
  return unloaded.some((prompt) => prompt.uuid === uuid) ? 'more' : 'stop'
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

/** One line standing for a message in the timeline's list. */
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
 * A message as one line of the list: what was typed, the chips in it by their captions, on one line.
 *
 * The quotes over a message are left out while there is anything else to show - they are the agent's words, and
 * what one recognises a message by is one's own.
 */
export const promptExcerpt = (item: Pick<UserItem, 'tokens' | 'quotes'>): PromptExcerpt => {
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
    return { text: oneLine(chipLabel(attachments[0])), attachment: attachments[0].kind, more: attachments.length - 1 }
  }

  return { text: oneLine(said ? text : item.quotes.join(' ')) }
}

/** A message in the list: its place among the dots, what it says, and where the words looked for stand in that. */
export interface TimelineLine {
  index: number
  excerpt: PromptExcerpt
  spans: readonly [start: number, end: number][]
}

const NO_SPANS: TimelineLine['spans'] = []

/** The lines the list holds: all of them, or the ones with every word of the [query] in them (see wordsIn). */
export const timelineLines = (excerpts: readonly PromptExcerpt[], query: string): TimelineLine[] =>
  excerpts.flatMap((excerpt, index) => {
    const spans = wordsIn(excerpt.text, query)
    return spans ? [{ index, excerpt, spans }] : []
  })

/**
 * Where the words of the [query] stand in a text, or undefined when one of them is not there at all.
 *
 * In any order and anywhere, the middle of a word included: this narrows down a list one is looking at, letter by
 * letter, and is not the panel's search over conversations (see searchText.ts). It folds the way that one does, but
 * one character at a time, because a folded text may be shorter than the text it came from and the places have to be
 * the text's own - and puts together again what the folding took apart: a Korean syllable came out as its letters,
 * and was found by the first of them.
 */
export const wordsIn = (text: string, query: string): TimelineLine['spans'] | undefined => {
  const words = foldWord(query).normalize('NFC').split(/\s+/).filter(Boolean)
  if (words.length === 0) return NO_SPANS

  let folded = ''
  /** Where each folded character came from, and at the end the length of the text itself. */
  const from: number[] = []
  let at = 0
  for (const char of text) {
    const plain = foldWord(char).normalize('NFC')
    folded += plain
    for (let index = 0; index < plain.length; index += 1) from.push(at)
    at += char.length
  }
  from.push(at)

  const spans: [number, number][] = []
  for (const word of words) {
    let found = folded.indexOf(word)
    if (found < 0) return undefined
    for (; found >= 0; found = folded.indexOf(word, found + word.length)) {
      spans.push([from[found]!, from[found + word.length]!])
    }
  }

  return joined(spans)
}

/** Stretches that overlap or meet, as one: words looked for may share a part of what they were found in. */
const joined = (spans: [number, number][]): [number, number][] =>
  spans
    .sort((left, right) => left[0] - right[0])
    .reduce<[number, number][]>((kept, [start, end]) => {
      const last = kept.at(-1)
      if (last && start <= last[1]) last[1] = Math.max(last[1], end)
      else kept.push([start, end])
      return kept
    }, [])

/**
 * Composed as well: a file's name from macOS may come with its Korean syllables taken apart, and wordsIn, which folds
 * one character at a time, would never find them.
 */
const oneLine = (text: string): string => {
  const line = text.normalize('NFC').replace(/\s+/g, ' ').trim()
  return line.length > EXCERPT_CHARS ? `${line.slice(0, EXCERPT_CHARS)}…` : line
}
