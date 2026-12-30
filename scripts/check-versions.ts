// 固定する道具の版と plugin の版が揃っているかを調べる (FR-031)。使い方: bun scripts/check-versions.ts [--base <git の ref>]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  BUN_VERSION,
  CLASP_VERSION,
  compareVersions,
  PLUGIN_ROOT,
  readPluginVersion,
} from "../plugins/gas-clasp/src/shared/versions.ts";
import { isRecord } from "../plugins/gas-clasp/templates/workspace/tools/ledger.ts";

export interface VersionFacts {
  readonly pluginVersion: string;
  readonly pinnedClasp: string;
  readonly pinnedBun: string;
  readonly templateClasp: string;
  readonly consent: string;
  /** 比べる元の版。元の commit に plugin が無ければ null。 */
  readonly base: { readonly pluginVersion: string; readonly pinnedClasp: string } | null;
}

export function findVersionProblems(facts: VersionFacts): string[] {
  const problems: string[] = [];
  if (facts.templateClasp !== facts.pinnedClasp) {
    problems.push(`雛形の clasp ${facts.templateClasp} が、固定した版 ${facts.pinnedClasp} と違う`);
  }
  if (!facts.consent.includes(`clasp (${facts.pinnedClasp})`)) problems.push("consent.txt の clasp の版が違う");
  if (!facts.consent.includes(`Bun (${facts.pinnedBun} 以上)`)) problems.push("consent.txt の Bun の版が違う");
  if (
    facts.base &&
    facts.base.pinnedClasp !== facts.pinnedClasp &&
    compareVersions(facts.pluginVersion, facts.base.pluginVersion) <= 0
  ) {
    problems.push("clasp の版を変えたのに、plugin.json の version を上げていない");
  }
  return problems;
}

function show(ref: string, path: string): string | null {
  const result = Bun.spawnSync(["git", "show", `${ref}:${path}`]);
  return result.exitCode === 0 ? result.stdout.toString() : null;
}

function readBase(ref: string): VersionFacts["base"] {
  const plugin = show(ref, "plugins/gas-clasp/.claude-plugin/plugin.json");
  const versions = show(ref, "plugins/gas-clasp/src/shared/versions.ts");
  const pinnedClasp = versions?.match(/CLASP_VERSION = "([^"]+)"/)?.[1];
  if (!plugin || !pinnedClasp) return null;
  const value: unknown = JSON.parse(plugin);
  return isRecord(value) && typeof value.version === "string" ? { pluginVersion: value.version, pinnedClasp } : null;
}

function main(argv: readonly string[]): number {
  const template: unknown = JSON.parse(readFileSync(join(PLUGIN_ROOT, "templates/workspace/package.json"), "utf8"));
  const dependencies = isRecord(template) && isRecord(template.devDependencies) ? template.devDependencies : {};
  const ref = argv[0] === "--base" ? argv[1] : undefined;
  const problems = findVersionProblems({
    pluginVersion: readPluginVersion(),
    pinnedClasp: CLASP_VERSION,
    pinnedBun: BUN_VERSION,
    templateClasp: String(dependencies["@google/clasp"]),
    consent: readFileSync(join(PLUGIN_ROOT, "bin/consent.txt"), "utf8"),
    base: ref ? readBase(ref) : null,
  });
  for (const problem of problems) console.error(problem);
  return problems.length > 0 ? 1 : 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
