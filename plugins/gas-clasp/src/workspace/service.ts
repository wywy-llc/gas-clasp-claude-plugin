// サービスの作成と台帳の記録 (FR-015・FR-090・FR-093)。
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type ClaspErrorKind, type ClaspRunner, explainClaspError } from "../../templates/workspace/tools/clasp.ts";
import {
  isRecord,
  readClaspConfig,
  readLedger,
  type Service,
  writeLedger,
} from "../../templates/workspace/tools/ledger.ts";
import { parseScriptId } from "../shared/script-id.ts";
import { PLUGIN_ROOT } from "../shared/versions.ts";

export type ServiceSource =
  | {
      readonly kind: "new";
      readonly container: "sheets" | "standalone";
      /** 省くと TypeScript。js は、bundler を使わずに書いた file をそのまま送る (FR-022)。 */
      readonly language?: "ts" | "js";
    }
  | { readonly kind: "clone"; readonly scriptId: string };

export interface ServiceRequest {
  readonly id: string;
  readonly name: string;
  readonly purpose: string;
  readonly source: ServiceSource;
}

export interface ServiceDeps {
  readonly clasp: ClaspRunner;
  readonly now: () => Date;
  readonly timeZone: string;
}

/** サービスを作れなかった時の error。claspKind は、clasp が失敗した時の原因の種類である。 */
export class ServiceError extends Error {
  override readonly name = "ServiceError";
  constructor(
    message: string,
    readonly claspKind: ClaspErrorKind | null = null,
  ) {
    super(message);
  }
}

export function today(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function copyTemplate(from: string, to: string, id: string): void {
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) {
      mkdirSync(target, { recursive: true });
      copyTemplate(source, target, id);
    } else {
      writeFileSync(
        target,
        readFileSync(source, "utf8").replaceAll("{{id}}", () => id),
      );
    }
  }
}

function checkRequest(root: string, request: ServiceRequest): void {
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(request.id)) {
    throw new ServiceError("サービスの id は、英小文字と数字を - でつないだ形にする (例: daily-sales)");
  }
  if (!request.name.trim() || !request.purpose.trim()) {
    throw new ServiceError("サービスの名前 (--name) と目的 (--purpose) が要る");
  }
  if (existsSync(join(root, "apps", request.id))) throw new ServiceError(`apps/${request.id} がすでにある`);
  const same = readLedger(root).services.find((row) => row.id === request.id || row.name === request.name);
  if (same) throw new ServiceError(`同じ id か名前のサービスがすでにある: ${same.name} (${same.purpose})`);
}

/**
 * GAS project を 1 つ作るか取り込み、apps/<id> と台帳の行を足す。ほかのサービスの file は変えない。
 * GAS の作成はやり直すと 2 つできるので、失敗しても自動では再試行しない。
 */
export async function createService(root: string, request: ServiceRequest, deps: ServiceDeps): Promise<Service> {
  checkRequest(root, request);
  let args: string[];
  if (request.source.kind === "new") {
    args = ["create-script", "--type", request.source.container, "--title", request.name, "--json"];
  } else {
    const scriptId = parseScriptId(request.source.scriptId);
    if (!scriptId) {
      throw new ServiceError(
        "scriptId の形が違う。次に: GAS の「プロジェクトの設定」の画面で「スクリプト ID」を確かめる",
      );
    }
    const owner = readLedger(root).services.find((row) => row.scriptId === scriptId);
    if (owner) throw new ServiceError(`この GAS は、サービス「${owner.name}」としてすでにある`);
    args = ["clone-script", scriptId, "--json"];
  }
  // clasp は path に symlink があると file を書かないので、/var を /private/var に直す。
  const temporary = mkdtempSync(join(realpathSync(tmpdir()), "gas-clasp-"));
  try {
    const result = await deps.clasp(args, { cwd: temporary });
    if (result.code !== 0) {
      const error = explainClaspError(`${result.stdout}\n${result.stderr}`);
      throw new ServiceError(error.message, error.kind);
    }
    const config = readClaspConfig(temporary);
    if (!config) throw new ServiceError("clasp が .clasp.json を作らなかった");
    return placeService(root, request, temporary, config.scriptId, config.parentId, deps);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function placeService(
  root: string,
  request: ServiceRequest,
  pulled: string,
  scriptId: string,
  parentId: string | null,
  deps: ServiceDeps,
): Service {
  const staging = join(root, "apps", `.new-${request.id}`);
  const target = join(root, "apps", request.id);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  try {
    const language = request.source.kind === "new" ? (request.source.language ?? "ts") : "ts";
    copyTemplate(join(PLUGIN_ROOT, "templates", `gas-${language}`), staging, request.id);
    const manifest: unknown = JSON.parse(readFileSync(join(pulled, "appsscript.json"), "utf8"));
    if (!isRecord(manifest)) throw new ServiceError("appsscript.json の形が違う");
    if (request.source.kind === "clone") {
      placeOriginal(pulled, staging);
    } else {
      // 新しい GAS の timeZone は利用者の地域と違うことがあり、定期実行の時刻がずれる。
      manifest.timeZone = deps.timeZone;
      manifest.runtimeVersion = "V8";
    }
    writeFileSync(join(staging, "appsscript.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    const clasp: unknown = JSON.parse(readFileSync(join(pulled, ".clasp.json"), "utf8"));
    writeFileSync(
      join(staging, ".clasp.json"),
      `${JSON.stringify({ ...(isRecord(clasp) ? clasp : {}), rootDir: "dist" }, null, 2)}\n`,
    );
    const service: Service = {
      id: request.id,
      name: request.name,
      purpose: request.purpose,
      scriptId,
      spreadsheets:
        parentId && request.source.kind === "new" && request.source.container === "sheets"
          ? [{ name: request.name, url: `https://docs.google.com/spreadsheets/d/${parentId}/edit`, use: "test" }]
          : [],
      webApp: null,
      triggers: [],
      recordedOn: today(deps.now()),
    };
    renameSync(staging, target);
    const ledger = readLedger(root);
    writeLedger(root, { ...ledger, services: [...ledger.services, service] });
    return service;
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    const cause = error instanceof Error ? error.message : String(error);
    throw new ServiceError(
      `GAS はできたが、作業 folder に置けなかった: ${cause}。GAS: https://script.google.com/d/${scriptId}/edit`,
    );
  }
}

/** 取り込んだ GAS の code を、変換しない folder に置く。雛形の確認用の関数は足さない。 */
function placeOriginal(pulled: string, staging: string): void {
  rmSync(join(staging, "src"), { recursive: true, force: true });
  const original = join(staging, "src", "original");
  mkdirSync(original, { recursive: true });
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const name = join(prefix, entry.name);
      if (entry.isDirectory()) walk(join(dir, entry.name), name);
      else if (/\.(js|gs|html)$/.test(entry.name)) {
        mkdirSync(dirname(join(original, name)), { recursive: true });
        cpSync(join(dir, entry.name), join(original, name));
      }
    }
  };
  walk(pulled, "");
  writeFileSync(
    join(staging, "src", "main.ts"),
    "// 取り込んだ code は original/ にある。新しい関数は、ここで export すると GAS の関数の一覧に出る。\nexport {};\n",
  );
}
