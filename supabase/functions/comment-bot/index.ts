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
// Tarama: son 15 gönderinin son LOOKBACK_DAYS gündeki, bizim cevaplamadığımız ve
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
import { aiFetch } from "./sayac.ts";
import { TOKEN, IG_TOKEN, IG_USER_ID, ADMIN_CHAT_ID, GEMINI_KEY, SUPABASE_URL, SERVICE_KEY, KEY } from "./config.ts";
import { yedek } from "./yedek.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

const IG_USERNAME = "engelsizclub";
const MODELS = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-flash-lite-latest", "gemini-3-flash-preview"];
const MAX_NEW_PER_SCAN = 10;
const LOOKBACK_DAYS = 3;
/** Yapay zekâ cevap veremezse yorum bu süre boyunca her taramada yeniden denenir; sonra taslaksız gönderilir. */
const RETRY_MS = 6 * 3600_000;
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

let kbCache: { text: string; sources: Record<string, string> } | null = null;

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
  kbCache = { text: lines.join("\n"), sources };
  return kbCache;
}

// ---------------------------------------------------------------- Gemini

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
            generationConfig: { temperature: 0.2, maxOutputTokens: 4000, responseMimeType: "application/json" },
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

/** Cevaptaki her rakam bilgi bankasında, gönderi açıklamasında ya da yorumun kendisinde geçmeli. */
function unknownNumbers(answer: string, ...sources: string[]) {
  const pool = sources.join(" ").replace(/\./g, "");
  const nums = (answer.match(/\d[\d.,]*/g) ?? []).map((n) => n.replace(/\./g, "").replace(/,$/, ""));
  return nums.filter((n) => n.length && !pool.includes(n));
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
- Kişiye özel bilgi eksikse (rapor oranı, gelir, yaş): kaynaktaki genel kuralı söyle, sonra kişinin durumuna göre değişebileceğini belirt.
- Şikâyet/eleleştiri yorumu bir hakla ilgiliyse (ör. medikal firma SUT bedeline el koyuyor, gelir sınırına takıldı) kaynaktan kişinin somut olarak ne yapabileceğini söyle (hangi kurum, hangi adım).
- Yorum bir bilgiyi düzeltiyorsa (ör. "6 ay değil 1 yıl"), kaynaktaki bilgiyle karşılaştır; kaynak yorumu doğruluyorsa kabul et, kaynakta yoksa "kontrol edeceğiz" de ve note'a yaz.
- Cevabı kaynaklarda GERÇEKTEN yoksa uydurma: confidence "low", note'a "Bilgi bankasında yok: <konu>" yaz; answer'da kısa ve dürüst bir cevap ver.
- Tıbbi teşhis/tedavi önerisi ve kesin hukuki hüküm ("kesin kazanırsınız" gibi) verme. Kişisel bilgi (TC, telefon, adres) isteme.
- "Engelli çocuk" yerine "özel gereksinimli çocuk" de. Saygılı "siz" dili, sıcak ve insan gibi; en fazla 1 emoji (💚). Kalıp açılış cümlesi ("Yorumunuz için teşekkürler") kullanma, doğrudan konuya gir.
- Hakaret/spam/reklam yorumlarına cevap yazma. Bilgi içermeyen teşekkür/emoji yorumlarına tek kısa cümle yeter.

type değerleri: "soru" (bilgi istiyor), "tesekkur" (teşekkür/övgü/emoji, bilgi içermiyor), "deneyim" (kendi hikâyesini paylaşıyor), "olumsuz" (şikâyet/eleştiri), "spam", "diger".

İKİ SEÇENEK: Hesap sahibi seçsin diye aynı yoruma iki FARKLI cevap yaz; ikisi de tek başına yeterli ve yukarıdaki kurallara uygun olsun.
- answer: kısa ve net; sorunun cevabını doğrudan verir (1–2 cümle).
- answer2: daha sıcak ve ayrıntılı; şartları ve atılacak adımı da anlatır (3–4 cümle). answer'ın yalnız kelimeleri değişmiş hâli olmasın.
- Yorum yalnız bir il/ilçe adıysa kişi gönderideki konuyu kendi yeri için soruyordur: o yer için kaynakta bilgi yoksa bunu dürüstçe söyle, gönderideki yola göre kime ve ne soracağını yaz.

GÖNDERİ AÇIKLAMASI:
${caption.slice(0, 2200)}

YORUM: ${comment.slice(0, 1000)}

BİLGİ BANKASI:
${kb.text}

Yalnız JSON:
{"type":"soru","answer":"1. seçenek (spam ise boş)","answer2":"2. seçenek (spam ise boş)","used":["hak:id, urun:id veya bilgi:id"],"confidence":"high|low","note":"admin için kısa not"}`);
  const answer = String(out?.answer ?? "").trim();
  let answer2 = String(out?.answer2 ?? "").trim();
  if (!answer || answer2 === answer) answer2 = "";
  const used: string[] = Array.isArray(out?.used) ? out.used.map(String).filter((u: string) => kb.sources[u]) : [];
  const srcText = [...new Set(used.map((u) => kb.sources[u]))].join(" · ");
  const bad = answer ? unknownNumbers(`${answer} ${answer2}`, kb.text, caption, comment) : [];
  return {
    type: String(out?.type ?? "diger"),
    answer,
    answer2,
    sources: srcText,
    confidence: bad.length ? "low" : String(out?.confidence ?? "low"),
    note: [String(out?.note ?? ""), bad.length ? `⚠️ Kaynaklarda olmayan rakam: ${bad.join(", ")}` : ""].filter(Boolean).join(" "),
  };
}

// ---------------------------------------------------------------- Tarama

async function scan() {
  const settings = (await getState("comment_settings")) ?? {};
  const st = (await getState("comment_scan")) ?? {};
  const cutoff = new Date(Date.now() - LOOKBACK_DAYS * 24 * 3600_000);
  const started = new Date();

  // 1) Son 15 gönderideki cevaplanmamış, son LOOKBACK_DAYS gündeki tüm yorumları topla.
  const media = await igGet(`${IG_USER_ID}/media`, { fields: "id,caption,permalink,timestamp,comments_count", limit: "15" });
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
  const pending = cands
    .filter((x) => !seen.has(String(x.c.id)))
    .sort((a, b) => new Date(b.c.timestamp).getTime() - new Date(a.c.timestamp).getTime());

  // 3) En yenisinden başlayarak en fazla MAX_NEW_PER_SCAN tanesini işle; kalan sonraki taramaya.
  let created = 0;
  const now = Date.now();
  const tries: Record<string, number> = {};
  for (const [k, t] of Object.entries(st.tries ?? {})) if (now - Number(t) < 4 * 24 * 3600_000) tries[k] = Number(t);
  for (const { c, m } of pending.slice(0, MAX_NEW_PER_SCAN)) {
    let d: Any;
    try {
      d = await draftReply(c.text, m.caption ?? "");
    } catch (e) {
      // Yapay zekâ yoğun/kotasız: boş kart atma, sonraki taramada yeniden dene.
      console.error("taslak", c.id, String(e).slice(0, 200));
      tries[c.id] ??= now;
      if (now - tries[c.id] < RETRY_MS) continue;
      d = { type: "diger", answer: "", sources: "", confidence: "low", note: "Yapay zekâ 6 saattir cevap veremedi, bu yorumu elle cevaplaman gerekiyor." };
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
  const waiting = Math.max(0, pending.length - created);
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
    : "\n\n(Cevap önerilmedi)";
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

