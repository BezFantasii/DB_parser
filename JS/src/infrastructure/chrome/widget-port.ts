import type { WidgetPort } from '../../application/widget-port.ts';
import type { Marketplace } from '../../domain/marketplaces.ts';

export class ChromeWidgetPort implements WidgetPort {
  private listener?: (message: any) => void;
  async request(type: string, marketplace?: Marketplace) {
    const result = await chrome.runtime.sendMessage({ target: 'comparison', type, marketplace });
    if (!result?.ok) throw new Error(result?.error || 'Расширение не отвечает');
    return result.value;
  }
  connected() {
    try {
      return !!chrome.runtime.id;
    } catch {
      return false;
    }
  }
  subscribe(onJob: Parameters<WidgetPort['subscribe']>[0], onRefresh: () => void) {
    this.listener = (message) => {
      if (message.target === 'comparison-view') onJob(message.job, message.jobs);
      if (message.target === 'comparison-refresh') onRefresh();
    };
    chrome.runtime.onMessage.addListener(this.listener);
  }
  dispose() {
    try {
      if (this.listener) chrome.runtime.onMessage.removeListener(this.listener);
    } catch {
      /* Extension reload has already invalidated these listeners. */
    }
  }
}
