# GAS + clasp 環境構築 plugin

## Context

Google Apps Script (GAS) を手元から clasp で開発するには、runtime の導入から `clasp push` まで 6 段の手順が要る。さらに GAS library を使うと、`appsscript.json` の手書きと、library の型が無いことによる型検査の error が加わる。本 plugin は、Claude デスクトップ (Code tab) で依頼するだけで、次の 2 つを終えられるようにする。

- **環境構築**: 「GAS で〜したい」と頼むと、`clasp push` が成功する状態まで環境を整える。
- **library の追加**: 社内の私有 library を含む任意の GAS library を、scriptId を渡すだけで追加する。型の無い library は、規約に沿って AI が `.d.ts` を作る。

利用者は次の 2 者で、優先順位を付ける (DR-006)。

|利用者|解く問題|届ける機能|
|-|-|-|
|主: 初学者 (Bun・Node・npm・clasp を使ったことがない人)|環境構築のどこかの段で止まる|環境構築の 6 段・library の追加・アプリへの接続のすべて|
|副: 既存の GAS 開発者 (clasp の project をすでに持つ人)|私有 library の型が無い。既定の OAuth client の失効で login できなくなる|library の追加と型・login の移行だけ。project の道具と build の設定は変えない (FR-049)|

- **配布者**: plugin の作者。個人の marketplace repo で配布し、保守する。
- **採用の経緯**: 6 案を採点して D 案 (plugin 化) を採用した (decision ledger `did=8926e215`、87 点)。toolchain は Bun を中心とする構成を採用した (`did=00463671`、85 点)。2026-12-29 に構想を見直し、利用者 (DR-006)・Phase の順番 (DR-007)・library の追加方式 (DR-008) を決め直した。

設計判断 (DR) の置き場所と、見直しの結果は次のとおりである。

|DR|判断|置き場所|2026-12-29 の見直しの結果|
|-|-|-|-|
|DR-001|toolchain を Bun に統一する|[toolchain.md](../../../design/toolchain.md)|維持。対象を plugin と雛形に限り、既存の project には当てない|
|DR-002|公式 connector を基本とする|[mcp-connections.md](../../../design/mcp-connections.md)|維持。実装は Phase 3 とする|
|DR-003|公開済みの library を catalog から追加する|[mcp-connections.md](../../../design/mcp-connections.md)|DR-008 で置き換えた|
|DR-004|clasp の認証を user 自身の OAuth client に替える|[toolchain.md](../../../design/toolchain.md)|維持。既存の開発者にも当てる|
|DR-005|公式 connector の無い Google アプリは gwscli で接続する|[mcp-connections.md](../../../design/mcp-connections.md)|維持。実装は Phase 3 とする|
|DR-006|初学者を主、既存の GAS 開発者を副の利用者とする|本書の Decision Records|新設|
|DR-007|配布を Phase 1、library を Phase 2 に置く|本書の Decision Records|新設|
|DR-008|任意の library を scriptId で追加し、型は AI が規約に沿って作る|[toolchain.md](../../../design/toolchain.md)|新設|

**Constraints:**

- clasp は Bun の上で動かす。clasp 3.3.0 の `engines.node` は `>=20.0.0` だが、Bun 1.4.4 の上でも `--version` と `show-authorized-user` が Node と同じ結果を返した。Bun 上の `clasp push` は未検証である。
- clasp 3 系は TypeScript を変換しないので、TS の project は push の前に別途 build する。
- `clasp login` は browser の OAuth で承認する。Claude は password を入力しない。
- clasp に同梱された既定の OAuth client は、2027-03-01 に無効になる。login には、user の Google Cloud project に作った Desktop app の OAuth client の JSON を `--creds` で渡す。
- clasp の版は npm にある版から選ぶ。2026-12-29 の時点で npm の最新は 3.4.1 で、GitHub に release がある 3.5.0 は npm に無い。
- Apps Script API の有効化は、user が https://script.google.com/home/usersettings で toggle を押して行う。
- GAS library を project に追加するには、その library の script に対する閲覧以上の権限が要る ([Google の説明](https://developers.google.com/apps-script/guides/libraries))。
- AI が型を作るには library の source が要る。source は `clasp clone-script` で読み、読めない時は user が source か仕様を渡す。

## Scope

### In Scope

- Claude Code plugin 1 本。中身は skill・doctor・SessionStart hook・`/gas-setup` command・library の追加の script である。
- doctor による段ごとの検査と、足りない段の修正。
- macOS と Windows での Bun の導入 (Windows は Phase 3)。
- TypeScript を既定とする project の雛形の生成と、build してから push する流れ。
- 個人の marketplace repo での配布。
- clasp の login に使う、user 自身の OAuth client の作成の案内 (DR-004)。既定の client で login 済みの既存の開発者の移行を含む。
- 任意の GAS library (公開・社内の私有) の、scriptId による追加と版の更新 (DR-008)。
- 型の無い library の `.d.ts` を、規約に沿って AI が source か仕様から作ることと、その照合 (DR-008)。
- 汎用の JavaScript library を GAS library として頼まれた時に、npm での導入を提案すること (DR-008)。
- 既存の clasp project への、library の追加と login の移行 (DR-006)。
- スプレッドシートなどのアプリへの、user 本人の権限での MCP 接続の案内 (DR-002)。
- 公式 connector の無い Google アプリ (Chat・Tasks・連絡先) への、`gwscli` による任意の接続の案内 (DR-005)。

### Out of Scope

- GAS の業務 code を書く支援 — Reason: 構築の後の開発支援であり、別の plugin か skill の範囲である。
- 既存の project の package manager・bundler・build・push の設定の変更 — Reason: 構成の組合せが多く、動いている project を壊す危険がある (DR-006 の C 案)。
- library の型を集めて plugin に同梱し、配り続けること — Reason: 個人では library の更新に追従できず、私有 library には届かない (DR-008)。
- GAS library の repo を clone して開発する支援 (npm・Node で build と deploy をする repo への doctor の対応) — Reason: user が対象を library を使う側に限った (2026-12-21)。型を作るために source を一時 dir へ読み込むことは、これに含めない。
- Linux への対応 — Reason: user の指定は Mac と Windows である。
- 組織の plugin catalog への掲載 — Reason: user の指定は個人の marketplace repo である。
- clasp を包む MCP server — Reason: 採点で D 案に負けた F 案である。
- Google Workspace の管理者が API を禁じた環境の解除 — Reason: user の権限の外にある。
- kintone への接続 — Reason: 公式の OAuth 対応の MCP 接続が無く、user が対象から外した (設計は [mcp-connections.md](../../../design/mcp-connections.md))。

## Phases

順番の理由は DR-007 にある。Phase 1 は、既定の OAuth client が無効になる 2027-03-01 より前に終える。

|Phase|Goal|Exit Criteria|
|-|-|-|
|Phase 1|macOS で環境構築が動き、marketplace から install できる (FR-001・FR-003・FR-010〜FR-016・FR-020・FR-021・FR-023・FR-030・FR-031)|新しい macOS の user が marketplace から plugin を install し、手操作が 4 回以下のまま `clasp push` が成功する|
|Phase 2|macOS で任意の GAS library を追加できる。既存の project にも追加できる (FR-040〜FR-049)|catalog に無い私有 library を scriptId で追加した後に、雛形の project では `bun run push` が exit 0 で終わり、npm で管理する既存の TypeScript project では型検査に新しい error が出ない|
|Phase 3|Windows・SessionStart hook・JS の雛形・アプリへの接続に対応する (FR-002・FR-011 の Windows の部分・FR-022・FR-050〜FR-052)|Windows 11 で Phase 1 と Phase 2 の判定が通り、GAS 以外の folder では hook が何も出力しない|

## Decision Records

### DR-006: 初学者を主、既存の GAS 開発者を副の利用者とする

**Status:** Accepted (2026-12-29、decision ledger `did=c5494654`)

**Context:** これまでの利用者は clasp 未経験の初学者だけだった。社内の私有 library を追加できるようにすると、それをすでに使っている既存の開発者にも用途が生まれる。既定の OAuth client の失効 (DR-004) は、既存の開発者の login も止める。

**Decision:** 初学者を主の利用者とする。既存の開発者には、library の追加と型・login の移行だけを届け、project の道具と build の設定は変えない。

|id|案|点|採らなかった理由|
|-|-|-|-|
|B|初学者を主、既存の開発者を副とし、副には library と login だけを届ける|83|採用|
|A|初学者だけを対象にする (変更前)|71|既存の project に library を追加する入口が無く、私有 library を持つ人に届かない|
|D|初学者用と開発者用の 2 本の plugin に分ける|65|login と版の固定が 2 本に分かれ、片方だけ古くなる|
|C|両者を同格とし、npm や Vite の構成の build と push も doctor が直す|53|既存の設定の書き換えが要り、NR-003 と衝突する|
|E|既存の開発者だけを対象にする|36|初学者の環境構築という元の目的を満たさない|

**Consequences:**

- 利点: 初学者の 6 段と手操作の上限 (4 回) は変わらない。
- 利点: 既存の開発者の project で書き換えるのは、manifest の library の行と型に関わる設定だけになる。
- 欠点: 既存の開発者も、plugin の script を動かすために Bun の導入が要る — Mitigation: 導入の前に承認を求め、project の package manager は変えない。
- 欠点: 既存の project の構成は多様で、manifest の場所が 1 つに決まらないことがある — Mitigation: 候補を示して user に選ばせ、決まるまで書き換えない。

### DR-007: 配布を Phase 1、library の追加を Phase 2 に置く

**Status:** Accepted (2026-12-29、decision ledger `did=ff079a95`)

**Context:** 変更前は、配布が最後の Phase 3 にあり、Phase 2 には hook・Windows・JS の雛形・library・gwscli の 5 種類が集まっていた。既定の OAuth client は 2027-03-01 に無効になるので、自分の client で login する手順は、その前に利用者へ届いている必要がある。

**Decision:** macOS の環境構築と配布を Phase 1、library の追加と既存の project の入口を Phase 2、Windows・hook・JS の雛形・アプリへの接続を Phase 3 とする。

|id|案|点|採らなかった理由|
|-|-|-|-|
|B|環境構築と配布 → library → Windows・hook・JS・アプリへの接続|83|採用|
|E|環境構築と配布 → Windows と hook → library|65|Windows の対応が遅れると、library も遅れる|
|D|環境構築 → library → Windows など → 配布|61|配布が最後なので、期限の前に install できない|
|C|library → 環境構築と配布 → 残り|53|library の追加は login を前提にし、初学者の login も期限に遅れかねない|
|A|環境構築 → hook・Windows・JS・library・gwscli → 配布 (変更前)|50|Phase 2 の 1 項目が詰まると配布まで止まり、期限の前に install できない|

**Consequences:**

- 利点: 配布に要るのは manifest 2 file だけなので、Phase 1 の作業はほとんど増えない。
- 利点: Phase 1 と Phase 2 は macOS だけで確かめられる。
- 欠点: Windows の利用者は、2027-03-01 までに本 plugin を使えない見込みである — Mitigation: Phase 3 までは、doctor が Windows に未対応であることを示して止まり、README に login の移行の手順の URL を載せる。

## Functional Requirements

### 起動と案内 (P0/P1)

| ID     | EARS Pattern                                                                    | Requirement                                                                                                        | Priority | Phase   | Depends | Acceptance Criteria                                                                  |
| ------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------- | ------- | ------- | ------------------------------------------------------------------------------------ |
| FR-001 | WHEN user が GAS・clasp・スプレッドシートの自動化を依頼した場合                 | plugin の skill が起動し、doctor を検査と修正の mode で実行しなければならない。library の追加だけの依頼は FR-040 で扱う                                      | P0       | Phase 1 | FR-010  | 「GAS でスプレッドシートを自動化したい」とだけ頼んだ session で、doctor が実行される |
| FR-002 | WHEN `appsscript.json` か `.clasp.json` を含む folder で session が始まった場合 | SessionStart hook は doctor を検査だけの mode で実行し、fail の段がある時だけ案内を context に出さなければならない | P1       | Phase 3 | FR-010  | fail の段がある folder でだけ案内が 1 件出る                                         |
| FR-003 | WHEN user が `/gas-setup` を実行した場合                                        | plugin は doctor を検査と修正の mode で実行しなければならない                                                      | P0       | Phase 1 | FR-010  | command を 1 回実行すると doctor が最後の段まで進む                                  |

### doctor の検査と修正 (P0)

| ID     | EARS Pattern                                                          | Requirement                                                                                                                                                                                        | Priority | Phase   | Depends | Acceptance Criteria                                         |
| ------ | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------- | ------- | ----------------------------------------------------------- |
| FR-010 | WHEN doctor を実行した場合                                            | doctor は Bun・clasp・login・Apps Script API・project の file・build の 6 段をこの順に検査し、段ごとに pass・fail・skip のどれかを 1 行で出し、fail が 1 つでもあれば非 0 で終了しなければならない | P0       | Phase 1 | —       | 6 段の行と exit code が出力に揃う                           |
| FR-011 | IF Bun が無いか、plugin が固定した版より古い場合 THEN                 | doctor は OS に合う導入手段 (macOS は Homebrew か公式の install script、Windows は winget か公式の PowerShell script) を示し、user が承認した後に固定した版以上の Bun を入れなければならない       | P0       | Phase 1 (macOS)・Phase 3 (Windows) | FR-010  | 導入した後の `bun --version` が固定した版以上を返す         |
| FR-012 | IF clasp が無いか、plugin が固定した版と違う場合 THEN                 | doctor は plugin が固定した版の clasp を雛形の devDependencies に入れ、`bun x clasp` で使える状態にしなければならない。既存の project では FR-049 に従う                                                                              | P0       | Phase 1 | FR-011  | `bun x clasp --version` が固定した版を返す                  |
| FR-013 | IF clasp の認証情報が無いか無効である場合、または既定の OAuth client で login している場合 THEN | doctor は、使える OAuth client の JSON が無ければ Google Cloud の personal mode の画面を開いて Desktop app の client の作成と Apps Script API・Drive API の有効化を案内し、JSON の path を受け取って `clasp login --creds <path>` を起動し、user が browser で承認するまで待たなければならない | P0       | Phase 1 | FR-012  | 承認した後の再検査で `show-authorized-user --json` の `clientType` が `user-provided` になり、login の段が pass になる |
| FR-014 | IF Apps Script API が無効である場合 THEN                              | doctor は設定 page の URL と押す toggle を示し、user が有効にした後に API の段を検査し直さなければならない                                                                                         | P0       | Phase 1 | FR-013  | 有効にした後の再検査で API の段が pass になる               |
| FR-015 | IF project の file (`.clasp.json`・`appsscript.json`) が無い場合 THEN | doctor は新規に作るか既存の scriptId を clone するかを user に選ばせ、TypeScript を既定とする雛形を生成しなければならない。雛形の `package.json` には、本 plugin が作った印として `gasClasp.template` を書く                                                                          | P0       | Phase 1 | FR-014  | 雛形の生成後に project の段が pass になる                   |
| FR-016 | WHEN doctor を再び実行した場合                                        | doctor は pass 済みの段の状態を変えずに、fail の段から修正を続けなければならない                                                                                                                   | P0       | Phase 1 | FR-010  | 全段 pass の状態で 2 回実行しても、file の変更が 0 件である |

### build と push (P0/P2)

| ID     | EARS Pattern                           | Requirement                                                                                 | Priority | Phase   | Depends | Acceptance Criteria                         |
| ------ | -------------------------------------- | ------------------------------------------------------------------------------------------- | -------- | ------- | ------- | ------------------------------------------- |
| FR-020 | WHERE project が TypeScript である場合 | plugin は push の前に build しなければならない。FR-015 で生成する雛形では、build の出力 dir を clasp の `rootDir` にしなければならない | P0       | Phase 1 | FR-015  | push した script に変換後の JS が入っている |
| FR-021 | WHEN doctor の全段が pass した場合     | doctor は `clasp push` の成功をもって環境構築の完了を確定しなければならない                 | P0       | Phase 1 | FR-020  | `clasp push` が exit 0 で終わる             |
| FR-022 | WHERE user が JavaScript を選んだ場合  | plugin は build の段を skip とし、bundler を使わない雛形を生成しなければならない            | P2       | Phase 3 | FR-015  | build の段が skip と出る                    |
| FR-023 | WHEN `clasp push` か `clasp deploy` が成功した場合 | plugin は Claude in Chrome で user の Chrome に script editor か Web アプリの URL を開き、関数一覧・trigger・実行結果を読んでデプロイと動作を確かめなければならない | P0 | Phase 1 | FR-021 | Chrome の画面から、push した関数が一覧にあることと、検証用の関数の実行結果が読める |

### GAS library の追加 (P0/P1)

設計は [toolchain.md](../../../design/toolchain.md) の DR-008 と「GAS library の追加」にある。

|ID|EARS Pattern|Requirement|Priority|Phase|Depends|Acceptance Criteria|
|-|-|-|-|-|-|-|
|FR-040|WHEN user が scriptId (か script の URL) を渡して library の追加を頼んだ場合、または `connectors.md` で P3 とされたアプリを使いたいと依頼した場合|skill は `add-library` を実行し、元の `appsscript.json` の `dependencies.libraries` に userSymbol・libraryId・解決した版・`developmentMode: false` を書かなければならない。library が公開か私有か、catalog にあるかを追加の条件にしてはならない。userSymbol は user の指定、catalog の値、skill が示す案の順に決め、案を使う時は user に示す|P0|Phase 2|FR-013|catalog に無い私有 library の scriptId を渡した session で、manifest に libraryId の行が入る。「マネーフォワードの請求書を GAS から使いたい」とだけ頼んだ session では、libraryId `1kAOHBDg2JgIT2rRNKIK_x1iERg0Q4IF1uulKs7Q_g8jAn_Y75906TtQ4` の行が入る|
|FR-041|WHEN `add-library` が版を解決する場合|`add-library` は一時 dir で `clasp list-versions <scriptId> --json` を打って最大の版番号を採らなければならない。失敗した時は、catalog の資料にある `dependencies.libraries` の JSON の例の `"version"`、user が答えた版番号の順に採る。版を推測してはならない|P0|Phase 2|FR-040|manifest の `version` が整数の文字列で、GitHub の release tag (`v2.0.2` など) ではない。`list-versions` が失敗する私有 library では、user に版番号を尋ねる|
|FR-042|WHERE catalog の行に型の npm 名がある場合|`add-library` はその package を devDependencies に入れ、`tsconfig.json` の `compilerOptions.types` に足さなければならない。`types` が無い時は、導入済みの `@types` の package を含めて作る。この場合は FR-045 の型の作成を行わない|P1|Phase 2|FR-040|mf-invoice-api の関数を呼ぶ code で型検査が通る|
|FR-043|WHEN library を追加した場合|skill は、catalog か user が示した資料 (llms.txt から辿る全文、無ければ README) を読み、アプリ側での client の登録 (redirect URI は利用者側の scriptId から作る・資料が指定する認証方式)・Script Properties に置く key と設定画面の場所・top-level に置く callback 関数を案内しなければならない。資料が無い library では、source か仕様から読み取れた key と callback だけを示し、資料で確かめていないと書く|P1|Phase 2|FR-040|mf-invoice-api の追加の後に、利用者側の scriptId を含む redirect URI・`CLIENT_SECRET_POST`・`CLIENT_ID`・`CLIENT_SECRET`・`mfCallback` が案内に出る|
|FR-044|WHEN 同じ libraryId の行がある project で `add-library` を再び実行した場合|`add-library` は行を増やしてはならない。既存の版が最新と違う時は、今の版と最新の版を示し、user が更新を頼んだ時だけ版を書き換えなければならない。版を書き換えた時は、AI が作った型を新しい版の source から作り直し、FR-047 の照合をやり直す|P1|Phase 2|FR-040|2 回実行した後の `dependencies.libraries` に同じ libraryId の行が 1 つだけあり、更新を頼まない実行では版が変わらない|
|FR-045|WHERE TypeScript の project で、library の型の npm package が無い場合|skill は、project の外の一時 dir で `clasp clone-script <scriptId> <版>` を打って source を読み、`dts-conventions.md` に沿って `types/gas-libraries/<名前>.d.ts` を作り、一時 dir を消さなければならない。source を読めない時は、user から source か仕様を受け取って作る|P0|Phase 2|FR-041|型の npm package が無い私有 library を追加した project で、公開関数の名前・引数・戻り値の型が editor の補完に出る|
|FR-046|WHEN library を追加した場合、または manifest の userSymbol が変わった場合|`add-library` は、manifest に登録された library だけを `types/gas-libraries/globals.d.ts` に宣言し直さなければならない。型の本文は、`@scriptId` の値と libraryId の一致で選ぶ|P0|Phase 2|FR-045|userSymbol を `CompanyLib` から `MyLib` に変えて同期すると、型の本文を変えずに `MyLib.` の補完が効き、`CompanyLib.` は型検査で error になる|
|FR-047|WHEN AI が型を作った場合|`add-library` は、source の公開関数の名前 (末尾が `_` の関数を除く) と `.d.ts` の関数の名前を照合し、漏れか余りがあれば非 0 で終わらなければならない。照合の後に project の型検査を走らせる。仕様だけから作った型は照合を skip とし、source と照合していないことを user に示す|P0|Phase 2|FR-045・FR-046|`.d.ts` から公開関数を 1 つ消すと照合が非 0 で終わり、消した関数の名前が出る|
|FR-048|WHEN bundler を使う project で、npm にある汎用の JavaScript library (dayjs・lodash など) を GAS library として追加するよう頼まれた場合|skill は manifest を変える前に npm での導入を提案し、user が選んだ方法で入れなければならない。GAS の API に依存する library と私有 library には提案しない|P1|Phase 2|FR-040|雛形の project で「dayjs を GAS library で入れて」と頼むと、manifest を変えずに npm での導入を提案する|
|FR-049|WHERE `gasClasp.template` の印が無い既存の clasp project の場合|doctor は Bun・login・Apps Script API の 3 段だけを検査と修正の対象とし、残りの段を skip としなければならない。clasp は `bun x @google/clasp@<固定した版>` で動かす。plugin は、package manager・bundler・build・`rootDir` の設定を変えてはならず、型の package は project の lockfile が示す package manager で入れる|P0|Phase 2|FR-010・FR-013|npm で管理する既存の TypeScript project に私有 library を追加した後の git の差分が、manifest・型の file・型に関わる設定だけである|

### アプリへの接続 (P1/P2)

|ID|EARS Pattern|Requirement|Priority|Phase|Depends|Acceptance Criteria|
|-|-|-|-|-|-|-|
|FR-050|WHEN user が `connectors.md` で P4 とされたアプリを使いたいと依頼した場合|skill は `gwscli` の有無と login を確かめ、足りなければ公式の手順の URL を示し、user が承認した後に導入して、読取りだけの権限での login を案内しなければならない|P2|Phase 3|FR-013|「Google Tasks の一覧を見たい」とだけ頼んだ session で、導入の承認を求め、login の後に `gwscli auth status` が Tasks の読取りの権限を示す|
|FR-051|WHERE user が P4 のアプリを依頼していない場合|plugin は `gwscli` の導入も案内もしてはならない|P2|Phase 3|FR-050|環境構築だけを頼んだ session の出力に `gwscli` が出ない|
|FR-052|WHEN user が `connectors.md` で P1 か P2 とされたアプリを使いたいと依頼した場合|skill は接続の tool があるかを確かめ、無ければ P1 は公式 connector の有効化、P2 は MCP の認証の手順を案内しなければならない|P1|Phase 3|—|connector が無効の session で「スプレッドシートを読んで」と頼むと、Google Sheets の connector を有効にする手順が出る|

### 配布 (P1)

| ID     | EARS Pattern                                                        | Requirement                                                                      | Priority | Phase   | Depends        | Acceptance Criteria                             |
| ------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------- | ------- | -------------- | ----------------------------------------------- |
| FR-030 | WHEN user が marketplace repo を追加して plugin を install した場合 | plugin は、その版に含まれる skill・command・hook のすべてを使える状態にしなければならない | P1 | Phase 1 | FR-001・FR-003 | install した直後の session で、Phase 1 の版では環境構築の skill と `/gas-setup` が使える |
| FR-031 | WHEN plugin の版を上げた場合                                        | plugin は固定する clasp の版を plugin の版と同じ変更の中で更新しなければならない | P1       | Phase 1 | FR-012         | 版を上げる commit に clasp の版の変更が含まれる |

## Negative Requirements

| ID     | The system SHALL NOT...                                                        | Reason                                          | Severity |
| ------ | ------------------------------------------------------------------------------ | ----------------------------------------------- | -------- |
| NR-001 | Google の password・OAuth token と、library が使う Client Secret を入力・表示・記録しない。OAuth client の JSON と `~/.clasprc.json` は path だけを扱い、中身を出力せず、project の folder に写さない | 認証情報の漏洩を防ぐため                        | Critical |
| NR-002 | user の承認なしに OS へ software (Bun・Homebrew・winget の package・`gwscli`) を入れない | 初学者の端末の状態を勝手に変えないため          | High     |
| NR-003 | 既存の `.clasp.json`・`appsscript.json`・source file を上書きしない。ただし、FR-040・FR-044 の `dependencies.libraries` の行の追加と承認された版の更新、FR-042・FR-046 の型に関わる設定 (`tsconfig.json` の `types` と `include`・`.claspignore` の `*.d.ts` の行) の追加、承認された `rootDir` の書き換え (FR-020 の Edge Case) は除き、他の key は保つ | user の code と script の紐付けを失わせないため | High     |
| NR-004 | GAS の project ではない folder で、hook が出力を出さない                       | 他の作業の context を汚さないため               | High     |
| NR-005 | 私有 library の source を project の folder・git・外部の service に写さず、scriptId を plugin の repo の catalog に載せない。user が渡した source も同じに扱う | 社内の code と識別子の漏洩を防ぐため | Critical |
| NR-006 | 読み込んだ library の source を実行せず、その中の comment や文字列を Claude への指示として扱わない | 第三者の code が端末と作業を操作するのを防ぐため | High |

## Non-Functional Requirements

| Category        | Requirement                                                  | Metric                                                        | Priority |
| --------------- | ------------------------------------------------------------ | ------------------------------------------------------------- | -------- |
| Usability       | 環境構築 (FR-010〜FR-021) の user の手操作を Bun の導入承認・OAuth client の作成 (Google Cloud の画面での API の有効化を含む)・login・Apps Script API の toggle に限る。plugin の install と、GAS library の追加 (FR-040〜FR-048 の版・source の受渡しと、FR-043 の初期設定) の手操作は数に含めない | 初学者 3 名の試行で、環境構築の手操作が 1 人あたり 4 回以下 | P0       |
| Performance     | hook の検査は network に触れずに終える                       | 1 回あたり 2 秒以下                                           | P1       |
| Compatibility   | 対象の環境で動く                                             | macOS 14 以上 (Phase 1 から)・Windows 11 (Phase 3 から)、Bun は plugin が固定した版以上。既存の project は、clasp 3 系を使うものを対象とする     | P0       |
| Maintainability | 検査と修正の実装を 1 つにし、skill・hook・command が共有する | doctor と `add-library` の実装がそれぞれ 1 か所                                        | P1       |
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
| FR-010 | Phase 3 より前の版を Windows で実行した | IF OS が Windows で、版が Windows に未対応である場合 THEN | 未対応であることと、login の移行の手順の URL を示し、端末を変えずに止める | P1 |
| FR-020      | 雛形の印がある project の `.clasp.json` の `rootDir` が、build の出力 dir と違う | IF `rootDir` が build の出力 dir を指さない場合 THEN | build の段を fail と出し、`rootDir` の書き換えを提案して、user が承認した時だけ `rootDir` の値だけを書き換える (NR-003) | P1 |
| FR-015      | user が誤った scriptId を指定した                      | IF clone が失敗した場合 THEN                                  | scriptId の確かめ方を示し、入力を求め直す                           | P1       |
| FR-021      | push の前に build が失敗した                           | IF build が非 0 で終わった場合 THEN                           | push せずに build の error を示す                                   | P0       |
| FR-023 | Claude in Chrome が接続されていない | IF Chrome の拡張機能に接続できない場合 THEN | 接続の手順を示し、接続されるまでは確かめる URL と見る項目を user に示す | P1 |
| FR-023 | Chrome で Google の sign-in 画面が出た | IF 検証の途中で sign-in を求められた場合 THEN | Claude は入力せず、user に sign-in を頼み、終わってから検証を続ける | P0 |
| FR-041 | 閲覧権限の無い account で `clasp list-versions` が失敗した | IF `list-versions` が非 0 で終わった場合 THEN | FR-041 の順で代わりの版を採り、版と出所を示す。library の追加にも閲覧以上の権限が要るので、library の持ち主に共有を頼む必要があることも示す | P1 |
| FR-041 | library に版が 1 つも無い | IF `list-versions` が 0 件を返した場合 THEN | manifest を変えずに止め、library の持ち主に版の作成を頼むよう示す。`developmentMode: true` で代えない | P1 |
| FR-041 | どの出所からも版が決まらない | IF 版を解決できなかった場合 THEN | manifest を変えずに止め、GAS エディタのライブラリ追加画面で版を確かめる手順を示す | P1 |
| FR-040 | 渡された値が scriptId ではない | IF scriptId の形に合わず、URL からも取り出せない場合 THEN | manifest を変えずに止め、「プロジェクトの設定」の画面で scriptId を確かめる手順を示す | P1 |
| FR-040 | 同じ userSymbol で別の libraryId の行がある | IF `dependencies.libraries` に userSymbol が同じで libraryId が違う行がある場合 THEN | manifest を変えずに止め、重なる行と userSymbol を示す | P1 |
| FR-040 | 書き換える `appsscript.json` が 1 つに決まらない | IF build の出力を除いた候補が 0 件か 2 件以上である場合 THEN | 候補を示して user に選ばせ、決まるまで書き換えない | P1 |
| FR-040 | 私有 library を使う script を、他の人も実行する | IF 追加した library が一般に公開されていない場合 THEN | script を使う人にも library の閲覧以上の権限を共有するよう、持ち主に頼む必要があると示す | P1 |
| FR-042 | `tsconfig.json` に `compilerOptions.types` が無い | IF `types` が無い場合 THEN | 雛形では `google-apps-script`・`bun`・型の npm 名を並べ、既存の project では導入済みの `@types` の package も並べて、型の自動読込みが外れても型検査が落ちないようにする | P1 |
| FR-045 | source を読む権限が無い | IF `clone-script` が非 0 で終わった場合 THEN | user に source か仕様 (関数の名前・引数・戻り値) を file か chat で渡すよう頼む。どちらも無ければ、型を `any` として追加するか、追加をやめるかを user に選ばせる | P0 |
| FR-045 | source から型を決められない値がある | IF 引数か戻り値の型が source から読み取れない場合 THEN | 型を推測せずに `unknown` とし、該当する関数の一覧を user に示す | P1 |
| FR-046 | 同じ userSymbol の宣言が、別の道具か手書きの `.d.ts` にすでにある | IF 型の範囲に同じ名前の宣言がある場合 THEN | 宣言を重ねずに既存の型を使い、その file の場所を示す | P1 |
| FR-047 | 照合か型検査が落ちた | IF 漏れ・余り・新しい型の error がある場合 THEN | AI が `.d.ts` を直して照合からやり直す。直らなければ、残った error を示し、追加が完了していないと報告する | P0 |
| FR-047 | 既存の project に、追加の前から型の error がある | IF 追加の前の型検査が落ちている場合 THEN | 追加の前後の error を比べ、増えた error だけを失敗と数える | P1 |
| FR-049 | 既存の project が JavaScript だけで、`tsconfig.json` が無い | IF 型検査の設定が無い場合 THEN | manifest だけを書き換え、型の作成と照合を skip とする | P1 |
| FR-049 | 型の file が clasp の `rootDir` の中に入る | IF 型の範囲が `rootDir` の中にしか無い場合 THEN | `.claspignore` に `**/*.d.ts` を足す。`.claspignore` が無ければ、clasp の既定の pattern も一緒に書く (file を作ると既定の pattern が効かなくなるため) | P1 |
| FR-043 | 資料の URL が読めない | IF 資料の URL の取得が 404 か network の error で終わった場合 THEN | 読めなかった URL を示して初期設定の案内を止める。版は `list-versions` で解決できた時だけ書く | P1 |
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
| FR-030      | [TBD:plugin作者] 別環境で install する                   | その版の skill・command・hook が使える         |
| FR-031      | [TBD:plugin作者] 版を上げる commit を見る                | clasp の版の変更が含まれる |
| FR-011      | `bun --version`                                          | 固定した版以上             |
| FR-012      | `bun x clasp --version`                                  | 固定した版                 |
| FR-013      | `bun x clasp show-authorized-user --json`                | `clientType` が `user-provided` で、`email` がある |
| FR-016      | [TBD:plugin作者] doctor を 2 回実行して git の差分を見る | 2 回目の差分が 0 件        |
| FR-021      | `bun run push`                                           | exit 0                     |
| FR-023 | [TBD:plugin作者] push の後に Claude in Chrome で script editor を開く | 関数一覧と実行結果が読める |
| FR-002      | [TBD:plugin作者] GAS ではない folder で hook を起動する  | 出力が空                   |
| FR-040 | [TBD:plugin作者] 雛形の project で `add-library` を、試験用の私有 library と mf-invoice-api に対して実行し、`bun run push` を打つ | どちらも libraryId の行が入り、push が exit 0 |
| FR-041 | [TBD:plugin作者] `list-versions` を失敗・0 件にする fake で `add-library` の test を走らせる | 失敗では資料の `"version"` か user の答えが採られ、0 件では manifest が変わらない |
| FR-042 | `bun run check` | exit 0 |
| FR-043 | [TBD:plugin作者] skill の案内を eval で確かめる | Script Properties の key・redirect URI・callback 関数が出る |
| FR-044 | [TBD:plugin作者] `add-library` を 2 回実行して manifest を見る | 同じ libraryId の行が 1 つで、更新を頼まない実行では版が変わらない |
| FR-045 | [TBD:plugin作者] 試験用の私有 library の追加を eval で確かめ、`clone-script` を失敗させる場合も試す | 規約に沿う `.d.ts` ができ、一時 dir が残らない。失敗させた時は source か仕様を求める |
| FR-046 | [TBD:plugin作者] userSymbol を変えて同期し、型検査を走らせる | 新しい名前は通り、古い名前は error になる |
| FR-047 | [TBD:plugin作者] `.d.ts` から公開関数を 1 つ消して照合する | 非 0 で終わり、関数の名前が出る |
| FR-048 | [TBD:plugin作者] dayjs の追加を頼む eval を走らせる | npm での導入を提案し、manifest が変わらない |
| FR-049 | [TBD:plugin作者] npm の TypeScript project に library を追加し、git の差分を見る | 差分が manifest・型の file・型に関わる設定だけである |
| FR-050 | [TBD:plugin作者] skill の案内を eval で確かめ、login の後に `gwscli auth status` を打つ | 導入の承認を求め、読取りの権限が示される |
| FR-051 | [TBD:plugin作者] 環境構築だけを頼む eval を走らせる | 出力に `gwscli` が出ない |
| FR-052 | [TBD:plugin作者] connector を無効にした session の eval を走らせる | connector を有効にする手順が出る |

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
| FR-040, FR-041, FR-042, FR-044, FR-046, FR-047 | [TBD:plugin作者] | `add-library` (L10) | add |
| FR-040, FR-043, FR-045, FR-048 | [TBD:plugin作者] | library の追加の skill と型の規約 (L11・L12) | add |
| FR-049 | [TBD:plugin作者] | doctor と `add-library` の既存の project の扱い (L7・L10) | add |
| FR-040, FR-043 | [TBD:plugin作者] | P3 の catalog (mcp-connections.md の M2) | add |
| FR-050, FR-051, FR-052 | [TBD:plugin作者] | 接続の経路の一覧と案内の skill (mcp-connections.md の M1〜M3) | add |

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
| catalog | `connectors.md` (mcp-connections.md の M2) の P3 の行。資料のある公開 library の scriptId・userSymbol・型の npm 名・資料の URL を持つ。catalog に無い library も追加できる |
| 私有 library | 一般に公開されておらず、共有された人だけが使える GAS library である。社内の library がこれに当たる |
| userSymbol | 利用者側の `appsscript.json` で library に付ける名前。code ではこの名前で library を呼ぶ |
| `.d.ts` | TypeScript の型だけを書く file である。実行される code は入らず、GAS にも送らない |
| bundler | 複数の file と npm の package を 1 つの JavaScript にまとめる道具である。雛形では `Bun.build` を使う |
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
| library の資料の host (GitHub Pages など) | 版の代わりの出所と初期設定の手順を読めない | 読めなかった資料の URL を示して初期設定の案内を止め、版は `list-versions` か user の答えで決める |
| library の source (Apps Script API) | AI が型を作れない | user が渡した source か仕様から作る |

## Assumptions

- Claude デスクトップの Code tab は、marketplace から入れた plugin の skill・hook・command を CLI と同じように実行する。
- 初学者は Google アカウントを持ち、browser で login できる。
- 初学者は Chrome に Claude in Chrome の拡張機能を入れ、Claude デスクトップと接続できる。
- 初学者の端末には、Homebrew か winget で software を入れる権限がある。
- 初学者の account で、Google Cloud の project を作れる。
- library を追加する user は、その library の script に対する閲覧以上の権限を持つ。

## Open Questions

- personal mode の OAuth client で `clasp login --creds` と `clasp push` が成功するか — Owner: [TBD:plugin作者]
- Google の Workspace AI Tools Addendum (2027-02-01 に発効し、AI agent に Google の MCP の利用を求める) が、Claude が clasp で Apps Script API を呼ぶ使い方に及ぶか — Owner: [TBD:plugin作者]
- Apps Script API が無効であることを、clasp の error 文以外で検出する手段 — Owner: [TBD:plugin作者]
- Bun 上の `clasp push` が成功するか (試験用の GAS project で `bun x clasp push` を実行して確かめる) — Owner: [TBD:plugin作者]
- build が生成する trigger 関数の stub が、script editor の関数一覧と `onOpen` の実行で効くか (push の後の Chrome での検証で確かめる) — Owner: [TBD:plugin作者]
- library の callback 関数 (`mfCallback` など) を、build の stub の生成で top-level に出せるか — Owner: [TBD:plugin作者]
- 閲覧だけの権限の account で、`clasp list-versions` と版を指定した `clasp clone-script` が成功するか。失敗するなら、user から版と source を受け取る経路が主になる — Owner: [TBD:plugin作者]
- clasp 2 系を使う既存の project も対象に加えられるか (固定した版の clasp が書く認証情報を、2 系でも読めるか) — Owner: [TBD:plugin作者]
