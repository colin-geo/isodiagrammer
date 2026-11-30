/**
 * Regenerates packs/*.js from pinned upstream sources (an npm devDependency, or a git commit
 * fetched on demand), so the bundled packs work offline and change only when this script is
 * re-run after an upgrade.
 *
 *   pnpm --filter @isodiagrammer/icons build:packs
 *
 * Each is an ES module, `export default JSON.parse("…")`: plain JSON imports need an import
 * attribute that Vite's dev server mishandles, and JSON.parse of a string is faster to load
 * than an equivalent object literal.
 *
 * Bundled format: { icons: { [id]: entry }, aliases: { [old]: id } }, where entry is
 *   [viewBox, pathData, searchTerms[]]                 a monochrome single path, or
 *   [viewBox, sanitisedSvgBody, searchTerms[], false]  a multi-colour icon drawn as-is.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseSvgIcon } from "@isodiagrammer/core";
import { BUNDLED_INFO } from "../src/bundled-info.ts";

const require = createRequire(import.meta.url);
const out = join(import.meta.dirname, "../packs");

type Entry =
  | [viewBox: string, d: string, tags: string[]]
  | [viewBox: string, body: string, tags: string[], monochrome: false];
interface Built {
  icons: Record<string, Entry>;
  aliases: Record<string, string>;
}

function fontawesome(): Built {
  const root = dirname(require.resolve("@fortawesome/fontawesome-free/package.json"));
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const expected = BUNDLED_INFO["fontawesome-free"].version;
  if (pkg.version !== expected)
    throw new Error(`fontawesome-free is ${pkg.version}; update BUNDLED_INFO (${expected})`);

  const families = JSON.parse(readFileSync(join(root, "metadata/icon-families.json"), "utf8"));
  const icons: Record<string, Entry> = {};
  const aliases: Record<string, string> = {};
  for (const name of Object.keys(families).sort()) {
    const meta = families[name];
    const tags = [...new Set<string>((meta.search?.terms ?? []).map(String))]
      .filter((t) => t !== name)
      .sort();
    for (const { family, style } of meta.familyStylesByLicense?.free ?? []) {
      if (family !== "classic") continue;
      const svg = meta.svgs?.classic?.[style];
      if (!svg || typeof svg.path !== "string") continue;
      icons[`${style}/${name}`] = [svg.viewBox.join(" "), svg.path, tags];
      // Older names (Font Awesome 4/5) still resolve, so pasted references keep working.
      for (const old of meta.aliases?.names ?? []) aliases[`${style}/${old}`] = `${style}/${name}`;
    }
  }
  return { icons, aliases };
}

/** kubernetes/community icons/svg at a pinned commit (Apache-2.0). */
const K8S_COMMIT = "f9a2228599b006184b1ae879c5a11f8ce73c1e7e";

/** Upstream abbreviations → search terms. */
const K8S_NAMES: Record<string, string> = {
  api: "api server kube-apiserver",
  "c-c-m": "cloud controller manager",
  "c-m": "controller manager kube-controller-manager",
  "k-proxy": "kube-proxy proxy",
  kubelet: "kubelet",
  sched: "scheduler kube-scheduler",
  ca: "certificate authority",
  "control-plane": "control plane master",
  etcd: "etcd key value store",
  node: "node worker",
  "c-role": "cluster role clusterrole rbac",
  cm: "configmap config map",
  crb: "cluster role binding clusterrolebinding rbac",
  crd: "custom resource definition",
  cronjob: "cron job cronjob",
  deploy: "deployment",
  ds: "daemonset daemon set",
  ep: "endpoints endpoint",
  group: "group rbac",
  hpa: "horizontal pod autoscaler",
  ing: "ingress",
  job: "job batch",
  limits: "limit range limitrange",
  netpol: "network policy networkpolicy",
  ns: "namespace",
  pod: "pod",
  psp: "pod security policy",
  pv: "persistent volume",
  pvc: "persistent volume claim",
  quota: "resource quota",
  rb: "role binding rolebinding rbac",
  role: "role rbac",
  rs: "replicaset replica set",
  sa: "service account",
  sc: "storage class",
  secret: "secret",
  sts: "statefulset stateful set",
  svc: "service",
  user: "user rbac",
  vol: "volume",
  vpa: "vertical pod autoscaler",
};

function kubernetesSource(): string {
  const local = process.env.K8S_ICONS_DIR; // a kubernetes/community checkout, to skip fetching
  if (local) return join(local, "icons/svg");
  const dir = mkdtempSync(join(tmpdir(), "k8s-icons-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "pipe" });
  git("init", "-q");
  git("remote", "add", "origin", "https://github.com/kubernetes/community.git");
  git("sparse-checkout", "set", "icons/svg");
  git("fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", K8S_COMMIT);
  git("checkout", "-q", "FETCH_HEAD");
  return join(dir, "icons/svg");
}

/**
 * Ids follow the upstream folders, `<category>/<labeled|unlabeled>/<name>`, with categories
 * shortened (resources, control-plane, infrastructure). `<category>/<name>` is an alias for
 * the unlabeled icon where there is one, else the labeled one.
 */
function kubernetes(): Built {
  const root = kubernetesSource();
  if (!existsSync(root)) throw new Error(`no icons at ${root}`);
  const category = (c: string) => c.replace("_components", "").replace("_", "-");
  const icons: Record<string, Entry> = {};
  const aliases: Record<string, string> = {};
  const files = readdirSync(root, { recursive: true })
    .map(String)
    .map((f) => f.split("\\").join("/"))
    .filter((f) => f.endsWith(".svg"))
    .sort();
  for (const f of files) {
    const [cat, kind, file] = f.split("/") as [string, string, string];
    const name = file.replace(/\.svg$/, "");
    const icon = parseSvgIcon(readFileSync(join(root, f), "utf8"));
    if (!icon) throw new Error(`can't parse ${f}`);
    const id = `${category(cat)}/${kind}/${name}`;
    const tags = [...new Set([name, ...(K8S_NAMES[name] ?? "").split(" ").filter(Boolean)])];
    icons[id] = [icon.viewBox, icon.body, tags, false];
    const short = `${category(cat)}/${name}`;
    if (kind === "unlabeled" || !aliases[short]) aliases[short] = id;
  }
  return { icons, aliases };
}

const packs: Record<string, () => Built> = {
  "fontawesome-free": fontawesome,
  kubernetes,
};

const sortKeys = <T>(o: Record<string, T>) =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

for (const [name, build] of Object.entries(packs)) {
  const { icons, aliases } = build();
  const data = { icons: sortKeys(icons), aliases: sortKeys(aliases) };
  const header = "// Generated by scripts/build-packs.ts; do not edit.\n";
  writeFileSync(
    join(out, `${name}.js`),
    `${header}export default JSON.parse(${JSON.stringify(JSON.stringify(data))});\n`,
  );
  console.log(
    `${name}: ${Object.keys(icons).length} icons, ${Object.keys(aliases).length} aliases`,
  );
}
