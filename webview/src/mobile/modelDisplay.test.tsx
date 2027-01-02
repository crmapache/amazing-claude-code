import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { NO_THREAD } from '../feed/side'
import { useCardState } from '../hooks/useCardState'
import { emptyFacts } from './facts'
import { applyMessage, emptyFeed } from './feed'
import { ROOMY } from './images'
import m from './mobile.module.css'
import { RunSheet } from './screens/RunSheet'
import { Thread } from './screens/Thread'
import { useDictation } from './useDictation'

vi.mock('../bridge', () => ({ send: vi.fn(), isInsideIde: () => false }))
vi.mock('../components/Feed', () => ({ Feed: () => null }))

const noop = () => {}
const row = (value: string, resolved: string) => ({ value, resolved, label: value, description: '' })

it.each([
  ['claude-opus-4-6', 'claude-opus-4-6[1m]', 'claude-opus-4-6', 'Opus 4.6'],
  ['claude-opus-4-6[1m]', 'claude-opus-4-6', 'claude-opus-4-6', 'Opus 4.6 1M'],
  ['claude-opus-4-6[1m]', 'claude-opus-4-6', 'claude-opus-4-1', 'Opus 4.1'],
])('shows the tab’s %s after switching accounts to %s, until the signature changes', (own, next, signed, label) => {
  const inventory = { models: [row('default', next)] }
  const started = applyMessage(emptyFeed(), {
    type: 'model', sessionId: 'main', model: 'default', applied: true, born: true,
  }, 0, [row('default', own)])
  const { state } = applyMessage(started, {
    type: 'agent', sessionId: 'main', event: { type: 'system', subtype: 'init', model: signed },
  }, 1, inventory.models)
  const Conversation = () => (
    <Thread
      {...inventory} feed={state} cards={useCardState()} voice={useDictation({ requestToken: noop })}
      chat="main" sessionId="main" title="" project="" siblings={[]} facts={emptyFacts()} photos={ROOMY}
      connected loading={false} side={NO_THREAD} unsent={[]} quotes={[]} earlierPages={0} pins={[]}
      onSend={noop} onQueue={noop} onAsideCancel={noop} onAsideAgain={noop} onAsideClose={noop}
      onRetry={noop} onDiscard={noop} onUnqueue={noop} onCancelCarryOn={noop} onDropQuote={noop}
      onQuote={noop} onStop={noop} onStopTask={noop} onDecide={noop} onBack={noop} onTasks={noop}
      onTabs={noop} onNewChat={noop} onPickTab={noop} onRun={noop} onMessage={noop} onPin={noop} onSearch={noop}
    />
  )
  expect(renderToStaticMarkup(<Conversation />)).toContain(`${m.runChipText}">${label}</span>`)
})

it('selects the exact running ID when the chosen alias is missing, never a sibling route', () => {
  const id = 'claude-opus-5-6'
  const sheet = (model: string, choice = 'opus') => renderToStaticMarkup(
    <RunSheet models={[row(id, id)]} customModels={['east/' + id, 'west/' + id]} model={model}
      choice={choice} effort="high" mode="manual" fast={{ kind: 'off' }} onClose={noop} onApply={noop} />,
  )
  const selected = (html: string) => [id, 'east/' + id, 'west/' + id].filter(
    (value) => html.includes(`${m.pickChipOn}">${value}</button>`),
  )
  expect(selected(sheet(id))).toEqual([id])
  expect(selected(sheet(id, 'east/' + id))).toEqual(['east/' + id])
  expect(selected(sheet('third/' + id))).toEqual([])
})
