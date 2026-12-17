import { searchContext, validOffer, type Comparison, type Offer } from '../../domain/comparison.ts';
import { MARKETPLACE_INFO, sitePatterns } from '../../domain/marketplaces.ts';
import { ensurePageScript } from './page-scripts.ts';

export class ChromeSessionSearch {
  async search(job: Comparison, signal: AbortSignal): Promise<Offer[]> {
    const tabs = (await chrome.tabs.query({ url: sitePatterns(job.target) })).filter(
      (tab) => tab.id !== job.originTab && !tab.discarded,
    );
    tabs.sort(
      (a, b) =>
        Number(searchContext(b.url || '')?.query === job.query) -
          Number(searchContext(a.url || '')?.query === job.query) ||
        (b.lastAccessed || 0) - (a.lastAccessed || 0),
    );
    if (!tabs.length) throw new Error(`Нет открытой вкладки ${MARKETPLACE_INFO[job.target].name}`);
    const errors: string[] = [];
    for (const tab of tabs.slice(0, 3)) {
      signal.throwIfAborted();
      try {
        return await this.searchTab(job, signal, tab.id!);
      } catch (error) {
        signal.throwIfAborted();
        errors.push(String(error instanceof Error ? error.message : error));
      }
    }
    throw new Error(errors.join('; '));
  }
  private async searchTab(job: Comparison, signal: AbortSignal, tabId: number): Promise<Offer[]> {
    await ensurePageScript(tabId);
    const target = `comparison-${job.target}-session`;
    const id = crypto.randomUUID();
    let abort = () => {};
    const cancelled = new Promise<never>((_, reject) => {
      abort = () => {
        void chrome.tabs.sendMessage(tabId, { target, id, cancel: true }).catch(() => undefined);
        reject(new Error('Запрос отменён'));
      };
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    });
    try {
      signal.throwIfAborted();
      const result = await Promise.race([
        chrome.tabs.sendMessage(tabId, { target, id, query: job.query }),
        cancelled,
      ]);
      if (result?.error) throw new Error(result.error);
      if (
        !Array.isArray(result?.items) ||
        !result.items.length ||
        result.items.length > 5 ||
        !result.items.every((item: unknown) => validOffer(item, job.target))
      ) {
        throw new Error('Вкладка площадки не вернула корректные карточки');
      }
      return result.items;
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }
}
