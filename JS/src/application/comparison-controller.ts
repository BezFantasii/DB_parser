import { searchContext, type Comparison } from '../domain/comparison.ts';
import {
  resolveTargets,
  MARKETPLACES,
  searchURL,
  type TargetPreference,
  type Marketplace,
} from '../domain/marketplaces.ts';
import { defaultSourceSettings, type SourceSettings } from '../domain/settings.ts';
import type { ComparisonPorts, Preferences } from './ports.ts';

/** Application controller: no chrome.*, DOM, HTTP, or parser implementation. */
export class ComparisonController {
  private jobs: Record<string, Comparison> = {};
  private preferences: Preferences = {
    enabled: true,
    source: { ...defaultSourceSettings },
    target: 'all',
  };
  private requests = new Map<string, AbortController>();
  private queue: Promise<unknown>;
  private readonly ports: ComparisonPorts;

  constructor(ports: ComparisonPorts) {
    this.ports = ports;
    this.queue = ports.repository.load().then((snapshot) => {
      this.jobs = Object.fromEntries(Object.values(snapshot.jobs).map((job) => [job.id, job]));
      this.preferences = { ...snapshot.preferences, source: { ...defaultSourceSettings } };
    });
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  state(tabId: number) {
    return this.serial(async () => ({
      enabled: this.preferences.enabled,
      job: this.jobsForTab(tabId)[0] || null,
      jobs: this.jobsForTab(tabId),
      backend: { ...this.preferences.source },
      targetPreference: this.preferences.target,
    }));
  }

  private jobsForTab(tabId: number) {
    return Object.values(this.jobs)
      .filter((job) => job.originTab === tabId)
      .sort((a, b) => MARKETPLACES.indexOf(a.target) - MARKETPLACES.indexOf(b.target));
  }

  sync(tabId: number, address: string, retry = false, retryTarget?: Marketplace) {
    return this.serial(async () => {
      const context = searchContext(address);
      const previous = this.jobsForTab(tabId);
      if (!this.preferences.enabled || !context) {
        for (const job of previous) await this.remove(job);
        return { enabled: this.preferences.enabled, job: null, jobs: [] };
      }
      const targets = resolveTargets(context.site, this.preferences.target);
      const compatible =
        previous.length === targets.length &&
        previous.every(
          (job) =>
            job.query === context.query &&
            job.source === context.site &&
            targets.includes(job.target),
        );
      if (!compatible) for (const job of previous) await this.remove(job);
      const active = Object.values(this.jobs).filter((job) => job.status === 'loading');
      if (!this.jobsForTab(tabId).length && new Set(active.map((job) => job.originTab)).size >= 3) {
        const oldest = active.sort((a, b) => a.updatedAt - b.updatedAt)[0].originTab;
        for (const job of this.jobsForTab(oldest).filter((job) => job.status === 'loading')) {
          await this.finish(job, 'Поиск остановлен: появились новые запросы в других вкладках.');
        }
      }
      const created: Comparison[] = [];
      for (const target of targets) {
        const existing = this.jobsForTab(tabId).find((job) => job.target === target);
        const restart = retry && (!retryTarget || retryTarget === target);
        // Restoring persisted state does not restore an interrupted HTTP request.
        if (
          existing &&
          !restart &&
          (existing.status !== 'loading' || this.requests.has(existing.id))
        )
          continue;
        if (existing) await this.remove(existing);
        const job: Comparison = {
          id: crypto.randomUUID(),
          originTab: tabId,
          query: context.query,
          source: context.site,
          target,
          searchUrl: searchURL(context.query, target),
          status: 'loading',
          items: [],
          updatedAt: Date.now(),
          mode: this.preferences.source.mode,
        };
        this.jobs[job.id] = job;
        if (target === context.site) {
          job.status = 'error';
          job.error = 'Выбрана текущая площадка. В popup выберите другую площадку для сравнения.';
        }
        if (target === 'yandex' && job.mode === 'backend') {
          job.status = 'error';
          job.error =
            'Яндекс Маркет доступен в режиме «В браузере». Выдача другой площадки загружается независимо.';
        }
        created.push(job);
      }
      await this.save();
      for (const job of created) {
        if (job.status === 'loading') {
          await this.ports.createDeadline(
            job.id,
            Date.now() + (job.mode === 'backend' ? 210000 : 150000),
          );
          this.run(job);
        }
        await this.ports.notify(job, this.jobsForTab(tabId));
      }
      const jobs = this.jobsForTab(tabId);
      return { enabled: true, job: jobs[0] || null, jobs };
    });
  }

  configure(source: SourceSettings, target: TargetPreference) {
    return this.serial(async () => {
      for (const job of Object.values(this.jobs)) await this.stop(job);
      this.jobs = {};
      this.preferences = { ...this.preferences, source: { ...defaultSourceSettings }, target };
      await this.save();
      await this.ports.repository.savePreferences(this.preferences);
      await this.ports.refreshPages();
    });
  }

  setEnabled(enabled: boolean) {
    return this.serial(async () => {
      this.preferences.enabled = enabled;
      if (!enabled) {
        for (const job of Object.values(this.jobs)) await this.stop(job);
        this.jobs = {};
        await this.save();
      }
      await this.ports.repository.savePreferences(this.preferences);
      await this.ports.refreshPages();
      return { enabled };
    });
  }

  removeTab(tabId: number) {
    return this.serial(async () => {
      for (const job of this.jobsForTab(tabId)) await this.remove(job);
    });
  }

  recoverableTabs(target: Marketplace) {
    return this.serial(async () =>
      Object.values(this.jobs)
        .filter(
          (job) =>
            job.mode === 'browser' &&
            job.target === target &&
            job.status === 'error' &&
            /Нет открытой вкладки|Receiving end does not exist|message channel closed/i.test(
              job.error || '',
            ),
        )
        .map((job) => job.originTab)
        .filter((tab, index, tabs) => tabs.indexOf(tab) === index),
    );
  }

  addressChanged(tabId: number, address: string) {
    return this.serial(async () => {
      const context = searchContext(address);
      for (const job of this.jobsForTab(tabId)) {
        if (!context || context.query !== job.query || context.site !== job.source)
          await this.remove(job);
      }
    });
  }

  deadline(id: string) {
    return this.serial(async () => {
      const job = Object.values(this.jobs).find((item) => item.id === id);
      if (job?.status === 'loading')
        await this.finish(job, 'Время ожидания площадки истекло. Повторите поиск.');
    });
  }

  private run(job: Comparison): void {
    const request = new AbortController();
    this.requests.set(job.id, request);
    const timeoutSeconds = job.mode === 'backend' ? 180 : 120;
    const timer = setTimeout(() => request.abort(), timeoutSeconds * 1000);
    const progress = (id: string, phase: string) =>
      this.serial(async () => {
        if (!this.current(job)) return;
        const changed = job.backendJobId !== id || job.phase !== phase;
        job.backendJobId = id;
        job.phase = phase;
        if (changed) {
          await this.save();
          await this.ports.notify(job, this.jobsForTab(job.originTab));
        }
      });
    void this.ports
      .search(job, { ...this.preferences.source }, request.signal, progress)
      .then(
        (items) =>
          this.serial(async () => {
            if (!this.current(job)) return;
            job.items = items;
            job.updatedAt = Date.now();
            try {
              await this.ports.saveResults({ ...job, status: 'done' });
              delete job.storageError;
            } catch (error) {
              job.storageError = `Не удалось сохранить результаты в SQLite: ${error instanceof Error ? error.message : String(error)}`;
            }
            await this.finish(job);
          }),
        (error) =>
          this.serial(async () => {
            if (!this.current(job)) return;
            const message = request.signal.aborted
              ? `Запрос не завершился за ${timeoutSeconds} секунд. Повторите поиск.`
              : String(error instanceof Error ? error.message : error);
            await this.finish(job, message);
          }),
      )
      .catch((error) => this.ports.reportError(error))
      .finally(() => clearTimeout(timer));
  }

  private current(job: Comparison): boolean {
    return this.jobs[job.id] === job && job.status === 'loading';
  }
  private save() {
    return this.ports.repository.saveJobs(this.jobs);
  }
  private async stop(job: Comparison) {
    this.requests.get(job.id)?.abort();
    this.requests.delete(job.id);
    await this.ports.clearDeadline(job.id);
  }
  private async remove(job: Comparison) {
    await this.stop(job);
    delete this.jobs[job.id];
    await this.save();
  }
  private async finish(job: Comparison, error?: string) {
    job.status = error ? 'error' : 'done';
    job.error = error;
    job.updatedAt = Date.now();
    await this.stop(job);
    await this.save();
    await this.ports.notify(job, this.jobsForTab(job.originTab));
  }
}
