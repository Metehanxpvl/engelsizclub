// Üretilen görseli R2'ye yükler.
import { AwsClient } from "https://esm.sh/aws4fetch@1.0.20";
const env = (k: string) => (Deno.env.get(k) ?? "").trim();

export async function putPng(png: Uint8Array, key: string): Promise<string> {
  const aws = new AwsClient({
    accessKeyId: env("R2_ACCESS_KEY_ID"), secretAccessKey: env("R2_SECRET_ACCESS_KEY"), service: "s3", region: "auto",
  });
  const put = await aws.fetch(
    `https://${env("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com/${env("R2_BUCKET_NAME") || "engelsizclub-ilanlar"}/${key}`,
    { method: "PUT", headers: { "Content-Type": "image/png", "Content-Length": String(png.byteLength) }, body: png },
  );
  if (!put.ok) throw new Error(`R2 ${put.status}`);
  return `${env("R2_PUBLIC_URL").replace(/\/$/, "")}/${key}`;
}

