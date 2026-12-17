#!/usr/bin/env node
'use strict';
/**
 * 有效查询器（2026-11-29 主人令）：输入输出两端都省。
 *
 * 主人洞察：查询要有效、有步骤、不重复、不绕路。实测浪费点：
 *   - query-crash-logs 每次覆盖同一个 dump，同窗查两遍=网络拉两遍、全量写两遍
 *   - 拿到 dump 后反复 python 全量扫 901 条（每次都从第一条读）
 *   - 输出把整个 dump 吐上层，真正要的只是"命中的几行 + 摘要"
 *
 * 三件事：
 *   ① 缓存：同窗（since/until/probe/source）查过就用盘上 dump，不重拉
 *   ② 有步骤：先 dump 里精确匹配（0 成本）→ 命中就停；未命中才问要不要扩窗（不擅自全量）
 *   ③ 裁剪：只返回命中行的 {time, message, 关键 extra 字段} + 计数，不吐全文
 *
 * 用法：
 *   node scripts/tenonrail-smart-query.cjs --since=<北京时> --until=<北京时> [--probe=<名>] [--fields=a,b] [--max=N]
 *   node scripts/tenonrail-smart-query.cjs --self-check
 * 退出码：0 绿（含 0 命中）/ 2 用法错。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname,'..');
const DUMP = path.join(ROOT,'.tmp-crash-logs.json');
const META = path.join(ROOT,'.tmp-crash-query.json');

function val(argv, k) {
  const h = argv.filter(function (a) { return a.indexOf('--' + k + '=') === 0; })[0];
  return h ? h.slice(k.length + 3) : '';
}

function digest(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function disk() {
  const query = require('./lib/tenonrail-log-auto-query.cjs');
  const project = query.assertProject();
  return {
    dump:DUMP, meta:META,
    scope:digest(JSON.stringify([project.project,project.projectHome,project.server?.host])),
    read:require('./tenonrail-probe-baseline.cjs').readDetail
  };
}

function request(o) {
  const time = require('./lib/tenonrail-log-auto-query.cjs').filtersFor('',{since:o.since,until:o.until});
  if (!time.since || !time.until) throw Error('需要完整时间窗');
  return {...time, probe:o.probe || '', source:o.source || ''};
}

// 旧缓存文件会被独立查库更新。只有当前项目、两端时刻、探针、来源、时效和内容摘要都匹配才复用。
function cached(cache, opts) {
  if (opts?.fresh) return null;
  try {
    const m = JSON.parse(fs.readFileSync(cache.meta,'utf8'));
    const age = Date.now()-Date.parse(m.at);
    if (m.scope!==cache.scope || !Number.isFinite(age) || age<0 || age>=(Number(opts?.ttl)||300000)) return null;
    const raw = fs.readFileSync(cache.dump);
    if (digest(raw)!==m.sha256) return null;
    const data = JSON.parse(raw.toString('utf8'));
    const key = opts ? request(opts) : m;
    if (['since','until','probe','source'].some(k=>m[k]!==key[k] || data[k]!==key[k]) ||
        !Array.isArray(data.items) || data.items.length!==data.windowCount || data.mode!=='detail' || data.truncated) return null;
    return {data,at:m.at};
  } catch { return null; }
}

function readDump() { return cached(disk())?.data || null; }
function cacheHit(o) { return !!cached(disk(),o); }

// 数据和凭据分别原子替换。写到一半被别的查库打断时，摘要失配只会产生一次缓存未命中。
function replace(file,text) {
  const tmp = file+'.'+crypto.randomUUID()+'.tmp';
  try {
    fs.writeFileSync(tmp,text,{flag:'wx',mode:0o600});
    fs.renameSync(tmp,file);
  } finally {
    try { fs.unlinkSync(tmp); } catch (e) { if (e.code!=='ENOENT') throw e; }
  }
}

function query(o, cache=disk()) {
  const prior = cached(cache,o);
  const wasCached = !!prior;
  let d = prior?.data, cachedAt = prior?.at, cacheWarning;
  if (!prior) {
    const key = request(o);
    // 查库失败向上传递，不能刷新旧件时间，也不能继续读共享文件。
    d = cache.read(key);
    if (!d || d.mode!=='detail' || d.truncated || !Array.isArray(d.items) || d.items.length!==d.windowCount ||
        Object.keys(key).some(k=>d[k]!==key[k])) throw Error('日志明细与请求不匹配');
    cachedAt = new Date().toISOString();
    try {
      const raw = JSON.stringify(d);
      replace(cache.dump,raw);
      replace(cache.meta,JSON.stringify({...key,scope:cache.scope,sha256:digest(raw),at:cachedAt}));
    } catch (e) { cacheWarning='本次明细已取，缓存未写入 '+(e.code||''); }
  }
  const items = d.items;
  const needle = String(o.probe || '').toLowerCase();
  const matched = needle
    ? items.filter(function (it) {
        const m = String(it.message || '').toLowerCase();
        const ex = it.extra && typeof it.extra === 'object' ? JSON.stringify(it.extra) : String(it.extra || '');
        return m.indexOf(needle) >= 0 || ex.toLowerCase().indexOf(needle) >= 0;
      })
    : items;
  const fields = String(o.fields || '').split(',').filter(Boolean);
  const max = Number(o.max) || 20;
  /** ③ 输出裁剪：只给命中行 + 指定字段，不给全文 */
  const rows = matched.slice(0, max).map(function (it) {
    const out = { at: String(it.created_at || '').slice(0, 19), message: String(it.message || '') };
    let extra = it.extra;
    if (typeof extra === 'string') { try { extra = JSON.parse(extra); } catch (e) {} }
    if (extra && typeof extra === 'object') {
      out.detail = fields.length
        ? fields.reduce(function (a, k) { a[k] = extra[k]; return a; }, {})
        : Object.keys(extra).reduce(function (a, k) {
            if (/^(reason|key|ms|rows|step|page|gen|nowGen|boot|want|apk|needReload|pending|shareId|workId|totalMs|authMs|seekHit)$/.test(k)) a[k] = extra[k];
            return a;
          }, {});
    }
    return out;
  });
  return { total: matched.length, returned: rows.length, rows: rows, cacheWarning,
    cached: wasCached, cachedAt: cachedAt, freshness: wasCached ? 'cached' : 'just-fetched',
    scanned: items.length, probe: o.probe || '',
    step: matched.length ? 'hit-in-dump' : 'miss-need-wider-window' };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    ck('val 解析 --probe=', val(['--probe=abc'], 'probe') === 'abc');
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(),'tenonrail-query-test-'));
    const o = {since:'2026-12-15 19:00',until:'2026-12-15 21:00',probe:'playlist.pick',fields:'wantId'};
    let n=0, offline=false;
    const cache = {dump:path.join(dir,'dump.json'),meta:path.join(dir,'meta.json'),scope:'your-project',read:key=>{
      n++;
      if (offline) throw Error('offline');
      return {...key,mode:'detail',windowCount:1,items:[{message:'[accept] playlist.pick fail',extra:'{"wantId":"2","noise":123}'}]};
    }};
    try {
      ck('无缓存冷取',!query(o,cache).cached && n===1);
      const again = query(o,cache);
      ck('同窗同源复用原缓存，裁剪只留指定字段',again.cached && n===1 &&
        again.rows[0].detail.wantId==='2' && !('noise' in again.rows[0].detail));
      ck('不同项目或不同来源不复用',!cached({...cache,scope:'other'},o) && !cached(cache,{...o,source:'js'}));
      const saved = fs.readFileSync(cache.meta,'utf8');
      offline=true;
      let refused=false;
      try { query({...o,fresh:true},cache); } catch { refused=true; }
      ck('强制刷新失败不能回旧件或延长有效期',refused && n===2 && fs.readFileSync(cache.meta,'utf8')===saved);
      fs.writeFileSync(cache.meta,JSON.stringify({...JSON.parse(saved),at:new Date(Date.now()-16*60*1000).toISOString()}));
      ck('过期拒用',!cached(cache,o));
      fs.writeFileSync(cache.meta,saved);
      fs.appendFileSync(cache.dump,' ');
      ck('共享件被改即拒用',!cached(cache,o));
      offline=false;
      ck('取数成功才能更新缓存',!query(o,cache).cached && n===3 && !!cached(cache,o));
    } finally {
      for (const file of [cache.dump,cache.meta]) if (fs.existsSync(file)) fs.unlinkSync(file);
      fs.rmdirSync(dir);
    }
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  const since = val(argv, 'since');
  const until = val(argv, 'until');
  if (!since || !until) {
    console.error('用法：node scripts/tenonrail-smart-query.cjs --since=<北京时> --until=<北京时> [--probe=名] [--fields=a,b] [--max=N] | --self-check');
    process.exit(2);
  }
  const r = query({ since: since, until: until, probe: val(argv, 'probe'),
    source: val(argv, 'source'), fields: val(argv, 'fields'), max: val(argv, 'max'),
    fresh: argv.indexOf('--fresh') >= 0, ttl: Number(val(argv, 'ttl')) || 0 });
  console.log(JSON.stringify(r));
  process.exit(0);
}

module.exports = { query: query, cacheHit: cacheHit, readDump: readDump };
if (require.main === module) {
  try { main(); }
  catch (e) { console.error('[查日志] '+e.message); process.exitCode=2; }
}
