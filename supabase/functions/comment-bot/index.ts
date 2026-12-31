// Engelsiz Admin — Instagram yorum asistanı.
//
// 10 dakikada bir son gönderilerin yorumlarını tarar. Her yeni yorum için
// uygulamanın kendi bilgi bankasından (app_rights = Hak Sorgulama,
// destek_sorgu_urunler = Destek Sorgulama, bot_bilgi_bankasi = ek bilgiler) ve gönderinin kendi açıklamasından
// cevap taslağı hazırlar ve Engelsiz Admin Telegram botuna yollar.
// "✅ Gönder" denmeden hiçbir cevap gitmez.
// Hak bilgisi önce kayıtlardan, kayıt yoksa resmî metinden (mevzuat_madde) verilir; ikisi de yoksa cevap yazılmaz.
// Süresi dolan tutarlar (bilgi_gecerlilik) ve dayandığı madde değişen kayıtlar (mevzuat_degisiklik) kullanılmaz.
// Tek istisna: ayarlardan açılırsa, bilgi içermeyen teşekkür yorumlarına
// kısa bir teşekkürle otomatik cevap (bot_state.comment_settings.auto_thanks).
//
// Tarama: son 30 gönderinin son LOOKBACK_DAYS gündeki, bizim cevaplamadığımız ve
// kuyrukta olmayan tüm yorumları toplanır; her taramada en yenisinden başlayarak
// en fazla MAX_NEW_PER_SCAN tanesi gönderilir, kalanlar sonraki taramalarda gelir.
//
// Çağrılar (x-story-key başlığıyla; anahtar bot token'ından türetilir):
//   { action: "scan" }                       pg_cron, 10 dk'da bir
//   { action: "callback", cq }               admin-bot, cm* düğmeleri
//   { action: "dene", text, caption }        mesaj atmadan taslak dener
//   { action: "custom", id, text }           admin-bot, taslağa yanıtla düzeltme
//
// Deploy: npx supabase functions deploy comment-bot --no-verify-jwt --project-ref qycrkqwqrysypvqaipqn

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { aiFetch, LimitDoldu, ModelDolu } from "./sayac.ts";
import { TOKEN, IG_TOKEN, IG_USER_ID, ADMIN_CHAT_ID, GEMINI_KEY, SUPABASE_URL, SERVICE_KEY, KEY } from "./config.ts";
import { yedek } from "./yedek.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

const IG_USERNAME = "engelsizclub";
const MODELS = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-flash-lite-latest", "gemini-3-flash-preview"];
const MAX_NEW_PER_SCAN = 10;
const LOOKBACK_DAYS = 3;
/** Yapay zekâ cevap veremezse yorum bu süre boyunca her taramada yeniden denenir; sonra taslaksız gönderilir. */
const RETRY_MS = 24 * 3600_000;
const THANKS = [
  "Çok teşekkür ederiz 💚",
  "Ne mutlu bize, teşekkürler 🙏💚",
  "Desteğiniz için teşekkürler 💚",
  "Teşekkür ederiz, iyi ki varsınız 💚",
];

const db = () => createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
function esc(s: string) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function tg(method: string, body: Record<string, unknown>): Promise<Any> {
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!out?.ok) console.error("telegram", method, JSON.stringify(out).slice(0, 300));
  return out;
}

// ---------------------------------------------------------------- Instagram

async function igGet(path: string, params: Record<string, string> = {}) {
  const q = new URLSearchParams({ ...params, access_token: IG_TOKEN });
  const r = await fetch(`https://graph.facebook.com/${path}?${q}`);
  const j = await r.json().catch(() => ({}));
  if (j?.error) throw new Error(j.error.message || "Instagram hatası");
  return j;
}
async function igPost(path: string, params: Record<string, string>) {
  const body = new URLSearchParams({ ...params, access_token: IG_TOKEN });
  const r = await fetch(`https://graph.facebook.com/${path}`, { method: "POST", body });
  const j = await r.json().catch(() => ({}));
  if (j?.error) throw new Error(j.error.error_user_msg || j.error.message || "Instagram hatası");
  return j;
}

/** Bir gönderinin yorumları, sayfalarıyla birlikte (en fazla 4 sayfa = 200 yorum). */
async function igComments(mediaId: string) {
  const out: Any[] = [];
  let page: Any = await igGet(`${mediaId}/comments`, {
    fields: "id,text,username,timestamp,replies{username}",
    limit: "50",
  });
  for (let i = 0; i < 4; i++) {
    out.push(...(page?.data ?? []));
    const next = page?.paging?.next;
    if (!next) break;
    const r = await fetch(next);
    page = await r.json().catch(() => ({}));
    if (page?.error) break;
  }
  return out;
}

// ---------------------------------------------------------------- Durum

async function getState(key: string): Promise<Any> {
  const { data } = await db().from("bot_state").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}
async function setState(key: string, value: unknown) {
  await db().from("bot_state").upsert({ key, value, updated_at: new Date().toISOString() });
}

// ---------------------------------------------------------------- Bilgi bankası

type Madde = { id: number; belge: string; madde: string; metin: string; url: string };
type Kb = {
  text: string;
  sources: Record<string, string>;
  items: Record<string, string>;
  /** Süresi dolmuş tutarlar: gönderide yazsa bile cevapta geçemez. */
  expired: Set<string>;
  /** Dayandığı madde değiştiği için onay bekleyen kayıtlar. */
  locked: string[];
  dayanak: Record<string, { belge_kod: string; madde: string }[]>;
};
let kbCache: Kb | null = null;

/** Türkiye saatine göre bugün (YYYY-AA-GG). */
const bugun = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);

/** Bir tutarı ve ₺/TL işaretini metinden siler; yalnız tam sayı olarak geçtiği yerde. */
function tutarSil(metin: string, tutar: string) {
  const t = tutar.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return metin.replace(new RegExp(`₺?(?<![\\d.,])${t}(?![\\d]|[.,]\\d)(\\s*TL)?`, "g"), "[tutarın süresi doldu]");
}

const liste = (v: unknown) => (Array.isArray(v) ? v : []).map((x: Any) => String(x?.metin ?? x ?? "").trim()).filter(Boolean);

async function knowledge() {
  if (kbCache) return kbCache;
  const [{ data: rights }, { data: urunler }, { data: bilgiler }, gec, day, deg] = await Promise.all([
    db().from("app_rights")
      .select("id,title,amount,description,min_rate,max_age,income_limit,steps,where_text,dosya")
      .eq("active", true).order("sort_order"),
    db().from("destek_sorgu_urunler")
      .select("id,category,name,sut_price,renew_months,sut_year")
      .eq("is_active", true).order("category_sort").order("sort_order"),
    db().from("bot_bilgi_bankasi")
      .select("id,baslik,metin,kaynak")
      .eq("aktif", true).order("id"),
    db().from("bilgi_gecerlilik").select("kayit,son_tarih,tutarlar"),
    db().from("bilgi_dayanak").select("kayit,belge_kod,madde"),
    db().from("mevzuat_degisiklik").select("belge_kod,madde").is("onay_at", null),
  ]);
  // Güvenlik bilgisi okunamadıysa eski tutar ya da değişmiş kural söylenebilir; tarama sonra yeniden denensin.
  if (gec.error || day.error || deg.error) throw new Error("geçerlilik tabloları okunamadı");
  const dayanak: Kb["dayanak"] = {};
  for (const d of day.data ?? []) (dayanak[d.kayit] ??= []).push({ belge_kod: d.belge_kod, madde: d.madde });
  const degisen = new Set((deg.data ?? []).map((d: Any) => `${d.belge_kod}|${d.madde}`));
  const locked = Object.keys(dayanak).filter((k) => dayanak[k].some((d) => degisen.has(`${d.belge_kod}|${d.madde}`)));
  const kilitli = new Set(locked);
  const expired = new Set<string>();
  const dolan: Record<string, string[]> = {};
  for (const g of gec.data ?? []) {
    if (String(g.son_tarih) >= bugun()) continue;
    dolan[g.kayit] = g.tutarlar ?? [];
    for (const t of dolan[g.kayit]) for (const n of numbers(t)) if (Number(n.replace(",", ".")) >= 1000) expired.add(n);
  }
  const hazirla = (id: string, satir: string) => {
    if (!dolan[id]) return satir;
    return dolan[id].reduce(tutarSil, satir) + " (DİKKAT: Bu kayıttaki eski tutarların süresi doldu. Tutar sorulursa yeni dönem tutarının henüz doğrulanmadığını söyle, rakam yazma.)";
  };
  const sources: Record<string, string> = {};
  const lines: string[] = ["## HAKLAR (uygulamadaki Hak Sorgulama)"];
  for (const r of rights ?? []) {
    if (kilitli.has(`hak:${r.id}`)) continue;
    sources[`hak:${r.id}`] = r.where_text || "Engelsiz Club Hak Sorgulama";
    const cond = [
      r.min_rate ? `en az %${r.min_rate} rapor` : "",
      r.max_age && r.max_age < 99 ? `${r.max_age} yaş altı` : "",
      r.income_limit ? "gelir şartı var" : "",
    ].filter(Boolean).join(", ");
    const steps = Array.isArray(r.steps) ? r.steps.join(" / ") : "";
    const kimler = liste(r.dosya?.kimler).join("; "), alamaz = liste(r.dosya?.kimlerAlamaz).join("; ");
    lines.push(hazirla(`hak:${r.id}`, `[hak:${r.id}] ${r.title} — ${r.amount ?? ""}${cond ? ` (${cond})` : ""}. ${String(r.description ?? "").replace(/\s+/g, " ").slice(0, 2000)}${kimler ? ` Kimler yararlanır: ${kimler}.` : ""}${alamaz ? ` Kimler yararlanamaz: ${alamaz}.` : ""} Adımlar: ${steps} Nereden: ${r.where_text ?? ""}`));
  }
  lines.push("", "## SGK DESTEKLİ ÜRÜNLER (uygulamadaki Destek Sorgulama, SUT tutarları)");
  for (const u of urunler ?? []) {
    sources[`urun:${u.id}`] = `SGK SUT ${u.sut_year ?? ""}`.trim();
    lines.push(`[urun:${u.id}] ${u.category} / ${u.name}: SUT ${u.sut_price ?? "?"} TL${u.renew_months ? `, ${u.renew_months} ayda bir yenilenir` : ""}${u.sut_year ? ` (SUT ${u.sut_year})` : ""}`);
  }
  if (bilgiler?.length) {
    lines.push("", "## EK BİLGİLER (botların bilgi tablosu)");
    for (const b of bilgiler) {
      if (kilitli.has(`bilgi:${b.id}`)) continue;
      sources[`bilgi:${b.id}`] = b.kaynak || "Engelsiz Club bilgi tablosu";
      lines.push(hazirla(`bilgi:${b.id}`, `[bilgi:${b.id}] ${b.baslik} — ${String(b.metin ?? "").replace(/\s+/g, " ").slice(0, 2500)}`));
    }
  }
  // Her kaydın kendi satırı: ikinci kontrol yalnız dayanak gösterilen kayıtları okur.
  const items: Record<string, string> = {};
  for (const l of lines) {
    const id = l.match(/^\[([^\]]+)\]/)?.[1];
    if (id) items[id] = l;
  }
  kbCache = { text: lines.join("\n"), sources, items, expired, locked, dayanak };
  return kbCache;
}

// ---------------------------------------------------------------- Kanun maddeleri

/** Uzun maddeden soruyla en çok ilgili paragrafları, sırasını bozmadan seçer. */
function kirp(metin: string, soru: string, sinir: number) {
  if (metin.length <= sinir) return metin;
  const kok = [...new Set(soru.toLocaleLowerCase("tr").match(/[a-zçğıöşü]{4,}/g) ?? [])].map((k) => k.slice(0, 5));
  const p = metin.split("\n").map((t, i) => {
    const l = t.toLocaleLowerCase("tr");
    return { i, t: t.slice(0, sinir), puan: (i < 2 ? 100 : 0) + (l.includes("engelli") ? 2 : 0) + kok.filter((k) => l.includes(k)).length };
  });
  const sec = new Set<number>();
  let n = 0;
  for (const x of [...p].sort((a, b) => b.puan - a.puan || a.i - b.i)) {
    if (n + x.t.length > sinir) continue;
    sec.add(x.i);
    n += x.t.length;
  }
  return p.filter((x) => sec.has(x.i)).map((x, k, a) => (k && a[k - 1].i !== x.i - 1 ? "[...]\n" : "") + x.t).join("\n");
}

/** Kayıtların dayandığı maddeler. */
async function dayanakMaddeleri(kayitlar: string[], kb: Kb, soru: string, en: number): Promise<Madde[]> {
  const ist = kayitlar.flatMap((k) => kb.dayanak[k] ?? []);
  if (!ist.length) return [];
  const { data, error } = await db().from("mevzuat_madde")
    .select("id,belge_kod,madde,metin,mevzuat_belge(ad,url)")
    .in("belge_kod", [...new Set(ist.map((d) => d.belge_kod))])
    .in("madde", [...new Set(ist.map((d) => d.madde))]);
  if (error) throw new Error("kanun maddeleri okunamadı");
  const anahtar = new Set(ist.map((d) => `${d.belge_kod}|${d.madde}`));
  return (data ?? []).filter((m: Any) => anahtar.has(`${m.belge_kod}|${m.madde}`)).slice(0, en)
    .map((m: Any) => ({ id: m.id, belge: m.mevzuat_belge?.ad ?? m.belge_kod, madde: m.madde, metin: kirp(m.metin, soru, 4000), url: m.mevzuat_belge?.url ?? "" }));
}

/** Soruyla ilgili maddeleri resmî metin arşivinde arar. */
async function maddeAra(soru: string, en: number): Promise<Madde[]> {
  const { data, error } = await db().rpc("mevzuat_ara", { q: soru, n: en });
  if (error) throw new Error("mevzuat araması yapılamadı");
  if (!data?.length) return [];
  const { data: b } = await db().from("mevzuat_belge").select("kod,url").in("kod", [...new Set(data.map((m: Any) => m.belge_kod))] as string[]);
  return data.map((m: Any) => ({
    id: m.id, belge: m.belge, madde: m.madde, metin: kirp(m.metin, soru, 4000), url: (b ?? []).find((x: Any) => x.kod === m.belge_kod)?.url ?? "",
  }));
}
const maddeMetni = (ms: Madde[]) => ms.map((m) => `[madde:${m.id}] KANUN METNİ — ${m.belge}, ${m.madde}:\n${m.metin}`).join("\n\n");
const maddeAdi = (m: Madde) => `${m.belge}, ${m.madde.slice(0, 60)}`;

// ---------------------------------------------------------------- Gemini

/** Metindeki ilk tam JSON'u okur; model kod bloğu, dizi ya da JSON'dan sonra fazladan yazı eklese de. */
function ilkJson(text: string): Any {
  const i = text.search(/[{[]/);
  if (i < 0) throw new Error("JSON yok");
  let derin = 0, tirnak = false;
  for (let k = i; k < text.length; k++) {
    const h = text[k];
    if (tirnak) { if (h === "\\") k++; else if (h === '"') tirnak = false; continue; }
    if (h === '"') tirnak = true;
    else if (h === "{" || h === "[") derin++;
    else if ((h === "}" || h === "]") && --derin === 0) return JSON.parse(text.slice(i, k + 1));
  }
  throw new Error("JSON yarım kaldı");
}

async function gemini(prompt: string): Promise<Any> {
  let lastErr: unknown;
  for (const model of MODELS) {
    try {
      const res = await aiFetch("comment-bot", model, `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(30_000),
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 8000, responseMimeType: "application/json" },
          }),
        },
      );
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error?.message || `Gemini ${res.status}`);
      const text = (j?.candidates?.[0]?.content?.parts ?? []).map((p: Any) => p.text).join("");
      try {
        return ilkJson(text);
      } catch (e) {
        console.error("okunamayan cevap", model, String(e).slice(0, 80), j?.candidates?.[0]?.finishReason ?? "", text.slice(0, 200));
        throw e;
      }
    } catch (e) {
      lastErr = e;
    }
  }
  const y = await yedek([{ text: prompt }], 1800);
  if (y) return y;
  throw lastErr ?? new Error("Gemini yanıt vermedi");
}

/** Metindeki sayılar, karşılaştırılabilir biçimde ("15.755,00" → "15755"). */
function numbers(t: string) {
  return (t.match(/\d[\d.,]*/g) ?? []).map((n) => n.replace(/[.,]+$/, "").replace(/,0+$/, "").replace(/\.(?=\d{3}(\D|$))/g, "")).filter(Boolean);
}
const BIRLER: Record<string, number> = {
  bir: 1, iki: 2, üç: 3, dört: 4, beş: 5, altı: 6, yedi: 7, sekiz: 8, dokuz: 9,
  on: 10, yirmi: 20, otuz: 30, kırk: 40, elli: 50, altmış: 60, yetmiş: 70, seksen: 80, doksan: 90, yüz: 100, bin: 1000,
};
const SAYI_PARCA = /doksan|seksen|yetmiş|altmış|elli|kırk|otuz|yirmi|dokuz|sekiz|yedi|altı|beş|dört|üç|iki|bir|yüz|bin|on/g;
/** Kanun metninde yazıyla geçen sayılar ("yüzde üç", "üç yüz altmış gün", "onsekiz" → 3, 360, 18). */
function yaziylaSayilar(t: string) {
  const out: string[] = [];
  let dizi: number[] = [];
  const bitir = () => {
    if (!dizi.length) return;
    let toplam = 0, ara = 0;
    for (const n of dizi) {
      if (n === 1000) { toplam += (ara || 1) * 1000; ara = 0; }
      else if (n === 100) ara = (ara || 1) * 100;
      else ara += n;
    }
    out.push(String(toplam + ara));
    dizi = [];
  };
  for (const k of t.toLocaleLowerCase("tr").match(/[a-zçğıöşüâîû]+|[^\sa-zçğıöşüâîû]/g) ?? []) {
    const p = k.match(SAYI_PARCA);
    if (p && p.join("") === k) dizi.push(...p.map((x) => BIRLER[x]));
    else bitir();
  }
  bitir();
  return out;
}
/** Cevaptaki her rakam kaynaklarda, gönderi açıklamasında ya da yorumda birebir geçmeli. */
function unknownNumbers(answer: string, ...sources: string[]) {
  const metin = sources.join("\n");
  const pool = new Set([...numbers(metin), ...yaziylaSayilar(metin)]);
  return [...new Set(numbers(answer).filter((n) => !pool.has(n)))];
}

/** İkinci kontrol: taslak sorulanı cevaplıyor mu, her bilgi dayanakta var mı? Yapılamazsa hata verir; denetlenmemiş taslak gönderilmez. */
async function checkDraft(comment: string, caption: string, basis: string, answers: string[], kanun = "") {
  const out = await gemini(`Sen bir denetçisin. Bir Instagram yorumuna yazılmış cevap taslaklarını denetle. Kendi bilgini kullanma; yalnız DAYANAK ve GÖNDERİ metinlerine bak. Emin değilsen geçirme.

Her taslak için iki soruyu yanıtla:
1) answers_question: Taslak, yorumda sorulan şeyi mi cevaplıyor? Yorum gönderinin konusundaki bir şeyi soruyorsa ("hangisi", "bu", "ikisi" gibi) o konu kastedilir. Başka bir hakkı ya da yardımı anlatıyorsa false. Kaynakta olmayan bir il sorulduğunda "bilgimiz yok, belediyenize sorun" demek geçerli bir cevaptır, true yaz. Yorum soru değilse, taslağın yoruma uygun bir karşılık olması yeter.
2) unsupported: DAYANAK, GÖNDERİ ya da YORUM metninde karşılığı olmayan ya da onlarla çelişen her bilgi (şart, süre, kurum, adım, sonuç). Yoksa boş liste. Nezaket cümleleri bilgi sayılmaz. Şunlar da dayanaksız SAYILMAZ: "bu konuda/bu il için elimizde doğrulanmış bilgi yok" demek; kişiyi kendi ilinin belediyesine ya da ilgili kuruma sormaya yönlendirmek; yorumda geçen yer adını tekrar etmek. Kişiye "alırsınız/emekli olursunuz" diye kesin söz veriliyorsa onu da yaz. GÖNDERİ yalnız belediye, il, kurum, etkinlik, kampanya ve haber bilgisi için dayanaktır; kanundan doğan bir hakkın şartı, süresi, oranı ya da tutarı yalnız GÖNDERİ'de geçiyor, DAYANAK'ta geçmiyorsa onu da dayanaksız say. DAYANAK içindeki KANUN METNİ taslakla çelişiyorsa çelişen bilgiyi yaz.
3) evidence: Taslağın ana bilgisini gösteren cümleyi KANUN METNİ'nden kelimesi kelimesine kopyala (en fazla 250 karakter). Kanun metni yoksa boş bırak.

YORUM: ${comment.slice(0, 1000)}

GÖNDERİ:
${caption.slice(0, 2200)}

DAYANAK:
${[basis, kanun].filter(Boolean).join("\n\n") || "(dayanak gösterilmedi)"}

${answers.map((a, i) => `TASLAK ${i + 1}: ${a}`).join("\n\n")}

Yalnız JSON: {"results":[{"answers_question":true,"unsupported":[],"evidence":""}]} (taslak sayısı kadar, aynı sırada)`);
  const res: Any[] = Array.isArray(out?.results) ? out.results : Array.isArray(out) ? out : out && "answers_question" in out ? [out] : [];
  if (res.length !== answers.length) throw new Error("denetim cevabı eksik");
  return res.map((r) => {
    const uns = Array.isArray(r?.unsupported) ? r.unsupported.map(String).filter(Boolean) : ["denetim okunamadı"];
    // Alıntı yalnız kanun metninde birebir geçiyorsa gösterilir.
    const duz = (x: string) => x.replace(/\s+/g, " ").trim();
    const ev = duz(String(r?.evidence ?? "")).slice(0, 300);
    const alinti = ev.length > 15 && duz(kanun).includes(ev) ? ev : "";
    if (r?.answers_question !== true) return { sorun: "soruyu cevaplamıyor", alinti };
    return { sorun: uns.length ? `dayanağı yok: ${uns.join("; ").slice(0, 200)}` : "", alinti };
  });
}

/** Yarım kalan taslak: kontrol adımı kotaya takılırsa sonraki taramada baştan yazılmaz, kaldığı yerden sürer. */
type Ara = { at: number; out?: Any; kanun?: Any };

async function draftReply(comment: string, caption: string, ara: Ara = { at: Date.now() }) {
  const kb = await knowledge();
  const ilk = ara.out ??= await gemini(`Sen Engelsiz Club Instagram hesabının yorum asistanısın ve hesap sahibinin yerine, onun ağzından cevap TASLAĞI yazıyorsun. Engelsiz Club; özel gereksinimli bireyler ve aileleri için haklar, destekler, uzmanlar ve ikinci el ilanlar sunan ücretsiz bir uygulama (engelsizclub.com). Taslağı hesap sahibi kontrol edip gönderecek.

AMAÇ: Yorumu yazan kişi gerçekten işine yarayan, somut bir cevap almalı. Genel geçer, her yoruma yazılabilecek cümleler ("durumunuzu Hak Sorgulama'dan inceleyebilirsiniz" gibi) TEK BAŞINA cevap sayılmaz.

KAYNAKLAR (yalnız bunlar):
1) GÖNDERİ AÇIKLAMASI — belediye, il, kurum, etkinlik, kampanya ve haber bilgisi için kaynaktır. Kanundan doğan hakların şartı, süresi, oranı ve tutarı için TEK BAŞINA kaynak değildir; BİLGİ BANKASI'nda yoksa ya da farklıysa gönderidekini yazma. Yorum bu gönderinin konusundan farklı bir şey de sorabilir.
2) BİLGİ BANKASI — uygulamadaki haklar, SGK destekli ürünler ve ek bilgiler.

ÖNCE SORUYU BUL:
- Yorumda sorulan her şeyi tek tek belirle ("nereden alırım?" ve "yararlanabilir miyim?" iki ayrı sorudur) ve answer'da hepsine cevap ver.
- Cevabı önce BİLGİ BANKASI'nda ara. Gönderi açıklamasını yalnız sorulan şeyi gerçekten cevaplıyorsa kullan; sorulmayan bir konuyu (gönderinin ana konusu olsa bile) anlatma.
- Kişi rapor oranı, yaş ya da gelir yazdıysa bunu ilgili hakkın şartıyla karşılaştır ve sonucu söyle; kalan şartları da belirt, "kesin alırsınız" deme.

KESİN KURALLAR:
- Rakam, oran, tarih, süre, şart, kurum adı, mevzuat adı YALNIZ bu iki kaynaktan gelir. Kaynakta olmayan hiçbir şeyi uydurma, tahmin etme, hafızadan yazma.
- Soruya DOĞRUDAN cevap ver: hak nedir, şartı ne, nereye ve nasıl başvurulur, hangi belge gerekir — kaynakta ne varsa onu net söyle. Uygulamaya yönlendirme ancak somut cevabın SONUNA kısa bir ek olabilir.
- "Hangisi", "ikisi", "bu" gibi sözler gönderinin konusunu gösterir; yorumu o konuya göre anla.
- Kişinin durumu yazdıklarından anlaşılmıyorsa kesin konuşma: genel kuralı söyle, sonucu hangi bilgilerin belirlediğini yaz (ör. emeklilikte ilk sigorta girişi, prim günü, SGK'nın bulduğu oran) ve son teyit için kaynaktaki kurumu göster. Hastane raporundaki oranı SGK'nın çalışma gücü kaybı oranı gibi kullanma.
- Kişiye özel bilgi eksikse (rapor oranı, gelir, yaş): kaynaktaki genel kuralı söyle, sonra kişinin durumuna göre değişebileceğini belirt.
- Şikâyet/eleleştiri yorumu bir hakla ilgiliyse (ör. medikal firma SUT bedeline el koyuyor, gelir sınırına takıldı) kaynaktan kişinin somut olarak ne yapabileceğini söyle (hangi kurum, hangi adım).
- Yorum bir bilgiyi düzeltiyorsa (ör. "6 ay değil 1 yıl"), kaynaktaki bilgiyle karşılaştır; kaynak yorumu doğruluyorsa kabul et, kaynakta yoksa "kontrol edeceğiz" de ve note'a yaz.
- Cevabı kaynaklarda GERÇEKTEN yoksa uydurma: can_answer false yaz, missing'e eksik konuyu kısaca yaz, answer ve answer2'yi BOŞ bırak, konuyla ilgili olabilecek kayıtların id'lerini related'a yaz (kanun metninde ayrıca aranacak). Genel geçer bir cümleyle ya da başka bir hakkı anlatarak boşluğu doldurma.
- Tıbbi teşhis/tedavi önerisi ve kesin hukuki hüküm ("kesin kazanırsınız" gibi) verme. Kişisel bilgi (TC, telefon, adres) isteme.
- "Engelli çocuk" yerine "özel gereksinimli çocuk" de. Saygılı "siz" dili, sıcak ve insan gibi; en fazla 1 emoji (💚). Kalıp açılış cümlesi ("Yorumunuz için teşekkürler") kullanma, doğrudan konuya gir.
- Hakaret/spam/reklam yorumlarına cevap yazma. Bilgi içermeyen teşekkür/emoji yorumlarına tek kısa cümle yeter.

type değerleri: "soru" (bilgi istiyor), "tesekkur" (teşekkür/övgü/emoji, bilgi içermiyor), "deneyim" (kendi hikâyesini paylaşıyor), "olumsuz" (şikâyet/eleştiri), "spam", "diger".

İKİ SEÇENEK: Hesap sahibi seçsin diye aynı yoruma iki FARKLI cevap yaz; ikisi de tek başına yeterli ve yukarıdaki kurallara uygun olsun.
- answer: kısa ve net; sorunun cevabını doğrudan verir (1–2 cümle).
- answer2: daha sıcak ve ayrıntılı; şartları ve atılacak adımı da anlatır (3–4 cümle). answer'ın yalnız kelimeleri değişmiş hâli olmasın.
- Yorum yalnız bir il/ilçe adıysa kişi gönderideki konuyu kendi yeri için soruyordur: o yer gönderide geçiyorsa oradaki şartı ve başvuru yolunu yaz.
- Kişi gönderideki imkânı kaynakta geçmeyen bir il/ilçe için soruyorsa BOŞ BIRAKMA, can_answer true yaz: gönderide hangi illerin yer aldığını söyle, o il için elimizde doğrulanmış bilgi olmadığını dürüstçe belirt ve o ilin belediyesine sormasını öner. "Var" ya da "yok" diye kesin konuşma; belediyenin telefonunu, birim adını ya da tesis adını uydurma. used'a gonderi yaz.
- Sorunun bir kısmı kaynakta varsa o kısmı cevapla, kalanı için doğrulanmış bilgimiz olmadığını söyle; hepsini boş bırakma.

BUGÜN: ${bugun()}. Kaynakta iki dönemin tutarı varsa bugün geçerli olanı kullan.

GÖNDERİ AÇIKLAMASI:
${caption.slice(0, 2200)}

YORUM: ${comment.slice(0, 1000)}

BİLGİ BANKASI:
${kb.text}

Yalnız JSON:
{"type":"soru","answer":"1. seçenek (spam ise boş)","answer2":"2. seçenek (spam ise boş)","used":["hak:id, urun:id, bilgi:id; bilgi gönderi açıklamasından geldiyse gonderi"],"can_answer":true,"missing":"kaynakta olmayan konu, yoksa boş","related":["hak:id"],"confidence":"high|low","note":"admin için kısa not"}`);
  const out = Array.isArray(ilk) ? ilk[0] : ilk;
  const type = String(out?.type ?? "diger");
  const note = String(out?.note ?? "");
  const bos = (n: string) => ({ type, answer: "", answer2: "", sources: "", confidence: "low", note: n, law: [] as Madde[], alinti: "" });
  const metinler = (o: Any) => [...new Set([o?.answer, o?.answer2].map((a) => String(a ?? "").trim()).filter(Boolean))];

  if (type === "spam") return bos(note);
  let opts = metinler(out);
  // Bilgi içermeyen teşekkür cevabında denetlenecek bir şey yok.
  if (type === "tesekkur" && !numbers(opts.join(" ")).length) {
    return { ...bos(note), answer: opts[0] ?? "", answer2: opts[1] ?? "", confidence: "high" };
  }

  const kayit = (v: unknown) => (Array.isArray(v) ? v.map(String) : []).filter((u) => kb.items[u]);
  const soru = `${comment} ${String(out?.missing ?? "")}`;
  let used = kayit(out?.used);
  let gonderi = Array.isArray(out?.used) && out.used.map(String).includes("gonderi");
  let law: Madde[];
  let sonuc = out;
  if (out?.can_answer === true && opts.length) {
    law = await dayanakMaddeleri(used, kb, comment, 5);
  } else {
    // Kayıtlarda yok: resmî metinlerde ara. Orada da yoksa cevap yazılmaz.
    const eksik = String(out?.missing ?? "").trim() || "yorumun konusu";
    const kilit = kb.locked.length ? ` (kanunu değiştiği için onayını bekleyen kayıtlar: ${kb.locked.join(", ")})` : "";
    const ilgili = await dayanakMaddeleri(kayit(out?.related), kb, soru, 6);
    const bulunan = (await maddeAra(soru, 8)).filter((m) => !ilgili.some((x) => x.id === m.id));
    const aday = [...ilgili, ...bulunan].slice(0, 10);
    if (!aday.length) return bos(`🔎 BİLGİ YOK: ${eksik}${kilit}`);
    const k = ara.kanun ??= await lawReply(comment, caption, aday);
    sonuc = Array.isArray(k) ? k[0] : k;
    opts = metinler(sonuc);
    const ids = (Array.isArray(sonuc?.used) ? sonuc.used : []).map((u: Any) => Number(String(u).replace(/\D/g, "")));
    law = aday.filter((m) => ids.includes(m.id));
    used = [];
    gonderi = false;
    if (sonuc?.can_answer !== true || !opts.length || !law.length) return bos(`🔎 BİLGİ YOK: ${eksik}${kilit}`);
  }

  const basis = used.map((u) => kb.items[u]).join("\n");
  const kanun = maddeMetni(law);
  const elenen: string[] = [];
  opts = opts.filter((a) => {
    const eski = numbers(a).filter((n) => kb.expired.has(n));
    if (eski.length) elenen.push(`süresi dolmuş tutar: ${eski.join(", ")}`);
    const bad = unknownNumbers(a, basis, kanun, gonderi ? caption : "", comment);
    if (bad.length) elenen.push(`kaynakta olmayan rakam: ${bad.join(", ")}`);
    return !bad.length && !eski.length;
  });
  let alinti = "";
  if (opts.length) {
    const res = await checkDraft(comment, caption, basis, opts, kanun);
    opts = opts.filter((_, i) => {
      if (res[i].sorun) elenen.push(res[i].sorun);
      else alinti ||= res[i].alinti;
      return !res[i].sorun;
    });
  }
  if (!opts.length) return bos(`🛑 KONTROLDEN GEÇMEDİ: ${elenen.join(" | ").slice(0, 400)}`);
  // Yalnız gönderiye dayanan cevap elle bakılsın diye işaretlenir.
  const yalnizGonderi = gonderi && !used.length;
  const sources = [...new Set([...used.map((u) => kb.sources[u]), ...law.map(maddeAdi), ...(gonderi ? ["Gönderi açıklaması"] : [])])].join(" · ");
  return {
    type, answer: opts[0], answer2: opts[1] ?? "", sources, law, alinti,
    confidence: yalnizGonderi ? "low" : String(sonuc?.confidence ?? "low"),
    note: [yalnizGonderi ? "Yalnız gönderi açıklamasına dayanıyor." : "", note].filter(Boolean).join(" "),
  };
}

/** Kayıtlarda cevabı olmayan soruyu yalnız verilen kanun maddelerinden cevaplar. */
async function lawReply(comment: string, caption: string, aday: Madde[]) {
  return await gemini(`Sen Engelsiz Club Instagram hesabının yorum asistanısın; engelli hakları mevzuatını bilen bir uzman gibi, hesap sahibinin ağzından cevap TASLAĞI yazıyorsun.

TEK KAYNAĞIN aşağıdaki KANUN METNİ parçaları. Kendi bilgini kullanma. "(Mülga)" yazan hüküm kaldırılmıştır, kullanma.
- Yorumdaki sorunun cevabı bu metinlerde AÇIKÇA varsa cevapla; dolaylı benzerlikten, başka bir haktan ya da başka bir gruptan sonuç çıkarma. Açıkça yoksa can_answer false yaz ve cevapları boş bırak.
- Şartın tamamını yaz: kim için geçerli, hangi oran, hangi süre, istisnası ne. Memur ve işçi kuralını karıştırma.
- Kanun dilini sade Türkçeye çevir ama anlamını değiştirme; rakamları aynen koru. Kişiye kesin söz verme.
- Maddenin adını cevabın içinde kısaca söyle (ör. "İş Kanunu ek 2. maddeye göre").
- "Engelli çocuk" yerine "özel gereksinimli çocuk" de. Saygılı "siz" dili, en fazla 1 emoji (💚), kalıp açılış cümlesi yok.
- answer: 1–2 cümle, net. answer2: 3–4 cümle, şartları ve atılacak adımı da anlatır.

GÖNDERİNİN KONUSU (yalnız yorumu anlamak için, kaynak değil): ${caption.slice(0, 400)}

YORUM: ${comment.slice(0, 1000)}

${maddeMetni(aday)}

Yalnız JSON: {"can_answer":true,"answer":"","answer2":"","used":["madde:ID"],"confidence":"high|low"}`);
}

/** Haftalık taramada metni değişen maddeleri bildirir. Bağlı kayıtlar "Kontrol ettim" denene kadar kullanılmaz. */
async function degisiklikBildir() {
  const { data } = await db().from("mevzuat_degisiklik")
    .select("id,belge_kod,madde,eski,yeni,mevzuat_belge(ad,url)").is("bildirildi_at", null).order("id").limit(300);
  if (!data?.length) return;
  const { data: bag } = await db().from("bilgi_dayanak").select("kayit,belge_kod,madde");
  const gruplar: Record<string, Any[]> = {};
  for (const d of data) (gruplar[d.belge_kod] ??= []).push(d);
  for (const [kod, ds] of Object.entries(gruplar)) {
    const bagli = ds.filter((d) => (bag ?? []).some((b: Any) => b.belge_kod === kod && b.madde === d.madde));
    const kayitlar = [...new Set((bag ?? []).filter((b: Any) => b.belge_kod === kod && bagli.some((d) => d.madde === b.madde)).map((b: Any) => b.kayit))];
    const ad = (ds[0] as Any).mevzuat_belge?.ad ?? kod, url = (ds[0] as Any).mevzuat_belge?.url ?? "";
    const enSon = Math.max(...ds.map((d) => d.id));
    let text = `⚖️ <b>Mevzuat değişti:</b> <a href="${esc(url)}">${esc(ad)}</a>\n${esc(ds.map((d) => d.madde).slice(0, 15).join(", "))}${ds.length > 15 ? ` ve ${ds.length - 15} madde daha` : ""}`;
    for (const d of bagli.slice(0, 3)) {
      const [e, y] = fark(d.eski ?? "", d.yeni ?? "");
      text += `\n\n<b>${esc(d.madde)}</b>\n➖ ${esc(e || "(yoktu)")}\n➕ ${esc(y || "(kaldırıldı)")}`;
    }
    text += kayitlar.length
      ? `\n\n🔒 Şu bilgiler kilitlendi, bot bunları kullanmıyor: <b>${esc(kayitlar.join(", "))}</b>\nBilgileri yeni metne göre kontrol edince aşağıdaki düğmeye bas.`
      : `\n\nBotun kullandığı bilgilerden hiçbiri bu maddelere bağlı değil.`;
    const r = await tg("sendMessage", {
      chat_id: ADMIN_CHAT_ID, text: text.slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true,
      ...(kayitlar.length ? { reply_markup: { inline_keyboard: [[{ text: "✅ Kontrol ettim, kilidi aç", callback_data: `cmskip:law:${kod}:${enSon}` }]] } } : {}),
    });
    if (!r?.ok) continue;
    const now = new Date().toISOString();
    await db().from("mevzuat_degisiklik").update({ bildirildi_at: now, ...(kayitlar.length ? {} : { onay_at: now }) })
      .eq("belge_kod", kod).lte("id", enSon).is("bildirildi_at", null);
  }
}

/** İki metnin ayrıldığı yerden kısa parçalar. */
function fark(a: string, b: string) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const bas = Math.max(0, i - 60);
  return [a, b].map((t) => (t ? (bas ? "…" : "") + t.slice(bas, bas + 300).replace(/\s+/g, " ") : ""));
}

// ---------------------------------------------------------------- Tarama

async function scan() {
  const settings = (await getState("comment_settings")) ?? {};
  const st = (await getState("comment_scan")) ?? {};
  const cutoff = new Date(Date.now() - LOOKBACK_DAYS * 24 * 3600_000);
  const started = new Date();
  kbCache = null;
  await degisiklikBildir().catch((e) => console.error("mevzuat bildirimi", String(e).slice(0, 200)));

  // 1) Son 30 gönderideki cevaplanmamış, son LOOKBACK_DAYS gündeki tüm yorumları topla.
  const media = await igGet(`${IG_USER_ID}/media`, { fields: "id,caption,permalink,timestamp,comments_count", limit: "30" });
  const cands: { c: Any; m: Any }[] = [];
  const errors: string[] = [];
  for (const m of media.data ?? []) {
    if (!m.comments_count) continue;
    let cs: Any[] = [];
    try {
      cs = await igComments(m.id);
    } catch (e) {
      errors.push(String(e).slice(0, 120));
      continue;
    }
    for (const c of cs) {
      if (!c.text || String(c.username).toLowerCase() === IG_USERNAME) continue;
      if (new Date(c.timestamp) < cutoff) continue;
      if ((c.replies?.data ?? []).some((r: Any) => String(r.username).toLowerCase() === IG_USERNAME)) continue;
      cands.push({ c, m });
    }
  }

  // 2) Kuyrukta olanları çıkar (parça parça sorgu).
  const seen = new Set<string>();
  const ids = cands.map((x) => String(x.c.id));
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await db().from("comment_queue").select("comment_id").in("comment_id", ids.slice(i, i + 100));
    for (const r of data ?? []) seen.add(String(r.comment_id));
  }
  const ara: Record<string, Ara> = {};
  for (const [k, a] of Object.entries((st.ara ?? {}) as Record<string, Ara>)) if (Date.now() - Number(a?.at) < RETRY_MS) ara[k] = a;
  const pending = cands
    .filter((x) => !seen.has(String(x.c.id)))
    // Taslağı yarım kalanlar önce: harcanan istek boşa gitmesin.
    .sort((a, b) => Number(!!ara[b.c.id]) - Number(!!ara[a.c.id]) || new Date(b.c.timestamp).getTime() - new Date(a.c.timestamp).getTime());

  // 3) En yenisinden başlayarak en fazla MAX_NEW_PER_SCAN tanesini işle; kalan sonraki taramaya.
  let created = 0;
  let dolu: unknown = null; // yapay zekâ hakkı doldu: bu taramada yeni istek yok
  const now = Date.now();
  const tries: Record<string, number> = {};
  for (const [k, t] of Object.entries(st.tries ?? {})) if (now - Number(t) < 4 * 24 * 3600_000) tries[k] = Number(t);
  for (const { c, m } of pending.slice(0, MAX_NEW_PER_SCAN)) {
    let d: Any;
    try {
      if (dolu) throw dolu;
      d = await draftReply(c.text, m.caption ?? "", ara[c.id] ??= { at: now });
    } catch (e) {
      if (e instanceof LimitDoldu || e instanceof ModelDolu) dolu = e;
      if (!ara[c.id]?.out || /denetim cevabı eksik/.test(String(e))) delete ara[c.id];
      // Yapay zekâ yoğun/kotasız: boş kart atma, sonraki taramada yeniden dene.
      console.error("taslak", c.id, String(e).slice(0, 200));
      tries[c.id] ??= now;
      if (now - tries[c.id] < RETRY_MS) continue;
      d = { type: "diger", answer: "", sources: "", confidence: "low", note: "Yapay zekâ 24 saattir cevap veremedi, bu yorumu elle cevaplaman gerekiyor." };
    }
    delete tries[c.id];
    delete ara[c.id];
    const { data: row } = await db().from("comment_queue").insert({
      comment_id: c.id, media_id: m.id, username: c.username, text: c.text,
      kind: d.type, draft: d.answer, draft2: d.answer2 || null, sources: d.sources, note: d.note,
    }).select("id").single();
    if (!row) continue;
    created++;

    // Otomatik teşekkür (yalnız ayar açıksa ve yorum bilgi içermiyorsa)
    if (settings.auto_thanks && d.type === "tesekkur") {
      const msg = THANKS[Math.floor(Math.random() * THANKS.length)];
      try {
        const r = await igPost(`${c.id}/replies`, { message: msg });
        await db().from("comment_queue").update({ status: "otomatik", reply: msg, reply_id: r.id, replied_at: new Date().toISOString() }).eq("id", row.id);
      } catch (e) {
        console.error("auto thanks", e);
      }
      continue;
    }
    if (d.type === "tesekkur" && !d.answer) d.answer = THANKS[0];
    await sendCard(row.id, c, m, d);
  }
  const waiting = Math.max(0, pending.length - created);
  await setState("comment_scan", { ...st, tries, ara, last_scan: started.toISOString(), waiting, first_run_done: true });
  return { created, waiting, found: cands.length, errors };
}

const TYPE_LABEL: Record<string, string> = {
  soru: "❓ Soru", tesekkur: "💚 Teşekkür", deneyim: "🫶 Deneyim", olumsuz: "⚠️ Olumsuz", spam: "🚫 Spam", diger: "💬 Yorum",
};

async function sendCard(id: number, c: Any, m: Any, d: Any) {
  const head = `${TYPE_LABEL[d.type] ?? "💬 Yorum"} — <b>Yorum #${id}</b>\n` +
    `👤 @${esc(c.username)} · <a href="${esc(m.permalink ?? "")}">gönderi</a>\n` +
    `📝 ${esc(String(m.caption ?? "").split("\n")[0].slice(0, 80))}\n\n` +
    `«${esc(c.text.slice(0, 900))}»`;
  const kontrol = d.confidence === "high" ? "" : " (kontrol et)";
  const draft = d.answer
    ? (d.answer2
      ? `\n\n✍️ <b>1. seçenek</b>${kontrol}:\n${esc(d.answer)}\n\n✍️ <b>2. seçenek</b>${kontrol}:\n${esc(d.answer2)}`
      : `\n\n✍️ <b>Cevap taslağı</b>${kontrol}:\n${esc(d.answer)}`) +
      (d.sources ? `\n\n📚 Dayanak: ${esc(d.sources.slice(0, 500))}` : "") +
      (d.law?.length ? `\n🔗 ${[...new Map(d.law.map((m: Madde) => [m.url, m.belge])).entries()].filter(([u]) => u).slice(0, 3).map(([u, ad]) => `<a href="${esc(String(u))}">${esc(String(ad))}</a>`).join(" · ")}` : "") +
      (d.alinti ? `\n⚖️ <i>«${esc(d.alinti)}»</i>` : "")
    : (d.type === "spam" ? "\n\n(Cevap önerilmedi)" : "\n\n🤐 <b>Emin olmadığım için cevap yazmadım.</b>");
  const note = d.note ? `\n\nℹ️ ${esc(d.note)}` : "";
  const foot = `\n\n✏️ Kendi cevabını yazmak için bu mesajı <b>yanıtla</b>.`;
  const buttons = d.answer2
    ? [
      [{ text: "✅ 1'i gönder", callback_data: `cmsend:${id}` }, { text: "✅ 2'yi gönder", callback_data: `cmsend:${id}:2` }],
      [{ text: "❌ Cevaplama", callback_data: `cmskip:${id}` }],
    ]
    : d.answer
    ? [[{ text: "✅ Gönder", callback_data: `cmsend:${id}` }, { text: "❌ Cevaplama", callback_data: `cmskip:${id}` }]]
    : [[{ text: "❌ Cevaplama", callback_data: `cmskip:${id}` }]];
  await tg("sendMessage", {
    chat_id: ADMIN_CHAT_ID,
    text: (head + draft + note + foot).slice(0, 4000),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: buttons },
  });
}

// ---------------------------------------------------------------- Gönderme

async function sendReply(id: number, text: string) {
  const { data: q } = await db().from("comment_queue").select("*").eq("id", id).single();
  if (!q) throw new Error("yorum bulunamadı");
  if (q.status === "cevaplandi" || q.status === "otomatik") return { already: true };
  if (!text.trim()) throw new Error("gönderilecek cevap boş");
  const r = await igPost(`${q.comment_id}/replies`, { message: text.slice(0, 2000) });
  await db().from("comment_queue").update({
    status: "cevaplandi", reply: text, reply_id: r.id, replied_at: new Date().toISOString(),
  }).eq("id", id);
  return { id: r.id };
}

async function handleCallback(cq: Any) {
  if (String(cq?.message?.chat?.id) !== ADMIN_CHAT_ID) return;
  const [act, idStr, secim, sonId] = String(cq.data ?? "").split(":");
  const id = Number(idStr);
  const msgId = cq.message.message_id;
  // admin-bot yalnız cmsend/cmskip düğmelerini iletir; kilit açma da cmskip ile gelir.
  if (act === "cmskip" && idStr === "law") {
    await db().from("mevzuat_degisiklik").update({ onay_at: new Date().toISOString() })
      .eq("belge_kod", secim).lte("id", Number(sonId)).is("onay_at", null);
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Kilit açıldı, bot bu bilgileri yeniden kullanacak" });
    await tg("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: msgId, reply_markup: { inline_keyboard: [] } });
    return;
  }
  if (act === "cmskip") {
    await db().from("comment_queue").update({ status: "atlandi" }).eq("id", id);
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Cevaplanmayacak" });
    await tg("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: msgId, reply_markup: { inline_keyboard: [] } });
    return;
  }
  if (act === "cmsend") {
    const { data: q } = await db().from("comment_queue").select("draft,draft2").eq("id", id).single();
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Gönderiliyor…" });
    try {
      await sendReply(id, String((secim === "2" ? q?.draft2 : q?.draft) ?? ""));
      await tg("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: msgId, reply_markup: { inline_keyboard: [] } });
      await tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text: `✅ Yorum #${id} ${secim === "2" ? "2. seçenekle " : ""}cevaplandı.`, reply_to_message_id: msgId });
    } catch (e) {
      await tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text: `⚠️ Yorum #${id} gönderilemedi: ${String(e).slice(0, 300)}`, reply_to_message_id: msgId });
    }
  }
}

// ---------------------------------------------------------------- Giriş

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { ok: false });
  if (!KEY || req.headers.get("x-story-key") !== KEY) return json(403, { ok: false });
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === "scan") return json(200, { ok: true, ...(await scan()) });
    if (body.action === "dene") { // mesaj atmaz, kuyruğa yazmaz: yalnız taslağı döndürür
      kbCache = null;
      const r = await draftReply(String(body.text ?? ""), String(body.caption ?? ""));
      return json(200, { ok: true, soru: body.text, type: r.type, answer: r.answer, answer2: r.answer2, sources: r.sources, note: r.note, alinti: r.alinti, confidence: r.confidence });
    }
    if (body.action === "callback") {
      await handleCallback(body.cq);
      return json(200, { ok: true });
    }
    if (body.action === "custom") {
      const id = Number(body.id);
      try {
        const r = await sendReply(id, String(body.text ?? ""));
        await tg("sendMessage", {
          chat_id: ADMIN_CHAT_ID,
          text: (r as Any).already ? `ℹ️ Yorum #${id} zaten cevaplanmış.` : `✅ Yorum #${id} senin cevabınla cevaplandı.`,
        });
      } catch (e) {
        await tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text: `⚠️ Yorum #${id} gönderilemedi: ${String(e).slice(0, 300)}` });
      }
      return json(200, { ok: true });
    }
    if (body.action === "settings") {
      const cur = (await getState("comment_settings")) ?? {};
      await setState("comment_settings", { ...cur, ...(body.value ?? {}) });
      return json(200, { ok: true });
    }
    return json(400, { ok: false, error: "bilinmeyen istek" });
  } catch (e) {
    console.error(e);
    return json(500, { ok: false, error: String(e).slice(0, 300) });
  }
});

