// Uygulamanın bilgi bankası (Hak Sorgulama + Destek Sorgulama). idea-bot'taki okuyucunun aynısı.
import { db, type Any } from "./ortak.ts";
import type { Web } from "./research.ts";
import { guvenlik, temizle } from "./mevzuat.ts";

export async function knowledge() {
  const [{ data: rights, error: e1 }, { data: urunler, error: e2 }] = await Promise.all([
    db().from("app_rights")
      .select("id,title,amount,description,min_rate,max_age,income_limit,steps,where_text,dosya")
      .eq("active", true).order("sort_order"),
    db().from("destek_sorgu_urunler")
      .select("id,category,name,sut_price,renew_months,sut_year")
      .eq("is_active", true).order("category_sort").order("sort_order"),
  ]);
  if (e1 || e2) throw new Error("Bilgi bankası okunamadı");
  const guv = await guvenlik(db());
  const sources: Record<string, string> = {};
  const facts: Record<string, string> = {};
  for (const r of rights ?? []) {
    const id = `hak:${r.id}`;
    sources[id] = r.where_text || "Engelsiz Club Hak Sorgulama";
    const cond = [r.min_rate ? `en az %${r.min_rate} rapor` : "", r.max_age ? `${r.max_age} yaş altı` : "", r.income_limit ? "gelir şartı var" : ""]
      .filter(Boolean).join(", ");
    const dosya = r.dosya && Object.keys(r.dosya).length ? ` Ayrıntı: ${JSON.stringify(r.dosya).slice(0, 3000)}` : "";
    facts[id] = `${r.title} — ${r.amount ?? ""}${cond ? ` (${cond})` : ""}. ${String(r.description ?? "").replace(/\s+/g, " ").slice(0, 1500)} ` +
      `Adımlar: ${Array.isArray(r.steps) ? r.steps.join(" / ") : ""} Nereden: ${r.where_text ?? ""}${dosya}`;
  }
  for (const u of urunler ?? []) {
    const id = `urun:${u.id}`;
    sources[id] = `SGK SUT ${u.sut_year ?? ""}`.trim();
    facts[id] = `${u.category} / ${u.name}: SUT ${u.sut_price ?? "?"} TL${u.renew_months ? `, ${u.renew_months} ayda bir yenilenir` : ""}${u.sut_year ? ` (SUT ${u.sut_year})` : ""}`;
  }
  // Ek bilgi bankası (idea-bot ile aynı kayıtlar). Okunamazsa uygulama kayıtlarıyla devam eder.
  const { data: ek } = await db().from("bot_bilgi_bankasi").select("id,baslik,metin,kaynak,kaynak_tarihi").eq("aktif", true).order("id");
  for (const b of ek ?? []) {
    const id = `bilgi:${b.id}`;
    sources[id] = b.kaynak;
    facts[id] = `${b.baslik}${b.kaynak_tarihi ? ` (kaynak tarihi ${b.kaynak_tarihi})` : ""}: ${String(b.metin ?? "").replace(/\s+/g, " ").slice(0, 4000)}`;
  }
  // Süresi dolan tutarlar silinir, dayandığı madde değişen kayıtlar hiç kullanılmaz.
  for (const id of Object.keys(facts)) {
    const t = temizle(guv, id, facts[id]);
    if (t === null) delete facts[id]; else facts[id] = t;
  }
  return { sources, facts, guv, text: Object.entries(facts).map(([k, v]) => `[${k}] ${v}`).join("\n") };
}

export function addWeb(kb: Any, web: Web[]) {
  for (const w of web) {
    kb.sources[w.id] = w.url ? new URL(w.url).hostname.replace(/^www\./, "") : "";
    kb.facts[w.id] = w.text;
    kb.text += `\n[${w.id}] ${w.url ? `RESMÎ SAYFA "${w.title}" (${w.date ? `yayın tarihi ${w.date}` : "tarihsiz"})` : "ADMİNİN VERDİĞİ METİN"}: ${w.text}`;
  }
  return kb;
}
export const nums = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/\.(?=\d{3}\b)/g, ""));

