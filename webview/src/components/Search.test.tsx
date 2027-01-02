import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { SearchHit } from '../protocol'
import { Search } from './Search'

vi.mock('../bridge', () => ({ send: vi.fn(), isInsideIde: () => false }))

const noop = () => {}

const hit = (conversationId: string, at: number): SearchHit => ({
  conversationId,
  uuid: `${conversationId}-1`,
  speaker: 'you',
  at,
  title: 'Fix the login',
  named: true,
  messages: 4,
  text: 'the login',
  length: 9,
  truncated: false,
  snippet: 'the login',
  spans: [],
})

const headings = (hits: SearchHit[]): string[] => {
  const html = renderToStaticMarkup(
    <Search
      tab="project" onTab={noop} query="login" onQuery={noop} matchCase={false} wholeWords={false}
      onMatchCase={noop} onWholeWords={noop} hits={hits} answerScope="project"
      counts={{ chat: 0, project: hits.length, conversations: hits.length }} total={hits.length} loading={false}
      answered error="" aiQuery="" onAiQuery={noop} aiHits={[]} aiRunning={false} aiError="" aiAnswered={false}
      aiSteps={[]} aiSeconds={0} onRunAi={noop} onCancelAi={noop} hasChat onPick={noop} onClose={noop} onDismiss={noop}
    />,
  )
  return html.replace(/<[^>]*>/g, '\n').split('\n').filter((line) => line.includes('4 messages'))
}

it('tells conversations of one title apart by the start of their ids', () => {
  const [first, second] = headings([
    hit('5e0c81d4-3b7a-4f62-9c15-d20a7be64f13', Date.now()),
    hit('b27f4a90-61de-4c38-8a04-7e51c9f3d268', Date.now()),
  ])

  expect(first).toMatch(/ · 5e0c81d4 · 4 messages$/)
  expect(second).toMatch(/ · b27f4a90 · 4 messages$/)
})

it('leaves the time out where the transcript kept none, rather than saying 1970', () => {
  expect(headings([hit('5e0c81d4-3b7a-4f62-9c15-d20a7be64f13', 0)])).toEqual(['5e0c81d4 · 4 messages'])
})
