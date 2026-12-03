import { ComparisonController } from '../../application/comparison-controller.ts';
import { MARKETPLACES, sitePatterns, type TargetPreference } from '../../domain/marketplaces.ts';
import type { SourceSettings } from '../../domain/settings.ts';
import { backendOrigin, backendRequest, searchBackend } from '../backend/backend-search.ts';
import { searchHTTP } from '../browser/browser-search.ts';
import { ChromeComparisonRepository } from './comparison-repository.ts';
import { collectBrowserDiagnostics } from './browser-diagnostics.ts';
import { ensurePageScript, restoreOpenPages } from './page-scripts.ts';
import { marketplaceFor } from '../../domain/marketplaces.ts';

let legacyTabCheck: (tabId: number) => Promise<boolean> = async () => false;
export function setLegacyTabCheck(check: (tabId: number) => Promise<boolean>) {
  legacyTabCheck = check;
}

async function refreshPages() {
  const tabs = await chrome.tabs.query({ url: MARKETPLACES.flatMap(sitePatterns) });
  await Promise.all(
    tabs
      .filter((tab) => tab.id)
      .map((tab) =>
        chrome.tabs.sendMessage(tab.id!, { target: 'comparison-refresh' }).catch(() => undefined),
      ),
  );
}

const controller = new ComparisonController({
  repository: new ChromeComparisonRepository(),
  search: (job, settings, signal, progress) =>
    settings.mode === 'backend'
      ? searchBackend(job, settings, signal, progress)
      : searchHTTP(job, signal),
  notify: async (job, jobs) => {
    await chrome.tabs
      .sendMessage(job.originTab, { target: 'comparison-view', job, jobs })
      .catch(() => undefined);
    await chrome.runtime
      .sendMessage({ target: 'comparison-view', job, jobs })
      .catch(() => undefined);
  },
  refreshPages,
  createDeadline: async (id, when) => chrome.alarms.create(`compare:${id}`, { when }),
  clearDeadline: async (id) => {
    await chrome.alarms.clear(`compare:${id}`);
  },
  reportError: (error) => console.warn('Comparison task:', error),
});

async function handle(message: any, sender: chrome.runtime.MessageSender) {
  if (message.marketplace !== undefined && !MARKETPLACES.includes(message.marketplace))
    throw new Error('Неизвестная площадка повтора');
  if (message.type === 'sync' || message.type === 'retry-current') {
    if (!sender.tab?.id || !sender.url || sender.frameId !== 0)
      throw new Error('Нужна основная вкладка площадки');
    if (await legacyTabCheck(sender.tab.id)) return { enabled: true, job: null };
    const tab = await chrome.tabs.get(sender.tab.id);
    return controller.sync(
      sender.tab.id,
      tab.url || '',
      message.type === 'retry-current',
      message.marketplace,
    );
  }
  if (!sender.url?.startsWith(chrome.runtime.getURL('')))
    throw new Error('Команда доступна только интерфейсу расширения');
  switch (message.type) {
    case 'state':
      return controller.state(Number(message.tabId));
    case 'browser.diagnostics':
      return collectBrowserDiagnostics(controller, Number(message.tabId));
    case 'browser.reconnect': {
      const state = await controller.state(Number(message.tabId));
      if (state.backend.mode !== 'browser') throw new Error('Сначала сохраните режим «В браузере»');
      const restored = await restoreOpenPages();
      await controller.configure(state.backend, state.targetPreference);
      if (restored.unavailable)
        throw new Error(
          `Не удалось подключиться к ${restored.unavailable} вкладкам. Разрешите расширению доступ к площадкам и перезагрузите эти страницы.`,
        );
      return { ok: true };
    }
    case 'retry': {
      const tab = await chrome.tabs.get(Number(message.tabId));
      return controller.sync(tab.id!, tab.url || '', true, message.marketplace);
    }
    case 'enable':
      return controller.setEnabled(message.enabled === true);
    case 'configure': {
      if (
        !['browser', 'backend'].includes(message.config?.mode) ||
        typeof message.config?.token !== 'string' ||
        message.config.token.length > 1000
      )
        throw new Error('Неверные настройки');
      const settings: SourceSettings = {
        ...message.config,
        url: backendOrigin(message.config.url),
      };
      if (
        settings.mode === 'backend' &&
        !(await chrome.permissions.contains({ origins: [settings.url + '/*'] }))
      )
        throw new Error('Нет разрешения на доступ к backend');
      const previous = await controller.state(Number(message.tabId));
      const target = message.targetPreference ?? previous.targetPreference;
      if (![...MARKETPLACES, 'auto', 'all'].includes(target))
        throw new Error('Неизвестная целевая площадка');
      if (target === 'yandex' && settings.mode === 'backend')
        throw new Error('Яндекс Маркет доступен в режиме «В браузере»');
      return controller.configure(settings, target as TargetPreference);
    }
    case 'backend.health': {
      const state = await controller.state(Number(message.tabId));
      return backendRequest(state.backend, '/health/ready', AbortSignal.timeout(10000));
    }
    default:
      throw new Error('Неизвестная команда');
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.target !== 'comparison' || sender.id !== chrome.runtime.id) return;
  void handle(message, sender).then(
    (value) => respond({ ok: true, value }),
    (error) =>
      respond({ ok: false, error: String(error instanceof Error ? error.message : error) }),
  );
  return true;
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name.startsWith('compare:'))
    void controller.deadline(alarm.name.slice('compare:'.length)).catch(console.warn);
});
chrome.tabs.onRemoved.addListener((tabId) => {
  void controller.removeTab(tabId).catch(console.warn);
});
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.url) void controller.addressChanged(tabId, change.url).catch(console.warn);
  if (change.status === 'complete' && tab.url) {
    let site;
    try {
      site = marketplaceFor(tab.url);
    } catch {
      return;
    }
    void (async () => {
      await ensurePageScript(tabId);
      for (const originTab of await controller.recoverableTabs(site)) {
        const origin = await chrome.tabs.get(originTab).catch(() => null);
        if (origin?.url) await controller.sync(originTab, origin.url, true, site);
      }
    })().catch(console.warn);
  }
});
chrome.runtime.onInstalled.addListener(() => void restoreOpenPages());
chrome.runtime.onStartup.addListener(() => void restoreOpenPages());
void restoreOpenPages();
