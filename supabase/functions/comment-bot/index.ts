// Engelsiz Admin — Instagram yorum asistanı.
//
// 10 dakikada bir son gönderilerin yorumlarını tarar. Her yeni yorum için
// uygulamanın kendi bilgi bankasından (app_rights = Hak Sorgulama,
// destek_sorgu_urunler = Destek Sorgulama, bot_bilgi_bankasi = ek bilgiler) ve gönderinin kendi açıklamasından
// cevap taslağı hazırlar ve Engelsiz Admin Telegram botuna yollar.
// "✅ Gönder" denmeden hiçbir cevap gitmez.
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
//   { action: "custom", id, text }           admin-bot, taslağa yanıtla düzeltme
//
// Deploy: npx supabase functions deploy comment-bot --no-verify-jwt --project-ref qycrkqwqrysypvqaipqn

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { aiFetch, LimitDoldu, ModelDolu } from "https://raw.githubusercontent.com/Metehanxpvl/engelsizclub/2a9b14c03667726bf1be8e3a224abbed3371877c/supabase/functions/comment-bot/sayac.ts";
import { TOKEN, IG_TOKEN, IG_USER_ID, ADMIN_CHAT_ID, GEMINI_KEY, SUPABASE_URL, SERVICE_KEY, KEY } from "https://raw.githubusercontent.com/Metehanxpvl/engelsizclub/2a9b14c03667726bf1be8e3a224abbed3371877c/supabase/functions/comment-bot/config.ts";
import { yedek } from "https://raw.githubusercontent.com/Metehanxpvl/engelsizclub/2a9b14c03667726bf1be8e3a224abbed3371877c/supabase/functions/comment-bot/yedek.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

const IG_USERNAME = "engelsizclub";
const MODELS = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-flash-lite-latest", "gemini-3-flash-preview"];
const MAX_NEW_PER_SCAN = 10;
const LOOKBACK_DAYS = 3;
/** Kota/sınır doluyken yorum en fazla bu kadar bekletilir; sonra taslaksız gönderilir. */
const RETRY_MS = 24 * 3600_000;
/** İstek harcayıp sonuç alınamayan yorum en fazla bu kadar denenir; sonra "elle cevapla" diye gönderilir. */
const MAX_TRY = 3;
/** 1. ve 2. başarısız denemeden sonraki bekleme. */
const TRY_WAIT_MS = [3600_000, 3 * 3600_000];
/** Günlük yapay zekâ sınırından yorum botunun payı; kalanı diğer botlara kalır. */
const GUNLUK_PAY = 120;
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
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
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

let kbCache: { text: string; sources: Record<string, string>; items: Record<string, string> } | null = null;

async function knowledge() {
  if (kbCache) return kbCache;
  const [{ data: rights }, { data: urunler }, { data: bilgiler }] = await Promise.all([
    db().from("app_rights")
      .select("id,title,amount,description,min_rate,max_age,income_limit,steps,where_text")
      .eq("active", true).order("sort_order"),
    db().from("destek_sorgu_urunler")
      .select("id,category,name,sut_price,renew_months,sut_year")
      .eq("is_active", true).order("category_sort").order("sort_order"),
    db().from("bot_bilgi_bankasi")
      .select("id,baslik,metin,kaynak")
      .eq("aktif", true).order("id"),
  ]);
  const sources: Record<string, string> = {};
  const lines: string[] = ["## HAKLAR (uygulamadaki Hak Sorgulama)"];
  for (const r of rights ?? []) {
    sources[`hak:${r.id}`] = r.where_text || "Engelsiz Club Hak Sorgulama";
    const cond = [
      r.min_rate ? `en az %${r.min_rate} rapor` : "",
      r.max_age ? `${r.max_age} yaş altı` : "",
      r.income_limit ? "gelir şartı var" : "",
    ].filter(Boolean).join(", ");
    const steps = Array.isArray(r.steps) ? r.steps.join(" / ") : "";
    lines.push(`[hak:${r.id}] ${r.title} — ${r.amount ?? ""}${cond ? ` (${cond})` : ""}. ${String(r.description ?? "").replace(/\s+/g, " ").slice(0, 1500)} Adımlar: ${steps} Nereden: ${r.where_text ?? ""}`);
  }
  lines.push("", "## SGK DESTEKLİ ÜRÜNLER (uygulamadaki Destek Sorgulama, SUT tutarları)");
  for (const u of urunler ?? []) {
    sources[`urun:${u.id}`] = `SGK SUT ${u.sut_year ?? ""}`.trim();
    lines.push(`[urun:${u.id}] ${u.category} / ${u.name}: SUT ${u.sut_price ?? "?"} TL${u.renew_months ? `, ${u.renew_months} ayda bir yenilenir` : ""}${u.sut_year ? ` (SUT ${u.sut_year})` : ""}`);
  }
  if (bilgiler?.length) {
    lines.push("", "## EK BİLGİLER (botların bilgi tablosu)");
    for (const b of bilgiler) {
      sources[`bilgi:${b.id}`] = b.kaynak || "Engelsiz Club bilgi tablosu";
      lines.push(`[bilgi:${b.id}] ${b.baslik} — ${String(b.metin ?? "").replace(/\s+/g, " ").slice(0, 2500)}`);
    }
  }
  // Her kaydın kendi satırı: ikinci kontrol yalnız dayanak gösterilen kayıtları okur.
  const items: Record<string, string> = {};
  for (const l of lines) {
    const id = l.match(/^\[([^\]]+)\]/)?.[1];
    if (id) items[id] = l;
  }
  kbCache = { text: lines.join("\n"), sources, items };
  return kbCache;
}

// ---------------------------------------------------------------- Gemini

/** Yorum botunun bugün harcadığı istek; her taramanın başında ai_usage'dan okunur. */
let harcanan = 0;
async function harcananiOku() {
  const gun = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10); // Türkiye günü
  const { data, error } = await db().from("ai_usage").select("calls").eq("fn", "comment-bot").eq("day", gun);
  if (error) console.error("pay okunamadı", error.message);
  else harcanan = (data ?? []).reduce((t: number, x: Any) => t + Number(x.calls), 0);
}

/** aiFetch + günlük pay. Sınır/kota yüzünden hiç gönderilmeyen istek paydan düşmez. */
async function payliFetch(...a: Parameters<typeof aiFetch>): Promise<Response> {
  harcanan++;
  try {
    return await aiFetch(...a);
  } catch (e) {
    if (e instanceof LimitDoldu || e instanceof ModelDolu) harcanan--;
    throw e;
  }
}

async function gemini(prompt: string): Promise<Any> {
  let lastErr: unknown;
  for (const model of MODELS) {
    if (harcanan >= GUNLUK_PAY) throw new LimitDoldu("yorum botunun günlük payı doldu");
    try {
      const res = await payliFetch("comment-bot", model, `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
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
      return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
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
/** Cevaptaki her rakam kaynaklarda, gönderi açıklamasında ya da yorumda birebir geçmeli. */
function unknownNumbers(answer: string, ...sources: string[]) {
  const pool = new Set(numbers(sources.join(" ")));
  return [...new Set(numbers(answer).filter((n) => !pool.has(n)))];
}

/** İkinci kontrol: taslak sorulanı cevaplıyor mu, her bilgi dayanakta var mı? Yapılamazsa hata verir; denetlenmemiş taslak gönderilmez. */
async function checkDraft(comment: string, caption: string, basis: string, answers: string[]) {
  const out = await gemini(`Sen bir denetçisin. Bir Instagram yorumuna yazılmış cevap taslaklarını denetle. Kendi bilgini kullanma; yalnız DAYANAK ve GÖNDERİ metinlerine bak. Emin değilsen geçirme.

Her taslak için iki soruyu yanıtla:
1) answers_question: Taslak, yorumda sorulan şeyi mi cevaplıyor? Yorum gönderinin konusundaki bir şeyi soruyorsa ("hangisi", "bu", "ikisi" gibi) o konu kastedilir. Başka bir hakkı ya da yardımı anlatıyorsa false. Kaynakta olmayan bir il sorulduğunda "bilgimiz yok, belediyenize sorun" demek geçerli bir cevaptır, true yaz. Yorum soru değilse, taslağın yoruma uygun bir karşılık olması yeter.
2) unsupported: DAYANAK, GÖNDERİ ya da YORUM metninde karşılığı olmayan ya da onlarla çelişen her bilgi (şart, süre, kurum, adım, sonuç). Yoksa boş liste. Nezaket cümleleri bilgi sayılmaz. Şunlar da dayanaksız SAYILMAZ: "bu konuda/bu il için elimizde doğrulanmış bilgi yok" demek; kişiyi kendi ilinin belediyesine ya da ilgili kuruma sormaya yönlendirmek; yorumda geçen yer adını tekrar etmek. Kişiye "alırsınız/emekli olursunuz" diye kesin söz veriliyorsa onu da yaz.

YORUM: ${comment.slice(0, 1000)}

GÖNDERİ:
${caption.slice(0, 2200)}

DAYANAK:
${basis || "(dayanak gösterilmedi)"}

${answers.map((a, i) => `TASLAK ${i + 1}: ${a}`).join("\n\n")}

Yalnız JSON: {"results":[{"answers_question":true,"unsupported":[]}]} (taslak sayısı kadar, aynı sırada)`);
  const res: Any[] = Array.isArray(out?.results) ? out.results : [];
  if (res.length !== answers.length) throw new Error("denetim cevabı eksik");
  return res.map((r) => {
    const uns = Array.isArray(r?.unsupported) ? r.unsupported.map(String).filter(Boolean) : ["denetim okunamadı"];
    if (r?.answers_question !== true) return "soruyu cevaplamıyor";
    return uns.length ? `dayanağı yok: ${uns.join("; ").slice(0, 200)}` : "";
  });
}

async function draftReply(comment: string, caption: string) {
  const kb = await knowledge();
  const out = await gemini(`Sen Engelsiz Club Instagram hesabının yorum asistanısın ve hesap sahibinin yerine, onun ağzından cevap TASLAĞI yazıyorsun. Engelsiz Club; özel gereksinimli bireyler ve aileleri için haklar, destekler, uzmanlar ve ikinci el ilanlar sunan ücretsiz bir uygulama (engelsizclub.com). Taslağı hesap sahibi kontrol edip gönderecek.

AMAÇ: Yorumu yazan kişi gerçekten işine yarayan, somut bir cevap almalı. Genel geçer, her yoruma yazılabilecek cümleler ("durumunuzu Hak Sorgulama'dan inceleyebilirsiniz" gibi) TEK BAŞINA cevap sayılmaz.

KAYNAKLAR (yalnız bunlar):
1) GÖNDERİ AÇIKLAMASI — bizim yayınladığımız, doğrulanmış içerik; yorum bu gönderinin konusundan farklı bir şey de sorabilir.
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
- Cevabı kaynaklarda GERÇEKTEN yoksa uydurma: can_answer false yaz, missing'e eksik konuyu kısaca yaz, answer ve answer2'yi BOŞ bırak. Genel geçer bir cümleyle ya da başka bir hakkı anlatarak boşluğu doldurma.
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

GÖNDERİ AÇIKLAMASI:
${caption.slice(0, 2200)}

YORUM: ${comment.slice(0, 1000)}

BİLGİ BANKASI:
${kb.text}

Yalnız JSON:
{"type":"soru","answer":"1. seçenek (spam ise boş)","answer2":"2. seçenek (spam ise boş)","used":["hak:id, urun:id, bilgi:id; bilgi gönderi açıklamasından geldiyse gonderi"],"can_answer":true,"missing":"kaynakta olmayan konu, yoksa boş","confidence":"high|low","note":"admin için kısa not"}`);
  const type = String(out?.type ?? "diger");
  const raw: string[] = Array.isArray(out?.used) ? out.used.map(String) : [];
  const used = raw.filter((u) => kb.sources[u]);
  const srcText = [...new Set([...used.map((u) => kb.sources[u]), ...(raw.includes("gonderi") ? ["Gönderi açıklaması"] : [])])].join(" · ");
  const base = { type, sources: srcText, note: String(out?.note ?? "") };
  const bos = (note: string) => ({ ...base, answer: "", answer2: "", sources: "", confidence: "low", note });

  let opts = [...new Set([out?.answer, out?.answer2].map((a) => String(a ?? "").trim()).filter(Boolean))];
  if (type === "spam") return bos(base.note);
  // Bilgi içermeyen teşekkür cevabında denetlenecek bir şey yok.
  if (type === "tesekkur" && !numbers(opts.join(" ")).length) {
    return { ...base, answer: opts[0] ?? "", answer2: opts[1] ?? "", confidence: "high" };
  }
  const eksik = String(out?.missing ?? "").trim();
  if (out?.can_answer !== true || !opts.length) {
    return bos(`🔎 BİLGİ YOK: ${eksik || "yorumun konusu"}`);
  }

  const basis = used.map((u) => kb.items[u]).filter(Boolean).join("\n");
  const elenen: string[] = [];
  opts = opts.filter((a) => {
    const bad = unknownNumbers(a, basis, caption, comment);
    if (bad.length) elenen.push(`kaynakta olmayan rakam: ${bad.join(", ")}`);
    return !bad.length;
  });
  if (opts.length) {
    const sorun = await checkDraft(comment, caption, basis, opts);
    opts = opts.filter((_, i) => {
      if (sorun[i]) elenen.push(sorun[i]);
      return !sorun[i];
    });
  }
  if (!opts.length) return bos(`🛑 KONTROLDEN GEÇMEDİ: ${elenen.join(" | ").slice(0, 400)}`);
  return { ...base, answer: opts[0], answer2: opts[1] ?? "", confidence: String(out?.confidence ?? "low") };
}

// ---------------------------------------------------------------- Tarama

async function scan() {
  const settings = (await getState("comment_settings")) ?? {};
  const st = (await getState("comment_scan")) ?? {};
  const cutoff = new Date(Date.now() - LOOKBACK_DAYS * 24 * 3600_000);
  const started = new Date();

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
  const now = Date.now();
  type Deneme = { n: number; ilk: number; son: number };
  const tries: Record<string, Deneme> = {};
  for (const [k, v] of Object.entries((st.tries ?? {}) as Record<string, Any>)) {
    const t: Deneme = typeof v === "object" && v ? v : { n: 0, ilk: Number(v), son: 0 }; // eski kayıt yalnız ilk zamanı tutuyordu
    if (now - t.ilk < 4 * 24 * 3600_000) tries[k] = t;
  }
  const bekliyor = (id: string) => {
    const t = tries[id];
    return !!t && t.n > 0 && now - t.son < (TRY_WAIT_MS[t.n - 1] ?? 0);
  };
  const tumu = cands.filter((x) => !seen.has(String(x.c.id)));
  const pending = tumu
    .filter((x) => !bekliyor(String(x.c.id)))
    .sort((a, b) => new Date(b.c.timestamp).getTime() - new Date(a.c.timestamp).getTime());

  // 3) En yenisinden başlayarak en fazla MAX_NEW_PER_SCAN tanesini işle; kalan sonraki taramaya.
  let created = 0;
  let dolu: unknown = null; // sınır/kota doldu: bu taramada yeni istek yok
  await harcananiOku();
  for (const { c, m } of pending.slice(0, MAX_NEW_PER_SCAN)) {
    let d: Any;
    const once = harcanan;
    try {
      if (dolu) throw dolu;
      d = await draftReply(c.text, m.caption ?? "");
    } catch (e) {
      console.error("taslak", c.id, String(e).slice(0, 200));
      const t = tries[c.id] ??= { n: 0, ilk: now, son: 0 };
      if (e instanceof LimitDoldu || (e instanceof ModelDolu && harcanan === once)) dolu = e; // yorumun suçu değil, deneme sayılmaz
      else if (harcanan > once) { t.n++; t.son = Date.now(); }
      const bitti = t.n >= MAX_TRY;
      if (!bitti && now - t.ilk < RETRY_MS) continue;
      d = { type: "diger", answer: "", sources: "", confidence: "low", note: bitti
        ? `Yapay zekâ ${MAX_TRY} denemede cevap hazırlayamadı, bu yorumu elle cevaplaman gerekiyor.`
        : "Yapay zekâ 24 saattir cevap veremedi, bu yorumu elle cevaplaman gerekiyor." };
    }
    delete tries[c.id];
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
  const waiting = Math.max(0, tumu.length - created);
  await setState("comment_scan", { ...st, tries, last_scan: started.toISOString(), waiting, first_run_done: true });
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
      (d.sources ? `\n\n📚 Dayanak: ${esc(d.sources)}` : "")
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
  const [act, idStr, secim] = String(cq.data ?? "").split(":");
  const id = Number(idStr);
  const msgId = cq.message.message_id;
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

