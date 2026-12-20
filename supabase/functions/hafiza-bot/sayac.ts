// Yapay zekâ kullanım sayacı, günlük/aylık sınır, modül aç/kapa ve model kota hafızası.
// Bütün yönetim botlarında AYNI dosya (kaynağı: supabase/functions/_sayac/sayac.ts).
//
// Ayarlar bot_state.ai_ayar içinde: { gunluk, arka, aylik, kapali: ["comment-bot", …] }
//   gunluk  bugünkü toplam çağrı sınırı
//   arka    kendiliğinden çalışan işlerin (arka=true) payı
//   aylik   bu ayki toplam çağrı sınırı
//   kapali  yapay zekâsı kapatılan modüller (aiFetch'e verilen ad)
// Model kota hafızası bot_state.ai_kota içinde: { "<model>": <bu zamana kadar deneme (ms)> }
//   Google günlük kotası dolan model, Pasifik saatiyle gece yarısına (Google'ın sıfırlama
//   saati) kadar hiç denenmez; dakikalık sınır ya da yoğunlukta kısa süre beklenir.
//   Böylece dolu modele boşuna istek gitmez, sayaç şişmez, bot yavaşlamaz.
const SERVICE_KEY = (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "").trim();
const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") ?? "").trim().replace(/\/$/, "");

export const AI_VARSAYILAN = { gunluk: 300, arka: 60, aylik: 6000, kapali: [] as string[] };
export class LimitDoldu extends Error {}
/** Modülün yapay zekâsı Telegram'dan kapatılmış. */
export class ModulKapali extends LimitDoldu {}
/** Bu model şu an kotasız; çağıran sıradaki modele geçer. Sayaca yazılmaz. */
export class ModelDolu extends Error {}

const H = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" };
const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...H, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(6000) });
const trTarih = (ms = Date.now()) => new Date(ms + 3 * 3600_000).toISOString().slice(0, 10);
const bugun = () => trTarih();
const ayBasi = () => bugun().slice(0, 8) + "01";

/** Pasifik saatiyle bir sonraki gece yarısı (Gemini günlük kotası o an sıfırlanır). */
export function pasifikGeceYarisi(now = Date.now()): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  const gecen = ((Number(p.hour) % 24) * 3600 + Number(p.minute) * 60 + Number(p.second)) * 1000;
  return now - gecen + 86_400_000 + 60_000;
}

type Ayar = typeof AI_VARSAYILAN;
type Durum = { at: number; toplam: number; ay: number; ayar: Ayar; kota: Record<string, number> };
let onbellek: Durum | null = null;

/** Bugünkü ve bu ayki toplam çağrı, sınırlar ve model kotaları (1 dk önbellekli).
 *  Okunamazsa null: sayaç arızası botu durdurmaz. */
export async function durum(): Promise<Durum | null> {
  if (onbellek && Date.now() - onbellek.at < 60_000) return onbellek;
  try {
    const [u, a] = await Promise.all([
      rest(`ai_usage?select=day,calls&day=gte.${ayBasi()}`).then((r) => r.json()),
      rest(`bot_state?select=key,value&key=in.(ai_ayar,ai_kota)`).then((r) => r.json()),
    ]);
    if (!Array.isArray(u) || !Array.isArray(a)) return null;
    const g = bugun();
    const deger = (k: string) => a.find((x: { key: string }) => x.key === k)?.value ?? {};
    const ayar = { ...AI_VARSAYILAN, ...deger("ai_ayar") };
    if (!Array.isArray(ayar.kapali)) ayar.kapali = [];
    onbellek = {
      at: Date.now(),
      toplam: u.filter((x: { day: string }) => x.day === g).reduce((t: number, x: { calls: number }) => t + x.calls, 0),
      ay: u.reduce((t: number, x: { calls: number }) => t + x.calls, 0),
      ayar,
      kota: deger("ai_kota"),
    };
    return onbellek;
  } catch {
    return null;
  }
}

export async function say(fn: string, model: string, ok: boolean, girdi = 0, cikti = 0) {
  if (onbellek) { onbellek.toplam++; onbellek.ay++; }
  try {
    await rest("rpc/ai_usage_add", { method: "POST", body: JSON.stringify({ p_fn: fn, p_model: model, p_ok: ok, p_in: girdi, p_out: cikti }) });
  } catch { /* sayaç yazılamazsa iş durmaz */ }
}

/** Kota hatasından modelin ne zamana kadar denenmeyeceğini çıkarır. */
// deno-lint-ignore no-explicit-any
export function kotaSuresi(status: number, body: any, now = Date.now()): number | null {
  if (status === 503) return now + 5 * 60_000;
  if (status !== 429) return null;
  const detay = Array.isArray(body?.error?.details) ? body.error.details : [];
  const ihlaller = detay.flatMap((d: { violations?: { quotaId?: string }[] }) => d?.violations ?? []);
  if (ihlaller.some((v: { quotaId?: string }) => /PerDay/i.test(String(v?.quotaId ?? "")))) return pasifikGeceYarisi(now);
  const gecikme = detay.map((d: { retryDelay?: string }) => d?.retryDelay).find(Boolean);
  const sn = Number(String(gecikme ?? "").replace(/s$/, ""));
  return now + (Number.isFinite(sn) && sn > 0 ? Math.min(sn, 600) * 1000 + 1000 : 60_000);
}

async function kotaYaz(model: string, until: number) {
  const now = Date.now();
  const eski = onbellek?.kota ?? {};
  const yeni: Record<string, number> = {};
  for (const [m, t] of Object.entries(eski)) if (Number(t) > now) yeni[m] = Number(t);
  yeni[model] = Math.max(until, yeni[model] ?? 0);
  if (onbellek) onbellek.kota = yeni;
  try {
    await rest("bot_state?on_conflict=key", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ key: "ai_kota", value: yeni, updated_at: new Date().toISOString() }),
    });
  } catch { /* yazılamazsa yalnız bu çağrıda hatırlanır */ }
}

/** Gemini isteğinin yerine geçer: modül/sınır/kota kontrolü yapar, sonra kullanımı sayar. */
export async function aiFetch(fn: string, model: string, url: string, init: RequestInit, arka = false): Promise<Response> {
  const d = await durum();
  if (d) {
    if (d.ayar.kapali.includes(fn)) throw new ModulKapali(`${fn} modülünün yapay zekâsı kapalı`);
    if (d.ay >= d.ayar.aylik) throw new LimitDoldu("aylık yapay zekâ sınırı doldu");
    if (d.toplam >= (arka ? Math.min(d.ayar.arka, d.ayar.gunluk) : d.ayar.gunluk)) throw new LimitDoldu("günlük yapay zekâ sınırı doldu");
    if (Number(d.kota[model] ?? 0) > Date.now()) throw new ModelDolu(`${model} kotası dolu, atlandı`);
  }
  let r: Response;
  try {
    r = await fetch(url, init);
  } catch (e) {
    await say(fn, model, false);
    throw e;
  }
  // deno-lint-ignore no-explicit-any
  const j = (await r.clone().json().catch(() => ({}))) as any;
  if (!r.ok) {
    const until = kotaSuresi(r.status, j);
    if (until) await kotaYaz(model, until);
  }
  const m = r.ok ? j?.usageMetadata : null;
  await say(fn, model, r.ok, m?.promptTokenCount ?? 0, (m?.candidatesTokenCount ?? 0) + (m?.thoughtsTokenCount ?? 0));
  return r;
}

/** Tekrar kilidi: aynı anahtar p_sn saniye içinde ikinci kez gelirse false. Okunamazsa true (iş durmaz). */
export async function kilitAl(anahtar: string, sn: number): Promise<boolean> {
  try {
    const r = await rest("rpc/bot_kilit_al", { method: "POST", body: JSON.stringify({ p_key: anahtar.slice(0, 200), p_sn: sn }) });
    if (!r.ok) return true;
    return (await r.json()) !== false;
  } catch {
    return true;
  }
}
