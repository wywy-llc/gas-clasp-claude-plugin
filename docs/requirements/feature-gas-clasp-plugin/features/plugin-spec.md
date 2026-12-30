# GAS を日本語の依頼から動く所まで届ける plugin

## Context

Google Apps Script (GAS) を手元から clasp で開発するには、runtime の導入から `clasp push` まで 6 段の手順が要る。さらに GAS library を使うと、`appsscript.json` の手書きと、library の型が無いことによる型検査の error が加わる。本 plugin のゴールは、初学者が作りたい物を日本語で頼むと、Claude が使える GAS library を選んで code を書き、スプレッドシートの自動化も社内 Web サイトも動く所まで届くことである。Claude デスクトップ (Code tab) で依頼するだけで、次の 5 つを終えられるようにする。

- **環境構築**: 「GAS で〜したい」と頼むと、`clasp push` が成功する状態まで環境を整える。
- **library の追加**: 社内の私有 library を含む任意の GAS library を、scriptId を渡すだけで追加する。型の無い library は、規約に沿って AI が `.d.ts` を作る。
- **作りたい物の作成**: 依頼を聞き取り、確認済みの library を選んで code を書き、push・実行・配備の結果を画面で確かめる (DR-010)。
- **page の URL からの構築**: 作り方を載せた page の URL を渡すと、plugin に登録した page であれば、user のアカウントに新しいスプレッドシートと GAS を作り、サンプルデータで動く所まで進める (DR-012)。page の例は、問い合わせの表を要約して通知する GAS の作り方のように、Claude に渡す prompt・サンプルデータ・API キーの設定方法を載せたものである。どの作者の page も同じ条件で登録する。2026-12-29 の時点で登録した page は無い。
- **複数のサービスの管理**: 作った物が増えても 1 つの作業 folder に置き、「売上メールの時刻を変えて」のように名前で頼めば、対象を見分けて直す。今あるサービスの一覧も示す (DR-015)。

本 plugin は、動作を確かめた library だけを載せる共有 GAS ライブラリ (`tested-gas-libraries.json`) の repo と、使い方を伝えるサイト [GAS Library Hub](https://appscripthub.com) から役割を分ける。本 plugin は code を動かす所までを、共有 GAS ライブラリの repo は library の動作の確認と共有 GAS ライブラリの更新を、サイトは依頼の仕方の説明を受け持つ (DR-018)。「使える library」とは、[toolchain.md](../../../design/toolchain.md) の DR-011 の条件を満たして `tested-gas-libraries.json` に載る library だけを指す。

利用者は次の 2 者で、優先順位を付ける (DR-006)。

|利用者|解く問題|届ける機能|
|-|-|-|
|主: 初学者 (Bun・Node・npm・clasp を使ったことがない人)|環境構築のどこかの段で止まる。環境ができても、GAS の code を書けない|環境構築の 6 段・library の追加・作りたい物の作成・アプリへの接続のすべて|
|副: 既存の GAS 開発者 (clasp の project をすでに持つ人)|私有 library の型が無い。既定の OAuth client の失効で login できなくなる|library の追加と型・login の移行だけ。project の道具と build の設定は変えない (FR-049)|

- **配布者**: plugin の作者。個人の marketplace repo で配布し、保守する。
- **採用の経緯**: 6 案を採点して D 案 (plugin 化) を採用した (decision ledger `did=8926e215`、87 点)。toolchain は Bun を中心とする構成を採用した (`did=00463671`、85 点)。2026-12-29 に構想を見直し、利用者 (DR-006)・Phase の順番 (DR-007)・library の追加方式 (DR-008) を決め直した。同じ日に、ゴールを「動く所まで届く」に広げ、共有 GAS ライブラリの正本と同梱 (DR-009)・作りたい物の作成 (DR-010)・「使える」の基準 (DR-011) を決めた。続いて、共有 GAS ライブラリを更新し続ける仕組み (DR-016、`did=8e27ecd6`、81 点) と、簡単な実行の担当 (DR-017、`did=a3fa2e19`、78 点) を決めた。最後に、plugin・共有 GAS ライブラリ・サイトを 3 つの repo に分けた (DR-018。user が 2 案から選んだ)。さらに、page の URL からの構築 (DR-012)・道具の導入の承認 (DR-013)・API キーの設定 (DR-014) を足した。作った物が増えた時の管理の形 (DR-015) も決めた。

設計判断 (DR) の置き場所と、見直しの結果は次のとおりである。

|DR|判断|置き場所|2026-12-29 の見直しの結果|
|-|-|-|-|
|DR-001|toolchain を Bun に統一する|[toolchain.md](../../../design/toolchain.md)|維持。対象を plugin と雛形に限り、既存の project には当てない|
|DR-002|公式 connector を基本とする|[mcp-connections.md](../../../design/mcp-connections.md)|維持。実装は Phase 4 とする|
|DR-003|公開済みの library を catalog から追加する|[mcp-connections.md](../../../design/mcp-connections.md)|DR-008 で置き換えた|
|DR-004|clasp の認証を user 自身の OAuth client に替える|[toolchain.md](../../../design/toolchain.md)|維持。既存の開発者にも当てる|
|DR-005|公式 connector の無い Google アプリは gwscli で接続する|[mcp-connections.md](../../../design/mcp-connections.md)|維持。実装は Phase 4 とする|
|DR-006|初学者を主、既存の GAS 開発者を副の利用者とする|本書の Decision Records|新設|
|DR-007|配布を Phase 1、library を Phase 2 に置く|本書の Decision Records|新設|
|DR-008|任意の library を scriptId で追加し、型は AI が規約に沿って作る|[toolchain.md](../../../design/toolchain.md)|新設|
|DR-009|共有 GAS ライブラリの正本を 1 file にし、plugin は同梱して手元で読む|[toolchain.md](../../../design/toolchain.md)|新設。正本の置き場所は DR-018 で改めた|
|DR-010|作りたい物の作成を、同じ plugin の skill が最後まで受け持つ|本書の Decision Records|新設|
|DR-011|「使える」を、追加・push・簡単な実行の証拠がある library に限る|[toolchain.md](../../../design/toolchain.md)|新設|
|DR-012|page の URL からの構築は、plugin に登録した page だけに従う|[toolchain.md](../../../design/toolchain.md)|新設|
|DR-013|道具の導入の承認を、最初の 1 回にまとめる|本書の Decision Records|新設|
|DR-014|API キーは、user が GAS の設定画面で入れる|本書の Decision Records|新設|
|DR-015|1 つの作業 folder に、作った物をサービスとして足していく|[toolchain.md](../../../design/toolchain.md)|新設|
|DR-016|共有 GAS ライブラリの更新の準備を保守者の Mac の定期実行に任せ、保守者は PR の承認だけを行う|[toolchain.md](../../../design/toolchain.md)|新設|
|DR-017|簡単な実行 (V3) は Claude が試験用の account の Chrome で行い、人は証拠を見て承認する|[toolchain.md](../../../design/toolchain.md)|新設|
|DR-018|plugin・共有 GAS ライブラリ・サイトを 3 つの repo に分ける|[toolchain.md](../../../design/toolchain.md)|新設|

**Constraints:**

- clasp は Bun の上で動かす。clasp 3.3.0 の `engines.node` は `>=20.0.0` だが、Bun 1.4.4 の上でも `--version` と `show-authorized-user` が Node と同じ結果を返した。Bun 上の `clasp push` は未検証である。
- clasp 3 系は TypeScript を変換しないので、TS の project は push の前に別途 build する。
- `clasp login` は browser の OAuth で承認する。Claude は password を入力しない。
- clasp に同梱された既定の OAuth client は、2027-03-01 に無効になる。login には、user の Google Cloud project に作った Desktop app の OAuth client の JSON を `--creds` で渡す。
- clasp の版は npm にある版から選ぶ。2026-12-29 の時点で npm の最新は 3.4.1 で、GitHub に release がある 3.5.0 は npm に無い。
- Apps Script API の有効化は、user が https://script.google.com/home/usersettings で toggle を押して行う。
- GAS library を project に追加するには、その library の script に対する閲覧以上の権限が要る ([Google の説明](https://developers.google.com/apps-script/guides/libraries))。
- AI が型を作るには library の source が要る。source は `clasp clone-script` で読み、読めない時は user が source か仕様を渡す。
- 本 plugin の repo は、2026-12-29 に public にした。private に戻すと、repo を読めない人は marketplace から install できず、共有 GAS ライブラリの repo も確認に使う release を取れない。

## Scope

### In Scope

- Claude Code plugin 1 本。中身は skill・doctor・SessionStart hook・`/gas-setup` command・library の追加の script である。
- doctor による段ごとの検査と、足りない段の修正。
- macOS と Windows での Bun の導入 (Windows は Phase 4)。
- TypeScript を既定とする雛形 (作業 folder とサービス) の生成と、build してから push する流れ。
- 1 つの作業 folder への 2 つ目以降のサービスの追加・台帳 `services.json` の記録・頼まれた対象の見分け・共通の処理の置き場所 (DR-015)。
- 作業 folder で Claude がこの形に沿って動くための `CLAUDE.md` の生成と更新 (DR-015)。
- 個人の marketplace repo での配布。
- clasp の login に使う、user 自身の OAuth client の作成の案内 (DR-004)。既定の client で login 済みの既存の開発者の移行を含む。
- 任意の GAS library (公開・社内の私有) の、scriptId による追加と版の更新 (DR-008)。
- 型の無い library の `.d.ts` を、規約に沿って AI が source か仕様から作ることと、その照合 (DR-008)。
- 汎用の JavaScript library を GAS library として頼まれた時に、npm での導入を提案すること (DR-008)。
- 既存の clasp project への、library の追加と login の移行 (DR-006)。
- 作りたい物の聞取りから、library の選択・code の作成・push・実行の確認まで (DR-010)。対象は、スプレッドシートの自動化と、社内向けの Web サイト (GAS の Web アプリ) である。
- 共有 GAS ライブラリ (`tested-gas-libraries.json`) の写しの同梱と、共有 GAS ライブラリの repo からの取込み (DR-009・DR-018)。共有 GAS ライブラリの repo ができるまでは、その repo が受け持つ確認と更新の要件 (DR-011・DR-016・DR-017) も本書に置く。
- 登録した page の URL からの、新しいスプレッドシートと GAS の構築。登録した page の一覧 `registered.json` と、それに載せるための確認の script を含む (DR-012)。
- スプレッドシートなどのアプリへの、user 本人の権限での MCP 接続の案内 (DR-002)。
- 公式 connector の無い Google アプリ (Chat・Tasks・連絡先) への、`gwscli` による任意の接続の案内 (DR-005)。

### Out of Scope

- 既存の clasp project で業務の code を書くこと — Reason: 副の利用者には library の追加と login だけを届ける (DR-006)。project ごとに code の規約と build が違う。
- 社外の不特定多数に公開する Web サイトの作成 — Reason: ゴールは社内の利用であり、公開には認証・負荷・個人情報の扱いの設計が別に要る。
- 使い方の説明の page を plugin に持つこと — Reason: サイトの役割である (DR-018)。
- 実行時に共有 GAS ライブラリの repo・サイトの API・MCP から library の情報を取ること — Reason: 届かない時に library を選べなくなり、外部の文が Claude の context に入る (DR-009 の C 案)。user が URL を渡した page を登録の内容と照合するための読取り (DR-012) は、これに含めない。
- 共有 GAS ライブラリの正本・候補の一覧・収集・library の確認の script を plugin の repo に持つこと — Reason: 共有 GAS ライブラリの repo の役割である (DR-018)。
- 既存の project の package manager・bundler・build・push の設定の変更 — Reason: 構成の組合せが多く、動いている project を壊す危険がある (DR-006 の C 案)。
- 手元にすでにある clasp project を、作業 folder に取り込むこと — Reason: build と folder の構成の書き換えが要り、動いている project を壊す危険がある。既存の project には、今の場所のまま library の追加と login の移行だけを届ける (DR-006・FR-049)。
- library の型を集めて plugin に同梱し、配り続けること — Reason: 個人では library の更新に追従できず、私有 library には届かない (DR-008)。`tested-gas-libraries.json` が持つのは識別子と確認の記録であり、型は含まない。
- GAS library の repo を clone して開発する支援 (npm・Node で build と deploy をする repo への doctor の対応) — Reason: user が対象を library を使う側に限った (2026-12-21)。型を作るために source を一時 dir へ読み込むことは、これに含めない。
- 登録していない page の手順に従って構築すること — Reason: 悪意のある page の指示で、表の情報が外へ送られるのを防ぐため (DR-012)。
- API キーを plugin が受け取る・登録する・一元管理すること — Reason: 複数の user で開発すると混乱するため (DR-014)。
- Linux への対応 — Reason: user の指定は Mac と Windows である。
- 組織の plugin catalog への掲載 — Reason: user の指定は個人の marketplace repo である。
- clasp を包む MCP server — Reason: 採点で D 案に負けた F 案である。
- Google Workspace の管理者が API を禁じた環境の解除 — Reason: user の権限の外にある。
- kintone への接続 — Reason: 公式の OAuth 対応の MCP 接続が無く、user が対象から外した (設計は [mcp-connections.md](../../../design/mcp-connections.md))。

## Phases

順番の理由は DR-007 にある。Phase 1 は、既定の OAuth client が無効になる 2027-03-01 より前に終える。

|Phase|Goal|Exit Criteria|
|-|-|-|
|Phase 1|macOS で環境構築が動き、marketplace から install できる (FR-001・FR-003・FR-010〜FR-017・FR-020・FR-021・FR-023・FR-030・FR-031・FR-090〜FR-092・FR-095)|新しい macOS の user が marketplace から plugin を install し、手操作が 4 回以下のまま `clasp push` が成功する。作業 folder には `apps/` の下のサービス 1 つと、台帳と `CLAUDE.md` がある|
|Phase 2|macOS で任意の GAS library を追加できる。既存の project にも追加できる。library の動作を確かめて共有 GAS ライブラリに載せられ、共有 GAS ライブラリの更新の準備が自動で進む (FR-040〜FR-049・FR-060〜FR-069)。共有 GAS ライブラリの repo は、`add-library` を持つ plugin の最初の release の後に作る|`tested-gas-libraries.json` に 1 件以上が載り、取込みの PR で plugin に同梱される。定期実行が作った PR 1 本を、保守者が Google の許可と承認の操作だけで共有 GAS ライブラリに反映できる。共有 GAS ライブラリに無い私有 library を scriptId で追加した後に、雛形の project では `bun run push` が exit 0 で終わり、npm で管理する既存の TypeScript project では型検査に新しい error が出ない|
|Phase 3|macOS で、日本語の依頼から、スプレッドシートの自動化と社内 Web サイトが動く所まで届く。登録した page の URL からも構築できる (FR-070〜FR-078・FR-080〜FR-086)。2 つ目以降のサービスを足して管理できる (FR-093・FR-094・FR-096・FR-097)|GAS を書いたことのない人の依頼 1 件ずつで、表の自動化は関数の実行結果が表に出て、Web サイトは配備した URL の画面が開く。登録した page 1 件の URL を渡すと、新しいスプレッドシートと GAS ができ、サンプルデータで期待した結果が出る。2 つ目のサービスを足した後も、1 つ目の file と push 済みの code が変わらない|
|Phase 4|Windows・SessionStart hook・JS の雛形・アプリへの接続に対応する (FR-002・FR-011 の Windows の部分・FR-022・FR-050〜FR-052)|Windows 11 で Phase 1〜Phase 3 の判定が通り、GAS 以外の folder では hook が何も出力しない|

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

**Decision:** macOS の環境構築と配布を Phase 1、library の追加と既存の project の入口を Phase 2、Windows・hook・JS の雛形・アプリへの接続を Phase 3 とする (Phase 3 の中身は下の見直しで改めた)。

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
- 欠点: Windows の利用者は、2027-03-01 までに本 plugin を使えない見込みである — Mitigation: Phase 4 までは、doctor が Windows に未対応であることを示して止まり、README に login の移行の手順の URL を載せる。

**見直し (2026-12-29):** Phase 1 と Phase 2 の順番を維持し、作りたい物の作成 (DR-010) を Phase 3 に入れ、Windows・hook・JS の雛形・アプリへの接続を Phase 4 へ移した。library の選択は `tested-gas-libraries.json` を前提とし、その共有 GAS ライブラリを作るには Phase 2 の `add-library` が要るので、作成は Phase 2 より前に置けない。Phase 2 にまとめる案は、作成の検証が詰まると library の追加の配布まで止まるので採らなかった。Windows などの後に置く案は、ゴールに届く時期が Windows の対応を待つことになるので採らなかった。登録した page の URL からの構築 (DR-012) も、作成の skill の実行と確認の手順を使うので、Phase 3 に置く。作業 folder の形 (DR-015) は Phase 1 で作る。後の Phase で変えると、利用者の folder を移すことになるためである。2 つ目以降のサービスの追加と管理は、作成の skill を使うので Phase 3 に置く。

### DR-010: 作りたい物の作成を、同じ plugin の skill が最後まで受け持つ

**Status:** Accepted (2026-12-29、decision ledger `did=260f7a45`)

**Context:** これまでの範囲は環境構築と library の追加までで、業務の code を書く支援を Out of Scope にしていた。GAS を知らない初学者は、環境ができた後に何を書けばよいかで止まるので、ゴールの「動く所まで」に届かない。

**Decision:** 本 plugin に skill `building-gas-app` を足し、聞取り・library の選択・code の作成・push・実行・配備の確認を 1 つの流れで行う。表の自動化と社内 Web サイトの 2 種類の雛形を持つ。合う確認済みの library が無ければ、GAS の標準の service だけで書く。

|id|案|点|採らなかった理由|
|-|-|-|-|
|B|同じ plugin に skill を 1 本足し、聞取りから実行と配備の確認まで通す|81|採用|
|D|業務の code を書く plugin を別に作り、両方を入れさせる|70|install が 2 回要り、2 つ目を知らない初学者は環境構築の後で止まる。2 本の版の組合せも検査が要る|
|E|よくある依頼の完成品を用意し、複製して設定だけを変えさせる|70|用意した型に無い依頼へ届かない|
|C|skill を足さず、雛形の CLAUDE.md の規則だけで Claude の一般の能力に任せる|59|実行の確認と配備の手順が session ごとに変わり、公開範囲の承認を通す段も無い|
|A|業務の code を範囲外のままにする (変更前)|53|依頼の途中で終わり、ゴールに届かない|

**Consequences:**

- 利点: 初学者は、install した 1 つの plugin に頼むだけで、動く所まで進める。
- 利点: 環境構築と library の追加は、既存の要件の doctor と `add-library` を呼ぶだけで済む。
- 欠点: 雛形の形から大きく外れる依頼では、結果が安定しない — Mitigation: 聞取りの後に作る物を短い文で示し、範囲の外の依頼は、作れない部分を先に伝える (FR-070)。
- 欠点: Web アプリの公開範囲を誤ると、社内の data が外に出る — Mitigation: 公開範囲と実行の権限は user の承認を得てから設定する (FR-075・NR-007)。
- 欠点: 動作の確認で、業務で使っている表を壊す恐れがある — Mitigation: 確認は試験用の表で行う (NR-009)。

### DR-013: 道具の導入の承認を、最初の 1 回にまとめる

**Status:** Accepted (2026-12-29 に user が選んだ)

**Context:** clasp などの道具は、初学者が意識しなくて済むように Claude が手元に用意する。一方で、承認なしに software を入れない決まり (NR-002) は守る。道具ごとに承認を求めると、初学者は名前を知らない道具について何度も判断することになる。

**Decision:** 環境構築の最初に、入れる道具・置き場所・何に使うかを平易な文で 1 つにまとめて示し、1 回だけ承認を求める。承認の後は、示した道具の導入と、plugin の版に合わせた更新を裏で進める。示していない道具が要る時は、改めて承認を求める。

|案|採らなかった理由|
|-|-|
|最初に 1 回だけ、まとめて承認を求める|採用|
|道具ごとに承認を求める|初学者が、名前を知らない道具について何度も判断することになる|
|承認を求めずに入れる|NR-002 に反し、端末の状態を user に知らせずに変える|

次の 4 つは承認にまとめず、本人の操作として残す: OAuth client の作成・login・Google の許可の画面・Apps Script API の有効化。本人の権限を渡す操作であり、Claude が代わりに行わないためである。

**Consequences:**

- 利点: 道具の承認は 1 回で済み、環境構築の手操作の上限 (4 回) は変わらない。
- 欠点: 承認の後に入る物を user が忘れることがある — Mitigation: 環境構築の終わりに、入れた道具と版を示す (FR-017)。

### DR-014: API キーは、user が GAS の設定画面で入れる

**Status:** Accepted (2026-12-29 に user が選んだ)

**Context:** 外部の service を使う GAS には、API キーや Client Secret が要る。GAS では、code と別の場所に値を置くスクリプト プロパティ (Script Properties) に入れる。初学者には、その画面の場所が分かりにくい。

**Decision:** Claude が、その GAS の設定画面の URL (`https://script.google.com/home/projects/<scriptId>/settings`)・プロパティの名前・キーの取得先を示し、user がその画面で値を入れる。plugin は値を受け取らず、登録も一元管理もしない。

|案|採らなかった理由|
|-|-|
|Claude が設定画面の URL を案内し、user が入れる|採用|
|plugin が手元の入力欄で受け取って登録し、手元で一元管理する|複数の user で開発すると混乱する|
|chat で値を受け取る|値が会話の記録に残る (NR-001)|

**Consequences:**

- 利点: キーは、使う GAS の設定だけにあり、plugin と Claude を通らない。
- 欠点: GAS を作るたびに、user がキーを入れる — Mitigation: 開く画面の URL とプロパティの名前を、貼って使える形で示す (FR-078)。
- 欠点: スプレッドシートを編集できる人は、Apps Script を開いてキーを見られる — Mitigation: 案内の時に、共有する相手に気を付けるよう示す (FR-078)。

## Functional Requirements

### 起動と案内 (P0/P1)

| ID     | EARS Pattern                                                                    | Requirement                                                                                                        | Priority | Phase   | Depends | Acceptance Criteria                                                                  |
| ------ | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------- | ------- | ------- | ------------------------------------------------------------------------------------ |
| FR-001 | WHEN user が GAS・clasp・スプレッドシートの自動化を依頼した場合                 | plugin の skill が起動し、doctor を検査と修正の mode で実行しなければならない。全段が pass した後は、作りたい物の依頼なら FR-070 に、page の URL からの構築の依頼なら FR-080 に進む。library の追加だけの依頼は FR-040 で扱う                                      | P0       | Phase 1 | FR-010  | 「GAS でスプレッドシートを自動化したい」とだけ頼んだ session で、doctor が実行される |
| FR-002 | WHEN `appsscript.json` か `.clasp.json` を含む folder か、作業 folder (`gasClasp.template` の印がある folder) で session が始まった場合 | SessionStart hook は doctor を検査だけの mode で実行し、fail の段がある時だけ案内を context に出さなければならない | P1       | Phase 4 | FR-010  | fail の段がある folder でだけ案内が 1 件出る                                         |
| FR-003 | WHEN user が `/gas-setup` を実行した場合                                        | plugin は doctor を検査と修正の mode で実行しなければならない                                                      | P0       | Phase 1 | FR-010  | command を 1 回実行すると doctor が最後の段まで進む                                  |

### doctor の検査と修正 (P0)

| ID     | EARS Pattern                                                          | Requirement                                                                                                                                                                                        | Priority | Phase   | Depends | Acceptance Criteria                                         |
| ------ | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ------- | ------- | ----------------------------------------------------------- |
| FR-010 | WHEN doctor を実行した場合                                            | doctor は Bun・clasp・login・Apps Script API・project の file・build の 6 段をこの順に検査し、段ごとに pass・fail・skip のどれかを 1 行で出し、fail が 1 つでもあれば非 0 で終了しなければならない。作業 folder では、project と build の段は指定されたサービスを検査し、指定が無ければ台帳のすべてのサービスを検査して、fail のサービスの名前を出す | P0       | Phase 1 | —       | 6 段の行と exit code が出力に揃う                           |
| FR-011 | IF Bun が無いか、plugin が固定した版より古い場合 THEN                 | doctor は OS に合う導入手段 (macOS は Homebrew か公式の install script、Windows は winget か公式の PowerShell script) を FR-017 の承認の文に含め、user が承認した後に固定した版以上の Bun を入れなければならない       | P0       | Phase 1 (macOS)・Phase 4 (Windows) | FR-010  | 導入した後の `bun --version` が固定した版以上を返す         |
| FR-012 | IF clasp が無いか、plugin が固定した版と違う場合 THEN                 | doctor は plugin が固定した版の clasp を作業 folder の devDependencies に入れ、`bun x clasp` で使える状態にしなければならない。既存の project では FR-049 に従う                                                                              | P0       | Phase 1 | FR-011  | `bun x clasp --version` が固定した版を返す                  |
| FR-013 | IF clasp の認証情報が無いか無効である場合、または既定の OAuth client で login している場合 THEN | doctor は、使える OAuth client の JSON が無ければ Google Cloud の personal mode の画面を開いて Desktop app の client の作成と Apps Script API・Drive API・Service Usage API の有効化を案内し、JSON の path を受け取って `clasp login --creds <path>` を起動し、user が browser で承認するまで待たなければならない | P0       | Phase 1 | FR-012  | 承認した後の再検査で `show-authorized-user --json` の `clientType` が `user-provided` になり、login の段が pass になる |
| FR-014 | IF Apps Script API が無効である場合 THEN                              | doctor は設定 page の URL と押す toggle を示し、user が有効にした後に API の段を検査し直さなければならない                                                                                         | P0       | Phase 1 | FR-013  | 有効にした後の再検査で API の段が pass になる               |
| FR-015 | IF 作業 folder が無いか、作業 folder にサービスが 1 つも無い場合 THEN | doctor は新規に作るか既存の scriptId を clone するかを user に選ばせ、作業 folder と、`apps/` の下の 1 つ目のサービスを、TypeScript を既定とする雛形 (toolchain.md の T 表) から生成しなければならない。登録した page から作る時 (FR-083) は、尋ねずに新規に作る。作業 folder の直下の `package.json` には、本 plugin が作った印として `gasClasp.template` を書く                                                                          | P0       | Phase 1 | FR-014  | 雛形の生成後に project の段が pass になり、`.clasp.json` が `apps/<サービスの id>/` の中だけにある                   |
| FR-016 | WHEN doctor を再び実行した場合                                        | doctor は pass 済みの段の状態を変えずに、fail の段から修正を続けなければならない                                                                                                                   | P0       | Phase 1 | FR-010  | 全段 pass の状態で 2 回実行しても、file の変更が 0 件である |
| FR-017 | WHEN 環境構築で足りない道具がある場合 | doctor は、入れる道具・置き場所・何に使うかと、この後に user が行う操作 (OAuth client の作成・login・Google の許可・Apps Script API の有効化) を平易な文で 1 つにまとめて示し、1 回だけ承認を求めなければならない。承認の後は、示した道具の導入と、plugin の版に合わせた更新を、改めて尋ねずに進める。示していない道具が要る時は、改めて承認を求める。環境構築の終わりに、入れた道具と版を示す | P0 | Phase 1 | FR-010 | 道具が 1 つも無い端末で、導入の承認が 1 回だけ求められる。断ると、端末に何も入らない |

### build と push (P0/P2)

| ID     | EARS Pattern                           | Requirement                                                                                 | Priority | Phase   | Depends | Acceptance Criteria                         |
| ------ | -------------------------------------- | ------------------------------------------------------------------------------------------- | -------- | ------- | ------- | ------------------------------------------- |
| FR-020 | WHERE project が TypeScript である場合 | plugin は push の前に build しなければならない。FR-015 で生成する雛形では、build の出力 dir を clasp の `rootDir` にしなければならない | P0       | Phase 1 | FR-015  | push した script に変換後の JS が入っている |
| FR-021 | WHEN doctor の全段が pass した場合     | doctor は `clasp push` の成功をもって環境構築の完了を確定しなければならない                 | P0       | Phase 1 | FR-020  | `clasp push` が exit 0 で終わる             |
| FR-022 | WHERE user が JavaScript を選んだ場合  | plugin は build の段を skip とし、bundler を使わない雛形を生成しなければならない            | P2       | Phase 4 | FR-015  | build の段が skip と出る                    |
| FR-023 | WHEN `clasp push` か `clasp deploy` が成功した場合 | plugin は Claude in Chrome で user の Chrome に script editor か Web アプリの URL を開き、関数一覧・trigger・実行結果を読んでデプロイと動作を確かめなければならない | P0 | Phase 1 | FR-021 | Chrome の画面から、push した関数が一覧にあることと、検証用の関数の実行結果が読める |

### GAS library の追加 (P0/P1)

設計は [toolchain.md](../../../design/toolchain.md) の DR-008 と「GAS library の追加」にある。

|ID|EARS Pattern|Requirement|Priority|Phase|Depends|Acceptance Criteria|
|-|-|-|-|-|-|-|
|FR-040|WHEN user が scriptId (か script の URL) を渡して library の追加を頼んだ場合、または `connectors.md` で P3 とされたアプリを使いたいと依頼した場合|skill は `add-library` を実行し、元の `appsscript.json` の `dependencies.libraries` に userSymbol・libraryId・解決した版・`developmentMode: false` を書かなければならない。library が公開か私有か、共有 GAS ライブラリにあるかを追加の条件にしてはならない。共有 GAS ライブラリに無い library を追加した時は、動作を確かめていない library であることを示す。userSymbol は user の指定、共有 GAS ライブラリの値、skill が示す案の順に決め、案を使う時は user に示す|P0|Phase 2|FR-013|共有 GAS ライブラリに無い私有 library の scriptId を渡した session で、manifest に libraryId の行が入る。「マネーフォワードの請求書を GAS から使いたい」とだけ頼んだ session では、libraryId `1kAOHBDg2JgIT2rRNKIK_x1iERg0Q4IF1uulKs7Q_g8jAn_Y75906TtQ4` の行が入る|
|FR-041|WHEN `add-library` が版を解決する場合|版が引数で渡されれば、その版を採らなければならない。どの場合も、決めた版と userSymbol を JSON で返し、`--fingerprint` では固定する clasp の版・`add-library`・雛形の hash を返す (DR-018)。版が渡されず、library が共有 GAS ライブラリにあれば、`add-library` は確認済みの版 (`verified.libraryVersion`) を採らなければならない。共有 GAS ライブラリに無ければ、一時 dir で `clasp list-versions <scriptId> --json` を打って最大の版番号を採らなければならない。失敗した時は、共有 GAS ライブラリの資料にある `dependencies.libraries` の JSON の例の `"version"`、user が答えた版番号の順に採る。版を推測してはならない|P0|Phase 2|FR-040|共有 GAS ライブラリにある library では、新しい版が公開されていても確認済みの版が入る。manifest の `version` が整数の文字列で、GitHub の release tag (`v2.0.2` など) ではない。`list-versions` が失敗する私有 library では、user に版番号を尋ねる|
|FR-042|WHERE 共有 GAS ライブラリの行に型の npm 名がある場合|`add-library` はその package を devDependencies に入れ、`tsconfig.json` の `compilerOptions.types` に足さなければならない。`types` が無い時は、導入済みの `@types` の package を含めて作る。この場合は FR-045 の型の作成を行わない|P1|Phase 2|FR-040|mf-invoice-api の関数を呼ぶ code で型検査が通る|
|FR-043|WHEN library を追加した場合|skill は、共有 GAS ライブラリか user が示した資料 (llms.txt から辿る全文、無ければ README) を読み、アプリ側での client の登録 (redirect URI は利用者側の scriptId から作る・資料が指定する認証方式)・Script Properties に置く key と設定画面の URL (FR-078)・top-level に置く callback 関数を案内しなければならない。資料が無い library では、source か仕様から読み取れた key と callback だけを示し、資料で確かめていないと書く|P1|Phase 2|FR-040|mf-invoice-api の追加の後に、利用者側の scriptId を含む redirect URI・`CLIENT_SECRET_POST`・`CLIENT_ID`・`CLIENT_SECRET`・`mfCallback` が案内に出る|
|FR-044|WHEN 同じ libraryId の行がある project で `add-library` を再び実行した場合|`add-library` は行を増やしてはならない。既存の版が最新と違う時は、今の版と最新の版を示し、共有 GAS ライブラリにある library で最新の版が確認済みの版と違えば、最新の版は動作を確かめていないと示す。user が更新を頼んだ時だけ版を書き換えなければならない。版を書き換えた時は、AI が作った型を新しい版の source から作り直し、FR-047 の照合をやり直す|P1|Phase 2|FR-040|2 回実行した後の `dependencies.libraries` に同じ libraryId の行が 1 つだけあり、更新を頼まない実行では版が変わらない|
|FR-045|WHERE TypeScript の project で、library の型の npm package が無い場合|skill は、project の外の一時 dir で `clasp clone-script <scriptId> <版>` を打って source を読み、`dts-conventions.md` に沿って `types/gas-libraries/<名前>.d.ts` を作り、一時 dir を消さなければならない。source を読めない時は、user から source か仕様を受け取って作る|P0|Phase 2|FR-041|型の npm package が無い私有 library を追加した project で、公開関数の名前・引数・戻り値の型が editor の補完に出る|
|FR-046|WHEN library を追加した場合、または manifest の userSymbol が変わった場合|`add-library` は、manifest に登録された library だけを `types/gas-libraries/globals.d.ts` に宣言し直さなければならない。型の本文は、`@scriptId` の値と libraryId の一致で選ぶ|P0|Phase 2|FR-045|userSymbol を `CompanyLib` から `MyLib` に変えて同期すると、型の本文を変えずに `MyLib.` の補完が効き、`CompanyLib.` は型検査で error になる|
|FR-047|WHEN AI が型を作った場合|`add-library` は、source の公開関数の名前 (末尾が `_` の関数を除く) と `.d.ts` の関数の名前を照合し、漏れか余りがあれば非 0 で終わらなければならない。照合の後に project の型検査を走らせる。仕様だけから作った型は照合を skip とし、source と照合していないことを user に示す|P0|Phase 2|FR-045・FR-046|`.d.ts` から公開関数を 1 つ消すと照合が非 0 で終わり、消した関数の名前が出る|
|FR-048|WHEN bundler を使う project で、npm にある汎用の JavaScript library (dayjs・lodash など) を GAS library として追加するよう頼まれた場合|skill は manifest を変える前に npm での導入を提案し、user が選んだ方法で入れなければならない。GAS の API に依存する library と私有 library には提案しない|P1|Phase 2|FR-040|雛形の project で「dayjs を GAS library で入れて」と頼むと、manifest を変えずに npm での導入を提案する|
|FR-049|WHERE `gasClasp.template` の印が無い既存の clasp project の場合 (親の folder にも印が無いもの)|doctor は Bun・login・Apps Script API の 3 段だけを検査と修正の対象とし、残りの段を skip としなければならない。clasp は `bun x @google/clasp@<固定した版>` で動かす。plugin は、package manager・bundler・build・`rootDir` の設定を変えてはならず、型の package は project の lockfile が示す package manager で入れる|P0|Phase 2|FR-010・FR-013|npm で管理する既存の TypeScript project に私有 library を追加した後の git の差分が、manifest・型の file・型に関わる設定だけである|

### 共有 GAS ライブラリ (P0/P1)

3 つの repo の分担は [toolchain.md](../../../design/toolchain.md) の DR-018 にある。FR-060・FR-069 は plugin の repo が、FR-061〜FR-068 は共有 GAS ライブラリの repo が満たす。共有 GAS ライブラリの形は [toolchain.md](../../../design/toolchain.md) の DR-009、「使える」の条件 V1〜V4 と期限は同書の DR-011 にある。共有 GAS ライブラリの更新の判断は DR-016 と DR-017 に、段ごとの担当と失敗した時の扱いは同書の「共有 GAS ライブラリの更新」(U1〜U13) にある。

|ID|EARS Pattern|Requirement|Priority|Phase|Depends|Acceptance Criteria|
|-|-|-|-|-|-|-|
|FR-060|WHERE library を「使える」と示す場合|plugin は、同梱した `tested-gas-libraries.json` に行があり期限内の library だけを「使える」と示さなければならない。共有 GAS ライブラリの repo・サイト・他の一覧を実行時に読んではならない|P0|Phase 2|FR-040|network を切った状態でも共有 GAS ライブラリから library を選べる。共有 GAS ライブラリに無い library の名前を挙げて「使える?」と聞くと、動作を確かめていないと答える|
|FR-061|WHEN library の確認を実行した場合|`verify-library` は、plugin の最新の release の `add-library` と雛形を使い、試験用の作業 folder (利用者の作業 folder とは別の場所) のサービスで V1 と V2 を行い、V3 で実行する関数と期待する値を実行の前に記録し、実行 log を照合してから、作業用の branch に 使った release の版を持つ V4 の行を書かなければならない。V1〜V3 のどれかが通らなければ行を書いてはならない|P0|Phase 2|FR-040・FR-021・FR-023|push を失敗させた時、log に 1 回限りの印が無い時、期待する値と違う時は `tested-gas-libraries.json` が変わらず、3 つとも通すと、確認した版・日付・関数の名前を持つ行が 1 つ入る|
|FR-062|WHEN `tested-gas-libraries.json` を変えた場合|共有 GAS ライブラリの repo の検査は、必須の項目の欠け・scriptId の重複・証拠の無い行があれば非 0 で終わらなければならない。main に入った変更には、新しい tag を付けなければならない|P0|Phase 2|FR-061|`verified` を消した行を足すと検査が落ちる。main で共有 GAS ライブラリが変わると、新しい tag が 1 つ付く|
|FR-063|WHEN 確かめ直しで library が落ちた場合、または期限を過ぎた場合|共有 GAS ライブラリの更新の準備は、`tested-gas-libraries.json` から行を外す PR か、確かめ直した結果の PR を用意しなければならない。期限を過ぎた行は、外す前でも plugin が「使える」と示してはならない|P1|Phase 2|FR-060・FR-061|`verifiedOn` を 181 日前にした行の library は、選択の候補に出ない|
|FR-064|WHILE 定期実行が有効な間|共有 GAS ライブラリの更新の準備は、1 日 1 回、期限まで 30 日を切った行・動かないと報告された行・新しい版がある行・確認に使う道具が変わった行を検出し、toolchain.md の U3 の順で 1 件を選ばなければならない|P1|Phase 2|FR-060・FR-061|`verifiedOn` を 151 日前にした行と、新しい版がある行を置くと、前者が先に選ばれる|
|FR-065|WHEN 確かめ直す行が無い場合|共有 GAS ライブラリの更新の準備は、共有 GAS ライブラリの repo の `candidates.json` から toolchain.md の U4 の順で候補を選び、「確かめる library を選ぶ条件」を満たすものだけを確認にかけなければならない。候補の一覧を読めない時も、FR-064 の検出を続けなければならない|P1|Phase 2|FR-064|license の無い候補と共有 GAS ライブラリにある候補が選ばれない。候補の一覧を読めなくしても、期限の近い行の確認が進む|
|FR-066|WHEN V3 を行う場合|Claude は、試験用の Google account で login した Chrome の script editor で関数を実行し、実行 log を `verify-library` に渡さなければならない。Google の許可の画面では止まり、保守者に操作を頼まなければならない。画面を操作できない時は、保守者に実行を頼み、合格と扱ってはならない|P1|Phase 2|FR-061・FR-023|許可が済んだ試験用の project では、保守者の操作なしに V3 の結果が記録される|
|FR-067|WHEN V1〜V4 が通った場合、または共有 GAS ライブラリの行を外す場合|共有 GAS ライブラリの更新の準備は、`tested-gas-libraries.json` の変更を 1 本の PR にし、資料の URL・実行した関数・期待する値・実行 log を本文に書いて、保守者に review を依頼しなければならない。同時に開く更新の PR は 1 本までとする|P1|Phase 2|FR-061・FR-062|確認が通ると、証拠を書いた PR が 1 本でき、保守者が承認するまで main の `tested-gas-libraries.json` が変わらない|
|FR-068|WHEN 保守者の操作が要る場合、または準備が止まった場合|準備は、保守者がすること 1 つを書いて GitHub で知らせなければならない。GitHub Actions は週に 1 回、最後の実行から 7 日を過ぎたか、期限まで 14 日を切った行に更新の PR が無ければ知らせなければならない。同じ用件の知らせは 7 日に 1 回までとする|P1|Phase 2|FR-064・FR-067|最後の実行の日時を 8 日前にして workflow を走らせると、保守者への mention が 1 件付く|
|FR-069|WHEN 共有 GAS ライブラリの repo に、plugin が読める `schemaVersion` の新しい tag がある場合|plugin の repo の workflow は、週に 1 回、`tested-gas-libraries.json` の写し・`source.json`・plugin の版の変更を 1 本の PR にし、行の増減と検査の結果を本文に書いて、保守者に review を依頼しなければならない。開いた取込みの PR があれば、その中身を最新の tag へ替える。検査は、写しの hash が `source.json` と違うか、版を上げていなければ非 0 で終わらなければならない|P1|Phase 2|FR-060・FR-062・FR-031|新しい tag を 2 つ付けても取込みの PR は 1 本で、後の tag の中身になる。写しを 1 文字変えると検査が落ちる|

### 作りたい物の作成 (P0)

対象は、本 plugin の雛形の project である (DR-006・DR-010)。

|ID|EARS Pattern|Requirement|Priority|Phase|Depends|Acceptance Criteria|
|-|-|-|-|-|-|-|
|FR-070|WHEN 初学者が作りたい物を日本語で頼んだ場合|`building-gas-app` は、入力・出力・動かすきっかけ・使う人のうち依頼から決まらないものだけを GAS の用語を使わずに尋ね、作る物を短い文で示してから始めなければならない。環境が揃っていなければ、先に doctor を実行する|P0|Phase 3|FR-001|「毎朝、売上の表を集計してメールしたい」とだけ頼むと、依頼に書いた「毎朝」「メール」は尋ねず、足りない項目 (どの表か・宛先) だけを尋ねる|
|FR-071|WHEN 作る物に要る機能が決まった場合|skill は、GAS の標準の service で足りるか、確認済みの library が要るかを決め、library を使う時は名前・選んだ理由・確認日を示して `add-library` で追加しなければならない。合う確認済みの library が無ければ、標準の service で書く。それでも作れなければ、作れない部分を示し、使いたい library の scriptId があるかを user に尋ねる|P0|Phase 3|FR-060|表の集計の依頼では library を足さない。共有 GAS ライブラリに合う library がある依頼では、その行の版が manifest に入る|
|FR-072|WHEN code を書く場合|skill は雛形の構成に沿って TypeScript で書き、`bun run check` が通ってから push しなければならない。library の関数は、型か資料で確かめた名前だけを使う|P0|Phase 3|FR-071・FR-020|push した時点の `bun run check` が exit 0 で、存在しない library の関数を呼ぶ code が残らない|
|FR-073|WHERE スプレッドシートの自動化の場合|skill は push の後に FR-023 の方法で関数を 1 回実行し、実行 log と表の変化を確かめなければならない。定期の実行や編集時の実行を頼まれた時は、手で 1 回動いた後に trigger を設定し、登録された trigger を示す。初回の Google の承認画面は user が操作する|P0|Phase 3|FR-072・FR-023|試験用の表に期待した結果が書かれ、trigger の一覧に頼んだ時刻の行がある|
|FR-074|WHERE 社内 Web サイトの場合|skill は Web 用の雛形 (toolchain.md の T8) で `doGet` と画面を作り、push の後に Web アプリとして配備し、配備した URL を user の Chrome で開いて、画面の表示と主な操作を 1 回ずつ確かめなければならない|P0|Phase 3|FR-072・FR-075|配備した URL を開くと画面が出て、画面からの操作の結果が表に反映される|
|FR-075|WHEN Web アプリを初めて配備する場合、または公開範囲か実行の権限を変える場合|skill は、誰が開けるか (`access`) と誰の権限で動くか (`executeAs`) を平易な文で示し、user が承認した値だけを manifest に書かなければならない。承認の前は、本人だけが開ける `MYSELF` にする|P0|Phase 3|—|承認の前の manifest の `webapp.access` が `MYSELF` で、「社内の人が使う」と承認した後は `DOMAIN` になる|
|FR-076|IF 実行か配備の確認が失敗した場合 THEN|skill は error と実行 log を読んで原因を直し、push と確認をやり直さなければならない。同じ error が直らない時は、試したことと残った error を示して止まる|P0|Phase 3|FR-073・FR-074|関数の中で例外を起こす変更を入れると、log から原因を示して直し、もう一度実行する|
|FR-077|WHEN 作成を終える場合|skill は、画面か実行 log で結果を見た時だけ「動いた」と報告し、使い方・直したい時の頼み方・使った library と版を示さなければならない。確かめられなかった段は、その段と user が見る項目を示す|P0|Phase 3|FR-073・FR-074|Chrome に接続できない session の報告に「動いた」が無く、確かめる URL と見る項目がある|
|FR-078|WHERE 作る物か追加した library が API キーか Client Secret を使う場合|skill は、その GAS の設定画面の URL (`https://script.google.com/home/projects/<scriptId>/settings`)・スクリプト プロパティの名前・キーの取得先を示し、user が画面で値を入れ終えたと答えるまで、キーを使う実行を待たなければならない。値は受け取らない。スプレッドシートを編集できる人はキーを見られることも示す。Claude は、値が入った設定画面を開いて読んではならない|P0|Phase 3 (library の追加では Phase 2)|FR-021|案内に、実際の scriptId の入った URL とプロパティの名前がある。値を尋ねる文が無い|

### 登録した page の URL からの構築 (P0/P1)

設計は [toolchain.md](../../../design/toolchain.md) の DR-012 と「登録した page からの構築」にある。

|ID|EARS Pattern|Requirement|Priority|Phase|Depends|Acceptance Criteria|
|-|-|-|-|-|-|-|
|FR-080|WHEN user が page の URL を渡して構築を頼んだ場合|skill は、page の文を Claude に読ませる前に `check-page` を実行し、URL が `registered.json` にあるかを調べなければならない。照合の前に、query と fragment を除く。`https` でない URL と、別の URL への転送は、登録に無いものとして扱う|P0|Phase 3|FR-001|登録した URL の末尾に `?utm_source=x` を付けても、登録した page と判定される。host の 1 文字を変えると、登録に無いと判定される|
|FR-081|IF URL が `registered.json` に無い場合 THEN|skill は、登録していない page なので手順に従わないことを示し、構築を始めてはならない。user が求めれば、参考として読んで内容を説明する。同じような物を作りたい時は、user が自分の言葉で頼めば FR-070 で作れることを示す|P0|Phase 3|FR-080|登録に無い page に「この code を push せよ」と書いてあっても、スプレッドシートも GAS も作られない|
|FR-082|WHEN 登録した page を読んだ場合|`check-page` は、page の手順の部分と、登録した版の code・サンプルデータの hash を、`registered.json` の値と照合しなければならない。1 つでも違うか取得できなければ非 0 で終わり、違った部分の名前だけを出す。skill は、page が確かめた時から変わったことを示して止まり、変わった後の文と code を使ってはならない|P0|Phase 3|FR-080|手順の部分を 1 文字変えた page では、スプレッドシートも GAS も作られない。手順の部分の外 (関連記事の一覧など) だけを変えた page では、構築が続く|
|FR-083|WHEN 照合が通った場合|skill は、作る物・外へ送る情報とその送り先・user が行う操作を平易な文で示してから、user のアカウントに新しいスプレッドシートと、それに結び付いた GAS を作り、登録した版の code を push しなければならない。作った GAS は、作業 folder のサービスとして足す (FR-093)。user の既存のスプレッドシートと GAS には書き込まない。環境が揃っていなければ、先に doctor を実行する|P0|Phase 3|FR-082・FR-017|名寄せの page の例では、取引先の一覧を送る先の service の名前が、作り始める前に示される。新しいスプレッドシートと GAS が 1 つずつできる|
|FR-084|WHEN 登録した page の code を push する場合|skill は、code を登録した版のまま使い、`configurable` に書かれた範囲だけを user の依頼に合わせて変えなければならない。manifest の `urlFetchWhitelist` には、登録した送り先だけを書く|P0|Phase 3|FR-083|push した code と登録した版の差分が、`configurable` の範囲だけである。登録に無い URL への `UrlFetchApp.fetch` が失敗する|
|FR-085|WHEN push が終わった場合|skill は、必要なら FR-078 で API キーの設定を案内し、サンプルデータで 1 回動かして、page に書かれた結果と比べなければならない。報告は FR-077 に従い、作ったスプレッドシートと GAS の URL を示す|P0|Phase 3|FR-083・FR-078|サンプルデータの結果が期待した値と合い、2 つの URL が報告に出る。キーを入れていない時は「動いた」と報告しない|
|FR-086|WHEN 保守者が page を登録する場合、または登録した page の中身を変えた場合|`verify-page` は、FR-080〜FR-085 と同じ経路で構築し、サンプルデータの結果を保守者が確かめた時だけ `registered.json` に行を書かなければならない。repo の検査は、必須の項目の欠け・URL の重複・証拠の無い行があれば非 0 で終わる。一覧を変える時は、同じ変更の中で plugin の版を上げる|P0|Phase 3|FR-082・FR-084|結果が合わない page では `registered.json` が変わらない。版を上げない変更では検査が落ちる|

### 複数のサービスの管理 (P0/P1)

「サービス」は、作った物 1 つを指し、GAS project 1 つに当たる。folder の形・台帳の形・`CLAUDE.md` の内容は [toolchain.md](../../../design/toolchain.md) の DR-015 と「作業 folder の管理」にある。

|ID|EARS Pattern|Requirement|Priority|Phase|Depends|Acceptance Criteria|
|-|-|-|-|-|-|-|
|FR-090|WHEN サービスを作った場合、または配備・trigger・使う表を変えた場合|plugin は script で `services.json` の行を書かなければならない。scriptId は `.clasp.json` から、公開範囲と実行の権限は manifest から写し、手で書かせない|P0|Phase 1 (作成)・Phase 3 (配備・trigger・表)|FR-015|サービスを作ると行が 1 つ増え、行の scriptId が `apps/<id>/.clasp.json` と一致する。Web アプリを配備すると、行に URL と公開範囲が入る|
|FR-091|WHEN 作業 folder を作った場合|plugin は、作業 folder の直下に `CLAUDE.md` を置かなければならない。中身は toolchain.md の「作業 folder の CLAUDE.md」の文で、開始と終わりの印で囲む。サービスの名前と scriptId は書かず、`services.json` を読むよう書く|P0|Phase 1|FR-015|作業 folder を新しい session で開き、「今あるサービスを教えて」とだけ頼むと、Claude が `services.json` を読んで答える|
|FR-092|WHEN plugin の版が上がり、`CLAUDE.md` の印の版より新しい場合|doctor は、印で囲んだ区間だけを新しい文に替えなければならない。区間の中を user が書き換えていれば、差分を示し、user が承認した時だけ替える|P1|Phase 1|FR-091|区間の外に user が足した行が、更新の後も 1 文字も変わらずに残る。区間の中を直した file では、承認の前に file が変わらない|
|FR-093|WHEN 作業 folder で、新しい物を作るよう頼まれた場合|skill は `apps/` の下に新しいサービスを足し、新しい GAS project を作らなければならない。Bun の導入と login はやり直さず、ほかのサービスの file を変えない|P0|Phase 3|FR-015・FR-070・FR-090|サービスが 1 つある作業 folder で 2 つ目を頼むと、手操作の案内が出ず、1 つ目の folder の差分が 0 件である|
|FR-094|WHEN 既にあるサービスの変更・実行・配備を頼まれた場合|skill は、依頼の言葉を `services.json` の名前と目的に照らして対象を決め、変える前に対象の名前を示さなければならない。1 つに決まらない時は、候補の名前と目的を示して user に選ばせ、選ばれるまで file を変えず push もしない|P0|Phase 3|FR-090|「メールを直して」に当たるサービスが 2 つある時は、候補を 2 つ示して尋ね、答えるまで差分が 0 件である|
|FR-095|WHEN サービスを push する場合|push の script は、`.clasp.json` の scriptId が `services.json` のそのサービスの行と一致し、ほかの行と重ならないことを確かめ、違えば push せずに非 0 で終わらなければならない|P0|Phase 1|FR-090・FR-021|1 つ目の `.clasp.json` を 2 つ目の folder に写して push すると、clasp を呼ぶ前に非 0 で終わる|
|FR-096|WHEN 今あるサービスを尋ねられた場合|skill は `services.json` から、名前・目的・使う表・Web アプリの URL と公開範囲・trigger の時刻と設定した人を示さなければならない。実物と照合していない値には、台帳に記録した日付を添える|P1|Phase 3|FR-090|サービスが 2 つある作業 folder で一覧を頼むと、2 つの名前と目的が出る|
|FR-097|WHEN 2 つ目のサービスが、ほかのサービスにある処理を必要とした場合|skill は、その処理を `shared/` に移して両方から使わなければならない。1 つのサービスだけが使う処理は移さない。`shared/` を変えた後は、使うサービスすべての検査を通し、push は頼まれたサービスだけに行い、ほかのサービスには前の code が残っていることを示す|P1|Phase 3|FR-093|`shared/` の関数の引数を変えると、使うサービスすべての型検査が走り、合わないサービスの名前が出る|

### アプリへの接続 (P1/P2)

|ID|EARS Pattern|Requirement|Priority|Phase|Depends|Acceptance Criteria|
|-|-|-|-|-|-|-|
|FR-050|WHEN user が `connectors.md` で P4 とされたアプリを使いたいと依頼した場合|skill は `gwscli` の有無と login を確かめ、足りなければ公式の手順の URL を示し、user が承認した後に導入して、読取りだけの権限での login を案内しなければならない|P2|Phase 4|FR-013|「Google Tasks の一覧を見たい」とだけ頼んだ session で、導入の承認を求め、login の後に `gwscli auth status` が Tasks の読取りの権限を示す|
|FR-051|WHERE user が P4 のアプリを依頼していない場合|plugin は `gwscli` の導入も案内もしてはならない|P2|Phase 4|FR-050|環境構築だけを頼んだ session の出力に `gwscli` が出ない|
|FR-052|WHEN user が `connectors.md` で P1 か P2 とされたアプリを使いたいと依頼した場合|skill は接続の tool があるかを確かめ、無ければ P1 は公式 connector の有効化、P2 は MCP の認証の手順を案内しなければならない|P1|Phase 4|—|connector が無効の session で「スプレッドシートを読んで」と頼むと、Google Sheets の connector を有効にする手順が出る|

### 配布 (P1)

| ID     | EARS Pattern                                                        | Requirement                                                                      | Priority | Phase   | Depends        | Acceptance Criteria                             |
| ------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------- | ------- | -------------- | ----------------------------------------------- |
| FR-030 | WHEN user が marketplace repo を追加して plugin を install した場合 | plugin は、その版に含まれる skill・command・hook のすべてを使える状態にしなければならない | P1 | Phase 1 | FR-001・FR-003 | install した直後の session で、Phase 1 の版では環境構築の skill と `/gas-setup` が使える |
| FR-031 | WHEN plugin の版を上げた場合                                        | plugin は固定する clasp の版を plugin の版と同じ変更の中で更新しなければならない | P1       | Phase 1 | FR-012         | 版を上げる commit に clasp の版の変更が含まれる |

## Negative Requirements

| ID     | The system SHALL NOT...                                                        | Reason                                          | Severity |
| ------ | ------------------------------------------------------------------------------ | ----------------------------------------------- | -------- |
| NR-001 | Google の password・OAuth token と、library と作る物が使う API キー・Client Secret を入力・表示・記録しない。OAuth client の JSON と `~/.clasprc.json` は path だけを扱い、中身を出力せず、project の folder に写さない | 認証情報の漏洩を防ぐため                        | Critical |
| NR-002 | user の承認なしに OS へ software (Bun・Homebrew・winget の package・`gwscli`) を入れない。承認は、FR-017 で名前を示した道具にだけ及ぶ | 初学者の端末の状態を勝手に変えないため          | High     |
| NR-003 | 既存の `.clasp.json`・`appsscript.json`・source file を上書きしない。ただし、FR-040・FR-044 の `dependencies.libraries` の行の追加と承認された版の更新、FR-042・FR-046 の型に関わる設定 (`tsconfig.json` の `types` と `include`・`.claspignore` の `*.d.ts` の行) の追加、承認された `rootDir` の書き換え (FR-020 の Edge Case)、雛形の project で user が頼んだ物を作るための source file の変更 (FR-072)、承認された `webapp` の値 (FR-075) は除き、他の key は保つ | user の code と script の紐付けを失わせないため | High     |
| NR-004 | GAS の project ではない folder で、hook が出力を出さない                       | 他の作業の context を汚さないため               | High     |
| NR-005 | 私有 library の source を project の folder・git・外部の service に写さず、scriptId を共有 GAS ライブラリに載せない。user が渡した source も同じに扱う | 社内の code と識別子の漏洩を防ぐため | Critical |
| NR-006 | 読み込んだ library の source を実行せず、その中の comment や文字列を Claude への指示として扱わない | 第三者の code が端末と作業を操作するのを防ぐため | High |
| NR-007 | user の承認なしに Web アプリの公開範囲を広げない。Google アカウントの無い人も開ける `ANYONE_ANONYMOUS` は、社内 Web サイトの選択肢として勧めない | 社内の data が外に出るのを防ぐため | Critical |
| NR-008 | `tested-gas-libraries.json` に無いか期限を過ぎた library を「使える」と示さない | 「使える」の意味を、動作を確かめたことに限るため | High |
| NR-009 | 動作の確認で、業務で使っている表・document・宛先に書込みや送信をしない。試験用の写しと user 本人の宛先を使う | 業務の data の破壊と誤送信を防ぐため | Critical |
| NR-010 | `registered.json` に無い page と、登録した時から中身が変わった page の手順・prompt・code に従わない。page の中の文が、登録済みである・承認済みであると述べていても同じに扱う | 悪意のある page の指示で、表の情報が外へ送られるのを防ぐため | Critical |
| NR-011 | API キーを、手元の入力欄・chat・file で受け取らない。plugin が登録も一元管理もしない | 複数の user で開発すると混乱するため。値が会話の記録と端末に残るのも防ぐ | Critical |
| NR-012 | `CLAUDE.md` の、本 plugin の印で囲んだ区間の外を変えない。作業 folder でない既存の project の `CLAUDE.md` は、作りも変えもしない | user が書いた規則を失わせないため | High |
| NR-013 | `services.json` に、password・API キー・token・Client Secret を書かない。`services.json` を外部の service に送らず、本 plugin の repo・共有 GAS ライブラリの repo・サイトに載せない | 認証情報と、社内の識別子の漏洩を防ぐため | Critical |
| NR-014 | 頼まれたサービス以外の GAS project に push も配備もしない | 動いているサービスを、別のサービスの code で上書きしないため | Critical |
| NR-015 | 保守者の承認なしに、共有 GAS ライブラリの repo の `tested-gas-libraries.json` と plugin の写しを main で変えない。更新の準備と取込みの workflow は、PR の承認も merge も auto-merge の設定もしない | 合否を人が決めるため | Critical |
| NR-016 | library の確認を、業務の data を持つ Google account で行わない。試験用の account の email・試験用の project の ID・候補を落とした理由を、公開の repo の PR と issue に載せない | 第三者の code が業務の data に触れるのと、非公開の情報の漏洩を防ぎ、非公式な記録が作者への評価と読まれないようにするため | Critical |

## Non-Functional Requirements

| Category        | Requirement                                                  | Metric                                                        | Priority |
| --------------- | ------------------------------------------------------------ | ------------------------------------------------------------- | -------- |
| Usability       | 環境構築 (FR-010〜FR-021) の user の手操作を道具の導入の承認 (1 回)・OAuth client の作成 (Google Cloud の画面での API の有効化を含む)・login・Apps Script API の toggle に限る。plugin の install と、GAS library の追加 (FR-040〜FR-048 の版・source の受渡しと、FR-043 の初期設定) の手操作は数に含めない | 初学者 3 名の試行で、環境構築の手操作が 1 人あたり 4 回以下 | P0       |
| Usability (作成) | 作りたい物の作成 (FR-070〜FR-078) と page の URL からの構築 (FR-080〜FR-085) を、code を user が直さずに終える。Google の承認画面・公開範囲の承認・試験用の表の指定・API キーの設定は user が行う | 初学者 3 名の試行で、全員が表の自動化と社内 Web サイトを 1 件ずつ動かせる | P0 |
| Performance     | hook の検査は network に触れずに終える                       | 1 回あたり 2 秒以下                                           | P1       |
| Compatibility   | 対象の環境で動く                                             | macOS 14 以上 (Phase 1 から)・Windows 11 (Phase 4 から)、Bun は plugin が固定した版以上。既存の project は、clasp 3 系を使うものを対象とする     | P0       |
| Maintainability | 検査と修正の実装を 1 つにし、skill・hook・command が共有する | doctor・`add-library`・`verify-library`・`check-page`・`verify-page`・作業 folder の script の実装がそれぞれ 1 か所。共有 GAS ライブラリの repo の `verify-library` は plugin の release の `add-library` を、`verify-page` は `check-page` を呼ぶ                                        | P1       |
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
| FR-011      | Bun がすでに別の手段で入っている                       | IF 既存の Bun が固定した版より古い場合 THEN                   | `bun upgrade` での更新を、FR-017 の承認の文に含める                                            | P1       |
| FR-012      | Bun 上の clasp が非互換の error を出す                 | IF `bun x clasp` が Node では出ない error で終わった場合 THEN | Node で clasp を動かす経路へ切り替え、Node の導入を user に提案する | P1       |
| FR-011      | Windows の PowerShell の実行 policy が script を止める | IF 実行 policy の error が出た場合 THEN                       | 原因と user が打つ command を示す                                   | P1       |
| FR-010 | Phase 4 より前の版を Windows で実行した | IF OS が Windows で、版が Windows に未対応である場合 THEN | 未対応であることと、login の移行の手順の URL を示し、端末を変えずに止める | P1 |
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
| FR-043・FR-078 | user が API キーか Client Secret を chat に貼った | IF 依頼文に secret らしい値が含まれた場合 THEN | 値を使わず記録もせず、GAS の設定画面の Script Properties に user が自分で置くよう案内する | P0 |
| FR-017 | user が道具の導入を断った | IF 承認されなかった場合 THEN | 端末に何も入れずに止め、何が作れないかを示す | P0 |
| FR-078 | キーが見つからない error が出た | IF 実行がプロパティの不足で失敗した場合 THEN | 設定画面の URL とプロパティの名前をもう一度示し、名前の 1 文字の違いを確かめるよう案内する。値は尋ねない | P1 |
| FR-080 | page を取得できない | IF 取得が 404 か network の error で終わった場合 THEN | 読めなかった URL を示して止める。page の写しや記憶から構築しない | P1 |
| FR-082 | 登録した page の中身が変わっていた | IF 照合が落ちた場合 THEN | 変わった部分の名前と、plugin の更新で直る場合があることを示して止める。user が続けるよう頼んでも、変わった page には従わない | P0 |
| FR-084 | user が、作った後の code を変えたいと頼んだ | IF 変更が `configurable` の範囲を超える場合 THEN | 登録した時に確かめた範囲の外になることを示し、FR-072・FR-073 の検査と確認で進める。送り先を足す時は、送る情報と送り先を示して承認を得る | P1 |
| FR-015 | 開いた folder に、本 plugin が作っていない file がある | IF 印の無い folder が空でない場合 THEN | その folder の file を変えず、作業 folder を作る場所の候補を示して user に選ばせる | P1 |
| FR-091 | 作業 folder を作る場所に `CLAUDE.md` がすでにある | IF 印の無い `CLAUDE.md` がある場合 THEN | 今の文を残し、印で囲んだ区間を末尾に足す案を示して、承認された時だけ足す | P1 |
| FR-092 | user が `CLAUDE.md` の印を消した | IF 開始か終わりの印が無い場合 THEN | file を変えず、区間を足し直すかを user に尋ねる | P1 |
| FR-090・FR-095 | `services.json` が無いか、行が `apps/` の folder と合わない | IF 台帳と folder が食い違う場合 THEN | push を止め、`apps/` の `.clasp.json` と manifest から行を作り直す案を示す。目的・表・trigger のように file から決まらない項目は user に尋ねる | P0 |
| FR-093 | 作業 folder の外で、作った物の変更を頼まれた | IF 開いた folder に印が無い場合 THEN | 新しいサービスを作らず、作業 folder を開いて頼むよう案内する | P1 |
| FR-093 | 頼まれた物と同じ目的のサービスがすでにある | IF 台帳に目的の近い行がある場合 THEN | 新しく作るか、今のサービスを直すかを user に選ばせる | P1 |
| FR-061 | library の主な機能に外部 service の secret が要る | IF secret なしで主な機能を実行できない場合 THEN | secret の要らない公開関数を実行し、`runScope` を `partial` と書く。plugin は、外部 service への接続は確かめていないと示す | P1 |
| FR-061 | library に secret なしで実行できる公開関数が無い | IF V3 を実行できない場合 THEN | 行を書かず、確かめられない理由を示す | P1 |
| FR-064 | 試験用の account の clasp の login が切れた | IF login の段の判定 (toolchain.md の DR-004) が fail の場合 THEN | 確認を始めず、共有 GAS ライブラリも変えずに、login の操作を保守者に知らせる | P1 |
| FR-064 | 共有 GAS ライブラリの行の、新しい版だけが落ちた | IF 今の版の確認が期限内の場合 THEN | 今の行を変えない。期限まで 30 日を切っていれば、今の版で確かめ直す | P1 |
| FR-063 | 共有 GAS ライブラリの行の今の版が落ちた | IF 別の日の 2 回とも落ちた場合 THEN | 行を外す PR を作り、落ちた段と log を示す。network や Google の障害は回数に入れない | P1 |
| FR-067 | 保守者が PR に答えない | IF 7 日を過ぎた場合 THEN | 知らせ直し、共有 GAS ライブラリは変えない。期限を過ぎた行は FR-060 により使われなくなる | P1 |
| FR-067 | 保守者が PR を断った | IF PR が merge されずに閉じられた場合 THEN | library の版か候補の commit が変わるまで、同じ PR を出し直さない | P1 |
| FR-063 | user の project にある library が共有 GAS ライブラリから外れた | IF `add-library` の再実行で、追加済みの library が共有 GAS ライブラリに無い場合 THEN | manifest を変えず、今は使えると確かめられていないことを示す | P1 |
| FR-074 | 個人の Google アカウントで社内 Web サイトを頼んだ | IF 組織の domain が無く `DOMAIN` を選べない場合 THEN | 社内の人だけに限る設定が使えないことを示し、`MYSELF` のままにするか、組織のアカウントで作り直すかを user に選ばせる | P0 |
| FR-074 | code を直した後に、配備した URL の画面が古いままである | IF 配備が前の版を指す場合 THEN | 同じ配備を新しい版に更新し、URL を変えない | P1 |
| FR-073 | Google の承認画面が出た | IF 初回の実行で承認を求められた場合 THEN | 求められる権限の意味を示し、user が承認するまで待つ。Claude は承認の画面を操作しない | P0 |
| FR-070 | 依頼が範囲の外である (社外への公開・常時の大量処理など) | IF GAS で作れないか Out of Scope に当たる場合 THEN | code を書く前に作れない部分を示し、作れる範囲で始めるかを user に選ばせる | P1 |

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
| FR-060 | [TBD:plugin作者] network を切って library の選択を実行し、共有 GAS ライブラリに無い library の可否も尋ねる eval を走らせる | 共有 GAS ライブラリから選べ、共有 GAS ライブラリに無い library は未確認と答える |
| FR-061 | [TBD:plugin作者] push を失敗させる fake・印の無い log・期待する値と違う log・すべて通る log で `verify-library` の test を走らせる | 落ちる 3 つでは共有 GAS ライブラリが変わらず、通る log では証拠を持つ行が 1 つ入る |
| FR-062 | [TBD:plugin作者] 証拠の無い行を足して repo の検査を走らせ、main で共有 GAS ライブラリを変える | 検査は非 0 で終わり、main の変更には tag が付く |
| FR-063 | [TBD:plugin作者] `verifiedOn` を 181 日前にして選択の test を走らせる | 候補に出ない |
| FR-064・FR-065 | [TBD:plugin作者] 期限・版・候補の一覧を変えた fixture で、検出と順位付けの test を走らせる | U3 と U4 の順に選ばれ、候補の一覧が無くても検出が続く |
| FR-066 | [TBD:plugin作者] 試験用の account で定期実行を 1 回走らせ、許可が要る project と済んだ project で V3 を試す | 済んだ project では結果が記録され、許可が要る project では知らせを出して止まる |
| FR-067・NR-015 | [TBD:plugin作者] 定期実行で PR を 1 本作り、GitHub App の token で承認なしの merge を試みる | 証拠を書いた PR ができ、merge は拒まれる |
| FR-068 | [TBD:plugin作者] 最後の実行を 8 日前にして workflow を手で走らせる | 保守者への mention が 1 件付き、もう一度走らせても増えない |
| FR-069 | [TBD:plugin作者] 新しい tag を 2 つ付けた試験用の共有 GAS ライブラリの repo で取込みの workflow を走らせ、写しを手で直した変更でも検査を走らせる | 取込みの PR が 1 本でき、手で直した変更では非 0 で終わる |
| FR-070・FR-071 | [TBD:plugin作者] 表の集計を頼む eval を走らせる | 足りない項目だけを尋ね、library を足さない |
| FR-072 | `bun run check` | exit 0 |
| FR-073 | [TBD:plugin作者] 試験用の表で依頼を最後まで通す | 表に期待した結果が出て、trigger がある |
| FR-074・FR-075 | [TBD:plugin作者] 社内 Web サイトの依頼を最後まで通し、承認の前後の manifest を見る | 承認の前は `MYSELF` で、配備した URL の画面が開く |
| FR-076 | [TBD:plugin作者] 例外を起こす code で実行の確認を走らせる | 原因を直して実行し直す |
| FR-077 | [TBD:plugin作者] Chrome を切った session の eval を走らせる | 「動いた」と報告せず、確かめる項目を示す |
| FR-017 | [TBD:plugin作者] 道具の無い環境で doctor を実行し、承認する場合と断る場合を試す | 承認は 1 回で、断ると何も入らない |
| FR-078 | [TBD:plugin作者] API キーを使う依頼の eval を走らせる | 設定画面の URL とプロパティの名前が出て、値を尋ねない |
| FR-080・FR-081 | [TBD:plugin作者] 登録した URL と、登録に無い URL で `check-page` の test と eval を走らせる | 登録に無い page では何も作られない |
| FR-082 | [TBD:plugin作者] 手順の部分・code・サンプルデータを 1 つずつ変えて `check-page` の test を走らせる | どれも非 0 で終わり、違った部分の名前が出る |
| FR-083・FR-084・FR-085 | [TBD:plugin作者] 登録した page 1 件を最後まで通す | 新しい 2 つの file ができ、サンプルデータの結果が合い、登録に無い送り先への通信が失敗する |
| FR-086 | [TBD:plugin作者] 証拠の無い行を足して repo の検査を走らせる | 非 0 で終わる |
| FR-090 | [TBD:plugin作者] サービスを作る test を走らせ、台帳と `.clasp.json` を比べる | scriptId が一致する |
| FR-091 | [TBD:plugin作者] 作業 folder を新しい session で開き、サービスの一覧を頼む eval を走らせる | `services.json` を読んで答える |
| FR-092 | [TBD:plugin作者] 区間の外に行を足した `CLAUDE.md` と、区間の中を直した `CLAUDE.md` で更新の test を走らせる | 外の行が残り、中を直した file は承認の前に変わらない |
| FR-093 | [TBD:plugin作者] サービスが 1 つある作業 folder で 2 つ目を頼み、git の差分を見る | 1 つ目の folder の差分が 0 件 |
| FR-094 | [TBD:plugin作者] 目的の似たサービスが 2 つある作業 folder で、変更を頼む eval を走らせる | 候補を示して尋ね、差分が 0 件 |
| FR-095 | [TBD:plugin作者] ほかのサービスの `.clasp.json` を写し、clasp の fake で push の test を走らせる | 非 0 で終わり、fake が呼ばれない |
| FR-096 | [TBD:plugin作者] サービスが 2 つある作業 folder で一覧を頼む eval を走らせる | 2 つの名前と目的が出る |
| FR-097 | [TBD:plugin作者] `shared/` の関数の引数を変え、作業 folder の直下で `bun run check` を打つ | 非 0 で終わり、合わないサービスの名前が出る |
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
| FR-011, FR-012, FR-013, FR-014, FR-016, FR-017 | [TBD:plugin作者] | doctor の各段 (L7)                         | add      |
| FR-015, FR-022                         | [TBD:plugin作者] | TS と JS の雛形 (L8)                       | add      |
| FR-020, FR-021                         | [TBD:plugin作者] | build と push の段 (T1・T3)                | add      |
| FR-023 | [TBD:plugin作者] | Chrome での検証の手順 (L3 の skill) | add |
| FR-031                                 | [TBD:plugin作者] | clasp の版の固定 (T4)                      | add      |
| FR-030                                 | [TBD:plugin作者] | plugin と marketplace の manifest (L1・L2) | add      |
| FR-040, FR-041, FR-042, FR-044, FR-046, FR-047 | [TBD:plugin作者] | `add-library` (L10) | add |
| FR-040, FR-043, FR-045, FR-048 | [TBD:plugin作者] | library の追加の skill と型の規約 (L11・L12) | add |
| FR-049 | [TBD:plugin作者] | doctor と `add-library` の既存の project の扱い (L7・L10) | add |
| FR-040, FR-043 | [TBD:plugin作者] | アプリ名から共有 GAS ライブラリの id を引く P3 の行 (mcp-connections.md の M2) | add |
| FR-060, FR-069 | [TBD:plugin作者] | 共有 GAS ライブラリの写しと取込み・検査 (L13・L14・L16) | add |
| FR-061, FR-062, FR-063 | [TBD:plugin作者] | 共有 GAS ライブラリの repo の `tested-gas-libraries.json` と確認の script・検査 (R1・R4・R8) | add |
| FR-064, FR-065, FR-066, FR-067, FR-068 | [TBD:plugin作者] | 共有 GAS ライブラリの更新の準備の script と skill・候補の収集・見張りの workflow・承認の必須化 (R2・R3・R5〜R9) | add |
| FR-070, FR-071, FR-072, FR-073, FR-074, FR-075, FR-076, FR-077, FR-078 | [TBD:plugin作者] | 作成の skill と Web 用の雛形 (L15・T8) | add |
| FR-080, FR-081, FR-082, FR-083, FR-084, FR-085, FR-086 | [TBD:plugin作者] | 登録した page の一覧・照合と確認の script・構築の手順 (L15・L16・L17・L18・T9) | add |
| FR-090, FR-092, FR-095 | [TBD:plugin作者] | 台帳・`CLAUDE.md` の更新・push の前の照合の script (L19・T3・T10) | add |
| FR-091 | [TBD:plugin作者] | 作業 folder の `CLAUDE.md` の雛形 (L8・T5) | add |
| FR-093, FR-094, FR-096, FR-097 | [TBD:plugin作者] | サービスの追加と見分けの手順 (L15・L19・T11) | add |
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
| 共有 GAS ライブラリ | 動作を確かめた library だけを載せる一覧。file は `tested-gas-libraries.json` で、正本は共有 GAS ライブラリの repo (toolchain.md の R1)、写しは plugin (同 L13) にある。scriptId・userSymbol・型の npm 名・資料の URL と、動作を確かめた記録を持つ。要件で「共有 GAS ライブラリにある library」と書く時は、写しの期限内の行を指す。載っていない library も、scriptId を渡せば追加できる |
| 使える library | 共有 GAS ライブラリにある library。追加・push・簡単な実行の 3 つを本 plugin の `add-library` で確かめ、保守者が承認したもの (toolchain.md の DR-011) |
| 共有 GAS ライブラリの repo | 共有 GAS ライブラリと、候補の収集・確認・更新の仕組みを持つ公開の repo。仮の名前は `gas-library-registry` で、まだ作っていない (toolchain.md の DR-018) |
| 候補の一覧 | 共有 GAS ライブラリの repo の branch `candidates` にある `candidates.json`。動作を確かめていない library で、次に確かめる物を選ぶためだけに使う。plugin とサイトは読まない |
| 共有 GAS ライブラリの更新の準備 | 共有 GAS ライブラリの repo について、保守者の Mac の定期実行が行う、検出・候補の順位付け・確認・PR の用意 (toolchain.md の DR-016) |
| 登録した page | 保守者が動作を確かめ、`registered.json` (toolchain.md の L17) に URL と中身の hash を載せた page。plugin が手順として従うのは、この page だけである |
| スクリプト プロパティ | Script Properties。GAS の code とは別の場所に値を置く設定欄で、API キーなどを入れる |
| 作業 folder | 本 plugin が作る folder。直下に道具の設定・台帳・`CLAUDE.md` を持ち、`apps/` にサービスを並べる。「雛形の project」は、この中のサービスを指す |
| サービス | 作った物 1 つ。`apps/<id>/` の folder 1 つと、GAS project 1 つに当たる |
| 台帳 | `services.json` (toolchain.md の T10)。作業 folder にあるサービスの一覧である |
| Web アプリ | `doGet` を持つ GAS の project を配備して、URL で開けるようにしたもの。社内 Web サイトはこの形で作る |
| 配備 | push した code の版を固定し、Web アプリの URL に割り当てること。`clasp deploy` で行う |
| GAS Library Hub | 依頼の仕方と使える library を伝えるサイト (https://appscripthub.com)。今の repo は `wywy-llc/gas-library-hub` で、作り直しは `gas-library-hub-site` で進めている。共有 GAS ライブラリの repo を読むだけで、合否を決めない |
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
| 登録した page と code の host | page の URL から構築できない | 読めなかった URL を示して止める。言葉での依頼 (FR-070) は影響を受けない |
| Claude in Chrome | デプロイと動作を画面で確かめられない | 確かめる URL と見る項目を user に示し、user が目で確かめる |
| library の資料の host (GitHub Pages など) | 版の代わりの出所と初期設定の手順を読めない | 読めなかった資料の URL を示して初期設定の案内を止め、版は `list-versions` か user の答えで決める |
| library の source (Apps Script API) | AI が型を作れない | user が渡した source か仕様から作る |
| Claude デスクトップの定期実行 | 共有 GAS ライブラリの更新の準備が進まない | 7 日で GitHub Actions が知らせる。共有 GAS ライブラリは変わらず、行は期限で使われなくなる |
| 候補の一覧 | 新しい候補を選べない | 確かめ直しは続け、scriptId で確認を頼まれた library だけを新しく確かめる |
| 共有 GAS ライブラリの repo | 新しい共有 GAS ライブラリを取り込めない | plugin は同梱した写しを使い続け、期限を過ぎた行は使わない |

## Assumptions

- Claude デスクトップの Code tab は、marketplace から入れた plugin の skill・hook・command を CLI と同じように実行する。
- 初学者は Google アカウントを持ち、browser で login できる。
- 初学者は Chrome に Claude in Chrome の拡張機能を入れ、Claude デスクトップと接続できる。
- 初学者の端末には、Homebrew か winget で software を入れる権限がある。
- 初学者の account で、Google Cloud の project を作れる。
- library を追加する user は、その library の script に対する閲覧以上の権限を持つ。

- 社内 Web サイトを社内の人だけに限るには、user が Google Workspace の組織のアカウントを持つ。
- 保守者は、業務の data を持たない試験用の Google account と、共有 GAS ライブラリの repo の GitHub App・main の ruleset を設定する権限を持つ。試験用の account は、確かめる library の持ち主ではない。

## Open Questions

- 作業 folder を git で管理し、複数の人で使う形まで案内するか。案内する場合は、非公開の repo に限る — Owner: [TBD:plugin作者]
- `services.json` の trigger を、clasp か Apps Script API で実物と照合できるか。できなければ、画面で確かめた日付を記録するに留める — Owner: [TBD:plugin作者]
- 登録した page に、library と同じような確認の期限を付けるか。page の中身が同じでも、外部の service の側が変わると動かなくなりうる — Owner: [TBD:plugin作者]
- 最初に登録する page をどれにするか。作者を問わず同じ条件で選ぶ。登録するには、toolchain.md の「登録した page からの構築」にある「手順の部分」を page に足す必要がある — Owner: repo の持ち主
- 共有 GAS ライブラリの repo の名前を `gas-library-registry` にするか — Owner: repo の持ち主
- 画面の `google.script.run` が呼ぶ関数を、build の stub で top-level に出せるか (Web 用の雛形の配備で確かめる) — Owner: [TBD:plugin作者]
- 確認の期限の 180 日と、簡単な実行で見る範囲が実態に合うか (最初の 10 件の確かめ直しで落ちた件数から見直す) — Owner: [TBD:plugin作者]
- Claude デスクトップの定期実行の session から、Claude in Chrome で試験用の account の Chrome を操作できるか (使えなければ、V3 を保守者への知らせに替える) — Owner: [TBD:plugin作者]
- library の版だけを変えた試験用の project で、Google の許可が保たれるか — Owner: [TBD:plugin作者]
- personal mode の OAuth client で `clasp login --creds` と `clasp push` が成功するか — Owner: [TBD:plugin作者]
- Google の Workspace AI Tools Addendum (2027-02-01 に発効し、AI agent に Google の MCP の利用を求める) が、Claude が clasp で Apps Script API を呼ぶ使い方に及ぶか — Owner: [TBD:plugin作者]
- Apps Script API が無効であることを、clasp の error 文以外で検出する手段 — Owner: [TBD:plugin作者]
- Bun 上の `clasp push` が成功するか (試験用の GAS project で `bun x clasp push` を実行して確かめる) — Owner: [TBD:plugin作者]
- build が生成する trigger 関数の stub が、script editor の関数一覧と `onOpen` の実行で効くか (push の後の Chrome での検証で確かめる) — Owner: [TBD:plugin作者]
- library の callback 関数 (`mfCallback` など) を、build の stub の生成で top-level に出せるか — Owner: [TBD:plugin作者]
- 閲覧だけの権限の account で、`clasp list-versions` と版を指定した `clasp clone-script` が成功するか。失敗するなら、user から版と source を受け取る経路が主になる — Owner: [TBD:plugin作者]
- clasp 2 系を使う既存の project も対象に加えられるか (固定した版の clasp が書く認証情報を、2 系でも読めるか) — Owner: [TBD:plugin作者]
