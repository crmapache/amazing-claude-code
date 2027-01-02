/**
 * Run against the harness (pnpm dev in webview), with Playwright installed separately as in composer-input.mjs.
 * PLAYWRIGHT=/tmp/acc-shots/node_modules/playwright/index.mjs node scripts/parallel-tabs.mjs
 *
 * Check identity and reachability instead of asserting timings that depend on the machine.
 */
import assert from 'node:assert/strict'

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright')
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM })
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 900 } })
  page.setDefaultTimeout(8_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const cdp = await page.context().newCDPSession(page)
  const send = (...messages) => page.evaluate((batch) => window.__accReceive(batch), messages)
  const tab = (id) => page.locator(`[data-tab="${id}"]`)
  const pick = (id) => tab(id).click({ position: { x: 20, y: 10 } })
  const ids = ['main', 's-refunds', 's-migration', 's-e2e']
  const strip = (tabs) => ({
    type: 'sessions',
    sessions: tabs.map((id) => ({ id, groupId: id, depth: 0, kind: 'main', title: id, titleSource: 'user' })),
  })
  const chunk = (sessionId, text) => ({
    type: 'agent', sessionId,
    event: { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } },
  })

  await page.goto('http://localhost:5173/harness.html?shot=tab-calls&cp=1')
  await tab('s-refunds').locator('[class*="dotDone"]').waitFor()
  await send(...ids.map((sessionId) => ({ type: 'status', sessionId, state: 'running' })))
  for (let i = 0; i < 8; i++) await send(...ids.map((id) => chunk(id, `${id}/${i} `)))
  await page.locator('main').getByText('main/7').first().waitFor()

  // JCEF keeps the page visible to Chromium even when the IDE hides the tool window. The
  // animations must sleep, and the very first frame back must already contain the whole answer.
  await send({ type: 'panelVisibility', showing: false })
  await page.locator('[data-acc-hidden]').waitFor({ state: 'attached' })
  const dot = tab('main').locator('[class*="dotRunning"]')
  assert.equal(await dot.evaluate((node) => getComputedStyle(node).animationPlayState), 'paused')
  const caughtUp = await page.evaluate(() => new Promise((resolve) => {
    const node = document.querySelector('[data-acc-hidden]')
    const observer = new MutationObserver(() => {
      if (node.hasAttribute('data-acc-hidden')) return
      observer.disconnect()
      requestAnimationFrame(() => resolve(document.querySelector('main').textContent.includes('caught up')))
    })
    observer.observe(node, { attributes: true, attributeFilter: ['data-acc-hidden'] })
    window.__accReceive({
      type: 'agent', sessionId: 'main',
      event: { type: 'stream_event', event: {
        type: 'content_block_delta', delta: { type: 'text_delta', text: 'still working '.repeat(80) + 'caught up ' },
      } },
    })
    requestAnimationFrame(() => window.__accReceive({ type: 'panelVisibility', showing: true }))
  }))
  assert(caughtUp, 'the panel started typing old text after the window reopened')
  assert.equal(await dot.evaluate((node) => getComputedStyle(node).animationPlayState), 'running')

  // A late list from attach can lack a conversation already producing events.
  await send(strip(['main']))
  await tab('s-refunds').waitFor({ state: 'detached' })
  await send(strip(ids))
  await pick('s-refunds')
  const answer = Array.from({ length: 8 }, (_, i) => `s-refunds/${i}`).join(' ')
  const row = page.locator('main [data-acc-row]').filter({ hasText: answer })
  await row.waitFor()
  const printing = await row.elementHandle()
  await send({
    type: 'agent', sessionId: 's-refunds',
    event: { type: 'assistant', message: { content: [{ type: 'text', text: answer }] } },
  }, { type: 'status', sessionId: 's-refunds', state: 'idle' })
  await tab('s-refunds').locator('[class*="dotDone"]').waitFor()
  assert.equal(await row.count(), 1)
  assert(await printing.evaluate((node) => node.isConnected), 'the streaming row was remounted')
  await printing.dispose()
  await pick('main')

  // Track a real prompt through the cache that keeps the last feed used for saving pins.
  // A reference to the tokens suffices because reducePanel puts that array in the user row.
  const held = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    return page.evaluate(() => window.promptRef.deref() !== undefined)
  }
  for (const local of [true, false]) {
    const id = local ? 'local-close' : 'other-window'
    await send(strip([...ids, id]))
    await page.evaluate((sessionId) => {
      const tokens = [{ kind: 'text', value: 'Pinned prompt' }]
      window.promptRef = new WeakRef(tokens)
      window.__accReceive([
        { type: 'promptEcho', sessionId, tokens, uuid: 'p' },
        { type: 'pins', sessionId, pins: [{ uuid: 'p', line: 'Pinned prompt', who: 'you' }] },
        { type: 'agent', sessionId, event: { type: 'result', subtype: 'success', duration_ms: 50 } },
        { type: 'status', sessionId, state: 'idle' },
      ])
    }, id)
    await tab(id).locator('[class*="dotDone"]').waitFor()
    assert(await held(), 'the open feed should hold the prompt')
    if (local) await tab(id).locator('button[aria-label^="Close"]').click()
    else await send({ type: 'sessionClosed', tabId: id }, strip(ids))
    await tab(id).waitFor({ state: 'detached' })

    // Let React replace both copies of the desk before checking the cache. A text fragment alone
    // updates only the live feed and leaves the previous desk props in React's alternate tree.
    for (const word of [id + '1', id + '2']) {
      await send({ type: 'status', sessionId: 'main', state: 'running' }, chunk('main', word + ' '))
      await page.locator('main').getByText(word).first().waitFor()
    }
    assert(!(await held()), `a closed feed survived: ${id}`)
  }
  assert.deepEqual(errors, [])
  console.log('Parallel tabs: switch, hide/show, delayed strip, answer identity and closed feeds OK')
} finally {
  await browser.close()
}
