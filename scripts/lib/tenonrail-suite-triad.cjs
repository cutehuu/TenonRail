#!/usr/bin/env node
'use strict';
/**
 * 套件三道账：ci-subset + suite-labels + run.cjs（防孤儿／无标签／S6-F3）
 */
const fs = require('fs');
const path = require('path');

const RUN_REL = 'regression/run.cjs';
const SUB_REL = 'regression/ci-subset.json';
const LBL_REL = 'regression/suite-labels.json';
const ANCHOR = "    require('./local/accept-req-gate.cjs'),";

function abs(root, rel) {
  return path.join(root, rel.split('/').join(path.sep));
}

function readText(root, rel) {
  const p = abs(root, rel);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
}

// 三表同源记账。只接收本次变换实际产出的字节，写失败时不覆盖别窗的新内容。
function writeText(root, rel, text, expected) {
  if (![SUB_REL,LBL_REL,RUN_REL].includes(rel)) throw Error('非套件登记路径：' + rel);
  const before = readText(root,rel);
  if (expected !== undefined && expected !== before) throw Error('登记输入已变化：' + rel);
  if (before === text) return false;
  const ledger = require('./tenonrail-machine-ledger.cjs');
  const file = abs(root,rel);
  if (before !== null && fs.lstatSync(file).isSymbolicLink()) throw Error('拒写链接：' + rel);
  if (before!==null && fs.existsSync(path.join(root,'.git'))) {
    const diff=require('./tenonrail-project-git.cjs').gitAt(root,['diff','--quiet','HEAD','--',rel]);
    if (diff.status!==0) {
      const row=ledger.lastFor(ledger.readLedger(root),rel);
      if (diff.status!==1 || row?.hash!==ledger.hashOfText(before)) throw Error('登记有未核实的改动，保留现场：' + rel);
    }
  }
  return produce(root,rel,before,text);
}

function produce(root,rel,before,text,evidence={}) {
  const ledger=require('./tenonrail-machine-ledger.cjs');
  const file=abs(root,rel);
  if (before!==null && (!fs.lstatSync(file).isFile() || fs.lstatSync(file).nlink!==1)) throw Error('登记文件不是独立实物：'+rel);
  if (readText(root,rel)!==before) throw Error('登记输入已变化：' + rel);
  fs.writeFileSync(file,text,{encoding:'utf8',flag:before===null ? 'wx' : 'w'});
  try {
    if (readText(root,rel)!==text) throw Error('套件登记写后变化：' + rel);
    const row = ledger.record(root,'apply',rel,{machine:'tenonrail-suite-triad',why:'tenonrail-suite-triad',...evidence});
    if (!row || row.hash!==ledger.hashOfText(text)) throw Error('登记凭据与实物不符：' + rel);
  } catch (error) {
    if (readText(root,rel)===text) {
      if (before===null) fs.unlinkSync(file);
      else fs.writeFileSync(file,before,'utf8');
    }
    throw error;
  }
  return true;
}

// 只注销已经离盘且路径精确命中的套件。撤稿与套件机共用，允许中断后补清单表残留。
function withdrawSuite(root, rel) {
  if (!/^regression\/local\/[\w.\u4e00-\u9fff-]+\.cjs$/.test(rel) || fs.existsSync(abs(root,rel))) {
    throw Error('只准注销已离盘的单个套件：' + rel);
  }
  const name = path.basename(rel,'.cjs');
  const original = [SUB_REL,LBL_REL,RUN_REL].map(file=>readText(root,file));
  const [data,labels,runner] = original;
  const sub = data===null ? null : JSON.parse(data);
  const tags = labels===null ? null : JSON.parse(labels);
  const next = original.slice();
  let removed=0, labelCount=0, runnerCount=0;
  if (sub) {
    for (const field of ['incloud','localOnly']) {
      if (!Array.isArray(sub[field])) throw Error('登记表结构异常：' + field);
      const keep=sub[field].filter(item=>String(item.file || item).replace(/\\/g,'/')!==rel);
      removed+=sub[field].length-keep.length;
      sub[field]=keep;
    }
    if (removed) {
      sub.total=sub.incloud.length + sub.localOnly.length;
      next[0]=JSON.stringify(sub,null,2)+'\n';
    }
  }
  if (tags) {
    for (const key of [name,'local/'+name]) {
      if (Object.hasOwn(tags,key)) { delete tags[key]; labelCount++; }
    }
    /* 2026-12-18 补：幽灵路径还会嵌在别的套件键的 reads/deps 数组里（不是顶层键）。
       原只删顶层键 ⇒ 这类嵌套引用永远清不掉，--remove 报"已不在三表内"却留一地幽灵。
       递归扫全部嵌套数组，凡值是该套件路径的都删；计数统一进 labelCount。 */
    const stamp = 'regression/local/' + name + '.cjs';
    (function walk(node) {
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i--) {
          if (typeof node[i] === 'string' && (node[i] === stamp || node[i].endsWith('/local/' + name + '.cjs'))) {
            node.splice(i, 1); labelCount++;
          } else walk(node[i]);
        }
      } else if (node && typeof node === 'object') {
        Object.keys(node).forEach(function (k) { walk(node[k]); });
      }
    })(tags);
    if (labelCount) next[1]=JSON.stringify(tags,null,2)+'\n';
  }
  if (runner!==null) {
    next[2]=runner.replace(/^[ \t]*(?:Object\.assign\(\s*)?require\(['"]\.\/local\/([^'"]+)\.cjs['"]\)(?:,\s*\{[^\r\n]*\}\))?,?[ \t]*(?:\r?\n|$)/gm,
      (line,base)=>{ if (base!==name) return line; runnerCount++; return ''; });
    if (next[2].includes('./local/'+name+'.cjs')) throw Error('运行器仍引用套件：' + rel);
  }
  const paths=[SUB_REL,LBL_REL,RUN_REL];
  const patched=[];
  for (let i=0;i<paths.length;i++) {
    if (original[i]!==next[i] && writeText(root,paths[i],next[i],original[i])) patched.push(paths[i]);
  }
  if (paths.some((file,i)=>readText(root,file)!==next[i])) throw Error('注销时登记已变化：' + rel);
  return {removed,labels:labelCount,runner:runnerCount,patched};
}

function subsetText(original,name) {
  const rel='regression/local/'+name+'.cjs';
  const j=JSON.parse(original || '{}');
  const key=x=>typeof x==='string'?x:x?.path || x?.file;
  j.localOnly=j.localOnly || [];
  const local=new Set(j.localOnly.map(key)), seen=new Set();
  j.incloud=(j.incloud || []).filter(row=>{
    const k=key(row);
    if (!k || local.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (!local.has(rel) && !seen.has(rel)) j.incloud.push(rel);
  j.incloud.sort();
  j.total=j.incloud.length+j.localOnly.length;
  return JSON.stringify(j,null,2)+'\n';
}
function registerSubset(root, name) {
  const original=readText(root,SUB_REL);
  const changed=writeText(root,SUB_REL,subsetText(original,name),original);
  return {ok:true,patched:changed?[SUB_REL]:[]};
}

function labelText(original,name,always) {
  const j=JSON.parse(original || '{}');
  /* 2026-11-22 修：原来只写 `local/<name>` 一个键，但 `S6-F3`（s6-impact）是从货架上取
     **裸名**（`run.cjs local --list` 给的名字）去查标签的，查不到就判「在册无标签」，
     于是新加的套件必然在 S6-F3 上红一轮（实测 4 把全中）。
     两个键都写，谁按哪种名字查都能命中。 */
  const keys = ['local/' + name, name];
  let touched = false;
  const wantAlways = always !== false;   /* 缺省 true，向后兼容既有调用者 */
  keys.forEach(function (key) {
    if (!j[key]) {
      j[key] = { always: wantAlways, reads: ['regression/local/' + name + '.cjs'] };
      touched = true;
    } else if (j[key].always !== wantAlways) {
      /* 2026-11-26：迁移 localOnly/incloud 时同笔校正 always——原来只在新键时写，
         已存在的键不改 ⇒ 迁移到 localOnly 后 suite-labels 还留 always:true，
         clean 照样跑这把预写套件、发版红。这里写时就改对，不等闸来抓。 */
      j[key].always = wantAlways;
      touched = true;
    }
  });
  return touched?JSON.stringify(j,null,2)+'\n':original;
}

function registerLabel(root, name, always) {
  const original=readText(root,LBL_REL);
  const changed=writeText(root,LBL_REL,labelText(original,name,always),original);
  return {ok:true,patched:changed?[LBL_REL]:[]};
}

function runnerText(src,name) {
  if (src===null) throw Error('run.cjs 不在');
  const line = "    require('./local/" + name + ".cjs'),";
  if(src.includes(line.trim()))return src;
  if(!src.includes(ANCHOR))throw Error('run.cjs 里找不到锚 accept-req-gate');
  return src.replace(ANCHOR,ANCHOR+'\n'+line);
}

function registerRunner(root,name) {
  const src=readText(root,RUN_REL);
  const changed=writeText(root,RUN_REL,runnerText(src,name),src);
  return {ok:true,patched:changed?[RUN_REL]:[]};
}

// Reproduce only a first registration of a committed suite-machine seed.
// Regenerate the whole set from the pinned Git tree before any write. Never
// attest an arbitrary worktree, borrow other changes or backdate a receipt.
function rebuildSeed(root,name) {
  if(!/^[a-z][a-z0-9-]{2,48}$/.test(name)) throw Error('无效套件名');
  const rel='regression/local/'+name+'.cjs';
  const keys=[SUB_REL,LBL_REL,RUN_REL];
  const git=(...args)=>{
    const result=require('./tenonrail-project-git.cjs').gitAt(root,args);
    if(result.status!==0) throw Error('无法核实套件仓 '+args[0]+' '+String(result.stderr||result.error).slice(-150));
    return result.stdout;
  };
  const list=git('diff','--name-only','HEAD','--',...keys).trim().split(/\r?\n/).filter(Boolean);
  if (!list.length) return [];
  const ledger=require('./tenonrail-machine-ledger.cjs');
  const log=ledger.readLedger(root);
  const before=keys.map(k=>readText(root,k));
  const gaps=list.filter(k=>ledger.lastFor(log,k)?.hash!==ledger.hashOfText(before[keys.indexOf(k)]));
  if (!gaps.length) return [];
  const head=git('rev-parse','HEAD').trim();
  const source=git('show',head+':'+rel);
  if (git('diff','--cached','--name-only').trim() || git('diff','--name-only',head,'--',rel).trim()
      || !/\/\* tenonrail:suite-machine seed=[\dT:.Z-]+ \*\//.test(source.slice(0,240))
      || !source.includes("'local/"+name+"'")) throw Error('缺已入库的同名套件机原件');
  const raw=keys.map(k=>git('show',head+':'+k));
  const next=[subsetText(raw[0],name),labelText(raw[1],name,true),runnerText(raw[2],name)];
  if(keys.some((k,i)=>raw[i]===next[i] || before[i]!==next[i] || !list.includes(k))
      || git('rev-parse','HEAD').trim()!==head)
    throw Error('登记与原提交单件再生成结果不同，保留现场');
  for (const k of gaps) {
    const i=keys.indexOf(k);
    produce(root,k,before[i],next[i],{sourceCommit:head,sourceSuite:rel,operation:'regenerate'});
  }
  return gaps;
}

/** 从 regression/local/foo.cjs 或 foo 推导套件名 */
function baseName(relOrName) {
  const s = String(relOrName || '').replace(/\\/g, '/');
  const base = s.indexOf('/') >= 0 ? path.basename(s) : s;
  return base.replace(/\.cjs$/i, '');
}

function ensureTriad(root, relOrName) {
  const name = baseName(relOrName);
  const patched = [];
  const errs = [];
  const a = registerSubset(root, name);
  if (!a.ok) errs.push(a.err); else patched.push.apply(patched, a.patched || []);
  const b = registerLabel(root, name);
  if (!b.ok) errs.push(b.err); else patched.push.apply(patched, b.patched || []);
  const c = registerRunner(root, name);
  if (!c.ok) errs.push(c.err); else patched.push.apply(patched, c.patched || []);
  const uniq = patched.filter(function (p, i, arr) { return p && arr.indexOf(p) === i; });
  return { ok: !errs.length, errs: errs, name: name, patched: uniq };
}

module.exports = {
  SUB_REL: SUB_REL,
  LBL_REL: LBL_REL,
  RUN_REL: RUN_REL,
  writeText, withdrawSuite, rebuildSeed,
  registerSubset: registerSubset,
  registerLabel: registerLabel,
  registerRunner: registerRunner,
  ensureTriad: ensureTriad,
  baseName: baseName,
};