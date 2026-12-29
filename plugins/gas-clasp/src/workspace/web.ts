// 社内 Web サイトの雛形・公開範囲・配備 (FR-074・FR-075・FR-090)。
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ClaspRunner, explainClaspError } from "../../templates/workspace/tools/clasp.ts";
import { isRecord, readLedger, type Service, writeFileAtomic } from "../../templates/workspace/tools/ledger.ts";
import { pushService } from "../../templates/workspace/tools/push.ts";
import { PLUGIN_ROOT } from "../shared/versions.ts";
import { replaceService } from "./record.ts";
import { ServiceError, today } from "./service.ts";
import { readJsonObject, requireMatched, serviceDir } from "./target.ts";

/** 本人が選べる公開範囲。Google アカウントの無い人も開ける値は、選択肢に入れない (NR-007)。 */
export const ACCESS = {
  MYSELF: "自分だけが開ける",
  DOMAIN: "同じ組織の Google アカウントを持つ人だけが開ける",
  ANYONE: "Google アカウントを持つ人なら、社外の人でも開ける",
} as const;
export const EXECUTE_AS = {
  USER_DEPLOYING: "配備した本人の権限で動く。本人だけが見られる表の内容も、開いた人に見せられる",
  USER_ACCESSING: "開いた人の権限で動く。開いた人が表を見られなければ、表の内容は出ない",
} as const;

export interface WebSettings {
  readonly access: keyof typeof ACCESS;
  readonly executeAs: keyof typeof EXECUTE_AS;
}
/** 承認が要らない、最も狭い設定。 */
export const PRIVATE: WebSettings = { access: "MYSELF", executeAs: "USER_DEPLOYING" };

export function parseWebSettings(access: unknown, executeAs: unknown): WebSettings {
  const isAccess = (value: unknown): value is WebSettings["access"] =>
    typeof value === "string" && Object.hasOwn(ACCESS, value);
  const isExecuteAs = (value: unknown): value is WebSettings["executeAs"] =>
    typeof value === "string" && Object.hasOwn(EXECUTE_AS, value);
  if (!isAccess(access)) {
    throw new ServiceError(`開ける人の範囲は ${Object.keys(ACCESS).join("・")} のどれかにする: ${String(access)}`);
  }
  if (!isExecuteAs(executeAs)) {
    throw new ServiceError(`実行の権限は ${Object.keys(EXECUTE_AS).join("・")} のどちらかにする: ${String(executeAs)}`);
  }
  return { access, executeAs };
}

export function describeSettings(settings: WebSettings): string {
  return `開ける人: ${ACCESS[settings.access]}。動く権限: ${EXECUTE_AS[settings.executeAs]}`;
}

const manifestPath = (root: string, id: string) => join(serviceDir(root, id), "appsscript.json");
const approvalPath = (root: string, id: string) => join(serviceDir(root, id), ".gas-clasp", "web-access.json");
const same = (a: WebSettings, b: WebSettings) => a.access === b.access && a.executeAs === b.executeAs;

export function readWebSettings(root: string, id: string): WebSettings | null {
  const { webapp } = readJsonObject(manifestPath(root, id));
  return isRecord(webapp) ? parseWebSettings(webapp.access, webapp.executeAs) : null;
}

/** 画面の雛形を足す。公開範囲は、承認を得るまで本人だけにする。 */
export function addWeb(root: string, id: string): string[] {
  const dir = serviceDir(root, id);
  const main = join(dir, "src", "main.ts");
  if (!existsSync(main)) throw new ServiceError(`apps/${id}/src/main.ts が無い`);
  for (const path of ["src/web", "src/web.ts"]) {
    if (existsSync(join(dir, path))) throw new ServiceError(`apps/${id}/${path} がすでにあるので変えなかった`);
  }
  const source = readFileSync(main, "utf8");
  if (/\bdoGet\b/.test(source)) throw new ServiceError("main.ts に doGet がすでにある");
  const manifest = readJsonObject(manifestPath(root, id));
  const name = readLedger(root).services.find((service) => service.id === id)?.name ?? id;
  const template = join(PLUGIN_ROOT, "templates", "web");
  mkdirSync(join(dir, "src", "web"));
  cpSync(join(template, "index.html"), join(dir, "src", "web", "index.html"));
  writeFileSync(
    join(dir, "src", "web.ts"),
    readFileSync(join(template, "web.ts"), "utf8").replace('"{{title}}"', () => JSON.stringify(name)),
  );
  writeFileAtomic(main, `${source.trimEnd()}\n\nexport { doGet, loadPage } from "./web";\n`);
  if (!isRecord(manifest.webapp)) {
    writeFileAtomic(manifestPath(root, id), `${JSON.stringify({ ...manifest, webapp: PRIVATE }, null, 2)}\n`);
  }
  return ["src/web/index.html", "src/web.ts", "src/main.ts", "appsscript.json"].map((path) => `apps/${id}/${path}`);
}

/** 承認された公開範囲だけを manifest に書く。承認の前は、本人に示す文だけを返す (FR-075)。 */
export function setAccess(
  root: string,
  id: string,
  settings: WebSettings,
  approved: boolean,
  email: string | null,
): string {
  const current = readWebSettings(root, id);
  if (!current) throw new ServiceError("Web サイトの設定が無い。次に: 先に workspace add-web を打つ");
  if (settings.access === "DOMAIN" && /@(gmail|googlemail)\.com$/i.test(email ?? "")) {
    throw new ServiceError(
      "個人の Google アカウントでは、社内の人だけに限る設定を使えない。次に: 自分だけが開ける設定のままにするか、組織のアカウントで作り直すかを本人に選んでもらう",
    );
  }
  if (!approved) {
    return `今: ${describeSettings(current)}\n変えた後: ${describeSettings(settings)}\nまだ変えていない。次に: この内容を本人に示し、承認されたら --approve-access を付ける`;
  }
  const path = manifestPath(root, id);
  const manifest = readJsonObject(path);
  const webapp = isRecord(manifest.webapp) ? manifest.webapp : {};
  writeFileAtomic(path, `${JSON.stringify({ ...manifest, webapp: { ...webapp, ...settings } }, null, 2)}\n`);
  mkdirSync(join(serviceDir(root, id), ".gas-clasp"), { recursive: true });
  writeFileAtomic(approvalPath(root, id), `${JSON.stringify(settings, null, 2)}\n`);
  return `変えた: ${describeSettings(settings)}。次に: workspace deploy で配備に反映する`;
}

function isApproved(root: string, id: string, settings: WebSettings): boolean {
  if (same(settings, PRIVATE)) return true;
  if (!existsSync(approvalPath(root, id))) return false;
  const value = readJsonObject(approvalPath(root, id));
  return value.access === settings.access && value.executeAs === settings.executeAs;
}

export interface DeployDeps {
  readonly clasp: ClaspRunner;
  readonly now: () => Date;
  readonly log: (line: string) => void;
}

/** 照合・push の後に配備し、台帳に URL を書く。配備が済んでいれば、同じ URL を新しい版に更新する。 */
export async function deployWebApp(root: string, id: string, deps: DeployDeps): Promise<Service> {
  requireMatched(root, id);
  const settings = readWebSettings(root, id);
  if (!settings) throw new ServiceError("Web サイトの設定が無い。次に: 先に workspace add-web を打つ");
  if (!isApproved(root, id, settings)) {
    throw new ServiceError(
      `公開範囲がまだ承認されていないので配備しなかった (${describeSettings(settings)})。次に: workspace set-access で本人の承認を得る`,
    );
  }
  if ((await pushService(root, id, deps)) !== 0) throw new ServiceError("push できなかったので配備しなかった");
  const current = readLedger(root).services.find((service) => service.id === id)?.webApp ?? null;
  const description = ["--description", `gas-clasp ${today(deps.now())}`];
  const args = current
    ? ["update-deployment", current.deploymentId, ...description, "--json"]
    : ["create-deployment", ...description, "--json"];
  // 作成はやり直すと配備が 2 つできるので、失敗しても自動では再試行しない。
  const result = await deps.clasp(args, { cwd: serviceDir(root, id) });
  if (result.code !== 0) throw new ServiceError(explainClaspError(`${result.stdout}\n${result.stderr}`).message);
  let output: unknown = null;
  try {
    output = JSON.parse(result.stdout);
  } catch {
    // 形の違う出力は、下の deploymentId が無い時の文で示す。
  }
  if (!isRecord(output) || typeof output.deploymentId !== "string") {
    throw new ServiceError("clasp が配備の id を返さなかった。次に: GAS の「デプロイを管理」の画面で配備を確かめる");
  }
  const url = `https://script.google.com/macros/s/${output.deploymentId}/exec`;
  deps.log(`配備した: ${url} (${describeSettings(settings)})`);
  return replaceService(root, id, { webApp: { deploymentId: output.deploymentId, url, ...settings } }, deps.now());
}
