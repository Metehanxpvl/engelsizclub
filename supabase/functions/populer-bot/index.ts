// Engelsiz Admin — 📡 Popüler Konular.
//
// Engelli hakları öncelikli olmak üzere SGK, sağlık, sosyal yardım, tüketici/vergi ve herkese faydalı bilgileri Google Haberler, Google Trends ve
// Resmî Gazete'den, sabah ve elle taramada SGK, İŞKUR, Aile ve Sağlık Bakanlığı duyurularından ve takip listesindeki Instagram sayfalarından tarar; daha önce yapılanları eler, kalan güçlü konuları tek tek kart olarak gönderir.
// Hiçbir şeyi kendiliğinden paylaşmaz: içerik paketi yalnız düğmeye basılınca hazırlanır.
//
// Çağrılar (x-story-key): { action: "tara", tur: "sabah" | "aksam" } pg_cron 07:30 ve 18:30 (TR)
//   { action: "button" } · { action: "command", text } (/tara /durum /ekle /seed) · { action: "callback", cq } (pk:*)
//   { action: "test", ai?: true }  mesaj atmaz, hiçbir şey yazmaz: kaynakları (ve istenirse seçimi) dener

import { type Any, ack, ADMIN_CHAT_ID, cagir, db, esc, getState, kb, kilitAl, kisa, LimitDoldu, send, setState, sun, tarih, tg } from "./ortak.ts";
import { benzerlik, KATEGORI, type Kat, kategoriBul, kokler } from "./kural.ts";
import { type Aday, haberTara, konuHaberleri, kumele } from "./feeds.ts";
import { bekle, belgeOku, type RgMadde, rgTara } from "./resmi_gazete.ts";
import { bildirildi, type Duyuru, duyuruMetinleri, kurumTara, sitelerOku } from "./siteler.ts";
import { type Paket, paketUret, pdfOku, sec, type Secim } from "./ai_editor.ts";
import { igMi, igTara } from "./instagram.ts";
import * as depo from "./depo.ts";
import type { Konu } from "./depo.ts";
import { SEED } from "./seed.ts";

const EN_COK = 8, BELGE = 8, RG_GUN = 7; // RG_GUN: Resmî Gazete bugün + önceki 6 gün
const gunKod = (geri = 0) => new Date(Date.now() + 3 * 3600_000 - geri * 86400_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------- Tarama

async function rgAdaylari(maddeler: RgMadde[], son: number): Promise<Aday[]> {
  const out: Aday[] = [];
  for (const m of maddeler.slice(0, BELGE)) {
    const a: Aday = { tip: "rg", kat: m.kat, baslik: m.baslik, haberler: [{ baslik: m.baslik, url: m.url, kaynak: `Resmî Gazete ${m.gun.split("-").reverse().join(".")}${m.mukerrer ? ` (${m.mukerrer}. mükerrer)` : ""}`, t: Date.parse(m.gun) }] };
    if (Date.now() < son) {
      try {
        const b = await belgeOku(m.url, pdfOku);
        a.metin = b.metin;
        a.uyari = [...b.uyari, ...(b.kesildi && b.metin ? ["Metin uzun, yalnız baş kısmı okundu"] : []), ...(b.tablo ? ["Belgede tablo var; tutarları asıl metinden kontrol et"] : [])];
        a.tamMetin = b.kesildi || b.tablo;
      } catch (e) { console.error("belge", m.url, String(e).slice(0, 100)); a.uyari = ["Belge açılamadı; yalnız başlığa dayanıyor"]; a.tamMetin = true; }
      await bekle(800);
    } else { a.uyari = ["Belge okunmadı (süre doldu); yalnız başlığa dayanıyor"]; a.tamMetin = true; }
    out.push(a);
  }
  return out;
}

async function kurumAdaylari(l: Duyuru[]): Promise<Aday[]> {
  const sec = l.slice(0, BELGE), metin = await duyuruMetinleri(sec);
  return sec.map((d, i) => {
    const m = metin[i] ?? "", kisaMetin = m.replaceAll(d.baslik, "").trim().length < 200;
    return { tip: "kurum", kat: d.kat, baslik: d.baslik, haberler: [{ baslik: d.baslik, url: d.url, kaynak: `${d.kurum} ${d.gun.split("-").reverse().join(".")}`, t: Date.parse(d.gun) }], metin: m, uyari: kisaMetin ? [/\.(?:pdf|xlsx?|docx?)\b/i.test(m) ? "Ayrıntı duyurunun ekindeki dosyada; paylaşmadan önce dosyayı aç" : "Duyurunun metni okunamadı; yalnız başlığa dayanıyor"] : [], tamMetin: kisaMetin };
  });
}
const mevzuatBulunan = async () => ((await getState("mevzuat_bulunan"))?.list ?? []) as { url: string; title: string }[];

async function topla(tur: string, son: number) {
  const [rg, h, k, bulunan, sosyal] = await Promise.all([
    rgTara(Array.from({ length: RG_GUN }, (_, i) => gunKod(i)), depo.gorulen),
    tur === "aksam" ? Promise.resolve({ haberler: [], trendler: [] as Aday[], hatalar: [] as string[] }) : haberTara(),
    tur === "aksam" ? Promise.resolve({ duyurular: [] as Duyuru[], toplam: 0, hatalar: [] as string[] }) : kurumTara(gunKod(RG_GUN - 1), depo.gorulen),
    mevzuatBulunan(),
    tur === "aksam" ? Promise.resolve({ adaylar: [] as Aday[], hesap: 0, hatalar: [] as string[] }) : igTara(),
  ]);
  const g = await depo.gorulen(h.haberler.map((x) => x.url).concat(h.trendler.flatMap((t) => t.haberler.map((x) => x.url)), sosyal.adaylar.map((a) => a.haberler[0].url)));
  const [rgA, kurumA] = await Promise.all([rgAdaylari(rg.maddeler, son), kurumAdaylari(k.duyurular.filter((d) => !bildirildi(d, bulunan)))]);
  const adaylar = [
    ...rgA,
    ...kurumA,
    ...h.trendler.filter((t) => !t.haberler.every((x) => g.has(x.url))).slice(0, 8),
    ...sosyal.adaylar.filter((a) => !g.has(a.haberler[0].url)),
    ...kumele(h.haberler.filter((x) => !g.has(x.url))),
  ];
  return { adaylar, hatalar: [...rg.hatalar, ...h.hatalar, ...k.hatalar, ...sosyal.hatalar], sayfa: sosyal.hesap, duyuru: k.toplam, rgToplam: rg.toplam, rgSecilen: rg.maddeler.length, haber: h.haberler.length, trend: h.trendler.length };
}

async function tara(tur: string) {
  const elle = tur === "elle";
  if (!(await kilitAl("populer:tara", 150))) { if (elle) await send("⏳ Tarama zaten sürüyor, birazdan sonuçlar gelir."); return; }
  if (elle) await send("📡 Haberleri, Google Trends'i, Resmî Gazete'yi ve SGK, İŞKUR, Aile, Sağlık Bakanlığı duyurularını, takip ettiğin Instagram sayfalarını tarıyorum. 1-2 dakika sürer…");
  const bas = Date.now();
  const t = await topla(tur, bas + 55_000);
  const kaydet = (v: Record<string, unknown>) => setState("populer_son", { at: Date.now(), tur, aday: t.adaylar.length, haber: t.haber, trend: t.trend, rg: `${t.rgSecilen}/${t.rgToplam}`, duyuru: t.duyuru, sayfa: t.sayfa, hatalar: t.hatalar, ...v });
  const not = t.hatalar.length ? `\n⚠️ Okunamayan kaynak: ${esc(t.hatalar.join(", "))}` : "";
  if (!t.adaylar.length) {
    await kaydet({ onerilen: 0 });
    if (elle || (tur === "sabah" && t.hatalar.length)) await send(`📡 Yeni aday konu yok.${not}`);
    return;
  }
  const [konular, paylasilan] = await Promise.all([depo.sonKonular(), depo.paylasilanlar()]);
  const { secilen: hepsi, islenen } = await sec(t.adaylar, konular, paylasilan, EN_COK, Math.max(25_000, bas + 125_000 - Date.now()));
  // Mevzuat bekçisi aynı saatte çalışır; bu arada bildirdiği kurum duyurusu ikinci kez gönderilmez.
  const bulunan = await mevzuatBulunan();
  const secilen = hepsi.filter((s) => s.aday.tip !== "kurum" || !bildirildi(s.aday.haberler[0], bulunan));
  if (secilen.length) await send(`📡 <b>Popüler olabilecek ${secilen.length} yeni konu</b>\n${t.haber} haber, ${t.trend} trend, ${t.rgToplam} Resmî Gazete maddesi${t.duyuru ? ` ve ${t.duyuru} kurum duyurusundan` : "nden"} seçtim${t.sayfa ? `; ${t.sayfa} Instagram sayfasına da baktım` : ""}. Daha önce yaptıklarını eledim.${not}`);
  else if (elle || (tur === "sabah" && t.hatalar.length)) await send(`📡 Taradım; önermeye değer, daha önce yapmadığın güçlü bir konu çıkmadı.${not}`);
  for (const s of secilen) await kart(await depo.konuEkle(satir(s)));
  await depo.gorulduYaz(islenen.flatMap((a) => a.haberler.map((h) => ({ url: h.url, kaynak: h.kaynak.slice(0, 80) }))));
  await kaydet({ onerilen: secilen.length });
}
const satir = (s: Secim): Partial<Konu> => ({
  tarih: gunKod(), konu_basligi: s.baslik, kategori: s.kat, anahtar_kelimeler: s.anahtar, kaynak_url: s.aday.haberler[0].url, durum: "Önerildi", puan: s.puan, kanca: s.kanca, ozet: s.ozet,
  format: s.format, uyari: s.uyari, tam_metin: s.tamMetin, guncelleme: s.guncelleme,
  kanit: { basliklar: s.aday.haberler.slice(0, 10).map((h) => ({ b: h.baslik, k: h.kaynak, u: h.url })), ...(s.aday.tip === "rg" || s.aday.tip === "kurum" ? { rg: { url: s.aday.haberler[0].url, metin: s.aday.metin ?? "", baslik: s.aday.baslik, ...(s.aday.tip === "kurum" ? { ad: s.aday.haberler[0].kaynak } : {}) } } : {}) },
});

// ---------------------------------------------------------------- Kart

const dugme = (id: number) => [[{ text: "🎨 İçeriği Üret", callback_data: `pk:u:${id}` }], [{ text: "✅ Yaptık (Arşivle)", callback_data: `pk:y:${id}` }, { text: "⏭ Pas Geç", callback_data: `pk:p:${id}` }]];
async function kart(k: Konu) {
  const b = k.kanit.basliklar ?? [];
  const kaynak = k.kaynak_url ? `🔗 <a href="${esc(k.kaynak_url)}">${esc(b[0]?.k || "Kaynak")}</a>${b.length > 1 ? ` +${b.length - 1} haber` : ""}` : "🔗 Kaynak eklenmemiş";
  await send(`${k.guncelleme ? "🔄 <b>GÜNCELLEME</b>\n" : ""}${KATEGORI[k.kategori as Kat]?.ad ?? esc(k.kategori)}${k.puan ? ` · ⭐ <b>${k.puan}/10</b>` : ""} · ${esc(k.format)}\n\n<b>${esc(k.kanca || k.konu_basligi)}</b>\n\n${esc(k.ozet)}\n${k.guncelleme ? `\n🆕 ${esc(k.guncelleme)}\n` : ""}\n${kaynak}` +
    `${k.kanit.rg ? " · 🟢 Resmî kaynak" : ""}\n📄 Metnin tamamına bakılmalı mı? <b>${k.tam_metin ? "Evet" : "Hayır"}</b>${k.uyari.length ? `\n${k.uyari.map((u) => `⚠️ ${esc(u)}`).join("\n")}` : ""}\n\n<i>Popüler #${k.id}</i>`, kb(dugme(k.id)));
}

// ---------------------------------------------------------------- İçerik paketi

async function kaynakHazirla(k: Konu): Promise<{ metin: string; ad: string; resmi: boolean }> {
  const rg = k.kanit.rg;
  if (rg && !rg.metin && !rg.ad) {
    try { rg.metin = (await belgeOku(rg.url, pdfOku)).metin; await depo.konuGuncelle(k.id, { kanit: k.kanit }); } catch (e) { console.error("belge", String(e).slice(0, 100)); }
  }
  const [haber, bilgi] = await Promise.all([konuHaberleri(k.konu_basligi).catch(() => []), depo.bilgiBankasi().catch(() => [])]);
  const kk = kokler(`${k.konu_basligi} ${k.anahtar_kelimeler.join(" ")}`);
  const uygun = bilgi.map((b) => ({ b, p: benzerlik(kokler(b.baslik), kk) })).filter((x) => x.p >= 0.5).sort((a, b) => b.p - a.p).slice(0, 3).map((x) => x.b);
  const haberler = [...(k.kanit.basliklar ?? []).filter((x) => x.u !== rg?.url && !igMi(x.u)).map((x) => `${x.b} (${x.k})`), ...haber.map((h) => `${h.baslik} (${h.kaynak}, ${tarih(h.t ? new Date(h.t).toISOString() : null)})`)];
  const metin = [
    rg ? `${rg.ad ? `RESMÎ DUYURU, ${rg.ad}` : "RESMÎ GAZETE"}: ${rg.baslik}\n${rg.metin || "(metin okunamadı, yalnız başlık var)"}` : "",
    ...uygun.map((b) => `UYGULAMA BİLGİ BANKASI, ${b.baslik}: ${b.metin}`),
    haberler.length ? `HABER BAŞLIKLARI (resmî teyit değil):\n${[...new Set(haberler)].slice(0, 16).map((x) => `- ${x}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
  const gun = rg?.url.match(/(\d{4})(\d{2})(\d{2})(?:M\d+)?-[\w-]+\.\w+$/);
  const ad = gun ? `Resmî Gazete, ${gun[3]}.${gun[2]}.${gun[1]}` : rg?.ad ? rg.ad : uygun[0]?.kaynak ? kisa(uygun[0].kaynak, 80) : k.kanit.basliklar?.find((x) => !igMi(x.u))?.k || haber[0]?.kaynak || "[kontrol edilecek]";
  return { metin, ad, resmi: !!rg?.metin || uygun.length > 0 };
}

async function uret(id: number) {
  const k = await depo.konuAl(id);
  if (!k) return await send("Bu konu bulunamadı.");
  if (!(await kilitAl(`populer:uret:${id}`, 100))) return await send("⏳ Bu konunun paketi zaten hazırlanıyor.");
  await send(`🎨 <b>${esc(k.konu_basligi)}</b> için içerik paketini hazırlıyorum, 1 dakika sürebilir…`);
  const s = await kaynakHazirla(k);
  if (!s.metin) return await send(`📚 <b>${esc(k.konu_basligi)}</b> için dayanak bulamadım, uydurmamak için paket hazırlamadım.`);
  const p = await paketUret(k, s.metin, s.ad, 80_000);
  await depo.konuGuncelle(id, { icerik_taslagi: { ...p, at: new Date().toISOString() }, durum: k.durum === "Yapıldı" ? "Yapıldı" : "Onay bekliyor" });
  await paketGoster(k, p, s.resmi);
}
async function paketGoster(k: Konu, p: Paket, resmi: boolean) {
  await send(`🖼 <b>${esc(k.konu_basligi)}</b> — ${p.slaytlar.length} slayt\n\n${p.slaytlar.map((s, i) => `<b>${i + 1}. ${esc(s.baslik)}</b>\n${esc(s.metin)}`).join("\n\n")}\n\n💡 Görsel: ${esc(p.gorsel || "sade, yüksek kontrastlı")}`);
  await send(`📝 <b>Açıklama</b> (dokununca kopyalanır)\n\n<code>${esc(p.caption)}\n\n${esc(p.etiketler.join(" "))}</code>`);
  await send(`♿ <b>Alternatif metinler</b>\n\n${p.slaytlar.map((s, i) => `<b>${i + 1}.</b> <code>${esc(s.alt)}</code>`).join("\n\n")}`);
  await send(`🔎 <b>Paylaşmadan önce</b>\n${!resmi ? "🟡 Dayanak yalnız haber başlıkları. Resmî kaynaktan doğrulamadan paylaşma.\n" : ""}${k.uyari.map((u) => `⚠️ ${esc(u)}\n`).join("")}${p.kontrol.map((x) => `☐ ${esc(x)}\n`).join("")}☐ Yazılar arka plandan net ayrılıyor mu, telefonda okunuyor mu?\n☐ Alternatif metinleri Instagram'a ekledin mi?\n☐ Reels yapıyorsan altyazısı var mı?${k.kaynak_url ? `\n\n🔗 <a href="${esc(k.kaynak_url)}">Kaynağı aç</a>` : ""}\n\nHiçbir şey paylaşılmadı. Metinleri kopyalayıp Meta Business Suite'ten paylaşabilir ya da görselli karusel hazırlatabilirsin.\n<i>Popüler #${k.id}</i>`,
    kb([[{ text: "🖼 Görselli karusel hazırla", callback_data: `pk:k:${k.id}` }], [{ text: "🎬 Reels senaryosu", callback_data: `pk:r:${k.id}` }, { text: "📷 Tek görsel", callback_data: `pk:t1:${k.id}` }], [{ text: "🔄 Yeniden üret", callback_data: `pk:u:${k.id}` }], ...dugme(k.id).slice(1)]));
}
/** Mevcut üreticilere verir (karusel, tek görsel, Reels); onlar da resmî kaynağı kendisi okur ve onay ister. */
async function gorselli(id: number, tur: "karusel" | "gorsel" | "reels") {
  const k = await depo.konuAl(id);
  if (!k) return;
  const isaret = `Popüler #${id}`;
  const { data: v } = await db().from("admin_ideas").select("id").like("note", `${isaret}\n%`).limit(1);
  let f = v?.[0]?.id;
  if (!f) {
    const { data, error } = await db().from("admin_ideas").insert({ title: kisa(k.konu_basligi, 88), note: `${isaret}\n${k.kanca}\n${k.ozet}`, url: k.kanit.rg?.url ?? k.kaynak_url }).select("id").single();
    if (error) throw new Error(error.message);
    f = data.id;
  }
  if (tur === "reels") await cagir("reels-bot", { action: "make", idea: f });
  else await cagir("idea-bot", { action: "make", idea: f, fmt: tur });
}

// ---------------------------------------------------------------- Düğmeler ve komutlar

const isaretle = (cq: Any, rows: Any[]) => tg("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: cq.message.message_id, reply_markup: { inline_keyboard: rows } });
async function callback(cq: Any) {
  const [, op, x] = String(cq.data ?? "").split(":");
  const id = Number(x);
  if (op === "u") { await ack(cq, "Hazırlanıyor…"); return await uret(id); }
  if (op === "k") { await ack(cq, "Karusel hazırlanıyor…"); return await gorselli(id, "karusel"); }
  if (op === "t1") { await ack(cq, "Görsel hazırlanıyor…"); return await gorselli(id, "gorsel"); }
  if (op === "r") { await ack(cq, "Reels için tarz sorulacak…"); return await gorselli(id, "reels"); }
  if (op === "y" || op === "p") {
    await depo.konuGuncelle(id, { durum: op === "y" ? "Yapıldı" : "Pas" });
    await ack(cq, op === "y" ? "Arşivlendi, bir daha önermem" : "Geçildi, bir daha önermem");
    return await isaretle(cq, [[{ text: `${op === "y" ? "✅ Yapıldı" : "⏭ Pas geçildi"} · ↩️ Geri al`, callback_data: `pk:g:${id}` }]]);
  }
  if (op === "g") { await depo.konuGuncelle(id, { durum: "Önerildi" }); await ack(cq, "Geri alındı"); return await isaretle(cq, dugme(id)); }
  await ack(cq);
}

async function durumGoster() {
  const [s, son] = await Promise.all([depo.sayimlar(), getState("populer_son")]);
  const saat = (t: number) => new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(t));
  await send(`📡 <b>Popüler Konular hafızası</b>\n\n${Object.entries(s.durum).map(([k, n]) => `• ${k}: <b>${n}</b>`).join("\n")}\n• Görülen kaynak linki: ${s.gorulen}\n\n${son?.at ? `Son tarama: ${saat(son.at)} (${son.haber} haber, ${son.trend} trend, Resmî Gazete ${son.rg}${son.duyuru ? `, ${son.duyuru} kurum duyurusu` : ""}${son.sayfa ? `, ${son.sayfa} Instagram sayfası` : ""}) → ${son.onerilen} öneri${son.hatalar?.length ? `\n⚠️ Okunamayan: ${esc(son.hatalar.join(", "))}` : ""}` : "Henüz tarama yapılmadı."}\n\nOtomatik tarama: 07:30 ve 18:30`,
    kb([[{ text: "📡 Şimdi tara", callback_data: "pk:t:0" }]]));
}
async function konuEkle(konu: string) {
  if (konu.length < 4) return await send("Kullanım: <code>/ekle doğum borçlanması son gün</code>");
  const kk = kokler(konu);
  const v = (await depo.sonKonular()).find((k) => benzerlik(kokler(k.konu_basligi), kk) >= 0.75);
  if (v) await send(`⚠️ Benzeri hafızada var: <b>${esc(v.konu_basligi)}</b> (${v.durum}, #${v.id}). Yine de hazırlıyorum.`);
  const k = await depo.konuEkle({ tarih: gunKod(), konu_basligi: kisa(konu, 120), kategori: kategoriBul(konu) ?? "Engelli_Erisim", anahtar_kelimeler: [], durum: "Önerildi", kanca: kisa(konu, 110), ozet: "", format: "Carousel", uyari: [], kanit: {} });
  await uret(k.id);
}
async function seed() {
  const eski = await depo.sonKonular(365);
  const yeni = SEED.filter((s) => !eski.some((k) => k.kanit?.not === s.kanit!.not || benzerlik(kokler(k.konu_basligi), kokler(s.konu_basligi)) >= 0.75));
  if (!yeni.length) return await send("Başlangıç konuları zaten yüklü.");
  for (const s of yeni) { const k = await depo.konuEkle({ ...s, tarih: gunKod() }); if (k.durum === "Önerildi") await kart(k); }
}
async function komut(text: string) {
  const m = text.match(/^\/(tara|durum|ekle|seed)(?:@\w+)?\s*([\s\S]*)$/i);
  const c = m?.[1].toLowerCase();
  if (c === "tara") return await tara("elle");
  if (c === "durum") return await durumGoster();
  if (c === "ekle") return await konuEkle(m![2].trim());
  if (c === "seed") return await seed();
}

const guvenli = async (f: () => Promise<unknown>, ne: string) => {
  try { await f(); } catch (e) {
    if (e instanceof LimitDoldu) throw e;
    console.error(ne, e);
    await send(`⚠️ ${ne} tamamlanamadı (yapay zekâ yoğun ya da kaynak cevap vermedi). Biraz sonra tekrar dener misin?`);
  }
};
sun((b) => {
  if (b.action === "tara") return guvenli(() => tara(b.tur === "aksam" ? "aksam" : "sabah"), "Popüler konu taraması");
  if (b.action === "button") return guvenli(() => tara("elle"), "Tarama");
  if (b.action === "command") return guvenli(() => komut(String(b.text ?? "")), "İşlem");
  if (b.action === "callback") return b.cq?.data === "pk:t:0" ? guvenli(async () => { await ack(b.cq, "Tarama başlıyor"); await tara("elle"); }, "Tarama") : guvenli(() => callback(b.cq), "İşlem");
  return null;
}, {
  siteler: (b) => sitelerOku(b),
  test: async (b) => {
    const t = await topla("test", Date.now() + (b.ai ? 40_000 : 0));
    const s = b.ai ? await sec(t.adaylar, await depo.sonKonular(), await depo.paylasilanlar(), EN_COK, 70_000) : null;
    return { ...t, adaylar: t.adaylar.map((a) => ({ tip: a.tip, kat: a.kat, n: a.haberler.length, baslik: kisa(a.baslik, 120), metin: a.metin ? kisa(a.metin, 300) : undefined, uyari: a.uyari })), secilen: s?.secilen.map((x) => ({ ...x, aday: x.aday.baslik })) };
  },
});
