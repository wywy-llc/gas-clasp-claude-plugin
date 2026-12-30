// 共有 GAS ライブラリの写しの読取り・検査・期限 (FR-060・FR-062・FR-063)。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../templates/workspace/tools/ledger.ts";
import { parseScriptId } from "../shared/script-id.ts";
import { PLUGIN_ROOT } from "../shared/versions.ts";

export const REGISTRY_SCHEMA = 1;
export const VALID_DAYS = 180;
export const REGISTRY_PATH = join(PLUGIN_ROOT, "libraries", "tested-gas-libraries.json");
export const SOURCE_PATH = join(PLUGIN_ROOT, "libraries", "source.json");

export interface TestedLibrary {
  readonly id: string;
  readonly name: string;
  readonly scriptId: string;
  readonly userSymbol: string;
  readonly summary: string;
  readonly useCases: readonly string[];
  readonly typesPackage: string | null;
  readonly docsUrl: string;
  readonly repositoryUrl: string;
  readonly license: string;
  readonly setup: "none" | "script-properties" | "oauth";
  readonly verified: {
    readonly libraryVersion: string;
    readonly verifiedOn: string;
    readonly pluginVersion: string;
    readonly claspVersion: string;
    readonly runFunction: string;
    readonly runScope: "full" | "partial";
  };
}

/** 一覧の形が違う時の error。problems に、直す所をすべて持つ。 */
export class RegistryError extends Error {
  override readonly name = "RegistryError";
  constructor(readonly problems: readonly string[]) {
    super(problems.join("\n"));
  }
}

const TEXT_KEYS = ["id", "name", "scriptId", "userSymbol", "summary", "docsUrl", "repositoryUrl", "license"] as const;
const VERIFIED_KEYS = ["libraryVersion", "verifiedOn", "pluginVersion", "claspVersion", "runFunction"] as const;

const filled = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

/** YYYY-MM-DD を UTC の日数に直す。無い日付なら null。 */
export function dayNumber(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const time = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date ? null : time / 86_400_000;
}

function rowProblems(row: unknown, index: number): string[] {
  if (!isRecord(row)) return [`${index + 1} 件目が object でない`];
  const where = filled(row.id) ? row.id : `${index + 1} 件目`;
  const problems = TEXT_KEYS.filter((key) => !filled(row[key])).map((key) => `${where}: ${key} が無い`);
  if (filled(row.scriptId) && parseScriptId(row.scriptId) !== row.scriptId)
    problems.push(`${where}: scriptId の形が違う`);
  if (!Array.isArray(row.useCases) || row.useCases.length === 0 || !row.useCases.every(filled)) {
    problems.push(`${where}: useCases が無い`);
  }
  if (row.typesPackage !== null && !filled(row.typesPackage)) problems.push(`${where}: typesPackage が無い`);
  if (row.setup !== "none" && row.setup !== "script-properties" && row.setup !== "oauth") {
    problems.push(`${where}: setup の値が違う`);
  }
  const verified = row.verified;
  if (!isRecord(verified)) return [...problems, `${where}: 動作を確かめた証拠 (verified) が無い`];
  for (const key of VERIFIED_KEYS) if (!filled(verified[key])) problems.push(`${where}: verified.${key} が無い`);
  if (filled(verified.libraryVersion) && !/^[1-9]\d*$/.test(verified.libraryVersion)) {
    problems.push(`${where}: verified.libraryVersion が整数でない`);
  }
  if (filled(verified.verifiedOn) && dayNumber(verified.verifiedOn) === null) {
    problems.push(`${where}: verified.verifiedOn が日付でない`);
  }
  if (verified.runScope !== "full" && verified.runScope !== "partial")
    problems.push(`${where}: verified.runScope の値が違う`);
  return problems;
}

export function parseRegistry(source: string): TestedLibrary[] {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new RegistryError(["tested-gas-libraries.json が JSON として読めない"]);
  }
  if (!isRecord(value) || value.schemaVersion !== REGISTRY_SCHEMA || !Array.isArray(value.libraries)) {
    throw new RegistryError([`schemaVersion ${REGISTRY_SCHEMA} と libraries が要る`]);
  }
  const rows: unknown[] = value.libraries;
  const problems = rows.flatMap(rowProblems);
  for (const key of ["id", "scriptId"]) {
    const values = rows.filter(isRecord).map((row) => row[key]);
    for (const [index, item] of values.entries()) {
      if (filled(item) && values.indexOf(item) !== index) problems.push(`${key} が重複している: ${item}`);
    }
  }
  if (problems.length > 0) throw new RegistryError(problems);
  // 全 key の形は、上の rowProblems で確かめてある。
  return rows as TestedLibrary[];
}

/** 期限内か。verifiedOn から 180 日目までを期限内とし、先の日付は信用しない (時差の 1 日は許す)。 */
export function isUsable(library: TestedLibrary, today: string): boolean {
  const verified = dayNumber(library.verified.verifiedOn);
  const now = dayNumber(today);
  if (verified === null || now === null) return false;
  return now - verified <= VALID_DAYS && now - verified >= -1;
}

export function readRegistry(path: string = REGISTRY_PATH): TestedLibrary[] {
  return parseRegistry(readFileSync(path, "utf8"));
}
