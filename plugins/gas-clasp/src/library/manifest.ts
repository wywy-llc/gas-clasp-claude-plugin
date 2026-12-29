// appsscript.json の dependencies.libraries の読み書き。ほかの key は変えない (FR-040・FR-044・NR-003)。
import { readFileSync } from "node:fs";
import { isRecord, writeFileAtomic } from "../../templates/workspace/tools/ledger.ts";
import { LibraryError } from "./project.ts";
import type { ManifestLibrary } from "./types.ts";

function readManifest(path: string): { source: string; value: Record<string, unknown> } {
  const source = readFileSync(path, "utf8");
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new LibraryError(`appsscript.json が JSON として読めない: ${path}`);
  }
  if (!isRecord(value)) throw new LibraryError(`appsscript.json の形が違う: ${path}`);
  return { source, value };
}

function rows(value: Record<string, unknown>): Record<string, unknown>[] {
  const dependencies = value.dependencies;
  if (dependencies === undefined) return [];
  if (!isRecord(dependencies)) throw new LibraryError("appsscript.json の dependencies の形が違う");
  if (dependencies.libraries === undefined) return [];
  if (!Array.isArray(dependencies.libraries) || !dependencies.libraries.every(isRecord)) {
    throw new LibraryError("appsscript.json の dependencies.libraries の形が違う");
  }
  return dependencies.libraries;
}

export function readLibraries(path: string): ManifestLibrary[] {
  return rows(readManifest(path).value).map((row) => ({
    userSymbol: String(row.userSymbol ?? ""),
    libraryId: String(row.libraryId ?? ""),
    version: String(row.version ?? ""),
  }));
}

/** 同じ libraryId の行があれば版だけを替え、無ければ行を足す。 */
export function writeLibrary(path: string, library: ManifestLibrary): void {
  const { source, value } = readManifest(path);
  const current = rows(value);
  const exists = current.some((row) => row.libraryId === library.libraryId);
  const libraries = exists
    ? current.map((row) => (row.libraryId === library.libraryId ? { ...row, version: library.version } : row))
    : [...current, { ...library, developmentMode: false }];
  const dependencies = isRecord(value.dependencies) ? value.dependencies : {};
  const indent = /\n([ \t]+)"/.exec(source)?.[1] ?? "  ";
  const next = JSON.stringify({ ...value, dependencies: { ...dependencies, libraries } }, null, indent);
  writeFileAtomic(path, source.endsWith("\n") ? `${next}\n` : next);
}
