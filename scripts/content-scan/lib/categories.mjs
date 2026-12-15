import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'config', 'news_categories.json');

const PORTAL_IDS = new Set([
  'gundem',
  'spor',
  'haklar',
  'saglik',
  'teknoloji',
  'egitim',
  'istihdam',
  'sosyal',
  'kultur',
  'yasam',
]);

const DISABILITY = [
  'engelli',
  'engelsiz',
  'engellilik',
  'ozel gereksinim',
  'otizm',
  'down sendrom',
  'serebral',
  'paralimpi',
  'tekerlekli',
  'ampute',
  'cozger',
  'ekpss',
  'isaret dili',
  'kaynastirma',
  'ozel egitim',
  'protez',
  'ortez',
  'gorme engel',
  'isitme engel',
  'zihinsel',
  'bedensel',
  'ortopedik',
  'epilepsi',
  'nadir hastalik',
  'koklear',
  'evde bakim',
  'sma',
];

let cached;

export function loadNewsCategories() {
  if (cached) return cached;
  cached = JSON.parse(readFileSync(FILE, 'utf8'));
  return cached;
}

export function portalIds() {
  return [...PORTAL_IDS];
}

export function foldLabel(input) {
  return String(input || '')
    .replace(/İ/g, 'i')
    .replace(/I/g, 'ı')
    .replace(/Ş/g, 'ş')
    .replace(/Ğ/g, 'ğ')
    .replace(/Ü/g, 'ü')
    .replace(/Ö/g, 'ö')
    .replace(/Ç/g, 'ç')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

export function titleWords(text) {
  const folded = foldLabel(text).replace(/[^a-z0-9*]+/g, ' ').trim();
  if (!folded) return [];
  return folded.split(/\s+/).filter(Boolean);
}

export function hasPhrase(words, pattern) {
  const tokens = String(pattern || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length || words.length < tokens.length) return false;
  for (let i = 0; i <= words.length - tokens.length; i += 1) {
    let ok = true;
    for (let j = 0; j < tokens.length; j += 1) {
      const pat = tokens[j];
      const word = words[i + j];
      if (pat.endsWith('*')) {
        const prefix = pat.slice(0, -1);
        if (!prefix || !word.startsWith(prefix)) {
          ok = false;
          break;
        }
      } else if (word !== pat) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function rulesFor(id) {
  const cat = (loadNewsCategories().categories || []).find((c) => c.id === id);
  return cat?.title_rules || [];
}

function sporBlocked(words) {
  return (loadNewsCategories().spor_block || []).some((pat) => hasPhrase(words, pat));
}

export function classifyTitle(title) {
  const words = titleWords(title);
  if (!sporBlocked(words) && rulesFor('spor').some((pat) => hasPhrase(words, pat))) {
    return 'spor';
  }
  if (hasPhrase(words, 'vasi')) return 'haklar';
  for (const id of ['istihdam', 'haklar', 'egitim', 'saglik', 'teknoloji', 'sosyal', 'kultur', 'yasam']) {
    if (rulesFor(id).some((pat) => hasPhrase(words, pat))) return id;
  }
  return '';
}

export function hasDisabilitySignal(text) {
  const words = titleWords(text);
  return DISABILITY.some((needle) => {
    if (needle.includes(' ')) return hasPhrase(words, needle);
    if (needle.length <= 3) return hasPhrase(words, needle);
    return words.some((word) => word === needle || word.startsWith(needle));
  });
}

export function blockedByHardDrop(text, title, phrases) {
  const words = titleWords(text);
  const titleHasDisability = hasDisabilitySignal(title || '');
  for (const phrase of phrases || []) {
    const tokens = titleWords(String(phrase).replace(/:/g, ' '));
    const pattern = tokens.join(' ');
    if (!pattern) continue;
    if (pattern === 'mac sonucu' && titleHasDisability) continue;
    if (hasPhrase(words, pattern)) return true;
  }
  return false;
}

export function lacksDisabilityContext(item) {
  const cat = classifyTitle(item.title || '');
  if (!['spor', 'saglik', 'kultur'].includes(cat)) return false;
  const blob = `${item.title || ''} ${item.summary || ''} ${item.raw_snippet || ''}`;
  return !hasDisabilitySignal(blob);
}

export function categoryQueries() {
  const out = [];
  for (const cat of loadNewsCategories().categories || []) {
    for (const q of cat.queries || []) {
      const query = String(q || '').trim();
      if (query) out.push({ id: cat.id, q: query });
    }
  }
  return out;
}

export function resolvePortalCategory(item) {
  const fromTitle = classifyTitle(item?.title || '');
  if (fromTitle) return fromTitle;
  for (const raw of [item?.query_category, item?.section_category, item?.portal_category]) {
    const id = String(raw || '').trim();
    if (PORTAL_IDS.has(id)) return id;
  }
  return '';
}

export function isActionableSupport(item) {
  const words = titleWords(`${item?.title || ''} ${item?.raw_snippet || ''} ${item?.summary || ''}`);
  return ['basvuru', 'hibe', 'burs'].some((pat) => hasPhrase(words, pat));
}

function istanbulDay(ms) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ms);
}

function previousDay(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - 86400000).toISOString().slice(0, 10);
}

export function pickBalanced(items, { maxPer = 8, now = new Date(), dateOf } = {}) {
  const today = istanbulDay(now);
  const yesterday = previousDay(today);
  const buckets = { today: new Map(), yesterday: new Map() };
  const order = (loadNewsCategories().categories || []).map((c) => c.id);
  for (const item of items || []) {
    const raw = dateOf ? dateOf(item) : item.date || item.publishedAt || item.published_at;
    const parsed = Date.parse(String(raw || ''));
    if (!Number.isFinite(parsed)) continue;
    const day = istanbulDay(parsed);
    let slot = '';
    if (day === today) slot = 'today';
    else if (day === yesterday) slot = 'yesterday';
    if (!slot) continue;
    const id = resolvePortalCategory(item) || 'gundem';
    const map = buckets[slot];
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(item);
  }
  const out = [];
  const counts = {};
  const take = (map) => {
    let moved = true;
    while (moved) {
      moved = false;
      for (const id of order) {
        if ((counts[id] || 0) >= maxPer) continue;
        const queue = map.get(id);
        if (!queue || !queue.length) continue;
        out.push(queue.shift());
        counts[id] = (counts[id] || 0) + 1;
        moved = true;
      }
    }
  };
  take(buckets.today);
  take(buckets.yesterday);
  return out;
}

export function emptyCategoryStats() {
  const stats = {};
  for (const id of (loadNewsCategories().categories || []).map((c) => c.id)) {
    stats[id] = { fetched: 0, dropped: 0, saved: 0 };
  }
  return stats;
}

export function bumpCategory(stats, id, field) {
  const key = PORTAL_IDS.has(id) ? id : 'gundem';
  if (!stats[key]) stats[key] = { fetched: 0, dropped: 0, saved: 0 };
  stats[key][field] += 1;
}

export function isQuotaError(err) {
  const status = Number(err?.status || 0);
  const msg = String(err?.message || err || '');
  return status === 429 || /\b429\b|RESOURCE_EXHAUSTED|rate limit|quota/i.test(msg);
}

export function columnNamedInError(msg) {
  const text = String(msg || '');
  const patterns = [
    /Could not find the '([^']+)' column/i,
    /column "([^"]+)"/i,
    /'([A-Za-z_][A-Za-z0-9_]*)' column/i,
  ];
  for (const re of patterns) {
    const hit = text.match(re);
    if (hit) return hit[1];
  }
  return '';
}
