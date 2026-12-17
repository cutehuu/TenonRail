'use strict';
// K38 契约登记校验器 · v1（tenonrail-contract-v1）
//
// 五条判据（格式见 docs/wip/_drafts/K38契约登记格式-2026-11-08.md 第 4 节）：
//   V1 主键完整：每项恰好 symbol / writer / reader 三个非空字符串键
//   V2 三元组全局唯一
//   V3 图上存在：每条登记都在 counted=true 的跨域边集合里（僵尸登记=0，硬红线）
//      counted 而非 crossDomain：补丁边（kind=patch）是物理跨域但不计尺子，也不进台账
//      ——登记补丁边等于把「不存在的符号定义」固化成受保护契约（坑 #30）
//   V4 无推导字段（fromDomain / crossDomain / count / note … 一律不许）
//   V5 归属正确：reader 在本域，writer 不在本域
// 两条闸：
//   僵尸登记 = 0（硬红线）
//   未登记跨域边 ≤ 未登记基线（棘轮，只许降；现读见 UNREG_CEIL）
//
// 数据来源唯一：`node scripts/tenonrail-dep-graph.cjs --edges-full --json`。
// 本文件不重实现 domainOf——两份实现必漂，漂了就是假绿（写填充器时第一版临时实现
// 把试点 77 条算成了 0 条，因为 domainOf 是「精确条目优先、前缀按长度降序」）。

const fs = require('fs');
const path = require('path');
const cp = require('child_process');

// 未登记跨域边。2026-11-08 全量填完 1463 条后现读 0，棘轮按规矩升为硬红线（= 0）。
// 后果是刻意的：此后任何一笔新增跨域符号边，若不同笔登记，clean 就红。
// 修法不是调这个数，是重跑 `node docs/wip/_int/contract-autofill.cjs --all`——
// 重生成后 diff 里多出的那一条就是签字记录。
const UNREG_CEIL = 0;
const ZOMBIE_MAX = 0;

const ALLOW_KEYS = ['symbol', 'writer', 'reader'];
const BANNED_KEYS = ['fromDomain', 'toDomain', 'crossDomain', 'count', 'note', 'domain', 'why', 'since'];

function graph(root) {
  const raw = cp.execFileSync(process.execPath, ['scripts/tenonrail-dep-graph.cjs', '--edges-full', '--json'], {
    cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024
  });
  return JSON.parse(raw);
}

function domainIds(root) {
  const map = JSON.parse(fs.readFileSync(path.join(root, 'regression/domains/path-map.json'), 'utf8'));
  return (map.domains || []).map(function (d) { return d.id; });
}

// 跨域边与登记互为独立集合。新增漏登和旧登记失效可以同时存在，不能用总数相减。
function coverage(graphKeys, registeredKeys) {
  const edges = new Set(graphKeys);
  const records = new Set(registeredKeys);
  const missing = [...edges].filter(k => !records.has(k));
  const stale = [...records].filter(k => !edges.has(k));
  const matched = [...edges].filter(k => records.has(k)).length;
  return { missing, stale, matched };
}

function run() {
  const root = path.resolve(__dirname, '..', '..');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const edges = graph(root);
  const cross = edges.filter(function (e) { return e.counted && e.crossDomain; });
  const edgeKey = function (w, r, s) { return w + '\u0000' + r + '\u0000' + s; };
  const crossSet = {};
  cross.forEach(function (e) { crossSet[edgeKey(e.writer, e.reader, e.symbol)] = e; });

  const ids = domainIds(root);
  const bad = { v1: [], v2: [], v3: [], v4: [], v5: [] };
  const seen = {};
  let total = 0;
  let files = 0;

  ids.forEach(function (dom) {
    const abs = path.join(root, 'regression/domains', dom, 'contracts.json');
    if (!fs.existsSync(abs)) return;
    files += 1;
    let obj = null;
    try { obj = JSON.parse(fs.readFileSync(abs, 'utf8')); } catch (e) {
      bad.v1.push(dom + ': contracts.json 无法解析');
      return;
    }
    if (obj.domain !== dom) bad.v1.push(dom + ': domain 字段与目录名不符（' + obj.domain + '）');
    if (!Array.isArray(obj.inbound)) return;
    obj.inbound.forEach(function (r, i) {
      total += 1;
      const tag = dom + '[' + i + ']';
      if (!r || typeof r !== 'object') { bad.v1.push(tag + ': 不是对象'); return; }
      const keys = Object.keys(r);
      // V4 必须先于 V1 判：V1 见键数不对就 return，会把「多带了推导字段」这类的行
      // 一起吞掉，V4 永远轮不到——那就是一条判据形同不存在（反证实测踩到过）。
      // V4 记录后不 return：该边本身仍算已登记，只是形态不合格式。
      BANNED_KEYS.forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(r, k)) bad.v4.push(tag + ': 出现推导字段 ' + k);
      });
      const missing = ALLOW_KEYS.filter(function (k) {
        return typeof r[k] !== 'string' || !r[k];
      });
      // V1 数键时先剔除 BANNED：原来判 `keys.length !== 3`，结果是「多一个 note」
      // 同时触发 V1（键数 4）和 V4（推导字段）——两条判据的判定域重叠，V4 拿不到
      // 自己的独立反证。一条判据不能单独打红，就没人证明过它自己有在判。
      // 这是坑 #24 的延伸：遮蔽不只来自 `return`，也来自「判定域重叠」。剔除后职责正交：
      //   V1 管「必需键齐不齐 + 有没有非推导的陌生键」，V4 管「有没有混进推导字段」。
      const extra = keys.filter(function (k) {
        return BANNED_KEYS.indexOf(k) < 0 && ALLOW_KEYS.indexOf(k) < 0;
      });
      if (missing.length || extra.length) {
        bad.v1.push(tag + ': 键集合应为 symbol/writer/reader，实为 ' + keys.join(','));
        return;
      }
      const k = edgeKey(r.writer, r.reader, r.symbol);
      if (seen[k]) bad.v2.push(tag + ': 与 ' + seen[k] + ' 重复（' + r.writer + ' > ' + r.reader + ' · ' + r.symbol + '）');
      else seen[k] = tag;
      const e = crossSet[k];
      if (!e) {
        bad.v3.push(tag + ': 图上无此跨域边（' + r.writer + ' > ' + r.reader + ' · ' + r.symbol + '）');
        return;
      }
      if (e.readerDomain !== dom) bad.v5.push(tag + ': reader 属 ' + e.readerDomain + '，却挂在 ' + dom);
      if (e.writerDomain === dom) bad.v5.push(tag + ': writer 也在本域，属域内边不该登记（' + dom + '）');
    });
  });

  const registered = Object.keys(seen).length;
  const delta = coverage(Object.keys(crossSet), Object.keys(seen));
  const unreg = delta.missing.length;

  pass('V1 主键完整（symbol/writer/reader 三键齐且非空，无陌生键；推导字段归 V4 判）' + (bad.v1.length ? ' — ' + bad.v1.slice(0, 3).join('；') : ''), bad.v1.length === 0);
  pass('V2 三元组全局唯一' + (bad.v2.length ? ' — ' + bad.v2.slice(0, 3).join('；') : ''), bad.v2.length === 0);
  pass('V3 图上存在（僵尸登记 0）' + (bad.v3.length ? ' — ' + bad.v3.slice(0, 3).join('；') : ''), bad.v3.length === 0);
  pass('V4 无推导字段' + (bad.v4.length ? ' — ' + bad.v4.slice(0, 3).join('；') : ''), bad.v4.length === 0);
  pass('V5 归属正确（reader 在本域、writer 不在本域）' + (bad.v5.length ? ' — ' + bad.v5.slice(0, 3).join('；') : ''), bad.v5.length === 0);

  // 两条闸
  pass('闸：僵尸登记 = ' + ZOMBIE_MAX + '（现读 ' + bad.v3.length + '）', bad.v3.length <= ZOMBIE_MAX);
  // 棘轮：未登记跨域边只许降。分母会动，所以锁的是「未登记条数」而不是「登记率」——
  // 登记率的分母是跨域边总数，新增一条未登记依赖会让分母涨、比率跌，但若锁的是
  // 「登记条数 ≥ N」，条数没跌照样绿，新增的未登记依赖就被放过了。
  pass('棘轮：未登记跨域边 ≤ ' + UNREG_CEIL + '（现读 ' + unreg + '，目标 0；修法：node docs/wip/_int/contract-autofill.cjs --all）'
    + (unreg ? ' — ' + delta.missing.slice(0,3).map(k=>k.split('\u0000').join(' > ')).join('；') : ''), unreg <= UNREG_CEIL);

  // V6（B2）：补丁符号不许进台账。补丁边不是「符号定义」，只是覆盖式赋值的影响面；
  // 把它登成契约等于把不存在的依赖固化成受保护对象（坑 #30：登记假边比不登记更坏）。
  // 这条是 V3 的加强而不是重复：V3 靠「图上没有这条 counted 边」兜，V6 直接钉符号名——
  // 将来若有人把某个内建名同时写成真定义 + 补丁，V3 会绿而 V6 会红。
  const patchSyms = (function () {
    const p = path.join(root, 'regression', 'domains', 'builtin-globals.json');
    if (!fs.existsSync(p)) return [];
    try {
      return ((JSON.parse(fs.readFileSync(p, 'utf8')).globals) || []).map(function (g) { return g.symbol; });
    } catch (e) { return []; }
  })();
  const leaked = Object.keys(seen).filter(function (k) { return patchSyms.indexOf(k.split('\u0000')[2]) >= 0; });
  pass('V6 补丁符号不入台账（白名单 ' + (patchSyms.join('/') || '未读到') + '，现读 ' + leaked.length + ' 行）'
    + (leaked.length ? ' — ' + leaked.slice(0, 3).join('；') : ''), leaked.length === 0);

  // 计数自洽（防止校验器自己读错源）
  // 两侧都按实读条数核，不能把重复、无效行或空图静默折成一个正确分母。
  pass('分母自洽：跨域边 = ' + cross.length + '、登记 ' + registered + '、未登记 ' + unreg
    + '、匹配 ' + delta.matched + '、僵尸 ' + delta.stale.length,
    cross.length > 0 && total > 0 && cross.length === delta.matched + delta.missing.length
    && total === registered && registered === delta.matched + delta.stale.length
    && bad.v3.length === delta.stale.length);
  const common = edgeKey('writer.js','reader.js','kept');
  const removed = edgeKey('writer.js','reader.js','gone');
  const added = edgeKey('writer.js','reader.js','born');
  const swap = coverage([common,added],[common,removed]);
  pass('等量换边也要报出一条漏登和一条僵尸', swap.matched === 1
    && swap.missing.length === 1 && swap.missing[0] === added
    && swap.stale.length === 1 && swap.stale[0] === removed);
  pass('扫描面：在册域 ' + ids.length + ' 份 contracts.json', files === ids.length);

  try { checkCutContracts(root, pass); }
  catch (error) { pass("契约本刀反例执行失败 " + error.message, false); }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/contract-registry', run: run, UNREG_CEIL: UNREG_CEIL, ZOMBIE_MAX: ZOMBIE_MAX };

// 从本轮源码取正式图和生成器。小仓自造父子提交，不读发版树的 Git 历史，也不调用入库口。
function checkCutContracts(root, pass) {
  const producer = require('../../scripts/lib/tenonrail-domain-book-output.cjs');
  const env = require('../../scripts/lib/tenonrail-project-git.cjs').gitTargetEnv();
  const temp = fs.realpathSync(require('node:os').tmpdir());
  const dir = fs.mkdtempSync(path.join(temp, 'tenonrail-contract-cut-'));
  const frozen = process.env.TENONRAIL_SHIP_READ_ROOT;
  const git = (...args) => cp.execFileSync('git', ['-c','user.name=fixture','-c','user.email=test@example.invalid',
    '-c','core.hooksPath='+path.join(dir,'empty-hooks'),'-c','commit.gpgSign=false','-c','core.autocrlf=false',...args],
    {cwd:dir,env,encoding:'utf8',windowsHide:true,timeout:10000,stdio:['ignore','pipe','pipe']}).trim();
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir,file)),{recursive:true});
    fs.writeFileSync(path.join(dir,file),text);
  };
  const writer='content/js/source.js', left='content/js/left.js', right='content/js/right.js', stable='content/js/other.js';
  const domains={source:writer,other:stable,left,right};
  const book=id=>'regression/domains/'+id+'/contracts.json';
  const edge=(reader,symbol)=>({symbol,writer,reader});
  const save=(id,inbound)=>put(book(id),JSON.stringify({schema:'tenonrail-contract-v1',domain:id,inbound},null,2)+'\n');
  const image=()=>JSON.stringify([...Object.keys(domains).map(book),...Object.values(domains)]
    .map(file=>fs.readFileSync(path.join(dir,file),'utf8')));
  try {
    require('../lib/fixture-tree.cjs').copyRuntime(root,dir,['scripts/tenonrail-dep-graph.cjs']);
    process.env.TENONRAIL_SHIP_READ_ROOT=dir;
    put('regression/domains/path-map.json',JSON.stringify({domains:Object.entries(domains).map(([id,f])=>({id,paths:[f]}))}));
    put('regression/domains/builtin-globals.json',JSON.stringify({globals:[]}));
    git('init','-q','--object-format=sha1','--template=');
    put(writer,'window.Old = 1;\nwindow.Next = 2;\nwindow.Extra = 3;\nwindow.Keep = 4;\n');
    put(left,'global.Old();\n'); put(right,'global.Old();\n'); put(stable,'global.Keep();\n');
    git('add','--',...Object.values(domains)); git('commit','-qm','fixture');
    put(left,'global.Next();\nglobal.Extra();\n'); put(right,'window.Next();\n');
    git('commit','-qm','落刀产品：契约双域', '--only','--',left,right);
    const [sha,parent]=git('log','-1','--format=%H %P').split(' ');
    save('source',[]); save('left',[edge(left,'Old')]); save('right',[edge(right,'Old')]); save('other',[edge(stable,'Keep')]);
    const cutFiles=[left,right], calc=files=>producer.contractRemovals(dir,dir,sha,{cutFiles:files});
    const rejected=(files,why)=>{
      const before=image();
      try {calc(files);} catch (e) {return why.test(e.message) && image()===before;}
      return false;
    };
    const before=image(), rows=calc(cutFiles);
    const match=(id,symbols)=>{
      const row=rows.find(r=>r.file===book(id)), reader=domains[id];
      if (!row || row.before!==fs.readFileSync(path.join(dir,row.file),'utf8')) return false;
      const same=(entries,names)=>entries.length===names.length && names.every(name=>
        entries.some(e=>e.symbol===name && e.reader===reader && e.writer===writer));
      const next=JSON.parse(row.next);
      return next.domain===id && next.schema==='tenonrail-contract-v1'
        && same(row.removed,['Old']) && same(row.added,symbols) && same(next.inbound,symbols)
        && [...row.removed,...row.added].every(e=>e.parentSha===parent && e.sourceSha===sha);
    };
    pass('本刀两域三增两删，逐边核对父子提交、旧件、新件和归属，未改无关域',
      rows.length===2 && match('left',['Next','Extra']) && match('right',['Next']) && image()===before);
    pass('产品清单缺一个读者时整刀拒绝，不能先改一域',rejected([left],/路径不符/));
    pass('历史修复不得借本刀多条授权',rejected(undefined,/其他漂移/));
    save('other',[edge(stable,'Keep'),edge(stable,'Keep')]);
    pass('重复登记阻止整刀，保留原件',rejected(cutFiles,/重复/));
    save('other',[edge(stable,'Old')]);
    pass('无关域一漏一错，不能跟随本刀补写',rejected(cutFiles,/归属不属本刀/));
    save('other',[edge(stable,'Keep')]);
    for (const row of rows) if ([book('left'),book('right')].includes(row.file)) put(row.file,row.next);
    const synced=image();
    pass('按两域完整结果重算，重复调用没有新改件',calc(cutFiles).length===0 && image()===synced);
    const batch=[writer,left,right], base=batch.map(file=>fs.readFileSync(path.join(dir,file),'utf8'));
    const apply=(symbol,w,l,r)=>{
      for (const [i,text] of [w,l,r].entries()) put(batch[i],base[i]+text.replace(/NAME/g,symbol)+'\n');
      git('commit','-qm','落刀产品：同刀新名', '--only','--',...batch);
      const [id,prev]=git('log','-1','--format=%H %P').split(' ');
      const snapshot=image(), get=()=>producer.contractRemovals(dir,dir,id,{cutFiles:batch});
      return {id,prev,get,unchanged:()=>snapshot===image()};
    };
    const deny=(why,...args)=>{
      const trial=apply(...args);
      try {trial.get();} catch(e){return why.test(e.message) && trial.unchanged();}
      return false;
    };
    const w='window.NAME = 1;', l='global.NAME();', r='var x = window.NAME;';
    pass('字符串伪挂载不能写入新契约',deny(/只有文本命中/,'FakeWriter','"window.NAME = 1;"',l,r));
    pass('字符串伪读取不能写入新契约',deny(/只有文本命中/,'FakeReader',w,'"global.NAME();"',r));
    pass('同名多写入拒绝整刀',deny(/唯一直接读写/,'RepeatedWrite',w+w,l,r));
    pass('新名存在第二个写方拒绝整刀',deny(/新名读写集合/,'TwoWriters',w,l,'global.NAME = 2;'));
    const trial=apply('NewShared',w,l,r), next=trial.get();
    pass('同一父子提交首次挂载，一写两读分别入册，未改无关域',
      next.length===2 && trial.unchanged() && [left,right].every(reader=>next.some(row=>{
        const e=row.added[0];
        return row.file===book(reader===left?'left':'right') && !row.removed.length && row.added.length===1
          && e.symbol==='NewShared' && e.reader===reader && e.writer===writer && e.sourceSha===trial.id && e.parentSha===trial.prev;
      })));
    for (const row of next) if ([book('left'),book('right')].includes(row.file)) put(row.file,row.next);
    const final=image();
    pass('同刀首次挂载签完重算零增量',trial.get().length===0 && image()===final);
  } finally {
    if (frozen===undefined) delete process.env.TENONRAIL_SHIP_READ_ROOT;
    else process.env.TENONRAIL_SHIP_READ_ROOT=frozen;
    if (path.dirname(dir)===temp && path.basename(dir).startsWith('tenonrail-contract-cut-'))
      fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  }
}
