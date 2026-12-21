'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/SHELL_BITS = \[\]/（判据1名单不许写成空数组）；防：!/warns\.push\('判据2/（判据2不许降成只警）；防：!/oddBacktick\(text\)\)\s*warns\.push\(/ 与 !/if \(inn\) warns\.push\(/（分支锚两枚，119D 只认这两枚里不含中文的那种形） */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');
const { repoRoot } = require('../lib/repo-root.cjs');
const wg = require('../../scripts/tenonrail-write-guard.cjs');
const tool = require('../../scripts/tenonrail-knife-postflight.cjs');

const BT = String.fromCharCode(96);
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
/* 2026-12-10 主人令（历史改写容错）：仓库历史被改写过，94211f58 / 1e9baafc 已不在库；
   旧实现直接 execFileSync 抛错 ⇒ 整把套件 uncaught 红。改为「在则验、库无则跳过并注明」。 */
function show(rev) {
  try { return cp.execFileSync('git', ['show', '-s', '--format=%B', rev], { cwd: repoRoot(), encoding: 'utf8' }); }
  catch (e) { return ''; }
}
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const guardSrc = read('scripts/tenonrail-write-guard.cjs');
  const postSrc = read('scripts/tenonrail-knife-postflight.cjs');
  const gateSrc = read('scripts/tenonrail-plan-gate.cjs');
  const runSrc = read('regression/run.cjs');
  const real = show('94211f58');
  const fix = show('1e9baafc');
  const jReal = wg.judge(real);
  const jFix = wg.judge(fix);
  pass('WG1 94211f58 现跑：526 字、反引号 0、判据1点名 ls: cannot access（库无此提交则跳过）',
    !real || (real.length === 526 && wg.backtickCount(real) === 0
      && jReal.reds.some(function (l) { return l.indexOf('判据1') === 0 && l.indexOf('ls: cannot access') >= 0; })));
  pass('WG2 1e9baafc 现跑全绿（完整「」回声不算残片，反引号成对；库无此提交则跳过）',
    !fix || (jFix.reds.length === 0 && jFix.warns.length === 0 && wg.backtickCount(fix) % 2 === 0));
  pass('WG3 奇数反引号走判据2且是红不是警',
    wg.judge('hello ' + BT + ' world').reds.some(function (l) { return l.indexOf('判据2') === 0; })
      && wg.judge('hello ' + BT + ' world').warns.length === 0);
  const inline = 'git commit -m "see ' + BT + 'docs/a' + BT + ' end"';
  pass('WG4 内联 git commit -m 引号串里有反引号走判据3并点名 git commit -F',
    wg.judge(inline).reds.some(function (l) { return l.indexOf('判据3') === 0 && l.indexOf('git commit -F') >= 0; }));
  const wide = 'git commit -m \uFF02see \uFF40docs/a\uFF40 end\uFF02';
  const esc = 'git commit -m "see \\' + BT + 'docs/a\\' + BT + '"';
  pass('WG5 全角引号与转义反引号绕过形仍红',
    wg.judge(wide).reds.some(function (l) { return l.indexOf('判据3') === 0; })
      && wg.judge(esc).reds.some(function (l) { return l.indexOf('判据3') === 0; }));
  pass('WG6 完整「」里的回声不升红；带省略号的逐字「」仍红',
    wg.judge('回声「rm: cannot remove x: No such file or directory」').reds.length === 0
      && wg.judge('逐字「ls: cannot access ... No such file」').reds.some(function (l) { return l.indexOf('ls: cannot access') >= 0; }));
  pass('防：!/SHELL_BITS = \\[\\]/ 判据1名单不许写成空数组或恒不命中',
    wg.SHELL_BITS.length === 6 && guardSrc.indexOf('SHELL_BITS = []') < 0
      && guardSrc.indexOf("'ls: cannot access'") >= 0
      && guardSrc.indexOf("'No such file or directory'") >= 0
      && guardSrc.indexOf("'command not found'") >= 0
      && guardSrc.indexOf("'bash: '") >= 0
      && guardSrc.indexOf("'syntax error'") >= 0
      && guardSrc.indexOf("'Permission denied'") >= 0);
  pass('防：!/warns\\.push\\(\'判据2/ 判据2不许降成只警',
    guardSrc.indexOf("warns.push('判据2") < 0 && guardSrc.indexOf("reds.push('判据2") >= 0);
  const sig = postSrc.indexOf('function signLocks(planRel, md, released, evidence, deps, shas) {');
  const body = postSrc.slice(sig, postSrc.indexOf('function writeOne', sig));
  pass('WG7 签锁前先问守卫，且问在 writeFileSync 之前（同一函数，不另开判定枝）',
    body.indexOf('blockSign') >= 0 && body.indexOf('blockSign') < body.indexOf('fs.writeFileSync'));
  const gateAt = gateSrc.indexOf('writeGuard.inlineFails(md)');
  const failAt = gateSrc.indexOf('if (fails.length) fail(two.door2Fails(fails));');
  pass('WG8 --check 在消费台账之后、失败退出之前跑判据3',
    gateAt >= 0 && failAt > gateAt);
  pass('WG9 run.cjs 显式注册本套件（--add 不代注册）',
    runSrc.indexOf("require('./local/write-guard.cjs')") >= 0);
  const fence = String.fromCharCode(96) + String.fromCharCode(96) + String.fromCharCode(96);
  const fenced = '前文\n' + fence + '\ngit commit -m "see ' + BT + 'x"\n' + fence + '\n后文';
  pass('WG10 三反引号围栏里的例句不把自己咬死；围栏外的同形仍红',
    wg.inlineFails(fenced).length === 0
      && wg.inlineFails('前文 git commit -m "see ' + BT + 'x" 后文').length === 1);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wg-'));
  try {
    const md = '开刀父提交 = HEAD：' + 'a'.repeat(40) + '\n';
    const deps = { root: tmp, run: function () { return { status: 0, stdout: real + '\x1e' }; } };
    /* 2026-12-10：signLocks 会往 rel 同目录写 x-gap3.lock；先建目录，
       否则在 TMP 指向工作区内的环境下 ENOENT（本机 TEMP=<PROJECT_HOME>/.tmp）。 */
    const dir = path.join(tmp, 'docs', 'wip');
    fs.mkdirSync(dir, { recursive: true });
    const why = tool.signLocks('docs/wip/x.md', md, [], 'e', deps, []);
    const locks = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    pass('WG11 含残片的提交正文喂进 signLocks：gap3 与 check3 都不签（库无原提交则跳过）',
      !real || (String(why).indexOf('ls: cannot access') >= 0 && locks.length === 0));
    const empty = wg.blockSign(md, { run: function () { return { status: 0, stdout: '' }; } });
    pass('WG12 开刀父到 HEAD 还没有刀笔时是绿', empty === '');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  pass('L2 判据1名单不许空', !/SHELL_BITS = \[\]/.test(guardSrc));
  pass('L2 判据2不许进 warns', !/warns\.push\('判据2/.test(guardSrc));
  pass('L2 判据2不许降成只警（分支锚＝oddBacktick 那一枝只能进 reds）', !/oddBacktick\(text\)\)\s*warns\.push\(/.test(guardSrc));
  pass('L2 判据3不许降成只警（分支锚＝inn 那一枝只能进 reds）', !/if \(inn\) warns\.push\(/.test(guardSrc));
  // 防：!/SHELL_BITS = []/
  // 防：!/warns.push('判据2/
  const promote = read('content/js/tenonrailReleasePromote.js');
  pass('WG13 产品行仍在，这把刀不改它', promote.indexOf("var path = 'api/release-promote.php';") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/write-guard', run: run };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
