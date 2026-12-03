import type { PopupPort } from '../../application/popup-port.ts';
import type { SourceSettings } from '../../domain/settings.ts';

export class ChromePopupPort implements PopupPort {
  async request(type: string, args: Record<string, unknown> = {}) {
    const reply = await chrome.runtime.sendMessage({ target: 'comparison', type, ...args });
    if (!reply?.ok) throw new Error(reply?.error || 'Расширение не отвечает');
    return reply.value;
  }
  async activeTabId() {
    return (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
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
