/** 動作の確認の時に、実行 log に出す文を作る。 */
export function setupMessage(now: Date): string {
  return `gas-clasp: ${now.toISOString()} に動いた`;
}
