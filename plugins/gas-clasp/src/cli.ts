// plugin の script の振り分け。bin/bootstrap.sh から呼ばれる。
import { LedgerError } from "../templates/workspace/tools/ledger.ts";
import { DOCTOR_HELP, doctorCommand, UsageError } from "./doctor/command.ts";
import { addLibraryCommand, LIBRARY_HELP, librariesCommand } from "./library/command.ts";
import { LibraryError } from "./library/project.ts";
import { RegistryError } from "./library/registry.ts";
import { ServiceError } from "./workspace/service.ts";

const COMMANDS: ReadonlyMap<string, (argv: readonly string[]) => Promise<number>> = new Map([
  ["doctor", doctorCommand],
  ["libraries", librariesCommand],
  ["add-library", addLibraryCommand],
]);
const HELP = ["使い方: sh bootstrap.sh <command> [引数]", DOCTOR_HELP, LIBRARY_HELP].join("\n\n");
/** 原因と次の操作を文に持つ error。stack を出さずに文だけを示す。 */
const EXPECTED = [UsageError, ServiceError, LedgerError, LibraryError, RegistryError];

function isExpected(error: unknown): error is Error {
  if (EXPECTED.some((type) => error instanceof type)) return true;
  return error instanceof TypeError && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS");
}

async function main(argv: readonly string[]): Promise<number> {
  const command = COMMANDS.get(argv[0] ?? "");
  if (!command) {
    console.log(HELP);
    return argv[0] === undefined || argv[0] === "--help" ? 0 : 1;
  }
  try {
    return await command(argv.slice(1));
  } catch (error) {
    if (!isExpected(error)) throw error;
    console.error(error.message);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
