/**
 * Regenerates packs/*.json from the pinned upstream packages (devDependencies), so the
 * bundled packs work offline and change only when this script is re-run after an upgrade.
 *
 *   pnpm --filter @isodiagrammer/icons build:packs
 *
 * Bundled format: { icons: { [id]: [viewBox, pathData, searchTerms[]] }, aliases: { [old]: id } }
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { BUNDLED_INFO } from "../src/bundled-info.ts";

const require = createRequire(import.meta.url);
const out = join(import.meta.dirname, "../packs");

type Entry = [viewBox: string, d: string, tags: string[]];
interface Built {
  icons: Record<string, Entry>;
  aliases: Record<string, string>;
}

function fontawesome(): Built {
  const root = dirname(require.resolve("@fortawesome/fontawesome-free/package.json"));
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const expected = BUNDLED_INFO["fontawesome-free"].version;
  if (pkg.version !== expected)
    throw new Error(`fontawesome-free is ${pkg.version}; update BUNDLED_INFO (${expected})`);

  const families = JSON.parse(readFileSync(join(root, "metadata/icon-families.json"), "utf8"));
  const icons: Record<string, Entry> = {};
  const aliases: Record<string, string> = {};
  for (const name of Object.keys(families).sort()) {
    const meta = families[name];
    const tags = [...new Set<string>((meta.search?.terms ?? []).map(String))]
      .filter((t) => t !== name)
      .sort();
    for (const { family, style } of meta.familyStylesByLicense?.free ?? []) {
      if (family !== "classic") continue;
      const svg = meta.svgs?.classic?.[style];
      if (!svg || typeof svg.path !== "string") continue;
      icons[`${style}/${name}`] = [svg.viewBox.join(" "), svg.path, tags];
      // Older names (Font Awesome 4/5) still resolve, so pasted references keep working.
      for (const old of meta.aliases?.names ?? []) aliases[`${style}/${old}`] = `${style}/${name}`;
    }
  }
  return { icons, aliases };
}

const packs: Record<string, () => Built> = {
  "fontawesome-free": fontawesome,
};

const sortKeys = <T>(o: Record<string, T>) =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

for (const [name, build] of Object.entries(packs)) {
  const { icons, aliases } = build();
  const data = { icons: sortKeys(icons), aliases: sortKeys(aliases) };
  writeFileSync(join(out, `${name}.json`), `${JSON.stringify(data)}\n`);
  console.log(
    `${name}: ${Object.keys(icons).length} icons, ${Object.keys(aliases).length} aliases`,
  );
}
