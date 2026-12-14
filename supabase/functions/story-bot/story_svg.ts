// Engelsiz Club story şablonu (1080x1920) — "22 hak karuseli" tarzı.
// Saf JS: hem Node'da (deneme) hem Deno Edge Function'da kullanılır.
// story = { tag, badge, badgeSmall?, title, subtitle, bullets[], footer, footer2 }

const W = 1080;
const H = 1920;
const C = {
  bg: '#FBF4E6',
  green: '#1F4A37',
  tag: '#2F7A4D',
  red: '#D6342C',
  card: '#FFFFFF',
  muted: '#5B6B62',
};

function esc(s: any) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Kaba sarma: Poppins için ortalama karakter genişliği ~0.56em. */
function wrap(text: any, fontSize: number, maxWidth: number, maxLines: number) {
  const maxChars = Math.max(6, Math.floor(maxWidth / (fontSize * 0.56)));
  const words = String(text ?? '').replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? cur + ' ' + w : w;
    if (next.length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const cut = lines.slice(0, maxLines);
    cut[maxLines - 1] = cut[maxLines - 1].replace(/\s*\S*$/, '') + '…';
    return cut;
  }
  return lines;
}

function textLines(lines: string[], x: number, y: number, size: number, lh: number, attrs: string) {
  return lines.map((l, i) =>
    `<text x="${x}" y="${y + i * lh}" font-size="${size}" ${attrs}>${esc(l)}</text>`).join('');
}

export function storySvg(story: any, logoB64: string) {
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  out.push(`<rect width="${W}" height="${H}" fill="${C.bg}"/>`);
  // hafif dekor
  out.push(`<circle cx="1010" cy="1820" r="260" fill="${C.tag}" opacity="0.07"/>`);
  out.push(`<circle cx="60" cy="700" r="140" fill="${C.red}" opacity="0.05"/>`);

  // Üst satır: logo + ad (Instagram üst çubuğunun altında)
  const topY = 250;
  if (logoB64) {
    out.push(`<circle cx="125" cy="${topY}" r="62" fill="#FFFFFF"/>`);
    out.push(`<image x="75" y="${topY - 50}" width="100" height="100" href="data:image/png;base64,${logoB64}" xlink:href="data:image/png;base64,${logoB64}"/>`);
  }
  out.push(`<text x="205" y="${topY + 16}" font-family="Poppins" font-weight="800" font-size="40" fill="${C.green}">Engelsiz Club</text>`);

  // Yeşil etiket (sağ üst)
  const tag = String(story.tag || 'KAYDET, LAZIM OLACAK').toUpperCase();
  const tagW = Math.min(520, 60 + tag.length * 19);
  out.push(`<rect x="${W - 70 - tagW}" y="${topY - 34}" width="${tagW}" height="68" rx="34" fill="${C.tag}"/>`);
  out.push(`<text x="${W - 70 - tagW / 2}" y="${topY + 11}" text-anchor="middle" font-family="Poppins" font-weight="800" font-size="30" fill="#FFFFFF">${esc(tag)}</text>`);

  // Kırmızı daire
  const cy = 530;
  out.push(`<circle cx="540" cy="${cy}" r="155" fill="${C.red}"/>`);
  out.push(`<circle cx="540" cy="${cy}" r="155" fill="none" stroke="#FFFFFF" stroke-width="10" stroke-dasharray="4 18" opacity="0.6"/>`);
  const badge = String(story.badge ?? '');
  const bSize = badge.length <= 2 ? 170 : badge.length <= 3 ? 120 : badge.length <= 4 ? 96 : badge.length <= 6 ? 86 : 64;
  out.push(`<text x="540" y="${cy + bSize * 0.36 - (story.badgeSmall ? 18 : 0)}" text-anchor="middle" font-family="Poppins" font-weight="800" font-size="${bSize}" fill="#FFFFFF">${esc(badge)}</text>`);
  if (story.badgeSmall) {
    out.push(`<text x="540" y="${cy + 105}" text-anchor="middle" font-family="Poppins" font-weight="600" font-size="34" fill="#FFFFFF">${esc(story.badgeSmall)}</text>`);
  }

  // Başlık
  let y = 790;
  const titleLines = wrap(story.title, 72, 960, 3);
  out.push(textLines(titleLines, 540, y, 72, 84, `text-anchor="middle" font-family="Poppins" font-weight="800" fill="${C.green}"`));
  y += titleLines.length * 84 - 20;

  // Alt başlık
  if (story.subtitle) {
    const subLines = wrap(story.subtitle, 46, 920, 2);
    y += 10;
    out.push(textLines(subLines, 540, y, 46, 58, `text-anchor="middle" font-family="Poppins" font-weight="600" fill="${C.red}"`));
    y += subLines.length * 58;
  }

  // Madde kartı
  const bullets = ((story.bullets || []) as string[]).filter(Boolean).slice(0, 5);
  if (bullets.length) {
    y += 30;
    const rows = bullets.map((b: string) => wrap(b, 40, 800, 2));
    const cardH = 50 + rows.reduce((s: number, r: string[]) => s + r.length * 52 + 26, 0);
    const maxCardH = 1500 - y;
    out.push(`<rect x="70" y="${y}" width="940" height="${Math.min(cardH, maxCardH)}" rx="40" fill="${C.card}"/>`);
    let by = y + 72;
    for (const r of rows) {
      if (by + (r.length - 1) * 52 > y + maxCardH - 30) break;
      out.push(`<circle cx="130" cy="${by - 14}" r="16" fill="${C.tag}"/>`);
      out.push(`<path d="M122 ${by - 14} l6 7 l11 -13" stroke="#FFFFFF" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`);
      out.push(textLines(r, 170, by, 40, 52, `font-family="Poppins" font-weight="600" fill="${C.green}"`));
      by += r.length * 52 + 26;
    }
  }

  // Alt çağrı (Instagram alt çubuğunun üstünde)
  const fy = 1610;
  out.push(`<rect x="110" y="${fy - 62}" width="860" height="100" rx="50" fill="${C.green}"/>`);
  out.push(`<text x="540" y="${fy + 4}" text-anchor="middle" font-family="Poppins" font-weight="800" font-size="36" fill="#FFFFFF">${esc(story.footer || 'Detaylar Engelsiz Club uygulamasında')}</text>`);
  out.push(`<text x="540" y="${fy + 100}" text-anchor="middle" font-family="Poppins" font-weight="600" font-size="32" fill="${C.muted}">${esc(story.footer2 || 'Profildeki linkten ücretsiz indir')}</text>`);

  out.push('</svg>');
  return out.join('');
}
