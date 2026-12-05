import type { HLJSApi } from 'highlight.js'
import { ALIASES, LANGUAGES, REQUIRES } from './languages'

/**
 * highlight.js, fetched a language at a time, the first time a block in that language appears.
 *
 * It travels the way KaTeX does (see math/index.ts): a dynamic import behind a module-level cache, one
 * attempt, and everything that needs it asks a plain function whether it has arrived. A block whose
 * language has not landed yet is drawn as the plain text it was before any of this existed, and takes its
 * colours when the language arrives - nothing on screen waits for it.
 *
 * Every language the package ships is in the table (see languages.ts), each a chunk of its own: a
 * conversation in Dart fetches the core and Dart, and the other hundred and ninety languages cost it
 * nothing but room in the archive.
 */

/** A piece of a highlighted block: plain text, or a scope of highlight.js wrapping its own pieces. */
export type Token = string | { scope: string; children: Token[] }

/**
 * Names a code fence carries that highlight.js does not know as aliases. `flutter` because that is how
 * the framework's own documentation fences its Dart.
 */
const EXTRA_ALIASES: Record<string, string> = {
  flutter: 'dart',
}

/**
 * The language a fence's info string asks for, or null when there is nothing to colour.
 *
 * Only the first word counts, and only up to a `:` or `{` - `dart:lib/main.dart` and `ts{3,5}` both name
 * their language first. No detection when the fence names nothing: guessing reads prose as code (a list
 * whose lines open with "- " scores as a diff), and an uncoloured block is what the panel always drew.
 */
export const languageOf = (info: string | undefined): string | null => {
  const word = info?.trim().split(/\s+/)[0]?.split(/[:{]/)[0]?.toLowerCase()
  if (!word) return null

  const name = Object.hasOwn(LANGUAGES, word)
    ? word
    : Object.hasOwn(ALIASES, word)
      ? ALIASES[word]!
      : Object.hasOwn(EXTRA_ALIASES, word)
        ? EXTRA_ALIASES[word]!
        : null

  // A block fenced as text asks to be left alone, and fetching a chunk to be told so would be a waste.
  return name === 'plaintext' ? null : name
}

let core: Promise<HLJSApi> | null = null
let hljs: HLJSApi | null = null
const attempts = new Set<string>()
const listeners = new Set<() => void>()

/**
 * What arrivals are counted by - a number for the same reason as mathVersion: it is read through
 * useSyncExternalStore, which wants a snapshot it can compare between renders.
 */
let version = 0

export const subscribeHighlight = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const highlightVersion = (): number => version

/**
 * Fetch a language, and what it colours inside itself, once.
 *
 * A failure is final and silent, as with KaTeX: the phone fetches the chunk from the relay, and a retry on
 * every frame of a printing answer out of signal would be a network storm exactly where there is no
 * network. The block goes on standing as plain text.
 */
export const loadLanguage = (name: string): void => {
  if (attempts.has(name)) return
  attempts.add(name)
  void register(name)
}

const register = async (name: string): Promise<void> => {
  try {
    const api = await loadCore()
    const names = withRequirements(name).filter((each) => !api.getLanguage(each))
    const modules = await Promise.all(names.map((each) => LANGUAGES[each]!()))
    names.forEach((each, index) => api.registerLanguage(each, modules[index]!.default))
    version += 1
    listeners.forEach((listener) => listener())
  } catch {
    // Nothing to say and nowhere to say it: the block reads as the plain text it always was.
  }
}

const loadCore = async (): Promise<HLJSApi> => {
  core ??= import('highlight.js/lib/core').then((module) => module.default)
  hljs = await core
  return hljs
}

/**
 * A language and every language it needs, the needs first: Dart colours its doc comments as markdown, and
 * markdown its HTML as xml - so asking for Dart registers all three.
 */
const withRequirements = (name: string, seen = new Set<string>()): string[] => {
  if (seen.has(name)) return []
  seen.add(name)
  return [...(REQUIRES[name] ?? []).flatMap((need) => withRequirements(need, seen)), name]
}

/**
 * A block cut into tokens, or null while its language has not arrived.
 *
 * The tokens are read from the tree highlight.js builds before it renders HTML, and not from the HTML
 * itself: the feed is drawn from nodes, and turning the text an agent wrote into markup and back is a
 * door the panel keeps shut (see how formulas are built in math/index.ts). The tree is private API - the
 * version is pinned exactly, and highlight.test.ts fails on the upgrade that moves it.
 *
 * Illegal input is ignored rather than refused: a block still being printed is cut off mid-string all the
 * time, and that is not a reason to drop its colours.
 */
export const highlight = (code: string, name: string): Token[] | null => {
  if (!hljs?.getLanguage(name)) return null

  try {
    const result = hljs.highlight(code, { language: name, ignoreIllegals: true })
    const root = (result._emitter as unknown as { root?: TreeNode }).root
    return root ? tokensOf(root.children) : null
  } catch {
    return null
  }
}

/**
 * The tokens that cover the characters from `from` to `to` of the block, nesting kept.
 *
 * A path inside a coloured block is a button of its own (see CodeBlock), and its stretch of the text cuts
 * across the tokens however it likes - `lib/src/app.dart` in a bash line is a string token, a path in a
 * comment is half a comment. Cutting the tree rather than the text keeps every character its colour on
 * either side of the cut.
 */
export const sliceTokens = (tokens: Token[], from: number, to: number): Token[] => {
  const out: Token[] = []
  let at = 0

  for (const token of tokens) {
    const start = at
    at += lengthOf(token)
    if (at <= from || start >= to) continue

    out.push(
      typeof token === 'string'
        ? token.slice(Math.max(from - start, 0), to - start)
        : { scope: token.scope, children: sliceTokens(token.children, from - start, to - start) },
    )
  }
  return out
}

const lengthOf = (token: Token): number =>
  typeof token === 'string' ? token.length : token.children.reduce((sum, child) => sum + lengthOf(child), 0)

/** A node of highlight.js's own tree: text, or a scope - possibly none - with its children. */
type TreeNode = { scope?: string; children: (string | TreeNode)[] }

/**
 * The tree, with every node that carries no colour dissolved into its parent: a language nested in
 * another arrives as a node scoped `language:xml`, which only says where the nesting starts.
 */
const tokensOf = (nodes: (string | TreeNode)[]): Token[] =>
  nodes.flatMap((node): Token[] => {
    if (typeof node === 'string') return [node]
    const children = tokensOf(node.children)
    return node.scope && !node.scope.startsWith('language:') ? [{ scope: node.scope, children }] : children
  })
