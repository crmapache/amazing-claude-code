/**
 * The start of a conversation's id, as a row of a list shows it.
 *
 * Several conversations may wear the same title, and the id is what tells them apart. One length for the
 * panel and the phone, so that a conversation is the same one on both.
 */
export const shortId = (id: string): string => id.slice(0, 8)
