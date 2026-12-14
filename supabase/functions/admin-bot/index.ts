// Engelsiz Admin — yalnız adminin kullandığı Telegram botu.
//
// Şimdilik iki iş:
//   1) Mevzuat bekçisi: GitHub Actions (admin-bot-mevzuat.yml) her sabah
//      bulduklarını { action: "notify" } ile buraya yollar, bot admine iletir.
//   2) Link → haber: admin bota link atar; bot özetler (haber) veya Türkçeye
//      çevirir (Frontiers for Young Minds, CC BY), duyurular'a PASİF taslak
//      olarak ekler. "Yayınla" butonuyla aktif olur.
//
// Secrets (Supabase → Edge Functions → Secrets, proje geneli):
//   ADMIN_BOT_TOKEN           BotFather token
//   ADMIN_BOT_WEBHOOK_SECRET  (isteğe bağlı) yoksa token'dan türetilir
//   ADMIN_CHAT_ID             (isteğe bağlı) yoksa koddaki varsayılan
//   GEMINI_API_KEY            (zaten var)
//   R2_*                      (zaten var — fotoğraf eklemek için)
//
// Deploy (JWT kapalı: Telegram JWT göndermez, kendi doğrulamamız var):
//   npx supabase functions deploy admin-bot --no-verify-jwt --project-ref qycrkqwqrysypvqaipqn
//
// Kurulum (bir kez): GET ?setup=<ADMIN_BOT_WEBHOOK_SECRET>
//   → bekleyen /start mesajlarından sohbet kimliklerini döndürür,
//     webhook'u bu fonksiyona ayarlar, komut menüsünü yazar.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";

const TOKEN = (Deno.env.get("ADMIN_BOT_TOKEN") ?? "").trim();
/** Webhook doğrulama dizgesi: secret yoksa token'dan türetilir (SHA-256, ilk 48 hex). */
const HOOK_SECRET = (Deno.env.get("ADMIN_BOT_WEBHOOK_SECRET") ?? "").trim() ||
  (TOKEN
    ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("engelsiz-admin:" + TOKEN)))]
      .map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48)
    : "");
/** Admin sohbet kimliği (gizli değil). Secret ile değiştirilebilir. */
const ADMIN_CHAT_ID = (Deno.env.get("ADMIN_CHAT_ID") ?? "").trim() || "5578986711";
const GEMINI_KEY = (Deno.env.get("GEMINI_API_KEY") ?? Deno.env.get("AI_API_KEY") ?? "").trim();
const SUPABASE_URL = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const CREATED_BY = (Deno.env.get("ADMIN_BOT_CREATED_BY") ?? "admin-bot").trim();

const TG = `https://api.telegram.org/bot${TOKEN}`;
const MODELS = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-flash-lite-latest"];
const UA = "EngelsizClubAdminBot/1.0 (+https://engelsizclub.com)";

const db = () =>
  createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

// deno-lint-ignore no-explicit-any
type Any = any;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function tg(method: string, body: Record<string, unknown>): Promise<Any> {
  const res = await fetch(`${TG}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!out?.ok) console.error("telegram", method, res.status, JSON.stringify(out).slice(0, 300));
  return out;
}

function esc(s: string) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Telegram 4096 karakter sınırı: satırlardan böl. */
function chunks(text: string, max = 3900): string[] {
  const out: string[] = [];
  let cur = "";
  for (const part of text.split("\n")) {
    if ((cur + "\n" + part).length > max && cur) {
      out.push(cur);
      cur = part;
    } else {
      cur = cur ? cur + "\n" + part : part;
    }
  }
  if (cur) out.push(cur);
  return out.map((c) => c.slice(0, 4000));
}

async function send(text: string, extra: Record<string, unknown> = {}, chatId = ADMIN_CHAT_ID) {
  const parts = chunks(text);
  let last: Any = null;
  for (let i = 0; i < parts.length; i++) {
    const isLast = i === parts.length - 1;
    last = await tg("sendMessage", {
      chat_id: chatId,
      text: parts[i],
      parse_mode: "HTML",
      disable_web_page_preview: true,
      ...(isLast ? extra : {}),
    });
  }
  return last;
}

// ---------------------------------------------------------------- Gemini

async function gemini(prompt: string, maxTokens: number, timeoutMs: number): Promise<string> {
  let lastErr: unknown;
  for (const model of MODELS) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_KEY)}`,
        {
          method: "POST",
          signal: ctrl.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: maxTokens,
              responseMimeType: "application/json",
            },
          }),
        },
      );
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error?.message || `Gemini ${res.status}`);
      const text = (j?.candidates?.[0]?.content?.parts ?? [])
        .map((p: Any) => p.text).filter(Boolean).join("\n").trim();
      if (text) return text;
      throw new Error("Gemini boş yanıt");
    } catch (e) {
      lastErr = e;
      console.error("gemini", model, String(e));
    } finally {
      clearTimeout(t);
    }
  }
  throw lastErr ?? new Error("Gemini yanıt vermedi");
}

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

async function processLink(url: string) {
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

async function uploadTelegramPhoto(photo: Any[], draftId: number): Promise<string> {
  const best = photo[photo.length - 1];
  const f = await tg("getFile", { file_id: best.file_id });
  const path = f?.result?.file_path;
  if (!path) throw new Error("Telegram dosyası alınamadı");
  const bin = new Uint8Array(await (await fetch(`https://api.telegram.org/file/bot${TOKEN}/${path}`)).arrayBuffer());
  const accountId = Deno.env.get("R2_ACCOUNT_ID") ?? "";
  const bucket = Deno.env.get("R2_BUCKET_NAME") ?? "engelsizclub-ilanlar";
  const aws = new AwsClient({
    accessKeyId: Deno.env.get("R2_ACCESS_KEY_ID") ?? "",
    secretAccessKey: Deno.env.get("R2_SECRET_ACCESS_KEY") ?? "",
    service: "s3",
    region: "auto",
  });
  const key = `duyurular/admin-bot/${draftId}_${Date.now()}.jpg`;
  const put = await aws.fetch(`https://${accountId}.r2.cloudflarestorage.com/${bucket}/${key}`, {
    method: "PUT",
    headers: { "Content-Type": "image/jpeg", "Content-Length": String(bin.byteLength) },
    body: bin,
  });
  if (!put.ok) throw new Error(`R2 ${put.status}`);
  return `${SUPABASE_URL}/functions/v1/r2-serve?key=${encodeURIComponent(key)}`;
}

// ---------------------------------------------------------------- Telegram güncellemeleri

const HELP = `👋 <b>Engelsiz Admin</b>

📰 <b>Link → haber:</b> bir haber linki ya da Frontiers for Young Minds makalesi gönder; taslağı hazırlayıp sana göstereyim.
📜 <b>Mevzuat bekçisi:</b> her sabah Resmî Gazete ve Aile Bakanlığı'nda engelli haklarını ilgilendiren bir şey çıkarsa sana yazarım. Bir şey yoksa sessiz kalırım.
💡 <b>Fikir kutusu:</b> aklına gelen fikri yaz ya da ekran görüntüsü at, kaydedeyim; benzeri varsa uyarırım. Linklerde "haber mi, fikir mi?" diye sorarım. Liste için /fikirler
💬 <b>Yorum asistanı:</b> yeni Instagram yorumlarına cevap taslağı getiririm; sen onaylamadan gönderilmez. Otomatik teşekkür için /otoyorum
📈 <b>Trend avcısı:</b> her akşam benzer hesaplarda patlayan gönderileri ve Engelsiz Club için uyarlama fikrini getiririm. Liste için /trend`;

// ---------------------------------------------------------------- Rehber

/** Alttaki kalıcı menü. */
const MENU = {
  keyboard: [
    [{ text: "📖 Nasıl çalışır?" }],
    [{ text: "💡 Fikirlerim" }, { text: "📈 Trend listesi" }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};

const GUIDE: Record<string, { title: string; text: string }> = {
  haber: {
    title: "📰 Haber yap",
    text: `<b>📰 Link → haber</b>

1. Bana bir <b>haber linki</b> gönder.
2. "Bu linkle ne yapayım?" diye sorarım → <b>📰 Haber yap</b>'a bas.
3. Birkaç saniye içinde <b>taslak</b> gelir. Uygulamada henüz görünmez.
4. <b>✅ Yayınla</b> → Güncel Duyurular'a düşer.  <b>❌ Sil</b> → vazgeçersin.

✏️ <b>Düzeltmek:</b> taslak mesajını <b>yanıtla</b>. İlk satır başlık, alt satırlar metin olur.
🖼 <b>Fotoğraf eklemek:</b> taslak mesajını bir <b>fotoğrafla yanıtla</b>.
🌍 <b>Frontiers for Young Minds</b> linki atarsan makalenin tamamını Türkçeye çeviririm (1-2 dk).
📸 Yayınladığın her haber için story taslağı da otomatik gelir.`,
  },
  fikir: {
    title: "💡 Fikir kutusu",
    text: `<b>💡 Fikir kutusu</b>

• Aklına gelen her şeyi <b>yaz</b> ya da <b>ekran görüntüsü</b> at → fikir olarak kaydederim.
• Link atarsan sorarım → <b>💡 Fikir kutusuna at</b>.
• Daha önce benzer bir fikir kaydettiysen ⚠️ uyarırım.

📋 <b>Listeyi görmek:</b> alttaki <b>💡 Fikirlerim</b> düğmesi (ya da /fikirler)
Her fikrin yanında: <b>✅ kullandım</b> · <b>🗑 sil</b>`,
  },
  story: {
    title: "📸 Story",
    text: `<b>📸 Otomatik story taslakları</b>

Şunlar olunca sana hazır story görseli gönderirim:
• 🏷 Yeni <b>kampanya</b> eklenince (15 dk içinde)
• 💼 Yeni <b>kamu ilanı</b> olan günlerde (09:00)
• 🎈 <b>Hafta sonu etkinlikleri</b> (perşembe 19:00)
• 📰 <b>Haber yayınlayınca</b>

Taslağın altındaki düğmeler:
<b>📤 Paylaş</b> → story'ye kendim atarım (link olmadan)
<b>📱 Linkli paylaş</b> → görseli + linki gönderirim, sen telefondan <i>Çıkartmalar → Bağlantı</i> ile paylaşırsın
<b>❌ Atla</b> → paylaşılmaz

Sen basmadan hiçbir şey paylaşılmaz.`,
  },
  yorum: {
    title: "💬 Yorumlar",
    text: `<b>💬 Yorum asistanı</b>

10 dakikada bir yeni Instagram yorumlarını kart olarak getiririm. Kartta yorumun türü ve uygulamadaki bilgilerden hazırladığım <b>cevap taslağı</b> olur.

<b>✅ Gönder</b> → taslağı cevap olarak gönderirim
<b>❌ Cevaplama</b> → yorumu cevapsız bırakırım
✏️ <b>Kendi cevabın:</b> kartı <b>yanıtla</b>, yazdığını gönderirim

⚠️ Taslakta uygulamada olmayan bir rakam geçerse uyarırım.

🤖 <b>Otomatik teşekkür</b> (sadece "teşekkürler 🙏" gibi bilgi içermeyen yorumlar):
<code>/otoyorum ac</code> · <code>/otoyorum kapat</code>`,
  },
  trend: {
    title: "📈 Trend",
    text: `<b>📈 Trend avcısı</b>

Her akşam <b>20:00</b>'de benzer hesaplara bakarım. Bir gönderi o hesabın ortalamasının <b>2,5 katı</b> ilgi gördüyse sana kart gönderirim: konusu, neden tuttuğu ve <b>Engelsiz Club için uyarlama fikri</b>.

<b>💡 Fikir kutusuna at</b> → fikri listene eklerim.

📋 <b>Takip listesi:</b> alttaki <b>📈 Trend listesi</b> düğmesi (ya da /trend)
➕ <code>/trendekle kullaniciadi</code>
➖ <code>/trendsil kullaniciadi</code>`,
  },
  mevzuat: {
    title: "📜 Mevzuat",
    text: `<b>📜 Mevzuat bekçisi</b>

Her sabah <b>07:30</b>'da Resmî Gazete'yi ve Aile ve Sosyal Hizmetler Bakanlığı duyurularını tararım. Engelli haklarını ilgilendiren bir şey varsa yazarım:
ne değişti · kimleri etkiler · yürürlük · uygulamada güncellenecek bölüm · içerik fikri · resmî link

Bir şey yoksa mesaj atmam.
⚠️ Rakamları paylaşmadan önce resmî metinden kontrol et.

Senin bir şey yapmana gerek yok, kendiliğinden çalışır.`,
  },
  komut: {
    title: "⌨️ Tüm komutlar",
    text: `<b>⌨️ Tüm komutlar</b>

/fikirler → bekleyen fikirlerin
/trend → trend avcısının takip ettiği hesaplar
<code>/trendekle kullaniciadi</code> → hesap ekle
<code>/trendsil kullaniciadi</code> → hesap çıkar
<code>/otoyorum ac</code> / <code>/otoyorum kapat</code> → teşekkür yorumlarına otomatik cevap
/yardim → bu rehber

Komut yazmana gerek yok: link, yazı ya da fotoğraf atman yeterli, gerisini ben sorarım.`,
  },
};

const GUIDE_INTRO = `📖 <b>Engelsiz Admin nasıl çalışır?</b>

Bana sadece <b>link</b>, <b>yazı</b> ya da <b>fotoğraf</b> at; ne yapacağımı sorarım. Gerisi kendiliğinden çalışır ve hiçbir şey senin onayın olmadan yayınlanmaz.

Bir konuya dokun, nasıl çalıştığını anlatayım 👇`;

function guideKeyboard() {
  const k = Object.entries(GUIDE).map(([key, g]) => ({ text: g.title, callback_data: `help:${key}` }));
  const rows: Any[] = [];
  for (let i = 0; i < k.length; i += 2) rows.push(k.slice(i, i + 2));
  return { inline_keyboard: rows };
}

async function sendGuide() {
  await send(GUIDE_INTRO, { reply_markup: guideKeyboard() });
}

async function handleUpdate(up: Any) {
  if (up.callback_query) {
    const cq = up.callback_query;
    if (!ADMIN_CHAT_ID || String(cq.message?.chat?.id) !== ADMIN_CHAT_ID) return;
    const [act, idStr] = String(cq.data ?? "").split(":");
    const id = Number(idStr);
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
    if (act === "tridea") {
      await botCall("trend-bot", { action: "callback", cq });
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

  const text = String(msg.text ?? "").trim();

  // Yorum kartına yanıt: admin kendi cevabını yazdı → Instagram'a gönder
  const yorumId = String(msg.reply_to_message?.text ?? "").match(/Yorum #(\d+)/)?.[1];
  if (yorumId && text) {
    await botCall("comment-bot", { action: "custom", id: Number(yorumId), text });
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

  if (text === "📖 Nasıl çalışır?" || text.startsWith("/yardim") || text.startsWith("/help")) {
    await sendGuide();
    return;
  }
  if (text === "💡 Fikirlerim") {
    await listIdeas();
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

// ---------------------------------------------------------------- Story botu köprüsü

const STORY_KEY = TOKEN
  ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("engelsiz-story:" + TOKEN)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48)
  : "";

async function storyCall(body: Record<string, unknown>) {
  await botCall("story-bot", body);
}

async function botCall(fn: string, body: Record<string, unknown>) {
  try {
    const r = await fetch(`${SUPABASE_URL}/functions/v1/${fn}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-story-key": STORY_KEY },
      body: JSON.stringify(body),
    });
    if (!r.ok) console.error(fn, r.status, (await r.text()).slice(0, 300));
  } catch (e) {
    console.error(fn, String(e));
  }
}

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
      inline_keyboard: data.map((d: Any) => [
        { text: `✅ #${d.id} kullandım`, callback_data: `iuse:${d.id}` },
        { text: `🗑 #${d.id} sil`, callback_data: `idel:${d.id}` },
      ]),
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

// ---------------------------------------------------------------- Giriş noktası

/** Yalnız service role anahtarı geçer (eski JWT ya da yeni sb_secret biçimi). */
async function isServiceCaller(req: Request): Promise<boolean> {
  const auth = req.headers.get("Authorization") ?? "";
  const key = auth.replace(/^Bearer\s+/i, "").trim();
  if (!key) return false;
  if (SERVICE_KEY && key === SERVICE_KEY) return true;
  try {
    const c = createClient(SUPABASE_URL, key, { auth: { persistSession: false } });
    const { error } = await c.auth.admin.listUsers({ page: 1, perPage: 1 });
    return !error;
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  const url = new URL(req.url);

  // Bir kerelik kurulum
  const setup = url.searchParams.get("setup");
  if (setup !== null) {
    if (!HOOK_SECRET || setup !== HOOK_SECRET) return json(403, { ok: false });
    const pending = await tg("getUpdates", { timeout: 0 });
    const chats = [...new Map(
      (pending?.result ?? []).map((u: Any) => {
        const c = u.message?.chat ?? u.callback_query?.message?.chat ?? {};
        return [String(c.id), { id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(" "), username: c.username }];
      }),
    ).values()];
    const hook = await tg("setWebhook", {
      url: `${SUPABASE_URL}/functions/v1/admin-bot`,
      secret_token: HOOK_SECRET,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: true,
    });
    await tg("setMyCommands", { commands: [{ command: "yardim", description: "Bot neler yapar?" }] });
    return json(200, { ok: !!hook?.ok, chats, webhook: hook });
  }

  if (req.method !== "POST") return json(405, { ok: false });

  // Telegram webhook
  const tgSecret = req.headers.get("x-telegram-bot-api-secret-token");
  if (tgSecret !== null) {
    if (!HOOK_SECRET || tgSecret !== HOOK_SECRET) return json(403, { ok: false });
    const update = await req.json().catch(() => null);
    if (update) {
      // Telegram'a hemen 200 dön; iş arka planda sürsün (yoksa tekrar gönderir).
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      const job = handleUpdate(update).catch((e) => console.error("update", e));
      if (rt?.waitUntil) rt.waitUntil(job);
      else await job;
    }
    return json(200, { ok: true });
  }

  // İç çağrı (GitHub Actions): { action: "notify", text }
  if (!(await isServiceCaller(req))) return json(401, { ok: false });
  const body = await req.json().catch(() => ({}));
  if (body?.action === "notify" && body.text) {
    if (!ADMIN_CHAT_ID) return json(500, { ok: false, error: "ADMIN_CHAT_ID yok" });
    const r = await send(String(body.text));
    return json(200, { ok: !!r?.ok });
  }
  return json(400, { ok: false, error: "bilinmeyen istek" });
});
