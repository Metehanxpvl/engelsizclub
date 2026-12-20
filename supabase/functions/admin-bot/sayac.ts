// Yapay zekâ kullanım sayacı ve günlük sınır. Bütün botlarda aynı dosya.
// Sınırlar bot_state.ai_ayar içinde: { gunluk, arka }. arka = kendiliğinden çalışan işlerin payı.
const SERVICE_KEY = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") ?? "").trim().replace(/\/$/, "");

export const AI_VARSAYILAN = { gunluk: 300, arka: 60 };
export class LimitDoldu extends Error {}

const H = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" };
const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: H, signal: AbortSignal.timeout(6000) });
const bugun = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);

let onbellek: { at: number; toplam: number; ayar: typeof AI_VARSAYILAN } | null = null;
/** Bugünkü toplam çağrı ve sınırlar (1 dk önbellekli). Okunamazsa null: sayaç arızası botu durdurmaz. */
export async function durum() {
  if (onbellek && Date.now() - onbellek.at < 60_000) return onbellek;
  try {
    const [u, a] = await Promise.all([
      rest(`ai_usage?select=calls&day=eq.${bugun()}`).then((r) => r.json()),
      rest(`bot_state?select=value&key=eq.ai_ayar`).then((r) => r.json()),
    ]);
    if (!Array.isArray(u) || !Array.isArray(a)) return null;
    onbellek = { at: Date.now(), toplam: u.reduce((t: number, x: { calls: number }) => t + x.calls, 0), ayar: { ...AI_VARSAYILAN, ...(a[0]?.value ?? {}) } };
    return onbellek;
  } catch {
    return null;
  }
}
export async function say(fn: string, model: string, ok: boolean, girdi = 0, cikti = 0) {
  if (onbellek) onbellek.toplam++;
  try {
    await rest("rpc/ai_usage_add", { method: "POST", body: JSON.stringify({ p_fn: fn, p_model: model, p_ok: ok, p_in: girdi, p_out: cikti }) });
  } catch { /* sayaç yazılamazsa iş durmaz */ }
}
/** Gemini isteğinin yerine geçer: önce günlük sınıra bakar, sonra kullanımı sayar. */
export async function aiFetch(fn: string, model: string, url: string, init: RequestInit, arka = false): Promise<Response> {
  const d = await durum();
  if (d && d.toplam >= (arka ? Math.min(d.ayar.arka, d.ayar.gunluk) : d.ayar.gunluk)) throw new LimitDoldu("günlük yapay zekâ sınırı doldu");
  let r: Response;
  try {
    r = await fetch(url, init);
  } catch (e) {
    await say(fn, model, false);
    throw e;
  }
  // deno-lint-ignore no-explicit-any
  const m = r.ok ? ((await r.clone().json().catch(() => ({}))) as any)?.usageMetadata : null;
  await say(fn, model, r.ok, m?.promptTokenCount ?? 0, (m?.candidatesTokenCount ?? 0) + (m?.thoughtsTokenCount ?? 0));
  return r;
}

