// Engelsiz Admin — Mevzuat bekçisi.
//
// Resmî Gazete'yi, Aile ve Sosyal Hizmetler Bakanlığı duyurularını ve ek resmî kaynakları (SGK, İŞKUR,
// MEB Özel Eğitim, ÖSYM, Gelir İdaresi, Sağlık Bakanlığı) tarar; teklif/taslak ile yürürlükteki düzenlemeyi
// ayırır, son başvuru tarihini takip-bot'a yazar;
// engelli haklarını ilgilendiren bir şey varsa admine Telegram'dan yazar.
//
// Çağrılar (x-story-key başlığıyla):
//   { action: "scan" }                 pg_cron, her gün 04:30 UTC (07:30 TR); yeni bir şey yoksa sessiz
//   { action: "scan", manual: true }   admin-bot: /mevzuat ya da "📜 Mevzuat tara"; her durumda cevap verir
//   { action: "probe", days? }         kaynaklar okunuyor mu (mesaj atmaz); days: ["2026-12-03"] gibi
//
// Resmî Gazete Asya'dan cevap vermediği için iş Frankfurt bölgesinde çalıştırılır.
// Deploy: npx supabase functions deploy mevzuat-bot --no-verify-jwt --project-ref qycrkqwqrysypvqaipqn

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { aiFetch } from "./sayac.ts";
import { isDisabilityOpportunity } from "https://raw.githubusercontent.com/Metehanxpvl/engelsizclub/37f9aa8a235b765d57e47c88a5295b46755de6ef/collectors/lib/hash.mjs";

// deno-lint-ignore no-explicit-any
type Any = any;
const env = (k: string) => (Deno.env.get(k) ?? "").trim();
const TOKEN = env("ADMIN_BOT_TOKEN");
const ADMIN_CHAT_ID = env("ADMIN_CHAT_ID") || "5578986711";
const GEMINI_KEY = env("GEMINI_API_KEY") || env("AI_API_KEY");
const SUPABASE_URL = env("SUPABASE_URL").replace(/\/$/, "");
const REGION = "eu-central-1";
const DAYS = 3; // bugün + önceki 2 gün; kaçan gün kalmasın
const MAX_ITEMS = 10;
const RG = "https://www.resmigazete.gov.tr";
const AILE = [
  "https://www.aile.gov.tr/eyhgm/haberler",
  "https://www.aile.gov.tr/eyhgm/duyurular",
  "https://www.aile.gov.tr/duyurular",
];
const UA = "EngelsizClubContentCollector/1.0 (+https://engelsizclub.com)";
/** Ek resmî kaynaklar (duyuru/haber listeleri). Sayfa yapıları farklı olduğu için genel bağlantı okuyucuyla
 *  taranır: aynı kurumun anahtar kelimeli bağlantıları alınır, daha önce görülenler atlanır. Bir kaynağın
 *  ilk taramasında mevcut bağlantılar yalnız "görüldü" sayılır (eski duyurular bildirilmez).
 *  Liste bot_state.mevzuat_kaynaklar ile değiştirilebilir. */
const EK_KAYNAKLAR: { ad: string; url: string }[] = [
  { ad: "SGK", url: "https://www.sgk.gov.tr/Duyuru" },
  { ad: "İŞKUR", url: "https://www.iskur.gov.tr/duyurular/" },
  { ad: "MEB Özel Eğitim", url: "https://orgm.meb.gov.tr/" },
  { ad: "ÖSYM", url: "https://www.osym.gov.tr/" },
  { ad: "Gelir İdaresi", url: "https://www.gib.gov.tr/duyurular" },
  { ad: "Sağlık Bakanlığı", url: "https://www.saglik.gov.tr/" },
];
const EK_ANAHTAR = /engelli|özel gereksinim|ozel gereksinim|özel eğitim|ozel egitim|ekpss|evde bakım|evde bakim|ötv|otv|bakım ücreti|bakim ucreti|çözger|cozger|sağlık kurulu|rehabilitasyon|tekerlekli|ortez|protez|medikal|refakat|bep\b|ram\b|kaynaştırma|kaynastirma|engel oranı|malul|vergi indirimi/i;

/** Başlığında "engelli" geçmediği halde içinde engelli haklarını ilgilendiren madde olabilen düzenlemeler:
 *  SUT, ÖTV, Vergi Usul Kanunu tebliğleri, evde sağlık, torba kanunlar. Bunlarda metnin içine bakılır (genis: true). */
const sade = (s: string) =>
  s.toLocaleLowerCase("tr").replace(/süt/g, "s_t").replace(/[çğıöşüâîû]/g, (c) => "cgiosuaiu"["çğıöşüâîû".indexOf(c)]).replace(/\s+/g, " ");
const SUT_BASLIK = /saglik uygulama teblig|\bsut\b/;
const GENIS_BASLIK = /saglik uygulama teblig|\bsut\b|ozel tuketim vergisi|vergi usul kanunu|evde saglik|bazi kanun/;
const GENIS_METIN = /engelli|engellilik|özel gereksinim|özel eğitim|tekerlekli|ortez|protez|rehabilitasyon|işitme cihaz|evde bakım|evde sağlık|malul|yeniden değerleme oran/gi;
/** Uzun metinde baş kısım + anahtar kelimelerin çevresi; torba kanunda gizli madde kesilip kaybolmasın. */
function genisMetin(t: string, max = 14_000) {
  if (t.length <= max) return t;
  let out = t.slice(0, 3000);
  let son = 3000;
  for (const m of t.matchAll(GENIS_METIN)) {
    if (m.index! < son) continue;
    const bas = Math.max(son, m.index! - 500);
    son = Math.min(t.length, m.index! + 900);
    out += `\n[...]\n${t.slice(bas, son)}`;
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}

const KEY = TOKEN
  ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("engelsiz-story:" + TOKEN)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48)
  : "";
const db = () => createClient(SUPABASE_URL, env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
const esc = (s: Any) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function say(text: string, extra: Record<string, unknown> = {}) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: ADMIN_CHAT_ID, text, parse_mode: "HTML", disable_web_page_preview: true, ...extra }),
  });
  const ok = (await r.json().catch(() => ({})))?.ok;
  if (!ok) console.error("telegram", r.status);
  return !!ok;
}
async function getState(key: string): Promise<Any> {
  const { data } = await db().from("bot_state").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}
async function setState(key: string, value: unknown) {
  await db().from("bot_state").upsert({ key, value, updated_at: new Date().toISOString() });
}

const ymd = (back = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(Date.now() - back * 86400_000));
const tr = (d: string) => d.split("-").reverse().join(".");

async function page(url: string, ms = 25_000): Promise<string> {
  const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const bin = new Uint8Array(await r.arrayBuffer());
  const head = new TextDecoder("latin1").decode(bin.subarray(0, 3000)) + (r.headers.get("content-type") ?? "");
  // Bakanlık sayfası Türkçe harfleri &#x131; biçiminde yazıyor; işaretleme karakterleri hariç çöz.
  return new TextDecoder(/windows-1254|iso-8859-9/i.test(head) ? "windows-1254" : "utf-8").decode(bin)
    .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (m, h, d) => {
      const c = h ? parseInt(h, 16) : Number(d);
      return [34, 38, 39, 60, 62].includes(c) || !(c > 0 && c < 0x110000) ? m : String.fromCodePoint(c);
    });
}
const AYLAR = ["ocak", "şubat", "mart", "nisan", "mayıs", "haziran", "temmuz", "ağustos", "eylül", "ekim", "kasım", "aralık"];
/** Bakanlık haber/duyuru kartları: yalnız üzerinde tarih yazan kartlar (yan menü tekrarları elenir). */
function aileCards(html: string, base: string) {
  const out: Any[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href="(\/(?:eyhgm\/)?(?:haberler|duyurular)\/[^"\/]+\/?)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const a = m[2].match(/class="card-date"[^>]*>\s*(\d{2})\.(\d{2})\.(\d{4})/);
    const b = m[2].match(/class="day"[^>]*>\s*(\d{1,2})[\s\S]*?class="moon"[^>]*>\s*([^<\s]+)[\s\S]*?class="year"[^>]*>\s*(\d{4})/);
    const ay = b ? AYLAR.indexOf(b[2].toLocaleLowerCase("tr")) + 1 : 0;
    const date = a ? `${a[3]}-${a[2]}-${a[1]}` : ay ? `${b![3]}-${String(ay).padStart(2, "0")}-${b![1].padStart(2, "0")}` : "";
    const title = pageText(m[0].match(/\btitle="([^"]*)"/)?.[1] ?? m[2]).replace(/\s+/g, " ");
    if (date && title) out.push({ title, date, summary: "", sourceUrl: new URL(m[1], base).href });
  }
  return out;
}
/** Resmî Gazete fihristi: günün bütün maddeleri (htm ve pdf; genelgeler çoğu zaman pdf). */
function rgItems(html: string, base: string) {
  const out: Any[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']*\/?eskiler\/\d{4}\/\d{2}\/(\d{4})(\d{2})(\d{2})-[\w-]+\.(?:html?|pdf))["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const title = pageText(m[5]).replace(/\s+/g, " ").replace(/^[–—\-•\s]+/, "").slice(0, 300);
    if (title.length >= 8) out.push({ title, date: `${m[2]}-${m[3]}-${m[4]}`, summary: "", sourceUrl: new URL(m[1], base).href });
  }
  return out;
}
function pageText(html: string) {
  return html
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|h[1-6]|li|div|tr)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}

/** Ek kaynaktaki anahtar kelimeli bağlantılar (aynı kurum alan adı). */
function ekBaglantilar(html: string, base: string, sut = false) {
  const host = new URL(base).hostname.replace(/^www\./, "");
  const out = new Map<string, Any>();
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u: URL;
    try { u = new URL(m[1], base); } catch { continue; }
    if (!u.hostname.replace(/^www\./, "").endsWith(host) || !/^https?:$/.test(u.protocol)) continue;
    const title = pageText(m[2]).replace(/\s+/g, " ").trim() || pageText(m[0].match(/\btitle=["']([^"']*)["']/)?.[1] ?? "");
    const slug = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "").replace(/[-_]/g, " ");
    const normal = EK_ANAHTAR.test(`${title} ${slug}`);
    const genis = !normal && sut && SUT_BASLIK.test(sade(`${title} ${slug}`));
    if (title.length < 10 || !(normal || genis)) continue;
    const tarih = u.pathname.match(/(20\d{2})-(\d{2})-(\d{2})/) ?? title.match(/(\d{2})\.(\d{2})\.(20\d{2})/);
    const date = tarih ? (tarih[1].length === 4 ? `${tarih[1]}-${tarih[2]}-${tarih[3]}` : `${tarih[3]}-${tarih[2]}-${tarih[1]}`) : ymd(0);
    out.set(u.href, { title: title.slice(0, 300), date, summary: "", sourceUrl: u.href, ...(genis ? { genis } : {}) });
  }
  return [...out.values()];
}

async function collect(days = Array.from({ length: DAYS }, (_, i) => ymd(i))) {
  const items = new Map<string, Any>();
  const failed: string[] = [];
  const raw: string[] = []; // o günlerin bütün Resmî Gazete başlıkları (yalnız probe için)
  const ekHata: string[] = []; // ek kaynaklar ayrı raporlanır; otomatik taramada uyarı mesajı tetiklemez
  let rgOk = 0, cards = 0;
  const ekGoruldu = new Set<string>((await getState("mevzuat_ek_goruldu"))?.urls ?? []);
  const ekBaz = new Set<string>((await getState("mevzuat_ek_goruldu"))?.baz ?? []);
  const ekYeniGoruldu: string[] = [];
  const ekBazYeni: string[] = [];
  const ekListe: { ad: string; url: string }[] = (await getState("mevzuat_kaynaklar"))?.list ?? EK_KAYNAKLAR;
  await Promise.all([
    ...days.map(async (d) => {
      const url = d === ymd(0) ? `${RG}/` : `${RG}/${tr(d)}`;
      try {
        const html = await page(url);
        const all = rgItems(html, url);
        if (all.some((x) => x.date === d)) rgOk++;
        else if (!html.includes("fihrist")) throw new Error("fihrist bulunamadı");
        raw.push(...all.filter((x) => x.date === d).map((x) => x.title));
        for (const it of all) {
          if (it.date !== d) continue;
          if (isDisabilityOpportunity(it.title)) items.set(it.sourceUrl, { ...it, source: "Resmî Gazete" });
          else if (GENIS_BASLIK.test(sade(it.title))) items.set(it.sourceUrl, { ...it, source: "Resmî Gazete", genis: true });
        }
      } catch (e) {
        failed.push(`Resmî Gazete ${tr(d)}`);
        console.error("rg", d, String(e).slice(0, 120));
      }
    }),
    ...AILE.map(async (url) => {
      try {
        const html = await page(url);
        const all = aileCards(html, url);
        if (!all.length) throw new Error("kart bulunamadı"); // sayfa yapısı değişirse sessiz kalma
        cards += all.length;
        for (const it of all) {
          if (days.includes(it.date) && isDisabilityOpportunity(`${it.title} ${it.sourceUrl.replace(/\/$/, "").split("/").pop()!.replace(/-/g, " ")}`)) {
            items.set(it.sourceUrl, { ...it, source: "Aile ve Sosyal Hizmetler Bakanlığı" });
          }
        }
      } catch (e) {
        failed.push(url.replace("https://www.", ""));
        console.error("aile", url, String(e).slice(0, 120));
      }
    }),
    ...ekListe.map(async (k) => {
      try {
        const html = await page(k.url, 20_000);
        const all = ekBaglantilar(html, k.url, k.ad === "SGK");
        const ilk = !ekBaz.has(k.url);
        for (const it of all) {
          if (ekGoruldu.has(it.sourceUrl)) continue;
          ekYeniGoruldu.push(it.sourceUrl);
          if (!ilk) items.set(it.sourceUrl, { ...it, source: k.ad });
        }
        if (ilk) ekBazYeni.push(k.url);
      } catch (e) {
        ekHata.push(k.ad);
        console.error("ek", k.ad, String(e).slice(0, 120));
      }
    }),
  ]);
  if (ekYeniGoruldu.length || ekBazYeni.length) {
    await setState("mevzuat_ek_goruldu", { urls: [...ekGoruldu, ...ekYeniGoruldu].slice(-1500), baz: [...ekBaz, ...ekBazYeni] });
  }
  const list = [...items.values()].sort((a, b) => b.date.localeCompare(a.date));
  return { list, failed, rgOk, cards, raw, days, ekHata, ekSay: ekListe.length };
}

/** Ücretsiz kotası ayrı olan modeller sırayla denenir; iyiler önce. */
let modelList: string[] | null = null;
async function models(): Promise<string[]> {
  if (modelList) return modelList;
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${encodeURIComponent(GEMINI_KEY)}`, { signal: AbortSignal.timeout(8000) });
    const found = ((await r.json())?.models ?? [])
      .filter((m: Any) => (m.supportedGenerationMethods ?? []).includes("generateContent"))
      .map((m: Any) => String(m.name).replace("models/", ""))
      .map((n: string) => ({ n, m: n.match(/^gemini-(\d+(?:\.\d+)?)-flash(-lite)?(-preview)?$/) }))
      .filter((x: Any) => x.m && Number(x.m[1]) >= 2.5 && x.n !== "gemini-3.6-flash")
      .sort((a: Any, b: Any) => (a.m[2] ? 1 : 0) - (b.m[2] ? 1 : 0) || Number(b.m[1]) - Number(a.m[1]))
      .map((x: Any) => x.n);
    if (found.length) return (modelList = found);
  } catch { /* yedek liste */ }
  return ["gemini-flash-latest", "gemini-3.8-flash", "gemini-flash-lite-latest"];
}
const full = new Set<string>(); // bu taramada kotası dolu çıkanlar

async function analyze(it: Any, deadline: number): Promise<Any> {
  let text = it.summary || "";
  let pdf = "";
  try {
    if (/\.pdf$/i.test(it.sourceUrl)) {
      const r = await fetch(it.sourceUrl, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(25_000) });
      const bin = new Uint8Array(await r.arrayBuffer());
      if (!r.ok || bin.length > 8_000_000) throw new Error(`pdf ${r.status} ${bin.length}`);
      let b = "";
      for (let i = 0; i < bin.length; i += 0x8000) b += String.fromCharCode(...bin.subarray(i, i + 0x8000));
      pdf = btoa(b);
      text = "(ekteki PDF)";
    } else {
      const tam = pageText(await page(it.sourceUrl, 20_000));
      text = (it.genis ? genisMetin(tam) : tam.slice(0, 14_000)) || text;
    }
  } catch (e) {
    console.error("sayfa", it.sourceUrl, String(e).slice(0, 100));
  }
  const prompt = `Sen Türkiye'de engelli hakları mevzuatını izleyen bir uzmansın.
Aşağıdaki resmî metin, özel gereksinimli bireylerin ve ailelerinin HAKLARINI, ÖDEMELERİNİ, MUAFİYETLERİNİ, BAŞVURU ŞARTLARINI veya SAĞLIK/EĞİTİM/İSTİHDAM desteklerini değiştiriyor ya da yeni bir hak/destek getiriyor mu?
Sadece tören, ziyaret, etkinlik, genel açıklama ise relevant=false.

Kurallar:
- Yalnız metinde açıkça yazan bilgileri kullan. Rakam, oran, tarih metinde yoksa boş bırak; asla tahmin etme.
- Kanun teklifini, taslağı ya da açıklamayı yürürlüğe girmiş düzenleme gibi yazma.
- "Engelli çocuk" yerine "özel gereksinimli çocuk" de.
- Kısa ve sade Türkçe.${it.genis ? `
- Bu genel bir düzenleme; başlığında engelli geçmiyor. Metinde engelli bireyleri ya da ailelerini doğrudan etkileyen bir madde (engelliye özel hüküm, ÖTV istisnası, tekerlekli sandalye/ortez/protez/işitme cihazı ödemesi, rehabilitasyon, evde sağlık/bakım, yeniden değerleme oranı) varsa relevant=true de ve YALNIZ o maddeyi anlat; yoksa relevant=false.
- Metin uzunsa ilgili bölümleri [...] ile ayrılmış olarak verilmiştir.` : ""}

Kaynak: ${it.source}
Başlık: ${it.title}
Link: ${it.sourceUrl}
Metin:
${text}

Yalnız JSON:
{"relevant":true|false,
 "baslik":"en fazla 90 karakter",
 "ne_degisti":"1-3 cümle",
 "kimleri_etkiler":"kısa",
 "yururluk":"metinde yazıyorsa tarih, yoksa boş",
 "durum":"yururlukte | teklif_taslak | duyuru | bilinmiyor (kanun teklifi, taslak ya da görüşe açılan metin ise teklif_taslak; Resmî Gazete'de yayımlanan düzenleme ise yururlukte)",
 "eski_duzenleme":"metinde önceki hal yazıyorsa kısaca, yoksa boş",
 "yeni_duzenleme":"yeni hal kısaca, yoksa boş",
 "rakamlar":"metindeki önemli tutar/oranlar aynen, yoksa boş",
 "basvuru_sartlari":"metinde yazıyorsa kısa, yoksa boş",
 "gerekli_belgeler":"metinde yazıyorsa kısa, yoksa boş",
 "basvuru_linki":"metinde açıkça geçen başvuru adresi (https ile), yoksa boş",
 "son_basvuru":"metinde son başvuru tarihi yazıyorsa YYYY-AA-GG, yoksa boş",
 "uygulama_bolumu":"Hak Dosyası | Destek Sorgulama | Tanıdan Sonra | Engelsiz Kariyer | Yok",
 "icerik_fikri":"Instagram için tek cümlelik karusel fikri (rakam uydurma)"}`;
  for (const model of await models()) {
    const left = deadline - Date.now();
    if (left < 4000) break;
    if (full.has(model)) continue;
    try {
      const res = await aiFetch("mevzuat-bot", model, `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(Math.min(30_000, left)),
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [...(pdf ? [{ inlineData: { mimeType: "application/pdf", data: pdf } }] : []), { text: prompt }] }],
            generationConfig: { temperature: 0.1, maxOutputTokens: 6000, responseMimeType: "application/json" },
          }),
        },
      );
      const j = await res.json().catch(() => ({}));
      if (res.status === 429) full.add(model);
      if (!res.ok) throw new Error(`${res.status} ${j?.error?.message ?? ""}`);
      const t = (j?.candidates?.[0]?.content?.parts ?? []).map((p: Any) => p.text ?? "").join("");
      return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
    } catch (e) {
      console.error("gemini", model, String(e).slice(0, 120));
    }
  }
  return null; // özetlenemedi: başlık + link olarak iletilir, kaybolmaz
}

async function scan(manual: boolean) {
  const last = await getState("mevzuat_run");
  if (last?.running && Date.now() - Number(last.at) < 4 * 60_000) {
    if (manual) await say("⏳ Mevzuat taraması zaten sürüyor, birazdan sonucu yazarım.");
    return;
  }
  await setState("mevzuat_run", { running: true, at: Date.now() });
  try {
    if (manual) await say("🔍 Resmî Gazete, Aile Bakanlığı, SGK, İŞKUR, MEB, ÖSYM, Gelir İdaresi ve Sağlık Bakanlığı'na bakıyorum, 1-2 dakika sürebilir…");
    const deadline = Date.now() + 110_000;
    full.clear();
    const { list, failed, days, ekHata, ekSay } = await collect();
    const seen = new Set<string>((await getState("mevzuat_seen"))?.urls ?? []);
    const fresh = list.filter((i) => !seen.has(i.sourceUrl));
    const range = `${tr(days[DAYS - 1])} – ${tr(days[0])}`;
    const found: string[] = [];
    const yeniler: Any[] = []; // içerik üretimi için saklanır (bot_state.mevzuat_bulunan)
    for (const it of fresh.slice(0, MAX_ITEMS)) {
      const a = await analyze(it, deadline);
      if (a && !a.relevant) { seen.add(it.sourceUrl); continue; }
      let m = `━━━━━━━━━━\n<b>${esc(a?.baslik || it.title)}</b>\n🏛 ${esc(it.source)} · ${tr(it.date)}\n`;
      if (a) {
        const DURUM: Record<string, string> = { yururlukte: "✅ Yürürlükte (resmî düzenleme)", teklif_taslak: "📝 TEKLİF / TASLAK — henüz yürürlükte değil", duyuru: "📣 Kurum duyurusu" };
        if (DURUM[a.durum]) m += `${DURUM[a.durum]}\n`;
        if (a.ne_degisti) m += `📝 ${esc(a.ne_degisti)}\n`;
        if (a.eski_duzenleme || a.yeni_duzenleme) m += `↔️ Eski: ${esc(a.eski_duzenleme || "metinde yok")}\n   Yeni: ${esc(a.yeni_duzenleme || "metinde yok")}\n`;
        if (a.kimleri_etkiler) m += `👥 ${esc(a.kimleri_etkiler)}\n`;
        if (a.rakamlar) m += `💰 ${esc(a.rakamlar)}\n`;
        if (a.yururluk) m += `📅 Yürürlük: ${esc(a.yururluk)}\n`;
        if (a.basvuru_sartlari) m += `📋 Şartlar: ${esc(a.basvuru_sartlari)}\n`;
        if (a.gerekli_belgeler) m += `📎 Belgeler: ${esc(a.gerekli_belgeler)}\n`;
        if (/^https?:\/\//.test(a.basvuru_linki ?? "")) m += `🖊 <a href="${esc(a.basvuru_linki)}">Başvuru</a>\n`;
        if (/^\d{4}-\d{2}-\d{2}$/.test(a.son_basvuru ?? "") && a.son_basvuru >= ymd(0)) {
          m += `⏳ Son başvuru: ${tr(a.son_basvuru)} (🗓️ Başvuru Takibi'ne eklendi, 30/7/3/1 gün kala hatırlatırım)\n`;
          await fetch(`${SUPABASE_URL}/functions/v1/takip-bot`, {
            method: "POST", headers: { "Content-Type": "application/json", "x-story-key": KEY },
            body: JSON.stringify({ action: "basvuru_ekle", baslik: a.baslik || it.title, son_tarih: a.son_basvuru, link: /^https?:\/\//.test(a.basvuru_linki ?? "") ? a.basvuru_linki : it.sourceUrl, kaynak: it.source, ref: `mv:${it.sourceUrl}`.slice(0, 300) }),
          }).catch((e) => console.error("takip", String(e).slice(0, 80)));
        }
        if (a.uygulama_bolumu && a.uygulama_bolumu !== "Yok") m += `📱 Güncellenecek bölüm: ${esc(a.uygulama_bolumu)}\n`;
        if (a.icerik_fikri) m += `💡 İçerik fikri: ${esc(a.icerik_fikri)}\n`;
      } else m += "📝 Yapay zekâ yoğun olduğu için özetleyemedim, linkten bak.\n";
      found.push(m + `🔗 <a href="${esc(it.sourceUrl)}">Resmî metin</a>\n`);
      seen.add(it.sourceUrl);
      yeniler.push({ url: it.sourceUrl, title: String(a?.baslik || it.title).slice(0, 160), date: it.date, source: it.source, ozet: String(a?.ne_degisti ?? "").slice(0, 300) });
    }
    const warn = failed.length ? `\n⚠️ Okuyamadığım kaynaklar: ${esc(failed.sort().join(", "))}` : "";
    const ekNot = ekHata.length ? `\nℹ️ Ek kaynaklardan okunamayan: ${esc(ekHata.join(", "))} (${ekSay - ekHata.length}/${ekSay} okundu)` : "";
    let sent = true;
    if (found.length) {
      let msg = `📜 <b>Mevzuat bekçisi</b> (${range})\n${found.length} gelişme var.\n\n`;
      for (const f of found) {
        if ((msg + f).length > 3700) { sent = (await say(msg)) && sent; msg = ""; }
        msg += f;
      }
      sent = (await say(`${msg}\n⚠️ Özetler yapay zekâ ile hazırlandı. Rakamları paylaşmadan önce resmî metinden teyit et.${warn}${manual ? ekNot : ""}`)) && sent;
    } else if (manual) {
      await say(
        (failed.length === DAYS + AILE.length
          ? "⚠️ Hiçbir kaynağa ulaşamadım, biraz sonra tekrar dene."
          : `📜 <b>Mevzuat bekçisi</b> (${range})\nEngelli haklarını ilgilendiren yeni bir şey bulamadım.${
            list.length > fresh.length ? ` Bu tarihlerden ${list.length - fresh.length} habere daha önce bakmıştım.` : ""}${warn}${ekNot}`),
      );
    } else if (failed.length >= AILE.length) {
      await say(`📜 Mevzuat bekçisi bugün bazı kaynakları okuyamadı.${warn}\nSonra elle denemek için /mevzuat yaz.`);
    }
    if (sent) await setState("mevzuat_seen", { urls: [...seen].slice(-400) });
    if (yeniler.length) {
      const b = (await getState("mevzuat_bulunan")) ?? { n: 0, list: [] };
      let n = Number(b.n) || 0;
      const list = [...(b.list ?? []).filter((x: Any) => !yeniler.some((y) => y.url === x.url)), ...yeniler.map((y) => ({ ...y, n: ++n }))].slice(-40);
      await setState("mevzuat_bulunan", { n, list });
      await say("🎨 Bu gelişmelerden karusel, rehber, karşılaştırma ya da Reels hazırlayabilirim.", { reply_markup: { inline_keyboard: [[{ text: "⚖️ Mevzuattan içerik üret", callback_data: "rd:pm:0" }]] } });
    }
    console.log("tarama", JSON.stringify({ aday: list.length, yeni: fresh.length, bulunan: found.length, failed }));
  } catch (e) {
    console.error("scan", e);
    await say("⚠️ Mevzuat taraması yarıda kaldı. /mevzuat yazarak tekrar deneyebilirsin.");
  } finally {
    await setState("mevzuat_run", { running: false, at: Date.now() });
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { ok: false });
  if (!KEY || req.headers.get("x-story-key") !== KEY) return json(403, { ok: false });
  const body = await req.json().catch(() => ({}));
  // Başka bölgede uyandıysa işi Frankfurt'a devret (bir kez).
  if (env("SB_REGION") !== REGION && !body.routed) {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/mevzuat-bot`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-story-key": KEY, "x-region": REGION },
      body: JSON.stringify({ ...body, routed: true }),
    });
    return new Response(await r.text(), { status: r.status, headers: { "Content-Type": "application/json" } });
  }
  if (body.action === "probe") {
    const c = await collect(Array.isArray(body.days) ? body.days.slice(0, 5).map(String) : undefined);
    return json(200, { ok: true, region: env("SB_REGION"), rgOk: c.rgOk, cards: c.cards, raw: c.raw.map((t) => t.slice(0, 90)), failed: c.failed, days: c.days, items: c.list.map((i) => `${i.date} ${i.source}: ${i.title}`) });
  }
  if (body.action !== "scan") return json(400, { ok: false, error: "bilinmeyen istek" });
  const job = scan(!!body.manual).catch((e) => console.error("job", e));
  const rt = (globalThis as Any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(job);
  else await job;
  return json(200, { ok: true });
});

