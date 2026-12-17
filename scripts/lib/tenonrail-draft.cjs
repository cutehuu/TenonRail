'use strict';
// 写稿机的点名改动预览：解析现有“产品文件/原文/换成”协议，在所选项目核实锚点。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

function explicitLandEdits(ask) {
  const text = String(ask || '').replace(/\r\n/g, '\n');
  const blocks = /产品文件\s+([^\s，,：:]+)\s*[，,]?\s*原文[：:]\s*\n+```[a-zA-Z]*\n([\s\S]*?)\n```\s*\n+换成[：:]\s*\n+```[a-zA-Z]*\n([\s\S]*?)\n```/g;
  return Array.from(text.matchAll(blocks), function (m) {
    return { file: m[1].replace(/\\/g, '/').replace(/^\.\//, ''), before: m[2], after: m[3] };
  });
}
function landText(file, finalOld, target, idx, occurrences) {
  /* 2026-12-05 主人令「先把写稿机修通」：旧句在现网出现多次时，块头声明「全 N 处」——
     落刀机 parseLand 第353-361行认这个措辞设 count=N，多份同形拷贝（如 startPrepare 与
     takePreload 各一份的四行）才不会被「旧句须恰好 1 处」误拦。次数从现网实读，不猜。 */
  const n = Number(occurrences) || 1;
  const head = '块 ' + idx + '（拍板 ' + idx + '）：`' + file + '`'
    + (n > 1 ? '，全 ' + n + ' 处' : '') + '。原文：';
  const oldFence = '\n\n```\n' + finalOld + '\n```';
  /* 2026-12-05 事故修复：整段删除必须写成「换成：（整段删除）」同一行、且无新围栏——
     落刀机 parseLand 第343行只认 nxt.text 同行形态；旧版把「（整段删除）」塞进围栏，
     走了普通 replace 分支，把这几个中文字面写进产品件、JS 语法全崩（commit 435ff31b0）。
     删除动作一律不产新围栏，从产生端杜绝字面落盘。 */
  if (/^[（(]\s*整段删除\s*[）)]$/.test(String(target || '').trim())) {
    return head + oldFence + '\n\n换成：（整段删除）';
  }
  return head + oldFence + '\n\n换成：\n\n```\n' + (target || ('（拍板 ' + idx + ' 目标字面待人确认：' + file + '）')) + '\n```';
}

function partsOf(rel) {
  const parts = typeof rel === 'string' ? rel.split('/') : [];
  if (!parts.length || parts.some(p => !p || p === '.' || p === '..' || /[\\:\x00-\x1f]/u.test(p)
      || p.startsWith('.') || /[. ]$/.test(p))) throw Error('项目相对路径无效');
  return parts;
}
function inside(parent, file) {
  const rel = path.relative(parent, file);
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}
function draftPreview(project, registry, ask) {
  if (!project?.takenOver || !Array.isArray(project.workflows) || !project.workflows.includes('draft-preview')) {
    throw Error('当前项目未启用写稿预览');
  }
  const dirs = (project.productDirs || []).map(d => partsOf(d).join('/'));
  const home = fs.realpathSync(project.projectHome);
  const edits = explicitLandEdits(ask);
  if (!edits.length || edits.length !== (ask.match(/(?:^|\n)\s*产品文件\s+/g) || []).length) throw Error('需要完整的产品文件、原文与换成字面');
  const blocks = [];
  const anchors = [];
  for (const edit of edits) {
    const rel = partsOf(edit.file).join('/');
    const dir = dirs.find(d => rel.startsWith(d + '/'));
    if (!dir || !/\.(?:js|cjs|mjs|ts|tsx|jsx|css|php|java|html|md|txt)$/iu.test(rel)) throw Error('文件不在本项目声明的产品范围');
    const target = path.join(home, rel);
    const real = fs.realpathSync(target);
    if (path.relative(real,target) !== '' || !inside(home,real)) throw Error('产品路径经过链接或越出项目');
    const foreign = (registry.projects || []).some(p => p !== project && p.projectHome && path.isAbsolute(p.projectHome)
      && fs.existsSync(p.projectHome) && inside(home, fs.realpathSync(p.projectHome)) && inside(fs.realpathSync(p.projectHome),real));
    if (foreign) throw Error('产品文件属于另一登记项目');
    const stat=fs.statSync(real);
    if (!stat.isFile() || stat.size > 4*1024*1024 || stat.nlink !== 1) throw Error('文件不是支持的独立文本文件');
    const data=fs.readFileSync(real);
    const body=new TextDecoder('utf-8',{fatal:true}).decode(data).replace(/\r\n/g,'\n');
    const text='\n'+body+'\n', needle='\n'+edit.before+'\n', at=text.indexOf(needle);
    if (!edit.before || !edit.after || edit.before === edit.after || at < 0 || text.indexOf(needle,at+1) >= 0) throw Error('原文必须逐行唯一命中，且目标字面须有改动');
    anchors.push({file:rel,line:text.slice(0,at+1).split('\n').length-1,sha256:createHash('sha256').update(data).digest('hex')});
    blocks.push(landText(rel,edit.before,edit.after,blocks.length+1));
  }
  return {workflow:'draft-preview',project:project.project,anchors,blocks};
}

// 回执只含流程结果与签名包版本。相同任务的同一结果重传时，按摘要去重。
const WORKFLOWS = ['draft-preview', 'cut-readiness', 'cut-replay', 'release-preflight'];
function receiptData(project,task,version,outcome,workflow = 'draft-preview',reason,evidence) {
  if (![project,task,version,outcome].every(v=>typeof v==='string') || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(project) ||
      !/^[a-f0-9-]{36}$/.test(task) || !/^\d{1,12}\.\d{1,12}\.\d{1,12}$/.test(version) ||
      !['ok','rejected'].includes(outcome)) throw Error('运行回执字段无效');
  if (!WORKFLOWS.includes(workflow)) throw Error('回执工作流无效');
  const data={schema:'tenonrail-receipt.v1',project,task,version,workflow,outcome};
  if (reason !== undefined) {
    const reasons = { 'draft-preview': 'anchor-check', 'cut-readiness': 'delivery-check', 'cut-replay': 'product-replay-check', 'release-preflight': 'frozen-input-check' };
    if (reason !== (outcome === 'ok' ? 'passed' : reasons[workflow])) throw Error('回执原因无效');
    data.schema='tenonrail-receipt.v2';
    data.reason=reason;
  } else if (workflow!=='draft-preview') throw Error('旧回执只适用于写稿预览');
  if (workflow === 'cut-replay' && outcome === 'ok') {
    if (typeof evidence !== 'string' || !/^[a-f0-9]{64}$/.test(evidence)) throw Error('历史重放需要产物核对摘要');
    data.schema = 'tenonrail-receipt.v3';
    data.evidence = evidence;
  } else if (evidence !== undefined) throw Error('此类回执没有产物核对摘要');
  const id=createHash('sha256').update(JSON.stringify(data)).digest('hex');
  return {...data,id};
}
function verifiedReceipt(row,project) {
  const clean=receiptData(project,row.task,row.version,row.outcome,row.workflow,row.reason,row.evidence);
  if (Object.keys(row).length !== Object.keys(clean).length ||
      Object.keys(clean).some(k=>row[k]!==clean[k])) throw Error('回执归属或内容不符');
  return clean;
}
function receiptDir(project,box) {
  if(!project?.takenOver || !Array.isArray(project.workflows) || !project.workflows.some(id=>WORKFLOWS.includes(id))) throw Error('项目未开启此流程');
  let current=fs.realpathSync(project.projectHome);
  for(const segment of ['.tenonrail',box]) {
    current=path.join(current,segment);
    try { fs.mkdirSync(current,{mode:0o700}); } catch(e) { if(e.code!=='EEXIST') throw e; }
    if (!fs.lstatSync(current).isDirectory() || path.relative(current,fs.realpathSync(current))!=='') throw Error('回执目录异常');
  }
  return current;
}
function readRow(file,project,id) {
  const stat=fs.lstatSync(file);
  if(!stat.isFile() || stat.size>1024) throw Error('回执文件异常');
  const row=verifiedReceipt(JSON.parse(fs.readFileSync(file,'utf8')),project);
  if(row.id!==id) throw Error('回执文件名不符');
  return row;
}
function storeReceipt(project,box,row) {
  const receipt=verifiedReceipt(row,project.project);
  if (!project.workflows?.includes(receipt.workflow)) throw Error('项目未选用回执所指流程');
  const dir=receiptDir(project,box), file=path.join(dir,receipt.id+'.json');
  const tmp=path.join(dir,require('node:crypto').randomUUID()+'.tmp');
  fs.writeFileSync(tmp,JSON.stringify(receipt)+'\n',{flag:'wx',mode:0o600});
  try {
    try { fs.linkSync(tmp,file); }
    catch(e) { if(e.code!=='EEXIST') throw e; }
  } finally {fs.unlinkSync(tmp);}
  return readRow(file,project.project,receipt.id);
}
function receiptList(project,box) {
  const dir=receiptDir(project,box);
  return fs.readdirSync(dir).filter(n=>/^[0-9a-f]{64}\.json$/.test(n)).sort()
    .map(n=>readRow(path.join(dir,n),project.project,n.slice(0,64)));
}
module.exports={explicitLandEdits,landText,draftPreview,receiptData,storeReceipt,receiptList};

/* 2026-12-08：补真自检 —— 本件原先连 self-check 字样都没有。
   边界诚实：只验下面两个纯函数的契约；不验写盘与 receipt 存取。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok, reading) { checks.push({ name: n, ok: !!ok, reading: String(reading === undefined ? '' : reading).slice(0, 80) }); }

  const _ask = '产品文件 content/js/a.js，原文：\n```\nOLD\n```\n换成：\n```\nNEW\n```\n';
  const _ed = explicitLandEdits(_ask);
  ck('explicitLandEdits：解析出一个编辑', _ed.length === 1, _ed.length);
  ck('explicitLandEdits：文件/原文/新文都对上', _ed.length === 1 && _ed[0].file === 'content/js/a.js' && _ed[0].before === 'OLD' && _ed[0].after === 'NEW', _ed.length ? _ed[0].file : '');
  ck('explicitLandEdits：无块文本⇒空数组（不硬凑）', explicitLandEdits('随便一句话').length === 0);
  ck('explicitLandEdits：前导 ./ 被归一掉', (function () { const e = explicitLandEdits(_ask.replace('content/js/a.js', './content/js/a.js')); return e.length === 1 && e[0].file === 'content/js/a.js'; })());

  const _t1 = landText('content/js/a.js', 'OLD', 'NEW', 1, 1);
  ck('landText：块头带序号与文件名', _t1.indexOf('（拍板 1）') >= 0 && _t1.indexOf('content/js/a.js') >= 0);
  ck('landText：旧句与新句都进围栏', /\n```\nOLD\n```/.test(_t1) && /换成：\n\n```\nNEW\n```/.test(_t1));
  ck('landText：多处出现时块头声明「全 N 处」', landText('f.js', 'O', 'N', 2, 3).indexOf('全 3 处') >= 0);

  /* 2026-12-05 生产事故回归守卫（commit 435ff31b）：
     整段删除曾把「（整段删除）」塞进围栏 ⇒ 走了普通 replace 分支 ⇒ 中文字面写进产品件、JS 语法全崩。
     现在的约定：删除必须写成「换成：（整段删除）」同一行，且不产新围栏。 */
  const _del = landText('content/js/a.js', 'OLD', '（整段删除）', 3, 1);
  ck('整段删除：写在同一行（事故修复）', /换成：（整段删除）$/.test(_del.trim()), JSON.stringify(_del.slice(-24)));
  ck('整段删除：绝不产新围栏（字面落盘防线）', !/换成：（整段删除）\n+```/.test(_del));
  ck('反向自证：删除形态与替换形态不同', _del !== _t1);

  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name + (c.reading ? '  ' + c.reading : '')); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
