import { searchContext, type Offer } from '../../domain/comparison.ts';
import { marketplaceFor, searchURL } from '../../domain/marketplaces.ts';
import { listingOffers } from '../parsers/dom-listing.ts';
import { checkBlocked } from '../../parser.ts';
import { renderedSearch } from '../browser/rendered-search.ts';
import { sessionRequest } from '../browser/session-request.ts';

export function parseYandexHTML(html: string, address: string): Offer[] {
  if (marketplaceFor(address) !== 'yandex') throw new Error('Ответ другой площадки');
  const root = new DOMParser().parseFromString(html, 'text/html');
  checkBlocked(root);
  if (/showcaptcha|smartcaptcha/i.test(new URL(address).pathname))
    throw new Error('Яндекс Маркет запросил проверку безопасности');
  return listingOffers(root, address, 'yandex');
}

export async function searchFromYandexPage(query: string, signal: AbortSignal): Promise<Offer[]> {
  if (marketplaceFor(location.href) !== 'yandex')
    throw new Error('Нужна открытая вкладка Яндекс Маркета');
  if (!query.trim() || query.length > 300) throw new Error('Неверный поисковый запрос');
  if (/showcaptcha|smartcaptcha/i.test(location.pathname))
    throw new Error('Яндекс Маркет запросил проверку безопасности в открытой вкладке');
  const context = searchContext(location.href);
  if (context?.query === query) {
    checkBlocked(document);
    const rendered = listingOffers(document, location.href, 'yandex');
    if (rendered.length) return rendered;
  }
  const address = searchURL(query, 'yandex');
  let htmlError = '';
  try {
    const items = parseYandexHTML(await sessionRequest(address, signal), address);
    if (items.length) return items;
  } catch (error) {
    signal.throwIfAborted();
    htmlError = String(error instanceof Error ? error.message : error);
  }
  // A loaded tab can contain a JS-rendered catalog while an ordinary fetch
  // returns a shell or a challenge. Use browser rendering for a new query.
  try {
    return await renderedSearch(address, 'yandex', query, signal);
  } catch (error) {
    signal.throwIfAborted();
    throw new Error(
      [htmlError, String(error instanceof Error ? error.message : error)]
        .filter(Boolean)
        .join('; '),
    );
  }
}
