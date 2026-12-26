/**
 * Which pieces of what the agent says are files one can open, and where in them to land.
 *
 * The agent talks in paths constantly - `webview/src/App.tsx`, `claude/ClaudeSession.kt:120`,
 * `@relay/README.md` - and inside an IDE such a line is worth a click rather than a retype. What is not
 * worth a click is everything that merely looks like one: a version number, a glob, an abbreviation with
 * a dot in it, `state.items` out of the middle of a sentence about code. A link that leads nowhere is
 * worse than plain text - it promises and does nothing - so the rule here is deliberately narrow and
 * refuses whatever it is not sure of.
 */

export interface FileRef {
  /** As the agent wrote it: absolute, or relative to the project - the shell resolves it (see OpenInEditor). */
  path: string
  /** 1-based, the way a person counts lines. Absent when the reference named no line. */
  line?: number
  /**
   * 1-based too, and only when the reference named one: `App.tsx:120:30`.
   *
   * Carried rather than dropped, because a person who wrote the column meant it - and a caret that lands
   * at the start of the line has answered a question nobody asked.
   */
  column?: number
  /**
   * The end of a range, when the reference named one: `App.tsx:15-20`, `App.tsx:15:33-40`.
   *
   * A range is a piece of the file rather than a point in it, and what is asked for by writing one is to
   * see that piece - so the editor selects it (see OpenInEditor) instead of dropping the caret at its
   * start and leaving the rest to be counted by eye. Inclusive, the way a person counts: "33-40" is eight
   * characters.
   */
  endLine?: number
  endColumn?: number
  /**
   * The section a markdown link named - `first-steps` out of `docs/plan.md#first-steps`. Which heading that is
   * can only be told with the file at hand, so it travels as written and the IDE looks (see OpenInEditor).
   */
  section?: string
  /**
   * This names a folder rather than a file, and a click on it shows the folder instead of opening it.
   *
   * Carried because the hover has to say what the click does, and only this side can say it before the
   * click: the IDE learns what the path is by asking the disk, which is a question with an answer far
   * too late for a tooltip. So the panel marks only what is a folder beyond doubt - a trailing separator,
   * a dot-name the list of known dotfiles does not have - and leaves everything else to be called a file
   * (see fileRef). The IDE decides for real regardless: whatever turns out to be a folder is shown as one
   * (see OpenInEditor).
   */
  folder?: true
}

/** Characters no filename carries, and which are how a path gets smuggled past the eye. */
const CONTROL = /[\u0000-\u001f\u007f]/

/**
 * Where a path may not lead, whoever named it.
 *
 * The text a path is read out of is not the person's: the agent retells files it has read, output of
 * commands and pages off the web, and whatever gets into those gets in here. Two forms are refused
 * outright rather than left to the other side to survive:
 *
 * - a network path (`//host/share`, `\\host\share`). Opening one sends the machine to a host somebody
 *   else named, and on Windows it introduces itself on the way - the user's name and an answer to a
 *   password challenge, to whoever is listening. A click on a path in a chat must not be able to do that.
 *   The two separators mixed (`/\host\share`) are the same thing: Java on Windows reads them as `\\host\share`.
 * - control characters: no filename has them.
 *
 * A web address is refused too, for an ordinary reason: it is already a link, and it belongs in a browser
 * rather than in the editor.
 *
 * Asked by both halves of this - the rule below that reads a path out of prose, and the head of a call's
 * card, which takes the path the tool itself was given (see fileTarget in ToolCard).
 */
export const isOpenablePath = (path: string): boolean => {
  const trimmed = path.trim()
  if (!trimmed) return false
  if (/^[\\/]{2}/.test(trimmed)) return false
  if (trimmed.includes('://')) return false
  return !CONTROL.test(trimmed)
}

/**
 * The extensions a bare name is allowed to become a link by.
 *
 * The list exists because of one false positive that outnumbered all the true ones: in a sentence about
 * code `state.items` and `event.target` have exactly the shape of a file with an extension, and every
 * fourth piece the rule called a path was a property access. A name with a separator in it (`src/x.ts`) or
 * a line number after it (`Foo.kt:12`) needs no list - those shapes are paths and nothing else.
 *
 * Written out rather than guessed, and easy to add to: an unknown extension costs one copy by hand, a
 * wrong guess costs a link that promises an editor and does nothing.
 */
const KNOWN_EXTENSIONS = new Set([
  // The languages this panel and its neighbours are written in
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts', 'kt', 'kts', 'java', 'py', 'rb', 'go', 'rs',
  'php', 'cs', 'swift', 'c', 'h', 'cc', 'cpp', 'hpp', 'm', 'mm', 'scala', 'dart', 'lua', 'pl', 'r',
  'jl', 'zig', 'hs', 'ex', 'exs', 'clj', 'vue', 'svelte', 'astro',
  // Shells and build files
  'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd', 'gradle', 'mk', 'podspec', 'gemspec', 'iml',
  // Markup, styles, data, docs
  'html', 'htm', 'xml', 'svg', 'css', 'scss', 'sass', 'less', 'md', 'mdx', 'txt', 'rst', 'adoc',
  'json', 'jsonc', 'json5', 'yml', 'yaml', 'toml', 'ini', 'cfg', 'conf', 'properties', 'env',
  'csv', 'tsv', 'sql', 'graphql', 'gql', 'proto', 'prisma', 'tf', 'ipynb', 'plist', 'lock', 'log',
  // The dotfiles the agent names most of all: with a leading dot the name itself is the "extension"
  'gitignore', 'gitattributes', 'gitmodules', 'dockerignore', 'editorconfig', 'npmrc', 'nvmrc',
  'prettierrc', 'eslintrc', 'babelrc', 'stylelintrc',
])

/**
 * The files the project is known to have - the first thing asked before any rule about shape.
 *
 * The shape rules below are guesses, and the two ways they guess wrong stood side by side in the very
 * first review: `modules.xml` opened and `sandbox-project.iml` copied, with no visible difference between
 * them; `.idea/.gitignore` in a list of files was a link and the bare `.gitignore` on the next line was
 * not. Whether a name is a file is not a matter of shape at all - the project either has it or it does
 * not, and the shell already sends the panel the list it draws the "@" hint from (see ProjectCatalog).
 *
 * The list is not the whole truth: it stops at a few thousand entries and leaves out the folders nobody
 * mentions by hand (`.idea`, `node_modules`, the build output), so the shape rules stay for whatever it
 * does not cover. But where it answers, it answers outright, whatever the extension.
 */
export interface KnownFiles {
  /** Whether this, as written - a bare name or a relative path - names one of the project's files. */
  has(path: string): boolean
  /**
   * Whether it names one of the project's folders - `webview/src/feed`, with or without the slash at
   * the end.
   *
   * Asked for the same reason as [has], and answering a question shape cannot: a folder has no
   * extension to be recognised by, so `src/components` and `и/или` are the same shape and only the list
   * tells them apart. The list leaves out what it never walks into - the dot-folders, `node_modules`,
   * the build output (see ClaudeFileSearch) - so a folder it does not have simply stays plain text
   * unless the path itself starts at a root (see fileRef).
   */
  folder(path: string): boolean
}

/** No list at all: the harness, the phone, the panel before the shell has answered. */
export const NOTHING_KNOWN: KnownFiles = { has: () => false, folder: () => false }

/**
 * A lookup over the shell's list: relative paths with forward slashes, folders with a slash at the end.
 *
 * By the last piece of the path, because that is what a bare name is - and a path with folders in front
 * of it is then checked against the tails of the files that go by that name, so that `components/Button.js`
 * finds `src/components/Button.js` and not `src/legacy/Button.js`. Folders are left out: an editor has
 * nothing to open for one.
 */
export const knownFiles = (files: readonly string[]): KnownFiles => {
  const byName = new Map<string, string[]>()
  const folders = new Map<string, string[]>()

  for (const file of files) {
    const folder = file.endsWith('/')
    const entry = folder ? file.slice(0, -1) : file
    const name = entry.slice(entry.lastIndexOf('/') + 1)
    if (!name) continue
    const into = folder ? folders : byName
    const paths = into.get(name)
    if (paths) paths.push(entry)
    else into.set(name, [entry])
  }

  /** The same tail match for both halves: the name has to be the same, and the folders in front of it too. */
  const lookup = (index: Map<string, string[]>, path: string): boolean => {
    const written = path.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+$/, '')
    const name = written.slice(written.lastIndexOf('/') + 1)
    const paths = index.get(name)
    if (!paths) return false
    if (!written.includes('/')) return true
    return paths.some((candidate) => candidate === written || candidate.endsWith(`/${written}`))
  }

  return {
    has: (path) => lookup(byName, path),
    folder: (path) => lookup(folders, path),
  }
}

/** The punctuation a sentence leaves stuck to a path, and the "@" the panel's own file chips are written with. */
const EDGES = /^[@(["']+|[).,;:"'\]]+$/g

/**
 * The place at the end of a reference: `App.tsx:120`, `App.tsx:120:4`, and the ranges people write just
 * as readily - `App.tsx:120-130`, `App.tsx:120:33-35`.
 *
 * A range travels whole: it is a piece of the file rather than a point in it, and the editor selects it.
 * Refusing the whole reference over the tail, which is what happened before, left the most precise thing
 * anyone had written as plain text.
 */
const AT_LINE = /:(\d+)(?:-(\d+))?(?::(\d+)(?:-(\d+))?)?$/

/** The same place the way a web page of the repository spells it: `App.tsx#L120`, `App.tsx#L120-L130`. */
const HASH_LINE = /#L(\d+)(?:-L?(\d+))?$/

/** A file with a section of it named after: the first `#` that stands right behind an extension, or a line. */
const SECTION = /^(.*?\.[A-Za-z][A-Za-z0-9]{0,14}(?::[\d:-]+)?)#(.*)$/

/** A drive letter at the front, which is the one place a colon belongs to the path rather than to a line. */
const DRIVE = /^[A-Za-z]:[\\/]/

/** What a path may not contain anywhere: whitespace, a glob's wildcards, a shell's redirections. */
const FORBIDDEN = /[\s*?"<>|]/

/**
 * A name that is nothing but a dot and a word: `.claude`, `.venv`, `.ssh` - and `.gitignore` too.
 *
 * Which of those is a folder cannot be told apart by shape at all, so it is told apart by the list of
 * known dotfiles above: what is in it is a file, and everything else with this shape is a folder. That
 * is the whole of the case in the report this rule was written for - `~/.claude` read as a file with a
 * `claude` extension, offered to the editor, and silently opening nothing.
 */
const DOT_NAME = /^\.[A-Za-z][A-Za-z0-9]{0,14}$/

/** A path that begins somewhere absolute rather than in the project: `/var/log`, `C:\Users`, `~/.claude`. */
const ROOTED = /^(?:[/\\]|~[/\\]|[A-Za-z]:[\\/])/

/**
 * The dot and what follows it in the last segment: letters, then letters or digits - never a version's
 * `247`. Long enough for the dotfiles, where the whole name is the "extension": `.gitattributes`.
 */
const EXTENSION = /\.([A-Za-z][A-Za-z0-9]{0,14})$/

/**
 * The file this piece of text names, or nothing when it names none.
 *
 * Trimmed of what the writing around it left behind: a path at the end of a sentence keeps the full stop,
 * one inside brackets keeps the bracket, and neither belongs to the name of the file.
 *
 * [bare] is what tells the two callers apart. A piece the agent put in backticks it meant as code, so a
 * lone `CLAUDE.md` there is a file and is treated as one. In running prose the same shape is a word about
 * as often as it is a file - "Node.js", "Next.js", "React.js" - so there a name has to carry a separator
 * or a line number before it becomes a link (see withFileRefs).
 *
 * [known] answers before either rule does: a name the project has is a file whatever its shape (see
 * KnownFiles). With one reservation outside backticks - the name has to carry a dot. A project that
 * keeps a script called `build` would otherwise turn the word "build" into a link across every answer,
 * and inside backticks alone is `Makefile` plainly a file rather than a word.
 */
export const fileRef = (text: string, bare = true, known: KnownFiles = NOTHING_KNOWN): FileRef | null =>
  pathRef(text.trim().replace(EDGES, ''), bare, known)

/** The same, for a path already freed of the writing around it. */
const pathRef = (written: string, bare: boolean, known: KnownFiles): FileRef | null => {
  const trimmed = written.replace(HASH_LINE, (_, from: string, to?: string) => (to ? `:${from}-${to}` : `:${from}`))
  if (!isOpenablePath(trimmed)) return null

  const at = AT_LINE.exec(trimmed)
  const line = at ? Number(at[1]) : undefined
  const named = line !== undefined && Number.isFinite(line) && line > 0
  const endLine = number(at?.[2])
  const column = number(at?.[3])
  const endColumn = number(at?.[4])
  const path = at ? trimmed.slice(0, at.index) : trimmed

  if (!path || FORBIDDEN.test(path)) return null
  // A markdown link nobody read as one - in a block of code, or still being written: its words are no folder.
  if (path.includes('](')) return null

  const drive = DRIVE.test(path)
  // A colon anywhere else is not a path's - it is a label, a time, a ratio.
  if (path.slice(drive ? 2 : 0).includes(':')) return null

  const pieces = path.split(/[/\\]/)
  const separated = pieces.length > 1
  // A separator at the very end is a folder said outright - `webview/src/feed/` - and leaves the piece
  // after it empty, so the name to look at is the one before.
  const trailing = pieces.at(-1) === '' && pieces.some((piece) => piece !== '' && piece !== '.' && piece !== '..')
  const lastSegment = (trailing ? pieces.at(-2) : pieces.at(-1)) ?? ''
  const extension = EXTENSION.exec(lastSegment)?.[1]?.toLowerCase()

  // The project's own list first: a file it has is a file, and no rule about shape gets a say.
  const listed = !trailing && (bare || extension !== undefined) && known.has(path)

  if (!listed) {
    if (folderNamed(path, lastSegment, extension, trailing, separated, named, known)) {
      return { path, folder: true }
    }

    // A last segment without an extension is a directory, or a word we cannot tell from one.
    if (!extension) return null

    // A separator or a line number makes the shape a path by itself; a bare name has to earn it by its
    // extension, or every `state.items` in an answer becomes a link to a file that was never there.
    const shaped = separated || named || (bare && KNOWN_EXTENSIONS.has(extension))
    if (!shaped) return null
  }

  if (!named) return { path }

  return {
    path,
    line,
    ...(column === undefined ? {} : { column }),
    ...(endLine === undefined ? {} : { endLine }),
    // Only alongside a column: "15:33-40" is a piece of one line, while "15-20" is a piece of the file and
    // its end is a line rather than a character in one.
    ...(column === undefined || endColumn === undefined ? {} : { endColumn }),
  }
}

/**
 * The file a markdown link leads to - what stands in the brackets of `[the plan](docs/plan.md#steps)` - or
 * nothing when it leads to none.
 *
 * A link's destination is written the way an address is, so a letter outside ASCII may come percent-encoded:
 * it is decoded before anything is asked about it, or an encoded network path would walk past the refusal.
 * What follows the `#` is a section of the file, unless the `#` is a letter of the name: `docs/note#1.md`.
 */
export const linkRef = (destination: string): FileRef | null => {
  let path = destination
  try {
    path = decodeURIComponent(destination)
  } catch {
    // A percent sign that encodes nothing belongs to the name.
  }
  path = path.trim()

  // A place in this very answer rather than a file.
  if (path.startsWith('#')) return null

  const [, name = path, section] = (!HASH_LINE.test(path) && SECTION.exec(path)) || []
  const file = pathRef(name, true, NOTHING_KNOWN)
  return file && section ? { ...file, section } : file
}

/**
 * Whether this path names a folder - and one worth a click, which is a stricter question.
 *
 * The project's own list answers first, exactly as it does for a file: a folder it has is a folder,
 * whatever the name looks like, and that is the only way `webview/src/feed` written without a slash at
 * the end is told from `и/или`. A separator is still required, so that a bare `utils` does not turn the
 * word into a link across an answer.
 *
 * Past the list two shapes say "folder" plainly: a separator at the end, and a dot-name the list of known
 * dotfiles does not have. Neither is enough on its own, because a link that leads nowhere is worse than
 * plain text and `foo/bar/` inside a comment is a shape rather than a place - so the path has to start at
 * a root as well, and then the IDE can go and look (see OpenInEditor).
 *
 * A line number wins over all of it: nobody writes one after a folder, and `Foo.kt:12` is an edit
 * someone wants to see.
 */
const folderNamed = (
  path: string,
  lastSegment: string,
  extension: string | undefined,
  trailing: boolean,
  separated: boolean,
  named: boolean,
  known: KnownFiles,
): boolean => {
  if (named) return false
  if (separated && known.folder(path)) return true

  const shaped = trailing || (DOT_NAME.test(lastSegment) && !KNOWN_EXTENSIONS.has(extension ?? ''))
  return shaped && ROOTED.test(path)
}

/** A figure a person wrote, or nothing: a zero and a nonsense are the same as unsaid. */
const number = (text: string | undefined): number | undefined => {
  if (!text) return undefined
  const value = Number(text)
  return Number.isFinite(value) && value > 0 ? value : undefined
}

/** One piece of ordinary text: either a stretch of it, or a file it names. */
export interface TextRun {
  text: string
  /** The file this stretch names, when it names one. Absent for everything else. */
  ref?: FileRef
}

/** Whitespace splits candidates apart: a path in a sentence ends where the space begins. */
const TOKENS = /\S+/g

/**
 * The same text, with the files named inside it picked out - for the places where the agent writes a path
 * without marking it as code at all.
 *
 * That is most places, as it turns out: asked for a list of files, the agent answers with bare lines, and
 * a list of paths that cannot be clicked is exactly the retyping this was built to remove. A fenced block
 * of them goes the same way (see ParagraphView).
 *
 * The rule is stricter here than in backticks: a path must carry a separator or a line number, unless
 * the project is known to have a file of that name (see KnownFiles). In prose a bare "Node.js" is a name
 * far more often than a file, and a sentence peppered with links that open nothing is worse than one
 * with no links at all.
 *
 * Every character of the original comes back out, in order - the runs are the text, cut rather than
 * rewritten - so a block of code still reads exactly as the agent wrote it.
 */
export const withFileRefs = (text: string, known: KnownFiles = NOTHING_KNOWN): TextRun[] => {
  const runs: TextRun[] = []
  let last = 0

  for (const match of text.matchAll(TOKENS)) {
    const token = match[0]
    const at = match.index

    // The punctuation of the sentence is not part of the name, and it stays outside the link.
    const core = token.replace(EDGES, '')
    if (!core) continue

    const ref = fileRef(core, false, known)
    if (!ref) continue

    const start = at + token.indexOf(core)
    if (start > last) runs.push({ text: text.slice(last, start) })
    runs.push({ text: core, ref })
    last = start + core.length
  }

  if (last < text.length) runs.push({ text: text.slice(last) })
  return runs
}
