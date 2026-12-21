/**
 * The owner's popup: a small card at the bottom centre, with tradoor's owl and
 * Bitget's mark linked by signals (lime out, cyan back). It waits a minute from
 * the page's load, and is counted when closed, by the ✕ or Not now
 * (lib/announcement; Escape is left to the dialogs a reader may be in). Its button
 * opens its link if it has one, else Settings → Trading, where an account is added.
 * It is for readers who trade no real money here yet: signed out, or with no
 * live account in this browser (testnet, demo and Training ones do not count).
 */
import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';
import { announcement, closePopup } from '../lib/announcement';
import { Icon } from '../lib/icons';
import { tl } from '../lib/i18n';
import { MARKS } from '../lib/exchange-marks';
import { readJson } from '../lib/prefs';
import { setOverlay, setSettingsSection } from '../app/ui';

/** From the page's load (performance.now counts from the navigation), not from this code's arrival. */
const DELAY_MS = 60_000;

const [ripe, setRipe] = createSignal(false);
/** Live accounts in this browser, as the trade worker last counted them (trade/client). Read when the minute is up, by which
 *  time a reader's accounts have opened. */
const trades = (): boolean => Number(readJson('tradeLiveAccounts')) > 0;

/** Bitget's two strokes without its black disc: the tile has its own ground. */
const MARK = MARKS.bitget.paths.slice(1).map((p) => ({ d: p.d, fill: p.fill, transform: p.t ? `translate(${p.t[0]} ${p.t[1]}) scale(${p.t[2]})` : undefined }));

export default function AnnouncementPopup() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  onMount(() => {
    if (!ripe()) timer = setTimeout(() => setRipe(!trades()), Math.max(0, DELAY_MS - performance.now()));
  });
  onCleanup(() => clearTimeout(timer));

  const go = () => {
    closePopup(true);
    setSettingsSection('trading');
    setOverlay({ kind: 'settings' });
  };

  return (
    <Show when={ripe() && announcement()} keyed>
      {(a) => (
        <div class="popup-live" role="dialog" aria-label={a.title}>
          <button class="x" aria-label={tl('Close the announcement')} onClick={() => closePopup()}>
            <Icon name="close" size={10} stroke={2.4} />
          </button>
          <div class="popup-stage" aria-hidden="true">
            <div class="popup-run">
              <b />
              <b />
              <b />
            </div>
            <div class="popup-tile">
              <svg viewBox="0 0 32 32">
                <For each={MARK}>{(p) => <path d={p.d} fill={p.fill} transform={p.transform} />}</For>
              </svg>
            </div>
            <div class="popup-owl">
              <i />
            </div>
          </div>
          <div class="popup-text">
            <span class="eyebrow">{a.tone === 'warn' ? tl('Notice') : tl('New in tradoor')}</span>
            <h3>{tl(a.title)}</h3>
            <Show when={a.body}>
              <p>{a.body}</p>
            </Show>
            <div class="popup-acts">
              <Show
                when={a.link}
                fallback={
                  <button class="go" onClick={go}>
                    <span>{tl('Connect Bitget')}</span>
                  </button>
                }
              >
                {(href) => (
                  <a class="go" href={href()} target="_blank" rel="noopener noreferrer" onClick={() => closePopup(true)}>
                    <span>{tl('Read more')}</span>
                  </a>
                )}
              </Show>
              <button class="no" onClick={() => closePopup()}>
                <span>{tl('Not now')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </Show>
  );
}
