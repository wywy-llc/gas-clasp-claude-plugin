// サービス 1 つを dist に build する。使い方: サービスの folder で bun run build
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";

/** build が失敗した時の error。 */
export class BuildError extends Error {
  override readonly name = "BuildError";
}

/** 変換せずに dist へ写す folder。top-level の関数と動作を保つためである。 */
const VERBATIM_DIRS = ["original", "page"] as const;
const BUNDLE = "main.js";

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

/**
 * main.ts が export した関数を、GAS の関数の一覧と trigger に出る top-level の関数にする。
 * GAS は bundle の中の関数を見つけられないためである。
 */
export function renderStubs(names: readonly string[]): string {
  return names.map((name) => `function ${name}() {\n  return __gasClasp.${name}.apply(this, arguments);\n}\n`).join("");
}

/** 画面の HTML が google.script.run で呼ぶ関数の名前。 */
export function calledFunctions(html: string): string[] {
  const names = new Set<string>();
  for (const start of html.matchAll(/\bgoogle\.script\.run\b/g)) {
    let index = start.index + start[0].length;
    while (true) {
      const member = /^\s*\.\s*([A-Za-z_$][\w$]*)\s*\(/.exec(html.slice(index));
      const name = member?.[1];
      if (!member || !name) break;
      if (!/^with(Success|Failure)Handler$|^withUserObject$/.test(name)) {
        names.add(name);
        break;
      }
      index = endOfCall(html, index + member[0].length - 1);
    }
  }
  return [...names].sort();
}

/** ( の位置から、対応する ) の次の位置を返す。文字列と comment の中の括弧は数えない。 */
function endOfCall(source: string, start: number): number {
  const token = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[()]/g;
  token.lastIndex = start;
  let depth = 0;
  for (let match = token.exec(source); match; match = token.exec(source)) {
    if (match[0] === "(") depth++;
    if (match[0] === ")" && --depth === 0) return token.lastIndex;
  }
  return source.length;
}

/** 画面から呼ぶ関数が GAS の側に無いと、開くまで気付けないので build で止める。 */
function checkWeb(pages: readonly string[], names: readonly string[]): void {
  if (pages.length === 0) return;
  if (!names.includes("doGet")) throw new BuildError("src/web があるのに、main.ts が doGet を export していない");
  for (const path of pages) {
    const missing = calledFunctions(readFileSync(path, "utf8")).filter((name) => !names.includes(name));
    if (missing.length > 0) {
      throw new BuildError(`${basename(path)} が呼ぶ関数を main.ts が export していない: ${missing.join(", ")}`);
    }
  }
}

/** 作業 folder の TypeScript を、親の folder へ辿って探す。 */
function findTsc(from: string): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const path = join(dir, "node_modules", "typescript", "bin", "tsc");
    if (existsSync(path)) return path;
    if (dirname(dir) === dir) return null;
  }
}

/** GAS は ??= などの ES2021 以降の構文を push の時に拒み、Bun.build は構文を変換しないので、ES2020 に直す。 */
function lowerSyntax(code: string, from: string): string {
  const tsc = findTsc(from) ?? findTsc(import.meta.dir);
  if (!tsc) throw new BuildError("TypeScript が入っていない。作業 folder で bun install を打つ");
  const dir = mkdtempSync(join(realpathSync(tmpdir()), "gas-clasp-lower-"));
  try {
    const input = join(dir, BUNDLE);
    const outDir = join(dir, "out");
    writeFileSync(input, code);
    const options = ["--allowJs", "--noCheck", "--ignoreConfig", "--target", "es2020", "--module", "esnext"];
    const result = Bun.spawnSync(
      [process.execPath, "--bun", tsc, input, ...options, "--types", "", "--outDir", outDir],
      { cwd: dir },
    );
    const output = join(outDir, BUNDLE);
    if (result.exitCode !== 0 || !existsSync(output)) {
      throw new BuildError(`GAS が読める構文に変換できなかった: ${result.stdout}${result.stderr}`);
    }
    // tsc は先頭に "use strict" を足す。古い書き方の依存が実行時に落ちるので、元の code に無ければ外す。
    const lowered = readFileSync(output, "utf8");
    return /^\s*["']use strict["']/.test(code) ? lowered : lowered.replace(/^"use strict";\r?\n/, "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function bundle(main: string): Promise<{ code: string; names: string[] } | null> {
  const failed = (logs: readonly unknown[]) => new BuildError(logs.map(String).join("\n"));
  const module = await Bun.build({ entrypoints: [main], format: "esm", target: "browser", throw: false });
  const output = module.outputs[0];
  if (!module.success || !output) throw failed(module.logs);
  const names = new Bun.Transpiler({ loader: "js" })
    .scan(await output.text())
    .exports.filter((name) => name !== "default");
  if (names.length === 0) return null;

  const entry = join(main, "..", "__gas-clasp-entry.ts");
  const list = names.join(", ");
  const app = await Bun.build({
    entrypoints: [entry],
    files: { [entry]: `import { ${list} } from "./${basename(main)}";\nglobalThis.__gasClasp = { ${list} };` },
    format: "iife",
    target: "browser",
    throw: false,
  });
  const code = app.outputs[0];
  if (!app.success || !code) throw failed(app.logs);
  return { code: `${lowerSyntax(await code.text(), dirname(main))}${renderStubs(names)}`, names };
}

/** build を使わず、src の file をそのまま送るサービスか (FR-022)。 */
export function isPlainJs(serviceDir: string): boolean {
  return !existsSync(join(serviceDir, "src", "main.ts")) && existsSync(join(serviceDir, "src", "main.js"));
}

export async function buildService(serviceDir: string, outDir: string): Promise<string[]> {
  const manifest = join(serviceDir, "appsscript.json");
  if (!existsSync(manifest)) throw new BuildError("appsscript.json が無い");
  try {
    JSON.parse(readFileSync(manifest, "utf8"));
  } catch {
    throw new BuildError("appsscript.json が JSON として読めない");
  }
  const src = join(serviceDir, "src");
  const main = join(src, "main.ts");
  const bundled = existsSync(main) ? await bundle(main) : null;
  const code = bundled?.code ?? null;

  const written = new Map<string, string>([["appsscript.json", manifest]]);
  const add = (name: string, from: string) => {
    if (written.has(name) || (code !== null && name === BUNDLE)) {
      throw new BuildError(`dist に同じ名前の file が 2 つできる: ${name}`);
    }
    written.set(name, from);
  };
  for (const from of isPlainJs(serviceDir) ? [src] : VERBATIM_DIRS.map((dir) => join(src, dir))) {
    if (!existsSync(from)) continue;
    for (const path of walk(from)) {
      if (/\.(js|gs|html)$/.test(path)) add(relative(from, path), path);
    }
  }
  const web = join(src, "web");
  const pages = existsSync(web) && !isPlainJs(serviceDir) ? walk(web).filter((path) => path.endsWith(".html")) : [];
  for (const path of pages) add(relative(web, path), path);
  checkWeb(pages, bundled?.names ?? []);
  if (code === null && written.size === 1) {
    throw new BuildError("src/main.ts が export する関数も、写す file も無い");
  }

  // 前の build の file が残ると、消した code まで push される。
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  for (const [name, from] of written) cpSync(from, join(outDir, name));
  if (code !== null) writeFileSync(join(outDir, BUNDLE), code);
  return [...written.keys(), ...(code === null ? [] : [BUNDLE])].sort();
}

if (import.meta.main) {
  try {
    const files = await buildService(process.cwd(), join(process.cwd(), "dist"));
    console.log(`build した: ${files.join(", ")}`);
  } catch (error) {
    if (!(error instanceof BuildError)) throw error;
    console.error(`build に失敗した: ${error.message}`);
    process.exitCode = 1;
  }
}
