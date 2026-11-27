// Pack data is large generated JSON; declared here so tsc doesn't infer (or re-check) it.
declare module "*/packs/fontawesome-free.json" {
  const data: {
    icons: Record<string, [viewBox: string, d: string, tags: string[]]>;
    aliases: Record<string, string>;
  };
  export default data;
}
