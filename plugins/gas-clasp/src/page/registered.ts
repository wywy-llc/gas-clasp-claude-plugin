// 登録した page の一覧の読取りと検査 (FR-080・FR-086)。
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { isRecord } from "../../templates/workspace/tools/ledger.ts";
import { dayNumber } from "../library/registry.ts";
import { PLUGIN_ROOT } from "../shared/versions.ts";

export const PAGES_SCHEMA = 1;
export const REGISTERED_PATH = join(PLUGIN_ROOT, "pages", "registered.json");

export type FileRole = "code" | "sample" | "manifest";
export interface PageFile {
  readonly path: string;
  readonly role: FileRole;
  readonly sha256: string;
}
export interface RegisteredPage {
  readonly id: string;
  readonly url: string;
  readonly title: string;
  readonly recipeSha256: string;
  readonly source: {
    readonly repositoryUrl: string;
    readonly commit: string;
    readonly license: string;
    readonly files: readonly PageFile[];
  };
  readonly configurable: readonly string[];
  readonly sampleFunction: string | null;
  readonly destinations: readonly { readonly urlPrefix: string; readonly service: string; readonly sends: string }[];
  readonly secrets: readonly { readonly property: string; readonly obtainUrl: string }[];
  readonly verified: {
    readonly verifiedOn: string;
    readonly pluginVersion: string;
    readonly claspVersion: string;
    readonly runFunction: string;
  };
}

/** 一覧の形が違う時の error。problems に、直す所をすべて持つ。 */
export class RegisteredError extends Error {
  override readonly name = "RegisteredError";
  constructor(readonly problems: readonly string[]) {
    super(problems.join("\n"));
  }
}

const filled = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const matches = (value: unknown, pattern: RegExp) => typeof value === "string" && pattern.test(value);
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** query と fragment を除いた URL。https でないか、認証情報を含む URL は null。 */
export function normalizePageUrl(input: string): string | null {
  const url = URL.parse(input);
  if (url?.protocol !== "https:" || url.username || url.password) return null;
  url.search = "";
  url.hash = "";
  return url.href;
}

function isHttps(value: unknown): value is string {
  return typeof value === "string" && URL.parse(value)?.protocol === "https:";
}

/** GAS の urlFetchWhitelist に書ける形か。host の後の / が無いと、別の host まで許すおそれがある。 */
function isUrlPrefix(value: unknown): boolean {
  return isHttps(value) && !value.includes("*") && normalizePageUrl(value) === value;
}

function fileProblems(files: unknown): string[] {
  if (!Array.isArray(files) || !files.every(isRecord)) return ["source.files が無い"];
  const problems = files.flatMap((file) => {
    const path = file.path;
    const inside =
      filled(path) && !path.includes("\\") && posix.normalize(path) === path && !/^(\/|\.\.(\/|$))/.test(path);
    return [
      ...(inside ? [] : [`source.files の path が違う: ${String(path)}`]),
      ...(file.role === "code" || file.role === "sample" || file.role === "manifest"
        ? []
        : ["source.files の role が違う"]),
      ...(file.role === "manifest" || matches(path, /\.(js|gs|html)$/)
        ? []
        : [`GAS に送れない種類の file: ${String(path)}`]),
      ...(matches(file.sha256, SHA256) ? [] : [`source.files の sha256 が違う: ${String(path)}`]),
    ];
  });
  if (!files.some((file) => file.role === "code")) problems.push("source.files に code が無い");
  if (new Set(files.map((file) => file.path)).size !== files.length)
    problems.push("source.files の path が重複している");
  if (files.filter((file) => file.role === "manifest").length > 1)
    problems.push("source.files の manifest が 2 つある");
  return problems;
}

function listOf(value: unknown, check: (row: Record<string, unknown>) => boolean): boolean {
  return Array.isArray(value) && value.every((row) => isRecord(row) && check(row));
}

export function pageProblems(row: unknown, verified: boolean = true): string[] {
  if (!isRecord(row)) return ["行が object でない"];
  const source = isRecord(row.source) ? row.source : {};
  const evidence = isRecord(row.verified) ? row.verified : null;
  const checks: readonly (readonly [boolean, string])[] = [
    [matches(row.id, /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/), "id が無いか、kebab-case でない"],
    [filled(row.url) && normalizePageUrl(row.url) === row.url, "url が、query と fragment の無い https の URL でない"],
    [filled(row.title), "title が無い"],
    [matches(row.recipeSha256, SHA256), "recipeSha256 が無い"],
    [
      matches(source.repositoryUrl, /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/),
      "source.repositoryUrl が GitHub の repo でない",
    ],
    [matches(source.commit, /^[0-9a-f]{40}$/), "source.commit が 40 桁の sha でない"],
    [filled(source.license), "source.license が無い"],
    [
      Array.isArray(row.configurable) && row.configurable.every((name) => matches(name, IDENTIFIER)),
      "configurable が名前の配列でない",
    ],
    [row.sampleFunction === null || matches(row.sampleFunction, IDENTIFIER), "sampleFunction が関数の名前でない"],
    [
      listOf(row.destinations, (item) => isUrlPrefix(item.urlPrefix) && filled(item.service) && filled(item.sends)),
      "destinations の形が違う",
    ],
    [
      listOf(
        row.secrets,
        (item) => matches(item.property, /^[\w.-]+$/) && isHttps(item.obtainUrl) && Object.keys(item).length === 2,
      ),
      "secrets には property と obtainUrl だけを書く",
    ],
    [
      !verified ||
        (evidence !== null &&
          filled(evidence.verifiedOn) &&
          dayNumber(evidence.verifiedOn) !== null &&
          filled(evidence.pluginVersion) &&
          filled(evidence.claspVersion) &&
          matches(evidence.runFunction, IDENTIFIER)),
      "動作を確かめた証拠 (verified) が無い",
    ],
  ];
  const where = filled(row.id) ? row.id : filled(row.url) ? row.url : "名前の無い行";
  return [...checks.filter(([ok]) => !ok).map(([, text]) => text), ...fileProblems(source.files)].map(
    (text) => `${where}: ${text}`,
  );
}

export function parseRegistered(text: string): RegisteredPage[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new RegisteredError(["registered.json が JSON として読めない"]);
  }
  if (!isRecord(value) || value.schemaVersion !== PAGES_SCHEMA || !Array.isArray(value.pages)) {
    throw new RegisteredError([`registered.json に schemaVersion ${PAGES_SCHEMA} と pages が要る`]);
  }
  const rows: unknown[] = value.pages;
  const problems = rows.flatMap((row) => pageProblems(row));
  for (const key of ["id", "url"]) {
    const values = rows.filter(isRecord).map((row) => row[key]);
    for (const [index, item] of values.entries()) {
      if (filled(item) && values.indexOf(item) !== index) problems.push(`${key} が重複している: ${item}`);
    }
  }
  if (problems.length > 0) throw new RegisteredError(problems);
  // 全 key の形は、上の pageProblems で確かめてある。
  return rows as RegisteredPage[];
}

export function readRegistered(path: string = REGISTERED_PATH): RegisteredPage[] {
  return parseRegistered(readFileSync(path, "utf8"));
}
