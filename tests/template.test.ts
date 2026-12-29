/*
|id|対象|入力・状態|扱い|test|
|-|-|-|-|-|
|P4|bootstrap.sh|Bun が無い端末で承認の引数が無い|何も入れずに承認の文を出す|Bun が無い → 6 段の行と承認の文を出し、何も入れない|
|P4|bootstrap.sh|macOS でない端末|何も変えずに止まる|macOS でない → login の移行の URL を示して止まる|
|P1|findVersionProblems|clasp の版だけが変わった|問題として返す|clasp の版だけを変える → plugin の版を上げるよう示す|
*/
import { expect, test } from "bun:test";
import { chmodSync, rmSync } from "node:fs";
import { join } from "node:path";
import { PLUGIN_ROOT } from "../plugins/gas-clasp/src/shared/versions.ts";
import { createService } from "../plugins/gas-clasp/src/workspace/service.ts";
import { createWorkspace } from "../plugins/gas-clasp/src/workspace/workspace.ts";
import { runCommand } from "../plugins/gas-clasp/templates/workspace/tools/clasp.ts";
import { findVersionProblems, type VersionFacts } from "../scripts/check-versions.ts";
import { fakeClasp, NEW_SERVICE, NOW, put, snapshot, tempDir } from "./helpers.ts";

const BOOTSTRAP = join(PLUGIN_ROOT, "bin", "bootstrap.sh");

function bootstrap(os: string, args: readonly string[]) {
  const home = tempDir();
  const bin = join(home, "bin");
  put(join(bin, "uname"), `#!/bin/sh\necho ${os}\n`);
  chmodSync(join(bin, "uname"), 0o755);
  // /usr/local/bin/bun がある端末では Bun が見つかるので、Bun が無い場合の test は飛ばす。
  const result = Bun.spawnSync(["/bin/sh", BOOTSTRAP, ...args], {
    env: { HOME: home, PATH: `${bin}:/usr/bin:/bin`, GAS_CLASP_BREW_BIN: join(home, "none") },
  });
  return { home, code: result.exitCode, output: result.stdout.toString() };
}

test("Bun が無い → 6 段の行と承認の文を出し、何も入れない", () => {
  const { home, code, output } = bootstrap("Darwin", ["doctor"]);
  expect(code).toBe(1);
  expect(output.match(/^(pass|fail|skip) /gm)).toHaveLength(6);
  expect(output).toContain("- Bun (1.5.0 以上)");
  expect(Object.keys(snapshot(home))).toEqual(["bin/uname"]);
});

test("macOS でない → login の移行の URL を示して止まる", () => {
  const { code, output } = bootstrap("MINGW64_NT-10.0", ["doctor", "--approve-tools"]);
  expect(code).toBe(1);
  expect(output).toContain("#login-の移行");
});

const facts: VersionFacts = {
  pluginVersion: "0.1.0",
  pinnedClasp: "3.4.1",
  pinnedBun: "1.5.0",
  templateClasp: "3.4.1",
  consent: "Bun (1.5.0 以上) clasp (3.4.1)",
  base: null,
};

test("clasp の版だけを変える → plugin の版を上げるよう示す", () => {
  const base = { pluginVersion: "0.1.0", pinnedClasp: "3.3.0" };
  expect(findVersionProblems({ ...facts, base })).toHaveLength(1);
  expect(findVersionProblems({ ...facts, base, pluginVersion: "0.1.1" })).toEqual([]);
  expect(findVersionProblems(facts)).toEqual([]);
});

test("雛形から作った作業 folder → Node の無い環境で bun run check が通り、誤りがあるサービスの名前が出る", async () => {
  const root = tempDir();
  createWorkspace(root);
  const deps = { clasp: fakeClasp().run, now: () => NOW, timeZone: "Asia/Tokyo" };
  await createService(root, NEW_SERVICE, deps);
  await createService(root, { ...NEW_SERVICE, id: "stock", name: "在庫" }, deps);
  const run = (args: readonly string[], cwd: string) =>
    runCommand([process.execPath, ...args], { cwd, timeoutMs: 170_000 });
  expect((await run(["install"], root)).code).toBe(0);
  const result = Bun.spawnSync([process.execPath, "run", "check"], {
    cwd: root,
    env: { HOME: root, PATH: "/usr/bin:/bin", NO_COLOR: "1" },
  });
  expect(result.exitCode).toBe(0);
  put(join(root, "apps/stock/src/setup.ts"), "export function setupMessage(now: string): string {\n  return now;\n}\n");
  const broken = await run(["run", "check"], root);
  expect(broken.code).not.toBe(0);
  expect(broken.stdout).toMatch(/stock check: .*error/);
  expect(broken.stdout).not.toMatch(/daily-sales check: .*error/);
  rmSync(root, { recursive: true, force: true });
}, 180_000);
