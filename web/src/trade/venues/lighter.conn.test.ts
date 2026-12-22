/// <reference lib="deno.ns" />
// Lighter's account side without a network: what a live account's lists carry that a testnet one's did not.
import { assertAlmostEquals, assertEquals } from 'jsr:@std/assert@1';
import type { AccountRef } from '../protocol.ts';
import { LighterConn } from './lighter.ts';

const REF = { id: 'l', venue: 'lighter', network: 'mainnet', owner: '0xabc', label: 'L', mode: 'trade', agent: null, accountIndex: 7, apiKeyIndex: 128, validUntil: 0, created: 0 } as unknown as AccountRef;
const conn = () => {
  const c = new LighterConn(REF, { books: {}, byCoin: new Map([['BTC', { id: 1, coin: 'BTC' }]]), byId: new Map() } as never) as any;
  c.changed = () => {};
  return c;
};
const trade = (o: object) => ({ trade_id: 1, market_id: 1, market_symbol: 'BTC', size: '0.01', price: '45000', usd_amount: '450', ask_id: 1, bid_id: 2, ask_account_id: 9, bid_account_id: 7, is_maker_ask: true, timestamp: 1, ...o });

Deno.test('spot orders and trades are left out, by their name: the market number does not tell', () => {
  const c = conn();
  const o = (market_symbol: string, order_index: number, market_index: number) => ({ market_symbol, market_index, order_index, status: 'open', price: '1', remaining_base_amount: '1', initial_base_amount: '1' });
  c.readOrders({ 2048: [o('ETH/USDC', 1, 2048)], 16733: [o('NEW', 2, 16733)] }, true);
  assertEquals(c.state.orders.map((x: { coin: string }) => x.coin), ['NEW']);
  c.readAll({ trades: { 1: [trade({})], 2048: [trade({ trade_id: 2, market_symbol: 'ETH/USDC' })] } }, true);
  assertEquals(c.state.fills.map((f: { coin: string }) => f.coin), ['BTC']);
});

Deno.test("a premium account's fee is counted, the taker's or the maker's; a standard one's is none", () => {
  const c = conn();
  assertAlmostEquals(c.readTrade(trade({ taker_fee: 280, maker_fee: 40 })).fee, 0.126);
  assertAlmostEquals(c.readTrade(trade({ taker_fee: 280, maker_fee: 40, is_maker_ask: false })).fee, 0.018);
  assertEquals(c.readTrade(trade({})).fee, 0);
});

Deno.test("more than fifty of an algo's orders are all cancelled, fifty a batch", async () => {
  const c = conn();
  const sizes: number[] = [];
  c.send = async (_: string, make: (sign: () => Promise<object>) => Promise<object[]>) => (sizes.push((await make(async () => ({}))).length), null);
  await c.childCancel(Array.from({ length: 120 }, (_, i) => ({ id: String(i), coin: 'BTC' })), null);
  assertEquals(sizes, [50, 50, 20]);
});
