// library を追加する project の見分け (S1。FR-040・FR-049)。
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { isRecord, listServiceDirs, readClaspConfig, serviceIdOf } from "../../templates/workspace/tools/ledger.ts";
import { findContext } from "../workspace/workspace.ts";

export type PackageManager = "bun" | "npm" | "pnpm" | "yarn";

export interface LibraryProject {
  readonly kind: "workspace" | "existing";
  /** 型の file と package.json を置く folder。 */
  readonly root: string;
  /** .clasp.json のある folder。無ければ root と同じ。 */
  readonly claspRoot: string;
  /** clasp の node_modules を持つ作業 folder。既存の project では null。 */
  readonly workspaceRoot: string | null;
  readonly manifestPath: string;
  /** 型検査の設定。JavaScript だけの project では null。 */
  readonly tsconfigPath: string | null;
  readonly scriptId: string | null;
  /** GAS に送る file の folder。 */
  readonly contentDir: string;
  readonly bundler: boolean;
  readonly packageManager: PackageManager | null;
}

/** 追加を始められないか、途中で止めた時の error。message に次の操作を書く。 */
export class LibraryError extends Error {
  override readonly name = "LibraryError";
}

const LOCKFILES: readonly (readonly [string, PackageManager])[] = [
  ["bun.lock", "bun"],
  ["bun.lockb", "bun"],
  ["pnpm-lock.yaml", "pnpm"],
  ["yarn.lock", "yarn"],
  ["package-lock.json", "npm"],
];
const BUNDLERS = ["vite", "rolldown", "rollup", "esbuild", "webpack"];
const OUTPUT_DIRS = new Set(["dist", "build", "out", "output"]);

function findUpFile(from: string, name: string): string | null {
  let current = from;
  while (true) {
    const path = join(current, name);
    if (existsSync(path)) return path;
    // repo の外の設定を拾わない。
    if (existsSync(join(current, ".git")) || dirname(current) === current) return null;
    current = dirname(current);
  }
}

/** project が使う package manager。lockfile が repo の root にある構成 (workspaces) も見る。 */
function findPackageManager(from: string): PackageManager | null {
  const found = LOCKFILES.flatMap(([name, manager]) => {
    const path = findUpFile(from, name);
    return path ? [{ depth: dirname(path).length, manager }] : [];
  });
  // 近い folder の lockfile を採る。同じ folder なら LOCKFILES の順による。
  return found.sort((a, b) => b.depth - a.depth)[0]?.manager ?? null;
}

function findManifests(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return findManifests(path);
    return entry.name === "appsscript.json" ? [path] : [];
  });
}

function chooseManifest(root: string, given: string | null): string {
  if (given) {
    const path = resolve(root, given);
    if (!existsSync(path) || basename(path) !== "appsscript.json")
      throw new LibraryError(`appsscript.json が無い: ${path}`);
    return path;
  }
  const all = findManifests(root);
  const originals = all.filter(
    (path) =>
      !relative(root, path)
        .split(sep)
        .some((part) => OUTPUT_DIRS.has(part)),
  );
  const [only, ...rest] = originals;
  if (only && rest.length === 0) return only;
  const shown = (originals.length > 0 ? originals : all).map((path) => relative(root, path)).join("、") || "なし";
  throw new LibraryError(
    `書き換える appsscript.json を 1 つに決められない (候補: ${shown})。次に: どれを使うかを本人に選んでもらい、--manifest <path> を付ける`,
  );
}

function usesBundler(packagePath: string | null): boolean {
  if (!packagePath) return false;
  const value: unknown = JSON.parse(readFileSync(packagePath, "utf8"));
  if (!isRecord(value)) return false;
  const names = [value.dependencies, value.devDependencies].flatMap((group) =>
    isRecord(group) ? Object.keys(group) : [],
  );
  const scripts = isRecord(value.scripts) ? Object.values(value.scripts).join(" ") : "";
  return names.some((name) => BUNDLERS.includes(name)) || /bun build|Bun\.build/.test(scripts);
}

export function resolveProject(dir: string, service: string | null, manifest: string | null): LibraryProject {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new LibraryError(`folder が無い: ${dir}`);
  const context = findContext(dir);
  if (context.kind === "workspace") {
    const ids = listServiceDirs(context.root);
    const id = service ?? serviceIdOf(context.root, dir) ?? (ids.length === 1 ? ids[0] : undefined);
    if (!id || !ids.includes(id)) {
      throw new LibraryError(
        `どのサービスに足すかを決められない (サービス: ${ids.join("、") || "なし"})。次に: --service <id> を付ける`,
      );
    }
    const root = join(context.root, "apps", id);
    const tsconfig = join(root, "tsconfig.json");
    return {
      kind: "workspace",
      root,
      claspRoot: root,
      workspaceRoot: context.root,
      manifestPath: join(root, "appsscript.json"),
      tsconfigPath: existsSync(tsconfig) ? tsconfig : null,
      scriptId: readClaspConfig(root)?.scriptId ?? null,
      contentDir: join(root, "dist"),
      bundler: true,
      packageManager: "bun",
    };
  }
  if (context.kind !== "existing") {
    throw new LibraryError("GAS の project が無い。次に: 先に doctor で環境を作るか、GAS の project の folder で打つ");
  }
  const manifestPath = chooseManifest(context.root, manifest);
  const tsconfigPath = findUpFile(dirname(manifestPath), "tsconfig.json");
  const packagePath = findUpFile(dirname(manifestPath), "package.json");
  const config = readClaspConfig(context.root);
  return {
    kind: "existing",
    root: tsconfigPath ? dirname(tsconfigPath) : context.root,
    claspRoot: context.root,
    workspaceRoot: null,
    manifestPath,
    tsconfigPath,
    scriptId: config?.scriptId ?? null,
    contentDir: resolve(context.root, config?.rootDir ?? "."),
    bundler: usesBundler(packagePath),
    packageManager:
      findPackageManager(packagePath ? dirname(packagePath) : context.root) ?? (packagePath ? "npm" : null),
  };
}
