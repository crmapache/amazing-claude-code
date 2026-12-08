import { describe, expect, it } from 'vitest'
import { PIN_LIMIT, entryKey, isPinnable, isPinned, pinHint, pinLine, pinnedRows, restoredPins, savedPins, togglePin } from './pins'
import type { SavedPin } from './pins'
import type { FeedRowItem, TextItem, UserItem } from './types'

const sent = (id: string, text: string, extra: Partial<UserItem> = {}): UserItem => ({
  id,
  kind: 'user',
  time: '19:05',
  tokens: [{ kind: 'text', value: text }],
  quotes: [],
  ...extra,
})

const answered = (id: string, text: string, extra: Partial<TextItem> = {}): TextItem => ({
  id,
  kind: 'text',
  paragraphs: [{ parts: [{ text }] }],
  source: text,
  ...extra,
})

describe('what can be pinned', () => {
  it('takes a message and an answer and nothing else', () => {
    expect(isPinnable(sent('user-1', 'hi'))).toBe(true)
    expect(isPinnable(answered('i-2', 'there'))).toBe(true)
    expect(isPinnable({ id: 'i-3', kind: 'think', thoughts: ['hm'], pending: false })).toBe(false)
  })
})

describe('pinning and unpinning', () => {
  it('pins, and pins the same one off again', () => {
    expect(togglePin([], 'user-1')).toEqual(['user-1'])
    expect(togglePin(['user-1', 'i-2'], 'user-1')).toEqual(['i-2'])
  })

  /**
   * A fourth is refused rather than let in over the oldest: a pin is a mark somebody put there on purpose,
   * and dropping one of three to make room throws away exactly that. Nothing about it is a surprise - the
   * buttons of everything unpinned are dead by then, and their hint asks for one to be taken off first.
   */
  it('takes no fourth, and hands back the very same list', () => {
    const full = ['a', 'b', 'c']
    expect(full).toHaveLength(PIN_LIMIT)
    expect(togglePin(full, 'd')).toBe(full)
  })

  /** Unpinning still works with the strip full - otherwise there would be no way out of it at all. */
  it('lets one go even when the strip is full', () => {
    expect(togglePin(['a', 'b', 'c'], 'b')).toEqual(['a', 'c'])
  })

  /**
   * A pin brought back from disk names its message by the transcript's name, while the card's button asks by
   * the row's number: the press has to find the pin under the other name, or it would put up a second one.
   */
  it('takes off a pin that names the message by the transcript name', () => {
    const item = sent('user-1', 'hi', { uuid: 'u-1' })

    expect(isPinned(['u-1'], item)).toBe(true)
    expect(togglePin(['u-1'], 'user-1', item)).toEqual([])
  })
})

describe('the strip', () => {
  const rows: FeedRowItem[] = [sent('user-1', 'first'), answered('i-2', 'second'), sent('user-3', 'third')]

  it('stands in the order of the conversation, not of the pinning', () => {
    expect(pinnedRows(rows, ['user-3', 'user-1']).map(entryKey)).toEqual(['user-1', 'user-3'])
  })

  /** A conversation cleared, a journal replayed afresh: the pin names a row that is not there any more. */
  it('drops a pin whose row has left the feed', () => {
    expect(pinnedRows(rows, ['user-1', 'gone'])).toHaveLength(1)
  })

  it('is empty when nothing is pinned', () => {
    expect(pinnedRows(rows, [])).toEqual([])
  })

  /**
   * A tab comes back with the end of its conversation: a pin on something said earlier has no row yet, and
   * stands on its remembered line, above all that is loaded - it is older than all of it.
   */
  it('keeps a pin from disk on its line until its row is loaded, above the rest', () => {
    const named: FeedRowItem[] = [sent('user-1', 'first', { uuid: 'u-1' }), answered('i-2', 'second', { uuid: 'u-2' })]
    const saved: SavedPin[] = [
      { uuid: 'u-2', who: 'claude', line: 'second' },
      { uuid: 'u-0', who: 'you', line: 'long ago' },
    ]

    expect(pinnedRows(named, ['u-2', 'u-0'], saved).map(entryKey)).toEqual(['u-0', 'i-2'])
  })
})

describe('the pins the IDE keeps', () => {
  /**
   * By the transcript's name, which a restart does not change, and with the line the strip shows while the
   * message is above what is loaded.
   */
  it('names each message the way the transcript does, with its line', () => {
    const items = [sent('user-1', 'fix the build', { uuid: 'u-1' }), answered('i-2', 'Done.', { uuid: 'u-2' })]

    expect(savedPins(items, ['i-2', 'user-1'], [])).toEqual([
      { uuid: 'u-2', who: 'claude', line: 'Done.' },
      { uuid: 'u-1', who: 'you', line: 'fix the build' },
    ])
  })

  /** An answer still being printed has no name yet: it is kept the moment the event finishing it names it. */
  it('leaves out a pin whose message has no name yet', () => {
    expect(savedPins([sent('user-1', 'hi')], ['user-1', 'i-9'], [])).toEqual([])
  })

  it('keeps a pin from disk whose message is not loaded as it came', () => {
    const away: SavedPin = { uuid: 'u-0', who: 'auto', line: 'carry on' }
    expect(savedPins([], ['u-0'], [away])).toEqual([away])
  })

  /** Written by another version of the panel, maybe a newer one: what does not read is left out alone. */
  it('checks what comes back rather than trusting it', () => {
    const raw = [{ uuid: 'u-1', who: 'you', line: 'a' }, { uuid: 7 }, 'nonsense', { uuid: 'u-2', who: 'robot', line: 'b' }]

    expect(restoredPins(raw)).toEqual([
      { uuid: 'u-1', who: 'you', line: 'a' },
      { uuid: 'u-2', who: 'claude', line: 'b' },
    ])
    expect(restoredPins('nonsense')).toEqual([])
  })
})

describe('what a pinned message shows', () => {
  it('puts a sent message on a single line, chips wearing their captions', () => {
    const item = sent('user-1', 'put the logos in ', {
      tokens: [
        { kind: 'text', value: 'the logos\nfrom ' },
        { kind: 'chip', chip: { kind: 'file', value: '/Users/max/Downloads/export/logo.svg' } },
      ],
    })

    expect(pinLine(item)).toBe('the logos from logo.svg')
  })

  it('keeps the quote a message was asked over', () => {
    const item = sent('user-1', 'but why?', { quotes: ['the build is green'] })
    expect(pinLine(item)).toBe('> the build is green but why?')
  })

  it('reads an answer as plain text', () => {
    expect(pinLine(answered('i-2', 'The logo is two slanted bars.'))).toBe('The logo is two slanted bars.')
  })

  /**
   * One element draws every hint in the panel and it is 220 pixels wide: text that gets past here unfolds
   * into a strip down the whole window with no way to scroll it (see chipTitle and tooltip.module.css).
   */
  it('cuts both the line and the hint, however much was pasted', () => {
    const item = answered('i-2', Array.from({ length: 400 }, (_, at) => `line ${at}`).join('\n'))

    expect(pinLine(item).length).toBeLessThan(220)
    expect(pinLine(item).endsWith('…')).toBe(true)
    expect(pinHint(item).split('\n').length).toBeLessThanOrEqual(6)
  })
})
