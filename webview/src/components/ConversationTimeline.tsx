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
  type MouseEvent,
  type ReactNode,
  type Ref,
  type WheelEvent,
} from 'react'
import {
  chevronStep,
  landing,
  promptExcerpt,
  timelineCapacity,
  timelineWindow,
  turnWheel,
  type TimelinePrompt,
  type TimelineWait,
  type TimelineWindow,
} from '../feed/timeline'
import type { UserItem } from '../feed/types'
import { useTimelineHover, useTimelinePlace, type FeedScroll } from '../hooks/useConversationTimeline'
import { useT } from '../i18n'
import s from './conversationTimeline.module.css'
import { PinIcon } from './items/PinButton'
import { pastMenu } from './Menu'

/** The height of a dot's row, and of the line standing for it in the summary: the two share one geometry. */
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
  /** The conversation goes on above what is loaded. */
  midway: boolean
  /** The height of the pinned strip, which lies over the top of the feed. */
  pinsHeight: number
  /** Asks for the page above what is loaded - absent while there is none to ask for, or one is on its way. */
  onLoadEarlier?: () => void
  /** A page is on its way, whoever asked for it. */
  loading: boolean
}

/**
 * The conversation's timeline: one dot per message of the person, down the left of the feed, the one being read
 * marked with its number in the whole conversation. Resting the pointer on it opens a summary, a line per dot.
 *
 * It lies in the gutter the feed keeps for it from the very first moment (see .withTimeline in feed.module.css),
 * so that nothing appearing here ever changes the width of a card.
 *
 * A click goes to a prompt and the wheel walks them one by one. Only a walk past the first loaded prompt fetches the
 * page above, one page per gesture: coming near the edge fetches nothing. An open summary stays through a walk and
 * moves along with the dots; picking a prompt, or scrolling the feed itself, puts it away.
 *
 * memo: the feed is drawn again on every piece of an answer being printed, and nothing here changes with it.
 */
export const ConversationTimeline = memo(
  ({ ref, shown, scroll, prompts, before, midway, pinsHeight, onLoadEarlier, loading }: ConversationTimelineProps) => {
    const t = useT()
    const { box, hot, open, still, rest, onPointerMove } = useTimelineHover()

    /** The walk waiting for its page. In a ref, because the next notch may come before the next render. */
    const wait = useRef<TimelineWait | undefined>(undefined)
    const [waiting, setWaiting] = useState(false)

    const giveUp = useCallback(() => {
      wait.current = undefined
      setWaiting(false)
    }, [])

    const onScrolled = useCallback(
      (byHand: boolean) => {
        if (!byHand) {
          still()
          return
        }
        rest()
        giveUp()
      },
      [still, rest, giveUp],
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
      // The same way again while its page is on its way: that walk is already being made.
      if (by < 0 && wait.current) return

      // A turn long enough fills the whole opening page with its answers, and leaves no prompt to walk from.
      const from = Math.max(current(), 0)
      const target = from + by
      if (target < 0 && loadable) {
        wait.current = { first: prompts[0]?.item.id, short: -target }
        setWaiting(true)
        onLoadEarlier?.()
        return
      }

      giveUp()
      if (prompts.length === 0) return
      // Down from the last prompt leads nowhere: its own top is above whoever is reading the answer to it.
      if (by > 0 && from === prompts.length - 1) return
      go(Math.min(Math.max(target, 0), prompts.length - 1))
    }

    // The request is over, whatever came of it - a page, several, nothing, no answer at all.
    useEffect(() => {
      if (loading || !wait.current) return
      const index = landing(prompts, wait.current)
      giveUp()
      if (index !== undefined) go(index)
      // Only the end of the request: the prompts of the pages in between are not where it stops.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading])

    useImperativeHandle(ref, () => ({ measure, step, first: () => goTo(0), giveUp }))

    const wheel = useRef({ turned: 0, steppedAt: 0 })
    const onWheel = (event: WheelEvent) => {
      // With Ctrl it is the zoom's, and a pinch on a trackpad arrives as the same thing.
      if (event.ctrlKey) return
      still()
      const { turn, step: way } = turnWheel(wheel.current, event.deltaY, event.timeStamp)
      wheel.current = turn
      if (way !== 0) step(way)
    }

    const count = prompts.length
    const active = place?.active ?? 0
    const capacity = timelineCapacity((place?.height ?? 0) - EDGE_PX * 2, ROW_PX, count, midway)
    const { start, end } = timelineWindow(count, capacity, active)
    const { slides, from, to } = useSlide({ start, end }, place ? `${prompts[0]?.item.id}:${capacity}` : '')

    const numberOf = (index: number): number | undefined => (before === undefined ? undefined : before + index + 1)

    const goesOnAbove = midway || start > 0
    const goesOnBelow = end < count
    // A beginning that is no longer kept is above all the same, but there is nowhere for a chevron to lead.
    const leadsAbove = start > 0 || loadable
    // With no dot at all the chevron still stands: the messages are there, only further up than what is loaded.
    if (!shown || !place || capacity === 0 || (count === 0 && !leadsAbove)) return null

    // The row kept under the dots for the chevron - see timelineCapacity.
    const bottom = EDGE_PX + (goesOnAbove || goesOnBelow ? ROW_PX : 0)
    // The axis runs from dot to dot, and on to the edge where the conversation does. A single dot has nothing to
    // run to, and keeps a piece of it the height of its row.
    const inset = count === 1 ? 0 : ROW_PX / 2
    // The line for the chevron above stands over the others only when they reach up to it.
    const lineAbove = leadsAbove && end - start === capacity

    const onClick = (event: MouseEvent) => {
      const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-prompt], [data-step]') : null
      if (!row) return
      if (row.dataset.step) {
        step(Number(row.dataset.step) * (count === 0 ? 1 : chevronStep(capacity)))
        return
      }
      rest()
      const index = prompts.findIndex((prompt) => prompt.item.id === row.dataset.prompt)
      if (index >= 0) goTo(index)
    }

    return (
      <nav
        ref={box}
        className={s.timeline}
        aria-label={t.feed.timeline}
        style={{ top: pinsHeight, ['--row']: `${ROW_PX}px` } as CSSProperties}
        onPointerMove={onPointerMove}
        onPointerLeave={rest}
        onClick={onClick}
        onWheel={onWheel}
      >
        {leadsAbove ? (
          <Chevron
            way={-1}
            bottom={bottom + capacity * ROW_PX}
            label={t.feed.timelineEarlier}
            hot={hot === '-1'}
            waiting={waiting}
          />
        ) : null}
        <div className={s.rail} style={{ bottom, height: capacity * ROW_PX }}>
          <div
            className={s.axis}
            style={{
              top: goesOnAbove ? 0 : (capacity - count) * ROW_PX + inset,
              bottom: goesOnBelow ? 0 : inset,
            }}
          />
          <div
            className={slides ? `${s.dots} ${s.sliding}` : s.dots}
            style={{ transform: `translateY(${(capacity - end) * ROW_PX}px)` }}
          >
            {prompts.slice(from, to).map((prompt, offset) => {
              const index = from + offset
              return (
                <Dot
                  key={prompt.item.id}
                  item={prompt.item}
                  top={index * ROW_PX}
                  number={numberOf(index)}
                  active={index === active}
                  small={open}
                  hot={prompt.item.id === hot}
                  pinned={prompt.promptPinned || prompt.replyPinned}
                />
              )
            })}
          </div>
        </div>

        {goesOnBelow ? <Chevron way={1} bottom={EDGE_PX} label={t.feed.timelineLater} hot={hot === '1'} /> : null}

        {open ? (
          <Summary bottom={goesOnBelow ? EDGE_PX : bottom}>
            {lineAbove ? (
              <StepLine
                way={-1}
                text={waiting ? t.feed.timelineLoading : t.feed.timelineEarlier}
                hot={hot === '-1'}
                waiting={waiting}
              />
            ) : null}
            <div className={s.lines} style={{ height: (end - start) * ROW_PX }}>
              {/* The room of the lines not drawn is kept, or the ones that are would jump as the slide drops a few. */}
              <div
                className={slides ? s.sliding : undefined}
                style={{ paddingTop: from * ROW_PX, transform: `translateY(${-start * ROW_PX}px)` }}
              >
                {prompts.slice(from, to).map((prompt, offset) => {
                  const index = from + offset
                  return (
                    <SummaryLine
                      key={prompt.item.id}
                      item={prompt.item}
                      place={index === active && before !== undefined ? `${before + index + 1}/${before + count}` : undefined}
                      active={index === active}
                      hot={prompt.item.id === hot}
                      pinned={prompt.promptPinned || prompt.replyPinned}
                    />
                  )
                })}
              </div>
            </div>
            {goesOnBelow ? <StepLine way={1} text={t.feed.timelineLater} hot={hot === '1'} /> : null}
          </Summary>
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

interface DotProps {
  item: UserItem
  top: number
  number: number | undefined
  active: boolean
  /** The summary is open and carries the number itself: the active marker shrinks to a dot. */
  small: boolean
  hot: boolean
  pinned: boolean
}

/** One prompt on the rail. The whole row answers the pointer, not only the dot in the middle of it. */
const Dot = memo(({ item, top, number, active, small, hot, pinned }: DotProps) => {
  const numbered = active && !small
  const look = [s.dot, pinned && s.dotPinned, active && s.dotActive, numbered && s.dotNumbered, hot && s.dotHot]

  return (
    // Out of the tab order: a stop per message between the feed and the input field would bury the field.
    <button
      type="button"
      tabIndex={-1}
      className={s.dotRow}
      style={{ top }}
      data-prompt={item.id}
      // Nobody counted the messages above: named by its own words then, or every dot would sound the same.
      aria-label={number?.toString() ?? promptExcerpt(item).text}
      aria-current={active || undefined}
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

/**
 * The summary's box. It never narrows while it is open: its lines change under a walk, and an edge following the
 * longest of them would jump back and forth on every notch.
 */
const Summary = ({ bottom, children }: { bottom: number; children: ReactNode }) => {
  const box = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = box.current
    element?.style.setProperty('--widest', `${element.offsetWidth}px`)
  })

  return (
    <div ref={box} className={s.summary} style={{ bottom }}>
      {children}
    </div>
  )
}

interface SummaryLineProps {
  item: UserItem
  /** "14/37", on the line of the prompt being read. */
  place: string | undefined
  active: boolean
  hot: boolean
  pinned: boolean
}

/** One prompt in the summary, at the height of its dot. */
const SummaryLine = memo(({ item, place, active, hot, pinned }: SummaryLineProps) => {
  const excerpt = useMemo(() => promptExcerpt(item), [item])
  const look = [s.line, active && s.lineActive, hot && s.lineHot]

  return (
    <button type="button" tabIndex={-1} className={look.filter(Boolean).join(' ')} data-prompt={item.id} {...pastMenu}>
      {place ? <span className={s.place}>{place}</span> : null}
      {excerpt.attachment ? <Paperclip /> : null}
      <span className={s.excerpt}>{excerpt.text}</span>
      {excerpt.more ? <span className={s.more}>+{excerpt.more}</span> : null}
      {pinned ? <PinIcon filled size={11} className={s.pin} /> : null}
    </button>
  )
})

interface StepLineProps {
  way: -1 | 1
  text: string
  hot: boolean
  /** Its page is on its way. */
  waiting?: boolean
}

/** The summary's line at the height of a chevron, and the same press. */
const StepLine = ({ way, text, hot, waiting = false }: StepLineProps) => (
  <button
    type="button"
    tabIndex={-1}
    className={hot ? `${s.line} ${s.lineStep} ${s.lineHot}` : `${s.line} ${s.lineStep}`}
    data-step={way}
    {...pastMenu}
  >
    <ChevronIcon way={way} size={12} className={waiting ? `${s.stepIcon} ${s.chevronWaiting}` : s.stepIcon} />
    <span className={s.excerpt}>{text}</span>
  </button>
)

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
