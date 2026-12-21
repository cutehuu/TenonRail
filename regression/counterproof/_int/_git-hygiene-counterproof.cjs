#!/usr/bin/env node
'use strict';
/**
 * GIT-HYGIENE 独立反证（2026-11-11 存量债清零，第三件）
 *   node docs/wip/_int/_git-hygiene-counterproof.cjs
 *
 * 反的是「幻影脏件」这一整类误判：
 *   病灶＝core.autocrlf 让索引记的 size 与工作区不同，内容其实逐字节相同，
 *   于是 git status 报 M、git diff 报空、update-index --refresh 也刷不掉。
 * 在独立临时 Git 仓执行工具，覆盖真实命令、工作区和索引，不修改发版冻结树。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const TOOL = 'scripts/tenonrail-git-hygiene.cjs';
const read = function (rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); };
const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-hygiene-counterproof-'));
const fixture = 'probe.txt';
const fixtureEnv = { ...process.env };
for (const key of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete fixtureEnv[key];
function git(args) {
  const result = cp.spawnSync('git', args, { cwd: fixtureRoot, env: fixtureEnv, encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) throw Error((result.stderr || result.error?.message || 'git failed').trim());
  return result.stdout;
}

let total = 0, bad = 0;
function ok(name, cond, detail) {
  total++;
  if (cond) console.log('[OK] ' + name);
  else { bad++; console.log('[FAIL] ' + name + (detail ? ' ⇒ ' + String(detail).slice(0, 260) : '')); }
}
function run(args) {
  /* 2026-12-10：--fix-phantom --json 输出约 1.4MB，默认 maxBuffer=1MB 会截断 ⇒ JSON.parse 失败、G6 假红。 */
  return cp.spawnSync(process.execPath, [TOOL].concat(args || []), { cwd: fixtureRoot, env: fixtureEnv, encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024 });
}

try {
  const realTool = path.join(fixtureRoot, TOOL);
  const modules = require('../../lib/fixture-tree.cjs').copyRuntime(ROOT,fixtureRoot,[TOOL]);
  const abs = path.join(fixtureRoot, fixture);
  const bytes = 'hygiene fixture\r\n';
  fs.writeFileSync(abs, bytes);
  git(['init', '-q']);
  git(['config', 'core.autocrlf', 'true']);
  git(['add', '--', fixture, ...modules]);
  git(['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'core.hooksPath=' + path.join(fixtureRoot, 'no-hooks'), 'commit', '-qm', 'baseline']);
  const tool = require(realTool);
  const c0 = tool.classify();
  ok('G1 干净夹具无幻影脏件', c0.phantom.length === 0, JSON.stringify(c0.phantom));

  fs.appendFileSync(abs, 'real change\r\n');
  fs.writeFileSync(path.join(fixtureRoot, 'untracked.txt'), 'new file');
  const c1 = tool.classify();
  const count = c1.phantom.length + c1.real.length + c1.untracked.length + c1.unknown.length;
  ok('G2 四桶覆盖全部 Git 状态，含一件真改和一件未跟踪', count === tool.statusEntries().length
    && c1.untracked.includes('untracked.txt'));
  const before = c1.real.some(row => row.path === fixture);
  fs.writeFileSync(abs, bytes);
  const after = tool.classify().real.some(row => row.path === fixture);
  ok('G3 追加内容认成真实改动，原样恢复不再报真实改动', before && !after);
  ok('G4 内容恢复且暂存面从未改变', git(['diff', '--', fixture]) === ''
    && git(['diff', '--cached', '--name-only']) === '' && fs.readFileSync(abs, 'utf8') === bytes);

  const chk = run(['--check']);
  ok('G5 --check 对干净校验路径成功', chk.status === 0, 'exit=' + chk.status);
  const fix0 = run(['--fix-phantom', '--json']);
  let fixed = null;
  try { fixed = JSON.parse(String(fix0.stdout || '{}')); } catch {}
  ok('G6 --fix-phantom 对干净校验路径幂等', fix0.status === 0 && fixed?.fix?.fixed === 0
    && fixed?.staged?.length === 0 && git(['diff', '--cached', '--name-only']) === '', fix0.stderr);

  /* G7 安全边界：工具里不许出现「删文件／改历史」的动作 */
  const src = read(TOOL);
  ok('G7 工具不删除、不 checkout、不 reset（只 add 刷 stat；判据走 git diff --quiet）',
    src.indexOf('checkout') < 0 && src.indexOf('reset') < 0 && src.indexOf('unlink') < 0
    && src.indexOf('--fix-phantom') >= 0);

  /* G8 根因锁：这套判据已进本地套件（拆了就等于让幻影回来） */
  const suite = read('regression/local/ship-ready.cjs');
  ok('G8 本地套件 R23 钉住体检机器（--check/--fix-phantom 双面）',
    suite.indexOf('R23') >= 0 && suite.indexOf('tenonrail-git-hygiene.cjs') >= 0);
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}
console.log('[反证] ' + (bad === 0 ? '全部通过' : bad + ' 条失败') + '／共 ' + total + ' 条');
process.exit(bad === 0 ? 0 : 1);
