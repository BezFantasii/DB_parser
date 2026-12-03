import type { ComparisonController } from '../../application/comparison-controller.ts';
import { searchContext } from '../../domain/comparison.ts';
import { MARKETPLACES, MARKETPLACE_INFO, sitePatterns } from '../../domain/marketplaces.ts';
import { BUILD_ID } from '../browser/build-id.ts';

export async function collectBrowserDiagnostics(controller: ComparisonController, tabId: number) {
  const tabs = await chrome.tabs.query({ url: MARKETPLACES.flatMap(sitePatterns) });
  const pages: Record<string, unknown>[] = [];
  for (const tab of tabs.slice(0, 10)) {
    if (!tab.id) continue;
    const context = searchContext(tab.url || '');
    const url = tab.url ? new URL(tab.url) : null;
    if (url) {
      url.username = '';
      url.password = '';
      url.search = '';
      url.hash = '';
      if (context) url.searchParams.set(MARKETPLACE_INFO[context.site].queryKey, context.query);
      else url.pathname = '/';
    }
    let state: Record<string, unknown>;
    try {
      const reply = await chrome.tabs.sendMessage(tab.id, {
        target: 'comparison-browser-diagnostics',
      });
      state = reply?.contentScriptAvailable
        ? reply
        : {
            contentScriptAvailable: false,
            hint: 'Перезагрузите вкладку после обновления расширения',
          };
    } catch {
      state = {
        contentScriptAvailable: false,
        hint: 'Скрипт страницы недоступен; перезагрузите вкладку',
      };
    }
    pages.push({ url: url?.href, status: tab.status, discarded: tab.discarded, ...state });
  }
  const state = await controller.state(tabId);
  const job = state.job;
  return {
    formatVersion: 2,
    createdAt: new Date().toISOString(),
    extensionVersion: chrome.runtime.getManifest().version,
    buildId: BUILD_ID,
    userAgent: navigator.userAgent,
    enabled: state.enabled,
    selectedMode: state.backend.mode,
    targetPreference: state.targetPreference,
    jobs: state.jobs.map((job) =>
      job.mode === 'backend'
        ? { target: job.target, mode: job.mode, status: job.status }
        : {
            query: job.query,
            source: job.source,
            target: job.target,
            mode: job.mode,
            status: job.status,
            error: job.error,
            items: job.items,
          },
    ),
    job: !job
      ? null
      : job.mode === 'backend'
        ? { mode: job.mode, status: job.status }
        : {
            query: job.query,
            source: job.source,
            target: job.target,
            mode: job.mode,
            status: job.status,
            error: job.error,
            items: job.items,
          },
    pages,
  };
}
