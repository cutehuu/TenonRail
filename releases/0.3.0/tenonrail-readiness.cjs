'use strict';
// 落刀、发版的项目侧只读前置检查，沿用两台机器实际使用的判定。
const fs = require('node:fs');
const path = require('node:path');
const {gitAt} = require('./tenonrail-project-git.cjs');
const {frozenSource} = require('./tenonrail-ship-frozen-source.cjs');
const delivery = require('./tenonrail-deliver-receipt.cjs');

function checkedPath(root,rel,projects) {
  if(typeof rel !== 'string' || rel.split('/').some(p=>!p || p.startsWith('.') || /[\\:*?"<>|\x00-\x1f]/.test(p) || /[. ]$/.test(p))) throw Error('项目相对路径无效');
  const file=path.join(root,rel);
  if(path.relative(file,fs.realpathSync(file))!=='') throw Error('项目路径经过链接');
  for(const p of projects){
    if(!p.projectHome || !path.isAbsolute(p.projectHome) || !fs.existsSync(p.projectHome)) continue;
    const home=fs.realpathSync(p.projectHome);
    if(path.relative(home,root)==='') continue;
    const sub=path.relative(root,home), rest=path.relative(home,file);
    if(sub!== '..' && !sub.startsWith('..'+path.sep) && !path.isAbsolute(sub)
        && rest!== '..' && !rest.startsWith('..'+path.sep) && !path.isAbsolute(rest)) throw Error('路径属于另一项目');
  }
  return file;
}
function check(project,registry,workflow,subject) {
  if(!project?.takenOver || !Array.isArray(project.workflows) || !project.workflows.includes(workflow)) throw Error('当前项目未启用 '+workflow);
  const root=fs.realpathSync(project.projectHome);
  if(workflow==='cut-readiness'){
    if(!/^docs\/.+\.md$/u.test(subject)) throw Error('需要项目 docs 中的稿');
    checkedPath(root,subject,registry.projects);
    const folder=checkedPath(root,'docs/wip/_delivered',registry.projects);
    for(const name of fs.readdirSync(folder)){
      if(name.endsWith('.json') && !fs.lstatSync(path.join(folder,name)).isFile()) throw Error('交付凭据目录含链接');
    }
    const wip=path.dirname(folder);
    for(const name of fs.readdirSync(wip)){
      if(name.endsWith('-plan-freeze.lock') && !fs.lstatSync(path.join(wip,name)).isFile()) throw Error('冻结锁目录含链接');
    }
    const result=delivery.verify(subject,root);
    if(!result.ok) throw Error(result.why);
    return {workflow,project:project.project,plan:subject,draftSha:result.receipt.draftSha};
  }
  if(workflow!=='release-preflight') throw Error('未知流程');
  const git=gitAt(root,['rev-parse','--show-toplevel']);
  if(git.status!==0 || path.relative(root,fs.realpathSync(git.stdout.trim()))!=='') throw Error('项目根不是独立 Git 工作区');
  if(!Array.isArray(project.productDirs) || !project.productDirs.length) throw Error('缺项目产品目录');
  for(const d of project.productDirs) {
    if(!fs.statSync(checkedPath(root,d,registry.projects)).isDirectory()) throw Error('产品目录无效');
  }
  const exact=project.releaseFiles || [];
  if(!Array.isArray(exact)) throw Error('发版文件清单无效');
  for(const file of exact) if(!fs.statSync(checkedPath(root,file,registry.projects)).isFile()) throw Error('发版文件无效');
  const surface={PRODUCT_PREFIXES:project.productDirs.map(d=>d+'/'), PRODUCT_EXACT:exact};
  const frozen=frozenSource(root,{},subject,surface,gitAt);
  return {workflow,project:project.project,head:frozen.head,productDirs:project.productDirs};
}
module.exports={check};
