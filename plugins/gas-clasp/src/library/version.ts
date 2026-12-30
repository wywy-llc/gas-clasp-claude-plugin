// library の版の解決 (FR-041)。版を推測しない。
import { type ClaspRunner, type ExplainedError, explainClaspError } from "../../templates/workspace/tools/clasp.ts";
import { isRecord } from "../../templates/workspace/tools/ledger.ts";
import type { TestedLibrary } from "./registry.ts";

export type VersionSource = "argument" | "tested" | "list-versions" | "docs";
export type VersionResult =
  | {
      readonly kind: "resolved";
      readonly version: string;
      readonly source: VersionSource;
      readonly note: string | null;
    }
  | { readonly kind: "none"; readonly message: string };

export type LatestVersion =
  | { readonly kind: "found"; readonly version: string }
  | { readonly kind: "empty" }
  | { readonly kind: "failed"; readonly error: ExplainedError };

export async function readLatestVersion(clasp: ClaspRunner, scriptId: string, cwd: string): Promise<LatestVersion> {
  const result = await clasp(["list-versions", scriptId, "--json"], { cwd });
  const failure = (): LatestVersion => ({
    kind: "failed",
    error: explainClaspError(`${result.stdout}\n${result.stderr}`),
  });
  if (result.code !== 0) return failure();
  let rows: unknown;
  try {
    rows = JSON.parse(result.stdout);
  } catch {
    return failure();
  }
  if (!Array.isArray(rows)) return failure();
  const versions = rows
    .filter(isRecord)
    .map((row) => row.versionNumber)
    .filter((value): value is number => typeof value === "number" && Number.isInteger(value) && value > 0);
  return versions.length === 0 ? { kind: "empty" } : { kind: "found", version: String(Math.max(...versions)) };
}

/** 資料の manifest の例から、同じ libraryId の "version" を読む。別の library の版は採らない。 */
export function versionFromDocs(text: string, scriptId: string): string | null {
  for (const match of text.replaceAll("&quot;", '"').matchAll(/\{[^{}]*\}/g)) {
    const block = match[0];
    if (!block.includes(scriptId)) continue;
    const version = block.match(/"version"\s*:\s*"([1-9]\d*)"/)?.[1];
    if (version) return version;
  }
  return null;
}

export interface VersionRequest {
  readonly scriptId: string;
  readonly version: string | null;
  readonly tested: TestedLibrary | null;
  readonly cwd: string;
  readonly readDocs: (() => Promise<string>) | null;
}

export async function resolveVersion(clasp: ClaspRunner, request: VersionRequest): Promise<VersionResult> {
  if (request.version !== null) {
    if (!/^[1-9]\d*$/.test(request.version)) {
      return { kind: "none", message: "版は整数で渡す (GitHub の release の v2.0.2 などは GAS の版ではない)" };
    }
    return { kind: "resolved", version: request.version, source: "argument", note: null };
  }
  if (request.tested) {
    return { kind: "resolved", version: request.tested.verified.libraryVersion, source: "tested", note: null };
  }
  const latest = await readLatestVersion(clasp, request.scriptId, request.cwd);
  if (latest.kind === "found")
    return { kind: "resolved", version: latest.version, source: "list-versions", note: null };
  if (latest.kind === "empty") {
    return {
      kind: "none",
      message:
        "この library には版が 1 つも無い。次に: library の持ち主に、版の作成を頼む (開発中の code を直接使う設定では代えない)",
    };
  }
  const share = "library を追加するにも閲覧の権限が要るので、持ち主に共有を頼む";
  if (request.readDocs) {
    const version = versionFromDocs(await request.readDocs(), request.scriptId);
    if (version) {
      return {
        kind: "resolved",
        version,
        source: "docs",
        note: `版の一覧を読めなかったので、資料の manifest の例の版 ${version} を採った。${share}`,
      };
    }
  }
  return {
    kind: "none",
    message: `版を決められない (${latest.error.message})。次に: GAS の画面の「ライブラリを追加」で scriptId を検索し、選べる版の番号を --version で渡す。${share}`,
  };
}
