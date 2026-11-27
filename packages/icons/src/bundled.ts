/// <reference path="./packs.d.ts" />
/**
 * Bundled packs (`builtin:<name>` under icons.packs). Each pack's data is a separate JSON
 * module, imported on first use, so bundlers split it into its own lazily loaded chunk.
 */
import type { LoadedIcon } from "@isodiagrammer/core";
import { BUNDLED_INFO, type BundledPackName } from "./bundled-info.ts";
import type { ListablePack } from "./pack.ts";

interface BundledData {
  icons: Record<string, [viewBox: string, d: string, tags: string[]]>;
  aliases: Record<string, string>;
}

// Cast through unknown: consumers that resolve JSON modules would otherwise infer the
// literal type of the whole file.
const DATA = {
  "fontawesome-free": () => import("../packs/fontawesome-free.json", { with: { type: "json" } }),
} as unknown as Record<BundledPackName, () => Promise<{ default: BundledData }>>;

export const BUNDLED_PACKS = Object.keys(BUNDLED_INFO) as BundledPackName[];

const isBundled = (name: string): name is BundledPackName => Object.hasOwn(BUNDLED_INFO, name);

const opened = new Map<string, Promise<ListablePack>>();

/** Open a bundled pack by name (without the `builtin:` prefix). */
export function bundledPack(name: string): Promise<ListablePack> | undefined {
  if (!isBundled(name)) return undefined;
  let p = opened.get(name);
  if (!p) {
    p = DATA[name]().then(({ default: data }) => {
      const get = (id: string) => {
        const key = Object.hasOwn(data.icons, id) ? id : data.aliases[id];
        return key !== undefined && Object.hasOwn(data.icons, key) ? data.icons[key] : undefined;
      };
      return {
        info: BUNDLED_INFO[name],
        load: async (id: string): Promise<LoadedIcon | undefined> => {
          const entry = get(id);
          if (!entry) return undefined;
          const [viewBox, d] = entry;
          return { viewBox, body: `<path fill="currentColor" d="${d}"/>`, monochrome: true };
        },
        list: async () => Object.entries(data.icons).map(([id, [, , tags]]) => ({ id, tags })),
      };
    });
    opened.set(name, p);
  }
  return p;
}
