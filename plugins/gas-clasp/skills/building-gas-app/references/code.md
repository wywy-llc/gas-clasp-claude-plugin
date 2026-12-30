# code の規約

## 形

- `src/main.ts` で export した関数だけが、GAS の関数の一覧・trigger・`google.script.run` から呼べる。export するのは関数だけにし、関数の名前を文字列で渡す所 (menu・trigger) と綴りを揃える。
- GAS の service を呼ぶ関数と、計算だけの関数を分ける。計算だけの関数は `bun test` で確かめられる。
- npm の package を使ってよいのは、GAS に無い機能 (`fetch`・`Buffer`・DOM など) を使わないものだけである。
- GAS には `fetch`・`setTimeout`・`URL`・`structuredClone`・`TextEncoder` が無い。通信は `UrlFetchApp`、待ちは `Utilities.sleep` で書く。
- GAS は `??=` などの ES2021 以降の構文を push の時に拒む。TypeScript のサービスでは build が変換する。変換しない JavaScript のサービスと `src/original/` では、ES2020 までの構文で書く。
- class の `#名前` と `static {}` は使わない。GAS の editor が保存や表示で error を出すことがある。
- `SpreadsheetApp` などの戻り値と `JSON.parse` の結果は `unknown` として受け、使う前に形を確かめる。

## 表の読み書き

- 範囲は `getValues`・`setValues` で 1 回にまとめる。cell ごとの読み書きは、行が増えると 6 分の上限を超える。
- 列は見出しの名前で探す。無い見出しは、名前を示した error にする。
- 空の表・見出しだけの表・途中の空行で落ちないようにする。
- 行を消すか書き換える処理では、先に元の sheet を複製して残す。
- 同時に動くと壊れる処理は `LockService.getDocumentLock()` で 1 つずつにする。表と結び付かない GAS では `getScriptLock()` を使う。
- 外から来た文字列を cell に書く時、先頭が `=`・`+`・`-`・`@` なら数式として動く。先頭に `'` を付ける。

## 権限

`appsscript.json` の `oauthScopes` に、使う権限だけを書く。書かないと GAS が広い権限を求めることがあり、本人の許可の画面が分かりにくくなる。

|使うもの|scope (先頭に `https://www.googleapis.com/auth/` を付ける)|
|-|-|
|結び付いたスプレッドシートだけ|`spreadsheets.currentonly`|
|id で開くほかのスプレッドシート|`spreadsheets`|
|menu・sidebar・dialog|`script.container.ui`|
|外部への通信|`script.external_request`|
|メールの送信|`script.send_mail`|
|trigger の作成|`script.scriptapp`|
|実行した人の email|`userinfo.email`|

外部と通信する時は、送り先の URL を `urlFetchWhitelist` に書く (`https://` で始め、host の後に `/` を付ける)。送る情報と送り先を、code を書く前に本人に示す。

`oauthScopes` か `urlFetchWhitelist` を変えた後の最初の実行では、許可の画面がもう一度出る。

## API キー

`PropertiesService.getScriptProperties().getProperty("<名前>")` で読む。無い時は、名前と設定画面を示す error にする。値を log・cell・error の文に出さない。

## trigger

trigger は、作る関数を 1 つ用意して設定する。何度実行しても 1 つになるよう、同じ関数の trigger を消してから作る。

```ts
export function installTrigger(): void {
  for (const trigger of ScriptApp.getProjectTriggers()) {
    if (trigger.getHandlerFunction() === "sendDailySales") ScriptApp.deleteTrigger(trigger);
  }
  ScriptApp.newTrigger("sendDailySales").timeBased().everyDays(1).atHour(8).create();
}
```

- 時刻は 1 時間の幅で動く。「8 時台」と伝える。時刻は `appsscript.json` の `timeZone` に従う。
- trigger は、設定した人の権限で動く。その人が異動や退職をすると止まることを伝える。
- 人がいない時に動くので、`SpreadsheetApp.getUi()` を使わない。

## 時間のかかる処理

1 回の実行は 6 分で止まる。超えうる処理では、どこまで終えたかを `PropertiesService` か表に残し、もう一度実行すると続きから進むようにする。外部の API が 429 か 5xx を返した時だけ、間を空けて 3 回までやり直す。
