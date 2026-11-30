import { compile } from "@isodiagrammer/core";
import { describe, expect, test } from "vitest";
import { BUNDLED_PACKS, bundledPack } from "./bundled.ts";
import { BUNDLED_INFO } from "./bundled-info.ts";
import { folderPack, isSafeRelative, manifestPack, packFromFiles, parseManifest } from "./pack.ts";

const enc = new TextEncoder();
const SVG = enc.encode('<svg viewBox="0 0 10 10"><path fill="#123456" d="M0 0h10v10z"/></svg>');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);

const reader = (files: Record<string, Uint8Array>) => {
  const reads: string[] = [];
  return {
    reads,
    read: async (f: string) => {
      reads.push(f);
      return files[f];
    },
  };
};

describe("folder packs", () => {
  test("ids are paths without extension; SVG wins over raster; non-icons ignored", async () => {
    const { read } = reader({ "aws/ec2.svg": SVG, "aws/ec2.png": PNG, "s3.png": PNG });
    const pack = folderPack(
      { name: "Mine" },
      ["aws/ec2.png", "aws/ec2.svg", "s3.png", "README.md", "LICENSE"],
      read,
    );
    expect(await pack.list()).toEqual([
      { id: "aws/ec2", tags: [] },
      { id: "s3", tags: [] },
    ]);
    const ec2 = await pack.load("aws/ec2");
    expect(ec2?.monochrome).toBe(true);
    expect(ec2?.body).toContain("currentColor");
    expect((await pack.load("s3"))?.body).toContain('href="data:image/png;base64,iVBORw=="');
    expect(await pack.load("README")).toBeUndefined();
  });

  test("files are read once and only when used", async () => {
    const r = reader({ "a.svg": SVG, "b.svg": SVG });
    const pack = folderPack({ name: "x" }, ["a.svg", "b.svg"], r.read);
    await Promise.all([pack.load("a"), pack.load("a")]);
    await pack.load("a");
    expect(r.reads).toEqual(["a.svg"]);
  });
});

describe("manifest packs", () => {
  const manifest = {
    name: "Acme",
    version: "1.0",
    license: "MIT",
    icons: {
      widget: { file: "svg/widget.svg", tags: ["gadget"] },
      logo: { file: "svg/widget.svg", monochrome: false },
      escape: { file: "../secret.svg" },
      abs: { file: "/etc/passwd.svg" },
      url: { file: "https://example.com/x.svg" },
    },
  };

  test("parses pack.json and loads icons relative to it", async () => {
    const parsed = parseManifest(JSON.stringify(manifest));
    expect(parsed).toBeDefined();
    const r = reader({ "svg/widget.svg": SVG });
    const pack = manifestPack(parsed as NonNullable<typeof parsed>, r.read);
    expect(pack.info).toEqual({ name: "Acme", version: "1.0", license: "MIT" });
    expect((await pack.load("widget"))?.monochrome).toBe(true);
    expect((await pack.load("logo"))?.monochrome).toBe(false);
    expect((await pack.list()).find((e) => e.id === "widget")?.tags).toEqual(["gadget"]);
  });

  test("files outside the pack are never read", async () => {
    const r = reader({});
    const pack = manifestPack(manifest, r.read);
    for (const id of ["escape", "abs", "url", "toString", "__proto__"])
      expect(await pack.load(id)).toBeUndefined();
    expect(r.reads).toEqual([]);
  });

  test("invalid manifests are rejected", () => {
    expect(parseManifest("{")).toBeUndefined();
    expect(parseManifest(JSON.stringify({ name: "x" }))).toBeUndefined();
    expect(parseManifest(JSON.stringify({ name: "x", icons: { a: {} } }))).toBeUndefined();
  });

  test("packFromFiles prefers pack.json, else scans the folder", async () => {
    const withManifest = await packFromFiles(
      "fallback",
      ["pack.json", "svg/widget.svg"],
      reader({ "pack.json": enc.encode(JSON.stringify(manifest)) }).read,
    );
    expect(withManifest?.info.name).toBe("Acme");
    const folder = await packFromFiles("fallback", ["a.svg"], reader({}).read);
    expect(folder?.info.name).toBe("fallback");
    expect(await packFromFiles("empty", ["notes.txt"], reader({}).read)).toBeUndefined();
  });
});

test("isSafeRelative", () => {
  expect(["a.svg", "dir/a.svg", "a b/c.png"].every(isSafeRelative)).toBe(true);
  expect(
    ["../a.svg", "a/../../b.svg", "/a.svg", "C:/a.svg", "a\\b.svg", "data:x", "a//b.svg"].some(
      isSafeRelative,
    ),
  ).toBe(false);
});

describe("bundled Font Awesome Free", () => {
  test("is listed with its licence", () => {
    expect(BUNDLED_PACKS).toContain("fontawesome-free");
    expect(BUNDLED_INFO["fontawesome-free"].license).toBe("CC BY 4.0");
    expect(bundledPack("nope")).toBeUndefined();
  });

  test("loads icons by style/name, including old alias names", async () => {
    const fa = await bundledPack("fontawesome-free");
    const db = await fa?.load("solid/database");
    expect(db).toMatchObject({ viewBox: "0 0 448 512", monochrome: true });
    expect(db?.body).toMatch(/^<path fill="currentColor" d="M/);
    expect(await fa?.load("brands/aws")).toBeDefined();
    expect(await fa?.load("regular/user")).toBeDefined();
    expect(await fa?.load("solid/archive")).toBeDefined(); // FA 5 name
    expect(await fa?.load("solid/not-an-icon")).toBeUndefined();
    const list = (await fa?.list()) ?? [];
    expect(list.length).toBeGreaterThan(2000);
    expect(list.find((e) => e.id === "solid/database")?.tags.length).toBeGreaterThan(0);
  });

  test("renders end to end with attribution metadata", async () => {
    const icons = {
      load: async () => undefined,
      pack: async (src: string) =>
        src.startsWith("builtin:") ? bundledPack(src.slice(8)) : undefined,
    };
    const r = await compile(
      `version: 1
icons:
  packs: { fa: builtin:fontawesome-free }
resources:
  db: { type: database, icon: fa:solid/database }
`,
      { icons },
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.svg).toContain('<symbol id="icon-0" viewBox="0 0 448 512"');
    expect(r.svg).toContain(
      "<metadata>Icons: Font Awesome Free 7.3.1 (Icons by Fonticons, Inc., CC BY 4.0, https://fontawesome.com)</metadata>",
    );
  });
});

describe("bundled Kubernetes icons", () => {
  test("multi-colour icons by category/kind/name, with short aliases", async () => {
    const k8s = await bundledPack("kubernetes");
    const pod = await k8s?.load("resources/unlabeled/pod");
    expect(pod?.monochrome).toBe(false);
    expect(pod?.body).toContain("#326ce5");
    expect(await k8s?.load("resources/pod")).toEqual(pod); // alias → unlabeled
    expect(await k8s?.load("control-plane/api")).toBeDefined(); // only a labeled one exists
    const list = (await k8s?.list()) ?? [];
    expect(list).toHaveLength(76);
    expect(list.find((e) => e.id === "resources/unlabeled/deploy")?.tags).toContain("deployment");
  });
});
