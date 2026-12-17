import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { buildSync } from 'esbuild';
import type { Comparison } from '../src/domain/comparison.ts';

// Bundle TS parameter properties as well as imports, then exercise real SQLite.
const compiled = buildSync({
  entryPoints: [new URL('../src/database.ts', import.meta.url).pathname.replace(/^\/(\w:)/, '$1')],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  target: 'node24',
}).outputFiles[0].text;
const { Database } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
);

function adapter(native: DatabaseSync) {
  return {
    exec(options: any) {
      if (typeof options === 'string') return native.exec(options);
      if (options.returnValue === 'resultRows')
        return native
          .prepare(options.sql)
          .all(...(options.bind ?? []))
          .map((row) => ({ ...row }));
      if (options.bind?.length) return native.prepare(options.sql).run(...options.bind);
      return native.exec(options.sql);
    },
  };
}

function comparison(patch: Partial<Comparison> = {}): Comparison {
  return {
    id: crypto.randomUUID(),
    originTab: 1,
    source: 'wb',
    target: 'ozon',
    query: 'Sony',
    searchUrl: 'https://www.ozon.ru/search/?text=Sony',
    status: 'done',
    updatedAt: Date.now(),
    items: [
      {
        name: 'Sony WH-1000XM5',
        url: 'https://www.ozon.ru/product/sony-123/',
        price: '1299.50',
        priceNote: 'Цена из выдачи',
      },
    ],
    ...patch,
  };
}

test('widget results populate products, history, runs and SQL reports on all three marketplaces', () => {
  const native = new DatabaseSync(':memory:');
  try {
    const db = new Database(adapter(native));
    const jobs = [
      comparison(),
      comparison({
        target: 'wb',
        source: 'ozon',
        searchUrl: 'https://www.wildberries.ru/catalog/0/search.aspx?search=Sony',
        items: [
          {
            name: 'Sony WH-1000XM5',
            url: 'https://www.wildberries.ru/catalog/123/detail.aspx',
            price: '1199',
            priceNote: '',
          },
        ],
      }),
      comparison({
        target: 'yandex',
        searchUrl: 'https://market.yandex.ru/search?text=Sony',
        items: [
          {
            name: 'Sony WH-1000XM5',
            url: 'https://market.yandex.ru/product--sony/123',
            price: '1399',
            priceNote: '',
          },
        ],
      }),
    ];
    for (const job of jobs) assert.equal(db.call('saveComparison', job).saved, 1);
    assert.equal(db.stats().products, 3);
    assert.equal(db.stats().observations, 3);
    assert.equal(db.products({ site: 'yandex' }).items[0].marketplace, 'yandex');
    assert.equal(db.products({ site: 'ozon' }).items[0].price_minor, 129950);
    assert.equal(
      db.runs().every((run: any) => run.status === 'succeeded'),
      true,
    );
    assert.equal(db.report({ code: 'Q02' }).length, 3);
    assert.equal(db.report({ code: 'Q04' }).length, 3);
    assert.equal(
      db.report({ code: 'Q06', id: db.products({ site: 'ozon' }).items[0].id }).length,
      1,
    );
    for (let n = 1; n <= 10; n++)
      assert.ok(Array.isArray(db.report({ code: `Q${String(n).padStart(2, '0')}`, id: 1 })));
    assert.deepEqual(
      db
        .exportJSON()
        .map((batch: any) => batch.marketplace)
        .sort(),
      ['ozon', 'wb', 'yandex'],
    );
    const row = db.details(1).history[0];
    assert.equal(row.region, 'unknown');
    assert.equal(row.price_kind, 'unknown');
    assert.equal(row.availability, 'unknown');
    assert.equal(row.rating, null);
    assert.equal(db.report({ code: 'Q07' }).length, 0);
  } finally {
    native.close();
  }
});

test('re-delivery is idempotent; a new search adds history without duplicating products', () => {
  const native = new DatabaseSync(':memory:');
  try {
    const db = new Database(adapter(native));
    const job = comparison();
    job.items.push({ ...job.items[0] });
    const saved = db.saveComparison(job);
    assert.equal(saved.saved, 1);
    assert.deepEqual(db.saveComparison(job), saved);
    assert.equal(db.stats().runs, 1);
    db.saveComparison(
      comparison({
        updatedAt: job.updatedAt + 1000,
        items: [{ ...job.items[0], price: '999.99' }],
      }),
    );
    assert.equal(db.stats().products, 1);
    assert.equal(db.stats().observations, 2);
    assert.equal(db.products().items[0].price_minor, 99999);
  } finally {
    native.close();
  }
});

test('invalid offers and interrupted transactions leave no partial results', () => {
  const native = new DatabaseSync(':memory:');
  try {
    const db = new Database(adapter(native));
    const job = comparison();
    assert.throws(() =>
      db.saveComparison({ ...job, items: [...job.items, { ...job.items[0], price: 'invalid' }] }),
    );
    assert.equal(db.stats().runs, 0);
    native.exec(
      "CREATE TRIGGER fail_history BEFORE INSERT ON price_history BEGIN SELECT RAISE(ABORT,'test failure'); END;",
    );
    assert.throws(() => db.saveComparison(job));
    assert.equal(db.stats().runs, 0);
    assert.equal(db.stats().products, 0);
    native.exec('DROP TRIGGER fail_history');
    assert.equal(db.saveComparison(job).saved, 1);
  } finally {
    native.close();
  }
});

test('listing results preserve known metadata from a richer card', () => {
  const native = new DatabaseSync(':memory:');
  try {
    const db = new Database(adapter(native));
    const job = comparison();
    db.importBatch({
      marketplace: 'ozon',
      source_url: 'test',
      items: [
        {
          ...job.items[0],
          brand: 'Sony',
          model: 'WH-1000XM5',
          features: { connection_type: 'bluetooth', form_factor: 'over_ear', anc: true },
          observed_at: new Date(job.updatedAt - 1000).toISOString(),
        },
      ],
    });
    db.saveComparison(job);
    const product = db.products().items[0];
    assert.equal(product.brand, 'Sony');
    assert.equal(product.model, 'WH-1000XM5');
    assert.equal(product.anc, 1);
    assert.equal(product.connection_type, 'bluetooth');
  } finally {
    native.close();
  }
});

for (const version of [1, 2])
  test(`schema v${version} migrates with existing IDs, history and foreign keys intact`, () => {
    const source = new DatabaseSync(':memory:');
    const native = new DatabaseSync(':memory:');
    try {
      const original = new Database(adapter(source));
      original.saveComparison(comparison());
      original.watch({ id: 1, minutes: 60 });
      // Reconstruct the old schema, without v3's column/index or Yandex support.
      const objects = source
        .prepare(
          "SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 ELSE 2 END",
        )
        .all();
      for (const object of objects) {
        if (object.name === 'comparison_run' || (version === 1 && object.name === 'local_events'))
          continue;
        native.exec(
          String(object.sql)
            .replace(', comparison_id TEXT', '')
            .replace("'wb','ozon','yandex'", "'wb','ozon'"),
        );
      }
      for (const table of ['products', 'parse_runs', 'price_history', 'watchlist']) {
        const columns = native
          .prepare(`PRAGMA table_info(${table})`)
          .all()
          .map((col) => String(col.name));
        for (const row of source.prepare(`SELECT ${columns.join(',')} FROM ${table}`).all())
          native
            .prepare(
              `INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`,
            )
            .run(...columns.map((col) => row[col]));
      }
      native.exec(`PRAGMA user_version=${version}`);
      const db = new Database(adapter(native));
      assert.equal(db.stats().schema, 3);
      assert.equal(db.details(1).history.length, 1);
      assert.equal(db.rows('SELECT * FROM watchlist')[0].product_id, 1);
      assert.equal(db.one('PRAGMA foreign_keys').foreign_keys, 1);
      assert.deepEqual(db.rows('PRAGMA foreign_key_check'), []);
      db.saveComparison(
        comparison({
          target: 'yandex',
          searchUrl: 'https://market.yandex.ru/search?text=Sony',
          items: [
            {
              name: 'Sony WH-1000XM5',
              url: 'https://market.yandex.ru/product--sony/123',
              price: '1399',
              priceNote: '',
            },
          ],
        }),
      );
      assert.equal(db.stats().products, 2);
      assert.equal(new Database(adapter(native)).stats().observations, 2);
    } finally {
      native.close();
      source.close();
    }
  });
