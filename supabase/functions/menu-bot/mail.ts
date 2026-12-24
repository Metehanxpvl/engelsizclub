// Davet maillerini Gmail üzerinden gönderir. Bilgiler yalnız Supabase Secrets'tan okunur.
import nodemailer from "npm:nodemailer@6.9.16";

const user = (Deno.env.get("GMAIL_USER") ?? "").trim();
const pass = (Deno.env.get("GMAIL_APP_PASSWORD") ?? "").replace(/\s+/g, "");

export const mailReady = !!(user && pass);

export async function sendMail(to: string, subject: string, text: string, gorsel = "") {
  const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
  await t.sendMail({ from: { name: "Engelsiz Club", address: user }, to, subject, text, ...(gorsel ? { attachments: [{ filename: "engelsiz-club" + (gorsel.match(/\.(png|jpe?g|webp)(?=$|\?)/i)?.[0] ?? ".jpg"), path: gorsel }] } : {}) });
}

