import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// #303: 作品のディレクトリが symlink だと、scan が何も言わずに飛ばし、公開コピーとプレビューも消していた。
// 作品の中の symlink は、絶対パスを指す symlink のまま public へコピーされていた。

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const skip = process.platform === 'win32' ? 'creating a symlink needs extra privileges on Windows' : false;

/** @param {string} root @param {{ cli?: boolean, sketch?: string }} [options] @returns {Promise<{ code: number | null, output: string }>} */
function scan(root, { cli = false, sketch } = {}) {
  const only = sketch ? ['--sketch', sketch] : [];
  const args = cli ? [join(repoRoot, 'src/cli/index.js'), 'scan', '--no-previews', ...only] : [join(repoRoot, 'src/core/scan-sketches.js'), '--write-file', ...only];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, DROPCASTER_PROJECT_ROOT: root, DROPCASTER_LANG: 'en' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; });
    child.on('error', reject); child.on('close', code => resolve({ code, output }));
  });
}
/** @param {string} dir @param {string} marker */
async function writeSketch(dir, marker) {
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'index.html'), `<!doctype html><title>${marker}</title><script src="sketch.js"></script>`);
  await writeFile(join(dir, 'sketch.js'), `// ${marker}`);
}
/** a と b を公開済みにした一時プロジェクト。b にはプレビューもある。 @param {(root: string) => Promise<void>} run */
async function withPublished(run) {
  const root = await mkdtemp(join(tmpdir(), 'dc-scan-symlink-'));
  try {
    await writeSketch(join(root, 'sketches/a'), 'A'); await writeSketch(join(root, 'sketches/b'), 'B');
    const first = await scan(root); assert.equal(first.code, 0, first.output);
    await mkdir(join(root, 'public/previews'), { recursive: true }); await writeFile(join(root, 'public/previews/b.gif'), 'gif');
    await run(root);
  } finally { await rm(root, { recursive: true, force: true }); }
}
/** @param {string} root */
const catalog = async root => JSON.parse(await readFile(join(root, 'public/sketches.json'), 'utf-8')).map((/** @type {{ id: string, title: string }} */ s) => [s.id, s.title]).sort();
/** コピーに symlink が 1 つも残っていないことを確かめ、相対パスの一覧を返す。 @param {string} dir @returns {Promise<string[]>} */
async function realFiles(dir, prefix = '') {
  assert.equal((await lstat(dir)).isSymbolicLink(), false, `${dir} is not a symlink`);
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    assert.equal(entry.isSymbolicLink(), false, `${prefix}${entry.name} is a real entry`);
    if (entry.isDirectory()) found.push(...await realFiles(join(dir, entry.name), `${prefix}${entry.name}/`)); else found.push(prefix + entry.name);
  }
  return found.sort();
}

for (const options of [{}, { cli: true }, { sketch: 'b' }]) {
  const label = JSON.stringify(options);
  test(`a sketch directory replaced by a symlink is scanned and copied as real files ${label}`, { skip }, () => withPublished(async root => {
    await rename(join(root, 'sketches/b'), join(root, 'elsewhere')); await writeSketch(join(root, 'elsewhere'), 'B2');
    await symlink('../elsewhere', join(root, 'sketches/b'));
    const { code, output } = await scan(root, options);
    assert.equal(code, 0, output); assert.deepEqual(await catalog(root), [['a', 'A'], ['b', 'B2']]);
    assert.deepEqual(await realFiles(join(root, 'public/sketches/b')), ['index.html', 'sketch.js']);
    assert.equal(await readFile(join(root, 'public/sketches/b/sketch.js'), 'utf-8'), '// B2');
    await access(join(root, 'public/previews/b.gif'));
  }));

  test(`a sketch directory replaced by a broken symlink fails and keeps what was published ${label}`, { skip }, () => withPublished(async root => {
    await rm(join(root, 'sketches/b'), { recursive: true }); await symlink('../missing', join(root, 'sketches/b'));
    const { code, output } = await scan(root, options);
    assert.equal(code, 1, output); assert.match(output, /\bb\b.*broken symbolic link \(target not found: \.\.\/missing\)/);
    assert.deepEqual(await catalog(root), [['a', 'A'], ['b', 'B']]);
    assert.equal(await readFile(join(root, 'public/sketches/b/sketch.js'), 'utf-8'), '// B'); await access(join(root, 'public/previews/b.gif'));
  }));
}

test('a symlink to a file directly under sketches/ is ignored, like a file', { skip }, () => withPublished(async root => {
  await writeFile(join(root, 'notes.txt'), 'notes'); await symlink('../notes.txt', join(root, 'sketches/notes'));
  const { code, output } = await scan(root); assert.equal(code, 0, output); assert.deepEqual(await catalog(root), [['a', 'A'], ['b', 'B']]);
}));

test('files and directories linked from inside a sketch are copied as real files, also over a copy made before', { skip }, () => withPublished(async root => {
  await mkdir(join(root, 'shared')); await writeFile(join(root, 'shared.js'), '// shared'); await writeFile(join(root, 'shared/p.png'), 'png');
  await symlink('../../shared.js', join(root, 'sketches/a/lib.js')); await symlink('../../shared', join(root, 'sketches/a/img'));
  // 修正前の scan が残したコピー (絶対パスの symlink)
  await symlink(join(root, 'shared.js'), join(root, 'public/sketches/a/lib.js')); await symlink(join(root, 'shared'), join(root, 'public/sketches/a/img'));
  assert.equal((await scan(root)).code, 0);
  assert.deepEqual(await realFiles(join(root, 'public/sketches/a')), ['img/p.png', 'index.html', 'lib.js', 'sketch.js']);
  assert.match((await scan(root)).output, /a is up to date/);
}));

for (const [name, target] of [['itself', '.'], ['the project', '../..'], ['the published copies', '../../public/sketches']]) {
  test(`a link inside a sketch to ${name} fails instead of copying without end`, { skip, timeout: 20_000 }, () => withPublished(async root => {
    await symlink(target, join(root, 'sketches/b/loop'));
    const { code, output } = await scan(root);
    assert.equal(code, 1); assert.match(output, /loop is a symbolic link to a directory that contains it/);
    assert.deepEqual(await catalog(root), [['a', 'A'], ['b', 'B']]); assert.deepEqual(await realFiles(join(root, 'public/sketches/b')), ['index.html', 'sketch.js']);
  }));
}
