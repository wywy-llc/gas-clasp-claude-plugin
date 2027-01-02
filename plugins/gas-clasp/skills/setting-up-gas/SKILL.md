---
name: setting-up-gas
description: Google Apps Script (GAS) と clasp を使う環境を検査し、足りない所を直して clasp push が成功する所まで進める。user が GAS の環境構築を頼んだ時、clasp の login や push が失敗した時、GAS の物を作ろうとして環境が揃っていない時に使う。作りたい物の依頼そのものは building-gas-app が受け、環境が足りない時に本 skill を使う。Triggers: GAS の環境構築, GAS を始めたい, clasp を入れて, clasp login, clasp push が失敗, Apps Script API を有効にする, OAuth client の移行, gas-setup.
---

# GAS の環境構築

`doctor` が 6 段 (Bun・clasp・login・Apps Script API・project・build) を順に検査し、足りない段を直す。Claude は、doctor が出す文を本人に伝え、答えを引数にして打ち直す。道具の導入・login・file の作成を、doctor を通さずに行わない。承認と照合が飛ばされるためである。

使う人は GAS にもプログラムにも詳しくない。段の名前や path でなく、何をするのかを平易な言葉で伝える。

## 起動

```sh
sh "${CLAUDE_PLUGIN_ROOT}/bin/bootstrap.sh" doctor [引数]
```

- 今の folder から作業 folder を探す。別の場所に作る時と、別の場所の作業 folder を使う時は、どの回にも `--workspace <path>` を付ける。
- login は本人が browser で許可するまで待つので、Bash の timeout を 600000 にする。
- `pass`・`fail`・`skip` の行が段の結果である。`fail` があれば exit 1 になる。`note` の行は、変えなかった file や承認の文を示す。
- 検査だけを頼まれた時は `--check` を付ける。端末も file も変わらない。

## 進め方

fail が無くなるまで、次の表に従って打ち直す。pass した段は変わらないので、途中からやり直してよい。

|doctor の出力|Claude がすること|次に付ける引数|
|-|-|-|
|承認の文 (「次の道具をこの Mac に入れる」)|文を省かずに本人に示し、入れてよいかを 1 回だけ尋ねる。断られたら何も打たずに止め、環境が無いので GAS を作れないことを伝える|`--approve-tools`|
|作業 folder を作る場所が決まらない|候補を示して選んでもらう|`--workspace <path>`|
|login の fail と、OAuth client を作る手順|手順を示し、保存した JSON の path を尋ねる。中身は読まず、貼られても使わない|`--creds <path>`|
|`wait login`|browser で許可するよう伝えて待つ||
|Apps Script API が無効|設定の URL と、押す toggle の名前を示し、終わったと言われるまで待つ|(同じ引数で打ち直す)|
|サービスがまだ無い|作りたい物を聞いていれば、それに合う `--id` (英小文字の kebab-case)・`--name` (日本語の名前)・`--purpose` (誰に何をするかの 1 文) を決める。新しく作るか、今ある GAS を取り込むかが依頼から分からない時だけ尋ねる|`--new --type sheets` (表と結び付けない時は `standalone`) か `--clone <scriptId か URL>`|
|登録した page から作る前の検査|表と GAS は後の `build-page` が作るので、どの回にも `--for-page` を付け、サービスを作らない|`--for-page`|
|`rootDir` が違う|書き換えてよいかを尋ねる|`--approve-root-dir`|
|取り込んだ GAS をまだ push していない|同じ code を書き戻してよいかを尋ねる|`--approve-push`|
|`CLAUDE.md` の区間が書き換えられている|差分を示し、替えてよいかを尋ねる|`--approve-claude-md`|
|`CLAUDE.md` に印が無い|末尾に足してよいかを尋ねる|`--append-claude-md`|
|管理者が禁じている|管理者に頼む内容を示して止まる||

「既存の GAS project なので」と出た folder では、道具と build の設定を変えない。Bun・login・Apps Script API の 3 段だけで終える。

## 画面での確認

`pass push` が出たら、push した code が GAS で動くことを画面で確かめる。Claude in Chrome の tool が見つかる時は、次の順に行う。

1. `pass push` の行にある画面の URL を、本人の Chrome で開く。
2. file の `main.gs` を選び、関数の一覧に `checkSetup` があることを読む。取り込んだ GAS には `checkSetup` が無いので、取り込んだ関数があることだけを読む。
3. `checkSetup` を実行し、実行 log に `gas-clasp: ` で始まる行が出たことを読む。

- Google の sign-in か許可の画面が出たら、入力も承認もせずに本人に頼み、終わってから続ける。
- Chrome に接続できない時は、接続の手順 (Claude in Chrome の拡張機能を入れ、Claude と接続する) を示し、本人が見る URL と項目 (`checkSetup` の実行と、log の行) を伝える。この時は「動いた」と言わない。

## 終わり方

入れた道具と版 (「入っている道具」の行)・作業 folder の場所・画面で確かめた結果を伝える。作りたい物を頼まれていたら、環境構築で終わらせずに skill `gas-clasp:building-gas-app` で続きを進める。

## してはならないこと

- password・OAuth client の JSON の中身・token・API キーを、読まない・表示しない・記録しない。`~/.clasprc.json` を開かない。
- Google の login と許可の画面を、本人の代わりに操作しない。
- 承認されていない道具を入れない。doctor が示していない道具が要る時は、改めて承認を求める。
- `clasp` を直接打って push しない。push 先の照合が飛ばされるためである。
