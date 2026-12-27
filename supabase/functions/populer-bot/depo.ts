// Kalıcı hafıza. Bütün okuma/yazma bu dosyadan geçer; ileride başka bir yere (ör. Google Sheets)
// taşınmak istenirse yalnız burası değişir.
import { type Any, db } from "./ortak.ts";

export type Durum = "Önerildi" | "Onay bekliyor" | "Yapıldı" | "Pas";
export type Kanit = { basliklar?: { b: string; k: string; u: string }[]; rg?: { url: string; metin: string; baslik: string; ad?: string }; not?: string };
export type Konu = {
  id: number; tarih: string; konu_basligi: string; kategori: string; anahtar_kelimeler: string[]; kaynak_url: string | null; durum: Durum;
  icerik_taslagi: Any; puan: number | null; kanca: string; ozet: string; format: string; uyari: string[]; tam_metin: boolean; guncelleme: string; kanit: Kanit;
};
const T = "populer_konular", S = "populer_seen_urls";
const hata = (e: Any) => { if (e) throw new Error(e.message); };

export async function konuEkle(k: Partial<Konu>): Promise<Konu> {
  const { data, error } = await db().from(T).insert(k).select("*").single();
  hata(error);
  return data as Konu;
}
export async function konuAl(id: number): Promise<Konu | null> {
  const { data } = await db().from(T).select("*").eq("id", id).maybeSingle();
  return data as Konu | null;
}
export async function konuGuncelle(id: number, v: Partial<Konu>) {
  const { error } = await db().from(T).update(v).eq("id", id);
  hata(error);
}
/** Son 90 günde önerilen, yapılan ya da geçilen konular. */
export async function sonKonular(gun = 90): Promise<Konu[]> {
  const { data, error } = await db().from(T).select("*").gte("olusturulma_zamani", new Date(Date.now() - gun * 86400_000).toISOString()).order("id", { ascending: false }).limit(300);
  hata(error);
  return (data ?? []) as Konu[];
}
/** Instagram'da paylaşılanlar ve hazırlanmış içerik taslakları (bot öncesi yapılanlar da tekrar önerilmesin). */
export async function paylasilanlar(): Promise<string[]> {
  const [{ data: ig }, { data: q }] = await Promise.all([
    db().from("ig_post_stats").select("caption").order("posted_at", { ascending: false }).limit(300),
    db().from("story_queue").select("title:payload->draft->>title").in("kind", ["icerik", "reels"]).in("status", ["bekliyor", "onaylandi", "taslak"]).order("id", { ascending: false }).limit(60),
  ]);
  return [...(ig ?? []).map((x: Any) => x.caption), ...(q ?? []).map((x: Any) => x.title)].map((x) => String(x ?? "").replace(/\s+/g, " ").trim()).filter(Boolean);
}
export async function gorulen(urls: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  // Uzun Google linkleri adres sınırını aşmasın: paketler toplam uzunluğa göre bölünür.
  const paket: string[][] = [[]];
  let boy = 0;
  for (const u of new Set(urls)) {
    const n = encodeURIComponent(u).length + 7;
    if (boy + n > 7000 && paket.at(-1)!.length) { paket.push([]); boy = 0; }
    paket.at(-1)!.push(u);
    boy += n;
  }
  for (let i = 0; i < paket.length; i += 6) {
    await Promise.all(paket.slice(i, i + 6).filter((p) => p.length).map(async (p) => {
      const { data, error } = await db().from(S).select("url").in("url", p);
      hata(error);
      for (const x of data ?? []) out.add(x.url);
    }));
  }
  return out;
}
export async function gorulduYaz(l: { url: string; kaynak: string }[]) {
  const tek = [...new Map(l.map((x) => [x.url, x])).values()];
  if (!tek.length) return;
  const { error } = await db().from(S).upsert(tek, { onConflict: "url", ignoreDuplicates: true });
  hata(error);
}
export async function sayimlar(): Promise<{ durum: Record<string, number>; gorulen: number }> {
  const d: Record<string, number> = {};
  await Promise.all(["Önerildi", "Onay bekliyor", "Yapıldı", "Pas"].map(async (x) => { d[x] = (await db().from(T).select("id", { count: "exact", head: true }).eq("durum", x)).count ?? 0; }));
  return { durum: d, gorulen: (await db().from(S).select("url", { count: "exact", head: true })).count ?? 0 };
}
/** Uygulamanın bilgi bankası (içerik üretirken dayanak). */
export async function bilgiBankasi(): Promise<{ baslik: string; metin: string; kaynak: string }[]> {
  const [{ data: h }, { data: b }] = await Promise.all([
    db().from("app_rights").select("title,amount,description,where_text").eq("active", true),
    db().from("bot_bilgi_bankasi").select("baslik,metin,kaynak").eq("aktif", true),
  ]);
  return [
    ...(h ?? []).map((x: Any) => ({ baslik: x.title, metin: `${x.amount ?? ""} ${x.description ?? ""} Nereden: ${x.where_text ?? ""}`.replace(/\s+/g, " ").slice(0, 1500), kaynak: x.where_text || "Engelsiz Club Hak Sorgulama" })),
    ...(b ?? []).map((x: Any) => ({ baslik: x.baslik, metin: String(x.metin ?? "").replace(/\s+/g, " ").slice(0, 2500), kaynak: x.kaynak })),
  ];
}
