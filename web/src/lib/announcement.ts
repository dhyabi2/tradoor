/**
 * What the site's owner tells every reader, set on the status page
 * (bins/server announce): asked for as the page opens and every quarter of an
 * hour, and shown until the reader closes it. A closed one stays closed in this
 * browser; a new one, with its new id, shows again. A banner in the centre a
 * reader signed out closes comes back on their next visit, until it ends.
 * A popup at the bottom is counted instead: each close is one, and after three
 * it is not shown to that browser again (it also ends by itself, a week on).
 */
import { createSignal } from 'solid-js';
import { api, type Announcement } from './api';
import { session } from './owner';
import { readJson, writePref } from './prefs';

const SEEN_KEY = 'announcementsSeen';
const CLOSES_KEY = 'announcementCloses';
const EVERY_MS = 15 * 60_000;
/** A popup closed this many times is not shown again. */
export const POPUP_CLOSES = 3;

const seen = (): number[] => {
  const raw = readJson(SEEN_KEY);
  return Array.isArray(raw) ? raw.filter((n): n is number => typeof n === 'number') : [];
};

const closes = (): Record<string, number> => {
  const raw = readJson(CLOSES_KEY);
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, number>) : {};
};
const worn = (a: Announcement): boolean => a.place === 'popup' && (closes()[a.id] ?? 0) >= POPUP_CLOSES;

const [announcement, setAnnouncement] = createSignal<Announcement | null>(null);
export { announcement };
/** Closed on this page: not shown again till the next visit, whatever is kept. */
let closed = 0;

async function check(): Promise<void> {
  try {
    const { announcement: a } = await api.announcement();
    const next = a && a.id !== closed && !seen().includes(a.id) && !worn(a) ? a : null;
    // The same one again leaves what is shown alone: a popup's animation would start over.
    if (next?.id !== announcement()?.id) setAnnouncement(next);
  } catch {
    // Out of reach: what is shown stays.
  }
}

let started = false;
export function watchAnnouncements(): void {
  if (started) return;
  started = true;
  void check();
  setInterval(() => void check(), EVERY_MS);
}

/** The popup closed (or answered, which is the same as closing it three times): counted, for good once it reaches three. */
export function closePopup(answered = false): void {
  const a = announcement();
  if (!a) return;
  const n = answered ? POPUP_CLOSES : (closes()[a.id] ?? 0) + 1;
  // Only this announcement's count is kept: an older one's is of no use.
  writePref(CLOSES_KEY, JSON.stringify({ [a.id]: n }));
  closed = a.id;
  setAnnouncement(null);
}

export function closeAnnouncement(): void {
  const a = announcement();
  if (!a) return;
  if (a.place === 'popup') return closePopup();
  closed = a.id;
  if (a.place !== 'centre' || session()) writePref(SEEN_KEY, JSON.stringify([a.id, ...seen()].slice(0, 20)));
  setAnnouncement(null);
}
