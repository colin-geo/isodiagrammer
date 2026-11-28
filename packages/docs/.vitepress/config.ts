import { defineConfig } from "vitepress";
import { diagramPlugin } from "../src/diagrams.ts";

/** Where the site is served from, e.g. /isodiagrammer/ on GitHub Pages. */
const base = process.env.DOCS_BASE ?? "/";
/** The hosted web editor, when there is one: adds "Open in the editor" links. */
const editorUrl = process.env.ISODIAGRAM_EDITOR_URL;

export default defineConfig({
  title: "Isometric Diagrammer",
  description: "Isometric infrastructure diagrams from YAML",
  base,
  cleanUrls: true,
  lastUpdated: false,
  srcExclude: ["src/**", "scripts/**", "README.md"],
  head: [["link", { rel: "icon", href: `${base}favicon.svg` }]],
  markdown: {
    config: (md) => md.use(diagramPlugin(editorUrl)),
  },
  themeConfig: {
    logo: "/favicon.svg",
    nav: [
      { text: "Guide", link: "/guide/getting-started", activeMatch: "/guide/" },
      { text: "Reference", link: "/reference/dsl", activeMatch: "/reference/" },
      { text: "Examples", link: "/examples" },
      ...(editorUrl ? [{ text: "Open the editor", link: editorUrl }] : []),
    ],
    sidebar: [
      {
        text: "Guide",
        items: [
          { text: "Getting started", link: "/guide/getting-started" },
          { text: "Layout and pinning", link: "/guide/layout" },
          { text: "Links", link: "/guide/links" },
          { text: "Icons", link: "/guide/icons" },
          { text: "Themes", link: "/guide/themes" },
          { text: "Notes", link: "/guide/notes" },
          { text: "The web editor", link: "/guide/editor" },
          { text: "The CLI", link: "/guide/cli" },
        ],
      },
      {
        text: "Reference",
        items: [
          { text: "DSL reference", link: "/reference/dsl" },
          { text: "Built-in types", link: "/reference/types" },
          { text: "Diagnostics", link: "/reference/diagnostics" },
        ],
      },
      { text: "Examples", link: "/examples" },
    ],
    search: { provider: "local" },
    socialLinks: [{ icon: "github", link: "https://github.com/colin-geo/isodiagrammer" }],
    footer: { message: "Released under the MIT License." },
  },
});
