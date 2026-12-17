#!/usr/bin/env node
'use strict';
/**
 * 自证统一执行+上报（2026-12-03 主人令"直接补"）
 * 治的病：00:12定的"selfCheck失败自动报进化机"只落进模具模板，存量218个零件里217个没接。
 * 正路：不逐个改零件——改机件唯一收口 machine-edit 在提交后调本件跑改动件的 --self-check，
 *       失败统一走 tenonrail-selfcheck-signal.report，进化机 intake 可见。
 * 不是闸：不拦提交、不改 exit code；只让"自证失败"进账、让机器自己知道。
 */
const cp = require('child_process');
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..', '..');
const verifiedFailures=new WeakMap();
function failureEvidence(result) { return verifiedFailures.get(result)||null; }
function rememberFailure(row,identity) {
  if(!row.ok) verifiedFailures.set(row,Object.freeze({...identity,part:row.part,code:row.code,kind:row.kind}));
  return row;
}

/** 跑一个零件的 --self-check；返回 {part, ok, code, out}。 */
function runOne(rel, opts) {
  const o = opts || {};
  const no = why => ({part:rel,ok:false,code:7,why});
  const archived=typeof rel==='string' && /^docs\/wip\/_int\/[^/]+\.cjs$/.test(rel);
  if (typeof rel !== 'string' || (!archived && !/^(scripts|regression)\/.+\.(c?js)$/.test(rel))
      || rel !== path.posix.normalize(rel) || /[\\:\x00-\x1f]/.test(rel)) return no('须点名仓内规范脚本路径');
  const abs = path.join(ROOT,rel);
  if (!fs.existsSync(abs)) return { part: rel, ok: true, skipped: true, why: '件不存在' };
  if (path.relative(path.join(fs.realpathSync(ROOT),rel),fs.realpathSync(abs))) return no('自证路径包含重定向');
  if (archived) {
    const plan=require('./tenonrail-edit-guard.cjs').suggestVerify(rel);
    if (plan.kind!=='syntax' || plan.args.length!==2 || plan.args[0]!=='--check' || plan.args[1]!==rel) return no('历史脚本只接受点名的语法自证');
  }
  if (!archived && !selectSelfCheck(rel)) return {part:rel,ok:true,skipped:true,why:'该件的点名自证另由入库口执行'};
  let action;
  try { action = JSON.parse(process.env.TENONRAIL_DISPATCH_ACTION); } catch { return no('缺少已提交改件的中控派发'); }
  if (!action || action.machine !== 'lib/tenonrail-machine-edit' || !Array.isArray(action.args)
      || action.args.filter(a => a.startsWith('--path=')).length !== 1
      || !action.args.includes('--path='+rel)) return no('自证不属于本次改件');
  const grant=require('./tenonrail-console-gate.cjs').verifyAction(ROOT,action.machine,action.args);
  if (!grant.ok) return no('自证不属于本次改件');
  if (!/^[a-f0-9]{7,64}$/i.test(o.commit || '')) return no('缺少本次提交');
  const git = args => cp.spawnSync('git',['--literal-pathspecs',...args],{cwd:ROOT,encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
  const pinned=git(['rev-parse','--verify',o.commit+'^{commit}']);
  const commit=pinned.stdout?.trim();
  if(pinned.status!==0 || !/^[0-9a-f]{40,64}$/.test(commit||''))return no('无法核实提交对象');
  const identity={runId:grant.runId,commit};
  const named = git(['diff-tree','--root','--no-commit-id','--name-only','-r','-z',commit,'--',rel]);
  if (named.status !== 0 || !named.stdout.split('\0').includes(rel)) return no('提交未包含本件');
  const blob = git(['cat-file','blob',commit+':'+rel]);
  if (blob.status !== 0 || blob.stdout.replace(/\r\n/g,'\n') !== fs.readFileSync(abs,'utf8').replace(/\r\n/g,'\n')) return no('现件与本次提交不一致');
  const env = {...process.env,TENONRAIL_NO_EVOLUTION:'1'};
  for (const key of ['TENONRAIL_CONSOLE_TOKEN','TENONRAIL_CONSOLE_RUNID','TENONRAIL_DISPATCH_ACTION','TENONRAIL_DISPATCH_PROOF','TENONRAIL_EDIT_REQUEST_TOKEN']) delete env[key];
  if (archived) {
    const syntax=checkCommittedSyntax(blob.stdout);
    return rememberFailure({part:rel,executed:true,kind:'syntax',...syntax},identity);
  }
  const r = cp.spawnSync(process.execPath, [abs, '--self-check'], {
    cwd: ROOT, encoding: 'utf8', timeout: o.timeout || 60000, windowsHide: true,
    env,
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  if(blob.stdout.replace(/\r\n/g,'\n')!==fs.readFileSync(abs,'utf8').replace(/\r\n/g,'\n'))return no('自证期间现件有变化');
  return rememberFailure({part:rel,executed:true,kind:'self-check',ok:r.status===0,code:r.status??124,out:out.slice(-1200)},identity);
}

/** 跑多个改动件；失败的统一上报（单次，不重复）。 */
function checkCommittedSyntax(source) {
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(SystemRoot|WINDIR|LANG|TMP|TEMP)$/i.test(k)));
  const r=cp.spawnSync(process.execPath,['--check','-'],{input:source,encoding:'utf8',env,windowsHide:true,timeout:30000});
  return {ok:r.status===0,code:r.status??124,out:String(r.stderr || r.error?.message || '').slice(-1200)};
}

function selectSelfCheck(rel) {
  const plan = require('./tenonrail-edit-guard.cjs').suggestVerify(rel);
  return plan.args.length === 2 && plan.args[0] === rel && plan.args[1] === '--self-check';
}

function runAndReport(rels, opts) {
  const o = opts || {};
  const rows = (rels || []).filter(function (r) { return typeof r === 'string' && /\.(cjs|js)$/.test(r); })
    .map(function (r) { return runOne(r, o); });
  const fails = rows.filter(function (r) { return !r.ok && !r.skipped; });
  const reports = [];
  if (fails.length && !o.dryRun) {
    try {
      const sig = require('./tenonrail-selfcheck-signal.cjs');
      fails.filter(f => f.executed).forEach(function (f) {
        const res = sig.report(f.part, { ok: false, checks: [{ name: 'self-check exit=' + f.code, ok: false }] }, { source: o.source || 'edit-tail', evidence:f });
        reports.push({ part: f.part, reported: res.ok===true&&!res.skipped, why: res.why });
      });
    } catch (e) { reports.push({ why: '上报通道不可用：' + String(e).slice(0, 80) }); }
  }
  return { ok: fails.length === 0, rows: rows, fails: fails, reports: reports };
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  ck('只收.cjs/.js改动件', !runAndReport(['README.md'], { dryRun: true }).rows.length);
  ck('不存在的件安全跳过', runOne('scripts/not-exist.cjs').skipped === true);
  ck('仓外路径在读取前拒绝',runOne('../other.cjs').code === 7);
  ck('按登记命令区分有无自证，不执行未登记命令', selectSelfCheck('scripts/tenonrail-draft-machine.cjs')
    && !selectSelfCheck('scripts/lib/tenonrail-seal-apply.cjs'));
  ck('历史操作只校验 Git 内容语法：顶层抛异常的合法 JS 不执行，语法错误仍报红',
    checkCommittedSyntax("throw Error('不可执行历史任务')").ok && !checkCommittedSyntax('let = ;').ok);
  ck('全绿夹具报ok', runAndReport([], { dryRun: true }).ok === true);
  ck('失败上报不挡流程（返回结构含reports）', Array.isArray(runAndReport([], { dryRun: true }).reports));
  return { ok: t.every(function (x) { return x[1]; }), checks: t };
}
function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--self-check') {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]); });
    console.log('[自证统一执行] ' + (r.ok ? '全绿' : '有红'));
    process.exit(r.ok ? 0 : 1);
  }
  if (!args.length) { console.log('提交后的零件自证由中控“改机器件”按提交自动派发；--self-check 可检查本执行器');return; }
  console.error('[BLOCKED] 限本次改件提交。请从中控“改机器件”执行，由提交回执点名复验');
  process.exit(7);
}
module.exports = { failureEvidence, runOne: runOne, runAndReport: runAndReport, selfCheck: selfCheck };
if (require.main === module) main();
