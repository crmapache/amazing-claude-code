import { describe, expect, it } from 'vitest'
import type { AgentEvent } from '../protocol'
import { promptsBefore, reducePanel, unloadedBefore } from './build'
import { initialPanelState, type PanelAction, type PanelState } from './panelState'
import {
  activePrompt,
  chevronStep,
  countPrompts,
  landing,
  namelessAbove,
  promptExcerpt,
  samePrompts,
  sought,
  timelineCapacity,
  timelineDots,
  timelineLines,
  timelinePrompts,
  timelineWindow,
  turnWheel,
  unloadedPrompt,
  wordsIn,
  type WheelTurn,
} from './timeline'
import type { Chip, TextItem, UserItem, UserToken } from './types'

const sent = (id: string, extra: Partial<UserItem> = {}): UserItem => ({
  id,
  kind: 'user',
  time: '19:05',
  tokens: [{ kind: 'text', value: id }],
  quotes: [],
  ...extra,
})

const answered = (id: string, extra: Partial<TextItem> = {}): TextItem => ({
  id,
  kind: 'text',
  paragraphs: [{ parts: [{ text: id }] }],
  source: id,
  ...extra,
})

describe('what has a dot', () => {
  it('is a message that started an exchange, and nothing else', () => {
    const items = [
      sent('a'),
      answered('b'),
      sent('written into the running turn', { steering: true }),
      sent('carry on', { auto: 'limit' }),
      sent('c'),
    ]

    expect(timelinePrompts(items, []).map((prompt) => prompt.item.id)).toEqual(['a', 'c'])
    expect(countPrompts(items)).toBe(2)
  })
})

describe('a pin on the timeline', () => {
  const marks = (pins: string[], items = [sent('a'), answered('b'), answered('c'), sent('d'), answered('e')]) =>
    timelinePrompts(items, pins).map(({ item, promptPinned, replyPinned }) => [item.id, promptPinned, replyPinned])

  it('marks the message itself, or the one its answer belongs to', () => {
    expect(marks(['a'])).toEqual([['a', true, false], ['d', false, false]])
    expect(marks(['e'])).toEqual([['a', false, false], ['d', false, true]])
  })

  it('marks one dot for the whole of an exchange', () => {
    expect(marks(['a', 'b', 'c'])).toEqual([['a', true, true], ['d', false, false]])
  })

  it('finds a pin brought back from disk by the name of its message', () => {
    expect(marks(['u-9'], [sent('a'), answered('b', { uuid: 'u-9' })])).toEqual([['a', false, true]])
  })

  /** It is not in the feed yet, and is pinned by the name it will take there. */
  it('marks the last message while the answer to it is being printed', () => {
    const items = [sent('a'), answered('b'), sent('d')]
    const replies = (pins: string[], streamingId?: string) =>
      timelinePrompts(items, pins, streamingId).map((prompt) => prompt.replyPinned)

    expect(replies(['e'], 'e')).toEqual([false, true])
    expect(replies(['b'], 'e')).toEqual([true, false])
    expect(replies(['e'])).toEqual([false, false])
    expect(timelinePrompts([], ['e'], 'e')).toEqual([])
  })

  /** A page is cut by size and may begin in the middle of an answer. */
  it('marks nothing for an answer whose message is not loaded', () => {
    expect(marks(['b'], [answered('b'), sent('d')])).toEqual([['d', false, false]])
  })
})

/** What keeps the whole timeline still while an answer is being printed. */
describe('two lists of dots', () => {
  const asked = sent('a')

  it('are the same while only an answer has grown', () => {
    const before = timelinePrompts([asked, answered('b')], [])
    expect(samePrompts(before, timelinePrompts([asked, answered('b', { source: 'longer' })], []))).toBe(true)
  })

  it('differ by a message, by a changed one and by a pin', () => {
    const before = timelinePrompts([asked, answered('b')], [])
    expect(samePrompts(before, timelinePrompts([asked, sent('c')], []))).toBe(false)
    expect(samePrompts(before, timelinePrompts([sent('a')], []))).toBe(false)
    expect(samePrompts(before, timelinePrompts([asked, answered('b')], ['b']))).toBe(false)
  })
})

describe('the room for dots', () => {
  it('is the whole height while everything fits', () => {
    expect(timelineCapacity(300, 30, 10, false)).toBe(10)
    expect(timelineCapacity(300, 30, 0, false)).toBe(10)
  })

  it('gives a row at each end to the chevrons once something is left out', () => {
    expect(timelineCapacity(300, 30, 11, false)).toBe(8)
    expect(timelineCapacity(300, 30, 3, true)).toBe(8)
  })

  it('is nothing, rather than less, in a feed too low for a dot', () => {
    expect(timelineCapacity(40, 30, 5, false)).toBe(0)
    expect(timelineCapacity(0, 30, 5, true)).toBe(0)
  })
})

describe('the window of dots', () => {
  /** By the numbers a person sees, from one: which dots are shown around the active prompt. */
  const shown = (active: number, count = 100, capacity = 21) => {
    const { start, end } = timelineWindow(count, capacity, active - 1)
    return [start + 1, end]
  }

  it.each([
    [100, 80, 100],
    [95, 80, 100],
    [90, 80, 100],
    [89, 79, 99],
    [50, 40, 60],
    [12, 2, 22],
    [11, 1, 21],
    [10, 1, 21],
    [5, 1, 21],
    [1, 1, 21],
  ])('around prompt %i of a hundred is %i to %i', (active, first, last) => {
    expect(shown(active)).toEqual([first, last])
  })

  it('is everything when everything fits', () => {
    expect(shown(3, 5)).toEqual([1, 5])
    expect(shown(21, 21)).toEqual([1, 21])
  })

  it('is empty without prompts and without room', () => {
    expect(timelineWindow(0, 21, 0)).toEqual({ start: 0, end: 0 })
    expect(timelineWindow(5, 0, 4)).toMatchObject({ start: 4, end: 4 })
  })
})

describe('the prompt being read', () => {
  const tops = [-900, 120, 480, 700]
  const at = (line: number, place: { atTop?: boolean; atBottom?: boolean } = {}, list = tops) =>
    activePrompt(list.length, (index) => list[index], { line, atTop: false, atBottom: false, ...place })

  it('is the last one whose top has reached the line', () => {
    expect(at(200)).toBe(1)
    expect(at(479)).toBe(2)
    expect(at(-100)).toBe(0)
  })

  it('stays the one brought to the line when the browser rounds the scroll', () => {
    expect(at(119.4)).toBe(1)
  })

  it('is the first loaded one above them all', () => {
    expect(at(-2000)).toBe(0)
  })

  it('is the first at the top and the last at the bottom, wherever the line falls', () => {
    expect(at(600, { atTop: true })).toBe(0)
    expect(at(0, { atBottom: true })).toBe(3)
  })

  it('is the last when the whole conversation fits on the screen', () => {
    expect(at(200, { atTop: true, atBottom: true })).toBe(3)
  })

  it('is nobody in an empty feed', () => {
    expect(at(200, { atBottom: true }, [])).toBeUndefined()
  })

  it('is found by halving, not by walking', () => {
    let measured = 0
    const found = activePrompt(
      1000,
      (index) => {
        measured += 1
        return index * 100
      },
      { line: 50_000, atTop: false, atBottom: false },
    )

    expect(found).toBe(500)
    expect(measured).toBeLessThan(15)
  })
})

describe('a chevron', () => {
  it('walks half of the dots on screen, and never less than one', () => {
    expect(chevronStep(20)).toBe(10)
    expect(chevronStep(5)).toBe(2)
    expect(chevronStep(1)).toBe(1)
  })
})

describe('a walk past the loaded part', () => {
  const loaded = (...ids: string[]) => timelinePrompts(ids.map((id) => sent(id)), [])

  it('ends where it was going once the page is here', () => {
    expect(landing(loaded('a', 'b', 'c', 'd'), { first: 'd', short: 1 })).toBe(2)
    expect(landing(loaded('a', 'b', 'c', 'd'), { first: 'd', short: 3 })).toBe(0)
  })

  it('stops at the oldest message that came when the page fell short', () => {
    expect(landing(loaded('a', 'b', 'c'), { first: 'c', short: 7 })).toBe(0)
  })

  it('goes nowhere when no message came, or another conversation did', () => {
    expect(landing(loaded('c', 'd'), { first: 'c', short: 1 })).toBeUndefined()
    expect(landing(loaded('x', 'y'), { first: 'c', short: 1 })).toBeUndefined()
    expect(landing([], { first: 'c', short: 1 })).toBeUndefined()
  })

  it('counts from the end of what came when nothing was loaded to walk from', () => {
    expect(landing(loaded('a', 'b', 'c'), { first: undefined, short: 1 })).toBe(2)
    expect(landing(loaded('a', 'b', 'c'), { first: undefined, short: 7 })).toBe(0)
    expect(landing([], { first: undefined, short: 1 })).toBeUndefined()
  })
})

describe('a message still on disk', () => {
  const unloaded = [unloadedPrompt(['u1', 'first']), unloadedPrompt(['u2', 'second'])]
  const prompts = timelinePrompts([sent('i1', { uuid: 'u3' }), sent('i2')], ['i2'])

  /** A loaded one keeps that name: a line picked out in the list is the same line once its page is here. */
  it('has a dot over the loaded ones, by the name the transcript keeps it under', () => {
    expect(timelineDots(unloaded, prompts, 2).map(({ name, loaded, pinned }) => [name, loaded, pinned])).toEqual([
      ['u1', false, false],
      ['u2', false, false],
      ['u3', true, false],
      ['i2', true, true],
    ])
  })

  /** The third was not named - it had no words to show - and is counted all the same: the numbers step over it. */
  it('is numbered by the IDE, and the loaded ones go on from the count', () => {
    const numbers = (above: number | undefined, ...named: [string, string, number?][]) =>
      timelineDots(named.map(unloadedPrompt), prompts, above).map(({ number }) => number)

    expect(numbers(4, ['u1', '', 1], ['u2', '', 2], ['u4', '', 4])).toEqual([1, 2, 4, 5, 6])
    expect(numbers(undefined, ['u1', ''], ['u2', ''])).toEqual([undefined, undefined, undefined, undefined])
  })

  /** A message the IDE did not count took one off the count as it was loaded: 4 and 4 would stand side by side. */
  it('never shares its number with a loaded one', () => {
    const named = [unloadedPrompt(['u3', '', 3]), unloadedPrompt(['u4', '', 4])]
    expect(timelineDots(named, prompts, 3).map(({ number }) => number)).toEqual([3, 4, 5, 6])
  })

  /** The words arrive as the string the transcript keeps, and are drawn as the message itself will be. */
  it('is read like a message out of the history', () => {
    expect(promptExcerpt(unloadedPrompt(['u1', '[Image #1] @src/feed/build.ts']))).toMatchObject({ attachment: 'img', more: 1 })
    expect(promptExcerpt(unloadedPrompt(['u1', 'look at @src/feed/build.ts']))).toEqual({ text: 'look at build.ts' })
  })

  it('is gone to once it is loaded, be it with the last page allowed', () => {
    expect(sought(prompts, unloaded, { uuid: 'u3', pages: 1, answered: 0 }, 1)).toBe(0)
    expect(sought(prompts, unloaded, { uuid: 'u3', pages: 40, answered: 5 }, 5)).toBe(0)
  })

  it('is asked for page after page while it is above, but not without end', () => {
    expect(sought(prompts, unloaded, { uuid: 'u1', pages: 1, answered: 0 }, 1)).toBe('more')
    expect(sought(prompts, unloaded, { uuid: 'u1', pages: 40, answered: 39 }, 40)).toBe('stop')
  })

  /** The IDE has said nothing for as long as one waits for it (see useEarlierPages): it will not say more to a repeat. */
  it('is given up when a request ends with no answer', () => {
    expect(sought(prompts, unloaded, { uuid: 'u1', pages: 3, answered: 2 }, 2)).toBe('stop')
  })

  /** Rewound away, cleared, or never drawn at all: no page further up holds it. */
  it('is not looked for once it is in neither place', () => {
    expect(sought(prompts, unloaded, { uuid: 'gone', pages: 1, answered: 0 }, 1)).toBe('stop')
    expect(sought(prompts, [], { uuid: 'u1', pages: 1, answered: 0 }, 1)).toBe('stop')
  })
})

describe('looking for a message in the list', () => {
  const cut = (text: string, query: string) => wordsIn(text, query)?.map(([start, end]) => text.slice(start, end))

  it('keeps every message while nothing is typed, and paints nothing', () => {
    const excerpts = [{ text: 'first' }, { text: 'second' }]
    expect(timelineLines(excerpts, '  ').map(({ index, spans }) => [index, spans])).toEqual([[0, []], [1, []]])
  })

  it('keeps the ones that hold every word, each at its place among the dots', () => {
    const excerpts = [{ text: 'the fiscal printer' }, { text: 'the tax' }, { text: 'a printer, fiscal or not' }]
    expect(timelineLines(excerpts, 'printer fiscal').map(({ index }) => index)).toEqual([0, 2])
  })

  it('finds a word by any part of it, everywhere it stands', () => {
    expect(cut('Print the printer', 'rint')).toEqual(['rint', 'rint'])
  })

  /** Folded, the text is not as long as it was: a mark written on its own goes. */
  it('looks past case and accents, and cuts the text where the word is', () => {
    expect(cut('¿Qué pasó con la IMPRESIÓN?', 'impresion que')).toEqual(['Qué', 'IMPRESIÓN'])
    expect(cut('İstanbul, cafe\u0301 now', 'cafe')).toEqual(['cafe\u0301'])
    expect(cut('всё ещё', 'все')).toEqual(['всё'])
  })

  it('paints words that share a part of the text as one stretch', () => {
    expect(cut('printer', 'print printer')).toEqual(['printer'])
    expect(cut('the printer', 'print inter')).toEqual(['printer'])
    expect(cut('print out', 'out print')).toEqual(['print', 'out'])
  })

  /** Folding takes a syllable apart into its letters, and half of one is not a word somebody looked for. */
  it('takes a Korean syllable whole', () => {
    expect(cut('한글 테스트', '한')).toEqual(['한'])
    expect(cut('한글 테스트', '테스')).toEqual(['테스'])
    expect(wordsIn('한글 테스트', '하')).toBeUndefined()
  })

  /** A file attached on macOS may come with the syllables of its name taken apart already. */
  it('finds a Korean file name that arrived as separate letters', () => {
    const file = '@docs/보고서.md'.normalize('NFD')
    for (const said of [file, `open ${file}`]) {
      expect(cut(promptExcerpt(unloadedPrompt(['u1', said])).text, '보고')).toEqual(['보고'])
    }
  })
})

/** What the chevron over the dots stands for: with every message above in its own dot it would lead to none. */
describe('messages above the dots that nobody named', () => {
  it('are there when more were counted than named, or nobody counted', () => {
    expect(namelessAbove(true, 5, 4)).toBe(true)
    expect(namelessAbove(true, undefined, 4)).toBe(true)
  })

  it('are not when every one has its dot, or the beginning is loaded', () => {
    expect(namelessAbove(true, 4, 4)).toBe(false)
    expect(namelessAbove(true, 3, 4)).toBe(false)
    expect(namelessAbove(false, 0, 0)).toBe(false)
  })
})

describe('the wheel over the timeline', () => {
  /** The steps a run of events makes, each given as its delta and its moment. */
  const turned = (...events: [delta: number, at: number][]): number[] => {
    let turn: WheelTurn = { turned: 0, steppedAt: 0 }
    return events.map(([delta, at]) => {
      const next = turnWheel(turn, delta, at)
      turn = next.turn
      return next.step
    })
  }

  it('makes one step of one notch, however large', () => {
    expect(turned([100, 1000], [100, 1200], [-120, 1400], [900, 1600])).toEqual([1, 1, -1, 1])
  })

  it('adds up the small movements of a trackpad', () => {
    expect(turned([15, 1000], [15, 1016], [15, 1032], [15, 1200])).toEqual([0, 0, 1, 0])
  })

  it('starts over when the fingers turn back', () => {
    expect(turned([30, 1000], [-15, 1016], [-30, 1032])).toEqual([0, 0, -1])
  })

  it('does not race when a flick goes on by itself', () => {
    const flick = Array.from({ length: 30 }, (_, i): [number, number] => [60, 1000 + i * 16])
    expect(turned(...flick).filter(Boolean).length).toBeLessThanOrEqual(6)
  })

  it('is deaf to a sideways movement', () => {
    expect(turned([0, 1000], [0, 1100])).toEqual([0, 0])
  })
})

describe('a message as a line of the summary', () => {
  const chip = (kind: Chip['kind'], value: string, extra: Partial<Chip> = {}): UserToken => ({
    kind: 'chip',
    chip: { kind, value, ...extra },
  })
  const excerpt = (tokens: UserToken[], quotes: string[] = []) => promptExcerpt(sent('a', { tokens, quotes }))

  it('is what was typed, on one line', () => {
    expect(excerpt([{ kind: 'text', value: '  Fix\n\n\tthis   please ' }])).toEqual({ text: 'Fix this please' })
  })

  it('keeps a slash command and the chips among the words', () => {
    expect(excerpt([chip('cmd', 'review'), { kind: 'text', value: ' the ' }, chip('file', 'src/a/App.tsx')])).toEqual({
      text: '/review the App.tsx',
    })
  })

  it('is cut long before a paste reaches the page', () => {
    expect(excerpt([{ kind: 'text', value: 'x'.repeat(100_000) }]).text).toHaveLength(201)
  })

  it('names the first attachment of a message without a word in it', () => {
    expect(excerpt([chip('img', 'Image #1'), { kind: 'text', value: ' ' }, chip('file', 'docs/plan.md')])).toEqual({
      text: 'Image #1',
      attachment: 'img',
      more: 1,
    })
  })

  it('leaves the quotes out unless they are all there is', () => {
    expect(excerpt([{ kind: 'text', value: 'why?' }], ['because']).text).toBe('why?')
    expect(excerpt([], ['because']).text).toBe('because')
  })

  it('leaves out the question an answer is given to', () => {
    expect(
      excerpt([
        { kind: 'text', value: 'Which one?', echo: true },
        { kind: 'text', value: '\nThe second' },
      ]).text,
    ).toBe('The second')
  })
})

/**
 * How many messages stand above the first loaded one - what every number on the timeline is counted from. Checked
 * through the reducer, because that is where it can go wrong: the count is said once, and pages, clears and
 * rewinds all move what it is counted against.
 */
describe('the messages above the feed', () => {
  const feed = (actions: PanelAction[], from: PanelState = initialPanelState): PanelState =>
    actions.reduce((state, action) => reducePanel(state, action, 1_000), from)

  const asked = (uuid: string): AgentEvent =>
    ({ type: 'user', message: { content: [{ type: 'text', text: uuid }] }, uuid }) as AgentEvent
  const replayed = (uuid: string): PanelAction => ({ kind: 'agent', event: asked(uuid), replay: true })
  const typed = (uuid: string): PanelAction => ({
    kind: 'prompt',
    tokens: [{ kind: 'text', value: uuid }],
    quotes: [],
    uuid,
  })

  /** A hundred prompts, the last two of them loaded. */
  const opened = feed([
    replayed('u99'),
    replayed('u100'),
    { kind: 'replayFinished', cursor: 'u99', promptsAbove: 98 },
  ])

  it('are none in a conversation that began here', () => {
    expect(promptsBefore(initialPanelState)).toBe(0)
    expect(promptsBefore(feed([typed('u1')]))).toBe(0)
  })

  it('are what the end of the replay says', () => {
    expect(promptsBefore(opened)).toBe(98)
  })

  it('are the same when a message was sent before the replay ended', () => {
    const end: PanelAction = { kind: 'replayFinished', cursor: 'u99', promptsAbove: 98 }
    expect(promptsBefore(feed([replayed('u99'), replayed('u100'), typed('u101'), end]))).toBe(98)
  })

  it('are unknown when the replay itself has lost its beginning', () => {
    const lost: PanelAction = { kind: 'checkpoint', chip: 'EARLIER', target: '', targetKey: 'notKept' }
    const end: PanelAction = { kind: 'replayFinished', cursor: 'u99', promptsAbove: 98 }
    expect(promptsBefore(feed([lost, replayed('u100'), end]))).toBeUndefined()
  })

  it('do not change when another message is sent', () => {
    expect(promptsBefore(feed([typed('u101')], opened))).toBe(98)
  })

  it('go down by what every page brings, and are none at the beginning', () => {
    const paged = feed(
      [{ kind: 'historyPage', before: 'u99', cursor: 'u96', entries: [asked('u96'), asked('u97'), asked('u98')] }],
      opened,
    )
    expect(promptsBefore(paged)).toBe(95)

    const whole = feed([{ kind: 'historyPage', before: 'u96', entries: [asked('u95')] }], paged)
    expect(promptsBefore(whole)).toBe(0)
  })

  it('stay as they were under a page that was not applied', () => {
    const stale = feed([{ kind: 'historyPage', before: 'u404', cursor: 'u4', entries: [asked('u4')] }], opened)
    expect(promptsBefore(stale)).toBe(98)
  })

  it('are never fewer than none', () => {
    const miscounted = feed([replayed('u3'), { kind: 'replayFinished', cursor: 'u3', promptsAbove: 1 }])
    const page: PanelAction = { kind: 'historyPage', before: 'u3', cursor: 'u1', entries: [asked('u1'), asked('u2')] }
    expect(promptsBefore(feed([page], miscounted))).toBe(0)
  })

  it('are unknown when nobody counted, until the beginning is loaded', () => {
    const uncounted = feed([replayed('u5'), { kind: 'replayFinished', cursor: 'u5' }])
    expect(promptsBefore(uncounted)).toBeUndefined()

    const whole = feed([{ kind: 'historyPage', before: 'u5', entries: [asked('u4')] }], uncounted)
    expect(promptsBefore(whole)).toBe(0)
  })

  /** What came back from the terminal goes under the feed, and says nothing about what is over it. */
  it('are left alone by an end that names no boundary', () => {
    expect(promptsBefore(feed([replayed('u101'), { kind: 'replayFinished' }], opened))).toBe(98)
  })

  it('are none after a clear', () => {
    const event = { type: 'conversation_reset', new_conversation_id: 'c2' } as unknown as AgentEvent
    expect(promptsBefore(feed([{ kind: 'agent', event }], opened))).toBe(0)
  })

  describe('by name', () => {
    const named = (...uuids: string[]) => uuids.map((uuid): [string, string] => [uuid, `about ${uuid}`])
    const uuids = (state: PanelState) => unloadedBefore(state).map((prompt) => prompt.uuid)
    const lost: PanelAction = { kind: 'checkpoint', chip: 'EARLIER', target: '', targetKey: 'notKept' }

    /** Five prompts, the last one loaded. */
    const end: PanelAction = {
      kind: 'replayFinished',
      cursor: 'u5',
      promptsAbove: 4,
      unloadedPrompts: named('u1', 'u2', 'u3', 'u4'),
    }
    const reopened = feed([replayed('u5'), end])

    it('are what the end of the replay names, in words the summary can draw', () => {
      expect(uuids(reopened)).toEqual(['u1', 'u2', 'u3', 'u4'])
      expect(promptExcerpt(unloadedBefore(reopened)[0]!)).toEqual({ text: 'about u1' })
    })

    it('are unknown when the replay itself has lost its beginning', () => {
      expect(uuids(feed([lost, replayed('u5'), end]))).toEqual([])
    })

    it('are left alone by an end that names no boundary', () => {
      expect(uuids(feed([replayed('u6'), { kind: 'replayFinished' }], reopened))).toEqual(['u1', 'u2', 'u3', 'u4'])
    })

    /** u4 is one the IDE took for the person's and the feed does not draw: loaded or not, it has no row to go to. */
    it('go with the page that brings them, and with what the page did not draw', () => {
      const page: PanelAction = { kind: 'historyPage', before: 'u5', cursor: 'u3', entries: [asked('u3')] }
      expect(uuids(feed([page], reopened))).toEqual(['u1', 'u2'])
    })

    it('stay under a page with none of them, and under one that was not applied', () => {
      const answer = { type: 'assistant', uuid: 'a4', message: { content: [{ type: 'text', text: 'Done' }] } } as AgentEvent
      const empty = feed([{ kind: 'historyPage', before: 'u5', cursor: 'a4', entries: [answer] }], reopened)
      expect(unloadedBefore(empty)).toBe(unloadedBefore(reopened))

      const stale = feed([{ kind: 'historyPage', before: 'u404', cursor: 'u2', entries: [asked('u2')] }], reopened)
      expect(unloadedBefore(stale)).toBe(unloadedBefore(reopened))
    })

    it('are none at the beginning, whatever was named and never came', () => {
      expect(uuids(feed([{ kind: 'historyPage', before: 'u5', entries: [asked('u4')] }], reopened))).toEqual([])
    })

    it('are cut by a rewind to one of them, and gone after a rewind above them all', () => {
      expect(uuids(feed([{ kind: 'rewound', uuid: 'u3', all: true }], reopened))).toEqual(['u1', 'u2'])
      expect(uuids(feed([{ kind: 'rewound', uuid: 'u0', all: true }], reopened))).toEqual([])
      expect(uuids(feed([{ kind: 'rewound', uuid: 'u5' }], reopened))).toEqual(['u1', 'u2', 'u3', 'u4'])
    })

    /** What was cut at is the third of the conversation: two are left, wherever the feed begins. */
    it('are counted on after a rewind to one that has a number', () => {
      const numbered: PanelAction = { ...end, unloadedPrompts: [['u1', '', 1], ['u3', '', 3], ['u4', '', 4]] }
      const state = feed([replayed('u5'), numbered])

      expect(promptsBefore(feed([{ kind: 'rewound', uuid: 'u3', all: true }], state))).toBe(2)
      expect(promptsBefore(feed([{ kind: 'rewound', uuid: 'u0', all: true }], state))).toBeUndefined()
    })

    it('do not come back after a clear with a mark put over the feed later', () => {
      const event = { type: 'conversation_reset', new_conversation_id: 'c2' } as unknown as AgentEvent
      const cleared = feed([{ kind: 'agent', event }, lost], reopened)
      expect(uuids(cleared)).toEqual([])
      expect(promptsBefore(cleared)).toBeUndefined()
    })

    /** A new array would draw the whole timeline again on every piece of an answer being printed. */
    it('are the same array for as long as there are none', () => {
      expect(unloadedBefore(initialPanelState)).toBe(unloadedBefore(feed([typed('u1')])))
    })
  })

  it('outlive a rewind within what is loaded, and not one above it', () => {
    expect(promptsBefore(feed([{ kind: 'rewound', uuid: 'u100' }], opened))).toBe(98)
    expect(promptsBefore(feed([{ kind: 'rewound', uuid: 'u40', all: true }], opened))).toBeUndefined()
  })
})
