// 作業 folder の CLAUDE.md の、本 plugin の印で囲んだ区間の生成と更新 (FR-091・FR-092)。
import { createHash } from "node:crypto";
import { compareVersions } from "../shared/versions.ts";

const START = /^<!-- gas-clasp:start version=(\S+) sha256=([0-9a-f]{64}) -->\n/m;
const END = "<!-- gas-clasp:end -->";

export type RegionPlan =
  | { readonly kind: "current" }
  | { readonly kind: "replace"; readonly content: string }
  | { readonly kind: "edited"; readonly content: string; readonly current: string }
  | { readonly kind: "no-marker"; readonly content: string };

export function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function renderRegion(body: string, version: string): string {
  return `<!-- gas-clasp:start version=${version} sha256=${sha256(body)} -->\n${body}${END}\n`;
}

/** 区間の外は 1 文字も変えない内容を作る。区間の中が書き換わっていれば edited を返す。 */
export function planRegion(content: string, body: string, version: string): RegionPlan {
  const start = START.exec(content);
  const from = start ? start.index + start[0].length : -1;
  const end = start ? content.indexOf(END, from) : -1;
  if (!start || end < 0) {
    const gap = content === "" || content.endsWith("\n") ? "" : "\n";
    return {
      kind: "no-marker",
      content: `${content}${gap}${content === "" ? "" : "\n"}${renderRegion(body, version)}`,
    };
  }
  const current = content.slice(from, end);
  if (compareVersions(version, start[1] ?? "") <= 0) return { kind: "current" };
  const next = content.slice(0, start.index) + renderRegion(body, version).trimEnd() + content.slice(end + END.length);
  return sha256(current) === start[2] ? { kind: "replace", content: next } : { kind: "edited", content: next, current };
}

/** 承認を求める時に示す、行単位の差。順序の入れ替わりは示さない。 */
export function describeDifference(current: string, next: string): string {
  const before = current.split("\n");
  const after = next.split("\n");
  return [
    ...before.filter((line) => !after.includes(line)).map((line) => `- ${line}`),
    ...after.filter((line) => !before.includes(line)).map((line) => `+ ${line}`),
  ].join("\n");
}
