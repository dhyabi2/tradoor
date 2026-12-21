/**
 * Which exchanges the order system offers this browser, and whether it has a
 * trading account to follow: read by panels and menus (the DOM, Settings,
 * Help) without loading the order system to find out. The client sets the
 * latter as accounts come and go.
 *
 * The order system is open to everyone, but not all its exchanges: Bitget to
 * every account, the others to the admin's alone for now, as the server says
 * in `/api/account` (`trader`); a dev build signed out has them all. The last
 * answer is kept so the page shows it at once, then asked again. Hiding them
 * here is not what keeps anyone out: the server's routes for an exchange
 * refuse an account it is not open to.
 */
import { createSignal } from 'solid-js';
import { api } from '../lib/api';
import { session } from '../lib/owner';
import { readJson, writePref } from '../lib/prefs';

const ALL_KEY = 'tradingAll';
const [everyExchange, setEveryExchange] = createSignal(session() ? readJson(ALL_KEY) === true : import.meta.env.DEV);
if (session()) {
  api.account().then(
    (s) => {
      setEveryExchange(s.trader === true);
      writePref(ALL_KEY, JSON.stringify(s.trader === true));
    },
    () => {},
  );
}
/** Every exchange offered to this account, not Bitget alone. */
export { everyExchange };

// How many accounts the client last counted in this browser.
const [tradeOn, setTradeOn] = createSignal(Number(readJson('tradeAccounts')) > 0);
export { setTradeOn, tradeOn };
