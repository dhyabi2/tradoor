/// <reference lib="deno.ns" />
import { assertEquals } from 'jsr:@std/assert@1';
import { pointed, unread } from './price-text.ts';

Deno.test('the comma a phone types is a decimal point', () => {
  assertEquals(pointed('44500,', 6), '44500.');
  assertEquals(pointed('44500,5', 6), '44500.5');
  assertEquals(pointed('44500,', null), '44500.');
});

Deno.test('a comma is left out where there is a point already, and only the one typed changes', () => {
  assertEquals(pointed('445.0,', 6), '445.0');
  assertEquals(pointed('44,500', 6), null);
  assertEquals(pointed('44500', 5), null);
  assertEquals(pointed('', 0), null);
});

Deno.test('a price that cannot be read is told from an empty field', () => {
  assertEquals(unread(''), false);
  assertEquals(unread('  '), false);
  assertEquals(unread('44500.5'), false);
  for (const s of ['44,500', '44500,5', 'abc', '0', '-5']) assertEquals(unread(s), true, s);
});
