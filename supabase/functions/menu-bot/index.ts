// Engelsiz Admin — düğmeli menü: En çok beğenilenler, Performansım, Haftalık rapor,
// Konu fırsatları, İçerik iste, Sayfa ekle/sil, Kampanya daveti (mail).
//
// Çağrılar (x-story-key başlığıyla):
//   { action: "button", text }      admin-bot, menü düğmesi
//   { action: "input", kind, text } admin-bot, düğmeden sonra yazılan cevap
//   { action: "callback", cq }      admin-bot, mn* düğmeleri
//   { action: "davet_edit", id, text } admin-bot, davet kartına yanıt
//   { action: "weekly" }            pg_cron, pazar 16:00 UTC (19:00 TR)
//   { action: "firma_gunluk" }      pg_cron, her gün 06:15 UTC (09:15 TR), firma takibi hatırlatmaları
//   { action: "menu" }              yeni menüyü gönderir
//   { action: "selftest" }          hiçbir mesaj atmadan veri kaynaklarını dener
//
// Davet maili yalnız admin "✅ Gönder"e basınca, tek işletmeye gider.
// Mail gönderimi mail.ts içinde.

import { type Any, ADMIN_CHAT_ID, KEY, db, json, n, tg, send, buttons, clearButtons, getState, setState, ask, trendCall, gemini } from "./core.ts";
import { accounts, rivals, mine, topLiked, performance, weekly, opportunities, requestContent } from "./reports.ts";
import { readSite, mailBody, guessSite, davetNew, davetEdit, davetSend, davetWa } from "./davet.ts";
import { sektorSor, adayListe, adayDavet } from "./firma.ts";
import { mailReady } from "./mail.ts";
import { takipCallback, takipTarih, takipGunluk } from "./takip.ts";

// admin-bot/index.ts içindeki MENU ile aynı olmalı.
const MENU = {
  keyboard: [
    [{ text: "🚀 Gündem Radarı" }, { text: "🔥 Viral kontrol" }],
    [{ text: "🎨 Karusel Üret" }, { text: "🎬 Reels Üret" }],
    [{ text: "🎯 Konu fırsatları" }, { text: "💡 Fikir Laboratuvarı" }],
    [{ text: "📅 İçerik Takvimi" }, { text: "📋 Yayın Onay Merkezi" }],
    [{ text: "📊 Raporlar" }, { text: "⚙️ Diğer" }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};


async function button(text: string) {
  await setState("menu_wait", {}).catch(() => {});
  switch (text) {
    case "🔎 En çok beğenilenler": return await topLiked();
    case "🔥 Viral kontrol": return await trendCall("/trend tara");
    case "📊 Performansım": return await performance();
    case "📈 Haftalık rapor": return await weekly();
    case "🎯 Konu fırsatları": return await opportunities();
    case "📋 Takip listesi": return await trendCall("/trend");
    case "✍️ İçerik iste": return await ask("icerik", "✍️ Hangi konuda içerik istiyorsun? Konuyu yaz, aklında hook varsa onu da ekle.");
    case "➕ Sayfa ekle": return await ask("ekle", "➕ Eklemek istediğin Instagram sayfasının kullanıcı adını ya da linkini gönder.");
    case "📧 Kampanya daveti":
      await ask("davet", "📧 İşletmenin adını yaz. Sitesinin linkini ya da mail adresini de eklersen daha sağlam olur.\n\n<code>X Medikal</code>\n<code>X Medikal, xmedikal.com</code>\n<code>X Medikal, info@xmedikal.com</code>");
      return await sektorSor();
    case "➖ Sayfa sil": {
      const l = await accounts();
      const rows: Any[] = [];
      for (let i = 0; i < l.length; i += 2) rows.push(l.slice(i, i + 2).map((u) => ({ text: `➖ ${u}`, callback_data: `mnrm:${u}` })));
      return await send("➖ Takipten çıkarmak istediğin sayfaya dokun:", buttons(rows.slice(0, 45)));
    }
  }
}

async function input(kind: string, text: string) {
  if (kind === "icerik") return await requestContent(text);
  if (kind === "davet") return await davetNew(text);
  if (/^ftarih-\d+$/.test(kind)) return await takipTarih(Number(kind.slice(7)), text);
  if (kind === "ekle") {
    const h = text.trim().split(/\s+/)[0].replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/[/?].*$/, "").toLowerCase();
    if (!/^[a-z0-9._]{1,30}$/.test(h)) return await ask("ekle", "Kullanıcı adını anlayamadım, tekrar yazar mısın? Örnek: <code>tohumotizm</code>");
    return await trendCall(`/trendekle ${h}`);
  }
}

async function callback(cq: Any) {
  if (String(cq?.message?.chat?.id) !== ADMIN_CHAT_ID) return;
  const [act, arg = ""] = String(cq.data ?? "").split(":");
  const answer = (text = "") => tg("answerCallbackQuery", { callback_query_id: cq.id, text });
  if (act === "mncancel") {
    await setState("menu_wait", {});
    await answer("Vazgeçildi");
    return await clearButtons(cq);
  }
  if (act === "mnrm") {
    await answer();
    await clearButtons(cq);
    return await trendCall(`/trendsil ${arg}`);
  }
  if (act === "mnop") {
    const st = await getState("menu_firsat");
    const [stamp, i] = arg.split("-");
    const k = st?.stamp === stamp ? st.list[Number(i)] : null;
    if (!k) return await answer("Bu liste eski, yeniden Konu fırsatları'na bas");
    const { data: dup } = await db().from("admin_ideas").select("id").eq("title", k.konu.slice(0, 90)).limit(1);
    if (dup?.length) return await answer(`Zaten listende: #${dup[0].id}`);
    const { data, error } = await db().from("admin_ideas")
      .insert({ title: k.konu.slice(0, 90), note: `${k.hook}\nFormat: ${k.format}`, url: k.url }).select("id").single();
    return await answer(error ? "Kaydedilemedi" : `💡 Eklendi #${data?.id}`);
  }
  if (act === "mndsend") { await answer("Gönderiliyor…"); return await davetSend(cq, Number(arg)); }
  if (act === "mndwa") { await answer(); return await davetWa(cq, Number(arg)); }
  if (/^mnt[a-z]$/.test(act)) { await answer(); return await takipCallback(cq, act, arg); }
  if (act === "mnfs") { await answer(); return arg === "sec" ? await sektorSor() : await adayListe(arg); }
  if (act === "mnfd") { await answer("Hazırlıyorum…"); return await adayDavet(Number(arg)); }
  if (act === "mnddel") {
    await db().from("kampanya_davetleri").update({ status: "vazgecildi" }).eq("id", Number(arg)).eq("status", "taslak");
    await answer("Vazgeçildi");
    return await clearButtons(cq);
  }
}

async function selftest(b: Any) {
  const t = async (f: () => Promise<unknown>) => { try { return await f(); } catch (e) { return "HATA " + String(e).slice(0, 200); } };
  return {
    own: await t(async () => { const l = await mine(30); return { posts: l.length, insights: l.filter((m) => m.reach != null).length }; }),
    rivals: await t(async () => { const r = await rivals(30); return { posts: r.posts.length, unread: r.bad }; }),
    gemini: await t(() => gemini('Yalnız JSON: {"ok":true}', 100)),
    history: await t(async () => (await mine(180, false)).length),
    guess: await t(() => guessSite(String(b.name ?? "Tohum Otizm Vakfı"))),
    site: await t(async () => (await readSite("https://www.tohumotizm.org.tr")).emails.length),
    davet_table: await t(async () => { const { error } = await db().from("kampanya_davetleri").select("id").limit(1); return error?.message ?? "ok"; }),
    gmail: mailReady,
    mail_preview: mailBody({ business: "Örnek Medikal", sentence: "Örnek cümle." }, "").length,
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { ok: false });
  if (!KEY || req.headers.get("x-story-key") !== KEY) return json(403, { ok: false });
  const b = await req.json().catch(() => ({}));
  if (b.action === "selftest") return json(200, await selftest(b));
  const run: Record<string, () => Promise<unknown>> = {
    button: () => button(String(b.text ?? "")),
    input: () => input(String(b.kind ?? ""), String(b.text ?? "").slice(0, 3000)),
    callback: () => callback(b.cq),
    davet_edit: () => davetEdit(Number(b.id), String(b.text ?? "").trim()),
    weekly: () => weekly(true),
    firma_gunluk: () => takipGunluk(),
    menu: () => send("✨ <b>Yeni menün hazır.</b>\nAna menüde 10 düğme var. Raporlar ve diğer araçlar <b>📊 Raporlar</b> ile <b>⚙️ Diğer</b> altında. Hiçbir özellik kaldırılmadı; ne yaptıklarını <b>⚙️ Diğer → 📖 Nasıl çalışır?</b> içinde bulursun.", { reply_markup: MENU }),
  };
  const f = run[b.action];
  if (!f) return json(400, { ok: false, error: "bilinmeyen istek" });
  const job = f().catch(async (e) => {
    console.error(b.action, e);
    await send("⚠️ Bir sorun çıktı, işi bitiremedim. Biraz sonra tekrar dener misin?");
  });
  const rt = (globalThis as Any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(job); else await job;
  return json(200, { ok: true });
});

