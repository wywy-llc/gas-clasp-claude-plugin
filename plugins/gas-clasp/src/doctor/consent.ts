// 導入の承認の文 (FR-017)。文の正本は bin/consent.txt で、Bun が無い時は bootstrap.sh が同じ文を出す。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PLUGIN_ROOT } from "../shared/versions.ts";

/** 承認の単位にする道具。label は consent.txt の行の先頭と同じにする。 */
export const TOOLS = [
  { id: "bun", label: "Bun", packages: [] },
  { id: "clasp", label: "clasp", packages: ["@google/clasp"] },
  { id: "biome", label: "Biome", packages: ["@biomejs/biome"] },
  { id: "typescript", label: "TypeScript", packages: ["typescript"] },
  { id: "types", label: "型の定義", packages: ["@types/google-apps-script", "@types/bun"] },
] as const;

export type ToolId = (typeof TOOLS)[number]["id"];

export function toolsForPackages(packages: readonly string[]): ToolId[] {
  return TOOLS.filter((tool) => tool.packages.some((name) => packages.includes(name))).map((tool) => tool.id);
}

/** 足りない道具の行だけを残した承認の文。既存の project には作業 folder が無いので、置き場所を書き換える。 */
export function renderConsent(missing: readonly ToolId[], existing = false): string {
  const source = readFileSync(join(PLUGIN_ROOT, "bin", "consent.txt"), "utf8");
  return source
    .split("\n")
    .filter((line) => {
      const tool = TOOLS.find(
        (candidate) => line.startsWith(`- ${candidate.label} `) || line.startsWith(`- ${candidate.label}:`),
      );
      return !tool || missing.includes(tool.id);
    })
    .map((line) =>
      existing
        ? line.replace("作業 folder の中。", "Bun の cache と一時 folder の中 (今の project には入れない)。")
        : line,
    )
    .join("\n")
    .trimEnd();
}
