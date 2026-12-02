/**
 * Link edits for the editor: adding a link (drag-to-link) and setting its `via` waypoints
 * (the route "joints"). Like the node edits, each returns minimal, comment-preserving
 * text changes.
 */
import { isMap, isScalar, isSeq, type Node, parseDocument, type YAMLMap, type YAMLSeq } from "yaml";
import { LINK_PATTERN } from "../dsl/schema.ts";
import {
  lineStart,
  rangeOf,
  removeMapKey,
  setMapKey,
  type TextChange,
  type Vec2,
} from "./yaml-edit.ts";

const viaText = (via: readonly Vec2[]) => `[${via.map(([x, y]) => `[${x}, ${y}]`).join(", ")}]`;

function parsed(text: string) {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) throw new Error(`YAML has errors: ${doc.errors[0]?.message}`);
  return doc;
}

/** Append `- <from> -> <to>` to `links:`, creating the section if needed. */
export function addLink(text: string, from: string, to: string): TextChange[] {
  const item = `${from} -> ${to}`;
  const doc = parsed(text);
  const root = doc.contents;
  if (root !== null && !isMap(root)) throw new Error("document is not a mapping");
  const pair = root?.items.find((p) => isScalar(p.key) && p.key.value === "links");
  const links = pair?.value as Node | null | undefined;

  if (!pair || !root) {
    // No section yet: before `notes:` if there is one (and the comments above it), else at the end.
    const notes = root?.items.find((p) => isScalar(p.key) && p.key.value === "notes");
    const block = `links:\n  - ${item}\n`;
    if (notes) {
      let at = lineStart(text, rangeOf(notes.key as Node)[0]);
      while (at > 0) {
        const prev = lineStart(text, at - 1);
        if (!/^\s*#/.test(text.slice(prev, at))) break;
        at = prev;
      }
      return [{ from: at, to: at, insert: `${block}\n` }];
    }
    const sep =
      text.length === 0 ? "" : text.endsWith("\n\n") ? "" : text.endsWith("\n") ? "\n" : "\n\n";
    return [{ from: text.length, to: text.length, insert: `${sep}${block}` }];
  }

  if (links === null || links === undefined || (isScalar(links) && links.value === null)) {
    // `links:` or `links: ~`
    const colon = text.indexOf(":", rangeOf(pair.key as Node)[1]);
    const to = links ? Math.max(colon + 1, rangeOf(links)[1]) : colon + 1;
    return [{ from: colon + 1, to, insert: `\n  - ${item}` }];
  }
  if (!isSeq(links)) throw new Error("links is not a list");

  const [start, end] = rangeOf(links);
  if (links.flow) {
    const last = links.items.at(-1) as Node | undefined;
    if (!last) return [{ from: start + 1, to: end - 1, insert: item }];
    const lastEnd = rangeOf(last)[1];
    return [{ from: lastEnd, to: lastEnd, insert: `, ${item}` }];
  }
  // Block list: a new line at the indentation of the first item's dash.
  const first = links.items[0] as Node;
  const ls = lineStart(text, rangeOf(first)[0]);
  const indent = /^\s*/.exec(text.slice(ls))?.[0] ?? "";
  const line = `${indent}- ${item}`;
  if (text[end - 1] === "\n") return [{ from: end, to: end, insert: `${line}\n` }];
  return [{ from: end, to: end, insert: `\n${line}` }];
}

/**
 * Set the `via` waypoints of the link at `index` in `links:` (an empty list removes them).
 * A shorthand link (`a -> b`) becomes the equivalent flow object first.
 */
export function setLinkVia(text: string, index: number, via: readonly Vec2[]): TextChange[] {
  const doc = parsed(text);
  const links = doc.get("links", true) as YAMLSeq<Node> | undefined;
  if (!isSeq(links)) throw new Error("the document has no links");
  const item = links.items[index] as Node | undefined;
  if (!item) throw new Error(`no link at links[${index}]`);

  if (isScalar(item) && typeof item.value === "string") {
    if (via.length === 0) return [];
    const m = LINK_PATTERN.exec(item.value);
    if (!m) throw new Error(`links[${index}] is not a link`);
    const [, from, op, to] = m as unknown as [string, string, string, string];
    const arrow = op === "<->" ? ", arrow: both" : op === "--" ? ", arrow: none" : "";
    const [s, e] = rangeOf(item);
    return [
      { from: s, to: e, insert: `{ from: ${from}, to: ${to}${arrow}, via: ${viaText(via)} }` },
    ];
  }
  if (!isMap(item)) throw new Error(`links[${index}] is not a link`);
  if (via.length > 0) return setMapKey(text, item, "via", viaText(via));
  return asShorthand(item) ?? removeMapKey(text, item, "via");
}

const SHORTHAND_OP: Record<string, string> = { end: "->", both: "<->", none: "--" };

/**
 * A one-line `{ from, to, via }` (plus an arrow the shorthand can say) without its `via`
 * goes back to the shorthand `from -> to`, so adding and then removing joints round-trips.
 */
function asShorthand(item: YAMLMap): TextChange[] | undefined {
  if (!item.flow) return undefined;
  const v: Record<string, unknown> = {};
  for (const p of item.items) {
    if (!isScalar(p.key) || !isScalar(p.value)) {
      if (isScalar(p.key) && p.key.value === "via") continue;
      return undefined;
    }
    v[String(p.key.value)] = p.value.value;
  }
  const keys = Object.keys(v).sort().join(",");
  if (keys !== "from,to" && keys !== "arrow,from,to") return undefined;
  const op = SHORTHAND_OP[String(v.arrow ?? "end")];
  const ok = (x: unknown) => typeof x === "string" && /^[A-Za-z_][A-Za-z0-9_-]*$/.test(x);
  if (!op || !ok(v.from) || !ok(v.to)) return undefined;
  const [s, e] = rangeOf(item);
  return [{ from: s, to: e, insert: `${v.from} ${op} ${v.to}` }];
}
