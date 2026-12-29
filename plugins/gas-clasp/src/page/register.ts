// 保守者が page を登録する (FR-086)。構築と同じ経路を通し、結果を確かめた時だけ registered.json に書く。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isRecord, writeFileAtomic } from "../../templates/workspace/tools/ledger.ts";
import { sha256 } from "../workspace/claude-md.ts";
import { ServiceError } from "../workspace/service.ts";
import { readJsonObject, serviceDir } from "../workspace/target.ts";
import { extractRecipe, type FetchLike, PageError, rawFileUrl } from "./check.ts";
import {
  PAGES_SCHEMA,
  type PageFile,
  pageProblems,
  RegisteredError,
  type RegisteredPage,
  readRegistered,
} from "./registered.ts";

const candidatePath = (root: string, id: string) => join(serviceDir(root, id), ".gas-clasp", "page-candidate.json");

async function readText(fetcher: FetchLike, url: string): Promise<string> {
  const response = await fetcher(url);
  if (!response.ok) throw new PageError(`読めない: ${url} (HTTP ${response.status})`);
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(await response.arrayBuffer());
}

/** 下書きの行に、いまの page と code から求めた hash を入れる。 */
export async function completeDraft(draft: unknown, fetcher: FetchLike): Promise<RegisteredPage> {
  if (!isRecord(draft) || !isRecord(draft.source) || !Array.isArray(draft.source.files)) {
    throw new PageError("下書きの形が違う。source.files が要る");
  }
  const zero = "0".repeat(64);
  const files = draft.source.files.map((file: unknown) => (isRecord(file) ? { ...file, sha256: zero } : file));
  const row = { ...draft, recipeSha256: zero, source: { ...draft.source, files } };
  const problems = pageProblems(row, false);
  if (problems.length > 0) throw new RegisteredError(problems);
  // 証拠のほかの key の形は、上の pageProblems で確かめてある。
  const page = row as unknown as RegisteredPage;
  const recipe = extractRecipe(await readText(fetcher, page.url));
  if (recipe === null)
    throw new PageError(
      `page に手順の部分 (<script type="application/json" id="gas-clasp-recipe">) が 1 つ要る: ${page.url}`,
    );
  const hashed = await Promise.all(
    page.source.files.map(
      async (file): Promise<PageFile> => ({ ...file, sha256: sha256(await readText(fetcher, rawFileUrl(page, file))) }),
    ),
  );
  return { ...page, recipeSha256: sha256(recipe), source: { ...page.source, files: hashed } };
}

export function saveCandidate(root: string, id: string, page: RegisteredPage): void {
  const path = candidatePath(root, id);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(page, null, 2)}\n`);
}

export function readCandidate(root: string, id: string): RegisteredPage {
  const path = candidatePath(root, id);
  if (!existsSync(path)) throw new PageError(`${id} は verify-page で作ったサービスでない`);
  const value = readJsonObject(path);
  const problems = pageProblems(value, false);
  if (problems.length > 0) throw new RegisteredError(problems);
  return value as unknown as RegisteredPage;
}

/** 確かめた page の行を一覧に足すか、同じ id の行を替える。 */
export function registerPage(path: string, page: RegisteredPage, verified: RegisteredPage["verified"]): void {
  if (/[\\/]\.claude[\\/]plugins[\\/]/.test(path)) {
    throw new ServiceError(
      "install した plugin の一覧は書き換えない。次に: gas-clasp-claude-plugin の repo の checkout から打つ",
    );
  }
  const rows = readRegistered(path);
  const row: RegisteredPage = { ...page, verified };
  const pages = rows.some((old) => old.id === row.id)
    ? rows.map((old) => (old.id === row.id ? row : old))
    : [...rows, row];
  const text = `${JSON.stringify({ schemaVersion: PAGES_SCHEMA, pages }, null, 2)}\n`;
  const before = readFileSync(path, "utf8");
  writeFileAtomic(path, text);
  try {
    readRegistered(path);
  } catch (error) {
    writeFileAtomic(path, before);
    throw error;
  }
}
