/**
 * Turn a vendor's icon download into a pack (PLAN.md §8.3). AWS, Azure and Google Cloud
 * icons may be used in diagrams but not redistributed inside a tool, so instead of bundling
 * them, users convert their own official download: `isodiagram icons import aws <zip>`, or
 * an upload in the web app.
 *
 * Vendor layouts change between releases, so this works from file names rather than exact
 * folder structures: it picks one file per icon (SVG over PNG, sizes nearest 64), derives a
 * short id, and records the folder names as search tags.
 */
import type { PackManifest } from "./pack.ts";
import type { FileMap } from "./zip.ts";

export type Vendor = "aws" | "azure" | "gcp" | "generic";
export const VENDORS: Vendor[] = ["aws", "azure", "gcp", "generic"];

const INFO: Record<Vendor, Omit<PackManifest, "icons">> = {
  aws: {
    name: "AWS Architecture Icons",
    license: "AWS terms: use in diagrams; not for redistribution",
    attribution: "AWS Architecture Icons © Amazon Web Services, Inc.",
    homepage: "https://aws.amazon.com/architecture/icons/",
  },
  azure: {
    name: "Azure Architecture Icons",
    license: "Microsoft terms: use in diagrams; not for redistribution",
    attribution: "Azure Architecture Icons © Microsoft Corporation",
    homepage: "https://learn.microsoft.com/azure/architecture/icons/",
  },
  gcp: {
    name: "Google Cloud Icons",
    license: "Google terms: use in diagrams; not for redistribution",
    attribution: "Google Cloud icons © Google LLC",
    homepage: "https://cloud.google.com/icons",
  },
  generic: { name: "Imported icons" },
};

export function detectVendor(paths: readonly string[]): Vendor {
  const all = paths.join("\n");
  if (/(^|\/)(Arch|Res)_|Architecture-Service-Icons|Resource-Icons_/m.test(all)) return "aws";
  if (/\d+-icon-service-/.test(all)) return "azure";
  if (/-512-color|google[-_ ]?cloud|(^|\/)gcp/im.test(all)) return "gcp";
  return "generic";
}

export const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const words = (s: string) =>
  s
    .replace(/[_-]+/g, " ")
    .split(/\s+/)
    .map((w) => w.toLowerCase())
    .filter((w) => w.length > 1 && !/^\d+$/.test(w));

interface Candidate {
  id: string;
  file: string;
  tags: string[];
  score: number;
}

/** Lower is better: SVG beats raster, then the size nearest 64 px. */
function score(path: string): number {
  const ext = path.toLowerCase().split(".").pop();
  const m = /[_-](\d{2,3})(?:@\dx)?\.[a-z]+$/i.exec(path) ?? /\/(\d{2,3})\//.exec(path);
  const size = m ? Number(m[1]) : 64;
  return (ext === "svg" ? 0 : 1000) + Math.abs(size - 64);
}

const ext = (p: string) => p.toLowerCase().split(".").pop() ?? "";
const base = (p: string) => (p.split("/").pop() ?? p).replace(/\.[^.]+$/, "");
const dirs = (p: string) => p.split("/").slice(0, -1);
// Size tokens (`_64`, `_48@5x`, anywhere) and colour-format suffixes. Light/dark variants are
// distinct icons, so they stay.
const stripSize = (name: string) =>
  name.replace(/[_-]\d{2,3}(@\dx)?(?=[_-]|$)/g, "").replace(/(-512-color|-color|-rgb)+$/i, "");

function candidate(vendor: Vendor, path: string): Candidate | undefined {
  if (ext(path) !== "svg" && ext(path) !== "png") return undefined;
  const folders = dirs(path);
  const name = base(path);
  const tags = [...new Set([...folders.flatMap(words), ...words(name)])];

  if (vendor === "aws") {
    const top = folders.find((f) => /Icons/i.test(f)) ?? folders[0] ?? "";
    const kind = /Resource/i.test(top)
      ? "resource"
      : /Group/i.test(top)
        ? "group"
        : /Category/i.test(top) || /^Arch-Category_/.test(name)
          ? "category"
          : "service";
    const clean = stripSize(name.replace(/^(Arch|Res|Arch-Category)_/, "")).replace(
      /^(Amazon|AWS)[-_ ]/,
      "",
    );
    if (!clean) return undefined;
    return { id: `${kind}/${slug(clean)}`, file: path, tags, score: score(path) };
  }
  if (vendor === "azure") {
    const category = folders.at(-1) ?? "other";
    const clean = stripSize(name.replace(/^\d+-icon-service-/, ""));
    if (!clean) return undefined;
    return { id: `${slug(category)}/${slug(clean)}`, file: path, tags, score: score(path) };
  }
  if (vendor === "gcp") {
    const clean = stripSize(name);
    if (!clean) return undefined;
    return { id: slug(clean), file: path, tags, score: score(path) };
  }
  // Generic: keep the folder structure, minus size folders like 64/ or svg/.
  const kept = folders.filter((f) => !/^(\d+|svg|png|icons?)$/i.test(f)).map(slug);
  return {
    id: [...kept, slug(stripSize(name) || name)].filter(Boolean).join("/"),
    file: path,
    tags,
    score: score(path),
  };
}

export interface ImportResult {
  manifest: PackManifest;
  /** output files: `<id>.svg` / `<id>.png`, next to pack.json */
  files: FileMap;
}

export function importIcons(vendor: Vendor, input: FileMap, name?: string): ImportResult {
  const best = new Map<string, Candidate>();
  for (const path of [...input.keys()].sort()) {
    const c = candidate(vendor, path);
    if (!c?.id) continue;
    const prev = best.get(c.id);
    if (!prev || c.score < prev.score) best.set(c.id, c);
  }
  const manifest: PackManifest = { ...INFO[vendor], icons: {} };
  if (name) manifest.name = name;
  const files: FileMap = new Map();
  for (const c of [...best.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const file = `${c.id}.${ext(c.file)}`;
    manifest.icons[c.id] = { file, tags: c.tags };
    files.set(file, input.get(c.file) as Uint8Array);
  }
  return { manifest, files };
}
