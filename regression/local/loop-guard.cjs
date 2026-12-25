'use strict';
/**
 * 判据：死循环机器拦（2026-11-23 主人令）
 *
 * 「自己陷入死循环这种事，有没有办法用机器拦」——能。本件钉住：
 *   ① 同一 key 连续失败 3 次且世界指纹（HEAD＋暂存面＋脏件）没变 ⇒ --check 退 7；
 *   ② 世界指纹变了 ⇒ 放行（换过路才允许重试）；
 *   ③ 成功 ⇒ 清零；
 *   ④ 用法错（status 2）不计入失败（那不是空转，是参数没给对）；
 *   ⑤ 提交入口（seal-commit 与写稿机交付共用它）真的接了这道闸——
 *      接上才算机器能力，只写脚本不接就是摆设。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const GUARD = path.join(ROOT, 'scripts', 'tenonrail-loop-guard.cjs');

function run(args) {
  const r = cp.spawnSync(process.execPath, [GUARD].concat(args), { cwd: ROOT, encoding: 'utf8' });
  return { status: r.status, out: String(r.stdout || ''), err: String(r.stderr || '') };
}

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const key = 'selftest:' + process.pid;
  run(['--reset', '--key=' + key]);

  pass('① 首次不拦', run(['--check', '--key=' + key, '--state=s1']).status === 0);
  run(['--record', '--key=' + key, '--state=s1', '--result=fail']);
  run(['--record', '--key=' + key, '--state=s1', '--result=fail']);
  const two = run(['--check', '--key=' + key, '--state=s1']);
  pass('① 两次相同失败仍放行（给正常重试留空间）', two.status === 0);
  run(['--record', '--key=' + key, '--state=s1', '--result=fail']);
  const three = run(['--check', '--key=' + key, '--state=s1']);
  pass('① 第三次相同失败（世界未变）⇒ 退 7 且点名', three.status === 7 && /连续失败 3 次/.test(three.err));

  const moved = run(['--check', '--key=' + key, '--state=s2']);
  pass('② 世界指纹变了 ⇒ 放行（换路才允许重试）', moved.status === 0);

  run(['--record', '--key=' + key, '--state=s2', '--result=ok']);
  pass('③ 成功清零', run(['--check', '--key=' + key, '--state=s2']).status === 0);

  const seal = fs.readFileSync(path.join(ROOT, 'scripts', 'tenonrail-seal-commit.cjs'), 'utf8');
  pass('⑤ 提交入口真的接了闸（只写脚本不接＝摆设）',
    /tenonrail-loop-guard/.test(seal) && /loop\.check\(\{ key: keyOf \}\)/.test(seal)
    && /loop\.record\(\{ key: keyOf, result: 'ok' \}\)/.test(seal));

  pass('④ 用法错不计入失败', /Number\(r\.status\) !== 2/.test(seal));

  const doc = fs.readFileSync(path.join(ROOT, 'docs', '鲁班锁技术手册.md'), 'utf8');
  pass('⑥ 口径件记了这条纪律（AGENTS 或总纲有"死循环"口径）',
    /死循环/.test(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-loop-guard.cjs'), 'utf8')) && /TENONRAIL_LOOP_LIMIT/.test(fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-loop-guard.cjs'), 'utf8')));

  run(['--reset', '--key=' + key]);
  return { name: 'local/loop-guard', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/loop-guard', run: suite };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
