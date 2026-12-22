/** A timeframe's name in the page's language: `5 minutes`, `Daily`. Apart from timeframes.ts, which the engine reads too. */
import { tl, tlf } from './i18n';
import { tfName } from './timeframes';

export const tfSay = (tf: string): string => {
  const name = tfName(tf);
  return /^([2-9]|\d{2,}) /.test(name) ? tlf(name.replace(/^\d+/, '{0}'), Number.parseInt(tf, 10)) : tl(name);
};
