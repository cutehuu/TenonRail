'use strict';
/**
 * 文档一致性锁（受管主题的口径，必须指得到权威行）
 *
 * 为什么要这一把：2026-10-22 我把「打开队列只拉当前页签」按 `docs/鲁班锁-行为表.md:157` 改成
 * 另一份稿（规范 §4.2-400「须切邻窗」）反对的样子，两份文档都在讲同一件事，而谁都不知道对方在讲，
 * 我因此把主人的降级链删掉了一次。主人当场裁定「不冲突＝有降级链，第一步永远体裁」。
 * 从今往后：凡碰到表内主题的正文，要么指到权威行，要么写「意图未定」来问，不许裸写。
 *
 * 权威出处只在 `regression/domains/doc-consistency/topics.json` 定义一份，本件不另存。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const TOPICS_REL = 'regression/domains/doc-consistency/topics.json';
const HEADER_LINES = 14;

function read(root, rel) {
  const abs = path.join(root, rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function loadTopics(root) {
  const raw = read(root, TOPICS_REL);
  if (!raw) return { error: '缺 ' + TOPICS_REL, topics: [] };
  let j = null;
  try { j = JSON.parse(raw); } catch (e) { return { error: TOPICS_REL + ' 不是合法 JSON：' + e.message, topics: [] }; }
  return { error: '', topics: Array.isArray(j.topics) ? j.topics : [], marker: j['承袭声明'] || '口径承袭' };
}

/** 该主题的权威行必须真存在、且真含那句关键词——防止我编一个行号 */
function anchorIsReal(anchor, fileText) {
  if (!fileText) return '权威文件读不到';
  const lines = fileText.split(/\r?\n/);
  if (anchor.line < 1 || anchor.line > lines.length) return '行号越界（文件共 ' + lines.length + ' 行）';
  const ln = lines[anchor.line - 1];
  if (anchor.须含 && ln.indexOf(anchor.须含) < 0) return '该行不含「' + anchor.须含 + '」＝锚是编的';
  return '';
}

/** 一行正文算不算"已交代口径"：引到任一权威行／写了意图未定／引了同主题另一条 */
function lineIsAccounted(line, anchors, marker) {
  const cited = anchors.some(function (a) {
    return line.indexOf(a.file + ':' + a.line) >= 0;
  });
  return cited || line.indexOf('意图未定') >= 0 || line.indexOf(marker) >= 0;
}

function docHeaderDeclares(headerText, anchors, marker) {
  return anchors.some(function (a) {
    return headerText.indexOf(marker) >= 0 && headerText.indexOf(a.file + ':' + a.line) >= 0;
  });
}

function liveDocs(root) {
  return fs.readdirSync(path.join(root, 'docs'))
    .filter(function (f) { return /\.md$/.test(f); })
    .map(function (f) { return 'docs/' + f; });
}

function documentInputs(root, topics, fixture) {
  const product=require('../lib/product-root.cjs');
  const frozen=fixture ? fixture.frozen : product.productGitRef(root);
  const home=fixture ? fixture.home : (frozen ? product.productGitRoot(root) : product.productRoot(root));
  const local=liveDocs(root);
  if (path.relative(home,root)==='' && !frozen) return {files:local,read:rel=>read(root,rel)};
  const {gitAt}=require('../../scripts/lib/tenonrail-project-git.cjs');
  const archive=gitAt(home,['ls-tree','-rz',frozen || 'HEAD','--','docs/历史方案']);
  if (archive.status!==0) throw Error('登记项目历史方案树不可读');
  const archived=new Map();
  for (const entry of archive.stdout.split('\0')) {
    const match=/^100(?:644|755) blob ([0-9a-f]{40})\tdocs\/历史方案\/([^/]+\.md)$/.exec(entry);
    if(match) archived.set('docs/'+match[2],match[1]);
  }
  function activeMachine(owned) {
    const unique=local.filter(rel=>!owned.has(rel));
    const candidates=unique.filter(rel=>archived.has(rel) && !/[\r\n]/.test(rel));
    const copies=new Set();
    if (candidates.length) {
      const hashed=gitAt(root,['hash-object','--stdin-paths'],candidates.join('\n')+'\n');
      if (hashed.status!==0) throw Error('机器副本摘要无法核对');
      const blobs=hashed.stdout.trim().split(/\r?\n/);
      candidates.forEach((rel,i)=>{if(blobs[i]===archived.get(rel)) copies.add(rel);});
    }
    return unique.filter(rel=>!copies.has(rel));
  }
  if (!frozen) {
    const owned=new Set(liveDocs(home));
    return {files:[...owned,...activeMachine(owned)],read:rel=>read(owned.has(rel)?home:root,rel)};
  }
  const all=gitAt(home,['ls-tree','-z','--name-only',frozen+':docs']);
  if (all.status!==0) throw Error('冻结产品文档树不可读');
  const owned=new Set(all.stdout.split('\0').filter(n=>/\.md$/.test(n)).map(n=>'docs/'+n));
  const words=[...new Set(topics.flatMap(t=>t['关键词'] || []))];
  const found=gitAt(home,['grep','-z','-l','-F',...words.flatMap(w=>['-e',w]),frozen,'--',':(top,glob)docs/*.md']);
  if (![0,1].includes(found.status)) throw Error('冻结产品文档检索失败');
  const listed=found.stdout.split('\0').filter(Boolean).map(name=>name.slice(frozen.length+1));
  const cache=new Map();
  function load(rel) {
    if (!owned.has(rel)) return read(root,rel);
    if (!cache.has(rel)) {
      const got=gitAt(home,['show',frozen+':'+rel]);
      if(got.status!==0) throw Error('冻结产品权威正文不可读：'+rel);
      cache.set(rel,got.stdout);
    }
    return cache.get(rel);
  }
  return {files:[...new Set([...listed,...activeMachine(owned)])],read:load};
}

function scan(root, fixture) {
  const bad = [];
  const t = loadTopics(root);
  if (t.error) return { bad: [{ where: TOPICS_REL, why: t.error }], topics: 0, lines: 0 };
  const inputs=documentInputs(root,t.topics,fixture);
  let lines = 0;
  t.topics.forEach(function (tp) {
    if (!tp['权威'] || !tp['权威'].length || !tp['关键词'] || !tp['关键词'].length) {
      bad.push({ where: 'topics.json#' + tp.id, why: '主题没配权威行或关键词＝空壳主题（假锁比没锁更危险）' });
      return;
    }
    tp['权威'].forEach(function (a) {
      const why = anchorIsReal(a, inputs.read(a.file));
      if (why) bad.push({ where: a.file + ':' + a.line, why: why });
    });
    const authorityFiles = tp['权威'].map(function (a) { return a.file; });
    inputs.files.forEach(function (rel) {
      if (authorityFiles.indexOf(rel) >= 0) return;
      const text = inputs.read(rel);
      const header = text.split(/\r?\n/).slice(0, HEADER_LINES).join('\n');
      if (docHeaderDeclares(header, tp['权威'], t.marker)) return;
      text.split(/\r?\n/).forEach(function (ln, i) {
        const hit = tp['关键词'].some(function (k) { return ln.indexOf(k) >= 0; });
        if (!hit) return;
        lines += 1;
        if (!lineIsAccounted(ln, tp['权威'], t.marker)) {
          bad.push({ where: rel + ':' + (i + 1), why: '「' + tp['主题'] + '」正文没指到权威行，也没写「意图未定」' });
        }
      });
    });
  });
  return { bad: bad, topics: t.topics.length, lines: lines };
}

function checkExample() {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'doc-input-'));
  try {
    const file = 'docs/authority.md';
    const note = path.join(root,'docs/note.md');
    const topic = {id:'export','主题':'导出','关键词':['导出范围'],'权威':[{file,line:2,'须含':'全表'}]};
    fs.mkdirSync(path.join(root,path.dirname(TOPICS_REL)),{recursive:true});
    fs.mkdirSync(path.join(root,'docs'));
    fs.writeFileSync(path.join(root,TOPICS_REL),JSON.stringify({topics:[topic]}));
    fs.writeFileSync(path.join(root,file),'范围\n默认导出全表');
    const check = () => scan(root,{home:root});
    fs.writeFileSync(note,'导出范围按当前选择');
    const uncited = check();
    fs.writeFileSync(note,'导出范围按 '+file+':2');
    const good = check();
    fs.writeFileSync(path.join(root,file),'范围\n导出选中行');
    const drift = check();
    if (uncited.bad.length!==1 || uncited.bad[0].where!=='docs/note.md:1' ||
        good.lines!==1 || drift.bad.length!==1 || drift.bad[0].where!==file+':2')
      good.bad.push({where:'fixture',why:'引用缺失或权威行漂移未被正确识别'});
    return good;
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const source = loadTopics(root);
  if (source.error || !source.topics.length || source.topics.some(t=>!t.id || !t['权威']?.length ||
      !t['关键词']?.length || t['权威'].some(a=>!a.file || !Number.isInteger(a.line) || a.line<1))) {
    return {ok:false,lines:['[FAIL] 受管主题登记无效 ' + (source.error || TOPICS_REL)]};
  }
  const enabled = require('../lib/project-cases.cjs').productCases('doc-consistency');
  if (!enabled) lines.push('[INFO] 产品文档不适用，实测登记解析、正文引用和两仓冻结取证');
  const r = enabled ? scan(root) : checkExample();
  if (!r.topics) {
    return { ok: false, lines: ['[FAIL] 主题表读不到：' + (r.bad[0] ? r.bad[0].why : '空')] };
  }
  r.bad.forEach(function (b) {
    ok = false;
    lines.push('[FAIL] 文档一致性：' + b.where + ' —— ' + b.why);
  });
  if (ok) lines.push('[OK] 文档一致性：' + r.topics + ' 个受管主题、' + r.lines + ' 句正文全部指得到权威行（或已写意图未定）');
  const sc = selfCheck();
  sc.lines.forEach(function (l) { lines.push('    ' + l); });
  if (!sc.ok) { ok = false; lines.push('[FAIL] 文档一致性锁的判据认不出反例＝这把锁是假的'); }
  else lines.push('[OK] 文档一致性锁自证：正反例 ' + sc.count + ' 条每次真跑');
  // 自身源码反锁：自证行必须走真判据、闸不得短路判绿，否则这把锁会变成假锁。
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  pass('!/ 自证行不许手写真值', !/rowPass\([^)]*,\s*true\s*\)/.test(selfSrc));
  pass('!/ 闸不许短路判绿', !/return\s*\{\s*ok:\s*true/.test(selfSrc));
  return { ok: ok, lines: lines };
}

/** 反例必须走真判据（不手写 true/false），否则跟假锁没区别 */
function selfCheck() {
  const lines = [];
  let ok = true;
  function rowPass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const A = [{ file: 'docs/鲁班锁-行为表.md', line: 157 }];
  rowPass('该绿：引到权威行的认过', lineIsAccounted('先只拉当前页签（docs/鲁班锁-行为表.md:157）', A, '口径承袭'));
  rowPass('该绿：写了意图未定的认过', lineIsAccounted('这里要不要切邻窗 意图未定', A, '口径承袭'));
  rowPass('该红：裸写口径不认', !lineIsAccounted('打开列表必须切邻窗取一圈', A, '口径承袭'));
  rowPass('该红：行号越界的权威不算数', anchorIsReal({ file: 'x', line: 999999 }, 'a\nb') !== '');
  rowPass('该红：锚行不含关键词即假锚', anchorIsReal({ file: 'x', line: 1, 须含: '当前页签' }, '完全不相干的一行') !== '');
  rowPass('该红：只在正文引用不等于全文承袭', !docHeaderDeclares('对照标准：docs/鲁班锁-实施方案标准规范.md', A, '口径承袭'));
  rowPass('该绿：稿首声明承袭后全文免逐行引用', docHeaderDeclares('口径承袭：docs/鲁班锁-行为表.md:157', A, '口径承袭'));
  const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'doc-authority-'));
  try {
    const machine=path.join(tmp,'machine'),product=path.join(tmp,'project');
    const git=(cwd,...args)=>require('node:child_process').execFileSync('git',args,{cwd,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();
    for(const dir of [machine,product]) {fs.mkdirSync(path.join(dir,'docs'),{recursive:true});git(dir,'init','-q');}
    fs.mkdirSync(path.join(product,'docs','历史方案'));
    fs.writeFileSync(path.join(product,'docs','主题.md'),'产品关键词');
    fs.writeFileSync(path.join(machine,'docs','主题.md'),'过期机器副本');
    fs.writeFileSync(path.join(product,'docs','历史方案','旧方案.md'),'已入历史');
    fs.writeFileSync(path.join(machine,'docs','旧方案.md'),'已入历史');
    git(product,'add','--','docs');git(product,'-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','docs');
    const head=git(product,'rev-parse','HEAD'),topics=[{'关键词':['关键词']}];
    fs.writeFileSync(path.join(product,'docs','主题.md'),'后续工作区字节');
    const captured=documentInputs(machine,topics,{home:product,frozen:head});
    rowPass('冻结主题读 Git 正文且只排除与已归档实物完全相同的副本',
      captured.files.includes('docs/主题.md') && captured.read('docs/主题.md')==='产品关键词' && !captured.files.includes('docs/旧方案.md'));
    fs.writeFileSync(path.join(machine,'docs','旧方案.md'),'不同内容仍应检查');
    rowPass('同名但字节变化的机器文档仍纳入检查',documentInputs(machine,topics,{home:product,frozen:head}).files.includes('docs/旧方案.md'));
  } finally {fs.rmSync(tmp,{recursive:true,force:true});}
  return { ok: ok, lines: lines, count: lines.length };
}

module.exports = { name: 'local/doc-consistency', run, selfCheck, scan, lineIsAccounted, anchorIsReal, docHeaderDeclares };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
    process.exit(r.ok ? 0 : 1);
  });
}
