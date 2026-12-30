// clasp の起動と、error 文の読み替え。plugin の script もこの file を使う。
import { delimiter, dirname, join } from "node:path";
import { redact } from "./ledger.ts";

export interface CommandResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}
export interface ClaspOptions {
  readonly cwd: string;
  readonly timeoutMs?: number;
  /** 出力を 1 行ずつ受け取る。login の URL を、終わる前に示すために使う。 */
  readonly onLine?: (line: string) => void;
}
export type ClaspRunner = (args: readonly string[], options: ClaspOptions) => Promise<CommandResult>;

export async function runCommand(command: readonly string[], options: ClaspOptions): Promise<CommandResult> {
  const child = Bun.spawn([...command], {
    cwd: options.cwd,
    // Bun が PATH に無い session でも、子の process が bun を見つけられるようにする。
    env: { ...process.env, PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH ?? ""}` },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    signal: AbortSignal.timeout(options.timeoutMs ?? 180_000),
  });
  const read = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder();
    let all = "";
    let rest = "";
    for await (const chunk of stream) {
      const piece = decoder.decode(chunk, { stream: true });
      all += piece;
      const lines = (rest + piece).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) options.onLine?.(line);
    }
    if (rest) options.onLine?.(rest);
    return all;
  };
  const [stdout, stderr] = await Promise.all([read(child.stdout), read(child.stderr)]);
  return { code: await child.exited, stdout, stderr };
}

/** 作業 folder に入れた clasp を、Node なしで Bun の上で動かす。 */
export function workspaceClasp(root: string): ClaspRunner {
  const entry = join(root, "node_modules", "@google", "clasp", "build", "src", "index.js");
  return (args, options) => runCommand([process.execPath, "--bun", entry, ...args], options);
}

export type ClaspErrorKind =
  | "api-disabled"
  | "api-admin"
  | "cloud-api-disabled"
  | "login"
  | "user-mismatch"
  | "project-create"
  | "creds-format"
  | "script-id"
  | "permission"
  | "network"
  | "unknown";

export const API_SETTINGS_URL = "https://script.google.com/home/usersettings";

const KINDS: readonly (readonly [ClaspErrorKind, RegExp, string])[] = [
  [
    "api-disabled",
    /has not enabled the (Google )?Apps Script API/i,
    `Apps Script API が無効である。次に: ${API_SETTINGS_URL} を開き、「Google Apps Script API」をオンにする`,
  ],
  [
    "api-admin",
    /(administrator|admin|domain policy).{0,80}(disabled|blocked|not allowed|restrict)/i,
    "Google Workspace の管理者が、この操作を禁じている。次に: 管理者に Apps Script API の許可を頼む",
  ],
  [
    "project-create",
    /resourcemanager\.projects\.create/i,
    "組織の管理者が Google Cloud の project の作成を禁じている。次に: 管理者に、project の作成の許可か OAuth client の発行を頼む",
  ],
  [
    "user-mismatch",
    /client_user_mismatch/i,
    "OAuth client を作った account と、login した account が違う。次に: client を作った account で login し直す",
  ],
  [
    "cloud-api-disabled",
    /(has not been used in project|SERVICE_DISABLED|it is disabled)/i,
    "OAuth client を作った Google Cloud の project で、API が有効になっていない。次に: その project で Apps Script API・Google Drive API・Service Usage API を有効にする",
  ],
  [
    "creds-format",
    /(Invalid credentials|Invalid redirect URL|No localhost redirect URL|JSON Parse error|is not valid JSON)/,
    "OAuth client の JSON の形が違う。次に: Google Cloud で、種類が「デスクトップ アプリ」の client を作り直して JSON を保存する",
  ],
  [
    "login",
    /(No credentials|invalid_grant|invalid_client|unauthenticated|invalid authentication|login required|not logged in|access_denied)/i,
    "Google への login が無いか、無効である。次に: 自分の OAuth client で login し直す",
  ],
  [
    "script-id",
    /(Invalid (script )?ID|Requested entity was not found|not found)/i,
    "scriptId に当たる GAS が見つからない。次に: GAS の「プロジェクトの設定」の画面で「スクリプト ID」を確かめる",
  ],
  [
    "permission",
    /(does not have permission|permission denied|forbidden|insufficient)/i,
    "この GAS を開く権限が無い。次に: 持ち主に、login している account への共有を頼む",
  ],
  [
    "network",
    /(ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|network|Unable to connect)/i,
    "Google に接続できない。次に: network を確かめ、時間を置いてやり直す",
  ],
];

export interface ExplainedError {
  readonly kind: ClaspErrorKind;
  readonly message: string;
}

/** clasp の error 文を、何が足りないかと次の操作の文に直す。認証情報は伏せる。 */
export function explainClaspError(output: string, phase: "login" | "other" = "other"): ExplainedError {
  for (const [kind, pattern, message] of KINDS) {
    // client の JSON を読むのは login の時だけで、ほかの時の JSON の error は別の原因である。
    if (kind === "creds-format" && phase !== "login") continue;
    if (pattern.test(output)) return { kind, message };
  }
  const last = redact(output).trim().split("\n").slice(-3).join(" / ");
  return { kind: "unknown", message: `clasp が失敗した: ${last || "出力なし"}。次に: この文を読んで原因を直す` };
}
