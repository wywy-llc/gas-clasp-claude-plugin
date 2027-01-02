/*
|id|対象|入力・状態|扱い|test|
|-|-|-|-|-|
|P3|login の段の判定|clientType が google-provided|fail にして失効の日を示す|既定の OAuth client で login 済み → login の段が fail になり失効の日を示す|
|P3|login の段の判定|loggedIn は true で email が無い|fail にする|email が無い login → fail になる|
|P4|clasp login|JSON の形の error で終わる|中身を出さずに作り直しを示す|JSON の形が違う → 中身を出さずに client の作り直しを示す|
|P4|clasp create-script|Apps Script API が無効の error|設定の URL を示し、file を作らない|API が無効で GAS を作れない → 設定の URL を示しサービスを作らない|
|P6|道具の承認の記録|state.json が壊れている|未承認として扱う|承認の記録が壊れている → 承認を求め直す|
|P2|Bun の版|固定した版の 1 つ下|承認を求める|Bun が 1 つ古い → 承認の文に Bun の行が出る|
|P3|checkApi|既存の project の list-versions が API 無効の error を返す|設定の URL を示す|既存の project で API が無効 → API の段が fail になり設定の URL を示す|
|P2|checkProject|ある id に違う名前の物を --new で頼む|作らずに別の id を求める|同じ id で違う物を頼む → 作らずに別の id を求める|
|P2|checkProject|登録した page から作る前で、サービスが 0 件|サービスを作らず、fail にもしない|登録した page から作る前の空の作業 folder → GAS を作らずに 0 で終わる|
|P6|承認の記録|bootstrap.sh がこの実行で Bun を入れた|Bun も承認済みとして残す|この実行で Bun を入れた → 次に版が上がっても承認を求めない|
|P6|作業 folder の版の記録|記録が今の plugin より新しく、道具の版が違う|道具を入れず、plugin の更新を示す|今より新しい plugin で作った folder → 道具を変えずに plugin の更新を示す|
*/
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type DoctorOptions, PERSONAL_CLIENT_URL, runDoctor } from "../plugins/gas-clasp/src/doctor/doctor.ts";
import { API_SETTINGS_URL } from "../plugins/gas-clasp/templates/workspace/tools/clasp.ts";
import {
  DOCTOR_DEFAULTS,
  failed,
  fakeClasp,
  fakeMachine,
  NEW_SERVICE,
  put,
  putJson,
  readJson,
  SCRIPT_A,
  snapshot,
  tempDir,
} from "./helpers.ts";

const options = (change: Partial<DoctorOptions> = {}): DoctorOptions => ({ ...DOCTOR_DEFAULTS, ...change });
const stageLines = (lines: readonly string[]) => lines.filter((line) => /^(pass|fail|skip) /.test(line));

async function readyMachine() {
  const clasp = fakeClasp();
  const machine = fakeMachine(clasp);
  const code = await runDoctor(options({ approveTools: true, create: NEW_SERVICE }), machine.deps);
  expect(code).toBe(0);
  machine.lines.length = 0;
  clasp.calls.length = 0;
  machine.commands.length = 0;
  return { clasp, machine, root: machine.deps.cwd };
}

test("道具が無い端末 → 6 段の行が出て非 0 になり、承認の文が 1 回だけ出る", async () => {
  const machine = fakeMachine(fakeClasp());
  expect(await runDoctor(options(), machine.deps)).toBe(1);
  expect(stageLines(machine.lines).map((line) => line.split(":")[0])).toEqual([
    "pass Bun",
    "fail clasp",
    "skip login",
    "skip Apps Script API",
    "skip project",
    "skip build",
  ]);
  const consent = machine.lines.filter((line) => line.includes("次の道具をこの Mac に入れる"));
  expect(consent).toHaveLength(1);
  expect(consent[0]).toContain("- clasp (3.4.1)");
  expect(consent[0]).not.toContain("- Bun (");
});

test("承認しない → 端末にも folder にも何も入らない", async () => {
  const machine = fakeMachine(fakeClasp());
  await runDoctor(options(), machine.deps);
  expect(machine.commands).toEqual([]);
  expect(snapshot(machine.deps.cwd)).toEqual({});
  expect(snapshot(machine.deps.home)).toEqual({});
});

test("検査だけの mode → 承認の引数があっても何も入れない", async () => {
  const machine = fakeMachine(fakeClasp());
  expect(await runDoctor(options({ checkOnly: true, approveTools: true }), machine.deps)).toBe(1);
  expect(machine.commands).toEqual([]);
  expect(snapshot(machine.deps.cwd)).toEqual({});
});

test("Bun が 1 つ古い → 承認の文に Bun の行が出る", async () => {
  const machine = fakeMachine(fakeClasp(), { bunVersion: "1.4.9" });
  expect(await runDoctor(options(), machine.deps)).toBe(1);
  expect(machine.lines.join("\n")).toContain("- Bun (1.5.0 以上)");
  expect(machine.commands).toEqual([]);
});

test("古い Bun を承認した → bun upgrade を打つ", async () => {
  const machine = fakeMachine(fakeClasp(), { bunVersion: "1.4.9" });
  await runDoctor(options({ approveTools: true }), machine.deps);
  expect(machine.commands[0]).toEqual(["/fake/bun", "upgrade"]);
});

test("Homebrew の Bun が古い → brew upgrade を打つ", async () => {
  const machine = fakeMachine(fakeClasp(), { bunVersion: "1.4.9", bunPath: "/opt/homebrew/Cellar/bun/1.4.9/bin/bun" });
  await runDoctor(options({ approveTools: true }), machine.deps);
  expect(machine.commands[0]).toEqual(["brew", "upgrade", "bun"]);
});

test("承認の記録が壊れている → 承認を求め直す", async () => {
  const machine = fakeMachine(fakeClasp());
  put(join(machine.deps.home, ".gas-clasp", "state.json"), "{ 壊れた");
  expect(await runDoctor(options(), machine.deps)).toBe(1);
  expect(machine.lines.join("\n")).toContain("次の道具をこの Mac に入れる");
});

test("新しいサービスを作る → 全段が pass し、push が成功して 0 で終わる", async () => {
  const clasp = fakeClasp();
  const machine = fakeMachine(clasp);
  expect(await runDoctor(options({ approveTools: true, create: NEW_SERVICE }), machine.deps)).toBe(0);
  const root = machine.deps.cwd;
  expect(stageLines(machine.lines).map((line) => line.split(":")[0])).toEqual([
    "pass Bun",
    "pass clasp",
    "pass login",
    "pass Apps Script API",
    "pass project",
    "pass build",
    "pass push",
  ]);
  expect(clasp.calls.at(-1)).toEqual(["push", "--force", "--json"]);
  expect(existsSync(join(root, ".clasp.json"))).toBe(false);
  expect(readJson(join(root, "apps/daily-sales/.clasp.json"))).toMatchObject({ scriptId: SCRIPT_A, rootDir: "dist" });
  expect(readJson(join(root, "apps/daily-sales/appsscript.json"))).toMatchObject({ timeZone: "Asia/Tokyo" });
  expect(readJson(join(root, "services.json"))).toMatchObject({
    services: [{ id: "daily-sales", scriptId: SCRIPT_A, recordedOn: "2027-01-15", webApp: null }],
  });
  expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toStartWith("<!-- gas-clasp:start version=");
  expect(machine.lines.at(-1)).toContain("@google/clasp 3.4.1");
});

test("全段 pass の後にもう一度実行する → file が変わらず push もしない", async () => {
  const { clasp, machine, root } = await readyMachine();
  const before = [snapshot(root), snapshot(machine.deps.home)];
  expect(await runDoctor(options(), machine.deps)).toBe(0);
  expect([snapshot(root), snapshot(machine.deps.home)]).toEqual(before);
  expect(clasp.calls.map((call) => call[0])).not.toContain("push");
  expect(machine.commands).toEqual([]);
});

test("既定の OAuth client で login 済み → login の段が fail になり失効の日を示す", async () => {
  const clasp = fakeClasp();
  clasp.user = { loggedIn: true, email: "user@example.com", clientType: "google-provided" };
  const machine = fakeMachine(clasp);
  expect(await runDoctor(options({ approveTools: true }), machine.deps)).toBe(1);
  const line = machine.lines.find((text) => text.startsWith("fail login"));
  expect(line).toContain("2027-03-01");
  expect(line).toContain("--creds");
  expect(machine.opened).toEqual([PERSONAL_CLIENT_URL]);
});

test("email が無い login → fail になる", async () => {
  const { clasp, machine } = await readyMachine();
  clasp.user = { loggedIn: true, clientType: "user-provided" };
  expect(await runDoctor(options({ checkOnly: true }), machine.deps)).toBe(1);
  expect(machine.lines.find((text) => text.startsWith("fail login"))).toContain("期限が切れている");
});

test("client の JSON を渡す → login して再検査が pass になり、path だけを覚える", async () => {
  const clasp = fakeClasp();
  clasp.user = { loggedIn: false };
  const machine = fakeMachine(clasp);
  const creds = join(machine.deps.home, "client.json");
  put(creds, '{"installed":{"client_secret":"GOCSPX-secret"}}');
  await runDoctor(options({ approveTools: true, creds: "~/client.json" }), machine.deps);
  expect(clasp.calls).toContainEqual(["login", "--creds", creds]);
  expect(machine.lines.find((text) => text.startsWith("pass login"))).toContain("user@example.com");
  expect(readFileSync(join(machine.deps.home, ".gas-clasp/state.json"), "utf8")).not.toContain("GOCSPX");
  expect(machine.lines.join("\n")).not.toContain("GOCSPX");
});

test("JSON の形が違う → 中身を出さずに client の作り直しを示す", async () => {
  const clasp = fakeClasp();
  clasp.user = { loggedIn: false };
  clasp.override.login = failed('Invalid credentials {"client_secret":"GOCSPX-secret"}');
  const machine = fakeMachine(clasp);
  put(join(machine.deps.home, "client.json"), "{}");
  await runDoctor(options({ approveTools: true, creds: join(machine.deps.home, "client.json") }), machine.deps);
  expect(machine.lines.find((text) => text.startsWith("fail login"))).toContain("デスクトップ アプリ");
  expect(machine.lines.join("\n")).not.toContain("GOCSPX");
});

test("API が無効で GAS を作れない → 設定の URL を示しサービスを作らない", async () => {
  const clasp = fakeClasp();
  clasp.override["create-script"] = failed("User has not enabled the Apps Script API. Enable it by visiting");
  const machine = fakeMachine(clasp);
  expect(await runDoctor(options({ approveTools: true, create: NEW_SERVICE }), machine.deps)).toBe(1);
  expect(machine.lines.find((text) => text.startsWith("fail project"))).toContain(API_SETTINGS_URL);
  expect(existsSync(join(machine.deps.cwd, "apps/daily-sales"))).toBe(false);
  expect(readJson(join(machine.deps.cwd, "services.json"))).toMatchObject({ services: [] });
});

test("サービスが無い → 新しく作るか取り込むかを尋ねるよう示す", async () => {
  const machine = fakeMachine(fakeClasp());
  expect(await runDoctor(options({ approveTools: true }), machine.deps)).toBe(1);
  expect(machine.lines.find((text) => text.startsWith("fail project"))).toContain("--clone <scriptId>");
});

test("今ある GAS を取り込む → code を変えずに置き、承認まで push しない", async () => {
  const clasp = fakeClasp();
  const machine = fakeMachine(clasp);
  const create = { ...NEW_SERVICE, source: { kind: "clone", scriptId: SCRIPT_A } } as const;
  expect(await runDoctor(options({ approveTools: true, create }), machine.deps)).toBe(1);
  const dir = join(machine.deps.cwd, "apps/daily-sales");
  expect(readFileSync(join(dir, "src/original/Code.js"), "utf8")).toBe("function original() { return 1; }\n");
  expect(readJson(join(dir, "appsscript.json"))).toEqual({ timeZone: "Asia/Tokyo", oauthScopes: ["x"] });
  expect(clasp.calls.map((call) => call[0])).not.toContain("push");
  expect(await runDoctor(options({ service: "daily-sales", approvePush: true }), machine.deps)).toBe(0);
  expect(readFileSync(join(dir, "dist/ui/page.html"), "utf8")).toBe("<p>original</p>\n");
  expect(existsSync(join(dir, "dist/main.js"))).toBe(false);
});

test("ほかの file がある folder → 変えずに、作る場所の候補を示す", async () => {
  const machine = fakeMachine(fakeClasp());
  put(join(machine.deps.cwd, "memo.txt"), "memo");
  expect(await runDoctor(options({ approveTools: true, create: NEW_SERVICE }), machine.deps)).toBe(1);
  expect(snapshot(machine.deps.cwd)).toEqual({ "memo.txt": "memo" });
  expect(machine.lines.find((text) => text.startsWith("fail clasp"))).toContain("my-gas");
});

test("既存の clasp project → Bun・login・API だけを検査し、file を変えない", async () => {
  const clasp = fakeClasp();
  const machine = fakeMachine(clasp);
  putJson(join(machine.deps.cwd, ".clasp.json"), { scriptId: SCRIPT_A, rootDir: "src" });
  const before = snapshot(machine.deps.cwd);
  expect(await runDoctor(options({ approveTools: true }), machine.deps)).toBe(0);
  expect(snapshot(machine.deps.cwd)).toEqual(before);
  expect(stageLines(machine.lines).map((line) => line.split(":")[0])).toEqual([
    "pass Bun",
    "skip clasp",
    "pass login",
    "pass Apps Script API",
    "skip project",
    "skip build",
  ]);
});

test("rootDir が dist でない → 承認された時だけ rootDir の値だけを書き換える", async () => {
  const { machine, root } = await readyMachine();
  const path = join(root, "apps/daily-sales/.clasp.json");
  const config = { ...readJson(path), rootDir: "src", projectId: "keep" };
  putJson(path, config);
  expect(await runDoctor(options(), machine.deps)).toBe(1);
  expect(readJson(path)).toEqual(config);
  expect(machine.lines.find((text) => text.startsWith("fail build"))).toContain("daily-sales");
  expect(await runDoctor(options({ approveRootDir: true }), machine.deps)).toBe(0);
  expect(readJson(path)).toEqual({ ...config, rootDir: "dist" });
});

test("build が落ちる → push せずに、サービスの名前と error を示す", async () => {
  const { clasp, machine, root } = await readyMachine();
  put(join(root, "apps/daily-sales/src/main.ts"), "export function broken( {");
  expect(await runDoctor(options(), machine.deps)).toBe(1);
  expect(machine.lines.find((text) => text.startsWith("fail build"))).toContain("daily-sales");
  expect(clasp.calls.map((call) => call[0])).not.toContain("push");
});

test("macOS でない → 何も変えずに login の移行の URL を示す", async () => {
  const machine = fakeMachine(fakeClasp(), { platform: "win32" });
  expect(await runDoctor(options({ approveTools: true, create: NEW_SERVICE }), machine.deps)).toBe(1);
  expect(snapshot(machine.deps.cwd)).toEqual({});
  expect(machine.lines.join("\n")).toContain("#login-");
});

test("fail の行 → すべてに次の操作が書いてある", async () => {
  const clasp = fakeClasp();
  clasp.user = { loggedIn: false };
  const machine = fakeMachine(clasp);
  await runDoctor(options(), machine.deps);
  await runDoctor(options({ approveTools: true }), machine.deps);
  await runDoctor(options({ checkOnly: true }), machine.deps);
  const failures = machine.lines.filter((line) => line.startsWith("fail "));
  expect(failures.length).toBeGreaterThan(2);
  for (const line of failures) expect(line).toContain("次に:");
});

test("既存の project で API が無効 → API の段が fail になり設定の URL を示す", async () => {
  const clasp = fakeClasp();
  const machine = fakeMachine(clasp);
  putJson(join(machine.deps.cwd, ".clasp.json"), { scriptId: SCRIPT_A });
  clasp.override["list-versions"] = failed("User has not enabled the Apps Script API.");
  expect(await runDoctor(options({ approveTools: true }), machine.deps)).toBe(1);
  expect(machine.lines.find((text) => text.startsWith("fail Apps Script API"))).toContain(API_SETTINGS_URL);
});

test("サービスの無い作業 folder → API の toggle を GAS を作る時に確かめることを示す", async () => {
  const machine = fakeMachine(fakeClasp());
  await runDoctor(options({ approveTools: true }), machine.deps);
  expect(machine.lines.find((text) => text.startsWith("pass Apps Script API"))).toContain("GAS を作る時に確かめる");
});

test("既存の project → 終わりに道具の版を示す", async () => {
  const machine = fakeMachine(fakeClasp());
  putJson(join(machine.deps.cwd, ".clasp.json"), { scriptId: SCRIPT_A });
  expect(await runDoctor(options({ approveTools: true }), machine.deps)).toBe(0);
  expect(machine.lines.at(-1)).toContain("Bun 1.5.0, @google/clasp 3.4.1");
});

test("この実行で Bun を入れた → 次に版が上がっても承認を求めない", async () => {
  const machine = fakeMachine(fakeClasp(), { bunInstalled: true });
  await runDoctor(options({ approveTools: true }), machine.deps);
  expect(readJson(join(machine.deps.home, ".gas-clasp/state.json"))).toMatchObject({
    approvedTools: expect.arrayContaining(["bun", "clasp"]),
  });
  const later = fakeMachine(fakeClasp(), { home: machine.deps.home, bunVersion: "1.4.9" });
  await runDoctor(options(), later.deps);
  expect(later.commands[0]).toEqual(["/fake/bun", "upgrade"]);
});

test("同じ id で違う物を頼む → 作らずに別の id を求める", async () => {
  const { clasp, machine, root } = await readyMachine();
  const before = snapshot(root);
  const create = { ...NEW_SERVICE, name: "在庫の表", purpose: "在庫を数える" };
  expect(await runDoctor(options({ create }), machine.deps)).toBe(1);
  expect(machine.lines.find((text) => text.startsWith("fail project"))).toContain("売上の集計メール");
  expect(snapshot(root)).toEqual(before);
  expect(clasp.calls.map((call) => call[0])).not.toContain("push");
});

test("同じ依頼をもう一度打つ → 作り直さずに 0 で終わる", async () => {
  const { clasp, machine } = await readyMachine();
  expect(await runDoctor(options({ create: NEW_SERVICE }), machine.deps)).toBe(0);
  expect(clasp.calls.map((call) => call[0])).not.toContain("create-script");
});

test("古い Bun を更新した → 終わりに更新の後の版を示す", async () => {
  const { clasp, machine, root } = await readyMachine();
  const old = fakeMachine(clasp, { home: machine.deps.home, cwd: root, bunVersion: "1.4.9" });
  expect(await runDoctor(options({ approveTools: true }), old.deps)).toBe(0);
  expect(old.lines.at(-1)).toContain("Bun 1.5.0");
});

test("project の src から打つ → 親の .clasp.json で API の無効を見つける", async () => {
  const clasp = fakeClasp();
  const cwd = join(tempDir(), "src");
  const machine = fakeMachine(clasp, { cwd });
  putJson(join(cwd, "../.clasp.json"), { scriptId: SCRIPT_A, rootDir: "src" });
  putJson(join(cwd, "appsscript.json"), {});
  clasp.override["list-versions"] = failed("User has not enabled the Apps Script API.");
  expect(await runDoctor(options({ approveTools: true }), machine.deps)).toBe(1);
  expect(machine.lines.find((text) => text.startsWith("fail Apps Script API"))).toContain(API_SETTINGS_URL);
});

test("既存の project の承認の文 → clasp を project に入れないことを示す", async () => {
  const machine = fakeMachine(fakeClasp());
  putJson(join(machine.deps.cwd, ".clasp.json"), { scriptId: SCRIPT_A });
  expect(await runDoctor(options(), machine.deps)).toBe(1);
  const consent = machine.lines.find((text) => text.includes("- clasp (3.4.1)"));
  expect(consent).toContain("今の project には入れない");
  expect(consent).not.toContain("作業 folder");
});

test("今より新しい plugin で作った folder → 道具を変えずに plugin の更新を示す", async () => {
  const { machine, root } = await readyMachine();
  const path = join(root, "package.json");
  const value = readJson(path);
  putJson(path, { ...value, gasClasp: { ...(value.gasClasp as object), pluginVersion: "99.0.0" } });
  putJson(join(root, "node_modules/@google/clasp/package.json"), { version: "9.9.9" });
  const before = snapshot(root);
  expect(await runDoctor(options(), machine.deps)).toBe(1);
  expect(machine.lines.find((text) => text.startsWith("fail clasp"))).toContain("plugin を新しい版に更新");
  expect(machine.commands).toEqual([]);
  expect(snapshot(root)).toEqual(before);
});

test("登録した page から作る前の空の作業 folder → GAS を作らずに 0 で終わる", async () => {
  const clasp = fakeClasp();
  const machine = fakeMachine(clasp);
  expect(await runDoctor(options({ approveTools: true, forPage: true }), machine.deps)).toBe(0);
  expect(stageLines(machine.lines).map((line) => line.split(":")[0])).toEqual([
    "pass Bun",
    "pass clasp",
    "pass login",
    "pass Apps Script API",
    "skip project",
    "skip build",
  ]);
  expect(machine.lines.join("\n")).toContain("build-page");
  expect(clasp.calls.map((call) => call[0])).not.toContain("create-script");
  expect(readJson(join(machine.deps.cwd, "services.json"))).toMatchObject({ services: [] });
});

test("登録した page から作る前でも login が無い → fail のまま止まる", async () => {
  const clasp = fakeClasp();
  clasp.user = { loggedIn: false };
  const machine = fakeMachine(clasp);
  expect(await runDoctor(options({ approveTools: true, forPage: true }), machine.deps)).toBe(1);
  expect(machine.lines.join("\n")).toContain("fail login");
});
