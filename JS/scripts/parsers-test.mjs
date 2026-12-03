import assert from 'node:assert/strict';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { launch } from './browser.mjs';
import { fixtureNetwork } from './fixture-network.mjs';

const root = path.resolve(import.meta.dirname, '..');
const profile = path.join(root, `.test-profile-parsers-${Date.now()}`);
const out = path.join(root, 'test-results');
await mkdir(out, { recursive: true });
const fixtures = {
  ozon: '<div data-index="0"><a href="/product/sony-100/"><figure><img alt="На фото девушка с наушниками"><figcaption>Описание изображения: скидка 99 ₽</figcaption></figure></a><span class="tsBody500Medium">Наушники Sony WH-1000XM5<span hidden>Описание картинки</span></span><div data-widget="tilePrice"><span>2 399 ₽</span><del>5 999 ₽</del></div></div>',
  wb: '<article class="product-card"><a href="/catalog/200/detail.aspx"><picture><img alt="Фото товара: мужчина в худи"></picture></a><h3 class="product-card__name">Худи мужское ТВОЕ <svg><title>Изображение синего худи</title></svg></h3><del>9 999 ₽</del><span class="price__lower-price">1 299 ₽</span><figcaption>На фото модель у окна</figcaption></article>',
  yandex:
    '<main aria-hidden="true"><article data-zone-name="snippet-card"><a data-auto="snippet-link" href="/card/smartfon-pixel/300?sku=tracking"><script>window.galleryDescription="Описание картинки из скрипта";</script><figure><img alt="На изображении девушка держит телефон"><figcaption>Описание картинки: телефон на столе, 999 ₽</figcaption></figure><h3 data-auto="snippet-title">Смартфон Google Pixel 9<span aria-hidden="true">Описание иллюстрации</span></h3></a><del>99 999 ₽</del><div data-auto="snippet-price-current"><span>12 345,50 ₽</span></div></article></main>',
};
const expected = {
  ozon: { name: 'Наушники Sony WH-1000XM5', price: '2399' },
  wb: { name: 'Худи мужское ТВОЕ', price: '1299' },
  yandex: { name: 'Смартфон Google Pixel 9', price: '12345.50' },
};
let blocked = false;
let dynamicYandex = false;
let dynamicOzon = false,
  dynamicWB = false;
const requests = [];
const network = await fixtureNetwork((request, response) => {
  const url = new URL(request.url, `https://${request.headers.host}`);
  if (url.pathname === '/favicon.ico') {
    response.writeHead(204);
    response.end();
    return;
  }
  const site =
    url.hostname === 'market.yandex.ru' ? 'yandex' : url.hostname.includes('ozon') ? 'ozon' : 'wb';
  requests.push({ site, path: url.pathname });
  if (blocked && site === 'yandex' && url.pathname === '/search') {
    response.writeHead(403);
    response.end('Forbidden');
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  const dynamic =
    (dynamicYandex && site === 'yandex' && url.pathname === '/search') ||
    (dynamicOzon && site === 'ozon' && url.pathname === '/search/') ||
    (dynamicWB && site === 'wb' && url.pathname === '/catalog/0/search.aspx');
  const catalog = dynamic
    ? `<div id="catalog"></div><script>setTimeout(()=>{document.getElementById('catalog').innerHTML=${JSON.stringify(fixtures[site]).replaceAll('</script>', '<\\/script>')};},600);</script>`
    : fixtures[site];
  response.end(
    `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Тест поиска</title></head><body><h1>Контролируемая выдача ${site}</h1>${catalog}</body></html>`,
  );
});
let context, control;
const checks = [],
  comparisons = [];
const pass = (name) => {
  checks.push(name);
  console.log('PASS', name);
};
const urls = {
  ozon: 'https://www.ozon.ru/',
  wb: 'https://www.wildberries.ru/',
  yandex: 'https://market.yandex.ru/',
};
try {
  const launched = await launch(profile, { args: network.args });
  context = launched.context;
  control = await context.newPage();
  await control.goto(`chrome-extension://${launched.id}/popup.html`);
  async function rpc(type, args = {}) {
    return control.evaluate(
      async ({ type, args }) => {
        const r = await chrome.runtime.sendMessage({ target: 'comparison', type, ...args });
        if (!r?.ok) throw new Error(r?.error);
        return r.value;
      },
      { type, args },
    );
  }
  assert.equal((await rpc('state')).targetPreference, 'all');
  pass('browser installations default to comparing both other marketplaces');
  await rpc('enable', { enabled: false });
  const pages = {};
  for (const site of ['ozon', 'wb', 'yandex']) {
    const page = await context.newPage();
    pages[site] = page;
    await page.goto(urls[site]);
    const parse = async (html) =>
      control.evaluate(
        async ({ url, html, site }) => {
          const tab = (await chrome.tabs.query({ url: url + '*' }))[0];
          return chrome.tabs.sendMessage(tab.id, { target: 'comparison-parse', site, url, html });
        },
        { url: urls[site], html, site },
      );
    const result = await parse(fixtures[site]);
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].name, expected[site].name);
    assert.equal(result.items[0].price, expected[site].price);
    comparisons.push({
      site,
      imageCaptionIncludedInInput: true,
      expected: expected[site],
      actual: result.items[0],
    });
    pass(`${site}: only the product heading and current price survive image/description noise`);
    const imageOnly = fixtures[site].replace(
      /<h3[\s\S]*?<\/h3>|<span class="tsBody500Medium"[\s\S]*?<\/span><\/span>/g,
      '',
    );
    const unnamed = await parse(imageOnly);
    assert.equal(unnamed.items.length, 0);
    pass(`${site}: no title is invented from img.alt or figcaption`);
  }
  const structured = {
    '@type': 'ItemList',
    itemListElement: [
      {
        '@type': 'ListItem',
        item: {
          '@type': 'Product',
          name: 'Ноутбук Lenovo ThinkBook',
          description: 'Описание картинки, девушка за ноутбуком',
          image: 'https://example.test/photo.jpg',
          url: 'https://market.yandex.ru/product--lenovo/444',
          offers: { '@type': 'Offer', price: '59999.90', priceCurrency: 'RUB' },
        },
      },
    ],
  };
  const result = await control.evaluate(
    async (html) => {
      const tab = (await chrome.tabs.query({ url: 'https://market.yandex.ru/*' }))[0];
      return chrome.tabs.sendMessage(tab.id, {
        target: 'comparison-parse',
        site: 'yandex',
        url: 'https://market.yandex.ru/search?text=Lenovo',
        html,
      });
    },
    `<script type="application/ld+json">${JSON.stringify(structured)}</script>`,
  );
  assert.equal(result.items[0].name, 'Ноутбук Lenovo ThinkBook');
  assert.equal(result.items[0].price, '59999.90');
  pass('Yandex JSON-LD reads Product.name and offers.price, never description/image');
  await control.locator('#settings').evaluate((e) => (e.open = true));
  await control.locator('#target-marketplace').selectOption('yandex');
  await control.locator('#settings-save').click();
  await control.locator('#settings-status').filter({ hasText: 'Настройки сохранены' }).waitFor();
  await rpc('enable', { enabled: true });
  const initialPages = context.pages().length;
  await pages.wb.goto('https://www.wildberries.ru/catalog/0/search.aspx?search=Sony');
  await pages.wb.locator('#marketplace-comparison-widget .offer').first().waitFor();
  assert.match(
    await pages.wb.locator('#marketplace-comparison-widget .muted').first().innerText(),
    /Яндекс Маркет/,
  );
  assert.equal(
    await pages.wb.locator('#marketplace-comparison-widget .name').first().innerText(),
    expected.yandex.name,
  );
  await pages.ozon.goto('https://www.ozon.ru/search/?text=Sony');
  await pages.ozon.locator('#marketplace-comparison-widget .offer').first().waitFor();
  assert.equal(context.pages().length, initialPages);
  assert.equal(pages.yandex.url(), urls.yandex);
  pass('popup target Yandex works from WB and Ozon without opening or navigating target tabs');
  dynamicYandex = true;
  await pages.wb.evaluate(() =>
    history.pushState({}, '', '/catalog/0/search.aspx?search=dynamic-new-query'),
  );
  await pages.wb.waitForFunction(
    () =>
      document.querySelector('#marketplace-comparison-widget')?.shadowRoot?.querySelector('.query')
        ?.textContent === 'dynamic-new-query',
  );
  await pages.wb.locator('#marketplace-comparison-widget .offer').first().waitFor();
  assert.equal(
    await pages.wb.locator('#marketplace-comparison-widget .name').first().innerText(),
    expected.yandex.name,
  );
  assert.equal(pages.yandex.url(), urls.yandex);
  assert.equal(context.pages().length, initialPages);
  assert.equal(await pages.yandex.locator('iframe').count(), 0);
  pass(
    'new Yandex query renders JavaScript-only results in a temporary frame and removes it without navigation',
  );
  dynamicYandex = false;
  dynamicOzon = true;
  await rpc('configure', {
    config: { mode: 'browser', url: 'http://127.0.0.1:8000', token: '' },
    targetPreference: 'ozon',
  });
  const ozonBefore = pages.ozon.url();
  await pages.wb.evaluate(() =>
    history.pushState({}, '', '/catalog/0/search.aspx?search=rendered-ozon-query'),
  );
  await pages.wb.waitForFunction(
    () =>
      document.querySelector('#marketplace-comparison-widget')?.shadowRoot?.querySelector('.query')
        ?.textContent === 'rendered-ozon-query',
  );
  await pages.wb.locator('#marketplace-comparison-widget .offer').first().waitFor();
  assert.equal(
    await pages.wb.locator('#marketplace-comparison-widget .name').first().innerText(),
    expected.ozon.name,
  );
  assert.equal(pages.ozon.url(), ozonBefore);
  assert.equal(await pages.ozon.locator('iframe').count(), 0);
  pass('Ozon JavaScript-only search recovers when Composer and static HTML contain no cards');
  dynamicOzon = false;
  dynamicWB = true;
  await rpc('configure', {
    config: { mode: 'browser', url: 'http://127.0.0.1:8000', token: '' },
    targetPreference: 'wb',
  });
  const wbBefore = pages.wb.url();
  await pages.ozon.evaluate(() => history.pushState({}, '', '/search/?text=rendered-wb-query'));
  await pages.ozon.waitForFunction(
    () =>
      document.querySelector('#marketplace-comparison-widget')?.shadowRoot?.querySelector('.query')
        ?.textContent === 'rendered-wb-query',
  );
  await pages.ozon.locator('#marketplace-comparison-widget .offer').first().waitFor();
  assert.equal(
    await pages.ozon.locator('#marketplace-comparison-widget .name').first().innerText(),
    expected.wb.name,
  );
  assert.equal(pages.wb.url(), wbBefore);
  assert.equal(await pages.wb.locator('iframe').count(), 0);
  pass('WB JavaScript-only search recovers when the JSON endpoint is unusable');
  dynamicWB = false;
  await rpc('configure', {
    config: { mode: 'browser', url: 'http://127.0.0.1:8000', token: '' },
    targetPreference: 'ozon',
  });
  await pages.yandex.goto('https://market.yandex.ru/search?text=Sony');
  await pages.yandex.locator('#marketplace-comparison-widget .offer').first().waitFor();
  assert.equal(
    await pages.yandex.locator('#marketplace-comparison-widget .name').first().innerText(),
    expected.ozon.name,
  );
  pass('search on Yandex is a source for the chosen Ozon target');
  await rpc('configure', {
    config: { mode: 'browser', url: 'http://127.0.0.1:8000', token: '' },
    targetPreference: 'yandex',
  });
  await pages.yandex
    .locator('#marketplace-comparison-widget .error')
    .filter({ hasText: 'текущая площадка' })
    .waitFor();
  blocked = true;
  await pages.wb.evaluate(() => history.pushState({}, '', '/catalog/0/search.aspx?search=blocked'));
  await pages.wb
    .locator('#marketplace-comparison-widget .error')
    .filter({ hasText: '403' })
    .waitFor();
  assert.equal(context.pages().length, initialPages);
  assert.equal(pages.yandex.url(), 'https://market.yandex.ru/search?text=Sony');
  blocked = false;
  await pages.wb
    .locator('#marketplace-comparison-widget')
    .getByRole('button', { name: 'Повторить', exact: true })
    .click();
  await pages.wb.locator('#marketplace-comparison-widget .offer').first().waitFor();
  pass('Yandex denial is an error, retry recovers, same-source target never runs a search');
  // Repeated bootstrap must not add another widget or another message listener.
  await control.evaluate(async () => {
    const tabs = await chrome.tabs.query({ url: 'https://www.wildberries.ru/*' });
    for (let i = 0; i < 3; i++)
      await chrome.scripting.executeScript({ target: { tabId: tabs[0].id }, files: ['widget.js'] });
  });
  assert.equal(await pages.wb.locator('#marketplace-comparison-widget').count(), 1);
  pass('reinjecting the same build is idempotent');
  // Simulate unavailable page runtimes without reloading shop documents.
  // runtime.reload disables a command-line-loaded extension in this Chromium;
  // do not present that harness limitation as a successful real Chrome reload.
  await control.evaluate(async () => {
    const tabs = await chrome.tabs.query({
      url: ['https://www.wildberries.ru/*', 'https://market.yandex.ru/*'],
    });
    for (const tab of tabs)
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          globalThis.__comparisonPage?.dispose();
          delete globalThis.__comparisonPage;
        },
      });
  });
  assert.equal(await pages.wb.locator('#marketplace-comparison-widget').count(), 0);
  await control.locator('#browser-reconnect').click();
  await control.locator('#settings-status').filter({ hasText: 'восстановлены' }).waitFor();
  await pages.wb.evaluate(() =>
    history.pushState({}, '', '/catalog/0/search.aspx?search=after-extension-reload'),
  );
  await pages.wb.waitForFunction(
    () =>
      document.querySelector('#marketplace-comparison-widget')?.shadowRoot?.querySelector('.query')
        ?.textContent === 'after-extension-reload',
  );
  await pages.wb.locator('#marketplace-comparison-widget .offer').first().waitFor();
  assert.equal(await pages.wb.locator('#marketplace-comparison-widget').count(), 1);
  assert.equal(pages.yandex.url(), 'https://market.yandex.ru/search?text=Sony');
  pass(
    'popup reconnect restores missing source and target runtimes without reloading or navigating shop tabs',
  );
  await pages.wb.screenshot({ path: path.join(out, 'yandex-widget.png') });
  await control.locator('#target-marketplace').selectOption('all');
  await control.locator('#settings-save').click();
  await control.locator('#settings-status').filter({ hasText: 'Настройки сохранены' }).waitFor();
  const beforeURLs = Object.fromEntries(
    Object.entries(pages).map(([site, page]) => [site, page.url()]),
  );
  const pageCount = context.pages().length;
  for (const [site, page] of Object.entries(pages)) {
    const widget = page.locator('#marketplace-comparison-widget');
    await widget.locator('.marketplace-results').nth(1).waitFor();
    await page.waitForFunction(
      () =>
        document
          .querySelector('#marketplace-comparison-widget')
          ?.shadowRoot?.querySelectorAll('.offer').length === 2,
    );
    const targets = await widget
      .locator('.marketplace-results')
      .evaluateAll((elements) => elements.map((element) => element.dataset.marketplace));
    assert.deepEqual(
      targets,
      Object.keys(pages).filter((target) => target !== site),
    );
    assert.equal(page.url(), beforeURLs[site]);
  }
  assert.equal(context.pages().length, pageCount);
  pass(
    'each of the three source marketplaces displays independent offers from both others without navigation',
  );
  blocked = true;
  await pages.wb.evaluate(() =>
    history.pushState({}, '', '/catalog/0/search.aspx?search=dual-partial-error'),
  );
  const dualWidget = pages.wb.locator('#marketplace-comparison-widget');
  await pages.wb.waitForFunction(
    () =>
      document.querySelector('#marketplace-comparison-widget')?.shadowRoot?.querySelector('.query')
        ?.textContent === 'dual-partial-error',
  );
  await dualWidget.locator('[data-marketplace="ozon"] .offer').waitFor();
  await dualWidget
    .locator('[data-marketplace="yandex"] .error')
    .filter({ hasText: '403' })
    .waitFor();
  assert.equal(
    await dualWidget.locator('[data-marketplace="ozon"] .name').innerText(),
    expected.ozon.name,
  );
  const sourceTab = await control.evaluate(
    async () => (await chrome.tabs.query({ url: 'https://www.wildberries.ru/*' }))[0].id,
  );
  const successfulId = (await rpc('state', { tabId: sourceTab })).jobs.find(
    (job) => job.target === 'ozon',
  ).id;
  const dualPopup = await context.newPage();
  await pages.wb.bringToFront();
  await dualPopup.goto(`chrome-extension://${launched.id}/popup.html`);
  await dualPopup.locator('body[data-ready="true"]').waitFor();
  assert.equal(await dualPopup.locator('.marketplace-results').count(), 2);
  assert.equal(await dualPopup.locator('[data-marketplace="ozon"] .offer').count(), 1);
  assert.equal(await dualPopup.locator('[data-marketplace="yandex"] .error').count(), 1);
  pass('Yandex 403 leaves Ozon offers visible in both widget and popup');
  blocked = false;
  await dualPopup
    .locator('[data-marketplace="yandex"]')
    .getByRole('button', { name: 'Повторить', exact: true })
    .click();
  await dualPopup.locator('[data-marketplace="yandex"] .offer').waitFor();
  assert.equal(
    (await rpc('state', { tabId: sourceTab })).jobs.find((job) => job.target === 'ozon').id,
    successfulId,
  );
  assert.equal(await dualWidget.locator('.offer').count(), 2);
  await pages.wb.screenshot({ path: path.join(out, 'dual-marketplace-widget.png') });
  pass('retrying one marketplace in popup preserves the other completed comparison');
  await dualWidget
    .getByRole('button', { name: 'Скрыть до следующего поиска', exact: true })
    .click();
  await dualWidget.waitFor({ state: 'detached' });
  await pages.wb.evaluate(() =>
    history.pushState({}, '', '/catalog/0/search.aspx?search=next-dual-query'),
  );
  await dualWidget.locator('.marketplace-results').nth(1).waitFor();
  await pages.wb.evaluate(() =>
    history.pushState({}, '', '/catalog/0/search.aspx?search=dual-partial-error'),
  );
  await pages.wb.waitForFunction(
    () =>
      document.querySelector('#marketplace-comparison-widget')?.shadowRoot?.querySelector('.query')
        ?.textContent === 'dual-partial-error',
  );
  pass('hiding both blocks lasts until the next search and does not hide a revisited query');
} finally {
  await writeFile(
    path.join(out, 'parser-text-comparison.json'),
    JSON.stringify({ checks, comparisons, requests }, null, 2),
  );
  await context?.close();
  await network.close();
  if (
    path.dirname(profile) !== root ||
    !path.basename(profile).startsWith('.test-profile-parsers-')
  )
    throw new Error('Unsafe profile cleanup');
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
