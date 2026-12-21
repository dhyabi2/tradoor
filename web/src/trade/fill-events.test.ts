import { assertEquals } from 'jsr:@std/assert';
import { fillEvents, fillText, heard, heldBy, kindOf, newSeen, NOTIFY_DEFAULTS, readNotifyPrefs } from './fill-events.ts';
import type { AccountState, Fill, OpenOrder, Position } from './protocol.ts';

const IDS = ['chime', 'double', 'bell', 'thud', 'rise', 'fall', 'click', 'coin', 'pop', 'alarm'];
let tid = 0;
const fill = (o: Partial<Fill> = {}): Fill => ({ coin: 'BTC', price: 100, size: 1, buy: true, time: ++tid, dir: 'Open Long', pnl: 0, fee: 0, oid: 1, tid: ++tid, crossed: false, ...o });
const order = (o: Partial<OpenOrder>): OpenOrder => ({ coin: 'BTC', oid: 9, cloid: null, buy: false, price: 0, size: 1, origSize: 1, kind: 'Limit', trigger: null, triggerCondition: '', reduceOnly: false, positionTpsl: false, tif: null, time: 0, ...o });
const state = (fills: Fill[], orders: OpenOrder[] = [], positions: Position[] = []): AccountState => ({ value: 0, marginUsed: 0, notional: 0, withdrawable: 0, positions, orders, fills, assetData: {}, at: 0 });

Deno.test('history on the first state is not an event, a later fill is', () => {
  const seen = newSeen();
  const old = fill();
  assertEquals(fillEvents(seen, undefined, state([old])), []);
  const e = fillEvents(seen, state([old]), state([fill({ oid: 2 }), old]));
  assertEquals(e.map((x) => x.kind), ['entry']);
  assertEquals(fillEvents(seen, state([]), state([old])), [], 'told once');
});

Deno.test('a take profit and a stop are known by the order they were, even gone from the open list', () => {
  const seen = newSeen();
  fillEvents(seen, undefined, state([], [order({ oid: 5, kind: 'Take Profit Market' }), order({ oid: 6, kind: 'Stop Market' })]));
  const a = state([], [order({ oid: 5, kind: 'Take Profit Market' }), order({ oid: 6, kind: 'Stop Market' })]);
  const e = fillEvents(seen, a, state([fill({ dir: 'Close Long', oid: 5, buy: false, pnl: 10 }), fill({ dir: 'Close Long', oid: 6, buy: false, pnl: -5 }), fill({ dir: 'Close Long', oid: 7, buy: false })]));
  assertEquals(e.map((x) => x.kind), ['tp', 'sl', 'close']);
});

Deno.test('the partial fills of one order are one event at the average price', () => {
  const seen = newSeen();
  fillEvents(seen, undefined, state([]));
  const e = fillEvents(seen, state([]), state([fill({ size: 1, price: 100 }), fill({ size: 3, price: 200 })]));
  assertEquals(e.length, 1);
  assertEquals([e[0]!.size, e[0]!.price], [4, 175]);
});

Deno.test('a venue without Open and Close reads the position it acted on', () => {
  const long = { coin: 'BTC', size: 2 } as Position;
  assertEquals(kindOf(fill({ dir: 'Sell', buy: false }), 2), 'close');
  assertEquals(kindOf(fill({ dir: 'Buy', buy: true }), 2), 'entry');
  assertEquals(kindOf(fill({ dir: 'Buy', buy: true }), -2), 'close');
  assertEquals(kindOf(fill({ dir: 'Sell', buy: false }), 0), 'entry');
  assertEquals(kindOf(fill({ dir: 'Sell', buy: false }), long.size, 'sl'), 'sl');
  assertEquals(kindOf(fill({ dir: 'Liquidated Cross Long' }), 1), 'liq');
});

Deno.test('stored settings read with defaults for what is missing or wrong', () => {
  assertEquals(readNotifyPrefs(null, IDS), NOTIFY_DEFAULTS);
  const p = readNotifyPrefs({ on: false, kinds: { tp: { telegram: true, tone: 'nope', volume: 7 } } }, IDS);
  assertEquals(p.on, false);
  assertEquals([p.kinds.tp.telegram, p.kinds.tp.tone, p.kinds.tp.volume], [true, NOTIFY_DEFAULTS.kinds.tp.tone, NOTIFY_DEFAULTS.kinds.tp.volume]);
});

Deno.test('only testnet accounts are heard, and nothing when off', () => {
  const p = NOTIFY_DEFAULTS;
  assertEquals([heard(p, 'testnet'), heard(p, 'mainnet'), heard({ ...p, on: false }, 'testnet')], [true, false, false]);
});

Deno.test('the message names the event, side, size, price, pnl and account', () => {
  const e = { kind: 'sl' as const, coin: 'BTC', buy: false, size: 0.5, price: 64000, pnl: -12.5, oid: 1, keys: [] };
  assertEquals(fillText(e, 'Main', 'testnet', String), '🛑 Stop loss hit: BTC Long\nSold 0.5 @ 64000 · PnL −$12.5 · Main (testnet)');
});

Deno.test('held long and short at once, a fill reads the side it would close', () => {
  const both = state([], [], [{ coin: 'BTC', size: 2 } as Position, { coin: 'BTC', size: -1 } as Position]);
  assertEquals(heldBy(both, fill({ dir: 'Sell', buy: false })), 2);
  assertEquals(heldBy(both, fill({ dir: 'Buy', buy: true })), -1);
  assertEquals(heldBy(undefined, fill()), 0);
});
