// Mevzuat bekçisi — her sabah Resmî Gazete (bugünkü sayı) ve Aile ve Sosyal
// Hizmetler Bakanlığı (dünkü haber/duyurular) taranır; engelli haklarını
// ilgilendiren bir şey varsa Engelsiz Admin botu ile admine özet gider.
// Bir şey yoksa mesaj atılmaz. Veritabanına yazmaz.
//
// Çalıştırma: collectors/ içinde `npm ci` sonrası
//   node scripts/admin-bot/mevzuat.mjs
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, GEMINI_API_KEY (yoksa AI_API_KEY)
//      DRY_RUN=1 → bota göndermez, konsola yazar.

import { fetchText } from '../../collectors/lib/rss.mjs';
import { extractResmiGazeteListings, RESMI_GAZETE_ORIGIN } from '../../collectors/lib/resmi_gazete.mjs';
import { extractAileEyhgmListings } from '../../collectors/lib/aile_eyhgm.mjs';

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const AI_KEY = (process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '').trim();
const DRY_RUN = process.env.DRY_RUN === '1';
const MAX_ITEMS = 8;
const MODELS = ['gemini-flash-latest', 'gemini-3.8-flash', 'gemini-flash-lite-latest'];

const AILE_LISTINGS = [
  'https://www.aile.gov.tr/eyhgm/haberler',
  'https://www.aile.gov.tr/eyhgm/duyurular',
  'https://www.aile.gov.tr/duyurular',
];

function istanbulYmd(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}
function shiftYmd(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function pageText(html) {
  return String(html || '')
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|h[1-6]|li|div|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

async function gemini(prompt) {
  let lastErr;
  for (const model of MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(AI_KEY)}`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.1, maxOutputTokens: 1500, responseMimeType: 'application/json' },
          }),
          signal: AbortSignal.timeout(45_000),
        },
      );
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error?.message || `Gemini ${res.status}`);
      const text = (j?.candidates?.[0]?.content?.parts || []).map((p) => p.text).filter(Boolean).join('\n');
      const s = text.indexOf('{');
      const e = text.lastIndexOf('}');
      return JSON.parse(text.slice(s, e + 1));
    } catch (err) {
      lastErr = err;
      console.warn(`[gemini] ${model}: ${err.message}`);
    }
  }
  throw lastErr || new Error('Gemini yanıt vermedi');
}

async function analyze(item) {
  let text = item.summary || '';
  try {
    const html = await fetchText(item.sourceUrl, { timeoutMs: 20000, maxBytes: 400_000, accept: 'text/html' });
    text = pageText(html).slice(0, 14_000);
  } catch (err) {
    console.warn(`[sayfa] ${item.sourceUrl}: ${err.message}`);
  }
  return gemini(`Sen Türkiye'de engelli hakları mevzuatını izleyen bir uzmansın.
Aşağıdaki resmî metin, özel gereksinimli bireylerin ve ailelerinin HAKLARINI, ÖDEMELERİNİ, MUAFİYETLERİNİ, BAŞVURU ŞARTLARINI veya SAĞLIK/EĞİTİM/İSTİHDAM desteklerini değiştiriyor ya da yeni bir hak/destek getiriyor mu?
Sadece tören, ziyaret, etkinlik, genel açıklama ise relevant=false.

Kurallar:
- Yalnız metinde açıkça yazan bilgileri kullan. Rakam, oran, tarih metinde yoksa boş bırak; asla tahmin etme.
- "Engelli çocuk" yerine "özel gereksinimli çocuk" de.
- Kısa ve sade Türkçe.

Kaynak: ${item.source}
Başlık: ${item.title}
Link: ${item.sourceUrl}
Metin:
${text}

Yalnız JSON:
{"relevant":true|false,
 "baslik":"en fazla 90 karakter",
 "ne_degisti":"1-3 cümle",
 "kimleri_etkiler":"kısa",
 "yururluk":"metinde yazıyorsa tarih, yoksa boş",
 "rakamlar":"metindeki önemli tutar/oranlar aynen, yoksa boş",
 "uygulama_bolumu":"Hak Dosyası | Destek Sorgulama | Tanıdan Sonra | Engelsiz Kariyer | Yok",
 "icerik_fikri":"Instagram için tek cümlelik karusel fikri (rakam uydurma)"}`);
}

async function notify(text) {
  if (DRY_RUN) {
    console.log('--- DRY_RUN mesajı ---\n' + text);
    return;
  }
  const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-bot`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${SERVICE_KEY}`,
      apikey: SERVICE_KEY,
    },
    body: JSON.stringify({ action: 'notify', text }),
  });
  const out = await res.text();
  if (!res.ok) throw new Error(`admin-bot ${res.status}: ${out.slice(0, 200)}`);
}

async function collect() {
  const today = istanbulYmd();
  const yesterday = shiftYmd(today, -1);
  const items = [];

  // Resmî Gazete: yalnız bugünkü sayı (gece yarısı yayımlanır).
  try {
    const html = await fetchText(`${RESMI_GAZETE_ORIGIN}/`, { timeoutMs: 20000, maxBytes: 400_000, accept: 'text/html' });
    const compact = today.replace(/-/g, '');
    for (const it of extractResmiGazeteListings(html, `${RESMI_GAZETE_ORIGIN}/`, { limit: 30 })) {
      if (it.sourceUrl.includes(compact)) items.push({ ...it, source: 'Resmî Gazete' });
    }
  } catch (err) {
    console.warn(`[resmi gazete] ${err.message}`);
  }

  // Aile ve Sosyal Hizmetler Bakanlığı: dün yayımlananlar (her gün bir kez, tekrar yok).
  const seen = new Set();
  for (const url of AILE_LISTINGS) {
    try {
      const html = await fetchText(url, { timeoutMs: 20000, maxBytes: 400_000, accept: 'text/html' });
      for (const it of extractAileEyhgmListings(html, url, { limit: 30 })) {
        if (seen.has(it.sourceUrl)) continue;
        seen.add(it.sourceUrl);
        if (String(it.publishedAt || '').slice(0, 10) === yesterday) {
          items.push({ ...it, source: 'Aile ve Sosyal Hizmetler Bakanlığı' });
        }
      }
    } catch (err) {
      console.warn(`[aile] ${url}: ${err.message}`);
    }
  }
  return { today, items: items.slice(0, MAX_ITEMS) };
}

async function main() {
  if (!AI_KEY) throw new Error('GEMINI_API_KEY yok');
  if (!DRY_RUN && (!SUPABASE_URL || !SERVICE_KEY)) throw new Error('SUPABASE_URL / SERVICE_ROLE_KEY yok');

  const { today, items } = await collect();
  console.log(`Aday: ${items.length}`);
  const found = [];
  for (const it of items) {
    try {
      const a = await analyze(it);
      console.log(`- ${a?.relevant ? 'İLGİLİ' : 'geç'}: ${it.title}`);
      if (a?.relevant) found.push({ it, a });
    } catch (err) {
      console.warn(`[analiz] ${it.title}: ${err.message}`);
    }
  }
  if (!found.length) {
    console.log('İlgili değişiklik yok — mesaj gönderilmedi.');
    return;
  }

  const [y, m, d] = today.split('-');
  let msg = `📜 <b>Mevzuat bekçisi — ${d}.${m}.${y}</b>\n${found.length} gelişme var.\n`;
  for (const { it, a } of found) {
    msg += `\n━━━━━━━━━━\n<b>${esc(a.baslik || it.title)}</b>\n`;
    msg += `🏛 ${esc(it.source)}\n`;
    if (a.ne_degisti) msg += `📝 ${esc(a.ne_degisti)}\n`;
    if (a.kimleri_etkiler) msg += `👥 ${esc(a.kimleri_etkiler)}\n`;
    if (a.rakamlar) msg += `💰 ${esc(a.rakamlar)}\n`;
    if (a.yururluk) msg += `📅 Yürürlük: ${esc(a.yururluk)}\n`;
    if (a.uygulama_bolumu && a.uygulama_bolumu !== 'Yok') msg += `📱 Güncellenecek bölüm: ${esc(a.uygulama_bolumu)}\n`;
    if (a.icerik_fikri) msg += `💡 İçerik fikri: ${esc(a.icerik_fikri)}\n`;
    msg += `🔗 <a href="${esc(it.sourceUrl)}">Resmî metin</a>\n`;
  }
  msg += `\n⚠️ Özetler yapay zekâ ile hazırlandı. Rakamları paylaşmadan önce resmî metinden teyit et.`;
  await notify(msg);
  console.log('Admin\'e gönderildi.');
}

main().catch(async (err) => {
  console.error(err);
  try {
    await notify(`⚠️ Mevzuat bekçisi bugün çalışamadı: ${esc(err.message).slice(0, 300)}`);
  } catch { /* yut */ }
  process.exit(1);
});
