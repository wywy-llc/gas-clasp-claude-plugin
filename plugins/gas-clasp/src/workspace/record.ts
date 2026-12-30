// 台帳の一覧・記録・作り直し (FR-090・FR-096)。台帳は、この file と service.ts だけが書く。
import { existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import {
  findLedgerProblems,
  type Ledger,
  LedgerError,
  listServiceDirs,
  readClaspConfig,
  readLedger,
  type Service,
  type Spreadsheet,
  type Trigger,
  writeLedger,
} from "../../templates/workspace/tools/ledger.ts";
import { ServiceError, today } from "./service.ts";

export function replaceService(root: string, id: string, change: Partial<Service>, now: Date): Service {
  const ledger = readLedger(root);
  const row = ledger.services.find((service) => service.id === id);
  if (!row) throw new ServiceError(`台帳に ${id} の行が無い。次に: workspace repair を打つ`);
  const next: Service = { ...row, ...change, recordedOn: today(now) };
  writeLedger(root, { ...ledger, services: ledger.services.map((service) => (service.id === id ? next : service)) });
  return next;
}

export interface ServiceSummary extends Service {
  readonly folder: string;
  readonly editorUrl: string;
  readonly problems: readonly string[];
}

export function listServices(root: string): ServiceSummary[] {
  return readLedger(root).services.map((service) => ({
    ...service,
    folder: join(root, "apps", service.id),
    editorUrl: `https://script.google.com/d/${service.scriptId}/edit`,
    problems: findLedgerProblems(root, service.id),
  }));
}

export interface RecordChange {
  readonly name: string | null;
  readonly purpose: string | null;
  readonly sheet: Spreadsheet | null;
  /** 外す表の URL。 */
  readonly removeSheet: string | null;
  readonly trigger: Trigger | null;
  /** 外す trigger の関数の名前。 */
  readonly removeTrigger: string | null;
}

/** スプレッドシートの URL を、表の id だけを持つ形に揃える。違う形なら null。 */
export function sheetUrl(input: string): string | null {
  const id = /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([\w-]+)(?:[/?#]|$)/.exec(input)?.[1];
  return id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : null;
}

function requireSheetUrl(input: string): string {
  const url = sheetUrl(input);
  if (!url) throw new ServiceError(`スプレッドシートの URL の形が違う: ${input}`);
  return url;
}

export function recordService(root: string, id: string, change: RecordChange, now: Date): Service {
  const row = readLedger(root).services.find((service) => service.id === id);
  let spreadsheets = row?.spreadsheets ?? [];
  let triggers = row?.triggers ?? [];
  if (change.removeSheet) {
    const url = requireSheetUrl(change.removeSheet);
    spreadsheets = spreadsheets.filter((sheet) => sheet.url !== url);
  }
  if (change.sheet) {
    const sheet = { ...change.sheet, url: requireSheetUrl(change.sheet.url) };
    spreadsheets = [...spreadsheets.filter((old) => old.url !== sheet.url), sheet];
  }
  if (change.removeTrigger) triggers = triggers.filter((trigger) => trigger.function !== change.removeTrigger);
  if (change.trigger) {
    const trigger = change.trigger;
    triggers = [...triggers.filter((old) => old.function !== trigger.function || old.when !== trigger.when), trigger];
  }
  return replaceService(
    root,
    id,
    {
      spreadsheets,
      triggers,
      ...(change.name ? { name: change.name } : {}),
      ...(change.purpose ? { purpose: change.purpose } : {}),
    },
    now,
  );
}

export interface RepairAnswer {
  readonly id: string;
  readonly name: string | null;
  readonly purpose: string | null;
  readonly remove: boolean;
}

function readable(root: string): { ledger: Ledger; broken: string | null } {
  try {
    return { ledger: readLedger(root), broken: null };
  } catch (error) {
    if (!(error instanceof LedgerError)) throw error;
    return { ledger: { schemaVersion: 1, services: [] }, broken: error.message };
  }
}

function scriptIdOf(root: string, id: string): string | null {
  try {
    return readClaspConfig(join(root, "apps", id))?.scriptId ?? null;
  } catch (error) {
    if (!(error instanceof LedgerError)) throw error;
    return null;
  }
}

/** 台帳と apps/ の食い違いと、直し方の案。file は変えない。 */
export function planRepair(root: string): string[] {
  const { ledger, broken } = readable(root);
  const ids = listServiceDirs(root);
  const lines = broken ? [`${broken}。次の行を足すと、台帳を作り直す`] : [];
  const ask = "名前と目的を本人に尋ね、--service・--name・--purpose を付ける";
  for (const id of ids) {
    const scriptId = scriptIdOf(root, id);
    const row = ledger.services.find((service) => service.id === id);
    const twins = ids.filter((other) => other !== id && scriptId !== null && scriptIdOf(root, other) === scriptId);
    if (!scriptId) lines.push(`${id}: .clasp.json を読めない。GAS の画面のスクリプト ID を確かめて直す`);
    else if (twins.length > 0) {
      lines.push(`${id}: scriptId が ${twins.join("・")} と同じである。写した方の .clasp.json を元に戻す`);
    } else if (!row) lines.push(`${id}: 台帳に行が無い (scriptId ${scriptId})。${ask}`);
    else if (row.scriptId !== scriptId) {
      lines.push(
        `${id}: 台帳の scriptId は ${row.scriptId}、.clasp.json は ${scriptId}。GAS の画面で .clasp.json の方が正しいと確かめたら、--service ${id} を付ける`,
      );
    }
  }
  for (const row of ledger.services) {
    if (!ids.includes(row.id)) {
      lines.push(`${row.id}: folder が無い。行を外してよければ、--service ${row.id} --remove を付ける`);
    }
  }
  return lines;
}

/** 名指したサービス 1 つの行を、.clasp.json から書き直す。目的・表・trigger は推測しない。 */
export function applyRepair(root: string, answer: RepairAnswer, now: Date): string {
  const { ledger, broken } = readable(root);
  const others = ledger.services.filter((service) => service.id !== answer.id);
  const row = ledger.services.find((service) => service.id === answer.id);
  const exists = listServiceDirs(root).includes(answer.id);
  if (answer.remove) {
    if (exists) throw new ServiceError(`apps/${answer.id} があるので、行を外さなかった`);
    if (!row) throw new ServiceError(`台帳に ${answer.id} の行が無い`);
    writeLedger(root, { ...ledger, services: others });
    return `台帳から ${answer.id} の行を外した`;
  }
  const scriptId = scriptIdOf(root, answer.id);
  if (!exists || !scriptId) throw new ServiceError(`apps/${answer.id}/.clasp.json を読めない`);
  const twin = [
    ...others.filter((service) => service.scriptId === scriptId).map((service) => service.id),
    ...listServiceDirs(root).filter((id) => id !== answer.id && scriptIdOf(root, id) === scriptId),
  ][0];
  if (twin) throw new ServiceError(`scriptId が ${twin} と同じなので、行を書かなかった`);
  const name = answer.name ?? row?.name;
  const purpose = answer.purpose ?? row?.purpose;
  if (!name || !purpose) throw new ServiceError("名前 (--name) と目的 (--purpose) が要る");
  const base = row ?? { spreadsheets: [], webApp: null, triggers: [] };
  // 読めない台帳は、手で書いた項目を後から写せるように残す。
  const path = join(root, "services.json");
  if (broken && existsSync(path)) renameSync(path, `${path}.broken-${now.getTime()}`);
  // 別の GAS を指していた行の配備は、今の GAS のものではない。
  const webApp = row && row.scriptId === scriptId ? row.webApp : null;
  writeLedger(root, {
    schemaVersion: 1,
    services: [...others, { ...base, id: answer.id, name, purpose, scriptId, webApp, recordedOn: today(now) }],
  });
  return `台帳の ${answer.id} の行を書いた。表・trigger・Web サイトがあれば、workspace record と workspace deploy で足す`;
}
