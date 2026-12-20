// İçerik kaynakları: bilimsel makale, klinik araştırma, haber, destek/belediye duyurusu, mevzuat, uygulama özelliği.
// Her kaynak okunur, doğrulanabilir künyesi KODLA (yapay zekâsız) çıkarılır. Yapay zekâ yalnız buradaki metni kullanır.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { SERVICE_KEY, SUPABASE_URL } from "./config.ts";
import { readOfficial, isOfficial, type Web } from "./research.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
const db = () => createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const UA = "EngelsizClubContentCollector/1.0 (+https://engelsizclub.com)";
export type Spec = { tip: "bilim" | "haber" | "destek" | "mevzuat" | "uygulama"; id?: number | string; url?: string; title?: string; date?: string; ozellik?: string };
export type Kaynak = {
  key: string; tip: string; baslik: string; tarih: string; url: string; ad: string;
  facts: Web[]; bilgi: string; kunye: [string, string][]; not: string; tamMetin?: boolean; kategori?: string;
};

// ---------------------------------------------------------------- Uygulama özellikleri (yalnız uygulamada gerçekten olanlar)

export const UYGULAMA: Record<string, { ad: string; metin: string }> = {
  hak: { ad: "Hak Sorgulama ve Hak Dosyası", metin: "Hak Sorgulama: kullanıcı birkaç soruyu cevaplar, uygulama kendisine uygun hakları listeler. Her hak için Hak Dosyası: şartlar, gerekli belgeler, nereye başvurulacağı adım adım anlatılır." },
  destek: { ad: "Destek Sorgulama", metin: "Destek Sorgulama: tekerlekli sandalye, ortez gibi medikal ürünlerde SGK'nın ödediği tutarları (SUT fiyat tablosu) ve ürünün nasıl alınacağını gösterir." },
  tani: { ad: "Tanıdan Sonra", metin: "Tanıdan Sonra: tanı alan ailelere hangi doktor bölümlerine ve terapilere yönelmeleri gerektiğini ağaç yapısında gösteren yol haritası. Aile eksik dalları işaretleyebilir, gerekmeyene 'ihtiyacım yok' diyebilir. Teşhis koymaz, tıbbi tavsiye değildir." },
  barkod: { ad: "Barkod ve ürün analizi", metin: "Barkod / Ürün Analizi: ürünün barkodu okutulur, katkı yoğunluğu puanı gösterilir. Ürün ve İlaç sekmeleri vardır." },
  ilac: { ad: "İlaç bilgisi", metin: "İlaç sekmesi: ilaç bilgileri ve TİTCK'nin kamuya açık KÜB/KT (kısa ürün bilgisi ve kullanma talimatı) kaynağına erişim." },
  uzman: { ad: "Uzman Bul", metin: "Uzman Bul: fizyoterapist, ergoterapist, özel eğitim öğretmeni, bakıcı gibi uzmanların profilleri; il ve meslek grubuna göre filtrelenir, üyeler uzmanlarla iletişime geçer." },
  ilan: { ad: "İlanlar ve ikinci el", metin: "İlanlar: ikinci el tekerlekli sandalye, yürüteç, medikal ve eğitim malzemesi, el emeği ürünler. İlan vermek de satın almak da ücretsizdir. Destek arayanlar uzman ve bakıcı arama ilanı da verebilir." },
  kariyer: { ad: "Engelsiz Kariyer", metin: "Engelsiz Kariyer: yalnız engelli bireylere özel kamu ve özel sektör iş ilanlarının güncel listesi. Ayrıca kurumların uzman iş ilanları yayınlanır." },
  harita: { ad: "Engelsiz Haritalar", metin: "Engelsiz Haritalar: kullanıcılar gidebildikleri ve gidemedikleri (erişilebilir ya da erişilemez) yerleri bildirir, başkaları da bunu görür." },
  kampanya: { ad: "Kampanyalar", metin: "Kampanyalar: işletmelerin Engelsiz Club kullanıcılarına özel indirim ve kampanyaları." },
  forum: { ad: "Forum ve topluluk", metin: "Forum: aileler ve bireyler soru sorar, deneyim paylaşır, birbirine destek olur." },
  bilim: { ad: "Bilimsel arama motoru", metin: "Bilimsel arama: PubMed ve ClinicalTrials.gov gibi veri tabanlarında arama yapar, sonuçları Türkçe getirir." },
  etkinlik: { ad: "Etkinlikler ve Gezi Rehberi", metin: "Etkinlikler: illerdeki AVM, kültür-sanat, tiyatro ve çocuk etkinlikleri. Gezi Rehberi de uygulamada yer alır." },
};

// ---------------------------------------------------------------- Okuyucular

const dec = (s: string) => s.replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (m, h, d) => { const c = h ? parseInt(h, 16) : Number(d); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : m; })
  .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const duz = (h: string) => dec(h.replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, " ").replace(/<\/(p|h[1-6]|li|div|tr|sec|title)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "))
  .replace(/[ \t\r]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
const tag = (x: string, t: string) => x.match(new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)<\\/${t}>`, "i"))?.[1] ?? "";
const tr = (d: string) => d ? d.split("-").reverse().join(".") : "";

async function getText(url: string, ms = 20_000) {
  const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xml,application/json" }, redirect: "follow", signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return { body: (await r.text()).slice(0, 2_000_000), url: r.url };
}

const AY: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
function pubDate(x: string) {
  const d = tag(x, "ArticleDate") || tag(tag(x, "JournalIssue"), "PubDate");
  const y = tag(d, "Year"), m = tag(d, "Month"), g = tag(d, "Day");
  const mm = /^\d+$/.test(m) ? m.padStart(2, "0") : AY[m.slice(0, 3).toLowerCase()] ?? "";
  return y ? [y, mm, mm && g ? g.padStart(2, "0") : ""].filter(Boolean).join("-") : (tag(d, "MedlineDate") || "");
}

/** DOI gerçekten kayıtlı mı (doi.org tutamak servisi). */
async function doiVar(doi: string) {
  try {
    const r = await fetch(`https://doi.org/api/handles/${encodeURIComponent(doi)}`, { signal: AbortSignal.timeout(8000) });
    return r.ok && (await r.json())?.responseCode === 1;
  } catch { return false; }
}

async function pubmed(pmid: string) {
  const { body: x } = await getText(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&id=${pmid}&retmode=xml`);
  if (!x.includes("<PubmedArticle")) throw new Error("PubMed kaydı yok");
  const ozet = [...x.matchAll(/<AbstractText\b([^>]*)>([\s\S]*?)<\/AbstractText>/gi)]
    .map((m) => { const l = m[1].match(/Label="([^"]+)"/)?.[1]; return `${l ? l + ": " : ""}${duz(m[2])}`; }).join("\n");
  const yazar = [...tag(x, "AuthorList").matchAll(/<Author\b[\s\S]*?<\/Author>/gi)].map((a) => {
    const s = tag(a[0], "LastName"), i = tag(a[0], "Initials"), c = tag(a[0], "CollectiveName");
    return c ? duz(c) : `${duz(s)} ${i}`.trim();
  }).filter(Boolean);
  const kurum = duz(tag(x, "Affiliation")).replace(/\s*Electronic address:.*$/i, "").slice(0, 200);
  const doi = (x.match(/<ArticleId IdType="doi">([^<]+)<\/ArticleId>/)?.[1] ?? x.match(/<ELocationID EIdType="doi"[^>]*>([^<]+)</)?.[1] ?? "").trim();
  const pmc = x.match(/<ArticleId IdType="pmc">(PMC\d+)<\/ArticleId>/)?.[1] ?? "";
  const turler = [...x.matchAll(/<PublicationType\b[^>]*>([^<]+)</g)].map((m) => m[1]);
  return { baslik: duz(tag(x, "ArticleTitle")), ozet, dergi: duz(tag(tag(x, "Journal"), "Title")), tarih: pubDate(x), yazar, kurum, doi, pmc, turler };
}

/** PMC açık erişim tam metni (varsa). */
async function pmcMetin(pmc: string) {
  try {
    const { body } = await getText(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&id=${pmc.replace("PMC", "")}&retmode=xml`, 25_000);
    const govde = tag(body, "body");
    if (govde.length < 2000) return "";
    return duz(govde.replace(/<xref\b[\s\S]*?<\/xref>/gi, "").replace(/<(table-wrap|fig|ref-list)\b[\s\S]*?<\/\1>/gi, "")).slice(0, 24_000);
  } catch { return ""; }
}

async function klinik(nct: string) {
  const { body } = await getText(`https://clinicaltrials.gov/api/v2/studies/${nct}?format=json`);
  const p = JSON.parse(body)?.protocolSection ?? {};
  const id = p.identificationModule ?? {}, st = p.statusModule ?? {}, ds = p.designModule ?? {}, el = p.eligibilityModule ?? {}, ou = p.outcomesModule ?? {};
  const metin = [
    `Resmî başlık: ${id.officialTitle ?? id.briefTitle ?? ""}`, `Durum: ${st.overallStatus ?? ""}`, `Başlangıç: ${st.startDateStruct?.date ?? ""}`,
    `Çalışma türü: ${ds.studyType ?? ""}`, `Faz: ${(ds.phases ?? []).join(", ") || "belirtilmemiş"}`, `Planlanan/gerçek katılımcı: ${ds.enrollmentInfo?.count ?? "belirtilmemiş"} (${ds.enrollmentInfo?.type ?? ""})`,
    `Hastalık: ${(p.conditionsModule?.conditions ?? []).join(", ")}`, `Müdahale: ${(p.armsInterventionsModule?.interventions ?? []).map((i: Any) => `${i.type}: ${i.name}`).join("; ")}`,
    `Yaş: ${el.minimumAge ?? "?"} - ${el.maximumAge ?? "?"}`, `Kısa açıklama: ${p.descriptionModule?.briefSummary ?? ""}`,
    `Birincil sonuç ölçütü: ${(ou.primaryOutcomes ?? []).map((o: Any) => o.measure).join("; ")}`,
  ].join("\n");
  return { baslik: id.officialTitle ?? id.briefTitle ?? "", sponsor: p.sponsorCollaboratorsModule?.leadSponsor?.name ?? "", tarih: st.studyFirstPostDateStruct?.date ?? st.startDateStruct?.date ?? "", metin: metin.slice(0, 9000), faz: (ds.phases ?? []).join(", ") };
}

/** Haber/duyuru sayfasını okur (Google Haberler yönlendirmesi okunamazsa boş döner). */
async function sayfa(url: string) {
  try {
    if (isOfficial(url)) return (await readOfficial([url]))[0]?.text ?? "";
    const { body, url: son } = await getText(url, 15_000);
    if (/news\.google\./.test(son)) return "";
    const art = body.match(/<article[\s\S]*?<\/article>/i)?.[0];
    const t = duz(art && art.length > 1500 ? art : body.replace(/<head[\s\S]*?<\/head>/i, ""));
    return t.length > 500 ? t.slice(0, 9000) : "";
  } catch { return ""; }
}

const KANIT = `BİLİMSEL DOĞRULUK KURALLARI (zorunlu):
- Hayvan ya da hücre çalışmasını insanlarda kanıtlanmış sonuç gibi anlatma; bunu açıkça söyle.
- Klinik araştırma kaydı bir SONUÇ değildir, devam eden ya da planlanan çalışmadır; onaylanmış tedavi gibi gösterme.
- Faz 1, 2 ve 3'ü ayırt et; Faz 1-2 güvenlik ve doz araştırmasıdır.
- Gözlemsel çalışmadan neden-sonuç çıkarma ("ilişkili bulundu" de, "neden oluyor" deme).
- Küçük örneklemi ve diğer sınırlılıkları belirt. İstatistiksel anlamlılığı klinik fayda gibi sunma.
- Araştırmacıların vardığı sonucu olduğundan güçlü gösterme. Derginin ünü kanıt düzeyi değildir.
- Hiçbir cümle tedavi önerisi olmasın; "doktorunuza danışın" dili kullan.
- Makalede olmayan sayı, katılımcı özelliği, yöntem ya da bulgu YAZMA. Bilgi yoksa o maddeyi atla.`;

export async function oku(s: Spec): Promise<Kaynak> {
  if (s.tip === "bilim") {
    const { data: r } = await db().from("scientific_researches").select("*").eq("id", s.id).maybeSingle();
    if (!r) throw new Error("Araştırma kaydı bulunamadı");
    const canli = r.human_or_animal === "animal" ? "hayvan çalışması" : r.human_or_animal === "human" ? "insan çalışması" : "belirtilmemiş";
    if (r.nct_id) {
      const k = await klinik(r.nct_id);
      const url = `https://clinicaltrials.gov/study/${r.nct_id}`;
      return {
        key: `nct:${r.nct_id}`, tip: "bilim", baslik: k.baslik || r.original_title || r.title, tarih: k.tarih, url, ad: "ClinicalTrials.gov",
        facts: [{ id: "kaynak:1", url, title: k.baslik, date: k.tarih, text: k.metin }],
        bilgi: `KAYNAK TÜRÜ: KLİNİK ARAŞTIRMA KAYDI (sonuç değildir). ${k.faz ? `Faz: ${k.faz}.` : ""}\n${KANIT}`,
        kunye: [["Çalışmanın adı", k.baslik], ["Kayıt", `ClinicalTrials.gov ${r.nct_id}`], ["Sorumlu kurum", k.sponsor], ["Kayıt tarihi", tr(k.tarih)], ["Bağlantı", url]].filter((x) => x[1]) as [string, string][],
        not: "Bu bir klinik araştırma kaydıdır; sonuç ya da onaylı tedavi değildir.", kategori: (r.conditions ?? []).join(","),
      };
    }
    if (!r.pmid) {
      const t = await sayfa(r.source_url);
      const metin = [r.original_title, r.summary, t].filter(Boolean).join("\n").slice(0, 9000);
      return {
        key: `url:${r.source_url}`, tip: "bilim", baslik: r.original_title || r.title, tarih: r.publication_date ?? "", url: r.source_url, ad: r.source_name,
        facts: [{ id: "kaynak:1", url: r.source_url, title: r.original_title || r.title, date: r.publication_date ?? "", text: metin }],
        bilgi: `KAYNAK TÜRÜ: bilimsel yayın (${r.source_name}), ${canli}. ${t ? "Sayfa metni okundu." : "Yalnız özet var."}\n${KANIT}`,
        kunye: [["Makalenin adı", r.original_title || r.title], ["Yayın", r.journal || r.source_name], ["Yayın tarihi", tr(r.publication_date ?? "")], ...(r.doi ? [["DOI", `https://doi.org/${r.doi}`]] : []), ["Kaynak", r.source_url]].filter((x) => x[1]) as [string, string][],
        not: r.human_or_animal === "animal" ? "Hayvan çalışmasıdır; sonuçlar insanlarda kanıtlanmamıştır." : "", kategori: (r.conditions ?? []).join(","),
      };
    }
    const p = await pubmed(r.pmid);
    const tam = p.pmc ? await pmcMetin(p.pmc) : "";
    const doi = p.doi && await doiVar(p.doi) ? p.doi : "";
    const purl = `https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`;
    const yazar = p.yazar.length > 6 ? `${p.yazar.slice(0, 6).join(", ")} ve ark.` : p.yazar.join(", ");
    const hayvan = r.human_or_animal === "animal" || p.turler.some((t) => /animal/i.test(t)) || /\b(mice|mouse|rats?|murine|zebrafish|in vitro|cell line)\b/i.test(`${p.baslik} ${p.ozet.slice(0, 1500)}`);
    return {
      key: `pmid:${r.pmid}`, tip: "bilim", baslik: p.baslik, tarih: p.tarih, url: purl, ad: p.dergi, tamMetin: !!tam,
      facts: [
        { id: "kaynak:1", url: purl, title: p.baslik, date: p.tarih, text: `ÖZET (abstract):\n${p.ozet}`.slice(0, 9000) },
        ...(tam ? [{ id: "kaynak:2", url: `https://pmc.ncbi.nlm.nih.gov/articles/${p.pmc}/`, title: "Tam metin", date: p.tarih, text: tam }] : []),
      ],
      bilgi: `KAYNAK TÜRÜ: bilimsel makale. Yayın türü: ${p.turler.join(", ")}. Çalışma grubu: ${hayvan ? "HAYVAN/HÜCRE çalışması olabilir, insanlara genelleme" : canli}.\n` +
        `${tam ? "Makalenin açık erişim tam metni okundu." : "Tam metne erişilemedi; YALNIZ ÖZET üzerinden çalışıyorsun, bunu bir maddede ya da açıklamada belirt."}\n${KANIT}`,
      kunye: [["Makalenin orijinal adı", p.baslik], ["Yayın", p.dergi], ["Yayın tarihi", tr(p.tarih)], ["Araştırmacılar", yazar], ...(p.kurum ? [["Kurum", p.kurum]] : []),
        ...(doi ? [["DOI", `https://doi.org/${doi}`]] : []), ["PubMed", purl]].filter((x) => x[1]) as [string, string][],
      not: [hayvan ? "Hayvan ya da hücre çalışmasıdır; sonuçlar insanlarda kanıtlanmamıştır." : "", tam ? "" : "Yalnız makale özeti incelendi."].filter(Boolean).join(" "),
      kategori: (r.conditions ?? []).join(","),
    };
  }
  if (s.tip === "haber") {
    const { data: t } = await db().from("content_topics").select("*").eq("id", s.id).maybeSingle();
    if (!t) throw new Error("Konu bulunamadı");
    const sira = [...t.sources].sort((a: Any, b: Any) => Number(/news\.google/.test(a.url)) - Number(/news\.google/.test(b.url)));
    const metinler: Web[] = [];
    for (const k of sira.slice(0, 5)) {
      if (metinler.length >= 2) break;
      const m = await sayfa(k.url);
      if (m) metinler.push({ id: `kaynak:${metinler.length + 1}`, url: k.url, title: `${k.ad}: ${t.title}`, date: k.tarih ?? "", text: m });
    }
    const ana = metinler[0] ? sira.find((k: Any) => k.url === metinler[0].url) : sira[0];
    return {
      key: `konu:${t.id}`, tip: "haber", baslik: t.title, tarih: (t.published_at ?? "").slice(0, 10), url: ana?.url ?? "", ad: ana?.ad ?? "",
      facts: metinler.length ? metinler : [{ id: "kaynak:1", url: ana?.url ?? "", title: t.title, date: t.published_at ?? "", text: `Yalnız başlık okunabildi: ${t.title}. ${t.summary ?? ""}` }],
      bilgi: `KAYNAK TÜRÜ: haber (${t.sources.length} kaynakta geçiyor, doğrulama: ${t.verification}). ${metinler.length ? "" : "Haber metni okunamadı; yalnız başlık var. Başlıkta olmayan hiçbir ayrıntıyı yazma; içerik için yeterli değilse 'yetersiz' alanını doldur."}`,
      kunye: [["Haber", t.title], ["Kaynak", sira.slice(0, 3).map((k: Any) => k.ad).join(", ")], ["Yayın tarihi", tr((t.published_at ?? "").slice(0, 10))], ["Bağlantı", ana?.url ?? ""]].filter((x) => x[1]) as [string, string][],
      not: t.verification === "dogrulanmadi" ? "Resmî kaynakta doğrulanmadı." : "", kategori: t.category,
    };
  }
  if (s.tip === "destek") {
    const { data: u } = await db().from("useful_content").select("*").eq("id", s.id).maybeSingle();
    if (!u) throw new Error("Duyuru bulunamadı");
    const m = await sayfa(u.source_url);
    const metin = [u.title, u.summary, u.body, m].filter(Boolean).join("\n").slice(0, 9000);
    return {
      key: `destek:${u.id}`, tip: "destek", baslik: u.title, tarih: (u.published_at ?? "").slice(0, 10), url: u.source_url, ad: u.source_name,
      facts: [{ id: "kaynak:1", url: u.source_url, title: u.title, date: u.published_at ?? "", text: metin }],
      bilgi: `KAYNAK TÜRÜ: ${u.category} duyurusu. ${u.city ? `Şehir: ${u.city}.` : "Şehir kaynakta yazıyorsa belirt."} ${u.deadline_at ? `Son tarih: ${tr(u.deadline_at.slice(0, 10))}.` : ""}`,
      kunye: [["Duyuru", u.title], ["Kaynak", u.source_name], ["Yayın tarihi", tr((u.published_at ?? "").slice(0, 10))], ...(u.city ? [["Şehir", u.city]] : []), ["Bağlantı", u.source_url]].filter((x) => x[1]) as [string, string][],
      not: "", kategori: u.category,
    };
  }
  if (s.tip === "mevzuat") {
    const w = s.url ? (await readOfficial([s.url]))[0] : null;
    return {
      key: `url:${s.url}`, tip: "mevzuat", baslik: s.title ?? w?.title ?? "", tarih: s.date ?? w?.date ?? "", url: s.url ?? "", ad: /resmigazete/.test(s.url ?? "") ? "Resmî Gazete" : "Aile ve Sosyal Hizmetler Bakanlığı",
      facts: w ? [{ ...w, id: "kaynak:1" }] : [],
      bilgi: `KAYNAK TÜRÜ: resmî mevzuat/duyuru metni. Taslak, yürürlükteki düzenleme ve basın iddiasını ayır; yürürlük tarihi metinde yoksa yazma. ${w ? "" : "Resmî metin okunamadı; içerik için 'yetersiz' alanını doldur."}`,
      kunye: [["Düzenleme", s.title ?? w?.title ?? ""], ["Yayımlandığı yer", /resmigazete/.test(s.url ?? "") ? "Resmî Gazete" : "Aile ve Sosyal Hizmetler Bakanlığı"], ["Tarih", tr(s.date ?? w?.date ?? "")], ["Resmî metin", s.url ?? ""]].filter((x) => x[1]) as [string, string][],
      not: "", kategori: "mevzuat",
    };
  }
  const o = UYGULAMA[s.ozellik ?? ""] ?? UYGULAMA.hak;
  return {
    key: `app:${s.ozellik}`, tip: "uygulama", baslik: o.ad, tarih: "", url: "https://engelsizclub.com", ad: "Engelsiz Club",
    facts: [{ id: "kaynak:1", url: "https://engelsizclub.com", title: o.ad, date: "", text: o.metin }],
    bilgi: "KAYNAK TÜRÜ: Engelsiz Club uygulamasının kendi özelliği. Uygulamayı indirme çağrısı yapılabilir; özellikte yazmayan bir şeyi vaat etme.",
    kunye: [["Uygulama", "Engelsiz Club"], ["Android ve iPhone", "Play Store ve App Store'da 'Engelsiz Club'"], ["Web", "engelsizclub.com"]], not: "", kategori: "uygulama",
  };
}

/** Düğme kodundan kaynak tanımı: b<id> bilim · t<id> haber konusu · d<id> destek · m<n> mevzuat · a<özellik> uygulama. */
export async function spekCoz(code: string): Promise<Spec | null> {
  const [h, v] = [code[0], code.slice(1)];
  if (h === "b") return { tip: "bilim", id: v };
  if (h === "t") return { tip: "haber", id: Number(v) };
  if (h === "d") return { tip: "destek", id: v };
  if (h === "a") return UYGULAMA[v] ? { tip: "uygulama", ozellik: v } : null;
  if (h === "m") {
    const { data } = await db().from("bot_state").select("value").eq("key", "mevzuat_bulunan").maybeSingle();
    const x = (data?.value?.list ?? []).find((i: Any) => String(i.n) === v);
    return x ? { tip: "mevzuat", url: x.url, title: x.title, date: x.date } : null;
  }
  return null;
}

