// What a fill means to the person trading, and what they asked to hear and be told about it.
// Pure: no page, no network. trade/fill-notify holds the signals and does the sending.
import type { SoundId } from '../lib/sound-logic';
import type { AccountState, Fill, OpenOrder } from './protocol';

/** The five things worth a sound or a message. */
export const FILL_KINDS = ['entry', 'tp', 'sl', 'close', 'liq'] as const;
export type FillKind = (typeof FILL_KINDS)[number];

/** One order's fills of one update, as one event: partial fills of an order arrive together and count once. */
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
  /** Fill ids, to be sure one is not told twice. */
  keys: string[];
}

/** What is remembered of an account between updates. */
export interface Seen {
  /** Fills already told of (or there before this tab began watching). */
  fills: Set<string>;
  /** The orders that were take profits and stops, by id: they leave the open list as they fill. */
  exits: Map<number, 'tp' | 'sl'>;
}

export const newSeen = (): Seen => ({ fills: new Set(), exits: new Map() });
export const fillKey = (f: Fill): string => `${f.tid}|${f.oid}|${f.time}`;

/** A resting order that exits: its kind in words says take profit or stop; null for any other. */
export function exitOf(o: OpenOrder): 'tp' | 'sl' | null {
  const k = o.kind.toLowerCase();
  if (k.includes('take profit')) return 'tp';
  if (k.includes('stop')) return 'sl';
  return null;
}

/**
 * The events in `next` that `seen` has not met. The first state of an account only learns what is there:
 * history is not an event. `prev` is the state before, for the position a fill without Open or Close
 * (Lighter's) acted on.
 */
export function fillEvents(seen: Seen, prev: AccountState | undefined, next: AccountState, first = prev === undefined): FillEvent[] {
  for (const o of next.orders) {
    const x = exitOf(o);
    if (x) seen.exits.set(o.oid, x);
  }
  if (seen.exits.size > 500) for (const k of [...seen.exits.keys()].slice(0, 250)) seen.exits.delete(k);
  const fresh: Fill[] = [];
  for (const f of next.fills) {
    const k = fillKey(f);
    if (seen.fills.has(k)) continue;
    seen.fills.add(k);
    if (!first) fresh.push(f);
  }
  if (seen.fills.size > 5000) for (const k of [...seen.fills].slice(0, 2500)) seen.fills.delete(k);
  const byOrder = new Map<string, Fill[]>();
  for (const f of fresh) byOrder.set(`${f.oid}|${f.coin}`, [...(byOrder.get(`${f.oid}|${f.coin}`) ?? []), f]);
  const out: FillEvent[] = [];
  for (const group of byOrder.values()) {
    const head = group[0]!;
    const size = group.reduce((s, f) => s + f.size, 0);
    const held = heldBy(prev, head);
    out.push({
      kind: kindOf(head, held, seen.exits.get(head.oid)),
      coin: head.coin,
      buy: head.buy,
      size,
      price: size > 0 ? group.reduce((s, f) => s + f.price * f.size, 0) / size : head.price,
      pnl: group.reduce((s, f) => s + f.pnl, 0),
      oid: head.oid,
      keys: group.map(fillKey),
    });
  }
  return out;
}

/** The signed position a fill acted on. Held both ways (Bitget's hedge mode), a coin has a long and a short: the one this fill's side would close. */
export function heldBy(prev: AccountState | undefined, f: Fill): number {
  const of = (prev?.positions ?? []).filter((p) => p.coin === f.coin);
  return (of.find((p) => f.buy === p.size < 0) ?? of[0])?.size ?? 0;
}

/** An entry, a take profit, a stop, another close, or a liquidation. `held` is the signed position before. */
export function kindOf(f: Fill, held: number, exit?: 'tp' | 'sl'): FillKind {
  const dir = f.dir.toLowerCase();
  if (dir.includes('liquidat')) return 'liq';
  const closing = dir.startsWith('close') ? true : dir.startsWith('open') ? false : held !== 0 && f.buy === held < 0;
  if (!closing) return 'entry';
  return exit ?? 'close';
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
  entry: 'A limit or market order that opens or adds to a position fills',
  tp: 'A take profit order fills',
  sl: 'A stop loss order fills',
  close: 'A position is closed by hand, by an algo or by another order that is not a take profit or a stop',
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

/** The message for Telegram and Discord: one plain line or two. `fmt` formats a price. */
export function fillText(e: FillEvent, label: string, network: string, fmt: (n: number) => string): string {
  const side = e.kind === 'entry' ? (e.buy ? 'Long' : 'Short') : e.buy ? 'Short' : 'Long';
  const head = `${ICONS[e.kind]} ${KIND_NAMES[e.kind]}: ${e.coin} ${side}`;
  const pnl = e.kind === 'entry' || !Number.isFinite(e.pnl) || e.pnl === 0 ? '' : ` · PnL ${e.pnl > 0 ? '+' : '−'}$${fmt(Math.abs(e.pnl))}`;
  return `${head}\n${e.buy ? 'Bought' : 'Sold'} ${fmt(e.size)} @ ${fmt(e.price)}${pnl} · ${label}${network === 'testnet' ? ' (testnet)' : ''}`;
}
