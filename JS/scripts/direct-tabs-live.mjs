import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const native = process.argv.includes('--chrome');
let launched;
if (native) {
  const profile = path.resolve(root, '../backend/data/ozon-chrome-session');
  const context = await chromium.launchPersistentContext(profile, {
    executablePath:
      process.env.CHROME_BINARY || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: false,
    ignoreDefaultArgs: true,
    args: [
      `--user-data-dir=${profile}`,
      '--remote-debugging-pipe',
      '--enable-unsafe-extension-debugging',
      '--disable-blink-features=AutomationControlled',
      '--no-first-run',
      '--no-default-browser-check',
      'about:blank',
    ],
    viewport: null,
  });
  const cdp = await context.browser().newBrowserCDPSession();
  const installed = await cdp.send('Extensions.loadUnpacked', { path: path.join(root, 'dist') });
  const warm = await context.newPage();
  console.log('webdriver', await warm.evaluate(() => navigator.webdriver));
  await warm.goto(`chrome-extension://${installed.id}/popup.html`);
  const worker =
    context.serviceWorkers().find((w) => w.url().includes(installed.id)) ||
    (await context.waitForEvent('serviceworker', {
      predicate: (w) => w.url().includes(installed.id),
      timeout: 20000,
    }));
  launched = { context, worker };
} else {
  launched = await (
    await import('./browser.mjs')
  ).launch(path.join(root, `.test-profile-direct-live-${Date.now()}`), { headless: false });
}
const browser = launched.context;
const context = launched.context;
context.setDefaultTimeout(20000);
context.setDefaultNavigationTimeout(45000);
const worker = launched.worker;
const report = [];
try {
  const extensionId = new URL(worker.url()).hostname;
  const control = await context.newPage();
  await control.goto(`chrome-extension://${extensionId}/popup.html`);
  const configure = await control.evaluate(() =>
    chrome.runtime.sendMessage({
      target: 'comparison',
      type: 'configure',
      targetPreference: 'all',
    }),
  );
  console.log('configure', JSON.stringify(configure), 'worker', worker.url());
  await control.waitForTimeout(1000);
  const cases = [
    {
      source: 'wb',
      target: 'ozon',
      button: 'Ozon',
      url:
        'https://www.wildberries.ru/catalog/0/search.aspx?search=' +
        encodeURIComponent('худи мужское'),
    },
    {
      source: 'ozon',
      target: 'wb',
      button: 'Wildberries',
      url: 'https://www.ozon.ru/search/?text=' + encodeURIComponent('перчатки зимние мужские'),
    },
  ];
  cases.reverse();
  context.on('page', (p) =>
    p.on('domcontentloaded', () => {
      if (p.url().includes('ozon.ru/search'))
        void p.title().then((title) => console.log('Ozon page', title));
    }),
  );
  for (const entry of cases) {
    const page = await context.newPage();
    await page.goto(entry.url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
    const widget = page.locator('#marketplace-comparison-widget');
    await widget.getByRole('tab', { name: entry.button, exact: true }).waitFor({ timeout: 45000 });
    await widget.getByRole('tab', { name: entry.button, exact: true }).click({ timeout: 20000 });
    console.log('Clicked', entry.source, '->', entry.target);
    let error;
    try {
      await widget.locator('.offer').first().waitFor({ timeout: 125000 });
    } catch (e) {
      error = e.message;
    }
    const items = await widget
      .locator('.offer')
      .evaluateAll((elements) =>
        elements.map((el) => ({
          name: el.querySelector('.name')?.textContent,
          price: el.querySelector('.price')?.textContent,
          url: el.href,
        })),
      );
    report.push({ ...entry, actualURL: page.url(), items, error });
    console.log(
      JSON.stringify(
        { direction: entry.source + '->' + entry.target, count: items.length, items },
        null,
        2,
      ),
    );
    await mkdir(path.join(root, 'test-results'), { recursive: true });
    await page.screenshot({
      path: path.join(root, `test-results/direct-${entry.source}-${entry.target}.png`),
    });
    await page.close();
  }
  if (report.some((entry) => !entry.items.length)) process.exitCode = 1;
} finally {
  await mkdir(path.join(root, 'test-results'), { recursive: true });
  await writeFile(
    path.join(root, 'test-results/direct-tabs-live.json'),
    JSON.stringify(report, null, 2),
  );
  await browser?.close();
}
