// Kampanya daveti için firma bulma: firma_adaylari tablosundan (Google'ın açık reklam verisi) sektöre göre 10'ar aday.
// Buradan hiçbir firmaya mesaj gitmez; seçilen aday için yalnız davet kartı hazırlanır.
import { type Any, db, esc, n, send, buttons } from "./core.ts";
import { davetNew } from "./davet.ts";

export const SEKTORLER: Record<string, string> = {
  ozelegitim: "🧩 Özel eğitim",
  medikal: "🦽 Medikal",
  saglik: "🏥 Sağlık",
  restoran: "🍽 Restoran",
  giyim: "👕 Giyim",
  egitim: "📚 Eğitim",
  marka: "🏷 Marka",
};
const SAYFA = 10;

export async function sektorSor() {
  const l = Object.entries(SEKTORLER).map(([k, t]) => ({ text: t, callback_data: `mnfs:${k}` }));
  const rows: Any[] = [];
  for (let i = 0; i < l.length; i += 2) rows.push(l.slice(i, i + 2));
  rows.push([{ text: "📒 Firma takibi", callback_data: "mntl" }]);
  await send("🔎 <b>Firma bul</b>\nGoogle'da reklam veren firmalardan aday getireyim. Sektör seç:", buttons(rows));
}

export async function adayListe(sektor: string) {
  if (!SEKTORLER[sektor]) return;
  const { data, error } = await db().from("firma_adaylari").select("id,kisa_ad,advertiser_id,reklam_sayisi")
    .eq("sektor", sektor).eq("durum", "yeni").order("reklam_sayisi", { ascending: false }).order("id").limit(SAYFA);
  if (error) throw new Error(error.message);
  if (!data?.length) return await send(`${SEKTORLER[sektor]}: gösterilmemiş aday kalmadı.`, buttons([[{ text: "🔎 Başka sektör", callback_data: "mnfs:sec" }]]));
  const satir = data.map((d: Any, i: number) =>
    `${i + 1}. <a href="https://adstransparency.google.com/advertiser/${esc(d.advertiser_id)}?region=TR">${esc(d.kisa_ad)}</a> · ${n(d.reklam_sayisi)} reklam`);
  const rows: Any[] = [];
  for (let i = 0; i < data.length; i += 2) {
    rows.push(data.slice(i, i + 2).map((d: Any, j: number) => ({ text: `📧 ${i + j + 1}. ${d.kisa_ad}`.slice(0, 40), callback_data: `mnfd:${d.id}` })));
  }
  rows.push([{ text: "➡️ Sonraki 10", callback_data: `mnfs:${sektor}` }, { text: "🔎 Başka sektör", callback_data: "mnfs:sec" }]);
  const r = await send(`${SEKTORLER[sektor]} <b>adayları</b>\n\n${satir.join("\n")}\n\nAda dokunursan reklamları açılır. Davet hazırlamak için aşağıdan seç; sen onaylamadan hiçbir şey gitmez.`, buttons(rows));
  if (r?.ok) {
    await db().from("firma_adaylari").update({ durum: "gosterildi", gosterildi_at: new Date().toISOString() })
      .in("id", data.map((d: Any) => d.id)).eq("durum", "yeni");
  }
}

export async function adayDavet(id: number) {
  const { data: d } = await db().from("firma_adaylari").select("id,kisa_ad").eq("id", id).maybeSingle();
  if (!d) return await send("Aday bulunamadı.");
  await db().from("firma_adaylari").update({ durum: "secildi" }).eq("id", id);
  await davetNew(d.kisa_ad);
}
