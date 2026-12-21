'use strict';
/* 防：!/spawnSync\\('php'/（两闸不得再各自猜 php，取数只走 scripts/lib/tenonrail-php-runtime.cjs）；防：!/扫=\\d+ 红=\\d+/（报告行的件数与版本必须是真读数拼装，不许写死） */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const phpRuntime = require('../../scripts/lib/tenonrail-php-runtime.cjs');

async function run() {
  const root = repoRoot();
  const gateRel = 'scripts/assert-syntax-changed.cjs';
  const scanRel = 'scripts/tenonrail-quality-scan.cjs';
  const libRel = 'scripts/lib/tenonrail-php-runtime.cjs';
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const script = path.join(root, gateRel);
  const original = require('../lib/project-cases.cjs').productCases('syntax-changed');
  const rule = path.join(root, original ? '.cursor' : '.tenonrail', 'rules', 'end-state-and-syntax.mdc');
  const book = path.join(root, 'docs', '鲁班锁-运维维护手册.md');
  pass('assert-syntax-changed.cjs exists', fs.existsSync(script));
  pass('end-state-and-syntax rule exists', fs.existsSync(rule));
  const ruleTxt = fs.existsSync(rule) ? fs.readFileSync(rule, 'utf8') : '';
  pass('rule is alwaysApply', /alwaysApply:\s*true/.test(ruleTxt));
  pass('rule requires node --check', /node --check/.test(ruleTxt));
  pass('rule requires empty-field 结束态', /字段空/.test(ruleTxt));
  if (original) {
    const bookTxt = fs.existsSync(book) ? fs.readFileSync(book, 'utf8') : '';
    pass('handbook has ㉖', /㉖/.test(bookTxt) && /写在最前 · 结束态要过空字段/.test(bookTxt));
  } else {
    pass('通用规则随仓，读取到本地语法检查入口', /assert-syntax-changed\.cjs/.test(ruleTxt));
  }
  const st = spawnSync(process.execPath, [script, '--self-test'], { encoding: 'utf8' });
  pass('assert-syntax-changed --self-test', st.status === 0);
  if (st.status !== 0) {
    lines.push(String(st.stderr || st.stdout || '').trim());
  }

  const libTxt = fs.existsSync(path.join(root, libRel)) ? fs.readFileSync(path.join(root, libRel), 'utf8') : '';
  const gateTxt = fs.existsSync(script) ? fs.readFileSync(script, 'utf8') : '';
  const scanTxt = fs.existsSync(path.join(root, scanRel)) ? fs.readFileSync(path.join(root, scanRel), 'utf8') : '';

  pass('PHPGATE 三档解析件在位，两闸共用一份', libTxt.length > 0
    && gateTxt.indexOf('tenonrail-php-runtime') >= 0 && scanTxt.indexOf('tenonrail-php-runtime') >= 0);
  pass('PHPGATE 两把套件的锁成对（同一条判据不许只写一边）',
    /tenonrail-php-runtime/.test(fs.existsSync(path.join(root, 'regression/local/quality-scan.cjs'))
      ? fs.readFileSync(path.join(root, 'regression/local/quality-scan.cjs'), 'utf8') : ''));
  const iEnv = libTxt.indexOf('TENONRAIL_PHP');
  const iShared = libTxt.indexOf("'shared-win'");
  const iPath = libTxt.indexOf("cmd: 'php'");
  pass('PHPGATE 三档顺序写死（TENONRAIL_PHP → <PHP_HOME> → PATH）',
    iEnv >= 0 && iShared > iEnv && iPath > iShared);
  pass('PHPGATE 报告行由真读数拼装', /' 扫=' \+ scanned/.test(libTxt)
    && /reportLine\(/.test(gateTxt) && /reportLine\(/.test(scanTxt));
  pass('PHPGATE 两闸都认 TENONRAIL_SHIP_STRICT', /TENONRAIL_SHIP_STRICT/.test(gateTxt) && /TENONRAIL_SHIP_STRICT/.test(scanTxt));

  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-phpgate-'));
  /* 2026-11-14：os.tmpdir() 不保证「非 git 仓」（实测宿主把 TMPDIR 设到 <LOCAL_ENV_HOME>\.cache\tmp，
     那是甲项目仓内）。沙箱里 assert-syntax-changed 的 git diff HEAD 会向上穿透到那个仓，
     把他仓在途 PHP 改动算进「扫=N」，于是「扫=1 红=0」随环境漂移必红。
     给子进程 GIT_DIR 指向沙箱内不存在的 gitdir ⇒ git 立刻判非仓库、stdout 空，
     读数只关于显式喂进去的那一个文件。反向验证见本件末尾。 */
  const gitOff = path.join(sandbox, '.git-off');
  fs.mkdirSync(path.join(sandbox, 'scripts', 'lib'), { recursive: true });
  require('../lib/fixture-tree.cjs').copyRuntime(root,sandbox,['scripts/assert-syntax-changed.cjs']);
  fs.writeFileSync(path.join(sandbox, 'broken.php'), "<?php\nfunction x( {\n", 'utf8');
  fs.writeFileSync(path.join(sandbox, 'good.php'), "<?php\n$x = 1;\n", 'utf8');
  const bogus = path.join(sandbox, 'definitely-no-here', 'php.exe');
  const senv = Object.assign({}, process.env, { TENONRAIL_PHP: bogus, TENONRAIL_NO_SHARED_PHP: '1', GIT_DIR: gitOff });
  const strictMissing = spawnSync(process.execPath, [path.join(sandbox, 'scripts', 'assert-syntax-changed.cjs'), '--strict', 'broken.php'],
    { encoding: 'utf8', cwd: sandbox, env: senv });
  pass('PHPGATE 反跑：三档全空＋strict ⇒ exit 2（缺运行时＝没跑，不再当过）',
    strictMissing.status === 2 && /no-php/.test(String(strictMissing.stderr || '') + String(strictMissing.stdout || '')));
  const normalMissing = spawnSync(process.execPath, [path.join(sandbox, 'scripts', 'assert-syntax-changed.cjs'), 'broken.php'],
    { encoding: 'utf8', cwd: sandbox, env: senv });
  pass('PHPGATE 反跑：普通模式只 WARN＋退出码不变，报告行写 missing',
    normalMissing.status === 0 && /\[WARN\] no-php/.test(String(normalMissing.stdout || ''))
      && /php=missing\(/.test(String(normalMissing.stdout || '')));
  const ctx = phpRuntime.resolve(root);
  /* 2026-11-12：这两条「真跑」原先指向**仓库里**的脚本、cwd=仓库根，于是它顺带 git diff
     出本轮所有改动 PHP —— 只要本轮改过 PHP，「扫=1 红=0」就必红（实测扫=5）。
     判的是仓面不是脚本行为。改成跑沙箱内那份副本，只喂进去的那一个文件。
     2026-11-14 补：光靠 cwd=沙箱不够（TMPDIR 可能落在别的 git 仓里），必须再带 GIT_DIR。 */
  const sandboxScript = path.join(sandbox, 'scripts', 'assert-syntax-changed.cjs');
  const liveEnv = Object.assign({}, process.env, { TENONRAIL_PHP: ctx.cmd, GIT_DIR: gitOff });
  if (ctx.ok) {
    const liveBad = spawnSync(process.execPath, [sandboxScript, path.join(sandbox, 'broken.php')],
      { encoding: 'utf8', cwd: sandbox, env: liveEnv });
    pass('PHPGATE 有运行时：坏 PHP 必红且红数取真跑',
      liveBad.status === 1 && /红=1/.test(String(liveBad.stdout || '') + String(liveBad.stderr || '')));
    const liveGood = spawnSync(process.execPath, [sandboxScript, path.join(sandbox, 'good.php')],
      { encoding: 'utf8', cwd: sandbox, env: liveEnv });
    const goodOut = String(liveGood.stdout || '') + String(liveGood.stderr || '');
    pass('PHPGATE 有运行时：件数随真扫走（扫=1 红=0）',
      liveGood.status === 0 && /扫=1 红=0/.test(String(liveGood.stdout || '')));
    if (liveGood.status !== 0 || !/扫=1 红=0/.test(String(liveGood.stdout || ''))) {
      lines.push('  诊断 liveGood status=' + liveGood.status + ' :: ' + goodOut.replace(/\s+/g, ' ').slice(0, 400));
    }
    /* 反向验证（2026-11-14）：不靠宿主 TMPDIR，主动把沙箱造成「确在 git 仓内」——
       init 一个最小仓、提交 good.php 再改它，git diff HEAD 就会多出一件 PHP。
       不给 GIT_DIR 时件数必被污染（扫=2），证明这层隔离真在做事、去掉即红。
       修红类：counterproof-env-precondition —— 本件是该类的判据件（前置不成立时显式跳过，不冒充隔离失效）。 */
    const gitRun = function (args) {
      return spawnSync('git', args, { encoding: 'utf8', cwd: sandbox, windowsHide: true });
    };
    const ident = ['-c', 'user.email=probe@local', '-c', 'user.name=probe',
      '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath='];
    const init = gitRun(['init', '-q']);
    if (init.status === 0) {
      gitRun(ident.concat(['add', 'good.php']));
      const commit = gitRun(ident.concat(['commit', '-q', '-m', 'base', '--no-gpg-sign']));
      /* 2026-11-25（发版 apk_build 里连停两轮）：沙箱里 git 基线没造出来时（add/commit 失败、
         hooks 或签名档拦），扫描器会退成「扫=1」——那不是隔离失效，是**前置没成立**。
         判据分两态：基线不在 ⇒ 显式跳过并写明（不冒充红）；基线在而扫=1 ⇒ 真红。 */
      const headOk = gitRun(['rev-parse', 'HEAD']).status === 0;
      if (!headOk || commit.status !== 0) {
        lines.push('[WARN] 反向验证前置不成立（沙箱 git 基线造不出：commit exit=' + commit.status
          + '）⇒ 本环境跳过，不判隔离失效；基线在时必须红');
      } else {
        fs.writeFileSync(path.join(sandbox, 'good.php'), "<?php\n$x = 2;\n", 'utf8');
        const leak = spawnSync(process.execPath, [sandboxScript, path.join(sandbox, 'good.php')],
          { encoding: 'utf8', cwd: sandbox, env: Object.assign({}, process.env, { TENONRAIL_PHP: ctx.cmd }) });
        const leakOut = String(leak.stdout || '');
        pass('反向验证：去掉 GIT_DIR 隔离且沙箱确在 git 仓内 ⇒ 件数被污染、扫=1 判据必红',
          !/扫=1 红=0/.test(leakOut) && /扫=2 红=0/.test(leakOut));
      }
    } else {
      lines.push('[WARN] 沙箱连 git init 都起不来（exit=' + init.status + '）⇒ 本环境跳过反向验证');
    }
  } else {
    pass('PHPGATE 本机没运行时：strict 判没跑已验，报告行写 missing', strictMissing.status === 2
      && /php=missing\(/.test(String(normalMissing.stdout || '')));
    pass('PHPGATE 本机没运行时：绝不把没跑写成扫过', /扫=0/.test(String(normalMissing.stdout || '')));
  }
  try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch (eClean) { lines.push('[WARN] 沙箱没清掉：' + eClean.message); }

  const selfTxt = fs.readFileSync(__filename, 'utf8');
  pass('防：沙箱真跑必带 GIT_DIR 隔离（去掉即回到穿透他仓、件数被污染的老路）',
    (selfTxt.match(/GIT_DIR:\s*gitOff/g) || []).length >= 2
      && (selfTxt.match(/env:\s*liveEnv/g) || []).length >= 2);

  pass('L2 禁 ENOENT 静默放行回潮（两闸不得再自己 spawnSync php）',
    !/spawnSync\('php'/.test(gateTxt) && !/spawnSync\('php'/.test(scanTxt) && !/ENOENT'\) return true;/.test(scanTxt));
  pass('L2 禁把版本或件数写死在报告里',
    !/php=PHP \d/.test(gateTxt + scanTxt + libTxt) && !/扫=\d+ 红=\d+/.test(gateTxt + scanTxt + libTxt));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/syntax-changed', run };
