/**
 * What a DOM shows, apart from drawing it: its columns and their order, and a
 * profile's levels — the point of control and the value area around it.
 */
export type Col = 'ba' | 'total' | 'profile' | 'pullB' | 'bids' | 'sold' | 'price' | 'bought' | 'asks' | 'pullA' | 'pulls' | 'delta';

/** Every column, in the order the menu lists the ones left out. */
export const ALL: readonly Col[] = ['ba', 'total', 'profile', 'pullB', 'bids', 'sold', 'price', 'bought', 'asks', 'pullA', 'pulls', 'delta'];
/** The ladder itself, which no DOM is without. */
export const FIXED: readonly Col[] = ['bids', 'price', 'asks'];
const STANDARD: readonly Col[] = ['profile', 'bids', 'sold', 'price', 'bought', 'asks', 'pulls'];
/** The session's profile on the left, the book in the middle, what is trading now on the right. */
export const SESSION: readonly Col[] = ['ba', 'total', 'pullB', 'bids', 'price', 'asks', 'pullA', 'sold', 'bought', 'delta'];

/** A panel's columns, left to right: as chosen, or the standard ones less those hidden before columns could be ordered. */
export function columnsOf(p: { columns?: string; hidden: string }): Col[] {
  const known = (list: string[]) => [...new Set(list)].filter((k): k is Col => ALL.includes(k as Col));
  const chosen = known((p.columns ?? '').split(','));
  if (chosen.length === 0) {
    const hidden = p.hidden.split(',');
    return STANDARD.filter((k) => !hidden.includes(k));
  }
  return [...chosen, ...FIXED.filter((k) => !chosen.includes(k))];
}

/** Shown or left out: a column comes back where it stands in the full list, after the nearest one before it. */
export function toggled(cols: readonly Col[], key: Col): Col[] {
  if (cols.includes(key)) return FIXED.includes(key) ? [...cols] : cols.filter((k) => k !== key);
  let at = 0;
  for (const k of ALL.slice(0, ALL.indexOf(key))) at = Math.max(at, cols.indexOf(k) + 1);
  return [...cols.slice(0, at), key, ...cols.slice(at)];
}

/** One place to the left (-1) or the right (1). */
export function moved(cols: readonly Col[], key: Col, by: -1 | 1): Col[] {
  const out = [...cols];
  const from = out.indexOf(key);
  const to = from + by;
  if (from < 0 || to < 0 || to >= out.length) return out;
  [out[from], out[to]] = [out[to]!, out[from]!];
  return out;
}

export interface Area {
  poc: number;
  high: number;
  low: number;
}

/**
 * The row most traded and the rows around it that hold 70% of the volume,
 * grown a row at a time to the busier side, as the footprint's is. `rows`:
 * volume by row number; null while nothing traded.
 */
export function valueArea(rows: ReadonlyMap<number, number>, share = 0.7): Area | null {
  let total = 0;
  let poc = Number.NaN;
  let most = 0;
  let [first, last] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const [row, v] of rows) {
    if (!(v > 0)) continue;
    total += v;
    first = Math.min(first, row);
    last = Math.max(last, row);
    // The higher row of two alike, whichever came first.
    if (v > most || (v === most && row > poc)) [poc, most] = [row, v];
  }
  if (!(total > 0)) return null;
  let [low, high, held] = [poc, poc, most];
  while (held < total * share && (low > first || high < last)) {
    const above = high < last ? (rows.get(high + 1) ?? 0) : -1;
    const below = low > first ? (rows.get(low - 1) ?? 0) : -1;
    if (above >= below) {
      high += 1;
      held += above;
    } else {
      low -= 1;
      held += below;
    }
  }
  return { poc, high, low };
}
