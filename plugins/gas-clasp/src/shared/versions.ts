// 固定する道具の版の正本。変える時は plugin.json の version も上げる (FR-031)。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../templates/workspace/tools/ledger.ts";

export const PLUGIN_ROOT = join(import.meta.dir, "..", "..");
export const BUN_VERSION = "1.5.0";
export const CLASP_VERSION = "3.4.1";

export function readPluginVersion(pluginRoot: string = PLUGIN_ROOT): string {
  const value: unknown = JSON.parse(readFileSync(join(pluginRoot, ".claude-plugin", "plugin.json"), "utf8"));
  if (!isRecord(value) || typeof value.version !== "string") throw new Error("plugin.json に version が無い");
  return value.version;
}

/** a が新しければ正、同じなら 0、古ければ負。数字の並びだけを比べ、後ろの -beta などは見ない。 */
export function compareVersions(a: string, b: string): number {
  const parts = (version: string) => (version.match(/^v?(\d+)\.(\d+)\.(\d+)/)?.slice(1) ?? ["0", "0", "0"]).map(Number);
  const left = parts(a);
  const right = parts(b);
  for (let index = 0; index < 3; index++) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}
