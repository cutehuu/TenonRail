#!/usr/bin/env node
'use strict';
/**
 * 查日志自动零件（2026-12-03 主人令）
 *
 * 主人：「查日志不该手动调参数——自动查最近2h，查不到扩12h，再扩24h，其他参数也自动确定。」
 * 本件把 query-crash-logs.cjs 的参数确定 + 渐进扩窗全自动化，调用方只给症状。
 *
 * 自动规则：
 *   ① 未指定范围按最近 2h → 12h → 24h → 48h → 72h 扩窗，同一窗一次取明细
 *   ② 明确指定时间、版本、用户以此为界，不回退无关版本，不用旧件填补失败
 *   ③ 按实际探针名分桶，区分空窗、无命中、缺明细、已截断和取数失败
 *
 * 用法：
 *   node scripts/lib/tenonrail-log-auto-query.cjs --symptom="<症状>" [--json]
 *   node scripts/lib/tenonrail-log-auto-query.cjs --self-check
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const QUERY = path.join(ROOT, 'scripts', 'query-crash-logs.cjs');
const crypto = require('crypto');
const os = require('os');
const { probeName } = require('./tenonrail-crash-log-probe.cjs');

const WINDOWS = [2, 12, 24, 48, 72];
const PLAYER = ['native-play.cut', 'playlist.pick', 'playlist.window', 'queue.activate', 'native-play.prefetch', 'exoplayer',
  'native-play.buffer', 'player-start.load', 'player-start.work', 'player-keep.play', 'mini-bar.loading',
  'native-play.skip', 'native-play.lock-end', 'native-play.list', 'mini-bar.expand', 'full-player.open'];

// 取实际探针名。播放列表不是视频目录，同一段原话可命中多个症状。
function overviewOnly(symptom) {
  return /^(?:请|帮我|先)?(?:看|查|查看|查询|看看)(?:一下)?(?:运行|真机)?日志[。！!？?：:]?$/u.test(String(symptom || '').trim());
}

function probeWords(symptom) {
  const s = String(symptom || '');
  if (overviewOnly(s)) return []; // 无症状指令从本次回执读实际探针，不猜业务范围。
  const map = [
    [/播放|点播|点选|切曲|错曲|播错|漂移|意[向象]链|迷你条|[上下一]首|续播|串歌|音频|没声|player|playlist|列表跳/i, PLAYER],
    [/状态栏|状态条|系统栏|statusbar/i, ['statusbar']],
    [/视频|黑屏|mp4|video/i, ['video']],
    [/(?<!播放)列表(?!跳)|详情|加载慢|加载失败|古籍|体裁|作者|合集|catalog/i, ['catalog']],
    [/音频|没声|audio/i, ['audio']],
    [/登录|鉴权|auth/i, ['auth','login','native-login']],
    [/崩溃|闪退|crash|启动即退/i, ['crash','fatal']],
    [/封面|cover/i, ['cover']]
  ];
  const hit = map.filter(([re]) => re.test(s)).flatMap(([, probes]) => probes);
  // 没定位到业务词时只查相关故障通道，不把同窗任意正常点播记作报障证据。
  return [...new Set(hit.length ? hit : ['crash', 'error'])];
}

function extraFilters(symptom) {
  const s = String(symptom || '');
  const o = {};
  const user = s.match(/\buser\s*[:=]?\s*(\d+)/i);
  const ota = s.match(/\bota\s*[:=]?\s*(\d+)\b/i);
  const apk = s.match(/\b(\d+\.\d+\.\d+)\b/);
  if (user) o.user = user[1];
  if (ota) o.ota = ota[1];
  if (apk) o.apk = apk[1];
  return o;
}

function sha256(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }

// 不猜默认 dump 位置。只有本次子进程成功交付、路径、摘要、查库范围和行数都匹配才读明细。
function readReceipt(run, expected) {
  if (run.error || run.signal || run.status !== 0) {
    const kind = /取数失败（([a-z0-9_]+)）/i.exec(run.stderr || '');
    throw Error('日志取数失败 ' + (run.error?.code || run.signal || kind?.[1] || run.status));
  }
  const lines = String(run.stdout || '').split(/\r?\n/).filter(v => v.startsWith('{'));
  if (lines.length !== 1) throw Error('日志回执缺失或不唯一');
  const meta = JSON.parse(lines[0]);
  if (meta.ok !== 1 || meta.dumpErr || !meta.ephemeral || meta.dump !== expected ||
      !fs.lstatSync(expected).isFile()) throw Error('日志回执并非本次取件');
  const bytes = fs.readFileSync(expected);
  if (sha256(bytes) !== meta.sha256 || bytes.length !== meta.bytes) throw Error('日志回执摘要失配');
  const data = JSON.parse(bytes.toString('utf8'));
  const keys = ['mode','since','until','probe','source','apk','ota','windowCount'];
  if (!Array.isArray(data.items) || meta.items !== data.items.length ||
      keys.some(k => meta[k] !== data[k]) || !!meta.truncated !== !!data.truncated) {
    throw Error('日志回执与明细不符');
  }
  return {meta, data};
}

function assertProject() {
  const paths = require('./tenonrail-paths.cjs');
  const project = paths.currentProject();
  if (project?.project !== 'your-project' || project.takenOver !== true || !project.projectHome ||
      fs.realpathSync(paths.projectHome()) !== fs.realpathSync(project.projectHome)) {
    throw Error('自动查库只适用于已接管的鲁班锁项目');
  }
  return project;
}

// 查询、使用与销毁是一次同步操作。绝不删除共用 dump 或用上次的结果代替这次失败。
function withQuery(args, fn) {
  assertProject();
  if (args.some(arg => !/^--(?:(?:since|until|from|to|hours|user|uid|users|ota|rev|apk|ver|probe|source|max-rows)=.+|detail|count-only)$/.test(arg))) {
    throw Error('不支持的排障查询参数');
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-debug-'));
  const target = path.join(dir,'rows.json');
  try {
    const run = cp.spawnSync(process.execPath, [QUERY, '--isolated-dump=' + path.basename(dir), ...args],
      {cwd:ROOT, encoding:'utf8', timeout:120000, windowsHide:true});
    const {meta, data} = readReceipt(run, target);
    return fn(meta, data);
  } finally {
    try { fs.unlinkSync(target); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    fs.rmdirSync(dir);
  }
}

function queryOnce(probe, hours, extra, detail) {
  const args = ['--hours=' + hours];
  if (probe) args.push('--probe=' + probe);
  if (detail) args.push('--detail');
  for (const [k,v] of Object.entries(extra || {})) args.push('--'+k+'='+v);
  try {
    return withQuery(args, (m,d) => ({...m, ok:true, hours, itemCount:m.items, items:d.items}));
  } catch (e) { return {ok:false, why:e.message, probe, hours, items:[]}; }
}

function recorded(file) {
  const dump = path.resolve(ROOT, file);
  const bytes = fs.readFileSync(dump);
  const data = JSON.parse(bytes.toString('utf8'));
  return {...data, ok:true, dump, sha256:sha256(bytes), ephemeral:false};
}

function normalizeClock(raw, end) {
  if (!raw) return '';
  const time = String(raw).trim().replace('T',' ');
  const full = time.length === 16 ? time + (end ? ':59' : ':00') : time;
  const stamp = Date.parse(full.replace(' ','T') + 'Z');
  if (!Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0,19).replace('T',' ') !== full) {
    throw Error('日志时段非法');
  }
  return full;
}

function filtersFor(symptom, opts) {
  const extra = extraFilters(symptom);
  for (const k of ['user','ota','apk']) {
    if (opts[k] != null && opts[k] !== '') extra[k] = String(opts[k]);
    if (extra[k] && !(k === 'user' ? /^\d+$/ : /^[\w.-]+$/).test(extra[k])) throw Error('非法日志筛选条件 '+k);
  }
  if (opts.since) extra.since = normalizeClock(opts.since);
  if (opts.until) extra.until = normalizeClock(opts.until, true);
  if (extra.until && extra.since && extra.until < extra.since) throw Error('日志时间窗颠倒');
  if (opts.hours != null && (!/^\d+(?:\.\d+)?$/.test(String(opts.hours)) || +opts.hours <= 0 || +opts.hours > 72)) {
    throw Error('自动查库时长须为正数且不超过72小时');
  }
  return extra;
}

function filterRows(rows, extra) {
  return rows.filter(r =>
    (!extra.ota || String(r.ota_revision || '') === extra.ota) &&
    (!extra.apk || String(r.app_version || '') === extra.apk) &&
    (!extra.user || String(r.user_id) === extra.user) &&
    (!extra.since || r.created_at >= extra.since) && (!extra.until || r.created_at <= extra.until));
}

// 时间是北京本地时钟。仅做秒数加减，不通过运行主机的本地时区换算。
function shift(time, seconds) {
  return new Date(Date.parse(time.replace(' ','T') + 'Z') + seconds*1000)
    .toISOString().slice(0,19).replace('T',' ');
}

function replayScope(data, opts, extra) {
  const start = normalizeClock(data.since), end = normalizeClock(data.until, true);
  if (!start || !end || start > end) throw Error('回放缺原始日志时段');
  const until = extra.until || end;
  const since = extra.since || (opts.hours != null ? shift(until,-3600*opts.hours) : start);
  if (since < start || until > end || since > until) throw Error('回放时段超出原始日志范围');
  for (const key of ['apk','ota']) {
    if (data[key] && extra[key] && String(data[key]) !== extra[key]) throw Error('回放版本与原始取件不一致');
  }
  return {...extra, since, until};
}

function rowProbe(row) { return probeName(row); }

function missingPrefix(probes, missing) {
  const targets = probes.filter(p => missing.some(re => re.test(p) || re.test(p+'.probe')));
  if (targets.length === 1) return targets[0];
  const leading = targets[0]?.split('.')[0];
  return leading && targets.every(p => p.split('.')[0] === leading) ? leading : '';
}

function checkWindow(q) {
  if (!q?.ok) throw Error(q?.why || '查库没有成功回执');
  if (!Number.isSafeInteger(q.windowCount) || q.windowCount < 0 || !Array.isArray(q.items)) throw Error('缺日志窗计数或明细');
  if (q.windowCount < q.items.length || q.items.some(r => !r || typeof r.message !== 'string')) throw Error('日志行或窗计数格式损坏');
  if (q.windowCount && !q.items.length) return 'missing-detail';
  return q.truncated || q.items.length < q.windowCount ? 'truncated' : '';
}

function retainVersion(rows, extra) {
  const copy = {...extra};
  for (const [k,col] of [['ota','ota_revision'],['apk','app_version']]) {
    const versions = new Set(rows.map(r => String(r[col] || '')));
    if (!copy[k] && versions.size===1 && /^[\w.-]+$/.test(rows[0]?.[col] || '')) copy[k] = String(rows[0][col]);
  }
  return copy;
}

// 同一窗口只读一次，后续只补未命中的症状。宽窗从上段起点前一秒向前读，避免重复计数。
function autoQuery(symptom, opts = {}) {
  const overview = overviewOnly(symptom);
  const probes = probeWords(symptom);
  const lines = ['[查日志自动] ' + (overview ? '只统计本窗实际探针' : probes.join('、'))];
  const windows = [], items = [], groups = new Map(probes.map(p => [p,[]]));
  let extra = {}, status = 'error', why = '', hours, since, until, dump, ephemeral;
  try {
    extra = filtersFor(symptom, opts);
    let missing = (opts.groups || []).map(re => new RegExp(re.source,re.flags.replace(/[gy]/g,'')));
    const spans = overview || opts.dump || opts.since || opts.until || opts.hours != null ? [Number(opts.hours || 2)] : WINDOWS;
    for (const h of spans) {
      hours = opts.dump || opts.since ? null : h;
      const extending = windows.length > 0;
      const scope = {...extra};
      if (extending && since && until) {
        scope.since = shift(until,-h*3600);
        scope.until = shift(since,-1);
      } else if (!opts.dump && scope.until && !scope.since) {
        scope.since = shift(scope.until,-h*3600);
      }
      const prefix = extending ? missingPrefix(probes,missing) : '';
      const q = opts.dump ? recorded(opts.dump) : (opts.query || queryOnce)(prefix,h,scope,true);
      const problem = checkWindow(q);
      dump = q.dump; ephemeral = !!q.ephemeral;
      const range = opts.dump ? replayScope(q,opts,scope) : scope;
      if (!opts.dump && ((q.since && range.since && q.since !== range.since) ||
          (q.until && range.until && q.until !== range.until))) throw Error('返回时段不符');
      since = range.since || q.since;
      until = until || range.until || q.until;
      const rows = filterRows(q.items, range);
      const before = items.length;
      for (const r of rows) {
        const name = rowProbe(r);
        if (extending && missing.length && !missing.some(re => re.test(name))) continue;
        if (overview && !groups.has(name)) { probes.push(name); groups.set(name,[]); }
        const p = overview ? name : probes.find(p => name === p || name.startsWith(p + '.') || name.startsWith(p + '-'));
        if (p) { groups.get(p).push(r); items.push(r); }
      }
      const matched = items.length - before;
      windows.push({since,until:range.until || q.until,probe:prefix,sha256:q.sha256,windowCount:q.windowCount,
        itemCount:q.items.length,filtered:rows.length,matchedCount:matched,
        status:problem || (matched ? 'matched' : q.items.length ? 'no-match' : 'empty')});
      lines.push('  ' + (since || h+'h') + ' 至 ' + (range.until || q.until || '当前') + '，全窗 ' + q.windowCount +
        '，明细 ' + q.items.length + '，符合筛选 ' + rows.length + '，相关 ' + matched);
      if (problem) {
        status = problem;
        why = problem==='missing-detail' ? '有日志计数但没有明细' : '明细被截断，不能断言整窗无命中';
        break;
      }
      status = items.length ? 'matched' : windows.some(w=>w.itemCount) ? 'no-match' : 'empty';
      missing = missing.filter(re => !items.some(r => re.test(rowProbe(r))));
      if (items.length && !missing.length) break;
      if (items.length) {
        extra = retainVersion(items,extra);
        if (!extra.ota && !extra.apk && items.some(r => 'ota_revision' in r || 'app_version' in r)) { why = '现有明细没有唯一版本，未跨版本扩窗'; break; }
      }
    }
  } catch (e) { status = 'error'; why = e.message; }
  const ok = ['matched','empty','no-match'].includes(status);
  const result = probes.map(probe => {
    const selected = groups.get(probe);
    return {probe, found:!!selected.length, hours, items:selected, windowCount:selected.length};
  });
  const sum = k => windows.length ? windows.reduce((n,w)=>n+w[k],0) : null;
  const digest = windows.length > 1 ? sha256(JSON.stringify(windows)) : windows[0]?.sha256;
  lines.push('  [结果] ' + status + (why ? '（'+why+'）' : ''));
  return {symptom, probes, extra, result, found:!!items.length, noSource:status==='error' && !windows.length, lines,
    ok,status,why,windows,windowCount:sum('windowCount'),itemCount:sum('itemCount'),matchedCount:items.length,items,
    hours,since,until,truncated:status==='truncated',dump,sha256:digest,ephemeral};
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  ck('窗梯度2→12→24→48→72', WINDOWS.join(',') === '2,12,24,48,72');
  ck('视频症状提video探针', probeWords('视频黑屏').indexOf('video') >= 0);
  ck('列表症状提catalog探针', probeWords('古籍列表加载慢').indexOf('catalog') >= 0);
  ck('太泛默认多探针（非恒单）', probeWords('').length >= 2);
  ck('症状带user自动滤', extraFilters('user=9 崩溃').user === '9');
  ck('症状带apk自动滤', !!extraFilters('apk 2.0.94').apk);
  ck('无过滤参数时默认空（查全量）', Object.keys(extraFilters('视频黑屏')).length === 0);
  const opts = {hours:2, ota:'1797323477', apk:'2.0.119', since:'2026-12-15 19:20', until:'2026-12-15 21:22'};
  const row = {message:'[accept] native-play.cut cut-stuck', extra:'{"wantId":"2","engTid":"1"}',
    created_at:'2026-12-15 21:21:00', app_version:'2.0.119', ota_revision:'1797323477'};
  const rows = [row, {...row, message:'[accept] playlist.pick fail'}, {...row,message:'[accept] statusbar.layer rejected'},
    {...row,ota_revision:'1'}, {...row,app_version:'2.0.118'}, {...row, created_at:'2026-12-15 21:23:00'},
    {...row,message:'[accept] video.catalog play'}];
  const query = () => ({ok:true, items:rows, windowCount:rows.length});
  const symptom = '首页状态栏白字，迷你条标题没换，播放列表点选切曲漂移';
  let calls = 0;
  const got = autoQuery(symptom, {...opts, query:(probe,hours,extra,detail)=>{
    calls++; ck('全窗一次且传真实版本及时间',probe==='' && hours===2 && detail &&
      extra.ota===opts.ota && extra.apk===opts.apk && extra.until==='2026-12-15 21:22:59');
    return query();
  }});
  ck('同时命中切曲、点选、状态栏，排除异版、窗外和视频噪声', calls===1 && got.status==='matched' &&
    got.matchedCount===3 && got.result.filter(v=>v.found).length===3 && got.items.includes(row));
  const run = partial => autoQuery(symptom,{hours:2,query:()=>({...query(),...partial})});
  ck('查库失败不读旧件',run({ok:false}).status==='error' && !run({ok:false}).found);
  ck('有计数无明细不报空窗',run({items:[]}).status==='missing-detail');
  ck('截断不报全窗完整',run({truncated:1}).status==='truncated' && !run({truncated:1}).ok);
  ck('空窗和未命中分开',run({items:[], windowCount:0}).status==='empty' &&
    run({items:rows.slice(-1),windowCount:1}).status==='no-match');
  const spans = [];
  autoQuery(symptom,{query:(_,h)=>{spans.push(h);return h===12?query():{ok:true,items:[],windowCount:0};}});
  ck('无命中扩窗，首次命中停止',spans.join(',')==='2,12');
  const windows = [];
  const plain = autoQuery('看日志',{query:(_,h)=>{windows.push(h);return query();}});
  const blank = autoQuery('看日志',{query:(_,h)=>{windows.push(h);return {ok:true,items:[],windowCount:0};}});
  const fixed = autoQuery('查看日志',{hours:6,query:(_,h)=>{windows.push(h);return query();}});
  ck('纯查日志含全部真实探针，无命中不擅自扩窗；指定时长优先',windows.join(',')==='2,2,6' &&
    plain.matchedCount===rows.length && plain.probes.includes('video.catalog') && plain.probes.includes('playlist.pick') &&
    blank.status==='empty' && fixed.hours===6 && !got.probes.includes('video.catalog'));
  const combo = {groups:[/^playlist\./, /^statusbar\./]};
  const multi = [];
  const step = (_,h,scope) => {
    multi.push([_,h,scope]);
    if (h===2) return {ok:true, since:'2026-12-15 19:22:00', until:'2026-12-15 21:22:00', items:[rows[1]],windowCount:1};
    const older = {...rows[2],created_at:'2026-12-15 15:10:00'};
    return {ok:true,items:[older,rows[1],{...older,ota_revision:'1'}],windowCount:3};
  };
  const joined = autoQuery(symptom,{...combo,query:step});
  ck('先有点选仍补状态栏，锁版本与互不重叠时段',joined.matchedCount===2 && joined.windows.length===2 &&
    multi.length===2 && multi[1][0]==='statusbar' && multi[1][2].ota===opts.ota && multi[1][2].apk===opts.apk &&
    multi[1][2].since==='2026-12-15 09:22:00' && multi[1][2].until==='2026-12-15 19:21:59');
  const incomplete = autoQuery(symptom,{...combo,query:(p,h,o)=>h===2 ? step(p,h,o) : {ok:false,why:'offline'}});
  ck('扩窗失败不丢窄窗证据',incomplete.status==='error' && !incomplete.ok && incomplete.matchedCount===1);
  const clipped = autoQuery(symptom,{...combo,query:(p,h,o)=>h===2 ? step(p,h,o) : {...step(p,h,o),truncated:1}});
  ck('扩窗截断不签完整证据',clipped.truncated && clipped.found && !clipped.ok && clipped.items.includes(rows[1]));
  const replay = {since:'2026-12-15 19:00:00',until:'2026-12-15 21:00:00'};
  let rebound = false;
  try { replayScope(replay,{hours:3},{}); } catch { rebound=true; }
  ck('回放限定原窗，小时数按原窗终点回算',rebound && replayScope(replay,{hours:1},{}).since==='2026-12-15 20:00:00');
  const err = {...row,log_table:'crash',source:'exoplayer',message:'Source error'};
  ck('原生播放器报错关联，闪退不借用播放日志',run({items:[err],windowCount:1}).matchedCount===1 &&
    autoQuery('APP 闪退',{hours:2,query}).matchedCount===0);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-debug-'));
  const target = path.join(dir,'rows.json');
  try {
    const data = JSON.stringify({windowCount:rows.length,items:rows});
    fs.writeFileSync(target,data,{flag:'wx',mode:0o600});
    const meta = {ok:1,items:rows.length,windowCount:rows.length,bytes:Buffer.byteLength(data),dump:target,sha256:sha256(data),ephemeral:true};
    const runMeta = m => ({status:0,stdout:JSON.stringify(m)});
    ck('核摘要后按回执取件',readReceipt(runMeta(meta),target).data.items.length===rows.length);
    let rejected = 0;
    for (const bad of [{status:2,stdout:JSON.stringify(meta)},runMeta({...meta,sha256:'bad'}),runMeta({...meta,dump:dir}),runMeta({...meta,ok:0})]) {
      try {readReceipt(bad,target);} catch {rejected++;}
    }
    ck('子进程失败、摘要冲突、串路径和未取数均拒',rejected===4);
  } finally {fs.unlinkSync(target);fs.rmdirSync(dir);}
  return { ok: t.every(x => x[1]), checks: t };
}

function main() {
  /* 2026-12-03 主人令：查日志是排障的一环，第一念同源——自动扩窗、不问人、不硬编。 */
  try {
    require('./tenonrail-first-thought-guide.cjs').linesFor('debug').forEach(function (l) { console.log(l); });
  } catch (eFirst) { /* 灌输不挡查日志 */ }
  const a = process.argv.slice(2);
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
    console.log('[查日志自动] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  const x = a.find(v => v.indexOf('--symptom=') === 0);
  if (!x) { console.error('用法：--symptom="<症状>" [--json] | --self-check'); process.exit(2); }
  const r = autoQuery(x.slice('--symptom='.length));
  if (!r.ok) process.exitCode = 2;
  if (a.indexOf('--json') >= 0) { console.log(JSON.stringify(r, null, 2)); return; }
  r.lines.forEach(l => console.log(l));
}
module.exports = { WINDOWS, probeWords, probeName, extraFilters, withQuery, assertProject, filtersFor, replayScope,
  queryOnce: queryOnce, autoQuery: autoQuery, selfCheck: selfCheck };
if (require.main === module) main();
