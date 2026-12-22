/// <reference lib="deno.ns" />
import { assertEquals } from 'jsr:@std/assert@1';
import { TRADE_SIZE } from '../engine/protocol.ts';
import { tradeNotes } from './trade-notes.ts';

/** Trades of a side, entered and closed at a bar and price; `reason` 0 is still open. */
function trades(...list: { long: boolean; in: [number, number]; out: [number, number]; pnl: number; reason?: number }[]): Float64Array {
  const f = new Float64Array(list.length * TRADE_SIZE);
  list.forEach((t, i) => f.set([t.long ? 1 : 0, t.in[0], 0, t.in[1], t.out[0], 0, t.out[1], 1, 1, t.pnl, 0, 0, 0, t.reason ?? 1], i * TRADE_SIZE));
  return f;
}
const said = (f: Float64Array, bars = 100) => tradeNotes(f, bars, 2).sort((a, b) => a.bar - b.bar).map((n) => [n.bar, n.buy, n.lines.filter((l) => l !== ' ').join(' ')]);

Deno.test('a position turned round is one arrow: the new side, its price, what the old trade made', () => {
  const f = trades({ long: false, in: [5, 45100], out: [20, 45000.1], pnl: -15.25 }, { long: true, in: [20, 45000.1], out: [40, 44500], pnl: 21.5 }, { long: false, in: [40, 44500], out: [99, 44400], pnl: 3, reason: 0 });
  assertEquals(said(f), [[5, false, 'Short @45100.00'], [20, true, 'Long @45000.10 -15.25'], [40, false, 'Short @44500.00 +21.50']]);
  assertEquals(tradeNotes(f, 100, 2).map((n) => [n.bar, n.lines[0] === ' ', n.lines.at(-1) === ' ', n.room]), [[20, true, false, Infinity], [5, false, true, 35], [40, false, true, 35]]);
});

Deno.test('an exit to no position says Close, and one in and out on a bar has an arrow each side', () => {
  assertEquals(said(trades({ long: true, in: [5, 10], out: [9, 12], pnl: 2 })), [[5, true, 'Long @10.00'], [9, false, 'Close @12.00 +2.00']]);
  assertEquals(said(trades({ long: true, in: [5, 10], out: [5, 9], pnl: -1 })), [[5, true, 'Long @10.00'], [5, false, 'Close @9.00 -1.00']]);
});

Deno.test('a trade off the bars is not written', () => {
  assertEquals(said(trades({ long: true, in: [-1, 10], out: [9, 12], pnl: 2 }), 9), []);
});
