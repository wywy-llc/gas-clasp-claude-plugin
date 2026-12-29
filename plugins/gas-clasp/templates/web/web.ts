const TITLE = "{{title}}";

/** Web アプリの URL を開いた時に、画面を返す。 */
export function doGet(): GoogleAppsScript.HTML.HtmlOutput {
  return HtmlService.createHtmlOutputFromFile("index")
    .setTitle(TITLE)
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}

/** 画面が google.script.run で呼ぶ関数。main.ts で export した関数だけを呼べる。 */
export function loadPage(): { readonly title: string; readonly loadedAt: string } {
  return { title: TITLE, loadedAt: new Date().toISOString() };
}
