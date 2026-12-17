import { searchContext } from '../../domain/comparison.ts';
import { marketplaceFor, productUrl, type Marketplace } from '../../domain/marketplaces.ts';
import { listingOffers } from '../parsers/dom-listing.ts';
import { checkBlocked } from '../../parser.ts';
import { searchFromOzonPage } from '../marketplaces/ozon.ts';
import { searchFromWBPage, observedWBSearch } from '../marketplaces/wildberries.ts';
import { searchFromYandexPage } from '../marketplaces/yandex.ts';
import type { Offer } from '../../domain/comparison.ts';
import { BUILD_ID } from '../browser/build-id.ts';

type PageSearch = (query: string, signal: AbortSignal) => Promise<Offer[]>;
const pageSearches: Record<Marketplace, PageSearch> = {
  ozon: searchFromOzonPage,
  wb: searchFromWBPage,
  yandex: searchFromYandexPage,
};

export function registerPageRuntime(): () => void {
  const requests = new Map<string, AbortController>();
  const listener: Parameters<typeof chrome.runtime.onMessage.addListener>[0] = (
    message,
    sender,
    respond,
  ) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.target === 'comparison-read-current') {
      try {
        const context = searchContext(location.href);
        if (!context || context.site !== message.site || context.query !== message.query)
          throw new Error('Выдача ещё не готова');
        checkBlocked(document);
        if (
          /^\s*(?:403(?: forbidden)?|forbidden|access denied)\s*$/i.test(
            document.body?.textContent || '',
          )
        )
          throw new Error('BLOCKED: HTTP 403');
        respond({ items: listingOffers(document, location.href, message.site) });
      } catch (error) {
        respond({
          error: String(error instanceof Error ? error.message : error),
          blocked: /BLOCKED:/.test(String(error)),
        });
      }
      return false;
    }
    if (message.target === 'comparison-page-ping') {
      respond({ buildId: BUILD_ID });
      return false;
    }
    if (message.target === 'comparison-browser-diagnostics') {
      try {
        const site = marketplaceFor(location.href);
        const search = searchContext(location.href);
        const links = new Set<string>();
        if (search)
          for (const anchor of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
            try {
              links.add(productUrl(anchor.href, site).url);
            } catch {
              /* Not a product. */
            }
          }
        const endpoints =
          site === 'wb'
            ? [
                ...new Set(
                  performance
                    .getEntriesByType('resource')
                    .map((entry) => observedWBSearch([entry.name], 'diagnostic'))
                    .filter((value): value is string => !!value),
                ),
              ]
                .slice(-5)
                .map((value) => {
                  const url = new URL(value);
                  return {
                    origin: url.origin,
                    path: url.pathname,
                    parameterNames: [...url.searchParams.keys()],
                  };
                })
            : [];
        respond({
          contentScriptAvailable: true,
          contentScriptVersion: chrome.runtime.getManifest().version,
          contentScriptBuildId: BUILD_ID,
          site,
          accessCheckInTitle: /captcha|доступ ограничен|нет соединения|access denied/i.test(
            document.title,
          ),
          search,
          productLinkCount: search ? links.size : null,
          domOffers: search ? listingOffers(document, location.href, site) : [],
          wbSearchEndpoints: endpoints,
        });
      } catch (error) {
        respond({ contentScriptAvailable: true, error: String(error) });
      }
      return false;
    }
    const site = (Object.keys(pageSearches) as Marketplace[]).find(
      (key) => message.target === `comparison-${key}-session`,
    );
    if (site) {
      if (message.cancel) {
        requests.get(message.id)?.abort();
        respond({ ok: true });
        return false;
      }
      const request = new AbortController();
      requests.set(message.id, request);
      const timer = setTimeout(() => request.abort(), 60000);
      void pageSearches[site](message.query, request.signal)
        .then(
          (items) => respond({ items }),
          (error) => respond({ error: String(error instanceof Error ? error.message : error) }),
        )
        .finally(() => {
          clearTimeout(timer);
          requests.delete(message.id);
        });
      return true;
    }
    if (message.target === 'comparison-parse') {
      try {
        if (marketplaceFor(message.url) !== message.site) throw new Error('Ответ другой площадки');
        const root = new DOMParser().parseFromString(message.html, 'text/html');
        checkBlocked(root);
        respond({ items: listingOffers(root, message.url, message.site) });
      } catch (error) {
        respond({
          error: String(error instanceof Error ? error.message : error).replace(
            /^BLOCKED:.*/,
            'Площадка запросила проверку или ограничила доступ. Откройте поиск вручную и повторите.',
          ),
        });
      }
      return false;
    }
  };
  chrome.runtime.onMessage.addListener(listener);
  return () => {
    chrome.runtime.onMessage.removeListener(listener);
    for (const request of requests.values()) request.abort();
    requests.clear();
  };
}
