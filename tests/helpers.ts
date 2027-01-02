import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import type { DoctorDeps, DoctorOptions } from "../plugins/gas-clasp/src/doctor/doctor.ts";
import { PLUGIN_ROOT } from "../plugins/gas-clasp/src/shared/versions.ts";
import type { ClaspRunner, CommandResult } from "../plugins/gas-clasp/templates/workspace/tools/clasp.ts";
import { isRecord } from "../plugins/gas-clasp/templates/workspace/tools/ledger.ts";

export const NOW = new Date("2027-01-15T03:00:00Z");
export const SCRIPT_A = `1${"A".repeat(56)}`;
export const SCRIPT_B = `1${"B".repeat(56)}`;

export function tempDir(): string {
  return mkdtempSync(join(realpathSync(tmpdir()), "gas-clasp-test-"));
}

export function put(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

export function putJson(path: string, value: unknown): void {
  put(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function readJson(path: string): Record<string, unknown> {
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isRecord(value)) throw new Error(`object でない: ${path}`);
  return value;
}

/** folder の全 file の path と中身。前後の比較に使う。 */
export function snapshot(root: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else files[relative(root, path)] = readFileSync(path, "utf8");
    }
  };
  walk(root);
  return files;
}

const ok = (stdout: string): CommandResult => ({ code: 0, stdout, stderr: "" });
export const failed = (stderr: string): CommandResult => ({ code: 1, stdout: "", stderr });

export interface FakeClasp {
  readonly run: ClaspRunner;
  readonly calls: string[][];
  user: Record<string, unknown>;
  scriptIds: string[];
  /** 名指した command の結果を差し替える。 */
  override: Record<string, CommandResult>;
}

/** clasp の代わりに、呼ばれた引数を記録し、file を作る。 */
export function fakeClasp(): FakeClasp {
  const fake: FakeClasp = {
    calls: [],
    user: { loggedIn: true, email: "user@example.com", clientType: "user-provided" },
    scriptIds: [SCRIPT_A, SCRIPT_B],
    override: {},
    run: async (args, options) => {
      fake.calls.push([...args]);
      const command = args[0] ?? "";
      const replaced = fake.override[command];
      if (replaced) return replaced;
      switch (command) {
        case "show-authorized-user":
          return ok(JSON.stringify(fake.user));
        case "login":
          options.onLine?.("Authorize clasp by visiting this url: https://accounts.google.com/o/oauth2/v2/auth?x=1");
          fake.user = { loggedIn: true, email: "user@example.com", clientType: "user-provided" };
          return ok("");
        case "create-script": {
          const scriptId = fake.scriptIds.shift();
          putJson(join(options.cwd, ".clasp.json"), { scriptId, rootDir: "", parentId: "sheet-id" });
          putJson(join(options.cwd, "appsscript.json"), { timeZone: "America/New_York", dependencies: {} });
          return ok("{}");
        }
        case "clone-script":
          putJson(join(options.cwd, ".clasp.json"), { scriptId: args[1], rootDir: "" });
          putJson(join(options.cwd, "appsscript.json"), { timeZone: "Asia/Tokyo", oauthScopes: ["x"] });
          put(join(options.cwd, "Code.js"), "function original() { return 1; }\n");
          put(join(options.cwd, "ui", "page.html"), "<p>original</p>\n");
          return ok("{}");
        case "push":
          return ok(JSON.stringify(["dist/main.js"]));
        default:
          return ok("[]");
      }
    },
  };
  return fake;
}

export interface FakeMachine {
  readonly deps: DoctorDeps;
  readonly lines: string[];
  readonly commands: string[][];
  readonly opened: string[];
}

/** 道具の導入を、node_modules の package.json を置くことで真似る。 */
export function fakeMachine(clasp: FakeClasp, change: Partial<DoctorDeps> = {}): FakeMachine {
  const lines: string[] = [];
  const commands: string[][] = [];
  const opened: string[] = [];
  const deps: DoctorDeps = {
    platform: "darwin",
    home: tempDir(),
    cwd: tempDir(),
    bunVersion: "1.5.0",
    bunPath: "/fake/bun",
    bunInstalled: false,
    timeZone: "Asia/Tokyo",
    clasp: () => clasp.run,
    run: async (command, cwd) => {
      commands.push([...command]);
      if (command[1] === "install") installFakePackages(cwd);
      return ok(command[1] === "--version" ? "1.5.0" : "");
    },
    openUrl: async (url) => {
      opened.push(url);
    },
    now: () => NOW,
    log: (line) => {
      lines.push(line);
    },
    ...change,
  };
  return { deps, lines, commands, opened };
}

export function installFakePackages(root: string): void {
  const template = readJson(join(PLUGIN_ROOT, "templates", "workspace", "package.json"));
  if (!isRecord(template.devDependencies)) throw new Error("雛形に devDependencies が無い");
  for (const [name, version] of Object.entries(template.devDependencies)) {
    putJson(join(root, "node_modules", name, "package.json"), { name, version });
  }
}

export const DOCTOR_DEFAULTS: DoctorOptions = {
  checkOnly: false,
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

export const NEW_SERVICE = {
  id: "daily-sales",
  name: "売上の集計メール",
  purpose: "売上の表を毎朝集計し、担当者にメールで送る",
  source: { kind: "new", container: "sheets" },
} as const;
