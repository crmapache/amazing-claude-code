import { describe, expect, it } from 'vitest'
import { DICTIONARIES } from '../i18n/all'
import type { Locale } from '../i18n/locales'
import { describeWhen } from './when'

const at = (year: number, month: number, day: number, hour = 12, minute = 0): number =>
  new Date(year, month - 1, day, hour, minute).getTime()

const NOW = at(2026, 9, 8, 22, 21)

const when = (moment: number, locale: Locale, now = NOW): string =>
  describeWhen(moment, locale, DICTIONARIES[locale].scenarios.when, now)

describe('when something last happened', () => {
  it.each(Object.keys(DICTIONARIES) as Locale[])('says today in %s, with the hour', (locale) => {
    expect(when(at(2026, 9, 8, 9, 5), locale)).toBe(DICTIONARIES[locale].scenarios.when.todayAt('09:05'))
  })

  it('writes the hour after midnight as 00', () => {
    expect(when(at(2026, 9, 8, 0, 7), 'en')).toBe('today 00:07')
  })

  it('names the day of anything before midnight, however recent', () => {
    expect(when(at(2026, 9, 7, 23, 59), 'en', at(2026, 9, 8, 0, 1))).toBe('Sep 7')
  })

  it('names the month in the language of the panel, not of the browser', () => {
    expect(when(at(2026, 9, 3), 'es')).toMatch(/^3 sept?\.?$/)
    expect(when(at(2026, 9, 3), 'ru')).toMatch(/^3 сент/)
    expect(when(at(2026, 9, 3), 'ja')).toBe('9月3日')
  })

  it('adds the year to a day of another one, and to no other', () => {
    expect(when(at(2025, 9, 8), 'en')).toBe('Sep 8, 2025')
    expect(when(at(2026, 1, 1), 'en')).toBe('Jan 1')
  })
})
