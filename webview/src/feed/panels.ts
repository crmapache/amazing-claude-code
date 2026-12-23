import { initialPanelState, reducePanel, type PanelAction, type PanelState } from './build'

export type Panels = Record<string, PanelState>

export interface TimedAction {
  action: PanelAction
  at?: number
}

export type PanelsAction =
  | ({ session: string } & TimedAction)
  | { session: string; closed: true }
  | { session: string; reset: true }
  /** A whole journal between restoreStarted and restoreFinished, with the time of each original event. */
  | { session: string; batch: TimedAction[] }

/**
 * The reducer always reads live. The rest of the desk can keep its previous snapshot while only the
 * printing line grows. The visible feed reads that line directly from live, including on a tab switch.
 * Both snapshots share the histories, and coincide on the next ordinary change.
 */
interface PanelSnapshots {
  live: Panels
  desk: Panels
}

export const initialPanels = (session: string): PanelSnapshots => {
  const live = { [session]: initialPanelState }
  return { live, desk: live }
}

export const reducePanels = (state: PanelSnapshots, event: PanelsAction): PanelSnapshots => {
  const { session } = event
  const previous = state.live[session]

  if ('closed' in event) {
    if (!previous) return state
    const live = { ...state.live }
    delete live[session]
    return { live, desk: live }
  }

  const before = previous ?? initialPanelState
  let next: PanelState
  if ('reset' in event) {
    // The project was sent once at startup and still describes the replacement conversation.
    next = { ...initialPanelState, project: before.project }
  } else if ('batch' in event) {
    next = event.batch.reduce((panel, entry) => reducePanel(panel, entry.action, entry.at), before)
  } else {
    next = reducePanel(before, event.action, event.at)
  }

  if (next === before) return state

  const live = { ...state.live, [session]: next }
  // A stream event can also end a retry (changing the feed and its status). Publish that immediately,
  // and the very first words too: a tab with a partial reply is no longer untouched (see resume.ts).
  const printing =
    'action' in event &&
    event.action.kind === 'agent' &&
    event.action.event.type === 'stream_event' &&
    before.items === next.items &&
    before.retry === next.retry &&
    (before.streamingText !== '' || before.streamingThinking !== '')

  return { live, desk: printing ? state.desk : live }
}
