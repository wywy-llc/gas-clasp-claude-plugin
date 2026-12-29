// 共有 GAS ライブラリの写しを、repo の最新の tag から取り込む (FR-069)。使い方: bun scripts/import-registry.ts [--summary <file>]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  parseRegistry,
  REGISTRY_PATH,
  REGISTRY_SCHEMA,
  SOURCE_PATH,
  type TestedLibrary,
} from "../plugins/gas-clasp/src/library/registry.ts";
import { PLUGIN_ROOT } from "../plugins/gas-clasp/src/shared/versions.ts";
import { sha256 } from "../plugins/gas-clasp/src/workspace/claude-md.ts";
import { isRecord } from "../plugins/gas-clasp/templates/workspace/tools/ledger.ts";

export interface RegistrySource {
  readonly repository: string;
  readonly tag: string | null;
  readonly commit: string | null;
  readonly sha256: string;
}
export interface Tag {
  readonly name: string;
  readonly commit: string;
}

export function parseSource(text: string): RegistrySource {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || typeof value.repository !== "string" || typeof value.sha256 !== "string") {
    throw new Error("source.json の形が違う");
  }
  return {
    repository: value.repository,
    tag: typeof value.tag === "string" ? value.tag : null,
    commit: typeof value.commit === "string" ? value.commit : null,
    sha256: value.sha256,
  };
}

function serial(tag: string | null, schemaVersion: number): number {
  const match = tag?.match(/^v(\d+)\.(\d+)$/);
  return match && Number(match[1]) === schemaVersion ? Number(match[2]) : -1;
}

/** 読める schemaVersion の最新の tag。取り込んだ tag より新しくなければ null。 */
export function pickTag(
  tags: readonly Tag[],
  current: string | null,
  schemaVersion: number = REGISTRY_SCHEMA,
): Tag | null {
  const newest = tags
    .filter((tag) => serial(tag.name, schemaVersion) >= 0)
    .sort((a, b) => serial(b.name, schemaVersion) - serial(a.name, schemaVersion))[0];
  return newest && serial(newest.name, schemaVersion) > serial(current, schemaVersion) ? newest : null;
}

export function summarize(before: readonly TestedLibrary[], after: readonly TestedLibrary[]): string {
  const old = new Map(before.map((row) => [row.id, row]));
  const next = new Map(after.map((row) => [row.id, row]));
  const describe = (row: TestedLibrary) =>
    `${row.name} (版 ${row.verified.libraryVersion}、確認日 ${row.verified.verifiedOn})`;
  const sections: readonly (readonly [string, readonly TestedLibrary[]])[] = [
    ["増えた行", after.filter((row) => !old.has(row.id))],
    ["変わった行", after.filter((row) => old.has(row.id) && JSON.stringify(old.get(row.id)) !== JSON.stringify(row))],
    ["外れた行", before.filter((row) => !next.has(row.id))],
  ];
  return sections
    .map(([title, rows]) => `### ${title}\n\n${rows.map((row) => `- ${describe(row)}`).join("\n") || "- なし"}`)
    .join("\n\n");
}

export function bumpPatch(version: string): string {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) throw new Error(`版の形が違う: ${version}`);
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

async function request(url: string): Promise<Response> {
  const token = process.env.GITHUB_TOKEN;
  return fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(30_000),
  });
}

async function main(argv: readonly string[]): Promise<number> {
  const source = parseSource(readFileSync(SOURCE_PATH, "utf8"));
  const response = await request(`https://api.github.com/repos/${source.repository}/tags?per_page=100`);
  if (response.status === 404) {
    console.log(`${source.repository} がまだ無いので、取り込まない`);
    return 0;
  }
  if (!response.ok) throw new Error(`tag の一覧を読めない: HTTP ${response.status}`);
  const body: unknown = await response.json();
  const tags = (Array.isArray(body) ? body : []).filter(isRecord).flatMap((row) => {
    const commit = isRecord(row.commit) ? row.commit.sha : null;
    return typeof row.name === "string" && typeof commit === "string" ? [{ name: row.name, commit }] : [];
  });
  const tag = pickTag(tags, source.tag);
  if (!tag) {
    console.log("新しい tag は無い");
    return 0;
  }
  const file = await request(
    `https://raw.githubusercontent.com/${source.repository}/${tag.commit}/tested-gas-libraries.json`,
  );
  if (!file.ok) throw new Error(`tested-gas-libraries.json を読めない: HTTP ${file.status}`);
  const text = await file.text();
  const after = parseRegistry(text);
  const before = parseRegistry(readFileSync(REGISTRY_PATH, "utf8"));
  const pluginPath = join(PLUGIN_ROOT, ".claude-plugin", "plugin.json");
  const plugin: unknown = JSON.parse(readFileSync(pluginPath, "utf8"));
  if (!isRecord(plugin) || typeof plugin.version !== "string") throw new Error("plugin.json に version が無い");
  writeFileSync(REGISTRY_PATH, text);
  writeFileSync(
    SOURCE_PATH,
    `${JSON.stringify({ repository: source.repository, tag: tag.name, commit: tag.commit, sha256: sha256(text) }, null, 2)}\n`,
  );
  writeFileSync(pluginPath, `${JSON.stringify({ ...plugin, version: bumpPatch(plugin.version) }, null, 2)}\n`);
  const summary = `共有 GAS ライブラリの写しを ${source.repository} の ${tag.name} (${tag.commit}) に替える。\n\n${summarize(before, after)}\n`;
  const output = argv[0] === "--summary" ? argv[1] : undefined;
  if (output) writeFileSync(output, summary);
  console.log(summary);
  return 0;
}

if (import.meta.main && existsSync(SOURCE_PATH)) process.exitCode = await main(process.argv.slice(2));
