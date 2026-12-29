# gas-clasp plugin の repo

- 要件の正本は `docs/requirements/feature-gas-clasp-plugin/features/plugin-spec.md`、構成の正本は `docs/design/toolchain.md` である。
- 検査は `bun run check` (Biome・型検査・版とデータの検査・test)。整形は `bun run format`。
- plugin は利用者の端末で `bun install` をせずに動く。`plugins/gas-clasp/src` から npm の package を import しない。
- `plugins/gas-clasp/templates/workspace/tools` は作業 folder に写る script で、plugin の `src` も同じ file を import する。同じ処理を 2 か所に書かない。
- 雛形・`add-library`・固定する clasp の版を変えたら、`plugins/gas-clasp/.claude-plugin/plugin.json` の `version` を上げる。利用者の作業 folder は、版が上がった時だけ更新されるためである。
- test は clasp を fake に替える。Google に接続する test を書かない。
- 人に見せる文は、何が足りないかと次の操作を日本語で書く。認証情報は path だけを扱い、中身を出力しない。
