/// <reference lib="deno.ns" />
import { assertEquals } from 'jsr:@std/assert@1';
import { ratioDay } from './day.ts';

const day = (open: number, close: number, openTime = 0) => ({ openTime, open, high: Math.max(open, close), low: Math.min(open, close), close, volume: 5 });

Deno.test('a ratio is one day over the other, without a high, low or volume', () => {
  const r = ratioDay(day(100, 90), day(2, 3))!;
  assertEquals(r.open, 50);
  assertEquals(r.close, 30);
  assertEquals(r.high, NaN);
  assertEquals(r.low, NaN);
  assertEquals(r.volume, NaN);
});

Deno.test('a ratio waits for both legs, on the same day', () => {
  assertEquals(ratioDay(day(100, 90), undefined), null);
  assertEquals(ratioDay(day(100, 90), day(2, 3, 86_400_000)), null);
});
