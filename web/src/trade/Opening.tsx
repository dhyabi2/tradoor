/** What the order system's panels show while the accounts are not known yet: being opened, or tradoor's server not answering. */
import { tl } from '../lib/i18n';
import { trade } from './client';

export const UNANSWERED = "tradoor's server is not answering. Your accounts open here as soon as it does. Orders and positions stay on the exchange; algos and the liquidation guard wait until then.";

export const Opening = () => <p class="empty">{tl(trade.unanswered() ? UNANSWERED : 'Opening the accounts…')}</p>;
