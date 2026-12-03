import { marketplaceFor, type Marketplace } from '../../domain/marketplaces.ts';
import { searchContext, type Offer } from '../../domain/comparison.ts';
import { listingOffers } from '../parsers/dom-listing.ts';
import { checkBlocked } from '../../parser.ts';

/** Execute the shop's normal rendering in a same-origin, non-interactive frame.
 * No user tab is created, activated or navigated. Top navigation/popups are sandboxed.
 */
export async function renderedSearch(
  address: string,
  site: Marketplace,
  query: string,
  signal: AbortSignal,
): Promise<Offer[]> {
  if (new URL(address).origin !== location.origin || marketplaceFor(address) !== site)
    throw new Error('Служебная загрузка разрешена только внутри текущей площадки');
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.inert = true;
  frame.style.cssText =
    'position:fixed!important;left:-20000px!important;top:0!important;width:1440px!important;height:1000px!important;opacity:0!important;pointer-events:none!important;border:0!important';
  const started = Date.now();
  const deadline = started + 22000;
  let lastSignature = '',
    stable = 0,
    lastError = '';
  const wait = () =>
    new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(new Error('Загрузка отменена'));
      };
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', abort);
        resolve();
      }, 500);
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    });
  try {
    signal.throwIfAborted();
    frame.src = address;
    document.documentElement.append(frame);
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      try {
        const doc = frame.contentDocument;
        const current = frame.contentWindow?.location.href || '';
        if (doc?.body && current !== 'about:blank') {
          if (
            /^\s*(?:403(?: forbidden)?|forbidden|access denied)\s*$/i.test(
              doc.body.textContent || '',
            )
          )
            throw new Error('BLOCKED: HTTP 403 в служебной загрузке');
          checkBlocked(doc);
          const context = searchContext(current);
          if (context?.site === site && context.query === query) {
            const items = listingOffers(doc, current, site);
            const signature = JSON.stringify(items);
            stable = signature === lastSignature ? stable + 1 : 0;
            lastSignature = signature;
            if (items.length && stable >= 1) return items;
          }
        }
      } catch (error) {
        lastError = String(error instanceof Error ? error.message : error);
        if (lastError.startsWith('BLOCKED:') && Date.now() - started > 7000)
          throw new Error(lastError);
      }
      await wait();
    }
    throw new Error(
      `Площадка не отрисовала карточки в служебном фрейме${lastError ? ': ' + lastError : ''}. Проверьте доступ к поиску в обычной вкладке.`,
    );
  } finally {
    frame.remove();
  }
}
