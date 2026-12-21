'use strict';
/**
 * 鲁班锁 · 原单项目基准，接到原话时记录接管目录的实际身份与产品提交。
 * 原话账可以只读。缺少原始依据时，重派和补充说明都不能把当前目录补签为原项目。
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const commit = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;

function rootId(home) {
  if (!home || !path.isAbsolute(home)) throw Error('原单缺接管目录');
  if (/(?:^|[\\/])\.{1,2}(?:[\\/]|$)/.test(home)) throw Error('接管项目目录不能包含折返路径');
  const dir = path.resolve(home);
  const real = fs.realpathSync.native(dir);
  const stat = fs.lstatSync(dir, {bigint:true});
  if (!stat.isDirectory() || path.relative(dir, real) || !stat.ino)
    throw Error('原单项目须指向实际目录');
  return crypto.createHash('sha256').update(JSON.stringify([real, String(stat.dev), String(stat.ino)])).digest('hex');
}

function basisAt(project, home, head) {
  if (!project || !commit.test(head)) throw Error('原单项目或基准提交不可核');
  return {format:1, project, root:rootId(home), base:head};
}

function registered(project) {
  const paths = require('./tenonrail-paths.cjs');
  const owner = paths.currentProject();
  const home = paths.projectHome();
  return uniqueHome(project, owner, home, require('./tenonrail-project-config.cjs').projectAtRoot);
}

function uniqueHome(project, owner, home, lookup) {
  if (!owner?.takenOver || owner.project !== project || !owner.projectHome || !home
    || path.relative(owner.projectHome, home) || lookup(owner.projectHome)?.project !== project
    || rootId(home) !== rootId(owner.projectHome)) throw Error('原单与当前接管项目不一致');
  return owner.projectHome;
}

// 仓库身份与写入范围分别核对。目录清单变更不能给旧派发扩权，也不能继续使用撤回的目录。
function directories(project, home) {
  const owner=require('./tenonrail-project-config.cjs').projectAtRoot(home);
  const dirs=owner?.productDirs;
  if (owner?.project!==project || !Array.isArray(dirs) || !dirs.length ||
      dirs.some(dir=>typeof dir!=='string' || !/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(dir)))
    throw Error('原单缺可核对的接管目录清单');
  return [...new Set(dirs)].sort();
}

function checkFiles(order, project, home, files) {
  const dirs=directories(project,home);
  if (!order || order.project!==project || order.readOnly ||
      JSON.stringify(order.productDirs)!==JSON.stringify(dirs))
    throw Error('原单接管目录清单缺失或已变，须重新核对');
  const surface=require('./tenonrail-product-surface.cjs');
  for (const file of files) {
    if (typeof file!=='string' || surface.normRel(file)!==file || !surface.isDraftProductPath(file) ||
        !dirs.some(dir=>file.startsWith(dir+'/')))
      throw Error('文件不在原单接管目录内 '+file);
  }
  return dirs;
}

function readBase(project) {
  const home = registered(project);
  const root = rootId(home);
  const result = require('./tenonrail-project-git.cjs').gitAt(home, ['--no-replace-objects','rev-parse','--show-toplevel','HEAD']);
  if (result.status !== 0) throw Error('产品提交读取失败');
  const lines = result.stdout.trimEnd().split(/\r?\n/);
  if (lines.length !== 2 || !path.isAbsolute(lines[0]) || path.relative(lines[0],home))
    throw Error('接管项目不是该产品仓的根目录');
  const order = basisAt(project, home, lines[1]);
  if (order.root !== root) throw Error('取证期间项目目录变化');
  return {...order,productDirs:directories(project,home)};
}

// 缺少产品仓的分析任务仍可原样留账。补充拍板只继承首次绑定。
function capture(project, prior) {
  if (prior) return prior.order || {format:1, project, readOnly:true};
  try { return readBase(project); }
  catch (error) { return {format:1, project, readOnly:true, why:error.message}; }
}

function same(order, live) {
  if (!order || order.format !== 1 || order.readOnly || order.project !== live.project
      || order.root !== live.root) throw Error('原单项目基准缺失或登记目录已变，保留原单取证');
  if (live.productDirs && JSON.stringify(order.productDirs)!==JSON.stringify(live.productDirs))
    throw Error('原单接管目录清单缺失或已变，须重新核对');
  if (order.base !== live.base) throw Error('产品提交与原单基准不符，须按新现场重新取证');
  return true;
}

function beforeCut(source, changes=[]) {
  same(source.order, readBase(source.project));
  if (changes.length) checkFiles(source.order,source.project,registered(source.project),changes.map(c=>c.file));
  return true;
}

function checkAt(order, project, home, head) {
  return same(order, basisAt(project, home, head));
}

// 入库后产品提交应由实物回执核对，原项目身份始终不变。
function sameProject(source,changes=[]) {
  const home = registered(source.project);
  checkAt(source.order, source.project, home, source.order?.base);
  checkFiles(source.order,source.project,home,changes.map(c=>c.file));
  return true;
}

function selfCheck() {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'tr-project-base-'));
  const checks = [];
  const check = (name,ok)=>checks.push({name,ok:!!ok});
  try {
    const a=path.join(dir,'a'), b=path.join(dir,'b');
    for (const p of [a,b]) fs.mkdirSync(p);
    const head='1'.repeat(40), order=basisAt('p',a,head);
    const denied=(...args)=>{try { checkAt(...args); return false; } catch { return true; }};
    check('原单同目录同提交可用',checkAt(order,'p',a,head));
    check('同名另一目录和同目录另一项目无权',denied(order,'p',b,head) && denied(order,'q',a,head));
    check('补充原话不重新绑定新提交',denied(capture('p',{order}),'p',a,'2'.repeat(40)));
    check('未绑定的原单与只读任务不能重签',denied(undefined,'p',a,head)
      && denied(capture('p',{}),'p',a,head) && denied({...order,readOnly:true},'p',a,head));
    const owner={takenOver:true,project:'p',projectHome:a};
    const invalid=(home,exact)=>{try { uniqueHome('p',owner,home,()=>exact); return false; } catch { return true; }};
    check('重复归属、折返路径和临时换根不能取得原项目写权',
      uniqueHome('p',owner,a,()=>owner)===a && invalid(a,null)
      && invalid(a+'/child/..',owner) && invalid(b,owner));
    fs.renameSync(a,path.join(dir,'prior'));
    fs.mkdirSync(a);
    check('同路径新目录也无权',denied(order,'p',a,head));
  } finally {
    for (const name of ['prior','a','b']) {
      const current=path.join(dir,name);
      if (fs.existsSync(current)) fs.rmdirSync(current);
    }
    fs.rmdirSync(dir);
  }
  return {ok:checks.every(x=>x.ok),checks};
}
module.exports = { checkFiles, registered, capture, checkAt, beforeCut, sameProject, basisAt, selfCheck };
