// plugin の script の振り分け。bin/bootstrap.sh から呼ばれる。
import { LedgerError } from "../templates/workspace/tools/ledger.ts";
import { DOCTOR_HELP, doctorCommand, UsageError } from "./doctor/command.ts";
import { ServiceError } from "./workspace/service.ts";

const COMMANDS: ReadonlyMap<string, (argv: readonly string[]) => Promise<number>> = new Map([
  ["doctor", doctorCommand],
]);

async function main(argv: readonly string[]): Promise<number> {
  const command = COMMANDS.get(argv[0] ?? "");
  if (!command) {
    console.log(`使い方: sh bootstrap.sh <command> [引数]\n\n${DOCTOR_HELP}`);
    return argv[0] === undefined || argv[0] === "--help" ? 0 : 1;
  }
  try {
    return await command(argv.slice(1));
  } catch (error) {
    const known =
      error instanceof UsageError ||
      error instanceof ServiceError ||
      error instanceof LedgerError ||
      (error instanceof TypeError && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS"));
    if (!known) throw error;
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
