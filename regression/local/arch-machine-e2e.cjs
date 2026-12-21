const { baseFor } = require('../lib/product-root.cjs');
'use strict';
/* 整机接线 e2e（2026-11-18）
 *
 * 各机自检是「本机纯函数 + 源码字面」；本套件只锁**跨机接口**上那几条真出过事的线：
 *   P0-1 红 clean 报告不得被发版机挡灯读成五盏全灭
 *   P0-4 编排层接 not-cut-draft，不当 unknown-action
 *   P0-5 --check 记机器账；P0-6 机器账比暂存面
 *   P1 产品面 tools/pay/download、交付门树脏 4、pointer 改稿不继承、写入目标白名单
 * 不跑全量、不写产品、不碰真灯账。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const SHIP = require(path.join(ROOT, 'scripts/tenonrail-ship-machine.cjs'));
const READY = require(path.join(ROOT, 'scripts/tenonrail-ship-ready.cjs'));
const BEAT = require(path.join(ROOT, 'scripts/lib/tenonrail-line-beat.cjs'));
const ROAD = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-roadmap.cjs'));
const LEDGER = require(path.join(ROOT, 'scripts/lib/tenonrail-machine-ledger.cjs'));
const DELIVER = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-deliver.cjs'));

function read(rel) { return fs.readFileSync(path.join(baseFor(ROOT, rel), rel), 'utf8'); }
function lamp(pack, id) { return (pack.board || []).filter(function (l) { return l.id === id; })[0] || {}; }

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (!cond && detail ? ' => ' + detail : ''));
    if (!cond) ok = false;
  }

  /* P0-1 红报告 + 环境类 diagnose + jsdom 已在盘：至少亮一盏，不能五盏全灭。 */
  const red = SHIP.collectLights({
    skipLive: true,
    jsdomOnDisk: true,
    clean: {
      fail: ['island-counterproof-sync'],
      diagnose: [{ name: 'island-counterproof-sync', fails: ['[FAIL] 缺 jsdom'] }],
    },
  });
  pass('发版：红报告 + 旧 jsdom diagnose 仍至少亮一盏（不五盏全灭）',
    red.board.some(function (l) { return l.on; }) && SHIP.nextBeat(red.board).code === 1,
    JSON.stringify(red.board.map(function (l) { return [l.id, l.on]; })));
  pass('发版：clean 报告有 fail 就不算 fresh',
    READY.cleanFresh('a'.repeat(40), 'a'.repeat(40), ['x']) === false
    && READY.cleanFresh('a'.repeat(40), 'a'.repeat(40), []) === true);
  pass('发版：--once 退出码合并五检、看板和六盏挡灯',
    /const lightsOn = \(pack\.board \|\| \[\]\)\.some/.test(read('scripts/tenonrail-ship-machine.cjs'))
    && /return code \|\| boardCode \|\| \(lightsOn \? 1 : 0\)/.test(read('scripts/tenonrail-ship-machine.cjs')));

  /* P0-4 编排层接 not-cut-draft。 */
  const ORCH = read('scripts/tenonrail-line-orchestrator.cjs');
  pass('编排层：not-cut-draft 有分支、退 2，不是 unknown-action',
    /verdict\.action === 'not-cut-draft'/.test(ORCH) && /settle\(2, 'not-cut-draft'/.test(ORCH));
  pass('编排层：验收拍不得直接 spawn regression/run.cjs',
    !/spawnStep\(\s*'suite'/.test(ORCH));
  /* 2026-11-26：清扫钩收缩到 2 宿主（seal-machine/seal-commit）后，编排层不再挂清扫钩。
     旧判据要求 `.attach('orch')` 是收缩前的机制，现已过期——保留「不 spawn 清扫机」，
     并反向锁编排层确实没有 attach（防有人把钩挂回来）。 */
  pass('编排层：不 spawn 清扫机（各 CLI 自挂）',
    ORCH.indexOf('tenonrail-sweep-machine') < 0
    && ORCH.indexOf("attach('orch')") < 0
    && !/spawnStep\(\s*'sweep'/.test(ORCH));
  pass('编排层：验收拍叫落刀机 --no-leave',
    /spawnStep\('knife'[\s\S]{0,260}'--no-leave'/.test(ORCH)
    && !/spawnStep\('suite', \['regression\/run\.cjs'/.test(ORCH));
  pass('五拍：未开刀树脏走 dirty-tree，不进备稿拍',
    BEAT.decideBeat({ id: 'K', kind: 'knife', draft: 'docs/a.md', suite: 's' },
      { draftExists: true, phase: 'pre', treeDirty: true }).action === 'dirty-tree');
  pass('熔断：not-cut-draft 是用法停点，不计真红',
    BEAT.fuseOf([{ head: 'h', exitCode: 1, action: 'not-cut-draft' }], 'h', 3).fail === 0);

  /* P0-5/P0-6 机器账。 */
  const DRAFT = read('scripts/tenonrail-draft-machine.cjs');
  pass('写稿：--check 记 check 物证（不再让 pre-commit 判手改稿）',
    /ledgerRecord\('check'/.test(DRAFT));
  const idxDraft = 'docs/wip/_drafts/E2E.md';
  const idxBad = LEDGER.judge([{ action: 'fill', path: idxDraft, hash: 'aaaa' }],
    [{ path: idxDraft, status: 'M' }], { root: ROOT, numstat: {}, hashFor: function () { return 'bbbb'; } });
  pass('机器账：暂存面哈希不符必红（不拿工作树顶替）',
    idxBad.allow === false && /手改稿/.test(idxBad.fails.join('|')));
  pass('机器账：暂存面读不到 fail-closed',
    LEDGER.judge([{ action: 'fill', path: idxDraft, hash: 'aaaa' }],
      [{ path: idxDraft, status: 'M' }], { root: ROOT, numstat: {}, hashFor: function () { return null; } }).allow === false);
  pass('机器账：index 哈希入口在', typeof LEDGER.hashOfIndex === 'function');

  /* P1 产品面 / 交付门 / pointer / 写入目标。 */
  pass('产品面：pay/download 属落刀面',
    LEDGER.isKnifeFace('pay/a.php') && LEDGER.isKnifeFace('download/index.html'));
  const tree = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tenonrail-knife-scope-'));
  try {
    const inspect = require('../../scripts/lib/tenonrail-knife-machine.cjs').inspect;
    fs.mkdirSync(path.join(tree,'regression','local'),{recursive:true});
    fs.writeFileSync(path.join(tree,'regression','local','decoy.cjs'),'exampleBefore();\n');
    const resolves = (dir, original='exampleBefore();') => {
      const rel=dir+'/example.js', file=path.join(tree,rel);
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,original+'\n');
      const md=['本刀产品文件清单：'+rel,'本刀闸/规范文件清单：regression/local/decoy.cjs','## 落刀正文','原文：','```','exampleBefore();','```',
        '换成：','```','exampleAfter();','```'].join('\n');
      const result=inspect(md,tree);
      return result.ok && result.judged.some(j=>j.step.file===rel && j.state==='pending');
    };
    pass('落刀清单：九个目录可按点名原文定位，缺少原文时不报可执行',
      ['content','api','includes','mobile','pay','download','tools','share','legal'].every(dir=>resolves(dir))
      && !resolves('tools','differentSource();'));
  } finally { fs.rmSync(tree,{recursive:true,force:true}); }
  /* 2026-11-24（口径变更，主人令「不重合就能改」）：交付门不再"树脏一律退 4"，改成**按重合判**——
     本刀清单与本刀面重合才停；不重合就放行。所以这里改成钉新契约，且更精确：
       ① 树脏时不再无条件 4；
       ② 交付门里必须有产品面占用判据（lane/overlap），否则就是退回一刀切。 */
  /* 2026-11-27：夹具原来用假稿 x.md ⇒ overlapForDraft 判 scopeUnknownRisk=true
     （清单未知、无法证明不重合）⇒ 退4 是**正确行为**，判据却当"一刀切退4"误报。
     改用真实存在、清单明确、与当前产品面不重合的稿，才能真验"不重合就放行"。 */
  const planDir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-deliver-overlap-'));
  try {
    const plan = path.join(planDir, 'fixture.md');
    fs.writeFileSync(plan, '本刀产品文件清单：content/js/deliver-overlap-fixture.js\n');
    const check = { plan, planVer: 'v', head: 'a'.repeat(40), slotsVersion: 's',
      exitCode: 0, sixGreen: true, treeClean: false, items: [{ id: 'a', exit: 0 }] };
    pass('交付门：树脏不再一刀切退 4（按重合判，判据必须在门里）',
      DELIVER.deliverGate(check).exitCode !== 4
      && /tenonrail-product-lane/.test(read('scripts/lib/tenonrail-draft-deliver.cjs')));
    const lane = require('../../scripts/tenonrail-product-lane.cjs');
    const occupied = lane.occupied().files[0];
    if (occupied) {
      fs.writeFileSync(plan, '本刀产品文件清单：' + occupied.file + '\n');
      pass('交付门：占用件和本刀重合仍退 4', DELIVER.deliverGate(check).exitCode === 4);
    }
  } finally { fs.rmSync(planDir, { recursive: true, force: true }); }
  const mp = ROAD.mergePointers(
    [{ id: 'A', kind: 'knife', draft: 'docs/new.md' }],
    [{ id: 'A', kind: 'knife', draft: 'docs/old.md', pointer: 'left' }]
  );
  pass('pointer：同 id 改稿不继承旧 left', !mp.cells[0].pointer && mp.kept.length === 0);
  pass('写入面：--roadmap 格位表白名单在、--plan --force 只许覆盖总图纸',
    /function lineTargetRefuse/.test(DRAFT) && /只许覆盖已有总图纸/.test(DRAFT));

  pass('整机：全量 diagnose 用被测树的 run.cjs（不拿主树洗红）',
    /path\.join\(wt, 'regression', 'run\.cjs'\)/.test(read('scripts/tenonrail-ci-clean-smoke.cjs')));
  pass('整机：删 worktree 前先摘 node_modules 链接（不掏空主树）',
    /function unlinkHostDeps/.test(read('scripts/tenonrail-ci-clean-smoke.cjs'))
    && /unlinkHostDeps\(made\.wt\)/.test(read('scripts/tenonrail-ci-clean-smoke.cjs')));
  return { name: 'arch-machine-e2e', ok: ok, lines: lines };
}
module.exports = { name: 'arch-machine-e2e', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
  process.exit(r.ok ? 0 : 1);
}
