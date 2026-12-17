import assert from 'node:assert/strict';
import path from 'node:path';
import { launch } from './browser.mjs';
import { fixtureNetwork } from './fixture-network.mjs';

const root = path.resolve(import.meta.dirname, '..');
const profile = path.join(root, `.test-profile-widget-sqlite-${Date.now()}`);
const errors = [];
const checks = [];
const pass = (message) => {
  checks.push(message);
  console.log(`PASS ${message}`);
};
const fixtureHTML = (host) => {
  const cards = {
    'www.wildberries.ru':
      '<article class="product-card"><a href="/catalog/456/detail.aspx"><span class="product-card__name">WB winter gloves</span></a><span class="price__lower-price">1200 ₽</span></article>',
    'www.ozon.ru':
      '<div data-index="0"><a href="/product/sony-123/"><span class="tsBody500Medium">Sony headphones</span></a><div data-widget="tilePrice">1500 ₽</div></div>',
  };
  return `<!doctype html><html><head><meta charset="utf-8"><title>Fixture search</title></head><body>${cards[host] || ''}</body></html>`;
};
const network = await fixtureNetwork((request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  const cards = {
    'www.wildberries.ru':
      '<article class="product-card"><a href="/catalog/456/detail.aspx"><span class="product-card__name">WB winter gloves</span></a><span class="price__lower-price">1200 ₽</span></article>',
    'www.ozon.ru':
      '<div data-index="0"><a href="/product/sony-123/"><span class="tsBody500Medium">Sony headphones</span></a><div data-widget="tilePrice">1500 ₽</div></div>',
  };
  response.end(`<!doctype html><html><body>${cards[request.headers.host] || ''}</body></html>`);
});

let context;
try {
  const launched = await launch(profile, { args: network.args, headless: false });
  context = launched.context;
  // CDP routing plus the proxy covers both existing and extension-created tabs.
  await context.route(/^https:\/\/www\.(?:ozon|wildberries)\.ru\//, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: fixtureHTML(new URL(route.request().url()).hostname),
    }),
  );
  context.on('page', (page) => {
    void page.bringToFront().catch(() => {});
  });
  context.on('weberror', (error) => errors.push(error.error().message));
  const advanced = await context.newPage();
  await advanced.goto(`chrome-extension://${launched.id}/popup.html`);
  const rpc = (type, args = {}) =>
    advanced.evaluate(
      async ({ type, args }) => {
        const result = await chrome.runtime.sendMessage({ target: 'background', type, args });
        if (!result?.ok) throw new Error(result?.error || 'No response');
        return result.value;
      },
      { type, args },
    );
  const saveSnapshot = (job) =>
    launched.worker.evaluate(async (job) => {
      const result = await chrome.runtime.sendMessage({
        target: 'database',
        method: 'saveComparison',
        args: job,
      });
      if (!result?.ok) throw new Error(result?.error || 'No database response');
      await chrome.runtime.sendMessage({ target: 'ui', type: 'changed' }).catch(() => {});
      return result;
    }, job);
  const configure = await advanced.evaluate(() =>
    chrome.runtime.sendMessage({
      target: 'comparison',
      type: 'configure',
      targetPreference: 'auto',
    }),
  );
  assert.equal(configure.ok, true);
  async function waitObservations(count) {
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      if ((await rpc('stats')).observations === count) return;
      await advanced.waitForTimeout(200);
    }
    const jobs = await advanced.evaluate(() => chrome.storage.session.get('comparisons'));
    throw new Error(
      `Expected ${count} observations; got ${JSON.stringify(await rpc('stats'))}; jobs: ${JSON.stringify(jobs)}`,
    );
  }
  const source = await context.newPage();
  await source.goto('https://www.wildberries.ru/catalog/0/search.aspx?search=Sony');
  await source
    .locator('#marketplace-comparison-widget')
    .getByRole('tab', { name: 'Ozon', exact: true })
    .click();
  await source.locator('#marketplace-comparison-widget .offer').waitFor();
  // Saving must work before advanced.html is opened or its DB is requested.
  await advanced.goto(`chrome-extension://${launched.id}/advanced.html`);
  await waitObservations(1);
  assert.equal((await rpc('products', { site: 'ozon' })).items[0].price_minor, 150000);
  await advanced.waitForFunction(() => document.querySelectorAll('#products-body tr').length === 1);
  assert.equal(await advanced.locator('#products-body tr').count(), 1);
  pass('WB → Ozon widget saves into SQLite WASM/OPFS before advanced.html is opened');

  await advanced.locator('[data-page="reports"]').click();
  await advanced.locator('#report-code').selectOption('Q04');
  await advanced.locator('#report-form button[type="submit"]').click();
  await advanced.waitForFunction(
    () => document.querySelectorAll('#report-result tbody tr').length === 1,
  );
  assert.equal(await advanced.locator('#report-result tbody tr').count(), 1);
  // Persistence tests use fixed parser snapshots for the other sites so their
  // access checks and background rendering do not affect this storage test.
  await saveSnapshot({
    id: crypto.randomUUID(),
    originTab: 1,
    source: 'ozon',
    target: 'wb',
    query: 'gloves',
    searchUrl: 'https://www.wildberries.ru/catalog/0/search.aspx?search=gloves',
    status: 'done',
    updatedAt: Date.now(),
    items: [
      {
        name: 'WB winter gloves',
        url: 'https://www.wildberries.ru/catalog/456/detail.aspx',
        price: '1200',
        priceNote: 'Fixture price',
      },
    ],
  });
  await waitObservations(2);
  const wb = (await rpc('products', { site: 'wb' })).items[0];
  assert.equal(wb.price_minor, 120000);
  assert.equal((await rpc('report', { code: 'Q06', id: wb.id })).length, 1);
  await advanced.waitForFunction(
    () => document.querySelectorAll('#report-result tbody tr').length === 2,
  );
  assert.equal(await advanced.locator('#report-result tbody tr').count(), 2);
  pass('WB parser snapshot adds history and automatically refreshes the open SQL report');

  // Test Yandex persistence independently of marketplace access. This snapshot
  // has the same format as parser output; controller tests cover its save port.
  const yandex = {
    id: crypto.randomUUID(),
    originTab: 1,
    source: 'ozon',
    target: 'yandex',
    query: 'headphones',
    searchUrl: 'https://market.yandex.ru/search?text=headphones',
    status: 'done',
    updatedAt: Date.now(),
    items: [
      {
        name: 'Sony WH-1000XM5',
        url: 'https://market.yandex.ru/product--sony/789',
        price: '1700',
        priceNote: 'Fixture price',
      },
    ],
  };
  assert.equal((await saveSnapshot(yandex)).ok, true);
  assert.equal((await saveSnapshot(yandex)).ok, true);
  assert.equal((await rpc('products', { site: 'yandex' })).items[0].price_minor, 170000);
  assert.equal((await rpc('report', { code: 'Q04' })).length, 3);
  await advanced.locator('[data-page="products"]').click();
  await advanced.waitForFunction(() => document.querySelectorAll('#products-body tr').length === 3);
  assert.match(await advanced.locator('#products-body').innerText(), /Яндекс Маркет/);
  const jobs = await advanced.evaluate(
    async () => (await chrome.storage.session.get('comparisons')).comparisons,
  );
  for (const job of Object.values(jobs)) {
    assert.equal(job.status, 'done');
    assert.equal(job.storageError, undefined);
    assert.equal((await saveSnapshot(job)).ok, true);
  }
  assert.equal((await rpc('stats')).observations, 3);
  pass('Yandex snapshot uses the same storage; re-delivery does not duplicate history');

  const backup = await rpc('backup');
  await rpc('restore', { url: backup.url });
  assert.equal((await rpc('stats')).observations, 3);
  assert.equal((await rpc('exportJSON')).length, 3);
  assert.equal((await rpc('runs')).length, 3);
  pass('SQLite backup/restore and JSON export preserve all three marketplaces');
  await context.close();
  const reopened = await launch(profile, { args: network.args, headless: false });
  context = reopened.context;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${reopened.id}/advanced.html`);
  await page.waitForFunction(
    () => document.getElementById('stat-observations')?.textContent === '3',
  );
  assert.equal(await page.locator('#stat-observations').innerText(), '3');
  assert.deepEqual(errors, []);
  pass('widget history survives a full browser restart');
  console.log(`${checks.length} widget SQLite browser checks passed.`);
} finally {
  await context?.close();
  await network.close();
}
