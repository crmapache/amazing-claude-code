import { clockOnly, dayAndYear, dayOnly } from '../scenarios/moments'

/**
 * When something last happened, in words short enough for a list.
 *
 * Recent things are labelled by time and older ones by date: that is what makes a conversation from
 * this morning easy to pick out from one three weeks old. Shared by the panel's history and the
 * phone's, because two lists of the same conversations that word their dates differently is the sort
 * of small inconsistency that makes an application feel assembled rather than made.
 *
 * In the panel's language rather than the browser's: inside the IDE the two are often not the same.
 */
export const describeWhen = (
  at: number,
  locale: string,
  words: { todayAt: (clock: string) => string },
  now: number = Date.now(),
): string => {
  const date = new Date(at)
  const today = new Date(now)

  if (today.toDateString() === date.toDateString()) return words.todayAt(clockOnly(at, locale))
  return today.getFullYear() === date.getFullYear() ? dayOnly(at, locale) : dayAndYear(at, locale)
}
