// project の型検査を走らせ、追加の前からある error を除いて数える (FR-047)。
import { existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { CommandResult } from "../../templates/workspace/tools/clasp.ts";
import { writeFileAtomic } from "../../templates/workspace/tools/ledger.ts";
import { sha256 } from "../workspace/claude-md.ts";
import type { LibraryProject } from "./project.ts";

export type RunCommand = (command: readonly string[], cwd: string) => Promise<CommandResult>;
export type TypeCheck =
  | { readonly kind: "checked"; readonly errors: readonly string[] }
  | { readonly kind: "skipped"; readonly reason: string };

function findTsc(from: string): string | null {
  let current = from;
  while (true) {
    const path = join(current, "node_modules", "typescript", "bin", "tsc");
    if (existsSync(path)) return path;
    if (dirname(current) === current) return null;
    current = dirname(current);
  }
}

/** 行番号は追加でずれるので、file・code・文だけを残す。 */
export function normalizeErrors(output: string): string[] {
  return output
    .split("\n")
    .map((line) => line.match(/^(.+?)(?:\(\d+,\d+\)|:\d+:\d+)(?:\s*-|:)\s*(error TS\d+:.*)$/))
    .filter((match) => match !== null)
    .map((match) => `${match[1]}: ${match[2]}`);
}

export async function runTypeCheck(project: LibraryProject, run: RunCommand): Promise<TypeCheck> {
  if (!project.tsconfigPath) return { kind: "skipped", reason: "tsconfig.json の無い JavaScript の project である" };
  const tsc = findTsc(project.root);
  if (!tsc) return { kind: "skipped", reason: "project に TypeScript が入っていない" };
  const command = [process.execPath, "--bun", tsc, "--noEmit", "--pretty", "false", "-p", project.tsconfigPath];
  const result = await run(command, project.root);
  const errors = normalizeErrors(result.stdout);
  if (result.code !== 0 && errors.length === 0) {
    return { kind: "checked", errors: [`tsc: ${(result.stdout + result.stderr).trim().slice(0, 500)}`] };
  }
  return { kind: "checked", errors };
}

/** 追加の前の error の記録。project を汚さないよう、一時 folder に置く。 */
function baselinePath(root: string): string {
  return join(tmpdir(), `gas-clasp-baseline-${sha256(root).slice(0, 16)}.json`);
}

export function saveBaseline(root: string, check: TypeCheck): void {
  writeFileAtomic(baselinePath(root), JSON.stringify(check.kind === "checked" ? check.errors : []));
}

export function readBaseline(root: string): string[] {
  const path = baselinePath(root);
  if (!existsSync(path)) return [];
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}

export function clearBaseline(root: string): void {
  rmSync(baselinePath(root), { force: true });
}

/** 前からある件数を超えた error だけを返す。 */
export function newErrors(before: readonly string[], after: readonly string[]): string[] {
  const rest = [...before];
  return after.filter((error) => {
    const index = rest.indexOf(error);
    if (index < 0) return true;
    rest.splice(index, 1);
    return false;
  });
}
