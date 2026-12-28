// Ortam ayarları (değerler Supabase Secrets'tan gelir).
const TOKEN = (Deno.env.get("ADMIN_BOT_TOKEN") ?? "").trim();
/** Botlar arası çağrı anahtarı (bot token'ından türetilir). */
export const KEY = TOKEN
  ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("engelsiz-story:" + TOKEN)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48)
  : "";
