/**
 * Zip archives → a flat file map, for packs uploaded in the web app and vendor downloads
 * given to `isodiagram icons import`. Platform-neutral (fflate).
 */
import { unzipSync } from "fflate";

export type FileMap = Map<string, Uint8Array>;

/** Limits against zip bombs; real icon packs are far below these. */
export const ZIP_LIMITS = { files: 20_000, bytes: 300 * 1024 * 1024, depth: 2 };

const junk = (path: string) =>
  path.endsWith("/") ||
  path.split("/").some((seg) => seg === "__MACOSX" || seg.startsWith(".") || seg === "..");

/**
 * Unpack a zip. Zips nested inside it (vendor downloads often have them) are unpacked in
 * place, with their name minus `.zip` as a folder. Throws if the limits are exceeded.
 */
export function unzipFiles(bytes: Uint8Array, depth = 0): FileMap {
  let count = 0;
  let total = 0;
  const raw = unzipSync(bytes, {
    filter: (f) => {
      if (junk(f.name)) return false;
      count++;
      total += f.originalSize;
      if (count > ZIP_LIMITS.files || total > ZIP_LIMITS.bytes)
        throw new Error("archive is too large to be an icon pack");
      return true;
    },
  });
  const out: FileMap = new Map();
  for (const [name, data] of Object.entries(raw)) {
    const path = name.replace(/\\/g, "/").replace(/^\/+/, "");
    if (path.toLowerCase().endsWith(".zip") && depth < ZIP_LIMITS.depth) {
      const prefix = path.slice(0, -4);
      for (const [inner, d] of unzipFiles(data, depth + 1)) out.set(`${prefix}/${inner}`, d);
    } else {
      out.set(path, data);
    }
  }
  return out;
}

/** If every file sits under one top-level folder, drop that folder from the paths. */
export function stripCommonRoot(files: FileMap): FileMap {
  const paths = [...files.keys()];
  const first = paths[0]?.split("/")[0];
  if (!first || !paths.every((p) => p.startsWith(`${first}/`))) return files;
  return new Map([...files].map(([p, d]) => [p.slice(first.length + 1), d]));
}
