/**
 * The ticket's saved orders: up to ten boxes under the size slider, each an order value, or a risk as a share
 * of the account, with a stop so far from the entry. Kept in the workspace document (`orderBoxes`), so they go
 * where it is synced. Here what one says, reads and comes to; OrderBoxes.tsx draws them.
 */
export interface OrderBox {
  /** `value`: worth `amount` USD. `risk`: sized so the stop loses `amount` percent of the account, before fees. */
  by: 'value' | 'risk';
  amount: number;
  /** How far the stop is from the entry, in percent: under it for a long, over it for a short. */
  sl: number;
}

export const MAX_BOXES = 10;

/** One that can be used: a value or a share over 0, a stop between 0 and 100%. */
export const boxOk = (b: OrderBox): boolean => (b.by === 'value' || (b.by === 'risk' && b.amount <= 100)) && Number.isFinite(b.amount) && b.amount > 0 && Number.isFinite(b.sl) && b.sl > 0 && b.sl < 100;

/** The boxes in a stored document, what does not read as one left out. */
export function readBoxes(raw: unknown): OrderBox[] {
  if (!Array.isArray(raw)) return [];
  const out: OrderBox[] = [];
  for (const b of raw) {
    if (typeof b !== 'object' || b === null) continue;
    const box = { by: b.by, amount: b.amount, sl: b.sl } as OrderBox;
    if (typeof box.amount === 'number' && typeof box.sl === 'number' && boxOk(box)) out.push(box);
  }
  return out.slice(0, MAX_BOXES);
}

/** What its order is worth, USD, for an account worth `account`; 0 while a risk's account is not known. */
export const boxWorth = (b: OrderBox, account: number): number => (b.by === 'value' ? b.amount : account > 0 ? (account * b.amount) / b.sl : 0);

/** Its stop from an entry: under it for a long, over it for a short. */
export const boxStop = (b: OrderBox, buy: boolean, entry: number): number => entry * (1 + ((buy ? -1 : 1) * b.sl) / 100);

/** Where a limit would fill: at its price, or at the book's where that is already better for it. */
export const limitFill = (buy: boolean, limit: number, best: number): number => (best > 0 ? (buy ? Math.min(limit, best) : Math.max(limit, best)) : limit);

/** A box's first line, short: $500, $12.5k, Risk 1%. */
export function boxName(b: OrderBox): string {
  if (b.by === 'risk') return `Risk ${b.amount}%`;
  if (b.amount >= 1e6) return `$${Number((b.amount / 1e6).toFixed(2))}M`;
  if (b.amount >= 1e4) return `$${Number((b.amount / 1e3).toFixed(2))}k`;
  return `$${b.amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}
