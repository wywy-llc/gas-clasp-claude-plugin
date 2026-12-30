/*
|id|対象|入力・状態|扱い|test|
|-|-|-|-|-|
|P1|bootstrap.sh session-start|印の無い package.json・親の folder の .clasp.json|何も出さない|GAS と関係の無い folder → hook は何も出さない|
|P4|bootstrap.sh session-start|GAS の folder で Bun が無い|exit 0 で案内を 1 件だけ出す|GAS の folder で Bun が無い → 案内を 1 件だけ出す|
|P6|sessionGuide|道具の承認の記録が無い既存の project|clasp を動かさずに案内する|承認の前の既存の project → clasp を動かさずに案内する|
*/
import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { runDoctor } from "../plugins/gas-clasp/src/doctor/doctor.ts";
import { isGasFolder, sessionGuide } from "../plugins/gas-clasp/src/doctor/session-start.ts";
import { PLUGIN_ROOT } from "../plugins/gas-clasp/src/shared/versions.ts";
import { DOCTOR_DEFAULTS, fakeClasp, fakeMachine, NEW_SERVICE, put, putJson, snapshot, tempDir } from "./helpers.ts";

function hook(cwd: string, os = "Darwin") {
  const home = tempDir();
  put(join(home, "bin/uname"), `#!/bin/sh\necho ${os}\n`);
  chmodSync(join(home, "bin/uname"), 0o755);
  // /usr/local/bin/bun がある端末では Bun が見つかるので、Bun が無い場合の test は飛ばす。
  const result = Bun.spawnSync(["/bin/sh", join(PLUGIN_ROOT, "bin", "bootstrap.sh"), "session-start"], {
    cwd,
    env: { HOME: home, PATH: `${home}/bin:/usr/bin:/bin`, GAS_CLASP_BREW_BIN: join(home, "none") },
  });
  return { code: result.exitCode, output: `${result.stdout}${result.stderr}` };
}

test("GAS と関係の無い folder → hook は何も出さない", () => {
  const root = tempDir();
  putJson(join(root, ".clasp.json"), { scriptId: "x" });
  const inner = join(root, "web");
  mkdirSync(inner);
  putJson(join(inner, "package.json"), { name: "web" });
  expect(hook(inner)).toEqual({ code: 0, output: "" });
  expect(hook(tempDir())).toEqual({ code: 0, output: "" });
  expect(hook(root, "Linux")).toEqual({ code: 0, output: "" });
  expect(isGasFolder(inner)).toBe(false);
  expect(isGasFolder(root)).toBe(true);
});

test("GAS の folder で Bun が無い → 案内を 1 件だけ出す", () => {
  const root = tempDir();
  putJson(join(root, "package.json"), { gasClasp: { template: "workspace" } });
  mkdirSync(join(root, "apps/a"), { recursive: true });
  const { code, output } = hook(join(root, "apps/a"));
  expect(code).toBe(0);
  expect(output.trim().split("\n")).toHaveLength(1);
  expect(output).toContain("Bun が無かった");
});

test("全段が揃った作業 folder → 案内を出さず、fail の段がある時だけ 1 件出す", async () => {
  const clasp = fakeClasp();
  const machine = fakeMachine(clasp);
  expect(await runDoctor({ ...DOCTOR_DEFAULTS, approveTools: true, create: NEW_SERVICE }, machine.deps)).toBe(0);
  expect(await sessionGuide(machine.deps)).toBeNull();
  clasp.user = { loggedIn: false };
  const before = snapshot(machine.deps.cwd);
  const guide = await sessionGuide(machine.deps);
  expect(guide).toContain("fail login");
  expect(guide?.match(/gas-clasp の検査で/g)).toHaveLength(1);
  expect(snapshot(machine.deps.cwd)).toEqual(before);
});

test("承認の前の既存の project → clasp を動かさずに案内する", async () => {
  const clasp = fakeClasp();
  const machine = fakeMachine(clasp);
  putJson(join(machine.deps.cwd, ".clasp.json"), { scriptId: "x" });
  expect(await sessionGuide(machine.deps)).toContain("fail ");
  expect(clasp.calls).toEqual([]);
  expect(await sessionGuide({ ...machine.deps, cwd: tempDir() })).toBeNull();
});

test("JavaScript を選ぶ → build の段が skip になり、書いた file がそのまま送られる", async () => {
  const clasp = fakeClasp();
  const machine = fakeMachine(clasp);
  const create = { ...NEW_SERVICE, source: { kind: "new", container: "sheets", language: "js" } } as const;
  expect(await runDoctor({ ...DOCTOR_DEFAULTS, approveTools: true, create }, machine.deps)).toBe(0);
  expect(machine.lines.filter((line) => line.startsWith("skip build"))).toHaveLength(1);
  const dir = join(machine.deps.cwd, "apps", "daily-sales");
  expect(readFileSync(join(dir, "dist/main.js"), "utf8")).toBe(readFileSync(join(dir, "src/main.js"), "utf8"));
  expect(clasp.calls.map((call) => call[0])).toContain("push");
});
