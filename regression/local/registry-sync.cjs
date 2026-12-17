#!/usr/bin/env node
'use strict';
/**
 * 注册表同步判据（2026-11-24 主人令：新套件/新清单/新域必须跟表；「没有这个，就不判完整」）
 *
 * 机制在那头：`scripts/tenonrail-registry-sync.cjs`（--check 红 / --write 一条命令修）+
 * `scripts/tenonrail-suite-count.cjs --add` 加完套件自动跑一次 --write。
 * 本套件是它在 clean 里的落点：表没跟上 ⇒ 体检不判完整（red）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

// 用实际 CLI 的 --add 分支取调用回执。只替身登记、入库及进程边界，不在真实仓加套件。
function addSync(src,inner) {
  const calls=[],entry={},sandbox={
    module:entry,__dirname:path.join(ROOT,'scripts'),console:{log(){},warn(){}},
    process:{execPath:process.execPath,argv:['node','tenonrail-suite-count.cjs','--add','regression/local/fixture.cjs'],
      env:inner?{TENONRAIL_REGISTRY_SYNC_INNER:'1'}:{}},
    require:Object.assign(name=>{
      if(name==='fs')return {};
      if(name==='path')return path;
      if(name==='./lib/tenonrail-suite-count-lib.cjs')return {triple:()=>''};
      if(name==='./lib/tenonrail-machine-commit.cjs')return {commitMachineEdit(){calls.push('commit');return {ok:true};}};
      if(name==='child_process')return {spawnSync(bin,args,opts){
        calls.push(bin===process.execPath && args.length===2 && args[0]==='scripts/tenonrail-registry-sync.cjs'
          && args[1]==='--write' && opts.cwd===ROOT && opts.env.TENONRAIL_REGISTRY_SYNC_INNER==='1'?'sync':'wrong');
        return {status:0};
      }};
      throw Error('未登记的依赖 '+name);
    },{main:entry}),
    add(file){calls.push('add');return {counts:{},patched:[file],fails:[]};}
  };
  require('node:vm').runInNewContext(src.replace(/^#![^\n]*/,'').replace('function main() {','function main() { const addSuite=add;'),sandbox,{timeout:1500});
  return calls.join(',');
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name + (detail ? '　' + detail : '')); }
  }
  const lib = require(path.join(ROOT, 'scripts/tenonrail-registry-sync.cjs'));
  pass('同步机在盘且导出 check/write', typeof lib.check === 'function' && typeof lib.write === 'function');

  /* 登记表：每条都要有 check；能派生的都要有 write（否则只能人改，不算"实时跟"）。 */
  const manifestPath = path.join(ROOT, lib.MANIFEST_REL);
  pass('登记表在盘', fs.existsSync(manifestPath));
  let regs = [];
  try { regs = JSON.parse(fs.readFileSync(manifestPath, 'utf8')).registries || []; } catch (e) { regs = []; }
  pass('登记表条目 ≥3（宿主/三轨/计数）', regs.length >= 3, '现 ' + regs.length);
  const noCheck = regs.filter(function (r) { return !r || !String(r.check || '').trim(); });
  pass('真禁：不许有缺 check 的登记条目（红不了的同步＝没同步）', noCheck.length === 0, JSON.stringify(noCheck.slice(0, 2)));
  const noWrite = regs.filter(function (r) { return !r || !String(r.write || '').trim(); });
  pass('真禁：派生类登记必须有 write（只查不修＝只能人手改）', noWrite.length === 0, JSON.stringify(noWrite.slice(0, 2)));

  /* add 套件必须自动跟表（钩子在 suite-count 的 --add 尾部） */
  const scSrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-suite-count.cjs'), 'utf8');
  pass('加套件自动跟表（suite-count --add 尾部调 registry-sync）',addSync(scSrc,false)==='add,commit,sync');
  pass('内层新增仍入库且不递归触发同步',addSync(scSrc,true)==='add,commit');
  const add=scSrc.indexOf("if (args.indexOf('--add') >= 0)");
  const tail=scSrc.slice(add),outer=tail.replace("if (!process.env.TENONRAIL_REGISTRY_SYNC_INNER)","if (false)");
  pass('只给删除分支跟表不能覆盖新增',add>0 && outer!==tail && addSync(scSrc.slice(0,add)+outer,false)==='add,commit');
  /* 真禁形（两条 ASCII）：同步机不许有跳过开关、不许只查不写还自称绿。 */
  const libSrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-registry-sync.cjs'), 'utf8');
  pass('真禁：同步机不许有跳过开关（无 TENONRAIL_REGISTRY_SYNC_OFF 之类旁路）',
    !/TENONRAIL_REGISTRY_SYNC_OFF|SKIP_REGISTRY_SYNC/.test(libSrc));
  pass('真禁：--check 不许写成永远返回 0（problems 非空必须非零退出）',
    !/return 0;\s*\/\/\s*always/.test(libSrc) && /problems\.length/.test(libSrc));
  pass('真禁：不许把缺 check 的登记条目当绿', !/if\s*\(!r\.check\)\s*return\s+false/.test(libSrc));
  pass('真禁：不许跳过套件登记比对（missingSubset 不许恒空）', !/missingSubset\s*=\s*\[\]\s*;/.test(libSrc));

  /* 本体：派生表与实现一致 */
  const problems = lib.check();
  pass('派生表全部跟上（宿主表/三轨/计数/套件登记）', problems.length === 0, problems.slice(0, 3).join('；'));

  return { name: 'local/registry-sync', ok: ok, lines: lines };
}

module.exports = { name: 'registry-sync', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
