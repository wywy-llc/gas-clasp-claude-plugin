// サービス 1 つを dist に build する。使い方: サービスの folder で bun run build
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";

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

async function bundle(main: string): Promise<string | null> {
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
  return `${await code.text()}${renderStubs(names)}`;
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
  const code = existsSync(main) ? await bundle(main) : null;

  const written = new Map<string, string>([["appsscript.json", manifest]]);
  const add = (name: string, from: string) => {
    if (written.has(name) || (code !== null && name === BUNDLE)) {
      throw new BuildError(`dist に同じ名前の file が 2 つできる: ${name}`);
    }
    written.set(name, from);
  };
  for (const dir of VERBATIM_DIRS) {
    const from = join(src, dir);
    if (!existsSync(from)) continue;
    for (const path of walk(from)) {
      if (/\.(js|gs|html)$/.test(path)) add(relative(from, path), path);
    }
  }
  const web = join(src, "web");
  if (existsSync(web)) {
    for (const path of walk(web)) if (path.endsWith(".html")) add(relative(web, path), path);
  }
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
