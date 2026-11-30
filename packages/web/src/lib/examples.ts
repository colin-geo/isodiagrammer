/** The repository's examples/ folder, bundled as starter documents and the example gallery. */
const files = import.meta.glob("../../../../examples/*.yaml", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

export interface Example {
  /** file name, e.g. showcase.yaml */
  name: string;
  /** the document's `title:` (or the file name) */
  title: string;
  /** the first comment line at the top of the file */
  description: string;
  text: string;
}

export function describeExample(name: string, text: string): Example {
  const lf = text.replace(/\r\n/g, "\n"); // checkouts on Windows may have CRLF
  const title = /^title:\s*(.+?)\s*$/m.exec(lf)?.[1]?.replace(/^(["'])(.*)\1$/, "$2") ?? name;
  const description = (/^#\s?(.*)/.exec(lf)?.[1] ?? "").replace(/`/g, "").trim();
  return { name, title, description, text };
}

const STARTER_NAME = "checkout-platform.yaml";

/** The starter first, then by title. */
export const EXAMPLES: Example[] = Object.entries(files)
  .map(([path, text]) => describeExample(path.split("/").pop() as string, text))
  .sort(
    (a, b) =>
      Number(b.name === STARTER_NAME) - Number(a.name === STARTER_NAME) ||
      a.title.localeCompare(b.title),
  );

export const STARTER = EXAMPLES.find((e) => e.name === STARTER_NAME) ?? EXAMPLES[0];
