# gas-clasp-claude-plugin の MCP 接続の設計

要件は [plugin-spec.md](../requirements/feature-gas-clasp-plugin/features/plugin-spec.md) にあり、toolchain と GAS library の追加方式 (DR-008)・共有 GAS ライブラリ (`tested-gas-libraries.json`。DR-009)・「使える」の基準 (DR-011)・共有 GAS ライブラリの更新の仕組み (DR-016・DR-017)・3 つの repo の分担 (DR-018) は [toolchain.md](toolchain.md) にある。本書は、スプレッドシートなどの各種アプリへ user 本人の権限で接続させるために、plugin にどの設定を持たせるかを決める。接続には MCP のほか、アプリ用の GAS library を使う経路 (P3) と、Google 公式の CLI を使う経路 (DR-005) を含める。

接続の案内の対象は主の利用者 (初学者) で、実装は Phase 4 とする (plugin-spec.md の DR-006・DR-007)。P3 で使う library の追加だけは、Phase 2 で動く。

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

**見直し (2026-12-29):** 判断を維持する。接続の案内は環境構築と library の追加の前提にならないので、Phase 4 に置く (FR-052)。

## DR-003: MCP の無いアプリは、公開済みの GAS library を薄い catalog と汎用 script で追加する

**Status:** Superseded by DR-008 ([toolchain.md](toolchain.md)、2026-12-29)。元の判断の記録は decision ledger `did=3089f030`

**Context:** マネーフォワード クラウド請求書のように、公式 connector も OAuth 対応の remote MCP も無いアプリがある。こうしたアプリには、script ID で配布される GAS library (例: [mf-invoice-api](https://github.com/wywy-llc/mf-invoice-api)) がある。

**元の Decision:** library ごとに不変の値だけを持つ薄い catalog と、manifest を書き換える汎用 script を置く。版番号と初期設定の手順は library 側の `llms.txt` を入口とする資料を SoT とし、実行時に読む。

| id | 案 | 点 | 当時採らなかった理由 |
|--|--|--|--|
| C1 | 薄い catalog + 汎用 script | 74 | 当時の採用 |
| C2 | catalog に scriptId と資料の URL を書き、Claude が manifest を手で編集する | 69 | manifest の手編集が揺れ、版番号に GitHub の tag を書く誤りを防げない |
| C3 | catalog に版・Script Properties の key・callback 名まで複製する | 66 | library の版が上がるたびに catalog が古くなる |
| C4 | 汎用 script だけを置き、catalog を持たない | 64 | scriptId と初期設定を user が探す。`list-versions` が失敗した時の版の出所が無い |
| C5 | library ごとに専用 skill を同梱する | 58 | library の手順全体を複製し、保守が増える |
| C6 | 何もしない | 47 | 初学者が README から scriptId と版を探す |

**置き換えた理由:** 追加できる library が catalog に載せた公開のものに限られ、社内の私有 library に届かなかった。型も npm の型 package がある時しか入らなかった。

**DR-008 に引き継いだもの:** manifest を script が書くこと、版を `list-versions` で決めること、初期設定の手順を library 側の資料から読むことは変えない。catalog は、追加の条件から補助の情報に変えた。

**補足 (2026-12-29):** catalog の値は `connectors.md` から `tested-gas-libraries.json` ([toolchain.md](toolchain.md) の DR-009) へ移し、正本を共有 GAS ライブラリの repo (同書の DR-018) に置いて、動作を確かめた library だけを載せる。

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

**見直し (2026-12-29):** 判断を維持する。任意の経路なので、Phase 4 に置く (FR-050・FR-051)。

## 接続の経路

| id | 経路 | 対象 | 認証 | plugin が持つもの |
|--|--|--|--|--|
| P1 | claude.ai の公式 connector | Google Sheets・Docs・Slides・Drive など、公式 connector のあるアプリ | user が connector の設定画面で有効にし、自分のアカウントで sign-in する | 必要な connector の名前の一覧だけ |
| P2 | plugin の `.mcp.json` の remote MCP | 公式 connector の無いアプリ | 初回に user が MCP の認証の画面で OAuth の sign-in をする | server の `type: "http"` と `url` だけ |
| P3 | user の GAS project に追加する GAS library | P1 も P2 も無く、GAS library があるアプリ | library の手順に従い、user がアプリ側で client を登録して Client ID と Client Secret を発行し、自分の GAS project の設定画面 (plugin-spec.md の DR-014) で Script Properties に置き、初回の実行で OAuth の sign-in をする | アプリの名前と、`tested-gas-libraries.json` の library の `id` だけ (下の「確かめる library を選ぶ条件」)。`tested-gas-libraries.json` に無い library は、user が渡した scriptId で追加する |
| P4 | user の端末に入れる `gwscli` | 公式 connector の無い Google アプリ (Chat・Tasks・連絡先) | user が DR-004 の project で要る service を有効にし、agent 用の OAuth client を登録して、browser で sign-in する | service の名前と公式の手順の URL だけ |

## plugin の file

| id | path | 役割 |
|--|--|--|
| M1 | `plugins/gas-clasp/.mcp.json` | P2 の server を、`{"mcpServers": {"<名前>": {"type": "http", "url": "<url>"}}}` の形で定義する。`headers` と環境変数の token は書かない |
| M2 | `plugins/gas-clasp/connectors.md` | アプリごとに、P1〜P4 のどれで接続するか、必要な connector の名前と有効化の手順を 1 行ずつ書く。P3 の行は `tested-gas-libraries.json` の library の `id` だけを持ち、scriptId・版・資料の URL を写さない。同じ値を 2 つの file に置くと片方だけ古くなるためである。確認の済んでいない library と私有 library の行は載せない (NR-005・NR-008)。P4 の行は service の名前と公式の手順の URL だけを持つ。skill と README はこの表を参照し、同じ一覧を他の file に複製しない |
| M3 | `plugins/gas-clasp/skills/connecting-apps/SKILL.md` | 依頼の対象アプリを M2 で引く。P1・P2 なら tool search で tool の有無を確かめ、無ければ P1 は connector の有効化、P2 は MCP の認証を案内する。P3 なら library の追加の skill ([toolchain.md](toolchain.md) の L11) に渡す。P4 なら `gwscli auth status` で login と権限を確かめ、足りなければ公式の手順で導入と login を案内する。導入は user の承認の後に行う |

**サイトの MCP:** GAS Library Hub の今の MCP (`https://appscripthub.com/api/mcp`) は、M1 に入れず、skill からも呼ばない。library の情報は plugin に同梱した `tested-gas-libraries.json` の写しから読む (DR-009・DR-018)。

library を追加する script と skill は、[toolchain.md](toolchain.md) の L10〜L12 で定める。M2 の P3 の行は L11 も読むので、M2 だけは Phase 2 で P3 の行から作り、P1・P2・P4 の行は Phase 4 で足す。

## server を同梱する条件

P2 の server は、次をすべて満たすものだけを M1 に入れる。

- OAuth で user 本人として認証し、token を plugin に渡さない。
- 提供元がアプリの開発元か、公開の repo で code を確かめられる。
- `url` だけで動き、`headers` に固定の値を要しない。

## 確かめる library を選ぶ条件

共有 GAS ライブラリの repo で動く更新の準備 ([toolchain.md](toolchain.md) の DR-016・DR-018) は、次をすべて満たす library だけを動作の確認 (`verify-library`) にかける。満たすかは Claude が repo と資料を読んで判定し、根拠の URL を PR に残す。保守者は承認の時にそれを見る。この条件を満たすだけでは「使える」とせず、DR-011 の V1〜V4 が通り、保守者が承認してから `tested-gas-libraries.json` に載せる。どの作者の library にも同じ条件を当てる。library を追加できるかの条件にもしない。共有 GAS ライブラリに無い library も、scriptId を渡せば追加できる (FR-040)。

- 公開の repo で code を確かめられ、その code が scriptId の library と対応すると README などに書かれている。
- アプリへの認証は user の GAS project の中で行い、secret を plugin と Claude に渡さない。
- 利用者向けの資料 (llms.txt か README) に、`appsscript.json` に書く値と初期設定の手順がある。
- repo に license が書かれ、業務での利用を禁じていない。

## 対象アプリと経路

2026-12-21 (A6-A8 は 2026-12-29) に、Claude の connector の registry と各 repo を確かめた結果である。

| id | アプリ | 経路 | 根拠 |
|--|--|--|--|
| A1 | Google Sheets | P1 | 公式 connector がある (`https://sheetsmcp.googleapis.com/mcp/v1`) |
| A2 | Slack | P1 | 公式 connector がある (`https://mcp.slack.com/mcp`) |
| A3 | Notion | P1 | 公式 connector がある (`https://mcp.notion.com/mcp`) |
| A4 | kintone | 対象外 (2026-12-21 に user が除外) | registry に connector が無い。公式の [kintone/mcp-server](https://github.com/kintone/mcp-server) は手元で動く server で、username と password か API token を使い、OAuth に対応していない。そのため P2 の条件を満たさない |
| A5 | マネーフォワード クラウド請求書 ([mf-invoice-api](https://github.com/wywy-llc/mf-invoice-api)) | P3 (2026-12-21 に対象に戻し、2026-12-29 から DR-008 の方式で追加する) | registry にマネーフォワードの connector は無い。GAS の library で、動作の確認はまだしていない。ほかの候補と同じ条件と順位で確かめ、通って承認されれば `tested-gas-libraries.json` に載せる。載せる値は scriptId `1kAOHBDg2JgIT2rRNKIK_x1iERg0Q4IF1uulKs7Q_g8jAn_Y75906TtQ4`・userSymbol `MfInvoiceApi`・型の npm 名 `@wywyjp/mf-invoice-api-types`・資料 `https://wywy-llc.github.io/mf-invoice-api/llms.txt` である。初期設定は llms-full.txt にあり、MF アプリポータルで redirect URI と認証方式 `CLIENT_SECRET_POST` を指定して client を登録し、Script Properties に `CLIENT_ID` と `CLIENT_SECRET` を置き、top-level に `mfCallback` を定義し、redirect URI に利用者側の scriptId を使う |
| A6 | Google Chat | P4 (2026-12-29 に DR-005 で追加) | registry の検索に公式 connector が出ない。`gwscli` の `chat` で読取りと送信ができる |
| A7 | Google Tasks | P4 (同上) | registry の検索に公式 connector が出ない。`gwscli` の `tasks` で一覧・作成・更新ができる |
| A8 | Google の連絡先 (People API) | P4 (同上) | registry の検索に公式 connector が出ない。`gwscli` の `people` で検索ができる。組織の directory の検索には Google Workspace の account が要る |

A1-A3 は P1 で接続できるので、M1 の `.mcp.json` に定義する server は 0 件である。P2 は、公式 connector の無いアプリを後で対象に加える時の経路として残す。A5 は、`tested-gas-libraries.json` に載った後に P3 で追加する。A6-A8 は P4 で接続する。

## 未決の事項

- `gwscli` 用の agent の印を付けた OAuth client を、clasp の login にも使えるか。使えなければ、同じ project に client を 2 つ作る — Owner: [TBD:plugin作者]
- Claude デスクトップの Code tab で、plugin の remote MCP の OAuth の画面を初学者が迷わず開けるか — Owner: [TBD:plugin作者]
- 閲覧だけの権限の account で `clasp list-versions` と `clasp clone-script` が成功するか。L10 と L11 の代わりの経路 (資料の `"version"` と、user が渡す版・source) がどれだけ使われるかを決める — Owner: [TBD:plugin作者]
- `Bun.build` の iife の出力の中で、library の global (`MfInvoiceApi`) の参照と top-level の `mfCallback` が GAS で動くか。Bun 1.5.0 の出力では、library の参照は書き換えられずに残り、`mfCallback` は iife の中に入って top-level に出ないことを確かめた。T1 の stub を足した後の GAS での実行は未検証である — Owner: [TBD:plugin作者]