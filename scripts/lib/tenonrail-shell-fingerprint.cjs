'use strict';
/* 2026-12-01 受控产出端：写受保护账文件自带 guard；写后记 machine-write 物证。 */
require('./tenonrail-ro-guard.cjs').install(module, __filename);
/**
 * 打壳指纹幂等（2026-11-27 主人令）：
 *   「产品文件集合没有新修改，就不需要升号」——用产品树 git blob 指纹判定，不看字条/口令残留。
 *
 * 机制：升号**之后**把产品树指纹记为基准（升号改了 gradle/PHP，基准含它们，
 * 所以升号本身不会触发下一次升号——根治 707→713 那条自激）。
 * 下次发版：当前指纹 == 基准 ⇒ 不升号（无新修改）；不同 ⇒ 有新修改，升号。
 *
 * 凭据：regression/manifests/shell-built-fingerprint.json
 * 指纹口径与 tenonrail-quality-receipt.cjs 完全一致（同一套产品面定义，避免两处漂移）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const BASE_REL = 'regression/manifests/shell-built-fingerprint.json';
const BASE = path.join(ROOT, BASE_REL);
const surface = require('./tenonrail-product-surface.cjs');
const productPaths = surface.PRODUCT_PREFIXES.concat(surface.PRODUCT_EXACT);

function gitIn(root,args,input) {
  const env = { ...process.env };
  for (const key of ['GIT_DIR','GIT_COMMON_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[key];
  return cp.spawnSync('git',args,{cwd:root,env,input,encoding:'utf8',windowsHide:true,maxBuffer:64*1024*1024});
}

function fingerprint(root) {
  const base = root || ROOT;
  const files = gitIn(base,['ls-files','-z','--cached','--others','--exclude-standard','--',...productPaths]);
  if (files.status !== 0) return '';
  const rows = [];
  for (const rel of new Set(files.stdout.split('\0').filter(Boolean))) {
    if (!surface.isProductFile(rel)) continue;
    const file = path.join(base,rel);
    try {
      if (!fs.lstatSync(file).isFile()) return '';
      rows.push(crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex') + ':' + rel);
    } catch (error) { if (error.code !== 'ENOENT') return ''; }
  }
  return rows.length ? crypto.createHash('sha1').update(rows.sort().join('\n')).digest('hex') : '';
}

function revisionFingerprint(root, ref) {
  let entries;
  if (ref) {
    if (!/^[0-9a-f]{40}$/.test(ref)) return '';
    const result = gitIn(root,['ls-tree','-r','-z',ref,'--',...productPaths]);
    if (result.status !== 0) return '';
    entries = result.stdout.split('\0').filter(Boolean).map(row=>{
      const match = /^100(?:644|755) blob ([0-9a-f]{40})\t([\s\S]+)$/.exec(row);
      return match ? [match[2],match[1]] : null;
    });
    if (entries.some(row=>!row)) return '';
    entries = entries.filter(([rel])=>surface.isProductFile(rel));
  } else {
    const result = gitIn(root,['ls-files','-z','--cached','--others','--exclude-standard','--',...productPaths]);
    if (result.status !== 0) return '';
    const files = [];
    for (const rel of new Set(result.stdout.split('\0').filter(Boolean))) {
      if (!surface.isProductFile(rel)) continue;
      try {
        if (!fs.lstatSync(path.join(root,rel)).isFile()) return '';
        files.push(rel);
      } catch (error) { if (error.code !== 'ENOENT') return ''; }
    }
    if (!files.length) return '';
    const input = files.map(rel=>JSON.stringify(rel)).join('\n')+'\n';
    const hashed = gitIn(root,['hash-object','--stdin-paths'],input);
    if (hashed.status !== 0) return '';
    const ids = hashed.stdout.trim().split(/\r?\n/);
    if (ids.length !== files.length || ids.some(id=>!/^[a-f0-9]{40}$/.test(id))) return '';
    entries = files.map((name,i)=>[name,ids[i]]);
  }
  if (!entries.length) return '';
  entries.sort(([a],[b])=>a < b ? -1 : a > b ? 1 : 0);
  return crypto.createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

function sealBuilt(root, head, productHead = head) {
  const target = path.join(root,BASE_REL);
  const product = require('./tenonrail-shell-version.cjs').shellProductRoot(root);
  const fp = revisionFingerprint(product,productHead);
  if (!fp) throw Error('无法回读已入库版本的产品指纹');
  const ledger = require('./tenonrail-machine-ledger.cjs');
  const intake = require('../tenonrail-island-onboard.cjs');
  const before = fs.existsSync(target) ? fs.readFileSync(target,'utf8') : null;
  const stamp = gitIn(product,['show','-s','--format=%cI',productHead]);
  if (stamp.status !== 0 || !Number.isFinite(Date.parse(stamp.stdout.trim()))) throw Error('壳号基准缺提交时刻');
  const current = JSON.stringify({version:2,head,productHead,fingerprint:fp,at:stamp.stdout.trim()},null,2)+'\n';
  if (before !== current) {
    if (before !== null && !intake.atHead(root,target,before)) throw Error('壳号基准已有其他改动，保留现场');
    fs.mkdirSync(path.dirname(target),{recursive:true});
    const temp = target+'.'+crypto.randomUUID()+'.tmp';
    try {
      fs.writeFileSync(temp,current,{encoding:'utf8',flag:'wx',flush:true});
      if ((fs.existsSync(target) ? fs.readFileSync(target,'utf8') : null) !== before) throw Error('壳号基准写前已变');
      if (before === null) fs.linkSync(temp,target);
      else {
        fs.chmodSync(temp,fs.statSync(target).mode & 0o777);
        const relock = require('./tenonrail-ro-guard.cjs').unlockSync(target);
        try { fs.renameSync(temp,target); } finally { relock(); }
      }
    } finally { if (fs.existsSync(temp)) { fs.chmodSync(temp,0o600); fs.unlinkSync(temp); } }
  }
  if (fs.readFileSync(target,'utf8') !== current) throw Error('壳号基准字节回读不符');
  if (!intake.atHead(root,target,current)) {
    const receipt = ledger.record(root,'apply',BASE_REL,{machine:'tenonrail-shell-fingerprint'});
    if (!receipt || receipt.hash !== ledger.hashOfFile(root,BASE_REL)) throw Error('基准缺产生端凭据');
    const sealed = intake.runProducerIntake(root,[BASE_REL]);
    if (!intake.atHead(root,target,current)) throw Error('升号基准未入库：'+(sealed.stderr || sealed.stdout).slice(-250));
  }
  return {ok:true,fingerprint:fp};
}

function readBase(root) {
  try {
    const d = JSON.parse(fs.readFileSync(root ? path.join(root, BASE.slice(ROOT.length + 1)) : BASE, 'utf8'));
    return d && typeof d === 'object' ? d : null;
  } catch (e) { return null; }
}

/** 升号后记基准：把当前产品指纹写进凭据。 */
function markBuilt(root) {
  const fp = fingerprint(root);
  if (!fp) return { ok: false, why: '算不出产品指纹' };
  const data = { version: 1, at: new Date().toISOString(), fingerprint: fp,
    note: '升号后的产品树指纹；同指纹不再升号' };
  const targetRoot = root || ROOT;
  const target = path.join(targetRoot, BASE_REL);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(data, null, 2) + '\n', 'utf8');
  require('./tenonrail-machine-ledger.cjs').record(targetRoot, 'apply', BASE_REL, {
    machine: 'tenonrail-shell-fingerprint',
  });
  return { ok: true, fingerprint: fp };
}

/**
 * 是否需要升号：没有基准 ⇒ 升（保守，首次）；指纹一致 ⇒ 不升；不同 ⇒ 升。
 * @returns {{need:boolean, why:string, current:string, base:string}}
 */
function needBump(root) {
  const baseRec = readBase(root);
  const product = require('./tenonrail-shell-version.cjs').shellProductRoot(root || ROOT);
  const current = baseRec?.version === 2 ? revisionFingerprint(product) : fingerprint(product);
  if (!baseRec || !baseRec.fingerprint) {
    return { need: true, why: '无打壳基准指纹，保守升号', current: current, base: '' };
  }
  if (!current) {
    return { need: true, why: '算不出当前产品指纹，保守升号', current: '', base: baseRec.fingerprint };
  }
  if (current === baseRec.fingerprint) {
    return { need: false, why: '产品文件集合无新修改（指纹一致），不升号', current: current, base: baseRec.fingerprint };
  }
  return { need: true, why: '产品文件集合有新修改（指纹不同），升号', current: current, base: baseRec.fingerprint };
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const cur = fingerprint(ROOT);
  ck('当前产品指纹算得出', !!cur && /^[0-9a-f]{40}$/.test(cur));
  const baseRec = readBase(ROOT);
  ck('基准凭据可读（或首跑无基准）', baseRec === null || !!baseRec.fingerprint);
  const need = needBump(ROOT);
  ck('needBump 有确定结论', typeof need.need === 'boolean' && !!need.why);
  // The mutation and its Git index live in the same private directory.
  const root = fs.mkdtempSync(path.join(require('os').tmpdir(),'tenonrail-shell-fingerprint-'));
  try {
    if (gitIn(root,['init','-q']).status !== 0) throw Error('临时 Git 仓初始化失败');
    const source = path.join(root,'content','原始.js');
    fs.mkdirSync(path.dirname(source),{recursive:true});
    fs.writeFileSync(source,'one');
    const initial = markBuilt(root);
    ck('真实建立基准且同树不升号',initial.ok && !needBump(root).need);
    fs.writeFileSync(source,'two');
    ck('中文路径工作区改动会失效',needBump(root).need);
    fs.writeFileSync(source,'one');
    const pay = path.join(root,'pay','receipt.php');
    fs.mkdirSync(path.dirname(pay),{recursive:true});
    fs.writeFileSync(pay,'<?php');
    ck('支付目录新增进入产品指纹',needBump(root).need);
    fs.unlinkSync(pay);
    ck('撤回改动复用同一基准',!needBump(root).need);
    fs.writeFileSync(path.join(root,BASE_REL),JSON.stringify({version:1,fingerprint:'f'.repeat(40)}));
    const mutated = needBump(root);
    ck('隔离仓变异基准必须升号',mutated.need && mutated.base === 'f'.repeat(40));
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[打壳指纹] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return { ok: ok, checks: checks };
}

module.exports = { BASE: BASE, fingerprint: fingerprint, readBase: readBase, markBuilt: markBuilt,
  needBump: needBump, revisionFingerprint, sealBuilt, selfCheck: selfCheck };
if (require.main === module) {
  const a = process.argv.slice(2);
  if (a[0] === '--self-check') process.exit(selfCheck().ok ? 0 : 1);
  if (a[0] === '--fingerprint') { console.log(fingerprint(ROOT)); process.exit(0); }
  if (a[0] === '--need-bump') {
    const n = needBump(ROOT);
    console.log(JSON.stringify(n, null, 2));
    process.exit(n.need ? 0 : 3);   /* 3=不需升号 */
  }
  if (a[0] === '--mark-built') {
    const r = markBuilt(ROOT);
    console.log(JSON.stringify(r));
    process.exit(r.ok ? 0 : 1);
  }
  console.log('用法：--self-check | --fingerprint | --need-bump | --mark-built');
}
