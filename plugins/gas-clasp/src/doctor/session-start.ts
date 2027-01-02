// session の開始時に doctor を検査だけで動かし、足りない段がある時だけ案内を出す (FR-002)。
import { existsSync } from "node:fs";
import { join } from "node:path";
import { findWorkspaceRoot } from "../../templates/workspace/tools/ledger.ts";
import { realDeps } from "./command.ts";
import { type DoctorDeps, type DoctorOptions, runDoctor } from "./doctor.ts";

const CHECK_ONLY: DoctorOptions = {
  checkOnly: true,
  workspace: null,
  service: null,
  approveTools: false,
  creds: null,
  create: null,
  approveRootDir: false,
  claudeMd: "none",
  approvePush: false,
  forPage: false,
};

/** GAS の folder か。親に置かれた .clasp.json では、関係の無い作業に案内を出さない (NR-004)。 */
export function isGasFolder(dir: string): boolean {
  if (existsSync(join(dir, ".clasp.json")) || existsSync(join(dir, "appsscript.json"))) return true;
  return findWorkspaceRoot(dir) !== null;
}

/** 案内の文。出す必要が無ければ null。 */
export async function sessionGuide(deps: DoctorDeps): Promise<string | null> {
  if (!isGasFolder(deps.cwd)) return null;
  const lines: string[] = [];
  const code = await runDoctor(CHECK_ONLY, { ...deps, log: (line) => lines.push(line) });
  if (code === 0) return null;
  const failed = lines.filter((line) => line.startsWith("fail "));
  return [
    "gas-clasp の検査で、この folder に足りない段があった。本人が GAS の作業を頼んだ時に、skill gas-clasp:setting-up-gas で直す。頼まれるまでは、直し始めない。",
    ...failed,
  ].join("\n");
}

export async function sessionStartCommand(): Promise<number> {
  const guide = await sessionGuide(realDeps());
  if (guide) console.log(guide);
  return 0;
}
