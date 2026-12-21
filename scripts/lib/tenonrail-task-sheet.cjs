#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 任务单（2026-11-28 主人令：根治"只把活干一半"）
 *
 * 直写者接一条指令 → 先拆成步骤清单、写进账 → 每做完一步 append 一条带证据的绿灯 →
 * 全绿才算结束。**没全绿，提交闸和交付闸不放行**（焊在 pre-commit / seal-commit）。
 *
 * 口径（总方针 §0）：机器管"完整、记住该记住的、指路"——任务单就是这个"记住"；
 * 思考、判断、拆解由 agent 做，机器只负责盯住"该亮的灯亮了没"，不替 agent 干活。
 *
 * 用口：
 *   node scripts/tenonrail-console.cjs 账本馆 task-sheet --open <taskId> --title="<主人原句>" --steps="a,b,c" [--owner=draft] --exec
 *   node scripts/tenonrail-console.cjs 账本馆 task-sheet --light <taskId> --step=<id> --evidence="<cmd或file:line>" [--note=...] --exec
 *   node scripts/lib/tenonrail-task-sheet.cjs --status [taskId]       # ✓/☐ + n/N + 下一盏
 *   node scripts/lib/tenonrail-task-sheet.cjs --gate                   # 有未全绿单 ⇒ exit 1（焊闸用）
 *   node scripts/lib/tenonrail-task-sheet.cjs --self-check
 *
 * 账：docs/wip/_任务单账.jsonl（append-only）。绿灯=事件，全绿=推导值，不许涂 status。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const WRITE_FLAGS = ['--open', '--light', '--close', '--void'];
const BLOCKED = '[BLOCKED] 通过中控账本馆 task-sheet <动作> <任务号> [参数] --exec 写任务单';
const LEDGER = path.join(ROOT, 'docs', 'wip', '_任务单账.jsonl');
/** 隔离账：测试/套件设 TENONRAIL_TASK_SHEET_FILE 就只写隔离账，不污染真账（同 work-report 口径）。 */
function ledgerPath() {
  const env = String(process.env.TENONRAIL_TASK_SHEET_FILE || '').trim();
  return env ? (path.isAbsolute(env) ? env : path.join(ROOT, env)) : LEDGER;
}
function readAll(file=ledgerPath()) {
  let raw;
  try { raw=fs.readFileSync(file,'utf8'); }
  catch (error) { if (error.code==='ENOENT') return []; throw error; }
  return raw.split(/\r?\n/).filter(line=>line.trim()).map((line,index)=>{
    let row;
    try { row=JSON.parse(line); } catch { throw Error('任务单历史记录无法解析，第 '+(index+1)+' 条'); }
    if (!row || typeof row.taskId!=='string' || typeof row.action!=='string') throw Error('任务单历史记录缺任务或动作，第 '+(index+1)+' 条');
    return row;
  });
}
function append(row) {
  const p = ledgerPath();
  try { fs.mkdirSync(path.dirname(p), { recursive: true }); } catch (e) { /* 目录在 */ }
  fs.appendFileSync(p, JSON.stringify(Object.assign({ at: new Date().toISOString() }, row)) + '\n', 'utf8');
}
function head() {
  try {
    return require('child_process').execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch (e) { return ''; }
}

/** 全绿判定：纯函数、从账推导。不读可写 status 字段（防涂绿）。 */
function judge(taskId, rows) {
  const all = rows || readAll();
  const mine = all.filter(function (r) { return r.taskId === taskId; });
  const open = mine.filter(function (r) { return r.action === 'open'; }).pop();
  if (!open) return { exists: false, allGreen: false, done: 0, total: 0, gaps: [], next: '未建单：先 --open' };
  /* 2026-11-28 主人令「给任务单一个作废的路径」：作废是终态——任何查询都显示已作废，
     不许再亮灯/重开。历史行保留不抹账，只是不再生效。 */
  const voidRow = mine.filter(function (r) { return r.action === 'void'; }).pop();
  if (voidRow) {
    return { exists: true, voided: true, taskId: taskId, title: open.title || '',
      allGreen: false, done: 0, total: 0, gaps: [], next: '',
      why: voidRow.why || '已作废', voidAt: voidRow.at };
  }
  const required = (open.steps || []).filter(Boolean);
  const lit = Object.create(null);
  mine.forEach(function (r) {
    if (r.action === 'step-done' && r.stepId) {
      /* 绿灯必须有证据；无证据的不算（防口头点灯） */
      if (r.evidence && (r.evidence.cmd || r.evidence.file || r.evidence.note || r.evidence.raw)) lit[r.stepId] = r;
    }
    if (r.action === 'reopen' && r.stepId) delete lit[r.stepId];   /* 重开：保留历史但灯灭 */
  });
  const gaps = required.filter(function (s) { return !lit[s]; });
  const done = required.length - gaps.length;
  return {
    exists: true, taskId: taskId, title: open.title || '', owner: open.owner || '',
    allGreen: gaps.length === 0, done: done, total: required.length,
    gaps: gaps, next: gaps.length ? ('下一盏待亮：' + gaps[0] + '（--light ' + taskId + ' --step=' + gaps[0] + ' --evidence="<证据>"）') : '',
  };
}

/** 当前活跃单（最近建、未全绿的），开机摘要用。 */
function active(rows) {
  const all = rows || readAll();
  const closed = Object.create(null);
  all.forEach(function (r) {
    if (r.action === 'close' || r.action === 'void') closed[r.taskId] = true;
  });
  const opens = all.filter(function (r) { return r.action === 'open' && !closed[r.taskId]; });
  for (let i = opens.length - 1; i >= 0; i -= 1) {
    const j = judge(opens[i].taskId, all);
    if (!j.allGreen) return j;
  }
  return null;
}

function openTask(taskId, title, steps, owner, runId) {
  const ids = (steps || []).map(function (s) { return String(s).trim(); }).filter(Boolean);
  if (!taskId || !title || !ids.length) return { ok: false, why: '要 --open <taskId> --title=... --steps=a,b,c' };
  const dup = judge(taskId);
  if (dup.exists) return { ok: false, why: '任务单 ' + taskId
    + (dup.voided ? ' 已作废（不许复用，另起 id）' : ' 已存在，不许覆盖（可另起 id 或 --light）') };
  append({ action: 'open', taskId: taskId, title: title, steps: ids, owner: owner || 'draft', head: head(), runId });
  return judge(taskId);
}

function light(taskId, stepId, evidence, note, runId) {
  const j = judge(taskId);
  if (!j.exists) return { ok: false, why: '任务单 ' + taskId + ' 不存在' };
  if (j.voided) return { ok: false, why: '任务单 ' + taskId + ' 已作废（' + j.why + '），不许再亮灯' };
  if (j.gaps.indexOf(stepId) < 0) return { ok: false, why: '步骤 ' + stepId + ' 不在待亮清单（已亮或不存在）' };
  if (!evidence && !note) return { ok: false, why: '绿灯必须带证据：--evidence="<cmd或file:line>" 或 --note=...' };
  append({ action: 'step-done', taskId: taskId, stepId: stepId,
    evidence: evidence ? { raw: evidence } : { note: note }, note: note || '', head: head(), runId });
  return judge(taskId);
}

function render(j) {
  if (!j.exists) return '[任务单] 无活跃单';
  const lines = ['[任务单] ' + j.taskId + ' ' + j.title];
  (j.gaps.length ? j.steps || [] : []);
  return lines.join('\n');
}

/** 渲染带步骤全貌（internal，status 命令用）。 */
function statusText(j) {
  if (!j.exists) return '[任务单] 无任务单';
  if (j.voided) return '[任务单] ' + j.taskId + ' ' + j.title + '\n  ⛔ 已作废（' + j.why + '）\n  作废时刻：' + j.voidAt;
  const rows = readAll().filter(function (r) { return r.taskId === j.taskId; });
  const op = rows.filter(function (r) { return r.action === 'open'; }).pop();
  const lit = Object.create(null);
  rows.forEach(function (r) {
    if (r.action === 'step-done' && r.stepId && r.evidence) lit[r.stepId] = r;
    if (r.action === 'reopen' && r.stepId) delete lit[r.stepId];
  });
  const body = (op.steps || []).map(function (s) {
    const r = lit[s];
    return '  ' + (r ? '[✓]' : '[ ]') + ' ' + s + (r && r.note ? ' — ' + r.note : '');
  }).join('\n');
  return '[任务单] ' + j.taskId + ' ' + j.title + '\n' + body
    + '\n  ' + j.done + '/' + j.total + ' 步完成' + (j.allGreen ? ' 全绿 ✅' : '\n  ' + j.next);
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const key = '__selftest_task_' + process.pid + '_' + Date.now();
  const oldEnv = process.env.TENONRAIL_TASK_SHEET_FILE;
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-task-sheet-'));
  const tmp = path.join(dir, 'sheet.jsonl');
  process.env.TENONRAIL_TASK_SHEET_FILE = tmp;
  try {
    const special=judge('fixture',[{taskId:'fixture',action:'open',steps:['constructor','__proto__']}]);
    ck('继承属性名也须逐步提供证据',special.done===0 && special.gaps.length===2 && !special.allGreen);
    const o = openTask(key, '自测', ['a', 'b', 'c']);
    ck('建单三步、零灯', o.exists && o.total === 3 && o.done === 0 && !o.allGreen);
    const l1 = light(key, 'a', 'node --check x.cjs');
    ck('亮一盏、证据必带', l1.done === 1 && !l1.allGreen && l1.gaps.indexOf('a') < 0);
    const noEv = light(key, 'b', '');
    ck('无证据不许点灯（防涂绿）', noEv.ok === false);
    const l2 = light(key, 'b', 'file:line');
    const l3 = light(key, 'c', 'note');
    ck('全绿才成立', l3.allGreen && l3.done === 3 && l3.gaps.length === 0);
    ck('全绿判定是推导值（账里无 status 字段）',
      readAll().every(function (r) { return r.status === undefined && r.allGreen === undefined; }));
    const dup = openTask(key, '重复', ['x']);
    ck('不许覆盖已建单', dup.ok === false);
    /* 主人裁决：任务单只管单写者，发版/写稿单可关闭，关闭后 active 不再返回 */
    append({ action: 'close', taskId: key, why: '自测关闭' });
    ck('关闭的单一律不再 active（发版/写稿可退出任务单约束）',
      active(readAll()) === null || active(readAll()).taskId !== key);
    /* 作废是终态：judge 显示 voided、status 显示已作废、不许再亮灯、不许复用 id */
    const vk = key + '-void';
    openTask(vk, '待作废', ['x']);
    append({ action: 'void', taskId: vk, why: '自测作废' });
    const vj = judge(vk);
    ck('作废单 judge 显示终态', vj.voided === true && /作废/.test(statusText(vj)));
    ck('作废单不许再亮灯/复用', light(vk, 'x', '证据').ok === false && openTask(vk, '复用', ['y']).ok === false);
  } catch (e) {
    ck('自测可跑', false, String(e && e.message || e));
  } finally {
    if (oldEnv === undefined) delete process.env.TENONRAIL_TASK_SHEET_FILE;
    else process.env.TENONRAIL_TASK_SHEET_FILE = oldEnv;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

function main() {
  const a=process.argv.slice(2);
  if (a.some(arg => WRITE_FLAGS.includes(arg))) { console.error(BLOCKED); return 7; }
  const pos = a.filter(function (x) { return x.charAt(0) !== '-'; });
  if (a.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    return r.ok ? 0 : 1;
  }
  if (a.indexOf('--status') >= 0) {
    const id = pos[0] || '';
    console.log(statusText(id ? judge(id) : (active() || { exists: false })));
    return 0;
  }
  if (a.indexOf('--gate') >= 0) {
    const act = active();
    if (act) {
      console.error('[任务单闸] 未全绿：' + act.taskId + ' ' + act.done + '/' + act.total + ' — ' + act.next);
      return 1;
    }
    console.log('[任务单闸] 无未全绿任务单，放行');
    return 0;
  }
  console.log(['任务单 · 把指令拆成步骤，一灯一灯亮，全绿才算完',
    '  通过中控账本馆 task-sheet <动作> <任务号> [参数] --exec 建单、亮灯、关闭和作废',
    '  --open <taskId> --title="<原句>" --steps="a,b,c" [--owner=draft]  建单',
    '  --light <taskId> --step=<id> --evidence="<cmd或file:line>"        亮一盏（必须带证据）',
    '  --status [taskId]   看 ✓/☐ 与 n/N、下一盏',
    '  --void <taskId> [--why=理由]  作废（终态：任何查询都显示已作废，不许再亮灯）',
    '  --gate              有未全绿单 ⇒ exit 1（提交闸焊点）',
    '  --self-check',
  ].join('\n'));
  return 0;
}

function runAuthorized(args, env) {
  const [action, id, ...flags] = args;
  const options = { '--open':['title','steps','owner'], '--light':['step','evidence','note'], '--close':['why'], '--void':['why'] };
  if (!Object.hasOwn(options,action) || typeof id !== 'string' || !id.trim() || id.startsWith('-') || /[\x00-\x1f]/.test(id)) throw Error('任务动作或编号无效');
  const fields = new Map();
  for (const flag of flags) {
    const field = /^--([a-z]+)=(.+)$/u.exec(flag);
    if (!field || !options[action].includes(field[1]) || fields.has(field[1]) || !field[2].trim() || /[\x00-\x1f]/.test(field[2])) throw Error('任务单字段无效或重复');
    fields.set(field[1],field[2]);
  }
  if (action === '--open') {
    const steps = (fields.get('steps') || '').split(/[,，]/).map(s=>s.trim());
    if (!fields.has('title') || steps.some(s=>!s) || new Set(steps).size !== steps.length) throw Error('建单须有标题和互异的步骤');
  }
  if (action === '--light' && (!fields.has('step') || !fields.has('note') && !fields.has('evidence'))) throw Error('点灯须给步骤和证据');
  if (process.env.TENONRAIL_TASK_SHEET_FILE) throw Error('正式任务单须使用本项目的固定账');
  const grant = require('./tenonrail-console-gate.cjs').enterAction(ROOT,'lib/tenonrail-machine-books',['task-sheet',...args],env);
  if (!grant.ok) throw Error('[BLOCKED] '+grant.why);
  let dir=fs.realpathSync(ROOT);
  for (const name of ['docs','wip']) {
    dir=path.join(dir,name);
    fs.mkdirSync(dir,{recursive:true});
    if (!fs.lstatSync(dir).isDirectory() || path.relative(dir,fs.realpathSync(dir))) throw Error('任务单目录归属不符');
  }
  return require('./tenonrail-deploy-state.cjs').withProjectLock(ROOT,'ledger-task-sheet',()=>{
    const stat=fs.lstatSync(LEDGER,{throwIfNoEntry:false});
    if (stat) {
      if (!stat.isFile() || path.relative(LEDGER,fs.realpathSync(LEDGER))) throw Error('任务单不是本项目的普通账');
      const prior=fs.readFileSync(LEDGER,'utf8');
      if (prior && !prior.endsWith('\n')) throw Error('任务单末行未完整终止');
    }
    const rows=readAll().filter(row=>row.taskId===id);
    let state;
    if (action==='--open') {
      state=openTask(id,fields.get('title'),fields.get('steps').split(/[,，]/),fields.get('owner'),grant.runId);
    } else if (action==='--light') {
      state=light(id,fields.get('step'),fields.get('evidence'),fields.get('note'),grant.runId);
    } else {
      if (!rows.some(row=>row.action==='open')) throw Error('任务单不存在');
      const verb=action.slice(2), prior=rows.find(row=>row.action===verb);
      if (prior) return {runId:grant.runId,priorRunId:prior.runId || null,taskId:id,action,changed:false};
      const why=fields.get('why') || (verb==='void' ? '作废：不再适用（主人裁决）' : '误建/不适用（发版写稿各有终点）');
      append({action:verb,taskId:id,why,head:head(),runId:grant.runId});
      state=judge(id);
    }
    if (state.ok===false) throw Error(state.why);
    return {runId:grant.runId,taskId:id,action,changed:true,state};
  });
}

function activeForProject(root) {
  return active(readAll(path.join(root,'docs','wip','_任务单账.jsonl')));
}
function blockedWrite() { return {ok:false,why:BLOCKED}; }
module.exports = { judge, active, activeForProject, openTask:blockedWrite, light:blockedWrite, runAuthorized, statusText, selfCheck, readAll };
if (require.main === module) process.exit(main());
