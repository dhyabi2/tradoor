import { assertEquals } from 'jsr:@std/assert';

const source = await Deno.readTextFile(new URL('./public/moved.js', import.meta.url));

/** The script run on a page at `address`: where it sent the visitor, and what the browser then keeps. */
function visit(address: string, kept: Record<string, string> = {}) {
  const url = new URL(address);
  let sentTo: string | null = null;
  const location = { hostname: url.hostname, pathname: url.pathname, search: url.search, hash: url.hash, replace: (to: string) => void (sentTo = to) };
  const localStorage = { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v) };
  new Function('location', 'localStorage', 'history', source)(location, localStorage, { state: null, replaceState: () => {} });
  return { sentTo, kept };
}

Deno.test('the old address and www send a visitor on to the same page', () => {
  assertEquals(visit('https://www.tradoorterminal.com/?market=binance-perp:BTCUSDT#x').sentTo, 'https://tradoorterminal.com/?market=binance-perp:BTCUSDT#x');
  assertEquals(visit('https://tradoor.rsalianto.com/doc.html#frost-script').sentTo, 'https://tradoorterminal.com/doc.html#frost-script');
  assertEquals(visit('https://tradoorterminal.com/').sentTo, null, 'here already');
});

Deno.test('no link chooses a browser its id, a first visit or not', () => {
  const planted = 'chosen0by0whoever0made0the0link0';
  assertEquals(visit(`https://tradoorterminal.com/#moved=${planted}`).kept, {});
  assertEquals(visit(`https://tradoorterminal.com/#moved=${planted}.s`, { 'tradoor:owner': 'own' }).kept, { 'tradoor:owner': 'own' });
  // Nor by way of an address that sends on: a browser's own id does not leave with it either.
  assertEquals(visit('https://www.tradoorterminal.com/', { 'tradoor:owner': 'own' }).sentTo, 'https://tradoorterminal.com/');
});
