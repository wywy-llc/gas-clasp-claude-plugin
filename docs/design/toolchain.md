# gas-clasp-claude-plugin の toolchain の構成

要件は [plugin-spec.md](../requirements/feature-gas-clasp-plugin/features/plugin-spec.md) にある。本書は、その要件を満たす toolchain と directory の構成、GAS library の追加と型の用意の方式、共有 GAS ライブラリ (`tested-gas-libraries.json`) の置き場所・「使える」の基準・共有 GAS ライブラリを更新し続ける仕組みを決める。plugin・共有 GAS ライブラリ・サイトの 3 つの repo の分担 (DR-018) も本書にある。page の URL からの構築の判断 (DR-012) と、作った物を 1 つの作業 folder で管理する判断 (DR-015) も本書に置く。利用者・Phase・作りたい物の作成・道具の導入の承認・API キーの設定の判断 (DR-006・DR-007・DR-010・DR-013・DR-014) は plugin-spec.md に、アプリへの接続の判断 (DR-002・DR-003・DR-005) は [mcp-connections.md](mcp-connections.md) にある。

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

**補足 (2026-12-29):** 判断を維持する。共有 GAS ライブラリの実体は DR-009 の `tested-gas-libraries.json` とする。共有 GAS ライブラリに無い library も scriptId で追加できるが、動作を確かめていないことを示す。

## DR-009: 共有 GAS ライブラリの正本を 1 file にし、plugin は同梱して手元で読む

**Status:** Accepted (2026-12-29、decision ledger `did=a784260f`)。正本の置き場所と受渡しの形は、同じ日に DR-018 で改めた

**Context:** 使い方を伝えるサイト [GAS Library Hub](https://appscripthub.com) (repo は `wywy-llc/gas-library-hub`) は、2026-12-29 の時点で library を 72 件載せているが、動作を確かめた版と日付を持たない。本 plugin の共有 GAS ライブラリとも関係なく更新される。初学者が依頼した時に Claude が選ぶ library と、サイトが使えると説明する library を一致させる必要がある。

**Decision:** 共有 GAS ライブラリの正本を `tested-gas-libraries.json` の 1 file に置く。plugin はその写しを同梱して手元で読む。サイトも同じ file を読み、値を手で書かない。

**名称:** この一覧を「共有 GAS ライブラリ」と呼び、file 名を `tested-gas-libraries.json` とする (2026-12-29 に user が選んだ)。file 名は主に Claude が読むので、中身を表す英語にした。呼び名は人が見るので、初学者が聞き慣れた言葉を使った。2 つは別の語なので、文書で最初に出る所に対応を書く。呼び名だけでは動作を確かめたことが伝わらないので、利用者が最初に目にする所には「動作を確かめた library だけを載せる」と添える。初めの名称は「確認済みの library の一覧」と `verified.json` で、いったん「ライブラリカタログ」と `library-catalog.json` にした。次に呼び名を「GAS 図鑑」、file 名を今の名前にし、「図鑑」が耳慣れないため、呼び名だけを今の名称に選び直した。DR-003 と DR-008 の本文では、同じ物を catalog と書いている。確かめた事実を表す `verified`・`verifiedOn` などの項目名と、command の名前 `verify-library` は変えない。

下の採点は、一覧を plugin の repo とサイトの repo のどちらかに置く前提で行った。正本を 1 file にして plugin に同梱する判断は今も同じで、置き場所だけを DR-018 で共有 GAS ライブラリの repo に替えた。表の `verified.json` は、今の `tested-gas-libraries.json` を指す。

|id|案|点|採らなかった理由|
|-|-|-|-|
|B|plugin の repo の `verified.json` を正本とし、plugin に同梱し、サイトは build 時に読む|87|採用|
|F|plugin の repo だけに一覧を置き、サイトは link するだけにする|75|使える library の活用の方法がサイトに載らない|
|D|サイトの repo の静的な JSON を正本とし、plugin が実行時に取る|73|確認した plugin の版と一覧の版が結び付かず、取得の失敗で library を選べなくなる|
|C|サイトの DB を正本とし、plugin が実行時に MCP で問い合わせる|65|サイトの停止で選べなくなり、外部の文が Claude の context に入る。確認の記録の転記も要る|
|A|`connectors.md` とサイトの DB を別々に保つ (変更前)|28|2 つの一覧が一致せず、どちらにも確認の根拠が無い|

3 つの repo の分担と、共有 GAS ライブラリの受渡しの形は DR-018 にある。

**`tested-gas-libraries.json` の形**

```json
{
  "schemaVersion": 1,
  "libraries": [
    {
      "id": "example-lib",
      "name": "ExampleLib",
      "scriptId": "<libraryId>",
      "userSymbol": "ExampleLib",
      "summary": "何ができるかを日本語の 1 文で書く",
      "useCases": ["この library が合う依頼を日本語で書く"],
      "typesPackage": null,
      "docsUrl": "https://example.com/llms.txt",
      "repositoryUrl": "https://github.com/example/example-lib",
      "license": "MIT",
      "setup": "none",
      "verified": {
        "libraryVersion": "8",
        "verifiedOn": "2027-01-15",
        "pluginVersion": "0.2.0",
        "claspVersion": "3.4.1",
        "runFunction": "ExampleLib.parse",
        "runScope": "full"
      }
    }
  ]
}
```

- すべての key を必須とする。型の npm package が無い時だけ `typesPackage` を `null` にする。
- `setup` は、`none`・`script-properties` (key の登録が要る)・`oauth` (外部 service での client の登録が要る) のどれかにする。手順そのものは写さず、`docsUrl` の資料から読む。
- `runScope` は、主な機能を実行できた時は `full`、secret が無く一部の関数だけを実行した時は `partial` にする。
- `summary` と `useCases` は Claude が資料と実行の結果から下書きし、保守者が PR で直すか承認する。library の README や、以前の AI 要約を写さない。
- 私有 library は載せない (NR-005)。

**Consequences:**

- 利点: 共有 GAS ライブラリを手で直す所が 1 つになり、確認の証拠と変更の履歴が git に残る。
- 利点: サイトや共有 GAS ライブラリの repo に届かなくても、plugin は library を選べる。
- 欠点: plugin を更新していない利用者の共有 GAS ライブラリは古い — Mitigation: 共有 GAS ライブラリを取り込む時は plugin の版も上げ (FR-069)、期限を過ぎた行は手元でも使わない (FR-063)。

## DR-011: 「使える」を、追加・push・簡単な実行の証拠がある library に限る

**Status:** Accepted (2026-12-29、decision ledger `did=c1d1629d`。scriptId での追加・push・簡単な実行を基準にすることは user が決めた)

**Context:** 公開の repo と資料があることだけでは、その library が今も追加できて動くとは言えない。サイトの 72 件には、scriptId の形がほかと違う登録が 3 件ある。

**Decision:** 利用者と同じ `add-library` の経路で次の V1〜V4 を確かめ、すべて通って保守者が承認した library だけを「使える」とする。確かめた版に固定し、期限を付ける。

|id|確かめること|通ったとする条件|
|-|-|-|
|V1|scriptId で追加する|library の持ち主でない account で、雛形から作った試験用の project に `add-library` が library の行を書き、版が 1 つに決まる|
|V2|push する|`bun run check` と `bun run push` が exit 0 で終わる|
|V3|簡単な実行をする|script editor で、その library の公開関数を 1 つ以上呼ぶ関数を実行し、error が無く完了して、資料どおりの値が実行 log に出る|
|V4|証拠を残す|`verified` の 6 つの項目がすべて埋まる|

確かめ直すのは次の時で、共有 GAS ライブラリに載せている版で V1〜V3 のどれかが落ちた library は共有 GAS ライブラリから外す。気付き方・担当・落ちた時の扱いは DR-016 と「共有 GAS ライブラリの更新」に、V3 を実行する人は DR-017 にある。

- library の新しい版を共有 GAS ライブラリに入れたい時。
- 固定する clasp の版か、`add-library` か、雛形の build を変えて plugin を release した後。
- `verifiedOn` から 180 日を過ぎた時。過ぎた行は、確かめ直すまで 「使える」と扱わない。
- 動かないという報告が届いた時。

|id|案|点|採らなかった理由|
|-|-|-|-|
|B|保守者が利用者と同じ経路で確かめ、版を固定して証拠と期限を持つ|80|採用|
|C|CI が Google の認証情報を持ち、毎晩すべてを自動で確かめる|67|実行の経路が利用者の使う script editor と違い、認証情報の保管と失効の切り分けも要る|
|D|事前には確かめず、利用者の project に入れた時に毎回確かめる|56|利用者の環境で合否が変わり、初学者が library の故障を切り分けることになる|
|E|動いたという報告の件数で使えるとみなす|40|報告ごとに版と環境が違い、証拠を検査できない|
|A|公開の repo と資料があることだけを条件にする (変更前)|34|動作を確かめていない|

**Consequences:**

- 利点: 「使える」と示す根拠が、版・日付・実行した関数で後から追える。
- 利点: 利用者の project には確かめた版が入るので、library の更新で突然変わらない。
- 欠点: 簡単な実行は、library のすべての機能を保証しない — Mitigation: 実行した関数と `runScope` を示し、作りたい物の動作は作成の時に改めて確かめる (FR-073・FR-074)。
- 欠点: 合否の承認に保守者の手が要る — Mitigation: 追加・push・実行・記録は準備の側が行い (DR-016・DR-017)、保守者は PR の証拠を読んで決めるだけにする。
- 欠点: 180 日は実績の無い見積もりである — Mitigation: 最初の 10 件の確かめ直しの結果で見直す。

## DR-012: page の URL からの構築は、plugin に登録した page だけに従う

**Status:** Accepted (2026-12-29 に user が選んだ)

**Context:** 作り方・サンプルデータ・API キーの設定方法を載せた page の URL を Claude に渡すだけで、自分のスプレッドシートと GAS ができるようにしたい。一方、page の文を Claude への指示として扱うと、悪意のある page や書き換えられた page の指示で、表の情報が外へ送られる恐れがある。

**Decision:** 保守者が動作を確かめた page の URL・中身の hash・code の版を、plugin に同梱する一覧 `registered.json` に持つ。plugin が手順として従うのは、一覧に URL があり、中身が一覧の hash と一致する page だけとする。中身が変わっていれば止まる。一覧に無い URL は、参考として読むだけにし、構築しない。

|案|採らなかった理由|
|-|-|
|登録した page だけに従い、中身が変わったら止まる|採用|
|URL の登録だけを確かめ、中身の変更は見ない|登録の後に page が書き換えられると、確かめていない指示に従う|
|どの page にも従い、始める前に user の承認を得る|初学者は、code が情報をどこへ送るかを読んで判断できない|
|page を読まず、plugin に同梱した手順だけを使う|URL を渡すだけで始められるという構想を満たさない|

**Consequences:**

- 利点: user が URL を渡すだけで始められ、従う指示は保守者が確かめたものに限られる。
- 利点: 一覧は plugin に同梱するので、page の側から登録を書き換えられない。
- 欠点: page の手順の部分を直すたびに、確かめ直しと plugin の更新が要る — Mitigation: hash の対象を手順の部分・code・サンプルデータに限り、関連記事や装飾の変更では止めない。
- 欠点: plugin を更新していない利用者は、直した page を使えない — Mitigation: 止まった時に、plugin の更新で直る場合があることを示す (FR-082)。
- 欠点: 保守者の確認に漏れがあれば、確かめた page でも意図しない送信が起きうる — Mitigation: manifest の `urlFetchWhitelist` で、`UrlFetchApp` の送り先を登録したものに限る (FR-084)。

## DR-015: 1 つの作業 folder に、作った物をサービスとして足していく

**Status:** Accepted (2026-12-29 に user が選んだ。採点はしていない)

**Context:** これまでの雛形は、1 つの folder に GAS project を 1 つ作る形だった。初学者が 2 つ目、3 つ目を作ると、folder と道具の設定がその数だけ増え、どこに何があるか、どの表がどの GAS で動くかを追えなくなる。対象を取り違えて push すると、動いているサービスを別の code で上書きする。

**Decision:** plugin は作業 folder を 1 つ作り、作った物を `apps/` の下にサービスとして並べる。GAS project はサービスごとに分ける。道具の設定は作業 folder に 1 組だけ置き、サービスの一覧は台帳 `services.json` に script が書く。Claude がこの形に沿って動くための規則は、作業 folder の `CLAUDE.md` に置く。1 つ目のサービスから `apps/` の下に作る。

|案|採らなかった理由|
|-|-|
|1 つの作業 folder の `apps/` に、サービスを並べる|採用|
|サービスごとに folder と道具の設定を分ける (変更前)|数が増えると一覧が無くなり、clasp の版と検査の設定もサービスごとにずれる|
|1 つ目は単独の folder に作り、2 つ目を作る時に `apps/` へ移す|動いているサービスの folder と push の設定を、後から移すことになる|
|1 つの GAS project に、すべてのサービスの code を入れる|1 つを直して push すると全部が変わり、権限の承認・trigger・Script Properties も混ざる|

**Consequences:**

- 利点: user は folder も scriptId も意識せず、作った物の名前で頼める。
- 利点: 2 つ目からは、道具の導入と login が要らない。
- 欠点: 作る物が 1 つだけの user にも、folder が 1 段深くなる — Mitigation: user には名前で示し、path を案内しない。
- 欠点: 道具の版を上げると、すべてのサービスに及ぶ — Mitigation: 版を上げた後に、作業 folder の直下の `bun run check` で全サービスを検査する。push 済みの code は、push するまで変わらない。
- 欠点: 台帳が実物とずれることがある — Mitigation: file から決まる値は script が写し、push の前に照合する (FR-090・FR-095)。

2026-12-29 に Bun 1.5.0 で、サービス 2 つと共通の処理 1 つの試作を動かした。共通の処理は `Bun.build` で各サービスの出力に入り、共通の関数の引数の型を変えると、作業 folder の直下の検査が 2 つのサービスの名前を出して非 0 で終わった。GAS への push は試していない。

## DR-016: 共有 GAS ライブラリの更新の準備を保守者の Mac の定期実行に任せ、保守者は PR の承認だけを行う

**Status:** Accepted (2026-12-29、decision ledger `did=8e27ecd6`)

**Context:** DR-011 は確かめ方と期限を決めたが、次に何を確かめるかと、新しい版や期限に誰が気付くかは決めていない。保守者が思い出した時に動かす形では、180 日で行が順に使えなくなり、共有 GAS ライブラリが空に近づく。版の一覧の取得・追加・push には clasp の login が要るが、DR-011 は CI に Google の認証情報を置かないと決めている。

**Decision:** 保守者の Mac で Claude の定期実行 (Claude デスクトップのローカルの task) を 1 日 1 回走らせ、検出・候補の順位付け・確認・PR の作成までを行う。保守者が行うのは、知らせが来た時の PR の承認と、Claude にできない操作 (Google の許可と login) だけとする。準備が止まったことは、Mac とは別の場所で動く共有 GAS ライブラリの repo の GitHub Actions (R8) が見張って知らせる。段ごとの担当と失敗した時の扱いは、下の「共有 GAS ライブラリの更新」にある。

|id|案|点|採らなかった理由|
|-|-|-|-|
|B|保守者の Mac の Claude の定期実行が準備をすべて行って PR を作り、GitHub Actions が停止を見張る|81|採用|
|C|GitHub Actions が期限と repo の更新を見て issue で知らせ、保守者が Claude に準備を頼む|64|版の一覧を login なしに読めず、準備のたびに保守者の起動と待ちが要る|
|D|保守者の Mac を GitHub Actions の self-hosted runner にし、Actions が準備を起動する|55|公開 repo の workflow から、login 済みの Mac で code を動かす経路ができる|
|E|候補の 1 日 1 回の収集に検出と順位付けを足し、結果を保守者に知らせる|49|追加と push は進まず、収集が止まると期限の検出も止まる|
|A|保守者が思い出した時に `verify-library` を手で動かす (変更前)|35|期限と新しい版に気付く段が無い|

採点の軸は、ゴールの達成 (3)・失敗時の回復 (2)・失敗の影響の範囲 (2)・覚えることの少なさ (2)・再現性 (1) である。B はゴールの達成で C を上回った。実装の前なので、素点の多くは推定である。採点の後に DR-018 で共有 GAS ライブラリと収集を共有 GAS ライブラリの repo へ移したが、clasp の login が保守者の Mac にだけある点は同じなので、判断は変わらない。

**承認を守る仕組み** (どれも共有 GAS ライブラリの repo に置く)

- 準備は、共有 GAS ライブラリの repo だけに入れた GitHub App の権限で push し、PR を作る。保守者の GitHub の account は使わない。作者が保守者でないので、保守者が PR を承認でき、GitHub の知らせも保守者に届く。Mac に残る保守者の `gh` の login を使わないように、定期実行には App の token だけを渡し、permission で merge の操作を拒む。`GITHUB_TOKEN` で作った PR と違い、検査の workflow も走る。
- main の ruleset で、`tested-gas-libraries.json` の変更には保守者の承認を必須とする (`CODEOWNERS` に保守者を書く)。この条件を飛ばせるのは、自分の PR を承認できない保守者本人だけとし、App には飛ばす権限を与えない。
- 準備は merge も auto-merge の設定もしない。承認した後の merge も保守者が押す。

**Consequences:**

- 利点: 保守者は期限も次の候補も覚えなくてよく、PR に書かれた証拠を読んで決めるだけになる。
- 利点: 認証情報は保守者の Mac の外に出ない。DR-011 の C 案を採らない判断を変えずに済む。
- 利点: 承認が遅れても、期限を過ぎた行は使われない (FR-063)。古い行が「使える」と示される側には倒れない。
- 欠点: Mac が起きていて Claude デスクトップが開いている間しか進まない — Mitigation: 眠っていた間に逃した回は、起きた時に 1 回だけ走る。7 日動かなければ R8 が知らせる。
- 欠点: 公開 repo の定期 workflow は、repo に 60 日動きが無いと自動で止まる — Mitigation: 準備が毎回 R8 の状態を調べ、止まっていれば知らせる。Mac と R8 が同時に止まると知らせは出ないが、行は期限で使われなくなる。
- 欠点: 人の居ない時に、第三者の code を実行し、第三者の資料を Claude が読む — Mitigation: 業務の data を持たない試験用の Google account だけで動かし (NR-016)、資料の文を指示として扱わず (NR-006)、App の権限では共有 GAS ライブラリを変えられないようにする。
- 欠点: 初回に、試験用の Google account・GitHub App・ruleset・定期実行の設定が要る — Mitigation: 1 回だけの作業とし、手順を R6 の skill に書く。

## DR-017: 簡単な実行 (V3) は Claude が試験用の account の Chrome で行い、人は証拠を見て承認する

**Status:** Accepted (2026-12-29、decision ledger `did=a3fa2e19`)

**Context:** DR-011 の V3 は、保守者が script editor で関数を実行し、結果を `verify-library` に伝える形だった。1 件ごとに、開く・関数を選ぶ・実行する・結果を伝えるの 4 操作が要り、準備がここで止まる。実行の log も残らず、後から合否を見直せない。

**Decision:** Claude が、試験用の Google account で login した Chrome の profile で script editor を開いて実行する。合否は Claude の印象で決めず、`verify-library` が次の順で照合する。

1. 実行する関数と期待する値を、資料の URL とともに、実行の前に記録する。
2. 試験用の code に、1 回限りの印 (乱数) を log へ出す行を入れて push する。
3. Claude が実行し、実行 log の文字列を `verify-library` に渡す。
4. 印があり、error が無く、期待する値が一致した時だけ V3 を通ったとする。期待する値を実行の後に変えたら、2 からやり直す。

保守者が操作するのは、Google の許可の画面が出た時と、Claude が画面を操作できない時だけである。許可は与える権限を人が読んで決めるものなので、Claude は押さない。

|id|案|点|採らなかった理由|
|-|-|-|-|
|B|Claude が試験用の account の Chrome で実行し、先に決めた期待値と log を script が照合する|78|採用|
|C|script が `clasp run` (Apps Script API) で関数を呼ぶ|66|利用者の使う script editor と経路が違い、Google Cloud の project との紐付けも要る|
|E|新しい候補は保守者が実行し、確かめ直しだけを Claude が行う|66|候補の初回ごとに 4 操作が残り、手順も 2 つになる|
|D|試験用の project を Web アプリとして配備し、URL の応答で確かめる|58|配備と公開範囲の要因が入り、editor で動くことを示さない|
|A|保守者が実行し、結果を伝える (変更前)|57|毎件 4 操作が要り、log が残らない|

採点の軸は、確かさ (3)・保守者の手間 (2)・失敗時の回復 (2)・再現性 (2)・検証の容易さ (1) である。確かさは A・B・E が同点で、手間と証拠の残り方で B が上回った。素点の多くは推定である。

**Consequences:**

- 利点: 利用者と同じ経路のまま、1 件ごとの保守者の操作が、承認と、初回か権限が増えた時の許可だけになる。
- 利点: 期待する値・log・照合の結果が PR に残り、保守者が読み直せる。
- 欠点: Google の画面が変わると Claude が操作できなくなる — Mitigation: 合格とは扱わず、同じ code と期待する値を示して保守者に実行を頼む。保守者が貼った log も、同じ照合にかける。
- 欠点: Claude が log を写し間違えるか、作る恐れがある — Mitigation: 印は、script が push した code だけに入れて Claude への出力に示さず、log と照合する。
- 欠点: 定期実行の session から Claude in Chrome を使えるかは未検証である — Mitigation: Phase 2 で最初に試し、使えなければ、V3 だけを保守者への知らせに替える。

## DR-018: plugin・共有 GAS ライブラリ・サイトを 3 つの repo に分ける

**Status:** Accepted (2026-12-29 に user が 2 案から選んだ。採点はしていない)

**Context:** DR-009 は共有 GAS ライブラリの正本を plugin の repo に置いていた。この形では、共有 GAS ライブラリの 1 行を直すにも plugin の版が要り、候補の収集・確認の script・承認の設定も plugin の repo に集まる。サイトの build を起動する役目まで plugin の側にあり、1 つを変えると別の repo も直すことになる。npm は、package の registry・CLI・Web サイトを分けて、それぞれを別々に変えられるようにしている。

**Decision:** 同じ考え方で、plugin・共有 GAS ライブラリ・サイトを別の repo にする。data は下の表の向きにだけ流す。

|repo|持つもの|持たないもの|受け取る data|渡す data|
|-|-|-|-|-|
|plugin (本 repo)|環境構築・`add-library`・作成の skill・登録した page の一覧 `registered.json`・共有 GAS ライブラリの写し|共有 GAS ライブラリの正本・候補の一覧・確認と収集の script・サイトの作り方|共有 GAS ライブラリの repo の tag から `tested-gas-libraries.json`。取り込むのは release の時だけ|release した版の `add-library` と雛形。共有 GAS ライブラリの repo が確認の道具に使う|
|共有 GAS ライブラリの repo ([`gas-library-registry`](https://github.com/wywy-llc/gas-library-registry)。公開)|`tested-gas-libraries.json`・`candidates.json`・収集の package・確認の script・更新の準備と承認の設定|library 本体と型・plugin の code・サイトの page と build の起動|plugin の release。収集では GitHub の公開の情報|tag を付けた `tested-gas-libraries.json`|
|サイトの repo (`gas-library-hub-site`)|page・依頼の仕方の説明・自分の build の起動|共有 GAS ライブラリの正本・収集・確認・独自の合否|共有 GAS ライブラリの repo の `tested-gas-libraries.json`|無し|

- library 本体は、今までどおり scriptId と版で読み込む。共有 GAS ライブラリの repo に写さず、共有 GAS ライブラリを npm package としても公開しない。
- 共有 GAS ライブラリの repo は、どの plugin とサイトが共有 GAS ライブラリを読むかを知らない。変更を知らせる仕組みも持たず、読む側が自分の時期に取りに行く。
- どの作者の library と page も同じ条件と順位で扱う。共有 GAS ライブラリの repo の持ち主の library も例外にしない。

|案|採らなかった理由|
|-|-|
|3 つの repo に分ける|採用|
|収集と候補を plugin の repo に移し、repo を 2 つのままにする|plugin と共有 GAS ライブラリが混ざったままになり、毎日の収集の commit が plugin の repo に入る|

**共有 GAS ライブラリの新しい版を plugin に取り込む方法**

- 共有 GAS ライブラリの repo は、main の `tested-gas-libraries.json` が変わるたびに、`v<schemaVersion>.<通し番号>` の tag を付ける。付けた tag は動かさない。
- plugin の GitHub Actions (L16) が週に 1 回、自分が読める `schemaVersion` の最新の tag を調べる。同梱した版より新しければ、写しと plugin の版を変える PR を 1 本作り、保守者に review を依頼する。開いた PR があれば、新しく作らずに中身を最新の tag へ替える。
- PR には、増えた行・変わった行・外れた行と、検査の結果を書く。検査は PR を作る前に同じ workflow の中で走らせる。`GITHUB_TOKEN` で作った PR では、別の検査の workflow が承認なしに走らないためである。workflow は merge しない。承認の後に main へ入ると、それが plugin の release になる。
- 写しの隣の `source.json` に、tag・commit・file の SHA-256 を残し、検査で写しと照合する。plugin の repo で写しを手で直すことを防ぐためである。

|案|採らなかった理由|
|-|-|
|plugin の workflow が週に 1 回調べ、PR を 1 本作る|採用。保守者は届いた PR を承認するだけで、共有 GAS ライブラリの repo に plugin の repo への権限も要らない|
|共有 GAS ライブラリの repo が、変わるたびに plugin へ PR を送る|共有 GAS ライブラリの側が plugin を知ることになり、書込みの権限も要る。1 行ごとに承認が要る|
|保守者が release の時に手で写す|release の度の作業が増え、忘れると写しが古くなる|
|plugin が実行時に最新の共有 GAS ライブラリを読む|共有 GAS ライブラリの repo に届かないと library を選べず、同梱した版と確認の証拠も結び付かない|

**確認の script が `add-library` を呼ぶ方法**

- 共有 GAS ライブラリの repo の `verify-library` は、確認を始める時に、plugin の最新の release の tag を一時 dir に取り、その中の `add-library` と雛形を使う。main や手元の作業中の code は使わない。利用者が受け取る物と同じ物で確かめるためである。
- 呼ぶのは command だけとし、plugin の内部の module を import しない。約束は、scriptId と版を引数で渡すこと、合否を exit code で、決めた版と userSymbol を JSON で返すことの 3 つに限る。
- 行には、使った release の版を今までどおり `verified.pluginVersion` に残す。plugin の tag は `v<版>` なので、版から code を 1 つに決められる。`verified` の項目は増やさない。
- `add-library --fingerprint` は、固定する clasp の版・`add-library`・雛形から求めた hash を返す。行を確かめた版と最新の release でこの値が違う時だけ、確かめ直す。共有 GAS ライブラリを取り込んだだけの release で確かめ直しが起きる循環を防ぐためである。

**候補を共有 GAS ライブラリと取り違えさせない方法**

- `candidates.json` は、共有 GAS ライブラリの repo の main でなく、収集だけが書く branch `candidates` に置く。毎日の自動の commit のために、main の承認の規則に例外を作らずに済む。
- file の先頭に `"status": "unverified"` と、「動作を確かめていない候補であり、使えることを示さない」という `notice` を書く。行を入れる key は `candidates` とし、`tested-gas-libraries.json` の `libraries` と変える。
- 行は scriptId の順に並べ、順位・合否・おすすめの印を持たせない。plugin とサイトは、この file を読まない。
- 候補の一覧と順位の規則が公開になるので、順位そのものは秘密にしない。公開しないのは、候補を落とした理由と試した途中の結果である (NR-016)。非公式な記録が、作者への評価として読まれるのを防ぐためである。

**Consequences:**

- 利点: 共有 GAS ライブラリの行・plugin の code・サイトの page を、それぞれの repo だけで変えられる。
- 利点: 毎日の収集と、確認のための権限が、利用者に配る plugin の repo に入らない。
- 欠点: 共有 GAS ライブラリの承認の後に、取込みの承認がもう 1 回要る — Mitigation: 取込みは週に 1 回までの 1 本にまとめる。
- 欠点: 共有 GAS ライブラリの変更が利用者に届くまで、最大 7 日と承認の待ちが加わる — Mitigation: 確かめ直しを期限の 30 日前から始める。壊れた library を急いで外す時は、保守者が workflow を手で起動できる。
- 欠点: plugin の workflow が止まると、写しが古いままになる — Mitigation: 期限を過ぎた行は手元で使われなくなる (FR-063)。
- 欠点: `add-library` の引数か `tested-gas-libraries.json` の形を変えると、読む側に影響する — Mitigation: 項目を足すだけの変更では `schemaVersion` を上げない。壊す変更では、新しい形を別の file で出し、古い形も 180 日は更新を続ける。`add-library` の約束を壊す時も、古い引数を 1 つ前の形として残す。

共有 GAS ライブラリの repo は、2027-01-02 に [`gas-library-registry`](https://github.com/wywy-llc/gas-library-registry) として公開した。下の「共有 GAS ライブラリの repo の構成」と「共有 GAS ライブラリの更新」は、その repo へ移す予定だが、まだ移しておらず、本書に置いている。

## plugin repo の構成

layout は、公式 marketplace の plugin の例 (`example-plugin`・`claude-security`) に合わせる。

| id  | path                                                                                                         | 役割                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| L1  | `.claude-plugin/marketplace.json`                                                                            | 個人の marketplace の目録                                                             |
| L2  | `plugins/gas-clasp/.claude-plugin/plugin.json`                                                               | plugin の manifest                                                                    |
| L3  | `plugins/gas-clasp/skills/setting-up-gas/SKILL.md`                                                           | FR-001 の skill                                                                       |
| L4  | `plugins/gas-clasp/commands/gas-setup.md`                                                                    | FR-003 の command                                                                     |
| L5  | `plugins/gas-clasp/hooks/hooks.json`                                                                         | FR-002 の hook。公式の例と同じく `sh "${CLAUDE_PLUGIN_ROOT}/bin/bootstrap.sh"` を呼ぶ |
| L6  | `plugins/gas-clasp/bin/bootstrap.sh`                                                                         | Bun が無ければ、FR-017 のまとめた文 (正本は `bin/consent.txt`) で導入の承認を求め、あれば L20 を起動する                                  |
| L20 | `plugins/gas-clasp/src/cli.ts`・`plugins/gas-clasp/src/shared/*.ts` | L6 が起動する command の振り分け (`doctor`・`workspace`・`add-library`・`libraries`・`check-page`・`build-page`・`push-page`・`verify-page`・`session-start`) と、共通の処理。承認された道具の名前と OAuth client の JSON の path だけを `~/.gas-clasp/state.json` に残す |
| L7  | `plugins/gas-clasp/src/doctor/*.ts`                                                                          | 6 段の検査と修正。Bun で直接実行する。`CLAUDE.md` の区間の更新 (FR-092) は L19 を呼ぶ。雛形の印が無い project では Bun・login・Apps Script API の 3 段だけを扱う (FR-049)。サービスを作る入口でもあり、`--new` か `--clone` に `--id`・`--name`・`--purpose` を付けると L19 を呼ぶ (FR-015・FR-093)。user の承認が要る操作は、`--approve-tools`・`--approve-push`・`--approve-root-dir`・`--approve-claude-md` で受け取る                                                  |
| L8  | `plugins/gas-clasp/templates/` の `workspace/`・`gas-ts/`・`gas-js/`・`web/` | 作業 folder の雛形、サービス 1 つの雛形 (TypeScript と JavaScript)、Web サイトの雛形 (下の T 表) |
| L9  | repo root の `package.json`・`bun.lock`・`biome.json`・`tsconfig.json`・`CLAUDE.md`・`.claude/settings.json` | repo 全体の toolchain と、Claude 向けの規則と hook                                    |
| L10 | `plugins/gas-clasp/src/library/*.ts` | `add-library`。FR-040〜FR-042・FR-044・FR-046・FR-047 の処理を行う。Bun で直接実行する (詳細は下の「GAS library の追加」) |
| L11 | `plugins/gas-clasp/skills/adding-gas-library/SKILL.md` | library の追加の skill。L10 を呼び、型の作成 (FR-045)・初期設定の案内 (FR-043)・npm の提案 (FR-048) を行う |
| L12 | `plugins/gas-clasp/skills/adding-gas-library/references/dts-conventions.md` | AI が型を作る時の規約 (下の「型の規約」) |
| L13 | `plugins/gas-clasp/libraries/tested-gas-libraries.json`・`source.json` | 共有 GAS ライブラリの repo の `tested-gas-libraries.json` の写しと、写した tag・commit・hash の記録 (DR-018)。手で直さない |
| L14 | `scripts/import-registry.ts` | 共有 GAS ライブラリの取込み (FR-069)。tag を選び、L13 と plugin の版を変え、写しを照合する。plugin には同梱しない |
| L15 | `plugins/gas-clasp/skills/building-gas-app/SKILL.md` | 作りたい物の作成の skill (FR-070〜FR-078・FR-080〜FR-085・FR-093・FR-094・FR-096・FR-097)。L7・L10・L13・L17・L18・L19 を使う |
| L16 | `.github/workflows/plugin-data.yml` | L13 と L17 の検査を PR で走らせる。週に 1 回と手での起動で L14 を走らせ、取込みの PR を作る。main で plugin の版が上がったら `v<版>` の tag を付ける |
| L17 | `plugins/gas-clasp/pages/registered.json` | 登録した page の一覧の正本 (DR-012) |
| L18 | `plugins/gas-clasp/src/page/*.ts` | `check-page` (FR-080・FR-082)、登録した版からサービスを作る `build-page` (FR-083)、登録した範囲の変更だけを push する `push-page` (FR-084)、登録のための `verify-page` (FR-086) |
| L19 | `plugins/gas-clasp/src/workspace/*.ts` | 作業 folder の作成 (FR-015)・サービスの追加 (FR-093)・台帳の記録と照合 (FR-090・FR-095)・`CLAUDE.md` の区間の生成と更新 (FR-091・FR-092)。L7・L15・L18 が呼ぶ |

アプリへの接続の file (`.mcp.json`・`connectors.md`・`connecting-apps` の skill) は、[mcp-connections.md](mcp-connections.md) の M1〜M3 で定める。

## 共有 GAS ライブラリの repo の構成

DR-018 で新設する repo の構成である。plugin には、どれも同梱しない。

| id | path | 役割 |
| --- | --- | --- |
| R1 | `tested-gas-libraries.json` | 共有 GAS ライブラリの正本 (DR-009) |
| R2 | branch `candidates` の `candidates.json` | 動作を確かめていない候補。R9 だけが書く |
| R3 | `packages/collect/` | 候補を集める package |
| R4 | `packages/verify/` | `verify-library` (FR-061。V3 の log の照合を含む) と、共有 GAS ライブラリの検査 (FR-062)。plugin の release の `add-library` を呼ぶ |
| R5 | `packages/maintain/` | 共有 GAS ライブラリの更新の準備の script (FR-064・FR-065・FR-067・FR-068)。前提の確認・検出・順位付け・PR と知らせを行い、確認は R4 を呼ぶ |
| R6 | `.claude/skills/updating-tested-gas-libraries/SKILL.md` | 定期実行が呼ぶ保守用の skill。条件の判定 (U5)・V3 の実行 (U7)・説明の下書き (U8) の手順と、初回の設定の手順を持つ |
| R7 | `.github/CODEOWNERS` | R1 の持ち主に保守者を書く。main の ruleset と合わせて、保守者の承認を必須にする (DR-016) |
| R8 | `.github/workflows/tested-gas-libraries.yml` | R1 の検査を PR で走らせ、main で R1 が変わったら tag を付ける。週に 1 回、更新の準備が止まっていないかを見張る (FR-068) |
| R9 | `.github/workflows/collect.yml` | 1 日 1 回 R3 を走らせ、変わった時だけ R2 を commit する |

## GAS の雛形の構成

雛形は、作業 folder と、その中のサービスの 2 段に分かれる (DR-015)。

```text
my-gas/                    作業 folder
  CLAUDE.md                Claude 向けの規則 (T5)
  services.json            台帳 (T10)
  package.json             道具の版と、作業 folder の印 (T4・T7)
  biome.json  tsconfig.base.json  bun.lock  .claude/settings.json
  tools/                   build・push・検査の hook の script (T12)
  apps/
    daily-sales/           サービス 1 つ = GAS project 1 つ
      .clasp.json  appsscript.json  package.json  tsconfig.json
      src/  types/gas-libraries/  dist/
  shared/
    mail/                  2 つ以上のサービスで使う処理 (T11)
```

本書と plugin-spec.md で `bun run build`・`bun run check`・`bun run push` と書く時は、断りが無ければサービスの folder で打つ。T1・T3・T6・T8・T9 の path は、サービスの folder から書く。

| id  | 要素                                   | 内容                                                                                                                                 |
| --- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| T1  | `bun run build`                        | `Bun.build` を iife の形式で実行し、使っている `shared/` の処理も出力に入れる。GAS は `??=` などの ES2021 以降の構文を拒み、`Bun.build` は構文を変換しないので、出力を `tsc` で ES2020 に変換する。GAS は trigger の関数が top-level にあることを要するので、入口の関数の stub を生成する段を足す。clasp は manifest を `rootDir` の `appsscript.json` から読むので、元の `appsscript.json` を `dist` へ写す |
| T2  | `bun run check`                        | `biome ci`・`bun x tsc --noEmit`・`bun test` を続けて走らせる。サービスの folder ではそのサービスだけを、作業 folder の直下では `bun run --filter './apps/*' check` ですべてのサービスを検査する                                                                        |
| T3  | `bun run push`                         | `.clasp.json` の scriptId を台帳と照合し (FR-095)、build してから `bun x clasp push` を実行する。作業 folder の直下には置かない。まとめて push すると、頼まれていないサービスまで変わるためである (NR-014)。`.clasp.json` の `rootDir` は `dist` とする                                            |
| T4  | devDependencies                        | `@google/clasp` (版を固定)・`@types/google-apps-script`・`@biomejs/biome`・`typescript`・`@types/bun`。作業 folder の `package.json` に 1 組だけ置く。library の型の package は、使うサービスの `package.json` に入れる |
| T5  | `CLAUDE.md` と `.claude/settings.json` | 作業 folder の直下に置く。`CLAUDE.md` の文は下の「作業 folder の CLAUDE.md」にある。PostToolUse hook は、変えた file のサービスの `bun run check` を走らせる |
| T6 | `types/gas-libraries/` | AI が作った型と `globals.d.ts` を置く。`tsconfig.json` の `include` に入れる。`rootDir` (`dist`) の外にあるので、GAS には送られない |
| T7 | `package.json` の `gasClasp.template` | 本 plugin が作った作業 folder の印で、直下の `package.json` にだけ書く。今の folder から親へ辿って探す。無い project は既存の project として扱う (FR-049) |
| T8 | 社内 Web サイト用の `src/web/` | `HtmlService` で画面を返す `doGet` と、画面の HTML。user が Web サイトを頼んだ時だけ足す。build は HTML を `dist` へ写し、`doGet` と、画面の `google.script.run` が呼ぶ関数を T1 の stub の対象に入れる。manifest の `webapp` は `access: MYSELF` から始める (FR-075) |
| T9 | 登録した page の code 用の `src/page/` | 登録した版の JavaScript を、変換せずに置く。build は bundler にかけずに `dist` へ写す。登録した時の動作と、top-level の関数を保つためである。同じ理由で、Biome と型検査の対象からも外す。user が登録した page の URL を渡した時だけ足す (FR-084)。元の page の URL と commit を `page.json` に残す |
| T10 | `services.json` | 台帳。形は下の「台帳の形」にある。script (L19) だけが書く |
| T11 | `shared/<名前>/` | 2 つ以上のサービスで使う処理。Bun の workspace の package とし、サービスから `@shared/<名前>` で読み込む。1 つ目のサービスを作る時には作らない (FR-097) |
| T12 | `tools/` | T1・T3 と T5 の hook の処理。サービスの `package.json` の scripts が呼ぶ。doctor が plugin の版に合わせて差し替える。user が書き換えた file は、`package.json` の `gasClasp.files` の hash で見分けて変えない (FR-092) |
| T13 | 取り込んだ GAS の code 用の `src/original/` | `--clone` で取り込んだ code を、変換せずに置く。T9 と同じく bundler にかけず、Biome と型検査の対象からも外す |
| T14 | JavaScript のサービスの `src/main.js` | user が JavaScript を選んだ時だけ、`--js` で作る。build せずに `dist` へ写し、型の検査と作成をしない (FR-022) |
| T15 | `.gas-clasp/` | サービスの folder に置く、この端末だけの記録 (最後の push・公開範囲の承認・page の登録の候補)。`.gitignore` に入れる |

## 作業 folder の管理

### 台帳の形

```json
{
  "schemaVersion": 1,
  "services": [
    {
      "id": "daily-sales",
      "name": "売上の集計メール",
      "purpose": "売上の表を毎朝集計し、担当者にメールで送る",
      "scriptId": "<.clasp.json から写す>",
      "spreadsheets": [
        { "name": "売上 2027", "url": "https://docs.google.com/spreadsheets/d/<id>/edit", "use": "production" },
        { "name": "売上 (試験用)", "url": "https://docs.google.com/spreadsheets/d/<id>/edit", "use": "test" }
      ],
      "webApp": null,
      "triggers": [
        { "function": "sendDailySales", "when": "毎日 8 時台", "owner": "<設定した Google アカウント>" }
      ],
      "recordedOn": "2027-02-01"
    }
  ]
}
```

- `id` は `apps/` の下の folder の名前と同じにし、英小文字の kebab-case で付ける。user に見せるのは `name` である。
- `purpose` は、依頼の言葉から対象を見分けるために使う (FR-094)。誰に何をするかを 1 文で書く。
- `spreadsheets` の `use` は、`production` か `test` にする。動作の確認は `test` の表で行う (NR-009)。
- `webApp` は、配備した時に `deploymentId`・`url`・`access`・`executeAs` を書く。`access` と `executeAs` は manifest から写す。
- `triggers` の `owner` は、設定した人の権限で動く trigger が、その人の異動や退職で止まるのに気付くために持つ。
- `recordedOn` は、行を最後に書いた日である。
- password・API キー・token は書かない (NR-013)。

### 作業 folder の CLAUDE.md

L8 の作業 folder の雛形に次の文を置き、作業 folder を作る時に写す (FR-091)。手順は skill に、この文には、skill が起動しない依頼でも守る規則と、情報の在りかだけを書く。サービスの名前と scriptId を書かないのは、台帳と 2 か所に分かれて片方が古くなるのを防ぐためである。

```markdown
<!-- gas-clasp:start version=<plugin の版> sha256=<区間の中の hash> -->
# この folder

Google のスプレッドシートの自動化と、社内 Web サイトを作って管理する作業 folder である。使う人は GAS にもプログラムにも詳しくない。path や scriptId でなく、サービスの名前と平易な言葉で説明する。

- `services.json`: 今あるサービスの台帳。サービスの一覧・使う表・URL・定期実行を尋ねられたら、最初に読む。
- `apps/<id>/`: サービス 1 つ。1 つが 1 つの GAS project に当たる。
- `shared/<名前>/`: 2 つ以上のサービスで使う処理。

## 依頼を受けた時

- 新しい物を頼まれたら、gas-clasp plugin の `building-gas-app` の手順で `apps/` に足す。今あるサービスに書き足さない。1 つを直した時に、ほかが壊れるのを防ぐためである。
- 今ある物の変更を頼まれたら、`services.json` の `name` と `purpose` から対象を決め、変える前に名前を伝える。1 つに決まらなければ、候補を示して選んでもらう。取り違えて push すると、動いているサービスを壊すためである。
- 頼まれたサービスの folder だけを変える。ほかのサービスも直した方がよい時は、直さずに伝える。

## 変えた後

- サービスの folder で `bun run check` を通してから、同じ folder で `bun run push` を打つ。`clasp push` を直接打たない。push 先の照合が飛ばされるためである。
- `shared/` を変えたら、この folder の直下で `bun run check` を打ち、すべてのサービスを検査する。push は頼まれたサービスだけにし、ほかのサービスには前の code が残っていることを伝える。
- 動作は、台帳で `test` と書かれた表で確かめる。`production` の表は仕事で使っているので、確認のために書き込まない。
- 実行の結果を見るまで「動いた」と言わない。

## してはならないこと

- `services.json` と `.clasp.json` を手で直さない。plugin の script が書く。
- API キーや password を、file にも会話にも書かない。GAS の設定画面で本人に入れてもらう。
- 本人の承認なしに、Web サイトを開ける人の範囲を広げない。
<!-- gas-clasp:end -->
```

- 印の `sha256` は、開始と終わりの印に挟まれた文字列を UTF-8 にして求める。今の文から求めた値と違えば、user が区間の中を直したと判定する (FR-092)。
- user が自分の規則を足す時は、終わりの印の後に書くよう案内する。
- 作業 folder を作った session では、作った `CLAUDE.md` がまだ読み込まれていないことがある。その session でも同じように動くよう、L15 の skill は `services.json` を自分で読む。

## GAS library の追加

### 処理の分担

|順|処理|担当|FR|
|-|-|-|-|
|S1|project を調べる: 作業 folder では対象のサービス・ 雛形の印・元の `appsscript.json`・bundler の有無・型の範囲・既存の宣言|script (L10)|FR-040・FR-049|
|S2|汎用の JavaScript library なら、npm での導入を提案する|AI (L11)|FR-048|
|S3|版を決める。共有 GAS ライブラリにある library は確認済みの版を使う。無ければ `list-versions` → 資料の `"version"` → user の答えの順に使う|script (L10)。user に尋ねるのは AI|FR-041|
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

## 共有 GAS ライブラリの更新

DR-016 と DR-017 の流れを、知らせのきっかけから、共有 GAS ライブラリの更新と plugin への取込みまで順に示す。U1〜U12 は共有 GAS ライブラリの repo、U13 は plugin の repo で動く。担当の「自動」は script か GitHub Actions、「Claude」は定期実行の session である。1 回の実行で確かめる library は 1 件とし、開いておく更新の PR も 1 本までとする。どの PR も `tested-gas-libraries.json` を変えるので、並べると conflict しやすいためである。

|順|段|処理|担当|失敗した時の扱い|FR|
|-|-|-|-|-|-|
|U1|きっかけ|保守者の Mac で、1 日 1 回、共有 GAS ライブラリの repo の最新の main の worktree で定期実行を始める|自動 (Claude デスクトップ)|眠っていて逃した回は、起きた時に 1 回だけ走る。7 日動かなければ U11 が知らせる|FR-064|
|U2|前提の確認|clasp と Chrome の account が試験用のものか、GitHub App の token が取れるか、R8 が有効かを調べ、plugin の最新の release を取る|自動 (R5)|確認を始めずに止め、直す操作を 1 つ示して U9 で知らせる。GitHub に書けない時は U11 が気付く|FR-064|
|U3|検出|確かめ直す行を下の順で選ぶ。版の一覧は `clasp list-versions` で取る|自動 (R5)|取れなかった行は飛ばして次の日に試す。3 回続けて取れなければ知らせる|FR-064|
|U4|候補の順位付け|U3 で選ぶ行が無い時だけ、候補の一覧から次の 1 件を選ぶ|自動 (R5)|候補の一覧を読めないか `schemaVersion` が未知なら、新しい候補だけを休み、U3 は続ける。状態の issue に理由を書く|FR-065|
|U5|条件の判定|候補の repo と資料を読み、[mcp-connections.md](mcp-connections.md) の「確かめる library を選ぶ条件」を満たすかを、根拠の URL とともに判定する|Claude|満たさないか判断できない候補は、理由を手元の記録に残して次の候補へ進む。1 回の実行で 5 件まで見る|FR-065|
|U6|追加と push (V1・V2)|`verify-library` が、library ごとの試験用のサービスで行う|自動 (R4)|下の「確認が落ちた時」に従う|FR-061|
|U7|簡単な実行 (V3)|DR-017 の手順で実行し、`verify-library` が log を照合する|実行は Claude、照合は自動 (R4)、Google の許可は保守者|許可が要るか画面を操作できなければ、開く URL と押す所を U9 で知らせ、次の回に続きから進める。待つ間も、ほかの行と候補の確認は進める。値が違えば「確認が落ちた時」に従う|FR-061・FR-066|
|U8|PR の用意|作業用の branch で行 (V4) を変え、検査を通して PR を作る。`summary` と `useCases` は Claude が下書きする|変更と検査は自動 (R4・R5)、下書きは Claude|検査が落ちれば PR を作らず、次の回に main から作り直す。2 回続けて落ちれば知らせる|FR-062・FR-067|
|U9|知らせ|PR では保守者に review を依頼する。操作が要る時は、状態の issue に、すること 1 つを書いた comment で保守者を mention する|自動 (R5)|同じ用件では 7 日に 1 回だけ知らせ直す|FR-068|
|U10|承認|PR の証拠を読み、承認して merge するか、理由を書いて閉じる|保守者|答えが無ければ共有 GAS ライブラリは変わらず、行は期限で使われなくなる。閉じた PR は、library の版か候補の commit が変わるまで出し直さない|FR-067|
|U11|見張り|週に 1 回、最後の実行から 7 日を過ぎたか、期限まで 14 日を切った行があるのに更新の PR が無いかを調べ、あれば保守者に知らせる|自動 (R8)|R8 が止まっていれば U2 が気付く|FR-068|
|U12|版を付ける|main で R1 が変わると、新しい tag を付ける|自動 (R8)|付けられなければ、週に 1 回の見張りの時に付け直す。それまで plugin は前の tag を使う|FR-062|
|U13|plugin への取込み|週に 1 回、新しい tag があれば取込みの PR を 1 本作る。保守者が承認して merge すると、plugin の release になる|PR は自動 (L16)、承認は保守者|検査が落ちれば PR を作らず、保守者を mention する issue を立てる。承認されるまで plugin は前の写しを使い、期限を過ぎた行は使わない|FR-069|

**U3 で確かめ直す行の順**

1. 期限 (`verifiedOn` から 180 日) まで 30 日を切った行。期限の近い順にする。
2. 「動かない」という報告 (issue の template で受け、保守者が label を付けたもの) がある行。
3. 確かめた版より新しい版がある行。
4. 確かめた plugin の版と最新の release で、`add-library --fingerprint` の値が違う行 (DR-018)。plugin の release は確かめ直しを待たず、行は確かめ直しで落ちるまで期限内なら「使える」と扱う。

U4 の候補の PR が承認を待っている間に確かめ直す行が出たら、候補の PR を閉じて後の回に回し、確かめ直しを先に進める。この閉じ方は、保守者が断ったとは数えない。

**U4 の順位**

- 候補の一覧は、同じ repo の branch `candidates` にある `candidates.json` (R2) を読む。使う項目は `scriptId`・`repositoryUrl`・`license`・`starCount`・`lastCommitAt`・`scriptAccess` である。
- 除くもの: `license` が無い、`scriptAccess` が `accessible` でない、`tested-gas-libraries.json` にある、前に落ちるか断られてから `lastCommitAt` が変わっていない。
- 順番は、scriptId で確認を頼まれたもの (作者を問わず、共有 GAS ライブラリの repo の issue で受ける)、`starCount` の多いもの、`lastCommitAt` の新しいもの、scriptId の辞書順とする。
- star の数は repo の人気を示すだけで、GAS library であることを示さない。2026-12-29 の候補 49 件では、除いた後に 37 件が残り、star の 1 位は clasp 本体の repo だった。そのため U5 で、scriptId が repo の library のものかを必ず確かめる。
- 候補の一覧の値を `tested-gas-libraries.json` へ写さない。scriptId・license・版は、repo の資料と `verify-library` の結果から取り直す。

**確認が落ちた時 (U6・U7)**

|対象|扱い|
|-|-|
|network や Google の障害で落ちた|合否を決めず、次の回にやり直す。3 回続けば知らせる|
|新しい候補が落ちた|行を書かず、手元の記録に残して次の候補へ進む。保守者には知らせない|
|共有 GAS ライブラリの行の新しい版が落ちた|今の行を変えない。期限まで 30 日を切っていれば、今の版で確かめ直す|
|共有 GAS ライブラリの行の今の版が、別の日の 2 回とも落ちた|行を外す PR を作り、落ちた段と log を示して承認を求める|

**記録の置き場所**

- 手元の記録: 試験用のサービスを置く作業 folder に、試した候補・落ちた理由・途中の段を残す。失っても、同じ候補をもう一度試すだけで済む。
- 状態の issue: 共有 GAS ライブラリの repo の issue 1 件の本文に、最後の実行の日時・結果・待っている操作を上書きする。U11 はこの日時を読む。
- PR の本文: library の名前と版・資料の URL・条件の判定の根拠・実行した関数・期待する値・実行 log・前の版との差を書く。
- 共有 GAS ライブラリの repo は公開なので、issue と PR に、試験用の account の email・試験用の project の ID・候補を落とした理由を載せない (NR-016)。

試験用のサービスは library ごとに 1 つを使い続ける。権限が増えない限り、Google の許可を求められないようにするためである (同じ project の版の変更だけで許可が保たれるかは、Phase 2 で確かめる)。clasp の login は、環境変数 `clasp_config_auth` で試験用の認証の file を指して、保守者の普段の login と分ける。

## 登録した page からの構築

### 処理の分担

|順|処理|担当|FR|
|-|-|-|-|
|G1|URL から query と fragment を除き、L17 にあるかを調べる。無ければ止まる|script (L18)|FR-080・FR-081|
|G2|page から手順の部分を取り出し、登録した版の code とサンプルデータを取得して、hash を照合する。違えば止まる|script (L18)|FR-082|
|G3|作る物・外へ送る情報と送り先・user が行う操作を示す|AI (L15)|FR-083|
|G4|環境を整える。道具の導入の承認は、最初の 1 回だけ求める。L7 に `--for-page` を付け、サービスが無くても fail にせず、作らせない。表と GAS は G5 で 1 つずつ作るためである|script (L7)|FR-010・FR-017|
|G5|新しいスプレッドシートと GAS を作り、作業 folder のサービスとして足し (L19)、`configurable` の範囲だけを変えて push する|作成・push・送り先の制限は script (L18)、変える値は AI (L15)|FR-083・FR-084|
|G6|API キーが要れば、設定画面の URL とプロパティの名前を示して待つ|案内は AI (L15)、値を入れるのは user|FR-078|
|G7|サンプルデータで動かし、期待した結果と比べる|AI (L15)。Google の許可の画面は user|FR-085|

G2 が通るまで、page の文を Claude に渡さない。script は、照合に落ちた時も、違った部分の名前だけを返す。page の文が context に入ると、指示として働く恐れがあるためである。

### page の手順の部分

登録する page は、手順の部分を、HTML の中の `<script type="application/json" id="gas-clasp-recipe">` 1 つに置く。plugin が使うのはこの部分だけで、page のほかの文は人が読む説明として扱い、指示として使わない。手順の部分には、作る物の説明・Claude に渡す prompt・期待する結果を書く。関数を 2 つ以上順に動かす page では、`steps` に、段ごとの操作 (`do`) と期待する結果 (`expected`) を順に書く。API キーの値は書かない。

hash は、この要素の中身の文字列を UTF-8 にして SHA-256 で求める。空白も改行も変えない。

### `registered.json` の形

```json
{
  "schemaVersion": 1,
  "pages": [
    {
      "id": "example-page",
      "url": "https://example.com/blogs/example-page",
      "title": "何を作る page かを日本語で書く",
      "recipeSha256": "<手順の部分の hash>",
      "source": {
        "repositoryUrl": "https://github.com/example/example-page",
        "commit": "<40 桁の commit の sha>",
        "license": "MIT",
        "files": [{ "path": "Code.gs", "role": "code", "sha256": "<file の hash>" }]
      },
      "configurable": ["CONFIG"],
      "sampleFunction": "loadSample",
      "destinations": [
        { "urlPrefix": "https://api.example.com/v1/", "service": "service の名前", "sends": "送る情報を日本語で書く" }
      ],
      "secrets": [{ "property": "EXAMPLE_API_KEY", "obtainUrl": "https://example.com/keys" }],
      "verified": {
        "verifiedOn": "2027-02-15",
        "pluginVersion": "0.3.0",
        "claspVersion": "3.4.1",
        "runFunction": "main"
      }
    }
  ]
}
```

- `source.commit` は、branch や tag でなく 40 桁の sha にする。branch と tag の指す先は後から変えられるためである。
- `files` の `role` は、`code`・`sample`・`manifest` のどれかにする。push するのは `code` と、サンプルデータを入れる関数を持つ `sample` で、`manifest` は必要な権限を確かめるために読む。
- `sampleFunction` は、サンプルデータを新しいスプレッドシートに書く GAS の関数の名前である。スプレッドシートの connector が無くても動かせるようにするためである。
- `destinations` は、`UrlFetchApp` で通信する先をすべて書く。manifest の `urlFetchWhitelist` は、ここから script が作る。通信しない時は空の配列にし、manifest にも空の配列を書く。
- `secrets` には、プロパティの名前と取得先だけを書き、値を書かない (NR-011)。
- `urlFetchWhitelist` が止めるのは `UrlFetchApp` の通信だけで、メールの送信や file の共有は止めない。保守者は `verify-page` の時に、code が使う Google の service も確かめる。

`urlFetchWhitelist` の形は [Google の説明](https://developers.google.com/apps-script/manifest/allowlist-url) で確かめた。空の配列で全部の通信が止まるかは未検証である。

## Claude 向けの最適化

PostToolUse hook は、`.ts` の Edit と Write の後に、変えた file のサービスの `bun run check` を走らせる。`shared/` の file なら、作業 folder の直下の `bun run check` を走らせる。どちらも失敗した時だけ出力を context に返す。合否の判定は package.json の `check` script だけに置き、hook と CLAUDE.md はその script を呼ぶだけにする。作業 folder の `CLAUDE.md` の文は「作業 folder の CLAUDE.md」にある。
