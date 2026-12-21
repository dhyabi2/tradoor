// What a fill means to the person trading, and what they asked to hear and be told about it.
// Pure: no page, no network. trade/fill-notify holds the signals and does the sending.
import { formatPrice } from '../lib/format';
import type { SoundId } from '../lib/sound-logic';
import { netName, type AccountRef, type AccountState, type Fill, type OpenOrder } from './protocol';

/** The five things worth a sound or a message. */
export const FILL_KINDS = ['entry', 'tp', 'sl', 'close', 'liq'] as const;
export type FillKind = (typeof FILL_KINDS)[number];

/** One order's fills, as one event: an order filled in parts counts once. */
export interface FillEvent {
  kind: FillKind;
  coin: string;
  /** True for a buy. */
  buy: boolean;
  size: number;
  /** Average of the fills, by size. */
  price: number;
  pnl: number;
  oid: number;
}

/** A take profit or a stop that rested: what it was, and the price it waited for. */
interface Exit {
  kind: 'tp' | 'sl';
  trigger: number | null;
  reduceOnly: boolean;
}

/** What is remembered of an account between updates. */
export interface Seen {
  /** Watched from this time: older fills are history, whichever update brings them. */
  since: number;
  /** Fills already told of. */
  told: Set<number>;
  /** By order id: they leave the open list as they fill. */
  exits: Map<number, Exit>;
}

export const newSeen = (since: number): Seen => ({ since, told: new Set(), exits: new Map() });

/** A resting order's kind in words says take profit or stop; null for any other. */
export function exitOf(o: OpenOrder): 'tp' | 'sl' | null {
  if (o.kind.startsWith('Take Profit')) return 'tp';
  return o.kind.startsWith('Stop') ? 'sl' : null;
}

/**
 * The events in `next` that `seen` has not met. An account's first states come empty, its past fills a
 * moment later, so history is told by its time and not by its place. `prev` is the state before, for the
 * position a fill without Open or Close (Lighter's) acted on.
 */
export function fillEvents(seen: Seen, prev: AccountState | undefined, next: AccountState): FillEvent[] {
  for (const o of next.orders) {
    const kind = exitOf(o);
    // Training names a stop by the price now: once the price is past its trigger it reads as a take
    // profit. What it was first, at that trigger, is what it is.
    if (kind && seen.exits.get(o.oid)?.trigger !== o.trigger) seen.exits.set(o.oid, { kind, trigger: o.trigger, reduceOnly: o.reduceOnly });
  }
  const out = new Map<string, FillEvent>();
  for (const f of next.fills) {
    if (f.time < seen.since || seen.told.has(f.tid)) continue;
    seen.told.add(f.tid);
    const closes = !!prev?.positions.some((p) => p.coin === f.coin && p.size < 0 === f.buy);
    const e: FillEvent = { kind: kindOf(f, closes, seen.exits.get(f.oid)), coin: f.coin, buy: f.buy, size: f.size, price: f.price, pnl: f.pnl, oid: f.oid };
    const key = eventKey(e);
    const had = out.get(key);
    out.set(key, had ? merge(had, e) : e);
  }
  return [...out.values()];
}

/** One order's fills share it. The coin too: Training gives every liquidation the id 0. */
export const eventKey = (e: FillEvent): string => `${e.coin}|${e.oid}`;

/** Two parts of one order's fill as one: sizes and pnl added, the price averaged by size. */
export function merge(a: FillEvent, b: FillEvent): FillEvent {
  const size = a.size + b.size;
  return { ...a, size, price: size > 0 ? (a.price * a.size + b.price * b.size) / size : a.price, pnl: a.pnl + b.pnl };
}

/**
 * An entry, a take profit, a stop, another close, or a liquidation. `closes`: a position its side would
 * close was held before it. That may be gone by the time the fill is read, so a fill that made or lost
 * money, or whose order could only reduce, closes too.
 */
export function kindOf(f: Fill, closes: boolean, exit?: Exit): FillKind {
  if (/liquidat/i.test(f.dir)) return 'liq';
  const closing = f.dir.startsWith('Close') || (!f.dir.startsWith('Open') && (closes || f.pnl !== 0 || !!exit?.reduceOnly));
  return closing ? (exit?.kind ?? 'close') : 'entry';
}

/** Settings of one kind: a sound, and whether Telegram and Discord are told. */
export interface KindPrefs {
  sound: boolean;
  tone: SoundId;
  volume: number;
  telegram: boolean;
  discord: boolean;
}

export interface NotifyPrefs {
  /** The master switch: off, no sound and no message for any fill. */
  on: boolean;
  kinds: Record<FillKind, KindPrefs>;
}

export const KIND_NAMES: Record<FillKind, string> = {
  entry: 'Entry filled',
  tp: 'Take profit hit',
  sl: 'Stop loss hit',
  close: 'Position closed',
  liq: 'Liquidated',
};

export const KIND_HINTS: Record<FillKind, string> = {
  entry: 'An order opens a position or adds to it',
  tp: 'A take profit order fills',
  sl: 'A stop loss order fills',
  close: 'Closed by hand, by an algo, or by an order that is not a take profit or a stop',
  liq: 'The exchange closes a position by force',
};

export const NOTIFY_DEFAULTS: NotifyPrefs = {
  on: true,
  kinds: {
    entry: { sound: true, tone: 'pop', volume: 0.6, telegram: false, discord: false },
    tp: { sound: true, tone: 'coin', volume: 0.7, telegram: false, discord: false },
    sl: { sound: true, tone: 'thud', volume: 0.7, telegram: false, discord: false },
    close: { sound: true, tone: 'click', volume: 0.6, telegram: false, discord: false },
    liq: { sound: true, tone: 'alarm', volume: 0.8, telegram: true, discord: true },
  },
};

const flag = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/** Stored settings as they read: anything missing or wrong is the default. */
export function readNotifyPrefs(raw: unknown, sounds: readonly string[]): NotifyPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ks = (r.kinds && typeof r.kinds === 'object' ? r.kinds : {}) as Record<string, Partial<KindPrefs> | null>;
  const kinds = {} as Record<FillKind, KindPrefs>;
  for (const k of FILL_KINDS) {
    const d = NOTIFY_DEFAULTS.kinds[k];
    const s = ks[k] ?? {};
    kinds[k] = {
      sound: flag(s.sound, d.sound),
      tone: sounds.includes(s.tone as string) ? (s.tone as SoundId) : d.tone,
      volume: typeof s.volume === 'number' && s.volume >= 0 && s.volume <= 1 ? s.volume : d.volume,
      telegram: flag(s.telegram, d.telegram),
      discord: flag(s.discord, d.discord),
    };
  }
  return { on: flag(r.on, NOTIFY_DEFAULTS.on), kinds };
}

/** Whether an account on `network` is heard of at all: testnet accounts only, a live one is never announced. */
export const heard = (p: NotifyPrefs, network: string): boolean => p.on && network === 'testnet';

const ICONS: Record<FillKind, string> = { entry: '🟢', tp: '🎯', sl: '🛑', close: '⚪', liq: '💥' };

/** A size as the exchange gave it: no float dust, no exponent. */
const amount = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 10 });

/** The message for Telegram and Discord, in two lines. */
export function fillText(e: FillEvent, a: Pick<AccountRef, 'label' | 'venue' | 'network'>): string {
  const long = e.buy === (e.kind === 'entry');
  const pnl = e.kind === 'entry' || Math.abs(e.pnl) < 0.005 ? '' : ` · PnL ${e.pnl > 0 ? '+' : '−'}$${formatPrice(Math.abs(e.pnl), 2)}`;
  const net = netName(a.venue, a.network);
  return `${ICONS[e.kind]} ${KIND_NAMES[e.kind]}: ${e.coin} ${long ? 'Long' : 'Short'}\n${e.buy ? 'Bought' : 'Sold'} ${amount(e.size)} @ ${formatPrice(Number(e.price.toPrecision(6)))}${pnl} · ${a.label}${net && net !== a.label ? ` (${net})` : ''}`;
}
