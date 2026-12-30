// library の型の file の読取り・global の宣言・関数名の照合 (FR-046・FR-047)。
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { depths, maskCode, publicFunctions } from "../shared/lexer.ts";

export const TYPES_DIR = join("types", "gas-libraries");
export const GLOBALS_FILE = "globals.d.ts";

export interface LibraryTypes {
  readonly file: string;
  readonly namespace: string;
  readonly scriptId: string;
  readonly version: string | null;
  readonly functions: readonly string[];
}

export interface ManifestLibrary {
  readonly userSymbol: string;
  readonly libraryId: string;
  readonly version: string;
}

/** @scriptId の付いた namespace を読む。規約の形でなければ null。 */
export function parseLibraryTypes(source: string, file: string): LibraryTypes | null {
  const tag = /@scriptId\s+([\w-]+)/.exec(source);
  if (!tag) return null;
  const masked = maskCode(source);
  const pattern = /\bnamespace\s+([A-Za-z_$][\w$]*)\s*\{/g;
  pattern.lastIndex = tag.index;
  const open = pattern.exec(masked);
  if (!open?.[1]) return null;
  const depth = depths(masked);
  const from = open.index + open[0].length;
  const inside = (depth[open.index] ?? 0) + 1;
  let end = from;
  while (end < masked.length && (depth[end] ?? 0) >= inside) end++;
  const names = [...masked.slice(from, end).matchAll(/\b(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/g)]
    .filter((match) => depth[from + match.index] === inside)
    .map((match) => match[1] ?? "");
  return {
    file,
    namespace: open[1],
    scriptId: tag[1] ?? "",
    version: /@version\s+(\S+)/.exec(source.slice(tag.index, open.index))?.[1] ?? null,
    functions: [...new Set(names)].sort(),
  };
}

export function readLibraryTypes(root: string): LibraryTypes[] {
  const dir = join(root, TYPES_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".d.ts") && name !== GLOBALS_FILE)
    .sort()
    .map((name) => parseLibraryTypes(readFileSync(join(dir, name), "utf8"), name))
    .filter((types) => types !== null);
}

/** npm の型 package が宣言する名前。manifest の名前と同じなら宣言を足さない。 */
export interface PackageTypes {
  readonly scriptId: string;
  readonly symbol: string;
}

export interface GlobalsPlan {
  readonly content: string;
  /** 型の本文が無い library。型の作成が残っている。 */
  readonly untyped: readonly string[];
  /** 別の file がすでに宣言している library と、その file。 */
  readonly declaredElsewhere: readonly { readonly symbol: string; readonly file: string }[];
}

export function planGlobals(
  libraries: readonly ManifestLibrary[],
  types: readonly LibraryTypes[],
  packages: readonly PackageTypes[],
  findDeclaration: (symbol: string) => string | null,
): GlobalsPlan {
  const lines: string[] = [];
  const untyped: string[] = [];
  const declaredElsewhere: { symbol: string; file: string }[] = [];
  for (const library of [...libraries].sort((a, b) => a.userSymbol.localeCompare(b.userSymbol))) {
    const symbol = library.userSymbol;
    const fromPackage = packages.find((entry) => entry.scriptId === library.libraryId);
    if (fromPackage?.symbol === symbol) continue;
    const file = findDeclaration(symbol);
    const body = types.find((entry) => entry.scriptId === library.libraryId);
    if (file) declaredElsewhere.push({ symbol, file });
    else if (body) lines.push(`declare const ${symbol}: typeof GoogleAppsScript.Libraries.${body.namespace};`);
    else if (fromPackage) lines.push(`declare const ${symbol}: typeof ${fromPackage.symbol};`);
    else untyped.push(symbol);
  }
  const header = "// gas-clasp の add-library が appsscript.json から作る。手で直さない。";
  return { content: `${[header, ...lines].join("\n")}\n`, untyped, declaredElsewhere };
}

export function walkFiles(dir: string, accept: (name: string) => boolean): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name.startsWith(".") || entry.name === "dist") return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return walkFiles(path, accept);
    return accept(entry.name) ? [path] : [];
  });
}

/** 同じ名前を宣言している、本 plugin が作っていない file を探す。 */
export function findSymbolDeclaration(root: string, symbol: string): string | null {
  const name = symbol.replaceAll("$", "\\$");
  const pattern = new RegExp(`\\bdeclare\\s+(?:const|let|var|namespace|module)\\s+${name}(?![\\w$])`);
  const own = join(root, TYPES_DIR, GLOBALS_FILE);
  for (const path of walkFiles(root, (file) => file.endsWith(".ts"))) {
    if (path !== own && pattern.test(maskCode(readFileSync(path, "utf8")))) return relative(root, path);
  }
  return null;
}

export interface NameDifference {
  readonly missing: readonly string[];
  readonly extra: readonly string[];
}

/** source の公開関数と、型の関数の名前を照合する。 */
export function compareNames(sources: readonly string[], types: LibraryTypes): NameDifference {
  const actual = new Set(sources.flatMap(publicFunctions));
  return {
    missing: [...actual].filter((name) => !types.functions.includes(name)).sort(),
    extra: types.functions.filter((name) => !actual.has(name)),
  };
}

export function readSources(dir: string): string[] {
  return walkFiles(dir, (name) => /\.(js|gs)$/.test(name)).map((path) => readFileSync(path, "utf8"));
}
