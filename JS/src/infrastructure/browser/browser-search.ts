import { validOffer, type Comparison, type Offer } from '../../domain/comparison.ts';
import { MARKETPLACES, MARKETPLACE_INFO, type Marketplace } from '../../domain/marketplaces.ts';
import { ChromeSessionSearch } from '../chrome/session-search.ts';
import { ozonComposerURL, ozonJSONOffers } from '../marketplaces/ozon.ts';
import { wbOffers, wbSearchURL, wbSearchURLs } from '../parsers/wb-json.ts';
export { wbOffers, wbSearchURL } from '../parsers/wb-json.ts';

export interface SessionSearch {
  search(job: Comparison, signal: AbortSignal): Promise<Offer[]>;
}
export interface SearchTransport {
  request(url: string, signal: AbortSignal): Promise<Response>;
  parseHTML(job: Comparison, html: string, address: string): Promise<Offer[]>;
}
export interface DirectSearchStrategy {
  search(job: Comparison, signal: AbortSignal, transport: SearchTransport): Promise<Offer[]>;
}

async function searchHTML(
  job: Comparison,
  signal: AbortSignal,
  transport: SearchTransport,
): Promise<Offer[]> {
  const response = await transport.request(job.searchUrl, signal);
  const html = await response.text();
  if (html.length > 8_000_000) throw new Error('Ответ площадки слишком большой');
  return transport.parseHTML(job, html, response.url);
}

class OzonDirectSearch implements DirectSearchStrategy {
  async search(job: Comparison, signal: AbortSignal, transport: SearchTransport) {
    try {
      const response = await transport.request(ozonComposerURL(job.searchUrl), signal);
      const items = ozonJSONOffers(await response.json());
      if (items.length) return items;
    } catch {
      signal.throwIfAborted();
    }
    return searchHTML(job, signal, transport);
  }
}
class WildberriesDirectSearch implements DirectSearchStrategy {
  async search(job: Comparison, signal: AbortSignal, transport: SearchTransport) {
    let reason = '';
    for (const endpoint of wbSearchURLs(job.query)) {
      try {
        const response = await transport.request(endpoint, signal);
        const items = wbOffers(await response.json());
        if (items.length) return items;
      } catch (error) {
        signal.throwIfAborted();
        reason = String(error instanceof Error ? error.message : error);
      }
    }
    try {
      return await searchHTML(job, signal, transport);
    } catch (error) {
      throw new Error(`${reason} ${String(error instanceof Error ? error.message : error)}`.trim());
    }
  }
}
class YandexDirectSearch implements DirectSearchStrategy {
  search(job: Comparison, signal: AbortSignal, transport: SearchTransport) {
    return searchHTML(job, signal, transport);
  }
}

/** Strategy registry: adding a marketplace does not change the application. */
export const directSearchStrategies: Record<Marketplace, DirectSearchStrategy> = {
  ozon: new OzonDirectSearch(),
  wb: new WildberriesDirectSearch(),
  yandex: new YandexDirectSearch(),
};

export class BrowserSearchGateway {
  private readonly session: SessionSearch;
  private readonly transport: SearchTransport;
  private readonly strategies: Record<Marketplace, DirectSearchStrategy>;
  constructor(
    session: SessionSearch,
    transport: SearchTransport,
    strategies: Record<Marketplace, DirectSearchStrategy> = directSearchStrategies,
  ) {
    this.session = session;
    this.transport = transport;
    this.strategies = strategies;
  }

  async search(job: Comparison, signal: AbortSignal): Promise<Offer[]> {
    let sessionError = '';
    try {
      return await this.session.search(job, signal);
    } catch (error) {
      signal.throwIfAborted();
      sessionError = String(error instanceof Error ? error.message : error);
    }
    try {
      const items = await this.strategies[job.target].search(job, signal, this.transport);
      if (!items.length || items.length > 5 || !items.every((item) => validOffer(item, job.target)))
        throw new Error('Нет карточек с достоверным названием и ценой');
      return items;
    } catch (error) {
      signal.throwIfAborted();
      throw new Error(
        `${MARKETPLACE_INFO[job.target].name}: ${String(error instanceof Error ? error.message : error)}. ${sessionError}. Откройте доступную вкладку площадки и повторите. Автоматические переходы отключены.`,
      );
    }
  }
}

const chromeTransport: SearchTransport = {
  async request(url, signal) {
    const response = await fetch(url, { credentials: 'include', redirect: 'follow', signal });
    if (!response.ok) throw new Error(`Площадка ответила HTTP ${response.status}`);
    const allowed = [
      ...MARKETPLACES.flatMap((site) => MARKETPLACE_INFO[site].hosts),
      'search.wb.ru',
      'u-search.wb.ru',
    ];
    if (!allowed.includes(new URL(response.url).hostname))
      throw new Error('Площадка изменила домен ответа');
    return response;
  },
  async parseHTML(job, html, address) {
    const result = await chrome.tabs.sendMessage(job.originTab, {
      target: 'comparison-parse',
      site: job.target,
      url: address,
      html,
    });
    if (result?.error) throw new Error(result.error);
    if (!Array.isArray(result?.items) || !result.items.length)
      throw new Error('Площадка не отдала готовые карточки');
    return result.items;
  },
};
const browserSearch = new BrowserSearchGateway(new ChromeSessionSearch(), chromeTransport);
export function searchHTTP(job: Comparison, signal: AbortSignal): Promise<Offer[]> {
  return browserSearch.search(job, signal);
}
