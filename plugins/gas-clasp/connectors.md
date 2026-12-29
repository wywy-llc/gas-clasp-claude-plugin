# アプリへの接続の経路

アプリごとの接続の方法の一覧である。skill `gas-clasp:connecting-apps` と README は、この表を読む。同じ一覧をほかの file に書かない。

|アプリ|経路|使うもの|手順|
|-|-|-|-|
|Google スプレッドシート|P1|connector「Google Sheets」|[connector の一覧](https://claude.ai/customize/connectors) で選んで接続し、自分の Google アカウントで sign-in する|
|Google ドキュメント|P1|connector「Google Docs」|同上|
|Google スライド|P1|connector「Google Slides」|同上|
|Google ドライブ|P1|connector「Google Drive」|同上|
|Slack|P1|connector「Slack」|[connector の一覧](https://claude.ai/customize/connectors) で選んで接続し、自分の Slack アカウントで sign-in する|
|Notion|P1|connector「Notion」|[connector の一覧](https://claude.ai/customize/connectors) で選んで接続し、自分の Notion アカウントで sign-in する|
|Google Chat|P4|`gwscli` の `chat`|[Google の公式の手順](https://developers.google.com/workspace/guides/workspace-cli)|
|Google Tasks|P4|`gwscli` の `tasks`|同上|
|Google の連絡先|P4|`gwscli` の `people`|同上|

- P1: claude.ai の公式 connector。組織の契約では、管理者が組織に追加するまで一覧に出ないことがある。
- P2: plugin に同梱する remote MCP。いまは 0 件である。
- P3: GAS library。動作を確かめて `libraries/tested-gas-libraries.json` に載った library だけを、その `id` で書く。いまは 0 件である。
- P4: Google 公式の Workspace CLI (`gwscli`)。頼まれた時だけ入れる。
