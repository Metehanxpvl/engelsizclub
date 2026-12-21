// Engelsiz Club — ana sayfa döviz / altın şeridi fiyat toplayıcısı.
//
// pg_cron 15 dakikada bir çağırır; sonucu public.market_rates (id=1) satırına yazar,
// uygulama yalnızca o satırı okur. Çağrı `x-market-key` ister; anahtar Supabase
// Vault'ta (market_rates_key) durur, bkz. supabase/market_rates.sql.
// Son yazımdan 5 dakika geçmediyse kaynağa gitmez.
//
// Kaynak: finans.truncgil.com (anahtarsız) — satış fiyatı ve günlük değişim yüzdesi.
// Yedek (yalnız USD/EUR): open.er-api.com — günlük değişim vermez, yüzde boş kalır.
// Alınamayan kalem için tahmin / sabit fiyat YAZILMAZ; son gerçek fiyat kendi `at`
// zamanıyla kalır, uygulama 24 saatten eskisini göstermez.

import { createClient } from "npm:@supabase/supabase-js@2";

type Kalem = { id: string; price: number; change: number | null; at: string; source: string };

const SIRA = ["usd", "eur", "gram_altin", "ceyrek_altin"];
const TRUNCGIL: Record<string, string> = { usd: "USD", eur: "EUR", gram_altin: "GRA", ceyrek_altin: "CEYREKALTIN" };
const ARA_MS = 5 * 60_000;
// Hafta sonu / bayramda kaynak son kapanışta kalabilir; bundan eskisi bozuk sayılır.
const KAYNAK_AZAMI_YAS_MS = 5 * 86_400_000;

const sayi = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

async function getir(url: string) {
  const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(10_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return await r.json();
}

const TRUNCGIL_V4 = "https://finans.truncgil.com/v4/today.json";
const TRUNCGIL_API = "https://finance.truncgil.com/api/today.json";

// Kaynak dosyasını her dakikanın ilk saniyelerinde yeniden yazar; pg_cron da tam o
// anda çağırdığı için yarım JSON gelebilir. Araya bekleme koyup yeniden denenir.
async function truncgilDene(at: string, hatalar: string[]): Promise<Kalem[]> {
  for (const [i, url] of [TRUNCGIL_V4, TRUNCGIL_API, TRUNCGIL_V4].entries()) {
    if (i) await new Promise((r) => setTimeout(r, 6_000));
    try {
      const l = await truncgil(url, at);
      if (l.length === SIRA.length) return l;
      hatalar.push(`truncgil ${i + 1}: ${l.length} kalem`);
      if (i === 2) return l;
    } catch (e) { hatalar.push(`truncgil ${i + 1}: ${e}`); }
  }
  return [];
}

async function truncgil(url: string, at: string): Promise<Kalem[]> {
  const govde = await getir(url);
  const j = govde.Rates ?? govde;
  const tarih = govde.Meta_Data?.Update_Date ?? govde.Update_Date;
  const guncel = Date.parse(String(tarih ?? "").replace(" ", "T") + "+03:00");
  if (!Number.isFinite(guncel) || Date.now() - guncel > KAYNAK_AZAMI_YAS_MS) throw new Error(`eski veri: ${tarih}`);
  const out: Kalem[] = [];
  for (const id of SIRA) {
    const price = sayi(j[TRUNCGIL[id]]?.Selling);
    if (price && price > 0) out.push({ id, price, change: sayi(j[TRUNCGIL[id]]?.Change), at, source: "truncgil" });
  }
  // Çeyrek kabaca 1,6 gram altın eder; oran bozuksa altın verisi karışmış demektir.
  const gram = out.find((k) => k.id === "gram_altin")?.price;
  const ceyrek = out.find((k) => k.id === "ceyrek_altin")?.price;
  if (gram && ceyrek && (ceyrek / gram < 1.4 || ceyrek / gram > 2)) return out.filter((k) => !k.id.endsWith("altin"));
  return out;
}

async function erApi(at: string): Promise<Kalem[]> {
  const j = await getir("https://open.er-api.com/v6/latest/USD");
  const usd = sayi(j?.rates?.TRY);
  const eur = sayi(j?.rates?.EUR);
  if (j?.result !== "success" || !usd || !eur) throw new Error("beklenmeyen cevap");
  return [
    { id: "usd", price: usd, change: null, at, source: "er-api" },
    { id: "eur", price: usd / eur, change: null, at, source: "er-api" },
  ];
}

const cevap = (govde: unknown, status = 200) =>
  new Response(JSON.stringify(govde), { status, headers: { "content-type": "application/json" } });

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: izin } = await db.rpc("market_rates_key_ok", { p_key: req.headers.get("x-market-key") ?? "" });
  if (izin !== true) return cevap({ ok: false }, 403);

  const { data: eski, error: okuma } = await db.from("market_rates").select("items,updated_at").eq("id", 1).maybeSingle();
  if (okuma) return cevap({ ok: false, error: okuma.message }, 500);
  if (eski && Date.now() - Date.parse(eski.updated_at) < ARA_MS) return cevap({ ok: true, skipped: true });

  const at = new Date().toISOString();
  const hatalar: string[] = [];
  const yeni = await truncgilDene(at, hatalar);
  if (!yeni.some((k) => k.id === "usd") || !yeni.some((k) => k.id === "eur")) {
    try {
      const yedek = await erApi(at);
      yeni.push(...yedek.filter((y) => !yeni.some((k) => k.id === y.id)));
    } catch (e) { hatalar.push(`er-api: ${e}`); }
  }
  if (!yeni.length) return cevap({ ok: false, errors: hatalar }, 502);

  const onceki = (eski?.items ?? []) as Kalem[];
  const items = SIRA.map((id) => yeni.find((k) => k.id === id) ?? onceki.find((k) => k.id === id)).filter(Boolean);
  const { error } = await db.from("market_rates").upsert({ id: 1, items, updated_at: at });
  if (error) return cevap({ ok: false, error: error.message }, 500);
  return cevap({ ok: true, items, errors: hatalar });
});
