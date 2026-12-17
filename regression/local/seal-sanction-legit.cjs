#!/usr/bin/env node
'use strict';
/* tenonrail:suite-machine seed=2026-12-12T20:25:25.426Z */
/**
 * seal-sanction-legit —— 收口红自修 LEGIT 只认合法联动登记件：新旧两版手册名都要认，产品件混入必拒。
 * 防的是 12-10 手册改名后 self-check 长期 FAIL 无人知、以及补白名单把产品件放进来。
 *
 * 来历：收口红自修LEGIT正则认新旧手册名且产品件混入必拒防改名漏修
 *
 * 收尾：node scripts\/tenonrail-suite-machine.cjs --check seal-sanction-legit\n */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();

function read(rel) {
  const p = path.join(ROOT, String(rel).replace(/\\/g, path.sep));
  if (!fs.existsSync(p)) return null;   /* 读不到返回 null，交判据自己判红 */
  return fs.readFileSync(p, 'utf8');
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  /* ── 断言 1：LEGIT 正则与 tenonrail-commit 白名单同源，新旧手册名都认 ──
     现网锚：scripts/lib/tenonrail-seal-sanction-fix.cjs:26 `{ re: /docs\/(?:鲁班锁|鲁班锁-架构机)技术手册-.../ }`
     参照：scripts/tenonrail-commit.cjs:33 AUTO_REGISTERED_BY_HOOK 两份命名都认。 */
  const sanctionSrc = read('scripts/lib/tenonrail-seal-sanction-fix.cjs');
  const commitSrc = read('scripts/tenonrail-commit.cjs');
  pass('读得到收口红自修件与提交白名单源', !!sanctionSrc && !!commitSrc);
  pass('LEGIT 正则认新名「鲁班锁技术手册」', /鲁班锁\|鲁班锁-架构机/.test(sanctionSrc || '')
    && /鲁班锁技术手册/.test(sanctionSrc || ''));
  pass('LEGIT 正则仍认旧名「鲁班锁-架构机技术手册」', /鲁班锁-架构机/.test(sanctionSrc || ''));
  pass('提交白名单源仍两份命名都认（同源不漂移）',
    commitSrc.includes('鲁班锁技术手册-')
    && commitSrc.includes('鲁班锁-架构机技术手册-')
    && /AUTO_REGISTERED_BY_HOOK/.test(commitSrc || ''));

  /* ── 断言 2：行为验——真调 classify，新旧手册合法、产品件混入必拒 ──
     现网锚：scripts/lib/tenonrail-seal-sanction-fix.cjs:28 function classify() */
  let fix;
  try { fix = require('../../scripts/lib/tenonrail-seal-sanction-fix.cjs'); } catch (e) { fix = null; }
  pass('可加载收口红自修件并导出 classify', !!fix && typeof fix.classify === 'function');
  if (fix && typeof fix.classify === 'function') {
    const cNew = fix.classify('点名之外：docs/鲁班锁技术手册-2026-12-09.md');
    const cOld = fix.classify('点名之外：docs/鲁班锁-架构机技术手册-2026-11-17.md');
    const cMix = fix.classify('点名之外：docs/鲁班锁技术手册-2026-12-09.md, content/js/x.js');
    const cOnly = fix.classify('点名之外：content/js/x.js');
    pass('新名手册判合法', cNew.ok === true && cNew.bad.length === 0);
    pass('旧名手册判合法', cOld.ok === true && cOld.bad.length === 0);
    pass('产品件混入则整条拒（非恒绿）', cMix.ok === false && cMix.bad.includes('content/js/x.js'));
    pass('只有产品件则拒', cOnly.ok === false);
  } else {
    const missing = !fix || typeof fix.classify !== 'function';
    pass('新名手册判合法', missing === true ? false : false);
    pass('旧名手册判合法', missing === true ? false : false);
    pass('产品件混入则整条拒（非恒绿）', missing === true ? false : false);
    pass('只有产品件则拒', missing === true ? false : false);
  }

  /* ── 断言 3：本件自证全绿（12-10 改名后曾长期 FAIL） ── */
  const ck = fix && typeof fix.selfCheck === 'function' ? fix.selfCheck() : null;
  pass('收口红自修自身 selfCheck 全绿', !!ck && ck.ok === true
    && Array.isArray(ck.checks) && ck.checks.length >= 6
    && ck.checks.every(x => x[1] === true));

  /* ── 反锁 1：LEGIT 所在文件里不许回到「只认旧名」的旧正则行 ── */
  pass('反锁：LEGIT 不许退回只认旧名单形', !/re: \/docs\\\/鲁班锁-架构机技术手册/.test(sanctionSrc || ''));

  /* ── 反锁 2：本件不许写死绿（退出码 0） ── */
  const self = fs.readFileSync(__filename, 'utf8');
  pass('反锁：本件不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));

  return { ok: ok, lines: lines, name: 'local/seal-sanction-legit' };
}

module.exports = { name: 'local/seal-sanction-legit', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
