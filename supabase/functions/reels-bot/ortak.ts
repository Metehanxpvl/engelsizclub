// Telegram, durum ve yapay zekâ yardımcıları (yeni içerik merkezi botlarında aynı dosya).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { ADMIN_CHAT_ID, GEMINI_KEY, IG_TOKEN, KEY, SERVICE_KEY, SUPABASE_URL, TOKEN } from "./config.ts";
import { aiFetch, durum, LimitDoldu, say, yedek } from "./temel.ts";
export * from "./config.ts";
export * from "./temel.ts";

// deno-lint-ignore no-explicit-any
export type Any = any;
const _db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
export const db = () => _db;
export const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
export const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const kisa = (s: unknown, n: number) => { const c = [...String(s ?? "").replace(/\s+/g, " ").trim()]; return c.length > n ? c.slice(0, n - 1).join("") + "…" : c.join(""); };
export const tarih = (d: string | null) => d ? new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "short" }).format(new Date(d)) : "tarih yok";
export const cocuk = (s: unknown) => String(s ?? "").replace(/engelli çocu/g, "özel gereksinimli çocu").replace(/Engelli çocu/g, "Özel gereksinimli çocu");

export async function tg(method: string, body: Record<string, unknown>): Promise<Any> {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const o = await r.json().catch(() => ({}));
  if (!o?.ok) console.error("telegram", method, JSON.stringify(o).slice(0, 300));
  return o;
}
export const kb = (rows: Any[]) => ({ reply_markup: { inline_keyboard: rows } });
export const send = (text: string, extra: Record<string, unknown> = {}) =>
  tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text: text.slice(0, 4090), parse_mode: "HTML", disable_web_page_preview: true, ...extra });
/** Düğmeden gelindiyse aynı mesajı değiştirir, yoksa yeni mesaj atar. */
export const goster = (cq: Any, text: string, extra: Record<string, unknown> = {}) =>
  cq?.message ? tg("editMessageText", { chat_id: ADMIN_CHAT_ID, message_id: cq.message.message_id, text: text.slice(0, 4090), parse_mode: "HTML", disable_web_page_preview: true, ...extra }) : send(text, extra);
export const ack = (cq: Any, text = "") => tg("answerCallbackQuery", { callback_query_id: cq.id, text });

export async function getState(key: string): Promise<Any> {
  const { data } = await db().from("bot_state").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}
export async function setState(key: string, value: unknown) {
  await db().from("bot_state").upsert({ key, value, updated_at: new Date().toISOString() });
}
export async function cagir(fn: string, body: unknown) {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/${fn}`, { method: "POST", headers: { "Content-Type": "application/json", "x-story-key": KEY }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${fn} ${r.status}`);
  return await r.json().catch(() => ({}));
}

const HIZLI = ["gemini-flash-lite-latest", "gemini-3.5-flash-lite", "gemini-flash-latest"]; // toplu iş: iyi modellerin kotasını harcama
const IYI = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-3-flash-preview", "gemini-flash-lite-latest"];
/** Yoğunluk (503) alan modele bu kadar bekleyip bir kez daha sorulur. */
const YOGUN_BEKLE_MS = 8000;
/** Hiçbir model (yedek dahil) cevap vermedi. */
export class AiYok extends Error {}
/** Modellerin en erken ne zaman yeniden denenebileceğini Türkiye saatiyle söyler. */
async function neZaman(): Promise<string> {
  const now = Date.now();
  const kota = (await durum())?.kota ?? {};
  const t = Math.max(now + 60_000, Math.min(...IYI.map((m) => Number(kota[m] ?? 0) > now ? Number(kota[m]) : now + 5 * 60_000)));
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", ...o });
  const gun = (ms: number) => f({ day: "numeric", month: "long" }).format(new Date(ms));
  // Bir dakika yukarı yuvarla: söylenen saatte bekleme kesin bitmiş olsun.
  const saat = f({ hour: "2-digit", minute: "2-digit" }).format(new Date(t + 60_000));
  return gun(t) === gun(now) ? saat : `${gun(t)} ${saat}`;
}
const dolu = new Set<string>();
/** Model nesne yerine dizi ya da alt alta nesneler döndürse de okur. */
export function coz(t: string): Any {
  const x = t.replace(/```(?:json)?/gi, "").trim();
  try { return JSON.parse(x); } catch { /* aşağıda */ }
  const n = x.indexOf("{"), d = x.indexOf("[");
  if (d >= 0 && (n < 0 || d < n)) { try { return JSON.parse(x.slice(d, x.lastIndexOf("]") + 1)); } catch { /* aşağıda */ } }
  try { return JSON.parse(x.slice(n, x.lastIndexOf("}") + 1)); } catch { /* aşağıda */ }
  return JSON.parse(`[${x.slice(n, x.lastIndexOf("}") + 1).replace(/}\s*,?\s*{/g, "},{")}]`);
}
/** JSON cevap döndürür. Sınır dolduysa LimitDoldu, hiçbir model cevap vermezse Error atar. */
export async function ai(fn: string, prompt: string, o: { max?: number; ms?: number; hizli?: boolean; arka?: boolean; isi?: number } = {}): Promise<{ out: Any; model: string }> {
  const son = Date.now() + (o.ms ?? 90_000);
  let hata: unknown;
  for (const model of o.hizli ? HIZLI : IYI) {
    const kalan = son - Date.now();
    if (dolu.has(model) || kalan < 8000) continue;
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`;
      const istek = (ms: number): RequestInit => ({
        method: "POST", signal: AbortSignal.timeout(Math.min(45_000, ms)), headers: { "content-type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: o.isi ?? 0.2, maxOutputTokens: o.max ?? 4000, responseMimeType: "application/json" } }),
      });
      let r = await aiFetch(fn, model, url, istek(kalan), o.arka);
      if (r.status === 503 && son - Date.now() > YOGUN_BEKLE_MS + 20_000) {
        await new Promise((ok) => setTimeout(ok, YOGUN_BEKLE_MS));
        r = await fetch(url, istek(son - Date.now()));
        await say(fn, model, r.ok);
      }
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) dolu.add(model);
      if (!r.ok) throw new Error(`${r.status} ${j?.error?.message ?? ""}`);
      const t = (j?.candidates?.[0]?.content?.parts ?? []).map((p: Any) => p.text ?? "").join("");
      return { out: coz(t), model };
    } catch (e) {
      if (e instanceof LimitDoldu) throw e;
      hata = e;
      console.error("gemini", model, String(e).slice(0, 140));
    }
  }
  const y = son - Date.now() > 8000 ? await yedek([{ text: prompt }], o.max ?? 4000, Math.min(60_000, son - Date.now())) : null;
  if (y) return { out: y, model: "yedek" };
  throw new AiYok(String(hata ?? "yapay zekâ cevap vermedi"));
}

export async function ig(path: string, params: Record<string, string>): Promise<Any> {
  const r = await fetch(`https://graph.facebook.com/${path}?${new URLSearchParams({ ...params, access_token: IG_TOKEN })}`, { signal: AbortSignal.timeout(30_000) });
  const j = await r.json().catch(() => ({}));
  if (j?.error) throw new Error(j.error.message || "Instagram hatası");
  return j;
}
/** Uzun işi arka planda sürdürür. */
export async function arkada(p: Promise<unknown>) {
  const s = p.catch((e) => console.error("iş", e));
  const rt = (globalThis as Any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(s); else await s;
}
/** Bütün yeni botların ortak kapısı: yalnız anahtarı bilen iç çağrılar geçer. */
export function sun(run: (b: Any) => Promise<unknown> | null, hemen: Record<string, (b: Any) => Promise<unknown>> = {}) {
  Deno.serve(async (req) => {
    if (req.method !== "POST") return json(405, { ok: false });
    if (!KEY || req.headers.get("x-story-key") !== KEY) return json(403, { ok: false });
    const b = await req.json().catch(() => ({}));
    if (hemen[b.action]) {
      try { return json(200, { ok: true, ...(await hemen[b.action](b) as object) }); } catch (e) { return json(500, { ok: false, error: String(e).slice(0, 300) }); }
    }
    if (b.cq && String(b.cq?.message?.chat?.id) !== ADMIN_CHAT_ID) return json(403, { ok: false });
    const p = run(b);
    if (!p) return json(400, { ok: false, error: "bilinmeyen istek" });
    await arkada(p.catch(async (e) => {
      console.error(b.action, e);
      await send(e instanceof LimitDoldu
        ? "🧮 Bugünkü yapay zekâ sınırı doldu. Yarın sıfırlanır; sınırı <b>⚙️ Diğer → 🧮 Yapay zekâ kullanımı</b> bölümünden artırabilirsin."
        : e instanceof AiYok
        ? `⏳ Gemini şu an yoğun ya da günlük ücretsiz hakkı dolu, bu yüzden işi bitiremedim. Sende bir hata yok. <b>${await neZaman()}</b> sonrasında aynı düğmeye tekrar bas.`
        : "⚠️ Bir sorun çıktı, işi bitiremedim. Biraz sonra tekrar dener misin?");
    }));
    return json(200, { ok: true });
  });
}

