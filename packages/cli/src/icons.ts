/**
 * Node icon provider: files relative to the diagram, https: URLs and data: URIs, plus packs
 * (bundled `builtin:` packs, local folders, local or remote pack.json).
 */
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { type IconProvider, imageIcon, mimeForPath } from "@isodiagrammer/core";
import {
  bundledPack,
  iconFromFile,
  type ListablePack,
  manifestPack,
  packFromFiles,
  parseManifest,
} from "@isodiagrammer/icons";

async function fetchBytes(url: string | URL): Promise<Uint8Array | undefined> {
  const res = await fetch(url);
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : undefined;
}

export async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split(sep).join("/"));
}

const readUnder = (dir: string) => async (file: string) => {
  try {
    return new Uint8Array(await readFile(join(dir, file)));
  } catch {
    return undefined;
  }
};

export async function openPack(src: string, baseDir: string): Promise<ListablePack | undefined> {
  if (src.startsWith("builtin:")) return bundledPack(src.slice("builtin:".length));
  if (/^https?:\/\//.test(src)) {
    const url = new URL(src.endsWith("/") ? `${src}pack.json` : src);
    const bytes = await fetchBytes(url);
    const manifest = bytes && parseManifest(bytes);
    return manifest && manifestPack(manifest, (file) => fetchBytes(new URL(file, url)));
  }
  const path = isAbsolute(src) ? src : resolve(baseDir, src);
  const info = await stat(path).catch(() => undefined);
  if (info?.isDirectory())
    return packFromFiles(basename(path), await listFiles(path), readUnder(path));
  if (info?.isFile()) {
    const manifest = parseManifest(await readFile(path));
    return manifest && manifestPack(manifest, readUnder(resolve(path, "..")));
  }
  return undefined;
}

export function nodeIconProvider(baseDir: string): IconProvider {
  return {
    async load(src) {
      if (src.startsWith("data:")) return imageIcon(src);
      if (/^https?:\/\//.test(src)) {
        const res = await fetch(src);
        if (!res.ok) return undefined;
        const mime = res.headers.get("content-type")?.split(";")[0] ?? mimeForPath(src);
        if (!mime?.startsWith("image/")) return undefined;
        const ext = mime === "image/svg+xml" ? "svg" : (mime.split("/")[1] ?? "");
        return iconFromFile(`icon.${ext}`, new Uint8Array(await res.arrayBuffer()));
      }
      const path = isAbsolute(src) ? src : resolve(baseDir, src);
      try {
        return iconFromFile(path, new Uint8Array(await readFile(path)));
      } catch {
        return undefined;
      }
    },
    pack: (src) => openPack(src, baseDir).catch(() => undefined),
  };
}
