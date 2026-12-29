// 端末ごとの記録。承認された道具の名前と、OAuth client の JSON の path だけを持つ。
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord, writeFileAtomic } from "../../templates/workspace/tools/ledger.ts";

export interface MachineState {
  readonly approvedTools: readonly string[];
  readonly credsPath: string | null;
}

const EMPTY: MachineState = { approvedTools: [], credsPath: null };

export function readState(home: string): MachineState {
  const path = join(home, ".gas-clasp", "state.json");
  if (!existsSync(path)) return EMPTY;
  try {
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!isRecord(value)) return EMPTY;
    const tools = Array.isArray(value.approvedTools) ? value.approvedTools : [];
    return {
      approvedTools: tools.filter((tool): tool is string => typeof tool === "string"),
      credsPath: typeof value.credsPath === "string" ? value.credsPath : null,
    };
  } catch {
    // 壊れた記録は未承認として扱い、承認を求め直す。
    return EMPTY;
  }
}

export function updateState(home: string, change: Partial<MachineState>): void {
  const before = readState(home);
  const after = { ...before, ...change };
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  mkdirSync(join(home, ".gas-clasp"), { recursive: true });
  writeFileAtomic(join(home, ".gas-clasp", "state.json"), `${JSON.stringify(after, null, 2)}\n`);
}
