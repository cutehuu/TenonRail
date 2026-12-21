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
  const stat = fs.lstatSync(file);
  if (stat.isFile() && stat.nlink !== 1) throw Error('项目文件存在多个硬链接');
  return file;
}
function replayProductCommit(project, registry, root, plan, revision) {
  if (!/^[0-9a-f]{40}$/.test(revision || '')) throw Error('重放需要完整的产品提交');
  const directories = project.productDirs;
  if (!Array.isArray(directories) || !directories.length) throw Error('项目未配置产品目录');
  const query = (args, encoding = 'utf8') => {
    const result = gitAt(root, ['--no-replace-objects', '--literal-pathspecs', ...args], undefined, encoding);
    if (result.status !== 0) throw Error('不能从本项目的 Git 对象核对落刀');
    return result.stdout;
  };
  if (path.relative(root, fs.realpathSync(query(['rev-parse', '--show-toplevel']).trim())) !== '') throw Error('项目根与 Git 工作区不符');
  query(['merge-base', '--is-ancestor', revision, 'HEAD']);
  const parents = query(['rev-list', '--parents', '-n1', revision]).trim().split(' ');
  if (parents.length !== 2) throw Error('仅支持有一个父提交的历史落刀');
  function textAt(commit, rel) {
    const record = query(['ls-tree', '-z', commit, '--', rel]);
    const match = /^(100644|100755) blob ([a-f0-9]{40})\t([^\0]+)\0$/u.exec(record);
    if (!match || match[3] !== rel) throw Error('历史输入须为项目中的普通文件');
    if (Number(query(['cat-file', '-s', match[2]])) > 512 * 1024) throw Error('历史文本超出本流程支持的大小');
    const body = new TextDecoder('utf-8', {fatal:true, ignoreBOM:true}).decode(query(['cat-file', 'blob', match[2]], null));
    if (/\u0000/u.test(body)) throw Error('历史输入须为 UTF-8 文本');
    return body.replace(/\r\n/g, '\n');
  }
  const approved = fs.readFileSync(checkedPath(root, plan, registry.projects), 'utf8').replace(/\r\n/g, '\n');
  if (approved !== textAt(revision, plan)) throw Error('历史稿与当前核准稿不符');
  const safeDirs = directories.map(dir => {
    checkedPath(root, dir, registry.projects);
    return dir + '/';
  });
  const touched = query(['diff-tree', '--no-renames', '--no-commit-id', '--name-only', '-r', '-z', parents[1], revision, '--', ...safeDirs]).split('\0').filter(Boolean);
  if (!touched.length) throw Error('提交中没有本项目的产品变动');
  const before = new Map();
  const after = new Map();
  for (const rel of touched) {
    checkedPath(root, rel, registry.projects);
    before.set(rel, textAt(parents[1], rel));
    after.set(rel, textAt(revision, rel));
  }
  const replay = require('./tenonrail-knife-machine.cjs').replayReplacements(approved, before, directories);
  if (replay.products.size !== after.size) throw Error('落刀稿没有覆盖本次产品变动');
  const files = [];
  for (const [rel, body] of replay.products) {
    if (body !== after.get(rel)) throw Error('落刀产物与历史提交不符');
    files.push({file:rel, sha256:require('node:crypto').createHash('sha256').update(body).digest('hex')});
  }
  return {workflow:'cut-replay', project:project.project, revision, parent:parents[1], steps:replay.steps, files};
}


function check(project,registry,workflow,subject,revision) {
  if(!project?.takenOver || !Array.isArray(project.workflows) || !project.workflows.includes(workflow)) throw Error('当前项目未启用 '+workflow);
  const root=fs.realpathSync(project.projectHome);
  if(workflow==='cut-readiness' || workflow==='cut-replay'){
    if(!/^docs\/.+\.md$/u.test(subject)) throw Error('需要项目 docs 中的稿');
    checkedPath(root,subject,registry.projects);
    const folder=checkedPath(root,'docs/wip/_delivered',registry.projects);
    for(const name of fs.readdirSync(folder)){
      if (name.endsWith('.json')) {
        const stat = fs.lstatSync(path.join(folder,name));
        if (!stat.isFile() || stat.nlink !== 1) throw Error('交付凭据目录含链接');
      }
    }
    const wip=path.dirname(folder);
    for(const name of fs.readdirSync(wip)){
      if (name.endsWith('-plan-freeze.lock')) {
        const stat = fs.lstatSync(path.join(wip,name));
        if (!stat.isFile() || stat.nlink !== 1) throw Error('冻结锁目录含链接');
      }
    }
    const result=delivery.verify(subject,root);
    if(!result.ok) throw Error(result.why);
    if (workflow === 'cut-replay') return replayProductCommit(project, registry, root, subject, revision);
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

/* 2026-12-08：补真自检 —— 本件原先连 self-check 字样都没有。
   边界诚实：只验 check() 的前四道"拒绝"判定（都不碰 git），不验真落刀/真发版路径。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading === undefined ? '' : reading).slice(0, 80) }); }
  const _root = path.resolve(__dirname, '..', '..');
  const _why = function (fn) { try { fn(); return ''; } catch (e) { return String(e.message); } };
  const _m1 = _why(function () { check({}, { projects: [] }, 'cut-readiness', 'docs/a.md'); });
  const _m2 = _why(function () { check({ takenOver: true, workflows: ['a'] }, { projects: [] }, 'b', 'docs/a.md'); });
  const _m3 = _why(function () { check({ takenOver: true, workflows: ['zzz'], projectHome: _root }, { projects: [] }, 'zzz', 'docs/a.md'); });
  const _m4 = _why(function () { check({ takenOver: true, workflows: ['cut-readiness'], projectHome: _root }, { projects: [] }, 'cut-readiness', 'not-docs.md'); });
  ck('拒绝：未接管项目', /未启用/.test(_m1), _m1);
  ck('拒绝：流程不在项目 workflows 里', /未启用 b/.test(_m2), _m2);
  ck('拒绝：未知流程', /未知流程/.test(_m3), _m3);
  ck('拒绝：cut 流程的稿不在 docs 下', /docs 中的稿/.test(_m4), _m4);
  ck('反向自证：四条拒绝理由互不相同（不是同一处恒抛）', new Set([_m1, _m2, _m3, _m4]).size === 4);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
