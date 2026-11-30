// #313: ブラウザテストが Chrome の download のバースト制限 (最初の download から 1 秒以内の 11 件目を捨てる) に
// かからないよう待つ判定。ブラウザを使わずに境界を確かめる。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countDownload, downloadBurstWait, DOWNLOAD_BURST_MARGIN } from './browser/lib/download.mjs';

/** 時刻 `times` に download を受け取った後の状態。 */
function after(times) { return times.reduce((state, at) => countDownload(state, at), { start: 0, count: 0 }); }
const ten = Array.from({ length: 10 }, (_, i) => 1000 + i * 30); // 1000ms から 30ms おきに 10 件

test('up to the tenth download in a window goes out without waiting', () => {
  assert.equal(downloadBurstWait({ start: 0, count: 0 }, 5), 0);
  const nine = after(ten.slice(0, 9));
  assert.deepEqual(nine, { start: 1000, count: 9 });
  assert.equal(downloadBurstWait(nine, 1280), 0, 'the tenth');
});

test('the eleventh within a second of the first waits for the rest of the window', () => {
  const state = after(ten);
  assert.deepEqual(state, { start: 1000, count: 10 });
  assert.equal(downloadBurstWait(state, 1300), 700 + DOWNLOAD_BURST_MARGIN);
  assert.equal(downloadBurstWait(state, 2000), DOWNLOAD_BURST_MARGIN, 'exactly a second later is still inside the window');
});

test('the eleventh after the window has passed goes out and opens a new window', () => {
  const state = after(ten);
  assert.equal(downloadBurstWait(state, 2000 + DOWNLOAD_BURST_MARGIN + 1), 0);
  assert.deepEqual(countDownload(state, 2200), { start: 2200, count: 1 });
  const second = after([...ten, 2200, ...Array.from({ length: 9 }, (_, i) => 2210 + i * 10)]);
  assert.deepEqual(second, { start: 2200, count: 10 });
  assert.equal(downloadBurstWait(second, 2400), 800 + DOWNLOAD_BURST_MARGIN, 'the new window counts from its own first download');
});

test('a slow series never resets before it reaches the limit, as in Blink', () => {
  // 10 件に達するまでは窓を開き直さない。1 件目から 1 秒を過ぎて 10 件に達したら、11 件目は待たずに出る。
  const slow = after(Array.from({ length: 10 }, (_, i) => i * 500));
  assert.deepEqual(slow, { start: 0, count: 10 });
  assert.equal(downloadBurstWait(slow, 4600), 0);
});
