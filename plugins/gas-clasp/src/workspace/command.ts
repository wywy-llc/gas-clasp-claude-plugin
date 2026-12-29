// workspace の引数を読む。
import { parseArgs } from "node:util";
import { type ClaspRunner, workspaceClasp } from "../../templates/workspace/tools/clasp.ts";
import { isRecord } from "../../templates/workspace/tools/ledger.ts";
import { realDeps, UsageError } from "../doctor/command.ts";
import { applyRepair, listServices, planRepair, recordService } from "./record.ts";
import { ServiceError } from "./service.ts";
import { shareCode } from "./shared.ts";
import { requireClasp, requireMatched, requireService, requireWorkspace } from "./target.ts";
import { ACCESS, addWeb, deployWebApp, EXECUTE_AS, parseWebSettings, setAccess } from "./web.ts";

export const WORKSPACE_HELP = `workspace list                   今あるサービスを JSON で出す
workspace record                 台帳に、使う表・定期実行・名前・目的を書く
  [--sheet-url <URL> --sheet-name <名前> --sheet-use test|production] [--remove-sheet <URL>]
  [--trigger <関数> --when <いつ> --owner <設定した Google アカウント>] [--remove-trigger <関数>] [--name <名前>] [--purpose <目的>]
workspace add-web                社内 Web サイトの雛形を足す
workspace set-access --access ${Object.keys(ACCESS).join("|")} --execute-as ${Object.keys(EXECUTE_AS).join("|")} [--approve-access]
workspace deploy                 push してから Web サイトとして配備する。2 回目からは同じ URL を更新する
workspace share --shared <名前> --services <id>,<id>   2 つ以上のサービスで使う処理を shared/ に置く
workspace repair [--service <id> [--name <名前> --purpose <目的> | --remove]]   台帳の食い違いと直し方を出す
  共通: [--workspace <path>] [--service <id>]`;

async function readEmail(clasp: ClaspRunner, root: string): Promise<string | null> {
  const result = await clasp(["show-authorized-user", "--json"], { cwd: root });
  try {
    const user: unknown = JSON.parse(result.stdout);
    return isRecord(user) && typeof user.email === "string" ? user.email : null;
  } catch {
    return null;
  }
}

export async function workspaceCommand(argv: readonly string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      workspace: { type: "string" },
      service: { type: "string" },
      name: { type: "string" },
      purpose: { type: "string" },
      "sheet-url": { type: "string" },
      "sheet-name": { type: "string" },
      "sheet-use": { type: "string", default: "test" },
      "remove-sheet": { type: "string" },
      trigger: { type: "string" },
      when: { type: "string" },
      owner: { type: "string" },
      "remove-trigger": { type: "string" },
      access: { type: "string" },
      "execute-as": { type: "string", default: "USER_DEPLOYING" },
      "approve-access": { type: "boolean", default: false },
      shared: { type: "string" },
      services: { type: "string" },
      remove: { type: "boolean", default: false },
    },
  });
  const deps = realDeps();
  const root = requireWorkspace(values.workspace ?? deps.cwd);
  const print = (value: unknown) => console.log(JSON.stringify(value, null, 2));
  const target = () => requireService(root, values.service, deps.cwd);
  switch (positionals[0]) {
    case "list":
      print({ root, services: listServices(root) });
      return 0;
    case "record": {
      const id = target();
      requireMatched(root, id);
      const use = values["sheet-use"];
      if (use !== "test" && use !== "production") throw new UsageError("--sheet-use は test か production にする");
      const url = values["sheet-url"];
      if (url && !values["sheet-name"]) throw new UsageError("--sheet-url には --sheet-name が要る");
      if (values.trigger && (!values.when || !values.owner))
        throw new UsageError("--trigger には --when と --owner が要る");
      print(
        recordService(
          root,
          id,
          {
            name: values.name ?? null,
            purpose: values.purpose ?? null,
            sheet: url ? { name: values["sheet-name"] ?? "", url, use } : null,
            removeSheet: values["remove-sheet"] ?? null,
            trigger: values.trigger
              ? { function: values.trigger, when: values.when ?? "", owner: values.owner ?? "" }
              : null,
            removeTrigger: values["remove-trigger"] ?? null,
          },
          deps.now(),
        ),
      );
      return 0;
    }
    case "add-web":
      console.log(`足した: ${addWeb(root, target()).join(", ")}`);
      return 0;
    case "set-access": {
      const id = target();
      const settings = parseWebSettings(values.access, values["execute-as"]);
      requireClasp(root);
      const email = settings.access === "DOMAIN" ? await readEmail(workspaceClasp(root), root) : null;
      console.log(setAccess(root, id, settings, values["approve-access"], email));
      return 0;
    }
    case "deploy": {
      const id = target();
      requireClasp(root);
      print(await deployWebApp(root, id, { clasp: workspaceClasp(root), now: deps.now, log: deps.log }));
      return 0;
    }
    case "share": {
      if (!values.shared || !values.services) throw new UsageError("--shared と --services が要る");
      const users = shareCode(root, values.shared, values.services.split(",").filter(Boolean));
      const installed = await deps.run([deps.bunPath, "install"], root);
      if (installed.code !== 0)
        throw new ServiceError("道具の記録を更新できなかった。次に: network を確かめ、同じ command を打つ");
      console.log(`shared/${values.shared}/index.ts を使うサービス: ${users.join(", ")}`);
      return 0;
    }
    case "repair": {
      if (values.service) {
        const answer = { name: values.name ?? null, purpose: values.purpose ?? null, remove: values.remove };
        console.log(applyRepair(root, { id: values.service, ...answer }, deps.now()));
      }
      const lines = planRepair(root);
      console.log(lines.length > 0 ? lines.join("\n") : "台帳と apps/ は一致している");
      return lines.length > 0 ? 1 : 0;
    }
    default:
      throw new UsageError(WORKSPACE_HELP);
  }
}
