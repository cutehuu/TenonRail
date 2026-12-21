'use strict';
/**
 * 判据：文档归集器（2026-11-26 文档管家第二零件）
 * 钉住：①三源取证不靠单一字面；②双证才判 closure（防"改状态换放行"）；
 *       ③套件不在盘不得喂假证据恒绿（变异自证）；④状态纠错只改状态行、先落证据账。
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const c = require(path.join(ROOT, 'scripts', 'tenonrail-docs-closure.cjs'));

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  pass('无参 usage 含三段与安全线（无参不执行）', /--check/.test(c.usage())
    && /--apply/.test(c.usage()) && /无参不执行/.test(c.usage()));
  pass('自检全绿', c.selfCheck().ok === true);
  pass('正文完工自证认真句、不认否定句',
    c.bodyClosure('认领已离开，claim 为 true，四盏全绿').length >= 2
    && c.bodyClosure('未开刀，未齐，不许当它已经绿').length === 0);
  pass('正文自认废弃可检测（stale 自证）',
    c.bodyAbandoned('认领套件还没有：player-zone 未立') === true
    && c.bodyAbandoned('认领已离开，套件在盘') === false);
  pass('分格表只认 knife 行套件（hold 停点格不算落地）', (function () {
    const s = c.namedSuites('## 分格表\n| 格 | 类型 | 稿 | 套件 | 删页 |\n'
      + '| A | knife | d | home-zone | | |\n| B | hold | e | fake-zone | | |\n');
    return s.length === 1 && s[0] === 'home-zone';
  })());
  pass('L1 双证才判 closure：单有正文自证不判（真禁形）', (function () {
    const only = c.judge('x', '状态：未开刀\n已销账，完工判据有现网证据');
    const src = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-docs-closure.cjs'), 'utf8');
    /* 真禁形：判 closure 的条件必须同时含 body 与套件源，不许写成只判 body 的旁路。 */
    return only.verdict === 'live' && /body\.length\s*&&\s*\(/.test(src)
      && !/return \{ verdict: 'closure'[^\n]*body\.length\s*&&\s*!/.test(src);
  })());
  pass('L2 套件名不在盘不得判 closure（真禁形）', (function () {
    const fake = c.judge('x', '## 分格表\n| 格 | 类型 | 稿 | 套件 | 删页 |\n'
      + '| A | knife | d | no-such-zone-abc | | |\n状态：未开刀\n已销账');
    const src = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-docs-closure.cjs'), 'utf8');
    /* 真禁形：suiteOnDisk 必须真查文件系统，不许恒返回 true。 */
    return fake.verdict === 'live' && /fs\.existsSync\(path\.join\(ROOT, 'regression', 'local', suite \+ '\.cjs'\)\)/.test(src)
      && !/function suiteOnDisk\([^)]*\)\s*\{\s*return true/.test(src);
  })());
  pass('状态纠错只改文首状态行、正文一字不动', (function () {
    const src = '状态：未开刀\n体裁：总图纸\n正文不改';
    const out = c.correctStatus(src, 'closure', '');
    return /^状态：已收口/m.test(out) && /正文不改/.test(out) && /体裁：总图纸/.test(out);
  })());
  // 一组输入只改变套件证据，直接复核正式判定函数，不依赖历史方案文件。
  const table = name => '## 分格表\n| 格 | 类型 | 稿 | 套件 | 删页 |\n'
    + '| A | knife | d | ' + name + ' | | |\n';
  const complete = '状态：未开刀\n已销账，完工判据有现网证据\n';
  const missing = 'unregistered-example-zone';
  const done = c.judge('已完工', complete + table('playback-zone'));
  pass('完工声明与实物相符才收口', done.verdict === 'closure'
    && done.target === '历史方案' && /playback-zone/.test(done.evidence.join(' ')));
  const old = '状态：未开刀\n认领套件还没有，原套件未立，由 playback-zone 承接\n';
  const stale = c.judge('旧分格', old + table(missing));
  pass('原套件未立且承接实物存在才判过时', stale.verdict === 'stale'
    && /playback-zone/.test(stale.reason)
    && c.judge('无承接', old.replace('playback-zone',missing) + table(missing)).verdict === 'live');
  const current = c.judge('进行中', '状态：已开刀\n仅完成首格\n' + table('home-zone'));
  pass('已有套件而工作未完时保持现状', current.verdict === 'live' && !current.target);
  pass('换成不存在的套件后同一完工声明不能收口',
    c.judge('同一份', complete + table('home-zone')).verdict === 'closure'
    && c.judge('同一份', complete + table(missing)).verdict === 'live');
  return { name: 'local/docs-closure', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/docs-closure', run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
