'use strict';
/**
 * 鲁班锁 · JS 清单单一读数（版本与清单单一来源收尾 刀 C/D）
 *
 * 张数与成员只从 `content/version-lists/manifest.php` 读；闸与校验器都转调本件，禁止各写一份名单。
 * 本件只读不改写：清单成员与顺序有语义（加载次序即依赖次序），自动重排属另刀。
 */
const fs = require('fs');
const path = require('path');

const MANIFEST_REL = 'content/version-lists/manifest.php';
const LIST_DIR_REL = 'content/version-lists';
const MEMBER_RE = /'((?:js|player-shell|sync|vendor)\/[^']+\.js)'/g;
const NAME_RE = /'(js-\d\d-[\w-]+)(?:\.php)?'/g;
const SCAN_ROOTS = ['content/js', 'content/player-shell'];

function rel(root, p) {
  return path.relative(root, p).replace(/\\/g, '/');
}

function readRel(root, p, edits) {
  if (edits?.[p]?.dirty) return edits[p].text;
  const abs = path.join(root, p.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function listNames(root, edits) {
  const src = readRel(root, MANIFEST_REL, edits);
  const out = [];
  let m;
  NAME_RE.lastIndex = 0;
  while ((m = NAME_RE.exec(src))) {
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  return out;
}

function membersOf(root, name, edits) {
  const src = readRel(root, LIST_DIR_REL + '/' + name + '.php', edits);
  const out = [];
  let m;
  MEMBER_RE.lastIndex = 0;
  while ((m = MEMBER_RE.exec(src))) out.push(m[1]);
  return out;
}

function onDiskJs(root) {
  const out = [];
  SCAN_ROOTS.forEach(function (dir) {
    (function walk(relDir) {
      const abs = path.join(root, relDir.replace(/\//g, path.sep));
      if (!fs.existsSync(abs)) return;
      for (const name of fs.readdirSync(abs)) {
        const full = path.join(abs, name);
        const r = rel(root, full);
        if (fs.statSync(full).isDirectory()) walk(r);
        else if (name.endsWith('.js')) out.push(r.replace(/^content\//, ''));
      }
    })(dir);
  });
  return out;
}

/** 四类事实：缺清单、成员不在盘、双归属、盘上有但没登记 */
function audit(root, edits) {
  const names = listNames(root,edits);
  const missingList = [];
  const memberMissing = [];
  const owner = new Map();
  names.forEach(function (n) {
    if (!edits?.[LIST_DIR_REL+'/'+n+'.php']?.dirty && !fs.existsSync(path.join(root, (LIST_DIR_REL + '/' + n + '.php').replace(/\//g, path.sep)))) {
      missingList.push(n);
      return;
    }
    membersOf(root, n, edits).forEach(function (f) {
      if (!edits?.['content/'+f]?.dirty && !fs.existsSync(path.join(root, 'content', f.replace(/\//g, path.sep)))) memberMissing.push(n + ' → ' + f);
      if (!owner.has(f)) owner.set(f, []);
      owner.get(f).push(n);
    });
  });
  const doubleOwner = [];
  owner.forEach(function (list, f) {
    if (list.length > 1) doubleOwner.push(f + ' → ' + list.join(' , '));
  });
  const disk=new Set(onDiskJs(root));
  for (const [p,bag] of Object.entries(edits || {})) {
    if (bag.dirty && SCAN_ROOTS.some(dir=>p.startsWith(dir+'/')) && p.endsWith('.js')) disk.add(p.slice('content/'.length));
  }
  const unregistered=Array.from(disk).filter(f=>!owner.has(f));
  return { names: names, missingList: missingList, memberMissing: memberMissing, doubleOwner: doubleOwner, unregistered: unregistered };
}

// 首包外的兼容文件必须逐件证明去向。不可用“文件仍在盘”或整仓重刷基线代替。
function compatibility(root, list, records, edits, hard) {
  const accepted=new Set();
  if (!records?.length) return accepted;
  const read = file => readRel(root,'content/'+file,edits).replace(/\r\n/g,'\n');
  const validFile = file => typeof file==='string' && /^(?:js|player-shell|sync)\/[\w./-]+\.js$/.test(file)
    && path.posix.normalize(file)===file && !file.includes('..');
  const scripts=new Map([...new Set(list)].map(file=>[file,read(file)]));
  for (const entry of records) {
    const {file,sha256,name,provider,symbol,use,reader}=entry;
    const fail=why=>hard.push('compatibility '+file+' '+why);
    if (!validFile(file) || !validFile(provider) || file===provider || accepted.has(file) ||
        ![name,symbol].every(s=>typeof s==='string' && /^[A-Za-z_]\w+$/.test(s)) ||
        !['unused','provided','fallback'].includes(use) || (name===symbol)!==(use==='provided') ||
        (use==='fallback' && !validFile(reader))) {
      fail('兼容声明无效或重复'); continue;
    }
    const body=read(file);
    if (!body || require('node:crypto').createHash('sha256').update(body).digest('hex')!==sha256 ||
        !new RegExp('^\\s*global\\.'+name+'\\s*=(?!=)','m').test(body)) {
      fail('须复核原文件和导出名'); continue;
    }
    const definition=new RegExp('^\\s*global\\.'+symbol+'\\s*=(?!=)','m');
    if (scripts.has(file) || !scripts.has(provider) || !definition.test(scripts.get(provider))) {
      fail('旧件重入首包或接替件没有提供 '+symbol); continue;
    }
    const mention=new RegExp('\\b'+name+'\\b');
    const fallback='return global.'+name+' || global.'+symbol+';';
    let safe=true, fallbackCount=0;
    for (const [member,src] of scripts) {
      if (!mention.test(src)) continue;
      if (use==='provided') {
        if (list.indexOf(member)<list.indexOf(provider)) safe=false;
      } else if (use==='fallback' && member===reader) {
        if (!src.includes(fallback) || mention.test(src.replace(fallback,''))) safe=false;
        else fallbackCount++;
      } else safe=false;
    }
    if (!safe || (use==='fallback' && fallbackCount!==1)) {
      fail('首包存在未承接的读取 '+name); continue;
    }
    accepted.add(file);
  }
  return accepted;
}

function readBaseline(root) {
  const abs = path.join(root, (module.exports && module.exports.BASE_REL ? module.exports.BASE_REL : 'scripts/data/version-lists-baseline.json').replace(/\//g, path.sep));
  const spec=path.join(root,'regression/manifests/version-lists-compat.json');
  const base={doubleOwner:[],unregistered:[]};
  if (fs.existsSync(spec)) {
    const data=JSON.parse(fs.readFileSync(spec,'utf8'));
    if (data.schema!==1 || !data.project || !Array.isArray(data.entries) || !/^[0-9a-f]{40}$/.test(data.source || ''))
      throw Error('首包兼容声明结构无效');
    if (require('./tenonrail-paths.cjs').currentProject()?.project===data.project) base.compatibility=data.entries;
  }
  if (!fs.existsSync(abs)) return base;
  try {
    const j = JSON.parse(fs.readFileSync(abs, 'utf8'));
    return { ...base,doubleOwner: j.doubleOwner || [], unregistered: j.unregistered || [] };
  } catch (e) {
    return { doubleOwner: [], unregistered: [] };
  }
}

/** 四类判据的结论：硬红只给「缺件 / 成员不在盘 / 新增双归属 / 新增未登记」 */
function verdict(root, base, edits) {
  const a = audit(root,edits);
  const b = base || { doubleOwner: [], unregistered: [] };
  const newDouble = a.doubleOwner.filter(function (x) { return b.doubleOwner.indexOf(x) < 0; });
  const hard = [];
  if (b.compatibility?.length && !a.missingList.length && !a.memberMissing.length) {
    const loaded=a.names.flatMap(n=>membersOf(root,n,edits));
    const kept=compatibility(root,loaded,b.compatibility,edits,hard);
    a.compatibilityOnly=Array.from(kept);
    a.unregistered=a.unregistered.filter(file=>!kept.has(file));
  }
  const newUnreg = a.unregistered.filter(function (x) { return b.unregistered.indexOf(x) < 0; });
  a.missingList.forEach(function (x) { hard.push('missingList 清单在名单里但文件不在盘：' + x); });
  a.memberMissing.forEach(function (x) { hard.push('memberMissing 登记的成员不在盘：' + x); });
  newDouble.forEach(function (x) { hard.push('doubleOwner 新增双归属：' + x); });
  newUnreg.forEach(function (x) { hard.push('unregisteredUsed 新文件未登记进任何清单：content/' + x); });
  return { audit: a, newDoubleOwner: newDouble, newUnregistered: newUnreg, hard: hard, ok: hard.length === 0 };
}

module.exports = {
  MANIFEST_REL: MANIFEST_REL,
  BASE_REL: 'scripts/data/version-lists-baseline.json',
  listNames: listNames,
  membersOf: membersOf,
  onDiskJs: onDiskJs,
  audit: audit,
  verdict: verdict,
  readBaseline: readBaseline,
};
