// 作業 folder の台帳 (services.json) と、push 先の照合。plugin の script もこの file を使う。
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

export interface Spreadsheet {
  readonly name: string;
  readonly url: string;
  readonly use: "production" | "test";
}
export interface WebApp {
  readonly deploymentId: string;
  readonly url: string;
  readonly access: string;
  readonly executeAs: string;
}
export interface Trigger {
  readonly function: string;
  readonly when: string;
  readonly owner: string;
}
export interface Service {
  readonly id: string;
  readonly name: string;
  readonly purpose: string;
  readonly scriptId: string;
  readonly spreadsheets: readonly Spreadsheet[];
  readonly webApp: WebApp | null;
  readonly triggers: readonly Trigger[];
  readonly recordedOn: string;
}
export interface Ledger {
  readonly schemaVersion: 1;
  readonly services: readonly Service[];
}
export interface ClaspConfig {
  readonly scriptId: string;
  readonly rootDir: string | null;
  readonly parentId: string | null;
}

/** 台帳か .clasp.json の形が違う時の error。 */
export class LedgerError extends Error {
  override readonly name = "LedgerError";
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(row: Record<string, unknown>, key: string, where: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new LedgerError(`${where} の ${key} が文字列でない`);
  return value;
}

function list(row: Record<string, unknown>, key: string, where: string): Record<string, unknown>[] {
  const value = row[key];
  if (!Array.isArray(value) || !value.every(isRecord)) {
    throw new LedgerError(`${where} の ${key} が object の配列でない`);
  }
  return value;
}

function parseService(row: unknown, index: number): Service {
  const where = `services.json の ${index + 1} 件目`;
  if (!isRecord(row)) throw new LedgerError(`${where} が object でない`);
  const web = row.webApp;
  if (web !== null && !isRecord(web)) throw new LedgerError(`${where} の webApp の形が違う`);
  return {
    id: text(row, "id", where),
    name: text(row, "name", where),
    purpose: text(row, "purpose", where),
    scriptId: text(row, "scriptId", where),
    spreadsheets: list(row, "spreadsheets", where).map((sheet) => {
      const use = text(sheet, "use", where);
      if (use !== "production" && use !== "test") {
        throw new LedgerError(`${where} の use は production か test にする`);
      }
      return { name: text(sheet, "name", where), url: text(sheet, "url", where), use };
    }),
    webApp:
      web === null
        ? null
        : {
            deploymentId: text(web, "deploymentId", where),
            url: text(web, "url", where),
            access: text(web, "access", where),
            executeAs: text(web, "executeAs", where),
          },
    triggers: list(row, "triggers", where).map((trigger) => ({
      function: text(trigger, "function", where),
      when: text(trigger, "when", where),
      owner: text(trigger, "owner", where),
    })),
    recordedOn: text(row, "recordedOn", where),
  };
}

export function parseLedger(source: string): Ledger {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new LedgerError("services.json が JSON として読めない");
  }
  if (!isRecord(value) || value.schemaVersion !== 1 || !Array.isArray(value.services)) {
    throw new LedgerError("services.json の形が違う (schemaVersion 1 と services が要る)");
  }
  return { schemaVersion: 1, services: value.services.map(parseService) };
}

export function readLedger(root: string): Ledger {
  const path = join(root, "services.json");
  if (!existsSync(path)) throw new LedgerError("services.json が無い");
  return parseLedger(readFileSync(path, "utf8"));
}

/** 認証情報に見える値の pattern。台帳に書かず、出力からも消す (NR-001・NR-013)。 */
const SECRET =
  /ya29\.[\w.-]+|GOCSPX-[\w-]+|AIza[\w-]{30,}|\b1\/\/[\w-]{20,}|\bsk-[\w-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;

export function hasSecret(value: string): boolean {
  return SECRET.test(value);
}

export function redact(value: string): string {
  return value
    .replace(new RegExp(SECRET.source, "g"), "[伏せた値]")
    .replace(/("?(?:client_secret|refresh_token|access_token|id_token)"?\s*[:=]\s*)"?[^"\s,}]+"?/gi, "$1[伏せた値]");
}

/** 書きかけの file を残さないよう、同じ folder の一時 file を rename で置く。 */
export function writeFileAtomic(path: string, content: string): void {
  const temporary = `${path}.tmp-${process.pid}`;
  writeFileSync(temporary, content);
  renameSync(temporary, path);
}

export function writeLedger(root: string, ledger: Ledger): void {
  const content = `${JSON.stringify(ledger, null, 2)}\n`;
  if (hasSecret(content)) {
    throw new LedgerError("台帳に API キーか token に見える値がある。値を除いてから記録する");
  }
  writeFileAtomic(join(root, "services.json"), content);
}

/** 本 plugin が作った作業 folder の印 (gasClasp.template) を、親へ辿って探す。 */
export function findWorkspaceRoot(from: string): string | null {
  let current = resolve(from);
  while (true) {
    const path = join(current, "package.json");
    if (existsSync(path)) {
      try {
        const value: unknown = JSON.parse(readFileSync(path, "utf8"));
        if (isRecord(value) && isRecord(value.gasClasp) && typeof value.gasClasp.template === "string") {
          return current;
        }
      } catch {
        // 壊れた package.json は印の無い folder として扱い、親を見る。
      }
    }
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

/** 作業 folder の中の path から、サービスの id を返す。サービスの外なら null。 */
export function serviceIdOf(root: string, path: string): string | null {
  const parts = relative(resolve(root), resolve(path)).split(sep);
  return parts[0] === "apps" && parts[1] ? parts[1] : null;
}

export function listServiceDirs(root: string): string[] {
  const apps = join(root, "apps");
  if (!existsSync(apps)) return [];
  return readdirSync(apps, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();
}

export function readClaspConfig(serviceDir: string): ClaspConfig | null {
  const path = join(serviceDir, ".clasp.json");
  if (!existsSync(path)) return null;
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new LedgerError(".clasp.json が JSON として読めない");
  }
  if (!isRecord(value) || typeof value.scriptId !== "string" || value.scriptId === "") {
    throw new LedgerError(".clasp.json に scriptId が無い");
  }
  const parent = Array.isArray(value.parentId) ? value.parentId[0] : value.parentId;
  return {
    scriptId: value.scriptId,
    rootDir: typeof value.rootDir === "string" ? value.rootDir : null,
    parentId: typeof parent === "string" ? parent : null,
  };
}

const REPAIR = "gas-clasp plugin の workspace repair で、台帳を作り直す案を出す";

/** サービスの .clasp.json と台帳を照合し、食い違いを文で返す。空なら一致している (FR-095)。 */
export function findLedgerProblems(root: string, id: string): string[] {
  let config: ClaspConfig | null;
  let ledger: Ledger;
  try {
    config = readClaspConfig(join(root, "apps", id));
    ledger = readLedger(root);
  } catch (error) {
    if (error instanceof LedgerError) return [`${error.message}。${REPAIR}`];
    throw error;
  }
  if (!config) return [`apps/${id}/.clasp.json が無い`];
  const problems: string[] = [];
  const row = ledger.services.find((service) => service.id === id);
  if (!row) {
    problems.push(`台帳に ${id} の行が無い。${REPAIR}`);
  } else if (row.scriptId !== config.scriptId) {
    problems.push(`「${row.name}」の .clasp.json の scriptId が、台帳の行と違う`);
  }
  for (const other of ledger.services) {
    if (other.id !== id && other.scriptId === config.scriptId) {
      problems.push(`.clasp.json の scriptId が、別のサービス「${other.name}」のものである`);
    }
  }
  for (const other of listServiceDirs(root)) {
    if (other === id) continue;
    try {
      if (readClaspConfig(join(root, "apps", other))?.scriptId === config.scriptId) {
        problems.push(`apps/${other} も同じ scriptId を指している`);
      }
    } catch (error) {
      // ほかのサービスの .clasp.json が壊れていても、頼まれたサービスの照合は続ける。
      if (!(error instanceof LedgerError)) throw error;
    }
  }
  return [...new Set(problems)];
}
