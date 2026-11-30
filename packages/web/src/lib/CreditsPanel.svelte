<script lang="ts">
/**
 * Credits (PLAN.md §8.3): licences and attribution for the bundled icon packs, packs
 * uploaded in this browser, and the open-source libraries the app is built on.
 */
import type { IconPackInfo } from "@isodiagrammer/core";
import { FONT_INFO } from "@isodiagrammer/fonts";
import { type LocalPackMeta, listLocalPacks } from "./local-packs.ts";
import { BUNDLED_SOURCES } from "./packs.ts";

interface Props {
  onclose: () => void;
}
const { onclose }: Props = $props();

let locals = $state<LocalPackMeta[]>([]);
listLocalPacks().then(
  (l) => (locals = l),
  () => {},
);

const LIBRARIES: { name: string; license: string; homepage: string; note?: string }[] = [
  {
    name: "elkjs",
    license: "EPL-2.0",
    homepage: "https://github.com/kieler/elkjs",
    note: "automatic layout (Eclipse Layout Kernel), used unmodified",
  },
  { name: "CodeMirror", license: "MIT", homepage: "https://codemirror.net" },
  {
    name: "codemirror-json-schema",
    license: "MIT",
    homepage: "https://github.com/jsonnext/codemirror-json-schema",
  },
  { name: "yaml", license: "ISC", homepage: "https://eemeli.org/yaml/" },
  { name: "Zod", license: "MIT", homepage: "https://zod.dev" },
  { name: "Svelte", license: "MIT", homepage: "https://svelte.dev" },
  { name: "fflate", license: "MIT", homepage: "https://github.com/101arrowz/fflate" },
];

const line = (i: IconPackInfo) =>
  [i.version && (/^\d/.test(i.version) ? `v${i.version}` : i.version), i.license]
    .filter(Boolean)
    .join(" · ");
</script>

<aside class="credits" aria-label="Credits">
  <header>
    <h2>Credits</h2>
    <button type="button" onclick={onclose} aria-label="Close credits">✕</button>
  </header>

  <section>
    <h3>Bundled icon packs</h3>
    <ul>
      {#each BUNDLED_SOURCES as b (b.src)}
        <li>
          <a href={b.info.homepage} target="_blank" rel="noreferrer">{b.info.name}</a>
          <span class="dim">{line(b.info)}</span>
          {#if b.info.attribution}<div class="dim">{b.info.attribution}</div>{/if}
          <div class="dim"><code>{b.src}</code></div>
        </li>
      {/each}
    </ul>
    <p class="dim">
      Exported SVGs name the packs they use in a <code>&lt;metadata&gt;</code> element. If you
      publish a diagram, keep that attribution with it (CC BY 4.0 requires it for Font Awesome).
    </p>
  </section>

  {#if locals.length > 0}
    <section>
      <h3>Your uploaded packs</h3>
      <ul>
        {#each locals as l (l.name)}
          <li>
            {#if l.info.homepage}<a href={l.info.homepage} target="_blank" rel="noreferrer">{l.info.name}</a>{:else}{l.info.name}{/if}
            <span class="dim">{[line(l.info), `${l.count} icons`].filter(Boolean).join(" · ")}</span>
            {#if l.info.attribution}<div class="dim">{l.info.attribution}</div>{/if}
            <div class="dim"><code>local:{l.name}</code></div>
          </li>
        {/each}
      </ul>
      <p class="dim">Vendor icons (AWS, Azure, Google Cloud) are yours to use under the vendor's terms; they aren't shipped with this app.</p>
    </section>
  {/if}

  <section>
    <h3>Font</h3>
    <ul>
      <li>
        <a href={FONT_INFO.homepage} target="_blank" rel="noreferrer">{FONT_INFO.name}</a>
        <span class="dim">v{FONT_INFO.version} · {FONT_INFO.license}</span>
        <div class="dim">{FONT_INFO.attribution}</div>
      </li>
    </ul>
    <p class="dim">Labels are measured with Inter's metrics, and exported SVGs embed the weights they use.</p>
  </section>

  <section>
    <h3>Built with</h3>
    <ul>
      {#each LIBRARIES as lib (lib.name)}
        <li>
          <a href={lib.homepage} target="_blank" rel="noreferrer">{lib.name}</a>
          <span class="dim">{lib.license}</span>
          {#if lib.note}<div class="dim">{lib.note}</div>{/if}
        </li>
      {/each}
    </ul>
  </section>
</aside>

<style>
  .credits {
    height: 100%;
    overflow: auto;
    padding: 0 16px 16px;
    background: var(--panel);
    border-left: 1px solid var(--border);
    font-size: 13px;
    line-height: 1.5;
  }
  header {
    position: sticky;
    top: 0;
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
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
  }
  a {
    color: var(--accent);
  }
  .dim {
    color: var(--muted);
    font-size: 12px;
  }
  span.dim {
    margin-left: 6px;
  }
  code {
    font-family: var(--mono);
    font-size: 12px;
    background: var(--hover);
    padding: 1px 4px;
    border-radius: 4px;
  }
</style>
