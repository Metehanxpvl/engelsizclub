// Bilgi güvenliği ve kanun arşivi. idea-bot, reels-bot ve dogruluk-bot'ta aynı dosya bulunur.
//  - süresi dolan tutarlar (bilgi_gecerlilik) hiçbir kayıtta rakam olarak görünmez
//  - dayandığı madde değişen kayıtlar (mevzuat_degisiklik) onaylanana kadar kullanılmaz
//  - soruyla ilgili maddeler resmî metin arşivinden (mevzuat_madde) aynen getirilir
// Yapay zekâ kullanmaz.

// deno-lint-ignore no-explicit-any
type Any = any;
export type Madde = { id: string; belge: string; madde: string; ad: string; url: string; tarih: string; metin: string };
export type Guvenlik = { kilitli: Set<string>; dolan: Record<string, string[]>; eskiTutarlar: string[] };

/** Türkiye saatine göre bugün (YYYY-AA-GG). */
export const bugun = (now = Date.now()) => new Date(now + 3 * 3600_000).toISOString().slice(0, 10);

const tutarKalibi = (t: string) => `(?<![\\d.,])${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\d]|[.,]\\d)`;
/** Tutarı ve ₺/TL işaretini siler; yalnız tam sayı olarak geçtiği yerde. */
export const tutarSil = (metin: string, tutar: string) => metin.replace(new RegExp(`₺?${tutarKalibi(tutar)}(\\s*TL)?`, "g"), "[tutarın süresi doldu]");

/** Geçerlilik ve madde değişikliği bilgisi. Okunamazsa hata verir: eski tutarla içerik hazırlanmasın. */
export async function guvenlik(db: Any, gun = bugun()): Promise<Guvenlik> {
  const [g, d, c] = await Promise.all([
    db.from("bilgi_gecerlilik").select("kayit,son_tarih,tutarlar"),
    db.from("bilgi_dayanak").select("kayit,belge_kod,madde"),
    db.from("mevzuat_degisiklik").select("belge_kod,madde").is("onay_at", null),
  ]);
  if (g.error || d.error || c.error) throw new Error("Geçerlilik bilgisi okunamadı");
  const degisen = new Set((c.data ?? []).map((x: Any) => `${x.belge_kod}|${x.madde}`));
  const kilitli = new Set<string>((d.data ?? []).filter((x: Any) => degisen.has(`${x.belge_kod}|${x.madde}`)).map((x: Any) => String(x.kayit)));
  const dolan: Record<string, string[]> = {};
  for (const x of g.data ?? []) if (String(x.son_tarih) < gun) dolan[x.kayit] = x.tutarlar ?? [];
  // 1.000 TL altındaki rakamlar (ör. 450) başka anlamlara da gelebileceği için genel listeye girmez.
  const eskiTutarlar = [...new Set(Object.values(dolan).flat())].filter((t) => Number(t.replace(/\./g, "").replace(",", ".")) >= 1000);
  return { kilitli, dolan, eskiTutarlar };
}

/** Kaydın metnini kullanıma hazırlar. Kilitliyse null döner. */
export function temizle(g: Guvenlik, kayit: string, metin: string): string | null {
  if (g.kilitli.has(kayit)) return null;
  const t = g.dolan[kayit];
  if (!t) return metin;
  return t.reduce(tutarSil, metin) + " (DİKKAT: Bu kayıttaki eski tutarların süresi doldu. Yeni dönem tutarı doğrulanmadı; tutar yazma.)";
}

/** Metinde geçen, süresi dolmuş tutarlar. */
export const eskiTutarBul = (g: Guvenlik, metin: string) => g.eskiTutarlar.filter((t) => new RegExp(tutarKalibi(t)).test(metin));

/** Uzun maddeden soruyla en çok ilgili paragrafları, sırasını bozmadan seçer. */
export function kirp(metin: string, soru: string, sinir: number) {
  if (metin.length <= sinir) return metin;
  const kok = [...new Set(soru.toLocaleLowerCase("tr").match(/[a-zçğıöşü]{4,}/g) ?? [])].map((k) => k.slice(0, 5));
  const p = metin.split("\n").map((t, i) => {
    const l = t.toLocaleLowerCase("tr");
    return { i, t: t.slice(0, sinir), puan: (i < 2 ? 100 : 0) + (l.includes("engelli") ? 2 : 0) + kok.filter((k) => l.includes(k)).length };
  });
  const sec = new Set<number>();
  let n = 0;
  for (const x of [...p].sort((a, b) => b.puan - a.puan || a.i - b.i)) {
    if (n + x.t.length > sinir) continue;
    sec.add(x.i);
    n += x.t.length;
  }
  return p.filter((x) => sec.has(x.i)).map((x, k, a) => (k && a[k - 1].i !== x.i - 1 ? "[...]\n" : "") + x.t).join("\n");
}

/** Görselde ve listede kullanılacak kısa ad: "5510 sayılı Kanun, Madde 28". */
export function kisaAd(belge: string, madde: string) {
  const b = belge.replace(/\s*\([^)]*\)/g, "").trim().replace(/^(\d+ sayılı)\s.*Kanunu?$/, "$1 Kanun");
  const m = madde.replace(/\s*\([^)]*\)/g, "").trim();
  const no = m.match(/^(?:[IVX]+\/[A-ZÇĞİÖŞÜ]\s+)?\d[\d.]*(?=\s)/)?.[0];
  return `${b}, ${no ?? m.slice(0, 30)}`;
}

/** Konuyla ilgili maddeleri resmî metin arşivinde arar. Arama yapılamazsa boş döner. */
export async function maddeAra(db: Any, soru: string, en = 4, sinir = 3000): Promise<Madde[]> {
  const { data, error } = await db.rpc("mevzuat_ara", { q: soru.slice(0, 1500), n: en });
  if (error) { console.error("mevzuat_ara", String(error.message ?? error).slice(0, 120)); return []; }
  if (!data?.length) return [];
  const { data: b } = await db.from("mevzuat_belge").select("kod,url,kontrol_tarihi").in("kod", [...new Set(data.map((m: Any) => m.belge_kod))]);
  return data.map((m: Any) => {
    const k = (b ?? []).find((x: Any) => x.kod === m.belge_kod);
    return { id: `madde:${m.id}`, belge: m.belge, madde: m.madde, ad: kisaAd(m.belge, m.madde), url: k?.url ?? "", tarih: String(k?.kontrol_tarihi ?? "").slice(0, 10), metin: kirp(m.metin, soru, sinir) };
  });
}

/** Maddeleri bilgi bankasına kaynak olarak ekler. */
export function maddeEkle(kb: Any, ms: Madde[]) {
  for (const m of ms) {
    kb.sources[m.id] = m.ad;
    kb.facts[m.id] = m.metin;
    kb.text += `\n[${m.id}] KANUN METNİ — ${m.belge}, ${m.madde}:\n${m.metin}`;
  }
  return kb;
}
export const MADDE_KURALI = `- "madde:" ile başlayan kayıtlar resmî kanun ve yönetmelik metnidir. Yalnız konuyla doğrudan ilgiliyse kullan, metinde yazmayan sonucu çıkarma. Kural başka maddeye bağlıysa ya da metin yarım kaldıysa kesin konuşma. Uygulama kaydı (hak:, bilgi:) ile çelişirse o bilgiyi hiç yazma.
- "[tutarın süresi doldu]" yazan yerde rakam yoktur; tutar yazma, "güncel tutar için ilgili kuruma bak" de.`;
