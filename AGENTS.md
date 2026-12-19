# 開発規約

人間とすべてのエージェントに共通する規約の正本。dropcaster は OpenProcessing・公開 Gist・
ローカル作品をブラウザで再生し、プロジェクションマッピングに使うツール。

<!-- repo-core:begin sha256=db4c0334333a 生成物。直すのは shinyaoguri/claude-plugins の plugins/repo-standards/core/core.md -->
## 共通の核

shinyaoguri のリポジトリに共通する最低限の規約。**食い違うときは、この節の外に書いたリポ固有の規約が優先する。**

1. 変更は Issue から始め、PR 本文の `Closes #N` で閉じる (コミット側に書くと squash で消える)。閉じる Issue が無い例外には `no-issue` ラベルを付ける。CI が紐づけを見ていないリポでは任意
2. main へは PR と CI を通してだけ入れる。直接 push・force push・検査の迂回をしない
3. ブランチは `<type>/<短い説明>`。PR タイトルとコミットは Conventional Commits (`<type>(<scope>): <要約>`。type は feat / fix / docs / refactor / test / chore / ci / perf / build)。squash merge なので、PR タイトルがそのまま履歴になる
4. 1 PR は 1 つの説明で筋が通る範囲にする。途中で見つけた問題は、根本原因が同じなら同じ PR で直し、違えば起票する
5. 着手したら Issue に `status: in progress` を付け、merge か中断で外す
6. プラン・経過・決定は、会話や記憶ではなく Issue / PR に残す。PR 本文には目的・変更点・確認方法を書く
7. 恒久的な設計判断は ADR に書く。置き場は既にある所 (無ければ `docs/decisions/`)、新しい番号はその決定を扱う Issue の番号にする
8. バグ修正は、失敗する再現テストを先に書く
9. 新しいゲート・フック・ラベル・ワークフローは、塞ぐ実害を Issue で示せるときだけ足す
10. 秘密情報・個人情報・実データを、コミットにも投稿にも載せない
11. エージェントの投稿と、新しく作る Issue / PR の本文には、末尾にエージェント名とモデルの署名を付ける
12. PR 本文が揃い、必須チェックがあるリポでは、指示を待たず `gh pr merge --auto --squash` を掛けてよい。人の判断を待つ PR は Draft にして、理由を先頭に書く
<!-- repo-core:end -->

## 正本と記録の置き場

会話やセッション記憶は揮発する。新しいセッションが Issue / PR / docs だけで再開できる状態を保つ。

| 記録するもの | 置き場 |
| --- | --- |
| 利用方法・仕様 | [README.md](README.md) |
| 構成・開発コマンド・検証手順 | [DEVELOPMENT.md](DEVELOPMENT.md) |
| 課題・タスク・具体例・完了条件 | GitHub Issue |
| プラン・経過・中断時の状態 | PR ができるまでは Issue、その後は PR |
| 変更内容・完了条件ごとの検証結果 | PR 本文 |
| 恒久的な設計判断・退けた案の理由 | [docs/decisions/](docs/decisions/) の軽量 ADR |
| エージェントの導入手順 | [docs/agent-environment.md](docs/agent-environment.md) |

ADR は既存の決定を変えるとき、または退けた案を再検討するときに該当するものを読む。
作業終了・中断時は、残タスク・次の操作・詰まった点・未確認範囲を Issue / PR に残す。
実装で閉じる Issue の完了根拠は PR の対応表に置く。実装せず閉じるときは、理由と結論を Issue に残す。

## 判断の分担

依頼の目的と制約を確認し、変更・現状維持・代案を同じ基準で比べる。
合意済みの範囲内の実装方法は担当者が選ぶ。公開 API・保存形式の互換性・信頼境界・
検証の保証範囲・委任範囲を新たに選ぶ必要があるときは、具体例・選択肢・推奨を Issue に書き、
未合意の判断に依存する実装を進める前にメンテナと合意する。既存の合意は繰り返し確認しない。

## Issue と着手

1. 変更は Issue から始める。起票前に `gh issue list --state all --search '<キーワード>'` で重複を確認する。
   外部コントリビューターの小さな修正は PR から始めてよい。
2. 起票は粗くてもよい。実装前には、具体的な入力・操作、現在と期待する結果、代償を最低 1 例と、
   観察可能な完了条件を本文に書く。「実装完了」「テスト追加」だけを完了条件にしない。
   原因の仮説・想定例は、再現・実測した事実と分ける。
3. 着手前に最新 main とコード・関連 PR を読み、各条件を「まだ有効」「既に満たされている」
   「差し替えが必要」に分ける。事実のずれは本文を直す。目的・条件を変えるなら根拠を示して合意する。
4. 実装できる条件が揃った Issue に `verify: triaged` を付ける。エージェントが付けてよいのは、
   自分で起票し、既存の合意で完了条件を確定できるものだけ。他者の Issue は調査結果を整え、
   メンテナが付ける。起票や調査だけでは実装の委任とみなさない。
5. `verify: triaged` の付いた Issue に着手し、`status: in progress` を付け、変更点・確認方法・
   各完了条件の現況を Issue にコメントする。プランが変わったら記録する。中断・merge 時に進行中ラベルを外す。

種別はフォームの feature / bug / chore / docs / experiment / design、領域はリポジトリの構成に合わせる。
GitHub Issue Type を前提にしない。状態は上記のラベルで管理し、個別工程の管理が必要な Epic は
native sub-issue と blocked by を使う。独立したタスクを無理に同じツリーにしない。
作業中に見つけた同じ根本原因の問題は同じ PR で直す。別の原因は別 Issue に、仕様の選択が必要なら
判断事項として残す。手順は [stock-triage](.claude/skills/stock-triage/SKILL.md)。

## PR と検証

- 最新 main から `<type>/<短い説明>` ブランチを切り、push は `git push -u origin HEAD`。
  `origin/main` を追跡している作業ブランチは先に `git branch --unset-upstream`。
- タイトルとコミットは Conventional Commits。許可する type は
  `scripts/check-pr-title.sh` が正本。1 コミット 1 関心、1 PR は 1 つの説明で筋が通る範囲。
- 利用者から見える変更は `changelog.d/` に断片を 1 つ置く。リリースは断片とタグから週次で自動で出る
  ([changelog.d/README.md](changelog.d/README.md)・[ADR 0022](docs/decisions/0022-release-by-tags-and-changelog-fragments.md))。
- 本文は [PR テンプレート](.github/pull_request_template.md) に従い、要約・人の判断事項・目的・
  変更前後の具体例・完了条件と検証結果の対応表・未確認範囲・`Closes #N` を書く。
  長い Issue / PR 本文・コメントは、先頭 3 行以内に要約と人の判断事項を置く。
- テスト名・コマンドと結果、対象版・入力・環境を残す。バグ修正の回帰テストは修正前で失敗することを確認する。
  実装と同じ計算を写した期待値や、通るまでの再実行を正しさの根拠にしない。失敗ログは再実行前に保存する。
- 検証の入口と変更領域ごとのコマンドは DEVELOPMENT.md。手元では触った範囲を確認し、CI は全段を実行する。
  viewer の変更はユーザーギャラリーとホスト版の両経路を確認する。
- バグは破られた仕様・不変条件として捉え、同じ約束を負う入口・呼び出し元を `rg` で探し、
  検索式と未確認範囲を残す。バグを閉じる PR は修正後に独立した反証を実施し、指摘と対応を載せる。
  手順は [bug-refute](.claude/skills/bug-refute/SKILL.md)。
- 見た目・動きが変わる Issue / PR には画像・動画の証跡を置く。回帰テストの成功と新しい結果の妥当性は
  それぞれ確かめる。手順は [visual-evidence](.claude/skills/visual-evidence/SKILL.md)。
- 未完成や判断待ちは Draft PR にし、先頭に待つ理由を明記する。完了したら Ready にする。
  本文・証跡と完了条件の検証が揃った PR には、共通の核 12 のとおり auto-merge を掛けてよい。
  必須チェックで見られないもの (証跡・反証・未確認範囲) は、掛ける前に自分で確かめる。
- エージェントの投稿は本文末尾に名前と分かる範囲のモデルを付記する。既存の著者の記述を自分の発言にしない。

## 壊してはいけない前提と仕組みの追加

- スケッチは同一オリジン・sandbox なし iframe で実行する。`captureStream` の taint を避ける
  意図的設計 ([ADR 0001](docs/decisions/0001-same-origin-sandboxless-iframe.md))。
  変更は [#35](https://github.com/shinyaoguri/dropcaster/issues/35) の隔離方式の検討を経る。
- 映像の中身はすべて p5.js の作品側で作り、dropcaster は作品の出力を立体・面へマッピングする部分だけを担う。
  動画・画像素材の読み込み、複数素材の重ね合わせ、エフェクト・ブレンド合成は足さない
  ([ADR 0024](docs/decisions/0024-content-is-made-in-p5js.md))。範囲を広げる提案はこの ADR の更新として議論する。
- 投影出力の画質は canvas バッキングストア解像度で決め、表示ウィンドウの解像度に依存させない
  ([ADR 0002](docs/decisions/0002-canvas-backing-store-decides-quality.md))。
- `src/viewer/` はギャラリーと `apps/web/` で共有する。Node 側の JS + JSDoc + checkJs と
  手書き `.d.ts` を保つ ([ADR 0005](docs/decisions/0005-jsdoc-checkjs-over-typescript.md))。
- 機能追加は具体的な利用例に必要な分から作る。作品で見つけた問題は最小の再現例・fixture に落とす。
  第三者素材は帰属・ライセンスを確認し、証跡の画像・動画は外部 URL で参照する。
  既存の配布用アイコン・再現用 fixture を一律に禁止しない。生成物・秘密情報をコミットしない。
- 新しいゲート・チェック・hook・ラベル・ワークフロー・共通化は、解決する実害を Issue で示せるときに追加する。
  既存の責務の拡張、製品の native 機能、既存機構の置き換えの順に検討し、選択理由を PR に書く。
  将来の仮定だけで機構を増やさない。個人のプラグイン・モデル・権限設定を書き換えない。

メンテナは日本語で作業するが、Issue / PR の言語は自由。コードの識別子は英語。
