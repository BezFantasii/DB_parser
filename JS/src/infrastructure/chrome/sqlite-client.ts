let creating: Promise<void> | null = null;

async function ensureDatabase(): Promise<void> {
  const url = chrome.runtime.getURL('offscreen.html');
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [url],
  });
  if (contexts.length) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: 'offscreen.html',
      reasons: [chrome.offscreen.Reason.WORKERS, chrome.offscreen.Reason.BLOBS],
      justification: 'SQLite WASM runs in a worker and creates database backups.',
    })
    .finally(() => {
      creating = null;
    });
  await creating;
}

/** Shared by the collector and widget; both use the same offscreen database. */
export async function db(method: string, args: unknown = {}): Promise<any> {
  await ensureDatabase();
  const response = await chrome.runtime.sendMessage({ target: 'database', method, args });
  if (!response?.ok) throw new Error(response?.error || 'База не ответила');
  return response.value;
}
