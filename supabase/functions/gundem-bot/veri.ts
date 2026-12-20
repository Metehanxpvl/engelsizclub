// Gündem verisi: yalnız veritabanında zaten toplanmış kayıtlar ve sitedeki dünya haberleri okunur.
// Yeni tarama yapılmaz, yapay zekâ kullanılmaz. Kişisel veri saklanmaz: metinler yalnız bellekte sayılır.
import { type Any, db } from "./ortak.ts";
import { kategoriler, ulkeBul, alanlar } from "./kategori.ts";

export const GUN = 86_400_000;
export type Grup = "aile" | "medya" | "yabanci" | "tr";
export type Olay = {
  grup: Grup; kaynak: string; metin: string; t: number; kat: string[];
  baslik?: string; url?: string; soru?: boolean; ek?: Any;
};
export type Veri = { olaylar: Olay[]; ilk: Record<string, number>; at: number; hatalar: string[] };

/** Sayfalı okuma (PostgREST tek seferde en fazla 1000 satır verir). */
async function sayfali(tablo: string, sutun: string, filtre: (q: Any) => Any, max = 5000): Promise<Any[]> {
  const out: Any[] = [];
  for (let bas = 0; bas < max; bas += 1000) {
    const { data, error } = await filtre(db().from(tablo).select(sutun)).range(bas, bas + 999);
    if (error) throw new Error(`${tablo}: ${error.message}`);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}
async function ilkTarih(tablo: string, sutun = "created_at"): Promise<number> {
  const { data } = await db().from(tablo).select(sutun).order(sutun, { ascending: true }).limit(1);
  const v = (data?.[0] as Any)?.[sutun];
  return v ? new Date(v).getTime() : Date.now();
}
const ms = (v: unknown) => (v ? new Date(String(v)).getTime() : 0);
const temiz = (s: unknown) => String(s ?? "").replace(/@[\w.]+/g, "@…").replace(/\b\d{10,11}\b/g, "…").replace(/\s+/g, " ").trim();

let dunyaOnbellek: { at: number; l: Any[] } | null = null;
export async function dunyaHaberleri(): Promise<Any[]> {
  if (dunyaOnbellek && Date.now() - dunyaOnbellek.at < 3600_000) return dunyaOnbellek.l;
  try {
    const r = await fetch("https://www.engelsizclub.com/engelsiz-haberler.json", { signal: AbortSignal.timeout(15_000) });
    const j = await r.json();
    dunyaOnbellek = { at: Date.now(), l: Array.isArray(j?.items) ? j.items : [] };
  } catch {
    dunyaOnbellek = { at: Date.now() - 3000_000, l: dunyaOnbellek?.l ?? [] };
  }
  return dunyaOnbellek.l;
}

let onbellek: Veri | null = null;
/** 60 günlük veri (10 dk önbellekli). Bir kaynak okunamazsa diğerleriyle devam eder. */
export async function topla(): Promise<Veri> {
  if (onbellek && Date.now() - onbellek.at < 600_000) return onbellek;
  const bas = new Date(Date.now() - 60 * GUN).toISOString();
  const olaylar: Olay[] = [];
  const ilk: Record<string, number> = {};
  const hatalar: string[] = [];
  const ekle = (o: Omit<Olay, "kat">, katMetni = o.metin) => olaylar.push({ ...o, kat: kategoriler(katMetni) });
  const kaynak = async (ad: string, f: () => Promise<void>) => {
    try { await f(); } catch (e) { hatalar.push(`${ad}: ${String(e).slice(0, 80)}`); }
  };

  await Promise.all([
    kaynak("instagram yorumları", async () => {
      ilk.ig = await ilkTarih("comment_queue");
      for (const r of await sayfali("comment_queue", "text,kind,created_at", (q) => q.gte("created_at", bas).not("kind", "in", "(spam,tesekkur)"))) {
        ekle({ grup: "aile", kaynak: "ig", metin: temiz(r.text), t: ms(r.created_at), soru: r.kind === "soru" || /\?/.test(r.text ?? "") });
      }
    }),
    kaynak("forum", async () => {
      ilk.forum = await ilkTarih("forum_posts");
      for (const r of await sayfali("forum_posts", "title,content,category,created_at", (q) => q.gte("created_at", bas))) {
        ekle({ grup: "aile", kaynak: "forum", metin: temiz(`${r.title}. ${String(r.content ?? "").slice(0, 400)}`), baslik: temiz(r.title), t: ms(r.created_at), soru: /\?/.test(`${r.title}${r.content}`) }, `${r.title} ${r.category} ${String(r.content ?? "").slice(0, 400)}`);
      }
      for (const r of await sayfali("forum_comments", "body,created_at", (q) => q.gte("created_at", bas))) {
        ekle({ grup: "aile", kaynak: "forum", metin: temiz(String(r.body ?? "").slice(0, 300)), t: ms(r.created_at), soru: /\?/.test(r.body ?? "") });
      }
    }),
    kaynak("hak takibi", async () => {
      ilk.hak = await ilkTarih("hak_takip", "updated_at");
      for (const r of await sayfali("hak_takip", "hak_id,updated_at", (q) => q.gte("updated_at", bas))) {
        ekle({ grup: "aile", kaynak: "hak", metin: String(r.hak_id ?? "").replace(/-/g, " "), t: ms(r.updated_at) });
      }
    }),
    kaynak("destek sorgulama", async () => {
      ilk.destek = await ilkTarih("destek_sorgu_kayitlar");
      for (const r of await sayfali("destek_sorgu_kayitlar", "product_id,created_at", (q) => q.gte("created_at", bas))) {
        ekle({ grup: "aile", kaynak: "destek", metin: `medikal ${String(r.product_id ?? "").replace(/[-_]/g, " ")}`, t: ms(r.created_at) });
      }
    }),
    kaynak("haberler", async () => {
      ilk.haber = await ilkTarih("news_candidates");
      for (const r of await sayfali("news_candidates", "title,summary,article_url,source_name,created_at", (q) => q.gte("created_at", bas))) {
        ekle({ grup: "medya", kaynak: "haber", metin: `${r.title}. ${r.summary ?? ""}`, baslik: r.title, url: r.article_url, t: ms(r.created_at), ek: { ad: r.source_name } });
      }
    }),
    kaynak("destek duyuruları", async () => {
      ilk.duyuru = await ilkTarih("useful_content");
      for (const r of await sayfali("useful_content", "title,summary,source_url,source_name,created_at", (q) => q.gte("created_at", bas))) {
        ekle({ grup: "medya", kaynak: "duyuru", metin: `${r.title}. ${r.summary ?? ""}`, baslik: r.title, url: r.source_url, t: ms(r.created_at), ek: { ad: r.source_name } });
      }
    }),
    kaynak("yayınlanan haberler", async () => {
      for (const r of await sayfali("duyurular", "title,source_url,created_at", (q) => q.gte("created_at", bas).eq("is_active", true))) {
        ekle({ grup: "tr", kaynak: "yayin", metin: r.title, baslik: r.title, url: r.source_url, t: ms(r.created_at) });
      }
    }),
    kaynak("uygulama bilgi bankası", async () => {
      const [{ data: h }, { data: b }] = await Promise.all([
        db().from("app_rights").select("title,description,updated_at").eq("active", true),
        db().from("bot_bilgi_bankasi").select("baslik,metin,updated_at").eq("aktif", true),
      ]);
      for (const r of h ?? []) ekle({ grup: "tr", kaynak: "uygulama", metin: `${r.title}. ${r.description ?? ""}`, baslik: r.title, t: ms(r.updated_at) });
      for (const r of b ?? []) ekle({ grup: "tr", kaynak: "uygulama", metin: `${r.baslik}. ${String(r.metin ?? "").slice(0, 500)}`, baslik: r.baslik, t: ms(r.updated_at) });
    }),
    kaynak("instagram paylaşımları", async () => {
      const { data } = await db().from("bot_state").select("value,updated_at").eq("key", "gecmis_gonderi").maybeSingle();
      for (const m of (data?.value?.list ?? []) as string[]) ekle({ grup: "tr", kaynak: "ig_paylasim", metin: m, baslik: m, t: ms(data?.updated_at) });
    }),
    kaynak("bilimsel araştırmalar", async () => {
      ilk.bilim = await ilkTarih("scientific_researches");
      for (const r of await sayfali("scientific_researches", "id,title,original_title,summary,journal,country,human_or_animal,study_type,study_phase,recruitment_status,limitations,source_name,source_url,publication_date,created_at",
        (q) => q.gte("created_at", bas).or("status.in.(pending_review,published,approved),relevance_score.gte.80"))) {
        // country alanı çoğu kayıtta "Turkey" (ilgi ülkesi) yazıyor; ülke metinden çıkarılır, bulunamazsa boş kalır.
        const ulke = (r.country && !/t(u|ü)rk/i.test(r.country) ? ulkeBul(r.country) ?? String(r.country) : null) ?? ulkeBul(r.original_title, r.summary);
        ekle({
          grup: "yabanci", kaynak: "bilim", metin: `${r.title}. ${r.original_title ?? ""}. ${r.summary ?? ""}`, baslik: r.title, url: r.source_url,
          t: ms(r.publication_date) || ms(r.created_at), ek: { id: r.id, ulke, kurum: r.journal || r.source_name, durum: r, alan: alanlar(r.title, r.original_title, r.summary) },
        });
      }
    }),
    kaynak("dünya haberleri", async () => {
      const l = await dunyaHaberleri();
      if (l.length) ilk.dunya = Math.min(...l.map((x: Any) => ms(x.published_at) || Date.now()));
      for (const x of l) {
        const t = ms(x.published_at);
        if (t && t < Date.now() - 60 * GUN) continue;
        ekle({
          grup: "yabanci", kaynak: "dunya", metin: `${x.title}. ${x.summary ?? ""}. ${x.title_original ?? ""}. ${x.summary_original ?? ""}`, baslik: x.title, url: x.source_url, t,
          ek: { id: String(x.id ?? ""), ulke: ulkeBul(x.title_original, x.summary_original, x.source_url, x.title, x.summary), kurum: x.source_name, alan: alanlar(x.title, x.summary, x.title_original, x.summary_original) },
        });
      }
    }),
  ]);
  onbellek = { olaylar, ilk, at: Date.now(), hatalar };
  return onbellek;
}
