// library の追加・版の更新・型の同期・照合 (FR-040〜FR-042・FR-044・FR-046・FR-047)。
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { type ClaspRunner, explainClaspError } from "../../templates/workspace/tools/clasp.ts";
import { writeFileAtomic } from "../../templates/workspace/tools/ledger.ts";
import { addStrings, readStringArray } from "../shared/jsonc.ts";
import { today } from "../workspace/service.ts";
import { readLibraries, writeLibrary } from "./manifest.ts";
import { LibraryError, type LibraryProject } from "./project.ts";
import { isUsable, type TestedLibrary } from "./registry.ts";
import { clearBaseline, newErrors, type RunCommand, readBaseline, runTypeCheck, saveBaseline } from "./typecheck.ts";
import {
  compareNames,
  findSymbolDeclaration,
  GLOBALS_FILE,
  planGlobals,
  readLibraryTypes,
  readSources,
  TYPES_DIR,
} from "./types.ts";
import { readLatestVersion, resolveVersion } from "./version.ts";

export interface LibraryDeps {
  readonly clasp: ClaspRunner;
  readonly run: RunCommand;
  readonly now: () => Date;
  readonly registry: readonly TestedLibrary[];
  readonly readDocs: (location: string) => Promise<string>;
}

export interface AddRequest {
  readonly scriptId: string;
  readonly symbol: string | null;
  readonly version: string | null;
  readonly docs: string | null;
  readonly update: boolean;
}

/** add-library が返す JSON。version と userSymbol は、共有 GAS ライブラリの repo との約束である (DR-018)。 */
export interface AddResult {
  readonly libraryId: string;
  readonly userSymbol: string;
  readonly version: string;
  readonly change: "added" | "updated" | "unchanged";
  readonly tested: boolean;
  readonly docsUrl: string | null;
  readonly setup: string | null;
  readonly manifest: string;
  /** API キーを入れる画面と、OAuth の redirect URI。利用者側の scriptId から作る。 */
  readonly settingsUrl: string | null;
  readonly redirectUri: string | null;
  /** 型の本文を作る必要がある library の名前。 */
  readonly needsTypes: readonly string[];
  readonly notes: readonly string[];
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/** 形は名前でも、`declare const` で宣言できない語。 */
const RESERVED = new Set(
  (
    "Infinity NaN arguments await break case catch class const continue debugger default delete do else enum eval export extends " +
    "false finally for function globalThis if implements import in instanceof interface let new null package private " +
    "protected public return static super switch this throw true try typeof undefined var void while with yield"
  ).split(" "),
);

export async function addLibrary(project: LibraryProject, request: AddRequest, deps: LibraryDeps): Promise<AddResult> {
  const libraries = readLibraries(project.manifestPath);
  const current = libraries.find((library) => library.libraryId === request.scriptId) ?? null;
  const listed = deps.registry.find((library) => library.scriptId === request.scriptId) ?? null;
  const tested = listed && isUsable(listed, today(deps.now())) ? listed : null;
  const symbol = current?.userSymbol ?? request.symbol ?? listed?.userSymbol ?? null;
  if (!symbol) {
    throw new LibraryError("code の中で呼ぶ名前が決まっていない。次に: 名前の案を本人に示し、--symbol <名前> を付ける");
  }
  if (!IDENTIFIER.test(symbol) || RESERVED.has(symbol)) {
    // 入っている名前は --symbol で変わらないので、manifest を直すよう示す。
    const next = current ? `${project.manifestPath} の userSymbol を直し、同じ command を打つ` : "--symbol で渡す";
    throw new LibraryError(
      `${symbol} は code の中の名前に使えない。次に: 英字・数字・_ だけの、JavaScript の予約語でない名前を選び、${next}`,
    );
  }
  const clash = libraries.find((library) => library.userSymbol === symbol && library.libraryId !== request.scriptId);
  if (clash) {
    throw new LibraryError(
      `同じ名前 ${symbol} の別の library がある (${clash.libraryId})。次に: --symbol で別の名前を選ぶ`,
    );
  }

  const notes: string[] = [];
  if (!tested) notes.push("この library は、共有 GAS ライブラリで動作を確かめていない");
  if (tested?.verified.runScope === "partial") notes.push("外部 service への接続は確かめていない library である");
  let change: AddResult["change"] = "added";
  let version = current?.version ?? "";
  if (current) {
    if (current.userSymbol !== request.symbol && request.symbol) {
      notes.push(`すでに ${current.userSymbol} の名前で入っているので、名前は変えなかった`);
    }
    const latest = await readLatestVersion(deps.clasp, request.scriptId, project.claspRoot);
    const newest = latest.kind === "found" ? latest.version : null;
    change = "unchanged";
    if (request.update) {
      const wanted = request.version ?? newest ?? tested?.verified.libraryVersion ?? null;
      if (!wanted || !/^[1-9]\d*$/.test(wanted))
        throw new LibraryError("更新する版を決められない。次に: --version <整数> を付ける");
      if (wanted !== current.version) change = "updated";
      version = wanted;
    } else if (newest && newest !== current.version) {
      notes.push(`今の版は ${current.version}、最新の版は ${newest}。更新する時は --update を付ける`);
    }
    if (tested && newest && newest !== tested.verified.libraryVersion) {
      notes.push(`最新の版 ${newest} は動作を確かめていない (確かめた版は ${tested.verified.libraryVersion})`);
    }
  } else {
    const docs = request.docs ?? listed?.docsUrl ?? null;
    const resolved = await resolveVersion(deps.clasp, {
      scriptId: request.scriptId,
      version: request.version,
      tested,
      cwd: project.claspRoot,
      readDocs: docs ? () => deps.readDocs(docs) : null,
    });
    if (resolved.kind === "none") throw new LibraryError(resolved.message);
    if (resolved.note) notes.push(resolved.note);
    version = resolved.version;
  }

  if (change !== "unchanged") saveBaseline(project.root, await runTypeCheck(project, deps.run));
  if (listed?.typesPackage && project.tsconfigPath && change === "added") {
    await installTypes(project, listed.typesPackage, deps.run);
  }
  if (change !== "unchanged") {
    writeLibrary(project.manifestPath, { userSymbol: symbol, libraryId: request.scriptId, version });
  }
  const synced = syncTypes(project, deps.registry);
  notes.push(...synced.notes);
  const stale = readLibraryTypes(project.root).find(
    (types) => types.scriptId === request.scriptId && types.version !== version,
  );
  if (stale)
    notes.push(`${stale.file} は版 ${stale.version ?? "不明"} の型である。版 ${version} の source から作り直す`);
  return {
    libraryId: request.scriptId,
    userSymbol: symbol,
    version,
    change,
    tested: tested !== null && version === tested.verified.libraryVersion,
    docsUrl: request.docs ?? listed?.docsUrl ?? null,
    setup: listed?.setup ?? null,
    manifest: project.manifestPath,
    settingsUrl: project.scriptId ? `https://script.google.com/home/projects/${project.scriptId}/settings` : null,
    redirectUri: project.scriptId ? `https://script.google.com/macros/d/${project.scriptId}/usercallback` : null,
    needsTypes: stale ? [...new Set([...synced.untyped, symbol])] : synced.untyped,
    notes,
  };
}

function installedTypes(project: LibraryProject): string[] {
  const names = new Set<string>();
  for (const root of new Set([project.root, project.workspaceRoot ?? project.root])) {
    const dir = join(root, "node_modules", "@types");
    if (existsSync(dir)) for (const name of readdirSync(dir)) if (!name.startsWith(".")) names.add(name);
  }
  return [...names].sort();
}

async function installTypes(project: LibraryProject, name: string, run: RunCommand): Promise<void> {
  const commands = {
    bun: [process.execPath, "add", "-d", name],
    npm: ["npm", "install", "-D", name],
    pnpm: ["pnpm", "add", "-D", name],
    yarn: ["yarn", "add", "-D", name],
  } as const;
  if (!project.packageManager || !project.tsconfigPath) return;
  const result = await run(commands[project.packageManager], project.root);
  if (result.code !== 0) {
    throw new LibraryError(
      `型の package ${name} を入れられなかった。次に: network を確かめ、同じ command を打つ (manifest は変えていない)`,
    );
  }
  const source = readFileSync(project.tsconfigPath, "utf8");
  const path = ["compilerOptions", "types"];
  // types を新しく作ると型の自動の読込みが止まるので、今ある @types も並べる。
  const base = readStringArray(source, path) ? [] : installedTypes(project);
  writeFileAtomic(project.tsconfigPath, addStrings(source, path, [...base, name]));
}

export interface SyncResult {
  readonly untyped: readonly string[];
  readonly notes: readonly string[];
}

/** manifest に合わせて globals.d.ts を作り直し、型の folder を型検査に入れて GAS に送らないようにする。 */
export function syncTypes(project: LibraryProject, registry: readonly TestedLibrary[]): SyncResult {
  if (!project.tsconfigPath) return { untyped: [], notes: ["JavaScript だけの project なので、型を作らない"] };
  const libraries = readLibraries(project.manifestPath);
  const packages = registry
    .filter((library) => library.typesPackage && existsSync(join(project.root, "node_modules", library.typesPackage)))
    .map((library) => ({ scriptId: library.scriptId, symbol: library.userSymbol }));
  const plan = planGlobals(libraries, readLibraryTypes(project.root), packages, (symbol) =>
    findSymbolDeclaration(project.root, symbol),
  );
  const notes = plan.declaredElsewhere.map(
    ({ symbol, file }) => `${symbol} は ${file} が宣言しているので、その型を使う`,
  );
  const path = join(project.root, TYPES_DIR, GLOBALS_FILE);
  const empty = !plan.content.includes("declare const");
  if (empty && !existsSync(path)) return { untyped: plan.untyped, notes };
  if (!existsSync(path) || readFileSync(path, "utf8") !== plan.content) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, plan.content);
  }
  includeTypes(project, project.tsconfigPath);
  if (project.kind === "existing") ignoreTypes(project);
  return { untyped: plan.untyped, notes };
}

function includeTypes(project: LibraryProject, tsconfigPath: string): void {
  const source = readFileSync(tsconfigPath, "utf8");
  const include = readStringArray(source, ["include"]);
  if (!include) return;
  const covered = include.some((pattern) => /^(\.\/)?(\*\*?(\/|$)|types(\/|$)|\.\/?$)/.test(pattern));
  if (!covered)
    writeFileAtomic(
      tsconfigPath,
      addStrings(source, ["include"], [relative(project.root, join(project.root, TYPES_DIR))]),
    );
}

const CLASP_DEFAULT_IGNORE = [
  "**/**",
  "!**/appsscript.json",
  "!**/*.gs",
  "!**/*.js",
  "!**/*.ts",
  "!**/*.html",
  ".git/**",
  "node_modules/**",
];

function ignoreTypes(project: LibraryProject): void {
  if (relative(project.contentDir, join(project.root, TYPES_DIR)).startsWith("..")) return;
  const path = join(project.claspRoot, ".claspignore");
  // file を作ると clasp の既定の pattern が効かなくなるので、既定も一緒に書く。
  const source = existsSync(path) ? readFileSync(path, "utf8") : `${CLASP_DEFAULT_IGNORE.join("\n")}\n`;
  if (source.split("\n").some((line) => line.trim() === "**/*.d.ts")) return;
  writeFileAtomic(path, `${source}${source === "" || source.endsWith("\n") ? "" : "\n"}**/*.d.ts\n`);
}

const SOURCE_PREFIX = "gas-clasp-source-";

/** library の source を、project の外の一時 folder に読む (FR-045・NR-005)。 */
export async function fetchSource(clasp: ClaspRunner, scriptId: string, version: string): Promise<string> {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), SOURCE_PREFIX));
  const result = await clasp(["clone-script", scriptId, version, "--json"], { cwd: dir });
  if (result.code === 0 && readSources(dir).length > 0) return dir;
  rmSync(dir, { recursive: true, force: true });
  const reason =
    result.code === 0 ? "source が空である" : explainClaspError(`${result.stdout}\n${result.stderr}`).message;
  throw new LibraryError(
    `library の source を読めない (${reason})。次に: 関数の名前・引数・戻り値が分かる source か仕様を、本人から受け取る`,
  );
}

/** 一時 folder だけを消す。ほかの path は拒む。 */
export function discardSource(dir: string): void {
  if (dirname(dir) !== realpathSync(tmpdir()) || !basename(dir).startsWith(SOURCE_PREFIX)) {
    throw new LibraryError(`add-library が作った一時 folder ではないので消さない: ${dir}`);
  }
  rmSync(dir, { recursive: true, force: true });
}

export interface CheckResult {
  readonly ok: boolean;
  readonly lines: readonly string[];
}

/** 型の関数名を source と照合し、追加で増えた型の error を数える。通れば source を消す。 */
export async function checkTypes(
  project: LibraryProject,
  file: string,
  sourceDir: string | null,
  deps: LibraryDeps,
): Promise<CheckResult> {
  const types = readLibraryTypes(project.root).find((entry) => entry.file === basename(file));
  if (!types) {
    return { ok: false, lines: [`${file} に @scriptId の付いた namespace が無い。次に: 型の規約の形に直す`] };
  }
  const lines: string[] = [];
  let ok = true;
  if (sourceDir) {
    const { missing, extra } = compareNames(readSources(sourceDir), types);
    if (missing.length > 0) lines.push(`型に無い関数: ${missing.join(", ")}`);
    if (extra.length > 0) lines.push(`source に無い関数: ${extra.join(", ")}`);
    ok = missing.length === 0 && extra.length === 0;
    if (ok) lines.push(`関数の名前が source と一致した (${types.functions.length} 件)`);
  } else {
    lines.push("source と照合していない。仕様だけから作った型であることを本人に伝える");
  }
  lines.push(...syncTypes(project, deps.registry).notes);
  const check = await runTypeCheck(project, deps.run);
  if (check.kind === "skipped") {
    lines.push(`型検査をしていない: ${check.reason}`);
  } else {
    const added = newErrors(readBaseline(project.root), check.errors);
    if (added.length > 0) {
      ok = false;
      lines.push(`新しい型の error: ${added.length} 件`, ...added);
    } else {
      lines.push("新しい型の error は無い");
    }
  }
  if (ok) {
    if (sourceDir) discardSource(sourceDir);
    clearBaseline(project.root);
  }
  return { ok, lines };
}
