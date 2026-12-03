import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { launch } from './browser.mjs';
const root = path.resolve(import.meta.dirname, '..'),
  profile = path.join(root, `.test-profile-yandex-live-${Date.now()}`),
  out = path.join(root, 'test-results');
await mkdir(out, { recursive: true });
let context;
const report = { initialQuery: 'наушники', query: 'наушники Sony WH-1000XM5', result: null };
function safeURL(address) {
  const url = new URL(address);
  const text = url.searchParams.get('text');
  url.search = '';
  url.hash = '';
  if (text) url.searchParams.set('text', text);
  return url.href;
}
try {
  const launched = await launch(profile, { headless: false });
  context = launched.context;
  const control = await context.newPage();
  await control.goto(`chrome-extension://${launched.id}/popup.html`);
  await control.evaluate(() =>
    chrome.runtime.sendMessage({ target: 'comparison', type: 'enable', enabled: false }),
  );
  const page = await context.newPage();
  // Start without the requested search. Matching-page DOM is a different test.
  await page
    .goto('https://market.yandex.ru/search?text=' + encodeURIComponent(report.initialQuery), {
      waitUntil: 'domcontentloaded',
      timeout: 25000,
    })
    .catch((e) => {
      report.navigationError = e.message;
    });
  await page.waitForTimeout(2500);
  const before = page.url();
  report.url = safeURL(before);
  report.result = await control.evaluate(async (query) => {
    const tab = (await chrome.tabs.query({ url: 'https://market.yandex.ru/*' }))[0];
    if (!tab?.id) return { error: 'Страница Яндекс Маркета не открылась' };
    try {
      return await chrome.tabs.sendMessage(tab.id, {
        target: 'comparison-yandex-session',
        id: 'live-check',
        query,
      });
    } catch (e) {
      return { error: String(e) };
    }
  }, report.query);
  report.urlAfter = safeURL(page.url());
  report.passed = report.result?.items?.length > 0 && page.url() === before;
  console.log(JSON.stringify(report, null, 2));
  await page.screenshot({ path: path.join(out, 'yandex-live.png') }).catch(() => {});
  if (!report.passed) process.exitCode = 1;
} finally {
  await writeFile(path.join(out, 'yandex-live.json'), JSON.stringify(report, null, 2));
  await context?.close();
  if (
    path.dirname(profile) !== root ||
    !path.basename(profile).startsWith('.test-profile-yandex-live-')
  )
    throw new Error('Unsafe profile path');
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
