/// <reference lib="deno.ns" />
import { assertEquals } from 'jsr:@std/assert@1';
import { pointerDrag } from './drag.ts';

const event = (type: string, buttons = 1) => Object.assign(new Event(type), { buttons });

function drag() {
  const on = new EventTarget();
  const seen: string[] = [];
  pointerDrag(() => seen.push('move'), () => seen.push('end'), on);
  return { on, seen };
}

Deno.test('a drag follows the pointer until its release, and ends once', () => {
  const { on, seen } = drag();
  for (const e of [event('pointermove'), event('pointerup', 0), event('lostpointercapture', 0), event('pointermove')]) on.dispatchEvent(e);
  assertEquals(seen, ['move', 'end']);
});

Deno.test('a release never heard ends the drag at the next move with no button down', () => {
  const { on, seen } = drag();
  for (const e of [event('pointermove'), event('pointermove', 0), event('pointermove', 0)]) on.dispatchEvent(e);
  assertEquals(seen, ['move', 'end']);
});

Deno.test('a capture lost ends the drag', () => {
  const { on, seen } = drag();
  for (const e of [event('lostpointercapture'), event('pointermove')]) on.dispatchEvent(e);
  assertEquals(seen, ['end']);
});
