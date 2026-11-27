import { describe, expect, test } from "vitest";
import { packNameFor, prepareUpload } from "./packs.ts";

const enc = new TextEncoder();
const svg = enc.encode('<svg viewBox="0 0 4 4"><path d="M0 0h4v4z"/></svg>');

describe("packNameFor", () => {
  test("reuses the name a document already gives the pack", () => {
    expect(
      packNameFor({ icons: "builtin:fontawesome-free" }, "builtin:fontawesome-free", "fa"),
    ).toEqual({
      name: "icons",
      isNew: false,
    });
  });

  test("uses the preferred name, made unique and valid", () => {
    expect(packNameFor({}, "builtin:fontawesome-free", "fa")).toEqual({ name: "fa", isNew: true });
    expect(packNameFor({ fa: "./mine" }, "builtin:fontawesome-free", "fa").name).toBe("fa2");
    expect(packNameFor({}, "local:My AWS icons", "My AWS icons").name).toBe("my-aws-icons");
    expect(packNameFor({}, "local:x", "x").name).toBe("p-x"); // pack names need 2+ characters
    expect(packNameFor({}, "local:3d", "3d").name).toBe("p-3d");
  });
});

describe("prepareUpload", () => {
  test("a plain folder keeps only its icon files", async () => {
    const u = await prepareUpload(
      new Map([
        ["brand/logo.svg", svg],
        ["brand/sub/mark.svg", svg],
        ["brand/README.md", enc.encode("hi")],
      ]),
      "brand",
    );
    expect(u.count).toBe(2);
    expect([...u.files.keys()].sort()).toEqual(["logo.svg", "sub/mark.svg"]);
  });

  test("a vendor download is converted, with a manifest", async () => {
    const u = await prepareUpload(
      new Map([
        ["Asset-Package/Architecture-Service-Icons_1/Arch_Compute/64/Arch_Amazon-EC2_64.svg", svg],
      ]),
      "Asset-Package",
    );
    expect(u.name).toBe("aws");
    expect(u.info.name).toBe("AWS Architecture Icons");
    expect(u.files.has("pack.json")).toBe(true);
    expect(u.files.has("service/ec2.svg")).toBe(true);
  });

  test("a pack.json pack is kept as it is; empty uploads are refused", async () => {
    const manifest = { name: "Acme", license: "MIT", icons: { a: { file: "a.svg" } } };
    const u = await prepareUpload(
      new Map([
        ["pack.json", enc.encode(JSON.stringify(manifest))],
        ["a.svg", svg],
      ]),
      "x",
    );
    expect(u.info).toEqual({ name: "Acme", license: "MIT" });
    expect(u.count).toBe(1);
    await expect(prepareUpload(new Map([["notes.txt", svg]]), "x")).rejects.toThrow(/no SVG/);
  });
});
