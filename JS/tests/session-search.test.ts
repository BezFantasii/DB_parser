import assert from 'node:assert/strict';
import test from 'node:test';
import { ChromeSessionSearch } from '../src/infrastructure/chrome/session-search.ts';
import { wbSearchURLs } from '../src/infrastructure/parsers/wb-json.ts';
import type { Comparison } from '../src/domain/comparison.ts';
test('a refused Ozon tab does not prevent reading another available Ozon tab', async () => {
  const previous = (globalThis as any).chrome;
  const contacted: number[] = [];
  const item = {
    name: 'Sony headphones',
    price: '1500',
    priceNote: 'Search price',
    url: 'https://www.ozon.ru/product/sony-123/',
  };
  (globalThis as any).chrome = {
    tabs: {
      query: async () => [
        { id: 2, url: 'https://www.ozon.ru/', lastAccessed: 2 },
        { id: 3, url: 'https://www.ozon.ru/', lastAccessed: 1 },
      ],
      sendMessage: async (id: number, msg: any) => {
        if (msg.target === 'comparison-page-ping') return { buildId: 'development' };
        contacted.push(id);
        return id === 2 ? { error: 'HTTP 403' } : { items: [item] };
      },
    },
  };
  try {
    const job = { originTab: 1, source: 'wb', target: 'ozon', query: 'Sony' } as Comparison;
    assert.deepEqual(await new ChromeSessionSearch().search(job, new AbortController().signal), [
      item,
    ]);
    assert.deepEqual(contacted, [2, 3]);
  } finally {
    (globalThis as any).chrome = previous;
  }
});
test('WB fallback keeps the search query and regional protocol on both known search hosts', () => {
  const urls = wbSearchURLs('Sony & JBL').map((value) => new URL(value));
  assert.deepEqual(
    urls.map((url) => url.hostname),
    ['search.wb.ru', 'u-search.wb.ru'],
  );
  for (const url of urls) {
    assert.equal(url.searchParams.get('query'), 'Sony & JBL');
    assert.equal(url.protocol, 'https:');
  }
});
