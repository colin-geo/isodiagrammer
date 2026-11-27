<script lang="ts">
/**
 * Icon picker (PLAN.md §8.4): browse and search the bundled packs, the packs the document
 * declares, and packs uploaded in this browser. Picking an icon sets it on the selected
 * resource, or inserts its reference at the editor cursor; tiles can also be dragged onto a
 * resource in the preview. The pack is declared under icons.packs in the same edit.
 */
import { type LoadedIcon, scopeIconIds } from "@isodiagrammer/core";
import type { IconEntry, ListablePack } from "@isodiagrammer/icons";
import {
  deleteLocalPack,
  type LocalPackMeta,
  listLocalPacks,
  saveLocalPack,
} from "./local-packs.ts";
import {
  BUNDLED_SOURCES,
  ICON_DRAG_TYPE,
  type IconPick,
  openPackSource,
  packNameFor,
  prepareUpload,
  readUpload,
} from "./packs.ts";

interface Props {
  /** the document's icons.packs */
  declared: Record<string, string>;
  /** resource the next pick applies to, if one is selected */
  target: string | undefined;
  onpick: (pick: IconPick) => void;
  /** uploaded packs changed (re-render, since documents may use them) */
  onpackschanged: () => void;
  onclose: () => void;
}
const { declared, target, onpick, onpackschanged, onclose }: Props = $props();

const PAGE = 240;

let locals = $state<LocalPackMeta[]>([]);
let active = $state(BUNDLED_SOURCES[0]?.src ?? "");
let query = $state("");
let limit = $state(PAGE);
let pack = $state<ListablePack | undefined>();
let entries = $state<IconEntry[]>([]);
let loading = $state(false);
let status = $state<string | undefined>();
let zipInput: HTMLInputElement;
let folderInput: HTMLInputElement;

interface Source {
  src: string;
  label: string;
  preferred: string;
  local: boolean;
}

/** Bundled packs, then what the document declares, then other uploaded packs. */
const sources = $derived.by<Source[]>(() => {
  const out: Source[] = BUNDLED_SOURCES.map((b) => ({
    src: b.src,
    label: b.info.name,
    preferred: b.preferred,
    local: false,
  }));
  const seen = new Set(out.map((s) => s.src));
  for (const [name, src] of Object.entries(declared)) {
    if (typeof src !== "string" || seen.has(src)) continue;
    seen.add(src);
    out.push({ src, label: name, preferred: name, local: src.startsWith("local:") });
  }
  for (const l of locals) {
    const src = `local:${l.name}`;
    if (!seen.has(src)) out.push({ src, label: l.name, preferred: l.name, local: true });
  }
  return out;
});
const activeSource = $derived(sources.find((s) => s.src === active));

async function refreshLocals() {
  try {
    locals = await listLocalPacks();
  } catch {
    locals = []; // IndexedDB unavailable (e.g. some private modes): uploads just aren't offered
  }
}
refreshLocals();

// Load the active pack's icon list.
$effect(() => {
  const src = active;
  let cancelled = false;
  loading = true;
  pack = undefined;
  entries = [];
  limit = PAGE;
  openPackSource(src, location.href)
    .then(async (p) => {
      const list = p ? await p.list() : [];
      if (cancelled) return;
      pack = p;
      entries = list;
      if (!p) status = `Couldn't open ${src}`;
    })
    .catch((e: Error) => {
      if (!cancelled) status = e.message;
    })
    .finally(() => {
      if (!cancelled) loading = false;
    });
  return () => {
    cancelled = true;
  };
});

const results = $derived.by(() => {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  const words = q.split(/\s+/);
  const score = (e: IconEntry) => {
    const id = e.id.toLowerCase();
    if (!words.every((w) => id.includes(w) || e.tags.some((t) => t.toLowerCase().includes(w))))
      return -1;
    const name = id.split("/").pop() ?? id;
    return name === q ? 0 : name.startsWith(q) ? 1 : id.includes(q) ? 2 : 3;
  };
  return entries
    .map((e) => [e, score(e)] as const)
    .filter(([, s]) => s >= 0)
    .sort((a, b) => a[1] - b[1])
    .map(([e]) => e);
});

function pickFor(id: string): IconPick | undefined {
  const s = activeSource;
  if (!s) return undefined;
  const { name, isNew } = packNameFor(declared, s.src, s.preferred);
  return { ref: `${name}:${id}`, pack: isNew ? { name, src: s.src } : undefined };
}

function pick(id: string) {
  const p = pickFor(id);
  if (p) onpick(p);
}

function dragStart(e: DragEvent, id: string) {
  const p = pickFor(id);
  if (!p || !e.dataTransfer) return;
  e.dataTransfer.setData(ICON_DRAG_TYPE, JSON.stringify(p));
  e.dataTransfer.setData("text/plain", p.ref);
  e.dataTransfer.effectAllowed = "copy";
}

const iconCache = new Map<string, Promise<LoadedIcon | undefined>>();
function loadIcon(p: ListablePack, id: string) {
  const key = `${active}\u0000${id}`;
  let r = iconCache.get(key);
  if (!r) {
    r = p.load(id).catch(() => undefined);
    iconCache.set(key, r);
  }
  return r;
}

let tileSeq = 0;
/** A preview's markup; ids are scoped so gradients in different tiles don't collide. */
const tileBody = (icon: LoadedIcon) => scopeIconIds(icon.body, `pick${tileSeq++}`);

async function upload(files: FileList | null, fallbackName: string) {
  if (!files || files.length === 0) return;
  status = "Reading…";
  try {
    const u = await prepareUpload(await readUpload(files), fallbackName);
    const name = window.prompt(`Name for this icon pack (${u.count} icons):`, u.name)?.trim();
    if (!name) {
      status = undefined;
      return;
    }
    if (locals.some((l) => l.name === name) && !window.confirm(`Replace the pack "${name}"?`)) {
      status = undefined;
      return;
    }
    await saveLocalPack(name, { ...u.info, name: u.info.name || name }, u.files, u.count);
    await refreshLocals();
    active = `local:${name}`;
    status = `Added ${u.count} icons as local:${name}. They're stored in this browser only.`;
    onpackschanged();
  } catch (e) {
    status = `Couldn't add that pack: ${(e as Error).message}`;
  }
}

async function removeActive() {
  const s = activeSource;
  if (!s?.local) return;
  const name = s.src.slice("local:".length);
  if (!window.confirm(`Remove the uploaded pack "${name}" from this browser?`)) return;
  await deleteLocalPack(name);
  await refreshLocals();
  active = BUNDLED_SOURCES[0]?.src ?? "";
  status = `Removed ${name}.`;
  onpackschanged();
}

const baseName = (files: FileList | null) =>
  (files?.[0]?.webkitRelativePath.split("/")[0] || files?.[0]?.name || "icons").replace(
    /\.zip$/i,
    "",
  );
</script>

<aside class="icons" aria-label="Icons">
  <header>
    <h2>Icons</h2>
    <button type="button" onclick={onclose} aria-label="Close icons">✕</button>
  </header>

  <div class="packs" role="tablist" aria-label="Icon packs">
    {#each sources as s (s.src)}
      <button
        type="button"
        role="tab"
        aria-selected={s.src === active}
        class:active={s.src === active}
        title={s.src}
        onclick={() => {
          active = s.src;
          status = undefined;
        }}>{s.label}</button
      >
    {/each}
  </div>

  <div class="tools">
    <input type="search" placeholder="Search icons…" aria-label="Search icons" bind:value={query} />
  </div>

  <p class="hint">
    {#if target}Click an icon to set it on <code>{target}</code>.{:else}Click to insert at the cursor, or select a resource first.{/if}
    Or drag one onto a resource.
  </p>

  {#if loading}
    <p class="dim">Loading…</p>
  {:else if pack}
    <ul class="grid" aria-label="Icons in {activeSource?.label ?? active}">
      {#each results.slice(0, limit) as e (e.id)}
        <li>
          <button
            type="button"
            class="tile"
            title={e.id}
            aria-label={e.id}
            draggable="true"
            ondragstart={(ev) => dragStart(ev, e.id)}
            onclick={() => pick(e.id)}
          >
            {#await loadIcon(pack, e.id) then icon}
              {#if icon}
                <svg viewBox={icon.viewBox} aria-hidden="true">{@html tileBody(icon)}</svg>
              {/if}
            {/await}
          </button>
        </li>
      {/each}
    </ul>
    <p class="dim count">
      {results.length === entries.length ? `${entries.length} icons` : `${results.length} of ${entries.length} icons`}
      {#if results.length > limit}
        · <button type="button" class="link" onclick={() => (limit += PAGE)}>show more</button>
      {/if}
    </p>
  {/if}

  {#if status}<p class="status" role="status">{status}</p>{/if}

  <section class="manage">
    <h3>Your packs</h3>
    <p class="dim">
      Add a zip or folder of SVG/PNG icons, a pack with a <code>pack.json</code>, or your own
      AWS, Azure or Google Cloud icon download (converted automatically). Uploaded packs stay in
      this browser and are used as <code>local:&lt;name&gt;</code>.
    </p>
    <div class="row">
      <button type="button" onclick={() => zipInput.click()}>Add zip…</button>
      <button type="button" onclick={() => folderInput.click()}>Add folder…</button>
      {#if activeSource?.local}
        <button type="button" class="danger" onclick={removeActive}>Remove {activeSource.label}</button>
      {/if}
    </div>
    <input
      bind:this={zipInput}
      type="file"
      accept=".zip,application/zip"
      hidden
      data-testid="pack-zip-input"
      onchange={(e) => {
        const f = e.currentTarget.files;
        upload(f, baseName(f));
        e.currentTarget.value = "";
      }}
    />
    <input
      bind:this={folderInput}
      type="file"
      webkitdirectory
      multiple
      hidden
      onchange={(e) => {
        const f = e.currentTarget.files;
        upload(f, baseName(f));
        e.currentTarget.value = "";
      }}
    />
  </section>
</aside>

<style>
  .icons {
    height: 100%;
    overflow: auto;
    padding: 0 16px 16px;
    background: var(--panel);
    border-left: 1px solid var(--border);
    font-size: 13px;
    line-height: 1.5;
    display: flex;
    flex-direction: column;
  }
  header {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: var(--panel);
    padding: 12px 0 4px;
  }
  h2 {
    font-size: 14px;
    margin: 0;
  }
  h3 {
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
    margin: 18px 0 6px;
  }
  header button {
    border: none;
    background: none;
    color: var(--muted);
    cursor: pointer;
    font-size: 14px;
  }
  .packs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 4px 0 8px;
  }
  .packs button,
  .row button {
    border: 1px solid var(--border);
    background: var(--button);
    color: var(--text);
    border-radius: 999px;
    padding: 2px 10px;
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }
  .row button {
    border-radius: 6px;
    padding: 4px 10px;
  }
  .packs button:hover,
  .row button:hover {
    background: var(--hover);
  }
  .packs button.active {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-ink);
  }
  .row button.danger {
    color: var(--error);
  }
  input[type="search"] {
    width: 100%;
    box-sizing: border-box;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--editor-bg);
    color: var(--text);
    font: inherit;
  }
  .hint {
    color: var(--muted);
    font-size: 12px;
    margin: 6px 0;
  }
  .grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
    gap: 4px;
  }
  .tile {
    width: 100%;
    aspect-ratio: 1;
    display: grid;
    place-items: center;
    border: 1px solid transparent;
    border-radius: 6px;
    background: none;
    color: var(--text);
    cursor: grab;
    padding: 8px;
  }
  .tile:hover,
  .tile:focus-visible {
    border-color: var(--border);
    background: var(--hover);
  }
  .tile svg {
    width: 100%;
    height: 100%;
    overflow: visible;
  }
  .count {
    margin: 6px 0 0;
  }
  .link {
    border: none;
    background: none;
    padding: 0;
    color: var(--accent);
    cursor: pointer;
    font: inherit;
  }
  .status {
    font-size: 12px;
    margin: 8px 0 0;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .dim {
    color: var(--muted);
    font-size: 12px;
  }
  code {
    font-family: var(--mono);
    font-size: 12px;
    background: var(--hover);
    padding: 1px 4px;
    border-radius: 4px;
  }
</style>
