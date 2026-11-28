/**
 * Comment-preserving YAML edits as minimal text changes (PLAN.md §7; proven in M0 Spike A).
 *
 * Instead of re-serialising the whole document (which loses formatting), we use the
 * source ranges the `yaml` parser records on every node and emit the smallest
 * possible `{from, to, insert}` changes. These map 1:1 onto CodeMirror transactions,
 * which gives the app a single undo stack for editor + preview.
 */
import {
  isMap,
  isScalar,
  isSeq,
  type Node,
  type Pair,
  parseDocument,
  type Range,
  type YAMLMap,
} from "yaml";

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

export type Vec2 = readonly [number, number];

const SECTIONS = ["resources", "groups"] as const;

function rangeOf(node: Node): Range {
  if (!node.range) throw new Error("node has no source range");
  return node.range;
}

function findEntry(text: string, id: string): Pair<Node, Node | null> {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) throw new Error(`YAML has errors: ${doc.errors[0]?.message}`);
  for (const section of SECTIONS) {
    const map = doc.get(section, true);
    if (!isMap(map)) continue;
    for (const pair of map.items) {
      if (isScalar(pair.key) && pair.key.value === id) return pair as Pair<Node, Node | null>;
    }
  }
  throw new Error(`no group or resource with id "${id}"`);
}

function findKey(map: YAMLMap, key: string): Pair<Node, Node | null> | undefined {
  return map.items.find((p) => isScalar(p.key) && p.key.value === key) as
    | Pair<Node, Node | null>
    | undefined;
}

function lineStart(text: string, pos: number): number {
  return text.lastIndexOf("\n", pos - 1) + 1;
}

/** Position just after the newline that ends the line containing `pos` (or EOF). */
function nextLineStart(text: string, pos: number): number {
  const nl = text.indexOf("\n", pos);
  return nl === -1 ? text.length : nl + 1;
}

const fmtVec = ([x, y]: Vec2) => `[${x}, ${y}]`;
const fmt = (v: Vec2 | string) => (typeof v === "string" ? v : fmtVec(v));

/**
 * Set (or add) `key: value` on a group/resource entry. Preserves comments, key order and
 * style. String values are written verbatim (callers pass ids or other plain scalars).
 */
export function setKey(text: string, id: string, key: string, value: Vec2 | string): TextChange[] {
  const entry = findEntry(text, id);
  const node = entry.value;
  const pairText = `${key}: ${fmt(value)}`;

  // `web:` with no value, or `web: ~`
  if (node === null || (isScalar(node) && node.value === null)) {
    const colon = text.indexOf(":", rangeOf(entry.key)[1]);
    const to = node ? Math.max(colon + 1, rangeOf(node)[1]) : colon + 1;
    return [{ from: colon + 1, to, insert: ` { ${pairText} }` }];
  }
  if (!isMap(node)) throw new Error(`"${id}" is not a mapping`);

  const existing = findKey(node, key);
  if (existing?.value) {
    const v = existing.value;
    // Edit the two numbers in place: keeps flow `[4, 1]` *and* block `- 4\n- 1` styles.
    if (
      typeof value !== "string" &&
      isSeq(v) &&
      v.items.length === 2 &&
      v.items.every((i) => isScalar(i))
    ) {
      return v.items.map((item, i) => {
        const [from, to] = rangeOf(item as Node);
        return { from, to, insert: String(value[i]) };
      });
    }
    const [from, to] = rangeOf(v);
    return [{ from, to, insert: fmt(value) }];
  }

  const [mapStart, mapValueEnd] = rangeOf(node);
  if (node.flow) {
    const last = node.items.at(-1);
    if (!last) {
      // `{}` → `{ key: value }`
      return [{ from: mapStart + 1, to: mapValueEnd - 1, insert: ` ${pairText} ` }];
    }
    const lastEnd = last.value ? rangeOf(last.value as Node)[1] : rangeOf(last.key as Node)[1];
    return [{ from: lastEnd, to: lastEnd, insert: `, ${pairText}` }];
  }

  // Block map: new line after the map's last entry, at the indentation of its first key.
  const firstKey = node.items[0]?.key as Node;
  const indent = " ".repeat(rangeOf(firstKey)[0] - lineStart(text, rangeOf(firstKey)[0]));
  const line = `${indent}${pairText}`;
  const insertAt = mapValueEnd;
  if (text[insertAt - 1] === "\n") return [{ from: insertAt, to: insertAt, insert: `${line}\n` }];
  return [{ from: insertAt, to: insertAt, insert: `\n${line}` }];
}

/** Remove `key:` from a group/resource entry. No-op if absent. */
export function removeKey(text: string, id: string, key: string): TextChange[] {
  const entry = findEntry(text, id);
  const value = entry.value;
  if (!isMap(value)) return [];
  const idx = value.items.findIndex((p) => isScalar(p.key) && p.key.value === key);
  if (idx === -1) return [];
  const pair = value.items[idx] as Pair<Node, Node | null>;
  const keyStart = rangeOf(pair.key)[0];
  const valEnd = pair.value ? rangeOf(pair.value)[1] : rangeOf(pair.key)[1];

  if (value.flow) {
    const prev = value.items[idx - 1] as Pair<Node, Node | null> | undefined;
    if (prev) {
      const prevEnd = prev.value ? rangeOf(prev.value)[1] : rangeOf(prev.key)[1];
      return [{ from: prevEnd, to: valEnd, insert: "" }];
    }
    const next = value.items[idx + 1] as Pair<Node, Node | null> | undefined;
    return [{ from: keyStart, to: next ? rangeOf(next.key)[0] : valEnd, insert: "" }];
  }

  // Block: delete whole line(s) including any trailing comment on that line.
  const nodeEnd = pair.value ? rangeOf(pair.value)[2] : valEnd;
  // Block collections' ranges already end at the start of the following line.
  const lineEnd = text[valEnd - 1] === "\n" ? valEnd : nextLineStart(text, valEnd);
  const end = Math.max(nodeEnd, lineEnd);
  return [{ from: lineStart(text, keyStart), to: end, insert: "" }];
}

/** Set (or add) `at:`, i.e. pin a node. */
export const setAt = (text: string, id: string, at: Vec2) => setKey(text, id, "at", at);
/** Remove `at:`, i.e. unpin a node. */
export const removeAt = (text: string, id: string) => removeKey(text, id, "at");

/** A string as YAML scalar text: plain where that reads back unchanged, else double-quoted. */
export function scalarText(v: string): string {
  const plain =
    /^[A-Za-z0-9_./][^\s#,[\]{}'"`]*$/.test(v) &&
    !/:(\s|$)/.test(v) &&
    !/^(true|false|null|yes|no|on|off|~|[-+]?(\d[\d_]*)?\.?\d*([eE][-+]?\d+)?)$/i.test(v);
  return plain ? v : JSON.stringify(v);
}

const isEmpty = (n: Node | null) => n === null || (isScalar(n) && n.value === null);

/** Top-level sections a new root key goes before (its own section is never in the way). */
const LATER_SECTIONS = ["icons", "types", "groups", "resources", "links", "notes"];

const nestedFlow = (keys: readonly string[], value: string): string =>
  keys.length === 1
    ? `${keys[0]}: ${scalarText(value)}`
    : `${keys[0]}: { ${nestedFlow(keys.slice(1), value)} }`;

const nestedBlock = (keys: readonly string[], value: string, indent: string): string =>
  keys.length === 1
    ? `${indent}${keys[0]}: ${scalarText(value)}`
    : `${indent}${keys[0]}:\n${nestedBlock(keys.slice(1), value, `${indent}  `)}`;

/** Add `keys` (nested, ending in `value`) to a map that doesn't have keys[0]. */
function insertInto(
  text: string,
  map: YAMLMap,
  keys: readonly string[],
  value: string,
  root: boolean,
): TextChange[] {
  const [mapStart, mapValueEnd] = rangeOf(map);
  if (map.flow) {
    const last = map.items.at(-1);
    if (!last)
      return [{ from: mapStart + 1, to: mapValueEnd - 1, insert: ` ${nestedFlow(keys, value)} ` }];
    const lastEnd = last.value ? rangeOf(last.value as Node)[1] : rangeOf(last.key as Node)[1];
    return [{ from: lastEnd, to: lastEnd, insert: `, ${nestedFlow(keys, value)}` }];
  }
  const firstKey = map.items[0]?.key as Node;
  const indent = " ".repeat(rangeOf(firstKey)[0] - lineStart(text, rangeOf(firstKey)[0]));
  const block = nestedBlock(keys, value, indent);
  if (root) {
    // Before the first diagram section, and above any comment lines that introduce it.
    const later = map.items.find(
      (p) => isScalar(p.key) && LATER_SECTIONS.includes(String(p.key.value)),
    );
    if (later) {
      let at = lineStart(text, rangeOf(later.key as Node)[0]);
      while (at > 0) {
        const prev = lineStart(text, at - 1);
        if (!/^\s*#/.test(text.slice(prev, at))) break;
        at = prev;
      }
      return [{ from: at, to: at, insert: `${block}\n\n` }];
    }
  }
  if (text[mapValueEnd - 1] === "\n")
    return [{ from: mapValueEnd, to: mapValueEnd, insert: `${block}\n` }];
  return [{ from: mapValueEnd, to: mapValueEnd, insert: `\n${block}` }];
}

/**
 * Set a string at a path of map keys from the document root (e.g. icons.packs.fa), creating
 * missing maps. Comments, order and flow/block style are preserved.
 */
export function setPath(text: string, path: readonly string[], value: string): TextChange[] {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) throw new Error(`YAML has errors: ${doc.errors[0]?.message}`);
  let node = doc.contents as Node | null;
  if (isEmpty(node)) {
    const sep = text.length > 0 && !text.endsWith("\n") ? "\n" : "";
    return [
      { from: text.length, to: text.length, insert: `${sep}${nestedBlock(path, value, "")}\n` },
    ];
  }
  for (let i = 0; i < path.length; i++) {
    if (!isMap(node))
      throw new Error(`${path.slice(0, i).join(".") || "document"} is not a mapping`);
    const pair = findKey(node, path[i] as string);
    if (!pair) return insertInto(text, node, path.slice(i), value, i === 0);
    const rest = path.slice(i + 1);
    const v = pair.value;
    if (isEmpty(v)) {
      // `key:` or `key: ~` → fill it in
      const colon = text.indexOf(":", rangeOf(pair.key)[1]);
      const to = v ? Math.max(colon + 1, rangeOf(v)[1]) : colon + 1;
      const insert = rest.length === 0 ? scalarText(value) : `{ ${nestedFlow(rest, value)} }`;
      return [{ from: colon + 1, to, insert: ` ${insert}` }];
    }
    if (rest.length === 0) {
      const [from, to] = rangeOf(v as Node);
      return [{ from, to, insert: scalarText(value) }];
    }
    node = v;
  }
  return [];
}

/** The value at a path of map keys, as plain JS (undefined if absent or unparseable). */
export function getPath(text: string, path: readonly string[]): unknown {
  const v = parseDocument(text).getIn(path);
  return v && typeof v === "object" && "toJSON" in v ? (v as { toJSON(): unknown }).toJSON() : v;
}

/** Apply changes (non-overlapping, any order) to a string — used by tests and the CLI. */
export function applyChanges(text: string, changes: readonly TextChange[]): string {
  return [...changes]
    .sort((a, b) => b.from - a.from)
    .reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text);
}
