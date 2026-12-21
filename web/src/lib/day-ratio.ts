/** A ratio's day: the first market's candle over the second's, redrawn as either leg moves. It has no volume. */
import { dayOf, record, watchDay, type Day } from './day-feed';

export function watchRatio(market: string, legs: [string, string], onDay: (day: Day) => void, trades: boolean): () => void {
  const d = legs.map(dayOf);
  const offs = legs.map((leg, i) =>
    watchDay(leg, (x) => {
      d[i] = x;
      const [a, b] = d;
      if (!a || !b || a.openTime !== b.openTime) return;
      const open = a.open / b.open;
      const close = a.close / b.close;
      const day = { openTime: a.openTime, open, high: Math.max(open, close), low: Math.min(open, close), close, volume: 0 };
      record(market, day);
      onDay(day);
    }, trades),
  );
  return () => offs.forEach((off) => off());
}
