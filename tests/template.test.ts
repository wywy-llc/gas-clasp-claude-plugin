/*
|id|対象|入力・状態|扱い|test|
|-|-|-|-|-|
|P4|bootstrap.sh|Bun が無い端末で承認の引数が無い|何も入れずに承認の文を出す|Bun が無い → 6 段の行と承認の文を出し、何も入れない|
|P4|bootstrap.sh|macOS でない端末|何も変えずに止まる|macOS でない → login の移行の URL を示して止まる|
|P1|findVersionProblems|clasp の版だけが変わった|問題として返す|clasp の版だけを変える → plugin の版を上げるよう示す|
|P5|bootstrap.sh|承認を受けて Bun を入れた|入れたことを script に渡す|Bun を入れた → 入れたことを doctor に渡す|
|P1|buildService|??=・数字の区切り・private field・static block (ES2021 以降)|ES2020 の構文に変えて出力する|新しい構文で書いた code → GAS が読める構文になり、動作は変わらない|
|P7|buildService|宣言の無い代入を含む CommonJS の依存|変換の前と同じく strict にしない|古い書き方の依存を使う code → 変換の後も読み込める|
*/
import { expect, test } from "bun:test";
import { chmodSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { PLUGIN_ROOT } from "../plugins/gas-clasp/src/shared/versions.ts";
import { createService } from "../plugins/gas-clasp/src/workspace/service.ts";
import { shareCode } from "../plugins/gas-clasp/src/workspace/shared.ts";
import { addWeb } from "../plugins/gas-clasp/src/workspace/web.ts";
import { createWorkspace } from "../plugins/gas-clasp/src/workspace/workspace.ts";
import { buildService } from "../plugins/gas-clasp/templates/workspace/tools/build.ts";
import { runCommand } from "../plugins/gas-clasp/templates/workspace/tools/clasp.ts";
import { findVersionProblems, type VersionFacts } from "../scripts/check-versions.ts";
import { fakeClasp, NEW_SERVICE, NOW, put, snapshot, tempDir } from "./helpers.ts";

const BOOTSTRAP = join(PLUGIN_ROOT, "bin", "bootstrap.sh");

function bootstrap(os: string, args: readonly string[], commands: Readonly<Record<string, string>> = {}) {
  const home = tempDir();
  const bin = join(home, "bin");
  put(join(bin, "uname"), `#!/bin/sh\necho ${os}\n`);
  chmodSync(join(bin, "uname"), 0o755);
  for (const [name, body] of Object.entries(commands)) {
    put(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  }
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
  const clasp = fakeClasp();
  clasp.scriptIds.push(`1${"C".repeat(56)}`, `1${"D".repeat(56)}`);
  const deps = { clasp: clasp.run, now: () => NOW, timeZone: "Asia/Tokyo" };
  await createService(root, NEW_SERVICE, deps);
  await createService(root, { ...NEW_SERVICE, id: "stock", name: "在庫" }, deps);
  addWeb(root, "daily-sales");
  const js = { kind: "new", container: "sheets", language: "js" } as const;
  await createService(root, { ...NEW_SERVICE, id: "memo", name: "覚え書き", source: js }, deps);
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

  // 共通の処理の引数を変えると、使っているサービスの検査だけが落ちる (FR-097)。
  put(join(root, "apps/stock/src/setup.ts"), "export const setupMessage = (now: Date): string => now.toISOString();\n");
  put(join(root, "apps/stock/src/setup.test.ts"), "export {};\n");
  await createService(root, { ...NEW_SERVICE, id: "orders", name: "発注" }, deps);
  shareCode(root, "mail", ["stock", "orders"]);
  put(join(root, "shared/mail/index.ts"), "export const subject = (name: string): string => name;\n");
  for (const id of ["stock", "orders"]) {
    put(
      join(root, `apps/${id}/src/main.ts`),
      'import { subject } from "@shared/mail";\n\nexport function send(): void {\n  console.log(subject("在庫"));\n}\n',
    );
  }
  expect((await run(["install"], root)).code).toBe(0);
  const shared = await run(["run", "check"], root);
  expect({ code: shared.code, output: shared.code === 0 ? "" : shared.stdout }).toEqual({ code: 0, output: "" });
  put(join(root, "shared/mail/index.ts"), "export const subject = (name: number): string => String(name);\n");
  const changed = await run(["run", "check"], root);
  expect(changed.code).not.toBe(0);
  expect(changed.stdout).toMatch(/stock check: .*error/);
  expect(changed.stdout).toMatch(/orders check: .*error/);
  expect(changed.stdout).not.toMatch(/daily-sales check: .*error/);
  rmSync(root, { recursive: true, force: true });
}, 180_000);

test("Bun を入れた → 入れたことを doctor に渡す", () => {
  const { output } = bootstrap("Darwin", ["doctor", "--approve-tools"], {
    // brew の代わりに、環境変数を書き出すだけの bun を置く。
    brew: 'mkdir -p "$HOME/none" && printf "#!/bin/sh\\necho installed=\\$GAS_CLASP_BUN_INSTALLED\\n" > "$HOME/none/bun" && chmod +x "$HOME/none/bun"',
  });
  expect(output).toContain("installed=1");
});

test("検査だけの mode で Bun が無い → 承認の引数があっても入れない", () => {
  const { code, output } = bootstrap("Darwin", ["doctor", "--check", "--approve-tools"], {
    brew: 'touch "$HOME/called"',
  });
  expect(code).toBe(1);
  expect(output).toContain("fail Bun: 入っていない");
});

test("新しい構文で書いた code → GAS が読める構文になり、動作は変わらない", async () => {
  const dir = tempDir();
  put(join(dir, "appsscript.json"), "{}");
  put(
    join(dir, "src/main.ts"),
    `class Counter {
  static start = 0;
  static {
    Counter.start = 1_000;
  }
  #count = Counter.start;
  next(): number {
    return ++this.#count;
  }
}
export function run(): string {
  let name: string | null = null;
  name ??= "名寄せ";
  let empty = "";
  empty ||= "?.??=";
  return name + new Counter().next() + empty;
}
`,
  );
  await buildService(dir, join(dir, "dist"));
  const code = readFileSync(join(dir, "dist/main.js"), "utf8");
  expect(code).not.toMatch(/name \?\?=|\|\|=|1_000|#count|static \{/);
  expect(code).toContain("function run()");
  expect(vm.runInNewContext(`${code}\nrun()`)).toBe("名寄せ1001?.??=");
});

test("古い書き方の依存を使う code → 変換の後も読み込める", async () => {
  const dir = tempDir();
  put(join(dir, "appsscript.json"), "{}");
  put(join(dir, "src/old.cjs"), "legacy = 1;\nmodule.exports = { value: legacy };\n");
  put(
    join(dir, "src/main.ts"),
    'import old from "./old.cjs";\nexport function run(): number {\n  return old.value;\n}\n',
  );
  await buildService(dir, join(dir, "dist"));
  expect(vm.runInNewContext(`${readFileSync(join(dir, "dist/main.js"), "utf8")}\nrun()`)).toBe(1);
});
