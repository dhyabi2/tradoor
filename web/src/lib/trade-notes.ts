/**
 * What a backtest's chart writes by each arrow: the side taken, its price, and
 * what the trade it closed made. A bar that closes one trade and opens the
 * next the other way is one arrow, named for the new trade: that the old one
 * closed goes without saying. Only an exit to no position says Close.
 */
import { TRADE_SIZE, type ChartParts } from '../engine/protocol';

export interface TradeNote {
  bar: number;
  /** Under the bar, pointing up; else over it, pointing down. */
  buy: boolean;
  /** Top to bottom: the parts shown. */
  lines: string[];
  /** Of the trades it closed; NaN where it closed none. */
  pnl: number;
  /** Bars to the nearest other arrow on its side. */
  room: number;
}

export function tradeNotes(trades: Float64Array, bars: number, decimals: number, parts: ChartParts): TradeNote[] {
  const sides = [new Map<number, { title: string; price: number; pnl: number }>(), new Map<number, { title: string; price: number; pnl: number }>()];
  const at = (buy: boolean, bar: number) => {
    const side = sides[buy ? 0 : 1]!;
    let note = side.get(bar);
    if (!note) side.set(bar, (note = { title: '', price: 0, pnl: Number.NaN }));
    return note;
  };
  for (let k = 0; k + TRADE_SIZE <= trades.length; k += TRADE_SIZE) {
    const t = trades.subarray(k, k + TRADE_SIZE);
    const long = t[0] === 1;
    const [entry, exit] = [t[1]!, t[4]!];
    if (entry >= 0 && entry < bars) Object.assign(at(long, entry), { title: long ? 'Long' : 'Short', price: t[3]! });
    if (t[13] === 0 || !(exit >= 0 && exit < bars)) continue;
    const note = at(!long, exit);
    if (!note.title) Object.assign(note, { title: 'Close', price: t[6]! });
    note.pnl = (note.pnl || 0) + t[9]!;
  }
  return sides.flatMap((side, i) => {
    const list = [...side].sort((a, b) => a[0] - b[0]);
    return list.map(([bar, { title, price, pnl }], k) => {
      const lines: string[] = [];
      if (parts.side) lines.push(title);
      if (parts.price) lines.push(`@${price.toFixed(decimals)}`);
      if (parts.pnl && !Number.isNaN(pnl)) lines.push(`${pnl < 0 ? '-' : '+'}${Math.abs(pnl).toFixed(2)}`);
      const room = Math.min(bar - (list[k - 1]?.[0] ?? Number.NEGATIVE_INFINITY), (list[k + 1]?.[0] ?? Number.POSITIVE_INFINITY) - bar);
      return { bar, buy: i === 0, lines, pnl, room };
    });
  });
}
