# dropcaster

> ⚠️ **Alpha Version**: This project is under active development. APIs may change.

OpenProcessing の作品や公開 Gist のスケッチを、ブラウザベースの投影マッピング用ビューアとして使うためのツール。**ホスト版 ([dropcaster.soui.dev](https://dropcaster.soui.dev)) で作品 ID や Gist の URL を入れればすぐ動かせる**ほか、**ローカル CLI で自分専用のキュレーションギャラリーを作って公開する**こともできる。

映像の中身（素材の読み込み・重ね合わせ・エフェクト）はすべて p5.js の作品側で作り、dropcaster はその出力を面や立体へ写すマッピングだけを担う（[ADR 0024](docs/decisions/0024-content-is-made-in-p5js.md)）。動画素材を混ぜたりエフェクトを重ねたりしたいときは、作品のコードの中で書く。

> 🔒 **信頼モデル（重要）**
>
> dropcaster は **自分で内容を確認したスケッチを置いて使うツール** です。スケッチは `<iframe>` で読み込まれますが、`sandbox` 属性を付けず親と同じオリジンから配信されるため、スケッチの JS は親ページ（ギャラリー本体）の DOM・`localStorage`・`window.opener`／出力ウィンドウ・他スケッチのキャプチャストリームに**自由にアクセスできます**。
>
> したがって、第三者の OpenProcessing 作品や Gist などを**無検証のまま大量に投入する用途は想定していません**。任意のスケッチを安全に展示したい場合は、別オリジン配信＋`sandbox` 属性＋協調的な `postMessage` / `captureStream` 受け渡し、といった構成が必要になります（dropcaster 本体には現状その機能はありません）。展示で使うときは取り込んだ `mySketch.js` / `index.html` に目を通すか、信頼できる作者の作品に限定してください。

## 特徴

- 🌐 ホスト版 ([dropcaster.soui.dev](https://dropcaster.soui.dev)) で OpenProcessing 作品 ID / 公開 Gist の URL を入れて即起動
- 🎭 ブラウザベースのプロジェクションマッピング（出力ウィンドウ + `matrix3d` ワープ）
- 📥 `dropcaster fetch <id>` で OP 作品をローカルに取り込み（アセット同梱）
- 🎨 ローカル CLI でキュレーションギャラリーを生成
- 🖼️ アニメーションプレビュー GIF の自動生成
- 📱 Progressive Web App (PWA) サポート（Service Worker による多バケットキャッシュ）
- 🚀 静的サイト生成、複数ホスティング対応

## 2 つの使い方

### A. ホスト版を使う（インストール不要）

[**https://dropcaster.soui.dev**](https://dropcaster.soui.dev) を開いて、OpenProcessing の作品 ID（または URL）か、公開 Gist の URL を入れるだけ。投影マッピング機能まで全部使える。入力欄はどちらの形式も受け付ける（ID 空間が重ならないので自動で判別する）。

```
https://dropcaster.soui.dev/                   ← 入力 UI
https://dropcaster.soui.dev/?op=2257553        ← クエリで直接指定（ブックマーク用）
https://dropcaster.soui.dev/op/2257553         ← パスでも可
https://dropcaster.soui.dev/gist/<gist id>     ← 公開 Gist（?gist=<gist id> でも可）
```

**OpenProcessing の作品**

- 対応エンジン: **p5js / html mode**（pjs / applet — 古い Processing (Java) スケッチ — は非対応）
- 外部アセット付き作品（`loadImage` 等）は同レポジトリの Cloudflare Worker が `/op-cdn/*` で CORS proxy するので、tainted せず `captureStream` でき投影マッピングが成立
- 公開作品のみ（OP の `isPrivate: 0`）
- html mode の作品は、index.html から相対参照されたタブを Gist と同じ規則で組み立てる（下記）

**公開 Gist のスケッチ**

- [canvastage](https://github.com/shinyaoguri/canvastage) の「Share to GitHub Gist」で書き出した Gist をそのまま読み込める
- canvastage 専用ではなく、**`index.html` を含む公開 Gist**なら読み込む。`index.html` から相対参照された Gist 内のファイル（`style.css` / `sketch.js` など）は組み立て時に埋め込まれ、CDN の `<script src>` はそのまま残る
  - `<script src="sketch.js">` は `type="module"`・`defer`・`async`・`nomodule` などの属性を残したまま、src だけをファイル内容の `data:` URL に差し替えるので、実行の順序と意味は元のファイル構成と同じになる
  - 参照は URL として読む。`sketch.js?v=2` や `style.css#top` はクエリ・フラグメントを除いた `sketch.js`・`style.css` を、`my%20lib.js` は `my lib.js` を指す。参照と同じ名前のファイル（`my%20lib.js` という名前のファイルなど）があれば、そちらを先に選ぶ
  - **埋め込んだ script の中の相対パスの import は解決できない**。module の static import（`import './util.js'`）も、classic / module どちらの script の `import('./lib.js')` も、基準が `data:` URL になるため失敗する（`<base href>` も効かない）。module は 1 ファイルで完結させるか、絶対 URL（CDN）で import する
- ライブラリやアセットは作者が書いた絶対 URL（CDN）で読まれる。OP のような proxy は経由しない
- Secret Gist / 削除済み Gist、`index.html` を含まない Gist は読み込めない
- 未認証の GitHub API を使うため 60 リクエスト/時（IP 単位）の上限がある。当たった場合は待ち時間つきのエラー画面が出る

### B. ローカル CLI で自分のギャラリーを作る

複数の作品をキュレーションして自分用ギャラリーサイトに公開する用途。プレビュー GIF とスライドショー、`dropcaster.config.js` でのカスタマイズが使える。下記「インストール」以降が CLI 経路の説明。

## マッピングを編集し、3Dで確認する

[内蔵サンプルですぐ試す](https://dropcaster.soui.dev/mapping)。自分の作品では個別作品画面の右上の四隅・グリッドのアイコン、
またはスライドショー上部の **「マッピング」** を押す。編集・練習・本番は同じ入口を使う。
この時点では別窓は開かない。実機に投影するときだけ、左の出力一覧で **「開く」** を押す。
出力を追加しただけでも別窓は開かない。従来の `/practice` URL も利用できる。
個別作品画面の全画面（右上の全画面ボタン）は、マッピングをせずに作品をそのまま映すための表示で、マッピングとは併用しない。
全画面の間はマッピングのボタンを出さず、マッピングの編集中は全画面のボタンを出さない。マッピングするときは、
全画面を `Esc` か全画面ボタンで抜けてから押す。

会場の作成・現場での位置合わせは、独立した **[「会場の作成・調整」](https://dropcaster.soui.dev/venue)** を使う。
ホーム、またはマッピング画面の左端のバーの「プロジェクト」パネルの一番下から開ける。作品の読み込みは不要で、p5.jsの映像も表示しない。
画面はマッピングと同じく左端のアイコン（立体・プロジェクタ・出力・ファイル・設定）でツール列を切り替え、選択中のアイコンをもう一度押すと畳む。
壁・床・箱・四面体・三角柱をGUIで組み立て、実寸を入力する。**「プロジェクタ出力を開く」** で別窓を実機側に移し、
モデルの輪郭・グリッド・白・黒を投影して、現場の形と位置を合わせる。出力の開始は常に明示操作。
会場用の下書きはマッピングと別に自動保存する。**「会場だけを書き出す」** で完成した会場・投影条件・マッピングを配布できる。
自分や受取側の作品で「3Dプレビュー」→「プレビュー設定」から会場ファイルを読み込む。
[実寸の会場作成・配布手順](docs/venue-authoring.md)と[8m×6mのサンプル](docs/samples/room-8x6.venue.json)を参照。

1. 従来の **ソース／マッピング** で crop・四隅・mask を編集する。右側には
   **「マッピング」「出力レイアウト」「3Dプレビュー」** のタブが並ぶ。
   画面の左端のバーで、左のツール列の中身を **「マッピング」（一覧・ソース範囲・四隅）「出力」（出力ウィンドウ・位置とサイズ）「確認」（テストパターン・開発モード）「3D」「プロジェクト」** から選ぶ。
   選んでいるアイコンをもう一度押すとツール列を畳み、ソースとマッピングを広く使える。
   「マッピング」の一覧の下の **「選択中を複製」** で、選択中の面・マスクを複製する。複製は元のすぐ前面（一覧では元のすぐ上）に、
   右下へ 20px ずれて入り、複製した側が選択される。crop と表示の ON/OFF は元と同じで、名前は「<元の名前> のコピー」になる。
   複製した側の四隅・crop・頂点を動かしても元は変わらない。マスクの描画中は複製できない。出力ウィンドウは複製の対象外。
   位置合わせを終えた面・マスク・出力は、一覧の行の **鍵のボタン** でロックできる（もう一度押すと解除）。
   ロック中は四隅・本体・拡大縮小・回転のドラッグ、crop 枠、マスク頂点の移動・追加・削除、矢印キーの微調整、数値入力、
   出力レイアウトでの移動・リサイズ、リセット、削除を受け付けない。マッピング列に「ロック中」と出て、ハンドルは淡くなり、
   リセット・削除のボタンと数値の入力欄は押せなくなる。選択・名前変更・表示の ON/OFF・解除はロック中もできる。
   ロック中の面・マスクが乗っている出力は削除できず、× を押すと理由が出る（削除するとそれらが別の出力へ移って投影先が変わるため）。
   ほかの出力を削除して仮想キャンバスが詰まるときは、ロック中の項目も一緒に平行移動するが、各出力での映り方は変わらない。
   ロックは設定 JSON・プロジェクト・自動保存に入り、`locked` の無い以前のファイルは未ロックとして読む。
   以前の版の dropcaster で開いて保存し直すとロックは消える。ロックした項目を複製すると、複製はロックされない。
   ツール列の見出しの **↶ / ↷** (または `Cmd/Ctrl+Z` / `Shift+Cmd/Ctrl+Z`・`Ctrl+Y`) で、編集を 1 操作ずつ
   元に戻す／やり直す。ドラッグは 1 回、矢印キーの微調整は手を止めるまでを 1 操作として数える。
   対象は面・マスク・出力の追加・削除・並べ替え・表示切替・名前変更・ロックと解除、面・マスクの複製、四隅・crop・マスク頂点・出力レイアウトの変更、
   数値入力、リセット、設定の読込。選択の切替・タブ・テストパターン・出力窓の開閉は対象外で、
   出力を削除して戻しても閉じた出力窓は開き直さない。戻した出力の 3D のプロジェクタ（位置・向き・画角・レンズシフトなど）は削除前の値に戻る（削除した出力を、以前書き出した設定の読込で同じ出力として戻したときも同じ）。
   履歴は最大 100 件で、再読み込みやプロジェクトの読込で消える。
   名前などの入力欄の中では、`Cmd/Ctrl+Z` は文字入力の取り消しになる。
   ソース列とマッピング列の表示は、細かい調整のために拡大・移動できる。表示だけの変更で、投影・保存・編集履歴には入らない。

   | 操作 | 動作 |
   | --- | --- |
   | ホイール / トラックパッドのピンチ | カーソル位置を中心に拡大・縮小 (トラックパッドの 2 本指スクロールも拡大・縮小になる) |
   | `Space` を押しながらドラッグ / 中ボタンのドラッグ | 表示を移動 (四隅・crop 枠の上から始めても移動になる) |
   | 右下のボタン | 縮小・倍率・拡大・**全体に合わせる** (元の表示に戻す) |

   拡大中も四隅・crop 枠・マスク頂点のドラッグと矢印キーの微調整はそのまま使え、ハンドルは画面上で同じ大きさに保たれる。
   選んだ面の四隅は、ツール列の **「マッピング設定」** で x / y を数値（仮想キャンバス px）でも入力できる。`Enter` かフォーカス移動で確定し 1 操作として元に戻せ、`Esc` で入力前に戻す。
   ドラッグと同じく、面が凸でなくなる値（凹む・ねじれる・潰れる）・遠近の強さが 20 倍を超える値・数値でない値は採用せず、理由とドラッグで寄せられるいちばん近い位置を示す。
2. **「3Dプレビュー」** を選ぶと会場を表示する。ドラッグで回転、右ドラッグで移動、ホイールでズームする。
   全体・客席・投影視点・リセットも使える。観察だけでは投影位置は変わらない。
   プロジェクタ本体と投影範囲のガイドで位置・方向を確認できる。ガイドは全出力の台を同時に出し、選んだ出力は水色、
   他の出力は橙で淡く描く。会場の作成・調整の画面でも同じ。ガイドはチェックでまとめて隠せる。
   画角・レンズシフトにも追従する範囲の目安で、固定背景・実出力には表示されない。
   3Dを準備するとマッピングにも仮想プロジェクタ視点の固定背景が付き、その輪郭に合わせて編集できる。
   他のタブへ移ると3D描画は休止し、戻すと視点を保って再開する。ソース映像・実出力は継続する。
3. 左端のバーの **「3D」** で対象出力・プレビュー解像度・固定背景の表示を選ぶ。
   「会場ファイルを読み込む」で作品を保ったまま会場を入れ替えられる。3Dプレビューは投影の確認に特化し、
   立体編集・寸法調整・GLB読込・投影位置やレンズ条件の変更は別画面の「会場の作成・調整」で行う。
4. 左端のバーの **「プロジェクト」** で名前付き保存・複製・再読込、パッケージの書出／読込ができる。
   パッケージは GLB・画像・投影条件・マッピング・作品参照を1つの JSON に含める。
   スライドショーから始めたプロジェクトはその全作品を参照する。1つのプロジェクトに入る作品参照は10,000件まで。
   ローカル作品はディレクトリ名 (`op-` で始まる名前・`..` を含む名前も) のまま参照し、空白だけの作品名はディレクトリ名で表す。
   読み込み直せない作品 (10,000 件を超える・10,000 文字を超える作品名など) があればマッピングを開いた時点で理由を表示し、
   このブラウザにも保存せず (前に保存した内容を残す)、
   書き出す前にも読み込み直せること (パッケージの 30 MB も含む) を確かめ、通らなければ書き出さずに理由を表示する。
   [会場サンプルと手順](docs/samples/README.md)も参照。
5. 左端のバーの下端の **「×」（編集を閉じる）** で編集画面を閉じる。併用している実出力は継続し、最後の実出力窓を閉じても編集は続く。
   マッピングボタンで再び開ける。投影を終えるには出力一覧の「閉じる」、または出力窓自体を閉じる。

左端のバーの **「確認」** の **テストパターン** は、マッピングはそのままでソース映像だけを一時的に差し替える。
静止した **白・グリッド・カラーバー** に加えて、動きのある 2 種を選べる。**「動き」** は往復する縦横のバー、1 秒で 1 周する針、
フレーム番号と経過時間、60 マスのコマ帯 (1/60 秒ごとに 1 マス進む) を映し、カクつき・コマ落ち (コマ帯の飛び) を見る。
全出力は同じ映像を映すので、複数のプロジェクタの映りを 1 枚の写真に収めると、番号と時間の差が出力間の遅延の差になる。
**「スクロール」** はグリッドと同じ 80px のチェッカーを斜めに一定速度で流し、隣り合う面の境目で模様が途切れずに流れるかを見る。
動くパターンは作品を開いているメインの窓で描くので、その窓が背面のタブに回ると止まる (作品と同じ)。

作品を開いたのに映らないときは、編集画面に原因と対処が出る。ソース列の見出しの下には作品側の状態として、作品が canvas を作るのを待っている間、
5 秒待っても canvas が見つからないとき、canvas から映像を取り出せなかったとき (別のサイトの画像を CORS の許可なしに描いた canvas など。例外名を添える)、
映像が途切れて取り直している間を出す。canvas が複数ある作品では、最初の 1 枚を映していることとその大きさを知らせる。
出力一覧の各行には、出力窓を開いていない (未起動) こと、「開く」を押してもブラウザに止められて開けなかったこと、出力窓で映像を再生できなかったこと (例外名を添える) を出す。
どれも観測できた事実だけで決め、正常に戻ると消える。静止した作品やテストパターンを映している間は失敗として出さない。
WebGL のコンテキストが失われたときは上端の帯が案内するので、ソース列には重ねて出さない。

投影中に作品をキーで操作するときは、出力窓をクリックしてからキーを押す。出力窓で押したキーは
`keyPressed()` / `keyReleased()` / `keyIsDown()` などでそのまま作品に届く。`F` も作品へ渡すので、
出力窓の全画面にはダブルクリックか全画面ボタンで入り、`Esc` か全画面ボタンで抜ける。編集画面やメインの窓で押したキーは
作品へ届かず、出力窓から別の窓へ移ると押していたキーは離したことになる。マウス操作は作品へ届かない。

上演中のトラブルなどで全出力をすぐ黒にするときは **ブラックアウト** を使う。メイン画面で `B` を押すか、
編集中は左端のバーの「確認」パネルの **「全出力を黒にする」**、編集を閉じているときはスライドショー上部の
ブラックアウトのボタン・個別作品画面の右上のボタンを押す。もう一度押すと解除する。どこから操作しても同じ 1 つの状態で、
黒の最中は編集画面の上端に赤い帯が出て (どのパネルを開いていても、ツール列を畳んでいても見える)、帯の **「解除 (B)」** でも戻せる。
`B` は編集中も効くが、入力欄の中と出力窓で押したときは効かない (出力窓のキーは従来どおり作品へ渡る)。
黒の最中に開いた出力窓は最初から黒で、解除すると下にあった表示 (テストパターンか通常映像) に戻る。
面ごとの表示・テストパターンの選択・保存内容は変えず、ブラックアウトの状態自体も保存しないので、再読み込みすると解除された状態から始まる。
黒は映像信号の黒で、プロジェクタの光漏れまでは消せない。

2 台以上のプロジェクタで明るさや色味が揃わないときは、左端のバーの **「出力」** で出力を選び、「出力設定」の
**「明るさ・色」** で明るさと R / G / B のゲイン (0〜2、既定 1) をスライダーか数値で変える。値はその出力の出力窓の映像
(テストパターンを含む) にだけ掛かり、編集画面のプレビューには掛からない。白のテストパターンを出して左右の出力を見比べ、
明るいほう・色が寄っているほうの値を下げて合わせる。**「明るさ・色をリセット」** で既定に戻る。
スライダーのドラッグ 1 回・数値入力・リセットはそれぞれ元に戻す / やり直すの 1 操作で、値は自動保存・設定 JSON・プロジェクトに残る
(以前の設定・プロジェクトは補正なしとして読める)。

- 各画素の値 (sRGB) に「明るさ × 各色」を掛けるだけなので、マスク・黒背景の黒は黒のまま。1 より上げると明るい部分が白飛びする。
- オフセット (黒浮きの補正)・ガンマ・色域は扱わない。ブラウザや OS の色管理、プロジェクタ本体の設定、壁の色・反射までは
  補正できないので、大きな差はまずプロジェクタ本体の設定で合わせ、残った差をここで詰める。
- 機器の差を揃えるための補正で、作品の演出には使わない。演出としての色や明るさの変化は作品の中で書く
  ([ADR 0024](docs/decisions/0024-content-is-made-in-p5js.md))。
- 全ゲインが 1 の出力には何も足さない。補正を掛けた出力は 1 枚ぶん合成の処理が増えるので、4K などでは GPU の負荷を確かめる。

左のツール列の一番下に、動いている dropcaster の版（`dropcaster v0.2.0 · 7a0cd27` の形）を表示する。
不具合報告ではこの版を添える。コミットの部分は GitHub の該当コミットへのリンク。
版は週 1 回のリリースで打つ git のタグから求め、タグより先のコミットでは `v0.2.0+3` のように何コミット先かを添える。
GitHub から `npm install` したギャラリーなどタグが分からない入れ方では、版番号の代わりにコミットだけを出す。
各版の変更点は [GitHub Releases](https://github.com/shinyaoguri/dropcaster/releases) にまとまっている。

作業中の変更はこのブラウザに自動保存する。名前などを確定するとすぐ保存を始め、保存が済む前に
再読み込みやタブを閉じようとするとブラウザの離脱確認が出る（キャンセルすれば保存が続く）。保存表示を確認し、共有やバックアップには
パッケージを書き出す。保存容量が足りない場合も編集と書出は可能。旧 v2 の2D設定 JSON も
読み込める。不正なパッケージは現在の作業を置き換えない。読込前に戻す操作は同じ編集セッション中に使える。
会場（GLB・部材）を含むパッケージ・会場ファイルを読み込むか、保存済みのプロジェクトを開くか、読込前に戻して会場が入ると、
確定の後に3Dを読み込み、会場を2D編集の背景に出す。形式の検査を通った会場を3Dで表示できないとき（三角形が無い・30万を超えるなど）は、
読込は取り消さず、読み込んだことと表示できない理由を合わせてその場で知らせる（形式の検査で読込を拒否したときとは別の文言）。2D編集とプロジェクトの操作は続けられ、読込前に戻せる。
編集を開き直したときや再読み込みで下書きが戻ったときは3Dを読み込まないので、会場の背景は3Dのタブか3Dのパネルを開くと出る。
保存形式はProject v3 / Venue v2。以前のProject v1/v2・Venue v1も読み込める。新しく作った会場の配布先には最新版を使用する。

作品は **参照と取得時の版情報** を保存する。「保存した作品を開く」で
参照を解決して再開する。ローカル作品は同じ catalog のあるギャラリーで使う。
OP/Gist は取得時の公開状態や接続状況に依存する。開き直すだけで実出力窓は開かない。

OP/Gist の作品は「プロジェクト」の作品一覧の **「コードを固定」** で、いま表示している版のコードを固定できる
（OP はスケッチのメタデータとコード、Gist はファイル一式。作者・作品 URL・ライセンス・取得日時も一緒に残す）。
固定した作品は、作者が取得元を更新しても「保存した作品を開く」で固定時のコードを開き、取得元へ問い合わせない。
一覧には「固定: <日時> に取得したコード」が出る。**「最新版を取得」** を押したときだけ取得元の今のコードで固定し直し、
取得に失敗したら直前の固定を保つ。「固定を解除」で、開くたびに取得する元の動きに戻る（OP は 24 時間以内に開いた内容をキャッシュから使う）。

- 固定するのは **作品のコードだけ**。画像・音・外部ライブラリなどの素材は取得元から読み込む（一覧に「素材は未固定」と出る）。
  乱数・現在時刻・入力・通信の結果で変わる絵も同じにはならない。固定はコードの版の固定で、画の完全な再現ではない。
- 固定したコードは **このブラウザにだけ** 保存する。パッケージの書き出しには作品の参照とコードの hash だけが入り、
  第三者のコードは含めない。受け取った側は今の内容を取得して hash を照合し、同じならそれを固定時のコードとして残す。
  違えば「固定時と内容が変わっています」と出し、「今の内容で固定し直す」か「固定を解除」かを選べる。
- 固定と照合は LAN の http 配信（`dropcaster dev --host` など、secure context でない環境）でも動く。
- 固定を含むプロジェクトを、固定に対応する前の版の dropcaster で開くと「このプロジェクトのバージョンには対応していません」になる。
  固定を含まないプロジェクトは以前の版でも読める。
- 版を確実に固定して持ち運ぶなら、ギャラリーに `dropcaster fetch <id>` で作品と素材を取り込み、scan・build して配信する
  （作品も素材もギャラリーのファイルになるので、取得元の更新に影響されず、オフラインでも開ける）。

3Dプレビューに映す作品の映像は **選んだ出力1台分**。他の出力はプロジェクタのガイドだけを出し、映像は重ねない。
既存の最大4実出力はそのまま使用できる。
GLB は20 MiB・30万三角形、パッケージは30 MiBまで。圧縮形状・アニメーション・skin・外部画像は対象外。
形状、歪み、遮蔽の確認用で、明るさ・黒浮き・反射透過・レンズ歪みの実機再現は行わない。
重い場合はプレビュー解像度だけを下げられる。元映像と実出力の解像度は変わらない。
3D未対応・描画停止時は2Dを維持し、再試行できる。「プロジェクト」の保存・書出・読込は3D（WebGL）なしで使え、
会場とプロジェクタを含むパッケージもそのまま書き出せる（会場を含む読込では、3Dを表示できない旨を知らせたうえで読込を確定する）。デスクトップのWebGL対応ブラウザを推奨。

## インストール

### GitHubから直接インストール

```bash
# グローバルインストール
npm install -g github:shinyaoguri/dropcaster

# npxで直接実行
npx github:shinyaoguri/dropcaster init my-gallery
```

### ローカル開発用

```bash
# リポジトリをクローン
git clone https://github.com/shinyaoguri/dropcaster.git
cd dropcaster

# 依存関係をインストール
npm install

# ローカルでリンク
npm link
```

## クイックスタート

### 1. 新しいギャラリーを作成

```bash
# GitHubから直接実行
npx github:shinyaoguri/dropcaster init my-gallery
cd my-gallery

# ローカル開発中のリポジトリから実行
npx /path/to/dropcaster init my-gallery
cd my-gallery

# またはローカルインストール後
dropcaster init my-gallery
cd my-gallery
```

### 2. スケッチを追加

#### 方法 1: `dropcaster fetch` で OpenProcessing から自動取り込み（推奨）

```bash
dropcaster fetch 2257553
# → sketches/sketch2257553/ にコード + アセット + _op-meta.json を書き出す
# → loadImage('https://deckard...') は自動で 'assets/.../' に書き換わるので
#   オフラインでも動く完全自己完結な sketch ディレクトリになる

dropcaster fetch 2960706                 # html モードの作品もそのまま取り込める
dropcaster fetch 2862331 -v              # 詳細ログ
dropcaster fetch 2257553 --overwrite     # 既存ディレクトリを置き換え
dropcaster fetch 2257553 --no-assets     # アセット同梱をスキップ（OP CDN 依存のまま）
```

対応モードは **p5js / html**。html モードはタブ構成（index.html + JS / CSS / GLSL 等）を
そのままファイルとして書き出すので、`loadShader('vert.glsl')` のようなタブ参照は
ローカルファイルで解決されます（index タブは `index.html` として書き出し）。
アセットを同梱するとき、`assets` という名前のタブ（大文字小文字を問わない）は同梱先の `assets/` と
重なるので、`assets_2` のような別名で書き出します。`<script src="assets">` や `loadStrings('assets')` のように
URL を書く位置にある参照は新しい名前に揃えますが、変数に入れた名前などは書き換わりません。
名前に `#` や `%` を含むタブ（`a#b.js`・`my%20lib.js`）も、その文字を `_` に置き換えた名前（`a_b.js`・`my_20lib.js`）で
書き出します。`#` と `%` は URL で意味を持つので、名前に残すと `<script src="a#b.js">` が `a` を、
`<script src="my%20lib.js">` が `my lib.js` を探してしまうためです。コード中の元の名前（`a#b.js`）と、
それをパーセントエンコードした書き方（`a%23b.js`）は、新しい名前に揃えます。
fetch が付け替えを警告したら、そのタブを読み込めているか確かめてください。
既知の制限: 同梱されるのはコード中に **deckard の絶対 URL** で書かれたアセットのみです。
`loadImage('photo.jpg')` のような fileBase 相対参照のアセットは取得できません（p5js モードも同様）。
アセットはファイル名をデコードした名前（`a%20b.png` → `a b.png`、日本語名も同様）で保存されます。
デコードできない名前や、デコードすると `/` `\` `#` `?`・制御文字・先頭や末尾の空白を含む名前は、安全に
保存できないか配信サーバによって参照先が変わるため同梱せず、絶対 URL のまま残します。
以前の版で fetch した作品は、空白や日本語を含む名前のアセットが読めないことがあるので、
`dropcaster fetch <id> --overwrite` で取り直してください。`--overwrite` は外部アセットを 1 件でも取得できないと
置き換えずに終了するので（既存の作品は残る）、表示されたアセットの URL と原因を確かめてから再実行してください。

#### 方法 2: 手動で配置

OpenProcessing から書き出した HTML / JS を `sketches/` に手動配置:
```
sketches/
  sketch2257553/
    index.html
    mySketch.js
  sketch2326097/
    index.html
```

> **プロジェクションマッピングで使うスケッチの推奨設定**
>
> 投影出力の解像度は **canvas のバッキングストア解像度（`canvas.width × canvas.height`）** だけで決まります。`captureStream` がこの解像度のフレームを運び、それを各マッピングがワープしてプロジェクタへ出すため、表示ウィンドウや作業ディスプレイの解像度・ピクセル比には左右されません（2K のディスプレイで作業して 4K のコンテンツを 4K プロジェクタに出す、も問題なくできます）。なので **固定の高解像度で canvas を作る**のが要点です。p5.js なら:
>
> ```js
> function setup() {
>   createCanvas(3840, 2160);   // プロジェクタ以上の固定解像度。キーストン補正で四隅を
>                               // 伸ばす分の余裕を見て少し大きめにしてもよい
>   pixelDensity(1);            // Retina 環境で意図せず 2倍解像度になるのを防ぐ（createCanvas の後に呼ぶ）
>   // ※ windowWidth / windowHeight 任せにすると、出力解像度がメインウィンドウのサイズに
>   //   引っ張られてしまう（FHD のウィンドウ → 低解像度のまま 4K に拡大されてボケる）
> }
> ```
>
> `pixelDensity(1)` は **`createCanvas` の後**に呼んでください。p5.js 2.x（OpenProcessing の p5js モードが読み込む版）では `createCanvas` が密度を画面のピクセル比に合わせ直すため、前に呼ぶだけでは効かず、Retina 環境ではバッキングストアが縦横 2 倍（画素数 4 倍）になります。後に呼ぶ書き方なら 1.x / 2.x のどちらでも密度 1 になります。
>
> 解像度を上げるほど毎フレームの GPU 負荷（fill rate / VRAM）も増えるので、ライブなマッピングを複数重ねる場合は用途に合わせて解像度を決めてください。

### 3. スケッチをスキャンしてプレビュー生成

`dropcaster init` で作ったギャラリーでは、次のスクリプトが使えます。

```bash
# スケッチをスキャンして public/ にコピーし、プレビューを生成（OpenProcessing には問い合わせない）
npm run scan

# すべてのプレビューを作り直し、OpenProcessing からタイトル・作者などのメタデータも取得
npm run scan:full

# public/sketches と public/previews を消して作り直す（OpenProcessing には問い合わせない）
npm run scan:reset
```

`npm run scan:full` は OpenProcessing Public API (`/api/sketch/{id}`, `/api/user/{id}`) から、スケッチタイトル・ユーザー名・ユーザーURLなどを取得します。取得するのは `--fetch-userdata` を付けた scan だけで、`npm run scan` と `npm run scan:reset` には付いていません（付けるなら `npm run scan -- --fetch-userdata` / `npm run scan:reset -- --fetch-userdata`）。API token が必要な環境では、OpenProcessing のアカウント設定で token を作成してから `OPENPROCESSING_API_TOKEN` に設定してください。

```bash
OPENPROCESSING_API_TOKEN=your_token npm run scan:full
```

変更を監視する `scan:watch` は、このリポジトリを開発するときのスクリプトで、作ったギャラリーにはありません（[DEVELOPMENT.md](DEVELOPMENT.md)）。

#### タイトルと説明の決まり方

scan のたびに、`sketches.json` の `title` / `description` を次の順で決めます（上ほど優先、値の無い情報源は飛ばす）。

1. 手動メタデータ（作品ディレクトリの `dropcaster.meta.json`、下の例）
2. その scan の `--fetch-userdata` で OpenProcessing Public API から取った値（取得に失敗した作品は前回の `sketches.json` の値を保つ）
3. `_op-meta.json` の `title` / `description`（`dropcaster fetch` が取り込み時に API から保存したもの。空文字は値なし）
4. `index.html` の `<title>` / `<meta name="description">`
5. 前回の `sketches.json` の値（上のどれにも値が無いときだけ残す）
6. 既定値（ディレクトリ名 / `<ディレクトリ名> スケッチ`）

`index.html` を書き換えると次の scan で反映されます。`_op-meta.json` の無い OpenProcessing 作品
（手動で置いたもの）で `index.html` が `p5.js Sketch` のような汎用の `<title>` を持つと、
`--fetch-userdata` なしの scan ではその `<title>` になります。表示を固定したいときは
`dropcaster.meta.json` に書いてください。

```json
{
  "title": "Sketch title",
  "description": "Short description",
  "sketchUrl": "https://openprocessing.org/sketch/2326097",
  "tags": ["p5.js", "generative"],
  "interactiveElements": ["マウス"],
  "userData": {
    "userId": "12345",
    "userName": "Author name",
    "userUrl": "https://openprocessing.org/user/12345"
  }
}
```

### 4. 開発サーバー起動

```bash
npm run dev
```

### 5. プロダクションビルド

```bash
npm run build
```

ビルドされたファイルは `dist/` ディレクトリに出力されます。

## CLIコマンド

### `dropcaster init <project-name>`
新しいギャラリープロジェクトを作成。`.` を渡すとカレントディレクトリに作る。

生成するファイル（`public/icon.svg`・`dropcaster.config.js`・`package.json`・`.gitignore`・`README.md`・
`sketches/sample-sketch/index.html`・`sketches/sample-sketch/mySketch.js`）が 1 つでも既にあると、
それらを一覧して何も書かずに終了する（終了コード 1）。途中のディレクトリ（`public` など）が
通常ファイルになっている場合も、そのファイルを一覧に示して同じく終了する。`.git` など、これら以外のファイルしか無い
ディレクトリには作成できる。作り直すときは新しいディレクトリ名を渡すか、一覧のファイルを退避する。

### `dropcaster fetch <id> [options]`
OpenProcessing の作品 ID 1 個を `sketches/sketch<id>/` に取り込む（対応モード: p5js / html）。既存のローカル sketch と同じ形式（`index.html` + 各タブのファイル + `assets/`）で書き出すので、`npm run scan` がそのまま処理できる。

オプション:
- `--no-assets` - 外部アセットをダウンロードしない（OP CDN 直参照のまま、オフライン不可）
- `--overwrite` - 既存ディレクトリを置き換える。取得・検証・書き出しが最後まで成功し、外部アセットの取得にも 1 件も失敗しなかったときだけ差し替え（安全に保存できない名前のアセットは従来どおり絶対 URL のまま残し、失敗に数えない）、途中で失敗したら既存のディレクトリをそのまま残して終了コード 1 で終わる（作品ディレクトリに手で置いたファイルも含めて丸ごと置き換わる）。`--overwrite` なしの新規取り込みでは、取得できなかったアセットは警告して OP CDN の絶対 URL のまま残す
- `--output <dir>` - sketches ベースディレクトリ (デフォルト: "sketches")
- `-v, --verbose` - 個別ファイルの進捗を表示

### `dropcaster scan [options]`
スケッチをスキャンして `public/sketches/` にコピーし、`public/sketches.json` を生成（デフォルトでプレビュー GIF も生成）。
`index.html` を読めない・解析できないスケッチ（リンク先の無い symlink の `index.html` を含む）、
`dropcaster.meta.json` / `_op-meta.json` があるのに読めない・JSON として壊れているスケッチ、
スケッチの JS（ディレクトリ直下の `.js` と、`<script src>` が指すローカルのファイル）を読めないスケッチ
（`<script src>` の指す先が無いだけなら失敗にしない）、コピーできなかったスケッチがあると、スケッチ名と原因を表示して終了コード 1 で終わる
（`--sketch` で 1 件だけスキャンしたときも同じ）。成功したスケッチは
`sketches.json` に載り、失敗したスケッチは今回の内容では載らない（`index.html` のある前回のコピーが
`public/sketches/` に残っていれば、それと前回の項目をそのまま残す）。`index.html` の無いディレクトリは
スケッチとみなさず、警告して飛ばす（失敗には数えない。全件スキャンでは `public/sketches/` に残っている
前回のコピーも消す）。symlink のディレクトリはリンク先を読んでスケッチとして扱い、`public/sketches/` には
スケッチの中の symlink も含めて実体のファイルをコピーする（`sketches/` の外にあるファイルも公開される）。
リンク先の無いスケッチのディレクトリと、自分や自分の公開コピーに戻る symlink は失敗に数え、スケッチの中の
使われていないリンク切れは警告して飛ばす。既存の `public/sketches.json` が読めない・壊れているときは、何も変えずに理由を
表示して終了コード 1 で終わる（ファイルが無いときは新しく作る）。`public/sketches/` 側のコピーを
最新とみなして省くのは、それが `index.html` のあるディレクトリで、コピーするはずのファイルが過不足なく
揃い、元より新しいときだけ。

オプション:
- `--sketch <name>` - 特定のスケッチのみスキャン（`sketches.json` は既存にマージ）
- `--no-previews` - プレビュー GIF を生成しない（メタデータのみ、速い）
- `--force-preview` - プレビュー GIF を強制再生成
- `--reset` - `public/sketches` と `public/previews` を作り直して再生成
- `--fetch-userdata` - OpenProcessing Public API からタイトル・作者などのメタデータを取得
- `-v, --verbose` - 詳細出力を表示

### `dropcaster build [options]`
ギャラリーをプロダクション用にビルド。

オプション:
- `-o, --output <dir>` - 出力ディレクトリ (デフォルト: "dist")
- `--base <path>` - 配信先のベースURLパス。未指定なら `dropcaster.config.js` の `base`、それも無ければ "/"。
  先頭と末尾の "/" は補われる（`exhibit` → `/exhibit/`）。`./` のような相対パス・URL、`?`・`#`・空白・
  バックスラッシュを含む値は指定できない。決まった base は出力先の `dropcaster-build.json` に記録される

### `dropcaster preview [options]`
ビルド済みの出力を配信して確認。build 時に決まった base（`--base` を含む。出力先の `dropcaster-build.json`）の
配下（例: `/exhibit/`）で配信する。記録の無い古い出力では `dropcaster.config.js` の `base`、それも無ければ "/"。

オプション:
- `-p, --port <port>` - ポート (デフォルト: 4173)
- `-h, --host <host>` - ホスト (デフォルト: "localhost")
- `-o, --output <dir>` - 配信するディレクトリ (デフォルト: "dist")

### `dropcaster dev`
開発サーバーを起動。`base` の設定にかかわらずルート（`/`）で配信する。

開発サーバーでは Service Worker を登録しません。Service Worker はローカル作品をキャッシュから先に返すので、
登録すると、作品を更新しても 1 回目の再読み込みでは前の内容が出るためです。同じアドレス（例: `http://localhost:5173`）に、
以前の版の `dropcaster dev` や同じポートで動かした `preview` が登録した Service Worker が残っている場合は、
開いたときに登録を外して 1 度だけ自動で読み込み直します。オフライン起動や更新の通知など PWA の挙動は、
`dropcaster build` のあと `dropcaster preview` で確かめてください（`localhost` で開けば登録されます）。

### `dropcaster doctor`
プレビュー GIF 生成に必要なツール (FFmpeg / Chromium) が揃っているか確認。

## 設定

`dropcaster.config.js`（`dropcaster init` が生成）でギャラリーをカスタマイズ。
主に PWA manifest と `<head>` のメタ情報です。Service Worker はアプリシェル / ローカル sketch / OP API メタ / Gist API / 外部 CDN / runtime の 6 バケットで自動的にキャッシュします。フルな例は [dropcaster.config.example.js](dropcaster.config.example.js) を参照。

```javascript
export default {
  title: 'My Gallery',                 // ブラウザタブ・PWA 名・manifest の name
  description: 'クリエイティブコーディング作品集',
  theme_color: '#000000',
  background_color: '#ffffff',
  display: 'standalone',               // 'standalone' | 'fullscreen' | 'minimal-ui' | 'browser'
  start_url: '/',
  // base: '/my-gallery/',             // GitHub Pages のサブパスなど。build と preview に効く（build は --base が優先）
  // assetProxyBaseUrl: '/op-cdn',     // OP CDN の CORS proxy（下記参照）
  // gistApiBaseUrl: '/gist-api',      // GitHub Gist API の中継（下記参照）
}
```

`assetProxyBaseUrl` を設定すると、viewer は OpenProcessing 作品のアセット URL
（`deckard.openprocessing.org`）をその proxy 経由に書き換えます。`fetch --no-assets` した
作品や手動配置の OP 作品でも `captureStream` が tainted にならず投影マッピングできます
（fetch のデフォルトはアセット同梱なので通常は不要）。proxy 本体は自分でデプロイして
ください — ホスト版の [apps/web/src/worker.ts](apps/web/src/worker.ts) の `/op-cdn` 実装が
そのまま参考になります。

viewer は Gist を `api.github.com` へ直接取得します。直接取得は未認証で「60 req/時・IP 単位」なので、
授業や会場のように同じネットワークから大人数が使うと枯渇します。`gistApiBaseUrl` を設定すると、
直接取得が制限や障害で使えないときだけ `<gistApiBaseUrl>/gists/<id>` を予備として試します。
中継はトークン付きで問い合わせる Worker として自分でデプロイしてください — ホスト版の
[apps/web/src/gist-proxy.ts](apps/web/src/gist-proxy.ts) が参考になります。
中継は、サブパスで配信するギャラリーでも、同一オリジンのルート直下 `/gist-api` に置いてください。Service Worker が
鮮度優先で扱う中継はこのパスだけで、`/gallery/gist-api` のような別のパスや別オリジンに置くと、作者が Gist を更新した後の
1 回目に古い内容が出ます
（[ADR 0017](docs/decisions/0017-hosted-gist-api-proxy.md)・[ADR 0018](docs/decisions/0018-gist-direct-first.md)）。

## プロジェクト構造（`dropcaster init` で作る user gallery）

```
my-gallery/
├── sketches/          # OpenProcessingスケッチ（`dropcaster fetch` が書き出す先でもある）
├── public/
│   ├── sketches/      # コピーされたスケッチ
│   ├── previews/      # 生成されたGIFプレビュー
│   └── sketches.json  # メタデータ
├── dist/              # ビルドファイル
├── package.json
└── dropcaster.config.js
```

## リポジトリ構造（このリポジトリ自体、開発者向け）

```
dropcaster/
├── src/
│   ├── viewer/        # viewer 本体 (TS)。user gallery / ホスト版で共有
│   │   ├── runtime/   # SketchFrame, SketchPool（iframe 管理）
│   │   ├── services/  # OpenProcessingSource, GistSource, sketchService
│   │   ├── components/# UI: ギャラリー, 作品参照の入力, エラー画面
│   │   ├── managers/  # FullscreenManager, CursorManager 等
│   │   ├── windows/   # 出力ウィンドウ・コントロール
│   │   └── pwa/       # Service Worker 登録
│   ├── core/
│   │   └── modules/   # op-api-client, gist-api-client, html-doc-builder, asset-downloader 等（Node/Browser 共用）
│   └── cli/           # CLI (init / dev / build / scan / fetch / doctor)
├── apps/
│   └── web/           # ホスト版 (dropcaster.soui.dev)
│       ├── src/
│       │   └── worker.ts        # Cloudflare Worker (静的配信 + /op-cdn proxy)
│       ├── public/              # 静的アセット (manifest, icon, sw.js)
│       ├── index.html           # __DROPCASTER_CONFIG__ 注入
│       ├── vite.config.ts
│       └── wrangler.toml        # [assets] + SPA fallback
├── public/            # user gallery テンプレ用の静的アセット (sw.js 等)
├── sketches/          # 開発用サンプル sketch
└── .github/workflows/
    └── deploy.yml     # main push → Cloudflare Workers にデプロイ
```

## アーキテクチャ

### Web技術完結型のエコシステム統合
- OpenProcessing 等の既存クリエイティブコーディングコミュニティとの連携（公開 Gist 経由で canvastage とも連携）
- p5.js/WebGL/WebGPU コンテンツを `<iframe>` でホストし、CSS の `matrix3d` で投影マッピング
  （同一オリジンかつ `sandbox` なしの iframe なので**セキュリティ境界ではない**点に注意 — 冒頭の「信頼モデル」を参照）
- コンテンツ作者のコードを改変せずにそのまま利用可能

### ブラウザネイティブなアーキテクチャ
- PWA として配布できる。Service Worker は 6 つのキャッシュバケット (app shell / local sketches / OP API meta / Gist API / 外部 CDN / runtime) に振り分けて、一度開いた作品はオフラインでも再生可能。Gist（直接取得と、同一オリジンのルート直下 `/gist-api/*` の中継）だけは同じ ID のまま更新されるので NetworkFirst（キャッシュはオフライン時の保険）。固定した作品の「最新版を取得」だけは、OpenProcessing もキャッシュを使わずに取得元へ取りにいく
- プロジェクションマッピングは `window.open()` + Window Management API でプロジェクタ画面にポップアウト、
  同一オリジンの `window.opener` 参照経由で窓間連携
- `canvas.captureStream()` を共有 `<video>` 群へ bind し、CSS `matrix3d` でワープ（クローンなし）

### ホスト版の構成
- Cloudflare Workers (Static Assets) **1 つ**でアプリ本体 (`apps/web/dist/`) と `/op-cdn/*`・`/gist-api/*` の中継を兼任
- `/op-cdn/*` は OpenProcessing CDN (`deckard.openprocessing.org`) への中継。CORS ヘッダを後付けして同一オリジン化することで、`captureStream` が tainted にならないようにしている
- OpenProcessing API (`/api/sketch/*`) は viewer から認証なしで直接叩く構造。OpenProcessing は現在、全リクエストにトークンを求めており（毎分 40 回）、認証なしでは IP 単位の非常に低い制限ですぐ 429 になる。中継の導入は規約の確認待ち（[#142](https://github.com/shinyaoguri/dropcaster/issues/142)）
- Gist はギャラリーと同じく `api.github.com` へ直接取得するのが基本。同じネットワークから大人数が使って利用者の IP の枠（未認証 60 req/時）が枯れたときや障害のときだけ、予備として同一オリジンの `/gist-api/gists/<id>` を使う。Worker が secret の `GITHUB_TOKEN`（権限なし）で GitHub API に問い合わせ、ETag で鮮度を確かめる（[ADR 0017](docs/decisions/0017-hosted-gist-api-proxy.md)・[ADR 0018](docs/decisions/0018-gist-direct-first.md)）
- レート制限 (OP は HTTP 429、GitHub は 60 req/時) に当たった場合は countdown UI で自動再試行

## 長時間運用のコツ

プロジェクションマッピングで長時間（イベント・展示・常設）回すときの注意点。

### ブラウザ側で dropcaster が面倒を見るもの
- **Screen Wake Lock** — プロジェクション中はメイン／出力ウィンドウの両方で `navigator.wakeLock.request('screen')` を取り、ディスプレイのスリープ／スクリーンセーバ／システムアイドルを抑止します（不可視に戻ったときの自動再取得もする）。
- **canvas キャプチャの自動復活** — スケッチが内部で `<canvas>` を作り直したり、GPU プロセスがクラッシュして WebGL コンテキストが復帰しなかったりした場合、ソース iframe を自動でリロードして映像を復活させます。
- **上演中は新しい版に切り替えない** — 開いている間にギャラリーやホスト版の新しい版が配信されても、自動で再読み込みしません（出力ウィンドウを閉じないため）。新しい版は、そのサイトのタブ・ウィンドウをすべて閉じて開き直したときに使われます。メインウィンドウの左下に「新しい版があります」と出たら、上演の合間に「再読み込みして更新」を押しても適用できます（出力ウィンドウは閉じます）。出力ウィンドウには出しません。
- **2 ウィンドウ構成** — マッピング編集 UI はメインウィンドウ右側のペインとして表示されるので、ラップトップ側に重なるウィンドウは存在しません（Chrome on Windows の occlusion による hidden 判定でメインのスケッチ rAF が止まる事故が、構造的に起きないように設計してあります）。

### 運用者が OS 側でやっておくこと
- **ノート PC のクラムシェル（蓋を閉じて外部プロジェクタのみ）はブラウザでは防げません**。macOS なら「ふたを閉じているときもスリープしない」設定＋AC 電源接続、Windows なら電源プランで「カバーを閉じた時の動作 = 何もしない」、または `caffeinate` / Amphetamine 等で抑止してください。
- スクリーンセーバ／ディスプレイスリープを OS のエネルギー設定で無効にしておくとより確実です。
- **メインウィンドウを最小化しない**。完全に不可視になった場合 `requestAnimationFrame` はブラウザレベルで停止するので、これだけは仕様上どうしようもありません（最小化ボタンを押さない／他アプリで最大化したまま放置しないだけで OK）。
- **PWA としてインストールして起動**するとタブの discard 対象から外れやすく、安定します。
- **上演する端末では `localhost` か HTTPS で開く**。`dropcaster dev` / `preview` を `--host` 付きで起動し、別の端末から `http://<IP>:<port>` で開いても再生・マッピング・会場の校正はできます。ただしブラウザがその URL を secure context とみなさないため、上の Screen Wake Lock が効かず（画面が消灯しうる）、Service Worker も登録されません（オフライン再生不可）。Webカメラ・マイクを使う作品も、ブラウザがカメラ・マイクを渡さないため動きません。

## プレビュー生成

各スケッチのアニメーション GIF プレビューを自動生成（1000×1000px / 3 秒 / 30fps、Playwright + FFmpeg）。
FFmpeg / Chromium が無い環境ではプレビュー生成だけスキップします（`dropcaster doctor` で確認可）。
詳細は [PREVIEW_GENERATION.md](PREVIEW_GENERATION.md) を参照。

## デプロイ

ビルドしたギャラリーは以下の静的ホスティングサービスにデプロイ可能:

- GitHub Pages
- Netlify
- Vercel
- Surge.sh
- AWS S3
- Firebase Hosting

## システム要件

- Node.js 24+
- FFmpeg (GIF生成用)
- Chromium (プレビュー生成にのみ必要。`dropcaster doctor --install` または `npx playwright install chromium` で導入)

## 開発

3D 描画の比較用 PoC は `npm run dev:poc`、製品のマッピング画面は `npm run dev:web` で
`/mapping` を開く。操作・保存形式・検証結果は上の説明と
[統合検証記録](docs/verification/124-practice-mode.md)を参照。

このリポジトリ自体の開発（CLI のローカルテスト、`dropcaster dev`/`build` の仕組み、配布など）は
[DEVELOPMENT.md](DEVELOPMENT.md) を参照。

## 貢献

Pull Requestを歓迎します！問題や提案がある場合は [Issues](https://github.com/shinyaoguri/dropcaster/issues) にお願いします。
参加の手順は [CONTRIBUTING.md](CONTRIBUTING.md)、人間・エージェント共通の開発規約は
[AGENTS.md](AGENTS.md) を参照してください。

## ライセンス

[MIT License](LICENSE) — Copyright (c) 2026 Shinya Oguri
