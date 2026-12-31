import { DestroyRef, inject } from '@angular/core';

/** No refresh by the clock this soon after a tap, a key or scrolling, so nothing moves under a finger. */
const QUIET = 4_000;

/**
 * Calls `refresh` every `seconds` while the page is on the screen, and at once when the person
 * comes back to it, for example from WhatsApp, or when the internet is back.
 */
export function autoRefresh(refresh: () => void, seconds: number) {
  let touched = 0;
  let last = Date.now();
  const run = () => { last = Date.now(); refresh(); };
  const use = () => { touched = Date.now(); };
  const back = () => { if (document.visibilityState === 'visible' && Date.now() - last > 2_000) run(); };
  const timer = setInterval(() => {
    const now = Date.now();
    if (document.visibilityState === 'visible' && now - last >= seconds * 1000 && now - touched > QUIET) run();
  }, 1_000);

  const uses = ['pointerdown', 'keydown', 'scroll'];
  for (const e of uses) window.addEventListener(e, use, { passive: true, capture: true });
  document.addEventListener('visibilitychange', back);
  window.addEventListener('pageshow', back);
  window.addEventListener('online', back);
  inject(DestroyRef).onDestroy(() => {
    clearInterval(timer);
    for (const e of uses) window.removeEventListener(e, use, { capture: true });
    document.removeEventListener('visibilitychange', back);
    window.removeEventListener('pageshow', back);
    window.removeEventListener('online', back);
  });
}
