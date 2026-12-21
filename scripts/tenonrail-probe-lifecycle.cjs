'use strict';
/**
 * tenonrail-probe-lifecycle · 生命周期与共享态四列榜（刀 D）
 * （docs/鲁班锁-真正确性检查实施方案.md）
 *
 * 查的是「读一个可变共享态当门」的点位：谁写 / 何时清 / 窗口内读到什么 / 成功路径会不会清。
 * 这四列是 §4.2-604 与 §4.2-617 早就定过的格式，但从没有一台机器把全仓点位扫一遍，
 * 所以「过期签挡 arm」「在飞被甩开」「成功不复位 abort」这类病只能等排障撞见。
 *
 * 判据只住 scripts/lib/tenonrail-probe-contract.cjs 的抽取根；本件只列点位与缺列。
 * 2026-10-19（docs/鲁班锁-生命周期四列账本实施方案.md L1-L4）：`abort` 按对象界定、`本机缓存` 按"落本机的正文/货架/列表缓存"收窄（键名单实测出来的，不是猜的）、
 * `signedUrlStillFresh` 登记成谓词，读写分类改成"字段在赋值号左边才算写"——旧启发式当轮实测三个反例，账件的「谁写」列禁止由它自动生成。
 * 用法：node scripts/tenonrail-probe-lifecycle.cjs [--json]
 */
const fs = require('fs');
const path = require('path');
const c = require('./lib/tenonrail-probe-contract.cjs');

const ROOT = path.resolve(__dirname, '..');
const LEDGER_REL = 'docs/plan-exec/生命周期账.jsonl';

// 读来当门用的可变共享态（新增要写理由，不许为少报而删）
const GATE_READS = [
  { re: /lastAuth\s*\.\s*abort\b/, 名: 'lastAuth.abort', 说: '鉴权累加器的取消旗：置位后谁复位（同名不同物的 acc.abort／base.abort／recAcc.abort／ctrl.abort 不在本组，各自归案）' },
  { re: /_audioExpiresAt/, 名: '_audioExpiresAt', 说: '签到期时刻：0 时退回 URL 的 Expires=' },
  { re: /signedUrlStillFresh\s*\(/, 名: 'signedUrlStillFresh', 说: '新鲜度门（谓词，读 track.playback_url 与 track._audioExpiresAt，取不到到期时刻就退回 URL 里的 Expires=；本组无写入面）' },
  { re: /resolveInflight/, 名: 'resolveInflight', 说: '在飞袋：谁清、播点能不能接上' },
  { re: /_cutPending/, 名: '_cutPending', 说: '切窗旗：结算与记账都在读' },
  { re: /playback_url/, 名: 'playback_url', 说: '地址字段：列表签会过期，谁覆盖谁清空' },
  { re: /(?:localStorage|sessionStorage)\s*\.\s*\w*Item\(\s*(?:'[^']*(?:[Cc]ache|pool|seed)|\w*CACHE_KEY|QUEUE_SNAP_KEY|LOCAL_HISTORY_KEY|SEARCH_RECENT_KEY|SCENIC_BY_TRACK)/, 名: '本机缓存', 说: '落本机的正文/货架/列表缓存：TTL 后是否还当现值用（签从不落本机——三个鉴权件 grep Storage 零命中；特性开关与进度游标类键按 §已拍板 6 不进本组）' },
  { re: /_loadWantId/, 名: '_loadWantId', 说: '要点 id：唯一写入面与读到旧值的窗口' },
];

/** 行尾/块注释都不算代码；但只在引号成对时才砍 `//`，否则会把 `'https://…'` 这种字符串切掉。 */
function stripComments(ln) {
  let out = String(ln).replace(/\/\*[\s\S]*?\*\//g, '');
  const m = /\/\//.exec(out);
  if (m) {
    const before = out.slice(0, m.index);
    if ((before.match(/["']/g) || []).length % 2 === 0) out = before;
  }
  return out;
}

/** 只有"本组匹配到的那个字段落在赋值号左边"才算写；`===`/`!==`/`>=`/`<=` 与 `a ? b : c` 一律算读。
 *  另一类真写是变异方法：本组匹配到的文本里带 `setItem(`／`removeItem(`（本机缓存组的键就是这么传的），
 *  它不在赋值号左边却确实改状态——落刀轮实测「只认赋值」会把这组的写点报成 0 处。 */
function isWriteOf(code, re) {
  const m = re.exec(code);
  if (!m) return false;
  if (/\.s?etItem\s*\(|\.removeItem\s*\(/.test(m[0])) return true;
  const before = code.slice(0, m.index);
  if (/(?:!=|==|>=|<=)\s*$/.test(before)) return false;
  const tail = code.slice(m.index + m[0].length);
  return /^(?:\s*(?:\[[^\]]*\]|\.\w+)*)\s*=(?!=)/.test(tail);
}

function scanLifecycle() {
  const sites = [];
  c.scanRoots().forEach(function (dir) {
    c.walk(dir, ROOT, []).forEach(function (rel) {
      const src = fs.readFileSync(path.join(ROOT, rel.replace(/\//g, path.sep)), 'utf8');
      src.split(/\r?\n/).forEach(function (ln, i) {
        const code = stripComments(ln);
        if (!code.trim() || /^\s*(\*|\/\*)/.test(code)) return;
        GATE_READS.forEach(function (g) {
          if (!g.re.test(code)) return;
          const isRead = !isWriteOf(code, g.re);
          sites.push({ 名: g.名, 说: g.说, file: rel, line: i + 1, 像读取: isRead, expr: code.trim().slice(0, 140) });
        });
      });
    });
  });
  return sites;
}

function readLedger() {
  const abs = path.join(ROOT, LEDGER_REL.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return [];
  return fs.readFileSync(abs, 'utf8').split(/\r?\n/).filter(Boolean).map(function (l) {
    try { return JSON.parse(l); } catch (e) { return null; }
  }).filter(Boolean);
}

/** 把点位与账对齐：账里没有该 site（按 名+file+行号区间）＝缺列 */
function rankLifecycleMissing() {
  const sites = scanLifecycle();
  const ledger = readLedger();
  const byName = {};
  ledger.forEach(function (r) { byName[r.名] = r; });
  const groups = {};
  sites.forEach(function (s) {
    groups[s.名] = groups[s.名] || { 名: s.名, 说: s.说, sites: [], 账: null };
    groups[s.名].sites.push(s);
  });
  return Object.keys(groups).map(function (k) {
    const g = groups[k];
    const row = byName[k];
    const cols = ['谁写', '何时清', '窗口内读到什么', '成功路径会不会清'];
    g.账 = row || null;
    g.缺列 = row ? cols.filter(function (col) { return !String(row[col] || '').trim() || /待填|待核/.test(String(row[col])); }) : cols;
    g.级别 = !row ? '高' : (g.缺列.length ? '中' : '低');
    return g;
  }).sort(function (a, b) { return (b.缺列.length - a.缺列.length) || (b.sites.length - a.sites.length); });
}

function main() {
  const rank = rankLifecycleMissing();
  if (process.argv.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify(rank.map(function (g) {
      return { 名: g.名, 点位: g.sites.length, 缺列: g.缺列, 级别: g.级别, 样例: g.sites.slice(0, 3).map(function (s) { return s.file + ':' + s.line; }) };
    }), null, 2) + '\n');
    return 0;
  }
  const 全缺 = rank.filter(function (g) { return g.缺列.length === 4; });
  process.stdout.write('[生命周期] 共享态名 ' + rank.length + ' 组、点位 ' + rank.reduce(function (a, g) { return a + g.sites.length; }, 0) + ' 处；账本完全没登记 ' + 全缺.length + ' 组（账件：' + LEDGER_REL + '）\n');
  rank.forEach(function (g) {
    process.stdout.write('  ' + g.级别 + ' ' + g.名 + ' 点位 ' + g.sites.length + ' 处，缺列 ' + (g.缺列.length ? g.缺列.join('/') : '无') + '（' + g.说 + '）\n');
  });
  return 0;
}

module.exports = {
  GATE_READS: GATE_READS, scanLifecycle: scanLifecycle, readLedger: readLedger,
  rankLifecycleMissing: rankLifecycleMissing, LEDGER_REL: LEDGER_REL,
  isWriteOf: isWriteOf, stripComments: stripComments,
};

if (require.main === module) process.exit(main());
