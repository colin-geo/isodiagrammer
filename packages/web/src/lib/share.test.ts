import { describe, expect, test } from "vitest";
import { STARTER } from "./examples.ts";
import { decodeShare, encodeShare, shareUrl } from "./share.ts";

const EXAMPLE = STARTER?.text ?? "";

describe("share links", () => {
  test("round-trip text and name, including non-ASCII and comments", () => {
    const text = "version: 1\n# café ☕ — comments survive\nresources:\n  web: {}\n";
    const hash = encodeShare(text, "my diagram.yaml");
    expect(hash).toMatch(/^v1=[A-Za-z0-9_-]+&name=my%20diagram\.yaml$/);
    expect(decodeShare(`#${hash}`)).toEqual({ text, name: "my diagram.yaml" });
    expect(decodeShare(encodeShare(text))).toEqual({ text, name: undefined });
  });

  test("compression keeps typical diagrams short", () => {
    expect(EXAMPLE.length).toBeGreaterThan(500);
    const url = shareUrl(EXAMPLE, "checkout-platform.yaml", new URL("https://example.com/app/"));
    expect(url.startsWith("https://example.com/app/#v1=")).toBe(true);
    expect(url.length).toBeLessThan(EXAMPLE.length);
    expect(decodeShare(new URL(url).hash)?.text).toBe(EXAMPLE);
  });

  test("anything else in the fragment is ignored", () => {
    expect(decodeShare("")).toBeUndefined();
    expect(decodeShare("#section-2")).toBeUndefined();
    expect(decodeShare("#v1=not-deflate-data")).toBeUndefined();
  });
});
