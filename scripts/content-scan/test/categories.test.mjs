import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  classifyTitle,
  isQuotaError,
  pickBalanced,
} from '../lib/categories.mjs';
import { buildPayload, insertWithOptional } from '../lib/publish.mjs';
import { loadScanConfig } from '../lib/config.mjs';

test('başlık spor ve istihdam kategorisine düşer', () => {
  assert.equal(
    classifyTitle('Tekerlekli sandalye basketbol takımı şampiyon oldu'),
    'spor',
  );
  assert.equal(classifyTitle('Engelli personel alımı yapılacak'), 'istihdam');
});

test('bir kategori 50 haber getirse de diğerleri yer bulur', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const today = '2026-12-16T09:00:00Z';
  const old = '2026-12-10T09:00:00Z';
  const items = [];
  for (let i = 0; i < 50; i += 1) {
    items.push({
      title: `Engelliler meclisi toplantısı ${i}`,
      date: today,
      query_category: 'gundem',
    });
  }
  items.push({
    title: 'Tekerlekli sandalye basketbol takımı şampiyon oldu',
    date: today,
    query_category: 'gundem',
  });
  items.push({
    title: 'Eski engelli haberi',
    date: old,
    query_category: 'saglik',
  });
  const picked = pickBalanced(items, { maxPer: 8, now });
  assert.equal(picked.some((row) => row.title.includes('basketbol')), true);
  assert.equal(picked.some((row) => row.title.startsWith('Eski')), false);
  assert.ok(picked.filter((row) => row.query_category === 'gundem' && !row.title.includes('basketbol')).length <= 8);
});

test('429 haberi pending ve enrich_failed olarak kalır', () => {
  assert.equal(isQuotaError({ status: 429, message: 'rate limit' }), true);
  const { sources } = loadScanConfig();
  const built = buildPayload(
    {
      title: 'Engelli personel alımı yapılacak',
      url: 'https://example.com/alim',
      canonical_url: 'https://example.com/alim',
      source: 'Ajans',
      date: '2026-12-16T10:00:00.000Z',
      raw_snippet: 'Kaynak özeti',
      summary_tr: 'Kaynak özeti',
      content_hash: 'hash',
      enrich_failed: true,
      ai_reason: 'enrich_failed',
      confidence: 0.4,
    },
    sources,
    false,
  );
  assert.equal(built.table, 'news_candidates');
  assert.equal(built.row.status, 'pending');
  assert.equal(built.row.category, 'istihdam');
  assert.deepEqual(built.row.categories, ['istihdam']);
  assert.equal(built.row.ai_reason, 'enrich_failed');
  assert.equal(built.row.summary, 'Kaynak özeti');
  assert.equal(built.row.published_at, '2026-12-16T10:00:00.000Z');
});

test('eksik sütun published_at alanını silmez', async () => {
  const bodies = [];
  const post = async (_url, _key, _table, { body }) => {
    bodies.push({ ...body });
    if (bodies.length === 1) {
      const err = new Error(
        "Supabase POST news_candidates: 400 Could not find the 'image_url' column of 'news_candidates' in the schema cache",
      );
      throw err;
    }
  };
  const ok = await insertWithOptional(
    'https://example.supabase.co',
    'k',
    'news_candidates',
    {
      title: 'Başlık',
      published_at: '2026-12-16T10:00:00.000Z',
      image_url: 'https://example.com/a.jpg',
      category: 'spor',
    },
    post,
  );
  assert.equal(ok, true);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[1].published_at, '2026-12-16T10:00:00.000Z');
  assert.equal(bodies[1].category, 'spor');
  assert.equal('image_url' in bodies[1], false);
});
