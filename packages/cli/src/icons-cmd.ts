/** `isodiagram icons import|list` (PLAN.md §8.3, §9.1). */
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  detectVendor,
  type FileMap,
  importIcons,
  stripCommonRoot,
  unzipFiles,
  VENDORS,
  type Vendor,
} from "@isodiagrammer/icons";
import { listFiles, openPack } from "./icons.ts";

export class IconsUsageError extends Error {}

async function readInput(path: string): Promise<FileMap> {
  const info = await stat(path).catch(() => undefined);
  if (!info) throw new IconsUsageError(`not found: ${path}`);
  if (info.isFile()) return stripCommonRoot(unzipFiles(new Uint8Array(await readFile(path))));
  const files: FileMap = new Map();
  for (const f of await listFiles(path))
    files.set(f, new Uint8Array(await readFile(join(path, f))));
  return files;
}

/** Convert a vendor download (zip or unpacked folder) into a pack folder with pack.json. */
export async function importCommand(
  vendorArg: string | undefined,
  input: string | undefined,
  output: string | undefined,
  name: string | undefined,
  log: (s: string) => void,
): Promise<number> {
  if (!vendorArg || !input || !output)
    throw new IconsUsageError("icons import needs <vendor> <zip|folder> -o <dir>");
  if (vendorArg !== "auto" && !VENDORS.includes(vendorArg as Vendor))
    throw new IconsUsageError(`vendor must be auto, ${VENDORS.join(", ")}`);
  const outDir = resolve(output);
  const existing: string[] = await readdir(outDir).catch(() => []);
  if (existing.length > 0 && !existing.includes("pack.json"))
    throw new IconsUsageError(`${output} isn't empty (and isn't a pack); choose a new folder`);

  const files = await readInput(resolve(input));
  const vendor = vendorArg === "auto" ? detectVendor([...files.keys()]) : (vendorArg as Vendor);
  const { manifest, files: out } = importIcons(vendor, files, name);
  if (out.size === 0) {
    log(`no SVG or PNG icons found in ${input}`);
    return 1;
  }
  for (const [file, bytes] of out) {
    const path = join(outDir, file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  await writeFile(join(outDir, "pack.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  log(`imported ${out.size} ${vendor} icons → ${join(output, "pack.json")}`);
  log(`use it with:  icons: { packs: { ${vendor === "generic" ? "mine" : vendor}: ${output} } }`);
  return 0;
}

/** Print the ids (and tags) in a pack, optionally filtered. */
export async function listCommand(
  src: string | undefined,
  search: string | undefined,
  print: (s: string) => void,
): Promise<number> {
  if (!src)
    throw new IconsUsageError("icons list needs a pack: builtin:<name>, a folder or pack.json");
  const pack = await openPack(src, process.cwd());
  if (!pack) {
    print(`icon pack not found: ${src}`);
    return 1;
  }
  const q = search?.toLowerCase();
  const all = await pack.list();
  // Id matches first, then tag matches.
  const hits = q
    ? [
        ...all.filter((e) => e.id.toLowerCase().includes(q)),
        ...all.filter(
          (e) => !e.id.toLowerCase().includes(q) && e.tags.some((t) => t.toLowerCase().includes(q)),
        ),
      ]
    : all;
  for (const e of hits) print(e.tags.length ? `${e.id}	${e.tags.join(", ")}` : e.id);
  return 0;
}
