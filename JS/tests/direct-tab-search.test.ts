import assert from 'node:assert/strict';
import test from 'node:test';
import { DirectTabSearch } from '../src/infrastructure/chrome/direct-tab-search.ts';
import type { Comparison } from '../src/domain/comparison.ts';
test('ordinary search tab is registered before navigation, read directly and closed after offers', async () => {
  const original = (globalThis as any).chrome;
  const events: string[] = [];
  let owned: number[] = [];
  const item = {
    name: 'Winter gloves',
    url: 'https://www.wildberries.ru/catalog/456/detail.aspx',
    price: '1200',
    priceNote: 'Search price',
  };
  (globalThis as any).chrome = {
    storage: {
      session: {
        get: async () => ({}),
        set: async (value: any) => {
          owned = value.comparisonWorkerTabs;
        },
      },
    },
    tabs: {
      create: async () => ({ id: 9 }),
      update: async (_id: number, value: any) => {
        assert.ok(owned.includes(9));
        events.push('navigate');
      },
      sendMessage: async (_id: number, message: any) => {
        if (message.target === 'comparison-page-ping') return { buildId: 'development' };
        assert.equal(message.target, 'comparison-read-current');
        events.push('read');
        return { items: [item] };
      },
      remove: async () => {
        events.push('close');
      },
    },
  };
  try {
    const search = new DirectTabSearch();
    const job = {
      originTab: 1,
      target: 'wb',
      query: 'gloves',
      searchUrl: 'https://www.wildberries.ru/catalog/0/search.aspx?search=gloves',
    } as Comparison;
    assert.deepEqual(await search.search(job, new AbortController().signal), [item]);
    assert.equal(await search.owns(9), false);
    assert.deepEqual(events, ['navigate', 'read', 'read', 'close']);
  } finally {
    (globalThis as any).chrome = original;
  }
});
