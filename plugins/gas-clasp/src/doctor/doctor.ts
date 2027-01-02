// 環境構築の 6 段の検査と修正 (FR-010〜FR-017・FR-020・FR-021・FR-049)。
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { BuildError, buildService, isPlainJs } from "../../templates/workspace/tools/build.ts";
import {
  API_SETTINGS_URL,
  type ClaspRunner,
  type CommandResult,
  explainClaspError,
} from "../../templates/workspace/tools/clasp.ts";
import {
  findLedgerProblems,
  isRecord,
  LedgerError,
  listServiceDirs,
  readClaspConfig,
  readLedger,
  type Service,
  writeFileAtomic,
} from "../../templates/workspace/tools/ledger.ts";
import { BUILD_DIR, pushRecordPath, pushService } from "../../templates/workspace/tools/push.ts";
import { parseScriptId } from "../shared/script-id.ts";
import { readState, updateState } from "../shared/state.ts";
import { BUN_VERSION, CLASP_VERSION, compareVersions } from "../shared/versions.ts";
import { createService, ServiceError, type ServiceRequest } from "../workspace/service.ts";
import {
  type ClaudeMdChoice,
  createWorkspace,
  findContext,
  installedVersion,
  isFromNewerPlugin,
  missingPackages,
  type ProjectContext,
  updateClaudeMd,
  updateWorkspace,
} from "../workspace/workspace.ts";
import { renderConsent, TOOLS, type ToolId, toolsForPackages } from "./consent.ts";

export const STAGES = ["Bun", "clasp", "login", "Apps Script API", "project", "build"] as const;
export type StageName = (typeof STAGES)[number] | "push";
export type StageStatus = "pass" | "fail" | "skip";

export interface StageResult {
  readonly stage: StageName;
  readonly status: StageStatus;
  readonly message: string;
}

export interface DoctorOptions {
  /** true なら検査だけを行い、端末も file も変えない。 */
  readonly checkOnly: boolean;
  readonly workspace: string | null;
  readonly service: string | null;
  readonly approveTools: boolean;
  readonly creds: string | null;
  readonly create: ServiceRequest | null;
  readonly approveRootDir: boolean;
  readonly claudeMd: ClaudeMdChoice;
  readonly approvePush: boolean;
  /** 登録した page から作る前の検査。GAS は build-page が作るので、サービスが無くても fail にしない (FR-083)。 */
  readonly forPage: boolean;
}

export interface DoctorDeps {
  readonly platform: string;
  readonly home: string;
  readonly cwd: string;
  readonly bunVersion: string;
  readonly bunPath: string;
  /** この実行の bootstrap.sh が、承認を受けて Bun を入れた。 */
  readonly bunInstalled: boolean;
  readonly timeZone: string;
  /** 作業 folder の clasp を返す。null なら、固定した版の clasp を bun x で動かす。 */
  readonly clasp: (root: string | null) => ClaspRunner;
  readonly run: (command: readonly string[], cwd: string) => Promise<CommandResult>;
  readonly openUrl: (url: string) => Promise<void>;
  readonly now: () => Date;
  readonly log: (line: string) => void;
}

export const PERSONAL_CLIENT_URL = "https://console.cloud.google.com/auth/overview/personal";
export const MIGRATION_URL = "https://github.com/wywy-llc/gas-clasp-claude-plugin#login-の移行";

const CLIENT_STEPS = [
  `${PERSONAL_CLIENT_URL} (Google Cloud の「個人用」の設定の画面) を、GAS を作る Google アカウントで開く`,
  "画面の案内に沿って project を作り、種類が「デスクトップ アプリ」の OAuth client を作る",
  "同じ project で「Google Apps Script API」「Google Drive API」「Service Usage API」を有効にする",
  "client の JSON を download し、保存した場所の path だけを伝える (中身は貼らない)",
]
  .map((step, index) => `${index + 1}. ${step}`)
  .join("\n");

type Check = { readonly status: StageStatus; readonly message: string };
const pass = (message: string): Check => ({ status: "pass", message });
const fail = (message: string): Check => ({ status: "fail", message });
const skip = (message: string): Check => ({ status: "skip", message });

class Doctor {
  private context: ProjectContext;
  private readonly notes: string[] = [];
  private consentShown = false;
  private bunVersion: string;

  constructor(
    private readonly options: DoctorOptions,
    private readonly deps: DoctorDeps,
  ) {
    this.context = findContext(options.workspace ? resolve(deps.cwd, options.workspace) : deps.cwd);
    this.bunVersion = deps.bunVersion;
  }

  async run(): Promise<StageResult[]> {
    if (this.deps.bunInstalled) this.recordApproval(["bun"]);
    const results: StageResult[] = [];
    const add = (stage: StageName, check: Check): boolean => {
      results.push({ stage, ...check });
      this.deps.log(`${check.status} ${stage}: ${check.message}`);
      return check.status !== "fail";
    };
    const existing = this.context.kind === "existing";
    const steps: readonly (readonly [StageName, () => Check | Promise<Check>, readonly StageName[]])[] = [
      ["Bun", () => this.checkBun(), []],
      ["clasp", () => this.checkClasp(), ["Bun"]],
      ["login", () => this.checkLogin(), ["Bun", "clasp"]],
      ["Apps Script API", () => this.checkApi(), ["Bun", "clasp", "login"]],
      // 修正の時は前の段が揃うまで GAS を作らない。検査だけの時は、file の検査を続ける。
      [
        "project",
        () => this.checkProject(),
        this.options.checkOnly ? ["Bun"] : ["Bun", "clasp", "login", "Apps Script API"],
      ],
      ["build", () => this.checkBuild(), ["Bun", "project"]],
    ];
    for (const [stage, check, requires] of steps) {
      const blocker = results.find((result) => result.status === "fail" && requires.includes(result.stage));
      if (blocker) {
        add(stage, skip(`「${blocker.stage}」の段が通ってから検査する`));
      } else if (existing && (stage === "clasp" || stage === "project" || stage === "build")) {
        add(stage, skip("既存の GAS project なので、道具と build の設定は変えない"));
      } else {
        add(stage, await check());
      }
    }
    if (!this.options.checkOnly && !existing && results.every((result) => result.status !== "fail")) {
      const check = await this.firstPush();
      if (check) add("push", check);
    }
    for (const note of this.notes) this.deps.log(`note ${note}`);
    if (!this.options.checkOnly && results.every((result) => result.status !== "fail")) this.logSummary();
    return results;
  }

  private get root(): string | null {
    return this.context.kind === "workspace" ? this.context.root : null;
  }

  private missingTools(): ToolId[] {
    const missing: ToolId[] = compareVersions(this.deps.bunVersion, BUN_VERSION) < 0 ? ["bun"] : [];
    if (this.context.kind === "existing") return [...missing, "clasp"];
    return [...missing, ...toolsForPackages(missingPackages(this.root))];
  }

  private recordApproval(tools: readonly ToolId[]): void {
    const { approvedTools } = readState(this.deps.home);
    updateState(this.deps.home, { approvedTools: [...new Set([...approvedTools, ...tools])].sort() });
  }

  /** 足りない道具が承認されているかを見る。未承認なら承認の文を 1 回だけ出す。 */
  private approved(): boolean {
    const missing = this.missingTools();
    const state = readState(this.deps.home);
    if (this.options.approveTools && !this.options.checkOnly) {
      this.recordApproval(missing);
      return true;
    }
    if (missing.every((tool) => state.approvedTools.includes(tool))) return true;
    if (!this.consentShown) {
      this.consentShown = true;
      this.notes.push(`本人に示す承認の文:\n${renderConsent(missing, this.context.kind === "existing")}`);
    }
    return false;
  }

  private async checkBun(): Promise<Check> {
    if (compareVersions(this.deps.bunVersion, BUN_VERSION) >= 0) return pass(this.deps.bunVersion);
    const need = `${this.deps.bunVersion} は古い (${BUN_VERSION} 以上が要る)`;
    if (!this.approved()) return fail(`${need}。次に: 下の文を本人に示し、承認されたら --approve-tools を付ける`);
    if (this.options.checkOnly) return fail(`${need}。次に: 検査と修正の mode で doctor を打つ`);
    // Homebrew が管理する Bun を bun upgrade で替えると、Homebrew の記録とずれる。
    const command = this.deps.bunPath.includes("/Cellar/")
      ? ["brew", "upgrade", "bun"]
      : [this.deps.bunPath, "upgrade"];
    const upgraded = await this.deps.run(command, this.deps.home);
    const version = await this.deps.run([this.deps.bunPath, "--version"], this.deps.home);
    if (upgraded.code !== 0 || compareVersions(version.stdout.trim(), BUN_VERSION) < 0) {
      return fail(
        `${need}。${command.join(" ")} で新しくできなかった。次に: https://bun.com/docs/installation の手順で更新する`,
      );
    }
    this.bunVersion = version.stdout.trim();
    return pass(`${this.bunVersion} に更新した`);
  }

  private async checkClasp(): Promise<Check> {
    if (this.context.kind === "occupied") {
      const home = join(this.deps.home, "my-gas");
      return fail(
        `${this.context.root} にはほかの file があるので、作業 folder にしない。次に: 作業 folder を作る場所を本人に選んでもらい、--workspace <path> を付ける (候補: ${home}、${join(this.context.root, "my-gas")})`,
      );
    }
    if (this.context.kind === "workspace" && this.options.checkOnly === false) this.syncWorkspace(this.context.root);
    if (this.root && missingPackages(this.root).length === 0) return pass(`${CLASP_VERSION} (作業 folder の中)`);
    if (this.root && isFromNewerPlugin(this.root)) {
      return fail(
        "この作業 folder は、今より新しい版の plugin で更新されていて、道具の版が違う。次に: plugin を新しい版に更新してから、同じ command を打つ",
      );
    }
    const need = this.root
      ? "作業 folder に、固定した版の道具が揃っていない"
      : "作業 folder がまだ無く、clasp が入っていない";
    if (!this.approved()) return fail(`${need}。次に: 下の文を本人に示し、承認されたら --approve-tools を付ける`);
    if (this.options.checkOnly) return fail(`${need}。次に: 検査と修正の mode で doctor を打つ`);
    const root = this.context.root;
    if (this.context.kind === "empty") {
      this.notes.push(...createWorkspace(root));
      if (this.options.claudeMd === "append") this.syncClaudeMd(root);
      this.context = { kind: "workspace", root };
    }
    const installed = await this.deps.run([this.deps.bunPath, "install"], root);
    if (installed.code !== 0 || missingPackages(root).length > 0) {
      return fail("道具を npm から入れられなかった。次に: network を確かめ、時間を置いて同じ command を打つ");
    }
    return pass(`${CLASP_VERSION} を ${root} に入れた`);
  }

  private syncWorkspace(root: string): void {
    this.notes.push(...updateWorkspace(root));
    this.syncClaudeMd(root);
  }

  private syncClaudeMd(root: string): void {
    const note = updateClaudeMd(root, this.options.claudeMd);
    if (note) this.notes.push(note);
  }

  private async checkLogin(): Promise<Check> {
    if (this.context.kind === "existing" && !this.approved()) {
      return fail("clasp を動かす承認がまだ無い。次に: 下の文を本人に示し、承認されたら --approve-tools を付ける");
    }
    const clasp = this.deps.clasp(this.root);
    const cwd = this.context.root;
    const before = await this.readLogin(clasp, cwd);
    if (this.options.checkOnly || (before.status === "pass" && !this.options.creds)) return before;
    const saved = readState(this.deps.home).credsPath;
    const creds = this.options.creds
      ? resolve(this.deps.cwd, this.options.creds.replace(/^~(?=\/)/, this.deps.home))
      : saved;
    if (!creds || !existsSync(creds)) {
      if (this.options.creds) return fail(`OAuth client の JSON が無い: ${creds}。次に: 保存した場所を確かめる`);
      await this.deps.openUrl(PERSONAL_CLIENT_URL);
      return fail(
        `${before.message}\n${CLIENT_STEPS}\n5. path を受け取ったら --creds <path> を付けて同じ command を打つ`,
      );
    }
    this.deps.log("wait login: browser で Google の login と許可が終わるのを待っている");
    const result = await clasp(["login", "--creds", creds], {
      cwd,
      timeoutMs: 540_000,
      onLine: (line) => {
        const url = line.match(/https:\/\/accounts\.google\.com\/\S+/)?.[0];
        if (url) this.deps.log(`browser が開かない時に開く URL: ${url}`);
      },
    });
    if (result.code !== 0) return fail(explainClaspError(`${result.stdout}\n${result.stderr}`, "login").message);
    const after = await this.readLogin(clasp, cwd);
    if (after.status === "pass") updateState(this.deps.home, { credsPath: creds });
    return after;
  }

  private async readLogin(clasp: ClaspRunner, cwd: string): Promise<Check> {
    const result = await clasp(["show-authorized-user", "--json"], { cwd });
    let user: unknown;
    try {
      user = JSON.parse(result.stdout);
    } catch {
      return fail(explainClaspError(`${result.stdout}\n${result.stderr}`).message);
    }
    if (!isRecord(user) || user.loggedIn !== true) {
      return fail("Google に login していない。次に: 自分の OAuth client を作り、login する");
    }
    if (user.clientType !== "user-provided") {
      return fail(
        "clasp に付属の OAuth client で login している。この client は 2027-03-01 に使えなくなる。次に: 自分の OAuth client を作り、login し直す",
      );
    }
    if (typeof user.email !== "string" || user.email === "") {
      return fail(
        "login の期限が切れているか、取り消されている。次に: network を確かめ、作成済みの OAuth client で login し直す",
      );
    }
    return pass(`${user.email} (違うアカウントを使う時は、--creds <path> を付けて login し直す)`);
  }

  private async checkApi(): Promise<Check> {
    const clasp = this.deps.clasp(this.root);
    const cwd = this.context.root;
    const listed = await clasp(["list-scripts", "--json"], { cwd });
    if (listed.code !== 0) return fail(explainClaspError(`${listed.stdout}\n${listed.stderr}`).message);
    // 一覧は Drive API で取るので、Apps Script API の設定は、手元の GAS があればそれを読んで確かめる。
    const service = this.root ? listServiceDirs(this.root)[0] : undefined;
    const target = this.root && service ? join(this.root, "apps", service) : cwd;
    if (!readClaspConfig(target)?.scriptId) {
      return pass(
        `login を使って GAS の一覧を読めた。Apps Script API の設定は GAS を作る時に確かめる (${API_SETTINGS_URL})`,
      );
    }
    const versions = await clasp(["list-versions", "--json"], { cwd: target });
    if (versions.code !== 0) {
      const error = explainClaspError(`${versions.stdout}\n${versions.stderr}`);
      if (error.kind !== "script-id" && error.kind !== "permission") return fail(error.message);
    }
    return pass("有効である");
  }

  private async checkProject(): Promise<Check> {
    const root = this.root;
    if (!root) return fail("作業 folder が無い。次に: 検査と修正の mode で doctor を打つ");
    const ids = listServiceDirs(root);
    if (ids.length === 0 && this.options.forPage) {
      return skip("サービスはまだ無い。登録した page の表と GAS は build-page が作るので、ここでは作らない");
    }
    if (ids.length === 0 || this.options.create) {
      if (this.options.checkOnly) return fail("サービスがまだ無い。次に: 検査と修正の mode で doctor を打つ");
      if (!this.options.create) {
        return fail(
          "サービスがまだ無い。次に: 新しく作るか、今ある GAS を取り込むかを本人に選んでもらい、--new か --clone <scriptId> に --id・--name・--purpose を付ける",
        );
      }
      const { id, name, source } = this.options.create;
      if (ids.includes(id)) {
        // 途中で止まった依頼の打ち直しは続ける。同じ id の別の物なら、今のサービスに push しないように止める。
        const row = readRows(root).find((service) => service.id === id);
        if (
          row &&
          (row.name !== name || (source.kind === "clone" && parseScriptId(source.scriptId) !== row.scriptId))
        ) {
          return fail(
            `「${id}」は、サービス「${row.name}」(${row.purpose}) が使っている。次に: 新しく作るなら別の --id を付ける。今のサービスを直すなら --service ${id} を付ける`,
          );
        }
      } else {
        try {
          const service = await createService(root, this.options.create, {
            clasp: this.deps.clasp(root),
            now: this.deps.now,
            timeZone: this.deps.timeZone,
          });
          ids.push(service.id);
        } catch (error) {
          if (error instanceof ServiceError || error instanceof LedgerError) return fail(error.message);
          throw error;
        }
        const installed = await this.deps.run([this.deps.bunPath, "install"], root);
        if (installed.code !== 0)
          return fail("サービスは作れたが、道具の記録を更新できなかった。次に: network を確かめ、同じ command を打つ");
      }
    }
    const problems = this.targets(ids).flatMap((id) =>
      id.missing
        ? [`「${id.id}」というサービスは無い`]
        : findLedgerProblems(root, id.id).map((text) => `${id.id}: ${text}`),
    );
    if (problems.length > 0) return fail(`${problems.join("。")}。次に: 示した file を確かめる`);
    return pass(
      `${root} のサービス: ${this.targets(ids)
        .map((id) => id.id)
        .join(", ")}`,
    );
  }

  private targets(ids: readonly string[]): { id: string; missing: boolean }[] {
    const wanted = this.options.service ?? this.options.create?.id;
    if (wanted) return [{ id: wanted, missing: !ids.includes(wanted) }];
    const recorded = this.root ? readRows(this.root).map((service) => service.id) : [];
    return [...new Set([...ids, ...recorded])].map((id) => ({ id, missing: false }));
  }

  private async checkBuild(): Promise<Check> {
    const root = this.root;
    if (!root) return skip("作業 folder が無い");
    const problems: string[] = [];
    const ids = this.targets(listServiceDirs(root)).map(({ id }) => id);
    if (ids.length === 0) return skip("サービスがまだ無い");
    for (const id of ids) {
      const dir = join(root, "apps", id);
      const config = readClaspConfig(dir);
      if (config && config.rootDir !== BUILD_DIR) {
        if (this.options.checkOnly || !this.options.approveRootDir) {
          problems.push(
            `${id}: .clasp.json の rootDir が ${config.rootDir ?? "未設定"} で、build の出力の ${BUILD_DIR} と違う。次に: 書き換えてよいかを本人に尋ね、承認されたら --approve-root-dir を付ける`,
          );
          continue;
        }
        this.fixRootDir(dir);
      }
      const temporary = mkdtempSync(join(realpathSync(tmpdir()), "gas-clasp-build-"));
      try {
        await buildService(dir, join(temporary, BUILD_DIR));
      } catch (error) {
        if (!(error instanceof BuildError)) throw error;
        problems.push(`${id}: ${error.message}。次に: 示した所の code を直す`);
      } finally {
        rmSync(temporary, { recursive: true, force: true });
      }
    }
    if (problems.length > 0) return fail(problems.join("\n"));
    if (ids.every((id) => isPlainJs(join(root, "apps", id)))) return skip("JavaScript のサービスなので build しない");
    return pass("すべて build できる");
  }

  private fixRootDir(dir: string): void {
    const path = join(dir, ".clasp.json");
    const value: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (isRecord(value)) writeFileAtomic(path, `${JSON.stringify({ ...value, rootDir: BUILD_DIR }, null, 2)}\n`);
  }

  /** 環境構築の完了を、最初の push の成功で確かめる (FR-021)。すでに push したサービスがあれば何もしない。 */
  private async firstPush(): Promise<Check | null> {
    const root = this.root;
    if (!root) return null;
    const ids = listServiceDirs(root);
    const pushed = (id: string) => existsSync(pushRecordPath(join(root, "apps", id)));
    const target = this.options.create?.id ?? this.options.service ?? (ids.some(pushed) ? null : ids[0]);
    if (!target || pushed(target)) return null;
    if (existsSync(join(root, "apps", target, "src", "original")) && !this.options.approvePush) {
      return fail(
        `${target}: 今ある GAS を取り込んだので、まだ push していない。次に: 同じ code を書き戻してよいかを本人に尋ね、承認されたら --approve-push を付ける`,
      );
    }
    const lines: string[] = [];
    const code = await pushService(root, target, {
      clasp: this.deps.clasp(root),
      now: this.deps.now,
      log: (line) => lines.push(line),
    });
    if (code !== 0) return fail(lines.join("\n"));
    const scriptId = readClaspConfig(join(root, "apps", target))?.scriptId ?? "";
    return pass(`${lines.join("\n")}。画面: https://script.google.com/d/${scriptId}/edit`);
  }

  private logSummary(): void {
    const root = this.root;
    if (!root) {
      this.deps.log(
        `使う道具: Bun ${this.bunVersion}, @google/clasp ${CLASP_VERSION} (clasp は project に入れず、bun x で動かす)`,
      );
      return;
    }
    const versions = TOOLS.flatMap((tool) =>
      tool.packages.map((name) => `${name} ${installedVersion(root, name) ?? "なし"}`),
    );
    this.deps.log(`入っている道具: Bun ${this.bunVersion}, ${versions.join(", ")} (作業 folder: ${basename(root)})`);
  }
}

/** 台帳の行。読めない時は空にする。理由は folder の側の検査が示す。 */
function readRows(root: string): readonly Service[] {
  try {
    return readLedger(root).services;
  } catch (error) {
    if (!(error instanceof LedgerError)) throw error;
    return [];
  }
}

/** 段の結果を順に出し、fail が無ければ 0、あれば 1 を返す。 */
export async function runDoctor(options: DoctorOptions, deps: DoctorDeps): Promise<number> {
  if (deps.platform !== "darwin") {
    deps.log("この版の gas-clasp は macOS だけに対応している。この端末は何も変えていない。");
    deps.log(`clasp の login を自分の OAuth client に移す手順: ${MIGRATION_URL}`);
    return 1;
  }
  const results = await new Doctor(options, deps).run();
  return results.some((result) => result.status === "fail") ? 1 : 0;
}
