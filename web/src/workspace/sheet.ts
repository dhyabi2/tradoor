/**
 * The sheet under a phone's chart, with the order ticket and the positions: dragged by its head (or pulled down by
 * its content at its top) to any size, the chart above it following the finger frame by frame; let go, it stays
 * where it is, or takes a usual size near one, or folds to its tabs. On a phone on its side it stands beside the
 * chart. The phone's workspace and Training both have one.
 */
import { batch, createEffect, createSignal, on, onCleanup } from 'solid-js';
import { readPref, writePref } from '../lib/prefs';

/** Where the sheet settles, open: a third (the ticket's price and its buttons), half, nearly all. */
const SHARES = [0.34, 0.5, 0.86];
/** The most the sheet is dragged to. */
const MAX_SHARE = 0.9;
/** Folded: only its handle and tabs show, the chart all but whole; a tap on a tab or the handle opens it. */
const FOLDED = 0;
/** The folded sheet's height, px: the handle and the tab row. */
const FOLD_PX = 58;
/** A drag let go downward faster than this, px/ms, folds the sheet; slower, it stays where it was let go. */
const FLICK = 1.2;
/** Let go this near a usual size (a share), it takes it; a share of the screen. */
const SNAP = 0.03;
/** Let go this near its folded size, it folds: a share of the screen. */
const FOLD_NEAR = 0.06;
/** The glide to a stop after it is let go, ms. */
const GLIDE_MS = 160;
/** How far a press on the tabs moves before it is the sheet's drag rather than a tap, px. */
const SLOP = 8;
/** A phone on its side: the sheet stands beside the chart, a share of the width, not under it. */
export const SIDE_QUERY = '(orientation: landscape) and (max-height: 500px)';
const SIDE_SHARES = [0.42, 0.5, 0.6];
const MAX_SIDE = 0.66;
/** Folded beside the chart: its edge alone, a strip to tap or drag open, px. */
const FOLD_SIDE_PX = 22;

export function createSheet(o: { /** Where its size is kept, upright and on its side. */ key: string; sideKey: string; side: () => boolean; /** Whether there is a sheet at all: a wider screen lays the same panels out in a grid. */ on?: () => boolean }) {
  const { side } = o;
  const shares = () => (side() ? SIDE_SHARES : SHARES);
  const prefKey = () => (side() ? o.sideKey : o.key);
  // Any size it was left at, within what a drag can give; else half.
  const stored = () => ((v) => (v === FOLDED || (v >= 0.15 && v <= (side() ? MAX_SIDE : MAX_SHARE)) ? v : 0.5))(Number(readPref(prefKey()) || 0.5));
  /** The sheet's size, a share of the screen's height (its width, on its side; FOLDED for its tabs or edge alone). */
  const [share, setShare] = createSignal(stored());
  /** The last open size, for a tap that opens the folded sheet again. */
  let opened = share() === FOLDED ? 0.5 : share();
  createEffect(on(side, () => (setShare(stored()), (opened = share() === FOLDED ? 0.5 : share())), { defer: true }));
  /** The folded sheet in px: its tabs' height, or on its side its edge's width. */
  const foldPx = () => (side() ? FOLD_SIDE_PX : FOLD_PX);
  let el!: HTMLElement;
  /** The box the chart and the sheet share: padded by the sheet while it is dragged. */
  const shell = (e: HTMLElement) => void (el = e);
  const folded = () => share() === FOLDED && !sliding();
  // While dragged the sheet slides (a transform, its own content not laid out again) and the chart ends where the
  // sheet starts, on every frame: the shell is padded by the sheet's size. No gap between the two, at any speed.
  const [sliding, setSliding] = createSignal<{ share: number; shell: number; settling?: boolean } | null>(null);
  let gliding = 0;
  onCleanup(() => cancelAnimationFrame(gliding));
  /** What the sheet covers while it slides, px. */
  const covers = () => ((s) => (s ? Math.round(s.share * s.shell) : 0))(sliding());
  /** A share as the sheet's height in px, and back: the folded sheet is its tabs' height, whatever the screen. */
  const settle = (to: number) => {
    const s = sliding();
    if (to !== FOLDED) opened = to;
    writePref(prefKey(), String(to));
    const done = () => batch(() => (setSliding(null), setShare(to)));
    // Let go where it stays: there at once. Else it glides to its stop, the chart with it.
    const end = to === FOLDED ? foldPx() / (s?.shell || 1) : to;
    if (!s || Math.abs(end - s.share) * s.shell < 1) return done();
    let began = 0;
    const step = (now: number) => {
      began ||= now;
      const t = Math.min(1, (now - began) / GLIDE_MS);
      if (t === 1) return done();
      setSliding({ ...s, share: end + (s.share - end) * (1 - t) ** 3, settling: true });
      gliding = requestAnimationFrame(step);
    };
    setSliding({ ...s, settling: true });
    gliding = requestAnimationFrame(step);
  };
  const toggle = () => settle(share() === FOLDED ? opened : FOLDED);
  /** Where a pointer is along the sheet's axis: down the screen, or across it on its side. */
  const along = (p: { clientX: number; clientY: number }) => (side() ? p.clientX : p.clientY);
  /**
   * A drag of the sheet from `from`: `move` follows it (past a few pixels it is a drag, and true), `end` lets it
   * go where it is (near a usual size, that size; near the bottom or flicked down, folded); true if it was a drag. The handle's pointer
   * and a finger pulling the content down both drive it.
   */
  const begin = (from: number, t0: number, started?: () => void) => {
    const h = el.getBoundingClientRect();
    const across = side();
    const size = across ? h.width : h.height;
    const fold = foldPx() / size;
    const start = share() === FOLDED ? fold : share();
    let frame = 0, y = from, dragging = false;
    // Held where the finger took it: the sheet moves as far as the finger does, its edge never jumping to it.
    let held = from;
    const at = (y: number) => Math.min(across ? MAX_SIDE : MAX_SHARE, Math.max(fold, start + (held - y) / size));
    // The last tenth of a second of moves, for the speed it is let go at: one move alone jitters on a phone.
    let trail = [{ y: from, t: t0 }], speed = 0;
    return {
      move(to: number, t: number): boolean {
        y = to;
        trail = [...trail.filter((p) => t - p.t <= 100), { y, t }];
        const first = trail[0]!;
        speed = t > first.t ? (y - first.y) / (t - first.t) : 0;
        if (!dragging) {
          if (Math.abs(y - from) < SLOP) return false;
          dragging = true;
          held = y;
          started?.();
          setSliding({ share: start, shell: size });
        }
        frame ||= requestAnimationFrame(() => ((frame = 0), setSliding((s) => s && !s.settling ? { ...s, share: at(y) } : s)));
        return true;
      },
      end(): boolean {
        cancelAnimationFrame(frame);
        if (!dragging) return false;
        const now = at(y);
        setSliding((s) => s && { ...s, share: now });
        // Where the finger let it go: the split follows the finger, not a few set sizes it jumped between. Near a
        // usual size it takes that; near the bottom, or flicked down hard, it folds. (Down is a positive speed;
        // on its side the sheet is at the right, so a drag to the right is the fold's way.)
        const snap = shares().find((v) => Math.abs(v - now) < SNAP);
        if (speed > FLICK || now < fold + FOLD_NEAR) settle(FOLDED);
        else settle(snap ?? Math.round(now * 1000) / 1000);
        return true;
      },
    };
  };
  /** The click a drag ends in (on a tab, the grip, the chart) is not a tap. */
  const swallowClick = () => {
    const stop = (c: Event) => (c.stopPropagation(), c.preventDefault());
    addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => removeEventListener('click', stop, true), 0);
  };
  /**
   * A press on the handle or the tab row: moved up or down past a few pixels it drags the sheet, let go where it
   * is; a tap on a tab is the tab's, a tap on the handle folds or opens it.
   */
  const grip = (e: PointerEvent) => {
    if (e.button !== 0 || sliding()) return;
    const el = e.currentTarget as HTMLElement;
    const d = begin(along(e), e.timeStamp, () => {
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // A pointer already gone: the drag still follows it on the window.
      }
    });
    // Followed on the window: a quick mouse is off the grip before the drag starts (a finger is held to it).
    const move = (ev: PointerEvent) => ev.pointerId === e.pointerId && d.move(along(ev), ev.timeStamp);
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', end);
      removeEventListener('pointercancel', end);
      if (d.end()) swallowClick();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  };
  /**
   * A finger pulling the sheet's content down, the content at its top: the sheet comes down with it, as a phone's
   * own sheets do, not only by its handle. Sideways, up, in a field, or with the list scrolled, it is the content's.
   */
  const pullable = (body: HTMLElement) => {
    let pull: { x: number; y: number; t: number; d?: ReturnType<typeof begin>; decided?: boolean } | null = null;
    const atTop = (from: EventTarget | null) => {
      for (let el = from instanceof Element ? from : null; el && el !== body; el = el.parentElement) {
        const o = getComputedStyle(el).overflowY;
        if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1 && el.scrollTop > 0) return false;
      }
      return true;
    };
    body.addEventListener('touchstart', (e) => {
      const t = e.touches[0];
      const field = e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"], [role="slider"]');
      pull = e.touches.length === 1 && t && o.on?.() !== false && !side() && !sliding() && !field ? { x: t.clientX, y: t.clientY, t: e.timeStamp } : null;
    }, { passive: true });
    body.addEventListener('touchmove', (e) => {
      const t = e.touches[0];
      if (!pull || !t) return;
      const dx = t.clientX - pull.x, dy = t.clientY - pull.y;
      if (!pull.decided) {
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        pull.decided = true;
        if (!(dy > 0 && dy > Math.abs(dx) * 1.5 && e.cancelable && atTop(e.target))) return void (pull = null);
        pull.d = begin(pull.y, pull.t);
      }
      e.preventDefault();
      pull.d!.move(t.clientY, e.timeStamp);
    }, { passive: false });
    const done = () => {
      if (pull?.d?.end()) swallowClick();
      pull = null;
    };
    body.addEventListener('touchend', done);
    body.addEventListener('touchcancel', done);
  };
  /** The shared box's style: while dragged, padded by what the sheet covers, so the chart ends where the sheet starts. */
  const shellStyle = () => (sliding() ? { [side() ? 'padding-right' : 'padding-bottom']: `${covers()}px` } : undefined);
  /** The sheet's own: while dragged, as large as it can be and slid by its transform; else its size. */
  const sheetStyle = () =>
    ((dim: 'height' | 'width', most: number) =>
      sliding()
        ? { [dim]: `${most * 100}%`, transform: `${dim === 'width' ? 'translateX' : 'translateY'}(${most * sliding()!.shell - covers()}px)` }
        : share() === FOLDED
          ? { [dim]: `${foldPx()}px` }
          : { [dim]: `${share() * 100}%` })(side() ? 'width' : 'height', side() ? MAX_SIDE : MAX_SHARE);
  return { share, folded, sliding, toggle, grip, pullable, shell, shellStyle, sheetStyle };
}
