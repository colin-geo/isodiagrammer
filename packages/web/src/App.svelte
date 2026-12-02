<script lang="ts">
import {
  type Diagnostic,
  type EditOp,
  getPath,
  type LayoutInfo,
  pinAllOp,
  THEME_NAMES,
  type ThemeName,
} from "@isodiagrammer/core";
import { onDestroy, onMount } from "svelte";
import CreditsPanel from "./lib/CreditsPanel.svelte";
import { type CompileResponse, Compiler, createCompileWorker } from "./lib/compiler.ts";
import DiagnosticsPanel from "./lib/DiagnosticsPanel.svelte";
import { applyOpToLayout, nodeAtSource } from "./lib/drag.ts";
import Editor from "./lib/Editor.svelte";
import ExampleGallery from "./lib/ExampleGallery.svelte";
import { EXAMPLES, type Example, STARTER } from "./lib/examples.ts";
import { baseName, download, exportableSvg, svgToPng } from "./lib/export.ts";
import { type FileHandle, openFile, saveFile } from "./lib/files.ts";
import HelpPanel from "./lib/HelpPanel.svelte";
import IconPanel from "./lib/IconPanel.svelte";
import Preview from "./lib/Preview.svelte";
import type { IconPick } from "./lib/packs.ts";
import { registerServiceWorker } from "./lib/pwa.ts";
import { decodeShare, LONG_LINK, shareUrl } from "./lib/share.ts";
import { autosave, loadAutosave, loadUi, type Panel, saveUi } from "./lib/storage.ts";

const restored = loadAutosave();
const shared = openSharedLink(location.hash);
const initialText = shared?.text ?? restored?.text ?? STARTER?.text ?? "version: 1\n";

/**
 * A diagram from a share link replaces the autosaved one, after asking if that has unsaved
 * changes. The fragment is then removed, so reloading doesn't load it again.
 */
function openSharedLink(hash: string) {
  const doc = decodeShare(hash);
  if (!doc) return undefined;
  history.replaceState(null, "", location.pathname + location.search);
  const unsaved = restored && restored.text !== restored.savedText && restored.text !== doc.text;
  if (unsaved && !window.confirm("Open the shared diagram? It replaces your unsaved work."))
    return undefined;
  return { text: doc.text, name: doc.name ?? "shared.yaml" };
}

let editor: Editor;
let name = $state(shared?.name ?? restored?.name ?? STARTER?.name ?? "diagram.yaml");
let text = $state(initialText);
let savedText = $state<string | undefined>(
  shared ? shared.text : restored ? restored.savedText : initialText,
);
let handle: FileHandle | undefined;

let result = $state<CompileResponse | undefined>();
let lastGoodSvg = $state<string | undefined>();
let lastGoodLayout = $state<LayoutInfo | undefined>();
let renderKey = $state(0);
let selected = $state<string | undefined>();
let fitRequest = $state(0);
let busy = $state(false);
let message = $state<string | undefined>();
/** a passing, non-error status message (e.g. "link copied") */
let notice = $state<string | undefined>();
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
/** set when a new version of the app has been downloaded and is waiting */
let applyUpdate = $state<(() => void) | undefined>();
function notify(text: string) {
  notice = text;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (notice = undefined), 8000);
}

const ui = $state(loadUi());
let main: HTMLElement;

const dirty = $derived(text !== savedText);
const diagnostics = $derived<readonly Diagnostic[]>(result?.diagnostics ?? []);
const errors = $derived(diagnostics.filter((d) => d.severity === "error").length);
const warnings = $derived(diagnostics.filter((d) => d.severity === "warning").length);
/** "Pin all" needs a layout that matches the text exactly, and something unpinned. */
const canPinAll = $derived(
  result?.text === text &&
    result.svg !== undefined &&
    errors === 0 &&
    !!lastGoodLayout?.nodes.some((n) => !n.pinned),
);
/** The document's icons.packs, for the icon picker. */
/** settings.theme for the picker: a name, or a custom theme's base. */
const currentTheme = $derived.by<{ name: ThemeName; custom: boolean }>(() => {
  try {
    const v = getPath(text, ["settings", "theme"]);
    const isName = (x: unknown): x is ThemeName =>
      typeof x === "string" && (THEME_NAMES as readonly string[]).includes(x);
    if (isName(v)) return { name: v, custom: false };
    if (v && typeof v === "object") {
      const base = (v as { extends?: unknown }).extends;
      return { name: isName(base) ? base : "light", custom: true };
    }
  } catch {}
  return { name: "light", custom: false };
});
const THEME_LABELS: Record<ThemeName, string> = {
  light: "Light",
  dark: "Dark",
  blueprint: "Blueprint",
  mono: "Mono (print)",
};

const declaredPacks = $derived.by<Record<string, string>>(() => {
  try {
    const v = getPath(text, ["icons", "packs"]);
    if (!v || typeof v !== "object") return {};
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>).filter(([, s]) => typeof s === "string"),
    ) as Record<string, string>;
  } catch {
    return {};
  }
});
/** The selected resource, which an icon pick applies to. */
const iconTarget = $derived(
  selected && lastGoodLayout?.nodes.some((n) => n.id === selected && n.kind === "resource")
    ? selected
    : undefined,
);
const stale = $derived(
  result !== undefined && result.svg === undefined && lastGoodSvg !== undefined,
);

$effect(() => {
  document.title = `${dirty ? "• " : ""}${name} · Isometric Diagrammer`;
});

// ---- compile pipeline --------------------------------------------------------------
const worker = createCompileWorker();
const compiler = new Compiler(worker, (r) => {
  result = r;
  renderKey++;
  if (r.svg) {
    lastGoodSvg = r.svg;
    lastGoodLayout = r.layout;
  }
  editor?.showDiagnostics(r.text, r.diagnostics);
});
onDestroy(() => worker.terminate());

let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
function persist() {
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => autosave({ name, text, savedText }), 400);
}

function onchange(t: string, immediate: boolean) {
  text = t;
  compiler.update(t, immediate);
  persist();
}

// ---- preview ↔ editor ----------------------------------------------------------------
/** Cursor moved in the editor: highlight the node whose entry it's in. */
function onEditorSelection(pos: number) {
  if (lastGoodLayout && result?.text === text) selected = nodeAtSource(lastGoodLayout, pos);
}

/**
 * Clicked in the preview: select the node's key, or the link's entry, in the editor (without
 * stealing focus).
 */
function onPreviewSelect(id: string | undefined) {
  selected = id;
  const range = id
    ? (lastGoodLayout?.nodes.find((n) => n.id === id)?.key ??
      lastGoodLayout?.links.find((l) => l.id === id)?.entry)
    : undefined;
  if (range) editor.select(range.from, range.to);
}

function onPreviewEdit(op: EditOp) {
  message = undefined;
  try {
    editor.applyOp(op);
    // Optimistic: the next drag/nudge starts from here, even before the re-render arrives.
    if (lastGoodLayout) lastGoodLayout = applyOpToLayout(lastGoodLayout, op);
  } catch (e) {
    message = `Couldn't apply that change: ${(e as Error).message}`;
  }
}

/** An icon picked in the picker: set it on the selected resource, or insert it at the cursor. */
function onIconPick(pick: IconPick) {
  if (iconTarget)
    onPreviewEdit({ kind: "setIcon", id: iconTarget, src: pick.ref, pack: pick.pack });
  else editor.insertWithOp(pick.ref, pick.pack && { kind: "addPack", ...pick.pack });
}

function onIconDrop(id: string, payload: string) {
  try {
    const pick = JSON.parse(payload) as IconPick;
    if (typeof pick.ref === "string")
      onPreviewEdit({ kind: "setIcon", id, src: pick.ref, pack: pick.pack });
  } catch {
    // not a picker drag
  }
}

/** Write every auto-placed node's position into the YAML (one undo step). */
function pinAll() {
  const op = lastGoodLayout && pinAllOp(lastGoodLayout);
  if (op) onPreviewEdit(op);
}

function loadDocument(newName: string, newText: string, newHandle?: FileHandle) {
  name = newName;
  text = newText;
  savedText = newText;
  handle = newHandle;
  selected = undefined;
  editor.load(newText);
  compiler.update(newText, true);
  fitRequest++;
  persist();
}

onMount(() => {
  compiler.update(initialText, true);
  // Save a shared diagram straight away: its link is gone from the address bar.
  if (shared) autosave({ name, text, savedText });
  registerServiceWorker((apply) => (applyUpdate = apply));
});

function updateNow() {
  clearTimeout(autosaveTimer);
  autosave({ name, text, savedText }); // the reload must not lose the last keystrokes
  applyUpdate?.();
}

// A share link pasted into this tab's address bar.
function onhashchange() {
  const doc = decodeShare(location.hash);
  if (!doc) return;
  history.replaceState(null, "", location.pathname + location.search);
  if (confirmDiscard()) loadDocument(doc.name ?? "shared.yaml", doc.text);
}

/** Copy a link that opens the current diagram (the YAML travels in the URL fragment). */
const share = () =>
  run(async () => {
    const url = shareUrl(text, name, location);
    const warnings = [
      url.length > LONG_LINK && `it's long (${url.length} characters), so some apps may cut it off`,
      Object.values(declaredPacks).some((s) => s.startsWith("local:")) &&
        "it uses icon packs stored only in this browser",
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(url);
      notify(`Share link copied.${warnings.length ? ` Note: ${warnings.join("; ")}.` : ""}`);
    } catch {
      window.prompt("Copy this link:", url);
    }
  });

// ---- actions --------------------------------------------------------------------------
const confirmDiscard = () =>
  !dirty || window.confirm("Discard unsaved changes to the current diagram?");

async function run(action: () => Promise<void>) {
  message = undefined;
  try {
    await action();
  } catch (e) {
    message = (e as Error).message;
  }
}

const newDoc = () => {
  if (confirmDiscard())
    loadDocument("untitled.yaml", "version: 1\n\nresources:\n  web: { type: server }\n");
};

const open = () =>
  run(async () => {
    if (!confirmDiscard()) return;
    const f = await openFile();
    if (f) loadDocument(f.name, f.text, f.handle);
  });

const save = (saveAs = false) =>
  run(async () => {
    const r = await saveFile(text, name, handle, saveAs);
    if (!r) return;
    name = r.name;
    handle = r.handle;
    savedText = text;
    persist();
  });

const exportSvg = () =>
  run(async () => {
    if (lastGoodSvg)
      download(
        new Blob([await exportableSvg(lastGoodSvg)], { type: "image/svg+xml" }),
        `${baseName(name)}.svg`,
      );
  });

const exportPng = () =>
  run(async () => {
    if (!lastGoodSvg) return;
    busy = true;
    try {
      download(await svgToPng(await exportableSvg(lastGoodSvg), 2), `${baseName(name)}.png`);
    } finally {
      busy = false;
    }
  });

let gallery: ExampleGallery;

function openExample(ex: Example) {
  if (confirmDiscard()) loadDocument(ex.name, ex.text);
}

/** Theme picker: writes settings.theme (one undo step), keeping a custom theme's colours. */
function chooseTheme(e: Event) {
  onPreviewEdit({
    kind: "setTheme",
    name: (e.currentTarget as HTMLSelectElement).value as ThemeName,
  });
}

function onkeydown(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  if (k === "s") {
    e.preventDefault();
    save(e.shiftKey);
  } else if (k === "o") {
    e.preventDefault();
    open();
  } else if ((k === "z" || k === "y") && (e.target as Element | null)?.closest?.(".panel-wrap")) {
    // After picking an icon, focus is in the side panel; undo there means the document's undo.
    // (The editor and preview handle their own keys.)
    if ((e.target as Element).closest("input, textarea")) return;
    e.preventDefault();
    if (k === "y" || e.shiftKey) editor.redo();
    else editor.undo();
  }
}

// ---- split pane ------------------------------------------------------------------------
function startResize(e: PointerEvent) {
  const target = e.currentTarget as HTMLElement;
  target.setPointerCapture(e.pointerId);
  const move = (ev: PointerEvent) => {
    const r = main.getBoundingClientRect();
    ui.split = Math.min(0.75, Math.max(0.2, (ev.clientX - r.left) / r.width));
  };
  const up = () => {
    target.removeEventListener("pointermove", move);
    saveUi(ui);
  };
  target.addEventListener("pointermove", move);
  target.addEventListener("pointerup", up, { once: true });
}

function resizeKey(e: KeyboardEvent) {
  const d = e.key === "ArrowLeft" ? -0.02 : e.key === "ArrowRight" ? 0.02 : 0;
  if (!d) return;
  e.preventDefault();
  ui.split = Math.min(0.75, Math.max(0.2, ui.split + d));
  saveUi(ui);
}

function togglePanel(panel: Exclude<Panel, null>) {
  ui.panel = ui.panel === panel ? null : panel;
  saveUi(ui);
}
</script>

<svelte:window {onkeydown} {onhashchange} />

<ExampleGallery bind:this={gallery} examples={EXAMPLES} onopen={openExample} />

<div class="app">
  <header class="toolbar">
    <div class="brand">
      <img src="{import.meta.env.BASE_URL}favicon.svg" alt="" width="20" height="20" />
      <span>Isometric Diagrammer</span>
    </div>
    <div class="file" title={name}>
      <span class="name" data-testid="doc-name">{name}</span>
      {#if dirty}<span class="dot" aria-label="unsaved changes">•</span>{/if}
    </div>
    <nav class="actions" aria-label="Document">
      <button type="button" onclick={newDoc}>New</button>
      <button type="button" onclick={open} title="Open (Ctrl+O)">Open</button>
      <button type="button" onclick={() => save()} title="Save (Ctrl+S)">Save</button>
      <button type="button" onclick={() => gallery.show()}>Examples</button>
      <span class="sep"></span>
      <select aria-label="Theme" value={currentTheme.name} onchange={chooseTheme} title="Diagram theme (settings.theme)">
        {#each THEME_NAMES as t (t)}
          <option value={t}>{THEME_LABELS[t]}{currentTheme.custom && currentTheme.name === t ? " (custom)" : ""}</option>
        {/each}
      </select>
      <span class="sep"></span>
      <button type="button" onclick={share} title="Copy a link that opens this diagram (nothing is uploaded)">Share</button>
      <button type="button" onclick={exportSvg} disabled={!lastGoodSvg}>Export SVG</button>
      <button type="button" onclick={exportPng} disabled={!lastGoodSvg || busy}>{busy ? "Exporting…" : "Export PNG"}</button>
      <span class="sep"></span>
      <button
        type="button"
        onclick={pinAll}
        disabled={!canPinAll}
        title="Write every auto-placed node's position into the YAML as at:, so later edits can't move it"
      >Pin all</button>
      <span class="sep"></span>
      <button type="button" class:active={ui.panel === "icons"} onclick={() => togglePanel("icons")} aria-pressed={ui.panel === "icons"}>Icons</button>
      <button type="button" class:active={ui.panel === "help"} onclick={() => togglePanel("help")} aria-pressed={ui.panel === "help"}>Help</button>
    </nav>
  </header>

  <main bind:this={main} style:grid-template-columns="{ui.split * 100}% 6px 1fr">
    <section class="left" aria-label="Editor">
      <div class="editor-wrap">
        <Editor bind:this={editor} initial={initialText} {onchange} onselection={onEditorSelection} />
      </div>
      <DiagnosticsPanel {diagnostics} text={result?.text ?? text} onselect={(f, t) => editor.reveal(f, t)} />
    </section>
    <!-- WAI-ARIA "window splitter": a focusable separator is interactive, which Svelte's lint doesn't know. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="divider"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize editor"
      aria-valuenow={Math.round(ui.split * 100)}
      aria-valuemin={20}
      aria-valuemax={75}
      tabindex="0"
      onpointerdown={startResize}
      onkeydown={resizeKey}
    ></div>
    <section class="right" aria-label="Preview">
      <Preview
        svg={lastGoodSvg}
        {stale}
        {fitRequest}
        {renderKey}
        layout={lastGoodLayout}
        {selected}
        onselect={onPreviewSelect}
        onedit={onPreviewEdit}
        onundo={() => editor.undo()}
        onredo={() => editor.redo()}
        onicondrop={onIconDrop}
        guides={ui.guides}
        onguides={(g) => {
          ui.guides = g;
          saveUi(ui);
        }}
      />
      {#if ui.panel === "help"}
        <div class="panel-wrap">
          <HelpPanel onclose={() => togglePanel("help")} oncredits={() => togglePanel("credits")} />
        </div>
      {:else if ui.panel === "icons"}
        <div class="panel-wrap">
          <IconPanel
            declared={declaredPacks}
            target={iconTarget}
            onpick={onIconPick}
            onpackschanged={() => compiler.update(text, true)}
            onclose={() => togglePanel("icons")}
          />
        </div>
      {:else if ui.panel === "credits"}
        <div class="panel-wrap"><CreditsPanel onclose={() => togglePanel("credits")} /></div>
      {/if}
    </section>
  </main>

  <footer class="status" role="status" data-testid="status">
    {#if message}
      <span class="err">{message}</span>
    {:else if !result}
      <span>Rendering…</span>
    {:else if errors + warnings === 0}
      <span class="ok">✓ No problems</span>
    {:else}
      <span class:err={errors > 0}>{errors} error{errors === 1 ? "" : "s"}</span>
      <span>{warnings} warning{warnings === 1 ? "" : "s"}</span>
    {/if}
    {#if notice && !message}<span class="notice" data-testid="notice">{notice}</span>{/if}
    {#if applyUpdate}
      <span class="notice">A new version is ready. <button type="button" class="link" onclick={updateNow}>Reload</button></span>
    {/if}
    {#if result}<span class="dim">rendered in {Math.round(result.ms)} ms</span>{/if}
  </footer>
</div>

<style>
  .app {
    display: grid;
    grid-template-rows: auto 1fr auto;
    height: 100vh;
  }
  .toolbar {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 6px 12px;
    border-bottom: 1px solid var(--border);
    background: var(--panel);
    min-width: 0;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 600;
    white-space: nowrap;
  }
  .file {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    color: var(--muted);
    font-family: var(--mono);
    font-size: 12.5px;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .dot {
    color: var(--accent);
    font-size: 18px;
    line-height: 1;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-left: auto;
  }
  .actions button,
  .actions select {
    height: 30px;
    padding: 0 10px;
    border: 1px solid var(--border);
    background: var(--button);
    color: var(--text);
    border-radius: 6px;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  .actions button:hover:not(:disabled),
  .actions select:hover {
    background: var(--hover);
  }
  .actions button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .actions select {
    max-width: 150px;
  }
  .actions button.active {
    background: var(--accent);
    color: var(--accent-ink);
    border-color: var(--accent);
  }
  .sep {
    width: 1px;
    height: 20px;
    background: var(--border);
    margin: 0 4px;
  }
  main {
    display: grid;
    min-height: 0;
  }
  .left {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .editor-wrap {
    flex: 1;
    min-height: 0;
  }
  .divider {
    cursor: col-resize;
    background: var(--border);
    border-left: 2px solid var(--panel);
    border-right: 2px solid var(--panel);
  }
  .divider:hover,
  .divider:focus-visible {
    background: var(--accent);
    outline: none;
  }
  .right {
    position: relative;
    min-width: 0;
    min-height: 0;
  }
  .panel-wrap {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: min(360px, 90%);
    box-shadow: var(--shadow);
  }
  .status {
    display: flex;
    gap: 14px;
    padding: 4px 12px;
    font-size: 12px;
    border-top: 1px solid var(--border);
    background: var(--panel);
    color: var(--text);
  }
  .ok {
    color: var(--ok);
  }
  .err {
    color: var(--error);
  }
  .notice {
    color: var(--accent);
  }
  .status .link {
    border: none;
    background: none;
    padding: 0;
    color: inherit;
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  .dim {
    color: var(--muted);
    margin-left: auto;
  }
  @media (max-width: 900px) {
    .brand span {
      display: none;
    }
  }
</style>
