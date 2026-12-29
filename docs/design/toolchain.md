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

## DR-004: clasp を残し、認証を user 自身の OAuth client に替える

**Status:** Accepted (decision ledger `did=0a7675e4`。user が C1 を選んだ)

**Context:** clasp の README は、clasp に同梱された既定の OAuth client を 2027-03-01 に無効にすると告知している。廃止されるのは既定の client であり、clasp 本体の廃止の告知は 2026-12-29 の時点で見つかっていない。この日以降は、user が自分の Google Cloud project に作った OAuth client で login する必要がある。

**Decision:** Google Cloud の personal mode で user 本人だけが使える Desktop app の OAuth client を作り、`bun x clasp login --creds <JSON の path>` で login する。build・push・library の追加は clasp のまま変えない。

| id  | 案                                                     | 点  | 却下の理由                                                                                      |
| --- | ------------------------------------------------------ | --- | ----------------------------------------------------------------------------------------------- |
| C1  | clasp を残し、personal mode の OAuth client で login する | 76  | 採用                                                                                            |
| C3  | Apps Script API を呼ぶ小さな client を Bun で自作する  | 51  | refresh token の保管を自前で負い、clasp を前提とする段をすべて書き直す                          |
| C0  | 既定の OAuth client を使い続ける                       | 47  | 2027-03-01 以降は login できない                                                                |
| C2  | clasp を community 版の `gws script` に替える          | 45  | release が 2026-03-31 で止まり、Google は開発の中心を `gwscli` に移した。client の作成も省けない |

Google 公式の Workspace CLI (`gwscli`) は Apps Script の command を持たないので、clasp の代わりにならない。

**Consequences:**

- 利点: 変更が doctor の login の段に収まり、DR-001 と DR-003 の設計をそのまま使える。
- 利点: personal mode の client は、アプリの審査が要らず、test user の token のように 7 日で期限が切れない。
- 欠点: user の手操作に client の作成が 1 回加わる — Mitigation: doctor が作成の画面を開き、押す場所を示す。
- 欠点: client secret を含む JSON が端末に残る — Mitigation: Claude と doctor は JSON の path だけを扱い、中身を出力しない (NR-001)。
- 欠点: personal mode の client で clasp が動くことは未検証である — Mitigation: Phase 1 の最初に試し、動かない時は、OAuth の同意画面を手で設定した client に切り替える (公開状態が Testing の client は token が 7 日で切れるので、login のし直しが要る)。

### login の段の判定

`bun x clasp show-authorized-user --json` の出力で判定する。clasp 3.4.1 を Bun 1.5.0 で動かし、偽の認証情報で `clientType` の 2 つの値を確かめた。無効な token でも `loggedIn` は `true` になるので、`email` も見る。

| 出力                                      | 判定 | 次の操作                                      |
| ----------------------------------------- | ---- | --------------------------------------------- |
| `loggedIn` が `false`                     | fail | client を作り、`--creds` を付けて login する  |
| `clientType` が `google-provided`         | fail | 自分の client を作り、login し直す            |
| `clientType` が `user-provided` で `email` が無い | fail | network を確かめ、作成済みの client で login し直す |
| `clientType` が `user-provided` で `email` がある | pass | なし                                          |

SessionStart hook は network に触れない (plugin-spec.md の NFR) ので、`email` を取りに行くこの command を呼ばず、login の段を skip とする。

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
