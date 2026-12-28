// OpenProcessing 作品のコード中の `https://deckard.openprocessing.org/...` 絶対 URL を
// 抽出し、Node の native fetch でダウンロードしてローカル相対パスに書き換える。
// `dropcaster fetch` から呼ばれる。
//
// 出力: `${outDir}/assets/<path-relative-to-deckard-host>/<filename>` に保存。
// 戻り値の Map<absUrl, relPath> を使って、呼び出し側でコード中の URL を一括置換する。

import { mkdir, writeFile } from 'fs/promises';
import { dirname, resolve, sep } from 'path';

const DECKARD_HOST = 'https://deckard.openprocessing.org/';

/**
 * アセットを保存するディレクトリの名前 (outDir の直下)。同じ outDir に書くファイルは、
 * この名前 (大文字小文字違いを含む) を避ける。
 */
export const ASSET_DIR_NAME = 'assets';

/**
 * 指定 codeTabs の中に現れる deckard 絶対 URL を抽出する (重複除去済み配列を返す)。
 * 抽出は素朴な正規表現 (シングルクオート / ダブルクオート で囲まれた絶対 URL を拾う)。
 * テンプレリテラルや動的連結には対応していない (典型的な OP コードでは出現頻度が低いため)。
 */
export function extractDeckardUrls(codeTabs) {
  const urls = new Set();
  const pattern = /https:\/\/deckard\.openprocessing\.org\/[^\s'"`<>]+/g;
  for (const tab of codeTabs || []) {
    const code = tab && tab.code;
    if (typeof code !== 'string') continue;
    const matches = code.match(pattern);
    if (matches) for (const u of matches) urls.add(u);
  }
  return [...urls];
}

/**
 * URL を、outDir 内の保存先 (filePath) と、コードに書く参照 URL (urlPath) の組に変換する。
 * どちらも outDir からの相対で `/` 区切り。
 * 例: https://deckard.openprocessing.org/u1/v2/h3/a%20b.png
 *   → { filePath: 'assets/u1/v2/h3/a b.png', urlPath: 'assets/u1/v2/h3/a%20b.png' }
 *
 * 配信サーバは参照 URL をデコードしてからファイルを探すので、保存名はデコード後の名前にし、
 * 参照はその名前をエンコードし直したものにする (#114)。参照に残る `%XX` は、Vite (sirv) の
 * decodeURI でも decodeURIComponent でも同じ文字に戻るものだけになる。`%XX` を含まず、
 * URL の解析でエスケープされる文字 (`^` `{` `}` など) も含まない ASCII の名前は、保存名・参照とも
 * 従来と同じ。それ以外の名前は保存名が変わる (従来の参照は 404 になっていた)。
 *
 * デコード後の名前は Unicode の NFC に揃える。macOS は NFC と NFD の名前を同じファイルとして
 * 扱う一方、Vite (dev の public 配信・preview) はディレクトリに実在する名前と文字列で照合する。
 * 同じ名前が NFC と NFD の両方で参照されると、後から保存した側の参照が 404 になる (#114 で実測)。
 *
 * デコードに失敗する名前、デコード後にパス区切り (`/` `\`)・NUL・`.` `..` になる名前は
 * 拒否する (パストラバーサルと意図しないサブディレクトリを防ぐ)。`#` `?` を含む名前も、
 * decodeURI はデコードせず decodeURIComponent はデコードするので、サーバによって参照先が
 * 割れる。どの名前で保存しても全サーバで解決できないので拒否する。制御文字 (C0・DEL) と
 * 先頭・末尾の空白も、URL の解析で削られて参照が保存名とずれるので拒否する。最後に、作った
 * 参照がどちらのデコードでも保存名に戻ることを確かめ、戻らなければ拒否する。拒否した URL は
 * 書き換えずに絶対 URL のまま残る。
 *
 * @param {string} absUrl
 * @returns {{ filePath: string, urlPath: string } | null}
 */
export function assetPathsForUrl(absUrl) {
  if (!absUrl.startsWith(DECKARD_HOST)) return null;
  // URL として解釈してパスを正規化する（`../` や `%2e%2e` はここでドット
  // セグメントとして解決される）。生文字列をそのまま join に渡すと
  // outDir 外への書き込み (パストラバーサル) が成立してしまう。
  let pathname;
  try {
    pathname = new URL(absUrl).pathname;
  } catch {
    return null;
  }
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  const names = [];
  for (const segment of segments) {
    let name;
    try {
      name = decodeURIComponent(segment).normalize('NFC');
    } catch {
      return null;
    }
    if (name === '.' || name === '..' || /[/\\#?\x00-\x1f\x7f]|^\s|\s$/.test(name)) return null;
    const ref = encodePathSegment(name);
    // 不変条件をその場で確かめる: 参照をどちらの方式でデコードしても保存名に戻ること
    if (!decodesTo(ref, name)) return null;
    names.push({ name, ref });
  }
  return {
    filePath: `${ASSET_DIR_NAME}/${names.map((n) => n.name).join('/')}`,
    urlPath: `${ASSET_DIR_NAME}/${names.map((n) => n.ref).join('/')}`,
  };
}

/**
 * 参照 ref を Vite (sirv) の decodeURI でも decodeURIComponent でもデコードすると name に戻るか。
 * @param {string} ref
 * @param {string} name
 */
function decodesTo(ref, name) {
  try {
    return decodeURI(ref) === name && decodeURIComponent(ref) === name;
  } catch {
    return false;
  }
}

/**
 * デコード済みのファイル名を、URL のパス 1 セグメントとしてエンコードする。
 * URL の解析と同じ規則 (空白・非 ASCII などを `%XX` に、`@` `+` などはそのまま) に、
 * `%` 自体のエスケープを加える。`/` `\` `#` `?`・制御文字・先頭末尾の空白は呼び出し側で拒否済み。
 * @param {string} name
 */
function encodePathSegment(name) {
  return new URL(`https://h/${name.replace(/%/g, '%25')}`).pathname.slice(1);
}

/**
 * URL を、コード中で参照するローカル相対 URL に変換する (assetPathsForUrl の urlPath)。
 * 例: https://deckard.openprocessing.org/user110137/visual2862331/h.../foo.png
 *   → assets/user110137/visual2862331/h.../foo.png
 * @param {string} absUrl
 * @returns {string | null}
 */
export function localPathForUrl(absUrl) {
  return assetPathsForUrl(absUrl)?.urlPath ?? null;
}

/**
 * 大文字小文字を区別しないファイルシステム (macOS・Windows の既定) で同じ名前になるかを比べるためのキー。
 * 小文字にするだけでは揃わない文字 (語末の ς と σ など) があるので、大文字にしてから小文字にする。
 * @param {string} name
 */
export function caseInsensitiveKey(name) {
  return name.toUpperCase().toLowerCase();
}

/**
 * URL ごとの保存先と参照を決める。大文字小文字だけが違う保存先は、区別しないファイルシステムで同じファイルになり、
 * 後の内容で上書きされるので、後のものに連番を付ける (#266)。ディレクトリは先に出た綴りに揃える (同じ場所に入って、
 * 後の綴りの参照が実際の名前と合わなくなるため)。同じ保存先になる URL は同じアセット。
 * 取得しない URL (assetPathsForUrl が null) は入れない。
 * @param {string[]} urls
 * @returns {Map<string, { filePath: string, urlPath: string }>}
 */
function planAssetPaths(urls) {
  /** @type {Map<string, { filePath: string, urlPath: string }>} */
  const plan = new Map();
  /** @type {Map<string, { filePath: string, urlPath: string }>} ディレクトリのキー → 先に出た綴り */
  const directories = new Map();
  for (const url of urls) {
    const paths = assetPathsForUrl(url);
    if (paths) plan.set(url, withKnownDirectories(paths, directories));
  }

  const natural = new Set([...plan.values()].map(({ filePath }) => caseInsensitiveKey(filePath)));
  /** @type {Map<string, string>} 保存先のキー → 保存先 */
  const taken = new Map();
  /** @type {Map<string, { filePath: string, urlPath: string }>} 付け替え前の保存先 → 付け替えた保存先 */
  const renamed = new Map();
  for (const [url, paths] of plan) {
    const { filePath } = paths;
    let chosen = renamed.get(filePath) ?? paths;
    if ((taken.get(caseInsensitiveKey(chosen.filePath)) ?? chosen.filePath) !== chosen.filePath) {
      let suffix = 2;
      do {
        chosen = { filePath: addNameSuffix(filePath, suffix), urlPath: addNameSuffix(paths.urlPath, suffix) };
        suffix++;
      } while (taken.has(caseInsensitiveKey(chosen.filePath)) || natural.has(caseInsensitiveKey(chosen.filePath)));
      renamed.set(filePath, chosen);
    }
    taken.set(caseInsensitiveKey(chosen.filePath), chosen.filePath);
    plan.set(url, chosen);
  }
  return plan;
}

/**
 * paths のディレクトリを、大文字小文字だけが違う既出のディレクトリの綴りに揃える。無ければこの綴りを覚える。
 * @param {{ filePath: string, urlPath: string }} paths
 * @param {Map<string, { filePath: string, urlPath: string }>} directories
 */
function withKnownDirectories({ filePath, urlPath }, directories) {
  const names = filePath.split('/');
  const refs = urlPath.split('/');
  let known = { filePath: names[0], urlPath: refs[0] };
  for (let i = 1; i < names.length; i++) {
    const next = { filePath: `${known.filePath}/${names[i]}`, urlPath: `${known.urlPath}/${refs[i]}` };
    if (i === names.length - 1) return next;
    const key = caseInsensitiveKey(next.filePath);
    known = directories.get(key) ?? next;
    directories.set(key, known);
  }
  return known;
}

/**
 * `dir/name.png` → `dir/name_2.png`。`.` と `_` はエンコードされないので、参照 URL にも同じように使える。
 * @param {string} path
 * @param {number} suffix
 */
function addNameSuffix(path, suffix) {
  const dot = path.lastIndexOf('.');
  const at = dot > path.lastIndexOf('/') + 1 ? dot : path.length;
  return `${path.slice(0, at)}_${suffix}${path.slice(at)}`;
}

/**
 * 抽出済みの URL を全てダウンロードして outDir/assets/... に保存する。
 * @param {string[]} urls
 * @param {string} outDir
 * @param {object} [opts]
 * @param {(info: { url: string, size: number, localPath: string, error?: string }) => void} [opts.onProgress]
 *   localPath は保存先 (outDir からの相対パス)
 * @returns {Promise<Map<string,string>>}  abs URL -> コードに書くローカル相対 URL の Map
 */
export async function downloadAssets(urls, outDir, opts = {}) {
  const map = new Map();
  // deckard 以外・不正パス・どのサーバでも同じファイルを指せない名前は、ここで外れる
  for (const [url, { filePath, urlPath: rel }] of planAssetPaths(urls)) {
    const absPath = resolve(outDir, filePath);
    // 念のための最終防衛: 解決後パスが outDir/assets 配下に収まることを確認
    if (!absPath.startsWith(resolve(outDir, ASSET_DIR_NAME) + sep)) continue;
    try {
      await mkdir(dirname(absPath), { recursive: true });
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      await writeFile(absPath, buf);
      map.set(url, rel);
      if (opts.onProgress) {
        try { opts.onProgress({ url, size: buf.length, localPath: filePath }); } catch { /* ignore */ }
      }
    } catch (err) {
      // 1 個失敗しても処理は続ける (URL → rel が map に入らないので、書き換え時にスキップされる)
      if (opts.onProgress) {
        try { opts.onProgress({ url, size: 0, localPath: filePath, error: err.message }); } catch { /* ignore */ }
      }
    }
  }
  return map;
}

/**
 * code 文字列内の deckard 絶対 URL を、map にある場合は相対パスに書き換える。
 * map に無い URL はそのまま残す (絶対 URL のままなのでオフライン再生はできない)。
 * 長い URL から置換する。短い URL が長い URL の前方に一致するとき、短い方を先に置換すると
 * 長い方の残りがエンコードのまま参照に混ざり、別のファイルを指してしまう。
 */
export function rewriteCodeWithAssetMap(code, map) {
  if (!map || map.size === 0 || typeof code !== 'string') return code;
  let out = code;
  const entries = [...map.entries()].sort(([a], [b]) => b.length - a.length);
  for (const [abs, rel] of entries) {
    out = out.split(abs).join(rel);
  }
  return out;
}
