// 公開 Gist の ID からスケッチを解決するソース。
// GET /gists/{id} を 1 本叩き、core/gist-sketch-builder で srcdoc 用 HTML を
// 組み立て、SketchPageController が扱う Sketch 型に詰めて返す。
//
// OpenProcessingSource と対になる 2 つ目の取り込み元。OP と違い
// アセット proxy も engine の概念も無い。設定から読むのは API 中継のベース
// (gistApiBaseUrl) だけで、ホスト版は直接取得が使えないときに Worker の /gist-api を使う (#144)。

import { fetchGist } from '../../core/modules/gist-api-client.js';
import { assembleGistSketchHtml, resolveGistTitle } from '../../core/modules/gist-sketch-builder.js';
import { getConfig } from '../config.js';
import type { Sketch } from '../types/sketch.js';
import { createSnapshot, shownSnapshots, type SketchSnapshot } from '../practice/sketchSnapshot.js';

export class GistSource {
  /**
   * Gist ID を解決して Sketch を返す。
   * 取得に失敗した場合は gist-api-client の各エラーがそのまま伝播する
   * (GistNotFoundError / GistRateLimitError / GistFormatError)。
   */
  async resolve(gistId: string): Promise<Sketch> {
    return this.fromSnapshot(await this.fetchSnapshot(gistId));
  }

  /**
   * ファイル一式を取得する。組み立てはしない。`reload: true` (#197 の「最新版を取得」) は取得元の今の内容だけを
   * 受け取り、届かなければキャッシュで答えずに失敗する。
   */
  async fetchSnapshot(gistId: string, options?: { reload?: boolean }): Promise<SketchSnapshot> {
    const gist = await fetchGist(gistId, { proxyBaseUrl: getConfig().gistApiBaseUrl, reload: options?.reload });
    return createSnapshot({ kind: 'gist', ref: gist.id, gist: { ...gist, files: [...gist.files] } });
  }

  /** 取得した (または固定した) ファイルから作品を組み立て、いま表示している版として覚える。ネットワークは使わない。 */
  fromSnapshot(snapshot: SketchSnapshot): Sketch {
    const sketch = this.build(snapshot);
    shownSnapshots.set(sketch.id, snapshot);
    return sketch;
  }

  /** 組み立てるだけ。開けない Gist (index.html が無いなど) かを確かめるのにも使う。 */
  build(snapshot: SketchSnapshot): Sketch {
    if (snapshot.payload.kind !== 'gist') throw new Error('not a Gist snapshot');
    const gist = { ...snapshot.payload.gist, files: new Map(snapshot.payload.gist.files) };
    const html = assembleGistSketchHtml({ gist });
    const title = resolveGistTitle(gist);

    return {
      id: `gist-${gist.id}`,
      title: title || `Gist ${gist.id.slice(0, 7)}`,
      // description は canvastage が付ける `<name> — canvastage sketch` のことが多い。
      // タイトルと重複する情報しか無いので、そのときは表示しない。
      description: title && gist.description.startsWith(title) ? '' : gist.description,
      path: '',
      type: 'gist',
      tags: [],
      interactiveElements: [],
      lastModified: gist.updatedAt,
      sketchUrl: gist.htmlUrl,
      userData: gist.ownerLogin
        ? {
            userId: gist.ownerLogin,
            userName: gist.ownerLogin,
            userUrl: gist.ownerUrl,
          }
        : undefined,
      srcdoc: html,
      meta: {
        mode: 'gist',
        // Gist にアップロード済みアセットの置き場は無く、外部参照はすべて
        // 作者が書いた絶対 URL (CDN) なので proxy 概念自体が無い。
        hasExternalAssets: false,
        proxiedAssets: false,
      },
    };
  }
}
