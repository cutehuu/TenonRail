'use strict';
/* 完美 3 刀 3-4：单测接进全量 local 闸（此前 203 条只能手工跑） */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

function listUnitFiles(root) {
  const dir = path.join(root, 'regression', 'unit');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(function (f) {
    return /\.test\.cjs$/.test(f);
  }).sort().map(function (f) {
    return 'regression/unit/' + f;
  });
}

function parseCounts(text) {
  const src = String(text || '');
  function pick(label) {
    const re = new RegExp('(?:ℹ|#)\\s*' + label + '\\s+(\\d+)');
    const m = re.exec(src);
    return m ? Number(m[1]) : null;
  }
  return { tests: pick('tests'), pass: pick('pass'), fail: pick('fail') };
}

function judgeUnitRun(exitCode, text) {
  const c = parseCounts(text);
  if (c.tests === null || c.pass === null || c.fail === null) {
    return { ok: false, reason: '输出里读不到 tests/pass/fail 计数（不许无输出判绿）', counts: c };
  }
  if (exitCode !== 0) {
    return { ok: false, reason: '退出码 ' + exitCode, counts: c };
  }
  if (c.fail !== 0) {
    return { ok: false, reason: 'fail=' + c.fail, counts: c };
  }
  if (c.pass !== c.tests) {
    return { ok: false, reason: 'pass(' + c.pass + ')≠tests(' + c.tests + ')', counts: c };
  }
  return { ok: true, reason: 'tests=' + c.tests, counts: c };
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const root = repoRoot();
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  const reg = fs.readFileSync(path.join(root, 'regression', 'run.cjs'), 'utf8');
  const files = listUnitFiles(root);
  if (!require('../lib/project-cases.cjs').productCases('unit-tests'))
    lines.push('[INFO] 产品实物用例不适用（歌词、诗词、版本清单与项目契约），继续执行全部文件的通用用例');
  const shapeSrc = fs.readFileSync(path.join(root, 'regression', 'unit', 'plan-review-diff.test.cjs'), 'utf8');
  // 防：!/fails.length/ —— 裸 @@ 用例的 assert 须留在本回调内，不得再错位到文件尾
  pass("L2 单测结构：assert.strictEqual(fails.length, 1) 在 B 内、test('checkReviewBlocks 两支都成立且与 exact 侧同一枚判据、核心措辞同形' 回顶层",
    /const fails = rd\.checkReviewBlocks[\s\S]{0,400}assert\.strictEqual\(fails\.length, 1\)[\s\S]{0,220}\}\);/.test(shapeSrc)
      && shapeSrc.indexOf("test('checkReviewBlocks 两支都成立且与 exact 侧同一枚判据、核心措辞同形'") >= 0);

  pass('S1 单测文件至少 13 件（防 glob 空跑）', files.length >= 13);
  pass('S1 本套件已注册进 run.cjs', reg.indexOf("require('./local/unit-tests.cjs')") >= 0);

  const args = ['--test'].concat(files);
  const res = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
    /* 25s 是单跑实测（约 5s）的五倍，但发版链里它排在 595 把套件与 quality-scan --all 之后，
       机器负载高时会被判超时 ⇒ status=null ⇒ 假红（2026-11-17 发版实测一次）。
       超时是环境问题、不是单测坏了，给足 60s；真坏由 fail>0 / exit≠0 抓。 */
    timeout: 60000,
    maxBuffer: 64 * 1024 * 1024
  });
  const out = String(res.stdout || '') + String(res.stderr || '');
  const verdict = judgeUnitRun(res.status, out);

  pass('S2 单测裸跑全绿（tests=pass, fail=0, exit=0）', verdict.ok);
  if (verdict.ok) {
    const c = verdict.counts;
    pass('S2 实跑条数 ≥ 文件数（每件至少 1 条）', c.tests >= files.length);
    if (c.tests < files.length) {
      lines.push('[INFO] tests=' + c.tests + ' files=' + files.length);
    }
    lines.push('[INFO] 单测实跑 ' + c.tests + '/' + c.tests + '（' + files.length + ' 文件）');
  } else {
    lines.push('[INFO] 失败原因：' + verdict.reason);
    const tail = out.split('\n').filter(function (l) { return /✖|not ok|ℹ fail/.test(l); }).slice(-5);
    tail.forEach(function (l) { lines.push('[INFO] ' + l.trim()); });
  }

  /* 负向夹具：判据必须对坏输入报红，不许空转 */
  const goodOut = 'ℹ tests 5\nℹ pass 5\nℹ fail 0';
  const badOut = 'ℹ tests 5\nℹ pass 4\nℹ fail 1';
  pass('N1 退出码非 0 必红', judgeUnitRun(1, goodOut).ok === false);
  pass('N2 fail>0 必红', judgeUnitRun(0, badOut).ok === false);
  pass('N3 无输出不许判绿', judgeUnitRun(0, '').ok === false);
  pass('N4 pass≠tests 必红', judgeUnitRun(0, 'ℹ tests 5\nℹ pass 3\nℹ fail 0').ok === false);

  /* 反锁：不得过滤/排除用例，不得跳过单测入口 */
  pass('!/ 本套件不得把任何单测文件排除在外 exclude = [', !/exclude\s*=\s*\[[^\]]*\.test\.cjs/.test(selfSrc));
  pass('!/ 不得靠 --test-name-pattern / --test-only 过滤用例', !/['"]\s*--(?:test-name-pattern|test-only)\s*['"]/.test(selfSrc));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/unit-tests', run: run, judgeUnitRun: judgeUnitRun, parseCounts: parseCounts };
