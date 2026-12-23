import { describe, expect, it } from 'vitest'
import type { AgentEvent } from '../protocol'
import { initialPanelState, reducePanel } from './build'
import { initialPanels, reducePanels, type PanelsAction } from './panels'

const agent = (session: string, event: AgentEvent): PanelsAction => ({ session, action: { kind: 'agent', event } })
const delta = (session: string, text: string) =>
  agent(session, {
    type: 'stream_event',
    event: { type: 'content_block_delta', delta: { type: 'text_delta', text } },
  })

describe('concurrent conversation feeds', () => {
  it('keeps all four partial answers current without invalidating the desk or each other', () => {
    const sessions = ['main', 'two', 'three', 'four']
    let state = initialPanels('main')
    for (const id of sessions) state = reducePanels(state, delta(id, id))

    const { desk } = state
    const active = state.live.main
    for (let i = 0; i < 50; i++) {
      for (const id of sessions.slice(1)) state = reducePanels(state, delta(id, '!'))
    }
    expect(state.live.main).toBe(active)
    state = reducePanels(state, delta('main', '!'))
    expect(state.desk).toBe(desk)
    for (const id of sessions) {
      expect(state.live[id].streamingText).toBe(id + '!'.repeat(id === 'main' ? 1 : 50))
      expect(state.live[id].streamingId).toBe(desk[id].streamingId)
      expect(state.live[id].items).toBe(desk[id].items)
    }

    const finished = reducePanels(state, agent('two', {
      type: 'assistant',
      message: { content: [{ type: 'text', text: state.live.two.streamingText }] },
    }))
    expect(finished.desk).toBe(finished.live)
    expect(finished.desk.two.items[0]).toMatchObject({ id: state.live.two.streamingId, source: state.live.two.streamingText })
    expect(finished.live.two.streamingText).toBe('')
    expect(finished.live.three).toBe(state.live.three)
  })

  it('keeps ignored events silent, but never swallows the first event after a retry', () => {
    const state = reducePanels(initialPanels('main'), delta('main', 'partial'))
    const noise = agent('main', {
      type: 'stream_event',
      event: { type: 'content_block_delta', delta: { type: 'input_json_delta' } },
    })
    expect(reducePanels(state, noise)).toBe(state)
    expect(reducePanels(state, { ...noise, session: 'closed' })).toBe(state)
    expect(reducePanels(state, agent('main', {
      type: 'stream_event',
      parent_tool_use_id: 'child',
      event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'other' } },
    }))).toBe(state)

    const waiting = reducePanels(state, agent('main', { type: 'system', subtype: 'api_retry', attempt: 1 }))
    expect(waiting.desk.main.retry).toBeDefined()
    const recovered = reducePanels(waiting, noise)
    expect(recovered.desk.main.retry).toBeUndefined()
    expect(recovered.desk.main).toBe(recovered.live.main)
  })

  it('applies replay in order, appends to a primed stream and forgets it on reset and close', () => {
    const session = 'two'
    const restore: PanelsAction = {
      session,
      batch: [
        { action: { kind: 'status', status: 'running' }, at: 1000 },
        { action: { kind: 'streamPrimed', text: 'a', thinking: 'b' }, at: 2000 },
      ],
    }
    let state = reducePanels(initialPanels('main'), restore)
    const desk = state.desk
    state = reducePanels(state, agent(session, {
      type: 'stream_event',
      event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'c' } },
    }))
    state = reducePanels(state, delta(session, 'd'))
    expect(state.desk).toBe(desk)
    expect(state.live.two).toMatchObject({ streamingText: 'ad', streamingThinking: 'bc', turnStartedAt: 1000 })
    const reset = reducePanels(state, { session, reset: true })
    expect(reset.live.two.streamingText).toBe('')
    expect(reset.desk.two.streamingThinking).toBe('')
    const closed = reducePanels(state, { session, closed: true })
    expect(closed.desk.two).toBeUndefined()
    expect(closed.live.two).toBeUndefined()
    expect(reducePanels(closed, delta(session, 'fresh')).live.two.streamingText).toBe('fresh')
  })

  it('ticks a running tool in its own tab while the others are printing', () => {
    const main = reducePanels(initialPanels('main'), agent('main', {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Read', id: 't', input: { file_path: 'test.ts' } }] },
    }))
    const printing = reducePanels(reducePanels(main, delta('two', 'a')), delta('two', 'b'))
    const tick = reducePanels(printing, { session: 'main', action: { kind: 'tick' }, at: main.live.main.startedAt.t + 3000 })
    expect(tick.desk.main.items[0]).toMatchObject({ kind: 'toolGroup', tools: [{ pending: true, duration: '3.0s' }] })
    expect(tick.live.two.streamingText).toBe('ab')
  })

  it('keeps the ordinary reducer result when streams and other actions interleave', () => {
    const actions: PanelsAction[] = [
      delta('main', 'prefix'),
      delta('main', ' body'),
      { session: 'main', action: { kind: 'pin', id: 'i-0' } },
      delta('main', ' more'),
      agent('main', { type: 'assistant', message: { content: [{ type: 'text', text: 'prefix body more' }] } }),
      delta('main', 'next'),
      agent('main', { type: 'conversation_reset' }),
    ]
    let state = initialPanels('main')
    let expected = initialPanelState
    for (const entry of actions) {
      if (!('action' in entry)) throw new Error('expected an individual change')
      state = reducePanels(state, { ...entry, at: 1000 })
      expected = reducePanel(expected, entry.action, 1000)
      expect(state.live.main).toEqual(expected)
    }
    expect(state.desk.main).toEqual(expected)
  })
})
