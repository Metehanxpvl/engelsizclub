// Admin kurum iş ilanı görseli → Gemini Vision JSON.
// Secret: GEMINI_API_KEY (isteğe bağlı GEMINI_VISION_MODEL)
// Girdi: { imageUrl }
// Deploy:
//   npx supabase@1.226.4 functions deploy ilan-gorsel-oku --project-ref qycrkqwqrysypvqaipqn

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const cors: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ADMIN_EMAILS = new Set(["sakir.caykara@gmail.com"]);
const DEFAULT_MODEL = "gemini-flash-latest";
const FALLBACK_MODELS = [
  "gemini-flash-latest",
  "gemini-3.8-flash",
  "gemini-flash-lite-latest",
];
const PROMPT =
  "Bu görsel bir iş ilanıdır. Yalnızca JSON döndür; markdown, açıklama ve kod çiti yok. " +
  "Görselde olmayan bilgiyi uydurma, bilinmeyenleri null bırak. " +
  "JSON alanları: baslik (pozisyon), kurum_adi, il, ilce, " +
  "calisma_tipi (tam zamanlı | yarı zamanlı | belirtilmemiş), " +
  "iletisim_telefon, iletisim_eposta, aciklama (görseldeki ana bilgiler kısa özet), " +
  "okunamayan_alanlar (okunamayan alan adlarının string listesi).";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json; charset=utf-8" },
  });
}

function stripFence(raw: string): string {
  let s = raw.trim();
  if (s.startsWith("```")) {
    const nl = s.indexOf("\n");
    if (nl >= 0) s = s.slice(nl + 1);
    if (s.endsWith("```")) s = s.slice(0, -3);
  }
  s = s.trim();
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start >= 0 && end > start) return s.slice(start, end + 1);
  return s;
}

function bytesToB64(buf: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    const slice = buf.subarray(i, i + chunk);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function extractGeminiText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const root = payload as Record<string, unknown>;
  const candidates = root.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return "";
  const first = candidates[0] as Record<string, unknown> | undefined;
  const content = first?.content as Record<string, unknown> | undefined;
  const parts = content?.parts;
  if (!Array.isArray(parts)) return "";
  let text = "";
  for (const p of parts) {
    if (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string") {
      text += (p as { text: string }).text;
    }
  }
  return text;
}

type VisionOk = { text: string; model: string };
type VisionFail = { error: string; status: number };

/** Tek yer: sağlayıcı çağrısı. Claude’a geçmek için yalnız burayı değiştir. */
async function callVisionModel(args: {
  apiKey: string;
  mime: string;
  b64: string;
  prompt: string;
}): Promise<VisionOk | VisionFail> {
  const requested = (Deno.env.get("GEMINI_VISION_MODEL") ?? "").trim() ||
    DEFAULT_MODEL;
  const models: string[] = [];
  for (const m of [requested, ...FALLBACK_MODELS]) {
    if (m && !models.includes(m)) models.push(m);
  }
  let last = "Model yanıt vermedi.";
  let lastStatus = 502;
  for (const model of models) {
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent` +
      `?key=${encodeURIComponent(args.apiKey)}`;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 14_000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ac.signal,
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType: args.mime,
                    data: args.b64,
                  },
                },
                { text: args.prompt },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 2048,
            responseMimeType: "application/json",
          },
        }),
      });
      const raw = await res.text();
      let parsed: unknown = raw;
      try {
        parsed = JSON.parse(raw);
      } catch {
        /* metin */
      }
      if (!res.ok) {
        lastStatus = res.status;
        last = `Görsel modeli ${res.status} döndü.`;
        if (res.status === 404 || res.status === 429 || res.status >= 500) {
          continue;
        }
        return { error: last, status: lastStatus };
      }
      const text = extractGeminiText(parsed);
      if (!text.trim()) {
        last = "Model boş yanıt verdi.";
        continue;
      }
      return { text, model };
    } catch (e) {
      last = String(e).toLowerCase().includes("abort")
        ? "Model zaman aşımına uğradı."
        : "Modele ulaşılamadı.";
      lastStatus = 504;
    } finally {
      clearTimeout(timer);
    }
  }
  return { error: last, status: lastStatus };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: cors });
  }
  if (req.method !== "POST") {
    return json(405, { error: "POST gerekli." });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const apiKey = (Deno.env.get("GEMINI_API_KEY") ?? "").trim();
  if (!supabaseUrl || !anonKey) {
    return json(500, { error: "Supabase env eksik." });
  }
  if (!apiKey) {
    return json(500, { error: "GEMINI_API_KEY eksik. Dashboard → Edge Functions → Secrets." });
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData.user) {
    return json(401, { error: "Giriş gerekli." });
  }
  const email = (userData.user.email ?? "").trim().toLowerCase();
  if (!ADMIN_EMAILS.has(email)) {
    return json(403, { error: "Yalnızca admin." });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Geçersiz JSON." });
  }

  const imageUrl = String(body.imageUrl ?? body.image_url ?? "").trim();
  if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) {
    return json(400, { error: "imageUrl (https) gerekli." });
  }

  let mime = "image/jpeg";
  let b64 = "";
  try {
    const imgRes = await fetch(imageUrl);
    if (!imgRes.ok) {
      return json(400, {
        error: `Görsel indirilemedi (${imgRes.status}). Adres erişilebilir olmalı.`,
      });
    }
    const buf = new Uint8Array(await imgRes.arrayBuffer());
    if (buf.byteLength < 32) {
      return json(400, { error: "Görsel boş veya okunamadı." });
    }
    if (buf.byteLength > 6 * 1024 * 1024) {
      return json(400, { error: "Görsel 6 MB sınırını aşıyor. Küçültüp tekrar deneyin." });
    }
    b64 = bytesToB64(buf);
    const ct = (imgRes.headers.get("content-type") ?? "").split(";")[0].trim();
    if (ct.startsWith("image/")) mime = ct;
  } catch {
    return json(400, {
      error: "Görsel indirilemedi. Private bucket ise imzalı URL kullanın.",
    });
  }

  const vision = await callVisionModel({
    apiKey,
    mime,
    b64,
    prompt: PROMPT,
  });
  if ("error" in vision) {
    return json(vision.status || 502, { error: vision.error });
  }

  const cleaned = stripFence(vision.text);
  let fields: Record<string, unknown>;
  try {
    fields = JSON.parse(cleaned);
  } catch {
    return json(422, {
      error:
        "Model yanıtı JSON değil. Görseli tekrar deneyin veya alanları elle girin.",
    });
  }
  return json(200, { fields, model: vision.model });
});
