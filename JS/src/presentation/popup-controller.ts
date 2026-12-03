import { renderComparisons } from './comparison-view.ts';
import { popupState } from './popup-state.ts';

import type { PopupPort } from '../application/popup-port.ts';

/** Popup presentation controller. Browser/network operations live in its port. */
export function startPopup(port: PopupPort): void {
  const results = document.getElementById('results')!;
  const enabled = document.getElementById('enabled') as HTMLInputElement;
  const target = document.getElementById('target-marketplace') as HTMLSelectElement;
  const notice = document.getElementById('settings-status')!;
  let activeTabId: number | undefined;
  let settingsLoaded = false;

  async function refresh() {
    const state = popupState(await port.request('state', { tabId: activeTabId }));
    enabled.checked = state.enabled;
    if (state.missingSettings) {
      notice.textContent =
        'Настройки не пришли от фонового процесса. Обновите расширение на chrome://extensions и перезагрузите страницы магазинов.';
      document.getElementById('settings')!.setAttribute('open', '');
    }
    if (!settingsLoaded) {
      target.value = state.targetPreference;
      settingsLoaded = true;
    }
    renderComparisons(
      results,
      state.jobs,
      state.enabled,
      (marketplace) =>
        void displayResult(async () => {
          await port.request('retry', { tabId: activeTabId, marketplace });
          await refresh();
        }),
    );
  }
  async function displayResult(action: () => Promise<void>) {
    try {
      await action();
    } catch (error) {
      results.textContent = String(error);
    }
  }
  async function displaySettings(action: () => Promise<void>) {
    try {
      await action();
    } catch (error) {
      notice.textContent = String(error instanceof Error ? error.message : error);
    }
  }
  async function saveSettings() {
    await port.request('configure', { targetPreference: target.value });
    notice.textContent = 'Настройки сохранены';
    await refresh();
  }
  async function downloadDiagnostics() {
    const report = await port.request('browser.diagnostics', { tabId: activeTabId });
    port.download(report);
  }

  document.getElementById('settings-save')!.onclick = () => void displaySettings(saveSettings);
  document.getElementById('browser-reconnect')!.onclick = () =>
    void displaySettings(async () => {
      await port.request('browser.reconnect');
      notice.textContent = 'Скрипты открытых вкладок восстановлены. Поиск запущен заново.';
      await refresh();
    });
  document.getElementById('browser-diagnostics')!.onclick = () =>
    void displaySettings(downloadDiagnostics);
  enabled.onchange = () =>
    void displayResult(async () => {
      await port.request('enable', { enabled: enabled.checked });
      await refresh();
    });
  port.subscribe((job) => {
    if (job.originTab === activeTabId) void displayResult(refresh);
  });
  void displayResult(async () => {
    activeTabId = await port.activeTabId();
    await refresh();
    document.body.dataset.ready = 'true';
  });
}
