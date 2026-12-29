// 作業 folder の見分け・作成・更新 (FR-012・FR-015・FR-091・FR-092)。
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { findWorkspaceRoot, isRecord, writeFileAtomic, writeLedger } from "../../templates/workspace/tools/ledger.ts";
import { compareVersions, PLUGIN_ROOT, readPluginVersion } from "../shared/versions.ts";
import { describeDifference, planRegion, renderRegion, sha256 } from "./claude-md.ts";

const TEMPLATE = join(PLUGIN_ROOT, "templates", "workspace");
/** plugin の版に合わせて差し替える file。左が雛形、右が作業 folder の path。 */
const MANAGED = [
  ["tools/ledger.ts", "tools/ledger.ts"],
  ["tools/build.ts", "tools/build.ts"],
  ["tools/clasp.ts", "tools/clasp.ts"],
  ["tools/push.ts", "tools/push.ts"],
  ["tools/hook.ts", "tools/hook.ts"],
  ["biome-workspace.json", "biome.json"],
  ["tsconfig.base.json", "tsconfig.base.json"],
  ["gitignore", ".gitignore"],
  ["claude-settings.json", ".claude/settings.json"],
] as const;
/** これだけがある folder は、作業 folder を作れる空の folder とみなす。 */
const IGNORABLE = new Set([".git", ".DS_Store", ".claude", "CLAUDE.md"]);

export type ProjectContext =
  | { readonly kind: "workspace"; readonly root: string }
  | { readonly kind: "existing"; readonly root: string }
  | { readonly kind: "empty"; readonly root: string }
  | { readonly kind: "occupied"; readonly root: string };

export type ClaudeMdChoice = "none" | "replace" | "append";

function template(name: string): string {
  return readFileSync(join(TEMPLATE, name), "utf8");
}

function findUp(from: string, name: string): string | null {
  let current = resolve(from);
  while (true) {
    if (existsSync(join(current, name))) return current;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/** folder を、作業 folder・既存の clasp project・空・ほかの用途の 4 つに分ける。 */
export function findContext(dir: string): ProjectContext {
  const root = findWorkspaceRoot(dir);
  if (root) return { kind: "workspace", root };
  // clasp と同じく、親の .clasp.json を先に探す。appsscript.json は rootDir の中にあることがある。
  const existing = findUp(dir, ".clasp.json") ?? findUp(dir, "appsscript.json");
  if (existing) return { kind: "existing", root: existing };
  if (existsSync(dir)) {
    if (!statSync(dir).isDirectory() || readdirSync(dir).some((name) => !IGNORABLE.has(name))) {
      return { kind: "occupied", root: resolve(dir) };
    }
  }
  return { kind: "empty", root: resolve(dir) };
}

function readPackage(root: string): Record<string, unknown> {
  const value: unknown = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  if (!isRecord(value)) throw new Error("作業 folder の package.json の形が違う");
  return value;
}

function stringMap(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}

/** 作業 folder を作る。すでにある CLAUDE.md と .claude は変えず、変えなかったことを文で返す。 */
export function createWorkspace(root: string, version: string = readPluginVersion()): string[] {
  const notes: string[] = [];
  mkdirSync(join(root, "apps"), { recursive: true });
  const hashes: Record<string, string> = {};
  for (const [from, to] of MANAGED) {
    const path = join(root, to);
    if (existsSync(path)) {
      notes.push(`${to} がすでにあるので変えなかった`);
      continue;
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, template(from));
    hashes[to] = sha256(template(from));
  }
  if (existsSync(join(root, "CLAUDE.md"))) {
    notes.push("CLAUDE.md がすでにある。末尾に gas-clasp の規則を足してよければ --append-claude-md を付ける");
  } else {
    writeFileSync(join(root, "CLAUDE.md"), renderRegion(template("claude-md.md"), version));
  }
  writeLedger(root, { schemaVersion: 1, services: [] });
  // 印を持つ package.json を最後に書く。途中で止まった folder を、作業 folder と見分けるためである。
  const base: unknown = JSON.parse(template("package.json"));
  writeFileAtomic(
    join(root, "package.json"),
    `${JSON.stringify({ ...(isRecord(base) ? base : {}), gasClasp: { template: "workspace", pluginVersion: version, files: hashes } }, null, 2)}\n`,
  );
  return notes;
}

/** 今より新しい版の plugin が更新した作業 folder か。 */
export function isFromNewerPlugin(root: string, version: string = readPluginVersion()): boolean {
  return compareVersions(recordedVersion(readPackage(root)), version) > 0;
}

function recordedVersion(value: Record<string, unknown>): string {
  const mark = value.gasClasp;
  return isRecord(mark) && typeof mark.pluginVersion === "string" ? mark.pluginVersion : "0.0.0";
}

/** 道具の版と plugin が置いた file を今の版に合わせる。利用者が直した file は変えない。plugin の版が同じなら、道具の版だけを戻す。 */
export function updateWorkspace(root: string, version: string = readPluginVersion()): string[] {
  const current = readPackage(root);
  const mark = isRecord(current.gasClasp) ? current.gasClasp : {};
  const order = compareVersions(version, recordedVersion(current));
  // 記録の方が新しい時は、古い plugin の版へ戻さない。
  if (order < 0) return [];
  const base: unknown = JSON.parse(template("package.json"));
  const pinned = stringMap(isRecord(base) ? base.devDependencies : {});
  const used = stringMap(current.devDependencies);
  const drifted = Object.keys(pinned).filter((name) => used[name] !== pinned[name]);
  if (order === 0 && drifted.length === 0) return [];
  const notes = order === 0 ? [`package.json の ${drifted.join("、")} を、plugin が固定した版に戻した`] : [];
  const hashes = stringMap(mark.files);
  for (const [from, to] of order === 0 ? [] : MANAGED) {
    const path = join(root, to);
    const next = template(from);
    if (existsSync(path)) {
      const content = readFileSync(path, "utf8");
      if (content === next) continue;
      if (sha256(content) !== hashes[to]) {
        notes.push(`${to} は作った後に書き換えられているので、新しい版に替えなかった`);
        continue;
      }
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileAtomic(path, next);
    hashes[to] = sha256(next);
  }
  const devDependencies = { ...used, ...pinned };
  writeFileAtomic(
    join(root, "package.json"),
    `${JSON.stringify({ ...current, devDependencies, gasClasp: { ...mark, pluginVersion: version, files: hashes } }, null, 2)}\n`,
  );
  return notes;
}

export function updateClaudeMd(
  root: string,
  choice: ClaudeMdChoice,
  version: string = readPluginVersion(),
): string | null {
  const path = join(root, "CLAUDE.md");
  const body = template("claude-md.md");
  const plan = planRegion(existsSync(path) ? readFileSync(path, "utf8") : "", body, version);
  switch (plan.kind) {
    case "current":
      return null;
    case "replace":
      writeFileAtomic(path, plan.content);
      return "CLAUDE.md の gas-clasp の区間を新しい版に替えた";
    case "edited":
      if (choice === "replace") {
        writeFileAtomic(path, plan.content);
        return "CLAUDE.md の gas-clasp の区間を、承認に従って新しい版に替えた";
      }
      return `CLAUDE.md の gas-clasp の区間が書き換えられているので変えなかった。替えてよければ --approve-claude-md を付ける。差分:\n${describeDifference(plan.current, body)}`;
    case "no-marker":
      if (choice === "append" || !existsSync(path)) {
        writeFileAtomic(path, plan.content);
        return "CLAUDE.md の末尾に gas-clasp の区間を足した";
      }
      return "CLAUDE.md に gas-clasp の印が無いので変えなかった。末尾に足してよければ --append-claude-md を付ける";
    default: {
      const never: never = plan;
      return never;
    }
  }
}

/** 作業 folder に入っている package の版。無ければ null。 */
export function installedVersion(root: string, name: string): string | null {
  const path = join(root, "node_modules", name, "package.json");
  if (!existsSync(path)) return null;
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  return isRecord(value) && typeof value.version === "string" ? value.version : null;
}

/** 雛形が固定した道具のうち、作業 folder に無いか版が違うもの。 */
export function missingPackages(root: string | null): string[] {
  const base: unknown = JSON.parse(template("package.json"));
  return Object.entries(stringMap(isRecord(base) ? base.devDependencies : {}))
    .filter(([name, version]) => root === null || installedVersion(root, name) !== version)
    .map(([name]) => name);
}
