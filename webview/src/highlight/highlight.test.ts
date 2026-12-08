import { describe, expect, it } from 'vitest'
import {
  highlight,
  highlightVersion,
  languageOf,
  loadLanguage,
  sliceTokens,
  subscribeHighlight,
  type Token,
} from './index'
import { ALIASES, LANGUAGES, REQUIRES } from './languages'

/**
 * Load a language and wait for it to arrive, the way a block on screen would be told. A language loaded
 * by an earlier test is already there, and a second load says nothing - so that is checked first.
 */
const loaded = (name: string): Promise<void> =>
  new Promise((resolve) => {
    if (highlight('', name)) return resolve()
    const before = highlightVersion()
    const unsubscribe = subscribeHighlight(() => {
      if (highlightVersion() === before) return
      unsubscribe()
      resolve()
    })
    loadLanguage(name)
  })

const text = (tokens: Token[]): string =>
  tokens.map((token) => (typeof token === 'string' ? token : text(token.children))).join('')

const scopes = (tokens: Token[]): string[] =>
  tokens.flatMap((token) => (typeof token === 'string' ? [] : [token.scope, ...scopes(token.children)]))

describe('languageOf', () => {
  it('reads a language by its name, in any case', () => {
    expect(languageOf('dart')).toBe('dart')
    expect(languageOf('Dart')).toBe('dart')
  })

  it('reads the aliases highlight.js declares, and flutter as Dart', () => {
    expect(languageOf('ts')).toBe('typescript')
    expect(languageOf('sh')).toBe('bash')
    expect(languageOf('yml')).toBe('yaml')
    expect(languageOf('flutter')).toBe('dart')
  })

  /** The info string is kept whole for the copy (see markdown.ts), so the rest of it reaches here too. */
  it('takes the first word, up to a colon or a brace', () => {
    expect(languageOf('markdown ultracode')).toBe('markdown')
    expect(languageOf('dart:lib/main.dart')).toBe('dart')
    expect(languageOf('ts{3,5}')).toBe('typescript')
  })

  it('colours nothing that names no language it knows', () => {
    expect(languageOf(undefined)).toBeNull()
    expect(languageOf('')).toBeNull()
    expect(languageOf('not-a-language')).toBeNull()
    expect(languageOf('text')).toBeNull()
    expect(languageOf('plaintext')).toBeNull()
  })

  /** The tables are plain objects: a fence reading `constructor` must not find Object's own. */
  it('is not fooled by the names an object inherits', () => {
    expect(languageOf('constructor')).toBeNull()
    expect(languageOf('toString')).toBeNull()
    expect(languageOf('__proto__')).toBeNull()
  })
})

describe('languages.ts', () => {
  it('points every alias and every requirement at a language it can load', () => {
    for (const name of Object.values(ALIASES)) expect(LANGUAGES).toHaveProperty([name])
    for (const needs of Object.values(REQUIRES)) {
      for (const need of needs) expect(LANGUAGES).toHaveProperty([need])
    }
  })
})

describe('highlight', () => {
  it('has nothing to say before the language arrives', () => {
    expect(highlight('void main() {}', 'kotlin')).toBeNull()
  })

  /**
   * The tokens come out of a private corner of highlight.js (see highlight in index.ts): an upgrade that
   * moves it fails here rather than leaving every block uncoloured without a word.
   */
  it('colours Dart once it has arrived', async () => {
    await loaded('dart')
    const code = "/// Says hello.\nvoid main() {\n  final name = 'world';\n  print('hello $name');\n}\n"
    const tokens = highlight(code, 'dart')

    expect(tokens).not.toBeNull()
    expect(scopes(tokens!)).toEqual(expect.arrayContaining(['comment', 'keyword', 'string']))
  })

  /**
   * The copy, the search over the feed and the paths a click opens all read the text of the block, so
   * not a character may be lost or added on the way through the tokens.
   */
  it('gives back exactly the text it was given, even cut off mid-string', async () => {
    await loaded('dart')
    for (const code of ["final a = 'unfinished", '/* never closed\nvoid f() {', 'a < b && c > d', '']) {
      expect(text(highlight(code, 'dart')!)).toBe(code)
    }
  })

  it('cuts out a stretch of the block with every character keeping its scope', () => {
    const tokens: Token[] = ['cd ', { scope: 'string', children: ['"lib/', { scope: 'subst', children: ['$x'] }, '"'] }, ';']

    expect(sliceTokens(tokens, 4, 10)).toEqual([
      { scope: 'string', children: ['lib/', { scope: 'subst', children: ['$x'] }] },
    ])
    expect(sliceTokens(tokens, 0, 3)).toEqual(['cd '])
    expect(text(sliceTokens(tokens, 2, 12))).toBe(' "lib/$x";')
  })

  it('registers what a language colours inside itself along with it', async () => {
    await loaded('dart')
    // Dart needs markdown for its doc comments, and markdown needs xml.
    expect(highlight('# title', 'markdown')).not.toBeNull()
    expect(highlight('<a></a>', 'xml')).not.toBeNull()
  })
})
