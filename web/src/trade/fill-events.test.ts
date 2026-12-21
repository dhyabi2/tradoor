import { assertEquals } from 'jsr:@std/assert';
import { fillEvents, fillText, firedBy, kindOf, merge, newSeen, NOTIFY_DEFAULTS, readNotifyPrefs, type FillEvent } from './fill-events.ts';
import type { AccountState, Fill, OpenOrder, Position } from './protocol.ts';

const SOUNDS = ['pop', 'coin', 'thud', 'click', 'alarm'];
const START = 1_000;
let tid = 0;
const fill = (o: Partial<Fill> = {}): Fill => ({ coin: 'BTC', price: 100, size: 1, buy: true, time: START + 1, dir: 'Open Long', pnl: 0, fee: 0, oid: 1, tid: ++tid, crossed: false, ...o });
const order = (oid: number, kind: string, o: Partial<OpenOrder> = {}): OpenOrder => ({ coin: 'BTC', oid, cloid: null, buy: false, price: 0, size: 1, origSize: 1, kind, trigger: 90, triggerCondition: '', reduceOnly: true, positionTpsl: false, tif: null, time: 0, ...o });
const held = (size: number, coin = 'BTC') => ({ coin, size }) as Position;
const state = (fills: Fill[], orders: OpenOrder[] = [], positions: Position[] = []): AccountState => ({ value: 0, marginUsed: 0, notional: 0, withdrawable: 0, positions, orders, fills, assetData: {}, at: 0 });

Deno.test('history that comes after the first, empty state is not an event; a later fill is, once', () => {
  const seen = newSeen(START);
  const old = fill({ time: START - 1 });
  assertEquals(fillEvents(seen, undefined, state([])), []);
  assertEquals(fillEvents(seen, state([]), state([old])), []);
  const now = state([fill(), old]);
  assertEquals(fillEvents(seen, state([old]), now).map((e) => e.kind), ['entry']);
  assertEquals(fillEvents(seen, now, now), []);
});

Deno.test('a take profit and a stop are known by the order they were, gone from the open list', () => {
  const seen = newSeen(START);
  const before = state([], [order(5, 'Take Profit Market', { trigger: 110 }), order(6, 'Stop Market')]);
  fillEvents(seen, undefined, before);
  const close = { dir: 'Close Long', buy: false };
  assertEquals(fillEvents(seen, before, state([fill({ ...close, oid: 5 }), fill({ ...close, oid: 6 }), fill({ ...close, oid: 7 })])).map((e) => e.kind), ['tp', 'sl', 'close']);
});

Deno.test('a stop the price has passed reads as a take profit and is still the stop; moved, it is read again', () => {
  const seen = newSeen(START);
  fillEvents(seen, undefined, state([], [order(6, 'Stop Market')]));
  fillEvents(seen, undefined, state([], [order(6, 'Take Profit Market')]));
  assertEquals(seen.exits.get(6)?.kind, 'sl');
  fillEvents(seen, undefined, state([], [order(6, 'Take Profit Market', { trigger: 120 })]));
  assertEquals(seen.exits.get(6)?.kind, 'tp');
});

Deno.test('the parts of one order are one event at the average price; two coins liquidated are two', () => {
  const seen = newSeen(START);
  const e = fillEvents(seen, undefined, state([fill({ size: 1, price: 100 }), fill({ size: 3, price: 200 })]));
  assertEquals(e.map((x) => [x.size, x.price]), [[4, 175]]);
  assertEquals(merge(e[0]!, { ...e[0]!, size: 4, price: 225, pnl: 2 }).price, 200);
  const liq = { dir: 'Liquidation', oid: 0 };
  assertEquals(fillEvents(seen, undefined, state([fill(liq), fill({ ...liq, coin: 'ETH' })])).map((x) => [x.coin, x.kind]), [['BTC', 'liq'], ['ETH', 'liq']]);
});

Deno.test('a fill without Open or Close reads the position it acted on, both sides held too', () => {
  const kind = (buy: boolean, ...positions: Position[]) => fillEvents(newSeen(START), state([], [], positions), state([fill({ dir: buy ? 'Buy' : 'Sell', buy })]))[0]!.kind;
  assertEquals([kind(false, held(2)), kind(true, held(2)), kind(true, held(-2)), kind(false)], ['close', 'entry', 'close', 'entry']);
  assertEquals([kind(false, held(-1), held(2)), kind(true, held(2), held(-1)), kind(false, held(2, 'ETH'))], ['close', 'close', 'entry']);
});

Deno.test('a position already gone when its closing fill is read: its pnl or its order says it closed', () => {
  const sell = fill({ dir: 'Sell', buy: false });
  assertEquals(kindOf({ ...sell, pnl: -3 }, false), 'close');
  const stop = { kind: 'sl' as const, coin: 'BTC', buy: false, trigger: 90, reduceOnly: true, gone: 0 };
  assertEquals(kindOf(sell, false, stop), 'sl');
  assertEquals(kindOf(sell, false, { ...stop, reduceOnly: false }), 'entry', 'a stop that opens');
});

Deno.test('stored settings read with defaults for what is missing or wrong', () => {
  assertEquals(readNotifyPrefs(null, SOUNDS), NOTIFY_DEFAULTS);
  const p = readNotifyPrefs({ on: false, kinds: { tp: { telegram: true, tone: 'nope', volume: 7 }, sl: null } }, SOUNDS);
  assertEquals(p, { on: false, kinds: { ...NOTIFY_DEFAULTS.kinds, tp: { ...NOTIFY_DEFAULTS.kinds.tp, telegram: true } } });
});

Deno.test('a stop or take profit whose order the fill does not name is known by the price it reached', () => {
  const seen = newSeen(START);
  const before = state([], [order(5, 'Take Profit Market', { trigger: 110 }), order(6, 'Stop Market', { trigger: 90 })]);
  fillEvents(seen, undefined, before, START);
  const close = (price: number) => fillEvents(seen, before, state([fill({ dir: 'Close Long', buy: false, oid: 99 + price, price })]), START)[0]!.kind;
  assertEquals([close(110.05), close(89.5), close(100), close(109)], ['tp', 'sl', 'close', 'close']);
  const short = new Map([[1, { kind: 'sl' as const, coin: 'BTC', buy: true, trigger: 110, reduceOnly: true, gone: 0 }]]);
  assertEquals([firedBy(short, fill({ buy: true, price: 110.3 }))?.kind, firedBy(short, fill({ buy: true, price: 100 })), firedBy(short, fill({ buy: false, price: 111 }))], ['sl', undefined, undefined]);
});

Deno.test('a stop gone from the open list is kept a minute for its fill, then forgotten', () => {
  const seen = newSeen(START);
  fillEvents(seen, undefined, state([], [order(6, 'Stop Market')]), START);
  fillEvents(seen, undefined, state([]), START + 1);
  fillEvents(seen, undefined, state([]), START + 50_000);
  assertEquals(seen.exits.size, 1);
  fillEvents(seen, undefined, state([]), START + 70_000);
  assertEquals(seen.exits.size, 0);
});

Deno.test('the message names the event, side, size, price, pnl and account', () => {
  const e: FillEvent = { kind: 'sl', coin: 'BTC', buy: false, size: 0.1 + 0.2, price: 64000.123456, pnl: -1234.5, oid: 1 };
  assertEquals(fillText({ ...e, kind: 'tp' }, { label: 'Bitget main', venue: 'bitget', network: 'mainnet' }).split('\n')[1], 'Sold 0.3 @ 64,000.10 · PnL −$1,234.50 · Bitget main', 'a live account by its name alone');
  assertEquals(fillText(e, { label: 'Main', venue: 'hyperliquid', network: 'testnet' }), '🛑 Stop loss hit: BTC Long\nSold 0.3 @ 64,000.10 · PnL −$1,234.50 · Main (Testnet)');
  assertEquals(fillText({ ...e, kind: 'entry', size: 0.0000001, price: 0.5123456 }, { label: 'Training', venue: 'paper', network: 'testnet' }).split('\n')[1], 'Sold 0.0000001 @ 0.512346 · Training');
});
