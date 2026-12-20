// Ortak yardımcılar ve ayarlar.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { aiFetch } from "./sayac.ts";

export const TOKEN = (Deno.env.get("ADMIN_BOT_TOKEN") ?? "").trim();
/** Webhook doğrulama dizgesi: secret yoksa token'dan türetilir (SHA-256, ilk 48 hex). */
export const HOOK_SECRET = (Deno.env.get("ADMIN_BOT_WEBHOOK_SECRET") ?? "").trim() ||
  (TOKEN
    ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("engelsiz-admin:" + TOKEN)))]
      .map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48)
    : "");
/** Admin sohbet kimliği (gizli değil). Secret ile değiştirilebilir. */
export const ADMIN_CHAT_ID = (Deno.env.get("ADMIN_CHAT_ID") ?? "").trim() || "5578986711";
export const GEMINI_KEY = (Deno.env.get("GEMINI_API_KEY") ?? Deno.env.get("AI_API_KEY") ?? "").trim();
export const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
export const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
export const CREATED_BY = (Deno.env.get("ADMIN_BOT_CREATED_BY") ?? "admin-bot").trim();

export const TG = `https://api.telegram.org/bot${TOKEN}`;
export const MODELS = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-flash-lite-latest"];
export const UA = "EngelsizClubAdminBot/1.0 (+https://engelsizclub.com)";

export const db = () =>
  createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

// deno-lint-ignore no-explicit-any
export type Any = any;

export function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function tg(method: string, body: Record<string, unknown>): Promise<Any> {
  const res = await fetch(`${TG}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!out?.ok) console.error("telegram", method, res.status, JSON.stringify(out).slice(0, 300));
  return out;
}

export function esc(s: string) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Telegram 4096 karakter sınırı: satırlardan böl. */
export function chunks(text: string, max = 3900): string[] {
  const out: string[] = [];
  let cur = "";
  for (const part of text.split("\n")) {
    if ((cur + "\n" + part).length > max && cur) {
      out.push(cur);
      cur = part;
    } else {
      cur = cur ? cur + "\n" + part : part;
    }
  }
  if (cur) out.push(cur);
  return out.map((c) => c.slice(0, 4000));
}

export async function send(text: string, extra: Record<string, unknown> = {}, chatId = ADMIN_CHAT_ID) {
  const parts = chunks(text);
  let last: Any = null;
  for (let i = 0; i < parts.length; i++) {
    const isLast = i === parts.length - 1;
    last = await tg("sendMessage", {
      chat_id: chatId,
      text: parts[i],
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(isLast ? extra : {}),
    });
  }
  return last;
}

// ---------------------------------------------------------------- Gemini

export async function gemini(prompt: string, maxTokens: number, timeoutMs: number): Promise<string> {
  let lastErr: unknown;
  for (const model of MODELS) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await aiFetch("admin-bot", model,
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
        {
          method: "POST",
          signal: ctrl.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: maxTokens,
              responseMimeType: "application/json",
            },
          }),
        },
      );
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error?.message || `Gemini ${res.status}`);
      const text = (j?.candidates?.[0]?.content?.parts ?? [])
        .map((p: Any) => p.text).filter(Boolean).join("\n").trim();
      if (text) return text;
      throw new Error("Gemini boş yanıt");
    } catch (e) {
      lastErr = e;
      console.error("gemini", model, String(e));
    } finally {
      clearTimeout(t);
    }
  }
  throw lastErr ?? new Error("Gemini yanıt vermedi");
}

