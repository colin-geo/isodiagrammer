/**
 * Bundled packs (`builtin:<name>` under icons.packs). Each pack's data is a separate generated
 * module, imported on first use, so bundlers split it into its own lazily loaded chunk.
 */
import type { LoadedIcon } from "@isodiagrammer/core";
import { BUNDLED_INFO, type BundledPackName } from "./bundled-info.ts";
import type { ListablePack } from "./pack.ts";

/** See scripts/build-packs.ts for the format. */
type Entry =
  | [viewBox: string, d: string, tags: string[]]
  | [viewBox: string, body: string, tags: string[], monochrome: false];
interface BundledData {
  icons: Record<string, Entry>;
  aliases: Record<string, string>;
}

const DATA: Record<BundledPackName, () => Promise<{ default: BundledData }>> = {
  "fontawesome-free": () => import("../packs/fontawesome-free.js"),
  kubernetes: () => import("../packs/kubernetes.js"),
};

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
          if (entry[3] === false) return { viewBox, body: d, monochrome: false };
          return { viewBox, body: `<path fill="currentColor" d="${d}"/>`, monochrome: true };
        },
        list: async () => Object.entries(data.icons).map(([id, [, , tags]]) => ({ id, tags })),
      };
    });
    opened.set(name, p);
  }
  return p;
}
