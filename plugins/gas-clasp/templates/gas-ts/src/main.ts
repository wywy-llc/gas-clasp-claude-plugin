// ここで export した関数が、GAS の画面の関数の一覧と trigger に出る。export するのは関数だけにする。
import { setupMessage } from "./setup";

/** push した code が GAS で動くことを確かめる関数。 */
export function checkSetup(): void {
  console.log(setupMessage(new Date()));
}
