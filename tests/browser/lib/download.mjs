// ブラウザテストで download を受け取る共通の入口 (#313)。
//
// Chromium (Blink) は 1 つのフレームで、最初の download から 1 秒以内の 11 件目以降を黙って捨てる
// (`LocalFrame::ShouldThrottleDownload` とみている。挙動は実測で確かめた)。例外も console の警告も
// CDP の Page.downloadWillBegin も出ないので、テストは download を 20 秒待って期限切れになる。
// 実測 (Playwright 同梱 Chromium と Chrome 158 stable): 1 ページでボタン → `<a download>.click()` を
// 1 件ずつ受け取りながら続けると `1:ok@62ms … 10:ok@352ms 11:NONE (2.5 秒待っても来ない) 12:ok`。
// CI の速い run では test:practice の `projectWithoutWebgl` の 11 回目の書き出しが 1 秒に収まり、時々落ちていた。
//
// 製品の利用者が 1 秒に 11 回書き出すことは無いので、製品は変えずテスト側で窓が明けるまで待つ。
// 待ちが入るのは同じページで 1 秒に 10 件を超えるときだけで、1 回あたり高々 1 秒余り。
// この待ちを消すと、上の CI の失敗が戻る。タイムアウトの延長や再試行では直らない (捨てられた download は来ない)。

/** 1 つの窓で通す件数 (Blink の kBurstDownloadLimit)。 */
export const DOWNLOAD_BURST_LIMIT = 10;
/** 窓の長さ (ms)。 */
export const DOWNLOAD_BURST_WINDOW = 1000;
/** ブラウザとテストの時刻のずれ・判定の境界に対する余裕 (ms)。 */
export const DOWNLOAD_BURST_MARGIN = 100;

/**
 * @typedef {{ start: number, count: number }} DownloadBurstState
 * start: 窓の最初の download をテストが受け取った時刻 (ブラウザ側の時刻の上限)。count: 窓の件数。
 */

/**
 * 次の download を出す前に待つ時間 (ms)。0 なら待たない。
 * 窓の件数が上限に達していて、窓の開始から 1 秒 (+ 余裕) 経っていなければ、その残りを返す。
 * @param {DownloadBurstState} state
 * @param {number} now
 */
export function downloadBurstWait(state, now) {
  if (state.count < DOWNLOAD_BURST_LIMIT) return 0;
  return Math.max(0, state.start + DOWNLOAD_BURST_WINDOW + DOWNLOAD_BURST_MARGIN - now);
}

/**
 * download を 1 件受け取ったときの窓の数え方 (Blink と同じ)。件数が 0 なら窓を開く。
 * 上限に達していて 1 秒を過ぎていれば窓を開き直す。それ以外は件数を足す。
 * @param {DownloadBurstState} state
 * @param {number} now
 * @returns {DownloadBurstState}
 */
export function countDownload(state, now) {
  if (state.count === 0 || (state.count >= DOWNLOAD_BURST_LIMIT && now - state.start > DOWNLOAD_BURST_WINDOW)) return { start: now, count: 1 };
  return { start: state.start, count: state.count + 1 };
}

/** @type {WeakMap<object, DownloadBurstState>} */
const states = new WeakMap();

/**
 * ページの download を数え始める (何度呼んでもよい)。
 * 制限はフレームごとだが、ページ単位で数える (多めに数えるので、待ちを短く見積もらない)。
 * ページで最初の download より前に呼ぶ: このモジュールの入口を通せば、そうなる。
 * @param {import('playwright').Page} page
 */
export function trackDownloads(page) {
  if (states.has(page)) return states.get(page);
  const initial = { start: 0, count: 0 };
  states.set(page, initial);
  page.on('download', () => states.set(page, countDownload(states.get(page), performance.now())));
  return initial;
}

/** 失敗の記録に載せる、今の窓の件数と開始からの経過 (ms)。 */
export function downloadBurst(page) {
  const state = states.get(page);
  return state ? { count: state.count, sinceStart: state.count ? performance.now() - state.start : null } : null;
}

/**
 * download を出す操作の直前に呼ぶ。窓が明けるまで待つ。
 * download を待たない (来ないことを確かめる・数えるだけの) 操作もここを通す。
 * @param {import('playwright').Page} page
 */
export async function beforeDownload(page) {
  trackDownloads(page);
  const wait = downloadBurstWait(states.get(page), performance.now());
  if (wait > 0) await page.waitForTimeout(wait);
}

/**
 * `trigger` で出した download を受け取る。
 * @param {import('playwright').Page} page
 * @param {() => Promise<unknown>} trigger
 * @returns {Promise<import('playwright').Download>}
 */
export async function receiveDownload(page, trigger) {
  await beforeDownload(page);
  const [download] = await Promise.all([page.waitForEvent('download'), trigger()]);
  return download;
}

/**
 * download の中身を JSON として読む。
 * @param {import('playwright').Download} download
 */
export async function readJsonDownload(download) {
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString());
}
