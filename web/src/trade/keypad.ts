/**
 * A phone's number pad has one key for the decimal point, and where the region writes 44.500,5 it types a
 * comma, which no field here reads as a number. A comma typed into a decimal field on a touch screen is made
 * a point before the field hears of it. Only the key: a pasted 44,500 is left as it is, and refused as unread.
 */
import { pointed } from './price-text';

if (typeof window !== 'undefined') {
  addEventListener(
    'input',
    (e) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement) || el.inputMode !== 'decimal' || el.type !== 'text') return;
      if ((e as InputEvent).inputType !== 'insertText' || !matchMedia('(any-pointer: coarse)').matches) return;
      const at = el.selectionStart;
      const text = pointed(el.value, at);
      if (text === null) return;
      const caret = (at ?? el.value.length) - (el.value.length - text.length);
      el.value = text;
      el.setSelectionRange(caret, caret);
    },
    true,
  );
}
