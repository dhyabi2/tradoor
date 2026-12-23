import { assert, assertEquals } from 'jsr:@std/assert';
import { cellUsd, focused, ramp, timeTicks, unpack } from './liq-heat.ts';

Deno.test('cells come back in dollars, candle by candle from the lowest row up', () => {
  const bytes = unpack(btoa(String.fromCharCode(0, 255, 128, 0)));
  const heat = { rows: 2, max: 1000 };
  assertEquals([cellUsd(heat, bytes, 0, 0), cellUsd(heat, bytes, 0, 1), cellUsd(heat, bytes, 1, 1)], [0, 1000, 0]);
  assert(Math.abs(cellUsd(heat, bytes, 1, 0) - 252) < 1);
  assertEquals(cellUsd(heat, bytes, 9, 0), 0);
});

Deno.test('the ramp starts at the page and never dims for more', () => {
  const full = ramp([0, 0, 0], [0, 200, 0], [255, 255, 255]);
  assertEquals([...full.slice(0, 4)], [0, 0, 0, 255]);
  for (let b = 1; b < 256; b++) assert(full[b * 4 + 1]! >= full[(b - 1) * 4 + 1]!);
});

Deno.test('focus leaves the level that stands out, and none leaves every level as it is', () => {
  // Two candles of 40 rows, all much alike but one; in the second, price has just swept the lower half.
  const bytes = new Uint8Array(80).fill(100);
  bytes[20] = 255;
  bytes.fill(0, 40, 60);
  const heat = { rows: 40, max: 1000, price: 100, step: 0.5 };
  const all = focused(heat, bytes, 0);
  assertEquals([all.max, Math.round(all.cells[0]!), all.cells[45]], [1000, 154, 0]);
  const some = focused(heat, bytes, 0.8);
  assertEquals([...some.cells].map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0), [20], 'the level, and nothing at the swept edge');
});

Deno.test('time is marked on the round hours of the reader’s own clock', () => {
  const day = Date.UTC(2026, 11, 20);
  const hours = (count: number, offset = 0) => timeTicks(day, day + 24 * 3_600_000, count, offset).map((t) => (t - day) / 3_600_000);
  assertEquals(hours(4), [0, 6, 12, 18]);
  // UTC+7: midnight there is 17:00 UTC the day before.
  assertEquals(hours(2, 420), [5, 17]);
  assertEquals(timeTicks(day, day, 4), []);
});
