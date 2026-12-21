/**
 * The owner's popup: a small card at the bottom centre, with tradoor's owl and
 * Bitget's mark linked by signals (lime out, cyan back). It waits a minute from
 * the page's load, and is counted when closed (lib/announcement). Its button
 * opens its link if it has one, else Settings → Trading, where an account is added.
 */
import { createSignal, onCleanup, onMount, Show } from 'solid-js';
import { announcement, closePopup } from '../lib/announcement';
import { Icon } from '../lib/icons';
import { tl } from '../lib/i18n';
import { MARKS } from '../lib/exchange-marks';
import { setOverlay, setSettingsSection } from '../app/ui';

/** From the page's load, not from the announcement's arrival. */
const DELAY_MS = 60_000;
const loaded = Date.now();

const [ripe, setRipe] = createSignal(false);

export default function AnnouncementPopup() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  onMount(() => {
    if (!ripe()) timer = setTimeout(() => setRipe(true), Math.max(0, DELAY_MS - (Date.now() - loaded)));
  });
  onCleanup(() => clearTimeout(timer));
  const mark = MARKS.bitget.paths.slice(1);

  const go = () => {
    closePopup(true);
    setSettingsSection('trading');
    setOverlay({ kind: 'settings' });
  };

  return (
    <Show when={ripe() && announcement()} keyed>
      {(a) => (
        <div class="popup-live" role="dialog" aria-label={a.title} onKeyDown={(e) => e.key === 'Escape' && closePopup()}>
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
                {mark.map((p) => (
                  <path d={p.d} fill={p.fill} transform={`translate(${p.t?.[0] ?? 0} ${p.t?.[1] ?? 0}) scale(${p.t?.[2] ?? 1})`} />
                ))}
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
