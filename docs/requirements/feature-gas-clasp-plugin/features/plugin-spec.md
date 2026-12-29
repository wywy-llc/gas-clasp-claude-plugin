# GAS + clasp 環境構築 plugin

## Context

Google Apps Script (GAS) を clasp で手元から開発する環境は、runtime の導入から `clasp push` まで 6 段の手順を要する。初学者はこのどこかで止まりやすい。本 plugin は、Claude デスクトップ (Code tab) で初学者が「GAS で〜したい」と頼むだけで、`clasp push` が成功する状態まで環境を整える。

- **主な利用者**: Bun・Node・npm・clasp を使ったことのない初学者。
- **配布者**: plugin の作者。個人の marketplace repo で配布し、保守する。
- **採用の経緯**: 6 案を採点して D 案 (plugin 化) を採用した (decision ledger `did=8926e215`、87 点)。toolchain は Bun を中心とする構成を採用した (`did=00463671`、85 点。構成は [toolchain.md](../../../design/toolchain.md) を参照)。
- **アプリとの接続**: スプレッドシートなどのアプリへは、user 本人の権限で MCP 接続させる。設定の持たせ方は [mcp-connections.md](../../../design/mcp-connections.md) で決めた (`did=e6b0adc2`)。MCP の無いアプリは、公開済みの GAS library を user の project に追加して使わせる (DR-003、`did=3089f030`)。公式 connector の無い Google アプリは、任意の経路として `gwscli` で接続する (DR-005)。
- **clasp の認証**: clasp の既定の OAuth client が 2027-03-01 に無効になるので、user 自身の OAuth client で login する ([toolchain.md](../../../design/toolchain.md) の DR-004、`did=0a7675e4`)。

**Constraints:**

- clasp は Bun の上で動かす。clasp 3.3.0 の `engines.node` は `>=20.0.0` だが、Bun 1.4.4 の上でも `--version` と `show-authorized-user` が Node と同じ結果を返した。Bun 上の `clasp push` は未検証である。
- clasp 3 系は TypeScript を変換しないので、TS の project は push の前に別途 build する。
- `clasp login` は browser の OAuth で承認する。Claude は password を入力しない。
- clasp に同梱された既定の OAuth client は、2027-03-01 に無効になる。login には、user の Google Cloud project に作った Desktop app の OAuth client の JSON を `--creds` で渡す。
- clasp の版は npm にある版から選ぶ。2026-12-29 の時点で npm の最新は 3.4.1 で、GitHub に release がある 3.5.0 は npm に無い。
- Apps Script API の有効化は、user が https://script.google.com/home/usersettings で toggle を押して行う。

## Scope

### In Scope

- Claude Code plugin 1 本。中身は skill・doctor・SessionStart hook・`/gas-setup` command である。
- doctor による段ごとの検査と、足りない段の修正。
- macOS と Windows での Bun の導入。
- TypeScript を既定とする project の雛形の生成と、build してから push する流れ。
- 個人の marketplace repo での配布。
- clasp の login に使う、user 自身の OAuth client の作成の案内 (設計は [toolchain.md](../../../design/toolchain.md) の DR-004)。
- 公式 connector の無い Google アプリ (Chat・Tasks・連絡先) への、`gwscli` による任意の接続の案内 (設計は [mcp-connections.md](../../../design/mcp-connections.md) の DR-005)。
- スプレッドシートなどのアプリへの、user 本人の権限での MCP 接続の案内 (設計は [mcp-connections.md](../../../design/mcp-connections.md))。
- MCP の無いアプリ向けに公開された GAS library (例: マネーフォワード クラウド請求書の [mf-invoice-api](https://github.com/wywy-llc/mf-invoice-api)) の、user の project への追加と初期設定の案内 (設計は [mcp-connections.md](../../../design/mcp-connections.md) の DR-003)。

### Out of Scope

- GAS の業務 code を書く支援 — Reason: 構築の後の開発支援であり、別の plugin か skill の範囲である。
- Linux への対応 — Reason: user の指定は Mac と Windows である。
- 組織の plugin catalog への掲載 — Reason: user の指定は個人の marketplace repo である。
- clasp を包む MCP server — Reason: 採点で D 案に負けた F 案である。
- Google Workspace の管理者が API を禁じた環境の解除 — Reason: user の権限の外にある。
- kintone への接続 — Reason: 公式の OAuth 対応の MCP 接続が無く、user が対象から外した (設計は [mcp-connections.md](../../../design/mcp-connections.md))。
- GAS library の repo を clone して開発する支援 (npm・Node で build と deploy をする repo への doctor の対応) — Reason: user が対象を library を使う側に限った (2026-12-21)。

## Phases

| Phase   | Goal                                        | Exit Criteria                                                                        |
| ------- | ------------------------------------------- | ------------------------------------------------------------------------------------ |
| Phase 1 | macOS で skill・doctor・`/gas-setup` が動く | 新しい macOS の user で、手操作が 4 回以下のまま `clasp push` が成功する             |
| Phase 2 | SessionStart hook と Windows への対応、JS の雛形 (FR-022)、GAS library の追加 (FR-040〜FR-044)、`gwscli` の任意の接続 (FR-050・FR-051) | Windows 11 で Phase 1 と同じ判定が通り、GAS 以外の folder では hook が何も出力せず、雛形の project で mf-invoice-api を追加した後の `bun run push` が exit 0 で終わる |
| Phase 3 | marketplace repo での配布                   | 別の環境で marketplace を追加して install でき、Phase 1 の判定が通る                 |

## Functional Requirements

### 起動と案内 (P0/P1)

| ID     | EARS Pattern                                                                    | Requirement                                                                                                        | Priority | Phase   | Depends | Acceptance Criteria                                                                  |
| ------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------- | ------- | ------- | ------------------------------------------------------------------------------------ |
| FR-001 | WHEN user が GAS・clasp・スプレッドシートの自動化を依頼した場合                 | plugin の skill が起動し、doctor を検査と修正の mode で実行しなければならない                                      | P0       | Phase 1 | FR-010  | 「GAS でスプレッドシートを自動化したい」とだけ頼んだ session で、doctor が実行される |
| FR-002 | WHEN `appsscript.json` か `.clasp.json` を含む folder で session が始まった場合 | SessionStart hook は doctor を検査だけの mode で実行し、fail の段がある時だけ案内を context に出さなければならない | P1       | Phase 2 | FR-010  | fail の段がある folder でだけ案内が 1 件出る                                         |
| FR-003 | WHEN user が `/gas-setup` を実行した場合                                        | plugin は doctor を検査と修正の mode で実行しなければならない                                                      | P0       | Phase 1 | FR-010  | command を 1 回実行すると doctor が最後の段まで進む                                  |

### doctor の検査と修正 (P0)

| ID     | EARS Pattern                                                          | Requirement                                                                                                                                                                                        | Priority | Phase   | Depends | Acceptance Criteria                                         |
| ------ | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------- | ------- | ----------------------------------------------------------- |
| FR-010 | WHEN doctor を実行した場合                                            | doctor は Bun・clasp・login・Apps Script API・project の file・build の 6 段をこの順に検査し、段ごとに pass・fail・skip のどれかを 1 行で出し、fail が 1 つでもあれば非 0 で終了しなければならない | P0       | Phase 1 | —       | 6 段の行と exit code が出力に揃う                           |
| FR-011 | IF Bun が無いか、plugin が固定した版より古い場合 THEN                 | doctor は OS に合う導入手段 (macOS は Homebrew か公式の install script、Windows は winget か公式の PowerShell script) を示し、user が承認した後に固定した版以上の Bun を入れなければならない       | P0       | Phase 1 | FR-010  | 導入した後の `bun --version` が固定した版以上を返す         |
| FR-012 | IF clasp が無いか、plugin が固定した版と違う場合 THEN                 | doctor は plugin が固定した版の clasp を雛形の devDependencies に入れ、`bun x clasp` で使える状態にしなければならない                                                                              | P0       | Phase 1 | FR-011  | `bun x clasp --version` が固定した版を返す                  |
| FR-013 | IF clasp の認証情報が無いか無効である場合、または既定の OAuth client で login している場合 THEN | doctor は、使える OAuth client の JSON が無ければ Google Cloud の personal mode の画面を開いて Desktop app の client の作成と Apps Script API・Drive API の有効化を案内し、JSON の path を受け取って `clasp login --creds <path>` を起動し、user が browser で承認するまで待たなければならない | P0       | Phase 1 | FR-012  | 承認した後の再検査で `show-authorized-user --json` の `clientType` が `user-provided` になり、login の段が pass になる |
| FR-014 | IF Apps Script API が無効である場合 THEN                              | doctor は設定 page の URL と押す toggle を示し、user が有効にした後に API の段を検査し直さなければならない                                                                                         | P0       | Phase 1 | FR-013  | 有効にした後の再検査で API の段が pass になる               |
| FR-015 | IF project の file (`.clasp.json`・`appsscript.json`) が無い場合 THEN | doctor は新規に作るか既存の scriptId を clone するかを user に選ばせ、TypeScript を既定とする雛形を生成しなければならない                                                                          | P0       | Phase 1 | FR-014  | 雛形の生成後に project の段が pass になる                   |
| FR-016 | WHEN doctor を再び実行した場合                                        | doctor は pass 済みの段の状態を変えずに、fail の段から修正を続けなければならない                                                                                                                   | P0       | Phase 1 | FR-010  | 全段 pass の状態で 2 回実行しても、file の変更が 0 件である |

### build と push (P0/P2)

| ID     | EARS Pattern                           | Requirement                                                                                 | Priority | Phase   | Depends | Acceptance Criteria                         |
| ------ | -------------------------------------- | ------------------------------------------------------------------------------------------- | -------- | ------- | ------- | ------------------------------------------- |
| FR-020 | WHERE project が TypeScript である場合 | plugin は push の前に build しなければならない。FR-015 で生成する雛形では、build の出力 dir を clasp の `rootDir` にしなければならない | P0       | Phase 1 | FR-015  | push した script に変換後の JS が入っている |
| FR-021 | WHEN doctor の全段が pass した場合     | doctor は `clasp push` の成功をもって環境構築の完了を確定しなければならない                 | P0       | Phase 1 | FR-020  | `clasp push` が exit 0 で終わる             |
| FR-022 | WHERE user が JavaScript を選んだ場合  | plugin は build の段を skip とし、bundler を使わない雛形を生成しなければならない            | P2       | Phase 2 | FR-015  | build の段が skip と出る                    |
| FR-023 | WHEN `clasp push` か `clasp deploy` が成功した場合 | plugin は Claude in Chrome で user の Chrome に script editor か Web アプリの URL を開き、関数一覧・trigger・実行結果を読んでデプロイと動作を確かめなければならない | P0 | Phase 1 | FR-021 | Chrome の画面から、push した関数が一覧にあることと、検証用の関数の実行結果が読める |

### GAS library の追加 (P1)

| ID     | EARS Pattern | Requirement | Priority | Phase   | Depends | Acceptance Criteria |
| ------ | ------------ | ----------- | -------- | ------- | ------- | ------------------- |
| FR-040 | WHEN user が `connectors.md` で P3 とされたアプリを使いたいと依頼した場合 | skill は `add-library` を実行し、build が `dist` へ写す元の `appsscript.json` の `dependencies.libraries` に catalog の userSymbol・libraryId と、解決した版・`developmentMode: false` を書かなければならない | P1 | Phase 2 | FR-021 | 「マネーフォワードの請求書を GAS から使いたい」とだけ頼んだ session で、manifest に libraryId `1kAOHBDg2JgIT2rRNKIK_x1iERg0Q4IF1uulKs7Q_g8jAn_Y75906TtQ4` の行が入り、`bun run push` が exit 0 で終わる |
| FR-041 | WHEN `add-library` が版を解決する場合 | `add-library` は library の scriptId を指す一時 dir で `bun x clasp list-versions` を打って最新の版を採り、失敗した時は catalog の資料 (llms.txt から辿る全文、無ければ README) にある `dependencies.libraries` の JSON の例の `"version"` を採らなければならない | P1 | Phase 2 | FR-040 | manifest の `version` が整数の文字列で、GitHub の release tag (`v2.0.2` など) ではない |
| FR-042 | WHERE catalog の行に型の npm 名がある場合 | `add-library` はその package を devDependencies に入れ、`tsconfig.json` の `compilerOptions.types` に足さなければならない。`types` が無い時は、雛形が使う `google-apps-script` と `bun` を含めて作る | P1 | Phase 2 | FR-040 | library の関数を呼ぶ code で `bun run check` が通る |
| FR-043 | WHEN library を追加した場合 | skill は catalog の資料 (llms.txt から辿る全文、無ければ README) を読み、アプリ側での client の登録 (redirect URI は利用者側の scriptId から作る・資料が指定する認証方式)・Script Properties に置く key と設定画面の場所・top-level に置く callback 関数を案内しなければならない | P1 | Phase 2 | FR-040 | mf-invoice-api の追加の後に、利用者側の scriptId を含む redirect URI・`CLIENT_SECRET_POST`・`CLIENT_ID`・`CLIENT_SECRET`・`mfCallback` が案内に出る |
| FR-044 | WHEN 同じ libraryId の行がある project で `add-library` を再び実行した場合 | `add-library` は行を増やしてはならない。既存の版が最新と違う時は、今の版と最新の版を示し、user が更新を頼んだ時だけ版を書き換えなければならない | P1 | Phase 2 | FR-040 | 2 回実行した後の `dependencies.libraries` に同じ libraryId の行が 1 つだけあり、更新を頼まない実行では版が変わらない |

### gwscli の任意の接続 (P2)

| ID     | EARS Pattern | Requirement | Priority | Phase   | Depends | Acceptance Criteria |
| ------ | ------------ | ----------- | -------- | ------- | ------- | ------------------- |
| FR-050 | WHEN user が `connectors.md` で P4 とされたアプリを使いたいと依頼した場合 | skill は `gwscli` の有無と login を確かめ、足りなければ公式の手順の URL を示し、user が承認した後に導入して、読取りだけの権限での login を案内しなければならない | P2 | Phase 2 | FR-013 | 「Google Tasks の一覧を見たい」とだけ頼んだ session で、導入の承認を求め、login の後に `gwscli auth status` が Tasks の読取りの権限を示す |
| FR-051 | WHERE user が P4 のアプリを依頼していない場合 | plugin は `gwscli` の導入も案内もしてはならない | P2 | Phase 2 | FR-050 | 環境構築だけを頼んだ session の出力に `gwscli` が出ない |

### 配布 (P1)

| ID     | EARS Pattern                                                        | Requirement                                                                      | Priority | Phase   | Depends        | Acceptance Criteria                             |
| ------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------- | ------- | -------------- | ----------------------------------------------- |
| FR-030 | WHEN user が marketplace repo を追加して plugin を install した場合 | plugin は skill・hook・`/gas-setup` のすべてを使える状態にしなければならない     | P1       | Phase 3 | FR-001〜FR-003 | install した直後の session で 3 つが使える      |
| FR-031 | WHEN plugin の版を上げた場合                                        | plugin は固定する clasp の版を plugin の版と同じ変更の中で更新しなければならない | P1       | Phase 3 | FR-012         | 版を上げる commit に clasp の版の変更が含まれる |

## Negative Requirements

| ID     | The system SHALL NOT...                                                        | Reason                                          | Severity |
| ------ | ------------------------------------------------------------------------------ | ----------------------------------------------- | -------- |
| NR-001 | Google の password・OAuth token と、library が使う Client Secret を入力・表示・記録しない。OAuth client の JSON と `~/.clasprc.json` は path だけを扱い、中身を出力せず、project の folder に写さない | 認証情報の漏洩を防ぐため                        | Critical |
| NR-002 | user の承認なしに OS へ software (Bun・Homebrew・winget の package・`gwscli`) を入れない | 初学者の端末の状態を勝手に変えないため          | High     |
| NR-003 | 既存の `.clasp.json`・`appsscript.json`・source file を上書きしない。ただし FR-040・FR-044 の `dependencies.libraries` の 1 行の追加と、user が承認した版の更新・`rootDir` の書き換え (FR-020 の Edge Case) は除き、他の key は保つ | user の code と script の紐付けを失わせないため | High     |
| NR-004 | GAS の project ではない folder で、hook が出力を出さない                       | 他の作業の context を汚さないため               | High     |

## Non-Functional Requirements

| Category        | Requirement                                                  | Metric                                                        | Priority |
| --------------- | ------------------------------------------------------------ | ------------------------------------------------------------- | -------- |
| Usability       | 環境構築 (FR-010〜FR-021) の user の手操作を Bun の導入承認・OAuth client の作成 (Google Cloud の画面での API の有効化を含む)・login・Apps Script API の toggle に限る。GAS library の初期設定 (FR-043 の client の登録・Script Properties・初回の OAuth の sign-in) の手操作は数に含めず、FR-043 の案内で手順を示す | 初学者 3 名の試行で、環境構築の手操作が 1 人あたり 4 回以下 | P0       |
| Performance     | hook の検査は network に触れずに終える                       | 1 回あたり 2 秒以下                                           | P1       |
| Compatibility   | 対象の環境で動く                                             | macOS 14 以上・Windows 11、Bun は plugin が固定した版以上     | P0       |
| Maintainability | 検査と修正の実装を 1 つにし、skill・hook・command が共有する | doctor の実装が 1 か所                                        | P1       |
| Observability   | 失敗した段と次の操作を初学者が読める日本語で示す             | fail の行がすべて「何が足りないか」と「次に何をするか」を含む | P1       |

## Edge Cases & Error Handling

| Requirement | Scenario                                               | EARS Pattern                                                  | Expected Behavior                                                   | Priority |
| ----------- | ------------------------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------------------- | -------- |
| FR-013      | login の token が期限切れか取り消されている            | IF 認証 error が返った場合 THEN                               | login の段を fail と出し、`clasp login` を案内する                  | P0       |
| FR-013      | 複数の Google アカウントで login している              | IF login した account と使いたい account が違う場合 THEN      | login 中の account 名を示し、切り替えるかを user に問う             | P1       |
| FR-013 | 既定の OAuth client で login 済みである | IF `clientType` が `google-provided` である場合 THEN | login の段を fail と出し、既定の client が 2027-03-01 に無効になることと、自分の client で login し直す手順を示す | P0 |
| FR-013 | 組織の管理者が Google Cloud project の作成を禁じている | IF `resourcemanager.projects.create` の権限の error が出た場合 THEN | 管理者に project の作成の許可か OAuth client の発行を頼む必要があると示し、doctor を止める | P1 |
| FR-013 | 指定した JSON が Desktop app の client ではない | IF clasp が JSON の形式の error で終わった場合 THEN | 中身を表示せずに、Desktop app の client を作り直す手順を示す | P1 |
| FR-013 | client を作った account と login した account が違う | IF `client_user_mismatch` の error が出た場合 THEN | personal mode の client は作った本人しか使えないと示し、同じ account で login し直すよう案内する | P1 |
| FR-014      | Workspace の管理者が Apps Script API を禁じている      | IF toggle を有効にできない場合 THEN                           | 管理者への依頼が要ると示し、doctor を止める                         | P1       |
| FR-011      | Bun がすでに別の手段で入っている                       | IF 既存の Bun が固定した版より古い場合 THEN                   | `bun upgrade` を提案する                                            | P1       |
| FR-012      | Bun 上の clasp が非互換の error を出す                 | IF `bun x clasp` が Node では出ない error で終わった場合 THEN | Node で clasp を動かす経路へ切り替え、Node の導入を user に提案する | P1       |
| FR-011      | Windows の PowerShell の実行 policy が script を止める | IF 実行 policy の error が出た場合 THEN                       | 原因と user が打つ command を示す                                   | P1       |
| FR-020      | 既存の TS project の `.clasp.json` の `rootDir` が build の出力 dir と違う | IF `rootDir` が build の出力 dir を指さない場合 THEN | build の段を fail と出し、`rootDir` の書き換えを提案して、user が承認した時だけ `rootDir` の値だけを書き換える (NR-003) | P1 |
| FR-015      | user が誤った scriptId を指定した                      | IF clone が失敗した場合 THEN                                  | scriptId の確かめ方を示し、入力を求め直す                           | P1       |
| FR-021      | push の前に build が失敗した                           | IF build が非 0 で終わった場合 THEN                           | push せずに build の error を示す                                   | P0       |
| FR-023 | Claude in Chrome が接続されていない | IF Chrome の拡張機能に接続できない場合 THEN | 接続の手順を示し、接続されるまでは確かめる URL と見る項目を user に示す | P1 |
| FR-023 | Chrome で Google の sign-in 画面が出た | IF 検証の途中で sign-in を求められた場合 THEN | Claude は入力せず、user に sign-in を頼み、終わってから検証を続ける | P0 |
| FR-041 | 閲覧権限の無い account で `clasp list-versions` が失敗した | IF `list-versions` が非 0 で終わった場合 THEN | 資料の `"version"` を採り、その版を採ったことと出所を示す | P1 |
| FR-041 | `list-versions` も資料も版を返さない | IF 版を解決できなかった場合 THEN | manifest を変えずに止め、GAS エディタのライブラリ追加画面で最新の版を確かめる手順を示す | P1 |
| FR-040 | 同じ userSymbol で別の libraryId の行がある | IF `dependencies.libraries` に userSymbol が同じで libraryId が違う行がある場合 THEN | manifest を変えずに止め、重なる行と userSymbol を示す | P1 |
| FR-042 | `tsconfig.json` に `compilerOptions.types` が無い | IF `types` が無い場合 THEN | `google-apps-script`・`bun`・型の npm 名を並べた `types` を作り、既存の型の自動読込みが外れて `bun run check` が落ちないようにする | P1 |
| FR-043 | catalog の資料の URL が読めない | IF 資料の URL の取得が 404 か network の error で終わった場合 THEN | 読めなかった URL を示して初期設定の案内を止める。版は `list-versions` で解決できた時だけ書く | P1 |
| FR-043 | user が Client Secret を chat に貼った | IF 依頼文に secret らしい値が含まれた場合 THEN | 値を使わず記録もせず、GAS エディタの Script Properties に user が自分で置くよう案内する | P0 |

## Verification

test runner は `bun test` とする。doctor の起動形は実装時に決まるため、[TBD:plugin作者] とする。

| Requirement | Verification Command                                     | Expected                   |
| ----------- | -------------------------------------------------------- | -------------------------- |
| FR-001      | [TBD:plugin作者] skill の起動を eval で確かめる          | doctor が実行される        |
| FR-003      | [TBD:plugin作者] `/gas-setup` を実行する                 | doctor が最後の段まで進む  |
| FR-010      | [TBD:plugin作者] doctor を検査 mode で起動する           | 6 段の行と exit code       |
| FR-014      | `bun x clasp list`                                       | API 無効の error が出ない  |
| FR-015      | [TBD:plugin作者] 空の folder で doctor を実行する        | 雛形が生成される           |
| FR-020      | [TBD:plugin作者] build してから push する                | 変換後の JS が push される |
| FR-022      | [TBD:plugin作者] JS を選んで doctor を実行する           | build の段が skip          |
| FR-030      | [TBD:plugin作者] 別環境で install する                   | 3 つの機能が使える         |
| FR-031      | [TBD:plugin作者] 版を上げる commit を見る                | clasp の版の変更が含まれる |
| FR-011      | `bun --version`                                          | 固定した版以上             |
| FR-012      | `bun x clasp --version`                                  | 固定した版                 |
| FR-013      | `bun x clasp show-authorized-user --json`                | `clientType` が `user-provided` で、`email` がある |
| FR-016      | [TBD:plugin作者] doctor を 2 回実行して git の差分を見る | 2 回目の差分が 0 件        |
| FR-021      | `bun run push`                                           | exit 0                     |
| FR-023 | [TBD:plugin作者] push の後に Claude in Chrome で script editor を開く | 関数一覧と実行結果が読める |
| FR-002      | [TBD:plugin作者] GAS ではない folder で hook を起動する  | 出力が空                   |
| FR-040 | [TBD:plugin作者] 雛形の project で `add-library` を mf-invoice-api に対して実行し、`bun run push` を打つ | libraryId の行が入り、push が exit 0 |
| FR-041 | [TBD:plugin作者] `list-versions` を失敗させる fake で `add-library` の test を走らせる | 資料の `"version"` が採られる |
| FR-042 | `bun run check` | exit 0 |
| FR-043 | [TBD:plugin作者] skill の案内を eval で確かめる | Script Properties の key・redirect URI・callback 関数が出る |
| FR-044 | [TBD:plugin作者] `add-library` を 2 回実行して manifest を見る | 同じ libraryId の行が 1 つで、更新を頼まない実行では版が変わらない |
| FR-050 | [TBD:plugin作者] skill の案内を eval で確かめ、login の後に `gwscli auth status` を打つ | 導入の承認を求め、読取りの権限が示される |
| FR-051 | [TBD:plugin作者] 環境構築だけを頼む eval を走らせる | 出力に `gwscli` が出ない |

## Code Anchors

行番号は実装時に決まるため [TBD:plugin作者] とし、置く file は [toolchain.md](../../../design/toolchain.md) の L 表と T 表の id で示す。

| Requirement                            | Path:Line        | 役割                                       | 変更種別 |
| -------------------------------------- | ---------------- | ------------------------------------------ | -------- |
| FR-001                                 | [TBD:plugin作者] | skill の本体 (L3)                          | add      |
| FR-002                                 | [TBD:plugin作者] | SessionStart hook (L5・L6)                 | add      |
| FR-003                                 | [TBD:plugin作者] | `/gas-setup` command (L4)                  | add      |
| FR-010                                 | [TBD:plugin作者] | doctor (L7)                                | add      |
| FR-011, FR-012, FR-013, FR-014, FR-016 | [TBD:plugin作者] | doctor の各段 (L7)                         | add      |
| FR-015, FR-022                         | [TBD:plugin作者] | TS と JS の雛形 (L8)                       | add      |
| FR-020, FR-021                         | [TBD:plugin作者] | build と push の段 (T1・T3)                | add      |
| FR-023 | [TBD:plugin作者] | Chrome での検証の手順 (L3 の skill) | add |
| FR-031                                 | [TBD:plugin作者] | clasp の版の固定 (T4)                      | add      |
| FR-030                                 | [TBD:plugin作者] | plugin と marketplace の manifest (L1・L2) | add      |
| FR-040, FR-041, FR-042, FR-044 | [TBD:plugin作者] | `add-library` (L10、mcp-connections.md の M4) | add |
| FR-040, FR-043 | [TBD:plugin作者] | P3 の catalog と案内の skill (mcp-connections.md の M2・M3) | add |
| FR-050, FR-051 | [TBD:plugin作者] | P4 の catalog と案内の skill (mcp-connections.md の M2・M3) | add |

## Glossary

| Term        | Definition                                                                                |
| ----------- | ----------------------------------------------------------------------------------------- |
| GAS         | Google Apps Script。Google の各 service を JavaScript で自動化する実行環境である          |
| clasp       | GAS の project を手元の file と同期する Google 製の CLI である                            |
| doctor      | 本 plugin の検査と修正の本体。6 段を検査し、足りない段を直す                              |
| marketplace | Claude Code の plugin を配る repo。`.claude-plugin/marketplace.json` で plugin を列挙する |
| OAuth       | `clasp login` が使う Google の認可の仕組みである                                          |
| GAS library | 他の GAS project から script ID と版番号を指定して読み込める GAS の project である。版番号は GitHub の release tag とは別の整数である |
| llms.txt    | site の直下 (か subpath) に置く、LLM 向けの資料の索引である。全文を同じ dir の `llms-full.txt` に置く慣習がある |
| catalog     | `connectors.md` (mcp-connections.md の M2) の P3 の行。library ごとに scriptId・userSymbol・型の npm 名・資料の URL だけを持つ |
| OAuth client | Google Cloud の project に登録する、login を求めるアプリの識別情報である。Client ID と Client Secret を JSON で受け取る |
| personal mode | Google Cloud の project の種類の 1 つ。作った本人だけが使える OAuth client を、アプリの審査なしで作れる |
| gwscli      | Google 公式の Workspace CLI。Gmail・Chat・Tasks などを terminal から操作する。Apps Script には対応していない |
| TS          | TypeScript                                                                                |

## Dependencies

| System/API                                | Impact if Unavailable              | Fallback                                   |
| ----------------------------------------- | ---------------------------------- | ------------------------------------------ |
| npm registry                              | clasp・Biome・型定義を入れられない | 失敗を示し、時間を置いた再実行を案内する   |
| Google OAuth                              | login できない                     | login の段を fail と出し、再実行を案内する |
| Google Cloud の personal mode の画面 | OAuth client を作れない | Google Cloud で OAuth の同意画面と Desktop app の client を手で作る手順を示す |
| Apps Script API                           | push できない                      | API の段を fail と出し、有効化を案内する   |
| Homebrew / 公式 install script (macOS)    | Bun を入れられない                 | Bun の公式 site の導入手順の URL を示す    |
| winget / 公式 PowerShell script (Windows) | Bun を入れられない                 | Bun の公式 site の導入手順の URL を示す    |
| GitHub (marketplace repo)                 | install できない                   | repo の URL と状態の確認を案内する         |
| Claude in Chrome | デプロイと動作を画面で確かめられない | 確かめる URL と見る項目を user に示し、user が目で確かめる |
| library の資料の host (GitHub Pages など) | 版の代わりの出所と初期設定の手順を読めない | 読めなかった資料の URL を示して初期設定の案内を止め、版は `list-versions` だけで解決する |

## Assumptions

- Claude デスクトップの Code tab は、marketplace から入れた plugin の skill・hook・command を CLI と同じように実行する。
- 初学者は Google アカウントを持ち、browser で login できる。
- 初学者は Chrome に Claude in Chrome の拡張機能を入れ、Claude デスクトップと接続できる。
- 初学者の端末には、Homebrew か winget で software を入れる権限がある。
- 初学者の account で、Google Cloud の project を作れる。

## Open Questions

- personal mode の OAuth client で `clasp login --creds` と `clasp push` が成功するか — Owner: [TBD:plugin作者]
- Google の Workspace AI Tools Addendum (2027-02-01 に発効し、AI agent に Google の MCP の利用を求める) が、Claude が clasp で Apps Script API を呼ぶ使い方に及ぶか — Owner: [TBD:plugin作者]
- Apps Script API が無効であることを、clasp の error 文以外で検出する手段 — Owner: [TBD:plugin作者]
- Bun 上の `clasp push` が成功するか (試験用の GAS project で `bun x clasp push` を実行して確かめる) — Owner: [TBD:plugin作者]
- build が生成する trigger 関数の stub が、script editor の関数一覧と `onOpen` の実行で効くか (push の後の Chrome での検証で確かめる) — Owner: [TBD:plugin作者]
- library の callback 関数 (`mfCallback` など) を、build の stub の生成で top-level に出せるか — Owner: [TBD:plugin作者]
