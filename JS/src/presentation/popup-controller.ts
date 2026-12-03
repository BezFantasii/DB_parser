import { renderComparisons } from './comparison-view.ts';
import { popupState } from './popup-state.ts';
import { serverOrigin, defaultSourceSettings, type SourceSettings } from '../domain/settings.ts';
import type { PopupPort } from '../application/popup-port.ts';

/** Popup presentation controller. Browser/network operations live in its port. */
export function startPopup(port: PopupPort): void {
  const results = document.getElementById('results')!;
  const enabled = document.getElementById('enabled') as HTMLInputElement;
  const mode = document.getElementById('mode') as HTMLSelectElement;
  const target = document.getElementById('target-marketplace') as HTMLSelectElement;
  const address = document.getElementById('backend-url') as HTMLInputElement;
  const token = document.getElementById('backend-token') as HTMLInputElement;
  const notice = document.getElementById('settings-status')!;
  let activeTabId: number | undefined;
  let settingsLoaded = false;

  function readSettings(): SourceSettings {
    let url = address.value;
    if (mode.value === 'browser') {
      try {
        url = serverOrigin(url);
      } catch {
        url = defaultSourceSettings.url;
      }
    }
    return {
      mode: mode.value as SourceSettings['mode'],
      url: serverOrigin(url),
      token: token.value.trim(),
    };
  }
  function updateSettingsVisibility() {
    document.getElementById('backend-fields')!.hidden = mode.value !== 'backend';
    document.getElementById('browser-reconnect')!.hidden = mode.value !== 'browser';
  }
  async function refresh() {
    const state = popupState(await port.request('state', { tabId: activeTabId }));
    enabled.checked = state.enabled;
    if (state.missingSettings) {
      notice.textContent =
        'Настройки не пришли от фонового процесса. Обновите расширение на chrome://extensions и перезагрузите страницы магазинов.';
      document.getElementById('settings')!.setAttribute('open', '');
    }
    if (!settingsLoaded) {
      mode.value = state.backend.mode;
      target.value = state.targetPreference;
      address.value = state.backend.url;
      token.value = state.backend.token;
      updateSettingsVisibility();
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
    const settings = readSettings();
    await port.allowServer(settings);
    await port.request('configure', { config: settings, targetPreference: target.value });
    notice.textContent = 'Настройки сохранены';
    await refresh();
  }
  async function checkServer() {
    notice.textContent = 'Проверяем API, token и базу данных…';
    notice.textContent = await port.checkServer(readSettings());
  }
  async function downloadDiagnostics() {
    const report = await port.request('browser.diagnostics', { tabId: activeTabId });
    port.download(report);
  }

  mode.onchange = updateSettingsVisibility;
  document.getElementById('settings-save')!.onclick = () => void displaySettings(saveSettings);
  document.getElementById('browser-reconnect')!.onclick = () =>
    void displaySettings(async () => {
      await port.request('browser.reconnect');
      notice.textContent = 'Скрипты открытых вкладок восстановлены. Поиск запущен заново.';
      await refresh();
    });
  document.getElementById('backend-check')!.onclick = () => void displaySettings(checkServer);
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
