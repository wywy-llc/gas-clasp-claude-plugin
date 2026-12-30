// Claude が .ts か .js を変えた後に、その file のサービスの検査を走らせる。落ちた時だけ出力を Claude に返す。
import { join, relative, resolve, sep } from "node:path";
import { runCommand } from "./clasp.ts";
import { findWorkspaceRoot, isRecord, serviceIdOf } from "./ledger.ts";

/** 検査を打つ folder。shared/ の file なら作業 folder の直下、対象外なら null。 */
export function checkDirFor(root: string, path: string): string | null {
  if (!/\.(ts|js)$/.test(path)) return null;
  const id = serviceIdOf(root, path);
  if (id) return join(root, "apps", id);
  return relative(resolve(root), resolve(path)).split(sep)[0] === "shared" ? root : null;
}

async function main(): Promise<number> {
  let input: unknown;
  try {
    input = JSON.parse(await Bun.stdin.text());
  } catch {
    return 0;
  }
  const tool = isRecord(input) && isRecord(input.tool_input) ? input.tool_input : null;
  const path = tool?.file_path;
  const root = findWorkspaceRoot(import.meta.dir);
  if (typeof path !== "string" || !root) return 0;
  const cwd = checkDirFor(root, path);
  if (!cwd) return 0;
  const result = await runCommand([process.execPath, "run", "check"], { cwd });
  if (result.code === 0) return 0;
  console.error(
    `bun run check が落ちた (${relative(root, cwd) || "作業 folder の直下"}):\n${result.stdout}${result.stderr}`,
  );
  return 2;
}

if (import.meta.main) process.exitCode = await main();
