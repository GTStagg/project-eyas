// Writes the browser icons and repository images from the brand artwork.
//
//   npx tsx scripts/generate-branding.mjs [<folder with github-banner.png>]
//
// The icons come from components/brandShapes.ts, so run this after changing
// it. The banner, the social preview and the sign-in picture need the original
// banner image, which isn't in the repository; without the folder they are
// left alone.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { BRAND, MARK, MARK_INK } from "../components/brandShapes.ts";

const root = join(import.meta.dirname, "..");
const out = (p, data) => {
  writeFileSync(join(root, p), data);
  console.log("wrote", p, data.length);
};

const gradient = (name, a, b) => {
  const { from, to } = MARK_INK[name];
  return `<linearGradient id="${name}" x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
};

/** The falcon on its dark tile. `edge` is off where the system rounds corners. */
function tile({ edge = true, scale = 0.375 } = {}) {
  const x = 256 - 648 * scale;
  const y = 256 - 408 * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="Eyas">
  <defs>${gradient("crown", "#ffffff", "#cfd4de")}${gradient("mid", BRAND.accent, "#cfd4de")}${gradient("face", "#ffffff", "#7f8799")}${gradient("red", BRAND.accent, "#960820")}</defs>
  ${edge ? `<rect x="6" y="6" width="500" height="500" rx="108" fill="${BRAND.obsidian}" stroke="${BRAND.accent}" stroke-width="12"/>` : `<rect width="512" height="512" fill="${BRAND.obsidian}"/>`}
  <g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${scale})">
    <path d="${MARK.redFeather}" fill="url(#red)"/><path d="${MARK.midFeather}" fill="url(#mid)"/><path d="${MARK.face}" fill="url(#face)"/><path d="${MARK.crown}" fill="url(#crown)"/><path d="${MARK.eye}" fill="${BRAND.accent}"/><circle cx="${MARK.nostril.cx}" cy="${MARK.nostril.cy}" r="${MARK.nostril.r}" fill="#7f8799"/>
  </g>
</svg>
`;
}

const png = (svg, size) => sharp(Buffer.from(svg), { density: 288 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();

/** An .ico holding PNGs. */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size, at);
    head.writeUInt8(size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.data)]);
}

const icon = tile();
out("app/icon.svg", icon);
out("app/apple-icon.png", await png(tile({ edge: false, scale: 0.36 }), 180));
out("app/favicon.ico", ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(icon, size) })))));
out("docs/assets/eyas-mark.svg", icon);
out("docs/assets/eyas-mark.png", await png(icon, 512));

const folder = process.argv[2];
if (folder) {
  const banner = join(folder, "github-banner.png");
  out("docs/assets/eyas-banner.jpg", await sharp(banner).jpeg({ quality: 88, mozjpeg: true }).toBuffer());

  // Fade the edges of a crop into whatever is behind it.
  const fade = async (img, w, h, stops) => {
    const mask = (dir, s) => Buffer.from(`<svg width="${w}" height="${h}"><linearGradient id="g" ${dir}>${s.map(([o, a]) => `<stop offset="${o}" stop-color="#fff" stop-opacity="${a}"/>`).join("")}</linearGradient><rect width="${w}" height="${h}" fill="url(#g)"/></svg>`);
    let data = await img.ensureAlpha().png().toBuffer();
    for (const [dir, s] of stops) data = await sharp(data).composite([{ input: mask(dir, s), blend: "dest-in" }]).png().toBuffer();
    return data;
  };
  const down = 'x1="0" y1="0" x2="0" y2="1"';
  const across = 'x1="0" y1="0" x2="1" y2="0"';

  const wide = await fade(sharp(banner).resize(1280, 427), 1280, 427, [[down, [[0, 0], [0.12, 1], [0.9, 1], [1, 0]]]]);
  out(
    "docs/assets/eyas-social-preview.png",
    await sharp({ create: { width: 1280, height: 640, channels: 3, background: "#02040a" } })
      .composite([{ input: wide, left: 0, top: 106 }])
      .png({ compressionLevel: 9 })
      .toBuffer(),
  );

  mkdirSync(join(root, "public"), { recursive: true });
  const art = await fade(sharp(banner).extract({ left: 0, top: 0, width: 815, height: 645 }), 815, 645, [
    [down, [[0, 0], [0.14, 1], [0.84, 1], [1, 0]]],
    [across, [[0, 0], [0.06, 1], [0.9, 1], [1, 0]]],
  ]);
  out("public/sign-in-falcon.webp", await sharp(art).webp({ quality: 86 }).toBuffer());
}
