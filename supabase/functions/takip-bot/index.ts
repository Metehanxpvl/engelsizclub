// Engelsiz Admin — 🧬 Araştırma Takibi · 🗓️ Başvuru Takibi
//
// Araştırma: takibe alınan çalışmaların ClinicalTrials.gov ve PubMed kayıtlarına her gün bakar
//   (durum, sonuç, durdurulma, geri çekilme, düzeltme/endişe, yeni makale, yeni atıf). Değişiklik
//   varsa önceki ve yeni durumu karşılaştırmalı bir kez bildirir; aynı değişiklik tekrar gönderilmez.
// Başvuru: son başvuru tarihleri (mevzuat-bot, Fırsatlar ve Destekler kuyruğundaki deadline_at, elle
//   eklenenler) için 30/7/3/1 gün kala tek mesajda hatırlatır. Süresi geçenler pasife alınır.
// Yapay zekâ kullanmaz. Hiçbir şey yayınlamaz.
//
// Çağrılar (x-story-key): button {text} · callback {cq} · input {kind:"basvuru", text}
//   takibe_al {id} (radar-bot) · basvuru_ekle {baslik, son_tarih, link, kaynak, ref} (mevzuat-bot)
//   gunluk (pg_cron 04:10 UTC) · test (mesaj atmaz)

import { type Any, ack, db, esc, goster, kb, kisa, send, setState, sun, tarih } from "./ortak.ts";
import { basliklar, durumTr, type Durum, esikBul, karsilastir, klinikDurum, makaleDurum } from "./kaynak.ts";

const trGun = (ms = Date.now()) => new Date(ms + 3 * 3600_000).toISOString().slice(0, 10);
const gunFarki = (d: string) => Math.round((Date.parse(d + "T00:00:00Z") - Date.parse(trGun() + "T00:00:00Z")) / 86_400_000);
const trTarih = (d: string) => d.split("-").reverse().join(".");

async function durumOku(t: Any): Promise<Durum> {
  const out: Durum = {};
  if (t.nct_id) Object.assign(out, await klinikDurum(t.nct_id));
  if (t.pmid) Object.assign(out, await makaleDurum(t.pmid));
  return out;
}

// ---------------------------------------------------------------- 🧬 Araştırma takibi

async function takibeAl(id: string) {
  const { data: r } = await db().from("scientific_researches").select("id,title,original_title,pmid,nct_id,doi").eq("id", id).maybeSingle();
  if (!r) return await send("Araştırma bulunamadı.");
  if (!r.pmid && !r.nct_id) return await send("Bu kaydın PubMed ya da ClinicalTrials.gov numarası yok; otomatik takip edilemiyor.");
  const { data: var_ } = await db().from("bilim_takip").select("id,aktif").eq("research_id", id).maybeSingle();
  if (var_?.aktif) return await send(`📌 Bu araştırma zaten takipte (#${var_.id}).`);
  let durum: Durum = {};
  let not = "";
  try { durum = await durumOku(r); } catch (e) { not = `\n⚠️ İlk durum okunamadı (${esc(String(e).slice(0, 60))}); ilk günlük kontrolde kaydedilecek.`; }
  const satir = { research_id: id, baslik: kisa(r.title || r.original_title, 200), pmid: r.pmid, nct_id: r.nct_id, doi: r.doi, durum, son_kontrol: new Date().toISOString(), aktif: true };
  const { error } = var_ ? await db().from("bilim_takip").update(satir).eq("id", var_.id) : await db().from("bilim_takip").insert(satir);
  if (error) return await send(`Takibe alınamadı: ${esc(error.message)}`);
  await send(`📌 <b>Takibe alındı</b>\n${esc(kisa(r.title || r.original_title, 160))}\n${r.nct_id ? `Durum: ${esc(durumTr(durum.kayit_durumu))}${durum.sonuc_var ? " · sonuç girilmiş" : ""}\n` : ""}${r.pmid ? `Atıf: ${durum.atif_sayisi ?? "?"}${durum.geri_cekildi ? " · ⛔ geri çekilmiş" : ""}\n` : ""}\nHer sabah 07:10'da kontrol ederim; değişiklik olursa önceki ve yeni durumu yazarım.${not}`);
}

async function arastirmaListe(cq: Any = null) {
  const { data } = await db().from("bilim_takip").select("*").eq("aktif", true).order("created_at", { ascending: false }).limit(20);
  const l = data ?? [];
  await goster(cq, `🧬 <b>Araştırma Takibi</b> (${l.length})\n\n` + (l.length ? l.map((t: Any, i: number) =>
    `<b>${i + 1}.</b> ${esc(kisa(t.baslik, 110))}\n   ${t.nct_id ? `🧪 ${esc(t.nct_id)}: ${esc(durumTr(t.durum?.kayit_durumu))}${t.durum?.sonuc_var ? " · sonuç var" : ""}` : `📄 PMID ${esc(t.pmid)} · atıf ${t.durum?.atif_sayisi ?? "?"}${t.durum?.geri_cekildi ? " · ⛔ geri çekilmiş" : ""}`} · son kontrol ${t.son_kontrol ? tarih(t.son_kontrol) : "—"}`).join("\n\n")
    : "Takipte araştırma yok. 📚 Bilimsel Araştırmalar'da bir çalışmayı açıp <b>📌 Takibe Al</b>'a bas.") +
    `\n\nKontrol: her sabah 07:10 · ClinicalTrials.gov ve PubMed (ücretsiz resmî kaynaklar).`,
    kb([...l.map((t: Any, i: number) => [{ text: `🗑 ${i + 1}. takipten çıkar`, callback_data: `tk:as:${t.id}` }]), [{ text: "🔄 Şimdi kontrol et", callback_data: "tk:ak" }]]));
}

/** Günlük araştırma kontrolü: en fazla 30 kayıt, en eski kontrol edilen önce. */
async function arastirmaKontrol(elle = false) {
  const { data } = await db().from("bilim_takip").select("*").eq("aktif", true).order("son_kontrol", { ascending: true, nullsFirst: true }).limit(30);
  let degisen = 0, hata = 0;
  for (const t of data ?? []) {
    let yeni: Durum;
    try { yeni = await durumOku(t); } catch (e) { hata++; console.error("takip", t.id, String(e).slice(0, 100)); continue; }
    const once: Durum = t.durum ?? {};
    const ilk = !Object.keys(once).length;
    const fark = ilk ? [] : karsilastir(once, yeni);
    // Okunamayan alanlar (ör. PubMed geçici hata) önceki değerini korur.
    const birlesik: Any = { ...once };
    for (const [k, v] of Object.entries(yeni)) {
      if (v === undefined) continue;
      if (Array.isArray(v) && !v.length && Array.isArray((once as Any)[k]) && (once as Any)[k].length) continue; // boş liste büyük ihtimalle okuma hatası
      birlesik[k] = v;
    }
    await db().from("bilim_takip").update({ durum: birlesik, son_kontrol: new Date().toISOString() }).eq("id", t.id);
    if (!fark.length) continue;
    degisen++;
    const pmidler = fark.filter((f) => /makale|çalışma/.test(f.alan)).flatMap((f) => f.simdi.split(",")).filter((x) => /^\d+$/.test(x));
    const bas = await basliklar(pmidler);
    const satir = (f: { alan: string; once: string; simdi: string }) => {
      if (/^\d+(,\d+)*$/.test(f.simdi)) {
        return `• <b>${esc(f.alan)}</b> (önce: ${esc(f.once)})\n${f.simdi.split(",").slice(0, 5).map((p) => `   ↳ <a href="https://pubmed.ncbi.nlm.nih.gov/${p}/">${esc(kisa(bas[p] || `PMID ${p}`, 110))}</a>`).join("\n")}`;
      }
      return `• <b>${esc(f.alan)}</b>: ${esc(f.once)} → <b>${esc(f.simdi)}</b>`;
    };
    const link = t.nct_id ? `https://clinicaltrials.gov/study/${t.nct_id}` : `https://pubmed.ncbi.nlm.nih.gov/${t.pmid}/`;
    await send(`🧬 <b>Takipteki araştırmada değişiklik</b>\n${esc(kisa(t.baslik, 160))}\n\n${fark.map(satir).join("\n")}\n\n🔗 <a href="${esc(link)}">Resmî kayıt</a>\n⚠️ Sonuçlanmamış araştırma tedavi olarak sunulmamalı; yeni makalelerin türü ve kanıt düzeyi ayrıca incelenmeli.`,
      kb([[{ text: "📚 Araştırmayı aç", callback_data: `rd:B:d:${t.research_id}` }]]));
  }
  if (elle) await send(`🧬 Kontrol bitti: ${(data ?? []).length} araştırma, ${degisen} değişiklik${hata ? `, ${hata} kayıt okunamadı` : ""}.`);
  return { kontrol: (data ?? []).length, degisen, hata };
}

// ---------------------------------------------------------------- 🗓️ Başvuru takibi

/** Fırsatlar ve Destekler kuyruğundaki son başvuru tarihlerini takibe yazar (tekrar yazmaz). */
async function destekSenkron() {
  const { data } = await db().from("useful_content").select("id,title,deadline_at,source_url,source_name,status")
    .not("deadline_at", "is", null).gte("deadline_at", new Date().toISOString()).in("status", ["published", "approved", "pending_review"]).limit(200);
  const satirlar = (data ?? []).map((r: Any) => ({ baslik: kisa(r.title, 200), son_tarih: trGun(Date.parse(r.deadline_at)), link: r.source_url, kaynak: r.source_name ?? "Fırsatlar ve Destekler", kaynak_tipi: "destek", ref: `uc:${r.id}` }));
  if (satirlar.length) await db().from("basvuru_takip").upsert(satirlar, { onConflict: "ref", ignoreDuplicates: true });
  return satirlar.length;
}

async function hatirlat(elle = false) {
  await destekSenkron().catch((e) => console.error("destek", e));
  const bugun = trGun();
  // Süresi geçenler aktif listeden çıkar (silinmez).
  await db().from("basvuru_takip").update({ aktif: false }).eq("aktif", true).lt("son_tarih", bugun);
  const { data } = await db().from("basvuru_takip").select("*").eq("aktif", true).order("son_tarih").limit(300);
  const gonderilecek: { t: Any; gun: number }[] = [];
  for (const t of data ?? []) {
    const kalan = gunFarki(t.son_tarih);
    // Her eşik için bir kez: 30/7/3/1 gün kala (eşiği kaçırdıysa bir sonraki kontrolde gönderilir).
    const esik = esikBul(kalan, t.gunler as number[], t.gonderilen as number[]);
    if (esik !== undefined) gonderilecek.push({ t, gun: esik });
  }
  if (gonderilecek.length) {
    const metin = `⏳ <b>Yaklaşan son başvuru tarihleri</b>\n\n` + gonderilecek.map(({ t }) => {
      const kalan = gunFarki(t.son_tarih);
      return `• <b>${kalan === 0 ? "BUGÜN" : `${kalan} gün kaldı`}</b> (${trTarih(t.son_tarih)}): ${t.link ? `<a href="${esc(t.link)}">${esc(kisa(t.baslik, 110))}</a>` : esc(kisa(t.baslik, 110))} <i>(${esc(kisa(t.kaynak ?? "", 40))})</i>`;
    }).join("\n") + `\n\nTarihleri paylaşmadan önce resmî kaynaktan doğrula.`;
    const r = await send(metin.slice(0, 4000), kb([[{ text: "🗓️ Başvuru Takibi", callback_data: "tk:bl:0" }]]));
    if (r?.ok) {
      for (const { t } of gonderilecek) {
        const kalan = gunFarki(t.son_tarih);
        // Geçilen bütün eşikler işaretlenir: aynı hatırlatma tekrar gitmez.
        const yeni = [...new Set([...(t.gonderilen ?? []), ...(t.gunler as number[]).filter((g) => kalan <= g)])];
        await db().from("basvuru_takip").update({ gonderilen: yeni }).eq("id", t.id);
      }
    }
  } else if (elle) await send("🗓️ Bugün hatırlatılacak başvuru yok.");
  return { aktif: (data ?? []).length, hatirlatilan: gonderilecek.length };
}

async function basvuruListe(cq: Any = null, sayfa = 0) {
  await destekSenkron().catch(() => {});
  const { data, count } = await db().from("basvuru_takip").select("*", { count: "exact" }).eq("aktif", true).gte("son_tarih", trGun()).order("son_tarih").range(sayfa * 8, sayfa * 8 + 7);
  const l = data ?? [];
  const rows: Any[] = l.map((t: Any, i: number) => [
    { text: `${t.gunler?.length ? "🔕" : "🔔"} ${sayfa * 8 + i + 1}`, callback_data: `tk:bh:${t.id}` },
    { text: `🗑 ${sayfa * 8 + i + 1}`, callback_data: `tk:bs:${t.id}` },
  ]);
  const nav = [];
  if (sayfa > 0) nav.push({ text: "◀️", callback_data: `tk:bl:${sayfa - 1}` });
  if ((sayfa + 1) * 8 < (count ?? 0)) nav.push({ text: "▶️", callback_data: `tk:bl:${sayfa + 1}` });
  if (nav.length) rows.push(nav);
  rows.push([{ text: "➕ Başvuru ekle", callback_data: "tk:be" }, { text: "🔄 Şimdi kontrol et", callback_data: "tk:bk" }]);
  await goster(cq, `🗓️ <b>Başvuru Takibi</b> (${count ?? 0} aktif)\n\n` + (l.length ? l.map((t: Any, i: number) => {
    const k = gunFarki(t.son_tarih);
    return `<b>${sayfa * 8 + i + 1}.</b> ${t.link ? `<a href="${esc(t.link)}">${esc(kisa(t.baslik, 100))}</a>` : esc(kisa(t.baslik, 100))}\n   📅 ${trTarih(t.son_tarih)} · ${k === 0 ? "bugün" : `${k} gün`} · ${esc(kisa(t.kaynak ?? t.kaynak_tipi, 30))}${t.gunler?.length ? "" : " · 🔕 hatırlatma kapalı"}`;
  }).join("\n\n") : "Takipte başvuru yok.") +
    `\n\nHatırlatma: 30, 7, 3 ve 1 gün kala (her sabah 07:10). 🔔/🔕 hatırlatmayı açar/kapatır. Süresi geçenler listede görünmez.\nKaynaklar: mevzuat bekçisi, Fırsatlar ve Destekler kuyruğu ve elle eklenenler.`, kb(rows));
}

/** "Başlık | 2027-01-15 | link" ya da "Başlık | 15.01.2027" */
async function basvuruGirdi(text: string) {
  const [b, t, l] = text.split("|").map((x) => x.trim());
  const m = (t ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/) ?? (t ?? "").match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  const tarihStr = m ? (m[1].length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : `${m[3]}-${m[2]}-${m[1]}`) : "";
  if (!b || !tarihStr || isNaN(Date.parse(tarihStr))) return await send("Biçim: <code>Başlık | 15.01.2027 | link (isteğe bağlı)</code>");
  if (gunFarki(tarihStr) < 0) return await send("Bu tarih geçmiş; süresi geçmiş başvuru eklenmez.");
  const link = /^https?:\/\//.test(l ?? "") ? l : null;
  const { error } = await db().from("basvuru_takip").insert({ baslik: kisa(b, 200), son_tarih: tarihStr, link, kaynak: "elle eklendi", kaynak_tipi: "elle" });
  await send(error ? `Eklenemedi: ${esc(error.message)}` : `✅ Eklendi: <b>${esc(kisa(b, 100))}</b> · son gün ${trTarih(tarihStr)} (${gunFarki(tarihStr)} gün)`);
}

/** mevzuat-bot'un bulduğu son başvuru tarihi. */
async function basvuruEkle(b: Any) {
  const t = String(b.son_tarih ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || gunFarki(t) < 0 || !b.baslik) return { eklendi: false };
  const { error } = await db().from("basvuru_takip").upsert({ baslik: kisa(b.baslik, 200), son_tarih: t, link: b.link ?? null, kaynak: kisa(b.kaynak ?? "Mevzuat", 60), kaynak_tipi: "mevzuat", ref: b.ref ?? null }, { onConflict: "ref", ignoreDuplicates: true });
  return { eklendi: !error };
}

// ---------------------------------------------------------------- Yönlendirme

async function callback(cq: Any) {
  const [, op, a] = String(cq.data ?? "").split(":");
  if (op === "as") { await db().from("bilim_takip").update({ aktif: false }).eq("id", Number(a)); await ack(cq, "Takipten çıkarıldı"); return await arastirmaListe(cq); }
  if (op === "ak") { await ack(cq, "Kontrol ediliyor…"); return await arastirmaKontrol(true); }
  if (op === "bl") { await ack(cq); return await basvuruListe(cq, Number(a) || 0); }
  if (op === "bs") { await db().from("basvuru_takip").update({ aktif: false }).eq("id", Number(a)); await ack(cq, "Listeden çıkarıldı"); return await basvuruListe(cq); }
  if (op === "bh") {
    const { data: t } = await db().from("basvuru_takip").select("gunler").eq("id", Number(a)).maybeSingle();
    const acik = (t?.gunler ?? []).length > 0;
    await db().from("basvuru_takip").update({ gunler: acik ? [] : [30, 7, 3, 1] }).eq("id", Number(a));
    await ack(cq, acik ? "Hatırlatma kapatıldı" : "Hatırlatma açıldı (30/7/3/1 gün)");
    return await basvuruListe(cq);
  }
  if (op === "be") { await ack(cq); await setState("menu_wait", { kind: "basvuru", at: Date.now() }); return await send("➕ Şöyle yaz:\n<code>Başlık | 15.01.2027 | link</code>\n(link isteğe bağlı, 10 dakika içinde)"); }
  if (op === "bk") { await ack(cq, "Kontrol ediliyor…"); return await hatirlat(true); }
  await ack(cq);
}

sun((b) => {
  if (b.action === "button") {
    if (b.text === "🧬 Araştırma Takibi") return arastirmaListe();
    if (b.text === "🗓️ Başvuru Takibi") return basvuruListe();
    return null;
  }
  if (b.action === "callback") return callback(b.cq);
  if (b.action === "input" && b.kind === "basvuru") return basvuruGirdi(String(b.text ?? "").slice(0, 400));
  if (b.action === "takibe_al") return takibeAl(String(b.id ?? ""));
  if (b.action === "gunluk") return (async () => { console.log("takip", JSON.stringify({ arastirma: await arastirmaKontrol(), basvuru: await hatirlat() })); })();
  return null;
}, {
  basvuru_ekle: basvuruEkle,
  test: async () => {
    const [{ count: a }, { count: s }] = await Promise.all([
      db().from("bilim_takip").select("id", { count: "exact", head: true }).eq("aktif", true),
      db().from("basvuru_takip").select("id", { count: "exact", head: true }).eq("aktif", true),
    ]);
    return { takipte_arastirma: a, aktif_basvuru: s };
  },
});
