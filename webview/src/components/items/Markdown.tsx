import { Reveal } from 'smooth-stream-text/react'
import { createElement, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { fileRef, linkRef } from '../../feed/paths'
import { parseInline } from '../../feed/markdown'
import type { Paragraph, TableAlign, TableData, TextPart } from '../../feed/types'
import { copyToClipboard } from '../../clipboard'
import { CopyButton } from './CopyButton'
import { Formula } from './Formula'
import { PathLink, withPathLinks } from './PathLink'
import { pastMenu } from '../Menu'
import s from '../feed.module.css'
import { useKnownFiles, useMissingFiles, useOpenFile } from '../../hooks/useOpenFile'
import { useT } from '../../i18n'
import {
  highlight,
  highlightVersion,
  languageOf,
  loadLanguage,
  sliceTokens,
  subscribeHighlight,
  type Token,
} from '../../highlight'

/**
 * Parsed markdown on screen - one and the same for the agent's answer and for a plan.
 *
 * A plan used to be drawn with a simplified "number + line" layout of its own, and its markup was lost
 * entirely: bold text showed up as asterisks, nested items became steps of equal standing with new
 * numbering, and everything that was not a list item (section headings, explanatory paragraphs)
 * disappeared altogether. Here both show one and the same thing - what the agent wrote.
 *
 * `reveal` switches on the word-by-word reveal wave: a printing answer needs it, while a finished plan,
 * which appears all at once, is only hindered by it.
 */
interface MarkdownProps {
  paragraphs: Paragraph[]
  reveal?: boolean
  onOpenLink: (url: string) => void
}

export const Markdown = ({ paragraphs, reveal = false, onOpenLink }: MarkdownProps) => (
  <>
    {paragraphs.map((paragraph, index) => (
      <ParagraphView key={index} paragraph={paragraph} reveal={reveal} onOpenLink={onOpenLink} />
    ))}
  </>
)

/** The indent of one nesting level in a list. */
const INDENT_PX = 14

/** What an ordinary list item is marked with - wherever the agent's text is drawn (see Glance too). */
export const BULLET = '—'

const ParagraphView = ({
  paragraph,
  reveal,
  onOpenLink,
}: {
  paragraph: Paragraph
  reveal: boolean
  onOpenLink: (url: string) => void
}) => {
  const t = useT()

  if (paragraph.codeBlock) {
    const code = paragraph.parts.map((part) => part.text).join('')

    // A button of its own on every block: copying a whole answer to take one command out of it means
    // cleaning the whole account away around it afterwards.
    return (
      <div className={s.codeBlockWrap}>
        <CodeBlock code={code} info={paragraph.info} reveal={reveal} />
        <CopyButton text={code} className={s.codeCopy} title={t.feed.copyBlock} />
      </div>
    )
  }

  // A formula of its own, before the table and after the code block - it is a slab across the answer just
  // as they are, and it carries its whole text in one part just as a code block does, so there is nothing
  // here to join: reaching for that one part directly saves an array walk on every frame of a printing
  // answer.
  if (paragraph.math) return <Formula latex={paragraph.parts[0]?.text ?? ''} display />

  if (paragraph.table) return <TableView table={paragraph.table} reveal={reveal} onOpenLink={onOpenLink} />

  const paraClass = [
    s.para,
    paragraph.bullet && s.paraBullet,
    paragraph.heading && s.paraHeading,
    paragraph.quote && s.paraQuote,
  ]
    .filter(Boolean)
    .join(' ')

  const depth = paragraph.depth ?? 0

  return (
    <div className={paraClass} style={depth > 0 ? { marginLeft: depth * INDENT_PX } : undefined}>
      {/* A numbered item stays numbered: a step's own number matters more than a uniform dash - that is
          what a step is referred to by. */}
      {paragraph.bullet ? <span className={s.bullet}>{paragraph.marker ?? BULLET} </span> : null}
      {paragraph.parts.map((part, index) => (
        <PartView key={index} part={part} reveal={reveal} onOpenLink={onOpenLink} />
      ))}
    </div>
  )
}

const ALIGN_CLASS: Record<Exclude<TableAlign, undefined>, string> = {
  center: s.tableCellCenter,
  right: s.tableCellRight,
  left: '',
}

const alignClass = (align: TableAlign): string | undefined => (align ? ALIGN_CLASS[align] : undefined)

/**
 * A table out of the agent's answer - `| a | b |` with a `|---|---|` separator after it (see
 * parseTableAt). The cells are parsed by the same parseInline as ordinary text - code, bold and links
 * inside a table work exactly the same.
 *
 * Each cell's content sits in a span of its own. At the desk it is an ordinary inline span and changes
 * nothing; on a phone it is the block that caps how wide a column may grow (see .tableCell).
 */
const TableView = ({
  table,
  reveal,
  onOpenLink,
}: {
  table: TableData
  reveal: boolean
  onOpenLink: (url: string) => void
}) => (
  <div className={s.tableWrap}>
    <table className={s.table}>
      <thead>
        <tr>
          {table.header.map((cell, index) => (
            <th key={index} className={alignClass(table.align[index])}>
              <span className={s.tableCell}>
                {cell.map((part, partIndex) => (
                  <PartView key={partIndex} part={part} reveal={reveal} onOpenLink={onOpenLink} />
                ))}
              </span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, rowIndex) => (
          <tr key={rowIndex}>
            {row.map((cell, cellIndex) => (
              <td key={cellIndex} className={alignClass(table.align[cellIndex])}>
                <span className={s.tableCell}>
                  {cell.map((part, partIndex) => (
                    <PartView key={partIndex} part={part} reveal={reveal} onOpenLink={onOpenLink} />
                  ))}
                </span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
)

/**
 * A piece of text: with the reveal wave or without it. Without it this is an ordinary span/pre - the same
 * class, the same layout, the difference being only the appearance animation.
 */
const Piece = ({
  reveal,
  as,
  className,
  children,
}: {
  reveal: boolean
  as?: 'pre' | 'span'
  className?: string
  children: string
}) =>
  reveal ? (
    <Reveal as={as} className={className}>
      {children}
    </Reveal>
  ) : (
    createElement(as ?? 'span', { className }, children)
  )

/**
 * One line of an answer's markup inside a card that is not an answer itself - a finding's summary, for
 * instance. Such a line is written in the same markdown as everything else the agent says (a path or an
 * identifier in backticks above all), and it has to read the same way there: through the same parsing and
 * the same pieces, without the paragraph layout a whole answer needs.
 */
export const Inline = ({ text, onOpenLink }: { text: string; onOpenLink: (url: string) => void }) => (
  <>
    {parseInline(text).map((part, index) => (
      <PartView key={index} part={part} reveal={false} onOpenLink={onOpenLink} />
    ))}
  </>
)

const PartView = ({
  part,
  reveal,
  onOpenLink,
}: {
  part: TextPart
  reveal: boolean
  onOpenLink: (url: string) => void
}) => {
  const emphasis = [part.strong ? s.strong : '', part.em ? s.em : ''].filter(Boolean).join(' ')

  // First of all the kinds: a formula is drawn by KaTeX rather than set in the panel's own type, so bold
  // and italic laid over it by a surrounding `**` have nothing to apply to. The reveal wave is given up
  // here for the reason it is given up on a code block holding paths - it runs over a plain string, and
  // this is a tree.
  if (part.math) return <Formula latex={part.text} display={false} />

  if (part.href) {
    const href = part.href
    return (
      <a
        href={href}
        // A link in a heading stays both a link and bold: one does not cancel the other - it is clicked,
        // but it is still a section's heading.
        className={emphasis ? `${s.link} ${emphasis}` : s.link}
        // We open it in the system browser through the host IDE: ordinary navigation would carry the
        // panel's own webview off to that address instead of showing it outside.
        onClick={(event) => {
          event.preventDefault()
          onOpenLink(href)
        }}
      >
        <Piece reveal={reveal}>{part.text}</Piece>
      </a>
    )
  }

  if (part.file) return <FileLink text={part.text} file={part.file} emphasis={emphasis} reveal={reveal} />
  if (part.code) return <InlineCode text={part.text} reveal={reveal} />
  if (part.mark) return <Piece reveal={reveal} className={s.mark}>{part.text}</Piece>
  if (emphasis) return <Piece reveal={reveal} className={emphasis}>{part.text}</Piece>
  return <PlainText text={part.text} reveal={reveal} />
}

/**
 * A stretch of ordinary text, with the files it names picked out as links.
 *
 * The agent writes paths without marking them as code most of the time - asked for a list of files it
 * answers with bare lines - and a path that cannot be clicked is the retyping this was built to remove.
 * Where there is no editor to open anything in (the phone) the text stays exactly what it was.
 */
const PlainText = ({ text, reveal }: { text: string; reveal: boolean }) => {
  const runs = withPathLinks(text, useOpenFile(), useKnownFiles())
  if (!runs) return <Piece reveal={reveal}>{text}</Piece>

  return (
    <>
      {runs.map((run, index) =>
        run.ref ? (
          <PathLink key={index} run={run}>
            <Piece reveal={reveal}>{run.text}</Piece>
          </PathLink>
        ) : (
          <Piece key={index} reveal={reveal}>
            {run.text}
          </Piece>
        ),
      )}
    </>
  )
}

/**
 * A markdown link to a file: the words of it, opening the file in the editor.
 *
 * In a link's colour, unlike a path in prose: a path says by its shape that it leads somewhere, and "the
 * plan" says nothing of the kind. Where there is no editor (the phone) there is nothing to press, and the
 * words stay the colour of the sentence.
 */
const FileLink = ({ text, file, emphasis, reveal }: { text: string; file: string; emphasis: string; reveal: boolean }) => {
  const openFile = useOpenFile()
  const ref = openFile ? linkRef(file) : null
  if (!ref) return <Piece reveal={reveal} className={emphasis || undefined}>{text}</Piece>

  return (
    <PathLink run={{ text, ref }} className={`${emphasis} ${s.fileLink}`}>
      <Piece reveal={reveal}>{text}</Piece>
    </PathLink>
  )
}

/**
 * A fenced block, with the files named inside it picked out the same way.
 *
 * Asked for "a flat list of files" the agent answers with a block of paths, and that block is the most
 * literal list of files there is - every line of it worth a click.
 *
 * A block whose fence names a language is coloured as that language (see highlight/index.ts), once the
 * language has arrived - until then, and for a fence that names nothing, it is the plain text it always
 * was. The paths inside a coloured block stay buttons, each one wrapping its own stretch of the colours.
 *
 * The reveal wave is given up on a block that holds paths or colours: it takes a plain string to run
 * over, and a fraction of a second of animation is a poor trade for a list one cannot click or code one
 * cannot read at a glance. A plain block without paths keeps it.
 */
const CodeBlock = ({ code, info, reveal }: { code: string; info?: string; reveal: boolean }) => {
  const runs = withPathLinks(code, useOpenFile(), useKnownFiles())
  const language = languageOf(info)

  // The language lands once, after the first draw. This is how a block hears about it - and only a block
  // does, as with a formula: held higher up, the arrival would redraw the whole panel.
  const arrivals = useSyncExternalStore(subscribeHighlight, highlightVersion)
  useEffect(() => {
    if (language) loadLanguage(language)
  }, [language])

  // Kept between renders with the same text: the block redraws for reasons of its own (the files the
  // project knows, the reveal of the paragraph around it), and a long block is not worth cutting again.
  const tokens = useMemo(
    () => (language ? highlight(code, language) : null),
    // `arrivals` is not read inside: it is what turns the null of a language still on its way into tokens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [code, language, arrivals],
  )

  if (tokens) {
    if (!runs) {
      return (
        <pre className={s.codeBlock}>
          <CodeTokens tokens={tokens} />
        </pre>
      )
    }

    let at = 0
    return (
      <pre className={s.codeBlock}>
        {runs.map((run, index) => {
          const stretch = sliceTokens(tokens, at, (at += run.text.length))
          return run.ref ? (
            <PathLink key={index} run={run}>
              <CodeTokens tokens={stretch} />
            </PathLink>
          ) : (
            <CodeTokens key={index} tokens={stretch} />
          )
        })}
      </pre>
    )
  }

  if (!runs) {
    return (
      <Piece reveal={reveal} as="pre" className={s.codeBlock}>
        {code}
      </Piece>
    )
  }

  return (
    <pre className={s.codeBlock}>
      {runs.map((run, index) =>
        run.ref ? (
          <PathLink key={index} run={run} />
        ) : (
          run.text
        ),
      )}
    </pre>
  )
}

/**
 * The tokens of a coloured block, nested as highlight.js nested them.
 *
 * The scope travels whole in an attribute (`title.function.invoke`) and the stylesheet picks the colour by
 * its beginning (see .codeBlock in feed.module.css): a scope a future version invents still lands on the
 * colour of its family, where a lookup table here would leave it uncoloured.
 */
const CodeTokens = ({ tokens }: { tokens: Token[] }) => (
  <>
    {tokens.map((token, index) =>
      typeof token === 'string' ? (
        token
      ) : (
        <span key={index} data-acc-hl={token.scope}>
          <CodeTokens tokens={token.children} />
        </span>
      ),
    )}
  </>
)


/** How long the copied highlight is held before the ordinary look returns. */
const COPIED_FLASH_MS = 900

/**
 * A branch's name, a flag, a path - what is most often needed out of an answer - is taken by clicking it:
 * a button of its own beside a two-word piece would be bigger than the piece.
 *
 * A click after a text selection is ignored: the selection is itself the intent to take more than this
 * one piece, and replacing the clipboard halfway through would be dishonest.
 */
const InlineCode = ({ text, reveal }: { text: string; reveal: boolean }) => {
  const t = useT()
  const openFile = useOpenFile()
  const known = useKnownFiles()
  const missing = useMissingFiles()
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timeout = setTimeout(() => setCopied(false), COPIED_FLASH_MS)
    return () => clearTimeout(timeout)
  }, [copied])

  /**
   * A path is opened rather than copied - inside an IDE that is what a click on one means, and the panel
   * stands two panes away from the editor it belongs to. Everything else in backticks keeps the copy: a
   * flag, a branch's name, an identifier are wanted in the clipboard and nowhere else.
   *
   * The tooltip says which of the two this piece is before it is clicked, so nothing here is a surprise -
   * and for a folder it says that too, because the click shows it rather than opens it (see FileRef and
   * OpenInEditor). Where there is no editor at all - the phone - there is no reference either (see
   * useOpenFile), and the path goes on copying exactly as it did.
   */
  const ref = openFile ? fileRef(text, true, known) : null
  // Pressed before and found nothing: the hover says so, and the next press asks the disk again.
  const opens = ref && missing.has(ref.path) ? t.feed.copy.missing : ref?.folder ? t.feed.copy.openFolder : t.feed.copy.openFile

  return (
    <span
      className={copied ? `${s.code} ${s.codeCopied}` : ref ? `${s.code} ${s.codeFile}` : s.code}
      data-tooltip={copied ? t.feed.copy.copied : ref ? opens : t.feed.copy.click}
      // A path opens, and so is reached past an open menu; the copy everything else does is not asked for.
      {...(ref ? pastMenu : {})}
      onClick={() => {
        if (window.getSelection()?.isCollapsed === false) return

        if (ref && openFile) {
          // The flag stays on this side: what the path is, is a question for the disk (see OpenInEditor).
          const { folder: _folder, ...request } = ref
          openFile(request)
          return
        }

        void copyToClipboard(text).then((ok) => {
          if (ok) setCopied(true)
        })
      }}
    >
      <Piece reveal={reveal}>{text}</Piece>
    </span>
  )
}
