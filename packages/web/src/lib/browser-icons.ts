/**
 * Browser icon provider: data: URIs, http(s)/relative URLs fetched and inlined, and packs
 * (bundled, uploaded `local:` packs, and pack.json URLs; see packs.ts).
 */
import { type IconPack, type IconProvider, imageIcon, mimeForPath } from "@isodiagrammer/core";
import { iconFromFile } from "@isodiagrammer/icons";
import { isLocalSource, openPackSource } from "./packs.ts";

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
      // Uploaded packs can be replaced or deleted at any time; packs.ts caches them by version.
      if (isLocalSource(src)) return openPackSource(src, base).catch(() => undefined);
      let p = packs.get(src);
      if (!p) {
        p = openPackSource(src, base).catch(() => undefined);
        packs.set(src, p);
      }
      return p;
    },
  };
}
