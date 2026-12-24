'use strict';
/**
 * 判据：排障机 → 写稿机的直连接交接（2026-11-25 职责归位）
 *
 * 守 machine-interlock 表里"排障机→写稿机"这条 handoff：
 *   · 产品根因直产写稿机 --ask 正门诉求（analyze→triage→seed 由写稿机自己跑）；
 *   · 诉求带现网锚（path:line 原文），不只是 reason；
 *   · 机器件拒交接——那是进化机的机器能力边界链，不塞给写稿机；
 *   · 进化机不中转产品根因（职责不串）。
 * 变异自证：产品件路径换 scripts/，必须 draft 翻 refuse（防恒绿）。
 */
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const hd = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-debug-handoff.cjs'));

function run() {
  require('../lib/product-root.cjs').productRoot(ROOT); // 独立公开仓未接管产品时由套件运行器按不适用跳过
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const r = hd.handoff({ target: 'content/player-shell/tenonrailPlayerSource.js', symptom: '无法播放',
    rootCause: '没包住懒载分片',
    anchors: [{ path: 'content/player-shell/tenonrailPlayerSource.js', line: 16, quote: 'var access = global.TenonRailAudioAccess;' }] });
  const rej = hd.handoff({ target: 'scripts/lib/tenonrail-root-layer.cjs', text: '机器件' });
  pass('产品根因→写稿机 --ask 正门（不经进化机）',
    r.ok === true && r.route === 'draft' && /node scripts\/tenonrail-draft-machine\.cjs --ask=/.test(r.cmd)
    && /根因|没包住/.test(r.ask));
  pass('诉求带现网锚 path:line（不是只复述 reason）',
    /tenonrailPlayerSource\.js:16/.test(r.ask) && /TenonRailAudioAccess/.test(r.ask));
  /* 两条 ASCII 真反锁：交接层不落刀、不把机器件塞给写稿机 */
  pass('交接只产文本（cmd 不落刀、不写盘）',
    !/kickoff-cut\(/.test(String(r.cmd) + String(rej.cmd))
    && !/writeFileSync\(/.test(String(r.cmd) + String(rej.cmd))
    && /--ask=/.test(String(r.cmd)));
  pass('交接产物不绕正门（无内部 seed= 直调）',
    !/--seed=/.test(String(r.cmd))
    && !/tenonrail-draft-machine\.cjs\(/.test(String(r.cmd)));
  pass('机器件拒交接（归进化机，不是写稿机的活）',
    rej.ok === false && rej.route === 'refuse' && /进化机/.test(rej.why) && !/--ask/.test(rej.cmd));
  const flipped = hd.handoff({ target: 'scripts/x.cjs' });
  pass('变异自证：产品件→scripts/ 则 draft 翻 refuse',
    r.route === 'draft' && flipped.route === 'refuse' && hd.selfCheck().ok);
  // 800 原例的缩小版。同件两条证据，只有当前提交批准的区间才能生成待改块。
  {
    const {projectAnchors}=require('../../scripts/lib/tenonrail-draft-anchor-scope.cjs');
    const {draftAnchorIn}=require('../../scripts/lib/tenonrail-draft-route.cjs');
    const writer=require('../../scripts/tenonrail-rootcause-to-claims.cjs');
    const file='content/player-shell/playerCore.js';
    const rows=['const mark = current();','nextToken();','inFlight = 0;'];
    const refs=[1,2].map(n=>({path:file,line:n,quote:rows[n-1]}));
    const input=hd.handoff({target:file,symptom:'暂停后结算混入旧记录',rootCause:'代号和计时未同步',anchors:refs});
    const change={file,before:rows.slice(1).join('\n'),after:'beginLoad();'};
    const pick=(changes,anchors=refs)=>projectAnchors({changes,anchors,target:file},
      name=>name===file?rows.join('\r\n'):'',draftAnchorIn);
    const bound=pick([change]);
    const one=writer.convert(input.ask,{bound});
    pass('同件两处取证仍留原话，单区间只生成一个施工锚和一个替换块',
      input.ok && refs.every(a=>input.ask.includes(file+':'+a.line)) &&
      bound.anchors.length===1 && bound.anchors[0].line===2 &&
      one.ok && one.claims===1 && one.landBlocks===1);
    const first={file,before:rows[0],after:'const mark = reset();'};
    const both=pick([change,first]);
    const two=writer.convert(input.ask,{bound:both});
    pass('同件两处确有授权的改动不能按文件合并，须沿原施工顺序',
      two.ok && two.claims===2 && two.landBlocks===2 && both.anchors.map(a=>a.line).join(',')==='2,1');
    const refused=fn=>{try{fn();return false;}catch{return true;}};
    pass('旁证漂移、真实改动缺锚、重叠区间和同文均在写稿前拒绝',
      refused(()=>pick([change],[{...refs[0],quote:'changed();'},refs[1]])) &&
      refused(()=>pick([change],[refs[0]])) && refused(()=>pick([change,{...change,before:rows[1]}])) &&
      refused(()=>pick([{...change,after:change.before}])));
  }
  const fs = require('node:fs');
  const fixture = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-debug-handoff-'));
  const file = path.join(fixture, 'fixture.js');
  const target = 'content/js/fixture.js';
  fs.writeFileSync(file, 'const shouldPlay = false;\n', 'utf8');
  try {
    let args;
    let cutsOff = false;
    const plan = 'docs/wip/_drafts/fixture.md';
    const taskId = 'debug-fixture';
    const result = (task, code = 3) => ({ status: code, stdout:
      '[写稿受理] ' + JSON.stringify({ taskId: task, runId: 'console-fixture', plan, delivered: code === 0 })
        + '\n[中控台] 执行结束 exit=' + code + ' runId=console-fixture\n' });
    const opts = {
      resolveProduct: () => file, hasDraft: rel => rel === plan,
      spawn: (_, argv, options) => {
        args = argv;
        cutsOff = options.env.TENONRAIL_NO_AUTO_CUT === '1';
        return result(taskId);
      },
    };
    const input = { target, symptom: '点击无反应', rootCause: '播放条件恒为 false', fix: '保留真实选择状态',
      anchors: [{ path: target, line: 1, quote: 'const shouldPlay = false;' }] };
    const accepted = hd.dispatchDraft(input, taskId, opts);
    pass('同任务走中控写稿正门，回读实际稿件身份',
      accepted.ok && accepted.plan === plan && !accepted.delivered && accepted.taskId === taskId
        && args[1] === '写稿' && args.includes('--task-id=' + taskId)
        && args.some(x => /path=/.test(x) === false && x.includes(target + ':1') && x.includes('真实选择状态')) && cutsOff);
    pass('受理和交付分别由写稿回执确认',
      hd.dispatchDraft(input, taskId, { ...opts, spawn: () => result(taskId, 0) }).delivered);
    pass('错任务、仅退出零或稿件缺失都拒绝',
      !hd.dispatchDraft(input, taskId, { ...opts, spawn: () => result('other') }).ok
        && !hd.dispatchDraft(input, taskId, { ...opts, spawn: () => ({ status: 0, stdout: '' }) }).ok
        && !hd.dispatchDraft(input, taskId, { ...opts, hasDraft: () => false }).ok);
    const uncalled = { ...opts, spawn: () => { throw Error('无根因凭据不得派发'); } };
    pass('缺锚或现场原文漂移时零派发',
      !hd.dispatchDraft({ ...input, anchors: [] }, taskId, uncalled).ok
        && !hd.dispatchDraft({ ...input, anchors: [{ path: target, line: 1, quote: 'const shouldPlay = true;' }] }, taskId, uncalled).ok);
    const map=require('../../scripts/tenonrail-intent-map.cjs');
    const key={taskId,project:require('../../scripts/lib/tenonrail-paths.cjs').currentProject()?.project};
    const book=path.join(fixture,'intent-source.jsonl');
    const oldBook=process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;
    process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=book;
    try {
      const first=map.capture(key,'修改首页，产品文案待拍板','message-one');
      const current=map.capture(key,'已拍板：我的播单','message-two','修改首页，产品文案已拍板为我的播单',first.version);
      const bridged=hd.dispatchDraft(input,taskId,opts);
      pass('交接使用原任务有效拍板，症状与根因不能替代原话',bridged.ok &&
        args.includes('--task-request='+current.effective) && args.some(a=>a.startsWith('--ask=') && a.includes(input.rootCause)) &&
        map.revisions(key)[0].original===first.original && current.replaces===first.version);
      let refused=false;
      try { map.capture(key,'已拍板：别的','message-three','错误任务',current.version); } catch { refused=true; }
      pass('无权从补充拍板改写整条需求',refused && map.revisions(key).length===2);
      const log=fs.readFileSync(book,'utf8');
      fs.writeFileSync(book,log.replace('我的播单','其他标题'));
      let altered=false;
      try {map.revisions(key);} catch {altered=true;}
      pass('篡改历史原文后不能认回版本',altered);
    } finally {
      if(oldBook===undefined)delete process.env.TENONRAIL_CONSOLE_SHADOW_BOOK;else process.env.TENONRAIL_CONSOLE_SHADOW_BOOK=oldBook;
      if(fs.existsSync(book))fs.unlinkSync(book);
    }
  } finally {
    fs.unlinkSync(file);
    fs.rmdirSync(fixture);
  }
  return { name: 'local/debug-handoff', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

// 调用真实 --ask 库入口，在分析交接处停住。仅注入只读的原话与派发样本，不能写稿。
function observeAsk(load) {
  const scope={project:'example',taskId:'task'},runId='draft';
  const ask='修复浅色背景上的白色图标。目标 content/js/display.js:1';
  const source={kind:'debug-evidence',sourceRunId:'logs'};
  const start={kind:'dry',intentId:'debug',runId:'handoff'};
  const link={kind:'debug-transfer',handoffRunId:'handoff'};
  const end={...start,kind:'completed',exitCode:0};
  function inspect(events,request=ask) {
    const rows=[...events,{kind:'dry',runId,intentId:'draft'}].map(e=>({...scope,...e}));
    let count=0;
    const entry=load({
      fs:{},child_process:{},
      './tenonrail-task-baseline.cjs':{machineTarget:()=>null},
      './tenonrail-draft-triage.cjs':{confirmedRepairAction:()=>null},
      './tenonrail-paths.cjs':{currentProject:()=>scope},
      './tenonrail-console-bus.cjs':{inspect:()=>({rows})},
      '../tenonrail-intent-map.cjs':{revisions:()=>[{...scope,version:'v',effective:ask}]},
      './tenonrail-draft-analyze.cjs':{analyze:input=>{
        if(input.ask!==ask || !input.forDraft)throw Error('分析输入改变');
        count++;
        return {orchestration:{gaps:[{kind:'behavior-regression',reason:'已有场景丢失'}],steps:[]}};
      }}
    },process.platform,{TENONRAIL_DISPATCH_ACTION:JSON.stringify(scope),TENONRAIL_CONSOLE_RUNID:runId,TENONRAIL_INTENT_VERSION:'v'});
    const r=entry.run(request,{skipIntent:true});
    return [count,r.why,r.needRootCause===true,r.ok,r.plan];
  }
  // 与实际交接一样，原话、带取证的全文和施工修法各有用途。只观察建稿前传递的数据。
  function grouped(drift) {
    const key={...scope,project:'tenonrail'},files=['res/values/styles.xml','res/values-v31/styles.xml','java/Start.java']
      .map(s=>'mobile/android/app/src/main/'+s);
    const original='修复浅色背景上的白色图标',fix='产品文件只改 '+files.join('、');
    const full='修复 '+files[2]+'：'+original+'。深层根因=窗口覆盖；现网锚 '+files[2]+':9 `before2`。修法：'+fix;
    const rows=[source,start,link,{kind:'dry',intentId:'draft',runId}].map(r=>({...r,...key}));
    const steps=files.map((file,i)=>({op:'replace',file,oldText:'before'+i,newText:'after'+i,
      anchors:[{line:7+i}],choice:{why:'window'+i}}));
    const o={steps,preservation:{verified:true}}, stop={};
    const seen=[];
    const entry=load({
      fs:{},child_process:{spawnSync:(_,args)=>{seen.push(args[1]==='--seed'&&args.includes('--title='+full));throw stop;}},
      crypto:{createHash:()=>({update:()=>({digest:()=>'123456'})})},
      './tenonrail-task-baseline.cjs':{machineTarget:()=>null},
      './tenonrail-draft-triage.cjs':{confirmedRepairAction:()=>fix,mentionedProducts:()=>files,
        triage:()=>({action:'draft',tier:'product'}),TIER_PRODUCT:'product'},
      './tenonrail-paths.cjs':{currentProject:()=>key,projectHome:()=>'.'},
      './tenonrail-console-bus.cjs':{inspect:()=>({rows})},
      '../tenonrail-intent-map.cjs':{identity:()=>({}),translate:()=>[],revisions:()=>[{...key,version:'v',effective:original}]},
      './tenonrail-intent-policy.cjs':{literalRequirements:()=>null,evaluate:()=>({conditions:[]})},
      '../../regression/lib/android-status-review.cjs':{planDraft:()=>()=>{}},
      '../tenonrail-chain-run.cjs':{boundDraftAnchors:()=>null},
      './tenonrail-draft-analyze.cjs':{analyze:input=>{
        seen.push(input.forDraft&&input.ask===fix);return {orchestration:o,behaviors:[],files};
      }},
      '../tenonrail-rootcause-to-claims.cjs':{convert:text=>{seen.push(text===fix);return {ok:true,files,anchors:3};}},
      './tenonrail-step-ir.cjs':{normalize:v=>v},
      './tenonrail-draft-route.cjs':{draftLiteralBlocks:()=>files.map((file,i)=>({file,number:i+1,
        before:'before'+i,after:drift&&i===2?'wrong':'after'+i}))}
    },process.platform,{TENONRAIL_DISPATCH_ACTION:JSON.stringify(key),TENONRAIL_CONSOLE_RUNID:runId,TENONRAIL_INTENT_VERSION:'v'});
    try{entry.run(full,{skipIntent:true});}
    catch(e){
      if(e===stop)return [...seen,o.steps.every((s,i)=>s.file===files[i] && s.newText==='after'+i &&
        s.anchors?.[0]?.line===7+i && s.choice?.why==='window'+i) && o.steps.length===3];
      if(!drift || seen.length!==2)throw e;
      return [...seen,'rejected'];
    }
    return [];
  }
  function claimLine(needle,count=1) {
    const {resolveClaimSteps}=load({fs:{},child_process:{},'./tenonrail-task-baseline.cjs':{}},process.platform,{});
    if (!resolveClaimSteps) return null;
    const file='mobile/android/app/src/main/java/com/tenonrail/app/SdySplashGif.java';
    const line='            win.setStatusBarColor(Color.TRANSPARENT);';
    const step={file,op:'replace',oldText:needle,needle};
    const rows=[{text:'锚 '+String.fromCharCode(96)+file+':269'}];
    const hits=Array.from({length:count},()=>({file,line:269,n:1,text:'旧缓存'}));
    try {
      resolveClaimSteps('',[step],'.',{evidenceOf:()=>({rows,hits})},{liveSnippetAt:()=>line});
      return step.needle;
    } catch (e) {
      if(e.message.includes('拍板锚未唯一命中原文'))return 'rejected';
      throw e;
    }
  }
  return {
    wholeLine:claimLine('            win.setStatusBarColor(Color.TRANSPARENT);'),
    shortNeedle:claimLine('win.setStatusBarColor'),ambiguous:claimLine('win.setStatusBarColor',2),
    grouped:grouped(false),drift:grouped(true),ordinary:inspect([]),transfer:inspect([source,start,link]),
    resume:inspect([source,{kind:'draft-accepted'}]),other:inspect([{...source,project:'other'}]),
    missing:inspect([source]),closed:inspect([source,start,link,end]),
    wrong:inspect([source,start,{...link,taskId:'other'}]),
    manual:inspect([],'拍板清单已在外部文件')
  };
}
const analyze=[1,'behavior-regression',false,false,''];
const evidence=[0,'debug-handoff-required',true,false,''];
const preservation={
  file:'scripts/lib/tenonrail-draft-ask.cjs',callers:['scripts/tenonrail-draft-machine.cjs','scripts/lib/tenonrail-debug-handoff.cjs'],
  observe:observeAsk,expected:{
    wholeLine:'            win.setStatusBarColor(Color.TRANSPARENT);',
    shortNeedle:'win.setStatusBarColor(Color.TRANSPARENT);',ambiguous:'rejected',
    grouped:[true,true,true,true],drift:[true,true,'rejected'],ordinary:analyze,transfer:analyze,resume:analyze,other:analyze,
    missing:evidence,closed:evidence,wrong:evidence,manual:[0,'manual-claims-backdoor',false,false,'']
  }
};

module.exports = { name: 'local/debug-handoff', run: run, preservation };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[debug-handoff] ' + (r.ok ? 'OK' : 'FAIL') + ' asserts=' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}
