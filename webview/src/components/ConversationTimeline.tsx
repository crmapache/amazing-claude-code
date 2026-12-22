import { memo, useEffect, useImperativeHandle, useMemo, useState, type CSSProperties, type Ref, type RefObject } from 'react'
import { promptExcerpt, timelineCapacity, timelineWindow, type TimelinePrompt, type TimelineWindow } from '../feed/timeline'
import type { UserItem } from '../feed/types'
import { useTimelineHover, useTimelinePlace } from '../hooks/useConversationTimeline'
import { useT } from '../i18n'
import s from './conversationTimeline.module.css'
import { PinIcon } from './items/PinButton'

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
}

interface ConversationTimelineProps {
  ref?: Ref<TimelineHandle>
  /** The feed's own scroller. */
  view: RefObject<HTMLElement | null>
  /** The loaded prompts - see useTimelinePrompts, which keeps the array the same while nothing about them changes. */
  prompts: readonly TimelinePrompt[]
  /** How many prompts stand above the first loaded one, or undefined when nobody counted - see promptsBefore. */
  before: number | undefined
  /** The conversation goes on above what is loaded. */
  midway: boolean
  /** The height of the pinned strip, which lies over the top of the feed. */
  pinsHeight: number
}

/**
 * The conversation's timeline: one dot per message of the person, down the left of the feed, the one being read
 * marked with its number in the whole conversation. Resting the pointer on it opens a summary, a line per dot.
 *
 * It lies in the gutter the feed keeps for it from the very first moment (see .withTimeline in feed.module.css),
 * so that nothing appearing here ever changes the width of a card.
 *
 * memo: the feed is drawn again on every piece of an answer being printed, and nothing here changes with it.
 */
export const ConversationTimeline = memo(
  ({ ref, view, prompts, before, midway, pinsHeight }: ConversationTimelineProps) => {
    const t = useT()
    const { hot, open, rest, onPointerMove } = useTimelineHover()
    const { place, measure } = useTimelinePlace(view, prompts, pinsHeight, rest)
    useImperativeHandle(ref, () => ({ measure }), [measure])

    const count = prompts.length
    const active = place?.active ?? 0
    const capacity = timelineCapacity((place?.height ?? 0) - EDGE_PX * 2, ROW_PX, count, midway)
    const { start, end } = timelineWindow(count, capacity, active)
    const { slides, from, to } = useSlide({ start, end }, place ? `${prompts[0].item.id}:${capacity}` : '')

    if (!place || start === end) return null

    const numberOf = (index: number): number | undefined => (before === undefined ? undefined : before + index + 1)

    const goesOnAbove = midway || start > 0
    const goesOnBelow = end < count
    // The row kept under the dots for the chevron - see timelineCapacity.
    const bottom = EDGE_PX + (goesOnAbove || goesOnBelow ? ROW_PX : 0)
    // The axis runs from dot to dot, and on to the edge where the conversation does. A single dot has nothing to
    // run to, and keeps a piece of it the height of its row.
    const inset = count === 1 ? 0 : ROW_PX / 2

    return (
      <nav
        className={s.timeline}
        aria-label={t.feed.timeline}
        style={{ top: pinsHeight, ['--row']: `${ROW_PX}px` } as CSSProperties}
        onPointerMove={onPointerMove}
        onPointerLeave={rest}
        onClick={rest}
        onWheel={rest}
      >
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
                  id={prompt.item.id}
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

        {open ? (
          <div className={s.summary} style={{ bottom }}>
            {prompts.slice(start, end).map((prompt, offset) => {
              const index = start + offset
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
  id: string
  top: number
  number: number | undefined
  active: boolean
  /** The summary is open and carries the number itself: the active marker shrinks to a dot. */
  small: boolean
  hot: boolean
  pinned: boolean
}

/** One prompt on the rail. The whole row answers the pointer, not only the dot in the middle of it. */
const Dot = memo(({ id, top, number, active, small, hot, pinned }: DotProps) => {
  const numbered = active && !small
  const look = [s.dot, pinned && s.dotPinned, active && s.dotActive, numbered && s.dotNumbered, hot && s.dotHot]

  return (
    // Out of the tab order: a stop per message between the feed and the input field would bury the field.
    <button type="button" tabIndex={-1} className={s.dotRow} style={{ top }} data-prompt={id} aria-label={number?.toString()}>
      <span className={look.filter(Boolean).join(' ')}>
        {numbered && number !== undefined ? <span className={s.number}>{number}</span> : null}
      </span>
    </button>
  )
})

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
    <button type="button" tabIndex={-1} className={look.filter(Boolean).join(' ')} data-prompt={item.id}>
      {place ? <span className={s.place}>{place}</span> : null}
      {excerpt.attachment ? <Paperclip /> : null}
      <span className={s.excerpt}>{excerpt.text}</span>
      {excerpt.more ? <span className={s.more}>+{excerpt.more}</span> : null}
      {pinned ? <PinIcon filled size={11} className={s.pin} /> : null}
    </button>
  )
})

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
