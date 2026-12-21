// Fills of the order system, heard and told: a sound in this page, and a message to the person's own
// Telegram and Discord, each as they chose per kind (Settings, Trading accounts, Notifications). The
// pure part is fill-events.
import { createSignal } from 'solid-js';
import { authHeaders } from '../lib/owner';
import { readJson, writePref } from '../lib/prefs';
import { SOUND_IDS, type SoundId } from '../lib/sound-logic';
import { eventKey, fillEvents, fillText, heard, merge, newSeen, readNotifyPrefs, type FillEvent, type NotifyPrefs, type Seen } from './fill-events';
import type { AccountRef, AccountState } from './protocol';

const KEY = 'fillNotify';
const [notifyPrefs, setPrefs] = createSignal<NotifyPrefs>(readNotifyPrefs(readJson(KEY), SOUND_IDS));
export { notifyPrefs };

/** Some settings changed, the rest kept. */
export function setNotifyPrefs(patch: Partial<NotifyPrefs>): void {
  writePref(KEY, JSON.stringify(setPrefs((p) => ({ ...p, ...patch }))));
}

/** With tradoor open in two tabs both would tell Telegram of one fill: the tab holding this lock sends. */
let leader = !navigator.locks;
void navigator.locks?.request('tradoor-fill-notify', () => new Promise<void>(() => (leader = true)));

/** The synth loads the first time a sound is needed, not with the page. */
export const playTone = (tone: SoundId, volume: number) => void import('../lib/sounds').then((m) => m.playSound(tone, volume));

/** An order filling in parts sounds at its first and is told of once, when none has come for this long (ms). */
const QUIET_MS = 1_500;
const pending = new Map<string, { e: FillEvent; timer: ReturnType<typeof setTimeout> }>();

function announce(e: FillEvent, a: AccountRef): void {
  const key = `${a.id}|${eventKey(e)}`;
  const had = pending.get(key);
  if (had) {
    clearTimeout(had.timer);
    e = merge(had.e, e);
  } else {
    const k = notifyPrefs().kinds[e.kind];
    if (k.sound) playTone(k.tone, k.volume);
  }
  pending.set(key, { e, timer: setTimeout(() => (pending.delete(key), send(e, a)), QUIET_MS) });
}

function send(e: FillEvent, a: AccountRef): void {
  const { telegram, discord } = notifyPrefs().kinds[e.kind];
  if (!leader || !(telegram || discord)) return;
  void fetch('/api/notify/me', { method: 'POST', headers: { ...authHeaders(), 'content-type': 'application/json' }, body: JSON.stringify({ text: fillText(e, a), telegram, discord, push: false }) }).catch(() => {});
}

const seen = new Map<string, Seen>();

/** An account's state as it arrives, `prev` the one before it: its new fills are told of. */
export function noteFills(a: AccountRef | undefined, prev: AccountState | undefined, next: AccountState): void {
  if (!a) return;
  let s = seen.get(a.id);
  if (!s) seen.set(a.id, (s = newSeen(Date.now())));
  // Read even while turned off, so turning it on tells of nothing past.
  const events = fillEvents(s, prev, next);
  if (heard(notifyPrefs(), a.network)) for (const e of events) announce(e, a);
}
