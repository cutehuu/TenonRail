'use strict';

/**
 * API 响应方言扫描（单一实现）：统计每个 PHP 文件的原始 json_encode、
 * 'ok' 键、失败但无 4xx/5xx 三档计数。方案 §逻辑链/§自测回归 随刀引用本件。
 * 用法：node scripts/tenonrail-api-dialect-baseline.cjs --print；写判据基线走中控账本馆 api-dialect-baseline --write --exec
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const REL = 'regression/manifests/api-dialect-baseline.json';
const product = require('../regression/lib/product-root.cjs');

function walk(dir, strict) {
  const out = [];
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
    const p = path.join(dir, e.name);
    if (strict && e.isSymbolicLink()) throw Error('API 扫描含链接，保留原基线');
    if (e.isDirectory()) out.push.apply(out, walk(p,strict));
    else if (e.name.endsWith('.php')) out.push(p);
  });
  return out;
}

function countFile(src) {
  const s = String(src || '');
  const jsonEncode = (s.match(/json_encode\(/g) || []).length;
  const okKey = (s.match(/['"]ok['"]\s*=>/g) || []).length;
  const sessionUserId = (s.match(/\$_SESSION\['user_id'\]/g) || []).length;
  /* 走统一出口（sdy_api_json/error/ok）的失败自带状态码，不再算「失败无 4xx/5xx」。 */
  const usesHelper = /sdy_api_(json(_ex)?|error|ok)\(/.test(s);
  const failNoStatus = /['"]success['"]\s*=>\s*false/.test(s)
    && !/http_response_code\(\s*(4\d\d|5\d\d)/.test(s)
    && !usesHelper ? 1 : 0;
  return { jsonEncode: jsonEncode, okKey: okKey, sessionUserId: sessionUserId, fail200: failNoStatus };
}

function scan(root, strict = false) {
  const base = product.baseFor(root || ROOT, 'api');
  const files = {};
  const totals = { jsonEncode: 0, okKey: 0, sessionUserId: 0, fail200: 0 };
  const inputs=walk(path.join(base,'api'),strict);
  if (strict && !inputs.length) throw Error('没有 PHP 源文件可供核验，保留原基线');
  inputs.forEach(function (abs) {
    const rel = path.relative(base, abs).replace(/\\/g, '/');
    const c = countFile(fs.readFileSync(abs, 'utf8'));
    if (!c.jsonEncode && !c.okKey && !c.sessionUserId && !c.fail200) return;
    files[rel] = c;
    totals.jsonEncode += c.jsonEncode;
    totals.okKey += c.okKey;
    totals.sessionUserId += c.sessionUserId;
    totals.fail200 += c.fail200;
  });
  return { files: files, totals: totals };
}

function readBaseline(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root || ROOT, REL), 'utf8'));
  } catch (e) {
    return null;
  }
}

async function writeBaseline(env) {
  const args = ['api-dialect-baseline','--write'];
  const gate = require('./lib/tenonrail-console-gate.cjs').enterAction(ROOT,'lib/tenonrail-machine-books',args,env || {});
  if (!gate.ok) throw Error('[BLOCKED] 判据基线须由中控账本馆派发');
  const release = require('./lib/tenonrail-release-write-guard.cjs').check();
  if (release.blocked) throw Error(release.why);
  return require('./lib/tenonrail-deploy-state.cjs').withProjectLock(ROOT,'api-dialect-baseline',() => {
    const root = fs.realpathSync(ROOT);
    const target = path.join(root,REL);
    const dir = path.dirname(target);
    const productRoot = fs.realpathSync(product.baseFor(root, 'api'));
    for (const directory of [dir,path.join(productRoot,'api')]) {
      if (path.relative(directory,fs.realpathSync(directory))) throw Error('方言判据的目录不属于本项目');
    }
    const stat = fs.lstatSync(target,{throwIfNoEntry:false});
    if (stat && !stat.isFile()) throw Error('方言基线必须是普通文件');
    if (!stat && fs.existsSync(path.join(root,'.git'))) {
      const tracked=require('./lib/tenonrail-project-git.cjs').gitAt(root,['ls-files','--stage','-z','--',REL]);
      if (tracked.status!==0 || tracked.stdout) throw Error('已有 Git 基线缺失或无法核实登记，保留现场');
    }
    const original = stat ? fs.readFileSync(target,'utf8') : null;
    const snap = scan(productRoot,true);
    const keys = Object.keys(snap.totals);
    const counts = row => row && keys.every(k => Number.isSafeInteger(row[k]) && row[k]>=0);
    if (original !== null) {
      const old = JSON.parse(original);
      if (!old?.files || typeof old.files!=='object' || Array.isArray(old.files) || !counts(old.totals)
        || !Object.values(old.files).every(counts)) throw Error('现有基线缺少完整计数');
      const previousFiles=Object.values(old.files);
      if (keys.some(k=>previousFiles.reduce((sum,row)=>sum+row[k],0)!==old.totals[k])) throw Error('旧基线逐件与合计不符');
      const worse = [];
      for (const [file,current] of Object.entries(snap.files)) {
        for (const k of keys) {
          const before = old.files[file]?.[k] ?? 0;
          if (current[k]>before) worse.push(file+':'+k+' '+before+'→'+current[k]);
        }
      }
      if (worse.length) throw Error('方言计数回涨，保留原基线：'+worse.slice(0,20).join('、'));
      if (Object.keys(snap.files).length===previousFiles.length && Object.entries(snap.files).every(([file,count])=>
        old.files[file] && keys.every(k=>count[k]===old.files[file][k]))) {
        return {changed:false,path:REL,totals:snap.totals};
      }
    }
    const out={generatedAt:new Date().toISOString(),totals:snap.totals,files:snap.files};
    const eol=original?.includes('\r\n')?'\r\n':'\n';
    const temp=path.join(dir,'.api-dialect-'+require('node:crypto').randomUUID()+'.tmp');
    try {
      fs.writeFileSync(temp,JSON.stringify(out,null,2).replaceAll('\n',eol)+eol,{flag:'wx',flush:true});
      const current=fs.existsSync(target)?fs.readFileSync(target,'utf8'):null;
      if(current!==original) throw Error('基线已变化，请从当前版本重算');
      fs.renameSync(temp,target);
    } finally {
      try {fs.unlinkSync(temp);} catch(error) {if(error.code!=='ENOENT')throw error;}
    }
    return {changed:true,path:REL,totals:snap.totals};
  });
}

module.exports = { REL, scan, readBaseline, countFile, writeBaseline };

if (require.main === module) {
  if (process.argv.slice(2).includes('--write')) {
    console.error('[BLOCKED] 请通过 node scripts/tenonrail-console.cjs 账本馆 api-dialect-baseline --write --exec 更新基线');
    process.exit(7);
  }
  const snap=scan(ROOT);
  process.stdout.write('[api-dialect] files='+Object.keys(snap.files).length+' '+JSON.stringify(snap.totals)+'\n');
}
