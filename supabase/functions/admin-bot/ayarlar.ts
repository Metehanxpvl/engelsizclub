// ⚙️ Ayarlar: modül aç/kapa, aylık yapay zekâ sınırı, kotası dolan modeller, engellenen tekrarlar.
// Ayarlar bot_state.ai_ayar içinde tutulur (sayac.ts okur). Düğme verisi "ay:" ile başlar.
import { ADMIN_CHAT_ID, db, type Any, tg, esc, send } from "./core.ts";
import { AI_VARSAYILAN } from "./sayac.ts";

/** Kapatılabilen modüller: ad = sayac.ts'e verilen ad, bot = düğmeleri karşılayan fonksiyon. */
export const MODULLER: { ad: string; etiket: string; bot: string }[] = [
  { ad: "radar", etiket: "🚀 Gündem Radarı · Bilim", bot: "radar-bot" },
  { ad: "gundem-bot", etiket: "🧠 Aile Gündemi · Boşluk · Dünya", bot: "gundem-bot" },
  { ad: "populer-bot", etiket: "📡 Popüler Konular", bot: "populer-bot" },
  { ad: "idea-bot", etiket: "🎨 Karusel/görsel taslağı", bot: "idea-bot" },
  { ad: "reels-bot", etiket: "🎬 Reels senaryosu", bot: "reels-bot" },
  { ad: "app-bot", etiket: "📱 Uygulama içeriği", bot: "app-bot" },
  { ad: "hafiza-bot", etiket: "🧠 Hafıza · Rakip · Takvim", bot: "hafiza-bot" },
  { ad: "menu-bot", etiket: "📊 Raporlar · Fırsat · Davet", bot: "menu-bot" },
  { ad: "comment-bot", etiket: "💬 Yorum asistanı", bot: "comment-bot" },
  { ad: "story-bot", etiket: "📸 Story taslakları", bot: "story-bot" },
  { ad: "trend-bot", etiket: "📈 Trend avcısı", bot: "trend-bot" },
  { ad: "mevzuat-bot", etiket: "📜 Mevzuat bekçisi", bot: "mevzuat-bot" },
  { ad: "dogruluk-bot", etiket: "🛡️ Doğruluk Kontrolü", bot: "dogruluk-bot" },
];

async function ayarOku(): Promise<typeof AI_VARSAYILAN> {
  const { data } = await db().from("bot_state").select("value").eq("key", "ai_ayar").maybeSingle();
  const a = { ...AI_VARSAYILAN, ...(data?.value ?? {}) };
  if (!Array.isArray(a.kapali)) a.kapali = [];
  return a;
}
async function ayarYaz(a: typeof AI_VARSAYILAN) {
  await db().from("bot_state").upsert({ key: "ai_ayar", value: a, updated_at: new Date().toISOString() });
}

/** Bu düğmeyi karşılayan bot kapalıysa adını döndürür. */
export async function kapaliMi(bot: string): Promise<string | null> {
  const m = MODULLER.find((x) => x.bot === bot);
  if (!m) return null;
  const a = await ayarOku();
  return a.kapali.includes(m.ad) ? m.etiket : null;
}

const trGun = () => new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
const sayi = (v: number) => new Intl.NumberFormat("tr-TR").format(v);
const saat = (ms: number) => new Date(ms + 3 * 3600_000).toISOString().slice(11, 16);

async function metin(): Promise<{ text: string; reply_markup: Any }> {
  const a = await ayarOku();
  const gun = trGun();
  const [{ data: u }, { data: k }, { data: s }] = await Promise.all([
    db().from("ai_usage").select("day,calls,fail").gte("day", gun.slice(0, 8) + "01"),
    db().from("bot_state").select("value").eq("key", "ai_kota").maybeSingle(),
    db().from("bot_kilit").select("tekrar").eq("key", `sayac:${gun}`).maybeSingle(),
  ]);
  const bugun = (u ?? []).filter((x: Any) => x.day === gun).reduce((t: number, x: Any) => t + x.calls, 0);
  const ay = (u ?? []).reduce((t: number, x: Any) => t + x.calls, 0);
  const now = Date.now();
  const dolu = Object.entries((k?.value ?? {}) as Record<string, number>).filter(([, t]) => Number(t) > now);

  const text = `⚙️ <b>Ayarlar</b>

🧮 <b>Yapay zekâ</b> (gerçek sayaç)
Bugün: <b>${sayi(bugun)} / ${sayi(a.gunluk)}</b> · Bu ay: <b>${sayi(ay)} / ${sayi(a.aylik)}</b>
Sınır dolunca yapay zekâlı işler durur, sana haber verilir.

🚦 <b>Kotası dolan modeller</b> (boşuna denenmez)
${dolu.length ? dolu.map(([m, t]) => `• ${esc(m)} → ${saat(Number(t))}'e kadar`).join("\n") : "• yok"}

🛡 Bugün engellenen tekrar basış: <b>${sayi(Number(s?.tekrar ?? 0))}</b>

<b>Modüller</b> (🟢 açık · 🔴 kapalı) — dokun, değiştir:`;

  const rows: Any[] = [];
  for (let i = 0; i < MODULLER.length; i += 2) {
    rows.push(MODULLER.slice(i, i + 2).map((m) => ({
      text: `${a.kapali.includes(m.ad) ? "🔴" : "🟢"} ${m.etiket}`.slice(0, 60),
      callback_data: `ay:m:${m.ad}`,
    })));
  }
  rows.push([
    { text: "➖ Aylık 1000", callback_data: "ay:a:-1000" },
    { text: "➕ Aylık 1000", callback_data: "ay:a:1000" },
  ]);
  rows.push([{ text: "🔄 Yenile", callback_data: "ay:r" }]);
  return { text, reply_markup: { inline_keyboard: rows } };
}

export async function ayarlarGoster() {
  const m = await metin();
  await send(m.text, { reply_markup: m.reply_markup });
}

export async function ayarlarCallback(cq: Any) {
  const [, tur, deger] = String(cq.data ?? "").split(":");
  let not = "";
  if (tur === "m" || tur === "a") {
    const a = await ayarOku();
    if (tur === "m") {
      const mod = MODULLER.find((x) => x.ad === deger);
      if (mod) {
        a.kapali = a.kapali.includes(mod.ad) ? a.kapali.filter((x) => x !== mod.ad) : [...a.kapali, mod.ad];
        not = `${mod.etiket} ${a.kapali.includes(mod.ad) ? "kapatıldı" : "açıldı"}`;
      }
    } else {
      a.aylik = Math.min(100_000, Math.max(500, Number(a.aylik) + Number(deger)));
      not = `Aylık sınır: ${sayi(a.aylik)}`;
    }
    await ayarYaz(a);
  }
  await tg("answerCallbackQuery", { callback_query_id: cq.id, text: not || undefined });
  const m = await metin();
  await tg("editMessageText", {
    chat_id: ADMIN_CHAT_ID,
    message_id: cq.message.message_id,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    text: m.text,
    reply_markup: m.reply_markup,
  });
}
