/**
 * The saved orders under the ticket's size slider: a box each, its size on one line and its stop on the next,
 * and a + for another until there are ten. One picked fills the ticket and sends nothing; picked again, it is
 * let go. Under them, only while there is something to say, the one picked in words, or the form that adds or
 * changes one. The ticket's own grid (`.om-sizing`) lays the parts out.
 */
import { createMemo, createSignal, For, Show } from 'solid-js';
import { tl, tlf } from '../lib/i18n';
import { doc, update } from '../workspace/store';
import { usd } from './format';
import { boxName, boxOk, boxWorth, MAX_BOXES, readBoxes, type OrderBox } from './order-boxes';

export const same = (a: OrderBox | null, b: OrderBox | null) => !!a && !!b && a.by === b.by && a.amount === b.amount && a.sl === b.sl;

/** The boxes alone, to fill the Scale tab's own size and stop; nothing where none is saved (the other tabs save them). */
export function BoxPicks(props: { picked: (b: OrderBox) => boolean; pick: (b: OrderBox) => void }) {
  const boxes = createMemo(() => readBoxes(doc.orderBoxes));
  return (
    <Show when={boxes().length}>
      <div class="om-boxes pick num" role="group" aria-label={tl('Saved orders')}>
        <For each={boxes()}>
          {(b) => (
            <button data-pick="" classList={{ on: props.picked(b) }} aria-pressed={props.picked(b)} data-tip="Fills the ladder's size and its stop, so far past the last order; nothing is sent" onClick={() => props.pick(b)}>
              <b>{boxName(b)}</b>
              <span>SL {b.sl}%</span>
            </button>
          )}
        </For>
      </div>
    </Show>
  );
}

export function OrderBoxes(props: { picked: OrderBox | null; pick: (b: OrderBox | null) => void; account: number; top: number; stopOff: boolean }) {
  const boxes = createMemo(() => readBoxes(doc.orderBoxes));
  /** The box being changed, by its place; the list's length for a new one; null with the form shut. */
  const [editing, setEditing] = createSignal<number | null>(null);
  const [by, setBy] = createSignal<OrderBox['by']>('value');
  const [amount, setAmount] = createSignal('');
  const [sl, setSl] = createSignal('');
  const [no, setNo] = createSignal('');
  const draft = (): OrderBox => ({ by: by(), amount: Number(amount()), sl: Number(sl()) });

  const edit = (i: number) => {
    const b = boxes()[i] ?? { by: 'value', amount: 500, sl: 1 };
    setBy(b.by), setAmount(String(b.amount)), setSl(String(b.sl)), setNo(''), setEditing(i);
  };
  const keep = (list: OrderBox[]) => update((d) => void (d.orderBoxes = list));
  const save = () => {
    const b = draft();
    const i = editing()!;
    if (!boxOk(b)) return setNo(tl(b.sl > 0 && b.sl < 100 ? (b.by === 'risk' ? 'Enter a risk between 0 and 100%' : 'Enter an order value over 0') : 'Enter a stop between 0 and 100%'));
    if (boxes().some((x, n) => n !== i && same(x, b))) return setNo(tl('You have that one already'));
    keep(i < boxes().length ? boxes().map((x, n) => (n === i ? b : x)) : [...boxes(), b]);
    setEditing(null);
    props.pick(b);
  };
  const drop = () => {
    const i = editing()!;
    if (same(boxes()[i]!, props.picked)) props.pick(null);
    keep(boxes().filter((_, n) => n !== i));
    setEditing(null);
  };
  /** What one comes to on this account. */
  const say = (b: OrderBox) => {
    const worth = boxWorth(b, props.account);
    if (!(worth > 0)) return tl('Its size comes with the account');
    return `${tlf('{0} order, loses {1} at the stop', usd(worth), usd((worth * b.sl) / 100))}${props.top > 0 && worth > props.top ? ` · ${tl('more than this account can open now')}` : ''}`;
  };
  const over = (b: OrderBox) => props.top > 0 && boxWorth(b, props.account) > props.top;
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Enter') e.preventDefault(), save();
    if (e.key === 'Escape') e.stopPropagation(), setEditing(null);
  };

  return (
    <>
      <div class="om-boxes num" role="group" aria-label={tl('Saved orders')}>
        <For each={boxes()}>
          {(b, i) => (
            <button
              classList={{ on: same(b, props.picked), edit: editing() === i() }}
              aria-pressed={same(b, props.picked)}
              data-tip="Fills the size, and a stop this far from the entry; nothing is sent. Right-click to change it"
              onClick={() => (setEditing(null), props.pick(same(b, props.picked) ? null : b))}
              onContextMenu={(e) => (e.preventDefault(), edit(i()))}
            >
              <b>{boxName(b)}</b>
              <span>SL {b.sl}%</span>
            </button>
          )}
        </For>
        <Show when={boxes().length < MAX_BOXES}>
          <button class="add" classList={{ edit: editing() === boxes().length }} aria-label={tl('Save an order')} data-tip="A box with a size and a stop, one tap from the ticket" onClick={() => (editing() === boxes().length ? setEditing(null) : edit(boxes().length))}>
            <Show when={!boxes().length} fallback={<b>+</b>}>
              <b>+ {tl('Save an order')}</b>
            </Show>
          </button>
        </Show>
      </div>
      <Show when={editing() !== null} fallback={
        <Show when={props.picked}>
          {(b) => (
            <div class="om-box-more om-box-said" classList={{ warn: over(b()) }}>
              <span>{props.stopOff ? tl('Its size only: the ticket has a stop of its own, or only reduces') : say(b())}</span>
              <Show when={boxes().some((x) => same(x, b()))}>
                <button class="tb" onClick={() => edit(boxes().findIndex((x) => same(x, b())))}>
                  <span>{tl('Edit')}</span>
                </button>
              </Show>
            </div>
          )}
        </Show>
      }>
        <div class="om-box-more om-box-form" onKeyDown={keys}>
          <div class="om-box-seg">
            <button classList={{ on: by() === 'value' }} aria-pressed={by() === 'value'} onClick={() => by() !== 'value' && (setBy('value'), setAmount('500'), setNo(''))}>
              <span>{tl('Order value')}</span>
            </button>
            <button classList={{ on: by() === 'risk' }} aria-pressed={by() === 'risk'} data-tip="Sized so the stop loses this share of the account, before fees" onClick={() => by() !== 'risk' && (setBy('risk'), setAmount('1'), setNo(''))}>
              <span>{tl('Risk')}</span>
            </button>
          </div>
          <label class="om-field">
            <span>{by() === 'value' ? tl('Value $') : tl('Risk %')}</span>
            <input class="om-input num" inputmode="decimal" value={amount()} onInput={(e) => (setAmount(e.currentTarget.value), setNo(''))} />
          </label>
          <label class="om-field">
            <span>SL %</span>
            <input class="om-input num" inputmode="decimal" value={sl()} onInput={(e) => (setSl(e.currentTarget.value), setNo(''))} />
          </label>
          <p class={no() ? 'warn' : 'dim'} role="status">{no() || (boxOk(draft()) ? say(draft()) : tl('A size and how far its stop is from the entry'))}</p>
          <div class="om-box-acts">
            <Show when={editing()! < boxes().length}>
              <button class="tb bear" onClick={drop}>
                <span>{tl('Delete')}</span>
              </button>
            </Show>
            <span class="spacer" />
            <button class="tb" onClick={() => setEditing(null)}>
              <span>{tl('Cancel')}</span>
            </button>
            <button class="om-box-save" onClick={save}>
              <span>{tl('Save')}</span>
            </button>
          </div>
        </div>
      </Show>
    </>
  );
}
