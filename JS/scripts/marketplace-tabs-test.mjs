import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { launch } from './browser.mjs';
import { fixtureNetwork } from './fixture-network.mjs';
const root = path.resolve(import.meta.dirname, '..');
const profile = path.join(root, `.test-profile-tabs-${Date.now()}`);
const requests = [];
const network = await fixtureNetwork((req, res) => {
  requests.push(req.headers.host);
  if (req.headers.host === 'market.yandex.ru') {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  if (req.headers.host === 'www.wildberries.ru') {
    res.end(
      '<article class="product-card" data-nm-id="456"><a href="/catalog/456/detail.aspx"><img alt="Image caption, not title"></a><h2><span data-testid="productName">WB winter gloves</span></h2><div data-testid="product-card-price"><span class="mainPriceWrapper--new"><span>1200 ₽</span></span><del>2500 ₽</del></div></article>',
    );
    return;
  }
  res.end(
    '<html><body><div data-index="0"><a href="/product/sony-123/"><span class="tsBody500Medium">Sony headphones</span></a><div data-widget="tilePrice">1500 ₽</div></div></body></html>',
  );
});
let context;
try {
  const launched = await launch(profile, { args: network.args, headless: false });
  context = launched.context;
  const page = await context.newPage();
  await page.goto('https://www.wildberries.ru/catalog/0/search.aspx?search=Sony');
  const widget = page.locator('#marketplace-comparison-widget');
  await widget.getByRole('tab', { name: 'Ozon', exact: true }).waitFor();
  assert.equal(await widget.locator('.offer').count(), 0);
  await widget.getByRole('tab', { name: 'Ozon', exact: true }).click();
  await widget.locator('.offer').waitFor();
  const gap = await widget
    .locator('.marketplace-tabs')
    .evaluate((el) => parseFloat(getComputedStyle(el).gap));
  assert.ok(gap >= 10);
  await page.screenshot({ path: path.join(root, 'test-results/marketplace-buttons.png') });
  assert.equal(await widget.locator('.marketplace-results').count(), 1);
  await widget.getByRole('tab', { name: 'Яндекс Маркет', exact: true }).click();
  await widget.locator('.error').filter({ hasText: 'Нет доступа' }).waitFor();
  assert.equal(await widget.locator('.offer').count(), 0);
  await widget.getByRole('tab', { name: 'Ozon', exact: true }).click();
  await widget.locator('.offer').waitFor();
  const popup = await context.newPage();
  await page.bringToFront();
  await popup.goto(`chrome-extension://${launched.id}/popup.html`);
  await popup.locator('body[data-ready="true"]').waitFor();
  assert.equal(await popup.locator('#backend-fields,#mode,#backend-url,#backend-token').count(), 0);
  assert.equal(await popup.locator('.offer').count(), 0);
  await popup.getByRole('tab', { name: 'Ozon', exact: true }).click();
  await popup.locator('.offer').waitFor();
  await popup.getByRole('tab', { name: 'Яндекс Маркет', exact: true }).click();
  await popup.locator('.error').waitFor();
  assert.equal(await popup.locator('.offer').count(), 0);
  assert.equal(page.url(), 'https://www.wildberries.ru/catalog/0/search.aspx?search=Sony');
  assert.ok(requests.every((host) => !host.includes('127.0.0.1') && !host.includes('localhost')));
  await popup.close();
  await page.close();
  await context.close();
  context = (await launch(profile + '-reverse', { args: network.args, headless: false })).context;
  const ozon = await context.newPage();
  await ozon.goto('https://www.ozon.ru/search/?text=Sony');
  const ozonWidget = ozon.locator('#marketplace-comparison-widget');
  await ozonWidget.getByRole('tab', { name: 'Wildberries', exact: true }).click();
  await ozonWidget.locator('.offer').waitFor();
  assert.equal(await ozonWidget.locator('.name').innerText(), 'WB winter gloves');
  assert.match(await ozonWidget.locator('.price').innerText(), /1.?200/);
  console.log(
    'PASS: widget and popup reveal only selected shop, preserve selection on updates, show no-access errors, and expose no backend settings',
  );
} catch (error) {
  for (const p of context?.pages() || [])
    console.log(
      'DEBUG',
      p.url(),
      await p
        .evaluate(() => ({
          body: document.body?.innerText.slice(0, 250),
          widget: document
            .querySelector('#marketplace-comparison-widget')
            ?.shadowRoot?.textContent.slice(-700),
        }))
        .catch(String),
    );
  console.log('FAILED', String(error));
  throw error;
} finally {
  await context?.close();
  await network.close();
  if (path.dirname(profile) !== root || !path.basename(profile).startsWith('.test-profile-tabs-'))
    throw new Error('Unsafe profile');
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const reverseProfile = profile + '-reverse';
  if (
    path.dirname(reverseProfile) !== root ||
    !path.basename(reverseProfile).startsWith('.test-profile-tabs-')
  )
    throw new Error('Unsafe reverse profile');
  await rm(reverseProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
