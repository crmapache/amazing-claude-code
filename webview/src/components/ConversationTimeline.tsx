import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
  type WheelEvent,
} from 'react'
import { isLetterKey } from '../feed/fieldEdits'
import { snippetPieces } from '../feed/search'
import {
  chevronStep,
  landing,
  namelessAbove,
  promptExcerpt,
  sought,
  timelineCapacity,
  timelineDots,
  timelineLines,
  timelineWindow,
  turnWheel,
  type TimelineDot,
  type TimelineLine,
  type TimelinePrompt,
  type TimelineSeek,
  type TimelineWait,
  type TimelineWindow,
  type UnloadedPrompt,
} from '../feed/timeline'
import { isWrittenIn, useTimelineHover, useTimelinePlace, type FeedScroll } from '../hooks/useConversationTimeline'
import { useFieldHistory } from '../hooks/useFieldHistory'
import { useWheelScroll } from '../hooks/useWheelScroll'
import { useT } from '../i18n'
import { keyText, pageCaps } from '../panelKeys'
import s from './conversationTimeline.module.css'
import { PinIcon } from './items/PinButton'
import { pastMenu } from './Menu'
import { Magnifier } from './SearchCapsule'

/** The height of a dot's row. */
const ROW_PX = 30

/** Air above the first row and below the last. */
const EDGE_PX = 8

/** How long the dots take to slide, and with them a marker to grow - the same figure as in the stylesheet. */
const SLIDE_MS = 180

/** What the feed asks of its timeline. */
export interface TimelineHandle {
  /** Something in the feed changed its size, and the prompt being read may be another one now. */
  measure: () => void
  /** That many prompts down the conversation, or up it when negative. */
  step: (by: number) => void
  /** The first prompt that is loaded. */
  first: () => void
  /** Somebody has gone elsewhere: a page still on its way no longer takes the feed anywhere. */
  giveUp: () => void
}

interface ConversationTimelineProps {
  ref?: Ref<TimelineHandle>
  /** Drawn or not. The keys walk the prompts either way: what the setting hides is the strip. */
  shown: boolean
  scroll: FeedScroll
  /** The loaded prompts - see useTimelinePrompts, which keeps the array the same while nothing about them changes. */
  prompts: readonly TimelinePrompt[]
  /** How many prompts stand above the first loaded one, or undefined when nobody counted - see promptsBefore. */
  before: number | undefined
  /** Those of them that are known by name, each with a dot of its own - see unloadedBefore. */
  unloaded: readonly UnloadedPrompt[]
  /** The conversation goes on above what is loaded. */
  midway: boolean
  /** The height of the pinned strip, which lies over the top of the feed. */
  pinsHeight: number
  /** Asks for the page above what is loaded - absent while there is none to ask for, or one is on its way. */
  onLoadEarlier?: () => void
  /** The same, for one page and not a row more - see loadPage in useEarlierPages. */
  onLoadPage?: () => void
  /** A page is on its way, whoever asked for it. */
  loading: boolean
  /** How many answers about earlier pages there have been: a request that ends without one has failed. */
  earlierPages: number
  /** The person has picked a message: whatever else was on its way to somewhere in the feed is dropped. */
  onNavigate?: () => void
  /** Opens the panel's search over this conversation with these words - it reads the answers too. */
  onSearch?: (query: string) => void
  /** Gives the keyboard back to the message field, once the list's own field is gone. */
  onReturnToInput?: () => void
}

/** The chevron up, by the name the hover knows it by (see TimelineHot) - what a walk waiting for its page is shown on. */
const CHEVRON_UP = '-1'

/**
 * The conversation's timeline: one dot per message of the person, down the left of the feed, the one being read
 * marked with its number in the whole conversation. Resting the pointer on it opens the list of them all, numbered
 * and with a field to look for one by its words.
 *
 * A message still on disk has its dot from the start, a hollow one: a tab opens with the end of a conversation, and
 * a timeline of that end alone left the rest to be scrolled for.
 *
 * It lies in the gutter the feed keeps for it from the very first moment (see .withTimeline in feed.module.css),
 * so that nothing appearing here ever changes the width of a card.
 *
 * A click goes to a prompt and the wheel walks them one by one. A walk past the first loaded prompt fetches the page
 * above, one page per gesture, and coming near the edge fetches nothing; a click on a hollow dot fetches as many as
 * it takes, because there the person has said where to. The list stays open through a walk; picking a prompt, or
 * scrolling the feed itself, puts it away.
 *
 * memo: the feed is drawn again on every piece of an answer being printed, and nothing here changes with it.
 */
export const ConversationTimeline = memo(
  ({
    ref,
    shown,
    scroll,
    prompts,
    before,
    unloaded,
    midway,
    pinsHeight,
    onLoadEarlier,
    onLoadPage,
    loading,
    earlierPages,
    onNavigate,
    onSearch,
    onReturnToInput,
  }: ConversationTimelineProps) => {
    const t = useT()
    const { box, hot, around, open, point, follow, still, stir, rest, leave, onPointerMove } = useTimelineHover()
    const [query, setQuery] = useState('')

    /** The walk or the pick waiting for its page. In a ref, because the next notch may come before the next render. */
    const wait = useRef<TimelineWait | TimelineSeek | undefined>(undefined)
    /** Where the wait is shown: on the dot that was picked, or on the chevron. */
    const [waiting, setWaiting] = useState<string | undefined>(undefined)

    const giveUp = useCallback(() => {
      wait.current = undefined
      setWaiting(undefined)
    }, [])

    const onScrolled = useCallback(
      (byHand: boolean) => {
        if (!byHand) {
          still()
          return
        }
        leave()
        giveUp()
      },
      [still, leave, giveUp],
    )
    const { place, measure, current, go } = useTimelinePlace(scroll, prompts, pinsHeight, onScrolled)

    /** Whether there is a page above to wait for: one that can be asked for, or one already asked for. */
    const loadable = midway && (loading || onLoadEarlier !== undefined)

    const goTo = (index: number) => {
      giveUp()
      go(index)
    }

    const step = (by: number) => {
      still()
      follow()
      // The same way again while its page is on its way: that walk is already being made. A message being looked for
      // is another way, and this step calls it off.
      if (by < 0 && wait.current && !('uuid' in wait.current)) return

      // A turn long enough fills the whole opening page with its answers, and leaves no prompt to walk from.
      const from = Math.max(current(), 0)
      const target = from + by
      if (target < 0 && loadable) {
        onNavigate?.()
        wait.current = { first: prompts[0]?.item.id, short: -target }
        setWaiting(CHEVRON_UP)
        onLoadEarlier?.()
        return
      }

      giveUp()
      if (prompts.length === 0) return
      // Down from the last prompt leads nowhere: its own top is above whoever is reading the answer to it.
      if (by > 0 && from === prompts.length - 1) return
      go(Math.min(Math.max(target, 0), prompts.length - 1))
    }

    /** To a message still on disk: page after page until it is here. A page already on its way counts as the first. */
    const seek = (uuid: string) => {
      if (!loadable) return
      onNavigate?.()
      wait.current = { uuid, pages: 1, answered: earlierPages }
      setWaiting(uuid)
      onLoadPage?.()
    }

    // The request is over, whatever came of it - a page, several, nothing, no answer at all.
    useEffect(() => {
      const waited = wait.current
      if (loading || !waited) return
      const next = 'uuid' in waited ? sought(prompts, unloaded, waited, earlierPages) : landing(prompts, waited)
      if (next === 'more' && 'uuid' in waited && onLoadPage) {
        wait.current = { ...waited, pages: waited.pages + 1, answered: earlierPages }
        onLoadPage()
        return
      }
      giveUp()
      if (typeof next === 'number') go(next)
      // Only the end of the request: the prompts of the pages in between are not where it stops.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading])

    useImperativeHandle(ref, () => ({ measure, step, first: () => goTo(0), giveUp }))

    const wheel = useRef({ turned: 0, steppedAt: 0 })
    const onWheel = (event: WheelEvent) => {
      // With Ctrl it is the zoom's, and a pinch on a trackpad arrives as the same thing.
      if (event.ctrlKey) return
      // Over the list the wheel turns the list (see useWheelScroll), and the conversation stays where it is.
      if (event.target instanceof Element && event.target.closest('[data-directory]')) {
        // Taken by the list, it has moved it; at either end of it nothing has moved.
        if (event.isDefaultPrevented()) stir()
        return
      }
      still()
      const { turn, step: way } = turnWheel(wheel.current, event.deltaY, event.timeStamp)
      wheel.current = turn
      if (way !== 0) step(way)
    }

    const dots = useMemo(() => timelineDots(unloaded, prompts, before), [unloaded, prompts, before])
    const count = dots.length
    /** The dots of the messages still on disk stand over the loaded ones, and move every place down by as many. */
    const lead = unloaded.length
    const nameless = namelessAbove(midway, before, lead)
    // With nothing loaded this is the last hollow dot: what the strip stands around, and not a message being read.
    const active = lead + (place?.active ?? 0)
    const capacity = timelineCapacity((place?.height ?? 0) - EDGE_PX * 2, ROW_PX, count, nameless)
    // A message picked in the list may have its dot far up the strip: until its pages are here, the dots stand around
    // it, or there would be nothing on screen to answer the pick.
    const centre = around ?? waiting
    const picked = centre === undefined ? -1 : dots.findIndex(({ name }) => name === centre)
    const { start, end } = timelineWindow(count, capacity, picked < 0 ? active : picked)
    // With every dot in its place from the start a page that arrives moves none of them, so the first one goes by a
    // name that stays when its message is loaded. A page that may put a nameless one among them moves every place.
    const first = nameless ? prompts[0]?.item.id : dots[0]?.name
    const { slides, from, to } = useSlide({ start, end }, place ? `${first}:${capacity}` : '')

    const excerpts = useMemo(() => (open ? dots.map(({ said }) => promptExcerpt(said)) : []), [open, dots])
    const lines = useMemo(() => timelineLines(excerpts, query), [excerpts, query])
    /** The dots whose messages hold the words looked for - or undefined while nothing is. */
    const found = useMemo(
      () => (open && query.trim() !== '' ? new Set(lines.map(({ index }) => index)) : undefined),
      [open, query, lines],
    )

    const goesOnAbove = nameless || start > 0
    const goesOnBelow = end < count
    // A beginning that is no longer kept is above all the same, but there is nowhere for a chevron to lead.
    const leadsAbove = start > 0 || (nameless && loadable)
    // A walk's wait is shown on the chevron, and where there is none, on the message the walk goes towards.
    const pulsing = waiting === CHEVRON_UP && !leadsAbove ? unloaded.at(-1)?.uuid : waiting
    // With no dot at all the chevron still stands: the messages are there, only further up than what is loaded.
    const drawn = shown && place !== undefined && capacity > 0 && (count > 0 || leadsAbove)

    // Gone from the screen - cleared, switched off - the list can be neither left nor escaped from: open still, it
    // would come back with the next message, under nobody's pointer. Nor is there a list of no messages: a rewind made
    // on the phone may leave none that is known, with the chevron still standing.
    const listable = drawn && count > 0
    useEffect(() => {
      if (!listable) rest()
    }, [listable, rest])

    // What was looked for belongs to the list that was open.
    useEffect(() => {
      if (!open) setQuery('')
    }, [open])

    if (!drawn) return null

    // The row kept under the dots for the chevron - see timelineCapacity.
    const bottom = EDGE_PX + (goesOnAbove || goesOnBelow ? ROW_PX : 0)

    /** The list put away by the person's own doing: the keyboard goes back where they write. */
    const dismiss = () => {
      if (isWrittenIn(box.current)) onReturnToInput?.()
      rest()
    }

    const pick = (name: string | undefined) => {
      const dot = dots.findIndex((one) => one.name === name)
      if (dot < 0) return
      dismiss()
      if (dot >= lead) goTo(dot - lead)
      else seek(dots[dot].name)
    }

    const onClick = (event: MouseEvent) => {
      const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-prompt], [data-step]') : null
      if (!row) return
      if (row.dataset.prompt !== undefined) pick(row.dataset.prompt)
      // The list's own line stands above every message there is, and walks straight past the first loaded one: half of
      // the dots at a time, it would go over messages that have their lines already.
      else if (row.dataset.line !== undefined) step(-(Math.max(current(), 0) + 1))
      else step(Number(row.dataset.step) * (count === 0 ? 1 : chevronStep(capacity)))
    }

    const onQuery = (next: string) => {
      setQuery(next)
      // The first of what is found is picked out at once, so that Enter goes to it.
      const best = next.trim() === '' ? undefined : timelineLines(excerpts, next)[0]
      point(best && dots[best.index].name)
    }

    const nameAt = (line: number): string | undefined => lines[line] && dots[lines[line].index].name

    /**
     * The line that is lit, and the one Enter goes to. The first one found stands in for a choice that is not among
     * them: the pointer may be over a dot that does not hold what is looked for.
     */
    const hotLine = lines.findIndex((_, line) => nameAt(line) === hot?.name)
    const chosen = hotLine < 0 && found ? 0 : hotLine

    /** One line up or down, from the message being read while none is picked out. */
    const onArrow = (by: -1 | 1) => {
      const at = chosen >= 0 ? chosen : lines.findIndex(({ index }) => index === active)
      const next = nameAt(at < 0 ? 0 : Math.min(Math.max(at + by, 0), lines.length - 1))
      if (next !== undefined) point(next)
    }

    const total = dots.at(-1)?.number
    const reading = dots[active]?.loaded ? dots[active] : undefined

    // A line under the pointer is in view already, and must not move from under it.
    const shownLine = hot === undefined ? (nameAt(chosen) ?? reading?.name) : hot.by === 'list' ? undefined : nameAt(hotLine)

    return (
      <nav
        ref={box}
        className={s.timeline}
        aria-label={t.feed.timeline}
        style={{ top: pinsHeight, ['--row']: `${ROW_PX}px` } as CSSProperties}
        onPointerMove={onPointerMove}
        onPointerLeave={leave}
        // The keyboard stays in the list's field whatever is pressed beside it.
        onMouseDown={(event) => {
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
        }}
        onClick={onClick}
        onWheel={onWheel}
      >
        {open ? <div className={s.bridge} {...pastMenu} /> : null}
        {leadsAbove ? (
          <Chevron
            way={-1}
            bottom={bottom + capacity * ROW_PX}
            label={t.feed.timelineEarlier}
            hot={hot?.name === CHEVRON_UP}
            waiting={waiting === CHEVRON_UP}
          />
        ) : null}
        <div className={s.rail} style={{ bottom, height: capacity * ROW_PX }}>
          {/* From the top of the rail however few the dots are; down to the last one, or on where they go on. */}
          <div className={s.axis} style={{ bottom: goesOnBelow ? 0 : ROW_PX / 2 }} />
          <div
            className={slides ? `${s.dots} ${s.sliding}` : s.dots}
            style={{ transform: `translateY(${(capacity - end) * ROW_PX}px)` }}
          >
            {dots.slice(from, to).map((dot, offset) => {
              const index = from + offset
              return (
                <Dot
                  key={dot.name}
                  {...dot}
                  top={index * ROW_PX}
                  active={dot.loaded && index === active}
                  small={open}
                  hot={dot.name === hot?.name}
                  faded={found !== undefined && !found.has(index)}
                  waiting={dot.name === pulsing}
                />
              )
            })}
          </div>
        </div>

        {goesOnBelow ? <Chevron way={1} bottom={EDGE_PX} label={t.feed.timelineLater} hot={hot?.name === '1'} /> : null}

        {open ? (
          <Directory
            dots={dots}
            lines={lines}
            reading={reading?.name}
            place={
              found
                ? t.feed.timelineFound(found.size, count)
                : reading?.number !== undefined && total !== undefined
                  ? `${reading.number}/${total}`
                  : undefined
            }
            chosen={nameAt(chosen)}
            shown={shownLine}
            earlier={nameless && loadable}
            earlierHot={hot?.name === CHEVRON_UP}
            waiting={waiting === CHEVRON_UP}
            query={query}
            onQuery={onQuery}
            onArrow={onArrow}
            onEnter={() => pick(nameAt(chosen))}
            onClose={dismiss}
            onBlur={() => {
              // Another window taking the keyboard is not the person leaving the list.
              if (document.hasFocus()) rest()
            }}
            onSearch={
              onSearch &&
              (() => {
                rest()
                onSearch(query)
              })
            }
          />
        ) : null}
      </nav>
    )
  },
)

/**
 * The dots to draw while the window moves, and whether it slides there at all.
 *
 * The dots leaving stay for as long as the slide takes, or the strip would arrive with a hole in it. Each window
 * comes to rest on a timer of its own, never put off by the next one, so what is kept is always the window as it
 * was a moment ago: under a long scroll the slide keeps up, and nothing queues.
 *
 * It does not slide between two windows with no dot in common - there is nothing to follow with the eye - nor when
 * [ground] changes: a page of earlier messages renumbers every place and a resize moves every row, and in both
 * cases the dots have to land at once.
 */
const useSlide = ({ start, end }: TimelineWindow, ground: string): { slides: boolean; from: number; to: number } => {
  const [rested, setRested] = useState({ start, end, ground })

  useEffect(() => {
    // Deliberately not cleared by the next move: see above.
    window.setTimeout(() => setRested({ start, end, ground }), SLIDE_MS)
  }, [start, end, ground])

  const slides = rested.ground === ground && start < rested.end && end > rested.start
  return slides
    ? { slides, from: Math.min(start, rested.start), to: Math.max(end, rested.end) }
    : { slides, from: start, to: end }
}

interface DotProps extends TimelineDot {
  top: number
  active: boolean
  /** The list is open and carries the number itself: the active marker shrinks to a dot. */
  small: boolean
  hot: boolean
  /** Something is looked for in the list, and this message does not hold it. */
  faded: boolean
  /** Its message was picked, and the pages down to it are on their way. */
  waiting: boolean
}

/** One prompt on the rail. The whole row answers the pointer, not only the dot in the middle of it. */
const Dot = memo(({ name, said, loaded, pinned, top, number, active, small, hot, faded, waiting }: DotProps) => {
  const numbered = active && !small
  const look = [
    s.dot,
    !loaded && s.dotUnloaded,
    pinned && s.dotPinned,
    active && s.dotActive,
    numbered && s.dotNumbered,
    hot && s.dotHot,
    faded && s.dotFaded,
    waiting && s.dotWaiting,
  ]

  return (
    // Out of the tab order: a stop per message between the feed and the input field would bury the field.
    <button
      type="button"
      tabIndex={-1}
      className={s.dotRow}
      style={{ top }}
      data-prompt={name}
      // Without a number it is named by its own words, or every dot would sound the same.
      aria-label={number?.toString() ?? promptExcerpt(said).text}
      aria-current={active || undefined}
      aria-busy={waiting || undefined}
      {...pastMenu}
    >
      <span className={look.filter(Boolean).join(' ')}>
        {numbered && number !== undefined ? <span className={s.number}>{number}</span> : null}
      </span>
    </button>
  )
})

interface ChevronProps {
  /** Up the conversation or down it. */
  way: -1 | 1
  bottom: number
  label: string
  hot: boolean
  /** Its page is on its way. */
  waiting?: boolean
}

/** At an end of the rail beyond which the conversation goes on. */
const Chevron = ({ way, bottom, label, hot, waiting = false }: ChevronProps) => {
  const look = [s.chevron, hot && s.chevronHot, waiting && s.chevronWaiting]

  return (
    <button
      type="button"
      tabIndex={-1}
      className={look.filter(Boolean).join(' ')}
      style={{ bottom }}
      data-step={way}
      aria-label={label}
      {...pastMenu}
    >
      <ChevronIcon way={way} size={14} />
    </button>
  )
}

const ChevronIcon = ({ way, size, className }: { way: -1 | 1; size: number; className?: string }) => (
  <svg className={className} viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
    <path
      d={way < 0 ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
)

interface DirectoryProps {
  dots: readonly TimelineDot[]
  lines: readonly TimelineLine[]
  /** The message being read, by its dot's name. */
  reading: string | undefined
  /** At the end of the field: "14/37", or how many were found. */
  place: string | undefined
  /** The line that is lit, by its dot's name. */
  chosen: string | undefined
  /** The line to be brought into view, if any. */
  shown: string | undefined
  /** There are messages above that have no line here, and a page to ask for them by. */
  earlier: boolean
  earlierHot: boolean
  /** That page is on its way. */
  waiting: boolean
  query: string
  onQuery: (query: string) => void
  onArrow: (by: -1 | 1) => void
  onEnter: () => void
  onClose: () => void
  onBlur: () => void
  onSearch?: () => void
}

/**
 * Every message of the person in the conversation, numbered, with a field over them to look for one.
 *
 * It opens on the message whose dot was pointed at, and what is pointed at on the rail or by the keys is brought into
 * view.
 *
 * It never gets shorter while it is open. It stands on its lower edge, and as the lines left by a search grew fewer,
 * the field over them would come down from under the hand typing in it.
 */
const Directory = ({
  dots,
  lines,
  reading,
  place,
  chosen,
  shown,
  earlier,
  earlierHot,
  waiting,
  query,
  onQuery,
  onArrow,
  onEnter,
  onClose,
  onBlur,
  onSearch,
}: DirectoryProps) => {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const opened = useRef(false)
  const field = useFieldHistory(query, onQuery)
  useWheelScroll(list)

  useLayoutEffect(() => {
    const element = box.current
    element?.style.setProperty('--tallest', `${element.offsetHeight}px`)
  })

  useLayoutEffect(() => {
    if (!list.current || shown === undefined) return
    const row = list.current.querySelector<HTMLElement>(`[data-prompt="${CSS.escape(shown)}"]`)
    if (row) bringIntoView(list.current, row, !opened.current)
    opened.current = true
  }, [shown, query])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Every key here is the field's own: the panel stops the agent on Escape and changes the mode on Shift+Tab.
    event.stopPropagation()
    // To an input method Enter and Escape are the end of a character half typed, not of the search.
    if (event.nativeEvent.isComposing) return

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      onArrow(event.key === 'ArrowDown' ? 1 : -1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      onEnter()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      if (query === '') onClose()
      else field.replace(event.currentTarget, '')
    } else if (event.key === 'Tab') {
      // Nothing else here is a stop for it, and the next one is a button of some card, scrolled to on the way.
      event.preventDefault()
      onClose()
    } else if (onSearch && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && isLetterKey(event, 'f')) {
      event.preventDefault()
      onSearch()
    } else {
      field.onKeyDown(event)
    }
  }

  return (
    <div ref={box} className={s.directory} data-directory="" {...pastMenu}>
      <label className={s.find}>
        <Magnifier size={13} />
        <input
          className={s.input}
          value={query}
          placeholder={t.feed.timelineFind}
          aria-label={t.feed.timelineFind}
          spellCheck={false}
          onChange={field.onChange}
          onKeyDown={onKeyDown}
          onBlur={onBlur}
        />
        {/* There before it has anything to say: one that comes with its words is not read out. */}
        <span className={s.place} aria-live="polite" aria-atomic="true">
          {place}
        </span>
      </label>

      <div ref={list} className={s.list}>
        {earlier && query === '' ? <EarlierLine hot={earlierHot} waiting={waiting} /> : null}
        {lines.map(({ index, excerpt, spans }) => {
          const dot = dots[index]
          return (
            <Line
              key={dot.name}
              name={dot.name}
              number={dot.number}
              loaded={dot.loaded}
              pinned={dot.pinned}
              excerpt={excerpt}
              spans={spans}
              active={dot.name === reading}
              hot={dot.name === chosen}
            />
          )
        })}
        {lines.length === 0 ? <p className={s.nothing}>{t.feed.timelineNothing}</p> : null}
      </div>

      {onSearch && query.trim() !== '' ? (
        <button type="button" tabIndex={-1} className={s.further} onClick={onSearch}>
          <span>{t.feed.timelineFurther}</span>
          <span className={s.key}>{keyText([pageCaps.chord(['mod'], pageCaps.key('F'))])}</span>
        </button>
      ) : null}
    </div>
  )
}

/** How far from the edge of the list a line brought into view stands, for its neighbours to be seen. */
const LINE_MARGIN_PX = 40

/**
 * By the list's own scroll and not by scrollIntoView, which scrolls everything around the list as well, the parts of
 * the panel that are never meant to scroll among them.
 */
const bringIntoView = (list: HTMLElement, row: HTMLElement, centred: boolean) => {
  const top = row.offsetTop
  const bottom = top + row.offsetHeight

  if (centred) {
    list.scrollTop = (top + bottom - list.clientHeight) / 2
    return
  }

  // Less of a margin in a list too low for one on both sides - and of a line taller than the list, its beginning.
  const margin = Math.min(LINE_MARGIN_PX, Math.max(0, (list.clientHeight - row.offsetHeight) / 2))
  list.scrollTop = Math.min(top - margin, Math.max(list.scrollTop, bottom + margin - list.clientHeight))
}

interface LineProps extends Pick<TimelineDot, 'name' | 'number' | 'loaded' | 'pinned'>, Omit<TimelineLine, 'index'> {
  active: boolean
  hot: boolean
}

/** One message in the list. */
const Line = memo(({ name, number, loaded, pinned, excerpt, spans, active, hot }: LineProps) => {
  const look = [s.line, !loaded && s.lineUnloaded, active && s.lineActive, hot && s.lineHot]

  return (
    <button
      type="button"
      tabIndex={-1}
      className={look.filter(Boolean).join(' ')}
      data-prompt={name}
      data-line=""
      aria-current={active || undefined}
    >
      {number === undefined ? null : <span className={s.lineNumber}>{String(number).padStart(2, '0')}</span>}
      {excerpt.attachment ? <Paperclip /> : null}
      <span className={s.excerpt}>
        {snippetPieces(excerpt.text, spans).map((piece, at) =>
          piece.hit ? <mark key={at}>{piece.text}</mark> : <span key={at}>{piece.text}</span>,
        )}
      </span>
      {excerpt.more ? <span className={s.more}>+{excerpt.more}</span> : null}
      {pinned ? <PinIcon filled size={11} className={s.pin} /> : null}
    </button>
  )
})

/** Over the first line, for the messages above it that nobody named: asks for the page they are on. */
const EarlierLine = ({ hot, waiting }: { hot: boolean; waiting: boolean }) => {
  const t = useT()

  return (
    <button
      type="button"
      tabIndex={-1}
      className={hot ? `${s.line} ${s.lineStep} ${s.lineHot}` : `${s.line} ${s.lineStep}`}
      data-step={CHEVRON_UP}
      data-line=""
    >
      <ChevronIcon way={-1} size={12} className={waiting ? `${s.stepIcon} ${s.chevronWaiting}` : s.stepIcon} />
      <span className={s.excerpt}>{waiting ? t.feed.timelineLoading : t.feed.timelineEarlier}</span>
    </button>
  )
}

/** Before the name of a file in a message that is nothing but files. */
const Paperclip = () => (
  <svg
    className={s.clip}
    viewBox="0 0 24 24"
    width="12"
    height="12"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
  </svg>
)
