import { describe, expect, it } from 'vitest'
import { FrameAllowance } from './rate.js'

describe('the frame allowance', () => {
  let now = 0

  const allowance = (perMinute: number): FrameAllowance => {
    now = 0
    return new FrameAllowance(perMinute, () => now)
  }

  /** How many of [count] frames arriving at this moment are let through. */
  const arrive = (limit: FrameAllowance, count: number): number => {
    let taken = 0
    for (let i = 0; i < count; i++) if (limit.take()) taken += 1
    return taken
  }

  it('lets a full minute through at once and nothing past it', () => {
    expect(arrive(allowance(6000), 6001)).toEqual(6000)
  })

  it('refills as time passes, and never past a full minute', () => {
    const limit = allowance(6000)
    arrive(limit, 6000)

    now += 1_000
    expect(arrive(limit, 100)).toEqual(100)

    now += 3_600_000
    expect(arrive(limit, 7000)).toEqual(6000)
  })

  /** What still arrives while the close is on its way is not let through in bits as the allowance refills. */
  it('is over for good once it is over', () => {
    const limit = allowance(6000)
    arrive(limit, 6001)

    now += 60_000
    expect(limit.take()).toEqual(false)
  })

  /**
   * The plugin at its busiest: what it had saved up, then its full pace (see SendBudget). The network holds
   * all of it for as long as an IDE puts up with silence - 45 seconds, looked at every 20 - hands it over at
   * once, and the line carries on. A count wiped every sixty seconds closed it there: what was held and what
   * followed landed in one minute.
   */
  it('takes what a stalled network hands over at once from a line that kept its pace', () => {
    const perSecond = 80
    const limit = allowance(6000)

    const keepPace = (seconds: number): void => {
      for (let second = 0; second < seconds; second++) {
        now += 1_000
        expect(arrive(limit, perSecond)).toEqual(perSecond)
      }
    }

    keepPace(20)

    const stall = 65
    now += stall * 1_000
    const held = 600 + perSecond * stall
    expect(arrive(limit, held)).toEqual(held)

    keepPace(60)
  })

  it('still stops a loop that keeps sending over the rate', () => {
    const limit = allowance(6000)
    let seconds = 0
    while (arrive(limit, 200) === 200) {
      now += 1_000
      seconds += 1
    }

    expect(seconds).toBeLessThanOrEqual(60)
  })
})
