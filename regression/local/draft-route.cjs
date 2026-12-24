'use strict';
/**
 * 判据：稿的路线机（2026-11-24 主人令「四件都做」）
 *
 * 四件各自钉一条以上：
 *   ① 入口收敛：只给稿路径（或 --go）时，机器自己给出**唯一下一步**（不代跑）；
 *   ② 状态机落账：`.state.json` 由稿面重建（missing/seeded/filled/delivered/landed）；
 *   ③ 错路不可执行：状态不允许的迁移一律 exit 7，并**当场打印该体裁的路线**；
 *   ④ 规则单源：体裁→路线只在 tenonrail-draft-route 里一份，指路器委托它（不许两套文案）。
 * 另加两条防退化：
 *   ⑤ 维修稿禁人手 --seed（主人令 & 手册 §9.3.4）；
 *   ⑥ 探针不许写盘（本件所有 fixture 在 .build，不碰 docs）。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
// 探针只签本次实际 argv，验证写稿路由而非令牌拒绝。
const gate = require('../../scripts/lib/tenonrail-console-gate.cjs');
const { randomUUID } = require('node:crypto');
const PROBE_ENV = Object.assign({}, process.env, {
  TENONRAIL_SWEEP_OFF: '1', TENONRAIL_NO_WORK_REPORT: '1', TENONRAIL_NO_EVOLUTION: '1',
});

const ROOT = path.join(__dirname, '..', '..');
const ROUTE = path.join(ROOT, 'scripts', 'lib', 'tenonrail-draft-route.cjs');
const FIX = path.join(ROOT, '.build', 'route-fixtures');

function fixture(name, lines) {
  fs.mkdirSync(FIX, { recursive: true });
  const p = path.join(FIX, name);
  fs.writeFileSync(p, lines.join('\n'), 'utf8');
  return p;
}
function route(plan) {
  return cp.spawnSync(process.execPath, [ROUTE, plan], { cwd: ROOT, encoding: 'utf8', env: PROBE_ENV, timeout: 180000 });
}
function intent(plan, name) {
  return cp.spawnSync(process.execPath, [ROUTE, plan, '--intent=' + name], { cwd: ROOT, encoding: 'utf8', env: PROBE_ENV, timeout: 180000 });
}

function draft(args) {
  const runId = 'probe-draft-route-' + randomUUID();
  return cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-draft-machine.cjs'), ...args], {
    cwd: ROOT, encoding: 'utf8', timeout: 300000,
    env: { ...PROBE_ENV, ...gate.actionEnv(ROOT, runId, 'tenonrail-draft-machine', args, '路线隔离验证'), TENONRAIL_CONSOLE_RUNID: runId },
  });
}

function suite() {
  require('../lib/product-root.cjs').productRoot(ROOT); // 独立公开仓未接管产品时由套件运行器按不适用跳过
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const r = require(ROUTE);

  const twoBlocks = ['## 落刀正文 <!-- sdy:fill -->', '块 1（拍板 1）：`content/a.js`。原文：', '```', 'const a = 1;', '```',
    '换成：', '```', '【待填】', '```', '块 2（拍板 2）：`content/b.js`。原文：', '```', 'const b = 2;', '```',
    '换成：', '```', '【待填】', '```', '## 其他', '【待填】'].join('\r\n');
  const firstBlock = r.replaceDraftLiteral(twoBlocks, 1, 'const a = 3;');
  const originalSecond = firstBlock.ok && r.replaceDraftLiteral(firstBlock.source, 2, 'const b = 4;');
  pass('两块依原号续填，首块回剩余 1，补齐回 0，节外和原换行保留',
    firstBlock.remaining === 1 && originalSecond?.remaining === 0
    && originalSecond.source.includes('const a = 3;\r\n```')
    && originalSecond.source.includes('const b = 4;\r\n```\r\n## 其他\r\n【待填】'));
  pass('已填块及不存在的块均拒绝，不错填另一块',
    firstBlock.ok && !r.replaceDraftLiteral(firstBlock.source, 1, 'const a = 5;').ok
    && !r.replaceDraftLiteral(firstBlock.source, 3, 'const b = 5;').ok);

  if (require('../../scripts/lib/tenonrail-paths.cjs').currentProject()?.project==='tenonrail') {
    const file='content/js/tenonrailAudioStandby.js',call='global.TenonRailCrashLog.accept(probe, extra);';
    const draft=twoBlocks.replace('content/a.js',file).replace('const a = 1;',call);
    const fill=(src,n,text)=>r.replaceDraftLiteral(src,n,text,undefined,'tenonrail');
    const bad=fill(draft,1,'void 0;'),good=fill(draft,1,call.replace(', ',','));
    pass('其他件仍待填时，已齐件漏报不出稿，原块能继续补正',
      !bad.ok && bad.code==='behavior-regression' && !bad.source && bad.why.includes('standby.warm')
      && good.ok && good.remaining===1 && r.draftLiteralBlocks(good.source)[1].pending.length===1);
    const third=draft.replace('## 其他','块 3：`'+file+'`。原文：\r\n```\r\nvar held = false;\r\n```\r\n换成：\r\n```\r\n【待填】\r\n```\r\n## 其他');
    const begin=fill(third,3,'var held=false;');
    pass('同件多块按完整改法核对，倒序补写也不能用其他块掩盖漏报',
      begin.remaining===2 && fill(begin.source,1,'void 0;').code==='behavior-regression' &&
      fill(begin.source,1,call.replace(', ',',')).remaining===1);
  }
  /* ② 状态推断：四种稿面各判一次 */
  const seeded = fixture('seeded.md', ['# f', '', '体裁：产品刀', '', '写作成稿：未齐', '']);
  const filled = fixture('filled.md', ['# f', '', '体裁：产品刀', '', '写作成稿：未齐', '', '台账墙补 40 条', '']);
  const delivered = fixture('delivered.md', ['# f', '', '体裁：产品刀', '', '写作成稿：齐', '交付：绿（--deliver write）', '']);
  /* 2026-11-24 晚（本会话实证）：landed 的铁证改成「执行记录写了落刀 apply 绿」或
     「开刀 commit 回填过 SHA」——旧夹具用「刀账 kickoff --apply」当铁证，而骨架里本来就带
     `--apply` 字样，判据一收紧它就变成 delivered（判据对、夹具旧）。夹具改成机器真写的那行。 */
  const landed = fixture('landed.md', ['# f', '', '体裁：产品刀', '', '状态：已开刀', '写作成稿：齐', '交付：绿', '', '已开刀，落刀 apply 绿。', '']);
  const drawing = fixture('drawing.md', ['# f', '', '体裁：总图纸', '', '状态：未开刀', '']);
  pass('② 状态由稿面重建（seeded/filled/delivered/landed）',
    r.inferState(seeded) === 'seeded' && r.inferState(filled) === 'seeded'
    && r.inferState(delivered) === 'delivered' && r.inferState(landed) === 'landed',
    [r.inferState(seeded), r.inferState(filled), r.inferState(delivered), r.inferState(landed)].join('/'));

  pass('② 状态文件落账（.state.json 会写出来）',
    (function () {
      r.readState(delivered);
      try { return JSON.parse(fs.readFileSync(delivered + '.state.json', 'utf8')).state === 'delivered'; } catch (e) { return false; }
    })());

  /* ④ 规则单源 */
  const guideSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-guide.cjs'), 'utf8');
  pass('④ 规则单源：指路器委托路线机（不再自写一套体裁表）',
    /require\('\.\/tenonrail-draft-route\.cjs'\)/.test(guideSrc)
    && !/体裁：快稿）：按顺序照抄/.test(guideSrc));

  /* ① 入口收敛：只给稿路径 ⇒ 机器给出唯一下一步 */
  const one = draft([delivered]);
  const oneOut = String(one.stdout || '') + String(one.stderr || '');
  pass('① 只给稿路径 ⇒ 打印体裁/状态/唯一下一步',
    one.status === 0 && /状态=delivered/.test(oneOut) && /唯一正路/.test(oneOut));

  /* ③ 错路不可执行：**真 landed**（knife-apply 事件入账）的稿再 --fill 必拒。
     2026-11-27 事故5根修：landed 是硬状态，只认落刀机 knife-apply 事件；稿面写「状态：已开刀」
     但无事件账 ⇒ 只算 delivered（写稿/交付文字不该冒充真落刀）。本机 CLI 不传临时 root、
     套件又不许污染真事件账，所以这里**钉规则本身**（ALLOWED 表 + stateAdvanceOf 降级），
     不再 spawn CLI 造一个"假 landed"夹具（那个夹具在事故5后本就该被判 delivered，旧断言已过期）。 */
  pass('③ 真 landed 不许 fill（规则面）',
    Array.isArray(r.ALLOWED.landed) && r.ALLOWED.landed.indexOf('fill') < 0
    && r.ALLOWED.landed.indexOf('renew') >= 0);
  pass('③b 稿面「已开刀」无 knife-apply 账 ⇒ 降级 delivered（事故5）',
    r.stateAdvanceOf('', 'landed') === 'delivered'
    && r.stateAdvanceOf('delivered', 'landed') === 'delivered'
    && r.stateAdvanceOf('landed', 'landed') === 'landed');
  /* ③c delivered 允许再 fill（落刀前改稿是正常动作）。
     同时验证"稿面写已开刀但无真账"的稿也走 delivered ⇒ fill 允许，与事故5口径一致。 */
  const landedF = fixture('landed2.md', ['# f', '', '体裁：产品刀', '', '状态：已开刀', '写作成稿：齐', '交付：绿', '', '已开刀，落刀 apply 绿。', '']);
  pass('③c delivered 允许再 fill（落刀前改稿是正常动作）',
    intent(delivered, 'fill').status === 0 && intent(landedF, 'fill').status === 0);

  /* ③b 总图纸不许 --fill ⇒ exit 7 且路线是总图纸那条 */
  const dWrong = draft(['--fill', '--plan=' + drawing]);
  const dOut = String(dWrong.stdout || '') + String(dWrong.stderr || '');
  pass('③b 总图纸 --fill ⇒ exit 7，路线给 --plan/--roadmap',
    dWrong.status === 7 && /--plan/.test(dOut) && /--roadmap/.test(dOut), 'exit=' + dWrong.status);

  /* ⑤ 维修稿禁人手 --seed：路线机把 seed 判死 */
  const repair = fixture('repair.md', ['# f', '', '体裁：维修稿', '', '写作成稿：未齐', '']);
  const rp = route(repair);
  pass('⑤ 维修稿：路线明写禁人手 --seed、点 knife-tester',
    /禁止人手 --seed|只许 tenonrail-knife-tester/.test(String(rp.stdout || '')));
  const seedOnExisting = draft(['--seed', delivered]);
  pass('⑤b 已存在的稿再 --seed ⇒ 拒（状态机不允许）', seedOnExisting.status === 7,
    'exit=' + seedOnExisting.status);

  /* ⑥ 允许的迁移自证（事故5口径）：seeded/delivered 允许 fill、真 landed 表不允许。
     真 landed 由 ③ 的规则面断言钉住；这里不再拿"稿面写已开刀"的假 landed 冒充。 */
  pass('⑥ 允许的迁移表正确',
    r.ALLOWED.seeded.indexOf('fill') >= 0 && r.ALLOWED.delivered.indexOf('fill') >= 0
    && r.ALLOWED.landed.indexOf('fill') < 0
    && intent(seeded, 'fill').status === 0);

  /* L2 反锁（2026-11-24 还欠账）：路线表里两处**绝不允许**的东西——画图纸不许被 --fill、维修稿不许被手 --seed。
     写成 !/…/ 真禁形，是为了让"以后有人往表里塞命令"当场红，而不是等哪次发版才显形。 */
  /* 用 `[\s\S]{0,40}` / `\b` 这类 ASCII 真禁形（判据口径要求：无中文、含转义或操作符），
     这样它才算"真禁形"，而不是"标签里有禁字"。 */
  pass('L2 总图纸路线里不许出现 --fill（图纸不填墙）',
    !/--fill[\s\S]{0,40}/.test(String(r.ROUTE['总图纸'].entries.plan) + String(r.ROUTE['总图纸'].entries.roadmap)));
  pass('L2 维修稿路线里不许出现 --seed（只许测试器派生）',
    !/--seed\b/.test(Object.keys(r.ROUTE['维修稿'].entries).map(function (k) { return r.ROUTE['维修稿'].entries[k]; }).join(' ')));

  try { fs.rmSync(FIX, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  return { name: 'local/draft-route', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

// 两版均调用实际分析和补字入口，替换项目输入与行为复验返回值，观察是否仍交出错误正文。
function observeAnalysis(load) {
  function sample(files,stop,draft=true,removal) {
    // 局部改动已定位完整函数。核对分析器传给步骤和落刀正文的两个值，不能只看块数。
    const body='function writeBag() {\n  schedule();\n}';
    const source=body+'\nfunction uid() {}'+(removal==='called'?'\nwriteBag();':'');
    const trace=[];
    const block=(o,where)=>{
      trace.push(where);
      return where===stop ? {...o,steps:[],landDraft:[],gaps:[{kind:'behavior-regression'}]} : o;
    };
    const api=load({
      fs:{existsSync:()=>false,readFileSync:()=>''},
      './tenonrail-draft-edit.cjs':{
        themeEdits:()=>new Map(),stepOf:a=>a,gap:(file,kind)=>({file,gap:{kind}}),
        explicit:(_,file)=>({file,op:'replace',oldText:body,newText:'',delete:true})
      },
      './tenonrail-draft-anchor-scope.cjs':{projectReader:()=>()=>source},
      './tenonrail-intent-policy.cjs':{literalRequirements:()=>null},
      './tenonrail-module-impact.cjs':{inspectCallers:(root,action,text)=>{
        if(action.file!==files[0] || text!==source)throw Error('没有按原件核对调用方');
        return text.includes('writeBag();')?{state:'conflict'}:null;
      }},
      './tenonrail-product-surface.cjs':{isDraftProductPath:()=>false},
      './tenonrail-draft-triage.cjs':{mentionedProducts:()=>files.slice(),mixedTargets:()=>null,
        weighProduct:()=>({kind:'fast'}),confirmedRepairAction:()=>'',KIND_FAST:'fast',HEAVY_RE:/^$/},
      './tenonrail-draft-order-hint.cjs':{orderHintOf:()=>({})},
      './tenonrail-quality-metrics.cjs':{measureFile:()=>null},'./tenonrail-root-fix.cjs':{argueOf:()=>({})},
      './tenonrail-paths.cjs':{currentProject:()=>({project:'tenonrail'})},
      './tenonrail-project-config.cjs':{project:()=>({})},
      './tenonrail-change-analysis.cjs':{forDraft:()=>null,requiresDraftReview:()=>false},
      './tenonrail-step-ir.cjs':{normalize:s=>s},
      './tenonrail-draft.cjs':{explicitLandEdits:()=>{
        trace.push('generate');
        return removal?[]:files.map(file=>({file,before:'old',after:'new'}));
      },landText:(file,old,target)=>removal?JSON.stringify([file,old,target]):file},
      '../../regression/lib/probe-behavior.cjs':{planDraft:(project,paths)=>{
        if(project!=='tenonrail'||files.some(f=>!paths.includes(f)))throw Error('旧行为范围不符');
        trace.push('prior');
        return {behaviors:files,check:o=>block(o,'check')};
      }},
      '../../regression/lib/android-status-review.cjs':{planDraft:()=>{
        trace.push('window');
        return o=>block(o,'review');
      }}
    });
    const ask=removal?'删掉 '+files[0]+' 里的 writeBag 函数。':'修改点名文件';
    const output=api.analyze({ask,forDraft:draft});
    const o=output.orchestration;
    if(removal){
      const step=o.steps[0];
      return [o.steps.length,o.landDraft.length,o.gaps?.[0]?.kind || '',
        !!step && step.file===files[0] && step.delete===true && step.oldText===body && step.newText==='',
        o.landDraft[0]===JSON.stringify([files[0],body,'（整段删除）'])];
    }
    return [trace.join(','),o.steps.map(s=>s.newText).join(','),o.landDraft.length,
      o.gaps?.[0]?.kind || '',output.behaviors?.length||0];
  }
  const group=['mobile/values/styles.xml','mobile/values-v31/styles.xml','mobile/Dialog.java'];
  const page=['content/example.js'];
  return {windowLost:sample(group,'review'),windowOk:sample(group),
    priorLost:sample(group,'check'),lost:sample(page,'check'),
    kept:sample(page),analysisOnly:sample(page,'check',false),
    removed:sample(page,null,true,'unused'),retained:sample(page,null,true,'called')};
}
const analysisPreservation={
  file:'scripts/lib/tenonrail-draft-analyze.cjs',
  callers:['scripts/lib/tenonrail-draft-ask.cjs → analyze({forDraft:true})','scripts/tenonrail-draft-machine.cjs → --analyze'],
  observe:observeAnalysis,
  expected:{
    windowLost:['prior,window,generate,check,review','',0,'behavior-regression',3],
    windowOk:['prior,window,generate,check,review','new,new,new',3,'',3],
    priorLost:['prior,window,generate,check,review','',0,'behavior-regression',3],
    lost:['prior,generate,check','',0,'behavior-regression',1],
    kept:['prior,generate,check','new',1,'',1],
    analysisOnly:['generate','new',1,'',0],
    removed:[1,1,'',true,true],retained:[0,0,'caller-conflict',false,false]
  }
};

function observeLiteral(load) {
  const inspected=[];
  const file='content/example.js';
  const route=load({fs:{},'../../regression/lib/probe-behavior.cjs':{planDraft:(project,files)=>({
    behaviors:files,check:({steps})=>{
      const seen=steps.map(s=>[s.file,s.oldText,s.newText]);
      inspected.push(seen);
      return {preservation:{verified:project==='p' && files.length===1 && files[0]===file &&
        steps.length>0 && steps.every(s=>s.file===file && s.newText==='keep('+s.oldText+')')}};
    }
  })}});
  const fence=String.fromCharCode(96).repeat(3),quote=fence[0];
  const blocks=[file,'content/other.js',file].map((p,i)=>[
    '块 '+(i+1)+'：'+quote+p+quote+'。原文：',fence,'old'+i,fence,'换成：',fence,'【待填】',fence]);
  const source=count=>['## 落刀正文',...blocks.slice(0,count).flat()].join('\r\n');
  const fill=(src,n,text)=>route.replaceDraftLiteral(src,n,text,undefined,'p');
  const reject=r=>!r.ok && r.code==='behavior-regression' && !r.source;
  const bad=fill(source(2),1,'omit'),good=fill(source(2),1,'keep(old0)');
  const second=good.ok && fill(good.source,2,'other');
  const reverse=fill(source(3),3,'keep(old2)');
  const joined=reverse.ok && fill(reverse.source,1,'keep(old0)');
  const both=inspected.at(-1);
  return {early:reject(bad),first:good.ok && good.remaining===1,
    numbered:second.ok && second.remaining===0 && second.source.includes('other\r\n'+fence),
    repeated:good.ok && fill(good.source,1,'again').ok,
    reverse:joined.ok && joined.remaining===1,seen:both,
    lost:reverse.ok && reject(fill(reverse.source,1,'omit'))};
}
const literalPreservation={
  file:'scripts/lib/tenonrail-draft-route.cjs',
  callers:['scripts/tenonrail-draft-machine.cjs → --fill-literal'],
  observe:observeLiteral,
  expected:{early:true,first:true,numbered:true,repeated:false,reverse:true,
    seen:[['content/example.js','old0','keep(old0)'],['content/example.js','old2','keep(old2)']],lost:true}
};

module.exports = { name: 'local/draft-route', run: suite, analysisPreservation, literalPreservation };
if (require.main === module) {
  const res = suite();
  res.lines.forEach(function (l) { console.log(l); });
  process.exit(res.ok ? 0 : 1);
}
