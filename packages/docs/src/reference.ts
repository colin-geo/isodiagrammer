/**
 * The DSL reference page, generated from the JSON Schema (itself generated from the zod
 * schema in core), so the docs list exactly the keys the engine accepts.
 */

/** The parts of JSON Schema (draft 7) that `z.toJSONSchema` emits for the DSL. */
export interface JsonSchema {
  type?: string;
  title?: string;
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: JsonSchema | boolean;
  propertyNames?: JsonSchema;
  items?: JsonSchema | JsonSchema[];
  anyOf?: JsonSchema[];
  enum?: unknown[];
  const?: unknown;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minItems?: number;
}

export interface Row {
  key: string;
  type: string;
  description: string;
  required: boolean;
}

export interface Section {
  /** e.g. settings.layout, resources.<id>, links[], or the shape's title ("icon object") */
  path: string;
  anchor: string;
  description: string;
  rows: Row[];
}

const ID_PATTERN = "^[A-Za-z_][A-Za-z0-9_-]*$";

export function anchorFor(path: string): string {
  return (
    path
      .replace(/<id>|<name>/g, "id")
      .replace(/\[\]/g, "-item")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase() || "top-level"
  );
}

const code = (v: unknown) => `\`${typeof v === "string" ? v : JSON.stringify(v)}\``;

/** A description on the schema itself, else on one of its union members. */
function describe(s: JsonSchema): string {
  if (s.description) return s.description;
  for (const m of s.anyOf ?? []) {
    const d = describe(m);
    if (d) return d;
  }
  return "";
}

/** Walks the schema into one section per object, reusing a section for repeated shapes. */
export function referenceSections(schema: JsonSchema): Section[] {
  const sections: Section[] = [];
  const seen = new Map<string, Section>();

  function objectSection(path: string, s: JsonSchema, root = false): Section {
    const shape = JSON.stringify({ ...s, description: undefined });
    const existing = seen.get(shape);
    if (existing) return existing;
    // Shapes used in several places (icon objects) are named by their title.
    const name = !root && s.title ? s.title : path;
    const section: Section = {
      path: name,
      anchor: anchorFor(name),
      description: describe(s),
      rows: [],
    };
    seen.set(shape, section);
    sections.push(section);
    const required = new Set(s.required ?? []);
    for (const [key, prop] of Object.entries(s.properties ?? {})) {
      section.rows.push({
        key,
        type: typeText(prop, `${path === "" ? "" : `${path}.`}${key}`),
        description: describe(prop),
        required: required.has(key),
      });
    }
    return section;
  }

  function typeText(s: JsonSchema, path: string): string {
    if (s.anyOf) {
      const members = s.anyOf.filter((m) => m.type !== "null");
      const parts = [...new Set(members.map((m) => typeText(m, path)))];
      const text = parts.join(members.every((m) => m.const !== undefined) ? " · " : " or ");
      return members.length < s.anyOf.length ? `${text} or empty` : text;
    }
    if (s.const !== undefined) return code(s.const);
    if (s.enum) return s.enum.map(code).join(" · ");
    if (s.type === "object" && s.properties) {
      const section = objectSection(path, s);
      return `[object](#${section.anchor})`;
    }
    if (s.type === "object" && typeof s.additionalProperties === "object") {
      const keyIsId = s.propertyNames?.pattern === ID_PATTERN;
      const keyName = keyIsId ? "id" : "name";
      return `map of ${keyName} → ${typeText(s.additionalProperties, `${path}.<${keyName}>`)}`;
    }
    if (s.type === "array") {
      if (s.title) return s.title;
      if (Array.isArray(s.items)) return `[${s.items.map((i) => typeText(i, path)).join(", ")}]`;
      if (s.items) return `list of ${typeText(s.items, `${path}[]`)}`;
      return "list";
    }
    if (s.type === "number" || s.type === "integer") return numberText(s);
    if (s.type === "string" && s.pattern === ID_PATTERN) return "id";
    if (s.title) return s.title;
    return s.type ?? "any";
  }

  objectSection("", schema, true);
  return sections;
}

/** Bounds beyond this are zod's "any integer" defaults, not real limits. */
const HUGE = 1e15;

function numberText(s: JsonSchema): string {
  const name = s.type === "integer" ? "integer" : "number";
  const bound = (v: number | undefined) => (v !== undefined && Math.abs(v) < HUGE ? v : undefined);
  const [min, max] = [bound(s.minimum), bound(s.maximum)];
  const [xmin, xmax] = [bound(s.exclusiveMinimum), bound(s.exclusiveMaximum)];
  if (min !== undefined && max !== undefined) return `${name} ${min}–${max}`;
  const lo = min !== undefined ? `≥ ${min}` : xmin !== undefined ? `> ${xmin}` : "";
  const hi = max !== undefined ? `≤ ${max}` : xmax !== undefined ? `< ${xmax}` : "";
  return [`${name} ${lo}`.trim(), hi].filter(Boolean).join(", ");
}

const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\n/g, " ");

/**
 * A description, escaped for a table cell. Outside `code`, angle brackets would read as HTML
 * and braces as VitePress attribute syntax ({#id .class}).
 */
function prose(text: string): string {
  const escaped = text
    .split(/(`[^`]*`)/)
    .map((part, i) =>
      i % 2
        ? part
        : part
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\{/g, "&#123;")
            .replace(/\}/g, "&#125;"),
    )
    .join("");
  return cell(escaped);
}

export function referenceMarkdown(schema: JsonSchema): string {
  const out: string[] = [
    "---",
    "outline: [2, 2]",
    "---",
    "",
    "<!-- Generated by packages/docs/scripts/generate.ts from the DSL schema. Do not edit. -->",
    "",
    "# DSL reference",
    "",
    "Every key the DSL accepts, generated from the engine's schema. Keys marked **required** must be present; everything else is optional, and unknown keys are an error (`E_UNKNOWN_KEY`).",
    "",
    "Ids (`id` below) start with a letter or `_` and contain letters, digits, `_` or `-`. Groups and resources share one set of ids. Positions and sizes are in grid cells.",
    "",
  ];
  for (const s of referenceSections(schema)) {
    out.push(`## ${s.path === "" ? "Top level" : `\`${s.path}\``} {#${s.anchor}}`, "");
    if (s.description) out.push(prose(s.description), "");
    out.push("| Key | Type | Description |", "|---|---|---|");
    for (const r of s.rows) {
      const req = r.required ? " **required**" : "";
      out.push(`| \`${r.key}\`${req} | ${cell(r.type)} | ${prose(r.description)} |`);
    }
    out.push("");
  }
  return out.join("\n");
}
