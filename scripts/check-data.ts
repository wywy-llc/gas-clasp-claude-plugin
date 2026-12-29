// plugin に同梱するデータの検査 (FR-062・FR-069)。使い方: bun scripts/check-data.ts [--base <git の ref>]
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { parseRegistry, REGISTRY_PATH, RegistryError, SOURCE_PATH } from "../plugins/gas-clasp/src/library/registry.ts";
import { parseRegistered, REGISTERED_PATH, RegisteredError } from "../plugins/gas-clasp/src/page/registered.ts";
import { compareVersions, PLUGIN_ROOT, readPluginVersion } from "../plugins/gas-clasp/src/shared/versions.ts";
import { sha256 } from "../plugins/gas-clasp/src/workspace/claude-md.ts";
import { isRecord } from "../plugins/gas-clasp/templates/workspace/tools/ledger.ts";
import { parseSource } from "./import-registry.ts";

export interface DataFile {
  readonly name: string;
  readonly text: string;
  /** 比べる元の中身。元の commit に無ければ null。 */
  readonly base: string | null;
}
export interface DataFacts {
  readonly registry: DataFile;
  readonly pages: DataFile;
  readonly source: string;
  readonly pluginVersion: string;
  readonly basePluginVersion: string | null;
}

export function findDataProblems(facts: DataFacts): string[] {
  const problems: string[] = [];
  try {
    parseRegistry(facts.registry.text);
  } catch (error) {
    if (!(error instanceof RegistryError)) throw error;
    problems.push(...error.problems);
  }
  try {
    parseRegistered(facts.pages.text);
  } catch (error) {
    if (!(error instanceof RegisteredError)) throw error;
    problems.push(...error.problems);
  }
  if (sha256(facts.registry.text) !== parseSource(facts.source).sha256) {
    problems.push(
      `${facts.registry.name} が source.json の hash と違う。写しは手で直さず、import-registry.ts で取り込む`,
    );
  }
  const changed = [facts.registry, facts.pages].filter((file) => file.base !== null && file.base !== file.text);
  if (
    changed.length > 0 &&
    facts.basePluginVersion !== null &&
    compareVersions(facts.pluginVersion, facts.basePluginVersion) <= 0
  ) {
    problems.push(`${changed.map((file) => file.name).join("・")} を変えたのに、plugin.json の version を上げていない`);
  }
  return problems;
}

function show(ref: string, path: string): string | null {
  const root = Bun.spawnSync(["git", "rev-parse", "--show-toplevel"], { cwd: PLUGIN_ROOT }).stdout.toString().trim();
  const result = Bun.spawnSync(["git", "show", `${ref}:${relative(root, path)}`], { cwd: PLUGIN_ROOT });
  return result.exitCode === 0 ? result.stdout.toString() : null;
}

function main(argv: readonly string[]): number {
  const ref = argv[0] === "--base" ? argv[1] : undefined;
  const basePlugin: unknown = JSON.parse((ref && show(ref, `${PLUGIN_ROOT}/.claude-plugin/plugin.json`)) || "null");
  const problems = findDataProblems({
    registry: {
      name: "tested-gas-libraries.json",
      text: readFileSync(REGISTRY_PATH, "utf8"),
      base: ref ? show(ref, REGISTRY_PATH) : null,
    },
    pages: {
      name: "registered.json",
      text: readFileSync(REGISTERED_PATH, "utf8"),
      base: ref ? show(ref, REGISTERED_PATH) : null,
    },
    source: readFileSync(SOURCE_PATH, "utf8"),
    pluginVersion: readPluginVersion(),
    basePluginVersion: isRecord(basePlugin) && typeof basePlugin.version === "string" ? basePlugin.version : null,
  });
  for (const problem of problems) console.error(problem);
  return problems.length > 0 ? 1 : 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
