/** What is typed in a price field, read: apart from keypad.ts, so it is tested without a page. */

/** The text with the comma just typed, the one before the caret, made a point; null where there is none. */
export function pointed(text: string, caret: number | null): string | null {
  const i = (caret ?? text.length) - 1;
  if (i < 0 || text[i] !== ',') return null;
  // A second point would make it no number at all: the key does nothing.
  const rest = text.slice(0, i) + text.slice(i + 1);
  return rest.includes('.') ? rest : `${text.slice(0, i)}.${text.slice(i + 1)}`;
}

/** Something is written in a price field, but it is no price: never sent as if the field were empty. */
export const unread = (s: string) => s.trim() !== '' && !(Number.isFinite(Number(s)) && Number(s) > 0);
