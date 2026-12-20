// Gündem ve Bilgi Boşluğu puanları: tamamen veriden, açıklanabilir, yapay zekâsız.
import { KATEGORI } from "./kategori.ts";
import { GUN, type Olay, type Veri } from "./veri.ts";

export type Degisim = { pencere: string; simdi: number; once: number | null; yuzde: number | null; not: string };
export type GundemKonu = {
  id: string; puan: number;
  parca: { ad: string; deger: number; max: number; aciklama: string }[];
  aile30: number; aile7: number; soru30: number; medya7: number; medya30: number;
  degisim: Degisim[]; paylasildi: boolean; olaylar: Olay[];
};

const say = (l: Olay[], f: (o: Olay) => boolean) => l.reduce((n, o) => n + (f(o) ? 1 : 0), 0);

/** Önceki dönemde de veri toplanmış kaynaklarla karşılaştırır; yoksa "Yeterli veri bulunmuyor". */
function degisim(l: Olay[], ilk: Record<string, number>, gun: number, ad: string, now: number): Degisim {
  const w = gun * GUN;
  const ilgili = (o: Olay) => o.grup === "aile" || o.grup === "medya";
  // Yalnız iki dönem boyunca da veri toplanan kaynaklar karşılaştırılır.
  const eskiKaynak = (k: string) => (ilk[k] ?? now) <= now - 2 * w;
  const simdiTum = say(l, (o) => ilgili(o) && o.t > now - w);
  const kaynakVar = ["ig", "forum", "hak", "destek", "haber", "duyuru"].some(eskiKaynak);
  if (!kaynakVar) return { pencere: ad, simdi: simdiTum, once: null, yuzde: null, not: "Yeterli veri bulunmuyor" };
  const v = l.filter((o) => ilgili(o) && eskiKaynak(o.kaynak));
  if (!v.length) return { pencere: ad, simdi: simdiTum, once: null, yuzde: null, not: simdiTum ? "Yeterli veri bulunmuyor (yeni kaynak)" : "kayıt yok" };
  const simdi = say(v, (o) => o.t > now - w);
  const once = say(v, (o) => o.t > now - 2 * w && o.t <= now - w);
  if (once === 0 && simdi === 0) return { pencere: ad, simdi: simdiTum, once: 0, yuzde: null, not: "önceki dönemde de kayıt yok" };
  if (once === 0) return { pencere: ad, simdi, once: 0, yuzde: null, not: "yeni (önceki dönemde kayıt yok)" };
  const yuzde = Math.round(((simdi - once) / once) * 100);
  return { pencere: ad, simdi, once, yuzde, not: `${yuzde > 0 ? "+" : ""}${yuzde}%` };
}

export function gundem(v: Veri, gizli: string[] = []): GundemKonu[] {
  const now = Date.now();
  const byKat = new Map<string, Olay[]>();
  for (const o of v.olaylar) for (const k of o.kat) byKat.set(k, [...(byKat.get(k) ?? []), o]);
  const ham = Object.keys(KATEGORI).filter((id) => !gizli.includes(id)).map((id) => {
    const l = byKat.get(id) ?? [];
    const aile = l.filter((o) => o.grup === "aile");
    const medya = l.filter((o) => o.grup === "medya");
    return {
      id, l,
      aile30: say(aile, (o) => o.t > now - 30 * GUN), aile7: say(aile, (o) => o.t > now - 7 * GUN),
      soru30: say(aile, (o) => !!o.soru && o.t > now - 30 * GUN),
      medya7: say(medya, (o) => o.t > now - 7 * GUN), medya30: say(medya, (o) => o.t > now - 30 * GUN),
      paylasildi: l.some((o) => (o.kaynak === "ig_paylasim" || o.kaynak === "yayin") && (o.t > now - 60 * GUN || o.kaynak === "ig_paylasim")),
      degisim: [degisim(l, v.ilk, 1, "24 saat", now), degisim(l, v.ilk, 7, "7 gün", now), degisim(l, v.ilk, 30, "30 gün", now)],
    };
  });
  const maxA = Math.max(1, ...ham.map((h) => h.aile30 + h.soru30));
  const maxM = Math.max(1, ...ham.map((h) => h.medya7));
  return ham.map((h) => {
    const d7 = h.degisim[1];
    const parca = [
      { ad: "Aile ilgisi (30 gün)", max: 45, deger: Math.round((45 * (h.aile30 + h.soru30)) / maxA), aciklama: `${h.aile30} aile kaydı, ${h.soru30} soru (Instagram yorumu, forum, hak/destek takibi)` },
      { ad: "Medya gündemi (7 gün)", max: 25, deger: Math.round((25 * h.medya7) / maxM), aciklama: `${h.medya7} haber/duyuru` },
      { ad: "İvme (7 gün)", max: 15, deger: d7.yuzde !== null && d7.yuzde > 0 ? Math.min(15, Math.round(d7.yuzde / 10)) : 0, aciklama: d7.not },
      { ad: "Henüz paylaşılmadı", max: 15, deger: h.paylasildi ? 0 : 15, aciklama: h.paylasildi ? "Instagram'da ya da uygulamada benzer içerik var" : "son paylaşımlarda yok" },
    ];
    return { id: h.id, puan: parca.reduce((t, p) => t + p.deger, 0), parca, aile30: h.aile30, aile7: h.aile7, soru30: h.soru30, medya7: h.medya7, medya30: h.medya30, degisim: h.degisim, paylasildi: h.paylasildi, olaylar: h.l };
  }).filter((k) => k.aile30 + k.medya30 > 0).sort((a, b) => b.puan - a.puan);
}

// ---------------------------------------------------------------- Bilgi Boşluğu

export type Bosluk = { id: string; puan: number; olcum: number; parca: { ad: string; deger: number | null; max: number; aciklama: string }[]; olaylar: Olay[] };

export function bosluk(v: Veri, gizli: string[] = []): Bosluk[] {
  const now = Date.now();
  const byKat = new Map<string, Olay[]>();
  for (const o of v.olaylar) for (const k of o.kat) byKat.set(k, [...(byKat.get(k) ?? []), o]);
  const aileMax = Math.max(1, ...Object.keys(KATEGORI).map((id) => say(byKat.get(id) ?? [], (o) => o.grup === "aile")));
  // Türkçe eksiklik: konunun yabancı kaynaklardaki payı ile Türkçe kaynaklardaki payı karşılaştırılır
  // (yabancı kayıtlar sayıca çok fazla olduğu için ham oran her konuda yüksek çıkardı).
  const tumYab = Math.max(1, say(v.olaylar, (o) => o.grup === "yabanci" && o.kat.length > 0));
  const tumTr = Math.max(1, say(v.olaylar, (o) => (o.grup === "medya" || o.grup === "tr") && o.kat.length > 0));
  return Object.keys(KATEGORI).filter((id) => !gizli.includes(id)).map((id) => {
    const l = byKat.get(id) ?? [];
    const k = KATEGORI[id];
    const aile = say(l, (o) => o.grup === "aile");
    const yab = l.filter((o) => o.grup === "yabanci");
    const tr = say(l, (o) => o.grup === "medya" || o.grup === "tr");
    const guvenilir = say(yab, (o) => o.kaynak === "bilim" && o.ek?.durum?.human_or_animal === "human");
    const enYeni = Math.max(0, ...yab.map((o) => o.t));
    const gunOnce = enYeni ? (now - enYeni) / GUN : null;
    const parca = [
      { ad: "Kullanıcı ilgisi", max: 25, deger: aile ? Math.round((25 * aile) / aileMax) : 0, aciklama: `${aile} aile kaydı (60 gün)` },
      { ad: "Türkçe içerik eksikliği", max: 25, deger: yab.length + tr ? Math.round((25 * (yab.length / tumYab)) / (yab.length / tumYab + tr / tumTr)) : null, aciklama: yab.length + tr ? `yabancı kaynakların %${Math.round((100 * yab.length) / tumYab)}'i, Türkçe kaynakların %${Math.round((100 * tr) / tumTr)}'i bu konuda (yabancı ${yab.length} · Türkçe ${tr})` : "veri yok" },
      { ad: "Kaynak güvenilirliği", max: 20, deger: yab.length ? Math.round((20 * guvenilir) / yab.length) : null, aciklama: yab.length ? `${guvenilir}/${yab.length} insan çalışması (hayvan, hücre ve türü belirsiz olanlar sayılmaz)` : "yabancı kaynak yok" },
      { ad: "Engelsiz Club ile uyum", max: 15, deger: k.ozellik ? 15 : 5, aciklama: k.ozellik ? "uygulamada ilgili özellik var" : "doğrudan özellik yok" },
      { ad: "Güncellik", max: 10, deger: gunOnce === null ? null : gunOnce <= 7 ? 10 : gunOnce <= 30 ? 6 : 2, aciklama: gunOnce === null ? "veri yok" : `en yeni kaynak ${Math.round(gunOnce)} gün önce` },
      { ad: "Paylaşılabilirlik", max: 5, deger: k.pratik ? 5 : 3, aciklama: "kural tabanlı tahmin (ölçüm değil): pratik bilgi daha çok kaydedilir" },
    ];
    const olcum = parca.reduce((t, p) => t + (p.deger === null ? 0 : p.max), 0);
    return { id, puan: parca.reduce((t, p) => t + (p.deger ?? 0), 0), olcum, parca, olaylar: l };
  }).filter((b) => b.olaylar.some((o) => o.grup === "yabanci")).sort((a, b) => b.puan - a.puan);
}
