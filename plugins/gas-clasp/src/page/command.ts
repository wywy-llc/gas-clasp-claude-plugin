// check-page・build-page・push-page・verify-page の引数を読む。
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { workspaceClasp } from "../../templates/workspace/tools/clasp.ts";
import { realDeps, UsageError } from "../doctor/command.ts";
import { CLASP_VERSION, readPluginVersion } from "../shared/versions.ts";
import { today } from "../workspace/service.ts";
import { requireClasp, requireService, requireWorkspace } from "../workspace/target.ts";
import { createFromPage, findPageProblems, pushPage, readPageUrl } from "./build.ts";
import { type CheckedPage, checkPage, fetchPage, PageError } from "./check.ts";
import { completeDraft, readCandidate, registerPage, saveCandidate } from "./register.ts";
import { REGISTERED_PATH, readRegistered } from "./registered.ts";

export const PAGE_HELP = `check-page <URL>                 登録した page かを調べて照合し、通れば手順と送り先を JSON で出す
build-page <URL> --id <id> --name <名前> --purpose <目的>   新しいスプレッドシートと GAS を作り、登録した版の code を置く
push-page [--service <id>]       登録した版との差分を確かめてから push する
verify-page <下書きの JSON> --id <id> --name <名前> --purpose <目的>   保守者用: 登録の前に同じ経路で作る
verify-page --confirm --service <id> --run-function <関数>   保守者用: 結果を確かめた後に registered.json へ書く
  共通: [--workspace <path>]`;

const OPTIONS = {
  workspace: { type: "string" },
  service: { type: "string" },
  id: { type: "string" },
  name: { type: "string" },
  purpose: { type: "string" },
  confirm: { type: "boolean", default: false },
  "run-function": { type: "string" },
} as const;

const read = (argv: readonly string[]) => parseArgs({ args: [...argv], allowPositionals: true, options: OPTIONS });
type Values = ReturnType<typeof read>["values"];

function show(checked: CheckedPage): void {
  const { page, recipe } = checked;
  console.log(
    JSON.stringify(
      {
        id: page.id,
        title: page.title,
        url: page.url,
        source: { repositoryUrl: page.source.repositoryUrl, commit: page.source.commit, license: page.source.license },
        configurable: page.configurable,
        sampleFunction: page.sampleFunction,
        destinations: page.destinations,
        secrets: page.secrets,
        verified: page.verified,
        recipe,
      },
      null,
      2,
    ),
  );
}

export async function checkPageCommand(argv: readonly string[]): Promise<number> {
  const { positionals } = read(argv);
  if (!positionals[0]) throw new UsageError("page の URL が要る");
  show(await checkPage(positionals[0], readRegistered()));
  return 0;
}

async function build(values: Values, checked: CheckedPage): Promise<{ root: string; id: string }> {
  const { id, name, purpose } = values;
  if (!id || !name || !purpose) throw new UsageError("--id・--name・--purpose が要る");
  const deps = realDeps();
  const root = requireWorkspace(values.workspace ?? deps.cwd);
  requireClasp(root);
  const clasp = workspaceClasp(root);
  const service = await createFromPage(
    root,
    checked,
    { id, name, purpose },
    { clasp, now: deps.now, timeZone: deps.timeZone },
  );
  await deps.run([deps.bunPath, "install"], root);
  const sheet = service.spreadsheets[0]?.url ?? "";
  console.log(`作った: スプレッドシート ${sheet}、GAS https://script.google.com/d/${service.scriptId}/edit`);
  console.log(`API キーを入れる画面: https://script.google.com/home/projects/${service.scriptId}/settings`);
  return { root, id };
}

export async function buildPageCommand(argv: readonly string[]): Promise<number> {
  const { values, positionals } = read(argv);
  if (!positionals[0]) throw new UsageError("page の URL が要る");
  const { id } = await build(values, await checkPage(positionals[0], readRegistered()));
  console.log(`次に: 変えてよい所だけを直し、push-page --service ${id} を打つ`);
  return 0;
}

export async function pushPageCommand(argv: readonly string[]): Promise<number> {
  const { values } = read(argv);
  const deps = realDeps();
  const root = requireWorkspace(values.workspace ?? deps.cwd);
  const id = requireService(root, values.service, deps.cwd);
  requireClasp(root);
  const checked = await checkPage(readPageUrl(root, id), readRegistered());
  return pushPage(root, id, checked, { clasp: workspaceClasp(root), now: deps.now, log: deps.log });
}

export async function verifyPageCommand(argv: readonly string[]): Promise<number> {
  const { values, positionals } = read(argv);
  const deps = realDeps();
  if (values.confirm) {
    const root = requireWorkspace(values.workspace ?? deps.cwd);
    const id = requireService(root, values.service, deps.cwd);
    const runFunction = values["run-function"];
    if (!runFunction) throw new UsageError("--run-function に、実行して結果を確かめた関数の名前が要る");
    const page = readCandidate(root, id);
    const problems = findPageProblems(root, id, await checkPage(page.url, [page]));
    if (problems.length > 0) throw new PageError(`確かめた GAS が登録する版と違う: ${problems.join("。")}`);
    const verified = {
      verifiedOn: today(deps.now()),
      pluginVersion: readPluginVersion(),
      claspVersion: CLASP_VERSION,
      runFunction,
    };
    registerPage(REGISTERED_PATH, page, verified);
    console.log(`${page.id} を登録した。次に: 同じ変更の中で plugin.json の version を上げる`);
    return 0;
  }
  if (!positionals[0]) throw new UsageError("下書きの JSON の path が要る");
  const page = await completeDraft(JSON.parse(readFileSync(positionals[0], "utf8")), fetchPage);
  const checked = await checkPage(page.url, [page]);
  const { root, id } = await build(values, checked);
  saveCandidate(root, id, page);
  const code = await pushPage(root, id, checked, { clasp: workspaceClasp(root), now: deps.now, log: deps.log });
  if (code !== 0) return code;
  console.log(`期待する結果: ${JSON.stringify(checked.recipe, null, 2)}`);
  console.log(
    `次に: サンプルデータで動かし、結果が合った時だけ verify-page --confirm --service ${id} --run-function <関数> を打つ`,
  );
  return 0;
}
