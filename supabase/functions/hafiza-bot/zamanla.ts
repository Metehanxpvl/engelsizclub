// İçerik Takvimi — karuseli gün ve saate zamanlama.
// Yalnız adminin zamanladığı taslak paylaşılır. Paylaşımı idea-bot yapar; tek sayfalık
// uygulama içeriğini de paylaşım başarılı olunca idea-bot app-bot'a yayınlatır.
import { type Any, ack, cagir, db, esc, getState, goster, kb, kisa, send, setState } from "./ortak.ts";

const GUN = 86400_000;
const SAATLER = ["1200", "1800", "2030", "2130"];
const VARSAYILAN = "2030";
/** Bundan uzun gecikmişse (ör. sistem kapalıydı) kendiliğinden paylaşılmaz, sorulur. */
const EN_GEC = 3 * 3600_000;
const TAKILDI = 15 * 60_000;
const ACIK = ["bekliyor", "hata", "taslak", "onaylandi"];

export const gunKod = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(d).replaceAll("-", "");
const gunIso = (g: string) => `${g.slice(0, 4)}-${g.slice(4, 6)}-${g.slice(6, 8)}`;
export const an = (g: string, s: string) => new Date(`${gunIso(g)}T${s.slice(0, 2)}:${s.slice(2, 4)}:00+03:00`);
export const saatYaz = (d: string | Date) => new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit" }).format(new Date(d));
const zamanYaz = (d: string | Date) => `${new Intl.DateTimeFormat("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", weekday: "long" }).format(new Date(d))} ${saatYaz(d)}`;
const gunAdi = (g: string) => new Intl.DateTimeFormat("tr-TR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${gunIso(g)}T00:00:00Z`));
const baslik = (q: Any) => kisa(q?.payload?.draft?.title ?? `Taslak #${q?.id}`, 120);
const kritik = (q: Any) => q?.payload?.dogruluk_onay ? 0 : Number(q?.payload?.dogruluk?.kritik ?? 0);
const geri = [{ text: "📅 Takvime dön", callback_data: "hz:tk:7" }];

/** "20:45", "20.45", "2045", "9:30" → "2045" / "0930"; geçersizse null. */
export function saatCoz(t: string): string | null {
  const m = t.trim().match(/^(\d{1,2})\s*[:.\s]?\s*(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return m[1].padStart(2, "0") + m[2];
}

async function taslak(id: number): Promise<Any> {
  const { data } = await db().from("story_queue").select("id,status,payload").eq("id", id).eq("kind", "icerik").maybeSingle();
  return data?.payload?.draft && data.payload.urls?.length && ACIK.includes(data.status) ? data : null;
}
async function doluGunler(): Promise<Map<string, string>> {
  const { data } = await db().from("content_calendar").select("publish_at").in("status", ["zamanlandi", "paylasiliyor"]);
  return new Map((data ?? []).filter((c: Any) => c.publish_at).map((c: Any) => [gunKod(new Date(c.publish_at)), saatYaz(c.publish_at)]));
}

async function gunSor(cq: Any, id: number) {
  const q = await taslak(id);
  if (!q) return await send(`İçerik #${id} zamanlanamaz: paylaşılmış, iptal edilmiş ya da değiştirilmiş.`);
  const dolu = await doluGunler();
  const d = Array.from({ length: 8 }, (_, i) => gunKod(new Date(Date.now() + i * GUN)));
  const b = d.map((g, i) => ({ text: `${i === 0 ? "Bugün" : i === 1 ? "Yarın" : gunAdi(g)}${dolu.has(g) ? ` · dolu ${dolu.get(g)}` : ""}`, callback_data: `hz:zg:${id}:${g}` }));
  await send(`🗓 <b>${esc(baslik(q))}</b> (#${id})\n\nHangi gün paylaşılsın?`, kb([b.slice(0, 2), b.slice(2, 4), b.slice(4, 6), b.slice(6, 8)]));
}
async function saatSor(cq: Any, id: number, g: string) {
  const s = SAATLER.filter((x) => an(g, x).getTime() > Date.now()).map((x) => ({ text: `${x.slice(0, 2)}:${x.slice(2)}`, callback_data: `hz:zs:${id}:${g}:${x}` }));
  await goster(cq, `🗓 <b>${gunAdi(g)}</b> · içerik #${id}\n\nSaat kaçta paylaşılsın?`, kb([...(s.length ? [s] : []), [{ text: "✍️ Saati kendim yazayım", callback_data: `hz:zy:${id}:${g}` }], [{ text: "⬅️ Gün seç", callback_data: `hz:z:${id}` }]]));
}

/** Zamanlar. Dönen metin sorun açıklamasıdır; null ise başarılı. */
async function kaydet(q: Any, t: Date): Promise<string | null> {
  if (t.getTime() <= Date.now()) return "Bu saat geçmiş, ileri bir saat seç.";
  if (t.getTime() > Date.now() + 60 * GUN) return "En fazla 60 gün sonrasına zamanlanabilir.";
  const { data: s } = await db().from("story_queue").update({ status: "onaylandi" }).eq("id", q.id).in("status", ACIK).select("id").maybeSingle();
  if (!s) return "Bu taslak artık paylaşılamaz.";
  const day = gunIso(gunKod(t));
  const satir = { day, slot: "karusel", kind: "onayli", status: "zamanlandi", publish_at: t.toISOString(), claimed_at: null, title: baslik(q), queue_id: q.id, note: "Zamanlandı" };
  const { data: v } = await db().from("content_calendar").select("id").eq("queue_id", q.id).in("status", ["plan", "hazir", "zamanlandi", "hata"]).order("id");
  const { error } = v?.length
    ? await db().from("content_calendar").update(satir).eq("id", v[0].id).in("status", ["plan", "hazir", "zamanlandi", "hata"])
    : await db().from("content_calendar").insert(satir);
  if (error) return `Kaydedilemedi: ${error.message}`;
  // O güne yalnız öneri olarak yazılmış karusel planı kalkar (taslağın kendisi durur).
  await db().from("content_calendar").update({ status: "iptal" }).eq("day", day).eq("slot", "karusel").in("status", ["plan", "hazir"]);
  return null;
}
const appNotu = (q: Any) => q.payload.app?.duyuru_id ? "📱 Tek sayfalık içerik uygulamada zaten yayında."
  : q.payload.app ? `📱 Aynı anda tek sayfalık ${q.payload.app.url ? "görseli" : "metni (görseli yok)"} de uygulamada yayınlanacak.`
  : "📱 Bu taslağın uygulama görseli yok; uygulamada da çıksın istersen aşağıdan hazırlat.";

async function zamanla(cq: Any, id: number, g: string, s: string, onay = false) {
  const q = await taslak(id);
  if (!q) return await send(`İçerik #${id} zamanlanamaz: paylaşılmış, iptal edilmiş ya da değiştirilmiş.`);
  if (kritik(q) && !onay) {
    return await send(`⛔ <b>İçerik #${id}</b>: Doğruluk Kontrolü <b>${kritik(q)} kritik iddia</b> buldu (kaynakla çelişen ya da doğrulanamayan bilgi). Düzeltmeden zamanlamanı önermem. Düzeltmek için taslak mesajını yanıtla.`,
      kb([[{ text: "🗂 Taslağı aç", callback_data: `oy:ac:${id}` }], [{ text: "⚠️ Kontrol ettim, yine de zamanla", callback_data: `hz:zk:${id}:${g}:${s}` }]]));
  }
  if (kritik(q)) await db().from("story_queue").update({ payload: { ...q.payload, dogruluk_onay: true } }).eq("id", id);
  const t = an(g, s), h = await kaydet(q, t);
  if (h) return await send(`⚠️ İçerik #${id}: ${esc(h)}`, kb([[{ text: "🗓 Başka zaman seç", callback_data: `hz:z:${id}` }]]));
  await goster(cq, `⏰ <b>Zamanlandı</b>\n${esc(baslik(q))} (#${id})\n📅 <b>${zamanYaz(t)}</b>\n\n📸 Instagram'da kendiliğinden paylaşılacak.\n${appNotu(q)}` +
    (q.payload.dogruluk ? "" : "\n⚠️ Bu taslağın Doğruluk Kontrolü sonucu yok, bilgileri kendin kontrol et."),
    kb([...(q.payload.app ? [] : [[{ text: "📱 Uygulama görselini hazırla", callback_data: `oy:ur:${id}` }]]), [{ text: "🕐 Saati değiştir", callback_data: `hz:z:${id}` }], geri]));
}

async function haftaOnizle(cq: Any) {
  const { data: qs } = await db().from("story_queue").select("id,status,payload").eq("kind", "icerik").eq("status", "onaylandi").order("id");
  const { data: z } = await db().from("content_calendar").select("queue_id").in("status", ["zamanlandi", "paylasiliyor"]);
  const var_ = new Set((z ?? []).map((c: Any) => c.queue_id));
  const aday = (qs ?? []).filter((q: Any) => !var_.has(q.id) && q.payload?.draft && q.payload.urls?.length);
  const temiz = aday.filter((q: Any) => !kritik(q)), sorunlu = aday.filter((q: Any) => kritik(q));
  const dolu = await doluGunler();
  const bos = Array.from({ length: 7 }, (_, i) => gunKod(new Date(Date.now() + i * GUN))).filter((g) => !dolu.has(g) && an(g, VARSAYILAN).getTime() > Date.now() + 10 * 60_000);
  const plan = bos.slice(0, temiz.length).map((g, i) => ({ id: temiz[i].id, g, s: VARSAYILAN, ad: baslik(temiz[i]) }));
  const at = Date.now();
  await setState("zaman_onizleme", { at, plan });
  const uyari = sorunlu.length ? `\n\n⛔ Doğruluk Kontrolü'nde kritik iddia olduğu için katılmadı: ${sorunlu.map((q: Any) => `#${q.id}`).join(", ")}` : "";
  if (!plan.length) return await send(`🗓 <b>Haftayı zamanla</b>\n\n${bos.length ? "Zamanlanacak onaylı karusel yok. Önce <b>📋 Yayın Onay Merkezi</b>'nden beğendiklerini 👍 onayla." : "Önümüzdeki 7 günün hepsi dolu."}${uyari}`, kb([geri]));
  await send(`🗓 <b>Haftayı zamanla</b>\n\n${plan.map((p) => `<b>${gunAdi(p.g)} 20:30</b>\n🖼 ${esc(p.ad)} (#${p.id})`).join("\n")}` +
    (plan.length < bos.length ? `\n\n${bos.length - plan.length} gün boş kalıyor; doldurmak için daha çok karusel onayla.` : "") + uyari + "\n\nOnaylarsan saati gelince Instagram'da, tek sayfalık içeriği de uygulamada yayınlanır.",
    kb([[{ text: "✅ Onayla ve zamanla", callback_data: `hz:ho:${at}` }], geri]));
}
async function haftaOnayla(cq: Any, at: number) {
  const o = await getState("zaman_onizleme");
  if (!o?.plan?.length || o.at !== at) return await send("Bu liste eski, <b>Haftayı zamanla</b>'ya yeniden bas.");
  await setState("zaman_onizleme", {});
  const l: string[] = [];
  for (const p of o.plan) {
    const q = await taslak(p.id);
    const h = !q ? "taslak değişmiş" : q.status !== "onaylandi" ? "onayı kalkmış" : kritik(q) ? "kritik iddia var" : await kaydet(q, an(p.g, p.s));
    l.push(h ? `⚠️ #${p.id}: ${esc(h)}` : `⏰ ${gunAdi(p.g)} 20:30 · ${esc(p.ad)}${q.payload.app ? "" : " (uygulama görseli yok)"}`);
  }
  await goster(cq, `🗓 <b>Hafta zamanlandı</b>\n\n${l.join("\n")}`, kb([geri]));
}

async function detay(cq: Any, cid: number) {
  const { data: c } = await db().from("content_calendar").select("*").eq("id", cid).maybeSingle();
  if (c?.status !== "zamanlandi") return await send("Bu paylaşım artık zamanlanmış değil.");
  await goster(cq, `⏰ <b>${esc(c.title)}</b> (#${c.queue_id})\n📅 ${zamanYaz(c.publish_at)}`, kb([
    [{ text: "🗂 Taslağı gör", callback_data: `oy:ac:${c.queue_id}` }, { text: "🕐 Zamanı değiştir", callback_data: `hz:z:${c.queue_id}` }],
    [{ text: "📤 Şimdi paylaş", callback_data: `hz:zh:${cid}` }, { text: "🚫 İptal et", callback_data: `hz:zi:${cid}` }], geri]));
}

/** Satırı kilitler; başkası aldıysa false (aynı gönderi iki kez çıkmasın). */
async function kilitle(cid: number, eski: string | null = null) {
  let u = db().from("content_calendar").update({ status: "paylasiliyor", claimed_at: new Date().toISOString() }).eq("id", cid).eq("status", "zamanlandi");
  if (eski) u = u.eq("publish_at", eski);
  return !!(await u.select("id").maybeSingle()).data;
}
async function hataYap(c: Any, neden: string) {
  await db().from("content_calendar").update({ status: "hata", note: kisa(neden, 200) }).eq("id", c.id);
  await send(`⚠️ <b>${esc(c.title)}</b> (#${c.queue_id}) paylaşılmadı: ${esc(neden)}`, kb([[{ text: "🗂 Taslağı aç", callback_data: `oy:ac:${c.queue_id}` }, { text: "🗓 Yeniden zamanla", callback_data: `hz:z:${c.queue_id}` }]]));
}
async function paylastir(c: Any) {
  const q = await taslak(c.queue_id);
  if (!q || q.status !== "onaylandi") return await hataYap(c, "zamanladıktan sonra taslak değişti ya da onayı kalktı.");
  if (kritik(q)) return await hataYap(c, `Doğruluk Kontrolü ${kritik(q)} kritik iddia buldu.`);
  try { await cagir("idea-bot", { action: "publish", id: c.queue_id }); } catch (e) { await hataYap(c, `paylaşım başlatılamadı (${kisa(e, 80)}).`); }
}
/** pg_cron her 5 dakikada bir çağırır. */
export async function tik() {
  const { data: takili } = await db().from("content_calendar").select("*").eq("status", "paylasiliyor").lt("claimed_at", new Date(Date.now() - TAKILDI).toISOString());
  for (const c of takili ?? []) await hataYap(c, "paylaşım yarıda kaldı. Yeniden denemeden önce Instagram'a bak, gönderi çıkmış olabilir.");
  const { data } = await db().from("content_calendar").select("*").eq("status", "zamanlandi").lte("publish_at", new Date().toISOString()).order("publish_at").limit(3);
  for (const c of data ?? []) {
    if (!(await kilitle(c.id, c.publish_at))) continue;
    if (Date.now() - Date.parse(c.publish_at) > EN_GEC) await hataYap(c, "saati 3 saatten fazla geçmiş, sana sormadan paylaşmadım.");
    else await paylastir(c);
  }
  return { bakilan: data?.length ?? 0, takili: takili?.length ?? 0 };
}

/** Kullanıcının yazdığı saat (admin-bot menu_wait kind="zaman"). */
export async function saatGirdi(text: string) {
  const w = await getState("zaman_bekle");
  if (!w?.id) return await send("Hangi içerik olduğunu bulamadım, taslaktaki <b>🗓 Zamanla</b> düğmesine yeniden bas.");
  const s = saatCoz(text);
  if (!s) return await send("Saati anlayamadım. Örnek: <code>19:45</code>", kb([[{ text: "✍️ Yeniden yaz", callback_data: `hz:zy:${w.id}:${w.g}` }]]));
  await setState("zaman_bekle", {});
  await zamanla(null, w.id, w.g, s);
}

/** hz:z… düğmeleri. Tanımadığı düğmede false döner. */
export async function zamanCallback(cq: Any): Promise<boolean> {
  const [, is, x, g, s] = String(cq.data ?? "").split(":");
  const id = Number(x);
  if (is === "hf") { await ack(cq); await haftaOnizle(cq); return true; }
  if (is === "ho") { await ack(cq, "Zamanlanıyor…"); await haftaOnayla(cq, id); return true; }
  if (is === "z") { await ack(cq); await gunSor(cq, id); return true; }
  if (is === "zd") { await ack(cq); await detay(cq, id); return true; }
  if (is === "zg" && /^\d{8}$/.test(g)) { await ack(cq); await saatSor(cq, id, g); return true; }
  if (is === "zy" && /^\d{8}$/.test(g)) {
    await ack(cq);
    await setState("zaman_bekle", { id, g });
    await setState("menu_wait", { kind: "zaman", at: Date.now() });
    await send(`✍️ ${gunAdi(g)} için saati yaz. Örnek: <code>19:45</code>`);
    return true;
  }
  if ((is === "zs" || is === "zk") && /^\d{8}$/.test(g) && /^\d{4}$/.test(s)) { await ack(cq); await zamanla(cq, id, g, s, is === "zk"); return true; }
  if (is === "zi") {
    const { data: c } = await db().from("content_calendar").update({ status: "iptal" }).eq("id", id).eq("status", "zamanlandi").select("title,queue_id").maybeSingle();
    await ack(cq, c ? "İptal edildi" : "Artık iptal edilemez");
    if (c) await goster(cq, `🚫 Zamanlama iptal edildi: ${esc(c.title)} (#${c.queue_id}). Taslak Onaylananlar'da duruyor.`, kb([[{ text: "🗓 Yeniden zamanla", callback_data: `hz:z:${c.queue_id}` }], geri]));
    return true;
  }
  if (is === "zh") {
    const al = await kilitle(id);
    await ack(cq, al ? "Paylaşılıyor…" : "Artık zamanlanmış değil");
    if (al) { const { data: c } = await db().from("content_calendar").select("*").eq("id", id).single(); await paylastir(c); }
    return true;
  }
  return false;
}
