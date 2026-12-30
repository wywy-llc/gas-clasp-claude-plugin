# gas-clasp

Google Apps Script (GAS) を、日本語の依頼から動く所まで届ける Claude Code の plugin である。使う道具は Bun と clasp で、plugin が承認を得てから用意する。

対応する環境は macOS 14 以上である。Windows には、まだ対応していない。

## 入れ方

Claude Code で次の 2 つを順に打つ。

```text
/plugin marketplace add wywy-llc/gas-clasp-claude-plugin
/plugin install gas-clasp@wywy-gas
```

## 使い方

作りたい物を日本語で頼む。環境が足りなければ、先に環境構築が始まる。環境構築だけを行う時は `/gas-setup` を打つ。

|頼み方の例|起きること|
|-|-|
|「毎朝、売上の表を集計して自分にメールしたい」|足りない点を尋ね、スプレッドシートと GAS を作って動かし、結果を確かめる|
|「在庫を検索できる社内 Web サイトを作って」|画面を作り、開ける人の範囲の承認を得てから URL を出す|
|「『売上の集計メール』の宛先を変えて」|今あるサービスを台帳から選び、直してもう一度動かす|
|「今あるサービスを教えて」|作った物の名前・目的・URL・定期実行を示す|
|「この scriptId のライブラリを入れて」|版を選んで追加し、型を作る|
|「この page のとおりに作って: `<URL>`」|plugin に登録した page なら同じ物を作る。登録に無い page の手順には従わない|

GAS とは別に、スプレッドシート・Slack・Notion などの中身を Claude に直接読ませたい時は、「スプレッドシートを読んで」のように頼むと接続を案内する。対応するアプリと経路は [connectors.md](plugins/gas-clasp/connectors.md) にある。

作った物は 1 つの作業 folder にまとまる。API キーは、本人が GAS の設定画面で入れる。plugin は値を受け取らない。

環境構築で本人が行う操作は、次の 4 つである。

1. 道具を入れることの承認
2. 自分専用の OAuth client の作成と、API の有効化
3. Google への login
4. Apps Script API を使う設定

## login の移行

clasp に付属の OAuth client は、2027-03-01 に使えなくなる。それまでに、自分の OAuth client で login し直す。Windows では、次の手順を手で行う。

1. [Google Cloud の「個人用」の設定の画面](https://console.cloud.google.com/auth/overview/personal)を、GAS を作る Google アカウントで開き、種類が「デスクトップ アプリ」の OAuth client を作る。
2. 同じ project で、Google Apps Script API・Google Drive API・Service Usage API を有効にする。
3. client の JSON を download する。JSON には秘密の値が入るので、project の folder に置かず、人に渡さない。
4. `clasp login --creds <JSON の path>` を打ち、browser で許可する。
5. `clasp show-authorized-user --json` の `clientType` が `user-provided` であることを確かめる。

macOS では、`/gas-setup` が同じ手順を案内する。

## 開発

```sh
bun install
bun run check
claude --plugin-dir plugins/gas-clasp
```

- 要件は [plugin-spec.md](docs/requirements/feature-gas-clasp-plugin/features/plugin-spec.md)、構成は [toolchain.md](docs/design/toolchain.md) にある。
- 固定する道具の版は `plugins/gas-clasp/src/shared/versions.ts` にある。変える時は、同じ commit で `plugin.json` の `version` を上げる。
