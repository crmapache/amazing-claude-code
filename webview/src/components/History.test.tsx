import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LocaleProvider } from '../i18n'
import { History as PhoneHistory } from '../mobile/screens/History'
import type { ProjectEntry } from '../mobile/projects'
import type { HistoryEntry } from '../protocol'
import { dayAndYear } from '../scenarios/moments'
import { History } from './History'

const FIRST = '5e0c81d4-3b7a-4f62-9c15-d20a7be64f13'
const SECOND = 'b27f4a90-61de-4c38-8a04-7e51c9f3d268'

const past = (id: string): HistoryEntry => ({ id, title: 'Fix the login', updatedAt: Date.now(), messages: 4 })

const noop = () => {}
/** The words on screen alone: the whole id is in the row's tooltip, and would pass for a visible one. */
const words = (html: string): string => html.replace(/<[^>]*>/g, '\n')

const phone = (conversations: HistoryEntry[]) => (
  <PhoneHistory
    project={{ name: 'demo' } as ProjectEntry}
    conversations={conversations}
    busy={false}
    error=""
    onOpen={noop}
    onBack={noop}
  />
)

describe('conversations of one title', () => {
  it('are told apart by the start of their ids in the panel', () => {
    const shown = words(renderToStaticMarkup(<History conversations={[past(FIRST), past(SECOND)]} onOpen={noop} />))

    expect(shown).toMatch(/ · 5e0c81d4 · 4 messages/)
    expect(shown).toMatch(/ · b27f4a90 · 4 messages/)
  })

  it('are told apart on the phone as well', () => {
    const shown = words(renderToStaticMarkup(phone([past(FIRST), past(SECOND)])))

    expect(shown).toMatch(/ · 5e0c81d4 · 4 messages/)
    expect(shown).toMatch(/ · b27f4a90 · 4 messages/)
  })

  it('are told apart among the closed tabs, and a tab that held none has nothing in its place', () => {
    const closedAt = Date.now()
    const shown = words(
      renderToStaticMarkup(
        <History
          conversations={[]}
          onOpen={noop}
          onReopen={noop}
          closed={[
            { key: 'a', kind: 'fork', title: '', name: 'Fix the login', closedAt, conversationId: FIRST },
            { key: 'b', kind: 'panel', title: '', name: 'Statistics', closedAt },
          ]}
        />,
      ),
    )

    expect(shown).toMatch(/ · 5e0c81d4 · fork\n/)
    expect(shown).toMatch(/Statistics\n+[^·\n]+\n/)
  })

  it('are told apart in the word on a delete that was refused', () => {
    const shown = renderToStaticMarkup(
      <History conversations={[]} onOpen={noop} refusal={{ id: FIRST, title: 'Fix the login', outcome: 'open' }} />,
    )

    expect(shown).toContain('Fix the login · 5e0c81d4')
  })
})

// The day alone: the dictionary of a language is fetched after the first drawing, and its words with it.
it('dates a conversation in the language of the panel, at the desk and on the phone', () => {
  const old = { ...past(FIRST), updatedAt: new Date(2020, 8, 5, 12).getTime() }
  const day = dayAndYear(old.updatedAt, 'ja')

  for (const screen of [<History conversations={[old]} onOpen={noop} />, phone([old])]) {
    expect(words(renderToStaticMarkup(<LocaleProvider locale="ja">{screen}</LocaleProvider>))).toContain(`${day} · `)
  }
})
