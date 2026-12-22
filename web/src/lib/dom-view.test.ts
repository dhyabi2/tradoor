/// <reference lib="deno.ns" />
/** A DOM's columns and its profile's levels. */
import { assertEquals } from 'jsr:@std/assert@1';
import { columnsOf, moved, SESSION, toggled, valueArea } from './dom-view.ts';

Deno.test('a DOM from before columns could be ordered keeps the ones it had', () => {
  assertEquals(columnsOf({ hidden: '' }), ['profile', 'bids', 'sold', 'price', 'bought', 'asks', 'pulls']);
  assertEquals(columnsOf({ hidden: 'profile,pulls' }), ['bids', 'sold', 'price', 'bought', 'asks']);
});

Deno.test('a chosen order stands, without strangers or repeats, and never without the ladder', () => {
  assertEquals(columnsOf({ columns: SESSION.join(','), hidden: 'profile' }), [...SESSION]);
  assertEquals(columnsOf({ columns: 'asks,nope,asks,delta', hidden: '' }), ['asks', 'delta', 'bids', 'price']);
});

Deno.test('a column goes, and comes back where it belongs', () => {
  const cols = columnsOf({ hidden: '' });
  const less = toggled(cols, 'sold');
  assertEquals(less, ['profile', 'bids', 'price', 'bought', 'asks', 'pulls']);
  assertEquals(toggled(less, 'sold'), cols);
  assertEquals(toggled(cols, 'price'), cols, 'the price stays');
  assertEquals(toggled(cols, 'ba')[0], 'ba');
  assertEquals(toggled(cols, 'delta').at(-1), 'delta');
});

Deno.test('a column moves one place and stops at the ends', () => {
  assertEquals(moved(['bids', 'price', 'asks'], 'price', -1), ['price', 'bids', 'asks']);
  assertEquals(moved(['bids', 'price', 'asks'], 'asks', 1), ['bids', 'price', 'asks']);
});

Deno.test('the value area grows from the busiest row to the busier side', () => {
  assertEquals(valueArea(new Map()), null);
  assertEquals(valueArea(new Map([[5, 3]])), { poc: 5, high: 5, low: 5 });
  assertEquals(valueArea(new Map([[1, 5], [2, 10], [3, 50], [4, 20], [5, 15]])), { poc: 3, high: 4, low: 3 });
  assertEquals(valueArea(new Map([[1, 40], [2, 10], [3, 50]])), { poc: 3, high: 3, low: 1 });
  // A gap nobody traded in is crossed, not a wall.
  assertEquals(valueArea(new Map([[1, 40], [9, 60]])), { poc: 9, high: 9, low: 1 });
});
