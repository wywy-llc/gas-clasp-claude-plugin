// doctor の引数を読む。
import { homedir } from "node:os";
import { parseArgs } from "node:util";
import { runCommand, workspaceClasp } from "../../templates/workspace/tools/clasp.ts";
import { CLASP_VERSION } from "../shared/versions.ts";
import type { ServiceRequest } from "../workspace/service.ts";
import { type DoctorDeps, type DoctorOptions, runDoctor } from "./doctor.ts";

export const DOCTOR_HELP = `doctor [--check] [--workspace <path>] [--service <id>]
  検査と修正: --approve-tools --creds <JSON の path> --approve-root-dir --approve-push
  CLAUDE.md : --approve-claude-md | --append-claude-md
  サービス  : (--new [--type sheets|standalone] [--js] | --clone <scriptId か URL>) --id <id> --name <名前> --purpose <目的>
  登録した page から作る前: --for-page (サービスが無くても fail にせず、作らない)`;

export class UsageError extends Error {
  override readonly name = "UsageError";
}

export function parseDoctorOptions(argv: readonly string[]): DoctorOptions {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      check: { type: "boolean", default: false },
      workspace: { type: "string" },
      service: { type: "string" },
      "approve-tools": { type: "boolean", default: false },
      creds: { type: "string" },
      new: { type: "boolean", default: false },
      type: { type: "string", default: "sheets" },
      js: { type: "boolean", default: false },
      clone: { type: "string" },
      id: { type: "string" },
      name: { type: "string" },
      purpose: { type: "string" },
      "approve-root-dir": { type: "boolean", default: false },
      "approve-claude-md": { type: "boolean", default: false },
      "append-claude-md": { type: "boolean", default: false },
      "approve-push": { type: "boolean", default: false },
      "for-page": { type: "boolean", default: false },
    },
  });
  let create: ServiceRequest | null = null;
  if (values.new && values.clone !== undefined) throw new UsageError("--new と --clone は同時に使えない");
  if (values["for-page"] && (values.new || values.clone !== undefined)) {
    throw new UsageError("--for-page の時は --new と --clone を付けない。表と GAS は build-page が作る");
  }
  if (values.new || values.clone !== undefined) {
    if (!values.id || !values.name || !values.purpose) throw new UsageError("--id・--name・--purpose が要る");
    if (values.type !== "sheets" && values.type !== "standalone") {
      throw new UsageError("--type は sheets か standalone にする");
    }
    create = {
      id: values.id,
      name: values.name,
      purpose: values.purpose,
      source:
        values.clone !== undefined
          ? { kind: "clone", scriptId: values.clone }
          : { kind: "new", container: values.type, language: values.js ? "js" : "ts" },
    };
  }
  return {
    checkOnly: values.check,
    workspace: values.workspace ?? null,
    service: values.service ?? null,
    approveTools: values["approve-tools"],
    creds: values.creds ?? null,
    create,
    approveRootDir: values["approve-root-dir"],
    claudeMd: values["approve-claude-md"] ? "replace" : values["append-claude-md"] ? "append" : "none",
    approvePush: values["approve-push"],
    forPage: values["for-page"],
  };
}

export function realDeps(): DoctorDeps {
  return {
    platform: process.platform,
    home: homedir(),
    cwd: process.cwd(),
    bunVersion: Bun.version,
    bunPath: process.execPath,
    bunInstalled: process.env.GAS_CLASP_BUN_INSTALLED === "1",
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    clasp: (root) =>
      root
        ? workspaceClasp(root)
        : (args, options) =>
            runCommand([process.execPath, "x", "--bun", `@google/clasp@${CLASP_VERSION}`, ...args], options),
    run: (command, cwd) => runCommand(command, { cwd, timeoutMs: 540_000 }),
    openUrl: async (url) => {
      await runCommand(["open", url], { cwd: homedir() });
    },
    now: () => new Date(),
    log: (line) => console.log(line),
  };
}

export async function doctorCommand(argv: readonly string[]): Promise<number> {
  return runDoctor(parseDoctorOptions(argv), realDeps());
}
