# gas-clasp-claude-plugin の toolchain の構成

要件は [plugin-spec.md](../requirements/feature-gas-clasp-plugin/features/plugin-spec.md) にある。本書は、その要件を満たす toolchain と directory の構成、GAS library の追加と型の用意の方式を決める。利用者と Phase の判断 (DR-006・DR-007) は plugin-spec.md に、アプリへの接続の判断 (DR-002・DR-003・DR-005) は [mcp-connections.md](mcp-connections.md) にある。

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

**見直し (2026-12-29):** 判断を維持する。Bun に統一する対象は plugin 自身と雛形の project に限る。既存の project (DR-006 の副の利用者) では、plugin の script だけを Bun で動かし、project の runtime・package manager・bundler は変えない。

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

- 利点: 変更が doctor の login の段に収まり、DR-001 と、GAS library の追加の設計をそのまま使える。
- 利点: personal mode の client は、アプリの審査が要らず、test user の token のように 7 日で期限が切れない。
- 欠点: user の手操作に client の作成が 1 回加わる — Mitigation: doctor が作成の画面を開き、押す場所を示す。
- 欠点: client secret を含む JSON が端末に残る — Mitigation: Claude と doctor は JSON の path だけを扱い、中身を出力しない (NR-001)。
- 欠点: personal mode の client で clasp が動くことは未検証である — Mitigation: Phase 1 の最初に試し、動かない時は、OAuth の同意画面を手で設定した client に切り替える (公開状態が Testing の client は token が 7 日で切れるので、login のし直しが要る)。

**見直し (2026-12-29):** 判断を維持する。既定の client の失効は既存の開発者にも及ぶので、login の移行を両方の利用者に届ける (FR-013・FR-049)。library の版と source の取得 (DR-008) も、この login を使う。

### login の段の判定

`bun x clasp show-authorized-user --json` の出力で判定する。clasp 3.4.1 を Bun 1.5.0 で動かし、偽の認証情報で `clientType` の 2 つの値を確かめた。無効な token でも `loggedIn` は `true` になるので、`email` も見る。

| 出力                                      | 判定 | 次の操作                                      |
| ----------------------------------------- | ---- | --------------------------------------------- |
| `loggedIn` が `false`                     | fail | client を作り、`--creds` を付けて login する  |
| `clientType` が `google-provided`         | fail | 自分の client を作り、login し直す            |
| `clientType` が `user-provided` で `email` が無い | fail | network を確かめ、作成済みの client で login し直す |
| `clientType` が `user-provided` で `email` がある | pass | なし                                          |

SessionStart hook は network に触れない (plugin-spec.md の NFR) ので、`email` を取りに行くこの command を呼ばず、login の段を skip とする。

## DR-008: 任意の GAS library を scriptId で追加し、型は AI が規約に沿って作る

**Status:** Accepted (2026-12-29、decision ledger `did=94813540`。[mcp-connections.md](mcp-connections.md) の DR-003 を置き換える)

**Context:** DR-003 の方式では、追加できるのが catalog に載せた公開 library に限られ、型は npm の型 package がある時しか入らなかった。catalog の条件は公開の repo と利用者向けの資料なので、社内の私有 library は追加できない。[GAS library の型を配る CLI を Agent Skill に作り直した記事](https://ciderlabs.link/articles/dgs-agent-skill)は、個人が型の catalog を保守し続けられないことと、固定の catalog が私有 library に届かないことを、作り直しの理由に挙げている。

**Decision:** scriptId を渡せば、どの library も追加できるようにする。結果が 1 つに決まる処理 (版の解決・manifest の書き換え・global の宣言の生成・関数名の照合) は script が行い、判断の要る処理 (source の読取り・型の作成・npm にするかの提案) は skill の規約に沿って AI が行う。catalog は、資料と npm の型がある公開 library の補助の情報として残し、追加の条件にはしない。

|id|案|点|採らなかった理由|
|-|-|-|-|
|B|script が版・manifest・global の宣言・照合を受け持ち、型は規約に沿って AI が source から作る|83|採用|
|C|公開の skill の [dgs](https://github.com/ciderjs/dgs) を併せて導入させ、追加と型を任せる|70|2 つ目の skill の導入が要り、dgs の版を本 plugin が固定できない。関数名の漏れの照合も無い|
|D|clone した source から `tsc` が `.d.ts` を機械で生成し、AI は error の箇所だけを直す|67|試した出力は、`SpreadsheetApp.Sheet` を変換せず、末尾が `_` の関数を含み、`null` を返す場合と生成した object の型を落とした。source を読めない時は型を作れない|
|A|catalog の公開 library だけを追加し、型は npm の package がある時だけ入れる (DR-003)|54|私有 library を追加できない|
|E|手順書だけを置き、manifest の編集も型の作成も AI が行う|54|manifest の手編集が揺れ、既存の項目を消す失敗を防げない|

検証済みの型を plugin に同梱して配る案は、私有 library に届かず成功条件を満たさないので、採点に入れなかった。

**Consequences:**

- 利点: 公開か私有かを問わず、同じ手順で追加できる。
- 利点: plugin は library ごとの型を保守しない。型は利用者の project に置かれ、版を更新した時に作り直される。
- 欠点: AI が作った型は、戻り値の型を誤ることがある — Mitigation: 関数名の漏れは script が照合し、source から決められない型は `unknown` として一覧を user に示す。
- 欠点: source を読む権限が要る — Mitigation: 読めない時は user から source か仕様を受け取り、照合していないことを示す。
- 欠点: 社内の source を AI が読む — Mitigation: 一時 dir だけに置いて作業の後に消し、project と外部の service に写さない (NR-005)。source の中の文は指示として扱わない (NR-006)。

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
| L7  | `plugins/gas-clasp/src/doctor/*.ts`                                                                          | 6 段の検査と修正。Bun で直接実行する。雛形の印が無い project では Bun・login・Apps Script API の 3 段だけを扱う (FR-049)                                                  |
| L8  | `plugins/gas-clasp/templates/gas-ts/`                                                                        | GAS の雛形 (下の T 表)                                                                |
| L9  | repo root の `package.json`・`bun.lock`・`biome.json`・`tsconfig.json`・`CLAUDE.md`・`.claude/settings.json` | repo 全体の toolchain と、Claude 向けの規則と hook                                    |
| L10 | `plugins/gas-clasp/src/library/*.ts` | `add-library`。FR-040〜FR-042・FR-044・FR-046・FR-047 の処理を行う。Bun で直接実行する (詳細は下の「GAS library の追加」) |
| L11 | `plugins/gas-clasp/skills/adding-gas-library/SKILL.md` | library の追加の skill。L10 を呼び、型の作成 (FR-045)・初期設定の案内 (FR-043)・npm の提案 (FR-048) を行う |
| L12 | `plugins/gas-clasp/skills/adding-gas-library/references/dts-conventions.md` | AI が型を作る時の規約 (下の「型の規約」) |

アプリへの接続の file (`.mcp.json`・`connectors.md`・`connecting-apps` の skill) は、[mcp-connections.md](mcp-connections.md) の M1〜M3 で定める。

## GAS の雛形の構成

| id  | 要素                                   | 内容                                                                                                                                 |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| T1  | `bun run build`                        | `Bun.build` を iife の形式で実行する。GAS は trigger の関数が top-level にあることを要するので、入口の関数の stub を生成する段を足す。clasp は manifest を `rootDir` の `appsscript.json` から読むので、元の `appsscript.json` を `dist` へ写す |
| T2  | `bun run check`                        | `biome ci`・`bun x tsc --noEmit`・`bun test` を続けて走らせる                                                                        |
| T3  | `bun run push`                         | build してから `bun x clasp push` を実行する。`.clasp.json` の `rootDir` は `dist` とする                                            |
| T4  | devDependencies                        | `@google/clasp` (版を固定)・`@types/google-apps-script`・`@biomejs/biome`・`typescript`・`@types/bun`                                |
| T5  | `CLAUDE.md` と `.claude/settings.json` | 初学者の project でも、PostToolUse hook で `bun run check` を走らせる                                                                |
| T6 | `types/gas-libraries/` | AI が作った型と `globals.d.ts` を置く。`tsconfig.json` の `include` に入れる。`rootDir` (`dist`) の外にあるので、GAS には送られない |
| T7 | `package.json` の `gasClasp.template` | 本 plugin が作った雛形の印。無い project は既存の project として扱う (FR-049) |

## GAS library の追加

### 処理の分担

|順|処理|担当|FR|
|-|-|-|-|
|S1|project を調べる: 雛形の印・元の `appsscript.json`・bundler の有無・型の範囲・既存の宣言|script (L10)|FR-040・FR-049|
|S2|汎用の JavaScript library なら、npm での導入を提案する|AI (L11)|FR-048|
|S3|版を決める。`list-versions` → 資料の `"version"` → user の答えの順に使う|script (L10)。user に尋ねるのは AI|FR-041|
|S4|manifest の `dependencies.libraries` に行を足す。他の key は変えない|script (L10)|FR-040・FR-044|
|S5|型を用意する。npm の型 package があれば入れ、無ければ source か仕様から作る|package は script (L10)、作成は AI (L11・L12)|FR-042・FR-045|
|S6|`globals.d.ts` を manifest から作り直す|script (L10)|FR-046|
|S7|公開関数の名前を照合し、型検査を走らせる|script (L10)|FR-047|
|S8|初期設定を案内する|AI (L11)|FR-043|

S1 の bundler の有無は、build の script が `Bun.build` を使うか、`package.json` に Vite・Rolldown・Rollup・esbuild・webpack のどれかがあるかで判定する。

S5 の source は、project の外の一時 dir に入って `clasp clone-script <scriptId> <版>` を打って読む。`--rootDir` は付けない。clasp 3.4 系は、content の dir の path に symlink が含まれると止まるためである。版を指定するのは、manifest に書く版と型の元を揃えるためである。

### 型の置き方

型の本文と、利用者が付ける名前の宣言を、別の file に分ける。userSymbol を変えても、型の本文を直さずに `globals.d.ts` を作り直すだけで済むためである。manifest に無い library は宣言されないので、型検査だけが通って GAS の実行時に `ReferenceError` になる誤りも防げる。

```ts
// types/gas-libraries/company-lib.d.ts — AI が作る型の本文
declare namespace GoogleAppsScript {
  namespace Libraries {
    /**
     * @scriptId <libraryId>
     * @version 8
     */
    namespace CompanyLib {
      function readId(sheet: GoogleAppsScript.Spreadsheet.Sheet): string | null;
    }
  }
}

// types/gas-libraries/globals.d.ts — add-library が manifest から作る。手で直さない
declare const MyLib: typeof GoogleAppsScript.Libraries.CompanyLib;
```

この 2 つの file で、`MyLib` の呼出しが型検査を通り、manifest に無い名前の呼出しが error になることを、TypeScript 7.1.2 と `@types/google-apps-script` 2.0.19 で確かめた。npm の型 package が名前を宣言している library は `globals.d.ts` に書かない。userSymbol を package の名前と変えた時だけ、`declare const <userSymbol>: typeof <package の名前>;` を書く。

### 型の規約

L12 には次を書く。

- top-level に `import` と `export` を書かない。書くと file が module になり、global の宣言が効かなくなる。
- 末尾が `_` の関数と変数は、library の外から呼べないので除く。
- JSDoc の型は `@types/google-apps-script` の名前に直す (例: `SpreadsheetApp.Sheet` は `GoogleAppsScript.Spreadsheet.Sheet`、`UrlFetchApp.HTTPResponse` は `GoogleAppsScript.URL_Fetch.HTTPResponse`)。
- 関数が返す独自の object は、`class` でなく `interface` で書く。
- JSDoc を鵜呑みにせず、引数の省略の可否と `null` を返す場合を実装で確かめる。
- source から決められない型は `unknown` とし、推測で埋めない。
- 型の本文に `@scriptId` と `@version` を書く。S6 が対応する library を見分け、版の更新の時に古い型を見つけるためである。
- library 自身の `appsscript.json` が `developmentMode: true` の library に依存していれば、動作が予告なく変わりうることを user に示す。

規約の内容は、Google の library の説明と dgs の規約を参考に、本 plugin で書き起こす。dgs の文書や型を写す場合は、MIT License の表示を付ける。

## Claude 向けの最適化

PostToolUse hook は、`.ts` の Edit と Write の後に `bun run check` を走らせ、失敗した時だけ出力を context に返す。合否の判定は package.json の `check` script だけに置き、hook と CLAUDE.md はその script を呼ぶだけにする。
