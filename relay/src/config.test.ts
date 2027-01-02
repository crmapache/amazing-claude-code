import { afterEach, describe, expect, it } from 'vitest'
import { readConfig } from './config.js'

/**
 * The IDE's line has a ceiling of its own, but a relay that tuned the one setting there used to be keeps
 * that number for every line on upgrade: the second setting starts from the first.
 */
describe('the rate ceilings', () => {
  const names = ['RELAY_RATE_FRAMES_PER_MINUTE', 'RELAY_AGENT_RATE_FRAMES_PER_MINUTE']
  const saved = names.map((name) => process.env[name])

  afterEach(() => {
    names.forEach((name, index) => {
      const value = saved[index]
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    })
  })

  it('gives both lines the same ceiling by default', () => {
    names.forEach((name) => delete process.env[name])

    const config = readConfig()

    expect(config.rateFramesPerMinute).toEqual(6000)
    expect(config.agentRateFramesPerMinute).toEqual(6000)
  })

  it('keeps a tuned ceiling for the IDE too when only the old setting is set', () => {
    process.env.RELAY_RATE_FRAMES_PER_MINUTE = '1000'
    delete process.env.RELAY_AGENT_RATE_FRAMES_PER_MINUTE

    expect(readConfig().agentRateFramesPerMinute).toEqual(1000)
  })

  it('raises the IDE alone when asked to', () => {
    process.env.RELAY_RATE_FRAMES_PER_MINUTE = '1000'
    process.env.RELAY_AGENT_RATE_FRAMES_PER_MINUTE = '12000'

    const config = readConfig()

    expect(config.rateFramesPerMinute).toEqual(1000)
    expect(config.agentRateFramesPerMinute).toEqual(12000)
  })
})
