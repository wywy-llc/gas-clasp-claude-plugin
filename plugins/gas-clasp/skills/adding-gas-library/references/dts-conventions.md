# 型の規約

`types/gas-libraries/<名前>.d.ts` には型だけを書く。1 つの library に 1 file とし、file 名は英小文字の kebab-case にする。

```ts
declare namespace GoogleAppsScript {
  namespace Libraries {
    /**
     * 何をする library かを 1 文で書く。
     * @scriptId <libraryId>
     * @version 8
     */
    namespace CompanyLib {
      interface Invoice {
        readonly id: string;
        readonly total: number;
      }
      /** 請求書を 1 件読む。無ければ null。 */
      function findInvoice(id: string): Invoice | null;
      function readId(sheet: GoogleAppsScript.Spreadsheet.Sheet, row?: number): string;
      /** source から戻り値を決められない。 */
      function callApi(path: string): unknown;
    }
  }
}
```

- top-level に `import` と `export` を書かない。書くと file が module になり、名前の宣言が効かなくなる。
- `@scriptId` と `@version` を必ず書く。script が、対応する library と古い型を見分けるためである。
- 末尾が `_` の関数と変数は除く。library の外から呼べないためである。ほかの公開関数は 1 つも省かない。
- JSDoc の型は `@types/google-apps-script` の名前に直す。`SpreadsheetApp.Sheet` は `GoogleAppsScript.Spreadsheet.Sheet`、`UrlFetchApp.HTTPResponse` は `GoogleAppsScript.URL_Fetch.HTTPResponse` である。
- 関数が返す独自の object は、`class` でなく `interface` で書く。
- JSDoc を鵜呑みにしない。引数を省けるかと、`null` を返す場合があるかを実装で確かめる。
- source から決められない型は `unknown` とし、推測で埋めない。
- library 自身の `appsscript.json` が `developmentMode: true` の library に依存していれば、動作が予告なく変わりうることを本人に示す。
