import { describe, expect, test } from "vitest";
import { dslJsonSchema } from "./schema.ts";

interface Node {
  description?: string;
  properties?: Record<string, Node>;
  additionalProperties?: Node | boolean;
  items?: Node | Node[];
  anyOf?: Node[];
}

const described = (s: Node): boolean => !!s.description || (s.anyOf ?? []).some(described);

/** Every key's path, with whether it (or a union member) has a description. */
function keys(s: Node, path: string, out: [string, boolean][] = []): [string, boolean][] {
  for (const [k, v] of Object.entries(s.properties ?? {})) {
    out.push([`${path}${k}`, described(v)]);
    keys(v, `${path}${k}.`, out);
  }
  if (typeof s.additionalProperties === "object") keys(s.additionalProperties, `${path}*.`, out);
  for (const i of Array.isArray(s.items) ? s.items : s.items ? [s.items] : [])
    keys(i, `${path}[].`, out);
  for (const m of s.anyOf ?? []) keys(m, path, out);
  return out;
}

describe("DSL schema", () => {
  // The descriptions are the editor's hover docs and the docs site's DSL reference.
  test("every key has a description", () => {
    const all = keys(dslJsonSchema() as Node, "");
    expect(all.length).toBeGreaterThan(50);
    expect(all.filter(([, ok]) => !ok).map(([k]) => k)).toEqual([]);
  });
});
