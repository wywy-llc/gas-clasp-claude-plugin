/*
|id|対象|入力・状態|扱い|test|
|-|-|-|-|-|
|P1|publicFunctions|文字列・comment・正規表現の中の function|数えない|文字列と comment と正規表現の中の function → 数えない|
|P1|versionFromDocs|別の library の版が先に書いてある資料|同じ libraryId の版だけを採る|資料に別の library の版がある → 採らない|
|P2|isUsable|確認日から 180 日目と 181 日目|180 日目までを期限内とする|確認日から 180 日目と 181 日目 → 180 日目までが使える|
|P3|parseRegistry|verified の無い行と重複した scriptId|RegistryError を投げる|証拠の無い行と重複 → RegistryError|
|P3|resolveVersion|list-versions が空の配列を返す|版を決めずに止める|版が 1 つも無い library → manifest を変えずに止まる|
|P4|resolveVersion|list-versions が権限の error で落ちる|資料か本人の答えを使う|版の一覧を読めない → 資料の版を採り、無ければ尋ねる|
|P4|fetchSource|clone-script が落ちる|一時 folder を消して本人に頼む|source を読めない → 一時 folder を残さずに source か仕様を求める|
|P5|discardSource|一時 folder でない path|消さない|一時 folder でない path → 消さない|
|P6|readBaseline|追加の前から error がある project|増えた error だけを数える|追加の前からある error → 数えない|
|P1|resolveProject|lockfile が package.json より上の repo の root にある|その lockfile の package manager を使う|lockfile が repo の root にある → その package manager を選ぶ|
|P2|resolveProject|repo の外に別の lockfile がある|拾わずに npm とする|repo の外の lockfile → 拾わない|
|P1|addLibrary|--symbol が英字だけの予約語 (class)|manifest を変えずに拒む|予約語の名前 → manifest を変えずに拒む|
|P6|addLibrary|manifest にすでに予約語の名前がある|--symbol でなく、manifest の名前を直すよう示す|すでに予約語の名前で入っている → manifest の名前を直すよう示す|
*/
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AddRequest,
  addLibrary,
  checkTypes,
  discardSource,
  fetchSource,
  type LibraryDeps,
  syncTypes,
} from "../plugins/gas-clasp/src/library/add.ts";
import { fingerprint } from "../plugins/gas-clasp/src/library/command.ts";
import { LibraryError, resolveProject } from "../plugins/gas-clasp/src/library/project.ts";
import {
  isUsable,
  parseRegistry,
  RegistryError,
  type TestedLibrary,
} from "../plugins/gas-clasp/src/library/registry.ts";
import { newErrors, normalizeErrors } from "../plugins/gas-clasp/src/library/typecheck.ts";
import { compareNames, parseLibraryTypes } from "../plugins/gas-clasp/src/library/types.ts";
import { versionFromDocs } from "../plugins/gas-clasp/src/library/version.ts";
import { addStrings } from "../plugins/gas-clasp/src/shared/jsonc.ts";
import { maskCode, publicFunctions } from "../plugins/gas-clasp/src/shared/lexer.ts";
import { sha256 } from "../plugins/gas-clasp/src/workspace/claude-md.ts";
import { createService } from "../plugins/gas-clasp/src/workspace/service.ts";
import { createWorkspace } from "../plugins/gas-clasp/src/workspace/workspace.ts";
import { runCommand } from "../plugins/gas-clasp/templates/workspace/tools/clasp.ts";
import { findDataProblems } from "../scripts/check-data.ts";
import { bumpPatch, pickTag, summarize } from "../scripts/import-registry.ts";
import {
  type FakeClasp,
  failed,
  fakeClasp,
  NEW_SERVICE,
  NOW,
  put,
  putJson,
  readJson,
  snapshot,
  tempDir,
} from "./helpers.ts";

const LIB = `1${"L".repeat(56)}`;
const OTHER = `1${"M".repeat(56)}`;
const ROW: TestedLibrary = {
  id: "company-lib",
  name: "CompanyLib",
  scriptId: LIB,
  userSymbol: "CompanyLib",
  summary: "請求書を読む",
  useCases: ["請求書を一覧にしたい"],
  typesPackage: null,
  docsUrl: "https://example.com/llms.txt",
  repositoryUrl: "https://github.com/example/company-lib",
  license: "MIT",
  setup: "none",
  verified: {
    libraryVersion: "8",
    verifiedOn: "2027-01-10",
    pluginVersion: "0.2.0",
    claspVersion: "3.4.1",
    runFunction: "CompanyLib.readId",
    runScope: "full",
  },
};
const SOURCE =
  "function readId(sheet) { return helper_(sheet); }\nfunction helper_(s) { return s.getName(); }\nvar total = function (a) { return a; };\n";
const TYPES = `declare namespace GoogleAppsScript {
  namespace Libraries {
    /**
     * @scriptId ${LIB}
     * @version 8
     */
    namespace CompanyLib {
      interface Row { readonly id: string }
      function readId(sheet: GoogleAppsScript.Spreadsheet.Sheet): string;
      function total(a: number): number;
    }
  }
}
`;

const request = (change: Partial<AddRequest> = {}): AddRequest => ({
  scriptId: LIB,
  symbol: "CompanyLib",
  version: null,
  docs: null,
  update: false,
  ...change,
});

function makeDeps(clasp: FakeClasp, change: Partial<LibraryDeps> = {}): LibraryDeps {
  return {
    clasp: clasp.run,
    run: async () => ({ code: 0, stdout: "", stderr: "" }),
    now: () => NOW,
    registry: [],
    readDocs: async () => "",
    ...change,
  };
}

const versions = (...numbers: number[]) => ({
  code: 0,
  stdout: JSON.stringify(numbers.map((versionNumber) => ({ versionNumber }))),
  stderr: "",
});

async function serviceProject(clasp: FakeClasp) {
  const root = tempDir();
  createWorkspace(root, "0.1.0");
  await createService(root, NEW_SERVICE, { clasp: clasp.run, now: () => NOW, timeZone: "Asia/Tokyo" });
  return resolveProject(root, null, null);
}

const libraries = (path: string) => (readJson(path).dependencies as Record<string, unknown>).libraries;

test("一覧に無い私有 library → 最大の版で行が入り、確かめていないことを示す", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = versions(2, 11, 9);
  const project = await serviceProject(clasp);
  const result = await addLibrary(project, request(), makeDeps(clasp));
  expect(libraries(project.manifestPath)).toEqual([
    { userSymbol: "CompanyLib", libraryId: LIB, version: "11", developmentMode: false },
  ]);
  expect(result).toMatchObject({ version: "11", userSymbol: "CompanyLib", tested: false, needsTypes: ["CompanyLib"] });
  expect(result.notes.join()).toContain("動作を確かめていない");
  expect(result.settingsUrl).toContain(project.scriptId ?? "none");
});

test("共有 GAS ライブラリにある library → 新しい版があっても確かめた版が入る", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = versions(12);
  const project = await serviceProject(clasp);
  const result = await addLibrary(project, request({ symbol: null }), makeDeps(clasp, { registry: [ROW] }));
  expect(result).toMatchObject({ version: "8", tested: true, userSymbol: "CompanyLib" });
});

test("版が 1 つも無い library → manifest を変えずに止まる", async () => {
  const clasp = fakeClasp();
  const project = await serviceProject(clasp);
  const before = readFileSync(project.manifestPath, "utf8");
  await expect(addLibrary(project, request(), makeDeps(clasp))).rejects.toThrow("版の作成を頼む");
  expect(readFileSync(project.manifestPath, "utf8")).toBe(before);
});

test("版の一覧を読めない → 資料の版を採り、無ければ尋ねる", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = failed("The caller does not have permission");
  const project = await serviceProject(clasp);
  await expect(addLibrary(project, request(), makeDeps(clasp))).rejects.toThrow("--version");
  const docs = `{ "userSymbol": "X", "libraryId": "${LIB}", "version": "5" }`;
  const result = await addLibrary(project, request({ docs: "x" }), makeDeps(clasp, { readDocs: async () => docs }));
  expect(result.version).toBe("5");
  expect(result.notes.join()).toContain("共有を頼む");
});

test("GitHub の release の番号を版に渡す → 拒む", async () => {
  const clasp = fakeClasp();
  const project = await serviceProject(clasp);
  await expect(addLibrary(project, request({ version: "v2.0.2" }), makeDeps(clasp))).rejects.toBeInstanceOf(
    LibraryError,
  );
});

test("もう一度追加する → 行が増えず、更新を頼むまで版が変わらない", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = versions(3);
  const project = await serviceProject(clasp);
  await addLibrary(project, request(), makeDeps(clasp));
  clasp.override["list-versions"] = versions(3, 4);
  const again = await addLibrary(project, request({ symbol: "Other" }), makeDeps(clasp));
  expect(again).toMatchObject({ change: "unchanged", version: "3", userSymbol: "CompanyLib" });
  expect(again.notes.join()).toContain("最新の版は 4");
  put(join(project.root, "types/gas-libraries/company-lib.d.ts"), TYPES.replace("@version 8", "@version 3"));
  const updated = await addLibrary(project, request({ update: true }), makeDeps(clasp));
  expect(updated).toMatchObject({ change: "updated", version: "4", needsTypes: ["CompanyLib"] });
  expect(libraries(project.manifestPath)).toHaveLength(1);
});

test("同じ名前の別の library がある → 変えずに重なる行を示す", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = versions(1);
  const project = await serviceProject(clasp);
  await addLibrary(project, request(), makeDeps(clasp));
  const before = readFileSync(project.manifestPath, "utf8");
  await expect(addLibrary(project, request({ scriptId: OTHER }), makeDeps(clasp))).rejects.toThrow(LIB);
  expect(readFileSync(project.manifestPath, "utf8")).toBe(before);
});

test("型の npm package がある library → 入れて types に足し、型の作成を求めない", async () => {
  const clasp = fakeClasp();
  const project = await serviceProject(clasp);
  const commands: string[][] = [];
  const deps = makeDeps(clasp, {
    registry: [{ ...ROW, typesPackage: "@example/types" }],
    run: async (command, cwd) => {
      commands.push([...command]);
      if (command[1] === "add") putJson(join(cwd, "node_modules/@example/types/package.json"), {});
      return { code: 0, stdout: "", stderr: "" };
    },
  });
  const result = await addLibrary(project, request(), deps);
  expect(commands).toContainEqual([process.execPath, "add", "-d", "@example/types"]);
  expect(readJson(project.tsconfigPath ?? "")).toMatchObject({
    compilerOptions: { types: ["google-apps-script", "bun", "@example/types"] },
  });
  expect(result.needsTypes).toEqual([]);
});

test("関数を 1 つ消した型 → 照合が落ち、消した関数の名前が出る", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = versions(8);
  const project = await serviceProject(clasp);
  await addLibrary(project, request(), makeDeps(clasp));
  const source = join(realpathSync(tmpdir()), `gas-clasp-source-test-${process.pid}`);
  put(join(source, "Code.js"), SOURCE);
  const path = join(project.root, "types/gas-libraries/company-lib.d.ts");
  put(path, TYPES.replace(/.*function total.*\n/, ""));
  const broken = await checkTypes(project, "company-lib.d.ts", source, makeDeps(clasp));
  expect(broken.ok).toBe(false);
  expect(broken.lines.join()).toContain("total");
  expect(existsSync(source)).toBe(true);
  put(path, TYPES);
  const fixed = await checkTypes(project, "company-lib.d.ts", source, makeDeps(clasp));
  expect(fixed.ok).toBe(true);
  expect(existsSync(source)).toBe(false);
  expect(readFileSync(join(project.root, "types/gas-libraries/globals.d.ts"), "utf8")).toContain(
    "declare const CompanyLib: typeof GoogleAppsScript.Libraries.CompanyLib;",
  );
});

test("userSymbol を変えて同期する → 新しい名前は型検査を通り、古い名前は error になる", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = versions(8);
  const project = await serviceProject(clasp);
  await addLibrary(project, request(), makeDeps(clasp));
  put(join(project.root, "types/gas-libraries/company-lib.d.ts"), TYPES);
  const manifest = readFileSync(project.manifestPath, "utf8");
  put(project.manifestPath, manifest.replace('"userSymbol": "CompanyLib"', '"userSymbol": "MyLib"'));
  syncTypes(project, []);
  put(
    join(project.root, "src/use.ts"),
    "export const id: number = MyLib.total(1);\nexport const old = CompanyLib.total(1);\n",
  );
  const root = project.workspaceRoot ?? "";
  expect((await runCommand([process.execPath, "install"], { cwd: root, timeoutMs: 170_000 })).code).toBe(0);
  const tsc = join(root, "node_modules/typescript/bin/tsc");
  const result = await runCommand([process.execPath, "--bun", tsc, "--noEmit", "--pretty", "false"], {
    cwd: project.root,
  });
  expect(normalizeErrors(result.stdout)).toEqual(["src/use.ts: error TS2304: Cannot find name 'CompanyLib'."]);
}, 180_000);

function existingProject(): string {
  const root = tempDir();
  put(join(root, ".git/HEAD"), "");
  putJson(join(root, ".clasp.json"), { scriptId: OTHER, rootDir: "." });
  put(join(root, "appsscript.json"), '{\n    "timeZone": "Asia/Tokyo",\n    "oauthScopes": ["x"]\n}');
  putJson(join(root, "package.json"), { devDependencies: { typescript: "5.0.0" } });
  putJson(join(root, "package-lock.json"), {});
  put(
    join(root, "tsconfig.json"),
    '{\n  // 残す comment\n  "compilerOptions": { "strict": true },\n  "include": ["src"]\n}\n',
  );
  put(join(root, "src/Code.ts"), "function run() {}\n");
  return root;
}

test("npm の既存の project → 差分が manifest・型の file・型の設定だけになる", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = versions(8);
  const root = existingProject();
  const before = snapshot(root);
  const project = resolveProject(join(root, "src"), null, null);
  expect(project).toMatchObject({ kind: "existing", packageManager: "npm", bundler: false });
  put(join(root, "types/gas-libraries/company-lib.d.ts"), TYPES);
  await addLibrary(project, request(), makeDeps(clasp));
  const after = snapshot(root);
  const changed = Object.keys(after).filter((path) => after[path] !== before[path]);
  expect(changed.sort()).toEqual([
    ".claspignore",
    "appsscript.json",
    "tsconfig.json",
    "types/gas-libraries/company-lib.d.ts",
    "types/gas-libraries/globals.d.ts",
  ]);
  expect(after["appsscript.json"]).toContain('\n    "timeZone": "Asia/Tokyo"');
  expect(after["tsconfig.json"]).toContain("// 残す comment");
  expect(after["tsconfig.json"]).toContain('"include": ["src", "types/gas-libraries"]');
  expect(after[".claspignore"]).toStartWith("**/**\n");
  expect(after[".claspignore"]).toEndWith("**/*.d.ts\n");
});

test("JavaScript だけの既存の project → manifest だけが変わる", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = versions(8);
  const root = tempDir();
  putJson(join(root, ".clasp.json"), { scriptId: OTHER });
  putJson(join(root, "appsscript.json"), {});
  const result = await addLibrary(resolveProject(root, null, null), request(), makeDeps(clasp));
  expect(Object.keys(snapshot(root)).sort()).toEqual([".clasp.json", "appsscript.json"]);
  expect(result.needsTypes).toEqual([]);
});

test("manifest の候補が 2 つある → 候補を示して止まり、build の出力は候補に入れない", () => {
  const root = tempDir();
  putJson(join(root, ".clasp.json"), { scriptId: OTHER });
  putJson(join(root, "a/appsscript.json"), {});
  putJson(join(root, "dist/appsscript.json"), {});
  expect(resolveProject(root, null, null).manifestPath).toBe(join(root, "a/appsscript.json"));
  putJson(join(root, "b/appsscript.json"), {});
  expect(() => resolveProject(root, null, null)).toThrow("a/appsscript.json、b/appsscript.json");
  expect(resolveProject(root, null, "b/appsscript.json").manifestPath).toBe(join(root, "b/appsscript.json"));
});

test("手書きの宣言がすでにある → 重ねずに、その file を示す", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = versions(8);
  const project = await serviceProject(clasp);
  put(join(project.root, "types/own.d.ts"), "declare const CompanyLib: { readId(): string };\n");
  const result = await addLibrary(project, request(), makeDeps(clasp));
  expect(result.needsTypes).toEqual([]);
  expect(result.notes.join()).toContain("types/own.d.ts");
});

test("source を読めない → 一時 folder を残さずに source か仕様を求める", async () => {
  const clasp = fakeClasp();
  clasp.override["clone-script"] = failed("The caller does not have permission");
  const count = () => readdirSync(realpathSync(tmpdir())).filter((name) => name.startsWith("gas-clasp-source-")).length;
  const before = count();
  await expect(fetchSource(clasp.run, LIB, "8")).rejects.toThrow("source か仕様");
  expect(count()).toBe(before);
});

test("一時 folder でない path → 消さない", () => {
  const dir = tempDir();
  expect(() => discardSource(dir)).toThrow(LibraryError);
  expect(existsSync(dir)).toBe(true);
});

test("文字列と comment と正規表現の中の function → 数えない", () => {
  const source = [
    "/* function a() {} */",
    "// function b() {}",
    'const text = "function c() {}";',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: 入れ子の template の source を lexer に渡す
    "const template = `${(() => { return '}'; })()} function d() {}`;",
    "const pattern = /[/{]function e() {/;",
    "function outer() { function inner() {} }",
    "async function later() {}",
    "var made = function () {};",
    "var arrow = (x) => x / 2;",
    "const hidden = () => 1;",
    "function private_() {}",
    "function 集計() {}",
  ].join("\n");
  expect(publicFunctions(source)).toEqual(["arrow", "later", "made", "outer"]);
  expect(maskCode(source)).toHaveLength(source.length);
});

test("型の interface の中の名前 → 関数に数えない", () => {
  const types = parseLibraryTypes(TYPES, "company-lib.d.ts");
  expect(types).toMatchObject({ namespace: "CompanyLib", scriptId: LIB, version: "8", functions: ["readId", "total"] });
  if (!types) throw new Error("型を読めない");
  expect(compareNames([SOURCE], types)).toEqual({ missing: [], extra: [] });
});

test("資料に別の library の版がある → 採らない", () => {
  const text = `{"libraryId": "${OTHER}", "version": "3"} と {"libraryId": "${LIB}", "version": "12"}`;
  expect(versionFromDocs(text, LIB)).toBe("12");
  expect(versionFromDocs(`{"libraryId": "${LIB}", "version": "v2.0.2"}`, LIB)).toBeNull();
  expect(versionFromDocs("", LIB)).toBeNull();
});

test("確認日から 180 日目と 181 日目 → 180 日目までが使える", () => {
  expect(isUsable(ROW, "2027-07-09")).toBe(true);
  expect(isUsable(ROW, "2027-07-10")).toBe(false);
  expect(isUsable(ROW, "2026-01-01")).toBe(false);
});

test("証拠の無い行と重複 → RegistryError", () => {
  const { verified: _, ...bare } = ROW;
  const parse = (rows: unknown[]) => () => parseRegistry(JSON.stringify({ schemaVersion: 1, libraries: rows }));
  expect(parse([ROW])).not.toThrow();
  expect(parse([bare])).toThrow(RegistryError);
  expect(parse([ROW, { ...ROW, id: "second" }])).toThrow("scriptId が重複");
  expect(parse([{ ...ROW, verified: { ...ROW.verified, verifiedOn: "2027-02-30" } }])).toThrow("日付でない");
  expect(() => parseRegistry('{"schemaVersion":2,"libraries":[]}')).toThrow(RegistryError);
});

test("追加の前からある error → 数えない", () => {
  const before = ["a.ts: error TS1: x"];
  expect(newErrors(before, ["a.ts: error TS1: x"])).toEqual([]);
  expect(newErrors(before, ["a.ts: error TS1: x", "a.ts: error TS1: x"])).toHaveLength(1);
  expect(normalizeErrors("src/a.ts(3,4): error TS2304: Cannot find name 'x'.\nok\n")).toEqual([
    "src/a.ts: error TS2304: Cannot find name 'x'.",
  ]);
});

test("設定の配列に足す → comment と書式を残し、無い key は作る", () => {
  const add = (source: string) => addStrings(source, ["compilerOptions", "types"], ["x"]);
  expect(add('{"compilerOptions":{"types":["a",/* b */]}}')).toBe('{"compilerOptions":{"types":["a", "x",/* b */]}}');
  expect(add('{"compilerOptions":{"types":["x"]}}')).toBe('{"compilerOptions":{"types":["x"]}}');
  expect(JSON.parse(add("{}"))).toEqual({ compilerOptions: { types: ["x"] } });
  expect(JSON.parse(add('{"compilerOptions":{"strict":true}}'))).toEqual({
    compilerOptions: { types: ["x"], strict: true },
  });
});

test("tag を選ぶ → 読める schemaVersion の最新だけを、通し番号の数で比べて選ぶ", () => {
  const tags = ["v1.9", "v1.10", "v2.1", "v1.x"].map((name) => ({ name, commit: name }));
  expect(pickTag(tags, null)?.name).toBe("v1.10");
  expect(pickTag(tags, "v1.10")).toBeNull();
  expect(pickTag([], null)).toBeNull();
});

test("取込みの要約 → 増えた行と変わった行と外れた行を分ける", () => {
  const changed = { ...ROW, verified: { ...ROW.verified, libraryVersion: "9" } };
  const added = { ...ROW, id: "added", name: "Added" };
  const removed = { ...ROW, id: "removed", name: "Removed" };
  const text = summarize([ROW, removed], [changed, added]);
  expect(text).toMatch(/増えた行\n\n- Added[\s\S]*変わった行\n\n- CompanyLib \(版 9[\s\S]*外れた行\n\n- Removed/);
  expect(bumpPatch("0.2.9")).toBe("0.2.10");
});

test("写しを 1 文字変える・版を上げない → 検査が落ちる", () => {
  const text = JSON.stringify({ schemaVersion: 1, libraries: [ROW] });
  const source = JSON.stringify({ repository: "a/b", tag: "v1.1", commit: "c", sha256: sha256(text) });
  const pages = { name: "p", text: '{"schemaVersion":1,"pages":[]}', base: null };
  const facts = {
    pages,
    registry: { name: "r", text, base: "{}" },
    source,
    pluginVersion: "0.2.1",
    basePluginVersion: "0.2.0",
  };
  expect(findDataProblems(facts)).toEqual([]);
  expect(findDataProblems({ ...facts, pluginVersion: "0.2.0" }).join()).toContain("version を上げていない");
  expect(findDataProblems({ ...facts, registry: { ...facts.registry, text: `${text} ` } }).join()).toContain(
    "hash と違う",
  );
});

test("同じ中身の plugin → fingerprint が同じになる", () => {
  expect(fingerprint()).toBe(fingerprint());
  expect(fingerprint()).toMatch(/^[0-9a-f]{64}$/);
});

test("lockfile が repo の root にある → その package manager を選ぶ", () => {
  const root = tempDir();
  put(join(root, ".git/HEAD"), "ref: refs/heads/main\n");
  put(join(root, "pnpm-lock.yaml"), "");
  putJson(join(root, "apps/gas/package.json"), { name: "gas" });
  putJson(join(root, "apps/gas/.clasp.json"), { scriptId: OTHER });
  putJson(join(root, "apps/gas/appsscript.json"), {});
  expect(resolveProject(join(root, "apps/gas"), null, null).packageManager).toBe("pnpm");
});

test("repo の外の lockfile → 拾わない", () => {
  const outer = tempDir();
  put(join(outer, "yarn.lock"), "");
  const root = join(outer, "repo");
  put(join(root, ".git/HEAD"), "ref: refs/heads/main\n");
  putJson(join(root, "package.json"), { name: "gas" });
  putJson(join(root, ".clasp.json"), { scriptId: OTHER });
  putJson(join(root, "appsscript.json"), {});
  expect(resolveProject(root, null, null).packageManager).toBe("npm");
});

test("JavaScript のサービス → manifest だけを書き換えて終わる", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = versions(8);
  const root = tempDir();
  createWorkspace(root, "0.1.0");
  const source = { kind: "new", container: "sheets", language: "js" } as const;
  await createService(root, { ...NEW_SERVICE, source }, { clasp: clasp.run, now: () => NOW, timeZone: "Asia/Tokyo" });
  const project = resolveProject(root, null, null);
  expect(project.tsconfigPath).toBeNull();
  const result = await addLibrary(project, request(), makeDeps(clasp));
  expect(result.needsTypes).toEqual([]);
  expect(libraries(project.manifestPath)).toHaveLength(1);
});

test("tsconfig.json が src の中にある project → その設定を使う", () => {
  const root = tempDir();
  putJson(join(root, ".clasp.json"), { scriptId: OTHER, rootDir: "src" });
  putJson(join(root, "src/appsscript.json"), {});
  putJson(join(root, "src/tsconfig.json"), {});
  expect(resolveProject(join(root, "src"), null, null)).toMatchObject({
    claspRoot: root,
    tsconfigPath: join(root, "src/tsconfig.json"),
    contentDir: join(root, "src"),
  });
});

test("予約語の名前 → manifest を変えずに拒む", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = versions(8);
  const project = await serviceProject(clasp);
  const before = snapshot(project.root);
  for (const symbol of ["class", "await", "let", "undefined", "NaN", "Infinity"]) {
    await expect(addLibrary(project, request({ symbol }), makeDeps(clasp))).rejects.toBeInstanceOf(LibraryError);
  }
  expect(snapshot(project.root)).toEqual(before);
  await addLibrary(project, request({ symbol: "className" }), makeDeps(clasp));
  expect(libraries(project.manifestPath)).toMatchObject([{ userSymbol: "className" }]);
});

test("すでに予約語の名前で入っている → manifest の名前を直すよう示す", async () => {
  const clasp = fakeClasp();
  clasp.override["list-versions"] = versions(8);
  const project = await serviceProject(clasp);
  const row = { userSymbol: "class", libraryId: LIB, version: "7", developmentMode: false };
  putJson(project.manifestPath, { dependencies: { libraries: [row] } });
  await expect(addLibrary(project, request({ update: true }), makeDeps(clasp))).rejects.toThrow("userSymbol");
  expect(libraries(project.manifestPath)).toEqual([row]);
  putJson(project.manifestPath, { dependencies: { libraries: [{ ...row, userSymbol: "CompanyLib" }] } });
  expect((await addLibrary(project, request({ update: true }), makeDeps(clasp))).change).toBe("updated");
});
