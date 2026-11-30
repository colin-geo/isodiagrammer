/**
 * Opening icon packs in the browser (worker and main thread alike), turning uploads into
 * local packs, and choosing names when the picker declares a pack in the document.
 */
import type { IconPackInfo } from "@isodiagrammer/core";
import {
  BUNDLED_INFO,
  type BundledPackName,
  bundledPack,
  detectVendor,
  type FileMap,
  importIcons,
  type ListablePack,
  manifestInfo,
  manifestPack,
  packFromFiles,
  parseManifest,
  slug,
  stripCommonRoot,
  unzipFiles,
} from "@isodiagrammer/icons";
import { getLocalPackFiles, getLocalPackMeta } from "./local-packs.ts";

async function fetchBytes(url: URL): Promise<Uint8Array | undefined> {
  const res = await fetch(url);
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : undefined;
}

const localCache = new Map<string, { updated: number; pack: Promise<ListablePack | undefined> }>();

/** A `local:<name>` pack; re-read only when it has been replaced since it was cached. */
async function localPack(name: string): Promise<ListablePack | undefined> {
  const meta = await getLocalPackMeta(name);
  if (!meta) return undefined;
  const cached = localCache.get(name);
  if (cached?.updated === meta.updated) return cached.pack;
  const pack = getLocalPackFiles(name).then(async (files) => {
    if (!files) return undefined;
    const p = await packFromFiles(name, [...files.keys()], async (f) => files.get(f));
    return p && { ...p, info: meta.info };
  });
  localCache.set(name, { updated: meta.updated, pack });
  return pack;
}

/** builtin:<name>, local:<name>, or a pack.json URL (relative to `base`). */
export async function openPackSource(src: string, base: string): Promise<ListablePack | undefined> {
  if (src.startsWith("builtin:")) return bundledPack(src.slice("builtin:".length));
  if (src.startsWith("local:")) return localPack(src.slice("local:".length));
  const url = new URL(src.endsWith("/") ? `${src}pack.json` : src, base);
  const bytes = await fetchBytes(url);
  const manifest = bytes && parseManifest(bytes);
  return manifest && manifestPack(manifest, (file) => fetchBytes(new URL(file, url)));
}

export const isLocalSource = (src: string) => src.startsWith("local:");

/** Short names the picker uses when it declares a bundled pack. */
const PREFERRED: Record<BundledPackName, string> = { "fontawesome-free": "fa", kubernetes: "k8s" };

export const BUNDLED_SOURCES = (Object.keys(BUNDLED_INFO) as BundledPackName[]).map((name) => ({
  src: `builtin:${name}`,
  info: BUNDLED_INFO[name] as IconPackInfo,
  preferred: PREFERRED[name],
}));

/**
 * The name to use for `src` in a document whose icons.packs is `declared`: the existing name
 * if it's already declared, else `preferred` (made unique). `isNew` says whether the
 * document needs the declaration added.
 */
export function packNameFor(
  declared: Record<string, string>,
  src: string,
  preferred: string,
): { name: string; isNew: boolean } {
  const existing = Object.entries(declared).find(([, s]) => s === src);
  if (existing) return { name: existing[0], isNew: false };
  let base = slug(preferred) || "icons";
  if (base.length < 2 || !/^[a-z_]/.test(base)) base = `p-${base}`;
  let name = base;
  for (let i = 2; name in declared; i++) name = `${base}${i}`;
  return { name, isNew: true };
}

/** What the icon picker hands to the app: a reference, plus the pack to declare if needed. */
export interface IconPick {
  /** the reference to write, e.g. fa:solid/database */
  ref: string;
  /** set when the document doesn't declare the pack yet */
  pack: { name: string; src: string } | undefined;
}

/** dataTransfer type for icons dragged from the picker onto the preview */
export const ICON_DRAG_TYPE = "application/x-isodiagram-icon";

export interface Upload {
  /** suggested pack name */
  name: string;
  info: IconPackInfo;
  files: FileMap;
  count: number;
}

/**
 * Turn an uploaded zip or folder into pack files. A pack.json or a plain folder of icons is
 * kept as it is; a recognised vendor download (AWS, Azure, Google Cloud) is converted the
 * same way as `isodiagram icons import`.
 */
export async function prepareUpload(input: FileMap, fallbackName: string): Promise<Upload> {
  const files = stripCommonRoot(input);
  const read = async (f: string) => files.get(f);
  if (files.has("pack.json")) {
    const pack = await packFromFiles(fallbackName, [...files.keys()], read);
    if (!pack) throw new Error("pack.json isn't a valid icon pack manifest");
    return { name: fallbackName, info: pack.info, files, count: (await pack.list()).length };
  }
  const vendor = detectVendor([...files.keys()]);
  if (vendor !== "generic") {
    const { manifest, files: out } = importIcons(vendor, files);
    out.set("pack.json", new TextEncoder().encode(JSON.stringify(manifest)));
    const count = Object.keys(manifest.icons).length;
    return { name: vendor, info: manifestInfo(manifest), files: out, count };
  }
  const pack = await packFromFiles(fallbackName, [...files.keys()], read);
  const count = pack ? (await pack.list()).length : 0;
  if (count === 0) throw new Error("no SVG or PNG icons found");
  // Keep only the icon files: a folder upload may contain much else.
  const icons = new Map([...files].filter(([p]) => /\.(svg|png|jpe?g|webp|gif)$/i.test(p)));
  return { name: fallbackName, info: { name: fallbackName }, files: icons, count };
}

/** Files from a zip upload or an `<input webkitdirectory>` selection. */
export async function readUpload(fileList: FileList | File[]): Promise<FileMap> {
  const list = [...fileList];
  if (list.length === 1 && list[0]?.name.toLowerCase().endsWith(".zip"))
    return unzipFiles(new Uint8Array(await (list[0] as File).arrayBuffer()));
  const out: FileMap = new Map();
  for (const f of list) {
    const path = (f.webkitRelativePath || f.name).replace(/\\/g, "/");
    if (path.split("/").some((seg) => seg.startsWith(".") || seg === "__MACOSX")) continue;
    out.set(path, new Uint8Array(await f.arrayBuffer()));
  }
  return out;
}
