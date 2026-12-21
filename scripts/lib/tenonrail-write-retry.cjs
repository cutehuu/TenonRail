'use strict';

/**
 * 落刀路径写盘：Windows 偶发 UNKNOWN / EPERM 时重试，不把进程打崩。
 * 标 left、apply 产品文件都走这里。调用方看返回值，禁止裸 writeFileSync 然后让编排层崩掉。
 */

const fs = require('fs');

function sleepMs(ms) {
  const n = Number(ms) || 0;
  if (n <= 0) return;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, n);
  } catch (e) {
    const until = Date.now() + n;
    while (Date.now() < until) { /* spin */ }
  }
}

function writeFileRetry(p, body, opts) {
  const write = (opts && typeof opts.write === 'function')
    ? opts.write
    : function (file, data) { fs.writeFileSync(file, data, 'utf8'); };
  const tries = (opts && opts.tries) || 5;
  const wait = (opts && opts.waitMs != null) ? opts.waitMs : 40;
  let last = null;
  let i;
  for (i = 0; i < tries; i++) {
    try {
      write(p, body);
      return { ok: true, tries: i + 1, error: null };
    } catch (e) {
      last = e;
      if (i + 1 < tries) sleepMs(wait * (i + 1));
    }
  }
  return { ok: false, tries: tries, error: last };
}

function writeJsonRetry(p, obj, opts) {
  return writeFileRetry(p, JSON.stringify(obj, null, 2) + '\n', opts);
}

function appendFileRetry(p, body, opts) {
  const append = (opts && typeof opts.append === 'function')
    ? opts.append
    : function (file, data) { fs.appendFileSync(file, data, 'utf8'); };
  const tries = (opts && opts.tries) || 5;
  const wait = (opts && opts.waitMs != null) ? opts.waitMs : 40;
  let last = null;
  let i;
  for (i = 0; i < tries; i++) {
    try {
      append(p, body);
      return { ok: true, tries: i + 1, error: null };
    } catch (e) {
      last = e;
      if (i + 1 < tries) sleepMs(wait * (i + 1));
    }
  }
  return { ok: false, tries: tries, error: last };
}


const releaseManifestOwners = new Map([
  ['regression/manifests/ship-ready-last.json','tenonrail-ship-ready'],
  ['regression/manifests/ship-chain-reds.json','deploy-orchestrator'],
  ['regression/manifests/ship-block-lights.json','tenonrail-ship-machine'],
  ['regression/manifests/red-lab.jsonl','tenonrail-red-lab'],
]);

function readReleaseFile(file) {
  try {
    if (!fs.lstatSync(file).isFile()) throw Error('发版账须为普通文件');
    const bytes = fs.readFileSync(file), text = bytes.toString('utf8');
    if (!Buffer.from(text,'utf8').equals(bytes)) throw Error('运行账含非法 UTF-8 字节');
    return text;
  } catch(error) { if (error.code==='ENOENT') return null; throw error; }
}

function storeReleaseFile(file, prior, text, staging, guard) {
  const path = require('node:path');
  const temp = path.join(staging,path.basename(file)+'.stage.tmp');
  // 本文件专用锁已持有，可回收上次进程退出留下的暂存件。
  fs.rmSync(temp,{force:true});
  try {
    fs.writeFileSync(temp,text,{flag:'wx',flush:true});
    if (prior!==null) fs.chmodSync(temp,fs.statSync(file).mode & 0o777);
    const restore = guard && require('./tenonrail-ro-guard.cjs').unlockSync(file);
    try {
      const result = writeFileRetry(file,text,{write:()=>{
        if (readReleaseFile(file)!==prior) throw Error('发版账在安装前发生变化');
        if (readReleaseFile(temp)!==text) throw Error('已签收的暂存件字节发生变化');
        fs.renameSync(temp,file);
      }});
      if (!result.ok) throw result.error;
    } finally { if (restore) restore(); }
  } finally { fs.rmSync(temp,{force:true}); }
}

function digestReleaseText(text) {
  return text===null ? null : require('node:crypto').createHash('sha256').update(text).digest('hex');
}

async function writeReleaseManifest(root, rel, text) {
  const path = require('node:path');
  const owner = releaseManifestOwners.get(rel);
  if (!owner || typeof text!=='string' || !text.endsWith('\n')) throw Error('缺登记的发版账产生端或完整文本');
  const append = owner==='tenonrail-red-lab';
  const lock = require('./tenonrail-deploy-state.cjs').withProjectLock;
  try {
    if (append && text.trimEnd().includes('\n')) throw Error('实验账只接受一条 JSONL');
    JSON.parse(text);
    root = fs.realpathSync(root);
    for (let attempt=0; ; attempt++) {
      try {
        return await lock(root,'release-manifest:'+rel,()=>installReleaseManifest(root,rel,owner,append,text));
      } catch(error) {
        if (error.code!=='EADDRINUSE' || attempt===6) throw error;
        await new Promise(resolve=>setTimeout(resolve,25*(attempt+1)));
      }
    }
  } catch(error) { return {ok:false,verified:false,error}; }
}

function installReleaseManifest(root,rel,owner,append,text) {
  const path = require('node:path'), ledger = require('./tenonrail-machine-ledger.cjs');
  const file = path.join(root,rel), dir = path.join(root,'.tenonrail','release-manifest-writes');
  for (const folder of [dir,path.dirname(file)]) {
    fs.mkdirSync(folder,{recursive:true});
    if (fs.realpathSync(folder)!==folder) throw Error('发版账目录超出所属项目');
  }
  const journal = path.join(dir,path.basename(file)+'.json');
  const receiptFor = (row,tx) => row.path===rel && row.machine===owner && row.action==='apply'
    && row.hash===tx.after.slice(0,16) && row.sourceBytes===tx.after
    && row.releaseManifest?.input===tx.input && row.releaseManifest?.before===tx.before;
  let rows;
  const receipts = () => rows ||= ledger.readLedger(root);
  const complete = (tx,prior) => {
    if (digestReleaseText(prior)!==tx.after) storeReleaseFile(file,prior,tx.text,dir,true);
    if (digestReleaseText(readReleaseFile(file))!==tx.after) throw Error('发版账安装后的字节不符');
    fs.unlinkSync(journal);
    fs.rmSync(path.join(dir,path.basename(file)+'.stage.tmp'),{force:true});
  };
  let prior = readReleaseFile(file);
  const pending = readReleaseFile(journal);
  if (pending!==null) {
    const tx = JSON.parse(pending);
    const digest = digestReleaseText(prior);
    const sha = /^[a-f0-9]{64}$/;
    if (tx.rel!==rel || !(tx.before===null || sha.test(tx.before)) || !sha.test(tx.input)
        || typeof tx.text!=='string' || digestReleaseText(tx.text)!==tx.after
        || (digest!==tx.before && digest!==tx.after)) throw Error('发版账有中断且现有字节发生变化');
    if (receipts().some(row=>receiptFor(row,tx))) {
      complete(tx,prior);
      if (tx.input===digestReleaseText(text)) return {ok:true,verified:true,recovered:true};
      prior=tx.text;
    } else {
      if (digest!==tx.before) throw Error('发版账已有新字节但缺少本笔凭据');
      // 没有产生端签收的中间件不能安装。原件还在，本次调用重新产生。
      fs.unlinkSync(journal);
    }
  }

  let next = text;
  if (append) {
    const current = prior || '';
    const tracked = require('./tenonrail-project-git.cjs').gitAt(root,['show','HEAD:'+rel]);
    if (tracked.error || tracked.status===null) throw Error('无法核对实验账的 Git 出身');
    const digest = digestReleaseText(current);
    const trusted = (tracked.status===0 ? tracked.stdout.replace(/\r\n/g,'\n')===current.replace(/\r\n/g,'\n') : !current)
      || receipts().some(row=>row.path===rel && row.machine===owner
        && (row.sourceBytes ? row.sourceBytes===digest : row.hash===digest.slice(0,16)));
    if (!trusted) throw Error('实验账旧段缺少凭据，保留原件及本次未发布状态');
    if (current.split(/\r?\n/).includes(text.trimEnd())) return {ok:true,verified:true,unchanged:true};
    next = current + (current && !current.endsWith('\n') ? '\n' : '') + text;
  } else if (prior===text) {
    const digest = digestReleaseText(text);
    if (receipts().some(row=>row.path===rel && row.machine===owner
        && (row.sourceBytes ? row.sourceBytes===digest : row.hash===digest.slice(0,16)))) {
      return {ok:true,verified:true,unchanged:true};
    }
  }

  const tx = {rel,before:digestReleaseText(prior),input:digestReleaseText(text),after:digestReleaseText(next),text:next};
  storeReleaseFile(journal,null,JSON.stringify(tx)+'\n',dir,false);
  // 先持久化候选的产生端凭据。判据只会接受和实际文件字节匹配的凭据。
  const receipt = ledger.record(root,'apply',rel,{machine:owner,hash:tx.after.slice(0,16),
    sourceBytes:tx.after,releaseManifest:{before:tx.before,input:tx.input}});
  if (!receipt || !receiptFor(receipt,tx)) throw Error('原产生端凭据未落账');
  complete(tx,prior);
  return {ok:true,verified:true};
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  let n = 0;
  const hit = writeFileRetry('x', 'a', {
    tries: 3,
    waitMs: 0,
    write: function () {
      n += 1;
      if (n < 2) {
        const e = new Error('UNKNOWN: unknown error, open');
        e.code = 'UNKNOWN';
        throw e;
      }
    }
  });
  pass('第一次 UNKNOWN 第二次写上', hit.ok === true && hit.tries === 2);
  const miss = writeFileRetry('x', 'a', {
    tries: 2,
    waitMs: 0,
    write: function () {
      const e = new Error('UNKNOWN');
      e.code = 'UNKNOWN';
      throw e;
    }
  });
  pass('次次 UNKNOWN 不抛给调用方', miss.ok === false && miss.error && miss.error.code === 'UNKNOWN');
  pass('JSON 写出走同一条', typeof writeJsonRetry === 'function');
  let an = 0;
  const ahit = appendFileRetry('x', 'a', {
    tries: 3,
    waitMs: 0,
    append: function () {
      an += 1;
      if (an < 2) {
        const e = new Error('UNKNOWN: unknown error, open');
        e.code = 'UNKNOWN';
        throw e;
      }
    }
  });
  pass('追加第一次 UNKNOWN 第二次写上', ahit.ok === true && ahit.tries === 2);
  const amiss = appendFileRetry('x', 'a', {
    tries: 2,
    waitMs: 0,
    append: function () {
      const e = new Error('UNKNOWN');
      e.code = 'UNKNOWN';
      throw e;
    }
  });
  pass('追加次次 UNKNOWN 不抛给调用方', amiss.ok === false && amiss.error && amiss.error.code === 'UNKNOWN');
  return { ok: ok, lines: lines };
}

module.exports = {
  writeFileRetry: writeFileRetry,
  writeJsonRetry: writeJsonRetry,
  appendFileRetry: appendFileRetry,
  writeReleaseManifest,
  selfCheck: selfCheck
};
