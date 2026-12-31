import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { base64url, exportPublic, generateKeyPair, unbase64url } from '../core/crypto'
import { buildFrame, FRAME_SEALED, parseFrame } from '../core/frame'
import { cutInParts, FRAME_BODY_BYTES, handshakeBudget, Link, PART_BYTES, reconnectAfter, type LinkState } from './link'

// The database is the browser's, and there is none here.
vi.mock('./storage', () => ({ rememberAgent: async () => {}, writeSetting: async () => {} }))

/**
 * When to connect again after the line dropped.
 *
 * A rule worth a test of its own because every wrong answer to it is a loop rather than a delay, and a
 * loop here is invisible from the code: it needs two copies of the app, a relay and a phone in hand to
 * see. Both of the cases below have been shipped wrong once.
 */
describe('deciding when to reconnect', () => {
  /**
   * The relay keeps one connection per device. A copy in the background that reconnects takes the line
   * from the copy in front of somebody's eyes - and that one takes it straight back, forever.
   */
  it('leaves the line alone when another copy took it and this one is not being looked at', () => {
    expect(reconnectAfter(4009, false, 1)).toBeNull()
  })

  /** The copy being looked at is the one that should hold the line - after a pause, not instantly. */
  it('takes the line back when this copy is the one in use', () => {
    expect(reconnectAfter(4009, true, 1)).toBeGreaterThan(0)
  })

  /** An ordinary break is the opposite case: always come back, and give up ground slowly. */
  it('always comes back from an ordinary break', () => {
    expect(reconnectAfter(1006, false, 1)).toBeGreaterThan(0)
    expect(reconnectAfter(1000, true, 1)).toBeGreaterThan(0)
  })

  it('backs off as attempts pile up, and stops at half a minute', () => {
    const first = reconnectAfter(1006, true, 1) ?? 0
    const later = reconnectAfter(1006, true, 4) ?? 0

    expect(later).toBeGreaterThan(first)
    expect(reconnectAfter(1006, true, 99)).toBe(30_000)
  })
})

/**
 * Two frames ask this phone to throw its keys away and start again - the relay's "there was a break"
 * and the agent's "your keys are stale" - and neither can be sealed, because both are about not having
 * keys. So anything carrying frames can send either, at any rate it likes.
 */
describe('how often an unsealed frame may start a handshake', () => {
  it('lets a genuine run of them through', () => {
    let asked: number[] = []

    for (let attempt = 0; attempt < 6; attempt += 1) {
      const next = handshakeBudget(asked, 1_000 + attempt * 100)
      expect(next).not.toBeNull()
      asked = next as number[]
    }
  })

  it('stops a stream of them', () => {
    const asked = [1, 2, 3, 4, 5, 6].map((at) => at * 100)

    expect(handshakeBudget(asked, 1_000)).toBeNull()
  })

  it('forgets the old ones, so a phone off all morning still reconnects', () => {
    const asked = [1, 2, 3, 4, 5, 6].map((at) => at * 100)

    expect(handshakeBudget(asked, 10 * 60_000)).toEqual([10 * 60_000])
  })
})

/**
 * A message too big for one relay frame, cut into the frames that carry it (see RemoteParts in the plugin).
 *
 * What has to hold: the IDE joins the slices back into exactly the text that was cut, and no part ever
 * comes out over the relay's ceiling - a frame over it closes the phone's connection rather than failing
 * on its own.
 */
describe('cutting a message into parts', () => {
  const weight = (part: Record<string, unknown>): number => new TextEncoder().encode(JSON.stringify(part)).length
  const joined = (parts: Record<string, unknown>[]): string => parts.map((part) => part.d as string).join('')

  it('gives back the message whole when the slices are joined', () => {
    const message = JSON.stringify({ k: 'cmd', b: { type: 'prompt', text: 'привет', images: [{ data: 'A'.repeat(500_000) }] } })

    const parts = cutInParts(message, 'p-1')

    expect(parts.length).toBeGreaterThan(1)
    expect(joined(parts)).toBe(message)
    parts.forEach((part, index) => {
      expect(part).toMatchObject({ k: 'part', id: 'p-1', i: index, n: parts.length })
    })
  })

  it('keeps every part inside a frame, whatever the text is made of', () => {
    // Quotes are written out as two bytes and Cyrillic letters take two as well: cut by characters alone,
    // a slice of these would weigh twice the limit.
    const message = '"ж\\'.repeat(200_000) + 'B'.repeat(300_000)

    const parts = cutInParts(message, 'p-1')

    expect(joined(parts)).toBe(message)
    for (const part of parts) {
      expect(weight({ d: part.d })).toBeLessThanOrEqual(PART_BYTES + 16)
      expect(weight(part)).toBeLessThanOrEqual(FRAME_BODY_BYTES)
    }
  })

  it('never cuts a character in half', () => {
    // An emoji is two halves in the text; a cut between them leaves each slice holding half a character.
    const message = '😀'.repeat(50)

    const parts = cutInParts(message, 'p-1', 21)

    expect(joined(parts)).toBe(message)
    for (const part of parts) expect(JSON.stringify(part.d)).not.toMatch(/\\u[dD][89abAB]/)
  })
})

/**
 * An IDE that no longer knows this device, as the screen tells it.
 *
 * The answer comes in the open, so it may change the words and nothing else. The words used to last six
 * seconds: the wait for an answer ran out and called the IDE merely quiet, and every reconnect said
 * "connecting…" again - over a pairing that no waiting brings back.
 */
describe('a device the IDE no longer knows', () => {
  const agentId = base64url(new Uint8Array(16).fill(1))
  const deviceId = base64url(new Uint8Array(16).fill(2))

  class FakeSocket {
    static OPEN = 1
    static CONNECTING = 0
    static last: FakeSocket
    readyState = 0
    binaryType = ''
    sent: Uint8Array[] = []
    onopen: (() => void) | null = null
    onmessage: ((event: { data: ArrayBuffer }) => void) | null = null
    onclose: ((event: { code: number }) => void) | null = null
    onerror: (() => void) | null = null

    constructor() {
      FakeSocket.last = this
    }

    send(frame: Uint8Array) {
      this.sent.push(frame)
    }

    close() {
      this.readyState = 3
    }

    open() {
      this.readyState = 1
      this.onopen?.()
    }

    drop(code = 1006) {
      this.readyState = 3
      this.onclose?.({ code })
    }

    say(body: object) {
      const bytes = new TextEncoder().encode(JSON.stringify(body))
      const frame = buildFrame(FRAME_SEALED, unbase64url(deviceId), unbase64url(agentId), 0n, bytes)
      this.onmessage?.({ data: new Uint8Array(frame).buffer })
    }

    offers() {
      return this.sent
        .map((frame) => new TextDecoder().decode(parseFrame(frame).body))
        .filter((body) => body.includes('"sessionInit"'))
        .map((body) => JSON.parse(body) as { ephemeralPub: string })
    }
  }

  let states: LinkState[]
  let link: Link

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    vi.stubGlobal('window', globalThis)
    vi.stubGlobal('location', { origin: 'https://relay.example.com', search: '' })
    vi.stubGlobal('document', { visibilityState: 'visible' })
    vi.stubGlobal('WebSocket', FakeSocket)

    const agentStatic = await generateKeyPair(true)
    const deviceStatic = await generateKeyPair(false)
    states = []
    link = new Link(
      {
        agentId,
        deviceId,
        label: 'IDE',
        relay: '',
        staticPrivate: deviceStatic.privateKey,
        staticPublic: await exportPublic(deviceStatic.publicKey),
        agentStaticPublic: await exportPublic(agentStatic.publicKey),
        pairedAt: 0,
      },
      { onState: (state) => states.push(state), onInventory: () => {}, onMessage: () => {} },
    )
  })

  afterEach(() => {
    link.close()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  /** Open the line and wait for the offer: the keys behind it are made off the timers. */
  const open = async () => {
    FakeSocket.last.open()
    await vi.waitFor(() => expect(FakeSocket.last.offers()).toHaveLength(1))
  }

  const refused = async () => {
    await link.connect()
    await open()
    FakeSocket.last.say({ p: 1, k: 'revoked' })
    await vi.waitFor(() => expect(states.at(-1)).toBe('revoked'))
    states.length = 0
  }

  it('says so for as long as it is so, and goes on asking', async () => {
    await refused()

    // Past the point where a line that answers nothing starts being called silent.
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    // The line going is what makes it say the word again, this late.
    FakeSocket.last.drop()

    expect(states.filter((state) => state !== 'revoked')).toEqual([])
    expect(FakeSocket.last.offers().length).toBeGreaterThan(1)
  })

  it('does not go back to "connecting" when the line is dialled again', async () => {
    await refused()

    const before = FakeSocket.last
    before.drop()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(FakeSocket.last).not.toBe(before)
    await open()

    expect(states.filter((state) => state !== 'revoked')).toEqual([])
  })

  /** That one is about this copy of the app, and the only word that says where the line went. */
  it('still says when another copy took the line', async () => {
    await refused()

    FakeSocket.last.drop(4009)

    expect(states.at(-1)).toBe('elsewhere')
  })

  it('forgets it once the IDE takes the device back', async () => {
    await refused()

    const ephemeral = await generateKeyPair(true)
    FakeSocket.last.say({ p: 1, k: 'sessionAck', ephemeralPub: await exportPublic(ephemeral.publicKey) })
    await vi.waitFor(() => expect(states.at(-1)).toBe('connected'))

    FakeSocket.last.drop()
    expect(states.at(-1)).toBe('reconnecting')
  })

  /** Pairing again closes the old line and dials a new one, and the old one must not speak for it. */
  it('says nothing more once it is closed, even with an answer half worked out', async () => {
    await refused()

    const ephemeral = await exportPublic((await generateKeyPair(true)).publicKey)
    FakeSocket.last.say({ p: 1, k: 'sessionAck', ephemeralPub: ephemeral })
    link.close()
    // The key exchange runs off the timers, in a few milliseconds of its own.
    vi.useRealTimers()
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(states).toEqual([])
  })
})
