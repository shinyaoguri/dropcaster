// Exercise the shipped UI (not a replacement harness) through both viewer entries.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { launchArgs } from './lib/launch.mjs';
import { venueFixture } from '../fixtures/venue-glb.mjs';
import { countDecodes, glbDecodes } from './lib/glb-decodes.mjs';
import { beforeDownload, downloadBurst, readJsonDownload, receiveDownload } from './lib/download.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const artifactDir = process.env.PRACTICE_ARTIFACT_DIR;
const entryButton = '#open-windows-btn, #mapping-btn';
const observedRequests = new WeakMap();
if (artifactDir) await mkdir(artifactDir, { recursive: true });
// LAN の http://<IP>:<port> (secure context でない、#170) を、ループバックでない名前を 127.0.0.1 へ向けて作る。作品のコードの固定 (#197) に使う。
const INSECURE_HOST = 'insecure.test';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: launchArgs({ args: ['--enable-unsafe-swiftshader'], hostRules: [`MAP ${INSECURE_HOST} 127.0.0.1`] }) });
function sketchHtml(width = 640, color = '#dc9030', webgl = false, delay = 0) {
  return `<!doctype html><body><script>
    let frame; window.createCanvas = () => {
      cancelAnimationFrame(frame); document.querySelector('canvas')?.remove();
      const c = document.createElement('canvas'); c.width=${width};c.height=${width * 9 / 16};document.body.append(c);
      const x=c.getContext('${webgl ? 'webgl' : '2d'}');window.gl=${webgl ? 'x' : 'null'};
      function draw(){${webgl ? 'x.clearColor(0,1,0,1);x.clear(x.COLOR_BUFFER_BIT);'
        : `x.fillStyle='${color}';x.fillRect(0,0,c.width,c.height);x.fillStyle='#2262ad';for(let i=0;i<8;i++)x.fillRect(i*c.width/8,0,c.width/16,c.height);`}
        frame=requestAnimationFrame(draw)}draw();
    };addEventListener('load',()=>setTimeout(createCanvas,${delay}));
  </script>`;
}
const catalog = [
  { id: 'a', title: 'Striped wall', path: 'sketches/a/index.html' },
  { id: 'b', title: 'Blue srcdoc', path: '', srcdoc: sketchHtml(1280, '#33c4ec') },
  { id: 'w', title: 'WebGL', path: 'sketches/w/index.html' },
].map(s => ({ description: '', type: 'html', tags: [], interactiveElements: [], lastModified: '2026-11-11', ...s }));
async function setup(context, base, route = '/a', observePreview = true) {
  await context.route('**/sketches.json', r => r.fulfill({ json: catalog }));
  await context.route('**/sketches/a/index.html', r => r.fulfill({ contentType: 'text/html', body: sketchHtml() }));
  await context.route('**/sketches/w/index.html', r => r.fulfill({ contentType: 'text/html', body: sketchHtml(320, '', true, 100) }));
  const page = await context.newPage(); page.setDefaultTimeout(20000);
  const requests = []; page.on('request', r => requests.push(r.url()));
  await page.goto(base.url + route); await page.waitForSelector(entryButton);
  assert.ok(!requests.some(url => /three(?:\.js|\.module|_addons)|PracticePanel/.test(url)), '3D dependencies are lazy');
  observedRequests.set(page, requests);
  await observeControllers(page, base, observePreview);
  return page;
}
async function observeControllers(page, base, observePreview = true) {
  // Observe real controller/renderer instances through prototype instrumentation only in the test.
  await page.evaluate(async ({ moduleBase, observePreview }) => {
    const { WindowController } = await import(`${moduleBase}/components/WindowController.ts`);
    const acquire = WindowController.prototype.acquireStreamConsumer;
    WindowController.prototype.acquireStreamConsumer = function (...args) { window.practiceWC = this; return acquire.apply(this, args); };
    if (!observePreview) return;
    const { ProjectionPreview } = await import(`${moduleBase}/practice/ProjectionPreview.ts`);
    const setState = ProjectionPreview.prototype.setState;
    ProjectionPreview.prototype.setState = function (...args) { window.practicePreview = this; return setState.apply(this, args); };
  }, { moduleBase: base.modules, observePreview });
}
async function start(page, width = 640) {
  await page.locator(entryButton).click(); await page.locator('#preview-tab').click();
  await page.waitForSelector('#dc-practice-canvas');
  assert.equal(await page.locator('#dc-practice-venue,#practice-venue-tools,#practice-projector-form').count(),0,'3D is preview-only');
  await page.waitForFunction(w => document.querySelector('#source-video')?.videoWidth === w && window.practicePreview?.diagnostics().memory.textures > 0, width);
  await page.waitForFunction(() => !document.querySelector('#dc-practice-status')?.textContent.includes('Preparing'));
}
/** × は確認ダイアログを開くだけなので、閉じるには「閉じる」まで押す。 */
async function closeEditor(page) {
  await page.locator('#practice-stop').click();
  await page.locator('#practice-stop-confirm-btn').click();
}
async function change(page, selector, value) { await page.locator(selector).fill(String(value)); await page.locator(selector).press('Tab'); }
/** 左端のアクティビティバーでツールカラムに `name` のパネルを出す。選択中で開いていれば押さない (押すと畳むため)。 */
/**
 * 1 行の入力欄のキャレットを端へ動かす。Playwright は macOS の Home / End を、キャレットを動かさないスクロールに
 * 割り当てるので、行の端へ動く Cmd+←/→ を使う。
 */
async function moveCaret(input, edge) {
  const [start, end] = process.platform === 'darwin' ? ['Meta+ArrowLeft', 'Meta+ArrowRight'] : ['Home', 'End'];
  await input.press(edge === 'start' ? start : end);
}

async function showPanel(page, name) {
  const button = page.locator(`#dc-activity-${name}`);
  if (await button.getAttribute('aria-selected') !== 'true' || await button.getAttribute('aria-expanded') === 'false') await button.click();
  await page.locator(`#dc-tool-panel-${name}`).waitFor();
}
async function activePanel(page) { return page.locator('.dc-activity-btn[aria-selected="true"]').getAttribute('data-tool-panel'); }
async function projectControls(page) { await showPanel(page, 'project'); await page.locator('#dc-practice-project').waitFor(); }
/** プロジェクトパネルで操作し、終わったら元のパネルへ戻す。 */
async function inProjectPanel(page, run) {
  const previous = await activePanel(page);
  await projectControls(page);
  try { return await run(); } finally { await showPanel(page, previous); }
}
/**
 * 書き出しの download が来なかったとき (CI でだけ再現する)、どこで途切れたかを失敗に残す。
 * - 押下と離しの的・書き出しの <a download> の click が呼ばれたか (ページ側)
 * - Chrome が download を始めたか (CDP の Page.downloadWillBegin と、その frameId が主フレームか)
 */
const exportTraces = new WeakMap();
async function exportTrace(page) {
  let trace = exportTraces.get(page);
  if (!trace) {
    const cdp = await page.context().newCDPSession(page), begun = [];
    await cdp.send('Page.enable');
    cdp.on('Page.downloadWillBegin', e => begun.push({ at: Date.now(), frameId: e.frameId, name: e.suggestedFilename }));
    trace = { cdp, begun }; exportTraces.set(page, trace);
  }
  await page.evaluate(() => {
    if (window.__exportTrace) { window.__exportTrace.length = 0; return; }
    const log = window.__exportTrace = [], push = m => { log.push(`${Math.round(performance.now())} ${m}`); if (log.length > 40) log.shift(); };
    const describe = t => t instanceof Element ? `${t.tagName.toLowerCase()}${t.id ? '#' + t.id : ''}${t.closest('button')?.id ? ' in #' + t.closest('button').id : ''}` : String(t);
    for (const type of ['pointerdown', 'pointerup', 'click']) addEventListener(type, e => { if (e.isTrusted) push(`${type} ${describe(e.target)} @${Math.round(e.clientX)},${Math.round(e.clientY)}`); }, true);
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (...args) { if (this.download) push(`a.click download=${this.download}`); return click.apply(this, args); };
  });
  const sinceDownloads = trace.begun.length;
  return {
    async report(selector) {
      const { frameTree } = await trace.cdp.send('Page.getFrameTree');
      const pageSide = await page.evaluate(selector => {
        const button = document.querySelector(selector), box = button?.getBoundingClientRect();
        const hit = box && document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return { events: window.__exportTrace?.splice(0), button: box && { box: [box.x, box.y, box.width, box.height].map(Math.round), disabled: button.disabled, hit: hit?.id || hit?.tagName },
          active: document.activeElement?.id || document.activeElement?.tagName, status: document.querySelector('#dc-practice-status')?.textContent };
      }, selector);
      return { ...pageSide, mainFrameId: frameTree.frame.id, chromeDownloads: trace.begun.slice(sinceDownloads), burst: downloadBurst(page) };
    },
  };
}
async function exportProject(page, selector = '#practice-export') {
  return inProjectPanel(page, async () => {
    const trace = await exportTrace(page);
    let download;
    try { download = await receiveDownload(page, () => page.locator(selector).click()); } catch (error) {
      throw new Error(`${error.message}\nexport trace: ${JSON.stringify(await trace.report(selector).catch(e => String(e)))}`, { cause: error });
    }
    return readJsonDownload(download);
  });
}
async function importProject(page, value) {
  await inProjectPanel(page, async () => {
    await page.locator('#practice-project-file').setInputFiles({ name: 'project.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) });
    // 取り込みは検証だけで確定する。3D を読み込み済みなら、会場の作り直しが終わるまで待つ (#169)。
    await page.waitForFunction(() => !document.querySelector('#dc-practice-status').textContent.includes('Loading venue')
      && !document.querySelector('.dc-practice-panel[aria-busy="true"]'));
  });
}
// #198: 固定文言に置き換えた失敗でも、元の例外が console に残ることを確かめる。context ごとに全ページの出力を集める。
const consoleLines = new WeakMap();
async function logged(page, pattern, count = 1) {
  const lines = consoleLines.get(page.context()), hits = () => lines.filter(line => pattern.test(line)).length;
  for (let i = 0; i < 50 && hits() < count; i++) await page.waitForTimeout(100);
  assert.ok(hits() >= count, `console keeps the original error ${pattern} (${hits()}/${count})\n${lines.join('\n')}`);
}
function observeConsole(context) {
  const lines = []; consoleLines.set(context, lines);
  context.on('page', page => page.on('console', message => lines.push(message.text())));
}
/** 状態欄は平常時は読み上げ専用で、1px に畳んだ親に切り取られている。文字の中央がその要素に当たることで、画面に出ていることを確かめる。 */
async function statusShown(page) {
  return page.evaluate(() => {
    const status = document.querySelector('#dc-practice-status'), box = status.getBoundingClientRect();
    return box.width > 0 && document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) === status;
  });
}
async function snapshot(page, name) { if (artifactDir) await page.screenshot({ path: resolve(artifactDir, name + '.png') }); }
async function state(page) { return page.evaluate(() => structuredClone(window.practiceWC.events.state.get())); }
async function workspace(page, base) {
  const isSlideshow = new URL(page.url()).pathname.endsWith('/slideshow');
  if (isSlideshow) await page.locator('#play-pause-btn').click();
  assert.equal(await page.locator('#practice-btn').count(), 0, 'one mapping entry');
  assert.equal(await page.locator(entryButton).locator('svg g rect').count(), 4, 'four mapping corners in both entry icons');
  await page.evaluate(() => {
    window.webglAttempts = 0; window.originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      if (/webgl/.test(type)) { window.webglAttempts++; return null; }
      return window.originalGetContext.call(this, type, ...args);
    };
  });
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  // マッピング・出力・確認のパネルを行き来するだけでは 3D を読み込まない (ADR 0012)。
  assert.equal(await activePanel(page), 'mappings', 'the editor opens on mappings');
  await showPanel(page, 'check'); await showPanel(page, 'outputs');
  assert.equal(await page.locator('#mapping-tab').getAttribute('aria-selected'), 'true');
  await page.locator('#add-output-btn').click(); await showPanel(page, 'mappings'); await page.locator('#add-mapping-btn').click();
  await showPanel(page, 'outputs');
  assert.equal(page.context().pages().length, 1, 'entering and adding outputs never opens a popup');
  assert.equal(await page.evaluate(() => window.webglAttempts), 0, '2D does not initialize WebGL');
  assert.ok(!observedRequests.get(page).some(url => /three(?:\.js|\.module|_addons)|PracticePanel/.test(url)), '2D does not load Three');
  assert.equal(await page.locator('#dc-practice-canvas').count(), 0);
  await page.evaluate(() => { window.workspaceTrack = document.querySelector('#source-video').srcObject.getVideoTracks()[0]; });
  const popupPromise = page.waitForEvent('popup'); await page.locator('#outputs-list .open-btn').first().click();
  const popup = await popupPromise;
  await popup.waitForFunction(() => [...document.querySelectorAll('video')].some(v => v.videoWidth === 640));
  await popup.close(); await page.waitForTimeout(1200);
  assert.equal(await page.locator('#dc-inline-editor').isVisible(), true);
  assert.equal(await page.evaluate(() => window.workspaceTrack.readyState), 'live');
  const nextPopup = page.waitForEvent('popup'); await page.locator('#outputs-list .open-btn').first().click();
  const output = await nextPopup;
  await output.waitForFunction(() => [...document.querySelectorAll('video')].some(v => v.videoWidth === 640));
  await closeEditor(page);
  assert.equal(await page.locator('#dc-inline-editor').isHidden(), true);
  assert.equal(await page.evaluate(() => window.workspaceTrack.readyState), 'live');
  const width = isSlideshow ? 1280 : 640;
  if (isSlideshow) await page.locator('#next-btn').click();
  await output.waitForFunction(w => [...document.querySelectorAll('video')].some(v => v.videoWidth === w && v.srcObject.getVideoTracks()[0].readyState === 'live'), width);
  await page.locator(entryButton).click();
  await page.waitForFunction(w => document.querySelector('#source-video')?.videoWidth === w, width);
  assert.equal(page.context().pages().length, 2, 'reopening editor does not open another output');
  await output.close(); await page.waitForTimeout(1200);
  assert.equal(await page.locator('#dc-inline-editor').isVisible(), true);
  await page.evaluate(() => { HTMLCanvasElement.prototype.getContext = window.originalGetContext; });
  await observeControllers(page, base);
  const sourceBox = await page.locator('.source-column').boundingBox();
  let releasePanel, panelRequested;
  const pendingRequest = new Promise(resolve => { panelRequested = resolve; });
  await page.route('**/practice/PracticePanel.ts', async route => {
    panelRequested(); await new Promise(resolve => { releasePanel = resolve; }); await route.continue();
  });
  await page.locator('#preview-tab').click(); await pendingRequest;
  await page.locator('#mapping-tab').click(); releasePanel();
  await page.waitForSelector('#dc-practice-canvas', { state: 'attached' });
  assert.equal(await page.locator('#mapping-tab').getAttribute('aria-selected'), 'true', 'late 3D load preserves the selected tab');
  assert.equal(await page.locator('#dc-practice-canvas').isVisible(), false);
  await page.locator('#preview-tab').click(); await page.waitForSelector('#dc-practice-canvas');
  await page.waitForFunction(() => window.practicePreview?.diagnostics().memory.textures > 0);
  assert.equal(await page.locator('#preview-stage #dc-practice-canvas').count(), 1);
  assert.equal(await page.locator('.source-column #dc-practice-canvas').count(), 0);
  assert.equal((await page.locator('.source-column').boundingBox()).height, sourceBox.height);
  await page.locator('#practice-audience').click();
  await page.evaluate(() => {
    const preview = window.practicePreview;
    window.renderCount = 0; const render = preview.render.bind(preview);
    preview.render = () => { window.renderCount++; render(); };
  });
  await page.locator('#mapping-tab').click();
  const paused = await page.evaluate(() => window.renderCount);
  const camera = await page.evaluate(() => window.practicePreview.observer.position.toArray());
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.renderCount), paused, 'hidden preview stops rendering');
  const before = await state(page);
  await page.locator('#output-stage [data-corner]').first().click(); await page.keyboard.press('ArrowRight');
  assert.notDeepEqual((await state(page)).mappings, before.mappings, 'mapping still edits after visiting 3D');
  const edited = await state(page);
  await page.locator('#mapping-tab').focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#layout-tab').getAttribute('aria-selected'), 'true');
  await page.keyboard.press('End');
  assert.equal(await page.locator('#preview-tab').getAttribute('aria-selected'), 'true');
  assert.deepEqual(await state(page), edited, 'tab navigation never nudges mappings');
  await page.waitForFunction(n => window.renderCount > n, paused);
  assert.deepEqual(await page.evaluate(() => window.practicePreview.observer.position.toArray()), camera, 'tab changes preserve the observer');
  assert.equal(await page.locator('.dc-tab-pane.is-active').count(), 1);
  await page.evaluate(async modules => (await import(`${modules}/i18n/index.ts`)).setLang('ja'), base.modules);
  assert.equal(await page.locator('#outputs-list .open-btn').first().innerText(), '開く');
  await snapshot(page, `${base.name}-workspace${isSlideshow ? '-slideshow' : ''}-desktop-ja`);
  await page.setViewportSize({ width:900, height:800 });
  await snapshot(page, `${base.name}-workspace${isSlideshow ? '-slideshow' : ''}-narrow-ja`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.evaluate(() => { window.finalTrack = document.querySelector('#source-video').srcObject.getVideoTracks()[0]; });
  await closeEditor(page);
  assert.equal(await page.evaluate(() => window.finalTrack.readyState), 'ended');
}
async function lifecycle(page, base) {
  await start(page); assert.equal(page.context().pages().length, 1, 'practice needs no popup');
  const initial = await state(page);
  await page.evaluate(() => { window.firstPreview = window.practicePreview; window.firstTrack = document.querySelector('#source-video').srcObject.getVideoTracks()[0]; });
  const initialBackground = await page.locator('.dc-practice-background').getAttribute('src');
  const matrix = await page.evaluate(() => window.practicePreview.diagnostics().projectorMatrix);
  await page.locator('#practice-audience').click();
  const box = await page.locator('#dc-practice-canvas').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 30, { steps: 5 }); await page.mouse.up();
  await page.mouse.wheel(0, -100);
  assert.deepEqual(await page.evaluate(() => window.practicePreview.diagnostics().projectorMatrix), matrix);
  assert.equal(await page.locator('.dc-practice-background').getAttribute('src'), initialBackground, 'observer cannot move fixed background');
  assert.deepEqual(await state(page), initial, 'observer cannot alter mappings');
  const calibrated = await exportProject(page); calibrated.venue.projectors[0].position[0] = 1.25; calibrated.venue.projectors[0].lensShift[0] = .12; await importProject(page, calibrated);
  assert.notEqual(await page.locator('.dc-practice-background').getAttribute('src'), initialBackground, 'optics update the fixed background');
  await page.locator('#mapping-tab').click();
  await page.locator('#add-mapping-btn').click();
  const beforeEdit = await state(page);
  const handles = page.locator('#output-stage [data-corner]');
  await handles.first().click(); await page.keyboard.press('ArrowRight');
  assert.notDeepEqual((await state(page)).mappings[0].quad, beforeEdit.mappings[0].quad);
  const crop = await page.locator('#selection-box [data-handle="nw"]').boundingBox();
  await page.mouse.move(crop.x + crop.width / 2, crop.y + crop.height / 2); await page.mouse.down();
  await page.mouse.move(crop.x + 30, crop.y + 20, { steps: 3 }); await page.mouse.up();
  assert.ok((await state(page)).mappings[0].source.x > 0, 'existing crop handles still edit the source');
  const beforeMask = await page.evaluate(() => { const p=window.practicePreview; p.render(); return [...p.compositor.readPixels()].reduce((a,b)=>a+b,0); });
  await page.locator('#add-mask-btn').click();
  const stage = await page.locator('#output-stage .dc-canvas-host').boundingBox();
  for (const [x,y] of [[.35,.35],[.65,.35],[.5,.65]]) await page.mouse.click(stage.x + stage.width*x, stage.y + stage.height*y);
  await page.keyboard.press('Enter');
  const mask = (await state(page)).mappings.find(m => m.kind === 'mask');
  assert.equal(mask.points.length, 3); assert.ok(!mask.drafting);
  const afterMask = await page.evaluate(() => { const p=window.practicePreview; p.render(); return [...p.compositor.readPixels()].reduce((a,b)=>a+b,0); });
  assert.ok(afterMask < beforeMask, 'existing mask editing updates the real GPU composite');
  await page.evaluate(async base => (await import(`${base}/i18n/index.ts`)).setLang('ja'), base.modules);
  assert.equal(await page.locator('#practice-stop').getAttribute('aria-label'), '編集を閉じる');
  // 見出し行はパネル名と編集履歴だけ。閉じるはアクティビティバーの下端にある (#215)。
  assert.deepEqual(await page.locator('.tool-column > .column-header').evaluate(h => [...h.children].map(e => e.id || e.className)), ['dc-tool-panel-title', 'dc-history'], 'panel title, then history');
  assert.equal(await page.locator('.dc-activity-bar-footer #practice-stop').count(), 1, 'close sits at the bottom of the activity bar');
  await showPanel(page, 'preview3d'); await snapshot(page, base.name + '-desktop-ja');
  await page.setViewportSize({ width: 900, height: 800 }); await snapshot(page, base.name + '-narrow-ja');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.setViewportSize({ width: 1440, height: 900 }); await showPanel(page, 'outputs');
  const popupPromise = page.waitForEvent('popup'); await page.locator('#outputs-list .open-btn').first().click(); const popup = await popupPromise;
  await popup.waitForFunction(() => [...document.querySelectorAll('video')].some(v => v.videoWidth === 640));
  assert.equal(await popup.locator('.dc-practice-background, #dc-practice-canvas').count(), 0, 'editor background never appears in real output');
  await popup.close(); await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => window.firstTrack.readyState), 'live', 'closing last output preserves practice');
  const popupPromise2 = page.waitForEvent('popup'); await page.locator('#outputs-list .open-btn').first().click(); const popup2 = await popupPromise2;
  await closeEditor(page);
  assert.equal(await page.locator('#dc-inline-editor').isHidden(), true);
  assert.deepEqual(await page.evaluate(() => ({ track: window.firstTrack.readyState, disposed: window.firstPreview.diagnostics().disposed })), { track: 'live', disposed: true });
  await popup2.close(); await page.waitForFunction(() => window.firstTrack.readyState === 'ended');
  assert.equal(await page.locator('#dc-inline-editor').isHidden(), true);
  for (let i = 0; i < 3; i++) {
    await start(page);
    assert.equal(await page.evaluate(() => window.practicePreview.projector.position.x), 1.25);
    await page.evaluate(() => { window.lastTrack = document.querySelector('#source-video').srcObject.getVideoTracks()[0]; window.lastPreview = window.practicePreview; });
    await closeEditor(page);
    assert.deepEqual(await page.evaluate(() => ({ track: window.lastTrack.readyState, disposed: window.lastPreview.diagnostics().disposed })), { track: 'ended', disposed: true });
  }
}
async function projects(page, base) {
  await start(page); await projectControls(page); await change(page, '#practice-project-name', 'Tour wall');
  const authored = await exportProject(page); authored.venue.projectors[0].verticalFovDegrees = 50; authored.venue.projectors[0].lensShift[1] = -.07;
  authored.assets = [{id:'wall-glb',name:'wall.glb',mimeType:'model/gltf-binary',data:Buffer.from(venueFixture()).toString('base64')}];
  authored.venue.scene = {...authored.venue.scene,kind:'glb',assetId:'wall-glb'}; await importProject(page,authored);
  assert.equal(await page.locator('#practice-dimensions').textContent(), 'Venue size: 6.00 × 4.00 × 0.00 m');
  assert.equal(await page.evaluate(() => window.practicePreview.diagnostics().venueTriangles), 2);
  await page.evaluate(() => {
    const p = window.practicePreview;
    window.importedMaterials = [];
    p.scene.traverse(o => { if (o.isMesh && o.material.uniforms?.baseMap) window.importedMaterials.push(o.material); });
  });
  assert.equal(await page.evaluate(() => window.importedMaterials.length), 1, 'embedded image reaches the venue shader');
  assert.deepEqual(await page.evaluate(() => window.importedMaterials[0].uniforms.baseColor.value.toArray()), [0.7, 0.8, 0.9]);
  const measured = await exportProject(page); measured.venue.scene.scale[0] = 2; await importProject(page, measured);
  await projectControls(page); await page.locator('#practice-save').click();
  await page.waitForFunction(() => document.querySelector('#practice-saved-projects').options.length === 1);
  const saved = await exportProject(page); assert.equal(saved.assets.length, 1); assert.equal(saved.venue.scene.scale[0], 2);
  await page.locator('#practice-duplicate').click(); await page.waitForFunction(() => document.querySelector('#practice-saved-projects').options.length === 2);
  const baseline = await exportProject(page);
  for (const bad of [ { ...baseline, schemaVersion: 99 },
    { ...baseline, assets: [] }, { ...baseline, show: { ...baseline.show, contentIds: ['missing'] } },
    { ...baseline, assets: [{ ...baseline.assets[0], data: Buffer.from('broken').toString('base64') }] } ]) {
    await importProject(page, bad);
    assert.equal(await page.locator('#dc-practice-status').evaluate(e => e.classList.contains('is-error')), true);
    assert.deepEqual(await exportProject(page), baseline, 'failed import cannot mutate project');
  }
  // 検証を通った GLB は取り込みを確定する。3D で会場を作れなくても取り消さず、3D の失敗として理由を知らせる (#169、ADR 0010)。
  const emptyModel = structuredClone(baseline); emptyModel.assets[0].data = Buffer.from(venueFixture(d => { d.scenes[0].nodes = []; })).toString('base64'); await importProject(page, emptyModel);
  // 取り込みの直後は、拒否 (プロジェクトを変えない) の文言と区別できるよう、確定したことと理由を両方出す。再試行では理由だけ。
  const unbuildable = async committed => {
    await page.waitForSelector('#practice-retry:not([hidden])');
    const text = await page.locator('#dc-practice-status').textContent();
    assert.match(text, /300,000 triangles/);
    if (committed) assert.match(text, /^Loaded, but the venue cannot be shown in 3D\./); else assert.doesNotMatch(text, /Loaded/);
    assert.equal(await page.locator('#dc-practice-status').evaluate(e => e.classList.contains('is-error')), true);
  };
  await unbuildable(true);
  assert.equal(await page.locator('#mapping-tab').getAttribute('aria-selected'), 'true', '2D editing continues');
  assert.equal((await exportProject(page)).assets[0].data, emptyModel.assets[0].data, 'a validated import is kept when only the 3D build fails');
  await page.locator('#practice-retry').click(); await unbuildable(false); // 再試行しても同じ会場は作れない
  // 取り込み前に戻すと、3D を裏で読み込み直して元の会場に戻る。再試行だけが残ることはない。
  await projectControls(page); await page.locator('#practice-undo-import').click();
  const restored = await exportProject(page);
  assert.deepEqual(restored.assets, baseline.assets); assert.deepEqual(restored.venue.scene, baseline.venue.scene);
  await page.locator('.dc-practice-background').waitFor({ state: 'attached' });
  assert.equal(await page.locator('#practice-retry').isHidden(), true, 'undo leaves no stale retry');
  await page.locator('#preview-tab').click(); await page.waitForSelector('#dc-practice-canvas');
  await page.waitForFunction(() => document.querySelector('#practice-dimensions')?.textContent === 'Venue size: 12.00 × 4.00 × 0.00 m');
  const legacy = baseline.venue.layout; legacy.mappings[0].name = 'Legacy loaded';
  await importProject(page, legacy); assert.equal((await state(page)).mappings[0].name, 'Legacy loaded');
  await page.locator('#practice-undo-import').click(); await page.waitForFunction(() => document.querySelector('#practice-project-name').value === 'Tour wall');
  assert.equal((await exportProject(page)).assets[0].data, saved.assets[0].data);
  await importProject(page, saved);
  await page.evaluate(() => { window.previousWC = window.practiceWC; });
  await page.locator('#practice-open-content').click();
  await page.waitForURL('**/project'); await page.waitForSelector('#dc-practice-canvas', { state: 'attached' });
  await page.locator('#preview-tab').click();
  await page.waitForFunction(() => window.practicePreview?.projector.fov === 50);
  await page.waitForFunction(() => window.practiceWC !== window.previousWC);
  assert.equal(page.context().pages().length, 1, 'opening project does not open outputs');
  assert.equal((await exportProject(page)).assets[0].data, saved.assets[0].data);
  await projectControls(page); // 開き直した編集は「マッピング」から始まる
  await snapshot(page, base.name + '-glb');
  const missing = structuredClone(saved); missing.content[0].ref = 'missing-local-sketch';
  await importProject(page, missing);
  await page.evaluate(() => { window.previousWC = window.practiceWC; });
  await page.locator('#practice-open-content').click();
  await page.waitForFunction(() => document.querySelector('#dc-practice-status').textContent.includes('unavailable here'));
  assert.equal(await page.evaluate(() => window.practiceWC === window.previousWC), true, 'unavailable content keeps the working view');
  assert.equal(await statusShown(page), true, 'the unavailable-content notice is on screen, not only announced');
  await logged(page, /Missing local sketch/);
  await importProject(page, saved);
  // #198: 下書きを読み出せないときは、作品を取得できないときとは別の案内にし、作業中の画面を保つ。
  await page.evaluate(() => { window.realTransaction = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (...args) { if (args[1] !== 'readwrite') throw new DOMException('test draft read', 'InvalidStateError'); return window.realTransaction.apply(this, args); }; });
  await page.locator('#practice-open-content').click();
  await page.waitForFunction(() => document.querySelector('#dc-practice-status').textContent.includes('could not be read'));
  assert.doesNotMatch(await page.locator('#dc-practice-status').textContent(), /unavailable here/, 'an unreadable draft is not reported as a missing sketch');
  assert.equal(await page.evaluate(() => window.practiceWC === window.previousWC), true, 'an unreadable draft keeps the working view');
  assert.equal(await statusShown(page), true, 'the unreadable-draft notice is on screen, not only announced');
  await logged(page, /test draft read/);
  await snapshot(page, base.name + '-project-draft-unreadable');
  // 案内は MappingWorkspace の状態文の規則を通す。言語を切り替えても、元の状態文に戻らず訳し直される
  await page.evaluate(async modules => (await import(`${modules}/i18n/index.ts`)).setLang('ja'), base.modules);
  assert.match(await page.locator('#dc-practice-status').textContent(), /読み出せませんでした/, 'the notice is translated, not dropped, when the language changes');
  assert.equal(await statusShown(page), true, 'the notice stays on screen after a language change');
  await page.evaluate(async modules => (await import(`${modules}/i18n/index.ts`)).setLang('en'), base.modules);
  // 保存済みプロジェクトの読み出しの失敗は、設定の誤りとは案内しない
  await projectControls(page); await page.locator('#practice-open-project').click();
  await page.waitForFunction(() => document.querySelector('#dc-practice-status').textContent.includes('nothing was changed'));
  assert.doesNotMatch(await page.locator('#dc-practice-status').textContent(), /Invalid settings/, 'a failed read is not reported as invalid settings');
  await logged(page, /test draft read/, 2);
  await page.evaluate(() => { IDBDatabase.prototype.transaction = window.realTransaction; });
  // Browser-storage failure keeps edits/export available and reports the failure.
  await page.evaluate(() => { window.realTransaction = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (...args) { if (args[1] === 'readwrite') throw new DOMException('test quota', 'QuotaExceededError'); return window.realTransaction.apply(this, args); }; });
  await change(page, '#practice-project-name', 'Unsaved but exportable');
  await logged(page, /test quota/); // 作業中の下書きの書き込み
  await page.locator('#practice-save').click(); await page.waitForFunction(() => document.querySelector('#practice-storage').textContent.includes('Could not save'));
  await logged(page, /test quota/, 2); // 名前を付けて保存も、握った例外を残す
  assert.equal((await exportProject(page)).name, 'Unsaved but exportable');
  await page.evaluate(() => { IDBDatabase.prototype.transaction = window.realTransaction; });
  // A second browser context receives all geometry/images/optics via one package.
  const second = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', locale: 'en-US' });
  try {
    const other = await setup(second, base); await start(other); await importProject(other, saved);
    assert.equal((await exportProject(other)).assets[0].data, saved.assets[0].data);
    assert.equal(await other.locator('#practice-dimensions').textContent(), 'Venue size: 12.00 × 4.00 × 0.00 m');
  } finally { await second.close(); }
  // #198: /project を直接開いたときの案内。下書きが無い・壊れている・作品を取得できない、を分ける。
  const direct = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', locale: 'en-US' });
  try {
    observeConsole(direct);
    const other = await setup(direct, base);
    const openDirect = async draft => {
      if (draft) await other.evaluate(async ({ modules, draft }) => (await import(`${modules}/practice/projectStore.ts`)).writeProject(draft), { modules: base.modules, draft });
      await other.goto(base.url + '/project'); await other.waitForSelector('.sketch-error');
      return other.locator('.sketch-error').innerText();
    };
    const none = await openDirect();
    assert.match(none, /Could not open the saved project/); assert.match(none, /No working project is saved/);
    assert.doesNotMatch(none, /unavailable here|Could not load sketch/, 'a missing draft is not reported as a missing sketch');
    assert.equal(await other.locator('.sketch-error [data-reload]').count(), 0, 'reloading cannot create a draft');
    const broken = await openDirect({ ...saved, schemaVersion: 99 });
    assert.match(broken, /could not be read/); assert.doesNotMatch(broken, /unavailable here|Could not load sketch/, 'an invalid draft is not reported as a missing sketch');
    assert.equal(await other.locator('.sketch-error [data-reload]').count(), 1);
    await logged(other, /ProjectFormatError: version/);
    await snapshot(other, base.name + '-project-open-error');
    const gone = structuredClone(saved); gone.content[0].ref = 'missing-local-sketch';
    assert.match(await openDirect(gone), /unavailable here/, 'a missing sketch is still reported as one');
    await logged(other, /Missing local sketch/);
  } finally { await direct.close(); }
  // #198: 下書きを読み出せないときも 3D は開く。読み出し (下書きの復元・保存済み一覧) の例外を両方残す。
  // #286: 復元できなかった間は、マッピングを始めても 2D の配置を変えても自動保存しない (保存欄は error のまま)。
  // 名前を付けるような明示的な確定では書き、その後は自動保存に戻る。
  const addMapping = async other => { await other.locator('#mapping-tab').click(); await showPanel(other, 'mappings'); await other.locator('#add-mapping-btn').click(); };
  /** 2D の配置を変え、自動保存の待ち (600ms) を過ぎても書かず、保存欄が error のままであること。`read` で下書きを返す。 */
  const holdsDraft = async (other, read) => {
    await addMapping(other); await other.waitForTimeout(1500);
    assert.match(await other.locator('#practice-storage').textContent(), /Could not save/, 'the storage label keeps the restore failure');
    return read();
  };
  const unreadable = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', locale: 'en-US' });
  try {
    observeConsole(unreadable);
    await unreadable.addInitScript(() => { const real = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (...args) { if (args[1] !== 'readwrite') throw new DOMException('test restore read', 'InvalidStateError'); return real.apply(this, args); }; });
    const other = await setup(unreadable, base); await start(other);
    await logged(other, /test restore read/, 2);
    // 読み出しは止めてあるので、書き込み用のトランザクションで中身を見る。
    const stored = () => other.evaluate(() => new Promise((resolve, reject) => { const request = indexedDB.open('dropcaster.projects'); request.onsuccess = () => {
      const get = request.result.transaction('projects', 'readwrite').objectStore('projects').get('draft'); get.onsuccess = () => resolve(get.result ?? null); get.onerror = () => reject(get.error); }; }));
    assert.equal(await holdsDraft(other, stored), null, 'a failed read does not let autosave write the default project');
    await projectControls(other); await change(other, '#practice-project-name', 'Named after a failed read');
    await other.waitForFunction(() => document.querySelector('#practice-storage').textContent.includes('saved'));
    assert.equal((await stored()).name, 'Named after a failed read', 'naming the project is an explicit commit');
    await addMapping(other); await other.waitForTimeout(1500);
    assert.equal((await stored()).venue.layout.mappings.length, (await state(other)).mappings.length, 'the next layout change is autosaved again');
  } finally { await unreadable.close(); }
  const newer = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', locale: 'en-US' });
  try {
    observeConsole(newer);
    const other = await setup(newer, base), draft = { ...saved, schemaVersion: 99 };
    const read = () => other.evaluate(async modules => (await import(`${modules}/practice/projectStore.ts`)).readProject(), base.modules);
    await other.evaluate(async ({ modules, draft }) => (await import(`${modules}/practice/projectStore.ts`)).writeProject(draft), { modules: base.modules, draft });
    await start(other); await logged(other, /ProjectFormatError: version/);
    assert.deepEqual(await holdsDraft(other, read), draft, 'a draft from a newer build is not replaced by the default project');
  } finally { await newer.close(); }
  // #198: 作品を取得できた後、開く途中の失敗も黙って捨てず、案内と元の例外を残す。この後 page の作業画面は使わない。
  await page.evaluate(async modules => {
    const { SketchPageController } = await import(`${modules}/components/SketchPageController.ts`);
    SketchPageController.prototype.openProject = async () => { throw new Error('test open failure'); };
  }, base.modules);
  await page.locator('#practice-open-content').click(); await page.waitForSelector('.sketch-error');
  const opening = await page.locator('.sketch-error').innerText();
  assert.match(opening, /Could not open the saved project/); assert.match(opening, /could not be opened/);
  assert.equal(await page.locator('.sketch-error [data-reload]').count(), 1);
  await logged(page, /test open failure/);
}
// #168: 確定した変更は保存待ちのまま再読み込みで失われない (スライドショーと単独作品ページのマッピング)。
async function draftProject(page, base) { return page.evaluate(async modules => (await import(`${modules}/practice/projectStore.ts`)).readProject(), base.modules); }
async function storageSaved(page) { await page.waitForFunction(() => document.querySelector('#practice-storage').textContent.includes('saved')); }
async function reopen(page, base) { await page.waitForSelector(entryButton); await observeControllers(page, base); await start(page); await projectControls(page); }
async function slideshowDraft(page, base) {
  let answer = 'accept'; const dialogs = [];
  page.on('dialog', dialog => { dialogs.push(dialog.type()); void (answer === 'accept' ? dialog.accept() : dialog.dismiss()); });
  await start(page); await projectControls(page);
  await change(page, '#practice-project-name', 'First'); await storageSaved(page);
  await change(page, '#practice-project-name', 'Second'); await page.waitForTimeout(100);
  await page.reload(); await reopen(page, base);
  assert.equal(await page.inputValue('#practice-project-name'), 'Second', 'a committed name survives a reload 100 ms later');
  assert.deepEqual(dialogs, [], 'a finished save does not ask before leaving');
  // 確定と同じタスクで離脱すると保存中なので確認を出す。キャンセルすれば変更は残り、待てば保存済みになる。
  answer = 'dismiss'; await page.locator('#practice-project-name').click();
  try { await page.evaluate(() => { const name = document.querySelector('#practice-project-name'); name.value = 'Third'; name.dispatchEvent(new Event('change', { bubbles: true })); location.reload(); }); } catch { /* the page navigated away */ }
  assert.deepEqual(dialogs, ['beforeunload'], 'leaving in the same task as the commit asks first');
  assert.equal(await page.inputValue('#practice-project-name'), 'Third', 'cancelling keeps the edit');
  await storageSaved(page); assert.equal((await draftProject(page, base)).name, 'Third', 'staying finishes the save');
  // ドラッグ中は書き込まず、操作の終わりで 1 回だけ保存する。
  await page.locator('#mapping-tab').click(); await showPanel(page, 'mappings'); await page.locator('#add-mapping-btn').click(); await page.waitForTimeout(700); await storageSaved(page);
  await page.evaluate(() => { window.draftWrites = 0; const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...args) { window.draftWrites++; return put.apply(this, args); }; });
  const box = await page.locator('#output-stage .quad-handle[data-corner="topLeft"]').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width / 2 + i * 3, box.y + box.height / 2 + i * 2);
  assert.equal(await page.evaluate(() => window.draftWrites), 0, 'a drag does not write while it moves');
  await page.mouse.up(); await page.waitForFunction(() => window.draftWrites === 1); await storageSaved(page);
  await page.waitForTimeout(700); assert.equal(await page.evaluate(() => window.draftWrites), 1, 'the drag is saved once when it ends');
  const dragged = (await state(page)).mappings.at(-1).quad;
  // 保存済みなら新たな確認を出さない。
  answer = 'accept'; await page.reload(); await reopen(page, base);
  assert.deepEqual(dialogs, ['beforeunload'], 'a saved draft reloads without asking');
  assert.equal(await page.inputValue('#practice-project-name'), 'Third');
  assert.deepEqual((await draftProject(page, base)).venue.layout.mappings.at(-1).quad, dragged);
  // 単独作品ページは従来の離脱確認を承諾して再読み込みしても、100 ms 前の確定が残る。
  await page.goto(base.url + '/a'); await reopen(page, base);
  await change(page, '#practice-project-name', 'Fourth'); await page.waitForTimeout(100);
  await page.reload(); await reopen(page, base);
  assert.equal(await page.inputValue('#practice-project-name'), 'Fourth', 'the sketch page keeps a commit made 100 ms before reloading');
}
// #173: 101 件以上のショーも、再読み込み・書き出し・取り込み・/project で名前・会場・プロジェクタ・作品の順序・再生位置を保つ。
function largeCatalog(count) {
  // 並びが id の順と違っても保たれることを見るため、逆順に並べる。
  return Array.from({ length: count }, (_, i) => ({ id: `s${count - i}`, title: `Sketch ${count - i}`, path: `sketches/s${count - i}/index.html`,
    description: '', type: 'html', tags: [], interactiveElements: [], lastModified: '2026-11-11' }));
}
async function enterShow(page, index) {
  await page.waitForSelector(entryButton);
  await page.waitForFunction(n => document.querySelector('#current-sketch-number')?.textContent === n, String(index + 1));
  await page.locator('#play-pause-btn').click(); // 自動送りで再生位置が動かないよう止める
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  await projectControls(page);
}
async function slideshowLarge(page, base) {
  await page.context().route('**/sketches/s*/index.html', r => r.fulfill({ contentType: 'text/html', body: sketchHtml() }));
  for (const count of [100, 101, 1000]) {
    const items = largeCatalog(count), ids = items.map(s => s.id), index = count - 1, name = `Show ${count}`;
    await page.unroute('**/sketches.json'); await page.route('**/sketches.json', r => r.fulfill({ json: items }));
    await page.goto(`${base.url}/slideshow?index=${index}`); await enterShow(page, index);
    await change(page, '#practice-project-name', name); await storageSaved(page);
    const before = await draftProject(page, base);
    assert.equal(before.name, name); assert.deepEqual(before.show.contentIds, ids); assert.equal(before.show.currentIndex, index);
    await page.reload(); await enterShow(page, index);
    assert.equal(await page.inputValue('#practice-project-name'), name, `${count}: the name survives a reload`);
    await page.waitForTimeout(800); // 自動保存が走るなら、それが終わってから下書きを見る
    const after = await draftProject(page, base);
    assert.equal(after.name, name, `${count}: the draft is not saved over with defaults`);
    assert.equal(after.id, before.id); assert.equal(after.venue.id, before.venue.id);
    assert.deepEqual(after.venue.projectors, before.venue.projectors);
    assert.deepEqual(after.show.contentIds, ids); assert.equal(after.show.currentIndex, index);
    const exported = await exportProject(page);
    assert.equal(exported.content.length, count); assert.deepEqual(exported.show.contentIds, ids); assert.equal(exported.show.currentIndex, index);
    await importProject(page, exported);
    assert.match(await page.locator('#dc-practice-status').textContent(), /Project loaded/, `${count}: the exported file imports as is`);
    // 保存した作品を開き (/project)、そこで再読み込みしても同じ順序・同じ再生位置で開く。
    await projectControls(page); await page.locator('#practice-open-content').click(); await page.waitForURL('**/project**');
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      await page.waitForFunction(n => document.querySelector('#current-sketch-number')?.textContent === n, String(count));
      assert.match(await page.locator('#current-sketch-number').evaluate(e => e.parentElement.textContent), new RegExp(`${count}\\s*/\\s*${count}`));
      const opened = await draftProject(page, base);
      assert.equal(opened.name, name); assert.deepEqual(opened.show.contentIds, ids); assert.equal(opened.show.currentIndex, index);
    }
  }
}
// #173: ローカル作品のディレクトリ名・カタログの形がそのまま保存されても、再読み込み・書き出し・取り込み・/project で読み込める。
// CLI の id はディレクトリ名なので、どれも実際のギャラリーで起こりうる。形ごとに結果を集め、最後にまとめて確かめる。
const longId = 'l'.repeat(201);
const catalogShapes = {
  blankTitle: [{ id: 'blank', title: '   ' }],
  longId: [{ id: longId, title: 'Long directory name' }],
  dotsInPath: [{ id: 'a..b', title: 'Dots in the name' }],
  opPrefix: [{ id: 'op-art', title: 'Local op-art' }],
  gistPrefix: [{ id: 'gist-0123456789abcdef0123', title: 'Local gist-like' }],
  duplicateId: [{ id: 'twice', title: 'First copy' }, { id: 'twice', title: 'Second copy' }],
  // 手書きの sketches.json や scan が残した前の値で、文字列でない値が入ることがある。
  numericTitle: [{ id: 'numeric', title: 2024, lastModified: 20261111 }],
};
async function clearDraft(page) {
  await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('dropcaster.projects', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('projects');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('projects', 'readwrite'); tx.objectStore('projects').delete('draft');
      tx.oncomplete = () => { open.result.close(); resolve(); }; tx.onerror = () => reject(tx.error);
    };
  }));
}
function shapeCatalog(shape) {
  return [catalog[0], ...shape.map(s => ({ ...catalog[0], ...s, path: `sketches/${s.id}/index.html` }))];
}
async function slideshowCatalogShapes(page, base) {
  await page.context().route('**/sketches/**/index.html', r => r.fulfill({ contentType: 'text/html', body: sketchHtml() }));
  const failures = [];
  for (const [name, shape] of Object.entries(catalogShapes)) {
    const items = shapeCatalog(shape), index = items.length - 1;
    await page.unroute('**/sketches.json'); await page.route('**/sketches.json', r => r.fulfill({ json: items }));
    await page.goto(`${base.url}/slideshow?index=${index}`); await clearDraft(page); await page.reload(); await enterShow(page, index);
    await change(page, '#practice-project-name', `Shape ${name}`); await storageSaved(page);
    await page.reload(); await enterShow(page, index);
    const reloaded = await page.inputValue('#practice-project-name');
    if (reloaded !== `Shape ${name}`) failures.push(`${name}: the name after a reload is ${JSON.stringify(reloaded)}`);
    let downloads = 0; const count = () => downloads++; page.on('download', count);
    await beforeDownload(page); await page.locator('#practice-export').click(); await page.waitForTimeout(500); page.off('download', count);
    if (downloads !== 1) { failures.push(`${name}: export refused (${await page.locator('#dc-practice-status').textContent()})`); continue; }
    const exported = await exportProject(page);
    await importProject(page, exported);
    const imported = await page.locator('#dc-practice-status').textContent();
    if (!/Project loaded/.test(imported)) failures.push(`${name}: import says ${JSON.stringify(imported)}`);
    else if (JSON.stringify(exported.show.contentIds) !== JSON.stringify(items.map(s => s.id))) failures.push(`${name}: order ${JSON.stringify(exported.show.contentIds)}`);
  }
  assert.deepEqual(failures, [], 'every catalog shape is saved in a form this app loads back');
  // まとめたカタログを /project で開くと、ローカル作品は id が op- / gist- で始まっても手元の作品として開く。
  const items = shapeCatalog(Object.values(catalogShapes).flat()), index = items.length - 1;
  await page.unroute('**/sketches.json'); await page.route('**/sketches.json', r => r.fulfill({ json: items }));
  const outside = []; page.on('request', r => { const url = new URL(r.url()); if (/openprocessing\.org|github\.com$/.test(url.hostname) || url.pathname.startsWith('/gist-api/')) outside.push(r.url()); });
  await page.goto(`${base.url}/slideshow?index=${index}`); await enterShow(page, index);
  await page.locator('#practice-open-content').click(); await page.waitForURL('**/project**');
  await page.waitForFunction(n => document.querySelector('#current-sketch-number')?.textContent === n, String(items.length));
  assert.match(await page.locator('#current-sketch-number').evaluate(e => e.parentElement.textContent), new RegExp(`${items.length}\\s*/\\s*${items.length}`));
  assert.deepEqual(outside, [], 'local sketches are not fetched from OpenProcessing or GitHub');
}
// #173: 保存して読み込み直せない作品の並び (10,000 文字を超える作品名) は、開いた時点で理由を出し、書き出さない。
// 会場だけの書き出しは作品参照で止めない。
async function slideshowExportRefused(page, base) {
  await page.route('**/sketches.json', r => r.fulfill({ json: [catalog[0], { ...catalog[1], title: 'x'.repeat(10001) }] }));
  await page.reload(); await enterShow(page, 0);
  await page.waitForFunction(() => /would not load back/.test(document.querySelector('#dc-practice-status').textContent));
  assert.ok(await statusShown(page), 'the unsavable sketches are reported when the editor opens');
  assert.match(await page.locator('#dc-practice-status').textContent(), /10,000 characters/);
  let downloads = 0; page.on('download', () => downloads++);
  await beforeDownload(page); await page.locator('#practice-export').click();
  await page.waitForFunction(() => /Not exported/.test(document.querySelector('#dc-practice-status').textContent));
  assert.ok(await statusShown(page), 'the refusal is shown');
  assert.match(await page.locator('#dc-practice-status').textContent(), /10,000 characters/);
  await page.waitForTimeout(500); assert.equal(downloads, 0, 'nothing is downloaded');
  const venue = await exportProject(page, '#practice-export-venue');
  assert.equal(venue.format, 'dropcaster-venue'); assert.equal(downloads, 1);
  await snapshot(page, base.name + '-export-refused');
}
// #173: 読み込み直せない作品の並びは、自動保存でも明示的な保存でも下書きに書かず、前の良い下書きを残す。
// 保存した作品を開く (/project) へも移らない。
async function slideshowUnsavableKeepsDraft(page, base) {
  await enterShow(page, 0); await change(page, '#practice-project-name', 'Good show'); await storageSaved(page);
  const good = await draftProject(page, base);
  await page.route('**/sketches.json', r => r.fulfill({ json: [catalog[0], { ...catalog[1], title: 'x'.repeat(10001) }] }));
  await page.reload(); await enterShow(page, 0);
  assert.equal(await page.inputValue('#practice-project-name'), 'Good show');
  await page.waitForFunction(() => /Not saved/.test(document.querySelector('#practice-storage').textContent));
  assert.match(await page.locator('#practice-storage').textContent(), /10,000 characters/);
  await page.waitForTimeout(800);
  assert.deepEqual(await draftProject(page, base), good, 'the autosave does not write what would not load back');
  await change(page, '#practice-project-name', 'Renamed'); await page.waitForTimeout(800);
  assert.deepEqual(await draftProject(page, base), good, 'an explicit commit does not write it either');
  await page.locator('#practice-save').click();
  await page.waitForFunction(() => /Not saved/.test(document.querySelector('#dc-practice-status').textContent));
  assert.deepEqual(await draftProject(page, base), good, 'saving a named project does not write it');
  await page.locator('#practice-open-content').click(); await page.waitForTimeout(800);
  assert.ok(!new URL(page.url()).pathname.endsWith('/project'), 'it does not open /project with sketches that were not saved');
  assert.ok(await statusShown(page)); assert.match(await page.locator('#dc-practice-status').textContent(), /Not saved/);
  assert.deepEqual(await draftProject(page, base), good);
  // 読み込める並びに戻すと、残した下書きから開ける。
  await page.unroute('**/sketches.json'); await page.reload(); await enterShow(page, 0);
  assert.equal(await page.inputValue('#practice-project-name'), 'Good show');
}
// #173: sketches.json に不正な要素 (null・文字列でない id) があっても、ほかの作品は id で引ける。
async function sketchCatalogLookup(page, base) {
  const found = await page.evaluate(async modules => {
    const { SketchServiceImpl } = await import(`${modules}/services/sketchService.ts`);
    const original = window.fetch;
    window.fetch = async () => new Response(JSON.stringify([null, { id: 7 }, { id: 'a', title: 'First' }, { id: 'a', title: 'Second' }]),
      { headers: { 'content-type': 'application/json' } });
    try {
      const service = new SketchServiceImpl(); const all = await service.loadSketches();
      return { count: all.length, title: service.getSketchById('a')?.title ?? null };
    } finally { window.fetch = original; }
  }, base.modules);
  assert.deepEqual(found, { count: 4, title: 'First' });
}
// #173: 作品が 1 万件を超える下書きは再読み込みでは直らないので、/project は再読み込みを勧めず理由を出す。
async function projectTooLarge(page, base) {
  await page.evaluate(async modules => {
    const { createProject } = await import(`${modules}/practice/project.ts`), store = await import(`${modules}/practice/projectStore.ts`);
    const project = createProject();
    project.content = Array.from({ length: 10001 }, (_, i) => ({ id: `s${i}`, kind: 'local', ref: `s${i}`, title: `Sketch ${i}`, revision: null, revisionPinned: false }));
    project.show.contentIds = project.content.map(c => c.id);
    await store.writeProject(project);
  }, base.modules);
  await page.goto(base.url + '/project'); await page.waitForSelector('.sketch-error');
  assert.match(await page.locator('.sketch-error').innerText(), /more than 10,000 sketches/);
  assert.equal(await page.locator('.sketch-error [data-reload]').count(), 0, 'a reload does not help, so it is not offered');
  await logged(page, /practice\.draftTooLarge/);
}
async function slideshow(page, base) {
  await snapshot(page, base.name + '-slideshow-entry');
  await start(page); await page.locator('#play-pause-btn').click();
  await showPanel(page, 'check'); await page.locator('[data-pattern="grid"]').click(); await page.waitForFunction(() => document.querySelector('#source-video').videoWidth === 1920);
  await page.evaluate(() => { window.patternTrack = document.querySelector('#source-video').srcObject.getVideoTracks()[0]; });
  await page.locator('#next-btn').click(); await page.waitForFunction(() => document.querySelector('#current-sketch-number').textContent === '2');
  assert.equal(await page.evaluate(() => window.patternTrack === document.querySelector('#source-video').srcObject.getVideoTracks()[0] && window.patternTrack.readyState === 'live'), true);
  await page.locator('[data-pattern="off"]').click(); await page.waitForFunction(() => document.querySelector('#source-video').videoWidth === 1280);
  await page.locator('#prev-btn').click(); await page.waitForFunction(() => document.querySelector('#source-video').videoWidth === 640);
  await change(page, '#interval-input', 45);
  const p = await exportProject(page); assert.equal(p.show.intervalSeconds, 45); assert.equal(p.content.length, 3);
  // Venue imports must not freeze source references or roll back the receiving show's clock.
  const { portableVenue } = await import('../../src/viewer/practice/project.ts');
  const shared = portableVenue(p);
  await importProject(page, shared);
  await page.locator('#next-btn').click(); await page.waitForFunction(() => document.querySelector('#source-video').videoWidth === 1280);
  const continued = await exportProject(page); assert.equal(continued.show.currentIndex, 1); assert.equal(continued.show.intervalSeconds, 45);
  await page.evaluate(() => { window.previousWC = window.practiceWC; });
  await projectControls(page); await page.locator('#practice-open-content').click(); await page.waitForURL('**/project**');
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 1280);
  await page.waitForFunction(() => window.practiceWC !== window.previousWC);
  assert.equal(await page.locator('#interval-input').inputValue(), '45');
  assert.equal(await page.locator('#current-sketch-number').innerText(), '2');
  assert.equal(page.context().pages().length, 1);
  await snapshot(page, base.name + '-slideshow');
}
/** スライドショーの ← → Space F は、マッピング編集中と文字入力中には奪わない (#109)。 */
async function slideshowShortcuts(page) {
  await page.evaluate(() => {
    window.fullscreenRequests = 0;
    Element.prototype.requestFullscreen = function () { window.fullscreenRequests++; return Promise.resolve(); };
  });
  await page.waitForFunction(() => new URL(location.href).searchParams.get('index') === '0');
  const show = () => page.evaluate(() => ({
    index: new URL(location.href).searchParams.get('index'), number: document.querySelector('#current-sketch-number').textContent,
    playing: document.querySelector('#play-pause-btn').dataset.i18nTitle === 'slideshow.pause', fullscreen: window.fullscreenRequests,
  }));
  const onPage = async key => { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press(key); };
  const shortcutsWork = async (fullscreen, when) => {
    await onPage('ArrowRight'); assert.deepEqual(await show(), { index: '1', number: '2', playing: false, fullscreen }, `${when}: → moves to the next sketch`);
    await onPage('ArrowLeft'); assert.deepEqual(await show(), { index: '0', number: '1', playing: false, fullscreen }, `${when}: ← moves back`);
    await onPage('Space'); assert.equal((await show()).playing, true, `${when}: Space resumes`);
    await onPage('Space'); assert.equal((await show()).playing, false, `${when}: Space pauses`);
    await onPage('f'); assert.equal((await show()).fullscreen, fullscreen + 1, `${when}: F toggles fullscreen`);
  };
  await onPage('Space'); assert.equal((await show()).playing, false, 'Space pauses the slideshow');
  await shortcutsWork(0, 'before editing');
  const idle = await show();
  // 修飾キー付き (Ctrl/Cmd+F の検索、Alt+→ の進むなど) と、他が処理済みのキーは奪わない
  for (const key of ['Control+f', 'Meta+f', 'Control+ArrowRight', 'Alt+ArrowRight', 'Meta+ArrowRight']) {
    await onPage(key); assert.deepEqual(await show(), idle, `${key} triggers no slideshow shortcut`);
  }
  await page.evaluate(() => { window.claim109 = e => e.preventDefault(); addEventListener('keydown', window.claim109, true); });
  for (const key of ['ArrowRight', 'Space', 'f']) await onPage(key);
  assert.deepEqual(await show(), idle, 'keys already handled (defaultPrevented) trigger no slideshow shortcut');
  await page.evaluate(() => removeEventListener('keydown', window.claim109, true));
  // target が Element でない keydown (document へ直接 dispatch) でも例外を出さない
  const thrown = await page.evaluate(() => {
    const errors = [], onError = e => errors.push(e.message); addEventListener('error', onError);
    for (const key of ['ArrowRight', 'ArrowLeft']) document.dispatchEvent(new KeyboardEvent('keydown', { key }));
    removeEventListener('error', onError); return errors;
  });
  assert.deepEqual(thrown, [], 'a keydown dispatched on document does not throw');
  assert.deepEqual(await show(), idle, '→ then ← dispatched on document returns to the first sketch');
  // 入力欄 (number input・textarea・contenteditable) への文字入力はショートカットにならない
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<textarea id="t109"></textarea><div id="c109" contenteditable></div>'));
  for (const selector of ['#interval-input', '#t109', '#c109']) {
    await page.locator(selector).focus();
    for (const key of ['ArrowRight', 'ArrowLeft', 'Space', 'f', 'F']) await page.keyboard.press(key);
    assert.deepEqual(await show(), idle, `typing in ${selector} triggers no slideshow shortcut`);
  }
  assert.equal(await page.locator('#t109').inputValue(), ' fF', 'the textarea receives the typed text');
  await page.evaluate(() => document.querySelectorAll('#t109, #c109').forEach(e => e.remove()));
  // 編集を開いている間は、隅の微調整・名前の入力・どこへのキーでも作品は切り替わらない
  await page.locator('#mapping-btn').click(); await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  await page.locator('#add-mapping-btn').click();
  const before = await state(page);
  await page.locator('#output-stage [data-corner]').first().click(); await page.keyboard.press('ArrowRight');
  assert.notDeepEqual((await state(page)).mappings, before.mappings, 'ArrowRight nudges the selected corner');
  assert.deepEqual(await show(), idle, 'nudging a corner keeps the current sketch');
  for (const key of ['ArrowRight', 'Space', 'f']) await onPage(key);
  assert.deepEqual(await show(), idle, 'slideshow shortcuts stay off while the editor is open');
  await page.locator('.mapping-list-item .name').first().dblclick();
  const input = page.locator('.mapping-list-item .name-input');
  await moveCaret(input, 'end'); await input.pressSequentially(' Ff');
  assert.match(await input.inputValue(), / Ff$/, 'the name field receives Space and F');
  assert.deepEqual(await show(), idle, 'typing a mapping name triggers no slideshow shortcut');
  await input.press('Escape');
  await closeEditor(page);
  assert.equal(await page.locator('#dc-inline-editor').isHidden(), true);
  await shortcutsWork(1, 'after closing the editor');
}
async function recovery(page) {
  await start(page, 320);
  await page.evaluate(() => { window.oldTrack = document.querySelector('#source-video').srcObject.getVideoTracks()[0]; document.querySelector('#sketch-iframe').contentWindow.gl.getExtension('WEBGL_lose_context').loseContext(); });
  await page.waitForFunction(() => window.practiceWC.events.webglContext.get() === 'ok' && window.oldTrack.readyState === 'ended' && document.querySelector('#source-video').videoWidth === 320);
  await page.evaluate(() => document.querySelector('#sketch-iframe').contentWindow.createCanvas());
  await page.waitForFunction(() => window.practiceWC.events.stream.get() === document.querySelector('#source-video').srcObject);
  await page.evaluate(() => window.practicePreview.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
  await page.waitForSelector('#practice-retry:not([hidden])');
  assert.equal(await page.locator('#source-video').evaluate(v => v.srcObject.getVideoTracks()[0].readyState), 'live');
  await page.locator('#add-mapping-btn').click(); const mappings = (await state(page)).mappings.length;
  await page.locator('#practice-retry').click(); await page.waitForSelector('#dc-practice-canvas');
  assert.equal((await state(page)).mappings.length, mappings);
  await page.evaluate(() => { window.lastTrack = window.practiceWC.events.stream.get().getVideoTracks()[0]; });
  await page.evaluate(() => { const link = document.createElement('a'); link.href='/'; document.body.append(link); link.click();link.remove(); });
  await page.waitForFunction(() => !document.querySelector('#dc-practice-canvas'));
  assert.equal(await page.evaluate(() => window.lastTrack.readyState), 'ended', 'internal route teardown releases the capture');
  assert.equal(await page.evaluate(() => window.practicePreview.diagnostics().disposed), true);
}
async function outputs(page) {
  await start(page);
  const first = (await state(page)).outputs[0].id;
  for (let i = 0; i < 3; i++) { await showPanel(page, 'outputs'); await page.locator('#add-output-btn').click(); await showPanel(page, 'mappings'); await page.locator('#add-mapping-btn').click(); }
  await showPanel(page, 'outputs');
  assert.equal(await page.locator('#add-output-btn').isDisabled(), true);
  // 上限で押せない「出力を追加」も、汎用 button:disabled の明るい塗りではなく通常の地色のまま淡くする (#186)
  const addLook = () => page.locator('#add-output-btn').evaluate(el => { el.getAnimations().forEach(a => a.finish()); const s = getComputedStyle(el); return { background: s.backgroundColor, opacity: Number(s.opacity) }; });
  const disabledAdd = await addLook();
  assert.equal(disabledAdd.background, 'rgb(68, 68, 68)', 'a disabled tool button keeps its own fill');
  assert.ok(disabledAdd.opacity < 0.5, 'a disabled tool button dims itself');
  await page.locator('#add-output-btn').hover();
  assert.equal((await addLook()).background, 'rgb(68, 68, 68)', 'hovering a disabled tool button does not highlight it');
  assert.equal(page.context().pages().length, 1, 'adding a practice output does not open a popup');
  const last = (await state(page)).outputs[3].id;
  await showPanel(page, 'preview3d'); await page.locator('#practice-output').selectOption(last);
  const calibration = await exportProject(page); calibration.venue.projectors.find(p=>p.outputId===last).position[0] = 7.5; await importProject(page,calibration);
  const optics = (await exportProject(page)).venue.projectors.find(p => p.outputId === last);
  await showPanel(page, 'outputs'); await page.locator(`#outputs-list [data-output-id="${first}"] .remove-output-btn`).click();
  const exported = await exportProject(page);
  assert.equal(exported.venue.projectors.length, 3);
  assert.deepEqual(exported.venue.projectors.find(p => p.outputId === last), optics);
  assert.equal(exported.venue.layout.outputs.find(o => o.id === last).position.x, 3840);
  await page.locator('#add-output-btn').click(); await showPanel(page, 'mappings'); await page.locator('#add-mapping-btn').click();
  await showPanel(page, 'outputs');
  // ポップアップが止められて開けなかった出力の行にだけ、開けなかったことと対処を出す。開けたら消える (#299)
  const statuses = () => page.locator('#outputs-list .output-item').evaluateAll(rows => rows.map(row => {
    const status = row.querySelector('.output-status');
    return [status?.dataset.kind ?? null, row.querySelector('.open-btn').textContent, status?.textContent ?? ''];
  }));
  const notOpen = ['notOpen', 'Open', 'Not open: press “Open” to project on this output.'];
  const blockedRow = page.locator(`#outputs-list [data-output-id="${(await state(page)).outputs[1].id}"] .open-btn`);
  await page.evaluate(() => { window.originalOpen = window.open; window.open = () => null; });
  assert.equal(await page.evaluate(() => window.practiceWC.openOutputWindowFor('missing')), null);
  assert.deepEqual(await statuses(), [notOpen, notOpen, notOpen, notOpen], 'an unknown output is not reported as blocked');
  await blockedRow.click();
  await snapshot(page, 'output-blocked');
  assert.deepEqual(await statuses(), [notOpen, ['blocked', 'Open',
    'Could not open the output window.Allow pop-ups for this site in the browser, then press “Open” again.'], notOpen, notOpen],
    'only the blocked output explains that its window could not be opened');
  assert.equal(await blockedRow.evaluate(button => button === document.activeElement), true, 'the button to press again keeps focus');
  // 消して戻した出力は、まだ「開く」を押していない状態に戻る
  await page.locator('#outputs-list .output-item').nth(1).locator('.remove-output-btn').click();
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => document.querySelectorAll('#outputs-list .output-item').length === 4);
  assert.deepEqual(await statuses(), [notOpen, notOpen, notOpen, notOpen], 'a removed and restored output is not reported as blocked');
  await blockedRow.click();
  await page.evaluate(() => { window.open = window.originalOpen; });
  const reopened = page.waitForEvent('popup'); await blockedRow.click(); const allowed = await reopened;
  // 行の開閉は、開いたウィンドウの寸法の通知が届いてから切り替わる
  await page.waitForFunction(() => document.querySelector('#outputs-list .open-btn.is-open'));
  assert.deepEqual(await statuses(), [notOpen, [null, 'Close', ''], notOpen, notOpen], 'opening it clears the message');
  await allowed.close();
  await page.waitForFunction(() => document.querySelectorAll('#outputs-list .output-status[data-kind="notOpen"]').length === 4);
  const pages = [];
  for (const output of (await state(page)).outputs) {
    const promise = page.waitForEvent('popup');
    await page.locator(`#outputs-list [data-output-id="${output.id}"] .open-btn`).click(); pages.push(await promise);
  }
  assert.equal(page.context().pages().length, 5);
  for (const popup of pages) { await popup.waitForFunction(() => [...document.querySelectorAll('video')].some(v => v.videoWidth === 640)); await popup.close(); }
  await page.waitForTimeout(1200);
  assert.equal(await page.locator('#source-video').evaluate(v => v.srcObject.getVideoTracks()[0].readyState), 'live');
}
/** 出力の削除を Undo / Redo で戻すと、その出力のプロジェクタ校正値も削除前に戻る (#165)。出力ウィンドウは開き直さない (#161)。 */
async function outputUndo(page) {
  await start(page);
  const undoBtn = page.locator('#dc-undo-btn'), redoBtn = page.locator('#dc-redo-btn');
  await showPanel(page, 'outputs'); await page.locator('#add-output-btn').click();
  const [kept, target] = (await state(page)).outputs.map(o => o.id);
  const calibrated = await exportProject(page);
  Object.assign(calibrated.venue.projectors.find(p => p.outputId === target),
    { position: [7.5, 1.25, -3], quaternion: [0, 0.6, 0, 0.8], verticalFovDegrees: 31, lensShift: [0.2, -0.4], near: 0.5, far: 80 });
  Object.assign(calibrated.venue.projectors.find(p => p.outputId === kept), { position: [-2, 3, 6], lensShift: [0, 0.3] });
  await importProject(page, calibrated);
  const projectors = async () => (await exportProject(page)).venue.projectors;
  const before = await projectors();
  assert.deepEqual(before.map(p => [p.outputId, p.position]), [[kept, [-2, 3, 6]], [target, [7.5, 1.25, -3]]], 'the calibration was imported');
  assert.equal(await undoBtn.isDisabled(), true, 'loading a project starts a new edit history');
  await showPanel(page, 'outputs');
  const remove = id => page.locator(`#outputs-list [data-output-id="${id}"] .remove-output-btn`).click();
  const promise = page.waitForEvent('popup');
  await page.locator(`#outputs-list [data-output-id="${target}"] .open-btn`).click();
  const popup = await promise, closed = popup.waitForEvent('close');

  await remove(target); await closed;
  assert.deepEqual(await projectors(), [before[0]], 'removing an output leaves the other projector alone');
  await undoBtn.click();
  assert.deepEqual((await state(page)).outputs.map(o => o.id), [kept, target]);
  assert.deepEqual(await projectors(), before, 'undoing the removal restores the whole calibration');
  await redoBtn.click();
  assert.deepEqual(await projectors(), [before[0]]);
  await undoBtn.click();
  assert.deepEqual(await projectors(), before, 'redo then undo restores it again');
  // 先頭の出力を消して残りが詰められても、戻せば両方とも元の値になる。
  await remove(kept);
  assert.deepEqual(await projectors(), [before[1]], 'compaction does not move the remaining projector');
  await undoBtn.click();
  assert.deepEqual(await projectors(), before, 'undo restores the first output without touching the other');
  // 2D の設定の読込で出力がすべて入れ替わっても、戻せば元の出力は元の値になる。
  const settings = await state(page);
  settings.outputs = [{ ...settings.outputs[0], id: 'replacement' }]; settings.activeOutputId = 'replacement';
  await inProjectPanel(page, async () => {
    const chooser = page.waitForEvent('filechooser'); await page.locator('#import-settings-btn').click();
    await (await chooser).setFiles({ name: 'settings.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(settings)) });
    await page.waitForFunction(() => window.practiceWC.events.state.get().outputs[0].id === 'replacement');
  });
  assert.deepEqual((await projectors()).map(p => [p.outputId, p.position]), [['replacement', [0, 2.5, 4.5]]], 'an output never seen starts from the default projector');
  await undoBtn.click();
  assert.deepEqual(await projectors(), before, 'undoing a settings import restores every projector');
  await page.waitForTimeout(300);
  assert.equal(page.context().pages().length, 1, 'undo does not reopen the output window');
  await closeEditor(page);
}
/** 3D プレビューは選んだ台だけでなく全台のガイドを出し、選んだ台とそれ以外を見分けられる。出力の追加・削除・校正値に追従する (#129)。 */
const guideState = page => page.evaluate(() => window.practicePreview.scene.children.filter(o => o.name === 'projector-guide')
  .map(g => ({ role: g.userData.role, outputId: g.userData.outputId, visible: g.visible, position: g.position.toArray().map(v => Number(v.toFixed(4))),
    accent: g.children[1].material.color.getHexString() })));
const yawed = (() => { const q = [-0.07, -0.26, -0.02, 0.96], n = Math.hypot(...q); return q.map(v => v / n); })();
async function multiProjectorGuides(page, base) {
  await start(page);
  await showPanel(page, 'outputs'); await page.locator('#add-output-btn').click();
  const [first, second] = (await state(page)).outputs.map(o => o.id);
  const calibrated = await exportProject(page);
  Object.assign(calibrated.venue.projectors.find(p => p.outputId === second), { position: [3, 2.2, 3.5], quaternion: yawed });
  await importProject(page, calibrated);
  await showPanel(page, 'preview3d'); await page.locator('#practice-overview').click(); await page.waitForTimeout(400);
  await snapshot(page, base.name + '-multi-projector-guides');
  let guides = await guideState(page);
  assert.equal(guides.length, 2, 'one guide per projector');
  const selected = guides.find(g => g.role === 'selected'), other = guides.find(g => g.role === 'other');
  assert.equal(selected?.outputId, first, 'the chosen output keeps the selected guide');
  assert.equal(other?.outputId, second, 'the other output gets its own guide');
  assert.deepEqual(other.position, [3, 2.2, 3.5], 'the other guide uses its saved calibration');
  assert.notEqual(selected.accent, other.accent, 'the selected guide is distinguishable from the others');
  assert.ok(guides.every(g => g.visible));
  // 選ぶ台を替えると役割が入れ替わる。保存した校正値は変わらない。
  const saved = (await exportProject(page)).venue.projectors;
  await showPanel(page, 'preview3d'); await page.locator('#practice-output').selectOption(second);
  guides = await guideState(page);
  assert.deepEqual(guides.map(g => [g.role, g.outputId]).sort(), [['other', first], ['selected', second]]);
  assert.deepEqual((await exportProject(page)).venue.projectors, saved, 'switching the guide does not rewrite calibration');
  // 既存のチェックで全台をまとめて隠す・出す。ガイドは固定背景に入らない。
  await showPanel(page, 'preview3d');
  const background = await page.evaluate(() => window.practicePreview.backgroundImage());
  await page.locator('#practice-guides').uncheck();
  assert.ok((await guideState(page)).every(g => !g.visible), 'the existing checkbox hides every guide');
  assert.equal(await page.evaluate(() => window.practicePreview.backgroundImage()), background, 'guides never enter the projector background');
  await page.locator('#practice-guides').check();
  assert.ok((await guideState(page)).every(g => g.visible));
  // 校正値の変更に追従する。
  const moved = await exportProject(page);
  moved.venue.projectors.find(p => p.outputId === first).position = [-2.5, 2, 4];
  await importProject(page, moved);
  assert.deepEqual((await guideState(page)).find(g => g.outputId === first)?.position, [-2.5, 2, 4], 'the other guide follows a calibration change');
  // 出力を足すと増え、消すと減る。
  await showPanel(page, 'outputs'); await page.locator('#add-output-btn').click();
  assert.equal((await guideState(page)).length, 3, 'adding an output adds its guide');
  await page.locator(`#outputs-list [data-output-id="${first}"] .remove-output-btn`).click();
  await page.locator(`#outputs-list [data-output-id="${second}"] .remove-output-btn`).click();
  guides = await guideState(page);
  assert.deepEqual(guides.map(g => g.role), ['selected'], 'removing outputs removes their guides');
  assert.equal(guides[0].outputId, (await state(page)).outputs[0].id);
}
async function unavailable(page) {
  await page.evaluate(() => {
    window.originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) { return /webgl/.test(type) ? null : window.originalGetContext.call(this, type, ...args); };
  });
  await page.locator(entryButton).click(); await page.locator('#preview-tab').click(); await page.waitForSelector('#practice-retry:not([hidden])');
  assert.match(await page.locator('#dc-practice-status').innerText(), /3D is unavailable/);
  await page.locator('#add-mapping-btn').click(); assert.equal((await state(page)).mappings.length, 2);
  await page.waitForFunction(() => document.querySelector('#source-video').videoWidth === 640);
  await page.evaluate(() => { HTMLCanvasElement.prototype.getContext = window.originalGetContext; });
  await page.locator('#practice-retry').click(); await page.waitForSelector('#dc-practice-canvas');
  assert.equal((await state(page)).mappings.length, 2);
  await closeEditor(page);
  assert.equal(await page.locator('#dc-inline-editor').isHidden(), true);
}
// #169: WebGL が使えなくても、プロジェクトの節 (名前・保存・複製・開く・書き出し・取り込み・会場の書き出し・取り込み前に戻す) を
// すべて使える。節を開く・名前・保存・書き出しでは Three.js を読み込まず、WebGL も初期化しない。形のある会場を取り込む・開くときだけ
// 3D を裏で読み込み (#169 の (b))、その失敗は知らせるが取り込みは確定したまま。
async function projectWithoutWebgl(page, base) {
  await page.evaluate(() => {
    window.webglAttempts = 0; window.originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      if (/webgl/.test(type)) { window.webglAttempts++; return null; }
      return window.originalGetContext.call(this, type, ...args);
    };
  });
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  await projectControls(page);
  const status = page.locator('#dc-practice-status'), failed = () => status.evaluate(e => e.classList.contains('is-error'));
  const name = () => page.locator('#practice-project-name').inputValue();
  const attempts = () => page.evaluate(() => window.webglAttempts);
  const threeLoaded = () => observedRequests.get(page).some(url => /three(?:\.js|\.module|_addons)|PracticePanel|ProjectionPreview|loadVenue/.test(url));
  const saved = page.locator('#practice-saved-projects');
  const openSaved = async label => {
    await saved.selectOption({ label }); await page.locator('#practice-open-project').click();
    await page.waitForFunction(label => document.querySelector('#practice-project-name').value === label, label);
  };
  /** 取り込み・開くの後の裏の読み込みが、WebGL を作れずに 3D の失敗として終わるのを待つ。 */
  const backgroundLoadFails = async before => {
    await page.waitForFunction(before => window.webglAttempts > before, before);
    await page.waitForSelector('#practice-retry:not([hidden])');
    // 3D を表示できない旨と、取り込み・開くは確定したことを両方伝える。
    assert.match(await status.textContent(), /^Loaded\. 3D is unavailable here, so the venue is not shown in 3D/); assert.equal(await failed(), true);
    assert.equal(await page.locator('#mapping-tab').getAttribute('aria-selected'), 'true', '2D editing continues');
  };
  // 名前・書き出し・名前を付けて保存・複製・保存済みを開く・会場の書き出し・形の無い会場の取り込みと戻すは、3D を読み込まない。
  await change(page, '#practice-project-name', 'No GPU show');
  const first = await exportProject(page);
  assert.equal(first.format, 'dropcaster-project'); assert.equal(first.name, 'No GPU show'); assert.equal(first.venue.scene.kind, 'sample');
  await page.locator('#practice-save').click(); await page.waitForFunction(() => document.querySelector('#practice-saved-projects').options.length === 1);
  await change(page, '#practice-project-name', 'No GPU copy');
  await page.locator('#practice-duplicate').click(); await page.waitForFunction(() => document.querySelector('#practice-saved-projects').options.length === 2);
  assert.deepEqual((await saved.locator('option').allTextContents()).sort(), ['No GPU copy', 'No GPU show']);
  await openSaved('No GPU show');
  assert.equal((await exportProject(page)).id, first.id);
  const sampleVenue = await exportProject(page, '#practice-export-venue');
  assert.equal(sampleVenue.format, 'dropcaster-venue'); assert.equal(sampleVenue.venue.scene.kind, 'sample');
  const x = first.venue.projectors[0].position[0]; sampleVenue.venue.projectors[0].position[0] = x + 1;
  await importProject(page, sampleVenue);
  assert.match(await status.textContent(), /Venue loaded/); assert.equal(await failed(), false);
  assert.equal((await exportProject(page)).venue.projectors[0].position[0], x + 1);
  await page.locator('#practice-undo-import').click();
  assert.equal((await exportProject(page)).venue.projectors[0].position[0], x);
  assert.equal(await attempts(), 0, 'project operations without a venue shape do not initialize WebGL');
  assert.equal(threeLoaded(), false, 'project operations without a venue shape do not load Three');
  assert.equal(await page.locator('#practice-retry').isHidden(), true, 'no 3D failure is reported before 3D is needed');
  // 会場 (GLB) とプロジェクタ付きのプロジェクトを取り込むと 3D を裏で読み込む。WebGL が無いのでその失敗を知らせるが、
  // 取り込みは確定し、書き出し直しても会場・プロジェクタ・資産が保たれる。
  const withVenue = structuredClone(first);
  withVenue.assets = [{ id: 'wall-glb', name: 'wall.glb', mimeType: 'model/gltf-binary', data: Buffer.from(venueFixture()).toString('base64') }];
  withVenue.venue.scene = { ...withVenue.venue.scene, kind: 'glb', assetId: 'wall-glb' };
  Object.assign(withVenue.venue.projectors[0], { verticalFovDegrees: 50, lensShift: [0, -.07], position: [1.25, 2, 4] });
  await importProject(page, withVenue); await backgroundLoadFails(0);
  assert.equal(threeLoaded(), true, 'importing a venue shape loads 3D in the background');
  const round = await exportProject(page);
  assert.deepEqual(round.assets, withVenue.assets); assert.deepEqual(round.venue.scene, withVenue.venue.scene);
  assert.deepEqual(round.venue.projectors, withVenue.venue.projectors);
  // 3D を読み込んだ後も、名前・保存・書き出しは 3D を読み込み直さない。壊れた GLB は WebGL が無くても拒否し、作業中のプロジェクトを変えない。
  const tried = await attempts();
  await change(page, '#practice-project-name', 'No GPU venue');
  await page.locator('#practice-save').click(); await page.waitForFunction(() => [...document.querySelector('#practice-saved-projects').options].some(o => o.text === 'No GPU venue'));
  const named = await exportProject(page); assert.equal(named.name, 'No GPU venue');
  const venueFile = await exportProject(page, '#practice-export-venue');
  assert.equal(venueFile.format, 'dropcaster-venue'); assert.deepEqual(venueFile.assets, withVenue.assets);
  assert.deepEqual(venueFile.venue.projectors, withVenue.venue.projectors); assert.equal('content' in venueFile, false);
  await importProject(page, { ...named, assets: [{ ...named.assets[0], data: Buffer.from('broken').toString('base64') }] });
  assert.match(await status.textContent(), /missing or damaged/); assert.equal(await failed(), true);
  assert.deepEqual(await exportProject(page), named, 'a rejected import does not change the project');
  assert.equal(await attempts(), tried, 'naming, saving, exporting and a rejected import do not load 3D again');
  // 保存済みを開く: 形の無い会場は読み込まず、形のある会場は裏で読み込む (失敗しても開いた内容は残る)。
  await openSaved('No GPU copy'); assert.equal((await exportProject(page)).venue.scene.kind, 'sample');
  assert.equal(await attempts(), tried, 'opening a saved project without a venue shape does not load 3D');
  await openSaved('No GPU venue'); await backgroundLoadFails(tried);
  const reopened = await exportProject(page);
  assert.equal(reopened.id, first.id); assert.deepEqual(reopened.assets, withVenue.assets); assert.deepEqual(reopened.venue.projectors, withVenue.venue.projectors);
  // 会場ファイルを取り込み、取り込み前に戻す。
  venueFile.venue.projectors[0].position[0] = 2.5;
  const beforeVenue = await attempts();
  await importProject(page, venueFile); await backgroundLoadFails(beforeVenue);
  const received = await exportProject(page);
  assert.equal(received.venue.projectors[0].position[0], 2.5); assert.equal(received.name, 'No GPU venue'); assert.deepEqual(received.assets, withVenue.assets);
  assert.equal(await page.locator('#practice-undo-import').isEnabled(), true);
  const beforeUndo = await attempts();
  await page.locator('#practice-undo-import').click(); await backgroundLoadFails(beforeUndo); // 戻した先も形のある会場
  assert.equal((await exportProject(page)).venue.projectors[0].position[0], 1.25, 'undo restores the project before the import');
  // 3D を開いても失敗を知らせるだけで、プロジェクトの節はそのまま残る。3D を開いたときは取り込みの確定とは言わない。
  await page.locator('#preview-tab').click();
  await page.waitForFunction(() => document.querySelector('#dc-practice-status').textContent.startsWith('3D is unavailable. You can continue'));
  await page.waitForSelector('#practice-retry:not([hidden])');
  assert.equal(await page.locator('#practice-export').count(), 1); assert.equal(await page.locator('#practice-export').isVisible(), true);
  assert.equal(await name(), 'No GPU venue');
  await change(page, '#practice-project-name', 'Still editable');
  assert.equal((await exportProject(page)).name, 'Still editable');
  // 「保存した作品を開く」(/project) も、3D の失敗を知らせるだけでプロジェクトの節を残す。
  await page.locator('#practice-open-content').click(); await page.waitForURL('**/project');
  await page.waitForSelector('#practice-retry:not([hidden])'); await projectControls(page);
  assert.equal(await name(), 'Still editable');
  assert.deepEqual((await exportProject(page)).assets, withVenue.assets);
  // WebGL が使えるようになったら、再試行で取り込み済みの会場が 3D に出る。
  await page.evaluate(() => { HTMLCanvasElement.prototype.getContext = window.originalGetContext; });
  await observeControllers(page, base);
  await page.locator('#practice-retry').click(); await page.waitForSelector('#dc-practice-canvas');
  await page.waitForFunction(() => document.querySelector('#practice-dimensions')?.textContent === 'Venue size: 6.00 × 4.00 × 0.00 m');
  assert.equal(await page.evaluate(() => window.practicePreview.diagnostics().venueTriangles), 2);
  assert.equal(await page.evaluate(() => window.practicePreview.projector.fov), 50);
  await closeEditor(page);
}
// #169 の (b): WebGL が使える環境で、「プロジェクト」パネルから形のある会場を取り込む・保存済みを開くと、3D のタブを開かなくても
// 確定の後に 3D を裏で読み込み、2D 編集の背景 (プロジェクタ視点の会場) がすぐ出る。作れない会場の失敗は、取り込み前に戻せるうちに分かる。
async function projectImport3d(page, base) {
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  await projectControls(page);
  const status = page.locator('#dc-practice-status'), failed = () => status.evaluate(e => e.classList.contains('is-error'));
  const background = page.locator('.dc-practice-background');
  const loaded = () => observedRequests.get(page).some(url => /PracticePanel/.test(url));
  const onMapping = async () => assert.equal(await page.locator('#mapping-tab').getAttribute('aria-selected'), 'true', 'the mapping tab stays selected');
  await change(page, '#practice-project-name', 'Background');
  const first = await exportProject(page);
  await page.locator('#practice-save').click(); await page.waitForFunction(() => document.querySelector('#practice-saved-projects').options.length === 1);
  assert.equal(loaded(), false, 'opening the project panel, naming, saving and exporting do not load 3D');
  const glb = (data, from = first) => {
    const project = structuredClone(from);
    project.assets = [{ id: 'wall-glb', name: 'wall.glb', mimeType: 'model/gltf-binary', data: Buffer.from(data).toString('base64') }];
    project.venue.scene = { ...project.venue.scene, kind: 'glb', assetId: 'wall-glb' };
    return project;
  };
  // 3D で作れない会場 (三角形 0) は、3D を開いていなくても取り込みの直後に理由と再試行が出る。取り込み前に戻せる。
  const empty = glb(venueFixture(d => { d.scenes[0].nodes = []; }));
  await importProject(page, empty);
  await page.waitForSelector('#practice-retry:not([hidden])');
  // 拒否 (下の 30 MB 超) と区別できるよう、読み込みは確定したことと 3D で表示できない理由・戻し方を両方出す。
  const committed = /^Loaded, but the venue cannot be shown in 3D\. Venue limit: 20 MB \/ 300,000 triangles\. Package limit: 30 MB\. You can keep editing in 2D, or use “Return to previous project”\.$/;
  assert.match(await status.textContent(), committed); assert.equal(await failed(), true);
  assert.equal(await statusShown(page), true, 'the failure is on screen right after the import');
  // 言語を切り替えても、理由ごと訳し直す。
  await page.evaluate(async modules => (await import(`${modules}/i18n/index.ts`)).setLang('ja'), base.modules);
  assert.match(await status.textContent(), /^読み込みました。ただし会場を3Dで表示できません。会場は20 MB・30万ポリゴン、パッケージは30 MBまでです。2D編集はそのまま続けられ、「読込前のプロジェクトに戻す」で戻せます。$/);
  await page.evaluate(async modules => (await import(`${modules}/i18n/index.ts`)).setLang('en'), base.modules);
  assert.match(await status.textContent(), committed);
  assert.equal(loaded(), true, 'importing a venue shape loads 3D in the background'); await onMapping();
  assert.equal((await exportProject(page)).assets[0].data, empty.assets[0].data, 'the validated import is kept');
  assert.equal(await page.locator('#practice-undo-import').isEnabled(), true, 'undo is still available when the failure shows');
  await page.locator('#practice-undo-import').click();
  const restored = await exportProject(page);
  assert.deepEqual(restored.assets, first.assets); assert.deepEqual(restored.venue.scene, first.venue.scene);
  assert.equal(await page.locator('#practice-retry').isHidden(), true, 'returning to a venue without a shape leaves no stale retry');
  assert.equal(await failed(), false);
  // 取り込みを拒否したとき (30 MB 超) は従来の文言のままで、確定したとは言わない。プロジェクトも変えない。
  await inProjectPanel(page, () => page.locator('#practice-project-file').setInputFiles({ name: 'huge.json', mimeType: 'application/json', buffer: Buffer.alloc(30 * 1024 * 1024 + 1, 32) }));
  await page.waitForFunction(() => document.querySelector('#dc-practice-status').classList.contains('is-error'));
  assert.equal(await status.textContent(), 'Venue limit: 20 MB / 300,000 triangles. Package limit: 30 MB.');
  assert.deepEqual(await exportProject(page), restored, 'a rejected import does not change the project');
  // 作れる会場は、3D のタブを開かずに 2D 編集の背景が出る。取り込みの状態文は残り、3D の読み込みの文言で上書きしない。
  const wall = glb(venueFixture());
  await importProject(page, wall); await background.waitFor({ state: 'attached' });
  await onMapping(); assert.equal(await page.locator('#practice-retry').isHidden(), true);
  assert.match(await status.textContent(), /Project loaded/); assert.equal(await failed(), false);
  assert.equal(await background.evaluate(img => img.complete && img.naturalWidth > 0), true, 'the projector view of the venue is drawn');
  // 作れる会場から作れない会場を取り込んで失敗し、取り込み前に戻すと、背景と 3D が戻る。3D のタブを表示していても同じ。
  for (const tab of ['mapping', 'preview']) {
    if (tab === 'preview') { await page.locator('#preview-tab').click(); await page.waitForSelector('#dc-practice-canvas'); }
    await importProject(page, glb(venueFixture(d => { d.scenes[0].nodes = []; }), wall));
    await page.waitForSelector('#practice-retry:not([hidden])');
    assert.match(await status.textContent(), committed); assert.equal(await background.count(), 0);
    await inProjectPanel(page, () => page.locator('#practice-undo-import').click());
    await background.waitFor({ state: 'attached' });
    assert.equal(await page.locator('#practice-retry').isHidden(), true, `${tab}: undo leaves no stale retry`);
    assert.equal(await failed(), false); assert.deepEqual((await exportProject(page)).assets, wall.assets);
    await onMapping();
  }
  await page.locator('#preview-tab').click(); await page.waitForSelector('#dc-practice-canvas');
  await page.waitForFunction(() => document.querySelector('#practice-dimensions')?.textContent === 'Venue size: 6.00 × 4.00 × 0.00 m');
  await page.locator('#mapping-tab').click();
  await page.locator('#practice-save').click(); await page.waitForTimeout(300);
  // 編集を閉じて開き直すと背景は無い (3D を読み込まない)。保存済みを開くと、3D のタブを開かずに背景が出る。
  await closeEditor(page); await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  await projectControls(page);
  assert.equal(await background.count(), 0, 'reopening the editor does not load 3D');
  await page.locator('#practice-saved-projects').selectOption({ label: 'Background' }); await page.locator('#practice-open-project').click();
  await background.waitFor({ state: 'attached' }); await onMapping();
  assert.deepEqual((await exportProject(page)).assets, wall.assets);
  // 出力レイアウトのタブにいるときに作れない会場を取り込んでも、失敗を知らせるだけでタブは動かさない。
  await page.locator('#layout-tab').click();
  await importProject(page, empty); await page.waitForSelector('#practice-retry:not([hidden])');
  assert.equal(await page.locator('#layout-tab').getAttribute('aria-selected'), 'true');
  await closeEditor(page);
}
// #305: 検証で復号した GLB から会場を作る。ファイル・保存済み・/project のどれから開いても、同じ GLB の復号は 1 回で済む。
async function venueDecodes(page, base) {
  const observeSession = () => page.evaluate(async modules => {
    const { ProjectSession } = await import(`${modules}/practice/ProjectSession.ts`), update = ProjectSession.prototype.update;
    ProjectSession.prototype.update = function (...args) { window.projectSession = this; return update.apply(this, args); };
  }, base.modules);
  await observeSession();
  await page.addInitScript(countDecodes); await page.evaluate(countDecodes);
  const editor = async () => {
    await page.locator(entryButton).click(); await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
    await projectControls(page);
  };
  /** 会場の 3D ができて、2D 編集の背景が新しく描かれるまで待つ。続く余計な復号も数えるよう、少し置く。 */
  const built = async run => {
    await page.evaluate(() => { document.querySelector('.dc-practice-background')?.setAttribute('data-old', ''); });
    await run(); await page.waitForSelector('.dc-practice-background:not([data-old])', { state: 'attached' }); await page.waitForTimeout(500);
  };
  const decodes = run => glbDecodes(page, () => built(run));
  await editor(); await change(page, '#practice-project-name', 'Decodes');
  const first = await exportProject(page);
  const glb = scale => {
    const project = structuredClone(first);
    project.assets = [{ id: 'wall-glb', name: 'wall.glb', mimeType: 'model/gltf-binary', data: venueFixture(d => { d.nodes[0].scale = [scale, scale, scale]; }).toString('base64') }];
    project.venue.scene = { ...project.venue.scene, kind: 'glb', assetId: 'wall-glb' };
    return project;
  };
  const venueFile = project => ({ format: 'dropcaster-venue', schemaVersion: project.schemaVersion === 3 ? 2 : 1, id: project.id, name: project.name, venue: project.venue, assets: project.assets });
  const openSavedProject = async () => { await page.locator('#practice-saved-projects').selectOption({ label: 'Decodes' }); await page.locator('#practice-open-project').click(); };
  const scene = async () => (await exportProject(page)).assets[0].data;

  // 3D を読み込む前と後
  assert.equal(await decodes(() => importProject(page, glb(1))), 1, 'importing a project before 3D is loaded');
  assert.equal(await decodes(() => importProject(page, glb(.5))), 1, 'importing a project with 3D loaded');
  assert.equal(await scene(), glb(.5).assets[0].data);
  // 同じ会場の取り込みではモデルを作り直さない。検証で復号したバイト列も持ち続けない
  assert.equal(await glbDecodes(page, async () => { await importProject(page, glb(.5)); await page.waitForTimeout(500); }), 1, 'importing the same venue only validates it');
  assert.equal(await page.evaluate(() => window.projectSession.decoded), undefined, 'the unused bytes are released');
  assert.equal(await decodes(() => importProject(page, glb(1))), 1);
  assert.equal(await decodes(() => page.locator('#practice-undo-import').click()), 1, 'returning to the previous project rebuilds its model once');
  assert.equal(await decodes(() => importProject(page, venueFile(glb(1)))), 1, 'importing a venue file with 3D loaded');
  await page.locator('#practice-save').click(); await page.waitForFunction(() => document.querySelector('#practice-saved-projects').options.length === 1);
  assert.equal(await decodes(() => importProject(page, glb(.5))), 1);
  assert.equal(await decodes(openSavedProject), 1, 'opening a saved project with 3D loaded');
  await closeEditor(page); await editor();
  assert.equal(await decodes(openSavedProject), 1, 'opening a saved project before 3D is loaded');
  await closeEditor(page); await editor();
  assert.equal(await decodes(() => importProject(page, venueFile(glb(1)))), 1, 'importing a venue file before 3D is loaded');
  await storageSaved(page);
  // /project は下書きを 2 か所で読む (作品の解決と、作業中のプロジェクトの復元)
  assert.equal(await decodes(async () => { await page.locator('#practice-open-content').click(); await page.waitForURL('**/project'); }), 1, 'opening the saved sketches from the project panel');
  assert.equal(await scene(), glb(1).assets[0].data);
  await storageSaved(page);
  await built(async () => { await page.goto('about:blank'); await page.goBack(); });
  assert.equal(await page.evaluate(() => window.glbDecodes), 1, 'opening /project directly');
  // 作品が 2 つならスライドショーで開く
  await projectControls(page);
  const show = glb(.5), second = { ...show.content[0], id: 'local-w', ref: 'w', title: 'w' };
  show.content = [show.content[0], second]; show.show = { ...show.show, contentIds: show.content.map(c => c.id) };
  await importProject(page, show); await storageSaved(page);
  assert.equal(await decodes(async () => { await page.locator('#practice-open-content').click(); await page.waitForSelector('#next-btn'); }), 1, 'opening the saved slideshow');
  // 検証は省かない: 同じ id でも中身の壊れた GLB は拒否し、プロジェクトを変えない
  const kept = await scene(), broken = glb(.5); broken.assets[0].data = venueFixture(d => { d.buffers[0].uri = '../secret.bin'; }).toString('base64');
  await projectControls(page); await importProject(page, broken);
  await page.waitForFunction(() => document.querySelector('#dc-practice-status').classList.contains('is-error'));
  assert.equal(await scene(), kept, 'a broken GLB under a known asset id is still rejected');
  await closeEditor(page);
}
// #307: 読めない 2D 配置 (新しい版で保存した・壊れている) は、利用者が何か変えるまで置き換えない。下書きに残る読める配置も同じ。
async function unreadableLayout(page, base) {
  const KEY = 'dropcaster.mappings.v2', notice = /saved 2D layout could not be read/;
  const storedLayout = () => page.evaluate(key => localStorage.getItem(key), KEY);
  const status = () => page.locator('#dc-practice-status').textContent();
  const home = () => page.evaluate(() => { const link = document.createElement('a'); link.href = '/'; document.body.append(link); link.click(); link.remove(); });
  // viewer の無い同一オリジンのページで書き換える (viewer のページからだと、離れるときに読める配置を保存してしまう)
  await page.route('**/blank-for-test', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  const reopen = async (value, route) => {
    await page.goto(base.url + '/blank-for-test'); await page.evaluate(([key, value]) => localStorage.setItem(key, value), [KEY, value]);
    await page.goto(base.url + route); await page.waitForSelector(entryButton); await observeControllers(page, base, false);
  };
  const openEditor = async () => { await page.locator(entryButton).click(); await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth > 0); await projectControls(page); };

  // 読める配置は今までどおり、変更が止まってからと離脱時に保存する
  await openEditor(); await showPanel(page, 'mappings'); await page.locator('#add-mapping-btn').click();
  const edited = (await state(page)).mappings.length; assert.ok(edited > 1);
  await page.waitForFunction(([key, count]) => JSON.parse(localStorage.getItem(key))?.mappings.length === count, [KEY, edited]);
  await storageSaved(page);
  const draft = JSON.parse(JSON.stringify((await draftProject(page, base)).venue.layout)); // undefined の項目を落とす assert.equal(draft.mappings.length, edited);

  for (const unreadable of [JSON.stringify({ ...JSON.parse(await storedLayout()), version: 3, marker: 'keep me' }), '{"version":2,']) {
    for (const route of ['/a', '/slideshow']) {
      await reopen(unreadable, route); await page.waitForTimeout(800);
      await home(); await page.waitForFunction(selector => !document.querySelector(selector), entryButton);
      assert.equal(await storedLayout(), unreadable, `${route}: leaving through the router keeps the layout`);
      await reopen(unreadable, route); await page.reload(); await page.waitForSelector(entryButton);
      assert.equal(await storedLayout(), unreadable, `${route}: reloading keeps the layout`);
    }
    // マッピングを開いて何も変えない。自動保存の待ち (600 ms) を過ぎても、下書きの配置を書き換えない
    await reopen(unreadable, '/a'); await openEditor(); await page.waitForTimeout(1500);
    assert.match(await status(), notice); assert.equal(await statusShown(page), true, 'the notice is on screen before anything changes');
    assert.equal(await page.locator('#practice-storage').textContent(), 'Not saved yet', 'the storage label does not claim the work is saved');
    assert.deepEqual(JSON.parse(JSON.stringify((await draftProject(page, base)).venue.layout)), draft, 'the readable layout stays in the draft');
    await snapshot(page, base.name + '-layout-unreadable');
    // 選ぶだけでは変更に数えない
    await page.evaluate(() => { const state = window.practiceWC.events.state.get(); window.practiceWC.applyStateFromInline({ ...state, activeOutputId: state.outputs[0].id }); });
    await page.waitForTimeout(700); assert.equal(await storedLayout(), unreadable, 'selecting an output is not a change'); assert.match(await status(), notice);
    // 名前を付けるのは明示的な確定なので書く。配置は、下書きにあった読めるもののまま残す
    await projectControls(page); await change(page, '#practice-project-name', `Named ${unreadable.length}`); await storageSaved(page);
    const named = await draftProject(page, base); assert.equal(named.name, `Named ${unreadable.length}`);
    assert.deepEqual(JSON.parse(JSON.stringify(named.venue.layout)), draft, 'naming the project keeps the readable layout'); assert.equal(await storedLayout(), unreadable);
    await closeEditor(page); await page.reload(); await page.waitForSelector(entryButton);
    assert.equal(await storedLayout(), unreadable);
  }
  // 読めるが知らない項目を持つ配置も、変えなければ書き直さない (書くと、読まずに捨てた項目が消える)
  const extended = JSON.stringify({ ...draft, future: 1 });
  await reopen(extended, '/a'); await home(); await page.waitForFunction(selector => !document.querySelector(selector), entryButton);
  assert.equal(await storedLayout(), extended, 'leaving without a change does not rewrite the layout');
  await reopen('{"version":2,', '/a');
  // 最初の変更で置き換わり、知らせは消えて、以後は通常の保存に戻る
  await openEditor(); assert.match(await status(), notice);
  await showPanel(page, 'mappings'); await page.locator('#add-mapping-btn').click();
  assert.doesNotMatch(await status(), notice);
  const count = (await state(page)).mappings.length;
  await page.waitForFunction(([key, count]) => { try { return JSON.parse(localStorage.getItem(key)).mappings.length === count; } catch { return false; } }, [KEY, count]);
  await storageSaved(page); assert.equal((await draftProject(page, base)).venue.layout.mappings.length, count);
  await closeEditor(page);
}
// #310: 2D で作れる配置は、必ずプロジェクトとして保存・書き出しできる。上限を超える操作と読込は採らず、理由を出す。
async function layoutLimits(page, base) {
  await page.locator(entryButton).click(); await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth > 0);
  const alerts = []; page.on('dialog', dialog => { alerts.push(dialog.message()); void dialog.accept(); });
  const plain = async () => JSON.parse(JSON.stringify(await state(page)));
  const importSettings = async value => inProjectPanel(page, async () => {
    const before = await state(page), seen = alerts.length;
    const chooser = page.waitForEvent('filechooser'); await page.locator('#import-settings-btn').click();
    await (await chooser).setFiles({ name: 'settings.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(value)) });
    for (let i = 0; i < 100 && alerts.length === seen && JSON.stringify(await state(page)) === JSON.stringify(before); i++) await page.waitForTimeout(50);
    return alerts.slice(seen);
  });
  const face = (id, x = 0) => ({ id, name: id, source: { x: 0, y: 0, width: 100, height: 100 }, quad: { topLeft: { x, y: 0 }, topRight: { x: x + 100, y: 0 }, bottomRight: { x: x + 100, y: 100 }, bottomLeft: { x, y: 100 } } });
  const mask = { kind: 'mask', id: 'mask', name: 'mask', points: Array.from({ length: 4096 }, (_, i) => ({ x: 500 + 300 * Math.cos(i / 4096 * 2 * Math.PI), y: 500 + 300 * Math.sin(i / 4096 * 2 * Math.PI) })) };
  const output = (id, x) => ({ id, name: id, position: { x, y: 0 }, size: { width: 1920, height: 1080 } });
  const edge = [output('o0', 0), output('o1', 1920), output('o2', 3840), output('o'.repeat(200), 1_000_000 - 1920)];
  // 5 つの上限すべてがちょうどの配置
  const full = { version: 2, canvas: { width: 1_000_000, height: 1080 }, outputs: edge, activeId: 'm0', activeOutputId: 'o0',
    mappings: [face('m0'), face('x'.repeat(200), -1_000_000), ...Array.from({ length: 253 }, (_, i) => face(`m${i + 1}`, i)), mask] };
  assert.equal(full.mappings.length, 256);
  // 上限を超える読込は、今の配置を変えずに拒否する
  const original = await plain();
  for (const [bad, reason] of [[{ ...full, outputs: [...edge, output('o4', 5760)] }, /up to 4 outputs/], [{ ...full, mappings: [...full.mappings, face('one-more')] }, /up to 256/],
    [{ ...full, mappings: [{ ...mask, points: [...mask.points, { x: 0, y: 0 }] }] }, /up to 4,096 points/], [{ ...full, mappings: [face('m0'), face('m0')] }, /repeated/],
    [{ ...full, mappings: [face('m0', 999_901)] }, /1,000,000 px/]]) {
    const [message, ...rest] = await importSettings(bad); assert.match(message, /^Failed to load\. /); assert.match(message, reason); assert.equal(rest.length, 0); assert.deepEqual(await plain(), original);
  }
  assert.deepEqual(await importSettings(full), []); assert.deepEqual(await plain(), full);
  // 256 個ある間は足せず、理由が出る
  await showPanel(page, 'mappings'); const limit = page.locator('#mappings-limit');
  assert.equal(await limit.textContent(), 'Surfaces and masks: up to 256 in total.'); assert.equal(await limit.isVisible(), true);
  for (const id of ['#add-mapping-btn', '#add-mask-btn', '#duplicate-mapping-btn']) assert.equal(await page.locator(id).isDisabled(), true, `${id} is disabled at the limit`);
  await snapshot(page, base.name + '-layout-limit-items');
  // 保存・再読み込み・書き出し・取り込みができる
  await projectControls(page); await storageSaved(page); const exported = await exportProject(page);
  assert.deepEqual(exported.venue.layout, full);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('dropcaster.mappings.v2')).mappings.length === 256);
  await closeEditor(page); await page.reload(); await page.waitForSelector(entryButton); await observeControllers(page, base, false);
  await page.locator(entryButton).click(); await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth > 0);
  assert.deepEqual(await plain(), full, 'the layout at the limits survives a reload');
  await importProject(page, exported); assert.deepEqual(await plain(), full, 'the exported package loads back');
  // 上限を超えるパッケージは、原因を指す理由で拒否する
  await importProject(page, { ...exported, venue: { ...exported.venue, layout: { ...full, mappings: [...full.mappings, face('one-more')] } } });
  assert.match(await page.locator('#dc-practice-status').textContent(), /Surfaces and masks: up to 256/); assert.deepEqual(await plain(), full);
  // 1 つ消すと足せる
  await showPanel(page, 'mappings'); await page.locator('#mappings-list [data-id="m0"] .remove-btn').click();
  assert.equal(await limit.isHidden(), true); assert.equal(await page.locator('#add-mapping-btn').isEnabled(), true);
  // 出力の位置・大きさと隅の数値入力は、範囲外を採らずに理由を出す
  const small = { version: 2, canvas: { width: 1920, height: 1080 }, outputs: [output('o0', 0)], activeId: 'm0', activeOutputId: 'o0', mappings: [face('m0')] };
  await importSettings(small); await showPanel(page, 'outputs');
  const outputError = page.locator('#output-layout-error');
  for (const [field, value, kept] of [['x', 2_000_000, '0'], ['h', 1_000_001, '1080']]) {
    await change(page, `#output-${field}-input`, value);
    assert.equal(await page.locator(`#output-${field}-input`).inputValue(), kept); assert.equal(await outputError.isVisible(), true);
    assert.match(await outputError.textContent(), /Not changed.*1,000,000 px/); assert.deepEqual(await plain(), small);
  }
  await snapshot(page, base.name + '-layout-limit-range');
  await change(page, '#output-y-input', 5); await change(page, '#output-x-input', 2_000_000); assert.equal(await outputError.isVisible(), true);
  await page.locator('#dc-undo-btn').click(); assert.equal(await outputError.isHidden(), true, 'the reason goes away once the output changes');
  await change(page, '#output-x-input', 1_000_000 - 1920); assert.equal(await outputError.isHidden(), true); assert.equal((await state(page)).outputs[0].position.x, 998_080);
  await showPanel(page, 'mappings'); await change(page, '#mapping-tr-x-input', 1_000_001);
  assert.equal(await page.locator('#mapping-tr-x-input').inputValue(), '100.0'); assert.match(await page.locator('#mapping-corner-error').textContent(), /Not changed.*1,000,000 px/);
  // ペンは 4,096 点で止まり、理由が出る。閉じることはできる
  await importSettings({ ...small, activeId: 'mask', mappings: [{ ...mask, drafting: true, points: mask.points.slice(0, 4095) }, face('m0')] }); await showPanel(page, 'mappings');
  const host = await page.locator('#output-stage').boundingBox(), press = () => page.mouse.click(host.x + host.width / 2, host.y + host.height / 2);
  assert.equal(await limit.isHidden(), true); await press(); assert.equal((await state(page)).mappings[0].points.length, 4096);
  assert.equal(await limit.textContent(), 'A mask can have up to 4,096 points.');
  await press(); assert.equal((await state(page)).mappings[0].points.length, 4096);
  await page.keyboard.press('Enter'); assert.equal((await state(page)).mappings[0].drafting ?? false, false);
  await projectControls(page); await storageSaved(page);
  // 以前の版で上限を超えて作った配置は開ける。保存できない理由が出て、減らせば保存に戻る
  const over = { ...small, mappings: Array.from({ length: 257 }, (_, i) => face(`m${i}`)) };
  await page.route('**/blank-for-test', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  await page.goto(base.url + '/blank-for-test'); await page.evaluate(value => localStorage.setItem('dropcaster.mappings.v2', value), JSON.stringify(over));
  await page.goto(base.url + '/a'); await page.waitForSelector(entryButton); await observeControllers(page, base, false);
  await page.locator(entryButton).click(); await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth > 0);
  assert.equal((await state(page)).mappings.length, 257);
  await showPanel(page, 'mappings'); await page.locator('#mappings-list [data-id="m3"] .lock-btn').click();
  await projectControls(page); await page.waitForFunction(() => /Not saved.*up to 256/.test(document.querySelector('#practice-storage').textContent));
  await showPanel(page, 'mappings'); await page.locator('#mappings-list [data-id="m5"] .remove-btn').click();
  await projectControls(page); await storageSaved(page); assert.equal((await draftProject(page, base)).venue.layout.mappings.length, 256);
}
async function cancellation(page) {
  let release;
  await page.route('**/practice/PracticePanel.ts', async route => { await new Promise(resolve => { release = resolve; }); await route.continue(); });
  await page.locator(entryButton).click(); await page.locator('#preview-tab').click();
  await page.waitForSelector('#practice-stop');
  await page.waitForFunction(() => window.practiceWC.events.stream.get());
  await page.evaluate(() => { window.pendingTrack = window.practiceWC.events.stream.get().getVideoTracks()[0]; });
  await closeEditor(page);
  assert.equal(await page.evaluate(() => window.pendingTrack.readyState), 'ended');
  assert.ok(release, 'panel module is pending'); release();
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#dc-practice-canvas').count(), 0);
  assert.equal(await page.evaluate(() => window.practiceWC.hasStreamConsumers()), false);
  await start(page);
  await page.evaluate(() => { window.stoppedTrack = window.practiceWC.events.stream.get().getVideoTracks()[0]; window.practiceWC.stopCanvasStreaming(); });
  assert.equal(await page.locator('#dc-inline-editor').isHidden(), true, 'explicit stop cancels the practice consumer');
  assert.equal(await page.evaluate(() => window.stoppedTrack.readyState), 'ended');
  await start(page);
}

async function loading(page) {
  let release;
  await page.route('**/sketches/w/index.html', async route => {
    await new Promise(resolve => { release = resolve; });
    await route.fulfill({ contentType: 'text/html', body: sketchHtml(320, '', true, 5500) });
  });
  await page.evaluate(() => { const link=document.createElement('a');link.href='/w';document.body.append(link);link.click();link.remove(); });
  await page.locator(entryButton).click(); await page.locator('#preview-tab').click();
  await page.waitForSelector('#dc-practice-canvas');
  await page.waitForFunction(() => document.querySelector('#dc-practice-status').textContent.includes('Waiting'));
  await closeEditor(page);
  assert.equal(await page.locator('#dc-inline-editor').isHidden(), true, 'stop works while the iframe is loading');
  assert.ok(release); release();
  await start(page, 320); // Canvas arrives later than the previous five-second readiness timeout.
  await closeEditor(page);
}

async function sample(page, base) {
  await page.goto(base.url + '/practice');
  await page.locator('#preview-tab').click();
  await page.waitForSelector('#dc-practice-canvas');
  await page.waitForFunction(() => document.querySelector('#source-video').videoWidth === 1920);
  const project = await exportProject(page);
  assert.equal(project.content[0].kind, 'builtin'); assert.equal(project.content[0].ref, 'checkerboard');
  await projectControls(page); await page.locator('#practice-open-content').click(); await page.waitForURL('**/project');
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 1920);
  assert.equal(page.context().pages().length, 1);
  await snapshot(page, base.name + '-sample');
}

/** 編集の Undo / Redo (#161): 1 操作 = 1 件、選択だけでは積まない、入力欄の Cmd+Z は奪わない、保存と一致する。 */
async function history(page, base) {
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  const undoBtn = page.locator('#dc-undo-btn'), redoBtn = page.locator('#dc-redo-btn');
  // 全幅の履歴バーは無く、3 カラムは画面上端から始まる。Undo / Redo はツールカラムの見出しにある (#215)。
  assert.equal(await page.locator('.dc-edit-toolbar').count(), 0, 'no full-width history bar');
  assert.equal((await page.locator('.control-container').boundingBox()).y, (await page.locator('#dc-inline-editor').boundingBox()).y, 'columns start at the top of the editor');
  assert.equal(await page.locator('.tool-column > .column-header .dc-history #dc-undo-btn').count(), 1, 'history lives in the tool heading');
  assert.equal(await undoBtn.isDisabled(), true, 'nothing to undo on entry');
  assert.equal(await redoBtn.isDisabled(), true);
  // 押せないことはアイコンを淡くして示し、汎用の button:disabled の塗りを付けない (ホバー中も)
  const look = el => { const s = getComputedStyle(el); return { background: s.backgroundColor, opacity: Number(s.opacity) }; };
  const clear = 'rgba(0, 0, 0, 0)';
  for (const btn of [undoBtn, redoBtn]) {
    const idle = await btn.evaluate(look);
    assert.equal(idle.background, clear, 'a disabled history button has no fill');
    assert.ok(idle.opacity < 0.5, 'a disabled history button dims its icon');
    await btn.hover();
    assert.equal((await btn.evaluate(look)).background, clear, 'hovering a disabled history button adds no fill');
  }
  if (artifactDir) await page.locator('.tool-column > .column-header').screenshot({ path: resolve(artifactDir, base.name + '-history-disabled.png') });
  await showPanel(page, 'outputs');
  // 出力設定の数値欄: Escape は取消 (欄・state・書き出し JSON が編集前のまま、履歴も積まない) (#113)
  const outputLayout = async () => { const o = (await state(page)).outputs[0]; return { x: o.position.x, y: o.position.y, w: o.size.width, h: o.size.height }; };
  const layoutBefore = await outputLayout();
  for (const [field, typed] of [['x', 174], ['y', 33], ['w', 777], ['h', 555], ['w', '']]) {
    const input = page.locator(`#output-${field}-input`);
    await input.fill(String(typed)); await input.press('Escape');
    assert.equal(await input.inputValue(), String(layoutBefore[field]), `Escape restores the ${field} field (typed "${typed}")`);
    assert.deepEqual(await outputLayout(), layoutBefore, `Escape on ${field} keeps the output layout`);
    assert.equal(await undoBtn.isDisabled(), true, `Escape on ${field} adds no history`);
  }
  const exportedLayout = (await exportProject(page)).venue.layout.outputs[0];
  assert.deepEqual({ x: exportedLayout.position.x, y: exportedLayout.position.y, w: exportedLayout.size.width, h: exportedLayout.size.height }, layoutBefore, 'the exported project keeps the pre-edit layout');
  await page.locator('#output-y-input').fill('12'); await page.locator('#output-y-input').press('Enter');
  assert.equal((await outputLayout()).y, 12, 'Enter commits the typed value');
  await undoBtn.click();
  assert.deepEqual(await outputLayout(), layoutBefore);
  assert.equal(await undoBtn.isDisabled(), true);
  const ids = async () => (await state(page)).mappings.map(m => m.id);
  const initialIds = await ids();

  // 追加 → Undo → Redo
  await showPanel(page, 'mappings'); await page.locator('#add-mapping-btn').click();
  const addedIds = await ids();
  assert.equal(addedIds.length, initialIds.length + 1);
  await undoBtn.click();
  assert.deepEqual(await ids(), initialIds, 'undo removes the added mapping');
  assert.equal(await redoBtn.isDisabled(), false);
  await redoBtn.click();
  assert.deepEqual(await ids(), addedIds, 'redo restores it with the same id');
  assert.equal(await redoBtn.isDisabled(), true);

  // 選択の切替だけでは履歴が増えない (次の Undo は追加を取り消す)
  const activeAfterRedo = (await state(page)).activeId;
  const other = addedIds.find(id => id !== activeAfterRedo);
  await page.locator(`.mapping-list-item[data-id="${other}"] .name`).click();
  assert.equal((await state(page)).activeId, other);
  assert.equal(await redoBtn.isDisabled(), true, 'selection does not create history');

  // 四隅のドラッグ 1 回 = 1 件 (途中の毎フレームの確定は積まない)
  await page.locator('#mapping-tab').click();
  const corner = page.locator('#output-stage .quad-handle[data-corner="topLeft"]');
  const box = await corner.boundingBox();
  const beforeDrag = (await state(page)).mappings.find(m => m.id === other).quad;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width / 2 + i * 3, box.y + box.height / 2 + i * 2);
  await page.mouse.up();
  const afterDrag = (await state(page)).mappings.find(m => m.id === other).quad;
  assert.notDeepEqual(afterDrag, beforeDrag, 'the drag moved the corner');
  await page.keyboard.press('ControlOrMeta+z');
  assert.deepEqual((await state(page)).mappings.find(m => m.id === other).quad, beforeDrag, 'one undo reverts the whole drag');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  assert.deepEqual((await state(page)).mappings.find(m => m.id === other).quad, afterDrag, 'redo replays the whole drag');

  // 矢印キーの連続入力 = 1 件
  await corner.click();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  const nudged = (await state(page)).mappings.find(m => m.id === other).quad;
  assert.ok(nudged.topLeft.x > afterDrag.topLeft.x, 'arrow keys nudged the corner');
  await page.keyboard.press('ControlOrMeta+z');
  assert.deepEqual((await state(page)).mappings.find(m => m.id === other).quad, afterDrag, 'one undo reverts the whole nudge run');

  // 削除 → Undo で同じ ID・同じ位置に戻る
  const beforeRemove = await ids();
  await page.locator(`.mapping-list-item[data-id="${other}"] .remove-btn`).click();
  assert.ok(!(await ids()).includes(other));
  await undoBtn.click();
  assert.deepEqual(await ids(), beforeRemove, 'undo restores the removed mapping in place');

  // 1 回で確定する操作 (表示切替・名前変更・出力の数値入力) はそれぞれ 1 件
  const undoRestores = async (label, act) => {
    const before = await state(page);
    await act();
    const changed = await state(page);
    assert.notDeepEqual({ m: changed.mappings, o: changed.outputs }, { m: before.mappings, o: before.outputs }, `${label} changed the state`);
    // 数値入力の後はフォーカスが次の入力欄にあり、Cmd/Ctrl+Z は文字入力の Undo になるのでボタンで戻す
    await undoBtn.click();
    const after = await state(page);
    assert.deepEqual({ m: after.mappings, o: after.outputs }, { m: before.mappings, o: before.outputs }, `one undo reverts ${label}`);
  };
  await undoRestores('toggle', () => page.locator(`.mapping-list-item[data-id="${other}"] .toggle-btn`).click());
  await undoRestores('rename', async () => {
    await page.locator(`.mapping-list-item[data-id="${other}"] .name`).dblclick();
    await page.locator('.mapping-list-item .name-input').fill('renamed'); await page.locator('.mapping-list-item .name-input').press('Enter');
  });
  await showPanel(page, 'outputs'); await undoRestores('output x', () => change(page, '#output-x-input', 40)); await showPanel(page, 'mappings');

  // ソースの crop ドラッグ 1 回 = 1 件
  await undoRestores('crop drag', async () => {
    const handle = await page.locator('#selection-box .handle-se').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(handle.x + handle.width / 2 - i * 6, handle.y + handle.height / 2 - i * 4);
    await page.mouse.up();
  });

  // マスクのペン描画: 描画中は Undo できず、描き終えた 1 件を Undo するとマスクごと消える
  const beforeMask = await ids();
  await page.locator('#add-mask-btn').click();
  assert.equal(await undoBtn.isDisabled(), true, 'undo is disabled while drawing a mask');
  const host = await page.locator('#output-stage .dc-canvas-host').boundingBox();
  for (const [fx, fy] of [[.2, .2], [.45, .25], [.3, .5]]) await page.mouse.click(host.x + host.width * fx, host.y + host.height * fy);
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal((await state(page)).mappings.find(m => m.drafting)?.points.length, 3, 'Cmd/Ctrl+Z does not touch a mask being drawn');
  await page.keyboard.press('Enter');
  assert.equal((await state(page)).mappings.some(m => m.drafting), false, 'the mask is closed');
  assert.equal(await undoBtn.isDisabled(), false);
  await undoBtn.click();
  assert.deepEqual(await ids(), beforeMask, 'one undo removes the whole drawn mask');
  await redoBtn.click();
  assert.equal((await ids()).length, beforeMask.length + 1, 'redo brings the closed mask back');
  await undoBtn.click();

  // 最後の 1 個まで削除でき、マスクだけが残っても消せる。空の一覧から追加し直せ、Undo で元に戻る (#327)
  const beforeEmpty = await state(page);
  const pageErrors = []; const onPageError = e => pageErrors.push(e.message); page.on('pageerror', onPageError);
  await page.locator('#add-mask-btn').click();
  for (const [fx, fy] of [[.2, .2], [.45, .25], [.3, .5]]) await page.mouse.click(host.x + host.width * fx, host.y + host.height * fy);
  await page.keyboard.press('Enter');
  const lastMask = (await state(page)).mappings.find(m => m.kind === 'mask');
  for (const id of beforeEmpty.mappings.map(m => m.id)) await page.locator(`.mapping-list-item[data-id="${id}"] .remove-btn`).click();
  assert.deepEqual(await ids(), [lastMask.id], 'only the mask is left');
  const lastRemove = page.locator(`.mapping-list-item[data-id="${lastMask.id}"] .remove-btn`);
  assert.equal(await lastRemove.isDisabled(), false, 'the remove button of the last remaining mask is enabled');
  await lastRemove.click();
  assert.deepEqual(await ids(), [], 'the last remaining mask can be removed');
  assert.equal((await state(page)).activeId, '', 'no item is active in an empty list');
  assert.equal(await page.locator('.mapping-list-item').count(), 0, 'the list shows no rows');
  assert.equal(await page.locator('#output-stage .quad-handle:visible, #output-stage .mask-vertex-handle:visible').count(), 0, 'no edit handle is left on the stage of an empty list');
  await page.locator('#add-mapping-btn').click();
  assert.equal((await ids()).length, 1, 'a mapping can be added back to the empty list');
  assert.equal((await state(page)).activeId, (await ids())[0], 'the added mapping is active');
  assert.equal(await page.locator('#output-stage .quad-handle:visible').count() > 0, true, 'the added mapping shows its handles again');
  for (let i = 0; i < beforeEmpty.mappings.length + 3; i++) await undoBtn.click();
  assert.deepEqual((await state(page)).mappings, beforeEmpty.mappings, 'undo brings every removed item back and drops the drawn mask');
  page.off('pageerror', onPageError);
  assert.deepEqual(pageErrors, [], 'an empty list raises no page errors');

  // 名前の入力欄では Cmd/Ctrl+Z は文字入力の Undo で、編集の履歴は動かない
  const beforeRename = await state(page);
  await page.locator(`.mapping-list-item[data-id="${other}"] .name`).dblclick();
  const input = page.locator('.mapping-list-item .name-input');
  await moveCaret(input, 'end'); await input.pressSequentially('xyz');
  await input.press('ControlOrMeta+z');
  assert.deepEqual(await state(page), beforeRename, 'undo inside the name field leaves the mapping history alone');
  await input.press('Escape');

  // Undo 後の状態がそのまま保存される
  await undoBtn.click();
  await page.waitForFunction(expected => {
    const raw = localStorage.getItem('dropcaster.mappings.v2');
    return !!raw && JSON.stringify(JSON.parse(raw).mappings) === expected;
  },
    JSON.stringify((await state(page)).mappings));
  await snapshot(page, 'history');
  await closeEditor(page);
}
/** 面・マスクの複製 (#191)。元のすぐ前面に 20px ずらして入り、複製した側が選ばれる。複製を編集しても元と出力は変わらず、Undo / Redo の 1 件になる。 */
async function duplicate(page, base) {
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  const undoBtn = page.locator('#dc-undo-btn'), redoBtn = page.locator('#dc-redo-btn'), dupBtn = page.locator('#duplicate-mapping-btn');
  const plain = value => JSON.parse(JSON.stringify(value));
  const current = async () => plain(await state(page));
  const shifted = p => ({ x: p.x + 20, y: p.y + 20 });
  const rows = () => page.locator('#mappings-list .mapping-list-item').evaluateAll(els => els.map(el => el.dataset.id));
  const drag = async (locator, dx, dy) => {
    const box = await locator.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x + dx * i / 8, y + dy * i / 8);
    await page.mouse.up();
  };
  // 操作部は一覧の下、追加ボタンの行の次にある。
  assert.equal(await page.locator('#dc-tool-panel-mappings .mappings-add-buttons + .mappings-item-buttons > #duplicate-mapping-btn').count(), 1, 'the duplicate button sits under the add buttons');
  assert.equal(await dupBtn.innerText(), 'Duplicate selected');
  assert.match(await dupBtn.getAttribute('title'), /in front of the original/);
  // 元の面: crop を既定から変え、名前を付ける。
  await drag(page.locator('#selection-box .handle-se'), -48, -32);
  await page.locator('.mapping-list-item .name').dblclick();
  await page.locator('.mapping-list-item .name-input').fill('wall'); await page.locator('.mapping-list-item .name-input').press('Enter');
  // 出力ウィンドウを開いておき、複製と編集がそこへ届くことも見る。
  await showPanel(page, 'outputs');
  const popupPromise = page.waitForEvent('popup'); await page.locator('#outputs-list .open-btn').first().click();
  const popup = await popupPromise;
  const outMappings = () => popup.locator('#dc-output-canvas .dc-out-mapping').evaluateAll(els => els.map(el => el.style.transform));
  const outMasks = () => popup.locator('#dc-output-canvas .dc-out-mask polygon').evaluateAll(els => els.map(el => el.getAttribute('points')));
  const outputShows = (selector, count) => popup.waitForFunction(([s, n]) => document.querySelectorAll(s).length === n, [selector, count]);
  await outputShows('#dc-output-canvas .dc-out-mapping', 1);
  await showPanel(page, 'mappings'); await page.locator('#mapping-tab').click();

  // ── 面の複製
  const before = await current(), wall = before.mappings[0], [wallOut] = await outMappings();
  assert.equal(before.mappings.length, 1); assert.equal(wall.name, 'wall');
  assert.notDeepEqual(wall.source, { x: 0, y: 0, width: 100, height: 100 }, 'the original has a non-default crop');
  await snapshot(page, `${base.name}-duplicate-mapping-before`);
  await dupBtn.click();
  const duplicated = await current(), copy = duplicated.mappings[0];
  assert.deepEqual(duplicated.mappings.map(m => m.id), [copy.id, wall.id], 'the copy goes right in front of the original');
  assert.notEqual(copy.id, wall.id); assert.equal(duplicated.activeId, copy.id, 'the copy is selected');
  assert.equal(copy.name, 'wall copy');
  assert.deepEqual(copy.source, wall.source, 'the copy keeps the crop');
  assert.deepEqual(copy.quad, { topLeft: shifted(wall.quad.topLeft), topRight: shifted(wall.quad.topRight), bottomRight: shifted(wall.quad.bottomRight), bottomLeft: shifted(wall.quad.bottomLeft) }, 'the copy is offset 20px right and down');
  assert.deepEqual(duplicated.mappings[1], wall, 'the original is untouched');
  assert.deepEqual(await rows(), [copy.id, wall.id]);
  assert.equal(await page.locator(`.mapping-list-item[data-id="${copy.id}"].active .name`).innerText(), 'wall copy');
  assert.equal(await page.locator('.mapping-list-item.active').count(), 1);
  await outputShows('#dc-output-canvas .dc-out-mapping', 2);
  const [wallOutAfter, copyOut] = await outMappings();
  assert.equal(wallOutAfter, wallOut, 'the original is drawn as before in the output window');
  assert.notEqual(copyOut, wallOut, 'the copy is drawn at its own place in the output window');
  await snapshot(page, `${base.name}-duplicate-mapping-after`);
  // Undo / Redo の 1 件。Redo は同じ ID・順序・選択を戻す。
  await undoBtn.click();
  assert.deepEqual(await current(), before, 'one undo removes the copy and reselects the original');
  await outputShows('#dc-output-canvas .dc-out-mapping', 1);
  await redoBtn.click();
  assert.deepEqual(await current(), duplicated, 'redo restores the copy with the same id, order and selection');
  assert.equal(await redoBtn.isDisabled(), true);
  await outputShows('#dc-output-canvas .dc-out-mapping', 2);
  // 複製した側の四隅・crop を動かしても、元の面と、出力ウィンドウでの元の面は変わらない。
  await drag(page.locator('#output-stage .quad-handle[data-corner="topLeft"]'), 36, 24);
  await drag(page.locator('#selection-box .handle-se'), -30, -20);
  const edited = await current();
  assert.notDeepEqual(edited.mappings[0].quad, copy.quad, 'the corner drag moved the copy');
  assert.notDeepEqual(edited.mappings[0].source, copy.source, 'the crop drag changed the copy');
  assert.deepEqual(edited.mappings[1], wall, 'editing the copy leaves the original alone');
  await popup.waitForFunction(old => [...document.querySelectorAll('#dc-output-canvas .dc-out-mapping')].at(-1).style.transform !== old, copyOut);
  assert.equal((await outMappings())[0], wallOut, 'editing the copy leaves the original alone in the output window');
  await snapshot(page, `${base.name}-duplicate-mapping-edited`);

  // ── 表示 OFF の面を複製すると OFF のまま
  // 編集キャンバスでは停止中の面を消さず、薄い映像と破線で描き分ける (#319)
  const opacity = selector => page.locator(selector).evaluate(el => Number(getComputedStyle(el).opacity));
  const wallPreview = `.preview-mapping.inactive[data-mapping-id="${wall.id}"]`;
  assert.ok(await opacity(`${wallPreview} > video`) > 0.5, 'a shown inactive mapping is drawn as before');
  await page.locator(`.mapping-list-item[data-id="${wall.id}"] .toggle-btn`).click();
  await page.locator(`${wallPreview}.disabled`).waitFor();
  assert.ok(await opacity(`${wallPreview} > video`) < 0.3, 'a hidden inactive mapping is drawn faintly in the editor');
  assert.equal(await page.locator(`${wallPreview} + .preview-mapping-outline.disabled`).count(), 1, 'its outline is drawn as the hidden one');
  assert.equal(await page.locator('#cropped-container.disabled').count(), 0, 'the shown active copy is not dimmed');
  await outputShows('#dc-output-canvas .dc-out-mapping', 1);
  await snapshot(page, `${base.name}-hidden-mapping-inactive`);
  await page.locator(`.mapping-list-item[data-id="${wall.id}"] .name`).click();
  await page.locator('#cropped-container.disabled').waitFor();
  assert.ok(await opacity('#cropped-container > video') < 0.3, 'a hidden active mapping is drawn faintly in the editor');
  assert.equal(await page.locator('.cropped-outline.disabled').count(), 1);
  assert.equal(await page.locator('#selection-box.disabled').count(), 1, 'the source selection of a hidden active mapping is faint too');
  assert.equal(await page.locator('.preview-mapping.inactive.disabled').count(), 0, 'the shown copy is not dimmed');
  await dupBtn.click();
  const hidden = await current();
  assert.ok(![copy.id, wall.id].includes(hidden.activeId), 'the second copy has its own id');
  assert.deepEqual(hidden.mappings.map(m => m.id), [copy.id, hidden.activeId, wall.id], 'the second copy goes between the first copy and the original');
  assert.equal(hidden.mappings[1].enabled, false, 'a hidden original gives a hidden copy');
  assert.equal(await page.locator(`.mapping-list-item[data-id="${hidden.mappings[1].id}"].disabled.active`).count(), 1);
  await undoBtn.click(); await undoBtn.click();
  assert.deepEqual((await current()).mappings, edited.mappings, 'undoing the copy and the toggle returns to the two visible mappings');
  assert.equal(await page.locator('.preview-mapping.disabled, #cropped-container.disabled, .dc-quad-outline.disabled, #selection-box.disabled').count(), 0, 'showing it again draws it as before');

  // ── マスクの複製
  await page.locator('#add-mask-btn').click();
  const host = await page.locator('#output-stage .dc-canvas-host').boundingBox();
  for (const [fx, fy] of [[.3, .3], [.55, .32], [.42, .6]]) await page.mouse.click(host.x + host.width * fx, host.y + host.height * fy);
  await page.keyboard.press('Enter');
  await outputShows('#dc-output-canvas .dc-out-mask polygon', 1);
  const drawn = await current();
  // 停止中のマスクも編集キャンバスに残し、薄い塗りと破線で描き分ける (#319)
  const pillarPreview = `.preview-mask[data-mapping-id="${drawn.activeId}"]`;
  const maskFill = () => page.locator(`${pillarPreview} polyline`).evaluate(el => getComputedStyle(el).fill);
  const shownFill = await maskFill();
  await page.locator(`.mapping-list-item[data-id="${drawn.activeId}"] .toggle-btn`).click();
  await page.locator(`${pillarPreview}.disabled`).waitFor();
  await outputShows('#dc-output-canvas .dc-out-mask polygon', 0);
  assert.notEqual(await maskFill(), shownFill, 'a hidden mask is filled faintly in the editor');
  await snapshot(page, `${base.name}-hidden-mask`);
  await page.locator(`.mapping-list-item[data-id="${drawn.activeId}"] .toggle-btn`).click();
  await outputShows('#dc-output-canvas .dc-out-mask polygon', 1);
  assert.equal(await page.locator(`${pillarPreview}.disabled`).count(), 0);
  assert.equal(await maskFill(), shownFill, 'showing it again fills it as before');
  const beforeMask = await current(), pillar = beforeMask.mappings[0];
  assert.equal(pillar.kind, 'mask'); assert.equal(pillar.points.length, 3); assert.equal(beforeMask.activeId, pillar.id);
  const [pillarOut] = await outMasks();
  await snapshot(page, `${base.name}-duplicate-mask-before`);
  await dupBtn.click();
  const maskDuplicated = await current(), maskCopy = maskDuplicated.mappings[0];
  assert.deepEqual(maskDuplicated.mappings.map(m => m.id), [maskCopy.id, ...beforeMask.mappings.map(m => m.id)], 'the mask copy goes right in front of the original mask');
  assert.equal(new Set(maskDuplicated.mappings.map(m => m.id)).size, maskDuplicated.mappings.length, 'ids stay unique');
  assert.equal(maskCopy.kind, 'mask'); assert.ok(!maskCopy.drafting, 'the mask copy is not being drawn');
  assert.equal(maskCopy.name, `${pillar.name} copy`);
  assert.equal(maskDuplicated.activeId, maskCopy.id, 'the mask copy is selected');
  assert.deepEqual(maskCopy.points, pillar.points.map(shifted), 'the mask copy is offset 20px right and down');
  assert.deepEqual(maskDuplicated.mappings[1], pillar, 'the original mask is untouched');
  assert.equal(await page.locator(`.mapping-list-item[data-id="${maskCopy.id}"].is-mask.active .kind-badge`).count(), 1);
  await outputShows('#dc-output-canvas .dc-out-mask polygon', 2);
  const maskCopyOut = maskCopy.points.map(p => `${p.x},${p.y}`).join(' ');
  assert.deepEqual(await outMasks(), [pillarOut, maskCopyOut], 'the output window draws both masks, the copy in front');
  await snapshot(page, `${base.name}-duplicate-mask-after`);
  await undoBtn.click();
  assert.deepEqual(await current(), beforeMask, 'one undo removes the mask copy and reselects the original mask');
  await redoBtn.click();
  assert.deepEqual(await current(), maskDuplicated, 'redo restores the mask copy with the same id, order and selection');
  // 複製したマスクの頂点を動かしても、元のマスクは変わらない。
  await drag(page.locator('#output-stage .mask-vertex-handle').first(), 30, -18);
  const maskEdited = await current();
  assert.notDeepEqual(maskEdited.mappings[0].points, maskCopy.points, 'the vertex drag moved the mask copy');
  assert.deepEqual(maskEdited.mappings[1], pillar, 'editing the mask copy leaves the original mask alone');
  await popup.waitForFunction(old => [...document.querySelectorAll('#dc-output-canvas .dc-out-mask polygon')].at(-1).getAttribute('points') !== old, maskCopyOut);
  assert.equal((await outMasks())[0], pillarOut, 'editing the mask copy leaves the original mask alone in the output window');
  await snapshot(page, `${base.name}-duplicate-mask-edited`);

  // ── ペン描画中は複製できない (押しても、描画中のマスクも他の項目も増えない)
  await page.locator('#add-mask-btn').click();
  assert.equal(await dupBtn.evaluate(el => getComputedStyle(el).pointerEvents), 'none', 'the duplicate button is inert while drawing a mask');
  await page.mouse.click(host.x + host.width * .7, host.y + host.height * .7); await page.mouse.click(host.x + host.width * .8, host.y + host.height * .7);
  const drawing = await current();
  await dupBtn.evaluate(el => el.click());
  assert.deepEqual(await current(), drawing, 'a mask being drawn is not duplicated');
  await page.keyboard.press('Escape');
  assert.deepEqual((await current()).mappings, maskEdited.mappings, 'cancelling the drawing leaves the duplicated items as they were');

  // ── 保存: 自動保存・設定 JSON・プロジェクトの書き出しに複製がそのまま入り、読み込むと同じ項目に戻る
  const saved = await current();
  await page.waitForFunction(expected => {
    const raw = localStorage.getItem('dropcaster.mappings.v2');
    return !!raw && JSON.stringify(JSON.parse(raw).mappings) === expected;
  }, JSON.stringify(saved.mappings));
  const settings = await inProjectPanel(page, async () => {
    return readJsonDownload(await receiveDownload(page, () => page.locator('#export-settings-btn').click()));
  });
  assert.deepEqual(settings.mappings, saved.mappings, 'the settings JSON holds the copies');
  assert.equal(settings.version, 2);
  assert.deepEqual((await exportProject(page)).venue.layout.mappings, saved.mappings, 'the exported project holds the copies');
  await page.locator(`.mapping-list-item[data-id="${maskEdited.mappings[0].id}"] .remove-btn`).click();
  assert.equal((await current()).mappings.length, saved.mappings.length - 1);
  await inProjectPanel(page, async () => {
    const chooser = page.waitForEvent('filechooser'); await page.locator('#import-settings-btn').click();
    await (await chooser).setFiles({ name: 'settings.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(settings)) });
    await page.waitForFunction(n => window.practiceWC.events.state.get().mappings.length === n, saved.mappings.length);
  });
  // 読み込みは閉じたマスクの drafting: false を落とす (複製より前からの正規化) ので、それ以外を比べる。
  const parsed = mappings => mappings.map(({ drafting, ...m }) => m);
  assert.deepEqual(parsed((await current()).mappings), parsed(saved.mappings), 'importing the settings JSON restores the copies');

  // ── 日本語では「<元の名前> のコピー」
  await page.evaluate(async modules => (await import(`${modules}/i18n/index.ts`)).setLang('ja'), base.modules);
  assert.equal(await dupBtn.innerText(), '選択中を複製');
  await page.locator(`.mapping-list-item[data-id="${wall.id}"] .name`).click();
  await dupBtn.click();
  const ja = await current();
  assert.equal(ja.mappings.find(m => m.id === ja.activeId).name, 'wall のコピー');
  await snapshot(page, `${base.name}-duplicate-ja`);
  await popup.close();

  // ── 再読み込みしても複製した項目が残る
  await page.waitForFunction(expected => {
    const raw = localStorage.getItem('dropcaster.mappings.v2');
    return !!raw && JSON.stringify(JSON.parse(raw).mappings) === expected;
  }, JSON.stringify(ja.mappings));
  await page.reload(); await page.waitForSelector(entryButton); await observeControllers(page, base);
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  assert.deepEqual(parsed((await current()).mappings), parsed(ja.mappings), 'the copies survive a reload');
  assert.equal(new Set(ja.mappings.map(m => m.id)).size, ja.mappings.length, 'ids stay unique');
  await closeEditor(page);
}
/**
 * 面・マスク・出力の編集ロック (#190)。ロック中はドラッグ・ハンドル・矢印キー・数値入力・リセット・削除のどれでも
 * 投影 (state と出力ウィンドウ) が変わらず、選択・名前変更・表示 ON/OFF・解除はできる。ロック中の項目が乗っている
 * 出力は理由を出して削除せず、ロックは Undo / Redo の 1 件で、再読み込み・設定 JSON・プロジェクトで保たれる。
 */
async function mappingLock(page, base) {
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  const undoBtn = page.locator('#dc-undo-btn'), redoBtn = page.locator('#dc-redo-btn');
  const plain = value => JSON.parse(JSON.stringify(value));
  const current = async () => plain(await state(page));
  const item = (s, id) => s.mappings.find(m => m.id === id);
  const drag = async (locator, dx, dy) => {
    const box = await locator.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x + dx * i / 8, y + dy * i / 8);
    await page.mouse.up();
  };
  const row = id => page.locator(`.mapping-list-item[data-id="${id}"]`);
  const select = async id => { await row(id).locator('.name').click(); await page.waitForFunction(i => window.practiceWC.events.state.get().activeId === i, id); };
  const corner = name => page.locator(`#output-stage .quad-handle[data-corner="${name}"]`);
  const hint = page.locator('#output-stage .mapping-lock-hint');
  // 入力: 面「wall」(crop を変える)・3 頂点のマスク。出力ウィンドウを 1 つ開いておき、投影が変わらないことも見る。
  await drag(page.locator('#selection-box .handle-se'), -48, -32);
  await page.locator('.mapping-list-item .name').dblclick();
  await page.locator('.mapping-list-item .name-input').fill('wall'); await page.locator('.mapping-list-item .name-input').press('Enter');
  const wallId = (await current()).activeId;
  await page.locator('#add-mask-btn').click();
  const host = await page.locator('#output-stage .dc-canvas-host').boundingBox();
  for (const [fx, fy] of [[.05, .06], [.2, .08], [.12, .22]]) await page.mouse.click(host.x + host.width * fx, host.y + host.height * fy);
  await page.keyboard.press('Enter');
  const pillarId = (await current()).activeId;
  await showPanel(page, 'outputs');
  const popupPromise = page.waitForEvent('popup'); await page.locator('#outputs-list .open-btn').first().click();
  const popup = await popupPromise;
  const outMapping = () => popup.locator('#dc-output-canvas .dc-out-mapping').evaluateAll(els => els.map(el => el.style.transform));
  const outMask = () => popup.locator('#dc-output-canvas .dc-out-mask polygon').evaluateAll(els => els.map(el => el.getAttribute('points')));
  await popup.waitForFunction(() => document.querySelectorAll('#dc-output-canvas .dc-out-mask polygon').length === 1);
  await showPanel(page, 'mappings'); await page.locator('#mapping-tab').click();
  await select(wallId);
  const unlocked = await current();

  // ── 面をロックする: 鍵のボタンで付け外しし、それぞれ Undo / Redo の 1 件
  const wallLock = row(wallId).locator('.lock-btn');
  assert.equal(await wallLock.getAttribute('aria-pressed'), 'false');
  assert.match(await wallLock.getAttribute('title'), /^Lock: protect the corners, crop and vertices/);
  assert.equal(await hint.count(), 0, 'no lock notice before locking');
  await wallLock.click();
  const locked = await current();
  assert.equal(item(locked, wallId).locked, true, 'the lock button locks the mapping');
  assert.deepEqual({ ...item(locked, wallId), locked: undefined }, { ...item(unlocked, wallId), locked: undefined }, 'locking changes nothing else');
  assert.equal(locked.activeId, wallId, 'locking keeps the selection');
  assert.equal(await wallLock.getAttribute('aria-pressed'), 'true');
  assert.equal(await wallLock.getAttribute('title'), 'Locked (click to unlock)');
  assert.equal(await row(wallId).evaluate(el => el.classList.contains('locked')), true);
  await undoBtn.click();
  assert.deepEqual(await current(), unlocked, 'one undo unlocks it');
  await redoBtn.click();
  assert.deepEqual(await current(), locked, 'redo locks it again');
  const [wallOut] = await outMapping(), [pillarOut] = await outMask();

  // ── ロック中は分かる: ステージの表示・淡いハンドル・押せないボタンと入力欄
  await hint.waitFor();
  assert.match(await hint.innerText(), /Locked: corners, crop and vertices cannot be edited/);
  assert.equal(await corner('topLeft').evaluate(el => el.classList.contains('locked') && getComputedStyle(el).cursor), 'not-allowed');
  for (const extra of ['.quad-handle-scale', '.quad-handle-rotate']) assert.equal(await page.locator(`#output-stage ${extra}`).isVisible(), false, `${extra} is hidden while locked`);
  for (const id of ['#reset-mapping-btn', '#reset-source-btn']) {
    assert.equal(await page.locator(id).isDisabled(), true, `${id} is disabled`);
    assert.equal(await page.locator(id).getAttribute('title'), 'Locked: unlock it to reset');
  }
  for (const abbr of ['tl', 'br']) assert.equal(await page.locator(`#mapping-${abbr}-x-input`).isDisabled(), true, `${abbr} x is disabled`);
  assert.equal(await row(wallId).locator('.remove-btn').isDisabled(), true, 'the remove button is disabled');
  assert.equal(await row(wallId).locator('.remove-btn').getAttribute('title'), 'Locked: unlock it to remove it');
  assert.equal(await page.locator('#selection-box .handle-se').isVisible(), false, 'crop handles are hidden while locked');
  await snapshot(page, `${base.name}-lock-mapping`);

  // ── どの経路でも動かない: 隅・本体のドラッグ・矢印キー・crop のドラッグ・数値入力・リセット・削除
  const unchanged = async label => assert.deepEqual(await current(), locked, `${label} leaves the locked mapping alone`);
  await drag(corner('topLeft'), 40, 30); await unchanged('a corner drag');
  const corners = await Promise.all(['topLeft', 'topRight', 'bottomRight', 'bottomLeft'].map(c => corner(c).boundingBox()));
  const cx = corners.reduce((a, b) => a + b.x + b.width / 2, 0) / 4, cy = corners.reduce((a, b) => a + b.y + b.height / 2, 0) / 4;
  await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx + 50, cy + 40, { steps: 6 }); await page.mouse.up();
  await unchanged('a body drag');
  await corner('topLeft').click();
  assert.equal(await page.locator('#output-stage .quad-handle.kbd-selected').count(), 0, 'a locked corner is not selected for the arrow keys');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowDown'); await unchanged('arrow keys');
  await drag(page.locator('#selection-box'), -30, -20); await unchanged('a crop drag');
  await page.locator('#selection-box').click(); await page.keyboard.press('ArrowLeft'); await unchanged('arrow keys on the crop');
  // 無効な欄に値を入れて確定させても置かない (欄を無効にするだけでなく、確定の判定も見る)
  await page.locator('#mapping-tl-x-input').evaluate(el => { el.disabled = false; el.value = '12.5'; el.dispatchEvent(new Event('change')); });
  await unchanged('a typed corner');
  for (const id of ['#reset-mapping-btn', '#reset-source-btn']) await page.locator(id).evaluate(el => { el.disabled = false; el.click(); });
  await unchanged('reset');
  await row(wallId).locator('.remove-btn').evaluate(el => { el.disabled = false; el.click(); });
  await unchanged('remove');
  assert.deepEqual(await outMapping(), [wallOut], 'the output window still draws the mapping where it was');
  assert.equal(await undoBtn.isEnabled(), true);
  await undoBtn.click(); assert.equal(item(await current(), wallId).locked, undefined, 'none of the refused edits went into the history');
  await redoBtn.click();

  // ── ロック中もできる: 選択・名前変更・表示 ON/OFF (解除は上で確かめた)
  await select(pillarId); await select(wallId);
  await row(wallId).locator('.name').dblclick();
  await page.locator('.mapping-list-item .name-input').fill('wall (locked)'); await page.locator('.mapping-list-item .name-input').press('Enter');
  assert.equal(item(await current(), wallId).name, 'wall (locked)', 'a locked mapping can be renamed');
  await row(wallId).locator('.toggle-btn').click();
  assert.equal(item(await current(), wallId).enabled, false, 'a locked mapping can be hidden');
  await popup.waitForFunction(() => document.querySelectorAll('#dc-output-canvas .dc-out-mapping').length === 0);
  await row(wallId).locator('.toggle-btn').click();
  await popup.waitForFunction(() => document.querySelectorAll('#dc-output-canvas .dc-out-mapping').length === 1);
  assert.deepEqual(await outMapping(), [wallOut], 'showing it again draws it where it was');
  const renamed = await current();
  assert.deepEqual(item(renamed, wallId), { ...item(locked, wallId), name: 'wall (locked)', enabled: true });

  // ── マスクをロックする: 頂点のドラッグ・右クリックの削除・辺の追加・平行移動ができない
  await select(pillarId);
  await row(pillarId).locator('.lock-btn').click();
  const maskLocked = await current();
  assert.equal(item(maskLocked, pillarId).locked, true);
  await hint.waitFor();
  assert.equal(await page.locator('#output-stage .mask-vertex-handle.locked').count(), 3, 'the vertices are shown, dimmed');
  for (const extra of ['.mask-edge-handle', '.mask-translate-handle']) assert.equal(await page.locator(`#output-stage ${extra}:visible`).count(), 0, `${extra} is hidden while locked`);
  await drag(page.locator('#output-stage .mask-vertex-handle').first(), 30, -18);
  await page.locator('#output-stage .mask-vertex-handle').nth(1).click({ button: 'right' });
  await page.locator('#output-stage .mask-vertex-handle').nth(1).click({ modifiers: ['Alt'] });
  await row(pillarId).locator('.remove-btn').evaluate(el => { el.disabled = false; el.click(); });
  assert.deepEqual(await current(), maskLocked, 'the locked mask keeps its vertices');
  assert.deepEqual(await outMask(), [pillarOut], 'the output window still draws the mask where it was');
  await snapshot(page, `${base.name}-lock-mask`);

  // ── 出力: ロック中の面・マスクが乗っている出力は削除できず、理由を出す
  await showPanel(page, 'outputs');
  await page.locator('#add-output-btn').click();
  const [o1, o2] = (await current()).outputs.map(o => o.id);
  const outputRow = id => page.locator(`#outputs-list [data-output-id="${id}"]`);
  const reason = page.locator('#outputs-remove-reason');
  assert.equal(await reason.isHidden(), true);
  assert.equal(await outputRow(o1).locator('.remove-output-btn').getAttribute('aria-disabled'), 'true');
  const beforeRemove = await current();
  // aria-disabled は押せる (押すと理由を出す) ので、Playwright の「押せるか」の待ちを外して押す
  await outputRow(o1).locator('.remove-output-btn').click({ force: true });
  assert.deepEqual(await current(), beforeRemove, 'an output carrying locked items is kept');
  assert.equal(await reason.isVisible(), true, 'the reason is shown');
  assert.match(await reason.innerText(), /Output 1 cannot be removed: locked items are on it \(Mask 1, wall \(locked\)\)/);
  await snapshot(page, `${base.name}-lock-output-blocked`);
  // 出力をロック: 位置・大きさの入力欄が無効になり、削除できず、出力レイアウトでも動かない
  await outputRow(o2).locator('.lock-btn').click();
  assert.equal((await current()).outputs[1].locked, true);
  assert.equal(await reason.isHidden(), true, 'changing the locks clears the old reason');
  await outputRow(o2).locator('.output-name').click();
  for (const id of ['#output-x-input', '#output-w-input']) assert.equal(await page.locator(id).isDisabled(), true, `${id} is disabled for a locked output`);
  const outLocked = await current();
  await outputRow(o2).locator('.remove-output-btn').click({ force: true });
  assert.match(await reason.innerText(), /Output 2 is locked and cannot be removed/);
  await page.locator('#output-x-input').evaluate(el => { el.disabled = false; el.value = '4000'; el.dispatchEvent(new Event('change')); });
  await page.locator('#layout-tab').click();
  const o2Frame = page.locator(`.dc-layout-output[data-output-id="${o2}"]`);
  assert.equal(await o2Frame.locator('.dc-layout-resize').isVisible(), false, 'a locked output has no resize handle');
  assert.match(await o2Frame.locator('.dc-layout-output-label').innerText(), /locked$/);
  await drag(o2Frame, 60, 40);
  assert.deepEqual(await current(), outLocked, 'a locked output keeps its place and size');
  await snapshot(page, `${base.name}-lock-output-layout`);
  await page.locator('#mapping-tab').click();

  // 解除すると削除できる。ロック中の項目が乗っていない出力の削除は、ロック中の項目の投影を変えない
  await showPanel(page, 'mappings');
  await page.locator('#add-mapping-btn').click(); // 選んでいる出力 o2 の上に入る
  const stageId = (await current()).activeId;
  await row(stageId).locator('.lock-btn').click();
  await row(wallId).locator('.lock-btn').click(); await row(pillarId).locator('.lock-btn').click();
  await showPanel(page, 'outputs');
  const beforeCompaction = await current();
  const offset = s => { const o = s.outputs.find(x => x.id === o2), q = item(s, stageId).quad; return [q.topLeft.x - o.position.x, q.topLeft.y - o.position.y]; };
  await outputRow(o1).locator('.remove-output-btn').click();
  const compacted = await current();
  assert.deepEqual(compacted.outputs.map(o => o.id), [o2], 'after unlocking its items the output is removed');
  assert.equal(compacted.outputs[0].position.x, 0, 'the remaining output slid to the origin');
  assert.deepEqual(offset(compacted), offset(beforeCompaction), 'the locked mapping keeps its place on its output');
  assert.equal(item(compacted, stageId).locked, true); assert.equal(compacted.outputs[0].locked, true);
  await undoBtn.click();
  assert.deepEqual(await current(), beforeCompaction, 'one undo restores the removed output');

  // ── 保存: 再読み込み・設定 JSON・プロジェクトでロックが保たれる
  const saved = await current();
  const locks = s => [...s.outputs.map(o => [o.id, !!o.locked]), ...s.mappings.map(m => [m.id, !!m.locked])];
  assert.deepEqual(locks(saved), [[o1, false], [o2, true], [stageId, true], [pillarId, false], [wallId, false]]);
  const settings = await inProjectPanel(page, async () => {
    return readJsonDownload(await receiveDownload(page, () => page.locator('#export-settings-btn').click()));
  });
  assert.deepEqual(locks(settings), locks(saved), 'the settings JSON holds the locks');
  assert.deepEqual(locks((await exportProject(page)).venue.layout), locks(saved), 'the exported project holds the locks');
  await showPanel(page, 'outputs'); await outputRow(o2).locator('.lock-btn').click();
  assert.equal((await current()).outputs[1].locked, undefined);
  await inProjectPanel(page, async () => {
    const chooser = page.waitForEvent('filechooser'); await page.locator('#import-settings-btn').click();
    await (await chooser).setFiles({ name: 'settings.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(settings)) });
    await page.waitForFunction(() => window.practiceWC.events.state.get().outputs[1]?.locked === true);
  });
  assert.deepEqual(locks(await current()), locks(saved), 'importing the settings JSON restores the locks');
  await page.waitForFunction(expected => {
    const raw = localStorage.getItem('dropcaster.mappings.v2');
    return !!raw && JSON.stringify(JSON.parse(raw).outputs.map(o => !!o.locked)) === expected;
  }, JSON.stringify(saved.outputs.map(o => !!o.locked)));
  await popup.close();
  await page.reload(); await page.waitForSelector(entryButton); await observeControllers(page, base);
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  assert.deepEqual(locks(await current()), locks(saved), 'the locks survive a reload');
  await showPanel(page, 'mappings');
  assert.equal(await row(stageId).locator('.lock-btn').getAttribute('aria-pressed'), 'true', 'the list shows the lock after a reload');

  // ── 日本語の表示
  await page.evaluate(async modules => (await import(`${modules}/i18n/index.ts`)).setLang('ja'), base.modules);
  await select(stageId);
  assert.match(await hint.innerText(), /ロック中: 四隅・crop・頂点は編集できません/);
  assert.equal(await row(stageId).locator('.lock-btn').getAttribute('title'), 'ロック中（クリックで解除）');
  await snapshot(page, `${base.name}-lock-ja`);
  await closeEditor(page);
}
// プレビュー上のクリックは、押した時点で前面にある項目を選ぶ。ペン描画中は切り替えない (#112)
/** ソース列・マッピング列の拡大・パン (#193)。表示だけで、state・履歴は変わらず、拡大中も編集の換算が合う。 */
async function zoomPan(page, base) {
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  await page.locator('#add-mapping-btn').click();
  const history = () => Promise.all(['#dc-undo-btn', '#dc-redo-btn'].map(s => page.locator(s).isDisabled()));
  const box = selector => page.locator(selector).boundingBox();
  const near = (actual, expected, tol, msg) => assert.ok(Math.abs(actual - expected) <= tol, `${msg}: ${actual} vs ${expected}`);
  const mapControls = '#output-stage .dc-zoom-controls', srcControls = '.source-column .dc-zoom-controls';
  for (const controls of [mapControls, srcControls]) {
    assert.equal(await page.locator(`${controls} .dc-zoom-level`).textContent(), '100%', `${controls} starts at fit`);
    assert.equal(await page.locator(`${controls} .dc-zoom-btn`).nth(2).isDisabled(), true, 'fit is disabled at fit');
    // 押せないボタンは汎用の button:disabled の塗りを付けず、アイコンを淡くする (ホバー中も)
    const fit = page.locator(`${controls} .dc-zoom-btn`).nth(2);
    await fit.hover();
    assert.equal(await fit.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)', 'a disabled zoom button has no fill');
  }
  // 右下に置く
  const stage = await box('#output-stage'), controls = await box(mapControls);
  near(stage.x + stage.width - (controls.x + controls.width), 10, 1, 'controls sit at the right edge');
  near(stage.y + stage.height - (controls.y + controls.height), 10, 1, 'controls sit at the bottom edge');

  // ── マッピング列: ホイールはカーソル下の点を固定して拡大し、state も履歴も変えない
  const before = await state(page), beforeHistory = await history();
  const fitHost = await box('#output-stage .dc-canvas-host');
  const handle = page.locator('#output-stage .quad-handle:not(.quad-handle-scale):not(.quad-handle-rotate)').first();
  const fitHandle = await handle.boundingBox();
  const cursor = { x: fitHost.x + fitHost.width * 0.3, y: fitHost.y + fitHost.height * 0.6 };
  const fraction = h => ({ x: (cursor.x - h.x) / h.width, y: (cursor.y - h.y) / h.height });
  const fitFraction = fraction(fitHost);
  await page.mouse.move(cursor.x, cursor.y);
  await page.mouse.wheel(0, -300);
  await page.waitForFunction(() => document.querySelector('#output-stage .dc-zoom-level').textContent !== '100%');
  await page.waitForTimeout(100);
  const zoomedHost = await box('#output-stage .dc-canvas-host');
  assert.ok(zoomedHost.width > fitHost.width * 1.5, 'wheel up zooms the mapping view in');
  near(fraction(zoomedHost).x, fitFraction.x, 0.002, 'the point under the cursor stays (x)');
  near(fraction(zoomedHost).y, fitFraction.y, 0.002, 'the point under the cursor stays (y)');
  near((await handle.boundingBox()).width, fitHandle.width, 0.5, 'handles keep their screen size');
  assert.deepEqual(await state(page), before, 'zooming never edits the state');
  assert.deepEqual(await history(), beforeHistory, 'zooming adds no history');
  await snapshot(page, `${base.name}-zoom-mapping`);

  // 拡大中の四隅のドラッグは画面上の移動量を仮想キャンバス px に換算する
  const corner = await handle.boundingBox(), canvasPerPx = before.canvas.width / zoomedHost.width;
  const start = { x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 };
  await page.mouse.move(start.x, start.y); await page.mouse.down();
  for (let i = 1; i <= 4; i++) await page.mouse.move(start.x + i * 10, start.y);
  await page.mouse.up();
  const active = s => s.mappings.find(m => m.id === s.activeId);
  const dragged = await state(page);
  near(active(dragged).quad.topLeft.x - active(before).quad.topLeft.x, 40 * canvasPerPx, canvasPerPx, 'a zoomed corner drag converts screen px to canvas px');
  // 矢印キーの微調整は出力の 1px 単位で、編集ビューの拡大率に依らない (出力窓が閉じていれば仮想キャンバス 1px)
  await page.keyboard.press('ArrowRight');
  near(active(await state(page)).quad.topLeft.x - active(dragged).quad.topLeft.x, 1, 1e-6, 'a zoomed arrow nudge moves one output px');
  await page.keyboard.press('ArrowLeft');
  assert.deepEqual(await state(page), dragged);

  // Space + ドラッグはハンドルの上から始めてもパンになり、state を変えない
  const dragHandle = await handle.boundingBox(), hostBeforePan = await box('#output-stage .dc-canvas-host');
  await page.mouse.move(dragHandle.x + dragHandle.width / 2, dragHandle.y + dragHandle.height / 2);
  await page.keyboard.down('Space');
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) await page.mouse.move(dragHandle.x + dragHandle.width / 2 - i * 10, dragHandle.y + dragHandle.height / 2 + i * 6);
  await page.mouse.up();
  await page.keyboard.up('Space');
  await page.waitForTimeout(100);
  const hostAfterPan = await box('#output-stage .dc-canvas-host');
  near(hostAfterPan.x - hostBeforePan.x, -50, 1, 'space-drag pans x');
  near(hostAfterPan.y - hostBeforePan.y, 30, 1, 'space-drag pans y');
  assert.deepEqual(await state(page), dragged, 'space-drag over a handle never moves the corner');
  // 中ボタンのドラッグもパン
  await page.mouse.move(cursor.x, cursor.y); await page.mouse.down({ button: 'middle' });
  await page.mouse.move(cursor.x + 30, cursor.y + 20, { steps: 3 }); await page.mouse.up({ button: 'middle' });
  await page.waitForTimeout(100);
  const hostAfterMiddle = await box('#output-stage .dc-canvas-host');
  near(hostAfterMiddle.x - hostAfterPan.x, 30, 1, 'middle-drag pans x');
  assert.deepEqual(await state(page), dragged, 'middle-drag never edits');
  // 右下のボタン: 縮小・拡大・全体に合わせる
  const level = async () => page.locator('#output-stage .dc-zoom-level').textContent();
  const zoomedLevel = await level();
  await page.locator(`${mapControls} .dc-zoom-btn`).nth(1).click();
  assert.ok(parseInt(await level()) > parseInt(zoomedLevel), 'the + button zooms in');
  await page.locator(`${mapControls} .dc-zoom-btn`).nth(0).click();
  await page.locator(`${mapControls} .dc-zoom-btn`).nth(2).click();
  await page.waitForTimeout(100);
  assert.equal(await level(), '100%', 'fit returns to 100%');
  const backHost = await box('#output-stage .dc-canvas-host');
  for (const k of ['x', 'y', 'width', 'height']) near(backHost[k], fitHost[k], 0.5, `fit restores the canvas ${k}`);

  // ── ソース列: 拡大中も crop 枠のドラッグは画面上の移動量どおりに % を動かす
  await page.locator('#reset-source-btn').click();
  const fitFrame = await box('.source-column .canvas-frame');
  const sourceHandle = page.locator('.source-column .handle-se');
  const fitSourceHandle = await sourceHandle.boundingBox();
  // 全選択の右下の角あたりを拡大する
  await page.mouse.move(fitFrame.x + fitFrame.width * 0.9, fitFrame.y + fitFrame.height * 0.9);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(100);
  const zoomedFrame = await box('.source-column .canvas-frame');
  assert.ok(zoomedFrame.width > fitFrame.width * 1.5, 'wheel up zooms the source view in');
  near((await sourceHandle.boundingBox()).width, fitSourceHandle.width, 0.5, 'source handles keep their screen size');
  const srcBefore = active(await state(page)).source;
  const se = await sourceHandle.boundingBox(), video = await box('#source-video');
  const sp = { x: se.x + se.width / 2, y: se.y + se.height / 2 };
  await page.mouse.move(sp.x, sp.y); await page.mouse.down();
  for (let i = 1; i <= 4; i++) await page.mouse.move(sp.x - i * 10, sp.y - i * 5);
  await page.mouse.up();
  const srcAfter = active(await state(page)).source;
  near(srcBefore.width - srcAfter.width, (40 / video.width) * 100, 0.2, 'a zoomed crop drag converts screen px to %');
  near(srcBefore.height - srcAfter.height, (20 / video.height) * 100, 0.2, 'a zoomed crop drag converts screen px to % (y)');
  // ソースの矢印キー微調整もソースの 1px 単位 (640px の映像で 1/6.4 %)
  const selBox = await box('#selection-box');
  await page.mouse.click(selBox.x + selBox.width / 2, selBox.y + selBox.height / 2);
  const srcBeforeNudge = active(await state(page)).source;
  await page.keyboard.press('ArrowRight');
  near(active(await state(page)).source.x - srcBeforeNudge.x, 100 / 640, 1e-6, 'a zoomed source nudge moves one source px');
  await snapshot(page, `${base.name}-zoom-source`);
  await page.locator(`${srcControls} .dc-zoom-btn`).nth(2).click();
  await page.waitForTimeout(100);
  const backFrame = await box('.source-column .canvas-frame');
  for (const k of ['x', 'y', 'width', 'height']) near(backFrame[k], fitFrame[k], 0.5, `fit restores the source frame ${k}`);

  // ── マスクのペン描画中に Space + ドラッグしても頂点は増えない
  await page.locator('#add-mask-btn').click();
  const pen = () => state(page).then(s => active(s).points.length);
  const penBefore = await pen();
  const host = await box('#output-stage .dc-canvas-host');
  await page.mouse.move(host.x + host.width * 0.4, host.y + host.height * 0.4);
  await page.keyboard.down('Space');
  await page.mouse.down(); await page.mouse.move(host.x + host.width * 0.45, host.y + host.height * 0.45, { steps: 3 }); await page.mouse.up();
  await page.keyboard.up('Space');
  assert.equal(await pen(), penBefore, 'space-drag never adds a pen point');
  // Space を離せば、通常のクリックで頂点を足せる
  await page.mouse.click(host.x + host.width * 0.4, host.y + host.height * 0.4);
  assert.equal(await pen(), penBefore + 1, 'a plain click still adds a pen point');
  for (const [fx, fy] of [[0.6, 0.4], [0.5, 0.6]]) await page.mouse.click(host.x + host.width * fx, host.y + host.height * fy);
  await page.keyboard.press('Enter');
  // ── 拡大中のマスク頂点のドラッグも画面上の移動量を仮想キャンバス px に換算する
  const vertex = page.locator('#output-stage .mask-vertex-handle').first();
  const v0 = await vertex.boundingBox();
  await page.mouse.move(v0.x + v0.width / 2, v0.y + v0.height / 2);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(100);
  const maskHost = await box('#output-stage .dc-canvas-host');
  assert.ok(maskHost.width > host.width * 1.5, 'zoomed in over the mask');
  const maskPerPx = before.canvas.width / maskHost.width;
  const v1 = await vertex.boundingBox(), pointBefore = active(await state(page)).points[0];
  const vp = { x: v1.x + v1.width / 2, y: v1.y + v1.height / 2 };
  await page.mouse.move(vp.x, vp.y); await page.mouse.down();
  for (let i = 1; i <= 4; i++) await page.mouse.move(vp.x + i * 10, vp.y + i * 5);
  await page.mouse.up();
  const pointAfter = active(await state(page)).points[0];
  near(pointAfter.x - pointBefore.x, 40 * maskPerPx, maskPerPx, 'a zoomed mask vertex drag converts screen px to canvas px (x)');
  near(pointAfter.y - pointBefore.y, 20 * maskPerPx, maskPerPx, 'a zoomed mask vertex drag converts screen px to canvas px (y)');
}

async function maskSelect(page, base) {
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  await page.locator('#add-mapping-btn').click();
  const host = await page.locator('#output-stage .dc-canvas-host').boundingBox();
  const at = (fx, fy) => page.mouse.click(host.x + host.width * fx, host.y + host.height * fy);
  const history = () => Promise.all(['#dc-undo-btn', '#dc-redo-btn'].map(s => page.locator(s).isDisabled()));
  const [added, initial] = (await state(page)).mappings.map(m => m.id);
  // 非 active なマッピングのプレビューを押すとそのマッピングが選ばれる
  await at(.26, .6);
  assert.equal((await state(page)).activeId, initial, 'clicking an inactive mapping on the preview selects it');
  await page.locator('#add-mask-btn').click();
  for (const [fx, fy] of [[.35, .35], [.65, .35], [.5, .65]]) await at(fx, fy);
  await page.keyboard.press('Enter');
  const mask = (await state(page)).mappings.find(m => m.kind === 'mask' && !m.drafting).id;
  await page.locator(`.mapping-list-item[data-id="${added}"] .name`).click();
  assert.equal((await state(page)).activeId, added);
  await snapshot(page, `${base.name}-mask-select-before`);
  // マスクは両方のマッピングに重なる位置で押しても、前面のマスクが選ばれる
  await at(.5, .45);
  await snapshot(page, `${base.name}-mask-select-after`);
  assert.equal((await state(page)).activeId, mask, 'clicking the committed mask on the preview selects it again');
  // 既に active なマスクを押しても選択も履歴も変わらない
  const selected = await state(page), selectedHistory = await history();
  await at(.5, .56);
  assert.deepEqual(await state(page), selected, 'clicking the active mask keeps the state');
  assert.deepEqual(await history(), selectedHistory, 'clicking the active mask keeps the history');
  // マスクが当たるのは多角形だけで、外側を押すと背面のマッピングが選ばれる
  await at(.26, .6);
  assert.equal((await state(page)).activeId, initial, 'clicking outside the mask polygon selects the mapping behind it');
  // 多角形の外なら、前面にマスクがあっても active なマッピング本体をドラッグできる
  const quadOf = async id => (await state(page)).mappings.find(m => m.id === id).quad;
  const beforeDrag = await quadOf(initial);
  await page.mouse.move(host.x + host.width * .27, host.y + host.height * .6); await page.mouse.down();
  for (let i = 1; i <= 5; i++) await page.mouse.move(host.x + host.width * .27 - i * 4, host.y + host.height * .6 + i * 3);
  await page.mouse.up();
  assert.ok((await quadOf(initial)).topLeft.x < beforeDrag.topLeft.x, 'dragging outside the mask polygon moves the active mapping');
  assert.equal((await state(page)).activeId, initial, 'dragging the active mapping keeps the selection');
  // 右クリックでは選択を切り替えない (ソースカラムと同じく左ボタンだけ)
  for (const [fx, fy, label] of [[.5, .45, 'mask'], [.77, .77, 'mapping']]) {
    await page.mouse.click(host.x + host.width * fx, host.y + host.height * fy, { button: 'right' });
    assert.equal((await state(page)).activeId, initial, `right-clicking an inactive ${label} keeps the selection`);
  }
  // ペン描画中に既存マスクやマッピングを押しても切り替わらず、頂点が増える
  await page.locator('#add-mask-btn').click();
  const draft = (await state(page)).activeId;
  await at(.5, .45);
  await at(.26, .6);
  const drafting = await state(page);
  assert.equal(drafting.activeId, draft, 'clicks while drawing a mask keep the drafting mask active');
  assert.equal(drafting.mappings.find(m => m.id === draft).points.length, 2, 'clicks while drawing add vertices instead');
  await page.keyboard.press('Escape');
  assert.equal((await state(page)).mappings.some(m => m.drafting), false);
}
/** マスクの描画中、入力欄で押したキーはその欄だけに効き、描画中のマスクを変えない (#206)。 */
async function maskDraftKeys(page) {
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  const host = await page.locator('#output-stage .dc-canvas-host').boundingBox();
  const at = (fx, fy) => page.mouse.click(host.x + host.width * fx, host.y + host.height * fy);
  const masks = async () => (await state(page)).mappings.filter(m => m.kind === 'mask');
  const focusedTag = () => page.evaluate(() => document.activeElement?.tagName);
  await page.locator('#add-mask-btn').click();
  for (const [fx, fy] of [[.3, .3], [.6, .3], [.45, .6]]) await at(fx, fy);
  const [drawn] = await masks();
  assert.equal(drawn.drafting, true); assert.equal(drawn.points.length, 3);
  /** 描画中のまま、頂点が描いたときと同じである。 */
  const draftKept = async label => {
    const now = await masks();
    assert.deepEqual(now.map(m => ({ id: m.id, drafting: m.drafting, points: m.points })), [{ id: drawn.id, drafting: true, points: drawn.points }], label);
  };

  // 出力設定の数値欄: Backspace / Delete は欄の文字を消し、Escape は欄の取消、Enter は欄の確定
  await showPanel(page, 'outputs');
  const x = page.locator('#output-x-input');
  const outputX = async () => (await state(page)).outputs[0].position.x;
  const committedX = await outputX(), shownX = await x.inputValue();
  await x.fill('123'); await x.press('Backspace');
  assert.equal(await x.inputValue(), '12', 'Backspace in the output field deletes its last digit');
  await draftKept('Backspace in the output field keeps the mask being drawn');
  await moveCaret(x, 'start'); await x.press('Delete');
  assert.equal(await x.inputValue(), '2', 'Delete in the output field deletes its first digit');
  await draftKept('Delete in the output field keeps the mask being drawn');
  await x.press('Escape');
  assert.equal(await x.inputValue(), shownX, 'Escape in the output field restores the committed value');
  assert.equal(await outputX(), committedX, 'Escape in the output field commits nothing');
  await draftKept('Escape in the output field keeps the mask being drawn');
  await x.fill('40'); await x.press('Enter');
  assert.equal(await outputX(), 40, 'Enter in the output field commits the value');
  await draftKept('Enter in the output field keeps the mask being drawn');

  // マッピング名の rename 欄: 同じく欄だけに効く
  await showPanel(page, 'mappings');
  const name = page.locator(`.mapping-list-item[data-id="${drawn.id}"] .name`);
  const input = page.locator('.mapping-list-item .name-input');
  const original = await name.innerText();
  assert.ok(original.length >= 3, 'the mask has a name long enough to edit');
  await name.dblclick();
  await moveCaret(input, 'end'); await input.press('Backspace');
  assert.equal(await input.inputValue(), original.slice(0, -1), 'Backspace in the rename field deletes its last character');
  await draftKept('Backspace in the rename field keeps the mask being drawn');
  await moveCaret(input, 'start'); await input.press('Delete');
  assert.equal(await input.inputValue(), original.slice(1, -1), 'Delete in the rename field deletes its first character');
  await draftKept('Delete in the rename field keeps the mask being drawn');
  await input.press('Escape');
  assert.equal(await input.count(), 0, 'Escape closes the rename field');
  assert.equal(await name.innerText(), original, 'Escape in the rename field keeps the name');
  await draftKept('Escape in the rename field keeps the mask being drawn');
  await name.dblclick(); await input.fill('pen'); await input.press('Enter');
  assert.equal(await input.count(), 0, 'Enter closes the rename field');
  assert.equal((await masks())[0].name, 'pen', 'Enter in the rename field commits the name');
  await draftKept('Enter in the rename field keeps the mask being drawn');

  // 入力欄の外 (プレビュー上) では従来どおり: Backspace / Delete で頂点を 1 つ消し、Enter で確定、Escape で破棄
  const points = async () => (await masks())[0].points;
  await at(.6, .6);
  assert.equal((await points()).length, 4);
  assert.notEqual(await focusedTag(), 'INPUT');
  await page.keyboard.press('Backspace');
  assert.deepEqual(await points(), drawn.points, 'Backspace on the preview removes the last vertex');
  await page.keyboard.press('Delete');
  assert.deepEqual(await points(), drawn.points.slice(0, 2), 'Delete on the preview removes the last vertex');
  await page.keyboard.press('Enter');
  assert.equal((await masks())[0].drafting, true, 'Enter with two vertices keeps drawing');
  await at(.45, .6); await page.keyboard.press('Enter');
  const [closed] = await masks();
  assert.ok(!closed.drafting, 'Enter on the preview closes the mask'); assert.equal(closed.points.length, 3);
  await page.locator('#add-mask-btn').click();
  await at(.2, .7); await at(.3, .8);
  assert.equal((await masks()).length, 2);
  await page.keyboard.press('Escape');
  assert.deepEqual((await masks()).map(m => m.id), [drawn.id], 'Escape on the preview discards the mask being drawn');
}
/** 隅を選んだまま <select> で押した矢印キーは、その欄のもので、選んだ隅を動かさない (#206 と同じ約束)。 */
async function nudgeSelectKeys(page) {
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  await page.locator('#output-stage [data-corner]').first().click();
  assert.equal(await page.locator('#output-stage .quad-handle.kbd-selected').count(), 1, 'a corner is selected for the arrow keys');
  await showPanel(page, 'preview3d');
  const quality = page.locator('#practice-quality'); await quality.waitFor();
  assert.equal(await page.locator('#output-stage .quad-handle.kbd-selected').count(), 1, 'the corner stays selected in the 3D panel');
  // window は document の後に呼ばれるので、document のキー処理が既定の動作を止めたかをここで見られる。
  await page.evaluate(() => addEventListener('keydown', event => { window.lastKeyPrevented = event.defaultPrevented; }));
  const before = await state(page);
  await quality.focus();
  assert.equal(await quality.inputValue(), '640');
  await page.keyboard.press('ArrowDown');
  assert.deepEqual((await state(page)).mappings, before.mappings, 'ArrowDown in a select keeps the selected corner in place');
  assert.equal(await page.evaluate(() => window.lastKeyPrevented), false, 'ArrowDown in a select is left to the browser');
  // macOS の Chromium は閉じた select の矢印キーで一覧を開く (値は変えない) ので、値はそれ以外で確かめる。
  if (process.platform === 'darwin') await page.keyboard.press('Escape');
  else assert.equal(await quality.inputValue(), '960', 'ArrowDown in a select picks its next option');
  // 欄の外では従来どおり、矢印キーが選んだ隅を動かす
  await quality.evaluate(element => element.blur());
  await page.keyboard.press('ArrowRight');
  assert.notDeepEqual((await state(page)).mappings, before.mappings, 'ArrowRight outside a field nudges the selected corner');
  // 逆の順。欄にフォーカスがあるまま隅を押すと (ハンドルは既定のフォーカス移動を止める)、矢印キーは押した隅に届く。
  const corner = page.locator('#output-stage [data-corner]').first();
  const picked = await quality.inputValue();
  await quality.focus(); await corner.click();
  let moved = await state(page);
  await page.keyboard.press('ArrowRight');
  assert.notDeepEqual((await state(page)).mappings, moved.mappings, 'pressing a corner while a select has focus hands the arrow keys to the corner');
  assert.equal(await quality.inputValue(), picked, 'the select keeps its value once a corner is picked');
  await showPanel(page, 'outputs');
  const x = page.locator('#output-x-input'); const xValue = await x.inputValue();
  await x.focus(); await corner.click();
  moved = await state(page);
  await page.keyboard.press('ArrowUp');
  assert.notDeepEqual((await state(page)).mappings, moved.mappings, 'pressing a corner while a number field has focus hands the arrow keys to the corner');
  assert.equal(await x.inputValue(), xValue, 'the number field keeps its value once a corner is picked');
  assert.equal((await state(page)).outputs[0].position.x, moved.outputs[0].position.x, 'the output does not move');
}
/**
 * マッピング設定の四隅の数値入力 (#192)。表示はドラッグ・矢印キーに追従し、Enter / Tab で置き、Escape で取り消す。
 * 凸でなくなる・遠近が強すぎる・数値でない値は採用せず理由を出す。確定は Undo の 1 件。欄のキーは隅の微調整に奪われない。
 */
async function cornerInput(page, base) {
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  await showPanel(page, 'mappings');
  const undoBtn = page.locator('#dc-undo-btn'), redoBtn = page.locator('#dc-redo-btn');
  const field = (abbr, axis) => page.locator(`#mapping-${abbr}-${axis}-input`);
  const error = page.locator('#mapping-corner-error');
  const quad = async () => { const s = await state(page); return structuredClone(s.mappings.find(m => m.id === s.activeId).quad); };
  const abbrs = { topLeft: 'tl', topRight: 'tr', bottomRight: 'br', bottomLeft: 'bl' };
  /** 8 つの欄が quad を小数 1 桁で示している (読み取りの誤差は 0.05 まで)。 */
  const shows = async (label) => {
    const q = await quad();
    for (const [corner, abbr] of Object.entries(abbrs)) for (const axis of ['x', 'y']) {
      const shown = Number(await field(abbr, axis).inputValue());
      assert.ok(Math.abs(shown - q[corner][axis]) <= 0.05 + 1e-9, `${label}: ${abbr} ${axis} shows ${shown} for ${q[corner][axis]}`);
    }
  };
  const section = page.locator('#dc-tool-panel-mappings .tool-section').last();
  const tlHandle = page.locator('#output-stage .quad-handle[data-corner="topLeft"]');
  for (const [abbr, axis] of [['tl', 'x'], ['br', 'y']]) assert.equal(await field(abbr, axis).isEnabled(), true, `${abbr} ${axis} is editable`);
  assert.equal(await error.isHidden(), true, 'no reason is shown on entry');
  await shows('on entry');
  if (artifactDir) await section.screenshot({ path: resolve(artifactDir, base.name + '-corner-entry.png') });

  // ドラッグ・矢印キーで動かすと欄が追従する
  const box = await tlHandle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(box.x + box.width / 2 + i * 4, box.y + box.height / 2 + i * 3);
  await page.mouse.up();
  await shows('after a drag');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
  await shows('after arrow keys');

  // Enter で置く: その隅だけが入力した値ちょうどに移り、ハンドルと出力 (WindowController の state) に届く。Undo 1 回で戻る
  const before = await quad();
  const typedX = Math.round(before.topLeft.x) + 12.5;
  await field('tl', 'x').fill(String(typedX)); await field('tl', 'x').press('Enter');
  const placed = await quad();
  assert.deepEqual(placed, { ...before, topLeft: { x: typedX, y: before.topLeft.y } }, 'Enter moves only that corner to the typed value');
  assert.equal(await field('tl', 'x').evaluate(el => el === document.activeElement), false, 'Enter leaves the field');
  assert.equal(await tlHandle.evaluate(el => parseFloat(el.style.left)), typedX, 'the corner handle follows the typed value');
  assert.equal(await error.isHidden(), true);
  if (artifactDir) await section.screenshot({ path: resolve(artifactDir, base.name + '-corner-placed.png') });
  await undoBtn.click();
  assert.deepEqual(await quad(), before, 'one undo reverts the typed corner');
  await shows('after undo');
  await redoBtn.click();
  assert.deepEqual(await quad(), placed, 'redo places it again');

  // フォーカス移動 (Tab) でも置ける
  const typedY = Math.round(placed.topLeft.y) - 4.5;
  await field('tl', 'y').fill(String(typedY)); await field('tl', 'y').press('Tab');
  const tabbed = await quad();
  assert.deepEqual(tabbed.topLeft, { x: typedX, y: typedY }, 'Tab commits the typed value');

  // Escape は取消: 欄は確定済みの値に戻り、state も履歴も変わらない (次の Undo は Tab の確定を戻す)
  const trShown = await field('tr', 'x').inputValue();
  await field('tr', 'x').fill('987.6'); await field('tr', 'x').press('Escape');
  assert.equal(await field('tr', 'x').inputValue(), trShown, 'Escape restores the field');
  assert.deepEqual(await quad(), tabbed, 'Escape keeps the corner');
  await undoBtn.click();
  assert.deepEqual(await quad(), placed, 'Escape added no history: the next undo reverts the Tab commit');
  await redoBtn.click();

  // 凸でなくなる値・遠近が強すぎる値・数値でない値は採用せず、欄を戻して理由を出す。履歴も積まない
  const rejects = async (abbr, axis, typed, pattern, label) => {
    const q = await quad(); const shown = await field(abbr, axis).inputValue();
    const undoable = await undoBtn.isEnabled(), redoable = await redoBtn.isEnabled();
    await field(abbr, axis).fill(typed); await field(abbr, axis).press('Enter');
    assert.deepEqual(await quad(), q, `${label} is not applied`);
    assert.equal(await field(abbr, axis).inputValue(), shown, `${label}: the field shows the committed value again`);
    assert.equal(await error.isVisible(), true, `${label}: a reason is shown`);
    assert.match(await error.innerText(), pattern, `${label}: the reason names the cause`);
    assert.equal(await field(abbr, axis).getAttribute('aria-invalid'), 'true', `${label}: the field is marked invalid`);
    assert.deepEqual([await undoBtn.isEnabled(), await redoBtn.isEnabled()], [undoable, redoable], `${label} adds no history`);
  };
  // 左下を右下より右へ = 辺が交差する
  await rejects('bl', 'x', String(Math.round(tabbed.bottomRight.x + 500)), /no longer be convex.*nearest position a drag can reach is \(-?\d+\.\d, -?\d+\.\d\)/s, 'a twisting value');
  if (artifactDir) await section.screenshot({ path: resolve(artifactDir, base.name + '-corner-rejected.png') });
  // 書き直し始めると理由は消える
  await field('bl', 'x').fill('1'); assert.equal(await error.isHidden(), true, 'typing again clears the reason');
  await field('bl', 'x').press('Escape');
  // 左下を真下へ遠く = 凸のままだが遠近の強さが 20 倍を超える
  await rejects('bl', 'y', String(Math.round(tabbed.bottomLeft.y + 100000)), /stronger than 20×/, 'a too-steep value');
  await rejects('tr', 'y', '', /enter a number/, 'an empty value');
  // 理由は選択を変えると消える
  await page.locator('#add-mapping-btn').click();
  assert.equal(await error.isHidden(), true, 'switching the mapping clears the reason');
  await shows('after switching the mapping');

  // 欄の中の矢印キー・Enter・Escape は選んだ隅の微調整に奪われない (#206)
  await tlHandle.click();
  assert.equal(await page.locator('#output-stage .quad-handle.kbd-selected').count(), 1, 'a corner is selected for the arrow keys');
  const selected = await quad();
  await field('br', 'x').focus();
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) await page.keyboard.press(key);
  assert.deepEqual((await quad()).topLeft, selected.topLeft, 'arrow keys in a corner field leave the selected corner alone');
  await field('br', 'x').press('Escape');
  assert.deepEqual((await quad()).topLeft, selected.topLeft);
  await tlHandle.click(); await page.keyboard.press('ArrowRight');
  assert.notDeepEqual((await quad()).topLeft, selected.topLeft, 'arrow keys outside the fields still nudge the selected corner');

  // マスクを描いている間 (active がマスク) は入力できない
  await page.locator('#add-mask-btn').click();
  assert.equal(await field('tl', 'x').isDisabled(), true, 'corner fields are disabled while a mask is active');
  assert.equal(await field('tl', 'x').inputValue(), '');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.practiceWC.events.state.get().mappings.some(m => m.drafting));

  // 日本語の表示
  await page.evaluate(async modules => (await import(`${modules}/i18n/index.ts`)).setLang('ja'), base.modules);
  await rejects('bl', 'x', String(Math.round((await quad()).bottomRight.x + 500)), /凸でなくなります/, 'a twisting value (ja)');
  if (artifactDir) await section.screenshot({ path: resolve(artifactDir, base.name + '-corner-rejected-ja.png') });
}
async function confirmClose(page, base) {
  await start(page);
  await page.locator('#mapping-tab').click(); await page.locator('#add-mapping-btn').click();
  await page.locator('#output-stage [data-corner]').first().click();
  const before = await state(page);
  const dialog = page.locator('#practice-stop-confirm');
  const openDialog = async () => {
    await page.locator('#practice-stop').click();
    assert.equal(await dialog.evaluate(d => d.open && d.matches(':modal')), true, 'x opens a modal confirmation');
    assert.equal(await page.locator('#dc-inline-editor').isVisible(), true, 'one click on x never closes the editor');
  };
  await openDialog();
  assert.equal(await page.locator('#practice-stop-cancel').evaluate(e => e === document.activeElement), true, 'cancel has the initial focus');
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await state(page), before, 'keys inside the dialog do not reach editor shortcuts');
  const frames = await page.evaluate(() => new Promise((resolve, reject) => {
    const video = document.querySelector('#source-video'); let count = 0;
    const timer = setTimeout(() => reject(new Error(`only ${count} frames`)), 5000);
    const tick = () => { if (++count >= 5) { clearTimeout(timer); resolve(count); } else video.requestVideoFrameCallback(tick); };
    video.requestVideoFrameCallback(tick);
  }));
  assert.equal(frames, 5, 'the sketch keeps streaming while the dialog is open');
  await page.keyboard.press('Escape');
  assert.equal(await dialog.evaluate(d => d.open), false, 'Esc dismisses the dialog');
  assert.equal(await page.locator('#dc-inline-editor').isVisible(), true, 'Esc keeps the editor open');
  await openDialog(); await page.locator('#practice-stop-cancel').click();
  assert.equal(await dialog.evaluate(d => d.open), false);
  assert.equal(await page.locator('#dc-inline-editor').isVisible(), true, 'cancel keeps the editor open');
  await openDialog();
  const box = await dialog.boundingBox(), viewport = page.viewportSize();
  assert.ok(Math.abs(box.x + box.width / 2 - viewport.width / 2) < 2 && Math.abs(box.y + box.height / 2 - viewport.height / 2) < 2, 'the dialog is centred');
  await page.mouse.click(4, 4);
  assert.equal(await dialog.evaluate(d => d.open), false, 'clicking the backdrop dismisses the dialog');
  assert.equal(await page.locator('#dc-inline-editor').isVisible(), true, 'backdrop click keeps the editor open');
  assert.deepEqual(await state(page), before, 'dismissing never changes mappings');
  await page.evaluate(async modules => (await import(`${modules}/i18n/index.ts`)).setLang('ja'), base.modules);
  await openDialog();
  assert.equal(await page.locator('#practice-stop-confirm-title').innerText(), '編集を閉じますか？');
  assert.equal(await page.locator('#practice-stop-confirm-btn').innerText(), '閉じる');
  await snapshot(page, base.name + '-close-confirm-ja');
  await page.evaluate(() => { window.confirmTrack = document.querySelector('#source-video').srcObject.getVideoTracks()[0]; });
  await page.locator('#practice-stop-confirm-btn').click();
  assert.equal(await page.locator('#dc-inline-editor').isHidden(), true, 'confirming closes the editor');
  assert.equal(await page.evaluate(() => window.confirmTrack.readyState), 'ended', 'confirming releases the stream as before');
}
/** 家アイコンは確認を経てホームへ移り、出力ウィンドウを閉じる。取り消せば編集に留まる (#225)。 */
async function confirmHome(page, base) {
  await page.locator(entryButton).click(); await page.waitForSelector('#practice-home');
  const dialog = page.locator('#practice-home-confirm');
  const openDialog = async () => {
    await page.locator('#practice-home').click();
    assert.equal(await dialog.evaluate(d => d.open && d.matches(':modal')), true, 'home opens a modal confirmation');
    assert.equal(new URL(page.url()).pathname, '/a', 'one click on home never leaves the sketch');
  };
  await openDialog();
  assert.equal(await page.locator('#practice-home-cancel').evaluate(e => e === document.activeElement), true, 'cancel has the initial focus');
  await page.locator('#practice-home-cancel').click();
  assert.equal(await dialog.evaluate(d => d.open), false);
  assert.equal(await page.locator('#dc-inline-editor').isVisible(), true, 'cancel keeps the editor open');
  await openDialog(); await page.keyboard.press('Escape');
  assert.equal(await page.locator('#dc-inline-editor').isVisible(), true, 'Esc keeps the editor open');
  await page.evaluate(async modules => (await import(`${modules}/i18n/index.ts`)).setLang('ja'), base.modules);
  assert.equal(await page.locator('#practice-home').getAttribute('aria-label'), 'ホームに戻る');
  await showPanel(page, 'outputs');
  const popupPromise = page.waitForEvent('popup'); await page.locator('#outputs-list .open-btn').first().click(); const popup = await popupPromise;
  await openDialog();
  assert.equal(await page.locator('#practice-home-confirm-title').innerText(), 'ホームに戻りますか？');
  // 確定は遷移のため <a> だが、× の確認と同じ赤いボタンに見える (下線付きのリンクにしない)。
  assert.deepEqual(await page.locator('#practice-home-confirm-btn').evaluate(e => { const c = getComputedStyle(e); return [c.backgroundColor, c.textDecorationLine]; }), ['rgb(185, 28, 28)', 'none']);
  await snapshot(page, base.name + '-home-confirm-ja');
  await page.locator('#practice-home-confirm-btn').click();
  await page.waitForURL(url => url.pathname === '/');
  assert.equal(await page.locator('#dc-inline-editor').count(), 0, 'the editor is gone at home');
  await popup.waitForEvent('close', { timeout: 5000 }).catch(() => {});
  assert.equal(popup.isClosed(), true, 'going home closes the output windows');
}
/**
 * 単独作品ページでは、作品の全画面 (⛶) とマッピング編集を両立させない (#103)。
 * 全画面中はマッピングへ入る操作を、編集中は全画面へ入る操作を出さず、どの順でも黒一色にならない。
 * gallery の作品 (/a) と、OP / Gist と同じ srcdoc 経路の作品 (/b) で確かめる。
 */
async function fullscreenMapping(page, base) {
  const mapping = page.locator('#open-windows-btn'), fullscreen = page.locator('#fullscreen-btn');
  // 編集か作品のどちらかが描画されているか (黒一色でないか)
  const shown = p => p.evaluate(() => {
    const rendered = el => {
      if (!el) return false;
      const style = getComputedStyle(el), rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    return { editor: rendered(document.querySelector('#dc-inline-editor')), sketch: rendered(document.querySelector('#sketch-iframe')) };
  });
  const notBlack = async (p, when) => {
    const s = await shown(p);
    assert.ok(s.editor || s.sketch, `${when}: the editor or the sketch is visible (got ${JSON.stringify(s)})`);
    return s;
  };
  // ボタンが出ていないこと、キーボード (フォーカスして Enter) でも押せないこと。
  // 結果の確認 (黒画面にならないか等) を先に行い、出ていない・フォーカスできないことは最後に確かめる
  const pressViaKeyboard = async (p, button) => {
    const shownBefore = await p.locator(button).isVisible();
    const focused = await p.evaluate(selector => { const b = document.querySelector(selector); b.focus(); return document.activeElement === b; }, button);
    if (focused) { await p.keyboard.press('Enter'); await p.waitForTimeout(500); } // 全画面の切り替えは非同期
    return () => {
      assert.equal(shownBefore, false, `${button} is not shown`);
      assert.equal(focused, false, `${button} cannot take keyboard focus`);
    };
  };
  // 全画面の出入りは非同期で、fullscreenElement が先に変わり、fullscreenchange (.fullscreen の付け外し) が後から届く。
  // 起きるべき変化は固定の待ちでなく、状態がそろうまで期限付きで待つ (遅い CI でも同じ結果になるように)。
  // 起きないことの確認 (全画面に入っていない等) だけは、固定の待ちのあとに確かめる
  const until = async (p, predicate, message, arg) => {
    try { await p.waitForFunction(predicate, arg, { timeout: 5000 }); } catch {
      const now = await p.evaluate(() => ({ fullscreen: document.fullscreenElement && (document.fullscreenElement.id || document.fullscreenElement.className),
        container: document.querySelector('.fullscreen-sketch-container').className, seen: window.fs103,
        mapping: document.querySelector('#open-windows-btn').hidden, editor: !document.querySelector('#dc-inline-editor').hidden }));
      assert.fail(`${message} (state: ${JSON.stringify(now)})`);
    }
  };
  const enterFullscreen = (p, message) => until(p, () => document.fullscreenElement !== null
    && document.querySelector('.fullscreen-sketch-container.fullscreen') && document.querySelector('#open-windows-btn').hidden, message);
  const leaveFullscreen = (p, message) => until(p, () => document.fullscreenElement === null
    && !document.querySelector('.fullscreen-sketch-container.fullscreen') && !document.querySelector('#open-windows-btn').hidden
    && !document.querySelector('#fullscreen-btn').hidden, message);
  const isFullscreen = p => p.evaluate(() => document.fullscreenElement !== null);
  const editorOpen = p => p.locator('#dc-inline-editor').isVisible();
  const layout = p => p.evaluate(() => {
    const c = document.querySelector('.fullscreen-sketch-container');
    return { classes: [...c.classList].sort().join(' '), buttons: ['#fullscreen-btn', '#open-windows-btn'].map(s => {
      const b = document.querySelector(s), style = getComputedStyle(b);
      return `${s}:${style.display}/${style.opacity}/${style.pointerEvents}/${b.disabled}/${b.hidden}`;
    }).join(' ') };
  });
  const initial = await layout(page);

  // 1) 全画面にすると、マッピングの入口は出ず、キーボードでも入れない
  await fullscreen.click(); await enterFullscreen(page, '⛶ enters fullscreen and hides the mapping entry');
  await page.mouse.move(600, 400); await page.mouse.move(620, 420); // 全画面中に隠れた UI を出す
  await snapshot(page, base.name + '-fullscreen');
  const mappingHidden = await pressViaKeyboard(page, '#open-windows-btn');
  await notBlack(page, 'fullscreen');
  assert.equal(await editorOpen(page), false, 'fullscreen: no key opens the editor');
  assert.equal(await isFullscreen(page), true);
  assert.deepEqual(await shown(page), { editor: false, sketch: true });
  mappingHidden();
  // 2) 全画面を ⛶ で抜けると、レイアウトとマッピングの入口が元に戻る
  await fullscreen.click(); await leaveFullscreen(page, '⛶ leaves fullscreen and brings both entries back');
  assert.deepEqual(await layout(page), initial, 'leaving fullscreen restores the layout');
  // 3) 編集中は全画面の入口が出ず、キーボード (⛶ へのフォーカス、F キー) でも全画面にならない
  await mapping.click(); await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth > 0);
  await snapshot(page, base.name + '-editing');
  const fullscreenHidden = await pressViaKeyboard(page, '#fullscreen-btn');
  for (const key of ['f', 'F']) { await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press(key); }
  await page.waitForTimeout(500);
  await notBlack(page, 'editing');
  assert.equal(await isFullscreen(page), false, 'editing: no key enters fullscreen');
  assert.deepEqual(await shown(page), { editor: true, sketch: false });
  fullscreenHidden();
  // 4) 想定外の経路で編集中に全画面へ入っても、すぐ抜けて編集を見せ続ける。コンテナでも作品の iframe でも同じ
  const settle = p => p.waitForTimeout(500); // 全画面の出入りは非同期
  const fsElement = p => p.evaluate(() => document.fullscreenElement && (document.fullscreenElement.id || document.fullscreenElement.className));
  // 編集画面の中央で実際に指している要素のカーソル (none ならカーソルが消えている)
  const editorCursor = p => p.evaluate(() => {
    const r = document.querySelector('#dc-inline-editor').getBoundingClientRect();
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return el && document.querySelector('#dc-inline-editor').contains(el) ? getComputedStyle(el).cursor : `not on the editor: ${el?.tagName}`;
  });
  const gesture = (p, action) => p.evaluate(action => {
    // Playwright のクリックをユーザー操作として、その処理の中で全画面を要求する
    document.querySelector('#fs103')?.remove();
    const b = document.createElement('button'); b.id = 'fs103'; b.textContent = 'fs';
    b.style.cssText = 'position:fixed;left:0;bottom:0;z-index:99999';
    b.onclick = new Function(action); document.body.append(b);
    window.fs103 = []; // fullscreenchange ごとの全画面要素 (入ったことの確認)
    window.fsName = el => el && (el.id || (el.classList.contains('fullscreen-sketch-container') ? 'container' : el.tagName));
    document.onfullscreenchange = () => window.fs103.push(window.fsName(document.fullscreenElement));
  }, action).then(() => p.locator('#fs103').click());
  // 全画面に一度入り (fullscreenchange で要素 name)、その後に抜けた (null) ところまで待つ
  const enteredThenLeft = name => until(page, name => window.fs103.join() === `${name},` && document.fullscreenElement === null
    && !document.querySelector('.fullscreen-sketch-container.fullscreen'), `${name} fullscreen entered while editing is exited at once`, name);
  await gesture(page, `document.querySelector('.fullscreen-sketch-container').requestFullscreen()`);
  await enteredThenLeft('container');
  assert.deepEqual(await shown(page), { editor: true, sketch: false }, 'the editor stays after the container fullscreen');
  await gesture(page, `document.querySelector('#sketch-iframe').contentDocument.documentElement.requestFullscreen()`);
  await enteredThenLeft('sketch-iframe');
  assert.deepEqual(await shown(page), { editor: true, sketch: false }, 'the editor stays after the sketch fullscreen');
  // 全画面のクラス (.fullscreen) が編集中に付いても、編集は隠れず、カーソルも消えない (黒画面の規則が戻ると赤くなる)
  await page.evaluate(() => document.querySelector('.fullscreen-sketch-container').classList.add('fullscreen'));
  await notBlack(page, 'the fullscreen class while editing');
  assert.notEqual(await editorCursor(page), 'none', 'the fullscreen class while editing keeps the cursor on the editor');
  await page.evaluate(() => { document.querySelector('.fullscreen-sketch-container').classList.remove('fullscreen'); document.querySelector('#fs103').remove(); });
  // 5) 編集を閉じると全画面の入口が戻り、全画面に入れる
  await closeEditor(page);
  assert.deepEqual(await layout(page), initial, 'closing the editor restores the layout');
  await fullscreen.click(); await enterFullscreen(page, '⛶ enters fullscreen again after the editor closes');
  await page.evaluate(() => document.exitFullscreen()); await leaveFullscreen(page, 'leaving that fullscreen brings both entries back');
  // 6) ⛶ の全画面が確定する前に (同じ操作の中で) マッピングを押しても、全画面と編集は重ならない
  await gesture(page, `document.querySelector('#fullscreen-btn').click(); document.querySelector('#open-windows-btn').click();`);
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth > 0);
  assert.equal(await editorOpen(page), true, '⛶ then mapping in one task opens the editor');
  // ⛶ の要求は編集の開始より後に確定する。入って抜けるところまで待ち、その後は全画面に戻らないことを確かめる
  await until(page, () => window.fs103.join() === 'container,' && document.fullscreenElement === null, '⛶ then mapping in one task leaves fullscreen');
  await settle(page);
  assert.equal(await fsElement(page), null, '⛶ then mapping in one task stays out of fullscreen');
  assert.notEqual(await editorCursor(page), 'none', '⛶ then mapping in one task keeps the cursor on the editor');
  await page.evaluate(() => document.querySelector('#fs103').remove());
  await closeEditor(page);
  assert.deepEqual(await layout(page), initial, 'closing that editor restores the layout');

  // 7) 作品の読み込み前に ⛶ を押しても、全画面の間はマッピングの入口が出ない
  const early = await page.context().newPage();
  let releaseSketch; const held = new Promise(resolve => { releaseSketch = resolve; });
  await early.route('**/sketches/a/index.html', async route => { await held; await route.fulfill({ contentType: 'text/html', body: sketchHtml() }); });
  await early.goto(base.url + '/a'); await early.waitForSelector('#fullscreen-btn');
  await early.locator('#fullscreen-btn').click(); await early.waitForFunction(() => document.fullscreenElement !== null);
  await enterFullscreen(early, 'fullscreen before the sketch loads is reflected and hides the mapping entry');
  await early.mouse.move(600, 400); await early.mouse.move(620, 420);
  assert.equal(await early.locator('#open-windows-btn').isVisible(), false, 'fullscreen before the sketch loads hides the mapping entry');
  releaseSketch();
  await early.waitForFunction(() => document.querySelector('#sketch-iframe')?.contentDocument?.querySelector('canvas'));
  assert.equal(await early.locator('#open-windows-btn').isVisible(), false, 'the mapping entry stays hidden after the sketch loads');
  // 読み込み後の作品の上でマウスを動かしても、自動で隠れた UI が戻る (作品の document の操作も拾う)
  await early.waitForFunction(() => document.querySelector('#fullscreen-btn').style.opacity === '0', null, { timeout: 6000 });
  await early.mouse.move(700, 450); await early.mouse.move(720, 470);
  await early.waitForFunction(() => document.querySelector('#fullscreen-btn').style.opacity === '1', null, { timeout: 2000 })
    .catch(() => assert.fail('moving over the loaded sketch shows the hidden UI again'));
  await early.evaluate(() => document.exitFullscreen());
  await leaveFullscreen(early, 'leaving fullscreen brings the mapping entry back');
  await early.close();

  // OP / Gist と同じ srcdoc 経路の作品でも、全画面中はマッピングに入れない
  const other = await page.context().newPage();
  await other.goto(base.url + '/b'); await other.waitForSelector('#sketch-iframe');
  await other.locator('#fullscreen-btn').click(); await enterFullscreen(other, 'srcdoc: ⛶ enters fullscreen and hides the mapping entry');
  await other.mouse.move(600, 400); await other.mouse.move(620, 420);
  const srcdocHidden = await pressViaKeyboard(other, '#open-windows-btn');
  await notBlack(other, 'srcdoc fullscreen');
  assert.equal(await editorOpen(other), false, 'srcdoc fullscreen: no key opens the editor');
  srcdocHidden();
  await other.close();
}

/** 左端のアクティビティバー (#215): パネル切替・選択中の再押下で折り畳み・畳んだままの Undo・キーボード・狭い画面。 */
async function activityBar(page, base) {
  await page.locator(entryButton).click();
  await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  const requests = observedRequests.get(page);
  const loadedPanel = () => requests.some(url => /PracticePanel/.test(url));
  const tabs = page.locator('.dc-activity-tabs');
  assert.equal(await tabs.getAttribute('role'), 'tablist'); assert.equal(await tabs.getAttribute('aria-orientation'), 'vertical');
  assert.deepEqual(await tabs.locator('.dc-activity-btn').evaluateAll(bs => bs.map(b => b.dataset.toolPanel)), ['mappings', 'outputs', 'check', 'preview3d', 'project']);
  const bar = await page.locator('.dc-activity-bar').boundingBox(), tool = await page.locator('.tool-column').boundingBox();
  assert.ok(bar.x <= 1 && bar.width <= 48 && Math.abs(bar.x + bar.width - tool.x) <= 1, 'the activity bar sits at the left edge, right before the tool column');
  assert.ok((await page.locator('.dc-activity-bar-footer #practice-stop').boundingBox()).y > (await tabs.boundingBox()).y + (await tabs.boundingBox()).height, 'close is below the panel buttons');
  const title = page.locator('#dc-tool-panel-title');
  const visible = async selector => page.locator(selector).isVisible();
  // 既定は「マッピング」。マッピング一覧と選択中の詳細 (ソース設定・マッピング設定) が同じパネルにある (#228)。
  const mappingControls = ['#add-mapping-btn', '#add-mask-btn', '#mappings-list', '#reset-source-btn', '#reset-mapping-btn'];
  const outputControls = ['#add-output-btn', '#outputs-list', '#output-x-input'];
  const otherControls = ['[data-pattern="grid"]', '#dev-mode-toggle', '#export-settings-btn'];
  assert.equal(await activePanel(page), 'mappings');
  assert.equal(await page.locator('#dc-activity-mappings').getAttribute('aria-expanded'), 'true');
  assert.equal(await title.innerText(), 'Mappings');
  for (const selector of mappingControls) assert.equal(await visible(selector), true, `${selector} is in mappings`);
  for (const selector of [...outputControls, ...otherControls]) assert.equal(await visible(selector), false, `${selector} is in another panel`);
  await page.locator('#add-mapping-btn').click(); const mappings = (await state(page)).mappings.length;
  // 出力: 出力ウィンドウ一覧と選択中の出力の位置・サイズ (出力設定)。
  await page.locator('#dc-activity-outputs').click();
  assert.equal(await title.innerText(), 'Outputs');
  for (const selector of outputControls) assert.equal(await visible(selector), true, `${selector} is in outputs`);
  for (const selector of [...mappingControls, ...otherControls]) assert.equal(await visible(selector), false, `${selector} is not in outputs`);
  await snapshot(page, base.name + '-activity-outputs');
  // 確認: テストパターンと開発モード。ここまでは 3D を読み込まない。
  await page.locator('#dc-activity-check').click();
  assert.equal(await title.innerText(), 'Check');
  assert.equal(await visible('[data-pattern="grid"]'), true); assert.equal(await visible('#dev-mode-toggle'), true);
  assert.equal(await visible('#add-output-btn'), false);
  assert.equal(await page.locator('.dc-tool-panel.is-active').count(), 1);
  assert.equal(loadedPanel(), false, 'mappings, outputs and check panels never load 3D');
  // 下端はホームへ戻る (家) と閉じる (×) だけ。会場の作成・調整は使う頻度が低いのでここには置かない (#225)。
  const homeLink = page.locator('.dc-activity-bar-footer #practice-home');
  assert.match(await homeLink.getAttribute('href'), /^\/$/); assert.equal(await homeLink.getAttribute('target'), null);
  assert.equal(await homeLink.getAttribute('aria-label'), 'Back to home');
  assert.deepEqual(await page.locator('.dc-activity-bar-footer a, .dc-activity-bar-footer button').evaluateAll(es => es.filter(e => e.checkVisibility()).map(e => e.id)), ['practice-home', 'practice-stop']);
  assert.equal(await page.locator('#practice-venue').count(), 1, 'the venue entry exists, inside the project panel');
  assert.equal(await page.locator('.dc-activity-bar #practice-venue').count(), 0, 'the venue entry is not on the activity bar');
  // プロジェクト: 開いても 3D (PracticePanel) は読み込まない (#169)。保存・読込が「設定の入出力」より先に並ぶ。
  await page.locator('#dc-activity-project').click();
  assert.equal(await title.innerText(), 'Project');
  await page.locator('#practice-project-name').waitFor();
  assert.equal(loadedPanel(), false, 'opening the project panel does not load 3D');
  // 保存・読込 → 設定の入出力 → 会場の作成・調整 (末尾、別タブ) の順 (#225)。
  assert.deepEqual(await page.locator('#dc-tool-panel-project > *').evaluateAll(es => es.map(e => e.querySelector('#dc-practice-project') ? 'project' : e.querySelector('#export-settings-btn') ? 'io' : e.querySelector('#practice-venue') ? 'venue' : '?')), ['project', 'io', 'venue']);
  const venueLink = page.locator('#dc-tool-panel-project #practice-venue');
  assert.equal(await venueLink.isVisible(), true);
  assert.equal(await venueLink.getAttribute('target'), '_blank'); assert.match(await venueLink.getAttribute('href'), /\/venue$/);
  assert.equal(await venueLink.innerText(), 'Venue setup ↗');
  // 3D: プレビューの設定と会場校正へのリンク。
  await page.locator('#dc-activity-preview3d').click();
  assert.equal(await title.innerText(), '3D');
  await page.locator('#practice-output').waitFor();
  assert.equal(loadedPanel(), true, 'opening the 3D panel loads the practice panel');
  assert.equal(await visible('#dc-tool-panel-preview3d a[href$="/venue"]'), true);
  assert.equal(await visible('#practice-project-name'), false);
  await snapshot(page, base.name + '-activity-3d');
  // 列幅を変えてから畳み、開き直すと同じ幅に戻る。
  await showPanel(page, 'mappings');
  const resizer = await page.locator('.dc-column-resizer[data-resize-edge="tool"]').boundingBox();
  await page.mouse.move(resizer.x + resizer.width / 2, resizer.y + 200); await page.mouse.down();
  await page.mouse.move(resizer.x + resizer.width / 2 + 40, resizer.y + 200, { steps: 4 }); await page.mouse.up();
  const width = (await page.locator('.tool-column').boundingBox()).width;
  const stageWidth = (await page.locator('#output-stage').boundingBox()).width;
  await page.locator('#dc-activity-mappings').click();
  assert.equal(await page.locator('.tool-column').isVisible(), false, 'pressing the selected button collapses the tool column');
  assert.equal(await page.locator('.dc-column-resizer[data-resize-edge="tool"]').isVisible(), false);
  assert.equal(await page.locator('#dc-activity-mappings').getAttribute('aria-expanded'), 'false');
  assert.equal(await activePanel(page), 'mappings', 'collapsing keeps the selection');
  await page.waitForFunction(w => document.querySelector('#output-stage').getBoundingClientRect().width > w + 100, stageWidth);
  const sourceX = (await page.locator('.source-column').boundingBox()).x;
  assert.ok(Math.abs(sourceX - (bar.x + bar.width)) <= 8, 'the source column follows the activity bar');
  await snapshot(page, base.name + '-activity-collapsed');
  // 畳んだ間もキー操作で Undo / Redo できる。
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal((await state(page)).mappings.length, mappings - 1, 'undo works while the tool column is collapsed');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  assert.equal((await state(page)).mappings.length, mappings, 'redo works while the tool column is collapsed');
  // 別のパネルを押すと、そのパネルで開く。幅は畳む前のまま。
  await page.locator('#dc-activity-check').click();
  assert.equal(await page.locator('.tool-column').isVisible(), true);
  assert.equal(await activePanel(page), 'check'); assert.equal(await title.innerText(), 'Check');
  assert.equal((await page.locator('.tool-column').boundingBox()).width, width, 'reopening restores the resized width');
  // キーボード: 上下・Home・End で移動して選ぶ。Enter で選択中を畳み、もう一度で開く。
  await page.locator('#dc-activity-check').focus();
  const focused = () => page.evaluate(() => document.activeElement?.dataset.toolPanel);
  await page.keyboard.press('ArrowDown'); assert.equal(await activePanel(page), 'preview3d'); assert.equal(await focused(), 'preview3d');
  await page.keyboard.press('End'); assert.equal(await activePanel(page), 'project');
  await page.keyboard.press('ArrowDown'); assert.equal(await activePanel(page), 'mappings', 'ArrowDown wraps');
  await page.keyboard.press('ArrowUp'); assert.equal(await activePanel(page), 'project', 'ArrowUp wraps');
  await page.keyboard.press('Home'); assert.equal(await activePanel(page), 'mappings');
  await page.keyboard.press('ArrowDown'); assert.equal(await activePanel(page), 'outputs');
  await page.keyboard.press('ArrowUp'); assert.equal(await activePanel(page), 'mappings');
  const before = await state(page);
  await page.keyboard.press('Enter'); assert.equal(await page.locator('.tool-column').isVisible(), false, 'Enter collapses');
  await page.keyboard.press('Space'); assert.equal(await page.locator('.tool-column').isVisible(), true, 'Space reopens');
  assert.deepEqual(await state(page), before, 'activity bar keys never nudge mappings');
  // 言語切替で見出しとボタン名が追従する。
  await page.evaluate(async modules => (await import(`${modules}/i18n/index.ts`)).setLang('ja'), base.modules);
  assert.equal(await title.innerText(), 'マッピング');
  assert.equal(await page.locator('#dc-activity-outputs').getAttribute('aria-label'), '出力');
  assert.equal(await page.locator('#dc-activity-check').getAttribute('aria-label'), '確認');
  assert.equal(await page.locator('#dc-activity-project').getAttribute('title'), 'プロジェクト');
  await snapshot(page, base.name + '-activity-ja');
  // 狭い画面でも、開いた状態・畳んだ状態ともに横にはみ出さない。
  await page.setViewportSize({ width: 900, height: 800 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.ok((await page.locator('.dc-activity-bar').boundingBox()).x <= 1);
  assert.equal(await page.locator('.tool-column').isVisible(), true);
  await snapshot(page, base.name + '-activity-narrow-ja');
  await page.locator('#dc-activity-mappings').click();
  assert.equal(await page.locator('.tool-column').isVisible(), false);
  const narrowBar = await page.locator('.dc-activity-bar').boundingBox();
  assert.ok(Math.abs((await page.locator('.source-column').boundingBox()).x - (narrowBar.x + narrowBar.width)) <= 2, 'collapsed narrow layout gives the space to the source');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await snapshot(page, base.name + '-activity-narrow-collapsed-ja');
  await page.locator('#dc-activity-mappings').click();
  await closeEditor(page);
}

// #197: OP / Gist 作品のコードを固定し、取得元が更新されても固定時のコードで開く。取得元は route で差し替え、外へ出ない。
// LAN の http (secure context でない) で動かし、crypto.subtle に頼らずに固定・照合できることも確かめる。
const PIN_OP = '7197', PIN_GIST = 'c0ffee'.padEnd(32, '0');
const pinHtml = marker => `<!doctype html><body data-marker="${marker}" style="margin:0"><script>addEventListener('load',()=>{const c=document.createElement('canvas');
  c.width=640;c.height=360;document.body.append(c);const x=c.getContext('2d');(function d(){x.fillStyle='#dc9030';x.fillRect(0,0,640,360);requestAnimationFrame(d)})()})</script>`;
const PIN_URLS = { opMeta: `https://openprocessing.org/api/sketch/${PIN_OP}`, op: `https://openprocessing.org/api/sketch/${PIN_OP}/code`, gist: `https://api.github.com/gists/${PIN_GIST}` };
const pinResponses = {
  // 閲覧数のような変わりやすいメタデータは、版の照合に入らない。
  opMeta: (versions, views) => ({ visualID: Number(PIN_OP), title: 'Rehearsal sketch', mode: 'html', engineURL: '', libraries: [], license: 'CC BY-SA 3.0',
    username: 'artist', views, fileBase: `https://deckard.openprocessing.org/user1/visual${PIN_OP}/habc/` }),
  op: versions => [{ orderID: 0, title: 'index.html', code: pinHtml(`op-${versions.op}`) }],
  gist: versions => ({ id: PIN_GIST, description: 'pin test', owner: { login: 'tester' }, html_url: `https://gist.github.com/${PIN_GIST}`,
    updated_at: '2026-11-16T00:00:00Z', files: { 'index.html': { filename: 'index.html', content: pinHtml(`gist-${versions.gist}`), truncated: false } } }),
};
async function pinSources(context, versions, hits) {
  await context.route('**/sketches.json', r => r.fulfill({ json: catalog }));
  await context.route('**/sketches/a/index.html', r => r.fulfill({ contentType: 'text/html', body: sketchHtml() }));
  for (const [name, url] of Object.entries(PIN_URLS)) await context.route(url, r => {
    hits.push(name === 'gist' ? 'gist' : 'op'); if (name !== 'gist' && versions.opFails) return r.fulfill({ status: 500, json: { message: 'test outage' } });
    return r.fulfill({ json: pinResponses[name](versions, hits.length) });
  });
}
async function shownMarkers(page) { return page.evaluate(() => [...document.querySelectorAll('iframe')].map(f => f.srcdoc.match(/data-marker="([^"]+)"/)?.[1]).filter(Boolean)); }
async function openPinPage(page, url, path) {
  await page.goto(url + path); await page.waitForSelector(entryButton);
  assert.equal(await page.evaluate(() => isSecureContext), false, 'pinning runs on a non-secure origin (LAN http)');
  await page.locator(entryButton).click(); await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
  await projectControls(page);
}
async function pinItem(page) { return page.locator('#practice-content-list > li').first(); }
/** 「保存した作品を開く」。/project から開き直しても URL は変わらないので、作り直された編集画面を待つ。 */
async function openSaved(page) {
  await projectControls(page); await page.evaluate(() => { window.previousVideo = document.querySelector('#source-video'); });
  await page.locator('#practice-open-content').click();
  await page.waitForURL('**/project');
  await page.waitForFunction(() => { const video = document.querySelector('#source-video'); return video && video !== window.previousVideo && video.videoWidth === 640; });
  await projectControls(page);
}
async function pinning(_page, base) {
  const url = base.url.replace('127.0.0.1', INSECURE_HOST), versions = { op: 'A', gist: 'A', opFails: false }, hits = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', locale: 'en-US' });
  const errors = []; context.on('page', p => p.on('pageerror', e => errors.push(e.message))); observeConsole(context);
  let exported;
  try {
    await pinSources(context, versions, hits);
    const page = await context.newPage(); page.setDefaultTimeout(20000);
    await openPinPage(page, url, `/op/${PIN_OP}`);
    let item = await pinItem(page);
    assert.equal(await item.locator('[data-action]').evaluateAll(b => b.map(x => x.dataset.action)).then(a => a.join()), 'pin', 'an unpinned OP sketch offers to pin');
    const fetchesBeforePin = hits.length;
    await item.locator('[data-action="pin"]').click();
    await item.locator('[data-action="refresh"]').waitFor();
    assert.equal(hits.length, fetchesBeforePin, 'pinning keeps the version on screen without fetching again');
    assert.match(await item.innerText(), /Pinned: code fetched .+\n[^]*Assets load from the source \(not pinned\)\./);
    const pinnedA = (await draftProject(page, base)).content[0];
    assert.equal(pinnedA.revisionPinned, true); assert.match(pinnedA.hash, /^[0-9a-f]{64}$/);
    await snapshot(page, base.name + '-pinned');

    // 作者が作品を更新しても、固定時のコードで開く。取得元へ問い合わせない。
    versions.op = 'B'; hits.length = 0;
    await openSaved(page);
    assert.deepEqual(await shownMarkers(page), ['op-A'], 'the pinned code opens although the source changed');
    assert.deepEqual(hits, [], 'a pinned sketch opens without asking the source');
    item = await pinItem(page);
    await item.locator('[data-action="refresh"]').waitFor();
    assert.doesNotMatch(await item.innerText(), /not the pinned code/, 'the pinned version is the one on screen');

    // 書き出しは参照と hash だけ。第三者のコードは含めない。
    exported = await exportProject(page);
    assert.deepEqual({ pinned: exported.content[0].revisionPinned, hash: exported.content[0].hash }, { pinned: true, hash: pinnedA.hash });
    assert.doesNotMatch(JSON.stringify(exported), /op-A|createElement\('canvas'\)/, 'the package carries no sketch code');

    // 最新版の取得に失敗したら、直前の固定を保つ。
    versions.opFails = true;
    await item.locator('[data-action="refresh"]').click();
    await page.waitForFunction(() => document.querySelector('#dc-practice-status').textContent.includes('Could not fetch the latest version'));
    assert.equal((await draftProject(page, base)).content[0].hash, pinnedA.hash, 'a failed refresh keeps the pin');
    await logged(page, /Latest sketch code could not be fetched/);
    versions.opFails = false;
    await item.locator('[data-action="refresh"]:not([disabled])').click();
    await page.waitForFunction(() => document.querySelector('#dc-practice-status').textContent.includes('Pinned the latest version'));
    const pinnedB = (await draftProject(page, base)).content[0].hash;
    assert.notEqual(pinnedB, pinnedA.hash, 'getting the latest version pins the updated code');
    await page.waitForFunction(() => document.querySelector('#practice-content-list').innerText.includes('not the pinned code'));
    await openSaved(page);
    assert.deepEqual(await shownMarkers(page), ['op-B'], 'the refreshed pin opens');

    // 固定を解除すると、取得元の最新のコードで開く。
    versions.op = 'C';
    await (await pinItem(page)).locator('[data-action="unpin"]').click();
    assert.equal((await draftProject(page, base)).content[0].revisionPinned, false);
    await openSaved(page);
    assert.deepEqual(await shownMarkers(page), ['op-C'], 'an unpinned sketch opens the latest code');

    // Gist も同じく固定時のファイルで開く。
    await openPinPage(page, url, `/gist/${PIN_GIST}`);
    await (await pinItem(page)).locator('[data-action="pin"]').click();
    await (await pinItem(page)).locator('[data-action="refresh"]').waitFor();
    versions.gist = 'B';
    await openSaved(page);
    assert.deepEqual(await shownMarkers(page), ['gist-A'], 'a pinned Gist opens its pinned files');
    const gistPinned = (await draftProject(page, base)).content[0];

    // スライドショーでも、固定した作品はそれぞれ固定時のコードで開く。
    const both = structuredClone(exported);
    both.content = [{ ...both.content[0], hash: pinnedB }, gistPinned]; both.show = { ...both.show, contentIds: both.content.map(c => c.id), currentIndex: 0 };
    await importProject(page, both);
    hits.length = 0;
    await openSaved(page);
    assert.ok((await shownMarkers(page)).includes('op-B'), 'the slideshow opens the pinned OP code');
    await page.locator('#next-btn').click();
    await page.waitForFunction(() => [...document.querySelectorAll('iframe')].some(f => f.srcdoc.includes('data-marker="gist-A"')));
    assert.deepEqual((await shownMarkers(page)).filter(m => m === 'op-C' || m === 'gist-B'), [], 'no sketch in the slideshow uses the latest code');
    assert.deepEqual(hits, [], 'the slideshow resolves pinned sketches without the network');
    assert.deepEqual(errors, [], 'no browser errors while pinning');
  } finally { await context.close(); }

  // 受け取った側 (固定時のコードが無いブラウザ)。今の内容が同じなら黙って固定時のコードとして残し、違えば知らせて固定し直せる。
  for (const latest of ['A', 'C']) {
    const other = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', locale: 'en-US' });
    try {
      observeConsole(other); versions.op = latest;
      await pinSources(other, versions, hits);
      const page = await other.newPage(); page.setDefaultTimeout(20000);
      await openPinPage(page, url, '/a');
      await importProject(page, exported);
      const item = await pinItem(page);
      if (latest === 'A') {
        await item.locator('[data-action="refresh"]').waitFor();
        await page.waitForFunction(() => /Pinned: code fetched/.test(document.querySelector('#practice-content-list').innerText));
        const stored = await page.evaluate(async ({ modules, hash }) => (await import(`${modules}/practice/snapshotStore.ts`)).readSnapshot(hash), { modules: base.modules, hash: exported.content[0].hash });
        assert.equal(stored?.hash, exported.content[0].hash, 'unchanged content is kept as the pinned code in the receiving browser');
      } else {
        await item.locator('[data-action="repin"]').waitFor();
        assert.match(await item.innerText(), /The content has changed since it was pinned/);
        await snapshot(page, base.name + '-pin-changed');
        assert.equal((await draftProject(page, base)).content[0].hash, exported.content[0].hash, 'the mismatch alone changes nothing');
        await item.locator('[data-action="repin"]').click();
        await item.locator('[data-action="refresh"]').waitFor();
        const repinned = (await draftProject(page, base)).content[0];
        assert.equal(repinned.revisionPinned, true); assert.notEqual(repinned.hash, exported.content[0].hash, 'pinning again uses the current content');
        await openSaved(page);
        assert.deepEqual(await shownMarkers(page), ['op-C']);
      }
    } finally { await other.close(); }
  }
}

// #308: Service Worker のキャッシュに古い内容があっても、「最新版を取得」と受け取った固定の照合は取得元の今の内容を使い、
// 届かなければ失敗する。ふだん開くときは今までどおりキャッシュから返る。dev サーバは SW を登録しないので、ここで登録する。
// Playwright の route はブラウザのキャッシュを切り、すべての取得が cache: 'reload' になる。確かめたい違いが消えるので、
// 取得元はブラウザ全体の CDP の Fetch で差し替える。
async function pinServiceWorker(_page, base) {
  const versions = { op: 'A', gist: 'A', offline: false }, hits = [];
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const errors = []; context.on('page', p => p.on('pageerror', e => errors.push(e.message))); observeConsole(context);
  const sources = await browser.newBrowserCDPSession();
  sources.on('Fetch.requestPaused', ({ requestId, request }) => {
    const name = Object.keys(PIN_URLS).find(key => PIN_URLS[key] === request.url);
    if (name && request.method === 'GET') hits.push(name);
    void (versions.offline || !name ? sources.send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' })
      : sources.send('Fetch.fulfillRequest', { requestId, responseCode: 200, body: Buffer.from(JSON.stringify(pinResponses[name](versions, hits.length))).toString('base64'),
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }, { name: 'Access-Control-Allow-Headers', value: '*' }] }));
  });
  try {
    // ホスト版の Gist の中継は、GitHub に直接届かないときだけ試される。ここでは中継にも届かない
    await sources.send('Fetch.enable', { patterns: ['https://openprocessing.org/*', 'https://api.github.com/*', '*/gist-api/*'].map(urlPattern => ({ urlPattern })) });
    const page = await context.newPage(); page.setDefaultTimeout(20000);
    /** 作品を開くときと同じ、キャッシュの指定の無い取得。返った版を返す。 */
    const plainFetch = kind => page.evaluate(async url => (await (await fetch(url)).text()).match(/data-marker=\\"([^"\\]+)/)?.[1], PIN_URLS[kind]);
    const cached = (kind, text) => page.waitForFunction(async ({ url, text }) => (await (await caches.match(url))?.text())?.includes(text), { url: PIN_URLS[kind], text });
    const refresh = async message => {
      await (await pinItem(page)).locator('[data-action="refresh"]:not([disabled])').click();
      await page.waitForFunction(message => document.querySelector('#dc-practice-status').textContent.includes(message), message);
      return (await draftProject(page, base)).content[0].hash;
    };
    for (const kind of ['op', 'gist']) {
      versions.offline = false;
      await page.goto(`${base.url}/${kind}/${kind === 'op' ? PIN_OP : PIN_GIST}`); await page.waitForSelector(entryButton);
      await page.evaluate(async () => {
        const controlled = new Promise(done => navigator.serviceWorker.addEventListener('controllerchange', done, { once: true }));
        await navigator.serviceWorker.register('/sw.js'); if (!navigator.serviceWorker.controller) await controlled;
      });
      for (const name of kind === 'op' ? ['opMeta', 'op'] : ['gist']) { await plainFetch(name); await cached(name, name === 'opMeta' ? 'Rehearsal' : `${kind}-A`); }
      await page.locator(entryButton).click(); await page.waitForFunction(() => document.querySelector('#source-video')?.videoWidth === 640);
      await projectControls(page);
      await (await pinItem(page)).locator('[data-action="pin"]').click();
      await (await pinItem(page)).locator('[data-action="refresh"]').waitFor();
      const pinned = (await draftProject(page, base)).content[0].hash;

      // 届かないときは失敗とし、固定を保つ。キャッシュの内容を最新版として扱わない
      versions.offline = true;
      assert.equal(await plainFetch(kind), `${kind}-A`, `${kind}: a sketch opened before still opens offline from the cache`);
      assert.equal(await refresh('Could not fetch the latest version'), pinned, `${kind}: an offline refresh keeps the pin`);
      versions.offline = false;

      // 作者が更新したら、キャッシュが新しくても今の内容で固定し直す
      versions[kind] = 'B'; hits.length = 0;
      if (kind === 'op') {
        assert.equal(await plainFetch('op'), 'op-A', 'opening an OP sketch keeps using the cached code');
        assert.deepEqual(hits, [], 'a cached OP sketch is not requested again');
      }
      const refreshed = await refresh('Pinned the latest version');
      assert.notEqual(refreshed, pinned, `${kind}: the refresh pins the updated code`);
      await cached(kind, `${kind}-B`); // 次に普通に開くときのために、取れた内容へ入れ替わる

      // 受け取ったプロジェクトの固定時のコードがこのブラウザに無いとき、比べて固定し直すのは取得元の今の内容。
      // 画面には A、キャッシュには B が残っている
      versions[kind] = 'C';
      const received = await exportProject(page); received.content[0].hash = 'f'.repeat(64);
      // 今の内容を確かめられないときは、画面やキャッシュの古い内容で固定し直させない
      versions.offline = true; await importProject(page, received);
      await page.waitForFunction(() => document.querySelector('#practice-content-list').innerText.includes('current content could not be fetched'));
      assert.equal(await (await pinItem(page)).locator('[data-action="repin"]').count(), 0, `${kind}: stale code is not offered as the current code`);
      versions.offline = false; received.content[0].hash = 'e'.repeat(64);
      await importProject(page, received);
      await (await pinItem(page)).locator('[data-action="repin"]').click();
      await (await pinItem(page)).locator('[data-action="refresh"]').waitFor();
      const repinned = (await draftProject(page, base)).content[0].hash;
      assert.equal([pinned, refreshed, 'e'.repeat(64)].includes(repinned), false, `${kind}: pinning again uses the current code`);
      assert.equal(await refresh('already the latest version'), repinned, `${kind}: the repinned code is the latest one`);
      // 固定時のコードの記録が無くても、キャッシュに残っていれば、オフラインのままそれを固定時のコードとして残す
      await cached(kind, `${kind}-C`); await closeEditor(page);
      await page.evaluate(async () => {
        const db = await new Promise((done, fail) => { const r = indexedDB.open('dropcaster.sketch-snapshots', 1); r.onsuccess = () => done(r.result); r.onerror = fail; });
        await new Promise((done, fail) => { const t = db.transaction('snapshots', 'readwrite'); t.objectStore('snapshots').clear(); t.oncomplete = done; t.onerror = fail; }); db.close();
      });
      versions.offline = true; await page.locator(entryButton).click(); await projectControls(page);
      await page.waitForFunction(() => /Pinned: code fetched/.test(document.querySelector('#practice-content-list')?.innerText));
      assert.equal((await draftProject(page, base)).content[0].hash, repinned);

      // 次の作品は、キャッシュも登録も無いところから始める (制御されたまま開くと、dev サーバのページは登録を外して読み込み直す)
      await page.evaluate(async () => {
        for (const registration of await navigator.serviceWorker.getRegistrations()) await registration.unregister();
        for (const name of await caches.keys()) await caches.delete(name);
      });
    }
    assert.deepEqual(errors, [], 'no browser errors while pinning through the service worker');
  } finally { await context.close(); await sources.detach(); }
}

try {
  for (const config of ['vite.config.ts', 'apps/web/vite.config.ts']) {
    const hosted = config.startsWith('apps/'), name = hosted ? 'hosted' : 'gallery';
    if (process.env.PRACTICE_ENTRY && name !== process.env.PRACTICE_ENTRY) continue;
    const server = await createServer({ configFile: resolve(root, config), root: hosted ? resolve(root, 'apps/web') : root,
      server: { host: '127.0.0.1', port: 0, strictPort: false, open: false, watch: null, hmr: false, allowedHosts: [INSECURE_HOST] }, logLevel: 'error' });
    try {
      await server.listen();
      const base = { name, url: `http://127.0.0.1:${server.httpServer.address().port}`, modules: hosted ? `/@fs${root.slice(0,-1)}/src/viewer` : '/src/viewer' };
      for (const [testName, run] of Object.entries({workspace, workspaceSlideshow: workspace, lifecycle, projects, slideshow, slideshowShortcuts, recovery, outputs, outputUndo, unavailable, projectWithoutWebgl, projectImport3d, unreadableLayout, layoutLimits, venueDecodes, cancellation, loading, confirmClose, confirmHome, history, duplicate, mappingLock, maskSelect, maskDraftKeys, nudgeSelectKeys, cornerInput, zoomPan, activityBar, sample, slideshowDraft, slideshowLarge, slideshowCatalogShapes, slideshowExportRefused, slideshowUnsavableKeepsDraft, sketchCatalogLookup, projectTooLarge, fullscreenMapping, multiProjectorGuides, pinning, pinServiceWorker})) {
        if (process.env.PRACTICE_CASE && process.env.PRACTICE_CASE !== testName) continue;
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', locale: 'en-US' });
        const errors = []; context.on('page', page => page.on('pageerror', e => errors.push(e.message))); observeConsole(context);
        try {
          const page = await setup(context, base, testName.toLowerCase().includes('slideshow') ? '/slideshow' : testName === 'recovery' ? '/w' : '/a', !testName.startsWith('workspace') && !['projectWithoutWebgl', 'projectImport3d', 'venueDecodes'].includes(testName));
          await run(page, base); assert.deepEqual(errors, [], `${name}/${testName}: browser errors`);
          console.log(`${name}/${testName}: PASS`);
        } finally { await context.close(); }
      }
    } finally { await server.close(); }
  }
} finally { await browser.close(); }
