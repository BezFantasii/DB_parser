import { BUILD_ID } from '../browser/build-id.ts';
import { MARKETPLACES, sitePatterns } from '../../domain/marketplaces.ts';

const pending = new Map<number, Promise<void>>();

/** Restore the isolated content script in tabs that predate extension reload. */
export function ensurePageScript(tabId: number): Promise<void> {
  const existing = pending.get(tabId);
  if (existing) return existing;
  const task = (async () => {
    const reply = await chrome.tabs
      .sendMessage(tabId, { target: 'comparison-page-ping' }, { frameId: 0 })
      .catch(() => null);
    if (reply?.buildId !== BUILD_ID) {
      await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        files: ['widget.js'],
      });
    }
  })().finally(() => pending.delete(tabId));
  pending.set(tabId, task);
  return task;
}

export async function restoreOpenPages(): Promise<{ restored: number; unavailable: number }> {
  const tabs = await chrome.tabs.query({ url: MARKETPLACES.flatMap(sitePatterns) });
  const results = await Promise.allSettled(
    tabs.filter((tab) => tab.id && !tab.discarded).map((tab) => ensurePageScript(tab.id!)),
  );
  return {
    restored: results.filter((result) => result.status === 'fulfilled').length,
    unavailable: results.filter((result) => result.status === 'rejected').length,
  };
}
