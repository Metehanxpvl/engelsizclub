// Engelsiz Admin — Instagram yorum asistanı.
//
// 10 dakikada bir son gönderilerin yorumlarını tarar. Her yeni yorum için
// uygulamanın kendi bilgi bankasından (app_rights = Hak Sorgulama,
// destek_sorgu_urunler = Destek Sorgulama) cevap taslağı hazırlar ve
// Engelsiz Admin Telegram botuna yollar. "✅ Gönder" denmeden hiçbir cevap gitmez.
// Tek istisna: ayarlardan açılırsa, bilgi içermeyen teşekkür yorumlarına
// kısa bir teşekkürle otomatik cevap (bot_state.comment_settings.auto_thanks).
//
// Çağrılar (x-story-key başlığıyla; anahtar bot token'ından türetilir):
//   { action: "scan" }                       pg_cron, 10 dk'da bir
//   { action: "callback", cq }               admin-bot, cm* düğmeleri
//   { action: "custom", id, text }           admin-bot, taslağa yanıtla düzeltme
//
// Deploy: npx supabase functions deploy comment-bot --no-verify-jwt --project-ref qycrkqwqrysypvqaipqn

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

// deno-lint-ignore no-explicit-any
type Any = any;

const TOKEN = (Deno.env.get("ADMIN_BOT_TOKEN") ?? "").trim();
const IG_TOKEN = (Deno.env.get("IG_ACCESS_TOKEN") ?? "").trim();
const IG_USER_ID = (Deno.env.get("IG_USER_ID") ?? "").trim() || "17841439488944164";
const IG_USERNAME = "engelsizclub";
const ADMIN_CHAT_ID = (Deno.env.get("ADMIN_CHAT_ID") ?? "").trim() || "5578986711";
const GEMINI_KEY = (Deno.env.get("GEMINI_API_KEY") ?? Deno.env.get("AI_API_KEY") ?? "").trim();
const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const MODELS = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-flash-lite-latest"];
const MAX_NEW_PER_SCAN = 10;
const THANKS = [
  "Çok teşekkür ederiz 💚",
  "Ne mutlu bize, teşekkürler 🙏💚",
  "Desteğiniz için teşekkürler 💚",
  "Teşekkür ederiz, iyi ki varsınız 💚",
];

const KEY = TOKEN
  ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("engelsiz-story:" + TOKEN)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48)
  : "";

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
  const [{ data: rights }, { data: urunler }] = await Promise.all([
    db().from("app_rights")
      .select("id,title,amount,description,min_rate,max_age,income_limit,steps,where_text")
      .eq("active", true).order("sort_order"),
    db().from("destek_sorgu_urunler")
      .select("id,category,name,sut_price,renew_months,sut_year")
      .eq("is_active", true).order("category_sort").order("sort_order"),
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
    const steps = Array.isArray(r.steps) ? r.steps.slice(0, 4).join(" / ") : "";
    lines.push(`[hak:${r.id}] ${r.title} — ${r.amount ?? ""}${cond ? ` (${cond})` : ""}. ${String(r.description ?? "").replace(/\s+/g, " ").slice(0, 300)} Adımlar: ${steps} Nereden: ${r.where_text ?? ""}`);
  }
  lines.push("", "## SGK DESTEKLİ ÜRÜNLER (uygulamadaki Destek Sorgulama, SUT tutarları)");
  for (const u of urunler ?? []) {
    sources[`urun:${u.id}`] = `SGK SUT ${u.sut_year ?? ""}`.trim();
    lines.push(`[urun:${u.id}] ${u.category} / ${u.name}: SUT ${u.sut_price ?? "?"} TL${u.renew_months ? `, ${u.renew_months} ayda bir yenilenir` : ""}${u.sut_year ? ` (SUT ${u.sut_year})` : ""}`);
  }
  kbCache = { text: lines.join("\n"), sources };
  return kbCache;
}

// ---------------------------------------------------------------- Gemini

async function gemini(prompt: string): Promise<Any> {
  let lastErr: unknown;
  for (const model of MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(30_000),
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 700, responseMimeType: "application/json" },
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
  throw lastErr ?? new Error("Gemini yanıt vermedi");
}

/** Cevaptaki her rakam bilgi bankasında ya da yorumun kendisinde geçmeli. */
function unknownNumbers(answer: string, ...sources: string[]) {
  const pool = sources.join(" ").replace(/\./g, "");
  const nums = (answer.match(/\d[\d.,]*/g) ?? []).map((n) => n.replace(/\./g, "").replace(/,$/, ""));
  return nums.filter((n) => n.length && !pool.includes(n));
}

async function draftReply(comment: string, caption: string) {
  const kb = await knowledge();
  const out = await gemini(`Sen Engelsiz Club Instagram hesabının yorum asistanısın. Engelsiz Club; özel gereksinimli bireyler ve aileleri için haklar, destekler, uzmanlar ve ikinci el ilanlar sunan ücretsiz bir uygulama (engelsizclub.com).

Görevin: aşağıdaki yorumu sınıflandırmak ve gerekiyorsa kısa bir cevap TASLAĞI yazmak. Taslağı bir insan kontrol edecek.

KESİN KURALLAR:
- Bilgi YALNIZ aşağıdaki BİLGİ BANKASI'ndan gelir. Orada olmayan hiçbir rakam, oran, tarih, şart, kurum adı yazma.
- Bilgi bankasında cevap yoksa ya da kişiye özel bir durumsa (rapor oranı, gelir vb. bilinmiyorsa) kesin konuşma; "Engelsiz Club uygulamasındaki Hak Sorgulama bölümünden durumunuza özel kontrol edebilirsiniz" gibi yönlendir.
- Tıbbi teşhis/tedavi önerisi ve kesin hukuki hüküm verme.
- Kişisel bilgi (TC, telefon, adres) isteme.
- "Engelli çocuk" yerine "özel gereksinimli çocuk" de. Saygılı "siz" dili, sıcak ama kısa: en fazla 3 cümle, en fazla 1 emoji (💚).
- Hakaret/spam/reklam yorumlarına cevap yazma.

type değerleri: "soru" (bilgi istiyor), "tesekkur" (teşekkür/övgü/emoji, bilgi içermiyor), "deneyim" (kendi hikâyesini paylaşıyor), "olumsuz" (şikâyet/eleştiri), "spam", "diger".

GÖNDERİ AÇIKLAMASI: ${caption.slice(0, 600)}
YORUM: ${comment.slice(0, 1000)}

BİLGİ BANKASI:
${kb.text}

Yalnız JSON:
{"type":"soru","answer":"cevap taslağı (spam ise boş)","used":["hak:id veya urun:id"],"confidence":"high|low","note":"admin için kısa not"}`);
  const answer = String(out?.answer ?? "").trim();
  const used: string[] = Array.isArray(out?.used) ? out.used.map(String).filter((u: string) => kb.sources[u]) : [];
  const srcText = [...new Set(used.map((u) => kb.sources[u]))].join(" · ");
  const bad = answer ? unknownNumbers(answer, kb.text, comment) : [];
  return {
    type: String(out?.type ?? "diger"),
    answer,
    sources: srcText,
    confidence: bad.length ? "low" : String(out?.confidence ?? "low"),
    note: [String(out?.note ?? ""), bad.length ? `⚠️ Bilgi bankasında olmayan rakam: ${bad.join(", ")}` : ""].filter(Boolean).join(" "),
  };
}

// ---------------------------------------------------------------- Tarama

async function scan() {
  const settings = (await getState("comment_settings")) ?? {};
  const st = (await getState("comment_scan")) ?? {};
  const firstRun = !st.since;
  // İlk çalıştırmada son 24 saati al; sonra kaldığı yerden.
  const since = st.since ? new Date(st.since) : new Date(Date.now() - 24 * 3600_000);
  const started = new Date();

  const media = await igGet(`${IG_USER_ID}/media`, { fields: "id,caption,permalink,timestamp,comments_count", limit: "15" });
  let created = 0;
  for (const m of media.data ?? []) {
    if (!m.comments_count || created >= MAX_NEW_PER_SCAN) continue;
    const cs = await igGet(`${m.id}/comments`, {
      fields: "id,text,username,timestamp,replies{username}",
      limit: "50",
    });
    for (const c of cs.data ?? []) {
      if (created >= MAX_NEW_PER_SCAN) break;
      if (!c.text || String(c.username).toLowerCase() === IG_USERNAME) continue;
      if (new Date(c.timestamp) < since) continue;
      if ((c.replies?.data ?? []).some((r: Any) => String(r.username).toLowerCase() === IG_USERNAME)) continue;
      const { data: exists } = await db().from("comment_queue").select("id").eq("comment_id", c.id).maybeSingle();
      if (exists) continue;

      let d: Any;
      try {
        d = await draftReply(c.text, m.caption ?? "");
      } catch (e) {
        d = { type: "diger", answer: "", sources: "", confidence: "low", note: `Taslak hazırlanamadı: ${String(e).slice(0, 120)}` };
      }
      const { data: row } = await db().from("comment_queue").insert({
        comment_id: c.id, media_id: m.id, username: c.username, text: c.text,
        kind: d.type, draft: d.answer, sources: d.sources, note: d.note,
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
  }
  await setState("comment_scan", { since: started.toISOString(), first_run_done: true });
  return { created, firstRun };
}

const TYPE_LABEL: Record<string, string> = {
  soru: "❓ Soru", tesekkur: "💚 Teşekkür", deneyim: "🫶 Deneyim", olumsuz: "⚠️ Olumsuz", spam: "🚫 Spam", diger: "💬 Yorum",
};

async function sendCard(id: number, c: Any, m: Any, d: Any) {
  const head = `${TYPE_LABEL[d.type] ?? "💬 Yorum"} — <b>Yorum #${id}</b>\n` +
    `👤 @${esc(c.username)} · <a href="${esc(m.permalink ?? "")}">gönderi</a>\n` +
    `📝 ${esc(String(m.caption ?? "").split("\n")[0].slice(0, 80))}\n\n` +
    `«${esc(c.text.slice(0, 900))}»`;
  const draft = d.answer
    ? `\n\n✍️ <b>Cevap taslağı</b>${d.confidence === "high" ? "" : " (kontrol et)"}:\n${esc(d.answer)}` +
      (d.sources ? `\n📚 Dayanak: ${esc(d.sources)}` : "")
    : "\n\n(Cevap önerilmedi)";
  const note = d.note ? `\n\nℹ️ ${esc(d.note)}` : "";
  const foot = `\n\n✏️ Kendi cevabını yazmak için bu mesajı <b>yanıtla</b>.`;
  const buttons = d.answer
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
  const [act, idStr] = String(cq.data ?? "").split(":");
  const id = Number(idStr);
  const msgId = cq.message.message_id;
  if (act === "cmskip") {
    await db().from("comment_queue").update({ status: "atlandi" }).eq("id", id);
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Cevaplanmayacak" });
    await tg("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: msgId, reply_markup: { inline_keyboard: [] } });
    return;
  }
  if (act === "cmsend") {
    const { data: q } = await db().from("comment_queue").select("draft").eq("id", id).single();
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Gönderiliyor…" });
    try {
      await sendReply(id, String(q?.draft ?? ""));
      await tg("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: msgId, reply_markup: { inline_keyboard: [] } });
      await tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text: `✅ Yorum #${id} cevaplandı.`, reply_to_message_id: msgId });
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
