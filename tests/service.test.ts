/*
|id|対象|入力・状態|扱い|test|
|-|-|-|-|-|
|P1|calledFunctions|handler の中の括弧・文字列・comment|鎖の最後の名前だけを返す|handler の中に括弧と文字列がある → 最後の関数だけを返す|
|P1|sheetUrl|スプレッドシートでない URL と、gid の付いた URL|前は拒み、後は id だけの形に揃える|gid の付いた URL → 揃え、別の host は拒む|
|P2|shareCode|使うサービスが 1 つだけ|作らない|使うサービスが 1 つ → shared に移さない|
|P3|parseWebSettings|ANYONE_ANONYMOUS と未設定の値|error にする|誰でも開ける値 → 拒む|
|P4|deployWebApp|clasp が配備の id を返さない|台帳を変えずに止める|配備の id が返らない → 台帳を変えない|
|P5|applyRepair|読めない台帳|元の file を残してから書き直す|読めない台帳 → 元の file を残して作り直す|
|P6|deployWebApp|承認の記録が無いまま、manifest が手で広げられている|clasp を呼ばずに止める|手で広げた公開範囲 → 承認まで配備しない|
*/
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyRepair,
  listServices,
  planRepair,
  type RecordChange,
  recordService,
  sheetUrl,
} from "../plugins/gas-clasp/src/workspace/record.ts";
import { createService, ServiceError } from "../plugins/gas-clasp/src/workspace/service.ts";
import { shareCode, usersOf } from "../plugins/gas-clasp/src/workspace/shared.ts";
import { requireService, requireWorkspace } from "../plugins/gas-clasp/src/workspace/target.ts";
import {
  addWeb,
  deployWebApp,
  PRIVATE,
  parseWebSettings,
  readWebSettings,
  setAccess,
} from "../plugins/gas-clasp/src/workspace/web.ts";
import { createWorkspace } from "../plugins/gas-clasp/src/workspace/workspace.ts";
import { BuildError, buildService, calledFunctions } from "../plugins/gas-clasp/templates/workspace/tools/build.ts";
import { readLedger } from "../plugins/gas-clasp/templates/workspace/tools/ledger.ts";
import {
  type FakeClasp,
  fakeClasp,
  NEW_SERVICE,
  NOW,
  put,
  putJson,
  readJson,
  SCRIPT_A,
  snapshot,
  tempDir,
} from "./helpers.ts";

const SECOND = { ...NEW_SERVICE, id: "nayose", name: "取引先の名寄せ", purpose: "重複した取引先をまとめる" };
const SHEET = "https://docs.google.com/spreadsheets/d/abc-123/edit";
const NOTHING: RecordChange = {
  name: null,
  purpose: null,
  sheet: null,
  removeSheet: null,
  trigger: null,
  removeTrigger: null,
};

async function workspace(count: 1 | 2 = 1): Promise<{ root: string; clasp: FakeClasp }> {
  const clasp = fakeClasp();
  const root = tempDir();
  createWorkspace(root, "0.1.0");
  for (const request of [NEW_SERVICE, SECOND].slice(0, count)) {
    await createService(root, request, { clasp: clasp.run, now: () => NOW, timeZone: "Asia/Tokyo" });
  }
  clasp.override["create-deployment"] = { code: 0, stdout: '{"deploymentId":"dep-1","versionNumber":1}', stderr: "" };
  clasp.override["update-deployment"] = { code: 0, stdout: '{"deploymentId":"dep-1","versionNumber":2}', stderr: "" };
  return { root, clasp };
}
const deps = (clasp: FakeClasp) => ({ clasp: clasp.run, now: () => NOW, log: () => {} });
const commands = (clasp: FakeClasp) => clasp.calls.map((call) => call[0]);

test("2 つ目のサービスを足す → 1 つ目の folder が変わらず、一覧に 2 つ出る", async () => {
  const { root, clasp } = await workspace();
  const before = snapshot(join(root, "apps", "daily-sales"));
  await createService(root, SECOND, { clasp: clasp.run, now: () => NOW, timeZone: "Asia/Tokyo" });
  expect(snapshot(join(root, "apps", "daily-sales"))).toEqual(before);
  expect(listServices(root)).toMatchObject([
    { name: "売上の集計メール", problems: [], recordedOn: "2027-01-15" },
    { name: "取引先の名寄せ", problems: [] },
  ]);
});

test("サービスを名指さない → 推測せずに止まる", async () => {
  const { root } = await workspace();
  expect(() => requireService(root, undefined, root)).toThrow("--service");
  expect(() => requireService(root, "nothing", root)).toThrow("無い");
  expect(requireService(root, undefined, join(root, "apps", "daily-sales", "src"))).toBe("daily-sales");
  expect(requireWorkspace(join(root, "apps"))).toBe(root);
  expect(() => requireWorkspace(tempDir())).toThrow("作業 folder でない");
});

test("使う表と trigger を記録する → 同じ表は 1 行のまま、外すと消える", async () => {
  const { root } = await workspace();
  const sheet = { name: "売上 2027", url: `${SHEET}#gid=0`, use: "production" } as const;
  const trigger = { function: "sendDailySales", when: "毎日 8 時台", owner: "user@example.com" };
  recordService(root, "daily-sales", { ...NOTHING, sheet, trigger }, NOW);
  const row = recordService(root, "daily-sales", { ...NOTHING, sheet: { ...sheet, name: "売上" }, trigger }, NOW);
  expect(row.spreadsheets.filter((item) => item.url === SHEET)).toEqual([
    { name: "売上", url: SHEET, use: "production" },
  ]);
  expect(row.triggers).toEqual([trigger]);
  const removed = recordService(
    root,
    "daily-sales",
    { ...NOTHING, removeSheet: SHEET, removeTrigger: "sendDailySales" },
    NOW,
  );
  expect(removed.spreadsheets.map((item) => item.url)).not.toContain(SHEET);
  expect(removed.triggers).toEqual([]);
});

test("gid の付いた URL → 揃え、別の host は拒む", () => {
  expect(sheetUrl("https://docs.google.com/spreadsheets/u/1/d/abc-123/edit?gid=5#gid=5")).toBe(SHEET);
  expect(sheetUrl("https://docs.google.com/spreadsheets/d/abc-123")).toBe(SHEET);
  expect(sheetUrl("https://docs.google.com.example.com/spreadsheets/d/abc-123/edit")).toBeNull();
  expect(sheetUrl("https://docs.google.com/document/d/abc-123/edit")).toBeNull();
});

test("Web サイトの雛形を足す → 本人だけが開ける設定で build が通る", async () => {
  const { root } = await workspace();
  addWeb(root, "daily-sales");
  const dir = join(root, "apps", "daily-sales");
  expect(readWebSettings(root, "daily-sales")).toEqual(PRIVATE);
  expect(await buildService(dir, join(dir, "dist"))).toEqual(["appsscript.json", "index.html", "main.js"]);
  expect(readFileSync(join(dir, "dist", "main.js"), "utf8")).toContain("function doGet()");
  expect(readFileSync(join(dir, "src", "web.ts"), "utf8")).toContain('const TITLE = "売上の集計メール";');
  expect(() => addWeb(root, "daily-sales")).toThrow("すでにある");
});

test("画面が呼ぶ関数を export していない → build が名前を示して落ちる", async () => {
  const { root } = await workspace();
  addWeb(root, "daily-sales");
  const dir = join(root, "apps", "daily-sales");
  put(join(dir, "src", "web", "index.html"), "<script>google.script.run.saveOrder({ id: 1 });</script>");
  await expect(buildService(dir, join(dir, "dist"))).rejects.toThrow("saveOrder");
  put(join(dir, "src", "main.ts"), "export function saveOrder(): void {}\n");
  await expect(buildService(dir, join(dir, "dist"))).rejects.toThrow(BuildError);
});

test("handler の中に括弧と文字列がある → 最後の関数だけを返す", () => {
  const html = `<script>
    google.script.run
      .withSuccessHandler((rows) => { show(rows.map((r) => (r.name))); /* don't ) */ })
      .withFailureHandler(function (e) { alert(")" + e.message); }) // )
      .loadRows(getId(), "(");
    google.script.run.withUserObject(this).remove(1);
    const run = google.script.runner.x();
  </script>`;
  expect(calledFunctions(html)).toEqual(["remove"]);
  expect(calledFunctions(html.replace(" // )", ""))).toEqual(["loadRows", "remove"]);
  expect(calledFunctions("google.script.run")).toEqual([]);
});

test("誰でも開ける値 → 拒む", () => {
  expect(() => parseWebSettings("ANYONE_ANONYMOUS", "USER_DEPLOYING")).toThrow(ServiceError);
  expect(() => parseWebSettings(undefined, "USER_DEPLOYING")).toThrow(ServiceError);
  expect(() => parseWebSettings("DOMAIN", "toString")).toThrow(ServiceError);
});

test("公開範囲を変える → 承認の前は manifest が変わらず、承認の後だけ変わる", async () => {
  const { root } = await workspace();
  addWeb(root, "daily-sales");
  const domain = { access: "DOMAIN", executeAs: "USER_DEPLOYING" } as const;
  const text = setAccess(root, "daily-sales", domain, false, "user@example.com");
  expect(text).toContain("同じ組織");
  expect(readWebSettings(root, "daily-sales")).toEqual(PRIVATE);
  setAccess(root, "daily-sales", domain, true, "user@example.com");
  expect(readWebSettings(root, "daily-sales")).toEqual(domain);
  expect(() => setAccess(root, "daily-sales", domain, true, "someone@gmail.com")).toThrow("個人の Google アカウント");
});

test("配備する → 台帳に URL と公開範囲が入り、2 回目は同じ URL を更新する", async () => {
  const { root, clasp } = await workspace();
  addWeb(root, "daily-sales");
  const first = await deployWebApp(root, "daily-sales", deps(clasp));
  expect(first.webApp).toEqual({
    deploymentId: "dep-1",
    url: "https://script.google.com/macros/s/dep-1/exec",
    ...PRIVATE,
  });
  setAccess(root, "daily-sales", { access: "DOMAIN", executeAs: "USER_ACCESSING" }, true, null);
  const second = await deployWebApp(root, "daily-sales", deps(clasp));
  expect(second.webApp).toMatchObject({ url: first.webApp?.url, access: "DOMAIN", executeAs: "USER_ACCESSING" });
  expect(commands(clasp).slice(-4)).toEqual(["push", "create-deployment", "push", "update-deployment"]);
});

test("手で広げた公開範囲 → 承認まで配備しない", async () => {
  const { root, clasp } = await workspace();
  addWeb(root, "daily-sales");
  const path = join(root, "apps", "daily-sales", "appsscript.json");
  putJson(path, { ...readJson(path), webapp: { access: "ANYONE", executeAs: "USER_DEPLOYING" } });
  const count = clasp.calls.length;
  await expect(deployWebApp(root, "daily-sales", deps(clasp))).rejects.toThrow("承認されていない");
  expect(clasp.calls).toHaveLength(count);
});

test("配備の id が返らない → 台帳を変えない", async () => {
  const { root, clasp } = await workspace();
  addWeb(root, "daily-sales");
  clasp.override["create-deployment"] = { code: 0, stdout: "Deployed", stderr: "" };
  await expect(deployWebApp(root, "daily-sales", deps(clasp))).rejects.toThrow("デプロイを管理");
  expect(readLedger(root).services[0]?.webApp).toBeNull();
});

test("別のサービスの .clasp.json を写す → 配備も記録の書き直しもしない", async () => {
  const { root, clasp } = await workspace(2);
  addWeb(root, "nayose");
  putJson(join(root, "apps", "nayose", ".clasp.json"), { scriptId: SCRIPT_A, rootDir: "dist" });
  const count = clasp.calls.length;
  await expect(deployWebApp(root, "nayose", deps(clasp))).rejects.toThrow("売上の集計メール");
  expect(clasp.calls).toHaveLength(count);
  const answer = { id: "nayose", name: null, purpose: null, remove: false };
  expect(() => applyRepair(root, answer, NOW)).toThrow("daily-sales と同じ");
  expect(planRepair(root).join()).toContain("nayose: scriptId が daily-sales と同じ");
});

test("読めない台帳 → 元の file を残して作り直す", async () => {
  const { root } = await workspace(2);
  put(join(root, "services.json"), "{ 途中");
  expect(planRepair(root)).toHaveLength(3);
  const answer = { name: "名前", purpose: "目的", remove: false };
  expect(() => applyRepair(root, { ...answer, id: "nayose", name: null }, NOW)).toThrow("--name");
  applyRepair(root, { ...answer, id: "daily-sales" }, NOW);
  applyRepair(root, { ...answer, id: "nayose" }, NOW);
  expect(planRepair(root)).toEqual([]);
  expect(readLedger(root).services.map((row) => row.id)).toEqual(["daily-sales", "nayose"]);
  expect(readdirSync(root).filter((name) => name.startsWith("services.json.broken-"))).toHaveLength(1);
});

test("folder の無い行 → 名指した時だけ外す", async () => {
  const { root } = await workspace();
  const ledger = readLedger(root);
  const [row] = ledger.services;
  if (!row) throw new Error("行が無い");
  putJson(join(root, "services.json"), { ...ledger, services: [row, { ...row, id: "gone", scriptId: "x" }] });
  expect(planRepair(root).join()).toContain("gone: folder が無い");
  expect(readLedger(root).services).toHaveLength(2);
  const answer = { name: null, purpose: null, remove: true };
  expect(() => applyRepair(root, { ...answer, id: "daily-sales" }, NOW)).toThrow("外さなかった");
  applyRepair(root, { ...answer, id: "gone" }, NOW);
  expect(readLedger(root)).toEqual(ledger);
});

test("使うサービスが 1 つ → shared に移さない", async () => {
  const { root } = await workspace(2);
  const before = snapshot(root);
  expect(() => shareCode(root, "mail", ["daily-sales"])).toThrow("2 つ以上");
  expect(() => shareCode(root, "mail", ["daily-sales", "nothing"])).toThrow("無い");
  expect(snapshot(root)).toEqual(before);
  expect(shareCode(root, "mail", ["daily-sales", "nayose"])).toEqual(["daily-sales", "nayose"]);
  expect(usersOf(root, "mail")).toEqual(["daily-sales", "nayose"]);
  expect(readJson(join(root, "shared", "mail", "package.json"))).toMatchObject({ name: "@shared/mail" });
});
