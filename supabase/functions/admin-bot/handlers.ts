// Telegram mesaj ve düğme işleyicileri.
import { ADMIN_CHAT_ID, SUPABASE_URL, CREATED_BY, UA, db, type Any, tg, esc, send, gemini } from "./core.ts";
import { uploadTelegramPhoto, storyCall, botCall } from "./io.ts";
import { kilitAl } from "./sayac.ts";
import { ayarlarGoster, ayarlarCallback, kapaliMi } from "./ayarlar.ts";
import { MENU, MENU_BOT, MENU_LABELS, MENU_RAPOR, MENU_DIGER, YENI, ESKI, GUIDE, GUIDE_INTRO, guideKeyboard } from "./guide.ts";

function parseJson(text: string): Any {
  const raw = String(text ?? "").trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced ? fenced[1] : raw).trim();
  const s = body.indexOf("{");
  const e = body.lastIndexOf("}");
  if (s < 0 || e <= s) return null;
  try {
    return JSON.parse(body.slice(s, e + 1));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- Sayfa okuma

function decodeEntities(s: string) {
  return s
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

function meta(html: string, key: string): string {
  const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`, "i");
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`, "i");
  return decodeEntities((html.match(re1) ?? html.match(re2) ?? [])[1] ?? "").trim();
}

function metaAll(html: string, key: string): string[] {
  const re = new RegExp(`<meta[^>]+name=["']${key}["'][^>]*content=["']([^"']*)["']`, "gi");
  return [...html.matchAll(re)].map((m) => decodeEntities(m[1]).trim()).filter(Boolean);
}

function pageText(html: string): string {
  let h = html
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, " ");
  const art = h.match(/<article[\s\S]*?<\/article>/i);
  if (art && art[0].length > 1500) h = art[0];
  h = h.replace(/<\/(p|h[1-6]|li|div|section)>/gi, "\n").replace(/<br\s*\/?>/gi, "\n");
  return decodeEntities(h.replace(/<[^>]+>/g, " "))
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

// ---------------------------------------------------------------- Link → haber

export async function processLink(url: string) {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    await send("Bu link açılamadı. Tam adresi (https:// ile) gönderir misin?");
    return;
  }
  let html = "";
  try {
    const res = await fetch(u.href, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "follow" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    html = (await res.text()).slice(0, 1_500_000);
  } catch (e) {
    await send(`Sayfa okunamadı (${esc(String(e))}). Site botlara kapalı olabilir.`);
    return;
  }

  const isFrontiers = /(^|\.)kids\.frontiersin\.org$/i.test(u.hostname);
  const ogTitle = meta(html, "og:title") || meta(html, "citation_title") ||
    decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) ?? [])[1] ?? "").trim();
  const ogDesc = meta(html, "og:description") || meta(html, "description");
  const text = pageText(html).slice(0, isFrontiers ? 45_000 : 15_000);
  if (text.length < 200) {
    await send("Sayfada okunabilir metin bulamadım. Başka bir link dener misin?");
    return;
  }

  let title = "";
  let body = "";
  let imageUrl = "";
  try {
    if (isFrontiers) {
      const authors = metaAll(html, "citation_author");
      const out = parseJson(await gemini(
        `Aşağıdaki Frontiers for Young Minds makalesini Türkçeye çevir.
Kitle: özel gereksinimli çocuğu olan aileler. Akıcı, sade Türkçe kullan; anlamı değiştirme, ekleme ya da çıkarma yapma.
Bölüm başlıklarını koru (kendi satırında). Kaynakça, menü ve çerez metinleri gibi site metinlerini alma; sözlükçe (Glossary) varsa sona "Sözlükçe" olarak ekle.
"Engelli çocuk" yerine "özel gereksinimli çocuk" ifadesini kullan.
Düz metin yaz (HTML/Markdown yok).

Başlık: ${ogTitle}
Metin:
${text}

Yalnız JSON: {"title":"Türkçe başlık","body":"çeviri metni"}`,
        16000,
        110_000,
      ));
      title = String(out?.title ?? "").trim();
      body = String(out?.body ?? "").trim();
      const year = (meta(html, "citation_publication_date") || meta(html, "citation_date")).slice(0, 4);
      body += `\n\nKaynak: ${authors.length ? authors.join(", ") + (year ? ` (${year})` : "") + ". " : ""}` +
        `"${ogTitle}". Frontiers for Young Minds. Bu makale CC BY 4.0 lisansıyla Türkçeye çevrilmiştir.`;
      imageUrl = meta(html, "og:image");
    } else {
      const out = parseJson(await gemini(
        `Aşağıdaki haberi Engelsiz Club uygulamasının "Güncel Duyurular & Haberler" bölümü için kendi cümlelerinle özetle.
Kitle: özel gereksinimli bireyler ve aileleri.
Kurallar:
- Haberin cümlelerini kopyalama; tamamen kendi cümlelerinle 3-6 cümlelik özet yaz.
- Sadece metinde açıkça geçen rakam/tarih/şartları kullan; tahmin etme, ekleme yapma.
- Ailenin ne yapması gerektiği (başvuru yeri, son tarih) metinde varsa son cümlede belirt.
- "Engelli çocuk" yerine "özel gereksinimli çocuk" de.
- Düz metin, HTML/Markdown yok. Başlık en fazla 90 karakter, merak uyandıran ama abartısız.

Başlık: ${ogTitle}
Açıklama: ${ogDesc}
Metin:
${text}

Yalnız JSON: {"title":"...","body":"..."}`,
        2048,
        40_000,
      ));
      title = String(out?.title ?? "").trim();
      body = String(out?.body ?? "").trim();
      // Haber fotoğrafları telifli olabilir: otomatik alınmaz, admin kendi fotoğrafını ekler.
    }
  } catch (e) {
    await send(`Yapay zekâ şu an yanıt vermedi (${esc(String(e)).slice(0, 200)}). Biraz sonra linki tekrar at.`);
    return;
  }
  if (!title || !body) {
    await send("Metin hazırlanamadı. Linki bir kez daha gönderir misin?");
    return;
  }
  body += `\n\nKaynak: ${u.href}`;

  const { data, error } = await db().from("duyurular").insert({
    title: title.slice(0, 200),
    body,
    image_url: imageUrl,
    source_url: u.href,
    created_by: CREATED_BY,
    is_active: false,
  }).select("id").single();
  if (error || !data) {
    await send(`Taslak kaydedilemedi: ${esc(error?.message ?? "bilinmeyen hata")}`);
    return;
  }
  await sendDraft(Number(data.id));
}

async function sendDraft(id: number) {
  const { data: d } = await db().from("duyurular")
    .select("id,title,body,image_url,is_active").eq("id", id).single();
  if (!d) return;
  const preview = d.body.length > 2800 ? d.body.slice(0, 2800) + "\n…(devamı uygulamada)" : d.body;
  const head = `📰 <b>Taslak #${d.id}</b> ${d.is_active ? "🟢 yayında" : "⚪ yayında değil"}\n` +
    `🖼 Fotoğraf: ${d.image_url ? "var" : "yok"}\n\n`;
  const foot = `\n\n✏️ Düzeltmek için bu mesajı <b>yanıtla</b>: ilk satır başlık, kalanı metin.\n` +
    `🖼 Fotoğraf eklemek için bu mesajı bir <b>fotoğrafla yanıtla</b>.`;
  await send(head + `<b>${esc(d.title)}</b>\n\n${esc(preview)}` + foot, {
    reply_markup: {
      inline_keyboard: [[
        { text: "✅ Yayınla", callback_data: `pub:${d.id}` },
        { text: "❌ Sil", callback_data: `del:${d.id}` },
      ]],
    },
  });
}

function draftIdFrom(msg: Any): number | null {
  const t = String(msg?.text ?? msg?.caption ?? "");
  const m = t.match(/Taslak #(\d+)/);
  return m ? Number(m[1]) : null;
}

// ---------------------------------------------------------------- Telegram güncellemeleri

async function sendGuide() {
  await send(GUIDE_INTRO, { reply_markup: guideKeyboard() });
}

export async function handleUpdate(up: Any) {
  if (up.callback_query) {
    const cq = up.callback_query;
    if (!ADMIN_CHAT_ID || String(cq.message?.chat?.id) !== ADMIN_CHAT_ID) return;
    const [act, idStr] = String(cq.data ?? "").split(":");
    const id = Number(idStr);
    // Aynı düğmeye art arda basılırsa iş ikinci kez başlamaz (rehber ve ayar düğmeleri hariç).
    if (act !== "help" && act !== "ay" &&
      !(await kilitAl(`cb:${cq.message?.message_id}:${cq.data}`, 20))) {
      await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "⏳ Bu düğmeye az önce bastın, iş sürüyor." });
      return;
    }
    if (act === "ay") {
      await ayarlarCallback(cq);
      return;
    }
    if (act === "help") {
      await tg("answerCallbackQuery", { callback_query_id: cq.id });
      const g = GUIDE[idStr];
      await tg("editMessageText", {
        chat_id: ADMIN_CHAT_ID,
        message_id: cq.message.message_id,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        text: g ? g.text : GUIDE_INTRO,
        reply_markup: g ? { inline_keyboard: [[{ text: "⬅️ Tüm konular", callback_data: "help:menu" }]] } : guideKeyboard(),
      });
      return;
    }
    if (act === "lnews" || act === "lidea") {
      const src = String(cq.message?.reply_to_message?.text ?? "");
      const link = src.match(/https?:\/\/\S+/i)?.[0]?.replace(/[)\].,]+$/, "");
      await tg("answerCallbackQuery", { callback_query_id: cq.id });
      await tg("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
      if (!link) {
        await send("Linki bulamadım, bir kez daha gönderir misin?");
        return;
      }
      if (act === "lnews") {
        await send("⏳ Okuyorum, taslağı hazırlıyorum…" +
          (/kids\.frontiersin\.org/i.test(link) ? " (çeviri 1-2 dakika sürebilir)" : ""));
        await processLink(link);
      } else {
        const note = src.replace(link, "").trim();
        await saveIdea(note, link, null);
      }
      return;
    }
    if (act === "iuse" || act === "idel") {
      await handleIdeaCallback(cq, act, id);
      return;
    }
    if (act === "stpub" || act === "stskip" || act === "stman") {
      await storyCall({ action: "callback", cq });
      return;
    }
    if (act === "cmsend" || act === "cmskip") {
      await botCall("comment-bot", { action: "callback", cq });
      return;
    }
    if (act === "icar" || act === "iimg" || act === "icpub" || act === "icpk" || act === "icdel") {
      await botCall("idea-bot", { action: "callback", cq });
      return;
    }
    if (act === "tridea") {
      await botCall("trend-bot", { action: "callback", cq });
      return;
    }
    if (act === "rd") {
      await botCall("radar-bot", { action: "callback", cq });
      return;
    }
    if (act === "rl" || act === "oy") {
      await botCall("reels-bot", { action: "callback", cq });
      return;
    }
    if (act === "tk") {
      await botCall("takip-bot", { action: "callback", cq });
      return;
    }
    if (act === "hz") {
      await botCall("hafiza-bot", { action: "callback", cq });
      return;
    }
    if (act === "gd") {
      await botCall("gundem-bot", { action: "callback", cq });
      return;
    }
    if (act === "pk") {
      await botCall("populer-bot", { action: "callback", cq });
      return;
    }
    if (act.startsWith("mn")) {
      await botCall("menu-bot", { action: "callback", cq });
      return;
    }
    if (act === "pub") {
      const { error } = await db().from("duyurular")
        .update({ is_active: true, created_at: new Date().toISOString() }).eq("id", id);
      await tg("answerCallbackQuery", { callback_query_id: cq.id, text: error ? "Hata: " + error.message : "Yayınlandı ✅" });
      if (!error) {
        await tg("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
        await send(`✅ Taslak #${id} yayında. Güncel Duyurular'da görünüyor.\n📸 Story taslağı hazırlanıyor…`);
        await storyCall({ action: "haber", id });
      }
    } else if (act === "del") {
      const { error } = await db().from("duyurular").delete().eq("id", id).eq("is_active", false);
      await tg("answerCallbackQuery", { callback_query_id: cq.id, text: error ? "Hata: " + error.message : "Silindi" });
      if (!error) {
        await tg("editMessageReplyMarkup", { chat_id: ADMIN_CHAT_ID, message_id: cq.message.message_id, reply_markup: { inline_keyboard: [] } });
      }
    }
    return;
  }

  const msg = up.message;
  if (!msg) return;
  const chatId = String(msg.chat?.id ?? "");

  if (!ADMIN_CHAT_ID || chatId !== ADMIN_CHAT_ID) {
    // Yabancılara hiçbir yetki yok; kurulum için yalnız kimliğini söyler.
    if (String(msg.text ?? "").startsWith("/start")) {
      await send(`Bu bot özeldir. Sohbet kimliğin: <code>${esc(chatId)}</code>`, {}, chatId);
    }
    return;
  }

  const ham = String(msg.text ?? "").trim();
  const text = ESKI[ham] ?? ham;

  // Menü düğmesine art arda basılırsa ikincisi yok sayılır.
  if ((MENU_LABELS.has(text) || text === "⚙️ Ayarlar") && !(await kilitAl(`tx:${text}`, 6))) return;

  // Yorum kartına yanıt: admin kendi cevabını yazdı → Instagram'a gönder
  const yorumId = String(msg.reply_to_message?.text ?? "").match(/Yorum #(\d+)/)?.[1];
  if (yorumId && text) {
    await botCall("comment-bot", { action: "custom", id: Number(yorumId), text });
    return;
  }

  // Davet kartına yanıt: adres ya da cümle düzeltme
  const davetId = String(msg.reply_to_message?.text ?? "").match(/Davet #(\d+)/)?.[1];
  if (davetId && text) {
    await botCall("menu-bot", { action: "davet_edit", id: Number(davetId), text });
    return;
  }

  // Reels taslağına yanıt: düzeltme ya da kaynak
  const reelsId = String(msg.reply_to_message?.text ?? "").match(/Reels #(\d+)/)?.[1];
  if (reelsId && text) {
    await botCall("reels-bot", { action: "edit", id: Number(reelsId), text });
    return;
  }

  // İçerik taslağına yanıt: düzeltme isteği
  const icerikId = String(msg.reply_to_message?.text ?? "").match(/İçerik #(\d+)/)?.[1];
  if (icerikId && text) {
    await botCall("idea-bot", { action: "edit", id: Number(icerikId), text });
    return;
  }

  if (/^\/(tara|durum|ekle|seed)(@\w+)?(\s|$)/i.test(text)) {
    await botCall("populer-bot", { action: "command", text });
    return;
  }

  if (/^\/trend(ekle|sil|ler)?\b/i.test(text)) {
    await botCall("trend-bot", { action: "command", text });
    return;
  }

  if (text.startsWith("/otoyorum")) {
    const on = /a[çc]/i.test(text.split(/\s+/)[1] ?? "");
    const off = /kapa/i.test(text.split(/\s+/)[1] ?? "");
    if (!on && !off) {
      await send("Kullanım: <code>/otoyorum ac</code> ya da <code>/otoyorum kapat</code>\nAçıkken bilgi içermeyen teşekkür yorumlarına bot kısa bir teşekkürle kendisi cevap verir.");
      return;
    }
    await botCall("comment-bot", { action: "settings", value: { auto_thanks: on } });
    await send(on ? "💚 Otomatik teşekkür <b>açık</b>. Soru içeren yorumlar yine sana sorulur." : "Otomatik teşekkür <b>kapalı</b>. Bütün yorumlar sana sorulur.");
    return;
  }

  // Taslağa yanıt: fotoğraf veya düzeltme
  const replyId = draftIdFrom(msg.reply_to_message);
  if (replyId) {
    if (msg.photo?.length) {
      try {
        const url = await uploadTelegramPhoto(msg.photo, replyId);
        await db().from("duyurular").update({ image_url: url }).eq("id", replyId);
        await send(`🖼 Fotoğraf Taslak #${replyId}'e eklendi.`);
        await sendDraft(replyId);
      } catch (e) {
        await send(`Fotoğraf yüklenemedi: ${esc(String(e))}`);
      }
      return;
    }
    if (text) {
      const [first, ...rest] = text.split("\n");
      const patch: Record<string, string> = { title: first.trim().slice(0, 200) };
      if (rest.join("\n").trim()) patch.body = rest.join("\n").trim();
      await db().from("duyurular").update(patch).eq("id", replyId);
      await sendDraft(replyId);
      return;
    }
  }

  if (text === "📊 Raporlar" || text === "⚙️ Diğer" || text === "⬅️ Ana menü") {
    await setMenuWait(null);
    await send(text === "📊 Raporlar" ? "📊 <b>Raporlar</b>" : text === "⚙️ Diğer" ? "⚙️ <b>Diğer araçlar</b>" : "🏠 Ana menü",
      { reply_markup: text === "📊 Raporlar" ? MENU_RAPOR : text === "⚙️ Diğer" ? MENU_DIGER : MENU });
    return;
  }
  if (text === "⚙️ Ayarlar") {
    await setMenuWait(null);
    await ayarlarGoster();
    return;
  }
  if (YENI[text]) {
    await setMenuWait(null);
    const kapali = await kapaliMi(YENI[text]);
    if (kapali) {
      await send(`🔴 <b>${esc(kapali)}</b> modülü kapalı. Açmak için <b>⚙️ Diğer → ⚙️ Ayarlar</b>.`);
      return;
    }
    await botCall(YENI[text], { action: "button", text });
    return;
  }
  if (text === "👥 Takip Listesi") {
    await botCall("menu-bot", { action: "button", text: "📋 Takip listesi" });
    return;
  }
  if (MENU_BOT.has(text)) {
    const kapali = await kapaliMi("menu-bot");
    if (kapali) {
      await send(`🔴 <b>${esc(kapali)}</b> modülü kapalı. Açmak için <b>⚙️ Diğer → ⚙️ Ayarlar</b>.`);
      return;
    }
    await botCall("menu-bot", { action: "button", text });
    return;
  }

  // Menü düğmesinden sonra beklenen cevap (10 dk geçerli, tek kullanımlık)
  const { data: waitRow } = await db().from("bot_state").select("value").eq("key", "menu_wait").maybeSingle();
  const wait = waitRow?.value as Any;
  if (wait?.kind) {
    await db().from("bot_state").delete().eq("key", "menu_wait");
    // Doğruluk Kontrolü ekran görüntüsü de kabul eder.
    if (wait.kind === "dogruluk" && msg.photo?.length && Date.now() - Number(wait.at) < 10 * 60_000) {
      await botCall("dogruluk-bot", { action: "input", kind: "dogruluk", photo_file_id: msg.photo[msg.photo.length - 1].file_id, caption: String(msg.caption ?? "") });
      return;
    }
    if (text && !text.startsWith("/") && !MENU_LABELS.has(text) && Date.now() - Number(wait.at) < 10 * 60_000) {
      const hedef = wait.kind === "reels" ? "reels-bot" : wait.kind === "bilimkonu" ? "radar-bot" : wait.kind === "dogruluk" ? "dogruluk-bot"
        : wait.kind === "basvuru" ? "takip-bot" : wait.kind === "zaman" ? "hafiza-bot" : "menu-bot";
      await botCall(hedef, { action: "input", kind: wait.kind, text });
      return;
    }
  }

  if (/^\/imza\b/i.test(text)) {
    const imza = text.replace(/^\/imza\s*/i, "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!imza) {
      await send("Kullanım: <code>/imza Ad Soyad</code>");
      return;
    }
    await db().from("bot_state").upsert({ key: "davet_settings", value: { imza }, updated_at: new Date().toISOString() });
    await send(`✍️ Davet maillerinin altında artık <b>${esc(imza)}</b> yazacak.`);
    return;
  }

  if (text === "📖 Nasıl çalışır?" || text.startsWith("/yardim") || text.startsWith("/help")) {
    await sendGuide();
    return;
  }
  if (text === "💡 Fikir Laboratuvarı") {
    await listIdeas();
    return;
  }
  if (text === "⚖️ Mevzuat Kontrol" || /^\/mevzuat\b/i.test(text)) {
    await botCall("mevzuat-bot", { action: "scan", manual: true });
    return;
  }
  if (text === "📈 Trend listesi") {
    await botCall("trend-bot", { action: "command", text: "/trend" });
    return;
  }

  if (text.startsWith("/start")) {
    await tg("setMyCommands", {
      commands: [
        { command: "fikirler", description: "Bekleyen içerik fikirleri" },
        { command: "otoyorum", description: "Teşekkür yorumlarına otomatik cevap aç/kapat" },
        { command: "trend", description: "Trend avcısının takip ettiği hesaplar" },
        { command: "mevzuat", description: "Mevzuatı hemen tara" },
        { command: "yardim", description: "Bot neler yapar?" },
      ],
    });
    await send("👋 <b>Engelsiz Admin hazır.</b>\nAlttaki menüden <b>📖 Nasıl çalışır?</b>'a basarak rehberi istediğin zaman açabilirsin.", { reply_markup: MENU });
    await sendGuide();
    return;
  }

  if (text.startsWith("/fikirler")) {
    await listIdeas();
    return;
  }

  // Fotoğraf / ekran görüntüsü → fikir kutusu
  if (msg.photo?.length) {
    const fileId = msg.photo[msg.photo.length - 1].file_id;
    await saveIdea(String(msg.caption ?? "").trim(), null, fileId);
    return;
  }

  const link = text.match(/https?:\/\/\S+/i)?.[0];
  if (link) {
    // Haber mi, fikir mi? Linki taşıyan mesaja yanıt olarak sor (callback linki oradan okur).
    await tg("sendMessage", {
      chat_id: ADMIN_CHAT_ID,
      text: "Bu linkle ne yapayım?",
      reply_to_message_id: msg.message_id,
      reply_markup: {
        inline_keyboard: [[
          { text: "📰 Haber yap", callback_data: "lnews" },
          { text: "💡 Fikir kutusuna at", callback_data: "lidea" },
        ]],
      },
    });
    return;
  }

  if (text) {
    await saveIdea(text, null, null);
    return;
  }

  await send("Bir link, fikir ya da fotoğraf gönder. Yardım için /yardim");
}

/** Menüde başka bir düğmeye basılınca bekleyen soru iptal olur. */
async function setMenuWait(v: null) {
  if (v === null) await db().from("bot_state").delete().eq("key", "menu_wait");
}

// ---------------------------------------------------------------- Story botu köprüsü

// ---------------------------------------------------------------- Fikir kutusu

async function saveIdea(note: string, url: string | null, photoFileId: string | null) {
  // Link varsa sayfa başlığını bağlam olarak al (hızlı, hata olursa geç).
  let pageTitle = "";
  if (url) {
    try {
      const res = await fetch(url, { headers: { "user-agent": UA, accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(8000) });
      const html = (await res.text()).slice(0, 300_000);
      pageTitle = meta(html, "og:title") ||
        decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) ?? [])[1] ?? "").trim();
    } catch { /* geç */ }
  }

  const { data: past } = await db().from("admin_ideas")
    .select("id,title,status").order("id", { ascending: false }).limit(300);
  const pastList = (past ?? []).map((p: Any) => `#${p.id} ${p.title}`).join("\n");

  let title = "";
  let similar: number[] = [];
  try {
    const out = parseJson(await gemini(
      `Engelsiz Club Instagram hesabı için bir içerik fikri kaydediliyor.
Fikre en fazla 70 karakterlik, ne olduğunu anlatan Türkçe bir başlık koy.
Sonra aşağıdaki eski fikirlerden KONU olarak aynı/çok benzer olanların numaralarını ver (yoksa boş liste). Sadece gerçekten aynı konuyu işleyenleri say.
"Engelli çocuk" yerine "özel gereksinimli çocuk" de.

Yeni fikir notu: ${note || "(not yok)"}
${url ? `Link: ${url}\nSayfa başlığı: ${pageTitle}` : ""}
${photoFileId ? "Bir ekran görüntüsü/fotoğraf da eklendi." : ""}

Eski fikirler:
${pastList || "(yok)"}

Yalnız JSON: {"title":"...","similar":[12,34]}`,
      400,
      20_000,
    ));
    title = String(out?.title ?? "").trim();
    similar = Array.isArray(out?.similar) ? out.similar.map(Number).filter((n: number) => Number.isFinite(n)) : [];
  } catch (e) {
    console.error("idea gemini", String(e));
  }
  if (!title) title = (note || pageTitle || (photoFileId ? "Ekran görüntüsü" : "Fikir")).split("\n")[0].slice(0, 70);

  const { data, error } = await db().from("admin_ideas").insert({
    title,
    note,
    url,
    photo_file_id: photoFileId,
  }).select("id").single();
  if (error || !data) {
    await send(`Fikir kaydedilemedi: ${esc(error?.message ?? "bilinmeyen hata")}`);
    return;
  }

  let reply = `💡 <b>Kaydedildi</b> #${data.id}\n${esc(title)}`;
  const sims = (past ?? []).filter((p: Any) => similar.includes(Number(p.id))).slice(0, 3);
  if (sims.length) {
    reply += `\n\n⚠️ <b>Benzer fikir var:</b>\n` + sims.map((p: Any) =>
      `• #${p.id} ${esc(p.title)} (${p.status === "kullanildi" ? "✅ kullanıldı" : "⏳ bekliyor"})`).join("\n");
  }
  await send(reply, {
    reply_markup: { inline_keyboard: [[{ text: "🗑 Vazgeç, sil", callback_data: `idel:${data.id}` }]] },
  });
}

async function listIdeas() {
  const { data } = await db().from("admin_ideas")
    .select("id,title,url,created_at").eq("status", "bekliyor")
    .order("id", { ascending: false }).limit(10);
  if (!data?.length) {
    await send("💡 Bekleyen fikir yok. Aklına geleni bana yaz, kaydedeyim.");
    return;
  }
  const lines = data.map((d: Any) =>
    `<b>#${d.id}</b> ${esc(d.title)}${d.url ? `\n   🔗 ${esc(d.url)}` : ""}`).join("\n\n");
  await send(`💡 <b>Bekleyen fikirler</b> (son ${data.length})\n\n${lines}`, {
    reply_markup: {
      inline_keyboard: data.flatMap((d: Any) => [[
        { text: `🖼 #${d.id} karusel yap`, callback_data: `icar:${d.id}` },
        { text: `📷 #${d.id} görsel yap`, callback_data: `iimg:${d.id}` },
      ], [
        { text: `✅ #${d.id} kullandım`, callback_data: `iuse:${d.id}` },
        { text: `🗑 #${d.id} sil`, callback_data: `idel:${d.id}` },
      ]]),
    },
  });
}

async function handleIdeaCallback(cq: Any, act: string, id: number) {
  if (act === "iuse") {
    const { error } = await db().from("admin_ideas")
      .update({ status: "kullanildi", used_at: new Date().toISOString() }).eq("id", id);
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: error ? "Hata: " + error.message : `#${id} kullanıldı ✅` });
  } else {
    const { error } = await db().from("admin_ideas").delete().eq("id", id);
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: error ? "Hata: " + error.message : `#${id} silindi` });
  }
}

