# gas-clasp-claude-plugin の toolchain の構成

要件は [plugin-spec.md](../requirements/feature-gas-clasp-plugin/features/plugin-spec.md) にある。本書は、その要件を満たす toolchain と directory の構成を決める。

## DR-001: toolchain を Bun に統一する

**Status:** Accepted (decision ledger `did=00463671`)

**Context:** plugin repo と、doctor が生成する GAS の雛形の toolchain を決める必要があった。user は build・lint・test・Claude 向けの最適化まで、すべてを Bun で統一することを求めた。

**Decision:** Bun と Biome を使い、clasp も Bun の上で動かす。doctor の初段は、Node の導入ではなく Bun の導入とする。

| id  | 案                                                            | 点  | 却下の理由                                                                        |
| --- | ------------------------------------------------------------- | --- | --------------------------------------------------------------------------------- |
| C1  | Bun + Biome、clasp も Bun で動かす                            | 85  | 採用                                                                              |
| C2  | C1 の Biome を oxlint と別の formatter に替える               | 75  | formatter を別に選ぶ必要があり、道具と設定が 1 つずつ増える                       |
| C3  | C1 に加え、doctor を `bun build --compile` の実行 file で配る | 74  | 署名の無い binary を Gatekeeper と SmartScreen が止め、初学者が自力で許可しにくい |
| C4  | Bun + Biome、clasp は Node で動かす                           | 63  | Node の導入段と clasp の実行が Bun の外に残る                                     |
| C5  | Bun + ESLint/Prettier、clasp は Node で動かす                 | 54  | 知る必要のある道具が 4 つになり、runtime も 2 つに分かれる                        |

**Consequences:**

- 利点: 初学者が知る必要のある道具は、Bun と Biome の 2 つになる。
- 利点: 合否の判定を `bun run check` の 1 つの command にまとめられる。
- 欠点: Bun 上の `clasp push` は未検証である — Mitigation: 非互換が出た時は Node で clasp を動かす経路へ切り替える ([plugin-spec.md](../requirements/feature-gas-clasp-plugin/features/plugin-spec.md) の Edge Cases の「Bun 上の clasp が非互換の error を出す」の行)。

## plugin repo の構成

layout は、公式 marketplace の plugin の例 (`example-plugin`・`claude-security`) に合わせる。

| id  | path                                                                                                         | 役割                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| L1  | `.claude-plugin/marketplace.json`                                                                            | 個人の marketplace の目録                                                             |
| L2  | `plugins/gas-clasp/.claude-plugin/plugin.json`                                                               | plugin の manifest                                                                    |
| L3  | `plugins/gas-clasp/skills/setting-up-gas/SKILL.md`                                                           | FR-001 の skill                                                                       |
| L4  | `plugins/gas-clasp/commands/gas-setup.md`                                                                    | FR-003 の command                                                                     |
| L5  | `plugins/gas-clasp/hooks/hooks.json`                                                                         | FR-002 の hook。公式の例と同じく `sh "${CLAUDE_PLUGIN_ROOT}/bin/bootstrap.sh"` を呼ぶ |
| L6  | `plugins/gas-clasp/bin/bootstrap.sh`                                                                         | Bun が無ければ導入を提案し、あれば doctor を起動する                                  |
| L7  | `plugins/gas-clasp/src/doctor/*.ts`                                                                          | 6 段の検査と修正。Bun で直接実行する                                                  |
| L8  | `plugins/gas-clasp/templates/gas-ts/`                                                                        | GAS の雛形 (下の T 表)                                                                |
| L9  | repo root の `package.json`・`bun.lock`・`biome.json`・`tsconfig.json`・`CLAUDE.md`・`.claude/settings.json` | repo 全体の toolchain と、Claude 向けの規則と hook                                    |
| L10 | `plugins/gas-clasp/src/library/add-library.ts`                                                               | FR-040〜FR-044 の GAS library の追加。Bun で直接実行する (詳細は [mcp-connections.md](mcp-connections.md) の M4) |

アプリへの接続の file (`.mcp.json`・`connectors.md`・`connecting-apps` の skill) は、[mcp-connections.md](mcp-connections.md) の M1〜M3 で定める。

## GAS の雛形の構成

| id  | 要素                                   | 内容                                                                                                                                 |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| T1  | `bun run build`                        | `Bun.build` を iife の形式で実行する。GAS は trigger の関数が top-level にあることを要するので、入口の関数の stub を生成する段を足す。clasp は manifest を `rootDir` の `appsscript.json` から読むので、元の `appsscript.json` を `dist` へ写す |
| T2  | `bun run check`                        | `biome ci`・`bun x tsc --noEmit`・`bun test` を続けて走らせる                                                                        |
| T3  | `bun run push`                         | build してから `bun x clasp push` を実行する。`.clasp.json` の `rootDir` は `dist` とする                                            |
| T4  | devDependencies                        | `@google/clasp` (版を固定)・`@types/google-apps-script`・`@biomejs/biome`・`typescript`・`@types/bun`                                |
| T5  | `CLAUDE.md` と `.claude/settings.json` | 初学者の project でも、PostToolUse hook で `bun run check` を走らせる                                                                |

## Claude 向けの最適化

PostToolUse hook は、`.ts` の Edit と Write の後に `bun run check` を走らせ、失敗した時だけ出力を context に返す。合否の判定は package.json の `check` script だけに置き、hook と CLAUDE.md はその script を呼ぶだけにする。
