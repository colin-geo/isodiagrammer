/**
 * Copies @tinyscape/core's package.json version into its VERSION constant. Core can't read
 * package.json itself (no Node APIs), so this runs after `changeset version`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const core = join(import.meta.dirname, "../packages/core");
const { version } = JSON.parse(readFileSync(join(core, "package.json"), "utf8"));
const file = join(core, "src/index.ts");
const src = readFileSync(file, "utf8");
const next = src.replace(/export const VERSION = "[^"]*";/, `export const VERSION = "${version}";`);
if (next === src && !src.includes(`VERSION = "${version}"`)) throw new Error("VERSION not found");
writeFileSync(file, next);
console.log(`VERSION = ${version}`);
