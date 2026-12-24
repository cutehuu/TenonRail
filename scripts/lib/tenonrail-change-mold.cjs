#!/usr/bin/env node
'use strict';
/* 2026-12-01 主人令：灌输反例 + 确保实施 + 给模具——但这是**任务指令**，不是闸。
   开工前把「这类改动接下来怎么做、最容易错在哪、照什么步骤」当指令端上桌，
   让 agent 思考的起点就是对的；不检查答案、不拦，只保证开工前必然看过。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

/* 反例库：按改动类型预置。每条是「上次就是这么错的」——开工前必须看、照着防。 */
const TRAPS = {
  '外部凭据采集': [
    '无回执时拿本地值顶替外部值（本地号没上线，填上去就是编造服务端状态）→ 缺就标 pending',
    '兜底用 || 先到先得：本地值先出现就把服务端权威值盖掉 → 权威源优先，取最后一条',
    '判据抽不到就留空但断言接受 pending → 字段写出≠五处同源，断言必须验精确值',
    '旁车存在≠归属本轮：旧旁车/串轮也能读 → 验字节 sha 与产物本体一致',
    '资源销毁后才采集（拆快照后读旁车）→ 在销毁前采集，之后只读采集结果',
  ],
  '通用改动': [
    '先动手再靠检查兜 → 先从产生端想清楚正确产出长什么样',
    '只验源码字面/字段存在就算绿 → 验真实函数跑出来的产物',
    '兜底逻辑在「外部状态未知」场景编造 → 未知就明写未知，不猜',
    '手工改机器件+补自证 → 走 console 唯一入口，直写者自带账+自证',
  ],
  '机器件改动': [
    '整件替换覆盖其他改动，或新增工具未登记 → 从现有实现取前像，只点名本轮实际目标和调用方，核对相关登记及实物凭据',
    '删工具只删入口，或为改一处而全仓刷新签名 → 核对引用、后继和恢复点；签名仅重算受影响的真实产物',
    '只看语法和台账便结案 → 用同一个真实用例复现旧问题、验证新行为和相邻反例，按影响面执行',
  ],
  '判据修复': [
    '判据验源码有没有字段名 → 跑真实函数夹具验写出的记录',
    '断言接受 pending/空值 → 精确值才算过',
    '正向修了但反例没挡 → 加缺证反例（无回执/旁车不符/状态缺失）并验',
    '判据方向过期（还要求已废机制）→ 跟正向翻向，不是放宽',
  ],
};

function taskFor(kind) {
  const k = String(kind || '通用改动').trim();
  const traps = TRAPS[k] || TRAPS['通用改动'];
  return [
    '【改动任务指令 · 开工前必读】类型：' + k,
    '目标：先确定调用方、必须保留的成功和拒绝行为及交接证据，再选择改法。',
    '反例（上次就是这么错的，照着防）：',
  ].concat(traps.map(function (t, i) { return '  ' + (i + 1) + '. ' + t; })).concat([
    '实施步骤（照做，不跳步）：',
    '  ① 从产生端定正确产出 → ② 列出本类反例逐条对照 → ③ 走唯一入口施工 →',
    '  ④ 自证验真实产物（精确值）→ ⑤ 加缺证反例断言 → ⑥ 记账收口。',
    '验收：正向跑通 + 每条反例都挡住；缺任一，任务未完成。',
    '这份是任务指令，不是闸——没人拦你，但开工前必须看过、照着做。',
  ]).join('\n');
}

function kinds() { return Object.keys(TRAPS); }

function reviewMode(depth=process.env.TENONRAIL_IMPLEMENTATION_REVIEW) {
  return ['light','challenge','off'].includes(depth)?depth:'normal';
}
// 只取本次写前/拟写的直接调用，按路径解析在册调用方。静态证据不能代签行为测试。
// 候选阶段只用拆分器已有口径。长文件不等于职责混杂，不按行数自动搬代码。
function structureReview(root,rel,before,content) {
  if(!/^(?:scripts|regression)\/.+\.[cm]?js$/i.test(rel))return;
  try {
    const metrics=require('./tenonrail-quality-metrics.cjs');
    const split=require('../tenonrail-split-machine.cjs');
    const measure=text=>{
      const src=String(text||'').replace(/\r\n/g,'\n');
      const info=metrics.maxJsFnInfo(src);
      const lines=src ? src.replace(/\n$/,'').split('\n').length : 0;
      const maxFn=info?.size||0;
      return {lines,maxFn,start:info?.start||0,large:split.isGod({lines,maxFn})};
    };
    const from=measure(before),to=measure(content);
    const grew=to.maxFn>from.maxFn || to.lines>from.lines;
    const state=to.large ? (!from.large ? 'new' : grew ? 'growing' : 'existing')
      : from.large ? 'reduced' : 'within';
    const result={state,from,to,measure:'最大函数按大括号估测，未验证职责边界'};
    if(to.large) {
      const advice=require('../tenonrail-single-writer.cjs').splitPlanForProduce(root,content,rel);
      result.suggestion=advice?.chosen?.kind||'待核实可拆边界';
    }
    return result;
  } catch {return {state:'unverified'};}
}

// 只将固定样本和一版源码交给子进程。原件和候选分进程执行，不共享模块缓存、凭据或磁盘。
function replay(source,contract) {
  const worker=(observe,rel)=>{
    const vm=require('node:vm'),path=require('node:path');
    const text=require('node:fs').readFileSync(0,'utf8');
    const script=new vm.Script(text);
    function load(inputs,platform=process.platform,env={}) {
      const paths=platform==='win32'?path.win32:path;
      const module={exports:{}};
      const read=name=>{
        if(name==='path'||name==='node:path')return paths;
        if(Object.hasOwn(inputs,name))return inputs[name];
        throw Error('未提供的依赖 '+name);
      };
      const file=path.resolve(rel);
      script.runInNewContext({module,exports:module.exports,require:read,__filename:file,__dirname:path.dirname(file),
        Buffer:{from:value=>Buffer.from(value)},performance:{now:()=>performance.now()},
        process:{platform,env,cwd:()=>process.cwd()}},{timeout:500});
      return module.exports;
    }
    process.stdout.write(JSON.stringify(observe(load)));
  };
  const result=require('node:child_process').spawnSync(process.execPath,
    ['--permission','-e','('+worker.toString()+')('+contract.observe.toString()+','+JSON.stringify(contract.file)+')'],
    {input:source,env:{},timeout:6000,maxBuffer:65536,encoding:'utf8',windowsHide:true});
  if(result.status!==0)throw Error('原行为回放未完成 '+(result.error?.code || result.status));
  return JSON.parse(result.stdout);
}
function matchedBehavior(contract,source) {
  if(!contract.observe)return [];
  const observed=replay(source,contract);
  const equal=require('node:util').isDeepStrictEqual;
  return Object.keys(contract.expected).filter(name=>equal(observed[name],contract.expected[name]));
}
function compareBehavior(contract,before,content) {
  const original=matchedBehavior(contract,before),candidate=matchedBehavior(contract,content);
  const cases=Object.keys(contract.expected).map(name=>({name,
    before:original.includes(name),after:candidate.includes(name)}));
  for(const edge of contract.links||[]){
    const {linkState}=require('./tenonrail-part-links.cjs');
    const oldState=linkState(contract.file,before,edge),state=linkState(contract.file,content,edge);
    const expected=edge.interrupt?'checked':'connected';
    cases.push({name:'直调 '+edge.target+'#'+edge.method,before:oldState===expected,
      after:state===expected,oldState,state});
  }
  return {file:contract.file,callers:contract.callers,cases,
    status:cases.length && cases.every(c=>c.after)?'passed':'failed'};
}

// 保护内容归原版调用方的判据所有，外带正文、理由和静态审查档位均不能指定或撤掉。
function preservationPlan(rel,root=ROOT) {
  let contract;
  switch (rel) {
    case 'scripts/lib/tenonrail-machine-edit.cjs':
      contract=require('./tenonrail-batch-rewrite.cjs').preservation;break;
    case 'scripts/tenonrail-chain-run.cjs':
      contract=require('../../regression/local/kickoff-cut.cjs').landingPreservation;break;
    case 'scripts/lib/tenonrail-draft-analyze.cjs':
      contract=require('../../regression/local/draft-route.cjs').analysisPreservation;break;
    case 'scripts/lib/tenonrail-draft-route.cjs':
      contract=require('../../regression/local/draft-route.cjs').literalPreservation;break;
    case 'scripts/lib/tenonrail-draft-ask.cjs':
      contract=require('../../regression/local/debug-handoff.cjs').preservation;break;
    case 'scripts/lib/tenonrail-knife-route.cjs':
      contract=require('../../regression/local/knife-route.cjs').preservation;break;
    case 'scripts/lib/tenonrail-kickoff-cut.cjs':
      contract=require('../../regression/local/kickoff-cut.cjs').preservation;break;
    default:contract=null;
  }
  const links=require('./tenonrail-part-links.cjs').linkPlan(root,rel);
  if(contract===null)return links.length?{file:rel,expected:{},callers:[],links}:null;
  if(contract?.file!==rel || !contract.callers?.length || !Object.keys(contract.expected||{}).length ||
      typeof contract.observe!=='function')throw Error('缺原件行为样本 '+rel);
  return {...contract,links};
}

function machineCallers(root,rel,callers,notVerified) {
  if (root && /^(?:scripts|regression)\/[\w./-]+\.cjs$/.test(rel)) {
    const found = require('node:child_process').spawnSync('git',
      ['grep','-n','-F','-e',path.posix.basename(rel),'--','scripts/*.cjs','regression/*.cjs'],
      {cwd:root,encoding:'utf8',windowsHide:true,timeout:2000,maxBuffer:1024*1024});
    if (found.status === 0) {
      for (const row of found.stdout.split(/\r?\n/)) {
        const match = /^([^:]+):(\d+):\s*(?!\s|\/\/|\*).*?\brequire\(['"](\.[^'"]+)['"]\)/.exec(row);
        if (match && match[1] !== rel && path.posix.join(path.posix.dirname(match[1]),match[3]) === rel)
          callers.push(match[1]+':'+match[2]);
      }
    } else if (found.status !== 1) notVerified.push('调用方索引不可用');
  }
}

// 此处没有候选输入。原件摘要沿用 --expect-source，正式写入仍重新读取并独立回放。
function beforeEdit(root,rel) {
  if(!/^(?:scripts|regression)\/[\w./-]+\.cjs$/.test(rel))return null;
  const file=require('./tenonrail-draft-anchor-scope.cjs').localTarget(root,rel);
  const bytes=fs.readFileSync(file);
  const expectSource=require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  const callers=[],notVerified=['动态调用和未列出的行为未核实'];
  machineCallers(root,rel,callers,notVerified);
  if(!callers.length)notVerified.push('未定位其他文件的直接调用方');
  const contract=preservationPlan(rel,root);
  const preserved=contract?matchedBehavior(contract,bytes.toString('utf8')):[];
  const drift=contract?Object.keys(contract.expected).filter(k=>!preserved.includes(k)):[];
  const links=(contract?.links||[]).map(edge=>({...edge,
    state:require('./tenonrail-part-links.cjs').linkState(rel,bytes.toString('utf8'),edge)}));
  if(!contract?.observe)notVerified.push('未登记同输入行为样本，仅有静态线索');
  return {file:rel,expectSource,callers,links,handoffs:contract?.callers||[],preserved,drift,notVerified};
}

function implementationPlan({ root, rel, before, content, why, depth = process.env.TENONRAIL_IMPLEMENTATION_REVIEW }) {
  const mode = reviewMode(depth);
  const notVerified = ['动态调用、跨宿主及未点名的行为未验证'];
  if (mode === 'off') return {mode,notVerified};
  const structure=structureReview(root,rel,before,content);
  if(structure?.state==='unverified')notVerified.push('未能度量候选结构');
  if(['new','growing'].includes(structure?.state))
    notVerified.push('候选出现或扩展了大文件或长函数，先复核第'+structure.to.start+'行附近职责及拆分方案');
  const reason = require('./tenonrail-redact.cjs').redact(why);
  const old = String(before || '').split(/\r?\n/);
  const prior = new Set(old.map(line=>line.trim()));
  const after = content.split(/\r?\n/);
  const callers = [], existing = [], standard = [], platform = [], dependencies = [], added = [];
  machineCallers(root,rel,callers,notVerified);
  // 产品调用只列显式引用的文件和行，不把注释、同名局部变量当作跨文件调用。
  if(root && /^content\/js\/[\w./-]+\.js$/.test(rel)) {
    const symbols=[...new Set(old.map(line=>/^\s*(?:global|window|globalThis)\.(\w+)\s*=(?!=)/.exec(line)?.[1]).filter(Boolean))].slice(0,4);
    if(symbols.length) {
      const found=require('node:child_process').spawnSync('git',
        ['grep','-n','-E','-e','(global|window|globalThis)\\.('+symbols.join('|')+')\\.[a-zA-Z0-9_]+\\s*\\(','--','content/js/*.js'],
        {cwd:root,encoding:'utf8',windowsHide:true,timeout:2000,maxBuffer:1024*1024});
      if(found.status===0) for(const row of found.stdout.split(/\r?\n/)) {
        const match=/^([^:]+):(\d+):\s*(?!\s|\/\/|\*)\S/.exec(row);
        if(match && match[1]!==rel) callers.push(match[1]+':'+match[2]);
      }
      else if(found.status!==1) notVerified.push('调用方索引不可用');
    }
  }
  if (!callers.length) notVerified.push('未定位其他文件的直接调用方');
  const declarations = lines=>new Set(lines.flatMap(line=>{
    const match = /^\s*(?:async\s+)?function\s+([\w$]+)\s*\(/.exec(line);
    return match ? [match[1]] : [];
  }));
  const previous = declarations(old), current = declarations(after);
  const imports = new Set([...old.join('\n').matchAll(/\brequire\(['"]([^'"]+)['"]\)/g)].map(m=>m[1]));
  let owner = '';
  for (const [i,text] of after.entries()) {
    const start = /^(?:async\s+)?function\s+([\w$]+)\s*\(/.exec(text);
    if (start) owner = start[1];
    if (/^}/.test(text)) owner = '';
    if (owner === 'selfCheck') continue;
    const line = text.trim();
    if (prior.has(line) || /^(?:[/*'"\x60]|(?:async\s+)?function\b)/.test(line)) continue;
    const at = rel+':'+(i+1);
    for (const m of line.matchAll(/\brequire\(['"]([\w./:@-]+)['"]\)(?:\.([\w$]+)\s*\()?/g)) {
      const id = m[1];
      if (id.startsWith('.') && imports.has(id) && m[2]) existing.push({at,call:id+'#'+m[2]});
      else if (require('node:module').isBuiltin(id)) standard.push({at,call:id});
      else if (!id.startsWith('.') && imports.has(id)) dependencies.push({at,call:id});
    }
    for (const m of line.matchAll(/(?<![\w$.])([a-zA-Z_$][\w$]*)\s*\(/g)) {
      const call = m[1];
      if (current.has(call)) (previous.has(call) ? existing : added).push({at,call});
      else if (/^(?:URL|URLSearchParams|Map|Set|TextEncoder|TextDecoder|structuredClone)$/.test(call))
        platform.push({at,call});
    }
  }
  const cap = mode === 'light' ? 1 : 8;
  const evidence = {existing,standard,platform,dependencies,added};
  const choice = added.length ? 'added' : Object.keys(evidence).find(k=>evidence[k].length) || 'unknown';
  const gap = /(?:^|[；;\n])缺口[：:]([^；;\n]+)/.exec(reason)?.[1]?.trim() || '';
  const counterexample = mode === 'challenge' ? /(?:^|[；;\n])反例[：:]([^；;\n]+)/.exec(reason)?.[1]?.trim() || '' : '';
  if (choice === 'unknown') notVerified.push('改法缺少可定位的调用证据');
  if (!reason.trim() || (added.length && !gap)) notVerified.push('缺取舍依据或新增缺口');
  if (mode === 'challenge' && !counterexample) notVerified.push('较小方案的反例未提供');
  callers.sort((a,b)=>Number(b.startsWith('scripts/'))-Number(a.startsWith('scripts/')));
  return {mode,choice,reason,gap,counterexample,structure,source:'改动中的静态调用，含直接引用该件的在册路径',
    callers:callers.slice(0,mode==='light'?1:40),callerCount:callers.length,
    evidence:Object.fromEntries(Object.entries(evidence).map(([k,v])=>[k,v.slice(0,cap)])),notVerified};
}

// 测试结果来自原收口和判据刷。只有提交、跳过、无命中或只拿到理由都不能代替测试。
function implementationReceipt(plan, seal, impact, gaps = []) {
  const v = seal?.verify;
  const checks = v?.ok === false ? 'red' : v?.ok === true && v.ran > 0 ? 'passed' : 'unverified';
  const notVerified = [...plan.notVerified,...gaps];
  if (checks !== 'passed') notVerified.push('收口自证未通过或未运行');
  if (impact?.status !== 'clear') notVerified.push('影响面无完整绿据');
  return {...plan,tests:{checks,ran:v?.ran || 0,scope:'原收口自证，可能只含语法',impact:impact?.status || 'unverified'},notVerified};
}

// 只从已通过写完门的落刀块还原拟改内容，未执行刀测不能计入产品验证。
function draftImplementation({project,taskId,runId,home,steps,problems,delivery,ask=''}) {
  // 只收原任务明确给出的取舍字段，不把需求全文或自报成功灌进验收结果。
  const why=String(ask).split(/[；;\r\n]/).map(s=>s.trim()).filter(s=>/^(?:取舍|缺口|反例)[：:]\S/.test(s)).join('；');
  const files=[], notVerified=['写稿阶段，未验实际落刀、产品行为、可访问性和跨宿主表现'];
  const mode=reviewMode();
  const checks=(delivery.items || []).map(({id,exit,failCount})=>({id,exit,failCount}));
  const tests={scope:'本次稿件交付判据',checks,phase:delivery.phase,sixGreen:delivery.sixGreen===true};
  if (!checks.length || !tests.sixGreen) notVerified.push('六项未全部通过，按交付阶段分别核对');
  if (problems?.length || !steps.length) notVerified.push('未能完整拆出落刀块');
  const grouped=new Map();
  for(const step of steps) {
    if(!grouped.has(step.file)) grouped.set(step.file,[]);
    grouped.get(step.file).push(step);
  }
  if(mode==='off') notVerified.push('已关闭静态改法分析，原交付判据保留');
  else for(const [rel,changes] of grouped) {
    if (files.length>=6) {notVerified.push('其余改件未分析');break;}
    if (!/^(?:content|mobile|app|api|includes|pay)\/[\w./-]+\.(?:js|cjs)$/.test(rel)
        || path.posix.normalize(rel)!==rel || !require('./tenonrail-product-surface.cjs').isDraftProductPath(rel)) {
      notVerified.push('非适用脚本或非受理路径，未推导改法');continue;
    }
    try {
      const file=path.resolve(home,rel);
      if(path.relative(file,fs.realpathSync(file)) || !fs.statSync(file).isFile()) throw Error();
      const before=fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
      let content=before;
      for(const x of changes) {
        if(x.op!=='replace' || !x.oldText?.trim() || typeof x.newText!=='string'
            || content.split(x.oldText).length!==x.count+1) throw Error();
        content=content.split(x.oldText).join(x.newText);
      }
      const review=implementationPlan({root:home,rel,before,content,depth:mode,why});
      files.push({path:rel,...review});
      notVerified.push(...review.notVerified.map(item=>rel+' '+item));
    } catch { notVerified.push(rel+' 原文漂移或非替换块，未推导改法'); }
  }
  return {project,taskId,runId,mode,files,tests,notVerified:[...new Set(notVerified)]};
}

function reviewChecks() {
  const before = "function keep(x) { return x; }\nmodule.exports = keep;";
  const build = (depth,content,why)=>implementationPlan({rel:'scripts/entry.cjs',depth,before,content,why});
  const light = build('light',before+'\nconst a = keep(1);','复用现有入口');
  const more = before+'\nfunction ensure(x) { return keep(x); }\nconst a = ensure(1);';
  const strong = build('challenge',more,'核验调用方；缺口：现网缺少参数判断；反例：参数为空');
  const unknown = build('challenge',more,'提交成功，全部通过');
  const long='function large(x) {\n'+'  x++;\n'.repeat(160)+'  return x;\n}\n';
  const big=build('normal',long,'候选度量');
  const less=structureReview(null,'scripts/entry.cjs',long,before);
  const red = implementationReceipt(strong,{verify:{ok:true,ran:1}},{status:'red'});
  const empty = implementationReceipt(unknown,{verify:{ok:true,ran:0}},{status:'not-applicable'});
  const standard = build('normal',"const p=require('node:path');\nconst set=new Set();",'复用已有标准能力');
  return [
    ['普通候选识别新增长函数、存量增长与缩减，不假称自动拆分',
      big.structure?.state==='new' && big.structure.to.maxFn>150 && big.structure.suggestion &&
      big.notVerified.some(x=>x.includes('复核第')) && less?.state==='reduced' &&
      structureReview(null,'scripts/entry.cjs',long,long+'// note\n').state==='growing' &&
      light.structure?.state==='within' && !build('off',long).structure],
    ['轻量复用和加强新增的调用证据分开',light.choice==='existing' && light.evidence.existing[0]?.call==='keep'
      && !light.evidence.added.length && strong.choice==='added' && strong.evidence.added[0]?.at==='scripts/entry.cjs:4'
      && strong.gap==='现网缺少参数判断' && strong.counterexample==='参数为空'],
    ['自检内的调用不冒充实现复用',build('light',before+'\nfunction selfCheck() {\n  keep(1);\n}').choice==='unknown'],
    ['回执取舍不带口令',!build('challenge',more,'采用本单；缺口：token=fixture_value；反例：参数为空').reason.includes('fixture_value')],
    ['标准库与平台能力有序且各有落点',standard.choice==='standard' && standard.evidence.platform[0]?.call==='Set'],
    ['未验项、缺口及反例不由成功字样代填',empty.tests.checks==='unverified' && !unknown.gap && !unknown.counterexample
      && empty.notVerified.some(x=>x.includes('较小方案')) && red.tests.impact==='red' && red.notVerified.some(x=>x.includes('影响面'))],
    ['关闭不绕验证，异常配置回普通',implementationReceipt(build('off',more),{verify:{ok:false,ran:1}}).tests.checks==='red'
      && build('invalid',more).mode==='normal'],
  ];
}

function selfCheck() {
  const contract=preservationPlan('scripts/lib/tenonrail-kickoff-cut.cjs');
  const current=require('node:fs').readFileSync(require('node:path').resolve(__dirname,'../..',contract.file),'utf8');
  const broken=compareBehavior(contract,current,current+'\nmodule.exports.validateCutEvidence=()=>true;');
  const basis=beforeEdit(ROOT,contract.file);
  const draftChecks=['analyze','route'].map(part=>{
    const spec=preservationPlan('scripts/lib/tenonrail-draft-'+part+'.cjs');
    const src=require('node:fs').readFileSync(require('node:path').resolve(__dirname,'../..',spec.file),'utf8');
    const result=compareBehavior(spec,src,src+'\n');
    return [spec.file+' 写前保留原行为',result.status==='passed' && result.cases.every(c=>c.before)];
  });
  const cases = [
    ...draftChecks,
    ['改前取同一原件和交接，旧回放与写前结果相符',
      basis.expectSource===require('node:crypto').createHash('sha256').update(current).digest('hex') &&
      basis.handoffs.length>0 && !basis.drift.length && basis.preserved.length===broken.cases.length &&
      broken.cases.every(c=>c.before && basis.preserved.includes(c.name))],
    ['开工复核与刀测原例可重放，错误接受零断言和错提交均可识别',
      broken.status==='failed' && broken.cases.every(c=>c.before) &&
      ['wrongHead','noAssertions'].every(n=>broken.cases.some(c=>c.name===n&&!c.after))],
    ...reviewChecks(),
    ['机器件模具覆盖调用方、退役与正反例', /调用方/.test(taskFor('机器件改动'))
      && /恢复点/.test(taskFor('机器件改动')) && /同一个真实用例/.test(taskFor('机器件改动'))],
    ['反例库非空', kinds().length >= 2 && kinds().every(function (k) { return TRAPS[k].length >= 2; })],
    ['外部凭据反例含编造/pending', taskFor('外部凭据采集').indexOf('pending') >= 0 && taskFor('外部凭据采集').indexOf('编造') >= 0],
    ['任务指令含实施步骤与验收', /实施步骤/.test(taskFor('通用改动')) && /验收/.test(taskFor('通用改动'))],
    ['任务指令非闸（不拦）', /不是闸/.test(taskFor('通用改动'))],
    ['未知类型回落通用', taskFor('不存在的类型').indexOf('先动手再靠检查兜') >= 0],
  ];
  const ok = cases.every(function (c) { return c[1]; });
  console.log(ok ? '改动任务模具自检全绿'
    : '改动任务模具自检红：' + cases.filter(function (c) { return !c[1]; }).map(function (c) { return c[0]; }).join('、'));
  return ok;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) process.exit(selfCheck() ? 0 : 1);
  if (argv.indexOf('--kinds') >= 0) { console.log(kinds().join('、')); return 0; }
  const kf = argv.filter(function (a) { return a.indexOf('--for=') === 0; })[0];
  console.log(taskFor(kf ? kf.slice('--for='.length) : '通用改动'));
  return 0;
}
if (require.main === module) process.exit(main());
module.exports = { taskFor, kinds, selfCheck, TRAPS, beforeEdit, preservationPlan, compareBehavior, implementationPlan, implementationReceipt, reviewChecks, reviewMode, draftImplementation };
