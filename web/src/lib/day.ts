/** One UTC day of a market, as its daily candle tells it. */
export interface Day {
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** One day over another, or null until both are of the same day. A ratio has no volume,
 *  and its high and low cannot be told from two candles, which seldom peak together. */
export function ratioDay(a: Day | undefined, b: Day | undefined): Day | null {
  if (!a || !b || a.openTime !== b.openTime) return null;
  const open = a.open / b.open;
  const close = a.close / b.close;
  return { openTime: a.openTime, open, high: NaN, low: NaN, close, volume: NaN };
}
