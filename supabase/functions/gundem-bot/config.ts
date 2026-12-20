// Ortam ayarları (değerler Supabase Secrets'tan gelir).
const env = (k: string) => (Deno.env.get(k) ?? "").trim();
export const TOKEN = env("ADMIN_BOT_TOKEN");
export const IG_TOKEN = env("IG_ACCESS_TOKEN");
export const IG_USER_ID = env("IG_USER_ID") || "17841439488944164";
export const ADMIN_CHAT_ID = env("ADMIN_CHAT_ID") || "5578986711";
export const GEMINI_KEY = env("GEMINI_API_KEY") || env("AI_API_KEY");
export const SUPABASE_URL = env("SUPABASE_URL").replace(/\/$/, "");
export const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
/** Botlar arası çağrı anahtarı (bot token'ından türetilir). */
export const KEY = TOKEN
  ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("engelsiz-story:" + TOKEN)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48)
  : "";

