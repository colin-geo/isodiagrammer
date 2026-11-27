/**
 * Browser icon provider: data: URIs, http(s)/relative URLs fetched and inlined, and packs
 * (bundled `builtin:` packs, loaded on first use, and pack.json URLs).
 */
import { type IconPack, type IconProvider, imageIcon, mimeForPath } from "@isodiagrammer/core";
import { bundledPack, iconFromFile, manifestPack, parseManifest } from "@isodiagrammer/icons";

async function fetchBytes(url: URL): Promise<Uint8Array | undefined> {
  const res = await fetch(url);
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : undefined;
}

async function openPack(src: string, base: string): Promise<IconPack | undefined> {
  if (src.startsWith("builtin:")) return bundledPack(src.slice("builtin:".length));
  const url = new URL(src.endsWith("/") ? `${src}pack.json` : src, base);
  const bytes = await fetchBytes(url);
  const manifest = bytes && parseManifest(bytes);
  return manifest && manifestPack(manifest, (file) => fetchBytes(new URL(file, url)));
}

export function browserIconProvider(base: string): IconProvider {
  const cache = new Map<string, Promise<ReturnType<typeof imageIcon> | undefined>>();
  const packs = new Map<string, Promise<IconPack | undefined>>();
  const load = async (src: string) => {
    if (src.startsWith("data:")) return imageIcon(src);
    const res = await fetch(new URL(src, base));
    if (!res.ok) return undefined;
    const mime = res.headers.get("content-type")?.split(";")[0] ?? mimeForPath(src);
    if (!mime?.startsWith("image/")) return undefined;
    const ext = mime === "image/svg+xml" ? "svg" : (mime.split("/")[1] ?? "");
    return iconFromFile(`icon.${ext}`, new Uint8Array(await res.arrayBuffer()));
  };
  return {
    load(src) {
      let p = cache.get(src);
      if (!p) {
        p = load(src).catch(() => undefined);
        cache.set(src, p);
      }
      return p;
    },
    pack(src) {
      let p = packs.get(src);
      if (!p) {
        p = openPack(src, base).catch(() => undefined);
        packs.set(src, p);
      }
      return p;
    },
  };
}
