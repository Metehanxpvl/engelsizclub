import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { analyzeNewsBatch } from './ai-analyzer.mjs';
import {
  bumpCategory,
  emptyCategoryStats,
  isQuotaError,
  pickBalanced,
  resolvePortalCategory,
} from '../content-scan/lib/categories.mjs';
import {
  emptyExisting,
  contentHash,
  isNearDuplicate,
  normalizeUrl,
  remember,
  titleFingerprint,
} from './duplicate.mjs';
import {
  loadExistingCandidates,
  loadLastOkRun,
  insertCandidate,
  insertScanRun,
  supabaseConfig,
} from './database.mjs';
import { fetchText, looksLikeRssOrAtom } from './fetcher.mjs';
import { passesKeywordFilter } from './filter.mjs';
import { isWithinWindow, lookbackSinceMs, parseRssOrAtom } from './parser.mjs';
import { enabledSources, sourceFeeds } from './sources.mjs';

const MAX_PER_SOURCE = 40;
const SOURCE_DELAY_MS = 400;
const PIPELINE = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'config', 'pipeline.json'), 'utf8'),
);

function log(msg) {
  console.log(`[NEWS-SCAN] ${msg}`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function existingFromRows(rows) {
  const existing = emptyExisting();
  for (const row of rows) {
    remember(existing, {
      id: row.id,
      canonicalUrl: row.canonical_url,
      contentHash: row.content_hash,
      title: row.title,
      duplicateGroupId: row.duplicate_group_id || row.id,
    });
  }
  return existing;
}

async function scanFeed(rssUrl, sinceMs) {
  const xml = await fetchText(rssUrl);
  if (!looksLikeRssOrAtom(xml)) {
    throw new Error('RSS/Atom değil');
  }
  const parsed = parseRssOrAtom(xml).slice(0, MAX_PER_SOURCE);
  const dated = parsed.filter((e) => isWithinWindow(e.publishedAt, sinceMs));
  return { parsed: parsed.length, dated };
}

export async function runNewsScan({ nowMs = Date.now() } = {}) {
  log('Starting');
  const { url, key } = supabaseConfig();
  const aiKey = (process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '').trim();
  if (!url || !key) {
    throw new Error('SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY gerekli.');
  }
  if (!aiKey) {
    log('AI anahtarı yok; kategori kelime kuralıyla yazılacak.');
  }

  const batchSize = Number(PIPELINE.ai_batch_size || 15);
  const aiTimeoutMs = Number(PIPELINE.ai_timeout_ms || 30000);
  const budgetMs = Number(PIPELINE.scan_budget_ms || 15 * 60 * 1000);
  const maxPer = Number(PIPELINE.max_per_category || 8);
  const deadline = nowMs + budgetMs;
  const catStats = emptyCategoryStats();
  const lastOk = await loadLastOkRun(url, key);
  const sinceMs = lookbackSinceMs(lastOk, nowMs);
  log(`Window since ${new Date(sinceMs).toISOString()} (last ok: ${lastOk || 'none'})`);

  const existing = existingFromRows(await loadExistingCandidates(url, key));
  const sources = enabledSources();
  const stats = {
    sources_scanned: 0,
    sources_failed: 0,
    articles_discovered: 0,
    after_date: 0,
    after_keyword: 0,
    after_duplicate: 0,
    ai_relevant: 0,
    inserted: 0,
    duplicates_skipped: 0,
    ai_skipped_json: 0,
    ai_requests: 0,
    failed_sources: [],
  };

  const keywordHits = [];
  for (const source of sources) {
    if (Date.now() > deadline) {
      log('süre doldu, kalan kaynaklar atlandı');
      break;
    }
    stats.sources_scanned += 1;
    log(`Source: ${source.source_name}`);
    let sourceFailed = false;
    for (const feed of sourceFeeds(source)) {
      if (Date.now() > deadline) break;
      try {
        const { parsed, dated } = await scanFeed(feed.rss_url, sinceMs);
        stats.articles_discovered += parsed;
        stats.after_date += dated.length;
        log(`Found: ${parsed}  in-window: ${dated.length}  bolum=${feed.section || 'diger'}`);
        let kept = 0;
        for (const item of dated) {
          const tagged = { ...item, section_category: feed.section || '' };
          const bucket = resolvePortalCategory(tagged) || 'gundem';
          bumpCategory(catStats, bucket, 'fetched');
          if (!passesKeywordFilter(tagged)) {
            bumpCategory(catStats, bucket, 'dropped');
            continue;
          }
          kept += 1;
          keywordHits.push({
            source_name: source.source_name,
            source_url: source.source_url,
            section_category: feed.section || '',
            ...item,
          });
        }
        log(`After filter: ${kept}`);
      } catch (e) {
        sourceFailed = true;
        log(`FAIL ${source.source_name} ${feed.section || 'gundem'}: ${e.message || e}`);
      }
      await sleep(SOURCE_DELAY_MS);
    }
    if (sourceFailed) {
      stats.sources_failed += 1;
      stats.failed_sources.push(source.source_name);
    }
  }
  stats.after_keyword = keywordHits.length;

  const unique = [];
  for (const item of keywordHits) {
    const canonicalUrl = normalizeUrl(item.articleUrl);
    const hash = contentHash({
      title: item.title,
      canonicalUrl,
      summary: item.summary,
    });
    const dup = isNearDuplicate(existing, {
      canonicalUrl,
      contentHash: hash,
      title: item.title,
    });
    if (dup.hit) {
      stats.duplicates_skipped += 1;
      continue;
    }
    const row = {
      ...item,
      canonicalUrl,
      contentHash: hash,
      titleFingerprint: titleFingerprint(item.title),
    };
    remember(existing, {
      canonicalUrl,
      contentHash: hash,
      title: item.title,
      duplicateGroupId: null,
    });
    unique.push(row);
  }
  stats.after_duplicate = unique.length;

  const pool = pickBalanced(unique, {
    maxPer,
    now: new Date(nowMs),
    dateOf: (it) => it.publishedAt,
  });
  const chosen = new Set(pool);
  for (const item of unique) {
    if (!chosen.has(item)) {
      bumpCategory(catStats, resolvePortalCategory(item) || 'gundem', 'dropped');
    }
  }

  const savePending = async (item, { summary, category, reason, score, importance, affected }) => {
    const portal = category || resolvePortalCategory(item) || 'gundem';
    const payload = {
      source_name: item.source_name,
      source_url: item.source_url,
      article_url: item.articleUrl,
      canonical_url: item.canonicalUrl,
      title: item.title,
      summary: summary || item.summary || '',
      published_at: item.publishedAt,
      image_url: item.imageUrl || '',
      category: portal,
      categories: [portal],
      relevance_score: score,
      importance_level: importance,
      ai_reason: reason,
      affected_users: affected || [],
      content_hash: item.contentHash,
      title_fingerprint: item.titleFingerprint,
      duplicate_group_id: null,
      status: 'pending',
    };
    try {
      const inserted = await insertCandidate(url, key, payload);
      const id = Array.isArray(inserted) ? inserted[0]?.id : inserted?.id;
      if (id) {
        remember(existing, {
          id,
          canonicalUrl: item.canonicalUrl,
          contentHash: item.contentHash,
          title: payload.title,
          duplicateGroupId: id,
        });
      }
      stats.inserted += 1;
      bumpCategory(catStats, portal, 'saved');
      log(`Inserted: ${payload.title.slice(0, 80)}`);
    } catch (e) {
      const msg = String(e.message || e);
      bumpCategory(catStats, portal, 'dropped');
      if (/duplicate|unique|23505/i.test(msg)) {
        stats.duplicates_skipped += 1;
        log('Duplicate skipped (db unique)');
      } else {
        log(`Insert fail: ${msg.slice(0, 200)}`);
      }
    }
  };

  const ready = [];
  const pendingAi = [];
  for (const item of pool) {
    if (resolvePortalCategory(item)) ready.push(item);
    else pendingAi.push(item);
  }
  for (const item of ready) {
    if (Date.now() > deadline + 60 * 1000) break;
    await savePending(item, {
      summary: item.summary,
      category: resolvePortalCategory(item),
      reason: 'keyword',
      score: 60,
      importance: 'informational',
      affected: [],
    });
  }

  let quotaStopped = !aiKey;
  for (let i = 0; i < pendingAi.length; i += batchSize) {
    const chunk = pendingAi.slice(i, i + batchSize);
    if (quotaStopped || Date.now() > deadline) {
      for (const item of chunk) {
        await savePending(item, {
          summary: item.summary,
          category: resolvePortalCategory(item) || 'gundem',
          reason: 'enrich_failed',
          score: 40,
          importance: 'informational',
          affected: [],
        });
      }
      continue;
    }
    try {
      stats.ai_requests += 1;
      const results = await analyzeNewsBatch(
        aiKey,
        chunk.map((item) => ({
          source_name: item.source_name,
          title: item.title,
          summary: item.summary,
        })),
        aiTimeoutMs,
      );
      for (let n = 0; n < chunk.length; n += 1) {
        const ai = results[n];
        const item = chunk[n];
        if (!ai || !ai.is_relevant || ai.importance_level === 'drop' || ai.relevance_score < 50) {
          bumpCategory(catStats, resolvePortalCategory(item) || 'gundem', 'dropped');
          continue;
        }
        stats.ai_relevant += 1;
        await savePending(item, {
          summary: ai.summary || item.summary,
          category: resolvePortalCategory(item) || ai.portal_category || 'gundem',
          reason: ai.reason || 'keyword',
          score: ai.relevance_score,
          importance: ai.importance_level,
          affected: ai.affected_users,
        });
      }
    } catch (e) {
      stats.ai_skipped_json += chunk.length;
      if (isQuotaError(e)) quotaStopped = true;
      log(`AI hata, pending+enrich_failed: ${String(e.message || e).slice(0, 120)}`);
      for (const item of chunk) {
        await savePending(item, {
          summary: item.summary,
          category: resolvePortalCategory(item) || 'gundem',
          reason: 'enrich_failed',
          score: 40,
          importance: 'informational',
          affected: [],
        });
      }
    }
  }

  await insertScanRun(url, key, {
    started_at: new Date(nowMs).toISOString(),
    finished_at: new Date().toISOString(),
    ok: true,
    stats,
  });

  log(`Sources scanned: ${stats.sources_scanned}`);
  log(`Sources failed: ${stats.sources_failed}${stats.failed_sources.length ? ` (${stats.failed_sources.join(', ')})` : ''}`);
  log(`Articles discovered: ${stats.articles_discovered}`);
  log(`After keyword filter: ${stats.after_keyword}`);
  log(`After duplicate filter: ${stats.after_duplicate}`);
  log(`AI relevant: ${stats.ai_relevant}`);
  log(`Inserted as pending: ${stats.inserted}`);
  log(`Duplicates skipped: ${stats.duplicates_skipped}`);
  log(`AI istek: ${stats.ai_requests}`);
  log('--- kategori özeti ---');
  for (const [id, row] of Object.entries(catStats)) {
    log(`${id}: cekilen=${row.fetched} elenen=${row.dropped} kaydedilen=${row.saved}`);
  }
  if (stats.failed_sources.length) log(`hatalı kaynak: ${stats.failed_sources.join(', ')}`);
  return stats;
}

const thisFile = fileURLToPath(import.meta.url);
const invoked = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isMain =
  invoked !== '' && path.normalize(invoked) === path.normalize(thisFile);
if (isMain || process.env.NEWS_SCAN_RUN === '1') {
  runNewsScan().catch((e) => {
    console.error(`[NEWS-SCAN] Fatal: ${e.message || e}`);
    process.exitCode = 1;
  });
}
