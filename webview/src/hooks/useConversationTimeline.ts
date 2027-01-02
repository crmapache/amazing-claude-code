import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { EARLIER_ROW } from '../feed/build'
import { isAtBottom } from '../feed/place'
import { READING_LINE, activePrompt, samePrompts, timelinePrompts, type TimelinePrompt } from '../feed/timeline'
import type { FeedItem } from '../feed/types'

/** How long the pointer rests on the timeline before the list opens. */
const OPEN_MS = 500

/**
 * The feed's prompts, as the same array for as long as nothing about them has changed.
 *
 * The feed itself is a new one on every piece of an answer being printed, and everything the timeline does - the
 * rows it looks up, the dots it draws - is counted from this array.
 */
export const useTimelinePrompts = (
  items: readonly FeedItem[],
  pins: readonly string[] | undefined,
  streamingId: string | undefined,
): TimelinePrompt[] => {
  const kept = useRef<TimelinePrompt[]>([])
  return useMemo(() => {
    const prompts = timelinePrompts(items, pins ?? [], streamingId)
    if (!samePrompts(kept.current, prompts)) kept.current = prompts
    return kept.current
  }, [items, pins, streamingId])
}

export interface TimelinePlace {
  /** The visible part of the feed: under the pinned strip, above the input field. */
  height: number
  /** The prompt being read, as an index into the loaded ones - below zero while none is loaded. */
  active: number
}

/** The feed's scroll, as the timeline sees and moves it - see Feed, which it belongs to. */
export interface FeedScroll {
  view: RefObject<HTMLElement | null>
  /** Brings a prompt's row to the reading line, or as near to it as the feed scrolls. */
  bring: (row: HTMLElement, last: boolean) => void
  /** Set for as long as the feed stands where [bring] left it. */
  parked: RefObject<ParkedFeed | undefined>
}

/** Where the feed was left by a prompt being gone to. */
export interface ParkedFeed {
  row: HTMLElement
  top: number
  /** That was the feed's end: it could not be scrolled any further. */
  atEnd: boolean
}

/**
 * Where the reading stands on the timeline, or undefined until it has been measured.
 *
 * Measured at most once a frame, however many scrolls, growing cards and arriving messages asked for it: every
 * one of those comes in bursts, and each measurement makes the browser lay the feed out. A frame late also means
 * after the feed has put its own scroll right - it does that in the same commit the new rows come in.
 *
 * What is kept is the prompt's name and not its place in the list: a page of earlier messages moves every place,
 * and the wrong number would stand on screen until the next measurement.
 *
 * A prompt gone to stays the active one for as long as the feed stands where that left it. Several short messages
 * on the last screen cannot all reach the reading line, and each of them still has to be reachable.
 */
export const useTimelinePlace = (
  { view, bring, parked }: FeedScroll,
  prompts: readonly TimelinePrompt[],
  pinsHeight: number,
  /** The feed has scrolled, [byHand] or by something that leaves the reading where it was. */
  onScrolled: (byHand: boolean) => void,
): { place: TimelinePlace | undefined; measure: () => void; current: () => number; go: (index: number) => void } => {
  const [read, setRead] = useState<{ height: number; id?: string } | undefined>(undefined)

  /** The prompts' own rows, found once per list of them: a walk of the feed on every scroll is what this saves. */
  const rows = useRef<(HTMLElement | undefined)[] | undefined>(undefined)
  const frame = useRef(0)
  const scrolled = useRef(false)
  const wasAtBottom = useRef(true)
  /**
   * Where the message being read stood on screen when last looked at. A scroll that leaves it there is nobody's:
   * the feed makes up for a page or a pin put above the reading, and the browser does the same by itself for
   * anything there that changes its height - the mark over the feed alone, on becoming "loading".
   */
  const stood = useRef<{ row: Element; top: number } | undefined>(undefined)

  /** The prompt gone to, while it holds - see above. */
  const aimed = useRef<string | undefined>(undefined)
  /** The active prompt without waiting for a render: two notches of the wheel may come within one. */
  const latest = useRef<string | undefined>(undefined)

  const look = useRef<() => void>(() => {})
  look.current = () => {
    const element = view.current
    if (!element) return

    const atBottom = isAtBottom(element)
    // A feed following an answer being printed scrolls all the time, and nobody has scrolled it.
    if (scrolled.current && !(atBottom && wasAtBottom.current)) {
      const { row, top } = stood.current ?? {}
      const kept = row?.isConnected && Math.abs(row.getBoundingClientRect().top - top!) < 1
      onScrolled(!parked.current && !kept)
    }
    scrolled.current = false
    wasAtBottom.current = atBottom

    rows.current ??= rowsOf(element, prompts)
    const drawn = rows.current
    const height = Math.max(0, element.clientHeight - pinsHeight)
    const at = activePrompt(prompts.length, (index) => drawn[index]?.getBoundingClientRect().top ?? Infinity, {
      line: element.getBoundingClientRect().top + pinsHeight + height * READING_LINE,
      atTop: element.scrollTop <= 1,
      atBottom,
    })
    if (!parked.current || !prompts.some((prompt) => prompt.item.id === aimed.current)) aimed.current = undefined
    const id = aimed.current ?? (at === undefined ? undefined : prompts[at].item.id)
    latest.current = id

    // A feed with no message of the person's in it has a page to wait for all the same. Not by the mark over it:
    // that one changes its height, and moves under the browser's own correction.
    const row = at === undefined ? element.querySelector(`[data-acc-row]:not([data-acc-id="${EARLIER_ROW}"])`) : drawn[at]
    stood.current = row ? { row, top: row.getBoundingClientRect().top } : undefined

    setRead((before) => (before && before.height === height && before.id === id ? before : { height, id }))
  }

  const measure = useCallback(() => {
    if (frame.current) return
    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      look.current()
    })
  }, [])

  useEffect(() => {
    const element = view.current
    if (!element) return

    const onScroll = () => {
      scrolled.current = true
      measure()
    }
    element.addEventListener('scroll', onScroll, { passive: true })

    return () => element.removeEventListener('scroll', onScroll)
  }, [view, measure])

  useLayoutEffect(() => {
    rows.current = undefined
    measure()
  }, [prompts, pinsHeight, measure])

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      frame.current = 0
    },
    [],
  )

  const place = useMemo(() => {
    if (!read) return undefined
    const at = prompts.findIndex((prompt) => prompt.item.id === read.id)
    return { height: read.height, active: at < 0 ? prompts.length - 1 : at }
  }, [read, prompts])

  const current = (): number => {
    const at = prompts.findIndex((prompt) => prompt.item.id === latest.current)
    return at < 0 ? prompts.length - 1 : at
  }

  const go = (index: number) => {
    const element = view.current
    if (!element) return

    rows.current ??= rowsOf(element, prompts)
    const row = rows.current[index]
    if (!row) return

    bring(row, index === prompts.length - 1)
    stood.current = { row, top: row.getBoundingClientRect().top }
    const { id } = prompts[index].item
    aimed.current = id
    latest.current = id
    setRead((before) => before && { ...before, id })
  }

  return { place, measure, current, go }
}

/** The row of every prompt, each at its prompt's own place in the list. */
const rowsOf = (element: HTMLElement, prompts: readonly TimelinePrompt[]): (HTMLElement | undefined)[] => {
  const drawn = Array.from(element.querySelectorAll<HTMLElement>('[data-acc-row]'))
  const byId = new Map(drawn.map((row) => [row.dataset.accId, row]))
  return prompts.map((prompt) => byId.get(prompt.item.id))
}

/** What is picked out on the timeline, and by what: a dot under the pointer, a line of the list, or the keys. */
export interface TimelineHot {
  /** A dot's name - or a chevron, by the way it leads. */
  name: string
  by: 'rail' | 'list' | 'keys'
}

export interface TimelineHover {
  /** The timeline's own element: the pointer anywhere else has left it. */
  box: RefObject<HTMLElement | null>
  hot: TimelineHot | undefined
  /**
   * The message last picked out on the list, for the dots to stand around. Held while the pointer is over the dots:
   * going back to the message being read, they would slide away from under it.
   */
  around: string | undefined
  /** Whether the list is open. */
  open: boolean
  /** Picks a message out by the keys, or nothing. */
  point: (name: string | undefined) => void
  /** The dots stand around the message being read again: the conversation is being walked, and it moves with the walk. */
  follow: () => void
  /**
   * Puts the pointer's hover over a dot out until it genuinely moves again. A chevron's stays, under the pointer
   * while the dots move, and so does what is picked out on the list; a closed list does not open.
   */
  still: () => void
  /** The list has been scrolled by hand, and the line that came under the resting pointer is the one it is on now. */
  stir: () => void
  /** Everything put out, and the list away with it. */
  rest: () => void
  /** The same, unless somebody is writing in the list's field: the hand on the keyboard has no pointer to keep there. */
  leave: () => void
  onPointerMove: (event: PointerEvent) => void
}

/**
 * The hover over the timeline, and the list it opens after a while.
 *
 * Held in state and fed by the pointer's movement rather than left to `:hover`: the dot and the line of a message
 * light at once, and content sliding under a pointer that stands still must neither light up nor reopen what a click
 * has just put away. The browser reports such a slide as a move too, to the very same point - hence the comparison.
 */
export const useTimelineHover = (): TimelineHover => {
  const [hot, setHot] = useState<TimelineHot | undefined>(undefined)
  const [around, setAround] = useState<string | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const last = useRef({ x: -1, y: -1 })
  const box = useRef<HTMLElement>(null)

  const still = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    setHot((before) => (before?.by === 'rail' && before.name !== '-1' && before.name !== '1' ? undefined : before))
  }, [])

  const stir = useCallback(() => {
    last.current = { x: -1, y: -1 }
  }, [])

  const rest = useCallback(() => {
    still()
    setHot(undefined)
    setAround(undefined)
    setOpen(false)
  }, [still])

  const leave = useCallback(() => {
    if (!isWrittenIn(box.current)) rest()
  }, [rest])

  const point = useCallback((name: string | undefined) => {
    setHot(name === undefined ? undefined : { name, by: 'keys' })
    setAround(name)
  }, [])

  const follow = useCallback(() => setAround(undefined), [])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  // A line goes away under the very press that reaches it - the one for the messages above, at the first of them -
  // and the browser never reports the pointer leaving an element that is gone: the list would stay for good.
  useEffect(() => {
    if (!open) return undefined

    const onMove = (event: globalThis.PointerEvent) => {
      if (event.clientX === last.current.x && event.clientY === last.current.y) return
      if (!(event.target instanceof Node && box.current?.contains(event.target))) leave()
    }
    document.addEventListener('pointermove', onMove)

    return () => document.removeEventListener('pointermove', onMove)
  }, [open, leave])

  const onPointerMove = useCallback((event: PointerEvent) => {
    if (event.clientX === last.current.x && event.clientY === last.current.y) return
    last.current = { x: event.clientX, y: event.clientY }

    const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-prompt], [data-step]') : null
    const name = row?.dataset.prompt ?? row?.dataset.step
    if (!row || name === undefined) return

    const by = row.dataset.line === undefined ? 'rail' : 'list'
    setHot((before) => (before?.name === name && before.by === by ? before : { name, by }))
    if (by === 'list' && row.dataset.prompt !== undefined) setAround(row.dataset.prompt)
    // Not from a chevron: it is pressed again and again, and the list would open under the hand in between. That
    // goes for a dot passed over on the way to it, whose wait is still running.
    if (row.dataset.prompt === undefined) {
      window.clearTimeout(timer.current)
      timer.current = undefined
      return
    }
    timer.current ??= window.setTimeout(() => setOpen(true), OPEN_MS)
  }, [])

  return { box, hot, around, open, point, follow, still, stir, rest, leave, onPointerMove }
}

/**
 * Whether somebody is writing in a field inside this element. Not when the page itself has lost the keyboard: the
 * field keeps its place in it while the person is already in the editor.
 */
export const isWrittenIn = (element: HTMLElement | null): boolean =>
  document.hasFocus() && document.activeElement instanceof HTMLInputElement && !!element?.contains(document.activeElement)
