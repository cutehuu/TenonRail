'use strict';
/**
 * 判据：写稿机指路器（2026-11-24 主人令：指路器要完善，含新体裁「维修稿」）
 *
 * 钉八件事（前四条是补的缺口，后四条是防退化）：
 *   ① 体裁分叉：快稿／总图纸／取证件／维修稿／产品刀 各出各的路线，且各点到自己的专属入口；
 *   ② 维修稿：路线里**明写禁人手 --seed**、点 knife-tester 派生、点 kickoff-cut、点 _knife-test 结案；
 *   ③ 无稿路线：稿不存在时给 --analyze → --triage → --seed（以前指不出来）；
 *   ④ 口径统一：`tenonrail-machine-router --for=docs/wip/_drafts/*.md` 必须指到写稿机（禁编辑器），
 *      不许再落到「机器/口径件 ⇒ 直接改」；
 *   ⑤ 行为：路线里的 `--fill --plan=<稿>` 真能被 CLI 接受（不是摆设文案）；
 *   ⑥ blueprint 真带 road（且 road 随体裁变化）；
 *   ⑦ 自检绿；
 *   ⑧ 无体裁稿：路线里明说「没有体裁行，按子稿处理」。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
/* 2026-11-24：探路子进程必须带净环境（ship-machine E7 的探路闸钉着） */
const PROBE_ENV = Object.assign({}, process.env, { TENONRAIL_SWEEP_OFF: '1', TENONRAIL_NO_WORK_REPORT: '1', TENONRAIL_NO_EVOLUTION: '1' });
/* 2026-12-01：写稿机入口走中控台令牌门——探针必须带签给该机器的令牌，
   否则只印"缺令牌"、⑥ blueprint 断言假红。 */
try {
  Object.assign(PROBE_ENV, require('../../scripts/lib/tenonrail-console-gate.cjs').issueEnv('probe-draft-guide', 'tenonrail-draft-machine'));
} catch (eGate) { /* 闸门缺失时旧探针行为不变 */ }

const ROOT = path.join(__dirname, '..', '..');
const FIXT = path.join(ROOT, '.build', 'draft-guide-fixtures-' + process.pid);

function guide() { return require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-draft-guide.cjs')); }
function writeFixture(name, body) {
  fs.mkdirSync(FIXT, { recursive: true });
  const p = path.join(FIXT, name);
  fs.writeFileSync(p, body, 'utf8');
  return p;
}
function road(p) { return guide().roadFor(p).join('\n'); }

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }

  const repair = writeFixture('draft-guide-repair.md', ['# 夹具 · 维修稿', '', '体裁：维修稿', '档：产品刀', '', '## 要求', '- x', '', '## 测试结案', '- x', ''].join('\n'));
  const fast = writeFixture('draft-guide-fast.md', ['# 夹具 · 快稿', '', '体裁：快稿', '档：小改', ''].join('\n'));
  const drawing = writeFixture('draft-guide-drawing.md', ['# 夹具 · 总图纸', '', '体裁：总图纸', ''].join('\n'));
  const evidence = writeFixture('draft-guide-evidence.md', ['# 夹具 · 取证件', '', '体裁：取证件', ''].join('\n'));
  const naked = writeFixture('draft-guide-naked.md', ['# 夹具 · 无体裁', '', '正文', ''].join('\n'));
  void fast; void drawing; void evidence; void naked;

  const rRepair = road(repair);
  const rFast = road(fast);
  const rDrawing = road(drawing);
  const rEvidence = road(evidence);
  const rNaked = road(naked);

  /* ① 体裁分叉 */
  const distinct = new Set([rRepair, rFast, rDrawing, rEvidence, rNaked]).size >= 4;
  pass('① 体裁分叉（五类稿不是同一条路线）', distinct);
  pass('① 快稿点到「不等开工」/--supervisor', /不等「开工」/.test(rFast) && /--supervisor/.test(rFast));
  pass('① 总图纸点到 --plan --zone / --roadmap', /--plan .+--zone/.test(rDrawing) && /--roadmap/.test(rDrawing));
  pass('① 取证件点到 --evidence', /--evidence/.test(rEvidence));

  /* ② 维修稿 */
  pass('② 维修稿：明写禁人手 --seed', /禁止人手 --seed/.test(rRepair));
  pass('② 维修稿：点 knife-tester 派生 + kickoff-cut + _knife-test 结案',
    /knife-tester/.test(rRepair) && /kickoff-cut/.test(rRepair) && /_knife-test/.test(rRepair));

  /* ③ 无稿路线 */
  const rMissing = road(path.join(FIXT, '__not_exists__.md'));
  pass('③ 无稿时给起稿路线（--analyze → --triage → --seed）',
    /--analyze/.test(rMissing) && /--triage/.test(rMissing) && /--seed /.test(rMissing));

  /* ④ 两个路由器口径统一 */
  const rr = cp.spawnSync(process.execPath,
    [path.join(ROOT, 'scripts', 'tenonrail-machine-router.cjs'), '--for=docs/wip/_drafts/AcceptUi收DOM写者-2026-11-23.md'],
    { cwd: ROOT, encoding: 'utf8', env: PROBE_ENV, timeout: 120000 });
  const rrOut = String(rr.stdout || '') + String(rr.stderr || '');
  pass('④ 稿走 router 也指到写稿机（禁编辑器）',
    /写稿机/.test(rrOut) && /禁止 Write\/StrReplace/.test(rrOut) && !/单写者放行面/.test(rrOut));

  /* ⑤ 行为：--fill --plan=<稿> 参数真被接受。
     **必须 --dry-run**：2026-11-24 实测教训——不带 dry-run 的探针会把真稿填了并自动交付/提交（本套件曾误提交两次）。 */
  const realDraft = 'docs/wip/_drafts/AcceptUi收DOM写者-2026-11-23.md';
  const fillRun = cp.spawnSync(process.execPath,
    [path.join(ROOT, 'scripts', 'tenonrail-draft-machine.cjs'), '--fill', '--plan=' + realDraft, '--dry-run'],
    { cwd: ROOT, encoding: 'utf8', env: PROBE_ENV, timeout: 300000 });
  pass('⑤ 路线里的 --fill --plan=<稿> 参数真被接受（--dry-run，不写盘）', fillRun.status !== 2,
    'exit=' + fillRun.status);
  /* ⑤b 探针禁令：本件的 fill 探针必须带 --dry-run（防它再真写盘） */
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  pass('⑤b 探针不许写盘（--fill 探针必须带 --dry-run）',
    /'--fill', '--plan=' \+ realDraft, '--dry-run'/.test(selfSrc));

  /* ⑥ blueprint 带 road，且随体裁变 */
  const bp = cp.spawnSync(process.execPath,
    [path.join(ROOT, 'scripts', 'tenonrail-draft-machine.cjs'), '--blueprint', repair],
    { cwd: ROOT, encoding: 'utf8', env: PROBE_ENV, timeout: 300000 });
  const bpOut = String(bp.stdout || '');
  pass('⑥ blueprint 输出里带 road 且是维修稿那条',
    /"road"/.test(bpOut) && /维修稿/.test(bpOut) && /knife-tester/.test(bpOut),
    bp.error ? bp.error.message : 'exit=' + bp.status);

  /* ⑦ 自检 */
  pass('⑦ 指路器自检绿', guide().selfCheck().ok === true);

  /* ⑧ 无体裁明说 */
  pass('⑧ 无体裁稿：明说「按子稿处理」', /没有体裁行/.test(rNaked) && /按子稿处理/.test(rNaked));

  /* ⑨ 施工语言模板形态（2026-11-24 两刀落不成的真因）：
     块头必须与「原文：」同一行；块头单独一行会让 fill 丢掉块归属，落刀机随即报「补原文」/「对不上唯一行」。 */
  const landTpl = guide().landSyntaxGuide().join('\n');
  pass('⑨ 施工语言模板：块头与「原文：」同一行', landTpl.indexOf('example.php`。原文：') >= 0);
  pass('⑨b 模板里不许出现「块头 + 空行 + 原文：」的旧形', landTpl.indexOf('example.php`。\n\n原文：') < 0);

  try { fs.rmSync(FIXT, { recursive: true, force: true }); } catch (e) { /* 清理失败不挡 */ }
  /* 2026-12-01 P1-3：事前灌输必须含『动手前先问分流器』——不是事后查，是思考起点就有。 */
  const previousRoute = process.env.TENONRAIL_MACHINE_ROUTE;
  try {
    const guides = guide();
    delete process.env.TENONRAIL_MACHINE_ROUTE;
    const first = guides.thinkFirstGuide().join('\n');
    pass('P1-3 未分流时开工前指向分流器', /tenonrail-machine-router\.cjs --for/.test(first) && /动手前/.test(first));
    process.env.TENONRAIL_MACHINE_ROUTE = JSON.stringify({
      intentId: 'draft', intentTitle: '写稿', machine: 'tenonrail-draft-machine', targetPath: 'scripts/tenonrail-draft-machine.cjs',
    });
    const routed = guides.thinkFirstGuide().join('\n');
    pass('P1-3 中控已分流时回显实际入口', routed.includes('本次中控已分流')
      && routed.includes('scripts/tenonrail-draft-machine.cjs') && !routed.includes('tenonrail-machine-router.cjs --for'));
  } finally {
    if (previousRoute === undefined) delete process.env.TENONRAIL_MACHINE_ROUTE;
    else process.env.TENONRAIL_MACHINE_ROUTE = previousRoute;
  }

  return { name: 'local/draft-guide', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/draft-guide', run: suite };
if (require.main === module) {
  const r = suite();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
