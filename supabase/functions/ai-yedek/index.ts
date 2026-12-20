// Yedek yapay zekâ (Mistral). Botlar Gemini'den cevap alamayınca buraya sorar.
//
// { parts: [{text}|{inlineData}], maxTokens, ms }  → { ok, model, out }
// { action: "test" }                               → kurulu mu, hangi modeller, Türkçe deneme
// MISTRAL_API_KEY yoksa 503 döner, botlar eskisi gibi davranır.
//
// Deploy: npx supabase functions deploy ai-yedek --no-verify-jwt --project-ref qycrkqwqrysypvqaipqn
import { KEY } from "./config.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
const AI = (Deno.env.get("MISTRAL_API_KEY") ?? "").trim();
const json = (status: number, b: unknown) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

async function call(path: string, ms: number, body?: unknown): Promise<Any> {
  const r = await fetch(`https://api.mistral.ai/v1/${path}`, {
    method: body ? "POST" : "GET",
    signal: AbortSignal.timeout(ms),
    headers: { Authorization: `Bearer ${AI}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} ${String(j?.message ?? j?.detail ?? j?.error?.message ?? "").slice(0, 200)}`);
  return j;
}

/** Hesabın görebildiği modellerden büyükten küçüğe sırala (adlar değişse de çalışsın diye listeden okunur). */
let list: string[] | null = null;
async function models(): Promise<string[]> {
  if (list) return list;
  const data: Any[] = (await call("models", 8000)).data ?? [];
  const ids = [...new Set(data.filter((m) => m.capabilities?.completion_chat !== false && !m.deprecation).map((m) => String(m.id)))];
  const pick = (k: string) => {
    const c = ids.filter((i) => new RegExp(`^mistral-${k}(-|$)`).test(i));
    return c.find((i) => i.endsWith("-latest")) ?? c.sort().at(-1);
  };
  const out = ["large", "medium", "small"].map(pick).filter(Boolean) as string[];
  return (list = out.length ? out : ["mistral-large-latest", "mistral-small-latest"]);
}

async function ask(parts: Any[], maxTokens: number, ms: number) {
  const end = Date.now() + ms;
  const content = parts.map((p) => p.inlineData
    ? { type: "image_url", image_url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` }
    : { type: "text", text: String(p.text ?? "") });
  let last = "model yok";
  for (const model of await models()) {
    const left = end - Date.now();
    if (left < 4000) break;
    try {
      const j = await call("chat/completions", left, {
        model, temperature: 0.3, max_tokens: maxTokens, response_format: { type: "json_object" },
        messages: [{ role: "user", content: content.length === 1 && content[0].type === "text" ? content[0].text : content }],
      });
      const c = j?.choices?.[0]?.message?.content;
      const t = Array.isArray(c) ? c.filter((x: Any) => x.type === "text").map((x: Any) => x.text).join("") : String(c ?? "");
      return { model, out: JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)) };
    } catch (e) {
      last = `${model}: ${String(e).slice(0, 200)}`;
      console.error("mistral", last);
    }
  }
  throw new Error(last);
}

Deno.serve(async (req) => {
  if (req.method !== "POST" || !KEY || req.headers.get("x-story-key") !== KEY) return json(403, { ok: false });
  if (!AI) return json(503, { ok: false, error: "MISTRAL_API_KEY yok" });
  const b = await req.json().catch(() => ({}));
  try {
    if (b.action === "test") {
      const r = await ask([{ text: 'Özel gereksinimli çocuğu olan bir aileye tek cümlelik sıcak bir selam yaz. Yalnız JSON: {"cumle":""}' }], 300, 40_000);
      return json(200, { ok: true, models: await models(), ...r });
    }
    if (!Array.isArray(b.parts) || !b.parts.length) return json(400, { ok: false, error: "parts yok" });
    const r = await ask(b.parts, Math.min(Number(b.maxTokens) || 1500, 8000), Math.min(Number(b.ms) || 55_000, 90_000));
    return json(200, { ok: true, ...r });
  } catch (e) {
    return json(502, { ok: false, error: String(e).slice(0, 300) });
  }
});

