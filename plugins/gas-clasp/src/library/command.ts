// add-library と libraries の引数を読む。
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { runCommand } from "../../templates/workspace/tools/clasp.ts";
import { realDeps, UsageError } from "../doctor/command.ts";
import { parseScriptId } from "../shared/script-id.ts";
import { readState } from "../shared/state.ts";
import { CLASP_VERSION, PLUGIN_ROOT } from "../shared/versions.ts";
import { today } from "../workspace/service.ts";
import { addLibrary, checkTypes, discardSource, fetchSource, type LibraryDeps, syncTypes } from "./add.ts";
import { readLibraries } from "./manifest.ts";
import { LibraryError, type LibraryProject, resolveProject } from "./project.ts";
import { isUsable, readRegistry } from "./registry.ts";

export const LIBRARY_HELP = `libraries                        使える library (共有 GAS ライブラリの期限内の行) を JSON で出す
add-library <scriptId か URL> [--symbol <名前>] [--version <整数>] [--docs <URL か path>] [--update]
add-library --inspect            project の種類・bundler の有無・入っている library を出す
add-library --source <scriptId> --version <整数>   source を一時 folder に読む
add-library --check <型の file> [--source-dir <一時 folder>]   照合と型検査
add-library --sync               userSymbol を変えた後に、名前の宣言を作り直す
add-library --discard <一時 folder>
add-library --fingerprint        library の確認に使う道具の hash
  共通: [--project <folder>] [--service <id>] [--manifest <appsscript.json>]`;

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => (entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)]))
    .sort();
}

/** 固定する clasp の版・add-library・雛形から求めた hash (DR-018)。共有 GAS ライブラリの写しは含めない。 */
export function fingerprint(pluginRoot: string = PLUGIN_ROOT): string {
  const hash = createHash("sha256").update(CLASP_VERSION);
  for (const dir of ["src/library", "templates"]) {
    for (const path of filesUnder(join(pluginRoot, dir))) {
      hash.update(relative(pluginRoot, path)).update(readFileSync(path));
    }
  }
  return hash.digest("hex");
}

async function readDocs(location: string): Promise<string> {
  if (!/^https?:/.test(location)) {
    if (!existsSync(location)) throw new LibraryError(`資料が無い: ${location}`);
    return readFileSync(location, "utf8");
  }
  try {
    const response = await fetch(location, { signal: AbortSignal.timeout(20_000) });
    if (response.ok) return await response.text();
  } catch {
    // 接続の失敗は、下の読めない時の文で示す。
  }
  throw new LibraryError(
    `資料を読めない: ${location}。次に: 初期設定の案内を止め、版は GAS の画面で確かめて --version で渡す`,
  );
}

function depsFor(project: LibraryProject | null): LibraryDeps {
  const machine = realDeps();
  // 既存の project では clasp を download して動かすので、doctor で承認されるまで起動しない (NR-002)。
  if (project && !project.workspaceRoot && !readState(machine.home).approvedTools.includes("clasp")) {
    throw new LibraryError("clasp を動かす承認がまだ無い。次に: 先に doctor を打ち、道具の導入の承認を得る");
  }
  return {
    clasp: machine.clasp(project?.workspaceRoot ?? null),
    run: (command, cwd) => runCommand(command, { cwd, timeoutMs: 300_000 }),
    now: machine.now,
    registry: readRegistry(),
    readDocs,
  };
}

export async function librariesCommand(): Promise<number> {
  const all = readRegistry();
  const date = today(new Date());
  const usable = all.filter((library) => isUsable(library, date));
  console.log(JSON.stringify({ usable, expired: all.length - usable.length }, null, 2));
  return 0;
}

function requireScriptId(input: string | undefined): string {
  const scriptId = input === undefined ? null : parseScriptId(input);
  if (!scriptId) {
    throw new LibraryError(
      "scriptId の形が違う。次に: library の GAS の「プロジェクトの設定」の画面で「スクリプト ID」を確かめる",
    );
  }
  return scriptId;
}

export async function addLibraryCommand(argv: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      symbol: { type: "string" },
      version: { type: "string" },
      docs: { type: "string" },
      update: { type: "boolean", default: false },
      inspect: { type: "boolean", default: false },
      sync: { type: "boolean", default: false },
      fingerprint: { type: "boolean", default: false },
      source: { type: "string" },
      "source-dir": { type: "string" },
      check: { type: "string" },
      discard: { type: "string" },
      project: { type: "string" },
      service: { type: "string" },
      manifest: { type: "string" },
    },
  });
  if (values.fingerprint) {
    console.log(JSON.stringify({ fingerprint: fingerprint() }));
    return 0;
  }
  if (values.discard) {
    discardSource(values.discard);
    return 0;
  }
  const project = resolveProject(resolve(values.project ?? "."), values.service ?? null, values.manifest ?? null);
  const deps = depsFor(project);
  if (values.inspect) {
    console.log(JSON.stringify({ ...project, libraries: readLibraries(project.manifestPath) }, null, 2));
    return 0;
  }
  if (values.sync) {
    const result = syncTypes(project, deps.registry);
    for (const note of result.notes) console.log(note);
    if (result.untyped.length > 0) console.log(`型がまだ無い library: ${result.untyped.join(", ")}`);
    return 0;
  }
  if (values.source !== undefined) {
    if (!/^[1-9]\d*$/.test(values.version ?? "")) throw new UsageError("--source には --version <整数> が要る");
    console.log(await fetchSource(deps.clasp, requireScriptId(values.source), values.version ?? ""));
    return 0;
  }
  if (values.check !== undefined) {
    const result = await checkTypes(project, values.check, values["source-dir"] ?? null, deps);
    for (const line of result.lines) console.log(line);
    return result.ok ? 0 : 1;
  }
  const result = await addLibrary(
    project,
    {
      scriptId: requireScriptId(positionals[0]),
      symbol: values.symbol ?? null,
      version: values.version ?? null,
      docs: values.docs ?? null,
      update: values.update,
    },
    deps,
  );
  console.log(JSON.stringify(result, null, 2));
  return 0;
}
