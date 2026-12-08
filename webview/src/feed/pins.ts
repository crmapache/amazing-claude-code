import { paragraphsText } from './markdown'
import { chipLabel, hintPreview } from './reference'
import type { FeedItem, FeedRowItem, TextItem, UserItem } from './types'

/**
 * The messages pinned to the top of a conversation - what the strip above the feed is built from.
 *
 * The rules live here rather than in the components because they break silently: a pin that resolves to
 * the wrong row jumps somewhere plausible and wrong, and a preview that keeps the whole of a hundred
 * kilobyte paste is a hover hint the width of the window (see chipTitle for that same lesson).
 */

/**
 * How many pins the strip holds.
 *
 * Three lines is the most that can stand over a feed without becoming a second feed: past that the thing
 * meant to help one read the conversation starts taking the room the conversation is read in.
 *
 * A fourth is refused rather than let in over the oldest: a pin is a mark somebody put there on purpose,
 * and quietly dropping one of three to make room throws away exactly that. The panel says so before the
 * press instead - the buttons of everything not yet pinned go dead and their hint asks for a pin to be
 * taken off first (see PinButton).
 */
export const PIN_LIMIT = 3

/**
 * What can be pinned: a message of one's own and the agent's answer, and nothing else.
 *
 * Everything else in the feed is machinery - a call, a thought, a turn's outcome - and machinery is
 * looked at while it runs rather than come back to. What one comes back to is the errand that was given
 * and the answer that was got.
 */
export type PinnedItem = UserItem | TextItem

export const isPinnable = (item: FeedItem): item is PinnedItem => item.kind === 'user' || item.kind === 'text'

/**
 * A pin as the IDE keeps it across a restart (see TabMemory on the plugin's side): the transcript's name for
 * the message, and what the strip shows of it while that message is not in the feed.
 *
 * By the transcript's name rather than by the row's number, because the numbers start over every time a feed
 * is built afresh, and a restart builds every feed afresh. The name is the one the CLI files the line under -
 * for a message of one's own the very name the panel gave it on Send (see newMessageUuid), for an answer the
 * event's own - so a conversation read back off the disk carries it on the same rows.
 *
 * The line travels too because a tab comes back holding only the end of its conversation (see
 * ClaudeHistory.opening): a pin on something said earlier has no row to be drawn from until the pages above
 * are loaded, and a strip that silently held two pins out of three would read as a pin lost.
 */
export interface SavedPin {
  uuid: string
  who: 'you' | 'auto' | 'claude'
  line: string
}

/**
 * A line of the strip: a row of the feed, or a pin that came back from disk and whose message is above
 * what is loaded (see SavedPin).
 */
export type PinnedEntry = PinnedItem | (SavedPin & { kind: 'away' })

/**
 * Whether a pin names this message.
 *
 * A pin is the row's number in the feed when it was put up here, and the transcript's name when it came back
 * from disk - and it has to answer to both. The number is all an answer still being printed has (see
 * streamingId); the name is all a pin brought back by the IDE has, the numbers of the feed it was put up in
 * being gone.
 */
const names = (pin: string, item: PinnedItem): boolean => pin === item.id || (item.uuid !== undefined && pin === item.uuid)

/** The pin that names this message, if one does. */
const pinOf = (pins: readonly string[], item: PinnedItem): string | undefined => pins.find((pin) => names(pin, item))

export const isPinned = (pins: readonly string[], item: FeedItem): boolean =>
  isPinnable(item) && pinOf(pins, item) !== undefined

/**
 * Pin or unpin: [id] is the row's number in the feed, or a pin's own key when it is taken off from the strip,
 * and [item] the message the number names, when the feed holds it - the pin on it may be under its other name.
 *
 * A full strip takes nothing new, and the same array comes back: the buttons are dead by then anyway (see
 * PinButton), and the rule lives here rather than only in them because it is the one that decides what a
 * pin is worth - a mark that stays until it is taken off, not the last three things touched.
 *
 * What the strip shows is the order of the conversation itself (see pinnedRows), not the order kept here:
 * three pins read as a small table of contents only while they stand in the order they were said in.
 */
export const togglePin = (pins: readonly string[], id: string, item?: PinnedItem): readonly string[] => {
  const held = item ? pinOf(pins, item) : pins.find((pin) => pin === id)
  if (held !== undefined) return pins.filter((pin) => pin !== held)
  // The very same array when there is no room: the reducer above compares it and leaves the state alone.
  return pins.length >= PIN_LIMIT ? pins : [...pins, id]
}

/**
 * The pinned rows, in the order they stand in the conversation.
 *
 * Resolved against the feed rather than remembered as text: a pin that names a row no longer there - a
 * conversation cleared, a message rewound away - simply drops out of the strip instead of leading somewhere
 * that no longer exists.
 *
 * The one exception is a pin brought back from disk whose row is not loaded yet ([saved]): it stands on its
 * remembered line, ABOVE everything loaded - a tab comes back with the end of its conversation, so what is
 * not loaded is older than all of it.
 */
export const pinnedRows = (
  rows: readonly FeedRowItem[],
  pins: readonly string[],
  saved: readonly SavedPin[] = [],
): PinnedEntry[] => {
  if (pins.length === 0) return []

  const loaded = rows.filter((item): item is PinnedItem => isPinnable(item) && pinOf(pins, item) !== undefined)
  const away = saved.filter((pin) => pins.includes(pin.uuid) && !loaded.some((item) => item.uuid === pin.uuid))
  return [...away.map((pin) => ({ ...pin, kind: 'away' as const })), ...loaded]
}

/** The key a line of the strip goes by - what jumping to it and unpinning it are asked with. */
export const entryKey = (entry: PinnedEntry): string => (entry.kind === 'away' ? entry.uuid : entry.id)

/**
 * The pins as the IDE keeps them (see SavedPin), read off the feed as it stands.
 *
 * A pin whose row carries no name yet is left out: an answer still being printed is named by the event that
 * finishes it, and it is kept from that moment on. Read over [items] rather than over the rows for exactly
 * that reason - the row of a printing answer is not in them, and it has no name to be kept by.
 */
export const savedPins = (
  items: readonly FeedItem[],
  pins: readonly string[],
  saved: readonly SavedPin[],
): SavedPin[] =>
  pins.flatMap((pin): SavedPin[] => {
    const item = items.find((one): one is PinnedItem => isPinnable(one) && names(pin, one))
    if (item?.uuid) return [{ uuid: item.uuid, who: whoSaid(item), line: pinLine(item) }]

    const away = item ? undefined : saved.find((one) => one.uuid === pin)
    return away ? [away] : []
  })

/**
 * Pins handed back by the IDE, checked rather than trusted: they were written by another version of the
 * panel, maybe a newer one. One that does not read is left out rather than taking the others with it.
 */
export const restoredPins = (raw: unknown): SavedPin[] =>
  (Array.isArray(raw) ? raw : [])
    .flatMap((one): SavedPin[] => {
      if (typeof one !== 'object' || one === null) return []

      const { uuid, who, line } = one as Record<string, unknown>
      if (typeof uuid !== 'string' || !uuid || typeof line !== 'string') return []
      return [{ uuid, who: who === 'you' || who === 'auto' ? who : 'claude', line: line.slice(0, PIN_LINE_CHARS + 1) }]
    })
    .slice(0, PIN_LIMIT)

/** Who said a pinned message, by the word over its line in the strip. */
const whoSaid = (item: PinnedItem): SavedPin['who'] => {
  if (item.kind === 'text') return 'claude'
  return item.auto ? 'auto' : 'you'
}

/**
 * A sent message as plain text - the chips wearing the captions they wear on screen rather than the paths
 * the agent was handed (see clipboardText for the other side of that choice). This is a reminder of what
 * was said, and a reminder has to look like what one saw.
 */
const sentText = (item: UserItem): string =>
  [
    ...item.quotes.map((quote) => `> ${quote}`),
    item.tokens.map((token) => (token.kind === 'text' ? token.value : chipLabel(token.chip))).join(''),
  ]
    .filter((part) => part.trim() !== '')
    .join('\n')

const pinText = (item: PinnedItem): string =>
  item.kind === 'text' ? paragraphsText(item.paragraphs) : sentText(item)

/**
 * How much of a pinned message reaches the strip.
 *
 * The visible cut is the browser's own (one line, an ellipsis at the end - see .pinText), and it follows
 * the panel's width the way no count of characters could. This is the guard under it: what goes into the
 * DOM is a line rather than the hundred kilobytes somebody pasted, and the strip is rebuilt on every
 * chunk of an answer printing below it.
 */
const PIN_LINE_CHARS = 200

/**
 * The pinned message on one line: whitespace collapsed, and only as much of it as a line can want. A pin
 * brought back from disk has nothing but its line (see SavedPin).
 */
export const pinLine = (entry: PinnedEntry): string => {
  if (entry.kind === 'away') return entry.line

  const text = pinText(entry).replace(/\s+/g, ' ').trim()
  return text.length > PIN_LINE_CHARS ? `${text.slice(0, PIN_LINE_CHARS)}…` : text
}

/**
 * The same message on hover - the first few lines of it, cut exactly as a chip's hint is.
 *
 * Not the whole text, and the rule is the panel's rather than this strip's: one element draws every hint
 * in the panel, 220 pixels wide, and text that gets past the source unfolds into a strip down the whole
 * window with no way to scroll it (see chipTitle and tooltip.module.css).
 */
export const pinHint = (entry: PinnedEntry): string => hintPreview(entry.kind === 'away' ? entry.line : pinText(entry))
