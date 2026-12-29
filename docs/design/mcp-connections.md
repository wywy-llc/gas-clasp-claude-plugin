# gas-clasp-claude-plugin の MCP 接続の設計

要件は [plugin-spec.md](../requirements/feature-gas-clasp-plugin/features/plugin-spec.md) にあり、toolchain は [toolchain.md](toolchain.md) にある。本書は、スプレッドシートなどの各種アプリへ user 本人の権限で接続させるために、plugin にどの設定を持たせるかを決める。接続には MCP のほか、公開済みの GAS library を使う経路 (DR-003) と、Google 公式の CLI を使う経路 (DR-005) を含める。

## DR-002: 公式 connector を基本とし、無いアプリだけ remote OAuth の MCP を同梱する

**Status:** Accepted (decision ledger `did=e6b0adc2`。C2 と同点で、user が C1 を選んだ)

**Context:** plugin を入れた user が、自分のアカウントで sign-in するだけで対象アプリの tool を使えるようにしたい。plugin の repo には token も secret も含めない。

**Decision:** 公式の claude.ai connector があるアプリは、その connector を使う。connector の無いアプリだけ、OAuth に対応した remote MCP server を plugin の `.mcp.json` に url だけで定義する。

| id | 案 | 点 | 採らなかった理由 |
|--|--|--|--|
| C1 | 公式 connector を基本とし、無いアプリだけ remote OAuth の MCP を `.mcp.json` に定義する | 78 | 採用 |
| C2 | 公式 connector だけを使い、skill が有効化を案内する | 78 | 公式 connector の無いアプリに届かない。点は同じで、user が C1 を選んだ |
| C3 | `.mcp.json` に OAuth 対応の remote MCP だけを同梱する | 63 | Google のスプレッドシートにも第三者の server を使うことになり、リスクが上がる |
| C4 | Bun 製の local server を同梱し、自前の Google OAuth で token を取る | 53 | refresh token の保管を自前で負い、GCP の設定を初学者に求める |
| C5 | `.mcp.json` の header で、user が発行した token を環境変数から渡す | 33 | Google には個人の token が無く、長期の token が平文で残る |

**Consequences:**

- 利点: token は claude.ai か Claude Code の保管庫が持ち、plugin の repo に secret が入る経路が無い。
- 利点: 公式 connector の無いアプリにも、本人の OAuth で接続できる。
- 欠点: 接続の状態が、connector の一覧と MCP の一覧の 2 か所に分かれる — Mitigation: skill が両方を確かめ、1 つの表にまとめて user に示す。
- 欠点: remote server の提供元を、アプリごとに選んで信頼を確かめる必要がある — Mitigation: 下の「server を同梱する条件」を満たす server だけを `.mcp.json` に入れる。

**補足 (2026-12-29):** [toolchain.md](toolchain.md) の DR-004 により、clasp の login のために Google Cloud の設定が必須になった。C4 の却下理由のうち「GCP の設定を初学者に求める」は案を分ける根拠にならなくなったが、refresh token の保管を自前で負う点は変わらないので、C1 の採用を保つ。

## DR-003: MCP の無いアプリは、公開済みの GAS library を薄い catalog と汎用 script で追加する

**Status:** Accepted (decision ledger `did=3089f030`。決め手の再現性が未実装の案の推定に依るため、1 位の C1 を自動では採らず、user が C1 を選んだ)

**Context:** マネーフォワード クラウド請求書のように、公式 connector も OAuth 対応の remote MCP も無いアプリがある。こうしたアプリには、clasp で公開され script ID で配布される GAS library (例: [mf-invoice-api](https://github.com/wywy-llc/mf-invoice-api)) がある。初学者の GAS project からその library を使えるようにしたい。library の repo を clone して開発する支援は範囲に含めない。

**Decision:** plugin には、library ごとに不変の値だけを持つ薄い catalog と、manifest を書き換える汎用 script を置く。版番号と初期設定の手順は library 側の `llms.txt` を入口とする資料を SoT とし、実行時に読む。

| id | 案 | 点 | 採らなかった理由 |
|--|--|--|--|
| C1 | 薄い catalog + 汎用 script。版は `clasp list-versions` で解決し、初期設定は library の llms.txt から辿る資料を読む | 74 | 採用 |
| C2 | catalog に scriptId と資料の URL を 1 行書き、Claude が資料を読んで manifest を手で編集する | 69 | manifest の手編集が揺れ、版番号に GitHub の tag を書く誤りを防げない |
| C3 | catalog に版・Script Properties の key・callback 名まで複製し、汎用 script で追加する | 66 | library の版が上がるたびに catalog が古くなる |
| C4 | 汎用 script だけを置き、catalog を持たない | 64 | scriptId と初期設定を user が探す。`list-versions` が権限で失敗した時の版の出所が無い |
| C5 | library ごとに専用 skill を同梱し、OAuth の設定まで手順を持たせる | 58 | library の手順全体を複製し、library ごとに保守が増える |
| C6 | 何もしない | 47 | 初学者が README から scriptId と版を探す |

**Consequences:**

- 利点: library の版と手順が更新されても、plugin 側は scriptId と userSymbol が変わらない限り直さずに済む。
- 利点: manifest の編集を script が行うので、同じ依頼から同じ `appsscript.json` が得られる。
- 欠点: llms.txt は自由な Markdown で、版番号を機械で読む欄が無い — Mitigation: 版は `list-versions` を主とし、llms-full.txt の `"version"` は `list-versions` が失敗した時の代わりに留める。
- 欠点: llms.txt を出していない library がある — Mitigation: catalog の資料の欄に README の URL を書き、Claude が README を読む。
- 欠点: アプリ側での client の登録・GAS エディタでの Script Properties の設定 (clasp から設定できない)・初回の OAuth の sign-in の手操作が残る — Mitigation: skill が画面の場所・設定する key・redirect URI・認証方式を示す。これらは plugin-spec.md の NFR の Usability の手操作の数に含めない。
- 欠点: catalog は資料の URL を 1 つしか持たないので、その URL が読めない時の代わりの出所が無い — Mitigation: 読めなかった URL を示して初期設定の案内を止め、版は `list-versions` だけで解決する。

## DR-005: 公式 connector の無い Google アプリは、任意の経路として gwscli で接続する

**Status:** Accepted (2026-12-29 に user が、[toolchain.md](toolchain.md) の DR-004 と合わせて選んだ)

**Context:** Google Chat・Google Tasks・連絡先 (People API) は、connector の registry の検索に公式 connector が出ない。Google の remote MCP server はあるが、client の自動登録 (Dynamic Client Registration) に対応せず、Client ID と Client Secret の入力を求める。そのため、`url` だけで動くという P2 の条件を満たさない。

**Decision:** これらのアプリを使いたい user にだけ、Google 公式の Workspace CLI (`gwscli`) を案内する。環境構築の必須の段には入れない。Google Cloud の project は、DR-004 で作ったものを使う。

**Consequences:**

- 利点: 公式 connector の無い Google アプリに、本人の権限で届く。
- 利点: 使わない user の手操作と依存は増えない。
- 欠点: `gwscli` の command と出力は予告なく変わる — Mitigation: skill には command の引数を書かず、実行時に `gwscli <service> --help` を読む。
- 欠点: `gwscli` の承認の prompt は標準入力で答えるので、shell を共有する agent に対する安全の境界にならない — Mitigation: 最初は `--bundle=readonly` で login し、書込みの権限は依頼に要る command の分だけ足す。承認の prompt は user に見せ、Claude が代わりに答えない。
- 欠点: Chat の書込みには、Google Workspace の account と Chat app の設定が要る — Mitigation: 個人の account の user には、使えないことを先に示す。

Sheets・Docs・Slides・Drive は P1 のままとする。公式 connector と `gwscli` は同じ Google の MCP server を呼ぶので、`gwscli` に替えても接続先は増えないためである。

## 接続の経路

| id | 経路 | 対象 | 認証 | plugin が持つもの |
|--|--|--|--|--|
| P1 | claude.ai の公式 connector | Google Sheets・Docs・Slides・Drive など、公式 connector のあるアプリ | user が connector の設定画面で有効にし、自分のアカウントで sign-in する | 必要な connector の名前の一覧だけ |
| P2 | plugin の `.mcp.json` の remote MCP | 公式 connector の無いアプリ | 初回に user が MCP の認証の画面で OAuth の sign-in をする | server の `type: "http"` と `url` だけ |
| P3 | user の GAS project に追加する公開済みの GAS library | P1 も P2 も無く、GAS library が公開されているアプリ | library の手順に従い、user がアプリ側で client を登録して Client ID と Client Secret を発行し、自分の GAS project の Script Properties に置き、初回の実行で OAuth の sign-in をする | scriptId・userSymbol・型の npm 名・資料の URL だけ (下の「library を catalog に載せる条件」) |
| P4 | user の端末に入れる `gwscli` | 公式 connector の無い Google アプリ (Chat・Tasks・連絡先) | user が DR-004 の project で要る service を有効にし、agent 用の OAuth client を登録して、browser で sign-in する | service の名前と公式の手順の URL だけ |

## plugin の file

| id | path | 役割 |
|--|--|--|
| M1 | `plugins/gas-clasp/.mcp.json` | P2 の server を、`{"mcpServers": {"<名前>": {"type": "http", "url": "<url>"}}}` の形で定義する。`headers` と環境変数の token は書かない |
| M2 | `plugins/gas-clasp/connectors.md` | アプリごとに、P1〜P4 のどれで接続するか、必要な connector の名前と有効化の手順を 1 行ずつ書く。P3 の行は scriptId・userSymbol・型の npm 名・資料の URL (llms.txt、無ければ README) の 4 つだけを持ち、版番号と初期設定の手順は書かない。P4 の行は service の名前と公式の手順の URL だけを持つ。skill と README はこの表を参照し、同じ一覧を他の file に複製しない |
| M3 | `plugins/gas-clasp/skills/connecting-apps/SKILL.md` | 依頼の対象アプリを M2 で引く。P1・P2 なら tool search で tool の有無を確かめ、無ければ P1 は connector の有効化、P2 は MCP の認証を案内する。P3 なら M4 を実行し、資料の URL から初期設定の手順 (Script Properties・redirect URI・callback 関数) を読んで案内する。P4 なら `gwscli auth status` で login と権限を確かめ、足りなければ公式の手順で導入と login を案内する。導入は user の承認の後に行う |
| M4 | `plugins/gas-clasp/src/library/add-library.ts` | P3 の library を user の project に追加する。版は library の scriptId を指す一時 dir で `bun x clasp list-versions` を打って最新を採り、失敗したら資料 (llms.txt から辿る llms-full.txt、無ければ README) にある `dependencies.libraries` の JSON の例の `"version"` を採る。build が `dist` へ写す元の `appsscript.json` の `dependencies.libraries` に userSymbol・libraryId・版・`developmentMode: false` を書き、型の npm 名があれば devDependencies と `tsconfig.json` の `types` に足す (`types` が無ければ `google-apps-script` と `bun` を含めて作る)。同じ libraryId の行があれば行を増やさず、版が最新と違えば両方の版を示して、user が更新を頼んだ時だけ版を書き換える。同じ userSymbol で別の libraryId の行があれば変えずに止める |

## server を同梱する条件

P2 の server は、次をすべて満たすものだけを M1 に入れる。

- OAuth で user 本人として認証し、token を plugin に渡さない。
- 提供元がアプリの開発元か、公開の repo で code を確かめられる。
- `url` だけで動き、`headers` に固定の値を要しない。

## library を catalog に載せる条件

P3 の library は、次をすべて満たすものだけを M2 に載せる。

- 公開の repo で code を確かめられ、その code が scriptId の library と対応すると README などに書かれている。
- アプリへの認証は user の GAS project の中で行い、secret を plugin と Claude に渡さない。
- 利用者向けの資料 (llms.txt か README) に、`appsscript.json` に書く値と初期設定の手順がある。

## 対象アプリと経路

2026-12-21 (A6-A8 は 2026-12-29) に、Claude の connector の registry と各 repo を確かめた結果である。

| id | アプリ | 経路 | 根拠 |
|--|--|--|--|
| A1 | Google Sheets | P1 | 公式 connector がある (`https://sheetsmcp.googleapis.com/mcp/v1`) |
| A2 | Slack | P1 | 公式 connector がある (`https://mcp.slack.com/mcp`) |
| A3 | Notion | P1 | 公式 connector がある (`https://mcp.notion.com/mcp`) |
| A4 | kintone | 対象外 (2026-12-21 に user が除外) | registry に connector が無い。公式の [kintone/mcp-server](https://github.com/kintone/mcp-server) は手元で動く server で、username と password か API token を使い、OAuth に対応していない。そのため P2 の条件を満たさない |
| A5 | マネーフォワード クラウド請求書 ([mf-invoice-api](https://github.com/wywy-llc/mf-invoice-api)) | P3 (2026-12-21 に DR-003 で対象に戻した) | registry にマネーフォワードの connector は無い。GAS の library で、M2 に載せる値は scriptId `1kAOHBDg2JgIT2rRNKIK_x1iERg0Q4IF1uulKs7Q_g8jAn_Y75906TtQ4`・userSymbol `MfInvoiceApi`・型の npm 名 `@wywyjp/mf-invoice-api-types`・資料 `https://wywy-llc.github.io/mf-invoice-api/llms.txt` である。初期設定は llms-full.txt にあり、MF アプリポータルで redirect URI と認証方式 `CLIENT_SECRET_POST` を指定して client を登録し、Script Properties に `CLIENT_ID` と `CLIENT_SECRET` を置き、top-level に `mfCallback` を定義し、redirect URI に利用者側の scriptId を使う |
| A6 | Google Chat | P4 (2026-12-29 に DR-005 で追加) | registry の検索に公式 connector が出ない。`gwscli` の `chat` で読取りと送信ができる |
| A7 | Google Tasks | P4 (同上) | registry の検索に公式 connector が出ない。`gwscli` の `tasks` で一覧・作成・更新ができる |
| A8 | Google の連絡先 (People API) | P4 (同上) | registry の検索に公式 connector が出ない。`gwscli` の `people` で検索ができる。組織の directory の検索には Google Workspace の account が要る |

A1-A3 は P1 で接続できるので、M1 の `.mcp.json` に定義する server は 0 件である。P2 は、公式 connector の無いアプリを後で対象に加える時の経路として残す。A5 は P3 で追加する。A6-A8 は P4 で接続する。

## 未決の事項

- `gwscli` 用の agent の印を付けた OAuth client を、clasp の login にも使えるか。使えなければ、同じ project に client を 2 つ作る — Owner: [TBD:plugin作者]
- Claude デスクトップの Code tab で、plugin の remote MCP の OAuth の画面を初学者が迷わず開けるか — Owner: [TBD:plugin作者]
- 閲覧権限の無い account で `clasp list-versions` が失敗する頻度。M4 の代わりの経路 (資料の `"version"`) がどれだけ使われるかを決める — Owner: [TBD:plugin作者]
- `Bun.build` の iife の出力の中で、library の global (`MfInvoiceApi`) の参照と top-level の `mfCallback` が GAS で解決されるか (T1 の stub の生成で足りるか) — Owner: [TBD:plugin作者]
