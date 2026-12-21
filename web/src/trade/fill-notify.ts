// Fills of the order system, heard and told: a sound in this page, and a message to the person's own
// Telegram and Discord, each as they chose per kind (Settings, Order fills). The pure part is fill-events.
import { createSignal } from 'solid-js';
import { authHeaders } from '../lib/owner';
import { readJson, writePref } from '../lib/prefs';
import { SOUND_IDS } from '../lib/sound-logic';
import { fillEvents, fillText, heard, newSeen, readNotifyPrefs, type FillEvent, type NotifyPrefs, type Seen } from './fill-events';
import { price } from './format';
import type { AccountRef, AccountState } from './protocol';

const KEY = 'fillNotify';
const [prefs, setPrefsSignal] = createSignal<NotifyPrefs>(readNotifyPrefs(readJson(KEY), SOUND_IDS));
export const notifyPrefs = prefs;

/** The settings changed, the rest kept. */
export function setNotifyPrefs(next: NotifyPrefs): void {
  setPrefsSignal(next);
  writePref(KEY, JSON.stringify(next));
}

const seen = new Map<string, Seen>();

/** With tradoor open in two tabs both would tell Telegram of one fill: the tab holding this lock sends. */
let leader = typeof navigator === 'undefined' || !navigator.locks;
void navigator.locks?.request('tradoor-fill-notify', () => new Promise<void>(() => (leader = true)));

/** Plays a kind's sound; the synth loads the first time one is needed, not with the page. */
export function playKind(tone: NotifyPrefs['kinds']['entry']['tone'], volume: number): void {
  void import('../lib/sounds').then((m) => m.playSound(tone, volume));
}

const sent = (text: string, telegram: boolean, discord: boolean) =>
  void fetch('/api/notify/me', { method: 'POST', headers: { ...authHeaders(), 'content-type': 'application/json' }, body: JSON.stringify({ text, telegram, discord, push: false }) }).catch(() => {});

/** One event: its sound, and its message where Telegram or Discord was asked for it. */
export function announce(e: FillEvent, a: Pick<AccountRef, 'label' | 'network'>, p: NotifyPrefs = prefs()): void {
  if (!heard(p, a.network)) return;
  const k = p.kinds[e.kind];
  if (k.sound) playKind(k.tone, k.volume);
  if (leader && (k.telegram || k.discord)) sent(fillText(e, a.label, a.network, (n) => (n >= 1 ? price(n) : String(Number(n.toPrecision(4))))), k.telegram, k.discord);
}

/**
 * An account's state as it arrives: its new fills are told of. `prev` is the state before it.
 * Each tab sounds; only one sends to Telegram and Discord.
 */
export function noteFills(a: AccountRef | undefined, prev: AccountState | undefined, next: AccountState): void {
  if (!a) return;
  let s = seen.get(a.id);
  const first = !s;
  if (!s) seen.set(a.id, (s = newSeen()));
  for (const e of fillEvents(s, prev, next, first)) announce(e, a);
}
