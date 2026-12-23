/**
 * The liquidation heatmap's arithmetic, apart from its drawing: the server's
 * bytes turned back into dollars, the theme's colours from nothing to the
 * most, and where the time axis is marked. See `heat` in
 * bins/server/src/liq_map.rs for how the cells are worked out.
 */
import { json, type LiqMap } from './api';

/** The map as it stood at the end of each candle of the window: `GET /api/liq-map/heat`. */
export interface LiqHeat {
  coin: string;
  window: string;
  at: number;
  /** When the first candle opens, and how long each lasts. */
  from: number;
  every: number;
  price: number;
  /** Row `i` spans `low + i·step` to the next. */
  low: number;
  step: number;
  rows: number;
  /** Dollars in the largest cell. */
  max: number;
  /** A byte a cell in base64, candle by candle, each from its lowest row up; see `share`. */
  cells: string;
  /** Open, high, low, close; null where no prices are kept. */
  candles: ([number, number, number, number] | null)[];
  venues: LiqMap['venues'];
}

export const readHeat = (q: { coin: string; window: string; span: number; lev: number; off: readonly string[] }): Promise<LiqHeat> =>
  json(`/api/liq-map/heat?coin=${encodeURIComponent(q.coin)}&window=${q.window}&span=${q.span}&lev=${q.lev}${q.off.length > 0 ? `&without=${[...q.off].sort().join(',')}` : ''}`);

/** A cell's byte as the share of the largest cell it stands for. */
export const share = (byte: number): number => (byte / 255) ** 2;

export function unpack(cells: string): Uint8Array {
  const bin = atob(cells);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export type Rgb = readonly [number, number, number];

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** How much of the accent the most is drawn in: the rest is the page's background, so the candles stay the brightest thing on it. */
const FULL = 0.62;

/** The 256 colours from nothing to the most, four numbers each: from the page's background, evenly up to a muted shade of the theme's accent, a touch nearer the text. */
export function ramp(bg: Rgb, accent: Rgb, text: Rgb): Uint8ClampedArray {
  const out = new Uint8ClampedArray(256 * 4);
  const most = mix(bg, mix(accent, text, 0.12), FULL);
  for (let b = 0; b < 256; b++) {
    const c = mix(bg, most, b / 255);
    out.set([c[0], c[1], c[2], 255], b * 4);
  }
  return out;
}

/** The share of the largest cell the last colour is reached at, as the slider offers it: lower, and smaller levels light up. */
export const HEAT_TOP = { min: 0.1, max: 1, step: 0.05, start: 0.5 } as const;
/** How much of what waits around a level is taken off it before it is coloured: none draws every level, all only those that stand far out. */
export const HEAT_FOCUS = { min: 0, max: 1, step: 0.05, start: 0.8 } as const;
/** All of the focus takes this many times the levels around. */
const FOCUS_TIMES = 1.5;
/** How far around a level is looked, as a share of the price. */
const AROUND = 0.03;

/**
 * What each cell is coloured by, in dollars: what waits there less `focus` of
 * what waits around it at that time. Positions open all day at every price, so
 * most levels hold much the same as their neighbours; what is left is where
 * more gathered. The rows above and those below are averaged apart and the
 * fuller side counts: beside the price one side was just swept, and with both
 * in one average every level at its edge would stand out.
 */
export function focused(heat: { rows: number; max: number; price: number; step: number }, bytes: Uint8Array, focus: number): { cells: Float32Array; max: number } {
  const { rows } = heat;
  const cells = new Float32Array(bytes.length);
  const reach = Math.max(2, Math.round((heat.price * AROUND) / heat.step));
  const sums = new Float64Array(rows + 1);
  let max = 0;
  for (let at = 0; at + rows <= bytes.length; at += rows) {
    for (let r = 0; r < rows; r++) sums[r + 1] = sums[r]! + share(bytes[at + r]!) * heat.max;
    for (let r = 0; r < rows; r++) {
      const [lo, hi] = [Math.max(0, r - reach), Math.min(rows, r + reach + 1)];
      const below = (sums[r + 1]! - sums[lo]!) / (r + 1 - lo);
      const above = (sums[hi]! - sums[r]!) / (hi - r);
      const v = sums[r + 1]! - sums[r]! - focus * FOCUS_TIMES * Math.max(below, above);
      if (v > 0) cells[at + r] = v;
      if (v > max) max = v;
    }
  }
  return { cells, max };
}

/** Dollars in the cell of candle `col` at `row`. */
export const cellUsd = (heat: { rows: number; max: number }, bytes: Uint8Array, col: number, row: number): number => share(bytes[col * heat.rows + row] ?? 0) * heat.max;

const HOUR = 3_600_000;
const STEPS = [1, 2, 3, 4, 6, 12, 24, 48, 72, 120, 168, 240];

/** Where the time axis is marked, about `count` times: on round hours or days by the reader's own clock (`offset`, minutes ahead of UTC). */
export function timeTicks(from: number, to: number, count: number, offset = 0): number[] {
  if (!(to > from) || count < 1) return [];
  const step = (STEPS.find((h) => (to - from) / (h * HOUR) <= count) ?? 240) * HOUR;
  const shift = offset * 60_000;
  const out: number[] = [];
  for (let t = Math.ceil((from + shift) / step) * step - shift; t < to; t += step) out.push(t);
  return out;
}
