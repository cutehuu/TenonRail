#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-11-27T15:20:25.475Z */
/**
 * crashLogProbe —— 崩溃日志精细探针：按user筛按探针分桶抠extra字段排时序沉淀手查崩溃日志能力
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积上限。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
/**
 * 崩溃日志精细探针：把 query-crash-logs 的 dump items 做「按用户筛 + 按探针分桶 + extra字段抠取 + 时序」。
 * 这是今天手查崩溃日志（user9 的 queue.activate stale / load-fail）沉淀的机器能力。
 * 机器只做结构性统计（分桶/抠字段/排序），根因判断仍是 agent 的活——不替 agent 判。
 * @param {object} input { items:[{user_id,message,extra,created_at}], userId?, probePattern?, fields? }
 * @returns {{total:number, buckets:object[], timeline:object[], users:object}}
 */
// [accept] 是上报通道，真正探针在其后。旧版 [探针] 格式仍可读。
function probeName(message) {
  if(message && typeof message==='object'){
    const row=message;
    if(row.log_table==='crash'){
      if(row.source==='exoplayer')return 'exoplayer';
      if(row.level==='fatal'||/\b(?:fatal exception|uncaught|crash)\b/i.test(row.message))return 'crash';
    }
    message=row.message;
  }
  const msg = String(message || '').trim().replace(/^\[accept\]\s*/i, '');
  const match = /^(?:\[([a-z0-9._-]+)\]|([a-z0-9._-]+)(?=\s|$))/i.exec(msg);
  return match ? match[1] || match[2] : 'unknown';
}

function crashLogProbe(input) {
  const o = input || {};
  const all = (o.items || []).map(function (r) {
    let ex = {};
    try { ex = typeof r.extra === 'object' ? r.extra : JSON.parse(String(r.extra || '{}')); } catch (e) { ex = {}; }
    if (!ex || typeof ex !== 'object') ex = {};
    const msg = String(r.message || '');
    return { uid: String(r.user_id ?? ''), msg: msg, ex: ex, at: String(r.created_at || ''), probe: probeName(r) };
  });
  const uid = o.userId == null ? '' : String(o.userId);
  const rows = uid ? all.filter(function (r) { return r.uid === uid; }) : all;
  const pattern = o.probePattern ? new RegExp(o.probePattern) : null;
  const picked = pattern ? rows.filter(function (r) { return pattern.test(r.msg); }) : rows;
  const fields = (o.fields || ['reason', 'key', 'wantId', 'liveId', 'engTid', 'cutFromId', 'cutPMs', 'trackId', 'phase', 'http']).map(String);
  const buckets = Object.create(null);
  picked.forEach(function (r) {
    const k = r.probe;
    if (!buckets[k]) buckets[k] = { probe: k, n: 0, samples: [] };
    buckets[k].n += 1;
    if (buckets[k].samples.length < 5) {
      const pickedFields = {};
      fields.forEach(function (f) { if (r.ex[f] != null) pickedFields[f] = r.ex[f]; });
      buckets[k].samples.push({ at: r.at, msg: r.msg.slice(0, 90), fields: pickedFields });
    }
  });
  const users = Object.create(null);
  rows.forEach(function (r) { users[r.uid] = (users[r.uid] || 0) + 1; });
  const timeline = picked.slice().sort(function (a, b) { return a.at < b.at ? -1 : (a.at > b.at ? 1 : 0); })
    .slice(-20).map(function (r) {
      return { at: r.at, probe: r.probe, reason: r.ex.reason || '', wantId: r.ex.wantId, liveId: r.ex.liveId,
        engTid: r.ex.engTid, cutFromId: r.ex.cutFromId, trackId: r.ex.trackId };
    });
  return {
    total: all.length, filtered: picked.length,
    buckets: Object.keys(buckets).map(function (k) { return buckets[k]; }).sort(function (a, b) { return b.n - a.n; }),
    timeline: timeline, users: users,
  };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('原生播放异常按来源归类，不取错误文案首词',probeName({message:'Source error',log_table:'crash',source:'exoplayer'})==='exoplayer'
    && probeName({message:'Fatal Exception',log_table:'crash'})==='crash'
    && probeName({message:'[accept] playlist.pick fail',log_table:'accept'})==='playlist.pick');
  /* 真实形态夹具：user_id + JSON字符串extra + 两种探针名（照今天 user9 实测形态造，不用简化夹具） */
  const logs = [
    { user_id: 9, message: '[accept] queue.activate stale', extra: '{"reason":"stale","key":"activate-stale","wantId":4872,"liveId":5934,"tab":"genre"}', created_at: '2026-11-27 18:57:11' },
    { user_id: 9, message: '[accept] queue.activate stale', extra: '{"reason":"stale","wantId":5034,"liveId":6537}', created_at: '2026-11-27 17:52:22' },
    { user_id: 9, message: '[player-start.load] load-fail', extra: '{"phase":"no-http","http":0,"authMs":0,"totalMs":73}', created_at: '2026-11-27 18:57:12' },
    { user_id: 7, message: '[accept] queue.activate stale', extra: '{"reason":"stale","wantId":1,"liveId":2}', created_at: '2026-11-27 18:50:00' },
  ];
  const all = crashLogProbe({ items: logs });
  const bucketN = function (r, name) {
    const b = (r && r.buckets || []).filter(function (x) { return x && x.probe === name; })[0];
    return b ? b.n : -1;   /* 结构不在就返回 -1 ⇒ 断言干净 FAIL，不抛 TypeError 假红 */
  };
  ck('正反例：分桶计数对（stale×3、load-fail×1）', bucketN(all, 'queue.activate') === 3
    && bucketN(all, 'player-start.load') === 1 && bucketN(all, 'accept') === -1);
  const player = crashLogProbe({items: [
    {message: '[accept] native-play.cut cut-stuck', extra: '{"reason":"cut-stuck","wantId":"2","engTid":"1","cutFromId":"1"}'},
    {message: '[accept] playlist.pick fail', extra: {reason:'fail', trackId:'2'}},
    {message: '[accept] [statusbar.layer] rejected', extra: 'null'},
    {message: '[constructor] stray'}, {message: '[__proto__] invalid'}
  ]});
  ck('切曲、点选、状态栏各自统计，保留引擎编号', player.filtered === 5 && bucketN(player,'native-play.cut') === 1
    && bucketN(player,'playlist.pick') === 1 && bucketN(player,'statusbar.layer') === 1
    && player.timeline.some(row=>row.engTid==='1' && row.cutFromId==='1' && row.wantId==='2'));
  const u9 = crashLogProbe({ items: logs, userId: 9 });
  const firstSample = u9 && u9.buckets && u9.buckets[0] && u9.buckets[0].samples || [];
  ck('正反例：按user_id筛 + extra字段抠取（wantId/liveId）', u9.filtered === 3
    && firstSample.some(function (s) { return s.fields.wantId === 4872 && s.fields.liveId === 5934; }));
  ck('正反例：探针正则过滤只留 stale', crashLogProbe({ items: logs, userId: 9, probePattern: 'stale' }).filtered === 2);
  const tl = (u9 && u9.timeline) || [];
  ck('反例：时序按时间升序且带错位证据', tl.length === 3 && !!(tl[0] && tl[2])
    && tl[0].at < tl[2].at && tl[0].wantId === 5034);
  ck('反例：空输入不造日志', crashLogProbe(null).total === 0);
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：单件体积不超模具上限（防上帝类）',
    self.split(/\r?\n/).length <= 150);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "crashLogProbe", probeName, crashLogProbe: crashLogProbe, selfCheck: selfCheck };
if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  process.exit(r.ok ? 0 : 1);
}

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
