import type { Comparison, Offer } from '../../domain/comparison.ts';
import { validOffer } from '../../domain/comparison.ts';
import { ensurePageScript } from './page-scripts.ts';

/** Ordinary top-level navigation: the marketplace runs its own search code. */
export class DirectTabSearch {
  private tabs = new Set<number>();
  private ready = chrome.storage.session.get('comparisonWorkerTabs').then((value) => {
    this.tabs = new Set(
      Array.isArray(value.comparisonWorkerTabs)
        ? value.comparisonWorkerTabs.filter((id: unknown): id is number => typeof id === 'number')
        : [],
    );
  });
  async owns(tabId: number) {
    await this.ready;
    return this.tabs.has(tabId);
  }
  private save() {
    return chrome.storage.session.set({ comparisonWorkerTabs: [...this.tabs] });
  }
  async search(job: Comparison, signal: AbortSignal): Promise<Offer[]> {
    await this.ready;
    signal.throwIfAborted();
    // Register the blank tab before navigation so its content script cannot
    // start a reverse comparison while the shop is loading.
    const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
    const id = tab.id!;
    this.tabs.add(id);
    await this.save();
    let signature = '',
      stable = 0;
    let activated = false;
    let reloaded = false;
    const started = Date.now();
    try {
      signal.throwIfAborted();
      await chrome.tabs.update(id, { url: job.searchUrl });
      const deadline = Date.now() + (job.target === 'yandex' ? 20000 : 110000);
      while (Date.now() < deadline) {
        signal.throwIfAborted();
        if (!reloaded && job.target !== 'yandex' && Date.now() - started > 25000) {
          await chrome.tabs.reload(id);
          reloaded = true;
        }
        // Some storefronts withhold normal rendering in a background tab.
        // The user explicitly permits direct tab loading for this mode.
        if (!activated && job.target !== 'yandex' && Date.now() - started > 8000) {
          await chrome.tabs.update(id, { active: true });
          activated = true;
        }
        try {
          const result = await this.bounded(async () => {
            await ensurePageScript(id);
            return chrome.tabs.sendMessage(
              id,
              { target: 'comparison-read-current', site: job.target, query: job.query },
              { frameId: 0 },
            );
          }, signal);
          if (result?.blocked && Date.now() - started > 50000)
            throw new Error('ACCESS_DENIED: площадка запросила ручную проверку');
          if (
            Array.isArray(result?.items) &&
            result.items.length &&
            result.items.length <= 5 &&
            result.items.every((item: unknown) => validOffer(item, job.target))
          ) {
            const next = JSON.stringify(result.items);
            stable = signature === next ? stable + 1 : 0;
            signature = next;
            if (stable >= 1) return result.items;
          }
        } catch (error) {
          if (String(error).includes('ACCESS_DENIED:')) throw error;
          if (!(await chrome.tabs.get(id).catch(() => null)))
            throw new Error('Вкладка получения данных закрыта');
        }
        await new Promise<void>((resolve) => {
          const done = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', done);
            resolve();
          };
          const timer = setTimeout(done, 1000);
          signal.addEventListener('abort', done, { once: true });
          if (signal.aborted) done();
        });
      }
      throw new Error('Нет доступа: площадка не показала карточки. Проверьте её обычную выдачу.');
    } finally {
      if (activated && (await chrome.tabs.get(id).catch(() => null))?.active) {
        await chrome.tabs.update(job.originTab, { active: true }).catch(() => undefined);
      }
      await chrome.tabs.remove(id).catch(() => undefined);
      this.tabs.delete(id);
      await this.save();
    }
  }
  private bounded<T>(action: () => Promise<T>, signal: AbortSignal): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    let removeAbort = () => {};
    const stopped = new Promise<T>((_resolve, reject) => {
      const abort = () => reject(new Error('Запрос отменён'));
      timer = setTimeout(() => reject(new Error('Страница не ответила')), 4000);
      signal.addEventListener('abort', abort, { once: true });
      removeAbort = () => signal.removeEventListener('abort', abort);
      if (signal.aborted) abort();
    });
    return Promise.race([
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return action();
      }),
      stopped,
    ]).finally(() => {
      clearTimeout(timer);
      removeAbort();
    });
  }
}
