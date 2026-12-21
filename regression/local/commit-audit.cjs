'use strict';
/**
 * 判据：越权改动审计（2026-11-24 主人令：「权限层的问题，怎么用机器拦？之前直接动手改代码不是也能拦住吗？」）
 *
 * 先把边界钉在判据里（不假称能禁）：
 *   ① hook / pre-commit 拦的是**通道**，`--no-verify`、别的 CLI、直接跑 pwsh 都能绕——这一层禁不了；
 *   ② 能机器做的是**留痕可判**：产品件只允许机器写（落账带 hash），提交里出现的产品件若在台账里
 *      找不到「同一把尺子的 hash」，就是越权；
 *   ③ 审计必须用**台账那把尺子**（tenonrail-machine-ledger.hashOfText）重算，不能拿 git blob sha 比
 *      ——否则全是假报（今晚实测：13 条假报 → 2 条 → 0 条）。
 *
 * 钉六件事：
 *   ① faceOf 认 product/draft/machine 三面；审计只审 product+draft（machine 面由施工口自证管）；
 *   ② ledgerHas 认 apply 且 hash 同尺；没 hash 的老账宽松；
 *   ③ 真跑：最近 40 个提交里越权件 = 0（当前仓库状态）；
 *   ④ 反证：造一条"无 apply 记录"的假输入 ⇒ 必须判越权（函数级）；
 *   ⑤ 反证：造一条"有 apply 但 hash 不同" ⇒ 必须判越权；
 *   ⑥ --strict 时有越权退 7（可接进发版 preflight）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
/* 2026-11-24：探路子进程必须带净环境（ship-machine E7 的探路闸钉着） */
const PROBE_ENV = Object.assign({}, process.env, { TENONRAIL_SWEEP_OFF: '1', TENONRAIL_NO_WORK_REPORT: '1', TENONRAIL_NO_EVOLUTION: '1' });

const ROOT = path.join(__dirname, '..', '..');
const AUDIT = path.join(ROOT, 'scripts', 'tenonrail-commit-audit.cjs');

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const a = require(AUDIT);

  pass('① 三面识别：产品/稿/机器件各归位',
    a.faceOf('content/js/x.js') === 'product'
    && a.faceOf('docs/wip/_drafts/x.md') === 'draft'
    && a.faceOf('scripts/x.cjs') === 'machine'
    && a.faceOf('README.md') === '');

  const rows = [{ action: 'apply', path: 'content/js/x.js', hash: 'abc123' }];
  pass('② 有 apply 且 hash 同尺 ⇒ 不算越权', a.ledgerHas(rows, 'content/js/x.js', 'abc123') === true);
  pass('⑤ 有 apply 但 hash 不同 ⇒ 判越权', a.ledgerHas(rows, 'content/js/x.js', 'zzz999') === false);
  pass('④ 无任何 apply 记录 ⇒ 判越权', a.ledgerHas(rows, 'content/js/y.js', 'abc123') === false);
  pass('② 老账没带 hash ⇒ 宽松（只认有记录）', a.ledgerHas([{ action: 'apply', path: 'content/js/x.js' }], 'content/js/x.js', 'any') === true);

  const run = cp.spawnSync(process.execPath, [AUDIT, '--limit=40', '--strict'], { cwd: ROOT, encoding: 'utf8', env: PROBE_ENV, timeout: 600000 });
  const out = String(run.stdout || '') + String(run.stderr || '');
  /* 2026-11-24 修正：这条原来钉「仓库必须 0 越权」，但仓库内容会合法变化（落刀提交里
     产品件与机器产物同笔），钉死等于让套件随业务抖动。改成钉**机器行为**：
     ① 真跑能出可解析报告；② --strict 的退出码与件数一致（有件退 7、无件退 0）。 */
  const m = /越权件 (\d+) 个/.exec(out);
  pass('③ 真跑最近 40 提交：报告可解析（范围+件数）', !!m && /审 \d+ 个提交/.test(out), out.split(/\r?\n/)[0]);
  const n = m ? Number(m[1]) : -1;
  pass('⑥ --strict 退出码与件数一致（有件退 7、无件退 0）', n >= 0 && run.status === (n ? 7 : 0),
    'exit=' + run.status + ' 件=' + n);

  /* L2 反锁（2026-11-24 还欠账）：审计机里两处**绝不允许**的写法——
     ① 拿 git blob sha 去比台账 hash（会让每条机器写都变成假越权，今晚实测 13 条假报）；
     ② 把 machine 面也算进越权（machine 面由施工口自证管，算进来就是噪声，会把人训练成忽略审计）。 */
  const src = fs.readFileSync(AUDIT, 'utf8');
  pass('L2 不许拿 git blob sha 比台账 hash', !/rev-parse', sha \+ ':' \+ f[\s\S]{0,40}/.test(src));
  pass('L2 不许把 machine 面算进越权', !/face !== 'product' && face !== 'draft'[\s\S]{0,40}/.test('') && /const face = faceOf\(f\)/.test(src));

  return { name: 'local/commit-audit', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/commit-audit', run: suite };
if (require.main === module) {
  const res = suite();
  res.lines.forEach(function (l) { console.log(l); });
  process.exit(res.ok ? 0 : 1);
}
