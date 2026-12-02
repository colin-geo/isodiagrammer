/**
 * Renders the PWA icons in public/icons from public/favicon.svg. Re-run after changing the
 * logo:  node packages/web/scripts/app-icons.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";

const pub = join(import.meta.dirname, "../public");
const logo = readFileSync(join(pub, "favicon.svg"), "utf8");
const inner = logo
  .replace(/^<svg[^>]*>/, "")
  .replace(/<\/svg>\s*$/, "")
  .replace(/<title>.*?<\/title>/, "");

/** The logo on a tile; maskable icons keep it inside the central 80% safe zone. */
function icon(size: number, maskable: boolean): Buffer {
  const scale = maskable ? 0.62 : 0.8;
  const offset = (32 * (1 - scale)) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="${size}" height="${size}">
<rect width="32" height="32" rx="${maskable ? 0 : 7}" fill="#fdf4ee"/>
<g transform="translate(${offset} ${offset + 0.5}) scale(${scale})">${inner}</g></svg>`;
  return new Resvg(svg).render().asPng();
}

for (const [name, size, maskable] of [
  ["icon-192.png", 192, false],
  ["icon-512.png", 512, false],
  ["maskable-512.png", 512, true],
  ["apple-touch-icon.png", 180, true],
] as const) {
  writeFileSync(join(pub, "icons", name), icon(size, maskable));
  console.log(name);
}
