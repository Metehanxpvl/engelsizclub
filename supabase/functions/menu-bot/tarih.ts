// Firma takibi için tarih hesapları (YYYY-AA-GG metinleri, Türkiye günü).
export const bugun = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
export const gunFark = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400_000);
/** Ay ekler; ayda o gün yoksa ayın son gününe çeker. gun verilirse ödeme günü korunur (31 Oca → 28 Şub → 31 Mar). */
export function ayEkle(t: string, ay: number, gun = Number(t.slice(8, 10))): string {
  const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)) - 1 + ay;
  const son = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(gun, son))).toISOString().slice(0, 10);
}
export const yaz = (t: string) =>
  new Date(t + "T00:00:00Z").toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** "24.12.2026" → "2026-12-24"; geçersizse boş. */
export function tarihOku(s: string): string {
  const m = s.trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (!m) return "";
  const t = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const d = new Date(t + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t ? t : "";
}
/** Bugün gönderilmesi gereken hatırlatmanın adı; aynı ad ikinci kez gönderilmez. */
export function hatirlatma(f: { durum: string; ucretsiz_bitis: string; sonraki_odeme: string | null }, g: string): string {
  if (f.durum === "ucretsiz") {
    const k = gunFark(f.ucretsiz_bitis, g);
    return k <= 0 ? "bitti" : k <= 3 ? "3gun" : k <= 15 ? "15gun" : "";
  }
  if (f.durum === "ucretli" && f.sonraki_odeme) {
    const k = gunFark(f.sonraki_odeme, g);
    return k <= -7 ? `gecikti:${f.sonraki_odeme}` : k <= 0 ? `odeme:${f.sonraki_odeme}` : "";
  }
  return "";
}
