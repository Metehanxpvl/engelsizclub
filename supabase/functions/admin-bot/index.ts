// Engelsiz Admin — yalnız adminin kullandığı Telegram botu (giriş noktası).
//
// handlers.ts  mesaj/düğme işleyicileri (link → haber, fikir kutusu, yönlendirme)
// guide.ts     alt menü ve "Nasıl çalışır?" metinleri
// io.ts        fotoğraf yükleme, diğer botlara köprü
// Yeni düğmelerin (raporlar, konu fırsatları, davet) işi menu-bot fonksiyonunda.
//
// Secrets: ADMIN_BOT_TOKEN, (isteğe bağlı) ADMIN_BOT_WEBHOOK_SECRET, ADMIN_CHAT_ID,
//          GEMINI_API_KEY, R2_*
//
// Deploy (JWT kapalı: Telegram JWT göndermez, kendi doğrulamamız var):
//   npx supabase functions deploy admin-bot --no-verify-jwt --project-ref qycrkqwqrysypvqaipqn
//
// Kurulum (bir kez): GET ?setup=<ADMIN_BOT_WEBHOOK_SECRET>

import { HOOK_SECRET, ADMIN_CHAT_ID, SUPABASE_URL, type Any, json, tg, send } from "./core.ts";
import { isServiceCaller, STORY_KEY } from "./io.ts";
import { handleUpdate, processLink } from "./handlers.ts";
import { kilitAl } from "./sayac.ts";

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
    // Telegram aynı güncellemeyi tekrar gönderirse ikinci kez işlenmez.
    if (update?.update_id && !(await kilitAl(`u:${update.update_id}`, 600))) return json(200, { ok: true });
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

  // Botlar arası çağrı (x-story-key): { action: "haber_link", url } → link → haber taslağı (yayınlanmaz)
  const storyKey = req.headers.get("x-story-key");
  if (storyKey !== null) {
    if (!STORY_KEY || storyKey !== STORY_KEY) return json(403, { ok: false });
    const b = await req.json().catch(() => ({}));
    if (b?.action === "haber_link" && /^https?:\/\//i.test(String(b.url ?? ""))) {
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      const job = processLink(String(b.url)).catch((e) => console.error("haber_link", e));
      if (rt?.waitUntil) rt.waitUntil(job);
      else await job;
      return json(200, { ok: true });
    }
    return json(400, { ok: false, error: "bilinmeyen istek" });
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

