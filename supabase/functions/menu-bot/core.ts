// Ortak yardımcılar.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { TOKEN, ADMIN_CHAT_ID, GEMINI_KEY, SUPABASE_URL, SERVICE_KEY, KEY } from "./config.ts";
import { yedek } from "./yedek.ts";
import { aiFetch, LimitDoldu } from "./sayac.ts";
export * from "./config.ts";

// deno-lint-ignore no-explicit-any
export type Any = any;

export const MODELS = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-flash-lite-latest"];
export const DAY = 86400_000;
export const DAVET_DAILY_MAX = 15;
export const DEFAULT_ACCOUNTS = [
  "tcailesosyal", "ergoterapist", "tohumotizm", "downturkiye", "otizmvakfi",
  "engellilerkonfederasyonu", "ayress.akademi", "engelsizbilisim", "engellihaklarirehberi",
];

export const db = () => createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
export const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const n = (v: unknown) => new Intl.NumberFormat("tr-TR").format(Number(v) || 0);
export const firstLine = (s: unknown, max = 70) => {
  const t = String(s ?? "").split("\n").map((x) => x.trim()).find(Boolean) ?? "(açıklama yok)";
  return t.length > max ? [...t].slice(0, max).join("") + "…" : t;
};

export async function tg(method: string, body: Record<string, unknown>): Promise<Any> {
  const res = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!out?.ok) console.error("telegram", method, JSON.stringify(out).slice(0, 300));
  return out;
}
export const send = (text: string, extra: Record<string, unknown> = {}) =>
  tg("sendMessage", { chat_id: ADMIN_CHAT_ID, text, parse_mode: "HTML", disable_web_page_preview: true, ...extra });
export const buttons = (rows: Any[]) => ({ reply_markup: { inline_keyboard: rows } });
export const clearButtons = (cq: Any) =>
  tg("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });

export async function getState(key: string): Promise<Any> {
  const { data } = await db().from("bot_state").select("value").eq("key", key).maybeSingle();
  return data?.value ?? null;
}
export async function setState(key: string, value: unknown) {
  await db().from("bot_state").upsert({ key, value, updated_at: new Date().toISOString() });
}
/** Sıradaki yazının hangi düğmeye ait olduğunu hatırla (admin-bot okur, 10 dk geçerli). */
export const ask = async (kind: string, text: string) => {
  await setState("menu_wait", { kind, at: Date.now() });
  await send(text, buttons([[{ text: "Vazgeç", callback_data: "mncancel" }]]));
};

export async function trendCall(text: string) {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/trend-bot`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-story-key": KEY },
    body: JSON.stringify({ action: "command", text }),
  });
  if (!r.ok) throw new Error(`trend-bot ${r.status}`);
}


export async function gemini(prompt: string, maxTokens = 1500): Promise<Any> {
  let last: unknown;
  for (const model of MODELS) {
    try {
      const res = await aiFetch("menu-bot", model,
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(35_000),
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.3,
              maxOutputTokens: maxTokens,
              responseMimeType: "application/json",
            },
          }),
        },
      );
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error?.message || `Gemini ${res.status}`);
      const t = (j?.candidates?.[0]?.content?.parts ?? []).map((p: Any) => p.text ?? "").join("");
      return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
    } catch (e) {
      if (e instanceof LimitDoldu) throw e;
      last = e;
      console.error("gemini", model, String(e).slice(0, 200));
    }
  }
  const y = await yedek([{ text: prompt }], maxTokens);
  if (y) return y;
  throw last ?? new Error("Gemini yanıt vermedi");
}


