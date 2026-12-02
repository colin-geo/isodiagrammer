/**
 * The DSL schema (PLAN.md §4) — the single source of truth. The JSON Schema used for
 * editor autocomplete is generated from this via `dslJsonSchema()`.
 */
import { z } from "zod";

const num = z.number().finite();
export const Vec2 = z
  .tuple([num, num])
  .meta({ title: "[x, y]" })
  .describe("Grid coordinates [x, y] in cells");
export const Size2 = z
  .tuple([num.positive(), num.positive()])
  .meta({ title: "[width, depth]" })
  .describe("Footprint [width, depth] in cells");
export const Id = z
  .string()
  .regex(
    /^[A-Za-z_][A-Za-z0-9_-]*$/,
    "ids start with a letter or _ and contain letters, digits, _ or -",
  );
const Color = z
  .string()
  .min(1)
  .meta({ title: "colour" })
  .describe("Any CSS colour, e.g. #3b82f6 or teal");

export const Face = z
  .enum(["top", "left", "right", "all"])
  .describe("A face of the solid as seen on screen; all = every face");
export const Shape = z
  .enum(["box", "cylinder", "plane", "decal"])
  .describe(
    "box, cylinder, plane (a flat tile) or decal (an icon standing on the ground, no solid)",
  );
export const LabelPlane = z
  .enum(["screen", "ground"])
  .describe("screen: upright text; ground: text lying on the floor beside it");

export const Side = z
  .enum(["left", "right", "back-left", "back-right"])
  .describe(
    "Side of the footprint as seen on screen: left/right are the visible front sides, back-left/back-right the hidden ones",
  );
export const IconObject = z
  .strictObject({
    src: z
      .string()
      .min(1)
      .describe(
        "pack:id (e.g. fa:solid/server), @alias, builtin:<name>, relative path, https: URL or data: URI",
      ),
    faces: z
      .union([Face, z.array(Face).min(1)])
      .optional()
      .describe("Faces to draw the icon on"),
    size: z.number().gt(0).max(1).optional().describe("Fraction of the face (0–1]"),
    opacity: z.number().min(0).max(1).optional().describe("0–1 (default 1)"),
    color: Color.optional().describe(
      "Colour for single-colour icons; multi-colour icons keep theirs",
    ),
  })
  .meta({ title: "icon object" });
export const IconRef = z
  .union([z.string().min(1), IconObject])
  .describe("An icon reference (see src), or `{ src, faces, size, opacity, color }`");

const visualFields = {
  shape: Shape.optional(),
  size: Size2.optional(),
  height: num.min(0).optional().describe("Height in cells"),
  color: Color.optional().describe("Body colour; the faces are shaded from it"),
  icon: IconRef.optional(),
  labelPlane: LabelPlane.optional(),
  labelSize: num
    .positive()
    .max(200)
    .optional()
    .describe("Label font size in px (default 13 upright, 12 on the ground)"),
  labelSide: Side.optional().describe(
    "Side of the footprint the label sits on (default: centred below an upright label; left for a ground label, or inside the back-right edge of a plane)",
  ),
};

export const TypeDef = z.strictObject(visualFields);

/** Built-in type names; keys of CATALOG (checked by a test). Listed here for editor autocomplete. */
export const BUILTIN_TYPES = [
  "server",
  "container",
  "function",
  "loadbalancer",
  "queue",
  "database",
  "cache",
  "storage",
  "firewall",
  "area",
  "user",
  "internet",
  "cloud",
] as const;

export const Resource = z.strictObject({
  type: z
    .union([z.enum(BUILTIN_TYPES), z.string()])
    .optional()
    .describe("Built-in type (server, database, …) or a key of `types` (default server)"),
  in: Id.optional().describe("Parent group id"),
  at: Vec2.optional().describe(
    "Pinned position, relative to the parent group. Omit for auto-layout.",
  ),
  label: z.string().optional().describe("Text under the resource (default its id)"),
  ...visualFields,
});

export const GroupStyle = z
  .enum(["region", "zone", "plain"])
  .describe("region (slate), zone (sky blue, e.g. a VPC) or plain (grey); default plain");
export const Group = z.strictObject({
  in: Id.optional().describe("Parent group id"),
  at: Vec2.optional().describe(
    "Pinned position, relative to the parent group. Omit for auto-layout.",
  ),
  size: Size2.optional().describe("Fixed size; omit to fit children"),
  label: z.string().optional().describe("Text on the group's front edge (default its id)"),
  color: Color.optional().describe("Outline and fill colour (default from style)"),
  style: GroupStyle.optional(),
});

export const LINK_PATTERN =
  /^\s*([A-Za-z_][A-Za-z0-9_-]*)\s*(->|<->|--)\s*([A-Za-z_][A-Za-z0-9_-]*)\s*$/;
export const LinkStyle = z
  .enum(["solid", "dashed", "dotted"])
  .describe("Line style (default solid)");
export const Arrow = z.enum(["end", "start", "both", "none"]).describe("Arrowheads (default end)");
export const Route = z
  .enum(["orthogonal", "straight"])
  .describe(
    "orthogonal: along the grid, around boxes (default); straight: a direct line (through any `via` cells) that ignores obstacles",
  );
export const Direction = z.enum(["right", "down", "left", "up"]);

export const LinkObject = z.strictObject({
  from: Id.describe("Group or resource id the link starts at"),
  to: Id.describe("Group or resource id the link ends at"),
  id: Id.optional().describe("Needed when the same pair is linked more than once"),
  label: z.string().optional().describe("Text along the link"),
  style: LinkStyle.optional(),
  arrow: Arrow.optional(),
  route: Route.optional(),
  color: Color.optional().describe("Line colour (default from the theme)"),
  via: z
    .array(Vec2)
    .min(1)
    .optional()
    .describe(
      "Grid cells [x, y] (absolute) the route must pass through, in order. In the editor, drag a selected link's line to add one",
    ),
  fromSide: Side.optional().describe("Side the link leaves from (orthogonal routes)"),
  toSide: Side.optional().describe("Side the link arrives on (orthogonal routes)"),
});
export const Link = z.union([
  z.string().regex(LINK_PATTERN, 'link shorthand is "a -> b", "a <-> b" or "a -- b"'),
  LinkObject,
]);

export const ThemeName = z
  .enum(["light", "dark", "blueprint", "mono"])
  .describe("light, dark, blueprint (white on blue) or mono (greyscale, for print)");

export const Theme = z.union([
  ThemeName,
  z
    .strictObject({
      extends: ThemeName.optional().describe("The built-in theme to start from (default light)"),
      background: Color.optional().describe("Behind the canvas"),
      paper: Color.optional().describe("Canvas and notes panel"),
      gridMinor: Color.optional().describe("Grid lines every cell"),
      gridMajor: Color.optional().describe("Grid lines every few cells"),
      text: Color.optional().describe("Labels, titles and notes"),
      mutedText: Color.optional().describe("Link labels and secondary text"),
      link: Color.optional().describe("Default link colour"),
      halo: Color.optional().describe("Outline behind labels; usually the paper colour"),
      note: Color.optional().describe("Note markers"),
      noteInk: Color.optional().describe("Numbers on note markers"),
      groupFillOpacity: z
        .number()
        .min(0)
        .max(1)
        .optional()
        .describe("Opacity of group floors (0–1)"),
      saturation: z
        .number()
        .min(0)
        .max(1)
        .optional()
        .describe("Colour saturation of resources, groups, links and icons (0 = greyscale)"),
    })
    .describe("A built-in theme with some colours changed"),
]);

export const Settings = z.strictObject({
  view: z
    .strictObject({
      rotation: z
        .union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)])
        .optional()
        .describe("Turn the whole diagram by 0, 90, 180 or 270 degrees (default 0)"),
    })
    .optional()
    .describe("Viewing angle"),
  grid: z
    .strictObject({
      style: z
        .enum(["none", "simple", "technical"])
        .optional()
        .describe("none, simple (every cell) or technical (cells plus major lines; default)"),
    })
    .optional()
    .describe("The floor grid"),
  layout: z
    .strictObject({
      spacing: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Cells between auto-placed siblings (default 3)"),
      groupPadding: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe("Cells of padding inside groups (default 2)"),
      direction: Direction.optional().describe(
        "Flow direction for auto-layout: right = +x (towards the lower right at rotation 0; default), down = +y (lower left)",
      ),
    })
    .optional()
    .describe("Automatic layout"),
  canvas: z
    .strictObject({
      at: Vec2.optional().describe(
        "Back corner of a fixed canvas, used with size (default [0, 0])",
      ),
      size: Size2.optional().describe("Canvas size in cells (default: fit the diagram)"),
      padding: z
        .number()
        .min(0)
        .optional()
        .describe("Cells of margin around a fitted canvas (default 2)"),
    })
    .optional()
    .describe("The drawn area"),
  theme: Theme.optional().describe("Colours: a built-in theme name, or `{ extends, …colours }`"),
});

export const PackName = z
  .string()
  .regex(
    /^[A-Za-z_][A-Za-z0-9_-]+$/,
    "pack names are at least two characters: letters, digits, _ or - (single letters read as drive letters)",
  );

export const Icons = z.strictObject({
  packs: z
    .record(
      PackName,
      z
        .string()
        .min(1)
        .describe(
          "builtin:fontawesome-free, a folder of SVG/PNG files, or a path/URL to a pack.json",
        ),
    )
    .optional()
    .describe("Icon packs by name; use their icons as name:id, e.g. fa:solid/database"),
  aliases: z.record(Id, IconRef).optional().describe("Reusable icons, referenced as @name"),
});

export const NotePanel = z.enum(["right", "left", "bottom"]);

export const NoteItem = z.union([
  z.string().min(1),
  z.strictObject({
    text: z.string().min(1).describe("The note; a YAML block scalar (|) keeps line breaks"),
    // Not `Id`: default link ids look like `web->db`.
    attachTo: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Group, resource or link id (e.g. web->db): it gets a numbered marker that matches the note",
      ),
  }),
]);

export const Notes = z.strictObject({
  panel: NotePanel.optional().describe("Where the notes panel goes (default right)"),
  title: z.string().optional().describe('Panel heading (default "Notes"; "" for none)'),
  items: z.array(NoteItem).describe('Notes: `"text"` or `{ text, attachTo }`'),
});

export const DiagramDsl = z.strictObject({
  version: z.literal(1).describe("DSL version; always 1"),
  title: z
    .string()
    .optional()
    .describe("Diagram title: the SVG's <title>, shown as a tooltip and in the example gallery"),
  settings: Settings.optional().describe("View, grid, layout, canvas and theme"),
  icons: Icons.optional().describe("Icon packs and aliases"),
  types: z
    .record(Id, TypeDef.describe("A resource type: the default look of resources that use it"))
    .optional()
    .describe("Your own resource types, or changes to built-in ones, keyed by name"),
  groups: z
    .record(
      Id,
      Group.nullable().describe(
        "A group: an area on the ground that holds resources and other groups. Every field is optional.",
      ),
    )
    .optional()
    .describe("Groups (regions, VPCs, subnets…), keyed by id"),
  resources: z
    .record(
      Id,
      Resource.nullable().describe(
        "A resource: a server, database, queue… Every field is optional; without `at` it is placed automatically.",
      ),
    )
    .optional()
    .describe("Resources, keyed by id. Ids are shared with groups."),
  links: z
    .array(Link)
    .optional()
    .describe("Connections: `a -> b`, `a <-> b`, `a -- b` or `{ from, to, … }`"),
  notes: Notes.optional().describe("Numbered notes in a panel beside the diagram"),
});

export type DiagramDsl = z.infer<typeof DiagramDsl>;
export type ResourceDsl = z.infer<typeof Resource>;
export type GroupDsl = z.infer<typeof Group>;
export type IconRefDsl = z.infer<typeof IconRef>;
export type TypeDefDsl = z.infer<typeof TypeDef>;
export type LinkDsl = z.infer<typeof Link>;
export type FaceName = z.infer<typeof Face>;
export type ShapeName = z.infer<typeof Shape>;
export type SideName = z.infer<typeof Side>;
export type DirectionName = z.infer<typeof Direction>;
export type NotePanelName = z.infer<typeof NotePanel>;

/** JSON Schema for editors (CodeMirror, VS Code `yaml.schemas`). */
export function dslJsonSchema(): object {
  return {
    ...z.toJSONSchema(DiagramDsl, { target: "draft-7", io: "input" }),
    title: "Isometric Diagrammer DSL v1",
  };
}
