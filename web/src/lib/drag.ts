/**
 * A press followed until it lets go: `move` with each move of the pointer,
 * then `end` once, when it is released or the browser takes it away (a phone
 * scrolling, a dialog). Listens on the window unless told where. Gives back
 * how to stop early, for a panel closed mid-drag.
 *
 * The release can go unheard: a system menu opened by the press swallows it,
 * and so does another window. An element told to listen that loses the
 * pointer's capture has been let go, and so has a pointer that moves with no
 * button down; without these a gutter stuck to every pointer that crossed it.
 */
export function pointerDrag(move: (e: PointerEvent) => void, end?: () => void, on: EventTarget = window): () => void {
  const stop = new AbortController();
  const heard = (e: Event) => {
    if (e.type === 'pointermove' && (e as PointerEvent).buttons) return move(e as PointerEvent);
    if (e.type === 'lostpointercapture' && e.target !== on) return;
    stop.abort();
    end?.();
  };
  for (const type of ['pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) on.addEventListener(type, heard, stop);
  return () => stop.abort();
}
