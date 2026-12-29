// 登録した版の code との差分が、configurable の範囲だけかを確かめる (FR-084)。
import { depths, maskCode } from "../shared/lexer.ts";

/** top-level の宣言 `<名前> = ` の次から、; か行末までの範囲。1 つに決まらなければ null。 */
function initializerRange(source: string, name: string): readonly [number, number] | null {
  const masked = maskCode(source);
  const depth = depths(masked);
  const declaration = new RegExp(`(?<![\\w$.])(?:var|let|const)\\s+${name.replaceAll("$", "\\$")}\\s*=(?!=)`, "g");
  const found = [...masked.matchAll(declaration)].filter((match) => depth[match.index] === 0);
  const only = found.length === 1 ? found[0] : undefined;
  if (!only) return null;
  const start = only.index + only[0].length;
  for (let index = start; index < masked.length; index++) {
    if (depth[index] !== 0) continue;
    if (masked[index] === ";") return [start, index];
    // 値の途中の改行では終わらない。中身は maskCode で空白になるので、元の文字で空かを見る。
    if (masked[index] === "\n" && source.slice(start, index).trim() !== "") return [start, index];
  }
  return [start, masked.length];
}

/** 文字列・数・真偽値・配列・object だけでできた値か。関数の呼出しや別の変数の参照は認めない。 */
export function isPlainData(source: string): boolean {
  if (source.includes("`")) return false;
  const masked = maskCode(source);
  if (!/^[\s\w$.,:{}[\]+\-*/]*$/.test(masked)) return false;
  const words = masked.replace(/[A-Za-z_$][\w$]*\s*:/g, " ").match(/[A-Za-z_$][\w$]*/g) ?? [];
  if (words.some((word) => !["true", "false", "null"].includes(word))) return false;
  // 一番外の , は、同じ文に別の宣言を足せる。
  const depth = depths(masked);
  return ![...masked].some((char, index) => char === "," && depth[index] === 0);
}

/** configurable の外が変わっていれば、その理由を返す。 */
export function findOutsideChange(original: string, current: string, configurable: readonly string[]): string | null {
  if (original === current) return null;
  let before = original;
  let after = current;
  for (const name of configurable) {
    const from = initializerRange(before, name);
    const to = initializerRange(after, name);
    if (!from && !to) continue;
    if (!from || !to) return `${name} の宣言が無いか、2 つ以上ある`;
    const next = after.slice(...to);
    if (before.slice(...from) !== next && !isPlainData(next)) {
      return `${name} の値に、文字列・数・真偽値・配列・object でないものがある`;
    }
    before = `${before.slice(0, from[0])} 0${before.slice(from[1])}`;
    after = `${after.slice(0, to[0])} 0${after.slice(to[1])}`;
  }
  return before === after ? null : `変えてよい所 (${configurable.join("・") || "なし"}) の外が、登録した版と違う`;
}
