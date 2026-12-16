/** Merkezi gazete / ajans RSS listesi. HTML tarama yok.
 * Bölüm adresleri tek tek denenmiş, gerçekten RSS dönenler durur.
 * Çalışan resmi akış bulunamayan kaynak enabled: false.
 */
export const NEWS_SOURCES = [
  {
    source_name: 'Hürriyet',
    source_url: 'https://www.hurriyet.com.tr',
    rss_url: 'https://www.hurriyet.com.tr/rss/gundem',
    search_url: '',
    enabled: true,
    sections: [
      { rss_url: 'https://www.hurriyet.com.tr/rss/spor', section: 'spor' },
      { rss_url: 'https://www.hurriyet.com.tr/rss/egitim', section: 'egitim' },
      { rss_url: 'https://www.hurriyet.com.tr/rss/teknoloji', section: 'teknoloji' },
      { rss_url: 'https://www.hurriyet.com.tr/rss/ekonomi', section: 'ekonomi' },
    ],
  },
  {
    source_name: 'Milliyet',
    source_url: 'https://www.milliyet.com.tr',
    rss_url: 'https://www.milliyet.com.tr/rss/rssNew/gundemRss.xml',
    search_url: '',
    enabled: true,
    sections: [
      { rss_url: 'https://www.milliyet.com.tr/rss/rssNew/sporRss.xml', section: 'spor' },
      { rss_url: 'https://www.milliyet.com.tr/rss/rssNew/saglikRss.xml', section: 'saglik' },
      { rss_url: 'https://www.milliyet.com.tr/rss/rssNew/egitimRss.xml', section: 'egitim' },
      { rss_url: 'https://www.milliyet.com.tr/rss/rssNew/teknolojiRss.xml', section: 'teknoloji' },
      { rss_url: 'https://www.milliyet.com.tr/rss/rssNew/ekonomiRss.xml', section: 'ekonomi' },
      { rss_url: 'https://www.milliyet.com.tr/rss/rssNew/kultursanatRss.xml', section: 'kultur' },
    ],
  },
  {
    source_name: 'Sabah',
    source_url: 'https://www.sabah.com.tr',
    rss_url: 'https://www.sabah.com.tr/rss/gundem.xml',
    search_url: '',
    enabled: true,
    sections: [
      { rss_url: 'https://www.sabah.com.tr/rss/spor.xml', section: 'spor' },
      { rss_url: 'https://www.sabah.com.tr/rss/saglik.xml', section: 'saglik' },
      { rss_url: 'https://www.sabah.com.tr/rss/egitim.xml', section: 'egitim' },
      { rss_url: 'https://www.sabah.com.tr/rss/teknoloji.xml', section: 'teknoloji' },
      { rss_url: 'https://www.sabah.com.tr/rss/ekonomi.xml', section: 'ekonomi' },
      { rss_url: 'https://www.sabah.com.tr/rss/kultur_sanat.xml', section: 'kultur' },
    ],
  },
  {
    source_name: 'Sözcü',
    source_url: 'https://www.sozcu.com.tr',
    rss_url: 'https://www.sozcu.com.tr/rss/gundem.xml',
    search_url: '',
    enabled: true,
    sections: [
      { rss_url: 'https://www.sozcu.com.tr/rss/spor.xml', section: 'spor' },
      { rss_url: 'https://www.sozcu.com.tr/rss/saglik.xml', section: 'saglik' },
      { rss_url: 'https://www.sozcu.com.tr/rss/egitim.xml', section: 'egitim' },
      { rss_url: 'https://www.sozcu.com.tr/rss/teknoloji.xml', section: 'teknoloji' },
      { rss_url: 'https://www.sozcu.com.tr/rss/ekonomi.xml', section: 'ekonomi' },
      { rss_url: 'https://www.sozcu.com.tr/rss/kultur.xml', section: 'kultur' },
    ],
  },
  {
    source_name: 'Habertürk',
    source_url: 'https://www.haberturk.com',
    rss_url: 'https://www.haberturk.com/rss',
    search_url: '',
    enabled: true,
    sections: [
      { rss_url: 'https://www.haberturk.com/rss/spor.xml', section: 'spor' },
      { rss_url: 'https://www.haberturk.com/rss/saglik.xml', section: 'saglik' },
      { rss_url: 'https://www.haberturk.com/rss/teknoloji.xml', section: 'teknoloji' },
      { rss_url: 'https://www.haberturk.com/rss/ekonomi.xml', section: 'ekonomi' },
      { rss_url: 'https://www.haberturk.com/rss/kultur-sanat.xml', section: 'kultur' },
    ],
  },
  {
    source_name: 'CNN Türk',
    source_url: 'https://www.cnnturk.com',
    rss_url: 'https://www.cnnturk.com/feed/rss/all/news',
    search_url: '',
    enabled: true,
    sections: [
      { rss_url: 'https://www.cnnturk.com/feed/rss/spor/news', section: 'spor' },
      { rss_url: 'https://www.cnnturk.com/feed/rss/saglik/news', section: 'saglik' },
      { rss_url: 'https://www.cnnturk.com/feed/rss/egitim/news', section: 'egitim' },
      { rss_url: 'https://www.cnnturk.com/feed/rss/teknoloji/news', section: 'teknoloji' },
      { rss_url: 'https://www.cnnturk.com/feed/rss/ekonomi/news', section: 'ekonomi' },
      { rss_url: 'https://www.cnnturk.com/feed/rss/kultur-sanat/news', section: 'kultur' },
    ],
  },
  {
    source_name: 'NTV',
    source_url: 'https://www.ntv.com.tr',
    rss_url: 'https://www.ntv.com.tr/gundem.rss',
    search_url: '',
    enabled: true,
    sections: [
      { rss_url: 'https://www.ntv.com.tr/saglik.rss', section: 'saglik' },
      { rss_url: 'https://www.ntv.com.tr/egitim.rss', section: 'egitim' },
      { rss_url: 'https://www.ntv.com.tr/teknoloji.rss', section: 'teknoloji' },
      { rss_url: 'https://www.ntv.com.tr/ekonomi.rss', section: 'ekonomi' },
    ],
  },
  {
    source_name: 'TRT Haber',
    source_url: 'https://www.trthaber.com',
    rss_url: 'https://www.trthaber.com/sondakika.rss',
    search_url: '',
    enabled: true,
  },
  {
    source_name: 'Anadolu Ajansı',
    source_url: 'https://www.aa.com.tr',
    rss_url: 'https://www.aa.com.tr/tr/rss/default?cat=guncel',
    search_url: '',
    enabled: true,
    sections: [
      { rss_url: 'https://www.aa.com.tr/tr/rss/default?cat=spor', section: 'spor' },
      { rss_url: 'https://www.aa.com.tr/tr/rss/default?cat=saglik', section: 'saglik' },
      { rss_url: 'https://www.aa.com.tr/tr/rss/default?cat=egitim', section: 'egitim' },
      { rss_url: 'https://www.aa.com.tr/tr/rss/default?cat=bilim-teknoloji', section: 'teknoloji' },
      { rss_url: 'https://www.aa.com.tr/tr/rss/default?cat=ekonomi', section: 'ekonomi' },
      { rss_url: 'https://www.aa.com.tr/tr/rss/default?cat=kultur', section: 'kultur' },
    ],
  },
  {
    source_name: 'DHA',
    source_url: 'https://www.dha.com.tr',
    rss_url: 'https://www.dha.com.tr/rss',
    search_url: '',
    enabled: true,
  },
  {
    source_name: 'Türkiye Gazetesi',
    source_url: 'https://www.turkiyegazetesi.com.tr',
    rss_url: 'https://www.turkiyegazetesi.com.tr/rss',
    search_url: '',
    enabled: true,
  },
  {
    source_name: 'Yeni Şafak',
    source_url: 'https://www.yenisafak.com',
    rss_url: 'https://www.yenisafak.com/rss',
    search_url: '',
    enabled: true,
    sections: [{ rss_url: 'https://www.yenisafak.com/rss?xml=spor', section: 'spor' }],
  },
  {
    source_name: 'Karar',
    source_url: 'https://www.karar.com',
    rss_url: 'https://www.karar.com/rss',
    search_url: '',
    enabled: true,
  },
  {
    source_name: 'Cumhuriyet',
    source_url: 'https://www.cumhuriyet.com.tr',
    rss_url: 'https://www.cumhuriyet.com.tr/rss/son_dakika.xml',
    search_url: '',
    enabled: true,
    sections: [
      { rss_url: 'https://www.cumhuriyet.com.tr/rss/spor.xml', section: 'spor' },
      { rss_url: 'https://www.cumhuriyet.com.tr/rss/saglik.xml', section: 'saglik' },
      { rss_url: 'https://www.cumhuriyet.com.tr/rss/egitim.xml', section: 'egitim' },
      { rss_url: 'https://www.cumhuriyet.com.tr/rss/ekonomi.xml', section: 'ekonomi' },
    ],
  },
  {
    source_name: 'BirGün',
    source_url: 'https://www.birgun.net',
    rss_url: 'https://www.birgun.net/rss',
    search_url: '',
    enabled: true,
  },
  {
    source_name: 'T24',
    source_url: 'https://t24.com.tr',
    rss_url: 'https://t24.com.tr/rss',
    search_url: '',
    enabled: true,
  },
  {
    source_name: 'Gazete Duvar',
    source_url: 'https://www.gazeteduvar.com.tr',
    rss_url: 'https://www.gazeteduvar.com.tr/export/rss',
    search_url: '',
    enabled: true,
  },
  {
    source_name: 'Odatv',
    source_url: 'https://www.odatv.com',
    rss_url: 'https://www.odatv.com/rss.xml',
    search_url: '',
    enabled: true,
  },
  {
    source_name: 'Ensonhaber',
    source_url: 'https://www.ensonhaber.com',
    rss_url: 'https://www.ensonhaber.com/rss/gundem.xml',
    search_url: '',
    enabled: true,
    sections: [
      { rss_url: 'https://www.ensonhaber.com/rss/saglik.xml', section: 'saglik' },
      { rss_url: 'https://www.ensonhaber.com/rss/teknoloji.xml', section: 'teknoloji' },
      { rss_url: 'https://www.ensonhaber.com/rss/ekonomi.xml', section: 'ekonomi' },
    ],
  },
];

const PORTAL_SECTIONS = new Set([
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

export function enabledSources() {
  return NEWS_SOURCES.filter((s) => s.enabled && s.rss_url);
}

export function sourceFeeds(source) {
  if (!source?.enabled || !source.rss_url) return [];
  const feeds = [{ rss_url: source.rss_url, section: 'gundem' }];
  for (const extra of source.sections || []) {
    if (!extra?.rss_url || extra.rss_url === source.rss_url) continue;
    feeds.push({
      rss_url: extra.rss_url,
      section: PORTAL_SECTIONS.has(extra.section) ? extra.section : '',
    });
  }
  return feeds;
}
