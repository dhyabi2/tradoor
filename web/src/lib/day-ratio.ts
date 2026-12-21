/** A ratio's day: the first market's candle over the second's, redrawn as either leg moves. */
import { ratioDay } from './day';
import { dayOf, lastOf, record, watchDay, type Day } from './day-feed';

export function watchRatio(market: string, legs: [string, string], onDay: (day: Day) => void, trades: boolean): () => void {
  // Only what a stream has told: a leg saved on the visit before would pass for live.
  const days = legs.map((leg) => (lastOf(leg)?.live ? dayOf(leg) : undefined));
  const show = () => {
    const day = ratioDay(days[0], days[1]);
    if (!day) return;
    record(market, day);
    onDay(day);
  };
  const offs = legs.map((leg, i) =>
    watchDay(leg, (day) => {
      days[i] = day;
      show();
    }, trades),
  );
  // Both legs known already: shown at once.
  show();
  return () => offs.forEach((off) => off());
}
