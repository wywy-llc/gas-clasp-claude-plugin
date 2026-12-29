// plugin の script の振り分け。bin/bootstrap.sh から呼ばれる。
import { LedgerError } from "../templates/workspace/tools/ledger.ts";
import { DOCTOR_HELP, doctorCommand, UsageError } from "./doctor/command.ts";
import { sessionStartCommand } from "./doctor/session-start.ts";
import { addLibraryCommand, LIBRARY_HELP, librariesCommand } from "./library/command.ts";
import { LibraryError } from "./library/project.ts";
import { RegistryError } from "./library/registry.ts";
import { PageError } from "./page/check.ts";
import { buildPageCommand, checkPageCommand, PAGE_HELP, pushPageCommand, verifyPageCommand } from "./page/command.ts";
import { RegisteredError } from "./page/registered.ts";
import { WORKSPACE_HELP, workspaceCommand } from "./workspace/command.ts";
import { ServiceError } from "./workspace/service.ts";

const COMMANDS: ReadonlyMap<string, (argv: readonly string[]) => Promise<number>> = new Map([
  ["doctor", doctorCommand],
  ["session-start", sessionStartCommand],
  ["libraries", librariesCommand],
  ["add-library", addLibraryCommand],
  ["workspace", workspaceCommand],
  ["check-page", checkPageCommand],
  ["build-page", buildPageCommand],
  ["push-page", pushPageCommand],
  ["verify-page", verifyPageCommand],
]);
const HELP = ["使い方: sh bootstrap.sh <command> [引数]", DOCTOR_HELP, WORKSPACE_HELP, LIBRARY_HELP, PAGE_HELP].join(
  "\n\n",
);
/** 原因と次の操作を文に持つ error。stack を出さずに文だけを示す。 */
const EXPECTED = [UsageError, ServiceError, LedgerError, LibraryError, RegistryError, PageError, RegisteredError];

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
