// Engelsiz Admin — Trend avcısı.
//
// Her akşam 20:00'de (TR) takip listesindeki Instagram hesaplarının son
// paylaşımlarına bakar (business_discovery, ücretsiz). Bir gönderi o hesabın
// kendi ortalamasının belirgin üstünde ilgi gördüyse admine Telegram'dan
// kısa rapor + Engelsiz Club uyarlama fikri gönderir. "💡 Fikir kutusuna at"
// ile fikir admin_ideas'a kaydedilir. Hiçbir şeyi kendi başına paylaşmaz.
//
// Çağrılar (x-story-key başlığıyla):
//   { action: "scan" }                 pg_cron, her gün 17:00 UTC
//   { action: "test" }                 elle deneme (son 7 gün, gönderilmiş olanları da gösterir)
//   { action: "incele", account, kod } mesaj atmaz: tek gönderinin bildirim metnini döndürür (kod = linkteki kısa ad)
//   { action: "callback", cq }         admin-bot, tridea düğmesi
//   { action: "command", text }        admin-bot, /trend komutları
//
// Deploy: npx supabase functions deploy trend-bot --no-verify-jwt --project-ref qycrkqwqrysypvqaipqn

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { aiFetch } from "./sayac.ts";
import { TOKEN, IG_TOKEN, IG_USER_ID, ADMIN_CHAT_ID, GEMINI_KEY, SUPABASE_URL, SERVICE_KEY, KEY } from "./config.ts";
import { yedek } from "./yedek.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

const MODELS = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-flash-lite-latest"];

const DEFAULT_ACCOUNTS = [
  "tcailesosyal", "ergoterapist", "tohumotizm", "downturkiye", "otizmvakfi",
  "engellilerkonfederasyonu", "ayress.akademi", "engelsizbilisim", "engellihaklarirehberi",
];
const MULTIPLIER = 2.5;   // hesabın kendi ortancasının kaç katı "trend" sayılır
const MAX_PER_DAY = 5;
const MANUAL_DAYS = 30; // elle taramada kaç gün geriye bakılır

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
async function getState(key: string): Promise<Any> {
  const { data } = await db().from("bot_state").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}
async function setState(key: string, value: unknown) {
  await db().from("bot_state").upsert({ key, value, updated_at: new Date().toISOString() });
}
async function accounts(): Promise<string[]> {
  const v = await getState("trend_accounts");
  return Array.isArray(v?.list) && v.list.length ? v.list : DEFAULT_ACCOUNTS;
}

async function discover(username: string, limit = 25, kapak = true): Promise<Any> {
  const fields = `business_discovery.username(${username}){username,name,followers_count,` +
    `media.limit(${limit}){id,caption,like_count,comments_count,media_type,media_product_type,media_url,${kapak ? "thumbnail_url," : ""}permalink,timestamp}}`;
  const q = new URLSearchParams({ fields, access_token: IG_TOKEN });
  const r = await fetch(`https://graph.facebook.com/${IG_USER_ID}?${q}`);
  const j = await r.json().catch(() => ({}));
  // Kapak alanı kabul edilmezse onsuz dene.
  if (j?.error && kapak && /thumbnail_url/.test(String(j.error.message))) return discover(username, limit, false);
  if (j?.error) throw new Error(j.error.message);
  return j.business_discovery;
}

function score(m: Any) {
  return (Number(m.like_count) || 0) + 3 * (Number(m.comments_count) || 0);
}
function median(a: number[]) {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}

/** Açıklamanın okunur kısmı: etiketler, @hesaplar ve linkler atılır. */
export function ozet(caption: unknown, n = 350): string {
  const s = String(caption ?? "").replace(/https?:\/\/\S+/g, " ").replace(/[#@][\p{L}\p{N}_.]+/gu, " ")
    .split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => /[\p{L}\p{N}]/u.test(x)).join(" · ");
  return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + "…" : s;
}

/** Gönderinin görseli; Reels'te kapak, o yoksa ve açıklama kısaysa videonun kendisi. Alınamazsa boş. */
async function medya(m: Any): Promise<Any[]> {
  const video = !m.thumbnail_url && (m.media_type === "VIDEO" || m.media_product_type === "REELS");
  const adres = m.thumbnail_url || m.media_url;
  if (!adres || (video && ozet(m.caption).length >= 80)) return [];
  try {
    const r = await fetch(adres, { signal: AbortSignal.timeout(20_000) });
    const tip = String(r.headers.get("content-type") ?? "").split(";")[0];
    const sinir = video ? 12_000_000 : 6_000_000;
    if (!r.ok || !/^(image|video)\//.test(tip) || Number(r.headers.get("content-length") ?? 0) > sinir) { await r.body?.cancel(); return []; }
    const b = new Uint8Array(await r.arrayBuffer());
    if (b.length > sinir) return [];
    let s = "";
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
    return [{ inlineData: { mimeType: tip, data: btoa(s) } }];
  } catch (e) {
    console.error("trend medya", String(e).slice(0, 150));
    return [];
  }
}

async function gemini(prompt: string, ek: Any[] = []): Promise<Any> {
  let lastErr: unknown;
  for (const model of MODELS) {
    try {
      const res = await aiFetch("trend-bot", model, `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(ek.length ? 45_000 : 25_000),
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [...ek, { text: prompt }] }],
            generationConfig: { temperature: 0.4, maxOutputTokens: 500, responseMimeType: "application/json" },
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
  const y = await yedek([...ek.filter((p) => /^image/.test(p.inlineData?.mimeType)), { text: prompt }], 500);
  if (y) return y;
  throw lastErr ?? new Error("Gemini yanıt vermedi");
}

const TYPE: Record<string, string> = { REELS: "🎬 Reels", CAROUSEL_ALBUM: "🖼 Karusel", IMAGE: "📷 Gönderi", VIDEO: "🎬 Video" };

/** Elle tarama ("🔍 Şimdi tara" düğmesi ya da /trend tara). Son 30 gün, daha önce gönderilenler hariç. */
async function manualScan() {
  const say = (text: string) => tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text });
  const last = await getState("trend_manual");
  if (last?.running && Date.now() - Number(last.at) < 3 * 60_000) {
    await say("⏳ Tarama zaten sürüyor, birazdan sonuçlar gelir.");
    return;
  }
  await setState("trend_manual", { running: true, at: Date.now() });
  try {
    await say("🔍 Hesaplara bakıyorum, 1-2 dakika sürebilir…");
    const r = await run(false, true);
    const bad = r.errors.length ? `\n\n⚠️ Okunamayan hesaplar:\n${r.errors.join("\n")}` : "";
    await say((r.found
      ? `✅ Tarama bitti: son ${MANUAL_DAYS} günden en güçlü ${r.found} yeni trendi gönderdim.` +
        (r.left ? `\nSırada ${r.left} trend daha var, devamı için tekrar "Şimdi tara"ya bas.` : "")
      : `📈 Tarama bitti: son ${MANUAL_DAYS} günde daha önce göndermediğim yeni bir trend yok.`) + bad);
  } catch (e) {
    console.error("manual scan", String(e));
    await say("⚠️ Tarama yarıda kaldı. Biraz sonra tekrar dener misin?");
  } finally {
    await setState("trend_manual", { running: false, at: Date.now() });
  }
}

/** İşi arka planda sürdür ki çağıran bot beklemesin. */
async function background(job: Promise<unknown>) {
  const rt = (globalThis as Any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(job);
  else await job;
}

/** Bildirim metni ve fikir kutusuna gidecek fikir. */
async function hazirla(m: Any): Promise<{ text: string; fikir: string; foto: string }> {
  let out: Any = {};
  const ek = await medya(m);
  try {
    out = await gemini(`Bir Instagram gönderisi kendi hesabının ortalamasından çok daha fazla ilgi gördü.
Hesap: @${m.account} (${m.accountName ?? ""})
Tür: ${m.media_product_type || m.media_type}
Açıklama: ${String(m.caption ?? "").slice(0, 1500)}

1) "konu": gönderinin ne hakkında olduğunu, hiç görmemiş biri anlasın diye 1-2 açık cümleyle yaz: hangi konu, kim için, ne söylüyor. ${ek.length ? "Ekteki görsele/videoya ve üzerindeki yazılara da bak. " : ""}Açıklamada${ek.length ? " ve görselde" : ""} olmayan şey uydurma; "güncel bir konuyu ele alıyor" gibi genel laf yazma. Konu tam anlaşılmıyorsa üç alanı da boş bırak.
2) "neden": neden ilgi görmüş olabilir, tek kısa cümle (ör. güçlü hook, kaydetmelik liste, duygusal hikâye).
3) "fikir": Engelsiz Club (özel gereksinimli bireyler ve aileleri için haklar, destekler, uzmanlar, ikinci el ilanlar uygulaması; sayfasında HERKESİ ilgilendiren sosyal haklar, kanunlar, SGK, çalışma, sağlık, tüketici ve kira bilgilerini de paylaşır) için bu formatı KOPYALAMADAN uyarlayan tek cümlelik karusel/Reels fikri. Gönderi herkesi ilgilendiren bir hak ya da kanunu anlatıyorsa fikri de herkese yönelik yaz, zorla engellilikle ilişkilendirme. Rakam uydurma. "Engelli çocuk" yerine "özel gereksinimli çocuk" de.
Yalnız JSON: {"konu":"","neden":"","fikir":""}`, ek);
  } catch (e) {
    out = {};
    console.error("trend gemini", String(e));
  }
  // Yapay zekâ cevap vermediyse açıklamanın kendisi, o da bir şey anlatmıyorsa açıkça söyle.
  const kisa = ozet(m.caption);
  const belirsiz = !out.konu && kisa.length < 60;
  if (!out.konu) out.konu = kisa.length >= 60 ? kisa : `Konu çıkarılamadı${kisa ? ` (açıklamada yalnız "${kisa}" yazıyor)` : " (açıklama boş)"}.`;
  const likes = m.like_count == null ? "gizli" : new Intl.NumberFormat("tr-TR").format(m.like_count);
  const text = `📈 <b>Trend</b> — @${esc(m.account)} · ${TYPE[m.media_product_type] ?? TYPE[m.media_type] ?? "Gönderi"}\n` +
    `🔥 Ortalamasının <b>${m.ratio.toFixed(1)} katı</b> ilgi (❤️ ${likes} · 💬 ${m.comments_count ?? 0})\n\n` +
    (out.konu ? `📝 ${esc(out.konu)}\n` : "") +
    (out.neden ? `🎯 ${esc(out.neden)}\n` : "") +
    (out.fikir ? `\n💡 <b>Engelsiz Club için:</b> ${esc(out.fikir)}\n` : "") +
    `\n🔗 <a href="${esc(m.permalink)}">Gönderiyi aç</a>`;
  // Konu çıkmadıysa gönderinin görseli bildirime eklenir, böylece açmadan görülür.
  const foto = belirsiz ? String(m.thumbnail_url || (m.media_type !== "VIDEO" && m.media_url) || "") : "";
  return { text, fikir: out.fikir || out.konu, foto };
}

async function run(test: boolean, manual = false) {
  const list = await accounts();
  const sentState = (await getState("trend_sent")) ?? {};
  const sent = new Set<string>(Array.isArray(sentState.ids) ? sentState.ids : []);
  const now = Date.now();
  const windowMs = (manual ? MANUAL_DAYS : test ? 7 : 3) * 86400_000;
  const cands: Any[] = [];
  const errors: string[] = [];

  for (const u of list) {
    try {
      // 30 gün için daha çok gönderi gerekir; Instagram büyük isteği reddederse 25'e düş.
      const b = manual ? await discover(u, 100).catch(() => discover(u)) : await discover(u);
      const media: Any[] = b?.media?.data ?? [];
      const older = media.filter((m) => now - Date.parse(m.timestamp) > 2 * 86400_000).map(score);
      const base = median(older.length >= 5 ? older : media.map(score));
      if (!base) continue;
      for (const m of media) {
        const age = now - Date.parse(m.timestamp);
        if (age > windowMs) continue;
        if (!test && sent.has(m.id)) continue;
        const ratio = score(m) / base;
        if (ratio >= MULTIPLIER) cands.push({ ...m, account: b.username, accountName: b.name, ratio, base });
      }
    } catch (e) {
      errors.push(`${u}: ${String(e).slice(0, 80)}`);
    }
  }

  cands.sort((a, b) => b.ratio - a.ratio);
  const top = cands.slice(0, MAX_PER_DAY);
  const ideas: Record<string, Any> = (await getState("trend_ideas")) ?? {};

  for (const m of top) {
    const { text, fikir, foto } = await hazirla(m);
    ideas[m.id] = { fikir, url: m.permalink, account: m.account };
    const reply_markup = { inline_keyboard: [[{ text: "💡 Fikir kutusuna at", callback_data: `tridea:${m.id}` }]] };
    const gitti = foto && (await tg("sendPhoto", { chat_id: ADMIN_CHAT_ID, photo: foto, caption: text, parse_mode: "HTML", reply_markup }))?.ok;
    if (!gitti) await tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text, parse_mode: "HTML", disable_web_page_preview: true, reply_markup });
    sent.add(m.id);
  }

  // Durum: gönderilenler (son 500) ve fikir metinleri (son 100)
  await setState("trend_sent", { ids: [...sent].slice(-500) });
  const keys = Object.keys(ideas).slice(-100);
  await setState("trend_ideas", Object.fromEntries(keys.map((k) => [k, ideas[k]])));

  if (test && !top.length) {
    await tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text: "📈 Trend avcısı denemesi: son 7 günde ortalamanın belirgin üstünde ilgi gören gönderi bulunamadı." });
  }
  if (errors.length && test) {
    await tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text: `⚠️ Okunamayan hesaplar:\n${errors.join("\n")}` });
  }
  return { found: top.length, left: cands.length - top.length, errors };
}

async function handleCallback(cq: Any) {
  if (String(cq?.message?.chat?.id) !== ADMIN_CHAT_ID) return;
  const [, mediaId] = String(cq.data ?? "").split(":");
  if (mediaId === "scan") {
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Tarama başlıyor 🔍" });
    await background(manualScan());
    return;
  }
  const ideas: Record<string, Any> = (await getState("trend_ideas")) ?? {};
  const it = ideas[mediaId];
  if (!it) {
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Fikir bulunamadı" });
    return;
  }
  const { data, error } = await db().from("admin_ideas").insert({
    title: String(it.fikir).slice(0, 70),
    note: `Trend: @${it.account}\n${it.fikir}`,
    url: it.url,
  }).select("id").single();
  await tg("answerCallbackQuery", { callback_query_id: cq.id, text: error ? "Hata: " + error.message : `💡 Kaydedildi #${data?.id}` });
  if (!error) {
    await tg("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
  }
}

async function handleCommand(text: string) {
  const parts = text.trim().split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const handle = (parts[1] ?? "").replace(/^@/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "").toLowerCase();
  if (cmd === "/trend" && handle === "tara") {
    await background(manualScan());
    return;
  }
  let list = await accounts();
  if (cmd === "/trendekle" && handle) {
    try {
      const b = await discover(handle);
      if (!b) throw new Error("bulunamadı");
      if (!list.includes(handle)) list = [...list, handle];
      await setState("trend_accounts", { list });
      await tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text: `✅ @${handle} eklendi (${b.name ?? ""}, ${b.followers_count ?? "?"} takipçi).` });
    } catch {
      await tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text: `⚠️ @${handle} okunamadı. Hesap işletme ya da içerik üreticisi hesabı olmalı ve kullanıcı adı doğru yazılmalı.` });
    }
    return;
  }
  if (cmd === "/trendsil" && handle) {
    list = list.filter((h) => h !== handle);
    await setState("trend_accounts", { list });
    await tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text: `🗑 @${handle} listeden çıkarıldı.` });
    return;
  }
  await tg("sendMessage", {
    chat_id: ADMIN_CHAT_ID,
    parse_mode: "HTML",
    text: `📈 <b>Trend avcısı</b> — her akşam 20:00\n\nTakip edilen hesaplar:\n${list.map((h) => `• @${esc(h)}`).join("\n")}\n\n` +
      `Eklemek: <code>/trendekle kullaniciadi</code>\nÇıkarmak: <code>/trendsil kullaniciadi</code>\nSon 30 günü hemen taramak: aşağıdaki düğme ya da <code>/trend tara</code>`,
    reply_markup: { inline_keyboard: [[{ text: "🔍 Şimdi tara", callback_data: "tridea:scan" }]] },
  });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { ok: false });
  if (!KEY || req.headers.get("x-story-key") !== KEY) return json(403, { ok: false });
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === "scan") return json(200, { ok: true, ...(await run(false)) });
    if (body.action === "test") return json(200, { ok: true, ...(await run(true)) });
    if (body.action === "incele") {
      const b = await discover(String(body.account), 100).catch(() => discover(String(body.account)));
      const m = (b?.media?.data ?? []).find((x: Any) => String(x.permalink).includes(`/${body.kod}/`));
      if (!m) return json(404, { ok: false, error: "gönderi bulunamadı" });
      return json(200, { ok: true, medya: m.thumbnail_url ? "kapak" : m.media_url ? "dosya" : "yok", ...(await hazirla({ ...m, account: b.username, accountName: b.name, ratio: 1 })) });
    }
    if (body.action === "callback") {
      await handleCallback(body.cq);
      return json(200, { ok: true });
    }
    if (body.action === "command") {
      await handleCommand(String(body.text ?? ""));
      return json(200, { ok: true });
    }
    return json(400, { ok: false, error: "bilinmeyen istek" });
  } catch (e) {
    console.error(e);
    return json(500, { ok: false, error: String(e).slice(0, 300) });
  }
});

