/*
|id|対象|入力・状態|扱い|test|
|-|-|-|-|-|
|P1|findSymbolDeclaration|前方が一致する別の名前の宣言|見つけない|前方だけが同じ名前の宣言 → 見つけない|
|P2|parseDoctorOptions|--new と --clone を同時に渡す・--id が無い|UsageError を投げる|doctor の引数の組合せが違う → UsageError|
|P3|findWorkspaceRoot|壊れた package.json が途中にある|印の無い folder として親を見る|壊れた package.json の下 → 親の作業 folder を見つける|
|P4|fetchPage|302 の転送|転送先を読まない|転送の応答 → 転送先に行かない|
|P4|cli.ts|原因の分かる error|stack を出さずに文だけを出す|分かっている error → stack の無い文と exit 1|
|P6|readState|壊れた state.json|未承認として扱う|壊れた記録 → 承認が無いとして扱い、書き直せる|
*/
import { expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { doctorCommand, parseDoctorOptions, realDeps, UsageError } from "../plugins/gas-clasp/src/doctor/command.ts";
import { renderConsent, toolsForPackages } from "../plugins/gas-clasp/src/doctor/consent.ts";
import { sessionStartCommand } from "../plugins/gas-clasp/src/doctor/session-start.ts";
import { addLibraryCommand, librariesCommand } from "../plugins/gas-clasp/src/library/command.ts";
import { readLibraries, writeLibrary } from "../plugins/gas-clasp/src/library/manifest.ts";
import { dayNumber, readRegistry } from "../plugins/gas-clasp/src/library/registry.ts";
import { clearBaseline, readBaseline, saveBaseline } from "../plugins/gas-clasp/src/library/typecheck.ts";
import { findSymbolDeclaration, readSources, walkFiles } from "../plugins/gas-clasp/src/library/types.ts";
import { fetchPage, rawFileUrl } from "../plugins/gas-clasp/src/page/check.ts";
import {
  buildPageCommand,
  checkPageCommand,
  pushPageCommand,
  verifyPageCommand,
} from "../plugins/gas-clasp/src/page/command.ts";
import { readStringArray } from "../plugins/gas-clasp/src/shared/jsonc.ts";
import { depths } from "../plugins/gas-clasp/src/shared/lexer.ts";
import { readState, updateState } from "../plugins/gas-clasp/src/shared/state.ts";
import { PLUGIN_ROOT, readPluginVersion } from "../plugins/gas-clasp/src/shared/versions.ts";
import { workspaceCommand } from "../plugins/gas-clasp/src/workspace/command.ts";
import { createService, today } from "../plugins/gas-clasp/src/workspace/service.ts";
import { requireClasp, requireMatched } from "../plugins/gas-clasp/src/workspace/target.ts";
import { addWeb, describeSettings, PRIVATE, readWebSettings } from "../plugins/gas-clasp/src/workspace/web.ts";
import {
  createWorkspace,
  findContext,
  installedVersion,
  missingPackages,
} from "../plugins/gas-clasp/src/workspace/workspace.ts";
import { buildService, isPlainJs, renderStubs } from "../plugins/gas-clasp/templates/workspace/tools/build.ts";
import {
  findWorkspaceRoot,
  hasSecret,
  isRecord,
  listServiceDirs,
  serviceIdOf,
} from "../plugins/gas-clasp/templates/workspace/tools/ledger.ts";
import { parseSource } from "../scripts/import-registry.ts";
import { fakeClasp, installFakePackages, NEW_SERVICE, NOW, put, putJson, tempDir } from "./helpers.ts";

async function workspace(): Promise<string> {
  const root = tempDir();
  createWorkspace(root);
  await createService(root, NEW_SERVICE, { clasp: fakeClasp().run, now: () => NOW, timeZone: "Asia/Tokyo" });
  return root;
}

/** command が console.log に出した文と exit code。 */
async function capture(run: () => Promise<number>): Promise<{ code: number; output: string }> {
  const lines: string[] = [];
  const spy = spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    lines.push(args.join(" "));
  });
  try {
    return { code: await run(), output: lines.join("\n") };
  } finally {
    spy.mockRestore();
  }
}

test("doctor の引数の組合せが違う → UsageError", async () => {
  const names = ["--id", "a", "--name", "b", "--purpose", "c"];
  expect(() => parseDoctorOptions(["--new", "--clone", "x", ...names])).toThrow(UsageError);
  expect(() => parseDoctorOptions(["--new", "--id", "a"])).toThrow(UsageError);
  expect(() => parseDoctorOptions(["--new", "--type", "docs", ...names])).toThrow(UsageError);
  expect(parseDoctorOptions(["--new", "--js", ...names]).create?.source).toEqual({
    kind: "new",
    container: "sheets",
    language: "js",
  });
  expect(() => parseDoctorOptions(["--for-page", "--new", ...names])).toThrow(UsageError);
  expect(parseDoctorOptions(["--for-page"]).forPage).toBe(true);
  await expect(doctorCommand(["--unknown"])).rejects.toThrow();
  expect(realDeps().platform).toBe(process.platform);
});

test("分かっている error → stack の無い文と exit 1", () => {
  const run = (...args: string[]) => {
    const result = Bun.spawnSync([process.execPath, join(PLUGIN_ROOT, "src", "cli.ts"), ...args], { cwd: tempDir() });
    return { code: result.exitCode, output: `${result.stdout}${result.stderr}` };
  };
  const listed = run("workspace", "list");
  expect(listed.code).toBe(1);
  expect(listed.output.trim().split("\n")).toHaveLength(1);
  expect(run("doctor", "--unknown").output).not.toContain("    at ");
  expect(run("nothing").code).toBe(1);
  expect(run("--help").output).toContain("workspace repair");
});

test("workspace の command → 台帳と manifest だけを変える", async () => {
  const root = await workspace();
  installFakePackages(root);
  const run = (...args: string[]) =>
    capture(() => workspaceCommand([...args, "--workspace", root, "--service", "daily-sales"]));
  expect((await run("list")).output).toContain("売上の集計メール");
  const url = "https://docs.google.com/spreadsheets/d/abc/edit";
  expect((await run("record", "--sheet-url", url, "--sheet-name", "試験用")).output).toContain('"use": "test"');
  await expect(run("record", "--sheet-url", url)).rejects.toThrow("--sheet-name");
  await expect(run("record", "--trigger", "send")).rejects.toThrow("--owner");
  expect((await run("add-web")).output).toContain("src/web/index.html");
  expect((await run("set-access", "--access", "ANYONE")).output).toContain("まだ変えていない");
  expect(readWebSettings(root, "daily-sales")).toEqual(PRIVATE);
  await expect(run("set-access", "--access", "ANYONE_ANONYMOUS")).rejects.toThrow("範囲");
  await expect(run("share", "--shared", "mail")).rejects.toThrow("--services");
  await expect(run("nothing")).rejects.toThrow(UsageError);
  expect(await capture(() => workspaceCommand(["repair", "--workspace", root]))).toMatchObject({ code: 0 });
  expect(describeSettings(PRIVATE)).toContain("自分だけが開ける");
});

test("library と page の command → 登録と記録の無い物には何もしない", async () => {
  const root = await workspace();
  const inspected = await capture(() => addLibraryCommand(["--inspect", "--project", join(root, "apps/daily-sales")]));
  expect(inspected.output).toContain('"libraries": []');
  expect((await capture(librariesCommand)).output).toContain('"usable"');
  expect(readRegistry()).toBeArray();
  const url = "https://example.com/not-registered";
  await expect(checkPageCommand([url])).rejects.toThrow("登録されていない");
  await expect(buildPageCommand([url, "--workspace", root])).rejects.toThrow("登録されていない");
  installFakePackages(root);
  await expect(pushPageCommand(["--workspace", root, "--service", "daily-sales"])).rejects.toThrow(
    "登録した page から",
  );
  await expect(verifyPageCommand([])).rejects.toThrow("下書き");
  await expect(verifyPageCommand(["--confirm", "--workspace", root, "--service", "daily-sales"])).rejects.toThrow(
    "--run-function",
  );
  expect(listServiceDirs(root)).toEqual(["daily-sales"]);
  expect(await capture(sessionStartCommand)).toEqual({ code: 0, output: "" });
});

test("転送の応答 → 転送先に行かない", async () => {
  const visited: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: (request) => {
      visited.push(new URL(request.url).pathname);
      return new Response("", { status: 302, headers: { location: "/moved" } });
    },
  });
  try {
    const response = await fetchPage(`http://localhost:${server.port}/page`);
    expect(response.ok).toBe(false);
    expect(visited).toEqual(["/page"]);
  } finally {
    await server.stop(true);
  }
});

test("build した Web サイト → doGet と画面が呼ぶ関数が top-level にある", async () => {
  const root = await workspace();
  addWeb(root, "daily-sales");
  const dir = join(root, "apps", "daily-sales");
  await buildService(dir, join(dir, "dist"));
  const calls: string[] = [];
  const output = {
    setTitle: (title: string) => {
      calls.push(title);
      return output;
    },
    addMetaTag: () => output,
  };
  const context = createContext({ HtmlService: { createHtmlOutputFromFile: () => output }, console });
  runInContext(readFileSync(join(dir, "dist", "main.js"), "utf8"), context);
  expect(runInContext("[typeof doGet, typeof loadPage, typeof checkSetup].join()", context)).toBe(
    "function,function,function",
  );
  runInContext("doGet()", context);
  expect(calls).toEqual(["売上の集計メール"]);
  expect(runInContext("loadPage().title", context)).toBe("売上の集計メール");
  expect(renderStubs(["a"])).toContain("function a()");
  expect(isPlainJs(dir)).toBe(false);
});

test("壊れた package.json の下 → 親の作業 folder を見つける", async () => {
  const root = await workspace();
  const inner = join(root, "apps", "daily-sales");
  put(join(inner, "package.json"), "{ 途中");
  expect(findWorkspaceRoot(join(inner, "src"))).toBe(root);
  expect(findContext(inner)).toEqual({ kind: "workspace", root });
  expect(findContext(tempDir()).kind).toBe("empty");
  expect(serviceIdOf(root, join(inner, "src"))).toBe("daily-sales");
  expect(serviceIdOf(root, join(root, "shared", "mail"))).toBeNull();
  expect(() => requireMatched(root, "daily-sales")).not.toThrow();
  expect(() => requireClasp(root)).toThrow("doctor");
  expect(installedVersion(root, "@google/clasp")).toBeNull();
  expect(missingPackages(root)).toContain("@google/clasp");
});

test("壊れた記録 → 承認が無いとして扱い、書き直せる", () => {
  const home = tempDir();
  put(join(home, ".gas-clasp", "state.json"), "{ 途中");
  expect(readState(home).approvedTools).toEqual([]);
  updateState(home, { approvedTools: ["clasp"] });
  expect(readState(home).approvedTools).toEqual(["clasp"]);
});

test("足りない道具だけ → 承認の文に、その道具の行だけが残る", () => {
  const consent = renderConsent(["clasp"]);
  expect(consent).toContain("- clasp");
  expect(consent).not.toContain("- Bun");
  expect(toolsForPackages(["@types/bun", "typescript"])).toEqual(["typescript", "types"]);
});

test("前方だけが同じ名前の宣言 → 見つけない", () => {
  const root = tempDir();
  put(join(root, "types/own.d.ts"), "declare const CompanyLibrary: unknown;\n");
  expect(findSymbolDeclaration(root, "CompanyLib")).toBeNull();
  expect(findSymbolDeclaration(root, "CompanyLibrary")).toContain("own.d.ts");
  put(join(root, "node_modules/x/index.d.ts"), "declare const Hidden: unknown;\n");
  expect(walkFiles(root, (name) => name.endsWith(".d.ts"))).toEqual([join(root, "types/own.d.ts")]);
  put(join(root, "Code.js"), "function a() {}\n");
  expect(readSources(root)).toEqual(["function a() {}\n"]);
});

test("manifest の library を書き換える → 同じ id は版だけが変わり、ほかの key が残る", () => {
  const path = join(tempDir(), "appsscript.json");
  putJson(path, { timeZone: "Asia/Tokyo", dependencies: { enabledAdvancedServices: [] } });
  writeLibrary(path, { userSymbol: "A", libraryId: "id", version: "1" });
  writeLibrary(path, { userSymbol: "B", libraryId: "id", version: "2" });
  expect(readLibraries(path)).toEqual([{ userSymbol: "A", libraryId: "id", version: "2" }]);
  expect(readFileSync(path, "utf8")).toContain("enabledAdvancedServices");
});

test("型検査の基準の記録 → 保存した error を読み、消すと無くなる", () => {
  const root = tempDir();
  expect(readBaseline(root)).toEqual([]);
  saveBaseline(root, { kind: "checked", errors: ["a.ts: error"] });
  expect(readBaseline(root)).toEqual(["a.ts: error"]);
  clearBaseline(root);
  expect(readBaseline(root)).toEqual([]);
});

test("小さい読取り → 境界の値を取り違えない", () => {
  expect(depths("a({b})")).toEqual([0, 0, 1, 2, 1, 0]);
  expect(readStringArray('{"a":{"b":["x", /* y */ "z"]}}', ["a", "b"])).toEqual(["x", "z"]);
  expect(readStringArray("{}", ["a", "b"])).toBeNull();
  expect(dayNumber("2027-02-28")).toBe((dayNumber("2027-02-27") ?? 0) + 1);
  expect(dayNumber("2027-02-29")).toBeNull();
  expect(today(new Date(2027, 0, 5))).toBe("2027-01-05");
  expect(isRecord([])).toBe(false);
  expect(hasSecret(`GOCSPX-${"a".repeat(20)}`)).toBe(true);
  expect(hasSecret("名前は FIXSTARS_API_KEY である")).toBe(false);
  expect(readPluginVersion()).toMatch(/^\d+\.\d+\.\d+$/);
  expect(() => parseSource("{}")).toThrow();
});

test("日本語と空白を含む path → 登録した commit の URL に直す", () => {
  const file = { path: "見本/a b.gs", role: "sample", sha256: "0".repeat(64) } as const;
  const url = rawFileUrl(
    {
      id: "a",
      url: "https://example.com/a",
      title: "a",
      recipeSha256: "0".repeat(64),
      source: { repositoryUrl: "https://github.com/o/r", commit: "c".repeat(40), license: "MIT", files: [file] },
      configurable: [],
      sampleFunction: null,
      destinations: [],
      secrets: [],
      verified: { verifiedOn: "2027-01-10", pluginVersion: "0.1.0", claspVersion: "3.4.1", runFunction: "main" },
    },
    file,
  );
  expect(url).toBe(`https://raw.githubusercontent.com/o/r/${"c".repeat(40)}/%E8%A6%8B%E6%9C%AC/a%20b.gs`);
});
