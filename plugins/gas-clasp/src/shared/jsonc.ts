// comment を残したまま、JSON の設定 file の配列に値を足す。
import { LedgerError } from "../../templates/workspace/tools/ledger.ts";

interface Node {
  readonly start: number;
  readonly end: number;
  readonly entries: ReadonlyMap<string, Node> | null;
  readonly items: readonly Node[] | null;
  readonly value: unknown;
}

class Reader {
  private at = 0;
  constructor(private readonly source: string) {}

  read(): Node {
    this.space();
    const start = this.at;
    const char = this.source[this.at];
    if (char === "{") {
      const entries = new Map<string, Node>();
      this.list("}", () => {
        const key = this.read().value;
        this.expect(":");
        entries.set(String(key), this.read());
      });
      return { start, end: this.at, entries, items: null, value: null };
    }
    if (char === "[") {
      const items: Node[] = [];
      this.list("]", () => items.push(this.read()));
      return { start, end: this.at, entries: null, items, value: null };
    }
    const token = /"(?:[^"\\\n]|\\.)*"|[-+.\w]+/y;
    token.lastIndex = this.at;
    const text = token.exec(this.source)?.[0];
    if (text === undefined) throw new LedgerError("設定 file を JSON として読めない");
    this.at += text.length;
    return { start, end: this.at, entries: null, items: null, value: JSON.parse(text) };
  }

  private list(close: string, readItem: () => void): void {
    this.at++;
    while (true) {
      this.space();
      if (this.source[this.at] === close) break;
      readItem();
      this.space();
      if (this.source[this.at] === ",") this.at++;
      else if (this.source[this.at] !== close) throw new LedgerError("設定 file を JSON として読めない");
    }
    this.at++;
  }

  private expect(char: string): void {
    this.space();
    if (this.source[this.at] !== char) throw new LedgerError("設定 file を JSON として読めない");
    this.at++;
  }

  /** 空白と comment を飛ばす。\s は BOM も含む。 */
  private space(): void {
    const pattern = /(?:\s|\/\/[^\n]*|\/\*[\s\S]*?\*\/)*/y;
    pattern.lastIndex = this.at;
    this.at += pattern.exec(this.source)?.[0].length ?? 0;
  }
}

function find(source: string, path: readonly string[]): Node | null {
  let node: Node | undefined = new Reader(source).read();
  for (const key of path) node = node?.entries?.get(key);
  return node ?? null;
}

/** 文字列の配列を読む。key が無ければ null。 */
export function readStringArray(source: string, path: readonly string[]): string[] | null {
  const items = find(source, path)?.items;
  return items ? items.map((item) => item.value).filter((value) => typeof value === "string") : null;
}

/** 配列に無い値だけを末尾に足す。配列が無ければ、親の object の先頭に作る。ほかの文字は変えない。 */
export function addStrings(source: string, path: readonly string[], values: readonly string[]): string {
  const node = find(source, path);
  if (node && !node.items) throw new LedgerError(`${path.join(".")} が配列でない`);
  if (node?.items) {
    const current = node.items.map((item) => item.value);
    const added = values.filter((value) => !current.includes(value));
    if (added.length === 0) return source;
    const last = node.items.at(-1);
    const at = last ? last.end : node.start + 1;
    return `${source.slice(0, at)}${last ? ", " : ""}${added.map((value) => JSON.stringify(value)).join(", ")}${source.slice(at)}`;
  }
  const key = path.at(-1) ?? "";
  const outer = path.slice(0, -1);
  const literal = `[${values.map((value) => JSON.stringify(value)).join(", ")}]`;
  if (!find(source, outer)) {
    return insertEntry(source, outer.slice(0, -1), outer.at(-1) ?? "", `{ ${JSON.stringify(key)}: ${literal} }`);
  }
  return insertEntry(source, outer, key, literal);
}

function insertEntry(source: string, path: readonly string[], key: string, literal: string): string {
  const parent = find(source, path);
  if (!parent?.entries) throw new LedgerError(`${path.join(".") || "設定 file"} が object でない`);
  const at = parent.start + 1;
  const indent = "  ".repeat(path.length + 1);
  const tail = parent.entries.size > 0 ? "," : `\n${"  ".repeat(path.length)}`;
  return `${source.slice(0, at)}\n${indent}${JSON.stringify(key)}: ${literal}${tail}${source.slice(at)}`;
}
