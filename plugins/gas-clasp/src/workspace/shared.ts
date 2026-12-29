// 2 つ以上のサービスで使う処理の置き場所を作る (FR-097)。
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isPlainJs } from "../../templates/workspace/tools/build.ts";
import { isRecord, listServiceDirs, writeFileAtomic } from "../../templates/workspace/tools/ledger.ts";
import { ServiceError } from "./service.ts";
import { readJsonObject, serviceDir } from "./target.ts";

/** その処理を使っているサービスの id。 */
export function usersOf(root: string, name: string): string[] {
  return listServiceDirs(root).filter((id) => {
    const path = join(serviceDir(root, id), "package.json");
    if (!existsSync(path)) return false;
    const { dependencies } = readJsonObject(path);
    return isRecord(dependencies) && Object.hasOwn(dependencies, `@shared/${name}`);
  });
}

/** shared/<名前> を作り、使うサービスの依存に足す。使うサービスが 1 つなら作らない。 */
export function shareCode(root: string, name: string, ids: readonly string[]): string[] {
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name)) {
    throw new ServiceError("共通の処理の名前は、英小文字と数字を - でつないだ形にする (例: mail)");
  }
  const unknown = ids.filter((id) => !listServiceDirs(root).includes(id));
  if (unknown.length > 0) throw new ServiceError(`「${unknown.join("・")}」というサービスは無い`);
  const plain = ids.filter((id) => isPlainJs(serviceDir(root, id)));
  if (plain.length > 0) {
    throw new ServiceError(`JavaScript のサービスは shared/ の処理を読み込めない: ${plain.join("・")}`);
  }
  const users = [...new Set([...usersOf(root, name), ...ids])];
  if (users.length < 2) {
    throw new ServiceError("1 つのサービスだけが使う処理は shared/ に移さない。次に: 使うサービスを 2 つ以上渡す");
  }
  const dir = join(root, "shared", name);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    const manifest = { name: `@shared/${name}`, private: true, type: "module", exports: "./index.ts" };
    writeFileSync(join(dir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    writeFileSync(join(dir, "index.ts"), "// 2 つ以上のサービスで使う処理を、ここで export する。\nexport {};\n");
  }
  for (const id of ids) {
    const path = join(serviceDir(root, id), "package.json");
    const manifest = readJsonObject(path);
    const dependencies = isRecord(manifest.dependencies) ? manifest.dependencies : {};
    const next = { ...manifest, dependencies: { ...dependencies, [`@shared/${name}`]: "workspace:*" } };
    writeFileAtomic(path, `${JSON.stringify(next, null, 2)}\n`);
  }
  return users;
}
