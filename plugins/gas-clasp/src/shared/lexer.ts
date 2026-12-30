// JavaScript と TypeScript の、文字列と comment を空白に替えて構造だけを読むための関数。source は実行しない (NR-006)。

/** / が除算でなく正規表現の始まりになる、直前の語。 */
const REGEX_AFTER = /(?:^|[=(,:;!&|?{}[+\-*%<>~^]|\b(?:return|typeof|case|in|of|delete|void|throw|new))\s*$/;

/** 文字列・template・正規表現・comment の中身を空白に替える。長さと改行の位置は変えない。 */
export function maskCode(source: string): string {
  const output = source.split("");
  const blank = (from: number, to: number) => {
    for (let index = from; index < to; index++) if (output[index] !== "\n") output[index] = " ";
  };
  let index = 0;
  while (index < source.length) {
    const two = source.slice(index, index + 2);
    const char = source[index] ?? "";
    let end = index + 1;
    if (two === "//") {
      const newline = source.indexOf("\n", index);
      end = newline < 0 ? source.length : newline;
    } else if (two === "/*") {
      const close = source.indexOf("*/", index + 2);
      end = close < 0 ? source.length : close + 2;
    } else if (char === '"' || char === "'") {
      end = endOfQuoted(source, index, char);
    } else if (char === "`") {
      end = endOfTemplate(source, index);
    } else if (char === "/" && REGEX_AFTER.test(output.slice(Math.max(0, index - 40), index).join(""))) {
      end = endOfRegex(source, index);
    } else {
      index = end;
      continue;
    }
    blank(index, end);
    index = end;
  }
  return output.join("");
}

function endOfQuoted(source: string, start: number, quote: string): number {
  for (let index = start + 1; index < source.length; index++) {
    if (source[index] === "\\") index++;
    else if (source[index] === quote || source[index] === "\n") return index + 1;
  }
  return source.length;
}

function endOfRegex(source: string, start: number): number {
  let inClass = false;
  for (let index = start + 1; index < source.length; index++) {
    const char = source[index];
    if (char === "\\") index++;
    else if (char === "\n") return start + 1;
    else if (char === "[") inClass = true;
    else if (char === "]") inClass = false;
    else if (char === "/" && !inClass) return index + 1;
  }
  return start + 1;
}

function endOfTemplate(source: string, start: number): number {
  let index = start + 1;
  while (index < source.length) {
    if (source[index] === "\\") index += 2;
    else if (source[index] === "`") return index + 1;
    else if (source.startsWith("${", index)) index = endOfBlock(source, index + 1);
    else index++;
  }
  return source.length;
}

/** { の位置から、対応する } の次の位置を返す。中の文字列は飛ばす。 */
function endOfBlock(source: string, start: number): number {
  let depth = 0;
  let index = start;
  while (index < source.length) {
    const char = source[index] ?? "";
    if (char === '"' || char === "'") index = endOfQuoted(source, index, char);
    else if (char === "`") index = endOfTemplate(source, index);
    else {
      if (char === "{") depth++;
      if (char === "}" && --depth === 0) return index + 1;
      index++;
    }
  }
  return source.length;
}

/** 各文字の、括弧の深さ。maskCode の結果を渡す。 */
export function depths(masked: string): number[] {
  let depth = 0;
  return Array.from({ length: masked.length }, (_, index) => {
    const char = masked[index] ?? "";
    if ("}])".includes(char)) depth--;
    const current = depth;
    if ("{[(".includes(char)) depth++;
    return current;
  });
}

const FUNCTION_PATTERNS = [
  /\bfunction\s*\*?\s+([A-Za-z_$][\w$]*)/g,
  /\bvar\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\([^()]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/g,
];

/** GAS library の利用者が呼べる関数の名前。top-level にあり、末尾が _ でないもの。 */
export function publicFunctions(source: string): string[] {
  const masked = maskCode(source);
  const depth = depths(masked);
  const names = FUNCTION_PATTERNS.flatMap((pattern) =>
    [...masked.matchAll(pattern)].filter((match) => depth[match.index] === 0).map((match) => match[1] ?? ""),
  );
  return [...new Set(names)].filter((name) => name && !name.endsWith("_")).sort();
}
