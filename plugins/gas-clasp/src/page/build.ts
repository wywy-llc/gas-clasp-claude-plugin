// 登録した page から、新しいスプレッドシートと GAS を作り、照合してから push する (FR-083・FR-084)。
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord, type Service, writeFileAtomic } from "../../templates/workspace/tools/ledger.ts";
import { type PushDeps, pushService } from "../../templates/workspace/tools/push.ts";
import { createService, type ServiceDeps, type ServiceRequest } from "../workspace/service.ts";
import { readJsonObject, serviceDir } from "../workspace/target.ts";
import { type CheckedPage, PageError } from "./check.ts";
import { findOutsideChange } from "./configurable.ts";
import type { RegisteredPage } from "./registered.ts";

const MAIN = "// 登録した page の code は page/ にある。ここには何も足さない。\nexport {};\n";
const recordPath = (dir: string) => join(dir, "page.json");

/** 登録した code の権限と、登録した送り先だけを書いた設定。 */
function manifestRules(checked: CheckedPage): Record<string, unknown> {
  const file = checked.page.source.files.find((item) => item.role === "manifest");
  const value: unknown = file ? JSON.parse(checked.files.get(file.path) ?? "null") : null;
  const scopes = isRecord(value) ? value.oauthScopes : undefined;
  return {
    ...(Array.isArray(scopes) ? { oauthScopes: scopes } : {}),
    urlFetchWhitelist: checked.page.destinations.map((destination) => destination.urlPrefix),
  };
}

function pushedFiles(checked: CheckedPage): Map<string, string> {
  return new Map(
    checked.page.source.files
      .filter((file) => file.role !== "manifest")
      .map((file) => [file.path, checked.files.get(file.path) ?? ""]),
  );
}

export async function createFromPage(
  root: string,
  checked: CheckedPage,
  request: Omit<ServiceRequest, "source">,
  deps: ServiceDeps,
): Promise<Service> {
  const rules = manifestRules(checked);
  const service = await createService(root, { ...request, source: { kind: "new", container: "sheets" } }, deps);
  const dir = serviceDir(root, service.id);
  rmSync(join(dir, "src"), { recursive: true, force: true });
  for (const [path, content] of pushedFiles(checked)) {
    const target = join(dir, "src", "page", path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  writeFileSync(join(dir, "src", "main.ts"), MAIN);
  const path = join(dir, "appsscript.json");
  writeFileAtomic(path, `${JSON.stringify({ ...readJsonObject(path), ...rules }, null, 2)}\n`);
  const { id, url, source } = checked.page;
  writeFileSync(recordPath(dir), `${JSON.stringify({ id, url, commit: source.commit }, null, 2)}\n`);
  return service;
}

/** 作った物の URL と、キーが要る時だけ、入れる画面・プロパティの名前・取得先を示す文 (FR-078・FR-085)。 */
export function describeBuilt(service: Service, page: RegisteredPage): string[] {
  const sheet = service.spreadsheets[0]?.url ?? "";
  const lines = [`作った: スプレッドシート ${sheet}、GAS https://script.google.com/d/${service.scriptId}/edit`];
  if (page.secrets.length === 0) return lines;
  const keys = page.secrets.map(({ property, obtainUrl }) => `${property} (取得先: ${obtainUrl})`).join("、");
  return [
    ...lines,
    `API キーを入れる画面: https://script.google.com/home/projects/${service.scriptId}/settings`,
    `入れるスクリプト プロパティ: ${keys}`,
  ];
}

/** サービスを作った時の page の URL。登録した page から作っていなければ error にする。 */
export function readPageUrl(root: string, id: string): string {
  const path = recordPath(serviceDir(root, id));
  const url = existsSync(path) ? readJsonObject(path).url : null;
  if (typeof url !== "string") throw new PageError(`${id} は、登録した page から作ったサービスでない`);
  return url;
}

/** 登録した版と違う所を文で返す。空なら、configurable の範囲だけが変わっている。 */
export function findPageProblems(root: string, id: string, checked: CheckedPage): string[] {
  const dir = serviceDir(root, id);
  const src = join(dir, "src");
  const expected = pushedFiles(checked);
  const problems: string[] = [];
  const present = new Set(
    readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((path) => statSync(join(src, path)).isFile())
      .map((path) => path.replaceAll("\\", "/")),
  );
  if (!present.delete("main.ts") || readFileSync(join(src, "main.ts"), "utf8") !== MAIN) {
    problems.push("src/main.ts が作った時と違う");
  }
  for (const [path, original] of expected) {
    if (!present.delete(`page/${path}`)) problems.push(`${path} が無い`);
    else {
      const reason = findOutsideChange(
        original,
        readFileSync(join(src, "page", path), "utf8"),
        checked.page.configurable,
      );
      if (reason) problems.push(`${path}: ${reason}`);
    }
  }
  for (const path of present) problems.push(`登録した版に無い file がある: src/${path}`);
  const manifest = readJsonObject(join(dir, "appsscript.json"));
  const rules = manifestRules(checked);
  for (const key of ["oauthScopes", "urlFetchWhitelist"]) {
    if (JSON.stringify(manifest[key]) !== JSON.stringify(rules[key]))
      problems.push(`appsscript.json の ${key} が登録した値と違う`);
  }
  const allowed = new Set(["timeZone", "runtimeVersion", "exceptionLogging", "dependencies", ...Object.keys(rules)]);
  const extra = Object.keys(manifest).filter((key) => !allowed.has(key));
  if (isRecord(manifest.dependencies) && Object.keys(manifest.dependencies).length > 0) extra.push("dependencies");
  if (extra.length > 0) problems.push(`appsscript.json に、登録に無い項目がある: ${extra.join("・")}`);
  return problems;
}

export async function pushPage(root: string, id: string, checked: CheckedPage, deps: PushDeps): Promise<number> {
  const problems = findPageProblems(root, id, checked);
  if (problems.length > 0) {
    deps.log(`登録した時に確かめた範囲の外なので、push しなかった: ${problems.join("。")}`);
    return 1;
  }
  return pushService(root, id, deps);
}
