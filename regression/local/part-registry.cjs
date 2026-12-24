'use strict';
/**
 * 判据：零件登记处全盘双向核（2026-11-26）
 *
 * 守"新增零件该登记哪里、不登记必红"：盘上 scripts 下各层 .cjs 与 regression/local 的 .cjs
 * 必须被某登记册认领，否则孤儿红；登记册 entry/deps 指向的文件必须在盘，否则幽灵红。
 * 单 owner 内部 lib 有机器判豁免（须有真实引用证据），多 owner 共享库不算内件。
 * 变异自证：伪造一个未登记零件路径，机器必须判它为孤儿（而不是恒绿）。
 */
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const reg = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-part-registry.cjs'));

function directLinks(pass) {
  const fs=require('node:fs');
  const auto=require('../../scripts/lib/tenonrail-part-auto-register.cjs');
  const wiring=require('../../scripts/tenonrail-wiring.cjs');
  const routes=require('../../scripts/lib/tenonrail-router-registry.cjs').deriveRoutes();
  const book='regression/manifests/arch-parts.json';
  const all=JSON.parse(fs.readFileSync(path.join(ROOT,book),'utf8')).parts;
  const rows=all.filter(p=>['config-readers','change-analysis','part-links'].includes(p.id));
  const analysis=rows.find(p=>p.id==='change-analysis'),reader=rows.find(p=>p.id==='config-readers');
  const fields=rows.length===3 && rows.every(p=>p.activation && p.callers?.length &&
    p.selfCheck==='node '+p.entry+' --self-check' && !p.call && !routes.some(r=>r.id==='part:'+p.id));
  pass('内部直调可查，不派生成独立命令',fields);
  if(!fields)return;
  const caller='scripts/lib/tenonrail-draft-analyze.cjs';
  pass('写稿分析与配置来源有真实调用方，自检里的样本不计依赖',
    analysis.callers.includes(caller+'#forDraft') && analysis.deps.includes(reader.entry) &&
    reader.callers.includes(analysis.entry+'#readers') && reader.deps.length===0 &&
    reader.builtins.includes('node:child_process'));
  const replay=auto.apply(rows.map(p=>p.entry),{dryRun:true});
  pass('重核已登记的来源无待写项',replay.ok && replay.done.length===0);
  const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'registration-'));
  const file=rel=>path.join(tmp,rel);
  const children=all.filter(p=>analysis.deps.includes(p.entry)&&p.activation);
  const links=require('../../scripts/lib/tenonrail-part-links.cjs');
  const connected=links.connectedParts(all,analysis);
  const subset=[...connected];
  pass('沿依赖和调用方补齐隔离册，内件不派生独立路由',children.includes(reader) &&
    children.every(p=>p.callers?.some(s=>s.startsWith(analysis.entry+'#')) &&
      p.selfCheck==='node '+p.entry+' --self-check' && !p.call && !routes.some(r=>r.id==='part:'+p.id)));
  const check=()=>wiring.checkRepo(tmp);
  try{
    fs.mkdirSync(path.dirname(file(book)),{recursive:true});
    const save=parts=>fs.writeFileSync(file(book),JSON.stringify({parts}));
    save(subset);
    for(const rel of new Set(subset.flatMap(p=>[p.entry,...p.deps,...p.callers.map(edge=>edge.split('#')[0])]))){
      fs.mkdirSync(path.dirname(file(rel)),{recursive:true});
      fs.writeFileSync(file(rel),fs.readFileSync(path.join(ROOT,rel)));
    }
    pass('真实调用及依赖齐全',check().ok);
    const evidence=all.find(p=>p.id==='first-evidence');
    if(evidence)save(subset.filter(p=>p!==evidence));
    pass('仅漏登读取口的间接调用方也能定位',connected.has(evidence) &&
      check().breaks.some(b=>b.target===evidence.entry && b.kind==='part-links'));
    save([]);
    const unlisted=check().breaks;
    pass('从源码反查整组漏登',subset.every(p=>unlisted.some(b=>b.target===p.entry && b.kind==='part-links')));
    save(subset);
    const before=fs.readFileSync(file(caller),'utf8');
    const changed=before.replace(/\.forDraft\s*\(/, '.wrongMethod(');
    fs.writeFileSync(file(caller),changed+'\n// '+before.split('\n').find(l=>l.includes('.forDraft(')));
    pass('同文件错方法，注释保留原调用也报断线',changed!==before &&
      check().breaks.some(b=>b.where===analysis.id && b.why?.includes(caller+'#forDraft')));
    fs.writeFileSync(file(caller),before);
    for(const child of subset)for(const edge of child.callers){
      if(edge===caller+'#forDraft')continue;
      const [owner,method]=edge.split('#');
      const original=fs.readFileSync(file(owner),'utf8');
      const {call,altered}=links.disconnect(owner,child.entry,method,original);
      fs.writeFileSync(file(owner),altered+'\n// '+call);
      pass('断开内部调用须点名 '+edge,altered!==original &&
        check().breaks.some(b=>b.where===child.id && b.why?.includes(edge)));
      fs.writeFileSync(file(owner),original);
    }
    save([...subset.filter(p=>p!==analysis),{...analysis,deps:analysis.deps.map(d=>d===reader.entry ? caller : d)}]);
    pass('同数换入存在的依赖也报错',check().breaks.some(b=>b.where===analysis.id && b.why?.includes('deps')));
    save(subset);
    fs.unlinkSync(file(reader.entry));
    pass('移走读取归属，必须指出依赖它的分析入口',check().breaks.some(b=>b.where===analysis.id && b.why?.includes(reader.entry)));
    fs.writeFileSync(file(reader.entry),fs.readFileSync(path.join(ROOT,reader.entry)));
    pass('恢复实物和原册后同一检查通过',check().ok);
  }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}

function run() {
  try { require('../lib/product-root.cjs').productRoot(ROOT); } catch (e) {
    if (/产品根缺唯一接管项目/.test(e.message)) return { name: 'local/part-registry', ok: true, lines: ['[OK] 独立公开仓未接管产品：产品套件不适用，跳过'] };
    throw e;
  }
  const lines = [];
  const results = [];
  const regSrc = require('fs').readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-part-registry.cjs'), 'utf8');
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  directLinks(pass);
  const r = reg.check();
  pass('全盘真扫（含 lib 子目录，非空扫恒绿）', r.scanned > 900 && r.scanLibCount > 100,
    'scanned=' + r.scanned + ' lib=' + r.scanLibCount);
  pass('孤儿零件为零（盘上有、无册认领 ⇒ 红）', r.orphans.length === 0,
    r.orphans.length ? r.orphans.map(function (x) { return x.file; }).join(',') : '0');
  pass('幽灵登记为零（册里有、盘上无 ⇒ 红）', r.ghosts.length === 0,
    r.ghosts.length ? r.ghosts.map(function (x) { return x.file; }).join(',') : '0');
  pass('单 owner 内部 lib 豁免有证据', r.internal.every(function (x) { return x.owner && x.file; }),
    'internal=' + r.internal.length);
  /* 两条 ASCII 真禁形：登记处不得跳过 lib 扫描、不得把孤儿当绿 */
  pass('登记处不跳过 lib 扫描（真禁形）',
    !/skipLibScan\(/.test(regSrc) && !/readdirSync\(scriptsLib\)/.test(regSrc));
  pass('登记处不硬编码孤儿为零（真禁形）',
    !/return\s*\{\s*ok:\s*true,\s*orphans:\s*\[\]/.test(regSrc)
    && !/hardcodeOrphansEmpty\(/.test(regSrc));
  /* 决策表：给路径机器答该登记哪里，不靠人猜 */
  const lib = reg.classify('scripts/lib/tenonrail-example.cjs');
  const suite = reg.classify('regression/local/example-gate.cjs');
  pass('决策表给登记指引（lib→零件册，套件→三道账）',
    lib.where.some(function (w) { return /arch-parts/.test(w); })
    && suite.judge.some(function (j) { return /suite-count/.test(j); }));
  /* 变异自证：伪造未登记零件 → classify 有指引、claimed 为假（证明核不是恒绿） */
  const fake = 'scripts/lib/tenonrail-never-registered-xyz.cjs';
  pass('变异自证：未登记新零件被判孤儿（非恒绿）',
    reg.classify(fake).id === 'lib-part' && reg.claimed(fake) === false
    && reg.classify(fake).where.length > 0);
  return { name: 'local/part-registry', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/part-registry', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[part-registry] ' + (r.ok ? 'OK' : 'FAIL') + ' asserts=' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}
