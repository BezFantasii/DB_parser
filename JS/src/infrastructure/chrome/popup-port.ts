import type { PopupPort } from '../../application/popup-port.ts';
import type { SourceSettings } from '../../domain/settings.ts';
import { backendRequest } from '../backend/backend-search.ts';

export class ChromePopupPort implements PopupPort {
  async request(type: string, args: Record<string, unknown> = {}) {
    const reply = await chrome.runtime.sendMessage({ target: 'comparison', type, ...args });
    if (!reply?.ok) throw new Error(reply?.error || 'Расширение не отвечает');
    return reply.value;
  }
  async activeTabId() {
    return (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
  }
  async allowServer(settings: SourceSettings) {
    if (
      settings.mode === 'backend' &&
      settings.url.startsWith('https:') &&
      !(await chrome.permissions.request({ origins: [settings.url + '/*'] }))
    )
      throw new Error('Не предоставлен доступ к серверу');
  }
  async checkServer(settings: SourceSettings) {
    await this.allowServer({ ...settings, mode: 'backend' });
    await backendRequest(settings, '/api/v1/marketplaces', AbortSignal.timeout(10000));
    const health = await backendRequest(settings, '/health/ready', AbortSignal.timeout(10000));
    return health.workers_online === 0
      ? 'API и БД доступны, но worker не запущен'
      : `API и БД доступны. Исполнителей: ${health.workers_online ?? 'см. статус сервера'}`;
  }
  subscribe(listener: Parameters<PopupPort['subscribe']>[0]) {
    chrome.runtime.onMessage.addListener((message) => {
      if (message.target === 'comparison-view') listener(message.job);
    });
  }
  download(report: unknown) {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'marketplace-browser-diagnostics.json';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}
