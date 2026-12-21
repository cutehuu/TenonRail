'use strict';
/* scripts/tenonrail-health.cjs · 七行健康度一次出（条目 HEALTH-ONE-SHOT）
 *
 * 硬约束（派单件 §三 逐字）：只许拼已有读数，不许新增任何判据；任一读数取不到必须打 NA(原因)，
 * 禁写占位绿（提速 2.0 ④）；禁把七行做成"全 OK 就退 0"——有 NA 也要退非零。
 * 所以本件的每一枚数都注了出处（下面 FROM 表）；新算的一枚也没有：
 *   行 1 锁     ← scripts/tenonrail-round-clock.cjs --json 的现跑输出 ＋ scripts/tenonrail-queue-next.cjs 的 lockCurrentId（本刀补它的导出＝块 4）
 *   行 2 心跳   ← scripts/tenonrail-process-watchdog.cjs 的 readHeartbeats ＋ judgeHeartbeats（阈值在它手里）
 *   行 3 待派   ← scripts/tenonrail-queue.cjs --check 的「队列合法」整行 ＋ --next-writer 的「显形」整行
 *   行 4 在飞   ← scripts/tenonrail-queue.cjs 的 load ＋ scripts/lib/tenonrail-dispatch-core.cjs 的 flightAccount / label
 *   行 5 可切面 ← 同件的 readyDraftReadout（三处解析口径＝draftResolve，一条都不另造）
 *   行 6 clean  ← regression/manifests/ci-clean-smoke.json 的六个字段 ＋ git rev-parse HEAD 的同异比对
 *   行 7 剩余   ← scripts/tenonrail-eta.cjs 现跑的「§三 一句话句式」整行（不手算）
 * 本件不写盘：全件零 writeFileSync／appendFileSync（套件 H10 反锁，防后来者把它变成第二个台账）。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const MANIFEST_REL = 'regression/manifests/ci-clean-smoke.json';
const QUEUE_REL = 'docs/wip/_队列.json';
const LOCK_REL = 'docs/wip/_托管.lock';
const FROM = [
  'scripts/tenonrail-round-clock.cjs --json＋scripts/tenonrail-queue-next.cjs lockCurrentId',
  'scripts/tenonrail-process-watchdog.cjs readHeartbeats/judgeHeartbeats',
  'scripts/tenonrail-queue.cjs --check／--next-writer 整行',
  'scripts/tenonrail-queue.cjs load＋scripts/lib/tenonrail-dispatch-core.cjs flightAccount/label',
  'scripts/lib/tenonrail-dispatch-core.cjs readyDraftReadout/draftResolve',
  'regression/manifests/ci-clean-smoke.json＋git rev-parse HEAD',
  'scripts/tenonrail-eta.cjs 现跑「§三 一句话句式」整行'
];

function readJson(rel, root) {
  try { return JSON.parse(fs.readFileSync(path.join(root || ROOT, rel), 'utf8')); } catch (e) { return null; }
}
/* 子进程一律带 TENONRAIL_EVOLVE_RERUN=1：健康度读的是"此刻"，进化缓存会把同一条命令判成"跑过"并直接退 0，
   那等于把上一拍的数当本拍读数——正是禁占位绿那一形。 */
function runScript(rel, args, root) {
  const r = spawnSync(process.execPath, [path.join(root || ROOT, rel)].concat(args || []), {
    cwd: root || ROOT, encoding: 'utf8', timeout: 120000,
    env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' })
  });
  return { code: r.status, out: String(r.stdout || ''), err: String(r.stderr || ''), spawnError: r.error ? String(r.error.message || r.error) : '' };
}
function lastLine(txt, re) {
  const hit = String(txt || '').split(/\r?\n/).filter(function (l) { return re.test(l); });
  return hit.length ? hit[hit.length - 1].trim() : '';
}
/* 显形行是 console.error 打的（`scripts/tenonrail-queue.cjs:219`），合法行走 stdout（`:186`）——
   所以两路都要并进来扫，只读 stdout 会把「有出行」判成 NA（本窗 12:3x 在取证树第一跑就踩了这一次）。 */
function both(r) { return String(r.out || '') + '\n' + String(r.err || ''); }
function gitHead(root) {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', 'rev-parse', 'HEAD'], { cwd: root || ROOT, encoding: 'utf8', timeout: 20000 });
  const s = String(r.stdout || '').trim();
  return r.status === 0 && s ? s : '';
}

function rowLock(root) {
  const j = runScript('scripts/tenonrail-round-clock.cjs', ['--json'], root);
  let d = null;
  try { d = JSON.parse(String(j.out || '').trim().split(/\r?\n/).pop()); } catch (e) { d = null; }
  if (!d || !d.status) return 'NA(round-clock --json 取不到：' + (j.spawnError || '退 ' + j.code) + ')';
  if (d.status === 'NO-LOCK') return '锁 不在（round-clock 逐字 ' + d.reason + ' decision=' + d.decision + '）';
  const q = readJson(QUEUE_REL, root);
  /* 「当前项」只有对名一条路：锁面那行写的是自由文本，靠在册 id 反查才算读出。
     解析本体在 scripts/tenonrail-queue-next.cjs:50 的 lockCurrentId（本刀把它的导出补上＝块 4），
     这里不再抄第四份正则——同仓已有三份同形解析（queue-next／eta:98／本件不加分）。 */
  let cur = 'NA(队列 ' + QUEUE_REL + ' 取不到 ⇒ 无法对名)';
  if (q) {
    const id = queueNext.lockCurrentId(q, root || ROOT);
    cur = id || 'NA(锁内「当前项」那一行没对上任一在册 id)';
  }
  return '锁 在｜开锁=' + (d.start || 'NA') + '（' + d.startSource + '）｜当前项=' + cur
    + '｜本轮上限=' + d.limit + 'min｜锁龄=' + d.elapsed + 'min（剩 ' + d.remaining + 'min）'
    + '｜新刀=' + (d.newKnifeAllowed ? 'ALLOW' : 'STOP') + '（' + d.newKnifeLimit + 'min 线）｜decision=' + d.decision;
}

function rowHeart(root) {
  const beats = watchdog.readHeartbeats(root || ROOT);
  let lockMs = 0;
  try { lockMs = fs.statSync(path.join(root || ROOT, LOCK_REL)).mtimeMs; } catch (e) { lockMs = 0; }
  const work = watchdog.readQueueWork(root || ROOT);
  const j = watchdog.judgeHeartbeats(beats, lockMs, work, Date.now());
  const rows = (j && j.rows) || [];
  if (!rows.length) return 'NA(judgeHeartbeats 没出行)';
  const parts = rows.map(function (r) {
    return r.name + '=' + (r.ageMin === null || r.ageMin === undefined ? 'NA(取不到 at)' : r.ageMin + 'min') + '/' + r.status;
  });
  return '心跳龄 ' + parts.join('｜') + '｜判活红 ' + ((j.errors || []).length) + ' 枚';
}

function rowQueue(root) {
  const c = runScript('scripts/tenonrail-queue.cjs', ['--check'], root);
  const n = runScript('scripts/tenonrail-queue.cjs', ['--next-writer'], root);
  const okLine = lastLine(both(c), /^\[OK\] 队列合法/);
  const shape = lastLine(both(n), /^\[READ\] next-writer 显形/);
  if (!okLine && !shape) {
    return 'NA(queue --check 与 --next-writer 都没出行：退 ' + c.code + '/' + n.code
      + (c.spawnError || n.spawnError ? '／spawn ' + (c.spawnError || n.spawnError) : '') + ')';
  }
  const failLines = String(both(c)).split(/\r?\n/).filter(function (l) { return /^\[FAIL\]/.test(l); });
  const parts = [];
  parts.push(okLine ? okLine
    : 'NA(--check 本拍有 ' + failLines.length + ' 枚 FAIL ⇒ 「队列合法」整行不打'
    + (failLines.length ? '；首枚逐字=' + failLines[0].slice(0, 80) : '') + ')');
  parts.push(shape ? shape : 'NA(--next-writer 没打显形行：退 ' + n.code + ')');
  const truncated = /…/.test(shape);
  return '待派与可派面 ' + parts.join(' ‖ ')
    + (truncated ? '｜注：可派面逐名只列前 6 枚（口径同 tenonrail-queue.cjs:220 的 slice(0,6)＋省略号）' : '');
}

function rowFlight(root) {
  const q = readJson(QUEUE_REL, root);
  if (!q || !q.items) return 'NA(' + QUEUE_REL + ' 取不到)';
  const acct = core.flightAccount(q);
  if (!acct.items.length) return '在飞 0 件（按窗去重=' + acct.count + '）';
  return '在飞 ' + acct.items.length + ' 件（按窗去重=' + acct.count + '）＝' + acct.items.map(function (i) {
    return core.label([i]) + '|窗=' + (i.writer_session || 'NA(缺窗号)') + '|status=' + i.status;
  }).join(' ＋ ') + (acct.missing.length ? '｜缺窗号=' + acct.missing.join(',') : '');
}

function rowReadyCut(root) {
  const q = readJson(QUEUE_REL, root);
  if (!q || !q.items) return 'NA(' + QUEUE_REL + ' 取不到)';
  const r = core.readyDraftReadout(root || ROOT, q);
  const n = (q.items || []).filter(function (i) { return i.status === 'ready'; }).length;
  const gaps = r.gaps.length;
  return '可切面 ' + (n - gaps) + '／ready ' + n + '（三处解析：' + core.DRAFT_LEGS.map(function (l) { return l.key; }).join('／') + '）'
    + '｜缺稿=' + (gaps ? r.gaps.map(function (g) { return String(g).split('：')[0]; }).join(',') : '无');
}

function rowClean(root) {
  const c = readJson(MANIFEST_REL, root);
  if (!c) return 'NA(' + MANIFEST_REL + ' 取不到)';
  const head = gitHead(root);
  if (!head) return 'NA(git rev-parse HEAD 取不到)';
  const same = String(c.head || '') === head;
  const fails = Array.isArray(c.fail) ? c.fail : [];
  return 'clean total=' + c.total + ' ran=' + c.ran + ' pass=' + c.pass + ' fail=' + fails.length
    + (fails.length ? '(' + fails.join(',') + ')' : '') + ' chunkRed=' + c.chunkRed
    + '｜head=' + String(c.head || '').slice(0, 8) + ' HEAD=' + head.slice(0, 8) + '＝' + (same ? '同刻' : '过期');
}

function rowEta(root) {
  const j = runScript('scripts/tenonrail-eta.cjs', [], root);
  const line = lastLine(j.out, /【剩余完工估算】/);
  if (!line) return 'NA(tenonrail-eta.cjs 现跑取不到一句话：退 ' + j.code + (j.spawnError ? '／spawn ' + j.spawnError : '') + ')';
  return '剩余 ' + line;
}

const BUILDERS = [rowLock, rowHeart, rowQueue, rowFlight, rowReadyCut, rowClean, rowEta];

function collect(opts) {
  const root = (opts && opts.root) || ROOT;
  const t0 = Date.now();
  const rows = BUILDERS.map(function (f, i) {
    let text = '';
    try { text = f(root); } catch (e) { text = 'NA(取数抛：' + String((e && e.message) || e) + ')'; }
    return { n: i + 1, from: FROM[i], text: text, na: text.indexOf('NA(') >= 0 };
  });
  const nas = rows.filter(function (r) { return r.na; }).length;
  return { rows: rows, nas: nas, ms: Date.now() - t0, root: root };
}

function main() {
  const argv = process.argv.slice(2);
  const rootArg = argv.filter(function (a) { return a.indexOf('--root=') === 0; })[0] || '';
  const root = rootArg ? path.resolve(rootArg.slice('--root='.length)) : ROOT;
  const known = ['--json', '--help'];
  const bad = argv.filter(function (a) {
    return a.indexOf('-') === 0 && known.indexOf(a) < 0 && a.indexOf('--root=') !== 0;
  });
  if (bad.length) {
    process.stdout.write('未知旗标：' + bad.join(' ') + '——本件只认 --json／--help／--root=<树路径>，拼错的旗标不静默当默认形\n');
    return 2;
  }
  if (argv.indexOf('--help') >= 0) {
    process.stdout.write('用法: node scripts/tenonrail-health.cjs [--json] [--root=<另一棵树>]\n七行＝锁／三枚心跳龄／待派与可派面／在飞四字段／可切面／clean／剩余小时；任一 NA ⇒ 退 1。\n--root 是给夹具与分离树用的取数口，不改变判据；缺省＝本仓根。\n');
    return 0;
  }
  const res = collect({ root: root });
  if (argv.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify(res, null, 2) + '\n');
  } else {
    res.rows.forEach(function (r) { process.stdout.write(r.n + ' ' + r.text + '\n'); });
    process.stdout.write('（本拍 ' + res.rows.length + ' 行／NA ' + res.nas + ' 枚／实跑 ' + res.ms + 'ms／树=' + res.root + '）\n');
  }
  return res.nas > 0 ? 1 : 0;
}

const queueNext = require('./tenonrail-queue-next.cjs');
const watchdog = require('./tenonrail-process-watchdog.cjs');
const core = require('./lib/tenonrail-dispatch-core.cjs');

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { collect: collect, main: main, BUILDERS: BUILDERS, FROM: FROM, MANIFEST_REL: MANIFEST_REL, QUEUE_REL: QUEUE_REL, LOCK_REL: LOCK_REL };
