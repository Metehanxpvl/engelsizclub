// Kampanyayı kabul eden firmaların takibi: ücretsiz 3 ay, onay, aylık katkı payı.
// Firmaya hiçbir mesaj kendiliğinden gitmez; admin hazır metni WhatsApp'ta kendisi gönderir.
import { type Any, db, esc, n, send, buttons, clearButtons, setState, ask } from "./core.ts";
import { bugun, gunFark, ayEkle, yaz, tarihOku, hatirlatma } from "./tarih.ts";

const UCRETSIZ_AY = 3;
const firmalar = () => db().from("kampanya_firmalari");
const odemeler = () => db().from("kampanya_odemeleri");
const tamam = (error: Any) => { if (error) throw new Error(error.message); };

async function getir(id: number): Promise<Any> {
  const { data, error } = await firmalar().select("*").eq("id", id).maybeSingle();
  tamam(error);
  if (!data) await send("Firma bulunamadı.");
  return data;
}

function durum(f: Any): string {
  const g = bugun();
  if (f.durum === "ayrildi") return "⚪ Ayrıldı";
  if (f.durum === "ucretsiz") {
    const k = gunFark(f.ucretsiz_bitis, g);
    return k <= 0 ? "🟡 Ücretsiz dönem doldu, onay bekliyor" : `${k <= 15 ? "🟡 Onay bekliyor" : "🟢 Ücretsiz dönem"}, ${k} gün kaldı`;
  }
  const k = gunFark(f.sonraki_odeme, g);
  return k < 0 ? `🔴 Ödemesi ${-k} gün gecikti` : k === 0 ? "💰 Ödeme günü bugün" : `💰 Ücretli, sonraki ödeme ${yaz(f.sonraki_odeme)}`;
}

function metin(f: Any): string {
  const tl = `${n(f.aylik_ucret)} TL`;
  if (f.durum === "ucretli") {
    return `Merhaba, Engelsiz Club'dan yazıyorum. ${f.ad} kampanyanız için ${yaz(f.sonraki_odeme)} tarihli aylık ${tl} katkı payını hatırlatmak istedim. Desteğiniz için teşekkür ederiz.`;
  }
  const doldu = gunFark(f.ucretsiz_bitis, bugun()) <= 0;
  return `Merhaba, Engelsiz Club'dan yazıyorum. ${f.ad} kampanyanızın ücretsiz dönemi ${yaz(f.ucretsiz_bitis)} tarihinde ${doldu ? "doldu" : "doluyor"}.

Devam etmek isterseniz, uygulamanın bakım ve işletme giderleri için aylık ${tl} katkı payı rica ediyoruz. Onayınız olmadan ücretli döneme geçmiyoruz.

Devam etmek ister misiniz?`;
}

export async function firmaKart(id: number, baslik = "", f?: Any) {
  f ??= await getir(id);
  if (!f) return;
  const { data: son, error } = await odemeler().select("donem,tutar").eq("firma_id", id).order("donem", { ascending: false }).limit(100);
  tamam(error);
  const rows: Any[] = [];
  const mesaj = f.durum !== "ayrildi" && hatirlatma(f, bugun()) !== "";
  if (mesaj && f.phone) rows.push([{ text: "💬 WhatsApp'ta aç", url: `https://wa.me/${f.phone}?text=${encodeURIComponent(metin(f))}` }]);
  if (f.durum === "ucretsiz") {
    rows.push([{ text: "✅ Devam ediyor (ücretli)", callback_data: `mntd:${id}` }]);
    rows.push([{ text: "📆 Başlangıç tarihi", callback_data: `mntt:${id}` }, { text: "❌ Ayrıldı", callback_data: `mntx:${id}` }]);
  }
  if (f.durum === "ucretli") {
    rows.push([{ text: `💰 Ödendi (${yaz(f.sonraki_odeme)})`, callback_data: `mntp:${id}/${f.sonraki_odeme}` }]);
    rows.push([{ text: "❌ Ayrıldı", callback_data: `mntx:${id}` }]);
  }
  rows.push([{ text: "📒 Firma takibi", callback_data: "mntl" }]);
  const toplam = (son ?? []).reduce((t: number, o: Any) => t + Number(o.tutar), 0);
  await send((baslik ? baslik + "\n\n" : "") + `📒 <b>${esc(f.ad)}</b>\n${durum(f)}\n\n` +
    `Başlangıç: ${yaz(f.baslangic)}\nÜcretsiz dönem sonu: ${yaz(f.ucretsiz_bitis)}\nAylık katkı payı: ${n(f.aylik_ucret)} TL\n` +
    `Alınan ödeme: ${son?.length ?? 0} ay, ${n(toplam)} TL` +
    (mesaj ? `\n\n💬 <b>Firmaya atabileceğin mesaj:</b>\n<pre>${esc(metin(f))}</pre>` : ""), buttons(rows));
}

export async function firmaListe() {
  await setState("menu_wait", {});
  const g = bugun(), ayBasi = g.slice(0, 8) + "01", gecen = ayEkle(ayBasi, -1);
  const [{ data: l, error }, { data: od, error: e2 }] = await Promise.all([
    firmalar().select("*").neq("durum", "ayrildi").order("id").limit(500),
    odemeler().select("tutar,odendi_at").gte("odendi_at", gecen).limit(1000),
  ]);
  tamam(error); tamam(e2);
  const ekle = { text: "🤝 Davetten firma ekle", callback_data: "mnte" };
  if (!l?.length) {
    return await send("📒 <b>Firma takibi</b>\n\nHenüz takip edilen firma yok. Davet ettiğin bir firma kabul edince davet kartındaki <b>🤝 Kabul etti</b>'ye bas, 3 aylık süre başlasın.", buttons([[ekle]]));
  }
  const tarih = (f: Any) => (f.durum === "ucretli" ? f.sonraki_odeme : f.ucretsiz_bitis);
  l.sort((a: Any, b: Any) => tarih(a).localeCompare(tarih(b)));
  const top = (bu: boolean) => (od ?? []).filter((o: Any) => (o.odendi_at >= ayBasi) === bu).reduce((t: number, o: Any) => t + Number(o.tutar), 0);
  const goster = l.slice(0, 30);
  const rows: Any[] = [];
  for (let i = 0; i < goster.length; i += 2) rows.push(goster.slice(i, i + 2).map((f: Any) => ({ text: f.ad.slice(0, 30), callback_data: `mntc:${f.id}` })));
  rows.push([ekle]);
  await send(`📒 <b>Firma takibi</b>\nÜcretli: ${l.filter((f: Any) => f.durum === "ucretli").length} · Ücretsiz dönemde: ${l.filter((f: Any) => f.durum === "ucretsiz").length}\n` +
    `Bu ay gelen: <b>${n(top(true))} TL</b> · Geçen ay: ${n(top(false))} TL\n\n` +
    goster.map((f: Any) => `<b>${esc(f.ad.slice(0, 50))}</b>\n${durum(f)}`).join("\n\n") +
    (l.length > goster.length ? `\n\n… ve ${l.length - goster.length} firma daha (tarihi en yakın olanlar üstte)` : ""), buttons(rows));
}

/** Gönderilmiş ama henüz kabul olarak işaretlenmemiş davetler. */
async function davetSec() {
  const [{ data: d, error }, { data: f, error: e2 }] = await Promise.all([
    db().from("kampanya_davetleri").select("id,business").eq("status", "gonderildi").order("sent_at", { ascending: false }).limit(200),
    firmalar().select("davet_id").limit(1000),
  ]);
  tamam(error); tamam(e2);
  const var_ = new Set((f ?? []).map((x: Any) => x.davet_id));
  const l = (d ?? []).filter((x: Any) => !var_.has(x.id)).slice(0, 30);
  if (!l.length) return await send("Gönderilmiş ve cevap bekleyen davet yok. Önce 📧 Kampanya daveti ile davet hazırla.");
  await send("🤝 Hangi firma kabul etti? Dokununca 3 aylık ücretsiz dönem bugün başlar.",
    buttons(l.map((x: Any) => [{ text: x.business.slice(0, 50), callback_data: `mntk:${x.id}` }])));
}

async function kabul(davetId: number) {
  const { data: d, error } = await db().from("kampanya_davetleri").select("id,business,phone,status").eq("id", davetId).maybeSingle();
  tamam(error);
  if (!d) return await send("Davet bulunamadı.");
  const g = bugun();
  const { data: f, error: e2 } = await firmalar()
    .insert({ davet_id: d.id, ad: d.business, phone: d.phone, baslangic: g, ucretsiz_bitis: ayEkle(g, UCRETSIZ_AY) }).select("*").single();
  if (e2?.code === "23505") {
    const { data: eski } = await firmalar().select("*").eq("davet_id", d.id).single();
    return await firmaKart(eski.id, "ℹ️ Bu firma zaten takipte.", eski);
  }
  tamam(e2);
  if (d.status === "taslak") {
    const { error: e3 } = await db().from("kampanya_davetleri").update({ status: "gonderildi", sent_at: new Date().toISOString() }).eq("id", d.id).eq("status", "taslak");
    tamam(e3);
  }
  await firmaKart(f.id, "🤝 Takip başladı.", f);
}

async function devam(id: number) {
  const f = await getir(id);
  if (!f) return;
  const g = bugun(), ilk = f.ucretsiz_bitis > g ? f.ucretsiz_bitis : g;
  const { data, error } = await firmalar().update({ durum: "ucretli", sonraki_odeme: ilk, odeme_gunu: Number(ilk.slice(8, 10)), son_hatirlatma: null })
    .eq("id", id).eq("durum", "ucretsiz").select("*");
  tamam(error);
  await firmaKart(id, data?.length ? `✅ Ücretli döneme geçti. İlk ödeme: ${yaz(ilk)}` : "ℹ️ Bu firma zaten işlenmiş.", data?.[0]);
}

async function odendi(id: number, donem: string) {
  const f = await getir(id);
  if (!f) return;
  // Önce tarihi ilerlet: aynı düğmeye iki kez basılırsa ikincisi eşleşmez.
  const { data, error } = await firmalar().update({ sonraki_odeme: ayEkle(donem, 1, f.odeme_gunu), son_hatirlatma: null })
    .eq("id", id).eq("durum", "ucretli").eq("sonraki_odeme", donem).select("*");
  tamam(error);
  if (!data?.length) return await firmaKart(id, "ℹ️ Bu ödeme zaten işlenmiş.");
  const { error: e2 } = await odemeler().insert({ firma_id: id, donem, tutar: f.aylik_ucret, odendi_at: bugun() });
  if (e2) {
    await firmalar().update({ sonraki_odeme: donem }).eq("id", id);
    throw new Error(e2.message);
  }
  await send(`💰 <b>${esc(f.ad)}</b>: ${n(f.aylik_ucret)} TL kaydedildi.\nSonraki ödeme: ${yaz(data[0].sonraki_odeme)}`,
    buttons([[{ text: "↩️ Yanlış bastım, geri al", callback_data: `mntu:${id}/${donem}` }, { text: "📒 Firma takibi", callback_data: "mntl" }]]));
}

async function geriAl(id: number, donem: string) {
  const f = await getir(id);
  if (!f) return;
  // Yalnız son ödeme geri alınır.
  const { data, error } = await firmalar().update({ sonraki_odeme: donem, son_hatirlatma: null })
    .eq("id", id).eq("durum", "ucretli").eq("sonraki_odeme", ayEkle(donem, 1, f.odeme_gunu)).select("*");
  tamam(error);
  if (!data?.length) return await firmaKart(id, "ℹ️ Bu ödeme artık geri alınamaz.");
  const { error: e2 } = await odemeler().delete().eq("firma_id", id).eq("donem", donem);
  tamam(e2);
  await firmaKart(id, "↩️ Ödeme kaydı geri alındı.", data[0]);
}

async function ayrildi(id: number) {
  const { data, error } = await firmalar().update({ durum: "ayrildi", ayrildi_at: new Date().toISOString() })
    .eq("id", id).neq("durum", "ayrildi").select("ad");
  tamam(error);
  if (!data?.length) return await send("ℹ️ Bu firma zaten ayrılmış.");
  await send(`❌ <b>${esc(data[0].ad)}</b> takipten çıktı, artık hatırlatma gelmez.\n\n⚠️ Kampanyası uygulamada yayındaysa kendiliğinden kapanmaz; admin panelinden kaldırmayı unutma.`);
}

/** mnt* düğmeleri. */
export async function takipCallback(cq: Any, act: string, arg: string) {
  const [no, donem = ""] = arg.split("/");
  const id = Number(no);
  if (act === "mntl") return await firmaListe();
  if (act === "mnte") return await davetSec();
  if (act === "mntc") return await firmaKart(id);
  if (act === "mntk") return await kabul(id);
  if (act === "mntt") return await ask(`ftarih-${id}`, "📆 Kampanyanın başladığı tarihi yaz. Örnek: <code>24.12.2026</code>\nÜcretsiz dönem bu tarihten 3 ay sonra biter.");
  if (act === "mntx") {
    const f = await getir(id);
    if (!f) return;
    return await send(`<b>${esc(f.ad)}</b> takipten çıksın mı?`, buttons([[{ text: "Evet, ayrıldı", callback_data: `mnty:${id}` }, { text: "Vazgeç", callback_data: "mncancel" }]]));
  }
  await clearButtons(cq);
  if (act === "mnty") return await ayrildi(id);
  if (act === "mntd") return await devam(id);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(donem)) return;
  if (act === "mntp") return await odendi(id, donem);
  if (act === "mntu") return await geriAl(id, donem);
}

export async function takipTarih(id: number, text: string) {
  const t = tarihOku(text);
  if (!t) return await ask(`ftarih-${id}`, "Tarihi anlayamadım. Gün.ay.yıl olarak yazar mısın? Örnek: <code>24.12.2026</code>");
  const { data, error } = await firmalar().update({ baslangic: t, ucretsiz_bitis: ayEkle(t, UCRETSIZ_AY), son_hatirlatma: null })
    .eq("id", id).eq("durum", "ucretsiz").select("*");
  tamam(error);
  await firmaKart(id, data?.length ? "📆 Tarih güncellendi." : "ℹ️ Tarih yalnız ücretsiz dönemde değişir.", data?.[0]);
}

/** Her sabah: 15 gün, 3 gün, süre doldu; ödeme günü ve 7 gün gecikme. Her biri bir kez gider. */
export async function takipGunluk() {
  const { data: l, error } = await firmalar().select("*").neq("durum", "ayrildi").order("id").limit(1000);
  tamam(error);
  const g = bugun();
  for (const f of l ?? []) {
    const h = hatirlatma(f, g);
    if (!h || h === f.son_hatirlatma) continue;
    await firmaKart(f.id, "🔔 <b>Hatırlatma</b>", f);
    const { error: e2 } = await firmalar().update({ son_hatirlatma: h }).eq("id", f.id);
    tamam(e2);
  }
}
