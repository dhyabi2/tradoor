/**
 * The chart's order system lines, acted on (ChartPanel): a TP or an SL dragged
 * out of the entry line, and a line let go somewhere. Loaded the first time
 * one is, so the chart's start-up code carries none of it.
 */
import { toast } from '../lib/toasts';
import { holdMove, moveDraft } from './chart-live';
import { exits, move, trade } from './client';
import { tl, tlf } from '../lib/i18n';
import { VENUE_INFO } from './protocol';

type Style = Record<string, string | number | boolean>;
type Ghost = { side: 'tp' | 'sl'; y: number; from: number; text: string } | null;

/** The taker fee a closing order pays, as a fraction of its worth: Hyperliquid's base tier; Lighter's standard accounts pay none. */
const feeOf = (account: unknown): number => {
  const v = trade.accounts().find((a) => a.id === String(account))?.venue;
  return v ? VENUE_INFO[v].fee.taker : 0;
};

/** The dragged line's words: its price, what the position makes or loses there after the fee, and that on its margin. */
const words = (side: 'tp' | 'sl', px: number | null, s: Style): string => {
  if (!px) return side.toUpperCase();
  const size = Number(s.size);
  const pnl = (px - Number(s.entry)) * size - Math.abs(size) * px * feeOf(s.account);
  const sign = pnl >= 0 ? '+' : '−';
  const margin = Number(s.margin);
  const roe = margin > 0 ? ` (${sign}${Math.abs((pnl / margin) * 100).toFixed(2)}%)` : '';
  return `${side.toUpperCase()} ${px.toPrecision(6)} · ${tl(pnl >= 0 ? 'Expected profit' : 'Expected loss')} ${sign}$${Math.abs(pnl).toLocaleString('en-US', { maximumFractionDigits: 2 })}${roe}`;
};

/**
 * The price at a height, worked out on the page from three heights the engine priced as the drag began:
 * a line dragged says its price as the pointer moves, not a round trip to the worker behind it. A linear
 * scale or a log one, whichever the three fit; null where they could not be had.
 */
async function scaleOf(priceAt: (y: number) => Promise<number | null>): Promise<((y: number) => number) | null> {
  const [a, b, c] = await Promise.all([priceAt(0), priceAt(100), priceAt(200)]);
  if (!a || !b || !c || a === b) return null;
  const linear = Math.abs(c - (2 * b - a)) <= Math.abs(b - a) * 1e-3;
  if (linear) return (y) => a + ((b - a) * y) / 100;
  if (!(a > 0 && b > 0)) return null;
  const [la, lb] = [Math.log(a), Math.log(b)];
  return (y) => Math.exp(la + ((lb - la) * y) / 100);
}

const said = (coin: unknown, what: string, no: string | null, at: number) =>
  toast(no ? { tone: 'warn', title: tlf('{0} not changed', coin), body: no } : { tone: 'info', title: tlf('{0} {1} set', coin, tl(what)), body: tlf('at {0}', at.toPrecision(6)) });

/**
 * An order's line held and dragged (the engine moves the line, and the move is sent when it is let go):
 * a band from the position's entry, or from where the line was, to the pointer, saying where it would go:
 * for a TP or SL what the position makes or loses there, for another order how far it moves.
 */
/** How far from a held finger, in pixels, an order system line is the one it picks up: the engine's own reach,
 *  as the engine then takes the line where the finger is. */
const HOLD_REACH = 8;
/** The position's own line is not the engine's to take: a finger's width of it will do. */
const ENTRY_REACH = 16;
/** A preview's handle is a finger's width: it is pressed at once, not held, and nothing else is near it to take instead. */
const DRAFT_REACH = 18;

/**
 * An order's or a position's line nearest a finger held still at `y`, within reach, and its own height. Found
 * from the prices at the finger and 8 px under it: the engine names no line under a finger that is down.
 */
export async function lineAt(y: number, lines: { id: number; shape: { style?: Style; points?: { price?: unknown }[] } }[], priceAt: (y: number) => Promise<number | null>, drafts = false): Promise<{ id: number; y: number } | null> {
  const [p0, p1] = await Promise.all([priceAt(y), priceAt(y + 8)]);
  if (!p0 || !p1 || p0 === p1) return null;
  const perPx = (p0 - p1) / 8;
  let found: { id: number; y: number } | null = null;
  let near = Infinity;
  for (const { id, shape } of lines) {
    const live = shape.style?.live;
    const price = Number(shape.points?.[0]?.price);
    // `drafts`: a preview's line that moves a field (the Scale tab's ends, a ticket's TP), taken as a drawing's handle is.
    const ok = drafts ? live === 'draft' && !!shape.style?.field : live === 'order' || live === 'entry';
    if (!ok || !(price > 0)) continue;
    const off = (price - p0) / perPx;
    const reach = drafts ? DRAFT_REACH : live === 'entry' ? ENTRY_REACH : HOLD_REACH;
    if (Math.abs(off) <= Math.min(near, reach)) (near = Math.abs(off)), (found = { id, y: y - off });
  }
  return found;
}

export async function dragOrder(o: { style: Style; from: number; press: number; top: number; priceAt(y: number): Promise<number | null>; show(g: Ghost | ((g: Ghost) => Ghost)): void }): Promise<void> {
  const s = o.style;
  const side = s.exit === 'tp' ? 'tp' : 'sl';
  // The entry's height, from two prices on the scale: a TP's or SL's band starts at the position's entry.
  const [p0, p1] = await Promise.all([o.priceAt(0), o.priceAt(100)]);
  const entry = Number(s.entry);
  const start = s.exit && p0 && p1 && p0 !== p1 && entry > 0 ? ((entry - p0) / (p1 - p0)) * 100 : o.from;
  const say = (px: number | null) => {
    if (s.exit) return words(side, px, s);
    const was = Number(s.at);
    if (!px || !(was > 0)) return String(s.name);
    const d = ((px - was) / was) * 100;
    return `${String(s.name)} ${px.toPrecision(6)} · ${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(2)}% ${tl('from where it was')}`;
  };
  o.show({ side: s.exit ? side : 'tp', y: o.from, from: start, text: say(Number(s.at) || null) });
  let scale: ((y: number) => number) | null = null;
  void scaleOf(o.priceAt).then((f) => (scale = f));
  let asked = 0;
  const move = (m: PointerEvent) => {
    // Where the line is, not the pointer: the engine moves it by as much as the pointer moved, so a line
    // held a few pixels off its middle stays that far from it, and the band and its price with the line.
    const y = o.from + (m.clientY - o.top - o.press);
    if (scale) return o.show((g) => g && { ...g, y, text: say(scale!(y)) });
    o.show((g) => g && { ...g, y });
    const n = ++asked;
    void o.priceAt(y).then((p) => n === asked && o.show((g) => g && { ...g, text: say(p) }));
  };
  const up = () => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    o.show(null);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
}

/**
 * A ticket's take profit or stop, not placed yet, held and dragged: the band an order's gets, from the ticket's
 * entry to the line, saying how far from the entry it is. The engine moves the line; the field follows on let-go.
 */
export async function dragDraft(o: { id: number; y: number; lines: { id: number; shape: { style: Style; points: { price: number }[] } }[]; last: number | undefined; press: number; top: number; priceAt(y: number): Promise<number | null>; show(g: Ghost | ((g: Ghost) => Ghost)): void }): Promise<void> {
  const s = o.lines.find((x) => x.id === o.id)?.shape.style;
  const side = s?.field;
  if (!s || (side !== 'tp' && side !== 'sl')) return;
  // The ticket's entry: its limit, else its trigger, else (a market order) the last price.
  const own = (f: string) => o.lines.find((x) => x.shape.style.live === 'draft' && x.shape.style.draft === s.draft && x.shape.style.field === f)?.shape.points[0]?.price;
  const entry = Number(own('limit') ?? own('trigger') ?? o.last ?? 0);
  if (!(entry > 0)) return;
  const say = (px: number | null) => {
    if (!px) return side.toUpperCase();
    const d = ((px - entry) / entry) * 100;
    return `${side.toUpperCase()} ${px.toPrecision(6)} · ${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(2)}% ${tl('from the entry')}`;
  };
  let y = o.y;
  let scale: ((y: number) => number) | null = null;
  let asked = 0;
  let gone = false;
  const move = (m: PointerEvent) => {
    y = o.y + (m.clientY - o.top - o.press);
    if (scale) return o.show((g) => g && { ...g, y, text: say(scale!(y)) });
    o.show((g) => g && { ...g, y });
    const n = ++asked;
    void o.priceAt(y).then((p) => n === asked && o.show((g) => g && { ...g, text: say(p) }));
  };
  // Listened for at once: a finger lifted while the scale is still being asked leaves no band behind.
  const up = () => {
    gone = true;
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', up);
    o.show(null);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  scale = await scaleOf(o.priceAt);
  if (gone || !scale) return;
  // The entry's height, from the scale: the band runs from there to the line.
  const [p0, p1] = [scale(0), scale(100)];
  o.show({ side, y, from: ((entry - p0) / (p1 - p0)) * 100, text: say(scale(y)) });
}

/** A take profit or a stop drawn out of the entry line while the pointer is down, set where it is let go.
 *  `auto`: the line itself dragged, a take profit on the side the position gains and a stop on the side it
 *  loses, for the whole position, nothing asked: the band says which as it goes.
 *  `press`: where a finger holds it, up to its width off the line: lifted there again, nothing is set. */
export function dragExit(o: { press?: number; side: 'tp' | 'sl' | 'auto'; from: number; style: Style; top: number; priceAt(y: number): Promise<number | null>; show(g: Ghost | ((g: Ghost) => Ghost)): void; done(): void; share(x: number, y: number): Promise<number | null> }): void {
  const s = o.style;
  const mark = Number(s.mark);
  const auto = o.side === 'auto';
  let side: 'tp' | 'sl' = o.side === 'sl' ? 'sl' : 'tp';
  /** Which it is at a price: the one asked for, or by the side the price is of the mark. */
  const sideAt = (p: number | null) => (auto && p ? (side = (s.long ? p > mark : p < mark) ? 'tp' : 'sl') : side);
  o.show({ side, y: o.from, from: o.from, text: auto ? 'TP / SL' : words(side, null, s) });
  let scale: ((y: number) => number) | null = null;
  void scaleOf(o.priceAt).then((f) => (scale = f));
  let asked = 0;
  const move = (m: PointerEvent) => {
    const y = m.clientY - o.top;
    if (scale) {
      const p = scale(y);
      const now = sideAt(p);
      return o.show((g) => g && { ...g, y, side: now, text: words(now, p, s) });
    }
    o.show((g) => g && { ...g, y });
    const n = ++asked;
    void o.priceAt(y).then((p) => n === asked && o.show((g) => g && { ...g, side: sideAt(p), text: words(sideAt(p), p, s) }));
  };
  const touch = o.press !== undefined;
  /** Let go where it was taken: nothing to set. */
  const still = (y: number) => Math.abs(y - (o.press ?? o.from)) < (touch ? 8 : 4);
  const off = () => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', stop);
    removeEventListener('pointerdown', second, true);
    removeEventListener('contextmenu', cancel, true);
  };
  // A right-click while it is held lets it go with nothing set, and opens no menu.
  // A finger's long press asks for that menu too, on some phones: it goes unopened, and the drag goes on.
  const cancel = (c: Event) => {
    c.preventDefault();
    c.stopImmediatePropagation();
    if (!touch) stop();
  };
  // The phone took the touch for itself (a call, an edge swipe): nothing is set, and no later tap sets it.
  const stop = () => {
    off();
    o.show(null);
    o.done();
  };
  // Another finger down is a pinch, not a price.
  const second = (p: PointerEvent) => touch && !p.isPrimary && stop();
  const up = async (u: PointerEvent) => {
    off();
    const y = u.clientY - o.top;
    const at = await o.priceAt(y);
    const gains = at ? (s.long ? at > mark : at < mark) : false;
    const tp = auto ? gains : o.side === 'tp';
    // How much of the position it closes, picked where it was let go (the band stays till then); none, nothing sent.
    // The line itself dragged: all of it, at once.
    const share = at && !still(y) && tp === gains ? (auto ? 1 : await o.share(u.clientX, y)) : null;
    o.show(null);
    o.done();
    if (!at || still(y)) return;
    // A take profit goes where the position gains, a stop where it loses.
    if (tp !== gains) return void toast({ tone: 'warn', title: tl(tp ? 'Not a take profit there' : 'Not a stop there'), body: tlf(tp === !!s.long ? "A {0}'s {1} goes above the price" : "A {0}'s {1} goes below the price", tl(s.long ? 'long' : 'short'), tl(tp ? 'take profit' : 'stop')) });
    if (share === null) return;
    said(s.coin, tp ? 'take profit' : 'stop', await exits(String(s.account), String(s.coin), tp ? at : null, tp ? null : at, share), at);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', stop);
  addEventListener('pointerdown', second, true);
  addEventListener('contextmenu', cancel, true);
}

/**
 * A line let go somewhere: the entry dragged sets a take profit on the side the
 * position gains and a stop on the side it loses, from the mark; an order is
 * moved. The caller draws the lines afresh after, so a refusal leaves them be.
 */
export async function dropLine(s: Style | undefined, at: number | undefined): Promise<void> {
  if (!s || !s.live || !(at && at > 0)) return;
  // A preview: its form's field moves; nothing is sent.
  if (s.live === 'draft') return s.field ? moveDraft(String(s.draft), String(s.field), at) : undefined;
  const account = String(s.account);
  if (s.live === 'entry') {
    const gain = s.long ? at > Number(s.mark) : at < Number(s.mark);
    return said(s.coin, gain ? 'take profit' : 'stop', await exits(account, String(s.coin), gain ? at : null, gain ? null : at), at);
  }
  // A line can be several orders at one price (a ladder's stops): they all move.
  const ids = String(s.oid).split(',');
  const orders = trade.states()[account]?.orders.filter((x) => ids.includes(String(x.oid))) ?? [];
  // Drawn where it was let go while the move is on its way; back where it was if refused.
  for (const o of orders) holdMove(String(o.oid), at);
  let no: string | null = orders.length ? null : 'That order is gone';
  for (const o of orders) {
    const why = await move(account, o, at);
    if (why) holdMove(String(o.oid), null), (no ??= why);
  }
  if (no) toast({ tone: 'warn', title: tlf('{0} not changed', s.coin), body: no }, 10_000);
}
