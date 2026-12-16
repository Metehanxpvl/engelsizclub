import { isActionableSupport, resolvePortalCategory } from './categories.mjs';

const SUB_TO_USEFUL = {
  burs: 'burs',
  hibe: 'firsat',
  istihdam: 'istihdam',
  egitim: 'egitim',
  saglik: 'destek',
  mevzuat: 'hak',
  etkinlik: 'firsat',
  tedavi: 'destek',
  cihaz: 'destek',
};

const NEWS_CATEGORY = {
  haber: 'Haber',
  firsat: 'Fırsat',
  destek: 'Destek',
  bilim: 'Bilim',
  burs: 'Burs',
  hibe: 'Hibe',
  istihdam: 'İstihdam',
  egitim: 'Eğitim',
  saglik: 'Sağlık',
  mevzuat: 'Mevzuat',
  etkinlik: 'Etkinlik',
  tedavi: 'Sağlık',
  cihaz: 'Cihaz',
};

export function heuristicCategory(item) {
  const hay = `${item.title || ''} ${item.raw_snippet || ''} ${item.summary || ''}`.toLowerCase();
  if (item.group === 'science' || item.kind === 'science') return 'bilim';
  if (/(burs|hibe|başvuru|basvuru|son tarih|deadline)/i.test(hay)) return 'firsat';
  if (/(maaş|maas|aylık|aylik|yardım|yardim|mevzuat|hakk|ötv|otv|bakım|bakim)/i.test(hay)) {
    return 'destek';
  }
  return 'haber';
}

function isScience(item, category) {
  return category === 'bilim' || item.group === 'science' || item.kind === 'science';
}

export function routeRecord(item) {
  const explicit = String(item.category || '').toLowerCase();
  const sub = String(item.subcategory || '').toLowerCase();
  const category = explicit || heuristicCategory(item);
  if (isScience(item, category)) {
    return { table: 'scientific_researches', category: 'bilim', usefulCategory: null };
  }
  // Burs / hibe / başvuru → Fırsatlar (useful_content); haber halkalarına düşmesin.
  if (isActionableSupport(item) && explicit !== 'bilim') {
    return {
      table: 'useful_content',
      category: 'firsat',
      usefulCategory: SUB_TO_USEFUL[sub] || 'firsat',
    };
  }
  const opportunity =
    explicit === 'firsat' ||
    explicit === 'destek' ||
    ['burs', 'hibe', 'mevzuat', 'etkinlik'].includes(sub);
  if (opportunity && (explicit === 'firsat' || sub === 'burs' || sub === 'hibe' || sub === 'etkinlik')) {
    return {
      table: 'useful_content',
      category: 'firsat',
      usefulCategory: SUB_TO_USEFUL[sub] || 'firsat',
    };
  }
  if (opportunity) {
    return {
      table: 'useful_content',
      category: 'destek',
      usefulCategory: SUB_TO_USEFUL[sub] || (sub === 'mevzuat' ? 'hak' : 'destek'),
    };
  }
  const portal = resolvePortalCategory(item) || 'gundem';
  return { table: 'news_candidates', category: portal, usefulCategory: null };
}

export function newsCategoryLabel(item) {
  const key = String(item.subcategory || item.category || 'haber').toLowerCase();
  return NEWS_CATEGORY[key] || 'Diğer';
}

export function usefulRowCategory(item, routed) {
  return routed.usefulCategory || 'diger';
}
