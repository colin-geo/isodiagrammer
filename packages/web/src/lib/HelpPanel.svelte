<script lang="ts">
/** Quick reference, generated from the engine's own catalogue so it can't drift. */
import { CATALOG, GLYPHS } from "@isodiagrammer/core";

interface Props {
  onclose: () => void;
  oncredits: () => void;
}
const { onclose, oncredits }: Props = $props();

const types = Object.entries(CATALOG);
const glyphs = Object.keys(GLYPHS);
</script>

<aside class="help" aria-label="Quick reference">
  <header>
    <h2>Quick reference</h2>
    <button type="button" onclick={onclose} aria-label="Close quick reference">✕</button>
  </header>

  <section>
    <h3>Skeleton</h3>
    <pre>version: 1
groups:
  vpc: &#123; label: VPC &#125;
resources:
  web: &#123; type: server, in: vpc &#125;
  db:  &#123; type: database, in: vpc, at: [6, 2] &#125;
links:
  - web -> db</pre>
    <p>Leave out <code>at</code> and the node is placed automatically. Add <code>at: [x, y]</code> to pin it, relative to its group.</p>
  </section>

  <section>
    <h3>Links</h3>
    <ul>
      <li><code>a -> b</code> arrow, <code>a &lt;-> b</code> both ways, <code>a -- b</code> no arrow</li>
      <li><code>&#123; from: a, to: b, label: SQL, style: dashed &#125;</code>, with <code>style</code> one of solid · dashed · dotted, and <code>route</code> orthogonal · straight</li>
    </ul>
  </section>

  <section>
    <h3>Built-in types</h3>
    <ul class="chips">
      {#each types as [name, v] (name)}
        <li><span class="swatch" style:background={v.color}></span>{name}<span class="dim">{v.shape}</span></li>
      {/each}
    </ul>
    <p>Define your own under <code>types:</code> with <code>shape</code>, <code>size</code>, <code>height</code>, <code>color</code>, <code>icon</code>.</p>
  </section>

  <section>
    <h3>Icons</h3>
    <p>Declare a pack under <code>icons.packs</code>, e.g. <code>fa: builtin:fontawesome-free</code> or <code>k8s: builtin:kubernetes</code>, then use <code>icon: fa:solid/database</code>. The <strong>Icons</strong> button opens a searchable picker that writes both for you, and lets you add your own packs.</p>
    <p>Also: <code>builtin:NAME</code>, a relative path, an <code>https:</code> URL, or <code>@alias</code> (defined under <code>icons.aliases</code>). Use <code>faces: [top, left, right]</code> or <code>all</code> to choose where it's drawn; single-colour icons take <code>color</code>.</p>
    <p class="dim">Built-in glyphs: {glyphs.join(" · ")}</p>
  </section>

  <section>
    <h3>Themes</h3>
    <p><code>settings: &#123; theme: blueprint &#125;</code>, or use the theme picker in the toolbar: <code>light</code>, <code>dark</code>, <code>blueprint</code>, <code>mono</code> (greyscale, for print). Change single colours with <code>theme: &#123; extends: dark, background: "#101820" &#125;</code>.</p>
  </section>

  <section>
    <h3>Notes</h3>
    <pre>notes:
  panel: right        # or left, bottom
  items:
    - &#123; attachTo: db, text: Nightly backups &#125;
    - A note without a marker</pre>
    <p>Notes with <code>attachTo</code> (a group, resource or link id such as <code>web-&gt;db</code>) get a numbered marker on the diagram.</p>
  </section>

  <section>
    <h3>Editing in the preview</h3>
    <ul>
      <li><strong>Drag</strong> a resource to move it. That writes <code>at:</code> (pinning it), and dropping it inside another group moves it there (<code>in:</code>). Hold <kbd>Alt</kbd> to keep its current group.</li>
      <li>Groups drag by their label, or anywhere once selected. A selected group has a corner handle for resizing.</li>
      <li><strong>Link</strong>: drag the round arrow handle of the selected item onto another item, or <kbd>Shift</kbd>+drag from one item to another. That adds <code>a -&gt; b</code> to <code>links:</code>.</li>
      <li><strong>Reroute</strong>: click a link to select it, then drag its line to add a joint (a <code>via:</code> waypoint). Drag a joint to move it, double-click it to remove it, or use <strong>Reset route</strong> to remove them all.</li>
      <li><strong>Guides</strong> (top left): the compass shows which way <code>x</code> and <code>y</code> run and, with the thick arrow, the layout flow. Point at the floor to see that cell's coordinates, and its <code>at:</code> inside the group it's in. Turn them on or off with <strong>Axes</strong> and <strong>Coords</strong> by the zoom buttons.</li>
      <li><strong>Click</strong> to select (the editor jumps to it). <kbd>←</kbd><kbd>→</kbd><kbd>↑</kbd><kbd>↓</kbd> nudge by one cell. <strong>Unpin</strong> hands it back to auto-layout.</li>
      <li><kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes edits from either side. Comments in your YAML are kept.</li>
    </ul>
  </section>

  <section>
    <h3>Keyboard &amp; navigation</h3>
    <ul>
      <li><kbd>Ctrl</kbd>+<kbd>Space</kbd> autocomplete · hover a key for docs</li>
      <li><kbd>Ctrl</kbd>+<kbd>S</kbd> save · <kbd>Ctrl</kbd>+<kbd>O</kbd> open</li>
      <li>Pan: drag the background, <kbd>Space</kbd>+drag, or wheel · Zoom: <kbd>Ctrl</kbd>+wheel or <kbd>+</kbd>/<kbd>−</kbd> · <kbd>0</kbd> fit · <kbd>Esc</kbd> deselect</li>
    </ul>
  </section>

  <section>
    <h3>About</h3>
    <p>Guides, the full DSL reference and examples are in the <a href="https://colin-geo.github.io/isodiagrammer/" target="_blank" rel="noopener">documentation</a>.</p>
    <p>Icon pack licences and the open-source libraries behind this app: <button type="button" class="link" onclick={oncredits}>Credits</button></p>
  </section>
</aside>

<style>
  .help {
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
  pre,
  code,
  kbd {
    font-family: var(--mono);
    font-size: 12px;
  }
  pre {
    background: var(--editor-bg);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 8px 10px;
    margin: 0 0 8px;
  }
  code {
    background: var(--hover);
    padding: 1px 4px;
    border-radius: 4px;
  }
  kbd {
    border: 1px solid var(--border);
    border-bottom-width: 2px;
    border-radius: 4px;
    padding: 0 4px;
  }
  ul {
    margin: 0;
    padding-left: 18px;
  }
  .chips {
    list-style: none;
    padding: 0;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px 12px;
  }
  .chips li {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .swatch {
    width: 10px;
    height: 10px;
    border-radius: 3px;
    flex: none;
  }
  .dim {
    color: var(--muted);
    font-size: 12px;
    margin-left: auto;
  }
  p.dim {
    margin-left: 0;
  }
  .link {
    border: none;
    background: none;
    padding: 0;
    color: var(--accent);
    cursor: pointer;
    font: inherit;
  }
</style>
