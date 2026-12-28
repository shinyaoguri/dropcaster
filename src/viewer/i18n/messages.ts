// viewer (ブラウザ) の翻訳辞書。
// 新キーを追加するときは ja / en の両方に揃えること（fallback は en）。

import { calibrationEn, calibrationJa } from '../venue/messages';
import { practiceEn, practiceJa } from '../practice/messages';
import { pwaEn, pwaJa } from '../pwa/messages';
const en = {
  ...practiceEn, ...calibrationEn, ...pwaEn,
  // 言語切替
  'lang.label': 'Language',
  'lang.en': 'English',
  'lang.ja': '日本語',
  'lang.toggle.title': 'Switch language',

  // 作品参照の入力 (Hero / Inline)。OpenProcessing の作品 ID と公開 Gist の両方を受ける
  'op.hero.subtitle': 'Load an <a href="https://openprocessing.org/" target="_blank" rel="noopener noreferrer" class="op-hero-link">OpenProcessing</a> sketch or a public <a href="https://gist.github.com/" target="_blank" rel="noopener noreferrer" class="op-hero-link">Gist</a> for projection mapping.',
  'op.label': 'Sketch ID or URL',
  'op.placeholder.hero': 'e.g. 2257553 / https://gist.github.com/username/<gist id>',
  'op.placeholder.inline': 'OpenProcessing ID / Gist URL',
  'op.submit.hero': 'Load',
  'op.submit.inline': 'Open',
  'op.error.invalid': 'Enter a valid OpenProcessing sketch ID / URL, or a public Gist URL.',
  // assetProxyBaseUrl 設定済み（ホスト版など）: アセットは proxy 経由で読めるのでその旨を伝える。
  // 「mode」は OP のエディタのエンジン種別（p5js / pjs / applet ...）であって p5 を使うかどうかではない。
  // 読者に OP 内部の mode 概念を要求しないよう、除外されるもの（古い Processing(Java) 形式）を直接言う。
  // フッターは一文に留め、詳細（読み込めないケース一覧）は「?」ツールチップに集約する
  'op.hero.footer': 'Most sketches load as-is, assets included.',
  // assetProxyBaseUrl 未設定: アセット付き作品は読み込めない可能性があることを伝える
  'op.hero.footer.noProxy': 'Sketches that use uploaded assets may fail to load.',
  'op.hero.help.label': 'About sketches that cannot be loaded',
  // ツールチップは <p> 内に入るのでインライン要素 (<strong>/<br>) のみ使う
  'op.hero.help.cases':
    '<strong>Sketches that may not load or run correctly:</strong><br>' +
    '・Old Processing (Java) sketches (OpenProcessing engine modes pjs / applet, etc.)<br>' +
    '・Sketches loading assets directly from sites outside OpenProcessing (unless that site allows CORS)<br>' +
    '・Sketches that build asset URLs dynamically in code<br>' +
    '・Private or deleted sketches<br>' +
    '・Gists without an <code>index.html</code>, and secret or deleted gists<br>' +
    '* Sketches that skip p5.js and use the raw Canvas API / WebGL / WebGPU still work, as long as they were created in the p5.js editor.',
  'op.hero.help.cases.noProxy':
    '<strong>Sketches that may not load or run correctly:</strong><br>' +
    '・Sketches using uploaded assets in general (no asset proxy configured)<br>' +
    '・Old Processing (Java) sketches (OpenProcessing engine modes pjs / applet, etc.)<br>' +
    '・Sketches loading assets directly from sites outside OpenProcessing (unless that site allows CORS)<br>' +
    '・Private or deleted sketches<br>' +
    '・Gists without an <code>index.html</code>, and secret or deleted gists',

  // ギャラリー
  'gallery.title': 'Sketch Gallery',
  'gallery.slideshow': 'Slideshow',
  'gallery.card.view': 'View →',
  'gallery.card.by': 'by',
  'gallery.card.viewOriginal': 'View original on OpenProcessing',
  'gallery.card.unknownUser': 'Unknown User',

  // 404
  'error404.title': '404',
  'error404.message': 'Sketch not found',
  'error404.backLink': 'Back to gallery',

  // スケッチエラー
  'sketchError.rateLimit.title': 'Rate limit reached',
  'sketchError.rateLimit.message':
    'You have hit the OpenProcessing API rate limit (40 requests/min for anonymous use).',
  'sketchError.rateLimit.message.gist':
    'You have hit the GitHub API rate limit (60 requests/hour per IP for anonymous use).',
  'sketchError.rateLimit.countdown': 'Retrying automatically in {sec} seconds',
  'sketchError.rateLimit.retryNow': 'Retry now',
  'sketchError.unsupported.title': 'Unsupported engine',
  'sketchError.unsupported.message':
    'dropcaster does not yet support this sketch engine{modeNote}. Only <strong>p5js</strong> and <strong>html</strong> sketches can be displayed.',
  'sketchError.unsupported.modeNote': ' (detected: <code>{mode}</code>)',
  'sketchError.unsupported.openOnOp': 'Open on OpenProcessing',
  'sketchError.invalidFormat.title': 'Not a runnable sketch',
  'sketchError.invalidFormat.message':
    'The gist was found, but it cannot be run as a sketch. dropcaster needs a gist that contains an <code>index.html</code> — for example one exported from canvastage.',
  'sketchError.notFound.title': 'Could not load sketch',
  'sketchError.notFound.message':
    'Failed to fetch the sketch from OpenProcessing. The ID may be wrong, or the sketch may have been deleted or made private.',
  'sketchError.notFound.message.gist':
    'Failed to fetch the gist from GitHub. The ID may be wrong, or the gist may be secret or deleted.',
  'sketchError.notFound.tryOnOp': 'Try opening on OpenProcessing',
  'sketchError.openGist': 'Open the gist on GitHub',
  'sketchError.home': 'Back to home',

  // スライドショー
  'slideshow.unit.sec': 's',
  'slideshow.prev': 'Previous',
  'slideshow.next': 'Next',
  'slideshow.pause': 'Pause',
  'slideshow.play': 'Play',
  'slideshow.fullscreen': 'Fullscreen',
  'slideshow.mapping': 'Projection mapping',
  'slideshow.empty.title': 'No sketches available',
  'slideshow.empty.message': 'No sketches were found to display.',
  'slideshow.empty.back': 'Back to gallery',
  'slideshow.author.by': 'by',
  'slideshow.author.anonymous': 'Anonymous',

  // スケッチページ
  'sketchPage.fullscreen': 'Fullscreen',
  'sketchPage.openWindows': 'Mapping',
  'sketchPage.fullscreenFailed': 'Failed to enter fullscreen',

  // ウィンドウ管理
  'window.createFailed': 'WindowManager: failed to create "{title}" (popup may be blocked)',
  'window.projectionOutput': 'Projection output',
  'window.controlPanel': 'Control panel',

  // 出力ウィンドウ
  'output.fullscreen': 'Fullscreen (F / F11)',
  'output.hint': 'Double-click or F for fullscreen / Esc to exit',
  // 作品へキーを渡す出力ウィンドウ (#163)。F は作品のものなので案内しない。
  'output.fullscreenSketchKeys': 'Fullscreen (F11)',
  'output.hintSketchKeys': 'Double-click for fullscreen / Esc to exit / Keys go to the sketch',
  // メイン画面が隠れると作品の描画と映像が止まる (#185)。出力で操作している間だけ表示する。
  'output.mainHidden': 'The video has stopped because the main window is hidden. Detach this output tab into its own window, or bring the main window to the front.',

  // コントロールパネル: 共通バナー
  'control.banner.webglLost':
    'WebGL context lost (e.g. GPU process crash).<br>The source will reload automatically if it does not recover within 2 seconds.',

  // コントロールパネル: カラムヘッダ
  'control.activity.label': 'Tool panels',
  'control.panel.mappings': 'Mappings',
  'control.panel.outputs': 'Outputs',
  'control.panel.check': 'Check',
  'control.panel.preview3d': '3D',
  'control.panel.project': 'Project',
  'control.column.source': 'Source selection',
  'control.tab.mapping': 'Mapping',
  'control.tab.layout': 'Output layout',
  'control.tab.preview': '3D preview',
  'control.tabstrip.label': 'Mapping column view switcher',

  // ツール: 出力ウィンドウセクション
  'control.outputs.title': 'Output windows',
  'control.outputs.add': '+ Add output',

  // ツール: マッピング
  'control.mappings.title': 'Mappings',
  'control.mappings.add': '+ Add mapping',
  'control.mappings.addMask': '+ Add mask',
  'control.mappings.duplicate': 'Duplicate selected',
  'control.mappings.duplicate.title': 'Duplicate the selected mapping or mask, slightly offset and just in front of the original',
  'control.mappings.duplicate.name': '{name} copy',
  'control.mappings.reorderHint': 'Drag a row to change order (top = front-most)',

  // ツール: 出力設定
  'control.outputSettings.title': 'Output settings',
  'control.outputSettings.hint': 'Edit the position and size of the active output (virtual canvas px)',
  'control.outputSettings.target': 'Target:',
  'control.outputCorrection.title': 'Brightness / color',
  'control.outputCorrection.hint': 'Multiply this output only, to match projectors. Black stays black; above 1 can clip highlights.',
  'control.outputCorrection.brightness': 'Brightness',
  'control.outputCorrection.r': 'R',
  'control.outputCorrection.g': 'G',
  'control.outputCorrection.b': 'B',
  'control.outputCorrection.reset': 'Reset brightness / color',
  'control.label.x': 'X:',
  'control.label.y': 'Y:',
  'control.label.w': 'W:',
  'control.label.h': 'H:',

  // ツール: ソース設定
  'control.sourceSettings.title': 'Source settings',
  'control.sourceSettings.hint':
    'Click a corner to select → use arrow keys to nudge (Shift+arrow for 10px)',
  'control.sourceSettings.selection': 'Selection',
  'control.reset': 'Reset',
  'control.history.label': 'Edit history',
  'control.history.undo': 'Undo',
  'control.history.redo': 'Redo',
  'control.zoom.label': 'Zoom',
  'control.zoom.in': 'Zoom in (wheel up)',
  'control.zoom.out': 'Zoom out (wheel down)',
  'control.zoom.fit': 'Fit to view',

  // ツール: テストパターン
  'control.testPattern.title': 'Test pattern',
  'control.testPattern.hint': 'Temporarily replace the source video for projector calibration',
  'control.testPattern.off': 'Off',
  'control.testPattern.white': 'White',
  'control.testPattern.grid': 'Grid',
  'control.testPattern.smpte': 'Color bars',
  'control.testPattern.motion': 'Motion',
  'control.testPattern.scroll': 'Scroll',

  // ブラックアウト (#194): 全出力を一度に黒にする。編集の「確認」パネル・帯と、編集の外のボタンで共通
  'control.blackout.title': 'Blackout',
  'control.blackout.hint': 'Turn every output black at once (B key). Surface visibility and the test pattern are left unchanged',
  'control.blackout.off': 'Black out all outputs',
  'control.blackout.on': 'Blacked out — restore',
  'control.blackout.banner': 'Blackout: every output is black.',
  'control.blackout.release': 'Restore (B)',
  'blackout.enter': 'Blackout: turn every output black (B)',
  'blackout.leave': 'Blackout is on — restore the outputs (B)',

  // ツール: 開発モード
  'control.devMode.title': 'Dev mode',
  'control.devMode.hint':
    'Overlay each mapping outline and a mouse-tracking crosshair (laser leveler style) on the output window',
  'control.devMode.on': 'ON',
  'control.devMode.off': 'OFF',

  // ツール: マッピング設定
  'control.mappingSettings.title': 'Mapping settings',
  'control.mappingSettings.hint':
    'Click a corner handle to select → use arrow keys to nudge (Shift+arrow for 10px)',
  'control.mappingSettings.corners': '4 corners (virtual canvas px · Enter applies, Esc cancels)',
  'control.mappingSettings.corner.topLeft': 'Top left',
  'control.mappingSettings.corner.topRight': 'Top right',
  'control.mappingSettings.corner.bottomRight': 'Bottom right',
  'control.mappingSettings.corner.bottomLeft': 'Bottom left',
  'control.reject.outOfRange': 'Not changed. Positions and sizes go up to 1,000,000 px.',
  'control.mappingSettings.reject.notNumber': '{corner} {axis}: enter a number. The corner was not moved.',
  'control.mappingSettings.reject.notConvex':
    '{corner} was not moved to ({x}, {y}): the surface would no longer be convex (dented, twisted or collapsed). The nearest position a drag can reach is ({nx}, {ny}).',
  'control.mappingSettings.reject.tooSteep':
    '{corner} was not moved to ({x}, {y}): the perspective would be stronger than 20×. The nearest position a drag can reach is ({nx}, {ny}).',

  // ツール: 設定 IO
  'control.io.title': 'Save / Load settings',
  'control.io.hint':
    'Export or import all settings (output layout, mapping, source selection) as a JSON file. Loading overwrites the current settings.',
  'control.io.export': 'Save',
  'control.io.import': 'Load',

  // コントロール: リサイザ
  'control.resizer.tool': 'Drag to change the tool column width',
  'control.resizer.source': 'Drag to change the source / mapping column ratio',

  // コントロール: ソース video placeholder
  'control.source.loading': 'Loading MediaStream…',

  // 投影が映らないときの原因 (#196)。ソース列に作品側、出力一覧の各行に出力側の状態を出す
  'diagnosis.source.waiting': 'Waiting for the sketch to create its canvas…',
  'diagnosis.source.noCanvas': 'No canvas found in the sketch.',
  'diagnosis.source.noCanvasHint': 'The sketch may not be creating a canvas (for example, it draws only with HTML elements). Check the sketch. Projection starts as soon as a canvas appears.',
  'diagnosis.source.captureFailed': 'Could not capture video from the sketch canvas ({error}).',
  'diagnosis.source.captureFailedHint': 'Reload the page. If it keeps happening, see the browser console for details.',
  'diagnosis.source.securityHint': 'The canvas has drawn an image or video from another site without CORS permission, so the browser does not allow capturing it. Put the file next to the sketch, or load it from a server that allows CORS.',
  'diagnosis.source.recapturing': 'The video from the canvas stopped. Capturing it again…',
  'diagnosis.source.multipleCanvases': 'The sketch has {count} canvases. The first one ({width}×{height}) is projected.',
  'diagnosis.output.notOpen': 'Not open: press “Open” to project on this output.',
  'diagnosis.output.blocked': 'Could not open the output window.',
  'diagnosis.output.blockedHint': 'Allow pop-ups for this site in the browser, then press “Open” again.',
  'diagnosis.output.playError': 'The output window could not play the video ({error}).',
  'diagnosis.output.playErrorHint': 'Close this output and open it again.',
  'diagnosis.output.notAllowedHint': 'The browser is blocking autoplay for this site. Allow autoplay in the site settings, then close this output and open it again.',

  // MappingsListPanel
  'mappingsList.name.title': 'Output name (click to select / double-click to edit)',
  'mappingsList.open': 'Open',
  'mappingsList.close': 'Close',
  'mappingsList.open.title': 'Pop out this output',
  'mappingsList.close.title': 'Close this output window',
  'mappingsList.remove': 'Remove',
  'mappingsList.remove.output.title': 'Remove this output',
  'mappingsList.remove.output.disabled': 'Cannot remove the last remaining output',
  'mappingsList.enabled.title': 'Outputting (click to stop)',
  'mappingsList.disabled.title': 'Stopped (click to output)',
  'mappingsList.import.invalid': 'Failed to load (invalid format)',
  'mappingsList.import.limit': 'Failed to load. {reason}',
  'mappingsList.import.parseError': 'Failed to load (JSON parse error)',
  'mappingsList.maskKind': 'mask',
  'mappingsList.drag.title': 'Drag to reorder (top = front-most)',
  'mappingsList.locked.title': 'Locked while drawing the active mask (press Enter to finish, Esc to cancel)',
  // 編集ロック (#190)。上の locked.title (ペン描画中の一時的なロック) とは別物
  'mappingsList.lock.item': 'Lock: protect the corners, crop and vertices from edits, reset and removal',
  'mappingsList.lock.output': 'Lock: protect the position and size from edits and removal',
  'mappingsList.unlock': 'Locked (click to unlock)',
  'mappingsList.lock.drafting': 'Finish drawing the mask before locking it',
  'mappingsList.remove.locked': 'Locked: unlock it to remove it',
  'mappingsList.remove.output.locked': '{output} is locked and cannot be removed. Unlock it to remove it.',
  'mappingsList.remove.output.carriesLocked':
    '{output} cannot be removed: locked items are on it ({names}). Removing it would move them onto another output. Unlock them to remove it.',

  // OutputVizPanel
  'outputViz.size.unstartedTitle': 'Expected resolution (output window not started)',
  'outputViz.mode.unstarted': 'Not started',
  'outputViz.mode.fullscreen': 'Fullscreen',
  'outputViz.mode.windowed': 'Windowed',
  'outputViz.display.internalSuffix': ' (built-in)',
  'outputViz.display.internalLabel': '(built-in display)',
  'outputViz.display.externalLabel': '(external display)',
  'outputViz.display.sizeOnly': 'Display size {size}',

  // LayoutPanel
  'layout.hint':
    'Drag to place output windows / resize from the bottom-right corner. The virtual canvas auto-expands to the smallest rect containing all outputs.',

  // MappingAreaPanel
  'mappingArea.scale.title': 'Uniformly scale (keep shape)',
  'mappingArea.rotate.title': 'Rotate (keep shape)',
  'mappingArea.locked': 'Locked: corners, crop and vertices cannot be edited. Unlock it in the list to edit.',
  'control.locked.reset': 'Locked: unlock it to reset',
  'control.locked.input': 'Locked: unlock it to edit',
  'layout.locked': 'locked',

  // MaskEditPanel
  'maskEdit.vertex.title': 'Drag to move vertex / Alt+click or right-click to remove',
  'maskEdit.edge.title': 'Click to insert a vertex on this edge',
  'maskEdit.translate.title': 'Drag to move the whole mask',
  'maskEdit.pen.hint': 'Click to plot vertices · Click the first vertex or press Enter to close · Backspace removes the last · Esc cancels',

  // フッタ (共通)
  'footer.copyright': '© {year} Shinya Oguri',
  'footer.license': 'MIT License',
  'footer.github': 'GitHub',

  // PWA / wakeLock 等の暗黙メッセージ
  'wakeLock.notSupported': 'Screen Wake Lock is not supported',
  'wakeLock.acquireFailed': 'Failed to acquire Wake Lock',
} as const;

const ja: Record<keyof typeof en, string> = {
  ...practiceJa, ...calibrationJa, ...pwaJa,
  'lang.label': '言語',
  'lang.en': 'English',
  'lang.ja': '日本語',
  'lang.toggle.title': '言語を切り替える',

  'op.hero.subtitle': '<a href="https://openprocessing.org/" target="_blank" rel="noopener noreferrer" class="op-hero-link">OpenProcessing</a> の作品や公開 <a href="https://gist.github.com/" target="_blank" rel="noopener noreferrer" class="op-hero-link">Gist</a> を投影マッピング用に読み込みます。',
  'op.label': '作品 ID または URL',
  'op.placeholder.hero': '例: 2257553 / https://gist.github.com/username/<gist id>',
  'op.placeholder.inline': 'OpenProcessing の ID / Gist の URL',
  'op.submit.hero': '読み込み',
  'op.submit.inline': '開く',
  'op.error.invalid': 'OpenProcessing の作品 ID / URL、または公開 Gist の URL を入力してください。',
  'op.hero.footer': 'ほとんどの作品はアセット込みでそのまま読み込めます。',
  'op.hero.footer.noProxy': 'アセットを使う作品は読み込めない場合があります。',
  'op.hero.help.label': '読み込めない作品について',
  'op.hero.help.cases':
    '<strong>読み込めない・正しく動かない場合:</strong><br>' +
    '・古い Processing(Java) 形式の作品（OpenProcessing のエンジンモードが pjs / applet など）<br>' +
    '・OpenProcessing 外のサイトから直接アセットを読む作品（読み込み先が CORS を許可していない場合）<br>' +
    '・コード内で URL を動的に組み立ててアセットを読む作品<br>' +
    '・非公開・削除済みの作品<br>' +
    '・<code>index.html</code> を含まない Gist、Secret / 削除済みの Gist<br>' +
    '※ p5.js を使わず Canvas API / WebGL / WebGPU を直接使う作品も、p5.js エディタで作られたものなら読み込めます',
  'op.hero.help.cases.noProxy':
    '<strong>読み込めない・正しく動かない場合:</strong><br>' +
    '・アップロードされたアセットを使う作品全般（asset proxy 未設定のため）<br>' +
    '・古い Processing(Java) 形式の作品（OpenProcessing のエンジンモードが pjs / applet など）<br>' +
    '・OpenProcessing 外のサイトから直接アセットを読む作品（読み込み先が CORS を許可していない場合）<br>' +
    '・非公開・削除済みの作品<br>' +
    '・<code>index.html</code> を含まない Gist、Secret / 削除済みの Gist',

  'gallery.title': 'スケッチギャラリー',
  'gallery.slideshow': 'スライドショー',
  'gallery.card.view': '表示 →',
  'gallery.card.by': 'by',
  'gallery.card.viewOriginal': 'OpenProcessing で原作を見る',
  'gallery.card.unknownUser': 'Unknown User',

  'error404.title': '404',
  'error404.message': 'スケッチが見つかりませんでした',
  'error404.backLink': 'ギャラリーに戻る',

  'sketchError.rateLimit.title': 'レート制限',
  'sketchError.rateLimit.message':
    'OpenProcessing API の 1 分あたりリクエスト上限 (匿名利用で 40 req/min) に当たりました。',
  'sketchError.rateLimit.message.gist':
    'GitHub API のリクエスト上限 (匿名利用で 60 req/時・IP 単位) に当たりました。',
  'sketchError.rateLimit.countdown': '{sec} 秒後に自動で再試行します',
  'sketchError.rateLimit.retryNow': '今すぐ再試行',
  'sketchError.unsupported.title': '未対応のエンジン',
  'sketchError.unsupported.message':
    'この作品のエンジンには dropcaster がまだ対応していません{modeNote}。現在は <strong>p5js</strong> / <strong>html</strong> モードの作品のみ表示できます。',
  'sketchError.unsupported.modeNote': '（検出: <code>{mode}</code>）',
  'sketchError.unsupported.openOnOp': 'OpenProcessing で開く',
  'sketchError.invalidFormat.title': 'スケッチとして実行できません',
  'sketchError.invalidFormat.message':
    'Gist は見つかりましたが、スケッチとして実行できませんでした。dropcaster は <code>index.html</code> を含む Gist (canvastage から書き出したものなど) を読み込めます。',
  'sketchError.notFound.title': 'スケッチが読み込めませんでした',
  'sketchError.notFound.message':
    'OpenProcessing から作品を取得できませんでした。ID が間違っているか、作品が削除・非公開になっている可能性があります。',
  'sketchError.notFound.message.gist':
    'GitHub から Gist を取得できませんでした。ID が間違っているか、Gist が Secret・削除済みになっている可能性があります。',
  'sketchError.notFound.tryOnOp': 'OpenProcessing で開いてみる',
  'sketchError.openGist': 'GitHub で Gist を開く',
  'sketchError.home': 'ホームに戻る',

  'slideshow.unit.sec': '秒',
  'slideshow.prev': '前へ',
  'slideshow.next': '次へ',
  'slideshow.pause': '一時停止',
  'slideshow.play': '再生',
  'slideshow.fullscreen': 'フルスクリーン',
  'slideshow.mapping': 'プロジェクションマッピング',
  'slideshow.empty.title': 'スケッチがありません',
  'slideshow.empty.message': '表示できるスケッチが見つかりませんでした',
  'slideshow.empty.back': 'ギャラリーに戻る',
  'slideshow.author.by': 'by',
  'slideshow.author.anonymous': 'Anonymous',

  'sketchPage.fullscreen': 'フルスクリーン',
  'sketchPage.openWindows': 'マッピング',
  'sketchPage.fullscreenFailed': 'フルスクリーン化に失敗しました',

  'window.createFailed': 'WindowManager: "{title}" の作成に失敗（ポップアップがブロックされた可能性があります）',
  'window.projectionOutput': 'プロジェクション出力',
  'window.controlPanel': '統合操作ウィンドウ',

  'output.fullscreen': '全画面 (F / F11 でも可)',
  'output.hint': 'ダブルクリックまたは F で全画面 / Esc で解除',
  'output.fullscreenSketchKeys': '全画面 (F11 でも可)',
  'output.hintSketchKeys': 'ダブルクリックで全画面 / Esc で解除 / キー入力は作品へ届きます',
  'output.mainHidden': 'メイン画面が隠れているため映像が止まっています。出力のタブをウィンドウとして切り離すか、メイン画面を前に出してください。',

  'control.banner.webglLost':
    'WebGL コンテキストが失われました（GPU プロセスのクラッシュ等）。<br>2 秒以内に復帰しなければソースを自動リロードします。',

  'control.activity.label': 'ツールパネル',
  'control.panel.mappings': 'マッピング',
  'control.panel.outputs': '出力',
  'control.panel.check': '確認',
  'control.panel.preview3d': '3D',
  'control.panel.project': 'プロジェクト',
  'control.column.source': 'ソース選択',
  'control.tab.mapping': 'マッピング',
  'control.tab.layout': '出力レイアウト',
  'control.tab.preview': '3Dプレビュー',
  'control.tabstrip.label': 'マッピングカラムのビュー切替',

  'control.outputs.title': '出力ウィンドウ',
  'control.outputs.add': '＋ 出力を追加',

  'control.mappings.title': 'マッピング',
  'control.mappings.add': '＋ マッピングを追加',
  'control.mappings.addMask': '＋ マスクを追加',
  'control.mappings.duplicate': '選択中を複製',
  'control.mappings.duplicate.title': '選択中の面・マスクを、少しずらして元のすぐ前面に複製',
  'control.mappings.duplicate.name': '{name} のコピー',
  'control.mappings.reorderHint': '行をドラッグで並び順を変更（一番上 = 最前面）',

  'control.outputSettings.title': '出力設定',
  'control.outputSettings.hint': 'アクティブな出力の位置とサイズを数値で編集（仮想キャンバス px）',
  'control.outputSettings.target': '対象:',
  'control.outputCorrection.title': '明るさ・色',
  'control.outputCorrection.hint': 'この出力だけに掛け算で掛け、プロジェクタの差を揃える。黒は黒のまま。1 より上げると白飛びしうる',
  'control.outputCorrection.brightness': '明るさ',
  'control.outputCorrection.r': 'R',
  'control.outputCorrection.g': 'G',
  'control.outputCorrection.b': 'B',
  'control.outputCorrection.reset': '明るさ・色をリセット',
  'control.label.x': 'X:',
  'control.label.y': 'Y:',
  'control.label.w': '幅:',
  'control.label.h': '高さ:',

  'control.sourceSettings.title': 'ソース設定',
  'control.sourceSettings.hint': '枠をクリックで選択 → 矢印キーで微調整（Shift+矢印で10px）',
  'control.sourceSettings.selection': '選択領域',
  'control.reset': 'リセット',
  'control.history.label': '編集履歴',
  'control.history.undo': '元に戻す',
  'control.history.redo': 'やり直す',
  'control.zoom.label': '拡大・縮小',
  'control.zoom.in': '拡大（ホイールを上へ）',
  'control.zoom.out': '縮小（ホイールを下へ）',
  'control.zoom.fit': '全体に合わせる',

  'control.testPattern.title': 'テストパターン',
  'control.testPattern.hint': 'プロジェクションの校正用にソース映像を一時的に差し替えます',
  'control.testPattern.off': '通常',
  'control.testPattern.white': '白',
  'control.testPattern.grid': 'グリッド',
  'control.testPattern.smpte': 'カラーバー',
  'control.testPattern.motion': '動き',
  'control.testPattern.scroll': 'スクロール',

  'control.blackout.title': 'ブラックアウト',
  'control.blackout.hint': '全出力を一度に黒にします（B キー）。面の表示・テストパターンは変わりません',
  'control.blackout.off': '全出力を黒にする',
  'control.blackout.on': '黒の最中 — 解除する',
  'control.blackout.banner': 'ブラックアウト中: 全出力を黒にしています。',
  'control.blackout.release': '解除 (B)',
  'blackout.enter': 'ブラックアウト: 全出力を黒にする (B)',
  'blackout.leave': 'ブラックアウト中 — 押すと解除 (B)',

  'control.devMode.title': '開発モード',
  'control.devMode.hint':
    '出力ウィンドウに各 mapping の枠線とマウス追従クロスヘア（レーザー墨出し器風）を重ねます',
  'control.devMode.on': 'ON',
  'control.devMode.off': 'OFF',

  'control.mappingSettings.title': 'マッピング設定',
  'control.mappingSettings.hint': '隅のハンドルをクリックで選択 → 矢印キーで微調整（Shift+矢印で10px）',
  'control.mappingSettings.corners': '4隅（仮想キャンバス px・Enter で確定、Esc で取消）',
  'control.mappingSettings.corner.topLeft': '左上',
  'control.mappingSettings.corner.topRight': '右上',
  'control.mappingSettings.corner.bottomRight': '右下',
  'control.mappingSettings.corner.bottomLeft': '左下',
  'control.reject.outOfRange': '変更していません。位置と大きさは1,000,000 pxまでです。',
  'control.mappingSettings.reject.notNumber': '{corner}の {axis} に数値を入力してください。隅は動かしていません。',
  'control.mappingSettings.reject.notConvex':
    '{corner}を ({x}, {y}) へは動かしません: 面が凸でなくなります（凹む・ねじれる・潰れる）。ドラッグで寄せられるいちばん近い位置は ({nx}, {ny}) です。',
  'control.mappingSettings.reject.tooSteep':
    '{corner}を ({x}, {y}) へは動かしません: 遠近の強さが 20 倍を超えます。ドラッグで寄せられるいちばん近い位置は ({nx}, {ny}) です。',

  'control.io.title': '設定の保存と読み込み',
  'control.io.hint':
    '出力レイアウト・マッピング・ソース選択を含む全設定を JSON ファイルで書き出し／読み込みできます。読み込むと現在の設定は上書きされます。',
  'control.io.export': '保存',
  'control.io.import': '読み込み',

  'control.resizer.tool': 'ドラッグでツールカラムの幅を変更',
  'control.resizer.source': 'ドラッグでソース／マッピング欄の比率を変更',

  'control.source.loading': 'MediaStreamの読み込み中...',

  'diagnosis.source.waiting': '作品が canvas を作るのを待っています…',
  'diagnosis.source.noCanvas': '作品に canvas が見つかりません。',
  'diagnosis.source.noCanvasHint': '作品が canvas を作っていない可能性があります (HTML の要素だけで描いているなど)。作品を確認してください。canvas が現れればすぐに映ります。',
  'diagnosis.source.captureFailed': '作品の canvas から映像を取り出せませんでした ({error})。',
  'diagnosis.source.captureFailedHint': 'ページを再読み込みしてください。続く場合は、ブラウザのコンソールで詳細を確認してください。',
  'diagnosis.source.securityHint': '別のサイトの画像・動画を CORS の許可なしに canvas へ描いているため、ブラウザが映像の取り出しを禁じています。素材を作品と同じ場所に置くか、CORS を許可するサーバーから読み込んでください。',
  'diagnosis.source.recapturing': 'canvas からの映像が途切れたため、取り直しています…',
  'diagnosis.source.multipleCanvases': '作品に canvas が {count} 枚あり、最初の 1 枚 ({width}×{height}) を映しています。',
  'diagnosis.output.notOpen': '未起動: 「開く」で出力ウィンドウを開くと、この出力に映ります。',
  'diagnosis.output.blocked': '出力ウィンドウを開けませんでした。',
  'diagnosis.output.blockedHint': 'ブラウザでこのサイトのポップアップを許可してから、もう一度「開く」を押してください。',
  'diagnosis.output.playError': '出力ウィンドウで映像を再生できませんでした ({error})。',
  'diagnosis.output.playErrorHint': 'この出力を閉じて、開き直してください。',
  'diagnosis.output.notAllowedHint': 'ブラウザがこのサイトの自動再生を止めています。サイトの設定で自動再生を許可してから、この出力を閉じて開き直してください。',

  'mappingsList.name.title': '出力名（クリックで選択 / ダブルクリックで編集）',
  'mappingsList.open': '開く',
  'mappingsList.close': '閉じる',
  'mappingsList.open.title': 'この出力をポップアウトで開く',
  'mappingsList.close.title': 'この出力ウィンドウを閉じる',
  'mappingsList.remove': '削除',
  'mappingsList.remove.output.title': 'この出力を削除',
  'mappingsList.remove.output.disabled': '最後の出力は削除できません',
  'mappingsList.enabled.title': '出力中（クリックで停止）',
  'mappingsList.disabled.title': '停止中（クリックで出力）',
  'mappingsList.import.invalid': '読み込みに失敗しました（フォーマット不正）',
  'mappingsList.import.limit': '読み込みに失敗しました。{reason}',
  'mappingsList.import.parseError': '読み込みに失敗しました（JSON 解析失敗）',
  'mappingsList.maskKind': 'マスク',
  'mappingsList.drag.title': 'ドラッグで並び替え（一番上 = 最前面）',
  'mappingsList.locked.title': 'マスク描画中はロック中（Enter で確定 / Esc で取消）',
  'mappingsList.lock.item': 'ロック: 四隅・crop・頂点を編集・リセット・削除から守る',
  'mappingsList.lock.output': 'ロック: 位置とサイズを編集・削除から守る',
  'mappingsList.unlock': 'ロック中（クリックで解除）',
  'mappingsList.lock.drafting': 'マスクを描き終えてからロックしてください',
  'mappingsList.remove.locked': 'ロック中は削除できません（解除すると削除できます）',
  'mappingsList.remove.output.locked': '{output} はロック中のため削除できません。ロックを解除すると削除できます。',
  'mappingsList.remove.output.carriesLocked':
    '{output} にはロック中の項目（{names}）が乗っているため削除できません。削除するとそれらが別の出力へ移るためです。ロックを解除すると削除できます。',

  'outputViz.size.unstartedTitle': '想定解像度（出力ウィンドウ未起動）',
  'outputViz.mode.unstarted': '未起動',
  'outputViz.mode.fullscreen': 'フルスクリーン',
  'outputViz.mode.windowed': 'ウィンドウ',
  'outputViz.display.internalSuffix': '（内蔵）',
  'outputViz.display.internalLabel': '（内蔵ディスプレイ）',
  'outputViz.display.externalLabel': '（外部ディスプレイ）',
  'outputViz.display.sizeOnly': 'ディスプレイサイズ {size}',

  'layout.hint':
    '出力ウィンドウをドラッグで配置／右下角でリサイズ。仮想キャンバスのサイズは全出力を包含する最小矩形に自動拡張されます。',

  'mappingArea.scale.title': '全体を拡大縮小（形は維持）',
  'mappingArea.rotate.title': '全体を回転（形は維持）',
  'mappingArea.locked': 'ロック中: 四隅・crop・頂点は編集できません。一覧の鍵で解除すると編集できます。',
  'control.locked.reset': 'ロック中はリセットできません（解除するとリセットできます）',
  'control.locked.input': 'ロック中は編集できません（解除すると編集できます）',
  'layout.locked': 'ロック中',

  'maskEdit.vertex.title': '頂点をドラッグで移動 / Alt+クリック or 右クリックで削除',
  'maskEdit.edge.title': 'クリックでこの辺に頂点を追加',
  'maskEdit.translate.title': 'ドラッグでマスク全体を移動',
  'maskEdit.pen.hint': 'クリックで頂点を追加 ・ 最初の頂点をクリック or Enter で閉じる ・ Backspace で 1 つ戻る ・ Esc でキャンセル',

  'footer.copyright': '© {year} Shinya Oguri',
  'footer.license': 'MIT License',
  'footer.github': 'GitHub',

  'wakeLock.notSupported': 'Screen Wake Lock がサポートされていません',
  'wakeLock.acquireFailed': 'Wake Lock の取得に失敗しました',
};

export type MessageKey = keyof typeof en;
export const messages = { en, ja } as const;
