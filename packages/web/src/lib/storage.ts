/** Autosave of the working document (localStorage; documents are small text). */
const KEY = "tinyscape:document:v1";

/** Keys from before the rename to Tinyscape, read when the new key is missing. */
const LEGACY: Record<string, string> = {
  "tinyscape:document:v1": "isodiagrammer:document:v1",
  "tinyscape:ui:v1": "isodiagrammer:ui:v1",
};
function read(key: string): string | null {
  const legacy = LEGACY[key];
  return localStorage.getItem(key) ?? (legacy ? localStorage.getItem(legacy) : null);
}

export interface Saved {
  name: string;
  text: string;
  /** text as last saved to a file, for dirty tracking across reloads */
  savedText: string | undefined;
}

export function loadAutosave(): Saved | undefined {
  try {
    const raw = read(KEY);
    if (!raw) return undefined;
    const v = JSON.parse(raw) as Partial<Saved>;
    return typeof v.text === "string"
      ? { name: v.name ?? "diagram.yaml", text: v.text, savedText: v.savedText }
      : undefined;
  } catch {
    return undefined;
  }
}

export function autosave(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Quota or private mode: autosave is best-effort.
  }
}

const UI_KEY = "tinyscape:ui:v1";
/** The side panel over the preview; one at a time. */
export type Panel = "help" | "icons" | "credits" | null;
export interface UiPrefs {
  split: number;
  panel: Panel;
  /** canvas guides: the axes compass and the cursor coordinates */
  guides: { compass: boolean; coords: boolean };
}
export function loadUi(): UiPrefs {
  try {
    const raw = JSON.parse(read(UI_KEY) ?? "{}");
    // Before M5 only the help panel existed (helpOpen).
    const panel: Panel = ["help", "icons", "credits"].includes(raw.panel)
      ? raw.panel
      : raw.helpOpen
        ? "help"
        : null;
    const g = raw.guides ?? {};
    return {
      split: typeof raw.split === "number" ? raw.split : 0.4,
      panel,
      guides: { compass: g.compass !== false, coords: g.coords !== false },
    };
  } catch {
    return { split: 0.4, panel: null, guides: { compass: true, coords: true } };
  }
}
export function saveUi(p: UiPrefs) {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(p));
  } catch {}
}
