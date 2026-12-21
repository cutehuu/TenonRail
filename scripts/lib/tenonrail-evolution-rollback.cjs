#!/usr/bin/env node
'use strict';
/**
 * 进化机 · 代码级自愈回滚（2026-11-25 自查补）
 *
 * 设计稿 §5 承诺："每次自愈留账记 before/after SHA，同一故障只自愈一次，可一键回滚"。
 * 实测：账里从未有 SHA 字段，`--rollback` 命令也不存在——承诺是空话。本件补上。
 *
 * 安全边界（不覆盖他窗改动）：
 *   ① 只回滚事件账里 action=heal 且带 file/beforeSha/afterSha 的行；
 *   ② 当前文件 SHA 必须 == 账里的 afterSha（说明还是这次改完的样子），否则拒绝；
 *   ③ 还原源取 git HEAD 的 blob（机器件单写者改后不 commit，before 通常就是 HEAD）；
 *      HEAD 取不到或内容与 beforeSha 不符 ⇒ 拒绝，不猜；
 *   ④ 默认 dry-run 只出计划，`--apply` 才真写；不 commit、不碰产品件。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');

function sha16(buf) { return require('crypto').createHash('sha256').update(buf).digest('hex').slice(0, 16); }
function curSha(rel) { try { return sha16(fs.readFileSync(path.join(ROOT, rel))); } catch (e) { return ''; } }
function gitHeadBlob(rel) {
  const r = cp.spawnSync('git', ['show', 'HEAD:' + rel], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
  if (r.status !== 0) return null;
  return r.stdout;
}

/** 事件账读行（带 1-based 序号），只取 heal 行 */
function healRows(file) {
  const f = file || path.join(ROOT, 'docs/wip/_进化机事件账.jsonl');
  try {
    return String(fs.readFileSync(f, 'utf8')).split(/\r?\n/).filter(Boolean)
      .map(function (l, i) { try { return { n: i + 1, row: JSON.parse(l) }; } catch (e) { return null; } })
      .filter(function (x) { return x && x.row && x.row.action === 'heal'; });
  } catch (e) { return []; }
}

/** 回滚计划 + 安全校验（纯读，不写） */
function planRollback(n, opts) {
  const rows = healRows(opts && opts.file);
  const hit = rows.filter(function (x) { return x.n === Number(n); })[0];
  if (!hit) return { ok: false, why: '没有第 ' + n + ' 行 heal 账（或该行不是自愈记录）' };
  const r = hit.row;
  if (!r.file || !r.beforeSha || !r.afterSha) {
    return { ok: false, why: '该 heal 行缺 file/beforeSha/afterSha（旧账未记回滚资产，无法回滚）' };
  }
  if (/^(content|api|includes|mobile|pay)\//.test(r.file)) {
    return { ok: false, why: '产品件不在进化机回滚范围（须走落刀链）' };
  }
  const now = curSha(r.file);
  if (now !== r.afterSha) {
    return { ok: false, why: '当前文件 SHA(' + now + ') ≠ 账中 afterSha(' + r.afterSha + ')：疑似他窗改动，拒绝回滚以防覆盖' };
  }
  const blob = gitHeadBlob(r.file);
  if (blob == null) return { ok: false, why: 'git HEAD 取不到 ' + r.file + '，不猜回滚源' };
  if (sha16(blob) !== r.beforeSha) {
    return { ok: false, why: 'HEAD blob SHA(' + sha16(blob) + ') ≠ beforeSha(' + r.beforeSha + ')：before 已非 HEAD，拒绝回滚' };
  }
  return { ok: true, n: hit.n, file: r.file, beforeSha: r.beforeSha, afterSha: r.afterSha,
    content: blob, cmd: 'git show HEAD:' + r.file + ' > ' + r.file };
}

/** 执行回滚（仅 --apply 调；先 plan 校验再写，写完复验 SHA == beforeSha） */
function executeRollback(n, opts) {
  const p = planRollback(n, opts);
  if (!p.ok) return p;
  if (!opts || !opts.apply) return { ok: true, dry: true, plan: p, why: 'dry-run：未写盘' };
  try {
    fs.writeFileSync(path.join(ROOT, p.file), p.content, 'utf8');
  } catch (e) { return { ok: false, why: '写回失败：' + String(e && e.message || e) }; }
  const after = curSha(p.file);
  if (after !== p.beforeSha) return { ok: false, why: '回滚后 SHA(' + after + ') ≠ beforeSha(' + p.beforeSha + ')：回滚未生效' };
  return { ok: true, file: p.file, restoredSha: after, cmd: p.cmd };
}

// 查询由中控修改口入库。撤销只减掉本次实施稿的一行，保留后续登记。
function rollbackQuery(id,task,root=ROOT) {
  const gap=require('./tenonrail-evolution-gap.cjs');
  const {p,dir}=gap.readConfirmedRequest(id,task,root);
  const headerFile=path.join(dir,id+'.receipt.json');
  const proof=JSON.parse(fs.readFileSync(headerFile,'utf8'));
  const prior=gap.queryDefinitions(root,true);
  const found=prior.items.find(it=>it.title===p.spec.title && it.plan===proof.planId);
  if(!found) return {code:0,text:'该查询当前未登记'};
  if(proof.id!==id || proof.planId!==found.plan || !proof.writeReceipt?.sha) throw Error('当前查询与原实施稿凭据不一致');
  const file=gap.queryCatalog;
  const original=prior.bytes.toString('utf8').replace(/\r\n/g,'\n');
  const line='- '+(found.registeredTitle || found.title)+' ｜ 实施稿 '+found.plan+'\n';
  if(!original.includes(line)) throw Error('当前登记行无法核对');
  const res=cp.spawnSync(process.execPath,[path.join(root,'scripts/tenonrail-console.cjs'),'改机器件','--exec','--quiet-guide',
    '--path='+file,'--task-id='+task,'--content='+original.replace(line,''),'--why=撤销已确认的查询 '+id,
    '--expect-source='+require('crypto').createHash('sha256').update(prior.bytes).digest('hex')],{cwd:root,encoding:'utf8',windowsHide:true});
  const receipt=/^\[修改口回执\] (.+)$/m.exec(res.stdout || '');
  const row=receipt && JSON.parse(receipt[1]);
  if(res.status!==0 || !row?.ok || !row.sha || gap.queryDefinitions(root).items.some(it=>it.title===found.title)) throw Error('查询撤销未取得入库与读回凭据');
  return {code:0,text:'已撤销「'+found.title+'」，点名提交 '+row.sha};
}

module.exports = { rollbackQuery, ROOT: ROOT, sha16: sha16, curSha: curSha,
  healRows: healRows, planRollback: planRollback, executeRollback: executeRollback };

/* 2026-12-08：补真自检 —— 本件原先连 self-check 字样都没有。
   边界诚实：只验 sha16/curSha 两个纯函数的契约，不验真实回滚执行。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading === undefined ? '' : reading).slice(0, 80) }); }
  const _h = sha16(Buffer.from('abc'));
  ck('sha16：取 sha256 前 16 位（abc 的已知值）', _h === 'ba7816bf8f01cfea', _h);
  ck('sha16：结果恒为 16 位小写十六进制', /^[0-9a-f]{16}$/.test(_h));
  ck('sha16：确定性（同输入同结果）', sha16(Buffer.from('abc')) === _h);
  ck('sha16：不同输入不同结果（反向自证）', sha16(Buffer.from('abd')) !== _h);
  ck('curSha：不存在的件返回空串而不抛', curSha('__no_such_file_xyz__.cjs') === '');
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
