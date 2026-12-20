// Engelsiz Admin — Otomatik story taslakları.
//
// Taslak üretir (1080x1920 PNG, "22 hak karuseli" tarzı), R2'ye yükler ve
// Engelsiz Admin Telegram botuna önizleme olarak yollar. "📤 Paylaş" denince
// Instagram story olarak paylaşır. Onaysız hiçbir şey paylaşılmaz.
//
// Kaynaklar:
//   kampanya  → yeni aktif kampanyalar (15 dk'da bir tarama)
//   kariyer   → yeni kamu ilanı eklenen günlerde 09:00 özeti (İŞKUR kataloğu)
//   etkinlik  → perşembe 19:00 "bu hafta sonu" özeti
//   haber     → admin-bot'ta "Yayınla" denen duyuru
//
// Çağrılar (hepsi x-story-key başlığıyla; anahtar bot token'ından türetilir):
//   { action: "scan" }                     pg_cron, 15 dk'da bir
//   { action: "haber", id }                admin-bot, duyuru yayınlanınca
//   { action: "callback", cq }             admin-bot, st* düğmeleri
//   { action: "test", kinds? }             elle deneme (durum kaydını değiştirmez)
//
// Secrets: ADMIN_BOT_TOKEN, IG_ACCESS_TOKEN, GEMINI_API_KEY, R2_* (hepsi mevcut)
//          IG_USER_ID (isteğe bağlı), ADMIN_CHAT_ID (isteğe bağlı)
// Deploy: npx supabase functions deploy story-bot --no-verify-jwt --project-ref qycrkqwqrysypvqaipqn

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { aiFetch } from "./sayac.ts";
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { initWasm, Resvg } from "https://esm.sh/@resvg/resvg-wasm@2.6.2";
import { storySvg } from "./story_svg.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

const TOKEN = (Deno.env.get("ADMIN_BOT_TOKEN") ?? "").trim();
const IG_TOKEN = (Deno.env.get("IG_ACCESS_TOKEN") ?? "").trim();
const IG_USER_ID = (Deno.env.get("IG_USER_ID") ?? "").trim() || "17841439488944164";
const ADMIN_CHAT_ID = (Deno.env.get("ADMIN_CHAT_ID") ?? "").trim() || "5578986711";
const GEMINI_KEY = (Deno.env.get("GEMINI_API_KEY") ?? Deno.env.get("AI_API_KEY") ?? "").trim();
const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const STORY_LINK = "https://engelsizclub.com";
const R2_PUBLIC = (Deno.env.get("R2_PUBLIC_URL") ?? "").replace(/\/$/, "");
const KARIYER_URLS = [
  "https://raw.githubusercontent.com/Metehanxpvl/engelsizclub/main/web/engelsiz-kariyer.json",
  "https://www.engelsizclub.com/engelsiz-kariyer.json",
];
const MODELS = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-flash-lite-latest"];
const FONT_URLS = [
  "https://unpkg.com/@expo-google-fonts/poppins@0.4.1/800ExtraBold/Poppins_800ExtraBold.ttf",
  "https://unpkg.com/@expo-google-fonts/poppins@0.4.1/600SemiBold/Poppins_600SemiBold.ttf",
];

async function deriveKey(salt: string) {
  if (!TOKEN) return "";
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + TOKEN));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48);
}
const STORY_KEY = await deriveKey("engelsiz-story:");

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

// ---------------------------------------------------------------- Tarih (İstanbul)

function trParts(d = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false,
    }).formatToParts(d).map((x) => [x.type, x.value]),
  );
  return { ymd: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, weekday: String(p.weekday) };
}
function addDays(ymd: string, n: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function fmtTr(n: number) {
  return new Intl.NumberFormat("tr-TR").format(n);
}

// ---------------------------------------------------------------- Durum

async function getState(key: string): Promise<Any> {
  const { data } = await db().from("bot_state").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}
async function setState(key: string, value: unknown) {
  await db().from("bot_state").upsert({ key, value, updated_at: new Date().toISOString() });
}

// ---------------------------------------------------------------- Görsel

const LOGO_URLS = [
  "https://raw.githubusercontent.com/Metehanxpvl/engelsizclub/main/web/icons/Icon-192.png",
  "https://www.engelsizclub.com/icons/Icon-192.png",
];
let logoB64: string | null = null;

async function getLogo(): Promise<string> {
  if (logoB64 !== null) return logoB64;
  for (const u of LOGO_URLS) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok) continue;
      const bin = new Uint8Array(await r.arrayBuffer());
      let s = "";
      for (let i = 0; i < bin.length; i += 0x8000) s += String.fromCharCode(...bin.subarray(i, i + 0x8000));
      logoB64 = btoa(s);
      return logoB64;
    } catch { /* sonraki */ }
  }
  logoB64 = "";
  return logoB64;
}

let wasmReady: Promise<void> | null = null;
let fontBufs: Uint8Array[] | null = null;

async function renderPng(story: Any): Promise<Uint8Array> {
  if (!wasmReady) {
    wasmReady = initWasm(fetch("https://unpkg.com/@resvg/resvg-wasm@2.6.2/index_bg.wasm"));
  }
  await wasmReady;
  if (!fontBufs) {
    fontBufs = await Promise.all(FONT_URLS.map(async (u) => new Uint8Array(await (await fetch(u)).arrayBuffer())));
  }
  const svg = storySvg(story, await getLogo());
  const r = new Resvg(svg, {
    font: { fontBuffers: fontBufs, loadSystemFonts: false, defaultFontFamily: "Poppins" },
  });
  return r.render().asPng();
}

async function uploadR2(bin: Uint8Array, key: string): Promise<string> {
  const accountId = Deno.env.get("R2_ACCOUNT_ID") ?? "";
  const bucket = Deno.env.get("R2_BUCKET_NAME") ?? "engelsizclub-ilanlar";
  const aws = new AwsClient({
    accessKeyId: Deno.env.get("R2_ACCESS_KEY_ID") ?? "",
    secretAccessKey: Deno.env.get("R2_SECRET_ACCESS_KEY") ?? "",
    service: "s3",
    region: "auto",
  });
  const put = await aws.fetch(`https://${accountId}.r2.cloudflarestorage.com/${bucket}/${key}`, {
    method: "PUT",
    headers: { "Content-Type": "image/png", "Content-Length": String(bin.byteLength) },
    body: bin,
  });
  if (!put.ok) throw new Error(`R2 ${put.status}`);
  return `${R2_PUBLIC}/${key}`;
}

/** Instagram yalnız JPEG kabul eder: PNG'yi wsrv.nl üzerinden JPEG olarak verir. */
function jpegUrl(pngUrl: string) {
  return `https://wsrv.nl/?url=${encodeURIComponent(pngUrl)}&output=jpg&q=90`;
}

// ---------------------------------------------------------------- Gemini

async function gemini(prompt: string): Promise<Any> {
  let lastErr: unknown;
  for (const model of MODELS) {
    try {
      const res = await aiFetch("story-bot", model, `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(25_000),
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 800, responseMimeType: "application/json" },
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

/** Gemini'nin önerdiği bir rakam/ifade kaynak metinde aynen geçmiyorsa kullanılmaz. */
function inSource(value: string, source: string) {
  const norm = (s: string) => s.toLocaleLowerCase("tr").replace(/\s+/g, "");
  return !!value && norm(source).includes(norm(value));
}

// ---------------------------------------------------------------- Story içerikleri

async function kampanyaStory(k: Any) {
  const source = `${k.title}\n${k.description ?? ""}`;
  let out: Any = {};
  try {
    out = await gemini(`Engelsiz Club Instagram story'si için bir firma kampanyasını özetle.
Kurallar: YALNIZ aşağıdaki metinde yazan bilgileri kullan, hiçbir rakam/şart ekleme. Sade Türkçe. "Engelli çocuk" yerine "özel gereksinimli çocuk".
- badge: metinde geçen indirim oranı (örn "%15") ya da tutar; yoksa boş
- title: en fazla 45 karakter, firma adı geçsin
- bullets: metinden en fazla 3 kısa madde (her biri en fazla 45 karakter)

Başlık: ${k.title}
Açıklama: ${k.description ?? ""}

Yalnız JSON: {"badge":"","title":"","bullets":[]}`);
  } catch (e) {
    console.error("kampanya gemini", String(e));
  }
  const badgeOk = out.badge && inSource(String(out.badge), source);
  const bullets = (Array.isArray(out.bullets) ? out.bullets : [])
    .map((b: Any) => String(b).trim()).filter(Boolean).slice(0, 3);
  return {
    tag: "ÜYELERE ÖZEL",
    badge: badgeOk ? String(out.badge) : "YENİ",
    badgeSmall: badgeOk && String(out.badge).includes("%") ? "indirim" : "kampanya",
    title: String(out.title || k.title).slice(0, 80),
    subtitle: [k.city, k.category ? String(k.category).replace(/^./, (c: string) => c.toLocaleUpperCase("tr")) : ""]
      .filter(Boolean).join(" • ") || "Türkiye geneli",
    bullets: bullets.length ? bullets : [String(k.description ?? "").split("\n")[0].slice(0, 90)].filter(Boolean),
    footer: k.member_code_enabled ? "İndirim kodun uygulamada seni bekliyor" : "Kampanya detayları uygulamada",
  };
}

async function loadKariyer(): Promise<Any | null> {
  for (const u of KARIYER_URLS) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(15_000) });
      if (!r.ok) continue;
      const j = await r.json();
      if (Array.isArray(j?.items)) return j;
    } catch { /* sonraki */ }
  }
  return null;
}

function kariyerStory(cat: Any, newKamu: Any[]) {
  const kamuTotal = (cat.items as Any[]).filter((i) => i.sektor === "kamu").length;
  const ozelTotal = (cat.items as Any[]).filter((i) => i.sektor !== "kamu").length;
  const bullets = newKamu.slice(0, 3).map((i) => `${i.title} • ${String(i.city ?? "").split("/")[0].trim()}`);
  return {
    tag: "KAYDET, LAZIM OLACAK",
    badge: String(newKamu.length),
    badgeSmall: "yeni kamu ilanı",
    title: "Engelli kadrosuna yeni kamu ilanları",
    subtitle: `Toplam ${fmtTr(kamuTotal)} kamu + ${fmtTr(ozelTotal)} özel sektör ilanı`,
    bullets,
    footer: "Tüm ilanlar Engelsiz Kariyer’de",
    footer2: "Kaynak: İŞKUR • engelsizclub.com",
  };
}

async function etkinlikStory(today: string) {
  // Bu hafta sonu: önümüzdeki cumartesi-pazar
  const dow = new Date(today + "T12:00:00Z").getUTCDay(); // 0 pazar
  const sat = addDays(today, (6 - dow + 7) % 7);
  const sun = addDays(sat, 1);
  const { data } = await db().from("etkinlikler")
    .select("city,start_date,end_date,status")
    .eq("is_active", true)
    .lte("start_date", sun)
    .limit(5000);
  const rows = (data ?? []).filter((e: Any) =>
    e.status !== "rejected" && String(e.end_date ?? e.start_date) >= sat && e.city);
  const by = new Map<string, number>();
  for (const e of rows) by.set(e.city, (by.get(e.city) ?? 0) + 1);
  const top = [...by.entries()].sort((a, b) => b[1] - a[1]);
  if (!rows.length) return null;
  return {
    tag: "BU HAFTA SONU",
    badge: String(rows.length),
    badgeSmall: "etkinlik",
    title: "Bu hafta sonu çocuklarla gidilecek etkinlikler",
    subtitle: `${top.length} ilde AVM, tiyatro, kültür-sanat`,
    bullets: top.slice(0, 4).map(([c, n]) => `${c}: ${n} etkinlik`),
    footer: "Şehrini seç, etkinliği bul",
    ref: sat,
  };
}

async function haberStory(d: Any) {
  const source = `${d.title}\n${d.body ?? ""}`;
  let out: Any = {};
  try {
    out = await gemini(`Engelsiz Club Instagram story'si için bir haberi özetle.
Kurallar: YALNIZ aşağıdaki metinde yazan bilgileri kullan; rakam, tarih, şart uydurma. Sade Türkçe. "Engelli çocuk" yerine "özel gereksinimli çocuk".
- title: en fazla 60 karakter, merak uyandıran ama abartısız
- bullets: en fazla 3 madde, her biri en fazla 50 karakter
- badge: metinde geçen en önemli tek rakam/oran (örn "%25", "3 ay"); yoksa boş

Başlık: ${d.title}
Metin: ${String(d.body ?? "").slice(0, 6000)}

Yalnız JSON: {"title":"","bullets":[],"badge":""}`);
  } catch (e) {
    console.error("haber gemini", String(e));
  }
  const badgeOk = out.badge && inSource(String(out.badge), source) && String(out.badge).length <= 6;
  const bullets = (Array.isArray(out.bullets) ? out.bullets : []).map((b: Any) => String(b).trim()).filter(Boolean).slice(0, 3);
  return {
    tag: "KAYDET, LAZIM OLACAK",
    badge: badgeOk ? String(out.badge) : "YENİ",
    badgeSmall: badgeOk ? "" : "haber",
    title: String(out.title || d.title).slice(0, 90),
    subtitle: "",
    bullets,
    footer: "Haberin tamamı uygulamada",
  };
}

// ---------------------------------------------------------------- Taslak

const KIND_LABEL: Record<string, string> = {
  kampanya: "🏷 Kampanya", kariyer: "💼 Kariyer", etkinlik: "🎈 Etkinlik", haber: "📰 Haber",
};

async function makeDraft(kind: string, ref: string, story: Any, note = "", test = false) {
  if (!test) {
    const { data: exists } = await db().from("story_queue").select("id").eq("kind", kind).eq("ref", ref).maybeSingle();
    if (exists) return;
  }
  const png = await renderPng(story);
  const key = `stories/${kind}/${ref.replace(/[^a-zA-Z0-9_-]/g, "_")}_${Date.now()}.png`;
  const url = await uploadR2(png, key);
  const { data: row, error } = await db().from("story_queue").insert({
    kind, ref: test ? `test-${ref}-${Date.now()}` : ref, payload: story, image_url: url,
  }).select("id").single();
  if (error || !row) throw new Error(error?.message ?? "kuyruk kaydı yok");
  await tg("sendPhoto", {
    chat_id: ADMIN_CHAT_ID,
    photo: url,
    caption: `${KIND_LABEL[kind] ?? kind} story taslağı #${row.id}${test ? " (deneme)" : ""}${note ? "\n" + note : ""}\n\nPaylaşmadan önce rakamları kontrol et.`,
    reply_markup: {
      inline_keyboard: [[
        { text: "📤 Paylaş", callback_data: `stpub:${row.id}` },
        { text: "📱 Linkli paylaş", callback_data: `stman:${row.id}` },
      ], [
        { text: "❌ Atla", callback_data: `stskip:${row.id}` },
      ]],
    },
  });
}

// ---------------------------------------------------------------- Instagram

async function ig(path: string, params: Record<string, string>) {
  const body = new URLSearchParams({ ...params, access_token: IG_TOKEN });
  const r = await fetch(`https://graph.facebook.com/${path}`, { method: "POST", body });
  const j = await r.json().catch(() => ({}));
  if (j?.error) throw new Error(j.error.error_user_msg || j.error.message || "Instagram hatası");
  return j;
}

async function publish(qid: number) {
  const { data: q } = await db().from("story_queue").select("*").eq("id", qid).single();
  if (!q) throw new Error("taslak bulunamadı");
  if (q.status === "paylasildi") return { already: true };
  const c = await ig(`${IG_USER_ID}/media`, { image_url: jpegUrl(q.image_url), media_type: "STORIES" });
  let lastErr: unknown;
  for (let i = 0; i < 6; i++) {
    await new Promise((r) => setTimeout(r, i === 0 ? 2000 : 4000));
    try {
      const p = await ig(`${IG_USER_ID}/media_publish`, { creation_id: c.id });
      await db().from("story_queue").update({
        status: "paylasildi", ig_media_id: p.id, published_at: new Date().toISOString(), error: null,
      }).eq("id", qid);
      return { id: p.id };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr ?? new Error("paylaşılamadı");
}

async function handleCallback(cq: Any) {
  if (String(cq?.message?.chat?.id) !== ADMIN_CHAT_ID) return;
  const [act, idStr] = String(cq.data ?? "").split(":");
  const id = Number(idStr);
  const msgId = cq.message.message_id;
  const caption = String(cq.message.caption ?? "");
  if (act === "stskip") {
    await db().from("story_queue").update({ status: "atlandi" }).eq("id", id);
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Atlandı" });
    await tg("editMessageCaption", { chat_id: ADMIN_CHAT_ID, message_id: msgId, caption: caption + "\n\n❌ Atlandı" });
    return;
  }
  if (act === "stman") {
    // Link çıkartması API ile eklenemiyor: görseli tam kalite dosya + link olarak gönder, admin telefondan paylaşır.
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Görsel gönderiliyor…" });
    const { data: q } = await db().from("story_queue").select("image_url").eq("id", id).single();
    if (!q?.image_url) return;
    const bin = new Uint8Array(await (await fetch(q.image_url)).arrayBuffer());
    const fd = new FormData();
    fd.append("chat_id", ADMIN_CHAT_ID);
    fd.append("document", new Blob([bin], { type: "image/png" }), `engelsizclub-story-${id}.png`);
    fd.append("caption", "Story görseli (tam kalite). Telefona kaydet.");
    await fetch(`https://api.telegram.org/bot${TOKEN}/sendDocument`, { method: "POST", body: fd });
    await tg("sendMessage", {
      chat_id: ADMIN_CHAT_ID,
      parse_mode: "HTML",
      text: `📱 <b>Linkli story — #${id}</b>\n\n` +
        `1. Yukarıdaki görseli telefonuna kaydet\n` +
        `2. Instagram'da story olarak seç\n` +
        `3. Çıkartmalar → <b>Bağlantı</b>\n` +
        `4. Linke dokunup kopyala, yapıştır:\n<code>${STORY_LINK}</code>\n` +
        `5. Çıkartmayı alttaki yeşil düğmenin üstüne koy ve paylaş`,
    });
    await db().from("story_queue").update({ status: "manuel" }).eq("id", id);
    await tg("editMessageCaption", {
      chat_id: ADMIN_CHAT_ID, message_id: msgId,
      caption: caption + "\n\n📱 Telefondan linkli paylaşılacak",
    });
    return;
  }
  if (act === "stpub") {
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "Paylaşılıyor…" });
    await tg("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: msgId, reply_markup: { inline_keyboard: [] } });
    try {
      await publish(id);
      await tg("editMessageCaption", { chat_id: ADMIN_CHAT_ID, message_id: msgId, caption: caption + "\n\n✅ Story olarak paylaşıldı" });
    } catch (e) {
      await db().from("story_queue").update({ status: "hata", error: String(e).slice(0, 500) }).eq("id", id);
      await tg("editMessageCaption", {
        chat_id: ADMIN_CHAT_ID, message_id: msgId,
        caption: caption + `\n\n⚠️ Paylaşılamadı: ${String(e).slice(0, 300)}`,
        reply_markup: { inline_keyboard: [[{ text: "🔁 Tekrar dene", callback_data: `stpub:${id}` }]] },
      });
    }
  }
}

// ---------------------------------------------------------------- Tarama

async function scanKampanya(test: boolean) {
  const st = (await getState("story_kampanya")) ?? {};
  const { data } = await db().from("kampanyalar")
    .select("id,title,description,city,category,member_code_enabled,is_active")
    .eq("is_active", true).order("id", { ascending: true }).limit(500);
  const rows = data ?? [];
  if (test) {
    const last = rows[rows.length - 1];
    if (last) await makeDraft("kampanya", String(last.id), await kampanyaStory(last), "", true);
    return;
  }
  if (st.last_id === undefined) {
    // İlk çalıştırma: mevcut kampanyalar için story üretme, sadece işaretle.
    await setState("story_kampanya", { last_id: rows.length ? rows[rows.length - 1].id : 0 });
    return;
  }
  let lastId = Number(st.last_id);
  for (const k of rows.filter((r: Any) => r.id > lastId).slice(0, 3)) {
    await makeDraft("kampanya", String(k.id), await kampanyaStory(k));
    lastId = Math.max(lastId, k.id);
  }
  await setState("story_kampanya", { last_id: lastId });
}

async function scanKariyer(today: string, hour: number, test: boolean) {
  const st = (await getState("story_kariyer")) ?? {};
  if (!test && (hour < 9 || st.last_day === today)) return;
  const cat = await loadKariyer();
  if (!cat) return;
  const kamu = (cat.items as Any[]).filter((i) => i.sektor === "kamu");
  const seen = new Set<string>(Array.isArray(st.seen) ? st.seen : []);
  const fresh = st.seen ? kamu.filter((i) => !seen.has(String(i.id))) : [];
  if (test) {
    await makeDraft("kariyer", today, kariyerStory(cat, fresh.length ? fresh : kamu.slice(0, 3)),
      fresh.length ? "" : "Not: deneme için mevcut ilanlarla hazırlandı; gerçek story sadece yeni kamu ilanı olan günlerde gelir.", true);
    return;
  }
  if (fresh.length) await makeDraft("kariyer", today, kariyerStory(cat, fresh));
  await setState("story_kariyer", { last_day: today, seen: kamu.map((i) => String(i.id)).slice(0, 3000) });
}

async function scanEtkinlik(today: string, hour: number, weekday: string, test: boolean) {
  const st = (await getState("story_etkinlik")) ?? {};
  if (!test && (weekday !== "Thu" || hour < 19 || st.last_day === today)) return;
  const s = await etkinlikStory(today);
  if (s) await makeDraft("etkinlik", s.ref, s, "", test);
  if (!test) await setState("story_etkinlik", { last_day: today });
}

// ---------------------------------------------------------------- Giriş

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { ok: false });
  if (!STORY_KEY || req.headers.get("x-story-key") !== STORY_KEY) return json(403, { ok: false });
  const body = await req.json().catch(() => ({}));
  const { ymd, hour, weekday } = trParts();

  try {
    if (body.action === "callback") {
      await handleCallback(body.cq);
      return json(200, { ok: true });
    }
    if (body.action === "haber") {
      const { data: d } = await db().from("duyurular").select("id,title,body").eq("id", Number(body.id)).single();
      if (d) await makeDraft("haber", String(d.id), await haberStory(d));
      return json(200, { ok: true });
    }
    if (body.action === "scan" || body.action === "test") {
      const test = body.action === "test";
      const kinds: string[] = Array.isArray(body.kinds) ? body.kinds : ["kampanya", "kariyer", "etkinlik"];
      const errors: string[] = [];
      for (const k of kinds) {
        try {
          if (k === "kampanya") await scanKampanya(test);
          if (k === "kariyer") await scanKariyer(ymd, hour, test);
          if (k === "etkinlik") await scanEtkinlik(ymd, hour, weekday, test);
        } catch (e) {
          console.error("scan", k, e);
          errors.push(`${k}: ${String(e).slice(0, 200)}`);
        }
      }
      if (errors.length && test) {
        await tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text: `⚠️ Story denemesinde hata:\n${esc(errors.join("\n"))}` });
      }
      return json(200, { ok: !errors.length, errors });
    }
    return json(400, { ok: false, error: "bilinmeyen istek" });
  } catch (e) {
    console.error(e);
    return json(500, { ok: false, error: String(e).slice(0, 300) });
  }
});

