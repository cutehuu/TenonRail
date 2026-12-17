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
  /* 2026-11-26 归位后锚跟随：8 份图纸已从 docs 根搬进 docs/历史方案/，
     判据不能再只读根路径（裸锚失效），两处都认——未归位/已归位都能复核。 */
  function readPlan(name) {
    const live = path.join(ROOT, 'docs', name);
    const hist = path.join(ROOT, 'docs/历史方案', name);
    const p = fs.existsSync(live) ? live : hist;
    return fs.readFileSync(p, 'utf8');
  }
  pass('真样本：收口总图纸判 closure（正文自证+playback-zone 在盘）', (function () {
    const j = c.judge('x', readPlan('02-在途-鲁班锁-收口总图纸-2026-11-19.md'));
    return j.verdict === 'closure' && /playback-zone/.test(j.evidence.join(' '));
  })());
  pass('真样本：播放图纸判 stale（player-zone 未立、被取代）', (function () {
    const j = c.judge('x', readPlan('02-在途-鲁班锁-播放特区总图纸-2026-11-19.md'));
    return j.verdict === 'stale' && /playback-zone/.test(j.reason);
  })());
  pass('真样本：在推进的快稿判 live（状态已开刀不动）', (function () {
    const rows = c.check();
    const r = rows.filter(function (x) { return /Android10开屏主题/.test(x.name); })[0];
    return !!r && r.verdict === 'live';
  })());
  /* 变异自证：把在盘套件名换成假的，同一份真文档从 closure 掉到 live（非恒绿）。 */
  pass('变异自证：真文档喂假套件则降级 live', (function () {
    const src = readPlan('02-在途-鲁班锁-首页特区总图纸-2026-11-18.md');
    const yes = c.judge('x', src);
    const no = c.judge('x', src.replace(/home-zone/g, 'no-such-zone-xyz'));
    return yes.verdict === 'closure' && no.verdict === 'live';
  })());
  return { name: 'local/docs-closure', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/docs-closure', run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
