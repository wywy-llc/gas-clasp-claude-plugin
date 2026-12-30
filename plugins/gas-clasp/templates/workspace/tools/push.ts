// サービス 1 つを、台帳と照合してから build し、GAS に push する。使い方: サービスの folder で bun run push
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { BuildError, buildService } from "./build.ts";
import { type ClaspRunner, explainClaspError, workspaceClasp } from "./clasp.ts";
import { findLedgerProblems, findWorkspaceRoot, readClaspConfig, serviceIdOf, writeFileAtomic } from "./ledger.ts";

export const BUILD_DIR = "dist";

export interface PushDeps {
  readonly clasp: ClaspRunner;
  readonly now: () => Date;
  readonly log: (line: string) => void;
}

export function pushRecordPath(serviceDir: string): string {
  return join(serviceDir, ".gas-clasp", "push.json");
}

/** 成功すれば 0、照合・build・push のどれかが落ちれば 1 を返す。 */
export async function pushService(root: string, id: string, deps: PushDeps): Promise<number> {
  const serviceDir = join(root, "apps", id);
  const problems = findLedgerProblems(root, id);
  if (problems.length === 0 && readClaspConfig(serviceDir)?.rootDir !== BUILD_DIR) {
    problems.push(`.clasp.json の rootDir が ${BUILD_DIR} でない`);
  }
  if (problems.length > 0) {
    deps.log(`push を止めた: ${problems.join("。")}`);
    return 1;
  }
  let files: string[];
  try {
    files = await buildService(serviceDir, join(serviceDir, BUILD_DIR));
  } catch (error) {
    if (!(error instanceof BuildError)) throw error;
    deps.log(`build に失敗したので push しなかった: ${error.message}`);
    return 1;
  }
  // --force を付けないと、manifest が変わった時に clasp が確認を求め、非対話では何も push せずに exit 0 で終わる。
  const result = await deps.clasp(["push", "--force", "--json"], { cwd: serviceDir });
  if (result.code !== 0) {
    deps.log(`push に失敗した: ${explainClaspError(`${result.stdout}\n${result.stderr}`).message}`);
    return 1;
  }
  let pushed: unknown;
  try {
    pushed = JSON.parse(result.stdout);
  } catch {
    pushed = null;
  }
  if (!Array.isArray(pushed)) {
    deps.log("push に失敗した: clasp が push した file を返さなかった。次に: もう一度 push する");
    return 1;
  }
  mkdirSync(join(serviceDir, ".gas-clasp"), { recursive: true });
  writeFileAtomic(
    pushRecordPath(serviceDir),
    `${JSON.stringify({ pushedAt: deps.now().toISOString(), files }, null, 2)}\n`,
  );
  deps.log(pushed.length === 0 ? "GAS の code は最新なので、変えなかった" : `push した: ${files.join(", ")}`);
  return 0;
}

if (import.meta.main) {
  const root = findWorkspaceRoot(process.cwd());
  const id = root ? serviceIdOf(root, process.cwd()) : null;
  if (!root || !id) {
    console.error("サービスの folder (apps/<id>) で打つ。作業 folder の直下からまとめて push することはできない");
    process.exitCode = 1;
  } else {
    process.exitCode = await pushService(root, id, {
      clasp: workspaceClasp(root),
      now: () => new Date(),
      log: (line) => console.log(line),
    });
  }
}
