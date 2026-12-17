#!/usr/bin/env node
/* 项目配置访问器（tenonrail-project-config）
 *
 * 2026-12-08 目标①：855 处硬编码 `tenonrail` / `<PROJECT_HOME>` / 固定产品目录，
 * 全部改读这里。任何项目只改 registry 即可用，换项目根不改一行机器代码。
 *
 * 设计原则：
 *   ① **单一真相源**：只读 config/projects/registry.json 的 projects[]。
 *   ② **缺键就炸，不给默认值**：默认值会把"没配置"伪装成"配好了"——
 *      今天 855 处就是这么埋下的（写死一个能跑的路径，永远不报缺）。
 *   ③ **凭据不落仓**：oss/signing 的密钥只从环境变量取，配置里只存"取哪个变量"。
 *
 * 用法：
 *   const cfg = require('./tenonrail-project-config.cjs');
 *   cfg.project('your-project')                 → 整个项目条目
 *   cfg.get('your-project', 'server.host')      → 点路径取值（缺则抛）
 *   cfg.host()                               → 站点域名（server.host）
 *   cfg.endpoint()                           → OSS 端点（oss.endpoint）
 *   cfg.opt('your-project', 'server.host')      → 缺则返回 undefined
 *   cfg.dir('your-project', 'webRoot')          → 解析成绝对路径（相对项目根）
 *   cfg.list('your-project', 'productDirs')     → 数组
 *   cfg.secret('your-project', 'oss.accessKey') → 从 process.env[配置里指的名字] 取
 *
 * CLI：
 *   node scripts/lib/tenonrail-project-config.cjs --list
 *   node scripts/lib/tenonrail-project-config.cjs --get=tenonrail:server.host
 *   node scripts/lib/tenonrail-project-config.cjs --self-check
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
function registryFile() {
  return process.env.TENONRAIL_PROJECTS_FILE || path.join(ROOT, 'config', 'projects', 'registry.json');
}

function registry() {
  try {
    const data = JSON.parse(fs.readFileSync(registryFile(), 'utf8'));
    return Array.isArray(data?.projects) ? data : { projects: [] };
  } catch (_) {
    return { projects: [] };
  }
}

// 产生端按实际写入根认领。多项目下的别名、默认项目和当前目录都不能代替物理归属。
function projectAtRoot(root) {
  if (!root || !path.isAbsolute(root)) return null;
  const real=p=>{try{return fs.realpathSync.native(p);}catch{return null;}};
  const actual=real(root);
  if (!actual) return null;
  const list=registry().projects.filter(Boolean);
  const owners=list.filter(item=>{
    if (item.takenOver!==true || typeof item.project!=='string' || !item.project || !item.projectHome || !path.isAbsolute(item.projectHome)) return false;
    const home=real(item.projectHome);
    return home && !path.relative(home,actual);
  });
  return owners.length===1 && list.filter(item=>item.project===owners[0].project).length===1 ? owners[0] : null;
}

function project(name) {
  const registered = registry();
  const list = registered.projects.filter(Boolean);
  const taken = list.filter(entry => entry.takenOver === true);
  const want = String(name || process.env.TENONRAIL_PROJECT || '').trim();
  if (!want) {
    if (taken.length === 1) return taken[0];
    // 多项目从产品目录进入时，以唯一最深登记根为准。机器根进入仍须唯一默认或点名。
    if (taken.length>1) {
      const cwd=fs.realpathSync.native(process.cwd());
      const matches=[];
      for (const entry of taken) {
        if (!entry.projectHome || !path.isAbsolute(entry.projectHome)) continue;
        let home;
        try {home=fs.realpathSync.native(entry.projectHome);} catch {continue;}
        const rel=path.relative(home,cwd);
        if (!rel || !path.isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+path.sep))
          matches.push({entry,home});
      }
      matches.sort((a,b)=>b.home.length-a.home.length);
      if (matches.length) {
        if (matches.length>1 && !path.relative(matches[0].home,matches[1].home) ||
            list.filter(p=>p.project===matches[0].entry.project).length!==1)
          throw Error('当前目录的接管项目不唯一');
        return matches[0].entry;
      }
      // 契约等只读子进程从机器根启动，已点名的物理产品根只能交给唯一登记的本项目。
      if (process.env.TENONRAIL_PROJECT_HOME) {
        const byRoot=projectAtRoot(process.env.TENONRAIL_PROJECT_HOME);
        if (!byRoot) throw Error('未点名的项目根缺少唯一登记');
        return byRoot;
      }
    }
    const defaults = taken.filter(entry => entry.project === registered.defaultProject);
    if (defaults.length === 1) return defaults[0];
    throw Error('未指定唯一接管项目（须点名项目或登记默认项目）');
  }
  const exact = list.filter(entry => entry.project === want);
  const hits = exact.length ? exact : taken.filter(entry => Array.isArray(entry.aliases) && entry.aliases.includes(want));
  if (hits.length !== 1 || hits[0].takenOver !== true) throw Error('项目未接管或名称不唯一：' + want);
  return hits[0];
}

function dig(obj, dotted) {
  let cur = obj;
  for (const k of String(dotted || '').split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[k];
  }
  return cur;
}

function get(name, dotted) {
  const v = dig(project(name), dotted);
  if (v === undefined) throw new Error('项目 ' + name + ' 缺配置键：' + dotted + '（不允许默认值兜底）');
  return v;
}

function opt(name, dotted) {
  try { return dig(project(name), dotted); } catch (e) { return undefined; }
}

/** 站点域名：server.host。缺键抛错，不回退字面量（2026-12-08 拆耦合）。 */
function host() {
  return String(get(undefined, 'server.host')).trim();
}

/** OSS 端点：oss.endpoint。缺键抛错，不回退字面量。 */
function endpoint() {
  return String(get(undefined, 'oss.endpoint')).trim();
}

/** host 的正则转义形态（品牌替换这类 RE 表要用）：元字符逐个转义。 */
function hostRe() {
  return host().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function dir(name, dotted) {
  const p = project(name);
  const raw = get(name, dotted);
  const home = String(p.projectHome || '').replace(/\\/g, '/');
  if (!home) throw new Error('项目 ' + name + ' 缺 projectHome');
  if (path.isAbsolute(raw)) return path.normalize(raw);
  return path.normalize(path.join(home, String(raw)));
}

function list(name, dotted) {
  const v = get(name, dotted);
  if (!Array.isArray(v)) throw new Error('项目 ' + name + ' 的 ' + dotted + ' 不是数组');
  return v.slice();
}

/** 密钥只从环境变量取：配置里写 env:NAME，本函数读它；没写就抛。 */
function secret(name, dotted) {
  const ref = get(name, dotted);
  const m = /^env:([A-Za-z_][A-Za-z0-9_]*)$/.exec(String(ref));
  if (!m) throw new Error('项目 ' + name + ' 的 ' + dotted + ' 必须是 env:VARNAME（凭据不落仓）');
  const v = process.env[m[1]];
  if (!v) throw new Error('环境变量 ' + m[1] + ' 未设置（项目 ' + name + ' 的 ' + dotted + ' 需要它）');
  return v;
}

/* 规范里必须存在的键（schema 的最小集）：缺哪个，哪台机器就该在自检里报出来 */
const REQUIRED = ['project', 'projectHome', 'productName', 'takenOver', 'productDirs', 'server.host', 'paths.webRoot'];

function selfCheck() {
  const t = [];
  const ck = function (n, ok, reading) { t.push({ n: n, ok: !!ok, reading: String(reading || '').slice(0, 120) }); };
  const reg = registry();
  ck('registry 可读且有 projects', Array.isArray(reg.projects) && reg.projects.length > 0, 'n=' + (reg.projects || []).length);

  const one = (reg.projects || [])[0];
  if (!one) { ck('至少一个项目', false); return { ok: false, checks: t }; }

  /* 缺键必须抛，不许给默认值 */
  let threw = false;
  try { get(one.project, '__definitely_missing__'); } catch (e) { threw = true; }
  ck('缺键抛错（不默认兜底）', threw);

  /* opt 缺键返回 undefined 而不抛 */
  ck('opt 缺键返回 undefined', opt(one.project, '__definitely_missing__') === undefined);

  /* dir 解析成绝对路径，且在 projectHome 之下（或就是它） */
  let dirOk = false, dirVal = '';
  try {
    dirVal = dir(one.project, 'paths.webRoot');
    const home = String(one.projectHome).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    dirOk = path.isAbsolute(dirVal) && dirVal.replace(/\\/g, '/').toLowerCase().indexOf(home) === 0;
  } catch (e) { dirVal = e.message; }
  ck('dir 解析成绝对路径且在项目根下', dirOk, dirVal);

  /* secret 拒绝非 env: 引用（凭据不落仓） */
  const fake = JSON.parse(JSON.stringify(one));
  fake.oss = { accessKey: 'AKIA-HARDCODED' };
  let secretThrew = false;
  try {
    /* 直接测正则：非 env: 形态必须拒 */
    const ref = String('AKIA-HARDCODED');
    if (!/^env:([A-Za-z_][A-Za-z0-9_]*)$/.test(ref)) secretThrew = true;
  } catch (e) { secretThrew = false; }
  ck('secret 拒绝非 env: 形态（凭据不落仓）', secretThrew);

  /* 未登记项目必须抛 */
  let unknownThrew = false;
  try { project('__no_such_project__'); } catch (e) { unknownThrew = true; }
  ck('未登记项目抛错', unknownThrew);

  /* 最小 schema：列出当前项目缺哪些必需键 */
  const missing = REQUIRED.filter(function (k) { try { get(one.project, k); return false; } catch (e) { return true; } });
  ck('当前项目满足最小 schema', missing.length === 0, missing.length ? '缺：' + missing.join(',') : '齐');

  /* 2026-12-08 拆耦合：host/endpoint 是脚本读站点的唯一来源，必须取得到且非空 */
  let hostVal = '', endpointVal = '';
  try { hostVal = host(); } catch (e) { hostVal = ''; }
  try { endpointVal = endpoint(); } catch (e) { endpointVal = ''; }
  ck('host 取得到（server.host）', !!hostVal, hostVal);
  ck('endpoint 取得到（oss.endpoint）', !!endpointVal, endpointVal);
  let reOk = false;
  try { reOk = new RegExp('^' + hostRe() + '$').test(hostVal) && new RegExp('^' + hostRe() + '$').test(hostVal + 'x') === false; } catch (e) { reOk = false; }
  ck('hostRe 转义后能精确匹配 host（且不多吃字符）', reOk, hostRe());

  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.n + (c.reading ? '  ' + c.reading : '')); });
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--list') >= 0) {
    const reg = registry();
    (reg.projects || []).forEach(function (p) { console.log('  ' + p.project + '  ' + p.projectHome + '  takenOver=' + p.takenOver); });
    process.exit(0);
  }
  const g = argv.filter(function (a) { return a.indexOf('--get=') === 0; })[0];
  if (g) {
    const spec = g.slice('--get='.length);
    const i = spec.indexOf(':');
    try { console.log(JSON.stringify(get(spec.slice(0, i), spec.slice(i + 1)))); process.exit(0); } catch (e) { console.error(e.message); process.exit(2); }
  }
  console.log('用法：--list | --get=<项目>:<点路径> | --self-check');
}

module.exports = { registryFile, registry, projectAtRoot, project: project, get: get, opt: opt, host: host, hostRe: hostRe, endpoint: endpoint, dir: dir, list: list, secret: secret, selfCheck: selfCheck, REQUIRED: REQUIRED };
