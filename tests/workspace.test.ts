/*
|id|対象|入力・状態|扱い|test|
|-|-|-|-|-|
|P1|parseScriptId|Web アプリの配備の id と短い文字列|null を返す|配備の id と形の違う値 → null|
|P1|redact|文の中の token|伏せる|error 文の中の token → 伏せる|
|P2|compareVersions|1.10.0 と 1.9.9|数で比べる|2 桁の版 → 数として比べる|
|P3|parseLedger|use が production でも test でもない|LedgerError を投げる|台帳の use が違う → LedgerError|
|P3|pushService|clasp が exit 0 で file の一覧を返さない|失敗として扱う|clasp が push を飛ばした → 失敗として扱う|
|P6|pushService|services.json が無い|push を止める|台帳が無い → push を止めて作り直しを示す|
|P1|planRegion|印の外に足した行|1 文字も変えない|区間の外に足した行 → 更新の後も残る|
|P6|updateWorkspace|plugin の版は同じで、clasp の版だけが書き換わっている|固定した版に戻し、ほかは変えない|plugin の版が同じで clasp の版が違う → 固定した版に戻す|
*/
import { expect, test } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseScriptId } from "../plugins/gas-clasp/src/shared/script-id.ts";
import { compareVersions } from "../plugins/gas-clasp/src/shared/versions.ts";
import { planRegion, renderRegion } from "../plugins/gas-clasp/src/workspace/claude-md.ts";
import { createService } from "../plugins/gas-clasp/src/workspace/service.ts";
import { createWorkspace, updateClaudeMd, updateWorkspace } from "../plugins/gas-clasp/src/workspace/workspace.ts";
import { explainClaspError } from "../plugins/gas-clasp/templates/workspace/tools/clasp.ts";
import { checkDirFor } from "../plugins/gas-clasp/templates/workspace/tools/hook.ts";
import {
  findLedgerProblems,
  LedgerError,
  parseLedger,
  readLedger,
  redact,
  writeLedger,
} from "../plugins/gas-clasp/templates/workspace/tools/ledger.ts";
import { pushService } from "../plugins/gas-clasp/templates/workspace/tools/push.ts";
import {
  type FakeClasp,
  fakeClasp,
  NEW_SERVICE,
  NOW,
  put,
  putJson,
  readJson,
  SCRIPT_A,
  SCRIPT_B,
  snapshot,
  tempDir,
} from "./helpers.ts";

const SECOND = { ...NEW_SERVICE, id: "stock", name: "在庫の一覧", purpose: "在庫の表を見せる" };

async function twoServices(): Promise<{
  root: string;
  clasp: FakeClasp;
  push: (id: string) => Promise<number>;
  lines: string[];
}> {
  const root = tempDir();
  const clasp = fakeClasp();
  const lines: string[] = [];
  createWorkspace(root, "0.1.0");
  const deps = { clasp: clasp.run, now: () => NOW, timeZone: "Asia/Tokyo" };
  await createService(root, NEW_SERVICE, deps);
  await createService(root, SECOND, deps);
  clasp.calls.length = 0;
  const push = (id: string) =>
    pushService(root, id, { clasp: clasp.run, now: () => NOW, log: (line) => lines.push(line) });
  return { root, clasp, push, lines };
}

test("2 つ目のサービスを足す → 1 つ目の folder が変わらない", async () => {
  const root = tempDir();
  createWorkspace(root, "0.1.0");
  const deps = { clasp: fakeClasp().run, now: () => NOW, timeZone: "Asia/Tokyo" };
  await createService(root, NEW_SERVICE, deps);
  const before = snapshot(join(root, "apps/daily-sales"));
  await createService(root, SECOND, deps);
  expect(snapshot(join(root, "apps/daily-sales"))).toEqual(before);
  expect(readLedger(root).services.map((service) => service.scriptId)).toEqual([SCRIPT_A, SCRIPT_B]);
});

test("同じ名前のサービス → 作らずに今あるサービスを示す", async () => {
  const { root, clasp } = await twoServices();
  const request = { ...NEW_SERVICE, id: "other" };
  const deps = { clasp: clasp.run, now: () => NOW, timeZone: "Asia/Tokyo" };
  await expect(createService(root, request, deps)).rejects.toThrow(NEW_SERVICE.purpose);
  expect(clasp.calls).toEqual([]);
});

test("ほかのサービスの .clasp.json を写す → clasp を呼ぶ前に止まる", async () => {
  const { root, clasp, push, lines } = await twoServices();
  writeFileSync(join(root, "apps/stock/.clasp.json"), readFileSync(join(root, "apps/daily-sales/.clasp.json")));
  expect(await push("stock")).toBe(1);
  expect(clasp.calls).toEqual([]);
  expect(lines.join()).toContain(NEW_SERVICE.name);
});

test("台帳が無い → push を止めて作り直しを示す", async () => {
  const { root, clasp, push, lines } = await twoServices();
  rmSync(join(root, "services.json"));
  expect(await push("stock")).toBe(1);
  expect(clasp.calls).toEqual([]);
  expect(lines.join()).toContain("workspace repair");
});

test("push → 変換後の JS に top-level の関数ができ、頼まれたサービスだけを push する", async () => {
  const { root, clasp, push } = await twoServices();
  expect(await push("stock")).toBe(0);
  const code = readFileSync(join(root, "apps/stock/dist/main.js"), "utf8");
  expect(code).toContain("function checkSetup() {\n  return __gasClasp.checkSetup.apply(this, arguments);\n}");
  expect(code).not.toContain(": string");
  expect(clasp.calls).toEqual([["push", "--force", "--json"]]);
  expect(Object.keys(snapshot(join(root, "apps/daily-sales")))).not.toContain("dist/main.js");
  // GAS と同じく script として評価し、top-level の関数から中の処理が呼べることを確かめる。
  const logs: string[] = [];
  new Function("console", `${code}\ncheckSetup();`)({ log: (line: string) => logs.push(line) });
  expect(logs[0]).toStartWith("gas-clasp: ");
});

test("clasp が push を飛ばした → 失敗として扱う", async () => {
  const { clasp, push, lines } = await twoServices();
  clasp.override.push = { code: 0, stdout: "Skipping push.\n", stderr: "" };
  expect(await push("stock")).toBe(1);
  expect(lines.join()).toContain("push に失敗した");
});

test("build が落ちる → push しない", async () => {
  const { root, clasp, push } = await twoServices();
  put(join(root, "apps/stock/src/main.ts"), 'import { missing } from "./missing";\nexport const run = missing;\n');
  expect(await push("stock")).toBe(1);
  expect(clasp.calls).toEqual([]);
});

test("台帳の use が違う → LedgerError", () => {
  const row = { ...SECOND, scriptId: SCRIPT_A, webApp: null, triggers: [], recordedOn: "2027-01-15" };
  const ledger = { schemaVersion: 1, services: [{ ...row, spreadsheets: [{ name: "表", url: "u", use: "本番" }] }] };
  expect(() => parseLedger(JSON.stringify(ledger))).toThrow(LedgerError);
});

test("台帳に API キーに見える値を書く → 拒む", async () => {
  const { root } = await twoServices();
  const ledger = readLedger(root);
  const first = ledger.services[0];
  if (!first) throw new Error("サービスが無い");
  const leaked = { ...first, purpose: `AIza${"x".repeat(35)}` };
  expect(() => writeLedger(root, { ...ledger, services: [leaked] })).toThrow(LedgerError);
  expect(readLedger(root)).toEqual(ledger);
});

test("別のサービスの .clasp.json が壊れている → 頼まれたサービスの照合は続く", async () => {
  const { root } = await twoServices();
  put(join(root, "apps/daily-sales/.clasp.json"), "{");
  expect(findLedgerProblems(root, "stock")).toEqual([]);
  expect(findLedgerProblems(root, "daily-sales")).toHaveLength(1);
});

test("区間の外に足した行 → 更新の後も残る", () => {
  const content = `# 前の行\n${renderRegion("古い\n", "0.1.0")}\n自分の規則  \n`;
  const plan = planRegion(content, "新しい\n", "0.2.0");
  expect(plan).toEqual({
    kind: "replace",
    content: `# 前の行\n${renderRegion("新しい\n", "0.2.0")}\n自分の規則  \n`,
  });
});

test("区間の中を直した CLAUDE.md → 承認されるまで変わらない", () => {
  const root = tempDir();
  createWorkspace(root, "0.1.0");
  const path = join(root, "CLAUDE.md");
  const edited = readFileSync(path, "utf8").replace("# この folder", "# 私の folder");
  writeFileSync(path, edited);
  expect(updateClaudeMd(root, "none", "0.2.0")).toContain("- # 私の folder");
  expect(readFileSync(path, "utf8")).toBe(edited);
  updateClaudeMd(root, "replace", "0.2.0");
  expect(readFileSync(path, "utf8")).toContain("version=0.2.0");
});

test("印の無い CLAUDE.md がある folder → 今の文を残し、承認された時だけ末尾に足す", () => {
  const root = tempDir();
  put(join(root, "CLAUDE.md"), "# 私の規則");
  expect(createWorkspace(root, "0.1.0").join()).toContain("--append-claude-md");
  expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toBe("# 私の規則");
  updateClaudeMd(root, "append", "0.1.0");
  expect(readFileSync(join(root, "CLAUDE.md"), "utf8")).toStartWith("# 私の規則\n\n<!-- gas-clasp:start");
});

test("plugin の版が上がる → 直していない file だけを替え、足した package を残す", () => {
  const root = tempDir();
  createWorkspace(root, "0.1.0");
  const path = join(root, "package.json");
  const before = readJson(path);
  putJson(path, { ...before, devDependencies: { "@google/clasp": "3.0.0", dayjs: "1.0.0" } });
  put(join(root, "biome.json"), "{}");
  expect(updateWorkspace(root, "0.2.0").join()).toContain("biome.json");
  expect(readFileSync(join(root, "biome.json"), "utf8")).toBe("{}");
  expect(readJson(path)).toMatchObject({
    devDependencies: { "@google/clasp": "3.4.1", dayjs: "1.0.0" },
    gasClasp: { pluginVersion: "0.2.0" },
  });
  const after = snapshot(root);
  expect(updateWorkspace(root, "0.2.0")).toEqual([]);
  expect(snapshot(root)).toEqual(after);
});

test("配備の id と形の違う値 → null", () => {
  expect(parseScriptId(`AKfyc${"x".repeat(55)}`)).toBeNull();
  expect(parseScriptId("売上の表")).toBeNull();
  expect(parseScriptId("")).toBeNull();
});

test("script の URL → scriptId を取り出す", () => {
  for (const url of [
    SCRIPT_A,
    ` ${SCRIPT_A}\n`,
    `https://script.google.com/d/${SCRIPT_A}/edit`,
    `https://script.google.com/home/projects/${SCRIPT_A}/settings`,
    `https://script.google.com/u/1/home/projects/${SCRIPT_A}/edit?x=1`,
    `https://script.google.com/macros/library/d/${SCRIPT_A}/3`,
  ]) {
    expect(parseScriptId(url)).toBe(SCRIPT_A);
  }
});

test("2 桁の版 → 数として比べる", () => {
  expect(compareVersions("1.10.0", "1.9.9")).toBeGreaterThan(0);
  expect(compareVersions("v0.1.0", "0.1.0")).toBe(0);
  expect(compareVersions("0.9.9", "1.0.0")).toBeLessThan(0);
});

test("error 文の中の token → 伏せる", () => {
  const text = redact('failed: ya29.a0AbCdEf {"refresh_token": "abc"} client_secret=xyz');
  expect(text).not.toMatch(/ya29|abc|xyz/);
  expect(explainClaspError("boom GOCSPX-abcdef").message).not.toContain("GOCSPX");
});

test("変えた file → 検査を打つ folder を選ぶ", () => {
  expect(checkDirFor("/w", "/w/apps/stock/src/main.ts")).toBe("/w/apps/stock");
  expect(checkDirFor("/w", "/w/shared/mail/index.ts")).toBe("/w");
  expect(checkDirFor("/w", "/w/services.json")).toBeNull();
  expect(checkDirFor("/w", "/elsewhere/a.ts")).toBeNull();
});

test("plugin の版が同じで clasp の版が違う → 固定した版に戻す", () => {
  const root = tempDir();
  createWorkspace(root, "0.1.0");
  const path = join(root, "package.json");
  const original = readJson(path);
  putJson(path, {
    ...original,
    devDependencies: { ...(original.devDependencies as object), "@google/clasp": "3.0.0", dayjs: "1.0.0" },
  });
  expect(updateWorkspace(root, "0.1.0").join()).toContain("@google/clasp");
  expect(readJson(path).devDependencies).toMatchObject({ "@google/clasp": "3.4.1", dayjs: "1.0.0" });
  expect(updateWorkspace(root, "0.1.0")).toEqual([]);
});

test("記録の方が新しい plugin → clasp の版が違っても戻さない", () => {
  const root = tempDir();
  createWorkspace(root, "0.2.0");
  const path = join(root, "package.json");
  putJson(path, { ...readJson(path), devDependencies: { "@google/clasp": "3.9.0" } });
  const before = snapshot(root);
  expect(updateWorkspace(root, "0.1.0")).toEqual([]);
  expect(snapshot(root)).toEqual(before);
});
