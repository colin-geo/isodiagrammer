import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { strToU8, zipSync } from "fflate";
import { describe, expect, test } from "vitest";

const run = promisify(execFile);
const MAIN = join(import.meta.dirname, "main.ts");
const EXAMPLES = join(import.meta.dirname, "../../../examples");

async function cli(...args: string[]) {
  try {
    const { stdout, stderr } = await run(process.execPath, [MAIN, ...args]);
    return { code: 0, stdout, stderr };
  } catch (e) {
    const err = e as { code: number; stdout: string; stderr: string };
    return { code: err.code, stdout: err.stdout, stderr: err.stderr };
  }
}

const tmp = () => mkdtempSync(join(tmpdir(), "isodiagram-test-"));

describe("isodiagram CLI", () => {
  test("--version and --help", async () => {
    expect((await cli("--version")).stdout).toMatch(/^\d+\.\d+\.\d+/);
    const help = await cli("--help");
    expect(help.code).toBe(0);
    expect(help.stdout).toContain("isodiagram render");
  });

  test("render to SVG", async () => {
    const out = join(tmp(), "d.svg");
    const r = await cli("render", join(EXAMPLES, "pinned.yaml"), "-o", out);
    expect(r.code).toBe(0);
    const svg = readFileSync(out, "utf8");
    expect(svg).toMatch(/^<svg /);
    expect(svg).not.toContain("data-id"); // clean export
  });

  test("SVG export embeds the label font, unless --no-embed-font", async () => {
    const dir = tmp();
    const r = await cli("render", join(EXAMPLES, "pinned.yaml"), "-o", join(dir, "a.svg"));
    expect(r.code).toBe(0);
    const svg = readFileSync(join(dir, "a.svg"), "utf8");
    expect(svg).toMatch(/<style>@font-face\{font-family:"Inter";[^}]*base64,/);
    const plain = join(dir, "b.svg");
    expect(
      (await cli("render", join(EXAMPLES, "pinned.yaml"), "-o", plain, "--no-embed-font")).code,
    ).toBe(0);
    expect(readFileSync(plain, "utf8")).not.toContain("@font-face");
  });

  test("render to PNG", async () => {
    const out = join(tmp(), "d.png");
    const r = await cli("render", join(EXAMPLES, "pinned.yaml"), "-o", out, "--scale", "1");
    expect(r.code).toBe(0);
    expect(readFileSync(out).subarray(1, 4).toString()).toBe("PNG");
  });

  test("local icon files are embedded (SVGs as recolourable symbols)", async () => {
    const dir = tmp();
    writeFileSync(
      join(dir, "logo.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>',
    );
    writeFileSync(join(dir, "d.yaml"), 'version: 1\nresources:\n  a: { icon: "./logo.svg" }\n');
    const r = await cli("render", join(dir, "d.yaml"), "-o", join(dir, "d.svg"));
    expect(r.code).toBe(0);
    expect(r.stderr).not.toContain("W_ICON_NOT_FOUND");
    expect(readFileSync(join(dir, "d.svg"), "utf8")).toContain(
      '<symbol id="icon-0" viewBox="0 0 1 1" overflow="visible"><g fill="currentColor"><rect width="1" height="1"/></g></symbol>',
    );
  });

  test("validate: exit 0 for valid files, 1 with file:line:col diagnostics otherwise", async () => {
    const ok = await cli(
      "validate",
      join(EXAMPLES, "pinned.yaml"),
      join(EXAMPLES, "checkout-platform.yaml"),
    );
    expect(ok.code).toBe(0);
    const bad = await cli("validate", join(EXAMPLES, "invalid", "schema-errors.yaml"));
    expect(bad.code).toBe(1);
    expect(bad.stderr).toMatch(/schema-errors\.yaml:3:18: error E_SCHEMA/);
  });

  test("validate --format json", async () => {
    const file = join(EXAMPLES, "invalid", "semantic-errors.yaml");
    const r = await cli("validate", file, "--format", "json");
    expect(r.code).toBe(1);
    const report = JSON.parse(r.stdout);
    expect(report[file][0]).toMatchObject({ code: "E_GROUP_CYCLE", line: 4, column: 17 });
  });

  test("schema prints JSON Schema", async () => {
    const r = await cli("schema");
    const schema = JSON.parse(r.stdout);
    expect(schema.properties.resources).toBeDefined();
    expect(schema.required).toContain("version");
  });

  test("freeze pins every auto-placed node in place; a second run has nothing to do", async () => {
    const file = join(tmp(), "d.yaml");
    writeFileSync(
      file,
      "version: 1\n# keep me\nresources:\n  a: {}   # and me\n  b: { at: [9, 9] }\nlinks: [a -> b]\n",
    );
    const r = await cli("freeze", file);
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("pinned 1 node");
    const text = readFileSync(file, "utf8");
    expect(text).toMatch(/a: \{ at: \[\d+, \d+\] \} {3}# and me/);
    expect(text).toContain("# keep me");
    expect(text).toContain("b: { at: [9, 9] }");
    const again = await cli("freeze", file, "--stdout");
    expect(again.stdout).toBe(text);
    expect(again.stderr).toContain("nothing to freeze");
  });

  test("freeze refuses a document with errors", async () => {
    const file = join(tmp(), "bad.yaml");
    const bad = "version: 1\nresources:\n  a: { in: nowhere }\n";
    writeFileSync(file, bad);
    expect((await cli("freeze", file)).code).toBe(1);
    expect(readFileSync(file, "utf8")).toBe(bad);
  });

  test("usage errors exit 2", async () => {
    expect((await cli("render", join(EXAMPLES, "pinned.yaml"))).code).toBe(2);
    expect((await cli("render", join(EXAMPLES, "pinned.yaml"), "-o", "x.gif")).code).toBe(2);
    expect((await cli("frobnicate")).code).toBe(2);
    expect((await cli("validate", "/no/such/file.yaml")).code).toBe(2);
  });

  test("icon packs: bundled, a folder next to the diagram, and --icon-pack", async () => {
    const dir = tmp();
    mkdirSync(join(dir, "icons/aws"), { recursive: true });
    writeFileSync(
      join(dir, "icons/aws/ec2.svg"),
      '<svg viewBox="0 0 8 8"><path fill="#ff9900" d="M0 0h8v8z"/></svg>',
    );
    const file = join(dir, "d.yaml");
    writeFileSync(
      file,
      `version: 1
icons:
  packs: { fa: builtin:fontawesome-free, mine: ./icons }
resources:
  db: { icon: fa:solid/database }
  vm: { icon: mine:aws/ec2 }
  other: { icon: extra:aws/ec2 }
`,
    );
    const out = join(dir, "d.svg");
    const r = await cli("render", file, "-o", out, "--icon-pack", `extra=${join(dir, "icons")}`);
    expect(r.stderr).not.toContain("warning");
    expect(r.code).toBe(0);
    const svg = readFileSync(out, "utf8");
    expect(svg).toContain('viewBox="0 0 448 512"'); // Font Awesome database
    expect(svg).toContain('<path fill="currentColor" d="M0 0h8v8z"/>'); // recoloured SVG
    expect(svg).toContain("<metadata>Icons: Font Awesome Free");

    expect((await cli("validate", file, "--icon-pack", "bad")).code).toBe(2);
  });

  test("icons import turns a vendor zip into a pack; icons list shows its ids", async () => {
    const dir = tmp();
    const icon = (c: string) =>
      strToU8(`<svg viewBox="0 0 4 4"><path fill="${c}" d="M0 0h4v4z"/></svg>`);
    writeFileSync(
      join(dir, "Asset-Package.zip"),
      zipSync({
        "Asset-Package/Architecture-Service-Icons_07312024/Arch_Compute/64/Arch_Amazon-EC2_64.svg":
          icon("#ed7100"),
        "Asset-Package/Architecture-Service-Icons_07312024/Arch_Compute/16/Arch_Amazon-EC2_16.svg":
          icon("#000"),
      }),
    );
    const out = join(dir, "aws");
    const r = await cli("icons", "import", "auto", join(dir, "Asset-Package.zip"), "-o", out);
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("imported 1 aws icons");
    const manifest = JSON.parse(readFileSync(join(out, "pack.json"), "utf8"));
    expect(manifest.name).toBe("AWS Architecture Icons");
    expect(manifest.icons["service/ec2"].file).toBe("service/ec2.svg");
    expect(readFileSync(join(out, "service/ec2.svg"), "utf8")).toContain("#ed7100");

    const list = await cli("icons", "list", join(out, "pack.json"));
    expect(list.stdout).toMatch(/^service\/ec2\t/);
    const k8s = await cli("icons", "list", "builtin:kubernetes", "--search", "pod");
    expect(k8s.stdout.split("\n")[0]).toMatch(/^resources\/labeled\/pod\t/);

    // Refuses to scatter files into a folder that has other things in it.
    expect(
      (await cli("icons", "import", "aws", join(dir, "Asset-Package.zip"), "-o", dir)).code,
    ).toBe(2);
  });
});
