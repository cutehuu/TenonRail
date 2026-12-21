'use strict';
/* @forge-generated level=4 — 判据锻造机生成；登记时 suite-count 核此标记 */
/**
 * 打壳指纹幂等：产品文件集合无新修改不升号，有新修改才升；升号后记基准覆盖gradle/PHP自激；指纹判据覆盖字条/FO（判据锻造机生成；等级 4）
 * 契约：打壳指纹幂等：产品文件集合无新修改不升号，有新修改才升；升号后记基准覆盖gradle/PHP自激；指纹判据覆盖字条/FO
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const ROOT = repoRoot();
  const lines = []; let ok = true;
  function pass(name, cond, detail) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
    if (!cond) ok = false;
  }

  /* 行为级：真调指纹库 + 文本核**真路**（release-auto.bumpBeforeShip）接线。
     2026-11-27 修"判据守死路"：升号已挪到起链前，preflight 的 healShellBump 是
     二次防御（FORCE 全仓无 set、字条起链前消费 ⇒ 恒不升），不能再当主断言守。 */
  const fp = require(path.join(ROOT, 'scripts/lib/tenonrail-shell-fingerprint.cjs'));
  const pSrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-deploy-preflight.cjs'), 'utf8');
  const rSrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-release-auto.cjs'), 'utf8');
  const sc = require('../lib/regression-project.cjs').withProject('shell-fingerprint-gate', () => {
    const sc = fp.selfCheck();
    pass('指纹库自检全绿', sc.ok === true);
    const cur = fp.fingerprint(ROOT);
    pass('当前产品指纹算得出（工作区内容口径）', /^[0-9a-f]{40}$/.test(cur));
    const n = fp.needBump(ROOT);
    pass('needBump 有确定结论', typeof n.need === 'boolean' && !!n.why);
    return sc;
  });
  const os=require('os'),{gitAt}=require('../../scripts/tenonrail-island-onboard.cjs');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-frozen-fingerprint-'));
  const git=args=>{const r=gitAt(root,args);if(r.status!==0)throw Error(r.stderr);return r.stdout.trim();};
  try {
    git(['init','-q']);
    fs.mkdirSync(path.join(root,'pay'));
    const file=path.join(root,'pay','中文.php');
    fs.writeFileSync(file,'<?php return 1;\r\n');
    git(['add','--','pay']);git(['-c','user.name=fixture','-c','user.email=fp@example.invalid','commit','-qm','baseline']);
    const head=git(['rev-parse','HEAD']),original=fp.revisionFingerprint(root,head);
    pass('Git 提交与干净工作树按同一规则计算含中文路径的产品指纹',original.length===64 && fp.revisionFingerprint(root)===original);
    fs.writeFileSync(file,'<?php return 2;\r\n');
    pass('未提交的产品改动不污染上版指纹',fp.revisionFingerprint(root)!==original && fp.revisionFingerprint(root,head)===original);
  } finally { fs.rmSync(root,{recursive:true,force:true}); }

  /* 双头防护：全仓没有一处 **set** FORCE（只有 delete）——谁再把升号挪回 preflight 就红 */
  const releaseSrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-release-auto.cjs'), 'utf8');
  const decideSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-release-decide.cjs'), 'utf8');
  pass('FORCE 全仓无 set（升号只在真路，preflight 不会二次升）',
    !/TENONRAIL_RELEASE_FORCE_SHELL\s*=\s*['"]1['"]/.test(releaseSrc + pSrc + decideSrc));
  // 执行实际核验函数。只在边界替换版本库，明确检查机器提交和产品提交分离。
  const body=pSrc.match(/function healShellBump\(\)\s*\{[\s\S]*?^\}/m)?.[0];
  const frozen=(fn,ok)=>{
    const head='1'.repeat(40),productHead='2'.repeat(40),calls=[];
    const version={verifyFrozenShell(...args) {
      calls.push(args);
      return {ok,head,productHead,why:'版本不一致',code:1,name:'1.0.0'};
    }};
    try {
      const result=require('node:vm').runInNewContext(fn+'\nhealShellBump()',{
        ROOT,SNAP_ENV:{head,productHead},DRY:false,process:{env:{}},record:(id,title,status)=>status,
        require:name=>{if (name!=='./lib/tenonrail-shell-version.cjs') throw Error(name);return version;}
      },{timeout:1000});
      return result===(ok?'ok':'blocked') && calls.length===1
        && JSON.stringify(calls[0])===JSON.stringify([ROOT,head,productHead]);
    } catch {return false;}
  };
  pass('预检只核冻结版本，不能再升一次号',!!body && frozen(body,true) && frozen(body,false)
    && !/\bsv\s*\.\s*bumpShell\s*\(/.test(pSrc));
  pass('丢产品提交、提交串位及多升号任一变异均被拒绝',!!body
    && !frozen(body.replace(/\bsv\.verifyFrozenShell\([^)]*\)/,'sv.verifyFrozenShell(ROOT,SNAP_ENV.head)'),true)
    && !frozen(body.replace(/\bsv\.verifyFrozenShell\([^)]*\)/,'sv.verifyFrozenShell(ROOT,SNAP_ENV.productHead,SNAP_ENV.head)'),true)
    && !frozen(body.replace('{','{ sv.bumpShell(ROOT);'),true));

  pass('隔离仓的真实基准被篡改后必须升号',sc.checks.some(row => row.name === '隔离仓变异基准必须升号' && row.ok));
  return { name: 'local/shell-fingerprint-gate', ok: ok, lines: lines };
}
module.exports = { name: 'local/shell-fingerprint-gate', run: run };
