// Araştırma durumunu ücretsiz resmî kaynaklardan okur (yapay zekâsız): ClinicalTrials.gov API v2 ve PubMed E-utilities.
// Döndürülen "durum" yalnız karşılaştırılabilir alanlar içerir; değişiklik bunlardan hesaplanır.

const UA = "EngelsizClubBot/1.0 (+https://engelsizclub.com)";
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const NCBI_EMAIL = (Deno.env.get("NCBI_EMAIL") ?? "").trim();
const NCBI = `&tool=engelsizclub${NCBI_EMAIL ? `&email=${encodeURIComponent(NCBI_EMAIL)}` : ""}`;

export type Durum = {
  kayit_durumu?: string;       // RECRUITING, COMPLETED, TERMINATED…
  neden_durdu?: string;        // whyStopped
  sonuc_var?: boolean;         // ClinicalTrials.gov'a sonuç girildi mi
  katilimci?: number | null;
  son_guncelleme?: string;     // kaydın son güncellenme tarihi
  yayinlar?: string[];         // NCT numarasını anan PubMed makaleleri
  geri_cekildi?: boolean;
  duzeltme?: boolean;
  endise?: boolean;            // Expression of Concern
  atif_sayisi?: number;        // PubMed'de bu makaleye atıf yapan makale sayısı
  atif_son?: string[];         // atıf yapan son makaleler (PMID)
};

const al = async (url: string) => {
  const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
};

export async function klinikDurum(nct: string): Promise<Durum> {
  const j = await (await al(`https://clinicaltrials.gov/api/v2/studies/${encodeURIComponent(nct)}`)).json();
  const s = j?.protocolSection?.statusModule ?? {};
  const d = j?.protocolSection?.designModule ?? {};
  let yayinlar: string[] = [];
  try {
    const e = await (await al(`${EUTILS}/esearch.fcgi?db=pubmed&term=${encodeURIComponent(nct + "[si] OR " + nct)}&retmax=20&retmode=json${NCBI}`)).json();
    yayinlar = (e?.esearchresult?.idlist ?? []).map(String).sort();
  } catch { /* PubMed okunamazsa önceki liste korunur (çağıran karar verir) */ }
  return {
    kayit_durumu: s.overallStatus ?? "",
    neden_durdu: s.whyStopped ?? "",
    sonuc_var: !!j?.hasResults,
    katilimci: d.enrollmentInfo?.count ?? null,
    son_guncelleme: s.lastUpdatePostDateStruct?.date ?? "",
    yayinlar,
  };
}

export async function makaleDurum(pmid: string): Promise<Durum> {
  const x = await (await al(`${EUTILS}/efetch.fcgi?db=pubmed&id=${encodeURIComponent(pmid)}&retmode=xml${NCBI}`)).text();
  const turler = [...x.matchAll(/<PublicationType[^>]*>([\s\S]*?)<\/PublicationType>/g)].map((m) => m[1]);
  let atif: string[] = [];
  try {
    const j = await (await al(`${EUTILS}/elink.fcgi?dbfrom=pubmed&db=pubmed&id=${encodeURIComponent(pmid)}&linkname=pubmed_pubmed_citedin&retmode=json${NCBI}`)).json();
    atif = (j?.linksets?.[0]?.linksetdbs?.[0]?.links ?? []).map(String);
  } catch { /* atıf okunamazsa boş */ }
  return {
    geri_cekildi: /Retracted Publication/i.test(turler.join(" ")) || /RefType="RetractionIn"/.test(x),
    duzeltme: /RefType="ErratumIn"/.test(x),
    endise: /RefType="ExpressionOfConcernIn"/.test(x),
    atif_sayisi: atif.length,
    atif_son: atif.sort((a, b) => Number(b) - Number(a)).slice(0, 10),
  };
}

export async function basliklar(pmidler: string[]): Promise<Record<string, string>> {
  if (!pmidler.length) return {};
  try {
    const s = await (await al(`${EUTILS}/esummary.fcgi?db=pubmed&id=${pmidler.slice(0, 10).join(",")}&retmode=json${NCBI}`)).json();
    return Object.fromEntries(pmidler.map((p) => [p, String(s?.result?.[p]?.title ?? "")]));
  } catch {
    return {};
  }
}

const DURUM_TR: Record<string, string> = {
  NOT_YET_RECRUITING: "henüz katılımcı alımı başlamadı", RECRUITING: "katılımcı alıyor", ENROLLING_BY_INVITATION: "davetle katılımcı alıyor",
  ACTIVE_NOT_RECRUITING: "sürüyor, katılımcı almıyor", COMPLETED: "tamamlandı", TERMINATED: "durduruldu (sonlandırıldı)", SUSPENDED: "askıya alındı",
  WITHDRAWN: "geri çekildi (başlamadan)", UNKNOWN: "durumu bilinmiyor",
};
export const durumTr = (s?: string) => (s ? DURUM_TR[s] ?? s : "—");

export type Degisiklik = { alan: string; once: string; simdi: string; onemli: boolean };

/** Önceki ve yeni durumu karşılaştırır. Okunamayan alan (undefined) değişiklik sayılmaz. */
export function karsilastir(once: Durum, simdi: Durum): Degisiklik[] {
  const d: Degisiklik[] = [];
  const ekle = (alan: string, a: unknown, b: unknown, onemli = true) => {
    if (b === undefined || b === null || JSON.stringify(a ?? null) === JSON.stringify(b)) return;
    if (a === undefined) return; // ilk kez okunan alan: değişiklik değil
    d.push({ alan, once: String(a ?? "—"), simdi: String(b), onemli });
  };
  if (simdi.kayit_durumu) ekle("Araştırmanın durumu", durumTr(once.kayit_durumu), durumTr(simdi.kayit_durumu));
  if (simdi.neden_durdu) ekle("Durdurulma nedeni", once.neden_durdu || "—", simdi.neden_durdu);
  if (simdi.sonuc_var !== undefined && once.sonuc_var !== undefined && simdi.sonuc_var !== once.sonuc_var) d.push({ alan: "Sonuç", once: once.sonuc_var ? "yayınlandı" : "yok", simdi: simdi.sonuc_var ? "ClinicalTrials.gov'a sonuç girildi" : "yok", onemli: true });
  if (typeof simdi.katilimci === "number" && typeof once.katilimci === "number" && simdi.katilimci !== once.katilimci) d.push({ alan: "Katılımcı sayısı", once: String(once.katilimci), simdi: String(simdi.katilimci), onemli: false });
  if (simdi.yayinlar && once.yayinlar) {
    const yeni = simdi.yayinlar.filter((p) => !once.yayinlar!.includes(p));
    if (yeni.length) d.push({ alan: "Yeni makale (bu araştırmayı anan)", once: `${once.yayinlar.length} makale`, simdi: yeni.join(","), onemli: true });
  }
  if (simdi.geri_cekildi === true && once.geri_cekildi === false) d.push({ alan: "⛔ Geri çekilme", once: "yok", simdi: "makale GERİ ÇEKİLDİ", onemli: true });
  if (simdi.endise === true && once.endise === false) d.push({ alan: "⚠️ Güvenlik/endişe bildirimi", once: "yok", simdi: "dergi endişe bildirimi yayınladı", onemli: true });
  if (simdi.duzeltme === true && once.duzeltme === false) d.push({ alan: "Düzeltme", once: "yok", simdi: "makaleye düzeltme yayınlandı", onemli: true });
  if (simdi.atif_son && once.atif_son) {
    const yeni = simdi.atif_son.filter((p) => !once.atif_son!.includes(p));
    if (yeni.length) d.push({ alan: "Yeni bağımsız çalışma (bu makaleye atıf yapan)", once: `${once.atif_sayisi ?? 0} atıf`, simdi: yeni.join(","), onemli: true });
  }
  return d;
}

/** Hatırlatma eşiği: kalan gün eşiğin altına indiyse ve o eşik (ya da daha küçüğü) gönderilmediyse en küçük eşik. */
export function esikBul(kalan: number, gunler: number[], gonderilen: number[]): number | undefined {
  if (kalan < 0) return undefined;
  return gunler.filter((g) => kalan <= g && !gonderilen.includes(g)).sort((a, b) => a - b)[0];
}
