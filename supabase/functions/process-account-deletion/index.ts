// Hesap silme talebini işler: kullanıcı verileri + R2/Storage + auth.users
// Deploy: supabase functions deploy process-account-deletion
//
// Body (admin): { request_id: uuid }
// Body (cron):  { mode: "cron_expired" } + x-cron-secret / service role

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";

const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ADMIN_EMAILS = new Set(["sakir.caykara@gmail.com"]);
const CRON_SECRET_DEFAULT = "engelsizclub-account-deletion-cron";

type StepLog = {
  step: string;
  ok: boolean;
  detail?: string;
  count?: number;
};

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function logStep(logs: StepLog[], step: string, ok: boolean, detail?: string, count?: number) {
  const entry: StepLog = { step, ok, detail, count };
  logs.push(entry);
  console.log(`[process-account-deletion] ${ok ? "OK" : "FAIL"} ${step}${detail ? ` — ${detail}` : ""}${count != null ? ` (${count})` : ""}`);
}

async function deleteByOwnerId(
  admin: SupabaseClient,
  table: string,
  column: string,
  userId: string,
  logs: StepLog[],
) {
  const { error, count } = await admin
    .from(table)
    .delete({ count: "exact" })
    .eq(column, userId);
  if (error) {
    // Tablo yoksa / kolon yoksa devam (şema drift)
    if (/does not exist|schema cache|Could not find/i.test(error.message)) {
      logStep(logs, `db:${table}`, true, `atlandı: ${error.message}`, 0);
      return;
    }
    throw new Error(`${table}: ${error.message}`);
  }
  logStep(logs, `db:${table}`, true, undefined, count ?? undefined);
}

async function deleteByEmail(
  admin: SupabaseClient,
  table: string,
  column: string,
  email: string,
  logs: StepLog[],
) {
  const { error, count } = await admin
    .from(table)
    .delete({ count: "exact" })
    .ilike(column, email);
  if (error) {
    if (/does not exist|schema cache|Could not find/i.test(error.message)) {
      logStep(logs, `db:${table}:${column}`, true, `atlandı: ${error.message}`, 0);
      return;
    }
    throw new Error(`${table}.${column}: ${error.message}`);
  }
  logStep(logs, `db:${table}:${column}`, true, undefined, count ?? undefined);
}

async function collectR2Keys(
  admin: SupabaseClient,
  userId: string,
  email: string,
): Promise<string[]> {
  const keys = new Set<string>();
  const addUrl = (raw: unknown) => {
    const s = String(raw ?? "").trim();
    if (!s) return;
    try {
      const u = new URL(s);
      const path = u.pathname.replace(/^\/+/, "");
      if (path) keys.add(path);
      const qKey = u.searchParams.get("key");
      if (qKey) keys.add(qKey);
    } catch {
      if (!s.includes("://") && s.includes("/")) keys.add(s.replace(/^\/+/, ""));
    }
  };

  // place_photos.object_key
  try {
    const { data } = await admin
      .from("place_photos")
      .select("object_key, photo_url, thumbnail_url")
      .or(`owner_id.eq.${userId},owner_email.ilike.${email}`);
    for (const row of data ?? []) {
      if (row.object_key) keys.add(String(row.object_key));
      addUrl(row.photo_url);
      addUrl(row.thumbnail_url);
    }
  } catch (_) { /* ignore */ }

  // user_profiles.photo_data
  try {
    const { data } = await admin
      .from("user_profiles")
      .select("photo_data")
      .eq("owner_id", userId)
      .maybeSingle();
    addUrl(data?.photo_data);
  } catch (_) { /* ignore */ }

  // ilanlar.photos jsonb
  try {
    const { data } = await admin
      .from("ilanlar")
      .select("photos")
      .or(`owner_id.eq.${userId},owner_email.ilike.${email}`);
    for (const row of data ?? []) {
      const photos = row.photos;
      if (Array.isArray(photos)) {
        for (const p of photos) {
          if (typeof p === "string") addUrl(p);
          else if (p && typeof p === "object") {
            addUrl((p as Record<string, unknown>).url);
            addUrl((p as Record<string, unknown>).data);
            addUrl((p as Record<string, unknown>).dataUrl);
          }
        }
      }
    }
  } catch (_) { /* ignore */ }

  // forum_posts.photos
  try {
    const { data } = await admin
      .from("forum_posts")
      .select("photos")
      .or(`owner_id.eq.${userId},owner_email.ilike.${email}`);
    for (const row of data ?? []) {
      if (Array.isArray(row.photos)) {
        for (const p of row.photos) addUrl(p);
      }
    }
  } catch (_) { /* ignore */ }

  // expert photo_url
  for (const table of ["expert_profiles", "uzman_kosesi_profiles", "expert_kurum_is_ilanlari"]) {
    try {
      const { data } = await admin.from(table).select("photo_url").eq("owner_id", userId);
      for (const row of data ?? []) addUrl(row.photo_url);
    } catch (_) { /* ignore */ }
  }

  try {
    const { data } = await admin
      .from("expert_profile_files")
      .select("file_url")
      .eq("owner_id", userId);
    for (const row of data ?? []) addUrl(row.file_url);
  } catch (_) { /* ignore */ }

  return [...keys];
}

async function deleteR2PrefixAndKeys(
  keys: string[],
  userId: string,
  logs: StepLog[],
) {
  const accessKeyId = Deno.env.get("R2_ACCESS_KEY_ID") ?? "";
  const secretAccessKey = Deno.env.get("R2_SECRET_ACCESS_KEY") ?? "";
  const bucket = Deno.env.get("R2_BUCKET_NAME") ?? "engelsizclub-ilanlar";
  const accountId = Deno.env.get("R2_ACCOUNT_ID") ?? "";

  if (!accessKeyId || !secretAccessKey || !accountId) {
    logStep(logs, "r2", true, "R2 secrets yok — atlandı");
    return;
  }

  const aws = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: "s3",
    region: "auto",
  });
  const endpoint = `https://${accountId}.r2.cloudflarestorage.com`;
  const toDelete = new Set(keys.filter((k) => k && !k.endsWith("/")));

  // Prefix list: ilanlar/{userId}/
  const prefix = `ilanlar/${userId}/`;
  try {
    let continuation: string | undefined;
    do {
      const params = new URLSearchParams({
        "list-type": "2",
        prefix,
        "max-keys": "1000",
      });
      if (continuation) params.set("continuation-token", continuation);
      const listUrl = `${endpoint}/${bucket}?${params.toString()}`;
      const listRes = await aws.fetch(listUrl, { method: "GET" });
      const xml = await listRes.text();
      if (!listRes.ok) {
        throw new Error(`ListObjects ${listRes.status}: ${xml.slice(0, 200)}`);
      }
      for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) {
        toDelete.add(m[1]);
      }
      const next = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/);
      continuation = next?.[1];
      const truncated = /<IsTruncated>true<\/IsTruncated>/i.test(xml);
      if (!truncated) continuation = undefined;
    } while (continuation);
  } catch (e) {
    logStep(logs, "r2:list", false, String(e));
    throw e;
  }

  let deleted = 0;
  for (const key of toDelete) {
    // Sadece bizim bucket path'lerimiz
    if (
      !key.startsWith(`ilanlar/${userId}/`) &&
      !key.startsWith("map-photos/") &&
      !key.startsWith("product-labels/") &&
      !keys.includes(key)
    ) {
      continue;
    }
    const delUrl = `${endpoint}/${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;
    const delRes = await aws.fetch(delUrl, { method: "DELETE" });
    if (delRes.status >= 300 && delRes.status !== 404) {
      const body = await delRes.text();
      throw new Error(`R2 DELETE ${key}: ${delRes.status} ${body.slice(0, 160)}`);
    }
    deleted += 1;
  }
  logStep(logs, "r2:delete", true, undefined, deleted);
}

async function deleteStorageFolder(
  admin: SupabaseClient,
  userId: string,
  logs: StepLog[],
) {
  try {
    const { data: listed, error: listErr } = await admin.storage
      .from("ilan-photos")
      .list(userId, { limit: 1000 });
    if (listErr) {
      logStep(logs, "storage:ilan-photos", true, `atlandı: ${listErr.message}`);
      return;
    }
    const paths = (listed ?? [])
      .map((f) => `${userId}/${f.name}`)
      .filter((p) => p.length > userId.length + 1);
    if (paths.length === 0) {
      logStep(logs, "storage:ilan-photos", true, "boş", 0);
      return;
    }
    const { error } = await admin.storage.from("ilan-photos").remove(paths);
    if (error) throw new Error(error.message);
    logStep(logs, "storage:ilan-photos", true, undefined, paths.length);
  } catch (e) {
    const msg = String(e);
    if (/not found|Bucket not found/i.test(msg)) {
      logStep(logs, "storage:ilan-photos", true, `atlandı: ${msg}`);
      return;
    }
    throw e;
  }
}

async function purgeUserData(
  admin: SupabaseClient,
  userId: string,
  email: string,
  logs: StepLog[],
) {
  const emailLower = email.trim().toLowerCase();

  // Önce medya anahtarlarını topla (satırlar silinmeden)
  const r2Keys = await collectR2Keys(admin, userId, emailLower);
  logStep(logs, "collect:media-keys", true, undefined, r2Keys.length);

  // Sıra: bağımlı satırlar → ana tablolar
  const byOwnerId: Array<[string, string]> = [
    ["forum_likes", "owner_id"],
    ["forum_comment_likes", "owner_id"],
    ["kesfet_likes", "owner_id"],
    ["kesfet_saves", "owner_id"],
    ["kesfet_views", "owner_id"],
    ["kesfet_comments", "owner_id"],
    ["kesfet_reports", "owner_id"],
    ["expert_profile_reviews", "author_id"],
    ["expert_profile_files", "owner_id"],
    ["expert_profile_views", "viewer_id"],
    ["place_photos", "owner_id"],
    ["harita_yer_bildirimleri", "user_id"],
    ["user_push_tokens", "owner_id"],
    ["user_presence", "owner_id"],
    ["kredi_odemeleri", "owner_id"],
    ["cvi_sessions", "owner_id"],
    ["forum_comments", "owner_id"],
    ["forum_posts", "owner_id"],
    ["ilanlar", "owner_id"],
    ["expert_kurum_is_ilanlari", "owner_id"],
    ["expert_profiles", "owner_id"],
    ["uzman_kosesi_profiles", "owner_id"],
    ["sohbet_mesajlari", "sender_id"],
    ["user_profiles", "owner_id"],
  ];

  for (const [table, col] of byOwnerId) {
    await deleteByOwnerId(admin, table, col, userId, logs);
  }

  // e-posta ile kalanlar
  const byEmail: Array<[string, string]> = [
    ["forum_post_follows", "owner_email"],
    ["forum_topic_follows", "owner_email"],
    ["bildirimler", "owner_email"],
    ["bildirimler", "actor_email"],
    ["sohbet_mesajlari", "sender_email"],
    ["sohbet_mesajlari", "receiver_email"],
    ["user_blocks", "blocker_email"],
    ["user_blocks", "blocked_email"],
    ["user_reports", "reporter_email"],
    ["user_reports", "target_email"],
    ["ilanlar", "owner_email"],
    ["forum_posts", "owner_email"],
    ["forum_comments", "owner_email"],
    ["user_push_tokens", "owner_email"],
    ["user_presence", "owner_email"],
    ["place_photos", "owner_email"],
    ["harita_yer_bildirimleri", "user_email"],
    ["section_editors", "email"],
    ["kampanya_uye_kodlari", "owner_email"],
    ["etkinlik_katilimlar", "owner_email"],
    ["etkinlikler", "created_by"],
    ["gorusler", "owner_email"],
  ];

  for (const [table, col] of byEmail) {
    await deleteByEmail(admin, table, col, emailLower, logs);
  }

  // expert reviews where user is the expert
  try {
    const { error, count } = await admin
      .from("expert_profile_reviews")
      .delete({ count: "exact" })
      .eq("expert_owner_id", userId);
    if (error && !/does not exist|schema cache/i.test(error.message)) {
      throw new Error(`expert_profile_reviews.expert_owner_id: ${error.message}`);
    }
    logStep(logs, "db:expert_profile_reviews:expert", true, error?.message, count ?? undefined);
  } catch (e) {
    if (!/does not exist|schema cache/i.test(String(e))) throw e;
    logStep(logs, "db:expert_profile_reviews:expert", true, `atlandı: ${e}`);
  }

  await deleteR2PrefixAndKeys(r2Keys, userId, logs);
  await deleteStorageFolder(admin, userId, logs);
}

async function processOneRequest(
  admin: SupabaseClient,
  requestId: string,
  processedBy: string | null,
  adminNote: string | null,
  logs: StepLog[],
) {
  const { data: req, error: reqErr } = await admin
    .from("account_deletion_requests")
    .select("*")
    .eq("id", requestId)
    .maybeSingle();

  if (reqErr) throw new Error(`Talep okunamadı: ${reqErr.message}`);
  if (!req) throw new Error("Talep bulunamadı.");
  if (req.status !== "pending") {
    throw new Error(`Talep durumu pending değil (${req.status}).`);
  }

  const userId = String(req.user_id ?? "").trim();
  const email = String(req.user_email ?? "").trim().toLowerCase();
  if (!userId) throw new Error("Talepte user_id yok.");
  if (!email) throw new Error("Talepte user_email yok.");

  logStep(logs, "load:request", true, `${email} / ${userId}`);

  await purgeUserData(admin, userId, email, logs);

  const { error: delAuthErr } = await admin.auth.admin.deleteUser(userId);
  if (delAuthErr) {
    throw new Error(`auth.deleteUser: ${delAuthErr.message}`);
  }
  logStep(logs, "auth:deleteUser", true);

  const { error: updErr } = await admin
    .from("account_deletion_requests")
    .update({
      status: "approved",
      processed_at: new Date().toISOString(),
      processed_by: processedBy,
      admin_note: adminNote ?? req.admin_note ?? "",
      user_id: null,
    })
    .eq("id", requestId)
    .eq("status", "pending");

  if (updErr) throw new Error(`Talep güncellenemedi: ${updErr.message}`);
  logStep(logs, "request:approved", true);
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json(405, { error: "POST gerekli." });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json(500, { error: "Supabase env eksik." });
  }

  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const mode = String(body.mode ?? "").trim();
  const requestId = String(body.request_id ?? "").trim();
  const authHeader = req.headers.get("Authorization") ?? "";
  const cronHeader = req.headers.get("x-cron-secret") ?? "";
  const cronSecret = Deno.env.get("ACCOUNT_DELETION_CRON_SECRET") ?? CRON_SECRET_DEFAULT;
  const isServiceBearer = authHeader === `Bearer ${serviceKey}`;
  const isCron =
    mode === "cron_expired" &&
    (cronHeader === cronSecret || isServiceBearer);

  const admin = createClient(supabaseUrl, serviceKey);
  const logs: StepLog[] = [];

  try {
    if (isCron) {
      logStep(logs, "auth:cron", true);
      const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const { data: expired, error } = await admin
        .from("account_deletion_requests")
        .select("id")
        .eq("status", "pending")
        .lt("created_at", cutoff)
        .limit(50);
      if (error) throw new Error(error.message);

      const results: unknown[] = [];
      for (const row of expired ?? []) {
        const stepLogs: StepLog[] = [];
        try {
          await processOneRequest(
            admin,
            String(row.id),
            null,
            "otomatik - 30 gün",
            stepLogs,
          );
          results.push({ id: row.id, ok: true, steps: stepLogs });
        } catch (e) {
          results.push({ id: row.id, ok: false, error: String(e), steps: stepLogs });
        }
      }
      return json(200, {
        ok: true,
        mode: "cron_expired",
        processed: results.length,
        results,
        steps: logs,
      });
    }

    // Admin JWT yolu
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData.user) {
      return json(401, { error: "Giriş gerekli.", steps: logs });
    }
    const email = (userData.user.email ?? "").trim().toLowerCase();
    if (!ADMIN_EMAILS.has(email)) {
      return json(403, { error: "Yalnızca admin.", steps: logs });
    }
    logStep(logs, "auth:admin", true, email);

    if (!requestId) {
      return json(400, { error: "request_id gerekli.", steps: logs });
    }

    await processOneRequest(admin, requestId, email, null, logs);
    return json(200, { ok: true, request_id: requestId, steps: logs });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    logStep(logs, "fatal", false, msg);
    return json(500, {
      ok: false,
      error: msg,
      steps: logs,
    });
  }
});
