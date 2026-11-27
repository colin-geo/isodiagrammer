/**
 * The pack format (PLAN.md §8.1), independent of where the files come from. Platforms
 * supply a `read(file)` function (filesystem, fetch, zip, IndexedDB) and get an IconPack.
 *
 * A pack is either a folder of SVG/PNG files, where the id is the relative path without
 * extension, or a pack.json manifest listing the icons next to it.
 */
import {
  type IconPack,
  type IconPackInfo,
  imageIcon,
  type LoadedIcon,
  mimeForPath,
  parseSvgIcon,
} from "@isodiagrammer/core";
import { z } from "zod";

export interface IconEntry {
  id: string;
  tags: string[];
}

/** A pack that can also enumerate its icons, for the picker. */
export interface ListablePack extends IconPack {
  list(): Promise<IconEntry[]>;
}

export type ReadFile = (file: string) => Promise<Uint8Array | undefined>;

export const PackManifest = z.object({
  name: z.string().min(1),
  version: z.string().optional(),
  license: z.string().optional(),
  attribution: z.string().optional(),
  homepage: z.string().optional(),
  icons: z.record(
    z.string().min(1),
    z.object({
      file: z.string().min(1),
      tags: z.array(z.string()).optional(),
      monochrome: z.boolean().optional(),
    }),
  ),
});
export type PackManifest = z.infer<typeof PackManifest>;

export const ICON_EXTENSIONS = ["svg", "png", "jpg", "jpeg", "webp", "gif"];

const decoder = new TextDecoder();

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Bytes of an icon file → icon. SVGs are sanitised into recolourable symbols. */
export function iconFromFile(
  file: string,
  bytes: Uint8Array,
  monochrome?: boolean,
): LoadedIcon | undefined {
  const mime = mimeForPath(file);
  if (!mime) return undefined;
  if (mime === "image/svg+xml")
    return parseSvgIcon(decoder.decode(bytes), monochrome === undefined ? {} : { monochrome });
  return imageIcon(`data:${mime};base64,${toBase64(bytes)}`);
}

/** Pack files must stay inside the pack: relative, forward slashes, no `..`. */
export function isSafeRelative(file: string): boolean {
  return (
    !/^[a-z][a-z0-9+.-]*:/i.test(file) &&
    !file.startsWith("/") &&
    !file.includes("\\") &&
    !file.split("/").some((seg) => seg === ".." || seg === "")
  );
}

/** Files are only read (and parsed) once, the first time an icon is used. */
function cachedLoader(
  resolveFile: (id: string) => { file: string; monochrome?: boolean | undefined } | undefined,
  read: ReadFile,
) {
  const cache = new Map<string, Promise<LoadedIcon | undefined>>();
  return (id: string) => {
    let p = cache.get(id);
    if (!p) {
      const entry = resolveFile(id);
      p =
        entry && isSafeRelative(entry.file)
          ? read(entry.file)
              .then((bytes) =>
                bytes ? iconFromFile(entry.file, bytes, entry.monochrome) : undefined,
              )
              .catch(() => undefined)
          : Promise.resolve(undefined);
      cache.set(id, p);
    }
    return p;
  };
}

/** Parse a pack.json. Undefined if it isn't valid JSON or doesn't match the format. */
export function parseManifest(bytes: Uint8Array | string): PackManifest | undefined {
  try {
    const json = JSON.parse(typeof bytes === "string" ? bytes : decoder.decode(bytes));
    const r = PackManifest.safeParse(json);
    return r.success ? r.data : undefined;
  } catch {
    return undefined;
  }
}

/** The licence and attribution fields of a manifest. */
export const manifestInfo = (m: PackManifest): IconPackInfo => {
  const info: IconPackInfo = { name: m.name };
  if (m.version) info.version = m.version;
  if (m.license) info.license = m.license;
  if (m.attribution) info.attribution = m.attribution;
  if (m.homepage) info.homepage = m.homepage;
  return info;
};

/** A pack described by a manifest; `read` resolves files relative to the manifest. */
export function manifestPack(manifest: PackManifest, read: ReadFile): ListablePack {
  const entries = manifest.icons;
  return {
    info: manifestInfo(manifest),
    load: cachedLoader((id) => (Object.hasOwn(entries, id) ? entries[id] : undefined), read),
    list: async () =>
      Object.entries(entries)
        .map(([id, e]) => ({ id, tags: e.tags ?? [] }))
        .sort((a, b) => a.id.localeCompare(b.id)),
  };
}

/** A folder of icon files: `files` are relative paths with forward slashes. */
export function folderPack(info: IconPackInfo, files: string[], read: ReadFile): ListablePack {
  const byId = new Map<string, string>();
  for (const f of [...files].sort()) {
    const ext = f.toLowerCase().split(".").pop() ?? "";
    if (!ICON_EXTENSIONS.includes(ext) || !f.includes(".")) continue;
    const id = f.replace(/\.[^./]+$/, "");
    // Prefer SVG when the same icon exists in several formats.
    if (!byId.has(id) || ext === "svg") byId.set(id, f);
  }
  return {
    info,
    load: cachedLoader((id) => {
      const file = byId.get(id);
      return file ? { file } : undefined;
    }, read),
    list: async () => [...byId.keys()].sort().map((id) => ({ id, tags: [] })),
  };
}

/** A pack from a set of files that may or may not include a pack.json at the root. */
export async function packFromFiles(
  fallbackName: string,
  files: string[],
  read: ReadFile,
): Promise<ListablePack | undefined> {
  if (files.includes("pack.json")) {
    const bytes = await read("pack.json");
    const manifest = bytes && parseManifest(bytes);
    return manifest ? manifestPack(manifest, read) : undefined;
  }
  const pack = folderPack({ name: fallbackName }, files, read);
  return (await pack.list()).length > 0 ? pack : undefined;
}
