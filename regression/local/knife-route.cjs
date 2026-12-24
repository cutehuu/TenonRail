'use strict';
/**
 * 判据：落刀机的路线单源 + 状态机（2026-11-24 主人令：落刀机也只要一条路）
 *
 * 钉六件事：
 *   ① 状态由**刀账**与稿面重建（draft-not-green／draft-delivered／opened／tested-red／tested-green）；
 *   ② 未交付的稿开刀 ⇒ exit 7 并指路（回写稿机 renew）；
 *   ③ 已真开刀（账上有 apply）再开 ⇒ exit 7 并指「测/派生/结案」；
 *   ④ 规则单源：落刀路线只在 tenonrail-knife-route 一份，kickoff-cut 用 checkMove 判；
 *   ⑤ 维修稿测红派生：测红状态给 derive（不是原地改产品）；
 *   ⑥ --skip-ready 保留逃生口（发版链内部用）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
/* 2026-11-24：探路子进程必须带净环境（ship-machine E7 的探路闸钉着） */
const PROBE_ENV = Object.assign({}, process.env, { TENONRAIL_SWEEP_OFF: '1', TENONRAIL_NO_WORK_REPORT: '1', TENONRAIL_NO_EVOLUTION: '1' });

const ROOT = path.join(__dirname, '..', '..');
const KR = path.join(ROOT, 'scripts', 'lib', 'tenonrail-knife-route.cjs');
const FIX = path.join(ROOT, '.build', 'knife-fixtures');

function fixture(name, lines) {
  fs.mkdirSync(FIX, { recursive: true });
  const p = path.join(FIX, name);
  fs.writeFileSync(p, lines.join('\n'), 'utf8');
  return p;
}

// 从同一份交付、刀测和收工输入重建状态，读回真实导出。写前与常规回归共用。
function routeObservations(load) {
  const plan='docs/wip/_drafts/route.md', project='p', taskId='t', runId='r';
  const head='a'.repeat(40), commit='b'.repeat(40);
  const md=['交付：绿','## 落刀正文','块 1（拍板 1）：`content/a.js`。原文：',
    '```','old','```','换成：','```','new','```'].join('\n');
  const at=n=>new Date(1000*n).toISOString();
  const test={plan,at:at(2),head,phase:'knife-close',pass:true};
  const cut={project,taskId,runId,intentId:'cut'};
  const rows=[{project,taskId,kind:'draft-accepted',plan},{...cut,kind:'dry',at:at(1)},
    {...cut,kind:'completed',at:at(4),exitCode:0}];
  const report={project,ok:true,at:at(3),recovery:{state:'cut-verified',draft:plan,commit,
    consoleRunId:runId,cutEvidence:{machineSha:head}}};
  function read(record,closed=true,applied=true) {
    const route=load({
      fs:{readdirSync:()=>['route.jsonl'],readFileSync:file=>{
        if(file.endsWith('route.jsonl'))return JSON.stringify(record);
        if(file.endsWith('route.md'))return md;
        if(file==='content/a.js')return applied?'new':'old';
        throw Error('未提供的路线输入');
      }},
      './tenonrail-paths.cjs':{currentProject:()=>({project}),absOf:f=>f,projectHome:()=>''},
      './tenonrail-knife-machine.cjs':{replacementApplied:(text,b)=>text===b.newText},
      './tenonrail-work-report.cjs':{read:()=>closed?[report]:[]},
      './tenonrail-console-bus.cjs':{inspect:()=>({rows})},
      './tenonrail-kickoff-cut.cjs':{validateCutEvidence:(e,c)=>e.machineSha===head&&c===commit},
      './tenonrail-cut-receipts.cjs':{completedCut:()=>true,recordedCut:()=>({productHead:commit})},
      './tenonrail-project-git.cjs':{gitAt:()=>({status:0,stdout:md})},
      '../tenonrail-intent-map.cjs':{assess:()=>({ok:true,checked:true})}
    });
    return [route.inferState(plan),route.checkMove(plan,'open').ok,route.checkMove(plan,'close').ok];
  }
  return {completed:read(test),supplement:read(test,false),wrongHead:read({...test,head:commit}),
    blocked:read({...test,pass:false,phase:'knife-blocked'}),legacy:read({plan,ok:true}),
    pending:read({},false,false)};
}
const preservation={
  file:'scripts/lib/tenonrail-knife-route.cjs',callers:['scripts/lib/tenonrail-cell-route.cjs → inferState','scripts/tenonrail-chain-run.cjs → checkMove'],
  observe:routeObservations,expected:{
    completed:['tested-green',false,true],supplement:['opened',false,false],
    wrongHead:['opened',false,false],blocked:['tested-red',false,false],
    legacy:['tested-green',false,true],pending:['draft-delivered',true,false]
  }
};

function suite() {
  require('../lib/product-root.cjs').productRoot(ROOT); // 独立公开仓未接管产品时由套件运行器按不适用跳过
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const kr = require(KR);

  const notGreen = fixture('not-green.md', ['# f', '', '体裁：产品刀', '', '写作成稿：未齐', '']);
  const delivered = fixture('delivered.md', ['# f', '', '体裁：产品刀', '', '写作成稿：齐', '交付：绿（--deliver write）', '']);
  pass('① 状态重建：未交付 ⇒ draft-not-green；已交付 ⇒ draft-delivered',
    kr.inferState(notGreen) === 'draft-not-green' && kr.inferState(delivered) === 'draft-delivered',
    kr.inferState(notGreen) + '/' + kr.inferState(delivered));

  pass('① 允许的迁移：未交付只能 renew，已交付才能 open',
    JSON.stringify(kr.readState(notGreen).allowed) === '["renew"]'
    && JSON.stringify(kr.readState(delivered).allowed) === '["open"]');

  /* ② 真跑 kickoff-cut：未交付的稿必须 exit 7 且打印落刀路线 */
  const kick = cp.spawnSync(process.execPath,
    [path.join(ROOT, 'scripts', 'tenonrail-console.cjs'), '落刀', '--exec', notGreen],
    { cwd: ROOT, encoding: 'utf8', env: {...PROBE_ENV,TENONRAIL_STATION:path.join(FIX,'isolated-station'),TENONRAIL_WRITER_LAUNCHER:path.join(FIX,'no-launcher.ps1'),
      TENONRAIL_CONSOLE_SHADOW_BOOK:path.join(path.dirname(notGreen),'.knife-route-'+process.pid+'.jsonl')}, timeout: 300000 });
  const kOut = String(kick.stdout || '') + String(kick.stderr || '');
  pass('② 未交付开刀 ⇒ exit 7 + 指路（不许猜着开）',
    kick.status === 7 && /刀状态 draft-not-green/.test(kOut) && /落刀唯一正路/.test(kOut),
    'exit=' + kick.status);

  /* ④ 规则单源 */
  const kickSrc = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-kickoff-cut.cjs'), 'utf8');
  pass('④ 规则单源：kickoff-cut 用落刀路线机的 checkMove 判（不是自己写一套）',
    /tenonrail-knife-route/.test(kickSrc) && /checkMove\(rel, 'open'\)/.test(kickSrc));

  /* ⑥ 逃生口保留 */
  pass('⑥ --skip-ready 仍是逃生口（发版链内部用）', /'--skip-ready'/.test(kickSrc));

  /* ③ 已真开刀再开 ⇒ 拒：用刀账夹具造一条 apply 行不行（不能污染真账），
        改为断言 checkMove 在 opened 状态下拒 open（用状态表自证） */
  pass('③ opened 状态下 open 被拒（允许 test/derive）',
    kr.ALLOWED.opened.indexOf('open') < 0 && kr.ALLOWED.opened.indexOf('test') >= 0);

  /* ③c（2026-11-25 第二轮实证）：apply 已落、入库没成 ⇒ 链停在中途，续跑要能再 open。
     原来这一态也被读成 opened，`open` 被拒，只能派生维修稿——把「落了一半」和「落完入库了」
     混成同一态。判据：稿面产品件在 git 里还有未提交改动。 */
  pass('③c 中途态 opened-uncommitted 允许再 open（补入库＋测），opened 仍不许',
    kr.ALLOWED['opened-uncommitted'].indexOf('open') >= 0
    && kr.ALLOWED['opened-uncommitted'].indexOf('test') >= 0
    && kr.ALLOWED.opened.indexOf('open') < 0);

  /* ③b（2026-11-25 实证，本轮真卡过）：旧刀落过的同名件不许被读成「本刀已开刀」。
     判据＝稿自己的施工语言：每条「换成」都已在产品件里才算落过（不是按产品件路径命中账本）。
     夹具用 includes/tenonrail_release_channel.php 这一件：它账上有 11-24 的 apply，且那次落完
     再没动过（账 hash 与盘上一致）——正是旧实现误判的那一种。 */
  const notLanded = fixture('not-landed.md', ['# f', '', '体裁：产品刀', '', '写作成稿：齐', '',
    '## 落刀正文', '',
    '块 1：`includes/tenonrail_release_channel.php`。原文：', '',
    '```', 'function tenonrail_release_use_latest(): bool', '```', '',
    '换成：', '',
    '```', 'function notLandedYetForSure20261125(): bool', '```', '']);
  pass('③b 稿内「换成」还没进产品件 ⇒ 不算已开刀（旧刀同名件不误判）', kr.appliedOf(notLanded) === false);
  const landed = fixture('landed.md', ['# f', '', '体裁：产品刀', '', '写作成稿：齐', '',
    '## 落刀正文', '',
    '块 1：`content/js/native/native-ota.js`。原文：', '',
    '```', 'function notLandedYetForSure20261125() {', '```', '',
    '换成：', '',
    '```', '    function bindOtaLifecycleCheck() {', '```', '']);
  pass('③b 稿内「换成」已在产品件 ⇒ 读成已开刀（真落过的认得出）', kr.appliedOf(landed) === true);
  pass('L2 禁 只按产品件路径命中账本 apply 判已开刀（同名旧刀会误判）',
    !/applied\.indexOf\(p\) >= 0/.test(fs.readFileSync(KR, 'utf8')));
  pass('L2 禁 按产品件路径命中账本那一版不许回潮（须带 hash 与现文比对）',
    /a\.hash === now/.test(fs.readFileSync(KR, 'utf8')));
  pass('L2 须 中途态按「产品件还有未提交改动」判（不许把落一半当成落完）',
    /productsDirty\(rel\)/.test(fs.readFileSync(KR, 'utf8')));

  /* ③d（2026-11-28 真凶：假开刀 opened）写稿机 draftLandBlock 写的是 `块 N（拍板 N）：`，
     消费端 landBlocks 只认 `块 N：` ⇒ 解析 0 块 ⇒ 回落账本 hash ⇒ 旧刀对同名件的 apply
     被读成「本稿已开刀」⇒ 新稿出生即 opened、kickoff exit 7、产品一行没改。这里两端对齐。 */
  const claimed = fixture('claimed-head.md', ['# f', '', '体裁：产品刀', '', '写作成稿：齐', '',
    '## 落刀正文', '',
    '块 1（拍板 1）：`includes/tenonrail_release_channel.php`。原文：', '',
    '```', 'function tenonrail_release_use_latest(): bool', '```', '',
    '换成：', '',
    '```', 'function claimedHeadNotLanded20261128(): bool', '```', '']);
  pass('③d 拍板块头 `块 N（拍板 N）：` 须解析出块（机器产出格式不许自己不认）',
    kr.landBlocks(fs.readFileSync(claimed, 'utf8')).length === 1);
  pass('③d 拍板块头未落地的稿不许被判已开刀（假开刀根修）', kr.appliedOf(claimed) === false);
  const line='    function bindOtaLifecycleCheck() {';
  const inner='function bindOtaLifecycleCheck()';
  const subset=(name,from,to)=>fixture(name,['# f','体裁：产品刀','写作成稿：齐','## 落刀正文',
    '块 1（拍板 1）：`content/js/native/native-ota.js`。原文：','```',from,'```','换成：','```',to,'```','']);
  const shorter=subset('deletion.md',line,inner);
  const longer=subset('insertion.md',inner,line);
  pass('删行后目标字面已在原文中，未改时仍须开刀',
    kr.inferState(shorter)==='draft-delivered' && kr.checkMove(shorter,'open').ok);
  pass('插入后原句只在换文内部，认回已开刀并阻止重复落刀',
    kr.appliedOf(longer) && !kr.checkMove(longer,'open').ok);
  const win=kr.landBlocks(fs.readFileSync(shorter,'utf8').replace(/\r?\n/g,'\r\n'));
  pass('Windows 稿件用同一原文和目标，不回落旧账',win.length===1 && win[0].oldText===line && win[0].newText===inner);
  const oldHead = fixture('old-head.md', ['# f', '', '体裁：产品刀', '', '写作成稿：齐', '',
    '## 落刀正文', '',
    '块 1：`includes/tenonrail_release_channel.php`。原文：', '',
    '```', 'function tenonrail_release_use_latest(): bool', '```', '',
    '换成：', '',
    '```', 'function oldHeadNotLanded20261128(): bool', '```', '']);
  pass('③d 老式块头 `块 N：` 仍解析（向后兼容）', kr.landBlocks(fs.readFileSync(oldHead, 'utf8')).length === 1);
  /* 变异自证：把 landBlocks 源码里的可选取真摘掉、重新编译，验证对拍板块头从 1 块翻成 0 块。
     不靠文本正则自欺——变异真落进函数体，断言真翻红，才算锁住这条修复。 */
  const krSrc = fs.readFileSync(KR, 'utf8');
  const fnSrc = (function () {
    const i = krSrc.indexOf('function landBlocks(');
    const j = krSrc.indexOf('\nfunction ', i + 10);
    return krSrc.slice(i, j < 0 ? krSrc.length : j);
  })();
  /* 字面 needle（避免正则转义地狱）：源码里这段恰是 `(?:（拍板\s*\d+\s*）)?`，
     用 String.fromCharCode(92) 拼反斜杠，拼出与源码逐字相同的串再 split/join 摘掉。 */
  const BS = String.fromCharCode(92);
  const needle = '(?:（拍板' + BS + 's*' + BS + 'd+' + BS + 's*）)?';
  const mutantFnSrc = fnSrc.split(needle).join('');
  let mutantBlocks = null;
  try {
    const factory = new Function('return (' + mutantFnSrc + ')')();
    mutantBlocks = factory(fs.readFileSync(claimed, 'utf8'));
  } catch (e) { mutantBlocks = null; }
  pass('变异自证：摘掉块头可选取后拍板块头解析翻 0（锁真生效，非文本自欺）',
    fnSrc.indexOf('（拍板') >= 0 && mutantFnSrc.indexOf('（拍板') < 0
    && Array.isArray(mutantBlocks) && mutantBlocks.length === 0
    && kr.landBlocks(fs.readFileSync(claimed, 'utf8')).length === 1);

  /* ⑤ 测红 ⇒ derive */
  pass('⑤ 测红状态允许派生维修稿（derive），不是原地改产品',
    kr.ALLOWED['tested-red'].indexOf('derive') >= 0 && /维修稿/.test(kr.ROUTE.derive));

  /* L2 反锁（2026-11-24 还欠账）：开过的刀不许再"open"、没交付的稿不许"open"——
     用 ASCII 真禁形（`\b`），有人往迁移表里塞 open 就当场红。 */
  pass('L2 opened 不许允许 open（开过的刀不重开）',
    !/open\b/.test(kr.ALLOWED.opened.join(',')));
  pass('L2 未交付的稿不许允许 open',
    !/open\b/.test(kr.ALLOWED['draft-not-green'].join(',')));

  try { fs.rmSync(FIX, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  return { name: 'local/knife-route', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/knife-route', run: suite, preservation };
if (require.main === module) {
  const res = suite();
  res.lines.forEach(function (l) { console.log(l); });
  process.exit(res.ok ? 0 : 1);
}
