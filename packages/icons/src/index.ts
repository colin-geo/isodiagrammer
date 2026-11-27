/**
 * @isodiagrammer/icons — the icon pack format, loaders and bundled packs (PLAN.md §8).
 * Platform code (CLI, web) supplies file access; everything here is platform-neutral.
 */

export { BUNDLED_PACKS, bundledPack } from "./bundled.ts";
export { BUNDLED_INFO, type BundledPackName } from "./bundled-info.ts";
export {
  folderPack,
  ICON_EXTENSIONS,
  type IconEntry,
  iconFromFile,
  isSafeRelative,
  type ListablePack,
  manifestInfo,
  manifestPack,
  PackManifest,
  packFromFiles,
  parseManifest,
  type ReadFile,
} from "./pack.ts";
export {
  detectVendor,
  type ImportResult,
  importIcons,
  slug,
  VENDORS,
  type Vendor,
} from "./vendor.ts";
export { type FileMap, stripCommonRoot, unzipFiles, ZIP_LIMITS } from "./zip.ts";
