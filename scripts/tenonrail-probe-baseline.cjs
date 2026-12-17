'use strict';
/**
 * tenonrail-probe-baseline · 现网计数双榜（刀 C）
 * （docs/鲁班锁-真正确性检查实施方案.md）
 *
 * 取数只转调现网只读件 scripts/query-crash-logs.cjs（它自己 SSH + 参数化 PDO + dump），
 * 本件不写第二套连接、不拼 SQL 字符串。
 * 洪泛榜＝单 reason 占比/日均超阈值；沉默榜＝代码里有 accept 调用点而窗内 0 行。
 * 取数不可达时：红枝写 判据缺席，绝不退成空榜当「现网没病」（§已拍板 第 6 条）。
 *
 * 用法：node scripts/tenonrail-probe-baseline.cjs [--hours=72] [--json] [--top=25]
 */
const fs = require('fs');
const path = require('path');
// 查询由 withQuery 提供独立回执。
const c = require('./lib/tenonrail-probe-contract.cjs');

const ROOT = path.resolve(__dirname, '..');
const QUERY_REL = 'scripts/query-crash-logs.cjs';
const FLOOD_SHARE = 0.03;   // 单 reason 占窗内 accept 事件 ≥3% 即上洪泛榜
const FLOOD_DAILY = 20;     // 或日均 ≥20 条

// 调用方要的是明细。超过十二小时默认只返回汇总，必须显式取明细并核整窗。
// 若服务端截断，按整秒分成不重叠的两段，合并前校验总数，缺任一段不退空榜。
function readDetail(opts, fetch) {
  const request = fetch || require('./lib/tenonrail-log-auto-query.cjs').withQuery;
  let budget = 31;
  const source = opts.source || '', probe = opts.probe || '';
  if (source && !/^[a-z0-9_-]+$/i.test(source)) throw Error('非法日志来源');
  const clock = n => new Date(n*1000).toISOString().slice(0,19).replace('T',' ');
  const seconds = t => Date.parse(t.replace(' ','T')+'Z')/1000;
  function collect(range) {
    if (--budget < 0) throw Error('明细过多，窗口分段仍被截断');
    const args = ['--detail','--max-rows=5000'];
    if (range.since && range.until) args.push('--since='+range.since, '--until='+range.until);
    else if (!range.since && !range.until && /^\d+(\.\d+)?$/.test(String(range.hours)) && Number(range.hours)>0)
      args.push('--hours='+range.hours);
    else throw Error('需要完整时间窗或正数小时数');
    if (source) args.push('--source='+source);
    if (probe) args.push('--probe='+probe);
    const data = request(args, (m,d)=>d);
    if (!data || data.mode!=='detail' || !Array.isArray(data.items) || !Number.isSafeInteger(data.windowCount)
      || data.table===false || data.windowCount<data.items.length || data.probe!==probe || data.source!==source
      || !data.since || !data.until || (range.since && (range.since!==data.since || range.until!==data.until))) {
      throw Error('缺日志明细或查询范围不匹配');
    }
    const start=seconds(data.since), end=seconds(data.until);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start>end) throw Error('日志时段不合法');
    if (!data.truncated) {
      if (data.items.length!==data.windowCount || data.items.some(row=>!row?.created_at ||
        row.created_at<data.since || row.created_at>data.until || (source && row.source!==source))) {
        throw Error('明细数量、时间或来源不符');
      }
      return data;
    }
    if (start===end) throw Error('单秒明细仍被截断');
    const middle = Math.floor((start+end)/2);
    const recent = collect({since:clock(middle+1),until:data.until});
    const older = collect({since:data.since,until:clock(middle)});
    const items = recent.items.concat(older.items);
    if (data.windowCount!==items.length) throw Error('两段明细合并后与原窗计数不符');
    return {...data, items, truncated:false, segments:(recent.segments||1)+(older.segments||1)};
  }
  return collect(opts);
}

/** 转调现网取数件；返回 {rows} 或 {absent:原因}（判据缺席，不返回空数组当通过） */
function readProbeRows(a, b) {
  const root = typeof a === 'string' ? a : ROOT;
  const hours = typeof a === 'string' ? b : a;
  if (!fs.existsSync(path.join(root,QUERY_REL))) return {absent:'取数件缺失 '+QUERY_REL};
  try {
    if (fs.realpathSync(root)!==fs.realpathSync(ROOT)) throw Error('拒绝跨机器共用日志');
    const data = readDetail({hours,source:'accept'});
    return {rows:data.items,window:{since:data.since,until:data.until,hours}};
  } catch (e) { return {absent:'取数不可达 '+e.message}; }
}

function selfCheck() {
  const assert = require('node:assert/strict');
  const a = '2026-12-15 21:15:00', b = '2026-12-15 21:15:01';
  const base = {mode:'detail',since:a,until:b,windowCount:2,source:'accept',probe:'',truncated:true,items:[]};
  const get = run => readDetail({hours:72,source:'accept'},run);
  let calls = 0;
  const window = get((args,consume)=>{
    calls++;
    assert.ok(args.includes('--detail') && args.includes('--source=accept'));
    if (calls===1) return consume({},base);
    const t = calls===2 ? b : a;
    assert.ok(args.includes('--since='+t) && args.includes('--until='+t));
    return consume({}, {...base,since:t,until:t,truncated:false,windowCount:1,
      items:[{created_at:t,source:'accept'}]});
  });
  assert.equal(calls,3);
  assert.deepEqual(window.items.map(r=>r.created_at),[b,a]);
  for (const bad of [{mode:'aggregate'}, {truncated:false}, {since:b}, {source:'js'}]) {
    assert.throws(()=>get((args,consume)=>consume({}, {...base,...bad})));
  }
  assert.equal(get((args,consume)=>consume({}, {...base,truncated:false,windowCount:0})).items.length,0);
  console.log('[OK] 宽窗强取明细，截断按秒分段，拒绝聚合、缺明细、错源和单秒截断，保留真空窗');
}

function reasonOf(row) {
  let ex = row.extra || row.ex || '';
  if (typeof ex === 'string') {
    try { ex = JSON.parse(ex); } catch (e) { ex = {}; }
  }
  if (ex && ex.reason) return String(ex.reason);
  const msg = String(row.message || '');
  const m = msg.match(/\[accept\]\s+\S+\s+(\S+)/);
  return m ? m[1] : '';
}
function probeOf(row) {
  const msg = String(row.message || '');
  const m = msg.match(/\[accept\]\s+(\S+)/);
  if (m) return m[1];
  let ex = row.extra || {};
  if (typeof ex === 'string') { try { ex = JSON.parse(ex); } catch (e) { ex = {}; } }
  return String(ex.probe || ex.source || '');
}

function rankFlood(rows) {
  const total = rows.length || 1;
  const cnt = {};
  rows.forEach(function (r) {
    const key = probeOf(r) + ':' + (reasonOf(r) || '(无 reason)');
    cnt[key] = (cnt[key] || 0) + 1;
  });
  return Object.keys(cnt).map(function (k) {
    return { key: k, n: cnt[k], share: cnt[k] / total };
  }).filter(function (x) { return x.share >= FLOOD_SHARE || x.n >= FLOOD_DAILY; })
    .sort(function (a, b) { return b.n - a.n; });
}

/** 沉默榜：代码里有这个 reason 的 accept 调用点，现网窗内 0 行 */
function rankSilent(rows) {
  const seen = {};
  rows.forEach(function (r) { seen[reasonOf(r)] = (seen[reasonOf(r)] || 0) + 1; });
  const contracts = c.extractProbeContracts(ROOT);
  const absent = {};
  contracts.forEach(function (k) {
    if (!k.reason) return;
    if ((seen[k.reason] || 0) > 0) return;
    if (c.persistRoute(ROOT, k.reason, k.probe, k.persist) !== '崩溃表') return;   // 噪声/早退/follow通道/声明不入库，都不算沉默
    absent[k.reason] = absent[k.reason] || { reason: k.reason, probe: k.probe, sites: [] };
    absent[k.reason].sites.push(k.file + ':' + k.line);
  });
  return Object.keys(absent).map(function (k) { return absent[k]; })
    .sort(function (a, b) { return b.sites.length - a.sites.length; });
}

/**
 * 共现榜（第四路）：每个 reason 在现网 extra 里带哪些门字段、取值分布如何。
 * 人排障看的就是这个（「窗内 tid-mis 全是 cutP=1」），但以前只存在于人眼里。
 * 判据：某字段在该 reason 的样本里 100% 取同一个非常量值，且样本 ≥ MIN ⇒ 上榜。
 * 这类「恒真伴随」是误报的最强信号：门字段已经说明这条根本不是故障。
 */
const CO_FIELDS = ['playing', 'cutP', 'pos', 'currentTime', 'wantPlaying', 'tabHome', 'seekHit',
  'pinyinOn', 'yiWt', 'yiLine', 'labelDx', 'native', 'hid', 'n', 'didPrepare', 'afterNatEmpty',
  'packCueN', 'engTid', 'plugTid', 'jsTid', 'heardId', 'authMs', 'totalMs', 'hasPaint', 'paintEmpty'];
const CO_MIN = 5;

function rankCoOccurrence(rows) {
  const by = {};
  rows.forEach(function (r) {
    const reason = reasonOf(r);
    if (!reason) return;
    let ex = r.extra || {};
    if (typeof ex === 'string') { try { ex = JSON.parse(ex); } catch (e) { ex = {}; } }
    by[reason] = by[reason] || { reason: reason, n: 0, fields: {} };
    by[reason].n += 1;
    CO_FIELDS.forEach(function (f) {
      if (ex[f] === undefined || ex[f] === null || ex[f] === '') return;
      const v = String(ex[f]);
      by[reason].fields[f] = by[reason].fields[f] || {};
      by[reason].fields[f][v] = (by[reason].fields[f][v] || 0) + 1;
    });
  });
  const out = [];
  Object.keys(by).forEach(function (reason) {
    const g = by[reason];
    if (g.n < CO_MIN) return;
    Object.keys(g.fields).forEach(function (f) {
      const vals = Object.keys(g.fields[f]);
      if (vals.length !== 1) return;
      const v = vals[0];
      if (v === '0' || v === '' || v === 'undefined') return;  // 恒 0 也要人看，但「恒非 0」才是「门已经说明不是故障」
      out.push({ reason: reason, 字段: f, 恒为: v, n: g.n });
    });
  });
  return out.sort(function (a, b) { return b.n - a.n; });
}

function main() {
  if (process.argv.includes('--self-check')) { selfCheck(); return 0; }
  const argHours = (process.argv.find(function (a) { return /^--hours=/.test(a); }) || '--hours=72').split('=')[1];
  const hours = Number(argHours);
  const top = Number((process.argv.find(function (a) { return /^--top=/.test(a); }) || '--top=25').split('=')[1]);
  const got = readProbeRows(hours);
  if (got.absent) {
    process.stdout.write('[判据缺席] ' + got.absent + '\n');
    process.stdout.write('  高 取数不可达时禁止退成空榜：本件按 §已拍板 第 6 条走红枝，不产「没病」结论\n');
    return 2;
  }
  const flood = rankFlood(got.rows);
  const co = rankCoOccurrence(got.rows);
  const silent = rankSilent(got.rows);
  if (process.argv.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify({ window: got.window, total: got.rows.length, flood: flood, silent: silent, co: co }, null, 2) + '\n');
    return 0;
  }
  process.stdout.write('[窗口] ' + got.window.since + ' → ' + got.window.until + '（accept 事件 ' + got.rows.length + ' 条）\n');
  process.stdout.write('[洪泛榜] 占比 ≥' + (FLOOD_SHARE * 100) + '% 或 ≥' + FLOOD_DAILY + ' 条：' + flood.length + ' 条\n');
  flood.slice(0, top).forEach(function (f) {
    process.stdout.write('  ' + (f.n >= FLOOD_DAILY ? '高' : '中') + ' ' + f.key + ' ×' + f.n + '（占 ' + (f.share * 100).toFixed(1) + '%）\n');
  });
  process.stdout.write('[沉默榜] 代码有调用点、窗内 0 行且本该入库：' + silent.length + ' 条\n');
  silent.slice(0, top).forEach(function (s) {
    process.stdout.write('  低 ' + s.reason + '（probe=' + (s.probe || '?') + '，' + s.sites.length + ' 处：' + s.sites.slice(0, 2).join(' , ') + '）\n');
  });
  return 0;
}

module.exports = {
  readDetail,
  readProbeRows: readProbeRows,
  rankCoOccurrence: rankCoOccurrence,
  rankFlood: rankFlood,
  rankSilent: rankSilent,
  reasonOf: reasonOf,
  probeOf: probeOf,
};

if (require.main === module) process.exit(main());
