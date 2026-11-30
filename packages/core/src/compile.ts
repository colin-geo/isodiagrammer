/** The engine's front door (PLAN.md §5.1). */
import type { Diagnostic } from "./diagnostics.ts";
import { type Placement, placeNodes } from "./layout/place.ts";
import { type RoutedLink, routeLinks } from "./layout/route.ts";
import { type ParseResult, parseDiagram, type SourceMap } from "./parse/parse.ts";
import { renderSvg } from "./render/svg.ts";
import { type IconProvider, noIcons } from "./resolve/icons.ts";
import { type Model, resolveDiagram } from "./resolve/resolve.ts";
import { buildScene, type Scene } from "./scene/build.ts";
import { rotateRect } from "./scene/iso.ts";
import { groupLabelCells } from "./scene/labels.ts";
import type { ThemeName } from "./scene/theme.ts";

export interface CompileOptions {
  icons?: IconProvider;
  /** pack name → source; overrides or adds to the document's icons.packs */
  packs?: Record<string, string>;
  /** overrides settings.theme */
  theme?: ThemeName;
  /** include data-id attributes (default true; the CLI turns them off for clean exports) */
  ids?: boolean;
}

export interface CompileResult {
  /** undefined only when the document can't be parsed or fails the schema */
  svg: string | undefined;
  diagnostics: Diagnostic[];
  sourceMap: SourceMap;
  parse: ParseResult;
  model?: Model;
  placement?: Placement;
  routes?: RoutedLink[];
  scene?: Scene;
}

const severityRank = { error: 0, warning: 1, info: 2 } as const;

export async function compile(text: string, opts: CompileOptions = {}): Promise<CompileResult> {
  const parse = parseDiagram(text);
  const base = { sourceMap: parse.sourceMap, parse };
  if (!parse.dsl)
    return { svg: undefined, diagnostics: sortDiagnostics(parse.diagnostics), ...base };

  const { model, diagnostics: resolveDiags } = await resolveDiagram(
    parse.dsl,
    parse.sourceMap,
    opts.icons ?? noIcons,
    opts.packs,
  );
  if (opts.theme) model.settings.theme = opts.theme;
  const { placement, diagnostics: layoutDiags } = await placeNodes(model, parse.sourceMap);
  const heights = new Map(
    model.resources.map((r) => [r.id, r.shape === "plane" ? 0 : Math.max(0, r.height)]),
  );
  const rotation = model.settings.rotation;
  const groupLabels = model.groups.flatMap((g) => {
    const p = placement.get(g.id);
    if (!p || !g.label) return [];
    const v = rotateRect({ x: p.abs[0], y: p.abs[1], w: p.size[0], d: p.size[1] }, rotation);
    return [groupLabelCells(v, g.label)];
  });
  const routes = routeLinks(
    model.links,
    placement,
    rotation,
    (id) => heights.get(id) ?? 0,
    groupLabels,
  );
  const scene = buildScene(model, placement, routes);
  const svg = renderSvg(scene, { ids: opts.ids ?? true });
  const diagnostics = sortDiagnostics([...parse.diagnostics, ...resolveDiags, ...layoutDiags]);
  return { svg, diagnostics, model, placement, routes, scene, ...base };
}

function sortDiagnostics(ds: Diagnostic[]): Diagnostic[] {
  return [...ds].sort(
    (a, b) =>
      (a.range?.from ?? -1) - (b.range?.from ?? -1) ||
      severityRank[a.severity] - severityRank[b.severity],
  );
}
