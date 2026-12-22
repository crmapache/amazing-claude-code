import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { isAtBottom } from '../feed/place'
import { READING_LINE, activePrompt, samePrompts, timelinePrompts, type TimelinePrompt } from '../feed/timeline'
import type { FeedItem } from '../feed/types'

/** How long the pointer rests on the timeline before the summary opens. */
const OPEN_MS = 500

/**
 * The feed's prompts, as the same array for as long as nothing about them has changed.
 *
 * The feed itself is a new one on every piece of an answer being printed, and everything the timeline does - the
 * rows it looks up, the dots it draws - is counted from this array.
 */
export const useTimelinePrompts = (items: readonly FeedItem[], pins: readonly string[] | undefined): TimelinePrompt[] => {
  const kept = useRef<TimelinePrompt[]>([])
  return useMemo(() => {
    const prompts = timelinePrompts(items, pins ?? [])
    if (!samePrompts(kept.current, prompts)) kept.current = prompts
    return kept.current
  }, [items, pins])
}

export interface TimelinePlace {
  /** The visible part of the feed: under the pinned strip, above the input field. */
  height: number
  /** The prompt being read, as an index into the loaded ones. */
  active: number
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
 */
export const useTimelinePlace = (
  view: RefObject<HTMLElement | null>,
  prompts: readonly TimelinePrompt[],
  pinsHeight: number,
  onScrolled: () => void,
): { place: TimelinePlace | undefined; measure: () => void } => {
  const [read, setRead] = useState<{ height: number; id?: string } | undefined>(undefined)

  /** The prompts' own rows, found once per list of them: a walk of the feed on every scroll is what this saves. */
  const rows = useRef<(HTMLElement | undefined)[] | undefined>(undefined)
  const frame = useRef(0)
  const scrolled = useRef(false)
  const wasAtBottom = useRef(true)

  const look = useRef<() => void>(() => {})
  look.current = () => {
    const element = view.current
    if (!element) return

    const atBottom = isAtBottom(element)
    // A feed following an answer being printed scrolls all the time, and nobody has scrolled it.
    if (scrolled.current && !(atBottom && wasAtBottom.current)) onScrolled()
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
    const id = at === undefined ? undefined : prompts[at].item.id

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
    if (!read || prompts.length === 0) return undefined
    const at = prompts.findIndex((prompt) => prompt.item.id === read.id)
    return { height: read.height, active: at < 0 ? prompts.length - 1 : at }
  }, [read, prompts])

  return { place, measure }
}

/** The row of every prompt, each at its prompt's own place in the list. */
const rowsOf = (element: HTMLElement, prompts: readonly TimelinePrompt[]): (HTMLElement | undefined)[] => {
  const drawn = Array.from(element.querySelectorAll<HTMLElement>('[data-acc-row]'))
  const byId = new Map(drawn.map((row) => [row.dataset.accId, row]))
  return prompts.map((prompt) => byId.get(prompt.item.id))
}

export interface TimelineHover {
  /** The prompt under the pointer, on the rail or in the summary. */
  hot: string | undefined
  /** Whether the summary is open. */
  open: boolean
  /** Puts the hover out and the summary away, until the pointer genuinely moves again. */
  rest: () => void
  onPointerMove: (event: PointerEvent) => void
}

/**
 * The hover over the timeline, and the summary it opens after a while.
 *
 * Held in state and fed by the pointer's movement rather than left to `:hover`: the rail and the summary light
 * the same prompt at once, and content sliding under a pointer that stands still must not reopen what a click or
 * a scroll has just put away. The browser reports such a slide as a move too, to the very same point - hence the
 * comparison.
 */
export const useTimelineHover = (): TimelineHover => {
  const [hot, setHot] = useState<string | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const last = useRef({ x: -1, y: -1 })

  const rest = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    setHot(undefined)
    setOpen(false)
  }, [])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const onPointerMove = useCallback((event: PointerEvent) => {
    if (event.clientX === last.current.x && event.clientY === last.current.y) return
    last.current = { x: event.clientX, y: event.clientY }

    const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-prompt]') : null
    if (!row) return

    setHot(row.dataset.prompt)
    timer.current ??= window.setTimeout(() => setOpen(true), OPEN_MS)
  }, [])

  return { hot, open, rest, onPointerMove }
}
