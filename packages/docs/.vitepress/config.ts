import { defineConfig, type HeadConfig } from "vitepress";
import { diagramPlugin } from "../src/diagrams.ts";

/** Where the site is served from, e.g. /tinyscape/ on GitHub Pages. */
const base = process.env.DOCS_BASE ?? "/";
/** The hosted web editor, when there is one: adds "Open in the editor" links. */
const editorUrl = process.env.TINYSCAPE_EDITOR_URL;
/** The site's public URL (with base), for link previews: og:image must be absolute. */
const siteUrl = process.env.TINYSCAPE_SITE_URL;
const description = "Isometric infrastructure diagrams from YAML";

export default defineConfig({
  title: "Tinyscape",
  description,
  base,
  cleanUrls: true,
  lastUpdated: false,
  srcExclude: ["src/**", "scripts/**", "README.md"],
  head: [
    ["link", { rel: "icon", href: `${base}favicon.svg` }],
    ["meta", { name: "theme-color", content: "#b9472a" }],
    ["meta", { property: "og:type", content: "website" }],
    ["meta", { property: "og:title", content: "Tinyscape: your infrastructure, in miniature" }],
    ["meta", { property: "og:description", content: description }],
    ["meta", { name: "twitter:card", content: "summary_large_image" }],
    ...(siteUrl
      ? ([
          ["meta", { property: "og:url", content: siteUrl }],
          ["meta", { property: "og:image", content: `${siteUrl}generated/social.png` }],
          ["meta", { property: "og:image:width", content: "1200" }],
          ["meta", { property: "og:image:height", content: "630" }],
        ] satisfies HeadConfig[])
      : []),
  ],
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
    socialLinks: [{ icon: "github", link: "https://github.com/colin-geo/tinyscape" }],
    footer: { message: "Released under the MIT License." },
  },
});
