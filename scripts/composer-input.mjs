/**
 * The input field under the keyboard: fast typing, Asian input methods, editing in the middle.
 *
 * The field is not an ordinary input - it is a contentEditable with live chips in it, and it takes keys
 * away from the browser for the hint, the history, the chips and for sending. Every such interception is
 * a chance to take a key that belonged to somebody else, and the somebody who suffers first is an input
 * method assembling a character: Enter confirms its candidate, Tab and the arrows walk its list, the
 * digits pick from it, Escape throws the half-typed character away.
 *
 * So this runs the real panel (the harness renders the very same App, see webview/src/harness) in a real
 * browser and drives it two ways at once:
 *
 *   - plain typing, with no input method anywhere - the regression half. Sending, the line break, the
 *     history, undo, the hint, the chips, Escape and the digit hotkeys must behave exactly as before;
 *   - a genuine composition through the browser's own engine (CDP Input.imeSetComposition, the same path
 *     a Korean or Chinese keyboard takes) - the half that used to be broken.
 *
 * It also measures the keystroke: how long it takes from the key to the next frame, plainly, during a
 * composition and with the "@" hint open over a large project.
 *
 * How to run it:
 *
 *   cd webview && pnpm dev            # the harness on :5173, in a terminal of its own
 *   npm i playwright --prefix /tmp/acc-shots      # once: Playwright is not a dependency of this repo
 *   PLAYWRIGHT=/tmp/acc-shots/node_modules/playwright/index.mjs node scripts/composer-input.mjs
 *
 * Exits non-zero on the first failed check, so it can stand in a chain. HEADED=1 shows the browser.
 *
 * Playwright is deliberately not in package.json - see the same note in screenshots.mjs.
 */

/** An ES module ignores NODE_PATH, so the path has to arrive as a path rather than as a lookup root. */
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright')

const BASE = 'http://localhost:5173/harness.html'
const FIELD = '[contenteditable="true"]'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const results = []
/** What the panel was being asked to do when something went wrong - a crash names the check it fell on. */
let doing = 'starting up'
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  results.push({ ok, name, got, want })
  doing = name
  console.log(`${ok ? '  ok' : 'FAIL'}  ${name}`)
  if (!ok) console.log(`        got:  ${JSON.stringify(got)}\n        want: ${JSON.stringify(want)}`)
}

const browser = await chromium.launch({ headless: !process.env.HEADED })
const page = await browser.newPage({ viewport: { width: 900, height: 900 } })
const crashes = []
page.on('pageerror', (error) => crashes.push(`after "${doing}": ${error}`))

await page.goto(BASE)
await sleep(1200)

const cdp = await page.context().newCDPSession(page)

// --- Driving the panel ------------------------------------------------------

/**
 * A scenario is picked by its own name in the harness's list. Every check starts from one, because a
 * panel with no conversation shows the login gate instead of the field.
 */
const scenario = async (name, settle = 2500) => {
  await page.getByText(name, { exact: true }).click()
  await sleep(settle)
  await watchOutgoing()
}

/**
 * What the panel sent to the IDE. The harness's bridge is rebuilt on every scenario, so the wrapper is
 * put back on after each one.
 */
const watchOutgoing = () =>
  page.evaluate(() => {
    window.__outgoing = []
    const original = window.__accSend
    if (!original || original.__watched) return
    const watched = (payload) => {
      window.__outgoing.push(payload)
      return original(payload)
    }
    watched.__watched = true
    window.__accSend = watched
  })

const outgoing = (type) => page.evaluate((t) => window.__outgoing.filter((p) => p.includes(`"${t}"`)).length, type)
const forgetOutgoing = () => page.evaluate(() => { window.__outgoing = [] })

const text = () => page.$eval(FIELD, (node) => node.textContent)
const chips = () => page.$eval(FIELD, (node) => node.querySelectorAll('[contenteditable="false"]').length)
const hintHas = (needle) => page.evaluate((n) => document.body.innerText.includes(n), needle)

/** Empty the field the way a person would not: straight through the DOM, so no check depends on another. */
const clear = async () => {
  await page.click(FIELD)
  await page.$eval(FIELD, (node) => {
    node.innerHTML = ''
    node.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await sleep(150)
}

const caretAt = async (fromEnd) => {
  for (let i = 0; i < fromEnd; i++) await page.keyboard.press('ArrowLeft')
}

/** The project's file list: the panel is normally sent one by the IDE, the harness sends none. */
const sendFiles = (files) => page.evaluate((list) => window.__accReceive?.({ type: 'files', files: list }), files)

// --- Composition ------------------------------------------------------------

/**
 * A step of a genuine composition. Not a synthetic event: imeSetComposition goes through the same engine
 * path a keyboard's input method does, so the browser really holds an unfinished character in the field
 * and really raises isComposing on the keys that follow.
 */
const composing = async (value) => {
  await cdp.send('Input.imeSetComposition', { text: value, selectionStart: value.length, selectionEnd: value.length })
  await sleep(40)
}

/** The candidate is confirmed - the only thing that ends a composition (a dispatched Enter does not). */
const confirm = async (value) => {
  await cdp.send('Input.insertText', { text: value })
  await sleep(150)
}

const composeWord = async (steps, final) => {
  for (const step of steps) await composing(step)
  await confirm(final)
}

// ============================================================================
// The regression half: no input method anywhere, everything as a Latin keyboard sees it
// ============================================================================

console.log('\nplain typing (no input method)\n')

await scenario('A single call')

await clear()
await page.click(FIELD)
const FAST = 'The quick brown fox jumps over the lazy dog 0123456789 and keeps on typing'
await page.keyboard.type(FAST, { delay: 0 })
await sleep(400)
check('fast typing loses nothing', await text(), FAST)

await clear()
await page.click(FIELD)
await page.keyboard.type('hello world', { delay: 8 })
await sleep(200)
await caretAt(5)
await page.keyboard.type('BIG ', { delay: 0 })
await sleep(300)
check('typing in the middle stays in the middle', await text(), 'hello BIG world')

await clear()
await page.click(FIELD)
await page.keyboard.type('hello world', { delay: 8 })
await sleep(200)
await caretAt(5)
await page.evaluate(() => {
  const transfer = new DataTransfer()
  transfer.setData('text/plain', 'PASTED ')
  document
    .querySelector('[contenteditable="true"]')
    .dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }))
})
await sleep(300)
check('a paste lands where the caret stood', await text(), 'hello PASTED world')

/**
 * The field with every chip as [chip]: where an attachment stands rather than what its caption says. Any
 * other element the browser put in reads as its text, the way the message is read off the field.
 */
const shape = () =>
  page.$eval(FIELD, (node) =>
    Array.from(node.childNodes)
      .map((child) => (child.getAttribute?.('contenteditable') === 'false' ? '[chip]' : child.textContent))
      .join(''),
  )

/** The chips' captions in the order they stand - inside each chip's shadow root (see renderChipNode). */
const captions = () =>
  page.$$eval(`${FIELD} > [contenteditable="false"]`, (nodes) => nodes.map((node) => node.shadowRoot.textContent))

/** The quotes' numbers in the order they stand in the field. */
const quoteNumbers = async () =>
  (await captions()).map((label) => label.split(':')[0]).filter((label) => label.startsWith('ref'))

/**
 * A quote is taken by marking words in an answer, and that takes the page's one selection away from the
 * field: the quote has to land where the caret stood before that, not at the end of the draft (see
 * noteCaret). The menu acts on mousedown, which keeps the words marked (see SelectionMenu).
 */
const quoteFromFeed = async () => {
  const box = await (await page.$('[data-copyable]')).boundingBox()
  await page.mouse.move(box.x + 10, box.y + 50)
  await page.mouse.down()
  await page.mouse.move(box.x + 120, box.y + 50, { steps: 8 })
  await page.mouse.up()
  await sleep(300)
  await page.getByRole('button', { name: /quote/i }).first().dispatchEvent('mousedown')
  await sleep(400)
}

await clear()
await page.click(FIELD)
await page.keyboard.type('one', { delay: 5 })
await page.keyboard.press('Shift+Enter')
await page.keyboard.type('two', { delay: 5 })
await page.keyboard.press('Shift+Enter')
await page.keyboard.type('three', { delay: 5 })
// The end of the first line: back over "three", a break, "two" and a break.
await caretAt(10)
await sleep(200)
await quoteFromFeed()
check('a quote lands where the caret stood in a draft of several lines', await shape(), 'one [chip] \ntwo\nthree')
await page.keyboard.type('X', { delay: 5 })
check('and the typing goes on right past it', await shape(), 'one [chip] X\ntwo\nthree')
// The very start of the field, in front of the quote just taken.
await page.evaluate(() => {
  const root = document.querySelector('[contenteditable="true"]')
  const range = document.createRange()
  range.setStart(root.firstChild, 0)
  range.collapse(true)
  window.getSelection().removeAllRanges()
  window.getSelection().addRange(range)
})
await sleep(200)
await quoteFromFeed()
check('a quote put in front of another one is numbered first', await quoteNumbers(), ['ref1', 'ref2'])

await clear()
await page.click(FIELD)
await page.keyboard.type('one', { delay: 5 })
await page.keyboard.down('Shift')
await page.keyboard.press('Enter')
await page.keyboard.up('Shift')
await page.keyboard.type('two', { delay: 0 })
await sleep(300)
check('shift+enter breaks the line', await text(), 'one\ntwo')

await clear()
await page.click(FIELD)
await page.keyboard.type('a message that goes out', { delay: 5 })
await sleep(250)
await forgetOutgoing()
await page.keyboard.press('Enter')
await sleep(400)
check('enter sends', await outgoing('prompt'), 1)
check('enter empties the field', await text(), '')

await page.keyboard.press('ArrowUp')
await sleep(300)
check('the up arrow brings the sent message back', await text(), 'a message that goes out')

await clear()
await page.click(FIELD)
await page.keyboard.type('undone', { delay: 5 })
await sleep(800)
await page.keyboard.press('Meta+z')
await sleep(300)
check('undo takes the typing back', await text(), '')
await page.keyboard.press('Meta+Shift+z')
await sleep(300)
check('redo puts it back', await text(), 'undone')

await clear()
await page.click(FIELD)
await page.keyboard.type('/mod', { delay: 10 })
await sleep(300)
check('the command hint opens', await hintHas('model'), true)
await page.keyboard.press('Tab')
await sleep(300)
check('tab picks the command out of the hint', await chips(), 1)

await sendFiles(['src/panel/Composer.tsx', 'src/panel/Feed.tsx', 'README.md'])
await clear()
await page.click(FIELD)
await page.keyboard.type('@Comp', { delay: 10 })
await sleep(300)
check('the file hint opens', await hintHas('Composer.tsx'), true)
await page.keyboard.press('Enter')
await sleep(300)
check('enter picks the file out of the hint', await chips(), 1)

await page.keyboard.press('ArrowLeft')
await sleep(150)
await page.keyboard.press('Backspace')
await sleep(300)
check('backspace removes the chip the arrow reached', await chips(), 0)

/** A file chip at the caret, picked out of the "@" hint the way a person picks it. */
const fileChip = async () => {
  await page.keyboard.type('@Comp', { delay: 10 })
  await sleep(300)
  await page.keyboard.press('Enter')
  await sleep(300)
}

/** A line of its own: the chip after a typed break rather than at the very start of the field. */
const afterBreak = async () => {
  await page.keyboard.type('first', { delay: 5 })
  await page.keyboard.press('Shift+Enter')
  await fileChip()
  await page.keyboard.type('abc', { delay: 5 })
}

/**
 * The chip first on the field's second line without any break: text in front of it, as long as it takes
 * for the chip to wrap. Put in straight through the DOM - typing it a letter at a time until the chip
 * wraps would take longer than everything else here. Returns that text.
 */
const afterWrap = async () => {
  await fileChip()
  await page.keyboard.type('abc', { delay: 5 })
  return page.$eval(FIELD, (root) => {
    const chip = root.querySelector('[contenteditable="false"]')
    const filler = document.createTextNode('')
    root.insertBefore(filler, chip)
    for (let length = 1; length < 400; length++) {
      filler.textContent = 'word '.repeat(80).slice(0, length)
      const letter = document.createRange()
      letter.setStart(filler, 0)
      letter.setEnd(filler, 1)
      const box = chip.getBoundingClientRect()
      if (box.top > letter.getBoundingClientRect().bottom - 2 && box.left - root.getBoundingClientRect().left < 14) {
        const end = document.createRange()
        end.selectNodeContents(root)
        end.collapse(false)
        window.getSelection().removeAllRanges()
        window.getSelection().addRange(end)
        return filler.textContent
      }
    }
    return null
  })
}

/**
 * Home on a line that begins with a chip. Chromium used to put the caret on the chip's caption, where it
 * vanished and the next keys typed nothing; Shift+Home ended the selection there the same way (see
 * renderChipNode). Checked by what a typed key does rather than by where the selection says it stands.
 */
const homeThenType = async (build, keys) => {
  await clear()
  await page.click(FIELD)
  const before = (await build()) ?? ''
  await page.keyboard.press(keys)
  await page.keyboard.type('X', { delay: 0 })
  await sleep(200)
  return { before, shape: await shape() }
}

let typed = await homeThenType(async () => {
  await fileChip()
  await page.keyboard.type('abc', { delay: 5 })
}, 'Home')
check('home stops in front of a chip that starts the field', typed.shape, 'X[chip] abc')

typed = await homeThenType(async () => {
  await fileChip()
  await fileChip()
  await page.keyboard.type('abc', { delay: 5 })
}, 'Home')
check('home stops in front of the first of two chips', typed.shape, 'X[chip] [chip] abc')

typed = await homeThenType(afterBreak, 'Home')
check('home stops in front of a chip after a typed break', typed.shape, 'first\nX[chip] abc')

typed = await homeThenType(afterWrap, 'Home')
check('home stops in front of a chip a wrapped line starts with', typed.shape, `${typed.before}X[chip] abc`)

typed = await homeThenType(async () => {
  await fileChip()
  await page.keyboard.type('abc', { delay: 5 })
}, 'Shift+Home')
check('shift+home takes the chip in with the line', typed.shape, 'X')

typed = await homeThenType(afterBreak, 'Shift+Home')
check('shift+home after a typed break stops at the break', typed.shape, 'first\nX')

typed = await homeThenType(afterWrap, 'Shift+Home')
check('shift+home on a wrapped line stops at the wrap', typed.shape, `${typed.before}X`)

/** Elements in the field that are neither a chip nor a line break: what Chromium wrapped typed text in. */
const strays = () =>
  page.$eval(`${FIELD} > *`, (nodes) => nodes.filter((node) => node.getAttribute('contenteditable') !== 'false' && node.tagName !== 'BR').length)

/** The text of the last message the panel sent - the field read the way the agent will get it. */
const lastSent = () =>
  page.evaluate(() => {
    const prompt = window.__outgoing.filter((payload) => payload.includes('"prompt"')).at(-1)
    return prompt ? JSON.parse(prompt).text : null
  })

// Typing over a selection that begins beside a chip: Chromium carries the chip's look over to the letter in
// elements of its own, and those read as a line of their own (see unwrapStrays).
typed = await homeThenType(afterBreak, 'Shift+Home')
check('what is typed over a selection leaves no wrapper in the field', await strays(), 0)
await forgetOutgoing()
await page.keyboard.press('Enter')
await sleep(400)
check('and the message goes out without a stray line break', await lastSent(), 'first\nX')

// The arrows' own way in front of a chip (see handleChipKey): one press lights the chip up, the next puts
// the caret before it. After a typed break that caret used to take the next letter to the line above.
await clear()
await page.click(FIELD)
await afterBreak()
await caretAt(6)
await page.keyboard.type('X', { delay: 0 })
await sleep(200)
check('the arrows pass a chip after a typed break and type in front of it', await shape(), 'first\nX[chip] abc')

// Delete in front of a chip takes the chip out at once: left to the browser, the first press only stepped up
// to it (see handleChipKey). The caret comes there from the left, so that it stands in the text itself.
await clear()
await page.click(FIELD)
await page.keyboard.type('aaa ', { delay: 5 })
await fileChip()
await page.keyboard.type('ccc', { delay: 5 })
await page.keyboard.press('Home')
for (let step = 0; step < 4; step++) await page.keyboard.press('ArrowRight')
await page.keyboard.press('Delete')
await sleep(200)
check('one delete removes the chip in front of the caret', await shape(), 'aaa ccc')

// A step by a word over a chip: the browser stood still in front of it and behind it (see stepWordOverChip).
// The word key is Option on a Mac and Ctrl elsewhere.
const WORD = process.platform === 'darwin' ? 'Alt' : 'Control'
const wordSteps = async (key, count) => {
  for (let step = 0; step < count; step++) await page.keyboard.press(`${WORD}+${key}`)
  await sleep(100)
}

await clear()
await page.click(FIELD)
await page.keyboard.type('aaa ', { delay: 5 })
await fileChip()
await page.keyboard.type('ccc', { delay: 5 })
// Back over "ccc", then up to the chip's far edge, then over it: three steps.
await wordSteps('ArrowLeft', 3)
await page.keyboard.type('X', { delay: 0 })
await sleep(150)
check('ctrl+left steps over a chip', await shape(), 'aaa X[chip] ccc')
await wordSteps('ArrowRight', 1)
await page.keyboard.type('Y', { delay: 0 })
await sleep(150)
check('ctrl+right steps over it again', await shape(), 'aaa X[chip]Y ccc')

await clear()
await page.click(FIELD)
await fileChip()
await page.keyboard.type('ccc', { delay: 5 })
await wordSteps('ArrowLeft', 3)
await page.keyboard.type('X', { delay: 0 })
await sleep(150)
check('ctrl+left steps over a chip that starts the field', await shape(), 'X[chip] ccc')

await clear()
await page.click(FIELD)
await page.keyboard.type('aaa', { delay: 5 })
await page.keyboard.press('Shift+Enter')
await fileChip()
await page.keyboard.type('ccc', { delay: 5 })
await wordSteps('ArrowLeft', 3)
await page.keyboard.type('X', { delay: 0 })
await sleep(150)
check('ctrl+left steps over a chip a typed break precedes', await shape(), 'aaa\nX[chip] ccc')

await clear()
await page.click(FIELD)
await fileChip()
await fileChip()
await page.keyboard.type('ccc', { delay: 5 })
await wordSteps('ArrowLeft', 7)
await page.keyboard.type('X', { delay: 0 })
await sleep(150)
check('ctrl+left walks back over two chips in a row', await shape(), 'X[chip] [chip] ccc')

await clear()
await page.click(FIELD)
await page.keyboard.type('aaa ', { delay: 5 })
await fileChip()
await page.keyboard.type('ccc', { delay: 5 })
await page.keyboard.press(`${WORD}+Shift+ArrowLeft`)
await page.keyboard.press(`${WORD}+Shift+ArrowLeft`)
await page.keyboard.press(`${WORD}+Shift+ArrowLeft`)
await page.keyboard.type('X', { delay: 0 })
await sleep(150)
check('ctrl+shift+left takes the chip into the selection', await shape(), 'aaa X')

/** A picture pasted at the caret, as a screenshot comes off the clipboard. */
const pastePicture = () =>
  page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 8 + Math.floor(Math.random() * 8)
    canvas.height = 8
    canvas.getContext('2d').fillRect(0, 0, 8, 8)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], 'shot.png', { type: 'image/png' }))
    document
      .querySelector('[contenteditable="true"]')
      .dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  })

await clear()
await page.click(FIELD)
await pastePicture()
await sleep(600)
await pastePicture()
await sleep(600)
// The first picture's cross: a real click on the button inside the chip.
await page.locator(`${FIELD} > [contenteditable="false"] >> nth=0`).locator('button').click()
await sleep(300)
check('the picture left after the first is removed is renumbered on screen', await captions(), ['Image #1×'])

await clear()
await page.click(FIELD)
await page.keyboard.type('/mod', { delay: 10 })
await sleep(300)
await forgetOutgoing()
await page.keyboard.press('Escape')
await sleep(300)
check('escape closes the hint without stopping the turn', await outgoing('stop'), 0)

await scenario('A burst of calls in a row', 1200)
await page.click(FIELD)
await forgetOutgoing()
await page.keyboard.press('Escape')
await sleep(400)
check('escape stops the running turn', await outgoing('stop'), 1)

await scenario('A burst of calls in a row', 1200)
await page.click(FIELD)
await forgetOutgoing()
await page.keyboard.down('Shift')
await page.keyboard.press('Tab')
await page.keyboard.up('Shift')
await sleep(400)
check('shift+tab drives the mode round', await outgoing('setMode'), 1)

await scenario('Waiting for a permission', 3000)
await clear()
await forgetOutgoing()
await page.keyboard.press('2')
await sleep(400)
check('a digit answers the permission while the field is empty', await outgoing('permissionDecision'), 1)

// ============================================================================
// The Asian half: a genuine composition through the browser's engine
// ============================================================================

console.log('\nan input method assembling characters\n')

await scenario('A single call')

await clear()
await page.click(FIELD)
await composeWord(['ㅇ', '아', '안', '안ㄴ', '안녀', '안녕'], '안녕')
await composeWord(['ㅎ', '하', '핫', '하세'], '하세')
await composeWord(['ㅇ', '요'], '요')
check('a korean sentence assembles', await text(), '안녕하세요')

await clear()
await page.click(FIELD)
await composeWord(['n', 'ni', 'nih', 'niha', 'nihao'], '你好')
check('chinese pinyin assembles', await text(), '你好')

await clear()
await page.click(FIELD)
await page.keyboard.type('start end', { delay: 8 })
await sleep(200)
await caretAt(3)
await composeWord(['n', 'ni', 'nihao'], '你好')
check('an input method works in the middle too', await text(), 'start 你好end')

/**
 * A word, a paste, a word. The paste used to leave an empty text node behind the chip, and the browser
 * dropped the next composition after its first letter, keeping that letter as text: "wocao" came out as
 * "w我草" (reported from IntelliJ IDEA). Only after something typed - in an empty field there was nothing
 * for the paste to split. See insertAtRange in composerDom.ts.
 */
await clear()
await page.click(FIELD)
await composeWord(['w', 'wo'], '我')
await page.evaluate(() => {
  const transfer = new DataTransfer()
  transfer.setData('text/plain', 'line one of the paste\nline two of the paste\n')
  document
    .querySelector('[contenteditable="true"]')
    .dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true }))
})
await sleep(300)
await composeWord(['w', 'wo', 'woc', 'woca', 'wocao'], '我草')
// What stands behind the chip - the chip's own caption is no business of this check.
const afterChip = await page.$eval(FIELD, (node) => {
  const chip = [...node.childNodes].findLast((child) => child.nodeType === 1)
  let tail = ''
  for (let next = chip?.nextSibling; next; next = next.nextSibling) tail += next.textContent
  return tail
})
check('a word composed after a paste keeps no stray letter', afterChip, ' 我草')

await sendFiles(['src/panel/Composer.tsx', 'src/panel/Feed.tsx', 'README.md'])
await clear()
await page.click(FIELD)
await page.keyboard.type('@', { delay: 10 })
await sleep(250)
await composing('C')
await composing('Co')
check('the file hint is open over the half-typed word', await hintHas('Composer.tsx'), true)
await page.keyboard.press('Enter')
await sleep(300)
check('enter confirms the candidate rather than picking a file', await chips(), 0)
await page.keyboard.press('Tab')
await sleep(300)
check('tab does not pick a file either', await chips(), 0)
await page.keyboard.press('ArrowDown')
await page.keyboard.press('ArrowDown')
await sleep(250)
check('the arrows leave the hint alone', await chips(), 0)
await confirm('好')
await sleep(200)
// The confirming keys above ended the composition, exactly as a real one would: what was in the buffer
// stayed as text and the confirmed character followed it.
check('the confirmed character lands in the field', await text(), '@Co好')

await clear()
await page.click(FIELD)
await page.keyboard.type('/mod', { delay: 10 })
await sleep(300)
await composing('e')
await page.keyboard.press('Enter')
await sleep(300)
check('enter does not pick a command out of the hint either', await chips(), 0)
await confirm('e')
await sleep(250)

await scenario('A burst of calls in a row', 1200)
await page.click(FIELD)
await composing('n')
await composing('ni')
await forgetOutgoing()
await page.keyboard.press('Escape')
await sleep(400)
check('escape throws the character away without stopping the turn', await outgoing('stop'), 0)

await scenario('A burst of calls in a row', 1200)
await page.click(FIELD)
await composing('n')
await composing('ni')
await forgetOutgoing()
await page.keyboard.down('Shift')
await page.keyboard.press('Tab')
await page.keyboard.up('Shift')
await sleep(400)
check('shift+tab does not change the mode mid-character', await outgoing('setMode'), 0)

await scenario('Waiting for a permission', 3000)
await clear()
await page.click(FIELD)
await composing('n')
await composing('ni')
await forgetOutgoing()
await page.keyboard.press('2')
await sleep(400)
check('a digit picks a candidate rather than answering the permission', await outgoing('permissionDecision'), 0)

await scenario('A question with options', 3000)
await clear()
await page.click(FIELD)
await composing('n')
await composing('ni')
await forgetOutgoing()
await page.keyboard.press('Enter')
await sleep(400)
check('enter does not answer the question mid-character', await outgoing('askAnswer'), 0)

/**
 * The habit the whole thing exists for: the first Enter confirms the candidate, the second sends. The
 * second must not find a draft the panel still counts as empty (see handleCompositionEnd).
 */
await scenario('A single call')
await clear()
await page.click(FIELD)
await composeWord(['n', 'ni', 'nihao'], '你好')
await forgetOutgoing()
await page.keyboard.press('Enter')
await sleep(400)
check('the enter after the character sends the message', await outgoing('prompt'), 1)
check('and empties the field', await text(), '')

/** A command typed by an input method still becomes a chip - once the character is finished, not before. */
await clear()
await page.click(FIELD)
await page.keyboard.type('/model', { delay: 8 })
await sleep(200)
await composing(' ')
check('the command stays plain text while the character is unfinished', await chips(), 0)
await confirm(' ')
await sleep(300)
check('and becomes a chip as soon as it is finished', await chips(), 1)

/**
 * A Latin keyboard meets this path too: press-and-hold on a Mac and the dead keys of the European
 * layouts open an accent menu through the very same composition.
 */
await scenario('Waiting for a permission', 3000)
await clear()
await page.click(FIELD)
await page.keyboard.type('caf', { delay: 8 })
await sleep(150)
await composing('e')
await forgetOutgoing()
await page.keyboard.press('2')
await sleep(300)
check('a digit over the accent menu does not answer the permission', await outgoing('permissionDecision'), 0)
await confirm('é')
await sleep(200)
check('the accented letter lands in the field', await text(), 'café2')

// ============================================================================
// The keystroke, measured
// ============================================================================

console.log('\nkeystroke to the next frame, milliseconds\n')

const measure = async (label, run) => {
  await page.evaluate(() => {
    window.__lat = []
    const node = document.querySelector('[contenteditable="true"]')
    if (node.__measured) return
    node.__measured = true
    // A composition sends no keydown of its own - its clock starts on its own event, otherwise the
    // measurement would count the pauses between the driver's steps.
    const start = () => { window.__t0 = performance.now() }
    node.addEventListener('keydown', start)
    node.addEventListener('compositionupdate', start)
    node.addEventListener('input', () => {
      requestAnimationFrame(() => window.__lat.push(performance.now() - window.__t0))
    })
  })
  await run()
  await sleep(400)
  const stats = await page.evaluate(() => {
    const sorted = window.__lat.slice().sort((a, b) => a - b)
    const at = (q) => Math.round((sorted[Math.floor(sorted.length * q)] ?? 0) * 10) / 10
    return { n: sorted.length, p50: at(0.5), p90: at(0.9), max: Math.round((sorted.at(-1) ?? 0) * 10) / 10 }
  })
  console.log(`  ${label}: ${JSON.stringify(stats)}`)
}

await scenario('A burst of calls in a row', 2500)
await clear()
await page.click(FIELD)
await measure('plain typing, busy feed', () =>
  // A millisecond apart is already about fifty characters a second - faster than a person types, and the
  // fastest this measures anything real. Zero apart is not a faster typist but a different thing entirely:
  // the events then arrive closer together than the panel commits a frame, and the feed's own repaint
  // chain (nothing to do with the field) runs into React's nested-update limit.
  page.keyboard.type('measuring one keystroke inside a busy panel 0123456789', { delay: 1 }),
)

await clear()
await page.click(FIELD)
await measure('during a composition', async () => {
  for (let word = 0; word < 6; word++) await composeWord(['n', 'ni', 'nih', 'niha', 'nihao'], '你好')
})

/** A big project: the hint searches the paths on every repaint unless the search is remembered. */
await sendFiles(Array.from({ length: 4000 }, (_, i) => `src/module${i % 40}/component${i}/index.tsx`))
await clear()
await page.click(FIELD)
await measure('with the "@" hint open over 4000 paths', () => page.keyboard.type('@component1', { delay: 0 }))

// ============================================================================

await browser.close()

const failed = results.filter((result) => !result.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (crashes.length > 0) console.log(`\nthe page threw:\n${crashes.slice(0, 5).join('\n')}`)
if (failed.length > 0 || crashes.length > 0) process.exit(1)
