import { describe, expect, it } from 'vitest'
import { activeLocale } from '.'
import { DICTIONARIES } from './all'
import { en } from './en'
import { LOCALES, htmlLang, resolveLocale, type Locale } from './locales'

/**
 * The compiler already refuses a dictionary with a missing or misspelled key - every translation is
 * declared as `Dict`, which is `typeof en`. What it cannot see is the rest: a string left empty, a
 * function that ignores the number it was handed, a translation that quietly kept the English word.
 *
 * So this covers what types cannot, and nothing they already do.
 */

type Node = Record<string, unknown>

/** Every leaf of a dictionary, addressed by its path - "menu.rows.history.label". */
const leaves = (node: Node, prefix = ''): Map<string, unknown> => {
  const found = new Map<string, unknown>()

  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (value !== null && typeof value === 'object') {
      for (const [inner, leaf] of leaves(value as Node, path)) found.set(inner, leaf)
    } else {
      found.set(path, value)
    }
  }

  return found
}

/**
 * A sample value for every argument a string function takes.
 *
 * Numbers rather than strings for everything: the only functions in the dictionary take either a count
 * or a name, and a number reads correctly as both while a string would break `n % 10` in the Russian
 * plural. What is checked is that something non-empty comes out, not what it says.
 */
const call = (fn: (...args: never[]) => string): string =>
  fn(...(Array.from({ length: fn.length }, (_, index) => index + 2) as never[]))

const english = leaves(en)

describe('every dictionary', () => {
  for (const { id } of LOCALES) {
    const dictionary = leaves(DICTIONARIES[id] as unknown as Node)

    describe(id, () => {
      it('has exactly the paths the English one has', () => {
        expect([...dictionary.keys()].sort()).toEqual([...english.keys()].sort())
      })

      it('answers with the same kind of thing at every path', () => {
        for (const [path, value] of english) {
          expect(typeof dictionary.get(path), path).toBe(typeof value)
        }
      })

      it('takes the same arguments at every path that is a function', () => {
        for (const [path, value] of english) {
          if (typeof value !== 'function') continue
          expect((dictionary.get(path) as () => string).length, path).toBe(value.length)
        }
      })

      it('says something everywhere', () => {
        for (const [path, value] of dictionary) {
          const text = typeof value === 'function' ? call(value as (...args: never[]) => string) : String(value)
          expect(text.trim(), path).not.toBe('')
          // A translation half-finished in the editor rather than in the file: the marker outlives the
          // intention, and nothing else on the way to a release would catch it.
          expect(text, path).not.toMatch(/\bTODO\b|\bFIXME\b|�/)
        }
      })
    })
  }
})

/**
 * Where a translation is allowed to be the very same word as the English one.
 *
 * A line left in English is invisible on screen - it just reads as English - so anything identical is
 * treated as a line that was skipped, unless it is written down here with the languages it genuinely
 * coincides in. Naming the languages rather than the path alone is the point: "Plan" being French for
 * "Plan" says nothing about whether the Japanese entry was ever written.
 */
const SHARED_WITH_ENGLISH: Record<string, Locale[]> = {
  // The plugin's own name, a flag's value the CLI knows by that spelling, and a keyboard chord.
  'menu.footer': ['ru', 'uk', 'es', 'pt-BR', 'zh-Hans', 'de', 'fr', 'ja', 'ko'],
  'effort.tags.ultra': ['ru', 'uk', 'es', 'pt-BR', 'zh-Hans', 'de', 'fr', 'ja', 'ko'],
  'selectors.modeHint': ['ru', 'uk', 'es', 'pt-BR', 'zh-Hans', 'de', 'fr', 'ja', 'ko'],
  // The name of a key, which every keyboard prints the same way - the sentence under it is translated.
  'sendKey.enter': ['ru', 'uk', 'es', 'pt-BR', 'zh-Hans', 'de', 'fr', 'ja', 'ko'],
  // Words the Latin languages happen to write exactly as English does.
  'menu.titles.menu.title': ['pt-BR', 'fr'],
  'menu.titles.plugins.title': ['es', 'pt-BR', 'de', 'fr'],
  'menu.titles.feedback.title': ['pt-BR', 'de'],
  'menu.rows.feedback.label': ['pt-BR', 'de'],
  'menu.rows.plugins.label': ['es', 'pt-BR', 'de', 'fr'],
  'feed.session.label': ['fr'],
  // The card over the field while a terminal holds the conversation (see TerminalCard).
  'terminal.label': ['es', 'pt-BR', 'de', 'fr'],
  // A duration on a gauge, not a word: "5h" is how Portuguese writes it too.
  'accounts.fiveHour': ['pt-BR'],
  'improvePrompt.label': ['fr'],
  'modes.plan.label': ['es', 'de', 'fr'],
  'modes.plan.short': ['es', 'de', 'fr'],
  'modes.auto.label': ['es', 'pt-BR', 'de', 'fr'],
  'appearance.auto': ['de', 'fr'],
  'appearance.conversation': ['fr'],
  'modes.auto.short': ['es', 'pt-BR', 'de', 'fr'],
  'modes.tags.danger': ['fr'],
  'selectors.effort': ['fr'],
  'selectors.mode': ['fr'],
  'feed.limit.label': ['de'],
  'scenarios.run.limitLabel': ['de'],
  'scenarios.run.panelSaid': ['es', 'de'],
  // The same word over a message the panel said itself in a chat (see UserItem.auto).
  'feed.auto.label': ['es', 'de'],
  'feed.findings.label': ['de'],
  'feed.crash.label': ['fr'],
  // "Mods" is the word the Latin languages use for them as well.
  'feed.mods.label': ['es', 'pt-BR', 'de', 'fr'],
  'mobile.sessions.agent.offline': ['pt-BR', 'de'],
  // The cheat sheet's group titles: German says Tabs and Panel, German and French say Agent.
  'keys.groups.tabs': ['de'],
  'keys.groups.agent': ['de', 'fr'],
  'keys.groups.panel': ['de', 'es'],
  // The phone's own screens, where the Latin languages happen to spell a word exactly as English does.
  'mobile.sessions.kind.permission': ['fr'],
  'mobile.sessions.kind.question': ['fr'],
  'mobile.sessions.kind.plan': ['es', 'de', 'fr'],
  'mobile.drawer.menu': ['pt-BR', 'fr'],
  'mobile.drawer.plugins': ['pt-BR', 'de'],
  'mobile.tabs.title': ['fr'],
  'mobile.tasks.agent': ['de'],
  'mobile.tasks.agents': ['fr'],
  'mobile.newSession.effort': ['fr'],
  'mobile.newSession.mode': ['fr'],
  'header.menu': ['pt-BR', 'fr'],
  'header.conversations': ['fr'],
  // The rewind dialog's choice of what to put back: "Code" is the word in German and French, and so is
  // "Conversation" in French.
  'chrome.rewind.code': ['de', 'fr'],
  'chrome.rewind.conversation': ['fr'],
  'remote.relay': ['es', 'pt-BR', 'de'],
  // "MOUSE" and "Microphone" are spelled the same way in these - one is an English loan word in
  // Brazilian Portuguese, the other simply coincides in French.
  'voice.mouse': ['pt-BR'],
  'voice.device': ['fr'],
  'menu.titles.voiceDevice.title': ['fr'],
  // "Pause" is the same word in German and French; "Name" is German for name, and "Effort" is French
  // for effort. All three are the word itself rather than a line that was skipped.
  'scenarios.run.pause': ['de', 'fr'],
  'scenarios.editor.name': ['de'],
  'scenarios.editor.effort': ['fr'],
  'newChat.rows.effort.label': ['fr'],
  // The three rows there are named after the chips under the field - and "Mode" is French for mode.
  'newChat.rows.mode.label': ['fr'],
  // "tokens" is the word itself in Spanish and Portuguese - the CLI's own term, borrowed whole.
  'scenarios.run.tokens': ['es', 'pt-BR'],
  // "Verdict" is the word itself in French.
  'mobile.scenarios.step.verdict': ['fr'],
}

/**
 * The one line on the settings screen that carries a number out of the code rather than a word: the size
 * past which a paste folds whatever the setting says.
 *
 * The number counts CHARACTERS (see PASTE_ALWAYS_FOLDS_CHARS - what it guards is what the browser holds
 * in an editable node, and that costs the same per character in every alphabet). Written as kilobytes,
 * as it was, the line was true of English alone: a kilobyte of Russian or Chinese is two or three times
 * fewer characters, so the promised hundred was two or three hundred - on a line whose whole purpose is
 * to keep the exception from reading as a setting that quietly does not work.
 */
describe('the size guard on the paste screen', () => {
  // Without word boundaries on purpose: \b is an ASCII rule, and against Cyrillic it matches nothing at
  // all - the first draft of this test passed happily over "КБ". Spelled out per language rather than
  // by one clever pattern: a unit is a word, and the four alphabets here write it four ways.
  const SIZE_UNITS = /kb|mb|кб|мб|ko(?![a-z])|キロバイト|メガバイト|千字节|兆字节|킬로바이트|메가바이트/i

  for (const { id } of LOCALES) {
    it(`${id} says it in characters rather than in bytes`, () => {
      const dictionary = DICTIONARIES[id] as unknown as typeof en

      expect(dictionary.pasteCollapse.neverSub(100)).not.toMatch(SIZE_UNITS)
    })
  }
})

describe('a language that is left untranslated', () => {
  for (const { id } of LOCALES) {
    if (id === 'en') continue

    it(`${id} does not read as English`, () => {
      const dictionary = leaves(DICTIONARIES[id] as unknown as Node)
      const same = [...english]
        .filter(([, value]) => typeof value === 'string')
        .filter(([path]) => !SHARED_WITH_ENGLISH[path]?.includes(id))
        .filter(([path, value]) => dictionary.get(path) === value)
        .map(([path]) => path)

      expect(same).toEqual([])
    })
  }

  /**
   * A stale exception is worse than none: it goes on excusing a path long after the word stopped
   * coinciding, and the next line skipped there passes unnoticed.
   */
  it('has no exception that is no longer needed', () => {
    const stale: string[] = []

    for (const [path, locales] of Object.entries(SHARED_WITH_ENGLISH)) {
      for (const locale of locales) {
        const dictionary = leaves(DICTIONARIES[locale] as unknown as Node)
        if (dictionary.get(path) !== english.get(path)) stale.push(`${locale}:${path}`)
      }
    }

    expect(stale).toEqual([])
  })
})

describe('resolveLocale', () => {
  it('reads the tags a JetBrains language pack writes', () => {
    expect(resolveLocale('zh_CN')).toBe('zh-Hans')
    expect(resolveLocale('ja_JP')).toBe('ja')
    expect(resolveLocale('ko_KR')).toBe('ko')
  })

  it('reads the tags a browser writes', () => {
    expect(resolveLocale('zh-Hans-CN')).toBe('zh-Hans')
    expect(resolveLocale('pt-PT')).toBe('pt-BR')
    expect(resolveLocale('en-GB')).toBe('en')
    expect(resolveLocale('es-419')).toBe('es')
  })

  /**
   * Traditional Chinese has no dictionary of its own and lands on the Simplified one rather than on
   * English: the two scripts are far closer to each other than either is to a language the reader may
   * not have at all.
   */
  it('sends Traditional Chinese to the Simplified dictionary', () => {
    expect(resolveLocale('zh-TW')).toBe('zh-Hans')
    expect(resolveLocale('zh_HK')).toBe('zh-Hans')
  })

  it('falls back to English rather than to half a screen', () => {
    expect(resolveLocale('sv')).toBe('en')
    expect(resolveLocale('')).toBe('en')
    expect(resolveLocale(null)).toBe('en')
    expect(resolveLocale(undefined)).toBe('en')
  })

  it('gives every locale a tag the browser can pick a font by', () => {
    for (const { id } of LOCALES) expect(htmlLang(id as Locale)).toBe(id)
  })
})

describe('activeLocale', () => {
  it('follows the IDE while nothing has been chosen', () => {
    expect(activeLocale('', 'zh_CN')).toBe('zh-Hans')
    expect(activeLocale(null, 'de')).toBe('de')
  })

  /** Including an explicit English inside a Chinese IDE - a choice is a choice. */
  it('obeys an explicit choice over the IDE', () => {
    expect(activeLocale('en', 'zh_CN')).toBe('en')
    expect(activeLocale('ru', 'ja')).toBe('ru')
  })

  it('falls back to English when neither says anything', () => {
    expect(activeLocale(null, null)).toBe('en')
  })
})
