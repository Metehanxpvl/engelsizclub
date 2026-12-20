// Fotoğraf yükleme, diğer botlara köprü ve iç çağrı yetkisi.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
import { TOKEN, SUPABASE_URL, SERVICE_KEY, type Any, tg } from "./core.ts";

export async function uploadTelegramPhoto(photo: Any[], draftId: number): Promise<string> {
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

export const STORY_KEY = TOKEN
  ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("engelsiz-story:" + TOKEN)))]
    .map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 48)
  : "";

export async function storyCall(body: Record<string, unknown>) {
  await botCall("story-bot", body);
}

export async function botCall(fn: string, body: Record<string, unknown>) {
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

/** Yalnız service role anahtarı geçer (eski JWT ya da yeni sb_secret biçimi). */
export async function isServiceCaller(req: Request): Promise<boolean> {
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

