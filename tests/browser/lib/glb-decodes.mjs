/** run の間に GLB (base64 の先頭が glTF のマジック) を復号した回数。復号は atob の呼び出しとして数える (#171)。 */
export async function glbDecodes(page, run) {
  await page.evaluate(countDecodes);
  await run();
  return page.evaluate(() => window.glbDecodes);
}
/** 数え直しの始まり。ページを読み込み直す操作を数えるときは、`page.addInitScript(countDecodes)` で先に入れる。 */
export function countDecodes() {
  if (!window.realAtob) {
    window.realAtob = window.atob;
    window.atob = data => { if (String(data).startsWith('Z2xURg')) window.glbDecodes++; return window.realAtob(data); };
  }
  window.glbDecodes = 0;
}
