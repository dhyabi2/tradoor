// tradoor moved from tradoor.rsalianto.com to tradoorterminal.com: the old
// address, and www, send a visitor on to the same page here. Nothing of the
// browser's goes along, and nothing is taken from the address: an id read from a
// link would let whoever made the link choose it, and knowing a browser's id is
// what opens its drawings and layout.
//
// A plain script, run before the app. Deferred scripts and modules run in the
// page's order, so its tag stays above theirs.
'use strict';
(() => {
  const HOME = 'tradoorterminal.com';
  if (['tradoor.rsalianto.com', `www.${HOME}`].includes(location.hostname)) location.replace(`https://${HOME}${location.pathname}${location.search}${location.hash}`);
})();
