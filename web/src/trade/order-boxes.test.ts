/// <reference lib="deno.ns" />
import { assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import { boxName, boxOk, boxStop, boxWorth, limitFill, MAX_BOXES, readBoxes, type OrderBox } from './order-boxes.ts';

const value: OrderBox = { by: 'value', amount: 500, sl: 1 };
const risk: OrderBox = { by: 'risk', amount: 1, sl: 0.5 };

Deno.test('a risk is sized so its stop loses that share of the account', () => {
  assertEquals(boxWorth(value, 0), 500);
  assertEquals(boxWorth(risk, 1200), 2400);
  assertAlmostEquals((boxWorth(risk, 1200) * risk.sl) / 100, 12);
  assertEquals(boxWorth(risk, 0), 0, 'the account not known yet: no size');
});

Deno.test('the stop is under a long and over a short', () => {
  assertAlmostEquals(boxStop(value, true, 45_000), 44_550);
  assertAlmostEquals(boxStop(value, false, 45_000), 45_450);
});

Deno.test('a limit past the book fills at the book, and its stop goes from there', () => {
  assertEquals(limitFill(true, 44_000, 45_000), 44_000);
  assertEquals(limitFill(true, 46_000, 45_000), 45_000);
  assertEquals(limitFill(false, 44_000, 45_000), 45_000);
  assertEquals(limitFill(false, 46_000, 45_000), 46_000);
  assertEquals(limitFill(true, 46_000, 0), 46_000);
});

Deno.test('a stored document gives only boxes that can be used, ten at most', () => {
  assertEquals(readBoxes(undefined), []);
  assertEquals(readBoxes({ 0: value }), []);
  assertEquals(readBoxes([null, 1, { by: 'x', amount: 1, sl: 1 }, { ...value, amount: '500' }, { ...value, sl: 0 }, { ...value, sl: 100 }, { ...risk, amount: 101 }, { ...value, amount: NaN }, value]), [value]);
  assertEquals(readBoxes(Array(14).fill(risk)).length, MAX_BOXES);
  assertEquals(boxOk({ ...value, amount: Infinity }), false);
});

Deno.test('a box names itself short', () => {
  assertEquals(boxName(value), '$500');
  assertEquals(boxName({ ...value, amount: 2500 }), '$2,500');
  assertEquals(boxName({ ...value, amount: 12_500 }), '$12.5k');
  assertEquals(boxName({ ...value, amount: 1_500_000 }), '$1.5M');
  assertEquals(boxName({ ...risk, amount: 0.5 }), 'Risk 0.5%');
});
