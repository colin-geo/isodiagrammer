/** Colours of everything that isn't a resource (PLAN.md §4.1 `settings.theme`). */
export interface Theme {
  background: string;
  paper: string;
  gridMinor: string;
  gridMajor: string;
  text: string;
  mutedText: string;
  link: string;
  halo: string;
  groupFillOpacity: number;
  edge: number;
  /** note markers */
  note: string;
  noteInk: string;
  /** colour saturation of resources, groups, links and icons: 1 as given, 0 greyscale */
  saturation: number;
}

export const THEME_NAMES = ["light", "dark", "blueprint", "mono"] as const;
export type ThemeName = (typeof THEME_NAMES)[number];

export const THEMES: Record<ThemeName, Theme> = {
  light: {
    background: "#f8fafc",
    paper: "#ffffff",
    gridMinor: "#e2e8f0",
    gridMajor: "#cbd5e1",
    text: "#0f172a",
    mutedText: "#475569",
    link: "#475569",
    halo: "#ffffff",
    groupFillOpacity: 0.08,
    edge: -0.35,
    note: "#f59e0b",
    noteInk: "#1c1917",
    saturation: 1,
  },
  dark: {
    background: "#020617",
    paper: "#0f172a",
    gridMinor: "#1e293b",
    gridMajor: "#334155",
    text: "#e2e8f0",
    mutedText: "#94a3b8",
    link: "#94a3b8",
    halo: "#0f172a",
    groupFillOpacity: 0.16,
    edge: -0.45,
    note: "#fbbf24",
    noteInk: "#1c1917",
    saturation: 1,
  },
  /** White lines on blueprint blue. */
  blueprint: {
    background: "#0b3a7e",
    paper: "#0e4794",
    gridMinor: "#2a5fa8",
    gridMajor: "#4a7cc0",
    text: "#f0f6ff",
    mutedText: "#bcd3f2",
    link: "#e0ecff",
    halo: "#0e4794",
    groupFillOpacity: 0.14,
    edge: -0.4,
    note: "#fde047",
    noteInk: "#0b3a7e",
    saturation: 1,
  },
  /** Greyscale on white, for print and documents. */
  mono: {
    background: "#ffffff",
    paper: "#ffffff",
    gridMinor: "#ececec",
    gridMajor: "#d4d4d4",
    text: "#171717",
    mutedText: "#525252",
    link: "#404040",
    halo: "#ffffff",
    groupFillOpacity: 0.06,
    edge: -0.45,
    note: "#d4d4d4",
    noteInk: "#171717",
    saturation: 0,
  },
};

/** A theme name, or a built-in theme with some values changed. */
export type ThemeSpec =
  | ThemeName
  | ({ extends?: ThemeName | undefined } & {
      [K in keyof Omit<Theme, "edge">]?: Theme[K] | undefined;
    });

export function resolveTheme(spec: ThemeSpec): Theme {
  if (typeof spec === "string") return THEMES[spec];
  const { extends: base, ...overrides } = spec;
  const set = Object.entries(overrides).filter(([, v]) => v !== undefined);
  return { ...THEMES[base ?? "light"], ...Object.fromEntries(set) };
}

export const FONT_FAMILY = "Inter, 'Segoe UI', system-ui, -apple-system, sans-serif";

/**
 * Approximate label width. M1 placeholder: PLAN.md §5.2 calls for a bundled font's metrics
 * table so browser and Node measure identically — this is deterministic, just not exact.
 */
export function textWidth(text: string, size: number, weight = 400): number {
  return text.length * size * (weight >= 600 ? 0.6 : 0.56);
}
