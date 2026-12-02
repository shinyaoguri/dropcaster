// #330: ブラウザテストを外部の Google Fonts に接続させない。
// index.html / apps/web/index.html の Google Fonts のスタイルシートはレンダリングを止めるため、
// 応答が返らないと load が来ず page.goto がタイムアウトする。名前解決の段階で即座に失敗させれば
// スタイルシートは読み込み失敗として扱われ、フォールバックのフォントのまま load が来る。

export const EXTERNAL_FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

/**
 * chromium.launch の args を返す。Chromium は --host-resolver-rules を 1 つしか読まないので、
 * テスト固有の規則 (例: `MAP insecure.test 127.0.0.1`) は args ではなく hostRules で渡してまとめる。
 * @param {{ args?: string[], hostRules?: string[] }} [options]
 * @returns {string[]}
 */
export function launchArgs({ args = [], hostRules = [] } = {}) {
  if (args.some(arg => arg.startsWith('--host-resolver-rules'))) {
    throw new Error('launchArgs: --host-resolver-rules は hostRules で渡す');
  }
  const rules = [...hostRules, ...EXTERNAL_FONT_HOSTS.map(host => `MAP ${host} ~NOTFOUND`)];
  return [...args, `--host-resolver-rules=${rules.join(', ')}`];
}
