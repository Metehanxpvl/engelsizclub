// Fikir → karusel / tek görsel şablonu (1080x1350) — "22 hak karuseli" tarzı, karaktersiz.
// slide = { kind: "kapak"|"madde"|"son"|"tek", no?, total?, title, text, bullets?, source? }
const W = 1080, H = 1350;
const KREM = { bg: "#FBF4E6", green: "#1F4A37", tag: "#2F7A4D", red: "#D6342C", muted: "#5B6B62", tagText: "#FFF", card: "#FFF" };
/** Beyaz tema: Engelsiz Club yeşili #22c55e. Yeşil zemin üzerindeki yazılar koyu (kontrast için), metinler koyu yeşil. */
const BEYAZ = { bg: "#FFFFFF", green: "#14532D", tag: "#22C55E", red: "#15803D", muted: "#4B5563", tagText: "#052E16", card: "#F0FDF4" };
let C = KREM;

// deno-lint-ignore no-explicit-any
type Any = any;
const F = (w: number) => `font-family="Poppins" font-weight="${w}"`;

function esc(s: Any) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function wrap(text: Any, size: number, width: number): string[] {
  const max = Math.max(6, Math.floor(width / (size * 0.58)));
  const lines: string[] = [];
  let cur = "";
  for (const w of String(text ?? "").replace(/\s+/g, " ").trim().split(" ")) {
    const next = cur ? cur + " " + w : w;
    if (next.length > max && cur) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}
/** Sığana kadar punto düşürür; metni asla kesmez. */
function fit(text: Any, sizes: number[], width: number, maxH: number) {
  let r = { size: sizes[0], lines: [] as string[], lh: 0, h: 0 };
  for (const size of sizes) {
    const lines = wrap(text, size, width);
    const lh = Math.round(size * 1.24);
    r = { size, lines, lh, h: lines.length * lh };
    if (r.h <= maxH) break;
  }
  return r;
}
function block(f: Any, x: number, top: number, attrs: string) {
  return f.lines.map((l: string, i: number) =>
    `<text x="${x}" y="${Math.round(top + f.size * 0.95 + i * f.lh)}" font-size="${f.size}" ${attrs}>${esc(l)}</text>`).join("");
}

export function slideSvg(s: Any, logoB64: string) {
  C = s.tema === "beyaz" ? BEYAZ : KREM;
  const o: string[] = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  o.push(`<rect width="${W}" height="${H}" fill="${C.bg}"/><circle cx="1010" cy="1290" r="250" fill="${C.tag}" opacity="0.07"/><circle cx="40" cy="520" r="140" fill="${C.red}" opacity="0.05"/>`);
  if (logoB64) {
    o.push(`<circle cx="118" cy="112" r="56" fill="#FFF"/><image x="73" y="67" width="90" height="90" href="data:image/png;base64,${logoB64}" xlink:href="data:image/png;base64,${logoB64}"/>`);
  }
  o.push(`<text x="192" y="126" ${F(800)} font-size="38" fill="${C.green}">Engelsiz Club</text>`);
  o.push(`<rect x="572" y="80" width="438" height="64" rx="32" fill="${C.tag}"/><text x="791" y="122" text-anchor="middle" ${F(800)} font-size="28" fill="${C.tagText}">${s.kind === "app" ? "BİLMENİZ GEREKENLER" : "KAYDET, LAZIM OLACAK"}</text>`);

  const mid = `text-anchor="middle"`;
  if (s.kind === "son" && (s.rows?.length || s.bullets?.length)) {
    // Kapanış ve kaynak tek sayfada: üstte soru ve çağrı, altta kaynak kutusu.
    const t = fit(s.title, [66, 60, 54, 48, 42], 920, 250);
    const p = fit(s.text, [36, 32], 900, 90);
    o.push(`<rect x="460" y="196" width="160" height="14" rx="7" fill="${C.red}"/>`);
    o.push(block(t, 540, 236, `${mid} ${F(800)} fill="${C.green}"`));
    o.push(block(p, 540, 236 + t.h + 18, `${mid} ${F(600)} fill="${C.red}"`));
    const ust = 236 + t.h + 18 + p.h + 34, alan = 1092 - ust;
    const satirlar: [string, string][] = s.rows?.length ? s.rows.slice(0, 8) : s.bullets.filter(Boolean).slice(0, 5).map((b: string) => ["", b]);
    let fs = 32, sat: Any[] = [], h = 0;
    for (fs of [32, 30, 28, 26, 24, 22, 20, 18]) {
      const enCok = Math.floor(820 / (fs * 0.58)) - 1;
      sat = satirlar.map(([ad, b]) => {
        // Boşluksuz uzun bağlantılar kutudan taşmasın diye bölünür.
        const metin = String(b).replace(/^https?:\/\//, "").replace(/\S+/g, (w) => w.length > enCok ? w.match(new RegExp(`.{1,${enCok}}`, "gu"))!.join(" ") : w);
        return { ad: ad ? `${ad}:` : "", f: fit(`${ad ? `${ad}: ` : ""}${metin}`, [fs], 920, 9999) };
      });
      h = 104 + sat.reduce((x, r) => x + r.f.h + 14, 0) + (s.not ? fs * 1.24 + 10 : 0);
      if (h <= alan) break;
    }
    o.push(`<rect x="70" y="${ust}" width="940" height="${Math.round(h)}" rx="36" fill="${C.card}"/>`);
    o.push(`<text x="115" y="${ust + 58}" ${F(800)} font-size="30" fill="${C === BEYAZ ? C.red : C.tag}">${esc(s.baslik2 || "Kaynak")}</text>`);
    let y = ust + 80;
    for (const r of sat) {
      r.f.lines.forEach((l: string, i: number) => {
        const ad = i === 0 && r.ad && l.startsWith(r.ad) ? r.ad : "";
        o.push(`<text x="115" y="${Math.round(y + fs * 0.95 + i * r.f.lh)}" font-size="${fs}" ${F(600)} fill="${C.green}">${ad ? `<tspan ${F(800)}>${esc(ad)}</tspan>` : ""}${esc(l.slice(ad.length))}</text>`);
      });
      y += r.f.h + 14;
    }
    if (s.not) o.push(block(fit(s.not, [fs], 850, 9999), 115, y + 4, `${F(600)} fill="${C.red}"`));
    o.push(`<rect x="300" y="1120" width="480" height="100" rx="50" fill="${C.green}"/><text x="540" y="1184" ${mid} ${F(800)} font-size="40" fill="#FFF">engelsizclub.com</text>`);
  } else if (s.kind === "kapak" || s.kind === "son") {
    const t = fit(s.title, [92, 84, 76, 68, 60, 52], 920, 480);
    const p = fit(s.text, [48, 44, 40, 36], 880, 240);
    const total = t.h + 36 + p.h;
    const top = Math.max(210, Math.round(640 - total / 2));
    o.push(`<rect x="460" y="${top - 46}" width="160" height="14" rx="7" fill="${C.red}"/>`);
    o.push(block(t, 540, top, `${mid} ${F(800)} fill="${C.green}"`));
    o.push(block(p, 540, top + t.h + 36, `${mid} ${F(600)} fill="${C.red}"`));
    const label = s.kind === "kapak" ? "Kaydır" : "engelsizclub.com";
    o.push(`<rect x="300" y="1120" width="480" height="100" rx="50" fill="${s.kind === "kapak" ? C.red : C.green}"/><text x="${s.kind === "kapak" ? 510 : 540}" y="1184" ${mid} ${F(800)} font-size="40" fill="#FFF">${label}</text>`);
    if (s.kind === "kapak") o.push(`<path d="M606 1170 h54 m-20 -20 l20 20 l-20 20" stroke="#FFF" stroke-width="8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`);
  } else if (s.kind === "iki") {
    // İki kutu: ÖNCE/ŞİMDİ ya da YANLIŞ/DOĞRU
    o.push(`<circle cx="120" cy="250" r="56" fill="${C.red}"/><text x="120" y="273" ${mid} ${F(800)} font-size="64" fill="#FFF">${esc(s.no)}</text>`);
    const t = fit(s.title, [58, 52, 46, 40], 780, 170);
    o.push(block(t, 200, 250 - t.h / 2 - 6, `${F(800)} fill="${C.green}"`));
    let y = Math.max(340, 250 + t.h / 2 + 40);
    const kutu = (lab: string, txt: Any, renk: string, iyi: boolean) => {
      const f = fit(txt, [40, 36, 32, 29, 26], 780, 330);
      const h = f.h + 120;
      o.push(`<rect x="70" y="${y}" width="940" height="${h}" rx="36" fill="${C.card}" stroke="${renk}" stroke-width="5"/>`);
      o.push(`<rect x="110" y="${y - 26}" width="${lab.length * 24 + 64}" height="52" rx="26" fill="${renk}"/><text x="${142}" y="${y + 10}" ${F(800)} font-size="30" fill="#FFF">${esc(lab)}</text>`);
      o.push(`<circle cx="950" cy="${y + 56}" r="28" fill="${renk}"/>` + (iyi
        ? `<path d="M937 ${y + 56} l9 10 l17 -20" stroke="#FFF" stroke-width="7" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
        : `<path d="M939 ${y + 45} l22 22 m0 -22 l-22 22" stroke="#FFF" stroke-width="7" stroke-linecap="round"/>`));
      o.push(block(f, 110, y + 56, `${F(600)} fill="${C.green}"`));
      y += h + 56;
    };
    kutu(s.a, s.text, "#8A8F8C", false);
    kutu(s.b, s.text2, C === BEYAZ ? "#15803D" : C.tag, true);
  } else if (s.kind === "app") {
    // Mobil uygulama için tek sayfa: başlık, açıklama, maddeler, dikkat, tarih; altta kaynak ve yayın tarihi.
    const alt = 1150;
    let y = 200;
    const t = fit(s.title, [64, 58, 52, 46], 940, 170);
    o.push(block(t, 70, y, `${F(800)} fill="${C.green}"`));
    y += t.h + 20;
    const p = fit(s.text, [34, 31, 28, 26], 940, 170);
    o.push(block(p, 70, y, `${F(600)} fill="${C.muted}"`));
    y += p.h + 30;
    const ust = (s.tarih ? 76 : 0) + (s.dikkat ? 0 : 0);
    let rows: Any[] = [], h = 0;
    const dk = s.dikkat ? fit(s.dikkat, [30, 27, 24], 820, 110) : null;
    const kalan = alt - y - ust - (dk ? dk.h + 70 : 0) - 20;
    for (const size of [36, 33, 30, 28, 26, 24]) {
      rows = (s.bullets ?? []).map((b: Any) => fit(b, [size], 800, 9999));
      h = 50 + rows.reduce((a: number, r: Any) => a + r.h + 22, 0);
      if (h <= kalan) break;
    }
    o.push(`<rect x="50" y="${y}" width="980" height="${h}" rx="36" fill="${C.card}"/>`);
    let by = y + 32;
    for (const r of rows) {
      const cy = by + r.lh / 2;
      o.push(`<circle cx="104" cy="${cy}" r="16" fill="${C.tag}"/><path d="M96 ${cy} l6 7 l11 -14" stroke="${C.tagText}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`);
      o.push(block(r, 140, by, `${F(600)} fill="${C.green}"`));
      by += r.h + 22;
    }
    y += h + 24;
    if (s.tarih) {
      const tt = `Tarih: ${s.tarih}`;
      o.push(`<rect x="50" y="${y}" width="${Math.min(980, tt.length * 17 + 70)}" height="56" rx="28" fill="${C.tag}"/><text x="85" y="${y + 38}" ${F(800)} font-size="28" fill="${C.tagText}">${esc(tt)}</text>`);
      y += 76;
    }
    if (dk) {
      o.push(`<rect x="50" y="${y}" width="980" height="${dk.h + 50}" rx="28" fill="none" stroke="${C.red}" stroke-width="4"/>`);
      o.push(`<text x="82" y="${y + 25 + dk.size * 0.95}" ${F(800)} font-size="${dk.size}" fill="${C.red}">!</text>`);
      o.push(block(dk, 115, y + 25, `${F(600)} fill="${C.red}"`));
    }
    o.push(`<line x1="50" y1="${alt + 20}" x2="1030" y2="${alt + 20}" stroke="${C.muted}" stroke-width="2" opacity="0.4"/>`);
    const kf = fit(`Kaynak: ${s.kaynak ?? ""}`, [26, 23, 21], 960, 70);
    o.push(block({ ...kf, lines: kf.lines.slice(0, 2) }, 60, alt + 40, `${F(600)} fill="${C.muted}"`));
    if (s.yayin) o.push(`<text x="60" y="${alt + 40 + Math.min(kf.lines.length, 2) * kf.lh + 30}" ${F(800)} font-size="24" fill="${C.green}">Yayın tarihi: ${esc(s.yayin)}</text>`);
  } else if (s.kind === "kunye") {
    const t = fit(s.title, [60, 52], 920, 80);
    o.push(block(t, 540, 200, `${mid} ${F(800)} fill="${C.green}"`));
    const rows: [string, string][] = (s.rows ?? []).slice(0, 8);
    let fs = 30, sat: Any[] = [];
    for (fs of [30, 27, 24, 22, 20]) {
      sat = rows.map(([a, b]) => ({ a, f: fit(String(b).replace(/^https?:\/\//, ""), [fs], 820, 9999) }));
      if (sat.reduce((x, r) => x + 46 + Math.min(r.f.lines.length, 4) * r.f.lh + 18, 0) <= 820) break;
    }
    const h = sat.reduce((x, r) => x + 46 + Math.min(r.f.lines.length, 4) * r.f.lh + 18, 0) + 50;
    let y = 310;
    o.push(`<rect x="70" y="${y}" width="940" height="${h}" rx="36" fill="${C.card}"/>`);
    y += 40;
    for (const r of sat) {
      o.push(`<text x="120" y="${y + 24}" ${F(800)} font-size="${fs - 4}" fill="${C === BEYAZ ? C.red : C.tag}">${esc(r.a.toLocaleUpperCase("tr"))}</text>`);
      const lines = r.f.lines.slice(0, 4);
      if (r.f.lines.length > 4) lines[3] += "…";
      o.push(block({ ...r.f, lines }, 120, y + 36, `${F(600)} fill="${C.green}"`));
      y += 46 + lines.length * r.f.lh + 18;
    }
    if (s.not) {
      const n = fit(s.not, [28, 25, 22], 900, 110);
      o.push(block(n, 540, Math.min(y + 50, 1170), `${mid} ${F(600)} fill="${C.red}"`));
    }
  } else {
    let y = 225;
    if (s.kind === "madde") {
      o.push(`<circle cx="540" cy="310" r="105" fill="${C.red}"/><circle cx="540" cy="310" r="97" fill="none" stroke="#FFF" stroke-width="6" stroke-dasharray="3 13" opacity="0.6"/>`);
      o.push(`<text x="540" y="352" ${mid} ${F(800)} font-size="118" fill="#FFF">${esc(s.no)}</text>`);
      y = 450;
    }
    const t = fit(s.title, [68, 62, 56, 50, 44], 920, s.kind === "tek" ? 340 : 260);
    o.push(block(t, 540, y, `${mid} ${F(800)} fill="${C.green}"`));
    y += t.h + 34;
    const list: string[] = (s.bullets ?? []).filter(Boolean);
    const room = 1190 - y;
    if (list.length) {
      let rows: Any[] = [], h = 0;
      for (const size of [42, 38, 34, 30, 27]) {
        rows = list.map((b) => fit(b, [size], 790, 9999));
        h = 70 + rows.reduce((a, r) => a + r.h + 24, 0);
        if (h <= room) break;
      }
      o.push(`<rect x="70" y="${y}" width="940" height="${h}" rx="40" fill="${C.card}"/>`);
      let by = y + 46;
      for (const r of rows) {
        const cy = by + r.lh / 2;
        o.push(`<circle cx="130" cy="${cy}" r="17" fill="${C.tag}"/><path d="M121 ${cy} l7 8 l12 -15" stroke="${C.tagText}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`);
        o.push(block(r, 170, by, `${F(600)} fill="${C.green}"`));
        by += r.h + 24;
      }
    } else {
      const p = fit(s.text, [48, 44, 40, 36, 32, 28], 820, room - 100);
      const h = p.h + 100;
      o.push(`<rect x="70" y="${y}" width="940" height="${h}" rx="40" fill="${C.card}"/>`);
      o.push(block(p, 540, y + 50, `${mid} ${F(600)} fill="${C.green}"`));
    }
  }
  if (s.source && s.kind !== "app") {
    const f = fit(`Kaynak: ${s.source}`, [26, 22, 19], 780, 40);
    o.push(`<text x="70" y="1290" font-size="${f.size}" ${F(600)} fill="${C.muted}">${esc(f.lines[0])}${f.lines.length > 1 ? "…" : ""}</text>`);
  }
  if (s.total) o.push(`<text x="1010" y="1290" text-anchor="end" font-size="30" ${F(800)} fill="${C === BEYAZ ? C.red : C.tag}">${s.page}/${s.total}</text>`);
  o.push("</svg>");
  return o.join("");
}

