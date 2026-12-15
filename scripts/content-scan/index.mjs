import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { autoApproveEnabled, loadScanConfig } from './lib/config.mjs';
import { addOrMerge, emptyIndex, isSeen } from './lib/dedupe.mjs';
import {
  bumpCategory,
  emptyCategoryStats,
  isActionableSupport,
  isQuotaError,
  pickBalanced,
  resolvePortalCategory,
} from './lib/categories.mjs';
import { enrichBatch, normalizeEnrichment } from './lib/enrich.mjs';
import { passesKeywordFilter } from './lib/filter.mjs';
import { collectAll } from './lib/fetch_sources.mjs';
import { contentHash } from './lib/normalize.mjs';
import {
  loadExistingKeys,
  publishItem,
  supabaseConfig,
} from './lib/publish.mjs';
import { loadSeenFile, rememberSeen, writeSeenFile } from './lib/seen.mjs';

function argValue(flag, fallback) {
  const hit = process.argv.find((a) => a.startsWith(`${flag}=`));
  if (hit) return hit.slice(flag.length + 1);
  const i = process.argv.indexOf(flag);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return fallback;
}

function log(msg) {
  console.log(`[CONTENT-SCAN] ${msg}`);
}

export async function runContentScan({ mode = 'news' } = {}) {
  const { sources, conditions, pipeline } = loadScanConfig();
  const { url, key } = supabaseConfig();
  if (!url || !key) {
    throw new Error('SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY gerekli.');
  }

  const conditionIds = (conditions || []).map((c) => c.id);
  const batchSize = Number(pipeline.ai_batch_size || 15);
  const aiTimeoutMs = Number(pipeline.ai_timeout_ms || 30000);
  const budgetMs = Number(pipeline.scan_budget_ms || 15 * 60 * 1000);
  const maxPer = Number(pipeline.max_per_category || 8);
  const deadline = Date.now() + budgetMs;
  const fuzzy = Number(pipeline.fuzzy_ratio || 0.85);
  const keep = Number(pipeline.seen_keep || 300);
  const autoOn = autoApproveEnabled(pipeline);
  const catStats = emptyCategoryStats();

  log(`mode=${mode} auto_approve=${autoOn} batch=${batchSize} butce_dk=${Math.round(budgetMs / 60000)}`);

  const seen = loadSeenFile(keep);
  const existing = await loadExistingKeys(url, key);
  for (const u of existing.urls) seen.urls.add(u);
  for (const h of existing.hashes) seen.hashes.add(h);
  for (const t of existing.titles) seen.titles.add(t);

  const { items, stats } = await collectAll({
    mode,
    sources,
    conditions,
    pipeline,
    untilMs: deadline - 90 * 1000,
    onStat: (s) => {
      if (s.error) log(`kaynak hata ${s.id}: ${s.error}`);
    },
  });

  let droppedFilter = 0;
  const filtered = [];
  for (const item of items) {
    const bucket = resolvePortalCategory(item) || 'gundem';
    bumpCategory(catStats, bucket, 'fetched');
    if (!passesKeywordFilter(item, conditions)) {
      droppedFilter += 1;
      bumpCategory(catStats, bucket, 'dropped');
      continue;
    }
    filtered.push(item);
  }

  const index = emptyIndex();
  let merged = 0;
  for (const item of filtered) {
    const r = addOrMerge(index, item, { fuzzy });
    if (r.merged) merged += 1;
  }

  const fresh = [];
  for (const rec of index.records) {
    rec.content_hash =
      rec.content_hash ||
      contentHash({ title: rec.title, url: rec.canonical_url, snippet: rec.raw_snippet });
    if (isSeen(seen, rec) || existing.urls.has(rec.canonical_url) || existing.hashes.has(rec.content_hash)) {
      continue;
    }
    fresh.push(rec);
  }

  const pool =
    mode === 'science'
      ? fresh
      : pickBalanced(fresh, { maxPer, dateOf: (it) => it.date });
  const chosen = new Set(pool);
  for (const item of fresh) {
    if (!chosen.has(item)) bumpCategory(catStats, resolvePortalCategory(item) || 'gundem', 'dropped');
  }
  log(`çekilen=${items.length} filtre_atılan=${droppedFilter} birleşen=${merged} yeni=${fresh.length} islenecek=${pool.length}`);

  let inserted = 0;
  let enrichFail = 0;
  let aiRequests = 0;
  let quotaStopped = false;
  let published = { news_candidates: 0, useful_content: 0, scientific_researches: 0 };

  const publishRow = async (row) => {
    const bucket = resolvePortalCategory(row) || 'gundem';
    try {
      const res = await publishItem(url, key, row, sources, autoOn);
      if (res.ok) {
        inserted += 1;
        published[res.table] = (published[res.table] || 0) + 1;
        bumpCategory(catStats, res.table === 'news_candidates' ? bucket : bucket, 'saved');
        rememberSeen(seen, { url: row.canonical_url, hash: row.content_hash, title: row.title });
      } else {
        bumpCategory(catStats, bucket, 'dropped');
      }
    } catch (e) {
      bumpCategory(catStats, bucket, 'dropped');
      log(`yazma hata: ${String(e.message || e).slice(0, 180)}`);
    }
  };

  const keywordRow = (item, failed) => {
    const portal = resolvePortalCategory(item) || 'gundem';
    const actionable = isActionableSupport(item);
    return {
      ...item,
      portal_category: portal,
      query_category: item.query_category || '',
      summary_tr: item.raw_snippet || item.summary || '',
      category: item.group === 'science' || item.kind === 'science' ? 'bilim' : actionable ? 'firsat' : 'haber',
      confidence: failed ? 0.4 : 0.55,
      enrich_failed: failed,
      ai_reason: failed ? 'enrich_failed' : 'keyword',
    };
  };

  const needsModel = (item) => {
    if (item.group === 'science' || item.kind === 'science') return true;
    if (resolvePortalCategory(item)) return false;
    if (isActionableSupport(item)) return false;
    return true;
  };

  const ready = [];
  const pendingAi = [];
  for (const item of pool) {
    if (Date.now() > deadline) {
      ready.push(keywordRow(item, true));
      continue;
    }
    if (needsModel(item)) pendingAi.push(item);
    else ready.push(keywordRow(item, false));
  }

  for (const row of ready) {
    if (Date.now() > deadline + 60 * 1000) break;
    await publishRow(row);
  }

  for (let i = 0; i < pendingAi.length; i += batchSize) {
    const chunk = pendingAi.slice(i, i + batchSize);
    if (quotaStopped || Date.now() > deadline) {
      for (const item of chunk) await publishRow(keywordRow(item, true));
      enrichFail += chunk.length;
      continue;
    }
    try {
      aiRequests += 1;
      const extras = await enrichBatch(chunk, { conditionIds, timeoutMs: aiTimeoutMs });
      for (let n = 0; n < chunk.length; n += 1) {
        const extra = extras[n] || normalizeEnrichment({}, chunk[n]);
        await publishRow({ ...chunk[n], ...extra, enrich_failed: false });
      }
    } catch (e) {
      const failed = true;
      enrichFail += chunk.length;
      if (isQuotaError(e)) quotaStopped = true;
      log(`LLM hata, pending+enrich_failed: ${String(e.message || e).slice(0, 120)}`);
      for (const item of chunk) await publishRow(keywordRow(item, failed));
    }
  }

  writeSeenFile(seen, keep);

  const zero = stats.filter((s) => !s.error && s.fetched === 0).map((s) => s.id);
  const failed = stats.filter((s) => s.error);
  log('--- kaynak özeti ---');
  for (const s of stats) {
    log(`${s.id}: fetched=${s.fetched}${s.error ? ` err=${s.error}` : ''}`);
  }
  log(
    `eklenen pending: ${inserted} haber=${published.news_candidates || 0} firsat/destek=${published.useful_content || 0} bilim=${published.scientific_researches || 0} llm_hata=${enrichFail} ai_istek=${aiRequests}`,
  );
  log('--- kategori özeti ---');
  for (const [id, row] of Object.entries(catStats)) {
    log(`${id}: cekilen=${row.fetched} elenen=${row.dropped} kaydedilen=${row.saved}`);
  }
  if (zero.length) log(`sağlık: 0 sonuç: ${zero.join(', ')}`);
  if (failed.length) log(`sağlık: hatalı kaynak: ${failed.map((s) => s.id).join(', ')}`);
  if (!inserted) log('değişiklik yok; commit yok.');
  return { inserted, stats, published, enrichFail, droppedFilter, fresh: fresh.length };
}

const thisFile = fileURLToPath(import.meta.url);
const invoked = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isMain =
  invoked !== '' && path.normalize(invoked) === path.normalize(thisFile);
if (isMain || process.env.CONTENT_SCAN_RUN === '1') {
  const mode = argValue('--mode', 'news');
  runContentScan({ mode }).catch((e) => {
    console.error(`[CONTENT-SCAN] Fatal: ${e.message || e}`);
    process.exitCode = 1;
  });
}
