import { KEY, SUPABASE_URL } from "./config.ts";

// ---------------------------------------------------------------- Yedek yapay zekâ
// Gemini'nin ücretsiz hakkı dolunca ya da cevap vermeyince ai-yedek fonksiyonuna sorar.

/** Cevap JSON'unu döndürür; yedek kurulu değilse ya da o da cevap veremezse null. */
// deno-lint-ignore no-explicit-any
export async function yedek(parts: any[], maxTokens: number, ms = 60_000): Promise<any | null> {
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/ai-yedek`, {
      method: "POST",
      signal: AbortSignal.timeout(ms),
      headers: { "Content-Type": "application/json", "x-story-key": KEY },
      body: JSON.stringify({ parts, maxTokens, ms: ms - 2000 }),
    });
    const j = await r.json().catch(() => ({}));
    if (j?.ok) {
      console.log("yedek ok", j.model);
      return j.out;
    }
    if (r.status !== 503) console.error("yedek", r.status, String(j?.error ?? "").slice(0, 200));
  } catch (e) {
    console.error("yedek", String(e).slice(0, 150));
  }
  return null;
}

// ---------------------------------------------------------------- Kullanım sayacı
// Sayaç, sınırlar, modül aç/kapa ve model kota hafızası sayac.ts içinde (bütün botlarda aynı dosya).
export { AI_VARSAYILAN, LimitDoldu, ModulKapali, ModelDolu, durum, say, aiFetch, kilitAl } from "./sayac.ts";
