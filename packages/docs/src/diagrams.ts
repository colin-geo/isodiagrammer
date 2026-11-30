/**
 * Live diagrams in the docs: a fenced block written as ```yaml diagram is shown as code and,
 * below it, the diagram the engine draws from it. `generate.ts` renders every such block to
 * public/generated/ before VitePress runs (rendering is async, markdown-it isn't), and fails
 * the build if one has problems, so the docs' examples can't go stale.
 */
import { createHash } from "node:crypto";
import { encodeShare } from "@isodiagrammer/web/share";

/** The info string that marks a block for rendering. */
export const DIAGRAM_FENCE = /^yaml\s+diagram\b/;

const normalise = (text: string) => text.replace(/\r\n/g, "\n").trimEnd();

/** The generated file for a block: named by content, so edits never show a stale render. */
export function diagramFile(text: string): string {
  const hash = createHash("sha256").update(normalise(text)).digest("hex").slice(0, 12);
  return `generated/diagrams/${hash}.svg`;
}

/** The yaml diagram blocks in a markdown file. */
export function diagramBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  const re = /^(```+)(.*)\n([\s\S]*?)^\1\s*$/gm;
  for (const m of normalise(markdown).matchAll(re)) {
    if (DIAGRAM_FENCE.test((m[2] ?? "").trim())) blocks.push(m[3] ?? "");
  }
  return blocks;
}

interface FenceToken {
  info: string;
  content: string;
}
// biome-ignore lint/suspicious/noExplicitAny: markdown-it's own options, env and renderer
type FenceRule<T extends FenceToken> = (tokens: T[], idx: number, ...rest: any[]) => string;

/**
 * markdown-it plugin: renders a yaml diagram block as its code followed by the picture, and
 * a link that opens it in the editor when `editorUrl` is set.
 */
export function diagramPlugin(editorUrl?: string) {
  return <T extends FenceToken>(md: {
    renderer: { rules: { fence?: FenceRule<T> | undefined } };
  }) => {
    const fence = md.renderer.rules.fence;
    if (!fence) return;
    md.renderer.rules.fence = (tokens, idx, ...rest) => {
      const token = tokens[idx];
      if (!token || !DIAGRAM_FENCE.test(token.info.trim())) return fence(tokens, idx, ...rest);
      token.info = "yaml";
      // Root-relative: VitePress adds the site's base.
      const src = `/${diagramFile(token.content)}`;
      const open = editorUrl
        ? `<a class="open-editor" href="${editorUrl}#${encodeShare(token.content)}">Open in the editor</a>`
        : "";
      return `<div class="diagram-example">${fence(tokens, idx, ...rest)}<figure class="diagram"><img src="${src}" alt="The diagram drawn from the YAML above" loading="lazy"></figure>${open}</div>`;
    };
  };
}
