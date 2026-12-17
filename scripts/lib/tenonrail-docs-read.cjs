'use strict';

/**
 * docs/ 根找不到实施方案时，按顺序回落两处：
 *   ① docs/{名}-待核文件/{名}.md —— 已开刀但还没进归档夹的过渡态（tenonrail-plan-archive 设计如此）
 *   ② docs/历史方案/{名}.md     —— 已结案归档
 * 套件仍写 docs/某方案.md，不必把完结稿铺回根上。
 *
 * 回落是「静默替换」：读的那一刻不吭声，同一句 fs.readFileSync 可能读到另一个文件。
 * 2026-11-17 实测：28 把「缺方案档」套件全靠这条机制转绿，而没人知道它们判的是归档件。
 * 于是补两件（regression/local/docs-fallback-audit.cjs 核）：
 *   - **记录**：每次替换进 fallbackLog()，可被统计器汇总成「本次回落命中 N 处」；
 *   - **边界**：非方案件不许回落。README 就是现成的坑——docs/README.md 是 docs 入口，
 *     docs/历史方案/README.md 是归档夹说明，两篇完全不同的文档同名，回落到后者纯属串味。
 */

const fs = require('fs');
const path = require('path');

const HIST = '历史方案';
const REVIEW_SUFFIX = '-待核文件';
/* 根上挪走的稿：按文件名回落到分类目录。套件仍写 docs/某.md 时读得到。 */
const PLACE_DIRS = ['在途', '参考', '记录', '归档待办', '机器'];
/* 非方案件：永远不该被当成「找不到的实施方案」去归档夹里找替身 */
const NON_PLAN_BASE = /^readme(\.md)?$/i;

let installed = false;
let origRead;
let origExists;
let origStat;

/* 回落记录：{ asked, got, via }。
   2026-11-17 实测：全量 540 把一轮会命中 500 处以上，早期版本「记满 500 就不记了」，
   于是统计器只能报「不少于 500」——一个打满的计数器等于没有计数器。改为**计数与采样分开**：
     · CNT 永远精确累加（total／hist／review），不受采样上限影响；
     · SEEN 只存去重后的 asked 全路径（现网 200 上下，有界），用来报「涉 N 个方案名」；
     · LOG 只留最后 500 条样本供人调试，丢了也不影响任何对外读数。 */
const LOG = [];
const LOG_CAP = 500;
const CNT = { total: 0, hist: 0, review: 0, place: 0 };
const SEEN = {};

function note(asked, got, via) {
  CNT.total += 1;
  if (via === 'hist') CNT.hist += 1;
  else if (via === 'review') CNT.review += 1;
  else if (via === 'place') CNT.place += 1;
  const k = String(asked || '');
  if (k) SEEN[k] = 1;
  if (LOG.length >= LOG_CAP) return;
  LOG.push({ asked: k, got: String(got || ''), via: via });
}

function fallbackLog() {
  return LOG.slice();
}

/* 精确读数。sampled 是 LOG 的条数，与 total 不等只说明样本被裁过，不影响 total。 */
function fallbackStats() {
  return {
    total: CNT.total,
    hist: CNT.hist,
    review: CNT.review,
    place: CNT.place,
    names: Object.keys(SEEN),
    sampled: LOG.length,
  };
}

function resetFallbackLog() {
  LOG.length = 0;
  CNT.total = 0;
  CNT.hist = 0;
  CNT.review = 0;
  CNT.place = 0;
  Object.keys(SEEN).forEach(function (k) { delete SEEN[k]; });
}

function isDocsPlanPath(abs) {
  const n = String(abs || '').replace(/\\/g, '/');
  if (!/\/docs\//.test(n)) return false;
  if (/\/docs\/历史方案\//.test(n)) return false;
  if (/\/docs\/[^/]*-待核文件\//.test(n)) return false;
  if (!/\.md$/i.test(n)) return false;
  if (NON_PLAN_BASE.test(path.basename(n))) return false;
  return true;
}


function histTwin(abs) {
  const base = path.basename(String(abs || ''));
  if (!base) return '';
  const n = String(abs || '').replace(/\\/g, '/');
  const i = n.lastIndexOf('/docs/');
  if (i < 0) return '';
  const rootDocs = n.slice(0, i + 6);
  return path.join(rootDocs.replace(/\//g, path.sep), HIST, base);
}

function reviewTwin(abs) {
  const base = path.basename(String(abs || ''));
  if (!base || !/\.md$/i.test(base)) return '';
  const n = String(abs || '').replace(/\\/g, '/');
  const i = n.lastIndexOf('/docs/');
  if (i < 0) return '';
  const rootDocs = n.slice(0, i + 6);
  const stem = base.replace(/\.md$/i, '');
  return path.join(rootDocs.replace(/\//g, path.sep), stem + '-待核文件', base);
}

function placeTwin(abs) {
  const base = path.basename(String(abs || ''));
  if (!base || !/\.md$/i.test(base)) return '';
  const n = String(abs || '').replace(/\\/g, '/');
  const i = n.lastIndexOf('/docs/');
  if (i < 0) return '';
  const rootDocs = n.slice(0, i + 6);
  for (let k = 0; k < PLACE_DIRS.length; k += 1) {
    const p = path.join(rootDocs.replace(/\//g, path.sep), PLACE_DIRS[k], base);
    if (origExists(p)) return p;
  }
  return '';
}

function resolveDocsPath(abs) {
  // readFileSync 同时接受文件描述符。只有文档路径才需要额外的存在性查询。
  if (typeof abs!=='string' && !Buffer.isBuffer(abs)) return abs;
  if (!isDocsPlanPath(abs) || origExists(abs)) return abs;
  const rev = reviewTwin(abs);
  if (rev && origExists(rev)) { note(abs, rev, 'review'); return rev; }
  const placed = placeTwin(abs);
  if (placed) { note(abs, placed, 'place'); return placed; }
  const twin = histTwin(abs);
  if (twin && origExists(twin)) { note(abs, twin, 'hist'); return twin; }
  return abs;
}

function installFsFallback() {
  if (installed) return;
  origRead = fs.readFileSync;
  origExists = fs.existsSync;
  origStat = fs.statSync;
  fs.existsSync = function (p) {
    if (origExists(p)) return true;
    if (!isDocsPlanPath(p)) return false;
    const rev = reviewTwin(p);
    if (rev && origExists(rev)) { note(p, rev, 'review'); return true; }
    const placed = placeTwin(p);
    if (placed) { note(p, placed, 'place'); return true; }
    const twin = histTwin(p);
    if (twin && origExists(twin)) { note(p, twin, 'hist'); return true; }
    return false;
  };
  fs.statSync = function (p, opts) {
    return origStat.call(fs, resolveDocsPath(p), opts);
  };
  fs.readFileSync = function (p, enc) {
    return origRead.call(fs, resolveDocsPath(p), enc);
  };
  installed = true;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  installFsFallback();
  const root = path.join(__dirname, '..', '..');
  const ghost = path.join(root, 'docs', '鲁班锁-三类车道收口实施方案.md');
  const hist = path.join(root, 'docs', HIST, '鲁班锁-三类车道收口实施方案.md');
  const exists=origExists;
  const fd=fs.openSync(__filename,'r');
  try {
    let calls=0;
    origExists=p=>{ calls++;return exists(p); };
    const original=origRead(__filename);
    pass('文件描述符和普通代码路径按原字节读取，零次探测文档',
      fs.readFileSync(fd).equals(original) && fs.readFileSync(__filename).equals(original) && calls===0);
  } finally {
    origExists=exists;
    fs.closeSync(fd);
  }
  pass('回落前历史方案有稿', origExists(hist));
  /* 2026-11-25b（横向恒真修复）：原式 `!origExists(ghost) || true` 两端都绿＝从未验证。
     本意为"根上稿不在也能回落"，真正要证的是历史稿在（回落源存在）——下一行
     `existsSync 回落历史方案` 才是回落行为验；这里改成对回落源的非重言断言。 */
  pass('回落源（历史方案）在盘', origExists(hist) === true);
  resetFallbackLog();
  pass('existsSync 回落历史方案', fs.existsSync(ghost) === true);
  pass('statSync 回落是文件', fs.statSync(ghost).isFile() === true);
  pass('readFileSync 回落有正文', String(fs.readFileSync(ghost, 'utf8') || '').indexOf('三类车道') >= 0);
  pass('回落必须被记录（不许静默替换）', fallbackLog().length > 0 && fallbackLog()[0].via === 'hist');
  /* README 不是方案：docs/README.md 与 docs/历史方案/README.md 是两篇不同的文档，串味即错 */
  pass('非方案件不回落（README）', isDocsPlanPath(path.join(root, 'docs', 'README.md')) === false);
  pass('方案件仍回落（普通名）', isDocsPlanPath(path.join(root, 'docs', '某实施方案.md')) === true);
  /* 计数器不许被采样上限吃掉：跑满 600 次回落应得 total=600，样本只留 500。
     2026-11-17 全量一轮真实撞上限（旧版只能报「不少于 500」），这条就是那次的上限回归。 */
  resetFallbackLog();
  for (let i = 0; i < 600; i += 1) resolveDocsPath(ghost);
  const st = fallbackStats();
  pass('计数不受采样上限影响（600 次回落得 total=600，样本 ≤500）', st.total === 600 && st.sampled <= 500);
  pass('去重名单按 asked 算（同一 asked 600 次只算一个名）', st.names.length === 1 && st.hist === 600);
  resetFallbackLog();
  return { ok: ok, lines: lines };
}

module.exports = {
  installFsFallback: installFsFallback,
  resolveDocsPath: resolveDocsPath,
  isDocsPlanPath: isDocsPlanPath,
  histTwin: histTwin,
  reviewTwin: reviewTwin,
  fallbackLog: fallbackLog,
  fallbackStats: fallbackStats,
  resetFallbackLog: resetFallbackLog,
  selfCheck: selfCheck
};
