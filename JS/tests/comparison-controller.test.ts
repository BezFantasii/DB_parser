import assert from 'node:assert/strict';
import test from 'node:test';
import { ComparisonController } from '../src/application/comparison-controller.ts';
import type { ComparisonPorts, Snapshot } from '../src/application/ports.ts';
import type { Comparison, Offer } from '../src/domain/comparison.ts';
import { defaultSourceSettings } from '../src/domain/settings.ts';

const item: Offer = {
  name: 'Sony WH-1000XM5',
  url: 'https://market.yandex.ru/product--sony/123',
  price: '1000',
  priceNote: 'Цена из выдачи',
};
function setup(
  search: ComparisonPorts['search'],
  restoredJobs: Record<string, Comparison> = {},
  saveResults: ComparisonPorts['saveResults'] = async () => {},
) {
  let snapshot: Snapshot = {
    jobs: restoredJobs,
    preferences: { enabled: true, source: { ...defaultSourceSettings }, target: 'auto' },
  };
  const notified: Comparison[] = [];
  const saved: Comparison[] = [];
  const ports: ComparisonPorts = {
    repository: {
      load: async () => structuredClone(snapshot),
      saveJobs: async (jobs) => {
        snapshot.jobs = structuredClone(jobs);
      },
      savePreferences: async (prefs) => {
        snapshot.preferences = structuredClone(prefs);
      },
    },
    search,
    saveResults: async (job) => {
      saved.push(structuredClone(job));
      await saveResults(job);
    },
    notify: async (job) => {
      notified.push(structuredClone(job));
    },
    refreshPages: async () => {},
    createDeadline: async () => {},
    clearDeadline: async () => {},
    reportError: (error) => {
      throw error;
    },
  };
  return { controller: new ComparisonController(ports), notified, saved };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test('both other marketplaces start concurrently; one failure does not hide the other result', async () => {
  const pending = new Map<
    string,
    { resolve: (items: Offer[]) => void; reject: (error: Error) => void }
  >();
  const called: Comparison[] = [];
  const { controller } = setup((job) => {
    called.push(structuredClone(job));
    return new Promise((resolve, reject) => pending.set(job.target, { resolve, reject }));
  });
  await controller.configure({ ...defaultSourceSettings }, 'all');
  const started = await controller.sync(
    1,
    'https://www.wildberries.ru/catalog/0/search.aspx?search=Sony',
  );
  assert.deepEqual(
    called.map((job) => job.target),
    ['ozon', 'yandex'],
  );
  assert.deepEqual(
    started.jobs.map((job) => job.status),
    ['loading', 'loading'],
  );
  pending.get('ozon')!.resolve([{ ...item, url: 'https://www.ozon.ru/product/sony-123/' }]);
  await tick();
  let state = await controller.state(1);
  assert.deepEqual(
    state.jobs.map((job) => job.status),
    ['done', 'loading'],
  );
  const successfulId = state.jobs[0].id;
  pending.get('yandex')!.reject(new Error('HTTP 403'));
  await tick();
  state = await controller.state(1);
  assert.equal(state.jobs[0].items.length, 1);
  assert.equal(state.jobs[1].error, 'HTTP 403');
  await controller.sync(
    1,
    'https://www.wildberries.ru/catalog/0/search.aspx?search=Sony',
    true,
    'yandex',
  );
  assert.deepEqual(
    called.map((job) => job.target),
    ['ozon', 'yandex', 'yandex'],
  );
  assert.equal((await controller.state(1)).jobs[0].id, successfulId);
  pending.get('yandex')!.resolve([item]);
  await tick();
  assert.deepEqual(
    (await controller.state(1)).jobs.map((job) => job.status),
    ['done', 'done'],
  );
});

test('a new source query aborts both targets and discards late results from either', async () => {
  const calls: { job: Comparison; signal: AbortSignal; resolve: (items: Offer[]) => void }[] = [];
  const { controller } = setup(
    (job, _settings, signal) => new Promise((resolve) => calls.push({ job, signal, resolve })),
  );
  await controller.configure({ ...defaultSourceSettings }, 'all');
  await controller.sync(1, 'https://www.ozon.ru/search/?text=old');
  await controller.sync(1, 'https://www.ozon.ru/search/?text=new');
  assert.equal(calls.length, 4);
  assert.ok(calls.slice(0, 2).every((call) => call.signal.aborted));
  for (const call of calls) call.resolve([item]);
  await tick();
  assert.ok(
    (await controller.state(1)).jobs.every((job) => job.query === 'new' && job.status === 'done'),
  );
});

test('the active-tab limit counts groups rather than marketplace requests', async () => {
  const { controller } = setup(
    (_job, _settings, signal) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true }),
      ),
  );
  await controller.configure({ ...defaultSourceSettings }, 'all');
  for (let tab = 1; tab <= 4; tab++)
    await controller.sync(tab, 'https://www.ozon.ru/search/?text=Sony');
  assert.ok((await controller.state(1)).jobs.every((job) => job.status === 'error'));
  for (let tab = 2; tab <= 4; tab++)
    assert.ok((await controller.state(tab)).jobs.every((job) => job.status === 'loading'));
  await controller.setEnabled(false);
  await tick();
});

test('a persisted browser job resumes after service worker termination, once', async () => {
  const interrupted: Comparison = {
    id: 'interrupted',
    originTab: 1,
    query: 'Sony',
    source: 'ozon',
    target: 'wb',
    searchUrl: 'https://www.wildberries.ru/catalog/0/search.aspx?search=Sony',
    status: 'loading',
    items: [],
    updatedAt: Date.now(),
    mode: 'browser',
  };
  let called = 0;
  const { controller } = setup(
    async () => {
      called++;
      return [item];
    },
    { 1: interrupted },
  );
  const first = await controller.sync(1, 'https://www.ozon.ru/search/?text=Sony');
  assert.notEqual(first.job?.id, interrupted.id);
  await tick();
  await controller.sync(1, 'https://www.ozon.ru/search/?text=Sony');
  assert.equal(called, 1);
  assert.equal((await controller.state(1)).job?.status, 'done');
});

test('application targets Yandex through an injected port and keeps the source query', async () => {
  let requested: Comparison | undefined;
  const { controller } = setup(async (job) => {
    requested = structuredClone(job);
    return [item];
  });
  await controller.configure({ ...defaultSourceSettings }, 'yandex');
  await controller.sync(1, 'https://www.wildberries.ru/catalog/0/search.aspx?search=Sony');
  await tick();
  assert.equal(requested?.target, 'yandex');
  assert.equal(requested?.query, 'Sony');
  assert.equal((await controller.state(1)).job?.status, 'done');
});
test('a late result cannot replace results of a newer query', async () => {
  const completions: ((items: Offer[]) => void)[] = [];
  const { controller, notified, saved } = setup(
    () => new Promise((resolve) => completions.push(resolve)),
  );
  await controller.configure({ ...defaultSourceSettings }, 'yandex');
  await controller.sync(1, 'https://www.ozon.ru/search/?text=old');
  await controller.sync(1, 'https://www.ozon.ru/search/?text=new');
  completions[1]([item]);
  await tick();
  completions[0]([{ ...item, name: 'Old result' }]);
  await tick();
  assert.equal((await controller.state(1)).job?.query, 'new');
  assert.equal((await controller.state(1)).job?.items[0].name, item.name);
  assert.equal(notified.filter((job) => job.status === 'done').length, 1);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].query, 'new');
});

test('a completed search is saved before done is published; restoring it does not save twice', async () => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { controller, notified, saved } = setup(
    async () => [item],
    {},
    () => pending,
  );
  await controller.configure({ ...defaultSourceSettings }, 'yandex');
  await controller.sync(1, 'https://www.ozon.ru/search/?text=Sony');
  await tick();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].status, 'done');
  assert.equal(
    notified.some((job) => job.status === 'done'),
    false,
  );
  release();
  await tick();
  assert.equal((await controller.state(1)).job?.status, 'done');
  await controller.sync(1, 'https://www.ozon.ru/search/?text=Sony');
  assert.equal(saved.length, 1);
});

test('SQLite failure keeps offers visible and exposes a storage warning', async () => {
  const { controller } = setup(
    async () => [item],
    {},
    async () => {
      throw new Error('Disk full');
    },
  );
  await controller.configure({ ...defaultSourceSettings }, 'yandex');
  await controller.sync(1, 'https://www.ozon.ru/search/?text=Sony');
  await tick();
  const job = (await controller.state(1)).job!;
  assert.equal(job.status, 'done');
  assert.equal(job.items.length, 1);
  assert.match(job.storageError!, /SQLite.*Disk full/);
});
test('choosing the source as target does not search; navigation cancels a pending request', async () => {
  let called = 0,
    aborted = false;
  const { controller } = setup(async (_job, _settings, signal) => {
    called++;
    return new Promise((_resolve, reject) =>
      signal.addEventListener(
        'abort',
        () => {
          aborted = true;
          reject(new Error('cancelled'));
        },
        { once: true },
      ),
    );
  });
  await controller.configure({ ...defaultSourceSettings }, 'ozon');
  assert.equal(
    (await controller.sync(1, 'https://www.ozon.ru/search/?text=Sony')).job?.status,
    'error',
  );
  assert.equal(called, 0);
  await controller.configure({ ...defaultSourceSettings }, 'yandex');
  await controller.sync(1, 'https://www.ozon.ru/search/?text=Sony');
  await controller.addressChanged(1, 'https://www.ozon.ru/');
  await tick();
  assert.equal(aborted, true);
  assert.equal((await controller.state(1)).job, null);
});
