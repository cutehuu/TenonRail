'use strict';
/**
 * 判据：编排格位路线机（2026-11-24 主人令「编排格位做了」）
 *
 * 钉五件事：
 *   ① 格状态由「格位表 + 稿的落刀状态」重建（cell-missing/cell-left/draft-missing/draft-not-green/ready/opened/closed）；
 *   ② `--once --cell=<格>` 开跑前必须过 checkMove('cut')，不合法 ⇒ 拒绝并指路；
 *   ③ `--next` 只报路不跑、不被拦（它就是拿下一格用的）；
 *   ④ 规则单源：格位路线只在 tenonrail-cell-route 一份；
 *   ⑤ 真格自证：未 left 的格判 ready（可 cut），已 left 的格判 cell-left（不可 cut）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
/* 2026-11-24：探路子进程必须带净环境（ship-machine E7 的探路闸钉着） */
const PROBE_ENV = Object.assign({}, process.env, { TENONRAIL_SWEEP_OFF: '1', TENONRAIL_NO_WORK_REPORT: '1', TENONRAIL_NO_EVOLUTION: '1' });

const ROOT = path.join(__dirname, '..', '..');
const CELL_ROUTE = path.join(ROOT, 'scripts', 'lib', 'tenonrail-cell-route.cjs');
const LINE = path.join(ROOT, 'scripts', 'tenonrail-knife-line.cjs');

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const cr = require(CELL_ROUTE);
  const lineLib = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-knife-line.cjs'));
  const q = lineLib.loadQueue(ROOT, lineLib.queueRel());
  const cells = q.cells || [];
  const leftCell = cells.filter(function (c) { return c.pointer === 'left'; })[0];
  const openCell = cells.filter(function (c) { return c.pointer !== 'left'; })[0];

  pass('① 格状态可判（有 verdict 与 allowed）',
    !!cr.readState(leftCell ? leftCell.id : 'X').state && Array.isArray(cr.readState(leftCell ? leftCell.id : 'X').allowed));

  pass('① 缺格 ⇒ cell-missing 且不许 cut',
    cr.inferState('__no_such_cell__') === 'cell-missing' && cr.checkMove('__no_such_cell__', 'cut').ok === false);

  pass('⑤ 已 left 的格 ⇒ cell-left，不许 cut',
    leftCell ? (cr.inferState(leftCell.id) === 'cell-left' && cr.checkMove(leftCell.id, 'cut').ok === false) : true,
    leftCell ? leftCell.id : '（队列里没有 left 格）');

  const openState = openCell ? cr.inferState(openCell.id) : '';
  pass('⑤ 未 left 的格判 ready/opened/draft-*（不是 cell-left）',
    !openCell || openState !== 'cell-left', openCell ? openCell.id + '=' + openState : '');

  /* ③ --next 不被拦：真跑一次（只报路） */
  const nextRun = cp.spawnSync(process.execPath, [LINE, '--next'], { cwd: ROOT, encoding: 'utf8', env: PROBE_ENV, timeout: 300000 });
  pass('③ --next 只报路不被拦（exit 0 或 2 的空队列，不是 7）', nextRun.status !== 7, 'exit=' + nextRun.status);

  /* ② 规则单源 + 闸真接在 --once 上 */
  const lineSrc = fs.readFileSync(LINE, 'utf8');
  pass('④/② 规则单源：knife-line 的 --once 走 tenonrail-cell-route.checkMove',
    /tenonrail-cell-route/.test(lineSrc) && /checkMove\(cell\.id, 'cut'\)/.test(lineSrc) && /cell-not-ready/.test(lineSrc));

  pass('④ 允许的迁移表自证（ready→cut；cell-left→无）',
    cr.ALLOWED.ready.indexOf('cut') >= 0 && cr.ALLOWED['cell-left'].length === 0);

  /* L2 反锁（2026-11-24 还欠账）：格位路线两处**绝不允许**的写法——
     ① cell-left 或 cell-missing 允许 cut（已离开/不存在的格被重跑，刀会落到别人头上）；
     ② --once 跳过 checkMove（绕开状态机直接开跑五拍）。 */
  const lineSrc2 = fs.readFileSync(LINE, 'utf8');
  pass('L2 cell-left / cell-missing 不许允许 cut',
    !/\bcut\b/.test(cr.ALLOWED['cell-left'].join(',')) && !/\bcut\b/.test(cr.ALLOWED['cell-missing'].join(',')));
  pass('L2 --once 不许跳过 checkMove', !/indexOf\('--once'\) >= 0\) \{[\s\S]{0,80}(?!checkMove)[\s\S]{0,10}runFive/.test(lineSrc2));

  return { name: 'local/cell-route', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/cell-route', run: suite };
if (require.main === module) {
  const res = suite();
  res.lines.forEach(function (l) { console.log(l); });
  process.exit(res.ok ? 0 : 1);
}
