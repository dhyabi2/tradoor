import { For } from 'solid-js';
import { tl } from '../lib/i18n';
import { NAKED_TIP, TPO_PRESET_TIPS, TPO_PRESETS, tpoPreset, tpoValue, withTpoPreset, withTpoValue } from '../lib/tpo-settings';
import type { ChartPanelState } from '../workspace/model';

type Settings = ChartPanelState['tpoSettings'];

/** The TPO chart's quick settings: its period, its preset, and the options read most often. */
export default function TpoMenu(props: {
  left: number;
  splits: readonly { value: string; label: string }[];
  split: string | null;
  settings: Settings;
  onSplit(value: string): void;
  onChange(settings: Settings): void;
  onAll(): void;
}) {
  const set = (key: string, value: string) => props.onChange(withTpoValue(props.settings, key, value));
  const on = (key: string) => tpoValue(props.settings, key) === '1';
  return (
    <div class="menu" style={{ left: `${props.left}px`, top: '25px', width: '240px' }} onPointerDown={(e) => e.stopPropagation()}>
      {/* How long a profile runs: the one picked is remembered for the next TPO chart. */}
      <div class="menu-head">{tl('Period')}</div>
      <div class="group tpo-periods">
        <For each={props.splits}>
          {(sp) => (
            <button classList={{ cur: props.split === sp.value }} onClick={() => props.onSplit(sp.value)}>
              {tl(sp.label)}
            </button>
          )}
        </For>
      </div>
      <hr />
      {/* A whole look in one click; "Custom" once anything is changed by hand. */}
      <div class="menu-head">
        {tl('Preset')}
        <span class="dim">{tl(tpoPreset(props.settings) || 'Custom')}</span>
      </div>
      <div class="group tpo-periods">
        <For each={Object.keys(TPO_PRESETS)}>
          {(name) => (
            <button classList={{ cur: tpoPreset(props.settings) === name }} data-tip={TPO_PRESET_TIPS[name]} onClick={() => props.onChange(withTpoPreset(props.settings, name))}>
              {tl(name)}
            </button>
          )}
        </For>
      </div>
      <hr />
      {/* The options read most often, a click away; kept inside the panel. */}
      <For
        each={[
          { value: 'brightness', label: 'Brightness' },
          { value: 'solid', label: 'Solid colour' },
          { value: 'heatmap', label: 'Heat map' },
          { value: 'candle', label: 'Candle up/down' },
        ]}
      >
        {(mode) => (
          <button classList={{ cur: tpoValue(props.settings, 'blockMode') === mode.value }} onClick={() => set('blockMode', mode.value)}>
            {tl(mode.label)}
          </button>
        )}
      </For>
      {/* Levels first, each with its own options indented under it and off while it is; then how the profile is drawn. */}
      <For
        each={[
          { head: 'Levels' },
          { key: 'poc', label: 'Point of control', tip: 'The price most brackets traded at' },
          { key: 'nakedPoc', label: 'Naked POC', tip: NAKED_TIP, of: 'poc' },
          { key: 'vaRays', label: 'Value area rays', tip: 'Lines at the value area high and low' },
          { key: 'singlePrints', label: 'Single prints', tip: 'Rows only one bracket traded, inside the profile: gaps price tends to come back and fill' },
          { key: 'spLabels', label: 'Single print labels', tip: 'Each run’s price range and rows beside it', of: 'singlePrints' },
          { key: 'tailLabels', label: 'Tails', tip: 'Two or more single prints at the very low (BT) or high (ST), named with their range' },
          { key: 'poor', label: 'Poor high low', tip: 'A high or low two brackets or more share, with no tail: unfinished business' },
          { key: 'ib', label: 'Initial balance', tip: 'The first hour’s range on 30-minute bars' },
          { key: 'ibTargets', label: 'IB targets', tip: '1.5× and 2× the range out from the high and the low', of: 'ib' },
          { head: 'Display' },
          { key: 'letters', label: 'Letters in blocks', tip: 'Each block’s bracket letter, once zoomed in far enough to read' },
          { key: 'highlight', label: 'Highlight start end', tip: 'The open’s block and the close’s block in their own colours' },
          { key: 'sessionHeader', label: 'Session header', tip: 'Each profile’s session or day written over it' },
          { key: 'stats', label: 'Header stats', tip: 'A few lines over each profile: its shape, range and rotation, and where it opened' },
          { key: 'statShape', label: 'Shape', tip: 'D, P, b or DD: where the brackets sit in the range', of: 'stats' },
          { key: 'statRange', label: 'Range and rotation', tip: 'The high to low, and the rotation factor: each bracket’s high and low against the one before, +1 up, −1 down', of: 'stats' },
          { key: 'statOpen', label: 'Open and 80% rule', tip: 'Where it opened against the last profile’s value area; the 80% rule once it is back inside for an hour, ✓ once at the far side', of: 'stats' },
          { key: 'dayType', label: 'Day type', tip: 'Each day’s type, from its initial balance and how far price went past it' },
          { key: 'vp', label: 'Volume profile', tip: 'Volume against time, beside each profile' },
        ]}
      >
        {(item) =>
          item.key === undefined ? (
            <>
              <hr />
              <div class="menu-head">{tl(item.head)}</div>
            </>
          ) : (
            <button classList={{ sub: !!item.of }} disabled={!!item.of && !on(item.of)} data-tip={item.tip} onClick={() => set(item.key, on(item.key) ? '0' : '1')}>
              {tl(item.label)}
              <span class={on(item.key) ? 'bull' : 'dim'}>{tl(on(item.key) ? 'on' : 'off')}</span>
            </button>
          )
        }
      </For>
      <hr />
      <button onClick={props.onAll}>
        {tl('TPO settings…')}
      </button>
    </div>
  );
}
