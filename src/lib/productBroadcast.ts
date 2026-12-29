import fs from 'fs';
import path from 'path';
import sharp, { type OverlayOptions } from 'sharp';

// Media siaran otomatis disembunyikan begitu menunya habis/diarsipkan atau masa tayangnya selesai.
// BINARY dipakai karena collation tabel menus berbeda-beda antar-server.
export const broadcastVisibleSql = (mediaAlias: string) => `NOT EXISTS (
  SELECT 1 FROM product_broadcasts pb
  LEFT JOIN menus bm ON BINARY bm.id = BINARY pb.menu_id
  WHERE pb.media_id = ${mediaAlias}.id
    AND (pb.is_active = 0 OR pb.ends_at < NOW() OR bm.id IS NULL OR bm.is_active = 0 OR bm.in_stock = 0))`;

const escapeXml = (value: string) => value.replace(/[&<>"']/g, char => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char] as string));

export function wrapTitle(title: string, maxChars = 16, maxLines = 3): string[] {
  const lines: string[] = [];
  for (const word of title.trim().split(/\s+/)) {
    const last = lines[lines.length - 1];
    if (last !== undefined && `${last} ${word}`.length <= maxChars) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word.length > maxChars ? `${word.slice(0, maxChars - 1)}…` : word);
  }
  return lines.length > maxLines ? [...lines.slice(0, maxLines - 1), `${lines[maxLines - 1].slice(0, maxChars - 1)}…`] : lines;
}

// Hanya foto unggahan lokal yang dibaca; URL luar tidak diambil agar server tidak bisa disuruh
// mengakses alamat sembarang.
export function localMenuImage(imageUrl: unknown, root = process.cwd()): string | null {
  if (typeof imageUrl !== 'string' || !imageUrl.startsWith('/uploads/menus/')) return null;
  const file = path.join(root, 'public', 'uploads', 'menus', path.basename(imageUrl));
  return fs.existsSync(file) ? file : null;
}

export async function renderProductPoster(menu: { name: string; price: number; tenant: string; image: string | null }): Promise<Buffer> {
  const lines = wrapTitle(menu.name);
  const top = 500 - (lines.length - 1) * 60;
  const title = lines.map((line, i) => `<text x="110" y="${top + i * 125}" font-size="108" font-weight="800" fill="#fff">${escapeXml(line)}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" font-family="Arial, Helvetica, sans-serif">
    <rect x="110" y="190" width="430" height="70" rx="35" fill="#ea580c"/>
    <text x="325" y="238" font-size="34" font-weight="700" fill="#fff" text-anchor="middle">PILIHAN HARI INI</text>
    ${title}
    <text x="110" y="${top + lines.length * 125 + 10}" font-size="84" font-weight="800" fill="#fdba74">Rp ${escapeXml(Number(menu.price).toLocaleString('id-ID'))}</text>
    <text x="110" y="960" font-size="40" fill="#cbd5e1">${escapeXml(menu.tenant)}</text>
  </svg>`;
  const layers: OverlayOptions[] = [];
  if (menu.image) {
    try {
      layers.push({ input: await sharp(menu.image).rotate().resize(840, 1080, { fit: 'cover' }).toBuffer(), left: 1080, top: 0 });
    } catch (error) {
      console.warn('Foto menu tidak dapat dibaca, poster dibuat tanpa foto:', (error as Error).message);
    }
  }
  layers.push({ input: Buffer.from(svg), left: 0, top: 0 });
  return sharp({ create: { width: 1920, height: 1080, channels: 3, background: '#0f172a' } }).composite(layers).jpeg({ quality: 88 }).toBuffer();
}
