<script lang="ts">
/** The example gallery: a thumbnail, title and description for each example diagram. */
import type { Example } from "./examples.ts";
import { releaseThumbnailWorker, thumbnail } from "./thumbnails.ts";

interface Props {
  examples: readonly Example[];
  onopen: (example: Example) => void;
}
const { examples, onopen }: Props = $props();

let dialog: HTMLDialogElement;
let opened = $state(false);

export function show() {
  opened = true;
  dialog.showModal();
}

function choose(example: Example) {
  dialog.close();
  onopen(example);
}
</script>

<dialog
  bind:this={dialog}
  aria-labelledby="gallery-title"
  onclose={() => {
    opened = false;
    releaseThumbnailWorker();
  }}
  onclick={(e) => {
    if (e.target === dialog) dialog.close(); // click on the backdrop
  }}
>
  <header>
    <h2 id="gallery-title">Examples</h2>
    <button type="button" onclick={() => dialog.close()} aria-label="Close examples">✕</button>
  </header>
  <p class="hint">Opening an example replaces the current diagram (you'll be asked if it has unsaved changes).</p>
  {#if opened}
    <ul>
      {#each examples as ex (ex.name)}
        <li>
          <button type="button" class="card" aria-label={ex.title} onclick={() => choose(ex)}>
            <div class="thumb">
              {#await thumbnail(ex.text)}
                <span class="dim">Rendering…</span>
              {:then src}
                {#if src}<img {src} alt="" />{:else}<span class="dim">No preview</span>{/if}
              {/await}
            </div>
            <strong>{ex.title}</strong>
            {#if ex.description}<span class="desc">{ex.description}</span>{/if}
            <code>{ex.name}</code>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</dialog>

<style>
  dialog {
    width: min(1100px, 92vw);
    max-height: 88vh;
    padding: 0 20px 20px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--panel);
    color: var(--text);
    box-shadow: var(--shadow);
  }
  dialog::backdrop {
    background: rgb(15 23 42 / 0.45);
  }
  header {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 16px 0 4px;
    background: var(--panel);
  }
  h2 {
    font-size: 16px;
    margin: 0;
  }
  header button {
    border: none;
    background: none;
    color: var(--muted);
    cursor: pointer;
    font-size: 15px;
  }
  .hint {
    margin: 0 0 12px;
    color: var(--muted);
    font-size: 12.5px;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 14px;
  }
  .card {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 4px;
    align-items: flex-start;
    text-align: left;
    padding: 10px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--button);
    color: var(--text);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  .card:hover,
  .card:focus-visible {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
    outline: none;
  }
  .thumb {
    width: 100%;
    aspect-ratio: 16 / 10;
    display: grid;
    place-items: center;
    border-radius: 6px;
    background: var(--canvas);
    overflow: hidden;
    margin-bottom: 4px;
  }
  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .desc {
    color: var(--muted);
    font-size: 12.5px;
    line-height: 1.4;
  }
  code {
    margin-top: auto;
    padding-top: 4px;
    font-family: var(--mono);
    font-size: 11.5px;
    color: var(--muted);
  }
  .dim {
    color: var(--muted);
    font-size: 12px;
  }
</style>
