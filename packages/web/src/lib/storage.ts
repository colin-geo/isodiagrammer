/** Autosave of the working document (localStorage; documents are small text). */
const KEY = "isodiagrammer:document:v1";

export interface Saved {
  name: string;
  text: string;
  /** text as last saved to a file, for dirty tracking across reloads */
  savedText: string | undefined;
}

export function loadAutosave(): Saved | undefined {
  try {
    const raw = localStorage.getItem(KEY);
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

const UI_KEY = "isodiagrammer:ui:v1";
/** The side panel over the preview; one at a time. */
export type Panel = "help" | "icons" | "credits" | null;
export interface UiPrefs {
  split: number;
  panel: Panel;
}
export function loadUi(): UiPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(UI_KEY) ?? "{}");
    // Before M5 only the help panel existed (helpOpen).
    const panel: Panel = ["help", "icons", "credits"].includes(raw.panel)
      ? raw.panel
      : raw.helpOpen
        ? "help"
        : null;
    return { split: typeof raw.split === "number" ? raw.split : 0.4, panel };
  } catch {
    return { split: 0.4, panel: null };
  }
}
export function saveUi(p: UiPrefs) {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(p));
  } catch {}
}
