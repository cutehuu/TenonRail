#!/usr/bin/env node
'use strict';
if (require.main === module && require('./lib/tenonrail-first-thought-guide.cjs').directEntry('part')) process.exit(0);
/**
 * 零件总册 CLI：列册、扫描、按关键词匹配已有零件（防重造）。
 *
 *   node scripts/tenonrail-part-catalog.cjs --list
 *   node scripts/tenonrail-part-catalog.cjs --scan [--write]
 *   node scripts/tenonrail-part-catalog.cjs --match="建岛 rebuild"
 */
const cat = require('./lib/tenonrail-part-catalog.cjs');

const usage=[
  'node scripts/tenonrail-part-catalog.cjs --list  列出全部登记',
  '  --match=<关键词>  查能力    --decide=<描述>  写前判重',
  '  --scan  扫描    --self-check  自检    --stage-guide  查看指引',
  '写入走 node scripts/tenonrail-console.cjs 造零件 --exec 加对应动作',
  '  --scan --write | --registry=parts | --registry=tools | --pathfinder | --emit <套件名> --plan=<契约>'
].join('\n');

function argVal(name) {
  const p = '--' + name + '=';
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) if (a[i].indexOf(p) === 0) return a[i].slice(p.length);
  return '';
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function add(n, c) { lines.push((c ? '[OK] ' : '[FAIL] ') + n); if (!c) ok = false; }
  const all = cat.loadRegistry();
  const invoke=args=>require('node:child_process').execFileSync(process.execPath,[__filename,...args],
    {encoding:'utf8',stdio:['ignore','pipe','pipe'],windowsHide:true});
  const expected=all.map(p=>[p.id,p.kind||'',p.entry].join('\t')).join('\n')+'\n';
  add('无参只列用法，显式全册逐项保留',invoke([])===usage+'\n' && invoke(['--list'])===expected);
  /* 关键：match 必须能查到 arch-parts 里的 lib 零件，否则"agent 不知道" */
  const hit = cat.matchQuery('走错路 进化机');
  add('match 能查到登记册 lib 零件（不只 CORE/machine 壳）',
    hit.some(function (p) { return /wrong-path|wrong-path-report/.test(p.id + (p.entry || '')); }));
  add('match 查得到核心零件', cat.matchQuery('零件 登记').length >= 1);
  add('无匹配返回空（不硬凑）', cat.matchQuery('zzz_不存在的能力_xyz').length === 0);
  add('册非空且与 match 同源', all.length >= 20 && all.every(function (p) { return p && p.id; }));
  /* 变异自证：同一册，用真实 id 查命中、用翻转后的词查不命中（证明 matchQuery 可证伪） */
  const realId = all[0] && all[0].id;
  const hitSelf = !!realId && cat.matchQuery(realId).some(function (p) { return p.id === realId; });
  const missFlipped = !!realId && !cat.matchQuery(realId + '-MUTANT').some(function (p) { return p.id === realId; });
  add('变异自证：真 id 命中 / 翻转词不命中（非恒绿）', hitSelf && missFlipped);
  /* 2026-11-26 写前判重变异自证：重复描述判 extend、全新描述判 new（非恒 one）。 */
  const dup = cat.decideNewPart('需求落地判据逐项验实物');
  const fresh = cat.decideNewPart('量子纠缠茶壶温度控制器');
  add('写前判重：重复描述判 extend、全新描述判 new',
    dup.verdict === 'extend' && dup.candidates[0].id === 'requirement-landing'
    && fresh.verdict === 'new');
  return { ok: ok, lines: lines };
}

function main() {
  const argv = process.argv.slice(2);
  if(!argv.length || (argv.length===1 && argv[0]==='--help')){
    console.log(usage);
    return;
  }
  if (argv.includes('--emit')) {
    process.exitCode = require('./lib/tenonrail-assert-forge.cjs').emit(argv);
    return;
  }
  if (argv.some(a => a.startsWith('--registry='))) {
    if (argv[0] === '--registry=parts') {
      return require('./lib/tenonrail-part-registry.cjs').runRegistration(argv);
    }
    process.exit(require('./tenonrail-tool-registry.cjs').maintain(argv));
  }
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.lines.forEach(function (l) { console.log(l); });
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.includes('--pathfinder')) {
    const child = require('node:child_process').spawnSync(process.execPath,
      [require.resolve('./tenonrail-pathfinder.cjs'), ...argv], { stdio: 'inherit', windowsHide: true });
    process.exit(child.status ?? 1);
  }
  if (argv.indexOf('--scan') >= 0) {
    const write = argv.indexOf('--write') >= 0;
    let parts;
    try {parts = write ? require('./lib/tenonrail-part-registry.cjs').syncScannedCatalog(argv) : cat.mergeScan();}
    catch (error) {
      console.error(error.message);
      process.exitCode = error.code==='CATALOG_AUTH' ? 7 : 1;
      return;
    }
    console.log(JSON.stringify({ n: parts.length, write: write }, null, 2));
    parts.forEach(function (p) {
      console.log((p.kind || '?') + '\t' + p.id + '\t' + p.entry + '\t→ ' + p.provides);
    });
    process.exit(0);
  }
  const mq = argVal('match');
  if (mq) {
    const hit = cat.matchQuery(mq);
    if (!hit.length) {
      console.log('[part-catalog] 无匹配；考虑进化机 --intake 或新开零件并 --scan --write');
      process.exit(1);
    }
    hit.forEach(function (p) {
      const label = (p.name || p.id) + (p.name ? ' `' + p.id + '`' : '');
      console.log(label + ' | ' + p.provides + ' | ' + p.entry + ' | 机器:' + p.machine);
      if(p.activation)console.log('  触发 '+p.activation+' | 调用方 '+p.callers.join('、')+
        ' | 依赖 '+[...p.deps,...p.builtins].join('、')+' | 自检 '+p.selfCheck);
    });
    process.exit(0);
  }
  /* 2026-11-26 写前判重决策：写新零件前先跑，判"扩原零件"还是"可新建"。
     这是第一方针第二层——在写之前就改变决定，不等登记时才发现重复。 */
  const dc = argVal('decide');
  if (dc) {
    const r = cat.decideNewPart(dc);
    console.log('[判重决策] ' + r.verdict + '｜' + r.why);
    (r.candidates || []).forEach(function (c) {
      console.log('  ' + c.id + '  覆盖=' + Math.round(c.coverage * 100) + '%  命中词=' + c.hitWords.join(',') + '｜' + c.provides);
    });
    process.exit(r.verdict === 'extend' ? 3 : 0);   /* extend=3 提示"先别新建" */
  }
  cat.loadRegistry().forEach(function (p) {
    console.log(p.id + '\t' + (p.kind || '') + '\t' + p.entry);
  });
}

if (require.main === module) main();
