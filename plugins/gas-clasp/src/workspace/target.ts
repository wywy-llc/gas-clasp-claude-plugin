// 依頼された作業 folder とサービスを決める (FR-093・FR-094)。
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  findLedgerProblems,
  findWorkspaceRoot,
  isRecord,
  listServiceDirs,
  serviceIdOf,
} from "../../templates/workspace/tools/ledger.ts";
import { ServiceError } from "./service.ts";
import { installedVersion } from "./workspace.ts";

export function requireWorkspace(from: string): string {
  const root = findWorkspaceRoot(resolve(from));
  if (!root) {
    throw new ServiceError(
      "ここは gas-clasp の作業 folder でない。次に: 作業 folder を開いて頼むか、--workspace <path> を付ける",
    );
  }
  return root;
}

/** 名指されたサービスか、今の folder のサービス。どちらも無ければ、推測せずに止まる。 */
export function requireService(root: string, id: string | undefined, cwd: string): string {
  const target = id ?? serviceIdOf(root, cwd);
  if (!target) throw new ServiceError("どのサービスかが決まらない。次に: --service <id> を付ける");
  if (!listServiceDirs(root).includes(target)) throw new ServiceError(`「${target}」というサービスは無い`);
  return target;
}

export function requireMatched(root: string, id: string): void {
  const problems = findLedgerProblems(root, id);
  if (problems.length > 0) throw new ServiceError(problems.join("。"));
}

export function requireClasp(root: string): void {
  if (installedVersion(root, "@google/clasp") === null) {
    throw new ServiceError("作業 folder に道具が入っていない。次に: doctor を打つ");
  }
}

export function serviceDir(root: string, id: string): string {
  return join(root, "apps", id);
}

export function readJsonObject(path: string): Record<string, unknown> {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new ServiceError(`JSON として読めない: ${path}`);
  }
  if (!isRecord(value)) throw new ServiceError(`JSON の形が違う: ${path}`);
  return value;
}
