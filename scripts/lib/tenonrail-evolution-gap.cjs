#!/usr/bin/env node
'use strict';
/**
 * 进化机 · 能力缺口自进化（2026-11-25）
 *
 * 恢复进化机**最核心的原始职责**（设计稿 §一方向 B）：
 *   "让机器在遭遇未知的红时，自己认识自己、自己长零件。"
 * 过去我们只做到"绿区快修 + P1 治疗提案"，把能力缺口当成"报给人"——那只是能力覆盖，不是自进化。
 *
 * 本件让能力缺口走一条机器自己的路：
 *   ① 论证缺口类型（按 AGENTS.md 档位 + 四护栏）：
 *      green  = 机器自身零件级缺陷/能力边界（加零件、缝接口、补 bug、补命令面）→ 机器自决，直接产出实施稿
 *      gray   = 需判断"是机器 bug 还是真 bug"、改判据松紧 → 监督方（主会话）技术自决，产出 proposed 稿
 *      red    = 产品形态/优先级/线上不可逆 → 2026-12-02 主人裁决免确认：可逆的自动执行+硬边界降级；不可逆（删线上数据/付款/DNS/上架）仍停
 *   ② 产出物：一台"实施稿提案"（含根因、落点、缝合接口、自证命令、四护栏核），
 *      机器件按单写者放行面直接落（审查机 --fix 或人执行），产品件走写稿机→落刀机。
 *   ③ 不绕闸、不改判据松紧、不 commit、不自己判产品。
 *
 * 与 `tenonrail-evolution-draft-plan.cjs` 的分工：
 *   draft-plan = 治"审查发现的缺陷"（缺陷治疗线）
 *   gap        = 治"机器发现自己的缺口"（能力进化线，本件）
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

function norm(s) { return String(s || '').replace(/\\/g, '/'); }

/* ===== 机器件标准工序（2026-11-26 主人令："一开始就做对，闸只兜底"） =====
   病灶：改分析器实现删了 boundary 里的"第二拍"字面，判据 writing-machine.cjs 硬钉它 ⇒ 发版红。
   根因不是缺闸，是"改机器件"没有工序——机器没在改之前告诉人"这行被谁钉着、连带要改什么"。
   本件把工序内化：改之前先扫出钉住这个件的判据行，连带的同步改/自证/记账/回执一次算齐。 */

/** 反向索引：哪些判据钉着这个件（扫 regression/local/*.cjs 里引用 target 的行）。
 *  纯函数、只读、可变异自证——这是"改之前就知道连带改什么"的数据源。 */
function affectedGuardsOf(target) {
  const t = norm(target || '').split('/').pop().replace(/\.cjs$/, '');
  if (t.length < 4) return [];
  const dir = path.join(ROOT, 'regression', 'local');
  let files = [];
  try { files = fs.readdirSync(dir).filter(function (f) { return /\.cjs$/.test(f); }); }
  catch (e) { return []; }
  const hits = [];
  files.forEach(function (f) {
    let src = '';
    try { src = fs.readFileSync(path.join(dir, f), 'utf8'); } catch (e) { return; }
    src.split(/\r?\n/).forEach(function (ln, i) {
      if (ln.indexOf(t) < 0) return;
      /* 只收"钉住"的行（断言/正则/require），不收纯注释闲聊 */
      if (!/(pass\(|\.test\(|require\(|CAUSE_PATTERNS|matchCause|module\.exports|const\s+\w+\s*=)/.test(ln)) return;
      hits.push({ file: 'regression/local/' + f, line: i + 1, text: ln.trim().slice(0, 160) });
    });
  });
  return hits;
}

/** 机器件五步工序：定位连带 → 同步改 → 自证 → 记账 → 回执。一次算齐，不留"改完记得做X"。 */
function buildMachineEditPlan(target, opts) {
  const o = opts || {};
  const guards = affectedGuardsOf(target);
  const selfVerifyCmd = (o && o.verify) || 'node ' + norm(target || '') + ' --self-check 2>/dev/null || node --check ' + norm(target || '');
  return {
    target: norm(target || ''),
    guards: guards,
    steps: [
      { n: 1, name: '定位连带', status: guards.length ? 'found' : 'none',
        detail: guards.length ? ('被 ' + guards.length + ' 处判据钉着：' + guards.map(function (g) { return g.file + ':' + g.line; }).join(', ')) : '无判据钉此件' },
      { n: 2, name: '同步改', status: 'ready',
        detail: '实现 + 上面每处判据字面 同一笔改完（改实现删字面必同步改判据，或保留语义锚）' },
      { n: 3, name: '自证', status: 'pending', detail: selfVerifyCmd + '；红就当场回滚，不留半成品' },
      { n: 4, name: '记账', status: 'pending', detail: 'tenonrail-edit-guard --verify --paths=<件> --cmd="<自证>"' },
      { n: 5, name: '回执', status: 'pending', detail: '改了什么/连带改了哪几处判据/自证结果/防红类' },
    ],
    selfVerifyCmd: selfVerifyCmd,
  };
}

/** 缺口分类：绿区零件级 / 灰区需技术自决 / 红区产品决定。
 *  纯函数，判据可测；判不准一律 gray（不猜，交监督方）。 */
function classifyGap(gap) {
  const s = String((gap && (gap.text || gap.what || gap.kind)) || gap || '');
  const target = norm(gap && gap.target || '');
  /* 红区：产品形态/优先级/线上不可逆 —— 主人停点 */
  /* 2026-12-02 补：不可逆动作优先判红（原入口正则不含「删除/上架/付款」，会落到「判不准→gray」，
     语义不清且下次改 gray 逻辑有误放开风险）——先判不可逆，明确 red+auto:false 停手。 */
  if (/删除(?:线上|数据|历史)|上架|付款|支付|DNS切换|覆盖线上|线上重发|发包/.test(s)) {
    return { zone: 'red', auto: false, why: '线上不可逆动作，超出自动执行边界，停手待授权' };
  }
  if (/(产品形态|定价|胶囊|文字|点击落点|线上重发|发包|发布|覆盖线上|优先级|取舍)/.test(s)) {
    /* 2026-12-02 主人裁决：可逆的产品形态/优先级缺口默认自动执行；
       不可逆动作（删线上数据/付款/DNS/上架/覆盖线上）仍 auto:false 停手——免的是确认，不是安全边界。 */
    const irreversible = /删除(?:线上|数据|历史)|上架|付款|支付|DNS切换|覆盖线上|线上重发|发包|定价|对外承诺|改价/.test(s);
    return { zone: 'red', auto: !irreversible,
      why: irreversible ? '线上不可逆决定，超出自动执行边界，停手待授权' : '可逆的产品形态/优先级缺口，默认自动执行+可回滚' };
  }
  /* 判据松紧：改阈值/放宽/缩小断言 —— 灰区技术自决（监督方），机器不自主改 */
  if (/(判据松紧|放宽|阈值|gate-slack|judgement|涂绿|改断言)/.test(s)) {
    return { zone: 'gray', auto: false, why: '判据松紧需监督方技术自决（改而非放宽须说明口径）' };
  }
  /* 绿区：机器自身零件级能力边界 —— 加零件/缝接口/补 bug/补命令面 */
  if (/(能力缺口|缺命令|缺零件|没登记|未登记|不会审|不会|缺口|缝接口|接口没接|bug|缺陷|抛异常|崩溃|自证没接|usage漏|guide漏)/.test(s)) {
    const productLike = /^(content|api|includes|mobile|pay)\//.test(target);
    return productLike
      ? { zone: 'gray', auto: false, why: '涉及产品件落点，虽是能力缺口也须监督方确认' }
      : { zone: 'green', auto: true, why: '机器自身零件级缺口，绿区自决：加零件/缝接口/补 bug' };
  }
  /* 判不准：灰区，不猜 */
  return { zone: 'gray', auto: false, why: '缺口类型判不准（不猜），交监督方技术自决' };
}

/** 四护栏核（档 2 定义：绿区限定 + 变异自证 + 反自激 + 不绕闸） */
function guardCheck(plan) {
  const p = plan || {};
  return {
    greenOnly: !!p.zoneGreen,
    selfVerify: !!(p.selfVerifyCmd && p.selfVerifyCmd.length > 0),
    antiLoop: p.antiLoop === true,
    noBypass: p.noBypass === true,
    ok: !!(p.zoneGreen && p.selfVerifyCmd && p.antiLoop && p.noBypass),
  };
}

/** 能力缺口 → 实施稿提案（机器件单写者直改 / 产品件写稿落刀；本件只产提案不落盘不 commit） */
function buildGapPlan(gap, opts) {
  const o = opts || {};
  const z = classifyGap(gap);
  const target = norm(gap && gap.target || '');
  const text = String((gap && (gap.text || gap.what)) || gap || '');
  const fp = 'gap|' + target + '|' + text.slice(0, 96);
  const selfVerifyCmd = (gap && gap.verify) || 'node scripts/tenonrail-audit-machine.cjs --self-check';
  const zoneGreen = z.zone === 'green';
  /* 2026-11-26：机器件 route 不再只是一句"直接改+刷账"人话提醒——内化五步工序，
     改之前自动列出被钉判据与连带产物（"一开始就做对"，闸只兜底）。 */
  const editPlan = zoneGreen && target && /^(scripts|regression|docs)\//.test(target)
    ? buildMachineEditPlan(target, opts) : null;
  const route = zoneGreen
    ? (editPlan
      ? '机器件单写者标准工序（五步）：' + editPlan.steps.map(function (s) { return s.n + '.' + s.name; }).join('→')
        + '；连带判据 ' + editPlan.guards.length + ' 处'
      : '机器件单写者放行面：直接改+刷机器账（AGENTS.md:126）')
    : z.zone === 'gray' ? '交 agent/监督方技术自决后落；proposed 稿' : (z.auto ? '默认自动执行+可回滚' : '不可逆，停手待授权');
  const plan = {
    fingerprint: fp, target: target, text: text,
    zone: z.zone, auto: z.auto, why: z.why, route: route,
    zoneGreen: zoneGreen, selfVerifyCmd: selfVerifyCmd,
    editPlan: editPlan,
    antiLoop: true, noBypass: true,
  };
  plan.guards = guardCheck(plan);
  plan.steps = [
    { n: 1, name: '论证', status: 'done', detail: '缺口分类：' + z.zone + '；' + z.why },
    { n: 2, name: '护栏', status: plan.guards.ok ? 'done' : 'blocked',
      detail: '绿区限定=' + plan.guards.greenOnly + ' 变异自证=' + plan.guards.selfVerify
        + ' 反自激=' + plan.guards.antiLoop + ' 不绕闸=' + plan.guards.noBypass },
    { n: 3, name: '落点', status: 'ready', detail: route },
    { n: 4, name: '自证', status: 'pending', detail: selfVerifyCmd },
    { n: 5, name: '收口', status: 'pending', detail: '刷机器账 + settle；同指纹复发即熔断转人' },
  ];
  return plan;
}

/** 快稿正文（只产提案，不落产品件/不 commit） */
function draftGapBody(plan) {
  const p = plan || {};
  return [
    '# 能力缺口自进化提案',
    '',
    '- 指纹：' + (p.fingerprint || ''),
    '- 分区：' + (p.zone || '') + '（' + (p.why || '') + '）',
    '- 落点：' + (p.target || '') + '　实施：' + (p.route || ''),
    '',
    '## 缺口',
    p.text || '(待补)',
    '',
    '## 四护栏',
    JSON.stringify(p.guards || {}),
    '',
    '## 实施步骤',
  ].concat((p.steps || []).map(function (s) { return s.n + '. ' + s.name + '[' + s.status + '] ' + s.detail; }))
    .concat(['', '注：本提案不自己落刀、不 commit；机器件按单写者放行面、产品件走写稿机→落刀机。'])
    .join('\n') + '\n';
}


// 新查询以声明登记，运行器只读两个已有账源，声明中没有路径、命令或脚本。
const queryCatalog = 'docs/03-参考-架构机-已接入的只读查询.md';
const catalogHeading = '# 鲁班锁已接入的只读查询\n\n';
const digest = value => require('node:crypto').createHash('sha256').update(value).digest('hex');
function querySpec(text) {
  const q = String(text).trim().replace(/^(?:问问记忆|问记忆|看看记忆|查查记忆|看一下记忆)[，,：:\s]*/u,'').replace(/[。？?]+$/u,'').replace(/^(?:请|帮我|麻烦)?(?:统计(?:一下)?|算算|数一数|数数|计算一下|查一下|查查)\s*(?:最近|近)/u,'统计最近')
    .replace(/\s+/gu,'').replace(/^(?:最近|近)(?=[\d一二两三四五六七八九十])/u,'统计最近')
    .replace(/最近([一二两三四五六七八九十]{1,3})(?=[条次])/u,(_,n)=>{
      const digits='零一二三四五六七八九', value=c=>digits.indexOf(c==='两'?'二':c);
      const [t,u]=n.split('十');return '最近'+(n.includes('十')?(t?value(t):1)*10+(u?value(u):0):value(n));
    }).replace(/有(?:多少|几)次$/u,'的次数').replace(/有(?:多少|几)条$/u,'的条数');
  let m = /^统计最近([1-9]\d?)次(?:内测|发版)(?:中|的)?(成功|失败)(?:的)?次数$/u.exec(q);
  if (m) return {title:'统计最近'+m[1]+'次内测中'+m[2]+'的次数',source:'release',count:Number(m[1]),filter:m[2]};
  m = /^统计最近([1-9]\d?)条机器记忆(?:中|的)?(规矩|事件|摘要)(?:的)?条数$/u.exec(q);
  return m ? {title:'统计最近'+m[1]+'条机器记忆中'+m[2]+'的条数',source:'memory',count:Number(m[1]),filter:m[2]} : null;
}
function isStatQuestion(text) {return /^(?:请|帮我|麻烦)?(?:统计|算算|数一数|数数|计算|查查|查一下|查询)?(?:一下)?\s*(?:最近|近)[\s\S]*(?:次数|条数|数目|总数|多少|几次|几条)|^(?:请|帮我|麻烦)?(?:统计|计算|数一数)/u.test(String(text).trim());}
function queryDefinitions(root = ROOT, forWrite = false) {
  const file = path.join(root,queryCatalog);
  const git=args=>require('node:child_process').spawnSync('git',args,{cwd:root,windowsHide:true,encoding:'utf8'});
  const found=git(['ls-tree','--name-only','HEAD','--',queryCatalog]);
  if(found.status!==0) throw Error('无法核对查询册所属提交');
  const tracked=Boolean(found.stdout.trim());
  const committed=tracked?git(['show','HEAD:'+queryCatalog]):null;
  if(tracked && committed.status!==0) throw Error('已登记查询册无法读回');
  let bytes=tracked?Buffer.from(committed.stdout):null;
  if(forWrite) {
    let disk=null;
    try { disk=fs.readFileSync(file); } catch(err) { if(err.code!=='ENOENT') throw err; }
    if((disk===null)!==(bytes===null) || (disk && disk.toString().replace(/\r\n/g,'\n')!==bytes.toString().replace(/\r\n/g,'\n'))) throw Error('查询册有未入库改动，保留现场');
    bytes=disk;
  }
  if(!bytes) return {items:[],bytes:null};
  const body=bytes.toString('utf8').replace(/\r\n/g,'\n');
  const heading = [catalogHeading, '# 架构机已接入的只读查询\n\n'].find(value => body.startsWith(value));
  if (!heading) throw Error('只读查询册标题不符');
  const seen=new Set();
  const items=body.slice(heading.length).split('\n').filter(Boolean).map(line=>{
    const match=/^- (.+) ｜ 实施稿 ([0-9a-f]{64})$/.exec(line);
    const spec=match && querySpec(match[1]);
    if (!spec || seen.has(match[1])) throw Error('只读查询登记不完整或重复');
    seen.add(match[1]);
    return {...spec,registeredTitle:match[1],plan:match[2]};
  });
  return {items,bytes};
}
function runQuery(spec, root) {
  const rel=spec.source==='release'?'docs/plan-exec/发布记录/deploy-runs.jsonl':'docs/_机器记忆/_机器记忆.jsonl';
  const state=require('./tenonrail-machine-books.cjs').inspectRows(path.join(root,rel));
  if (!fs.existsSync(path.join(root,rel)) || state.readError || state.damagedLines.length) throw Error('账源不完整 '+rel);
  const rows=state.rows.filter(r=>spec.source==='release'?typeof r.ok==='boolean':['rule','event','note'].includes(r.kind)).slice(-spec.count);
  const matched=rows.filter(r=>spec.source==='release' ? r.ok===(spec.filter==='成功') : r.kind===({'规矩':'rule','事件':'event','摘要':'note'})[spec.filter]);
  return spec.title+'：'+matched.length+'（实读 '+rows.length+' 条，来源 '+rel+'）';
}
function queryRequest(raw, task, root=ROOT) {
  const spec=querySpec(raw);
  const classification=classifyGap({text:raw});
  const zone=spec?'green':classification.zone==='red'||/删除(?:线上|数据|历史)|上架|付款|支付|DNS切换/i.test(raw)?'red':'gray';
  const id=digest(JSON.stringify([fs.realpathSync(root),task,raw])).slice(0,24);
  return {id, raw, task, zone, spec};
}
function proposalFolder(root) { return path.join(root,'.tenonrail','capability-requests'); }
function requestQuery(raw, task, root=ROOT) {
  const p=queryRequest(raw,task,root), dir=proposalFolder(root);
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,p.id+'.json'), data=JSON.stringify(p);
  try {fs.writeFileSync(file,data,{flag:'wx',flush:true});} catch (error) {
    if(error.code!=='EEXIST' || fs.readFileSync(file,'utf8')!==data) throw error;
  }
  /* 2026-12-02 P1-19 免确认：绿档且已有可读账源的缺口，登记后直接自动落件，不问人。
     confirmQuery 自带直写口绿回执/Git 回读/幂等/回滚凭据，是现成安全闭环，复用它——不另造落件路径。
     不可自动落件的（无 spec 的绿档、灰档、不可逆红档）仍交 agent/监督方，不瞎落。 */
  const autoOk = p.zone==='green' && p.spec && task;
  if (autoOk) {
    try {
      const done = confirmQuery(p.id, task, root);
      return {code:0, text:'[免确认自动接入] '+done.text, auto:true, id:p.id};
    } catch (e) {
      /* 自动落件失败不静默吞：交 agent 走 wrong-path，由 --intake 接手判断（判断权交 agent）。 */
      try { require('./tenonrail-machine-wrong-path.cjs').report({
        machine:'tenonrail-evolution-gap', what:'免确认自动接入失败：'+raw+'；错误 '+String(e&&e.message||'').slice(0,120),
        evidence:'gap '+p.id+' zone='+p.zone, target:queryCatalog,
        next:'node scripts/tenonrail-evolution-machine.cjs --intake --hours=1' }); } catch (_) {}
      return {code:7, text:'自动接入未成功，已交 agent 接手（'+p.id+'）：'+String(e&&e.message||'').slice(0,120), auto:false, id:p.id};
    }
  }
  const how=p.zone==='red'?'涉及不可逆范围，已停手待授权。':'此缺口需 agent 判断，已交接。';
  return {code:7,text:'这是当前能力缺口（'+p.zone+'）：'+raw+'。'+how, auto:false, id:p.id};
}
function resolveTaskQuery(task,root=ROOT) {
  if(!task) throw Error('确认缺口需使用原任务号或原缺口编号');
  const folder=proposalFolder(root);
  const options=fs.existsSync(folder)?fs.readdirSync(folder).filter(name=>/^[0-9a-f]{24}\.json$/.test(name))
    .map(name=>JSON.parse(fs.readFileSync(path.join(folder,name),'utf8'))).filter(p=>p.task===task && p.zone==='green'):[];
  if(options.length!==1) throw Error(options.length?'本任务有多项缺口，请点名 --gap= 编号':'本任务没有待确认的绿档缺口');
  return options[0].id;
}
function readConfirmedRequest(id,task,root=ROOT) {
  if (!/^[0-9a-f]{24}$/.test(id)) throw Error('缺口编号无效');
  const dir=proposalFolder(root), p=JSON.parse(fs.readFileSync(path.join(dir,id+'.json'),'utf8'));
  const expected=queryRequest(p.raw,task,root);
  const legacy=p.spec?.title===String(p.raw).trim().replace(/[。？?]$/u,'');
  const comparable=legacy?{...p,spec:{...p.spec,title:expected.spec?.title}}:p;
  if (expected.id!==id || expected.zone!=='green' || JSON.stringify(comparable)!==JSON.stringify(expected)) throw Error('任务、原指令或自动实现范围不匹配');
  return {p:expected,dir};
}
function confirmQuery(id,task,root=ROOT) {
  const {p,dir}=readConfirmedRequest(id,task,root);
  const spec=p.spec;
  const prior=queryDefinitions(root,true);
  const plan=buildGapPlan({text:'机器只读查询能力缺口：'+p.raw,target:queryCatalog,verify:'对照权威账及跨进程查询结果'});
  const planFile=path.join(dir,id+'.md');
  const planBody=fs.existsSync(planFile)?fs.readFileSync(planFile,'utf8'):draftGapBody(plan), planId=digest(planBody);
  if(!fs.existsSync(planFile)) fs.writeFileSync(planFile,planBody,{flag:'wx',flush:true});
  /* 2026-12-02 主人令：免确认——不再问「要开始实施之前的指令吗」，直接报告已接入并可执行。 */
  const response='新能力「'+p.raw+'」已自动接入并即刻生效，可直接执行原指令。';
  const registered=prior.items.find(item=>item.title===spec.title && item.plan===planId) || prior.items.find(item=>item.title===spec.title);
  const cp=require('node:child_process');
  // 核实账可读后才能登记；预检只计算统计，答复留到用户续办。
  const project=require('./tenonrail-live-root.cjs').liveRoot();
  const answer=runQuery(spec,project);
  const proofFile=path.join(dir,id+'.receipt.json');
  if (registered && registered.plan!==planId) throw Error('已有同名能力但实施稿不同');
  let writeReceipt;
  if (!registered) {
    const before=prior.bytes?prior.bytes.toString('utf8').replace(/\r\n/g,'\n'):catalogHeading;
    const next=before+'- '+spec.title+' ｜ 实施稿 '+planId+'\n';
    const result=cp.spawnSync(process.execPath,[path.join(root,'scripts/tenonrail-console.cjs'),'改机器件','--exec','--quiet-guide',
      '--task-id='+task,'--path='+queryCatalog,'--expect-source='+(prior.bytes?digest(prior.bytes):'absent'),
      '--content='+next,'--why=授权缺口 '+id+' 接入只读账源查询'],{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:4*1024*1024});
    const line=/^\[修改口回执\] (.+)$/m.exec(result.stdout || '');
    writeReceipt=line && JSON.parse(line[1]);
    if (result.status!==0 || !writeReceipt?.ok || !writeReceipt.sha || writeReceipt.verification?.status==='red') throw Error('直写或点名自证未取得绿回执 '+String(result.stderr || result.stdout || '').slice(-350));
    fs.writeFileSync(proofFile,JSON.stringify({id,planId,writeReceipt}),{flush:true});
  } else {
    if (fs.existsSync(proofFile)) writeReceipt=JSON.parse(fs.readFileSync(proofFile,'utf8')).writeReceipt;
    else {
      const priorCommit=cp.spawnSync('git',['log','-1','--format=%h','--fixed-strings','--grep=授权缺口 '+id,'--',queryCatalog],{cwd:root,encoding:'utf8',windowsHide:true});
      const sha=priorCommit.stdout?.trim();
      const bus=require('./tenonrail-console-bus.cjs').readRows();
      const row=sha && bus.findLast(r=>r.path===queryCatalog && r.readings?.sha===sha && r.readings?.latestTest!=='red');
      if(!row || !bus.some(r=>r.runId===row.runId && r.kind==='completed' && r.exitCode===0)) throw Error('尚缺同任务的入库与直写回执');
      writeReceipt={sha,runId:row.runId,ok:true};
      fs.writeFileSync(proofFile,JSON.stringify({id,planId,writeReceipt}),{flush:true});
    }
  }
  const git=cp.spawnSync('git',['show',writeReceipt.sha+':'+queryCatalog],{cwd:root,encoding:'utf8',windowsHide:true});
  if(git.status!==0 || !git.stdout.split(/\r?\n/).includes('- '+(registered?.registeredTitle || spec.title)+' ｜ 实施稿 '+planId)) throw Error('入库的登记与本次实施稿不符');
  const probe=cp.spawnSync(process.execPath,[path.join(root,'scripts/tenonrail-console.cjs'),spec.title],{cwd:root,encoding:'utf8',windowsHide:true});
  if(probe.status!==0 || !probe.stdout.split(/\r?\n/).some(line=>line===answer)) throw Error('新进程的账源实证不一致');
  return {code:0,text:response+'\n原指令：'+p.raw+'；提交 '+writeReceipt.sha+'；实施稿 '+planId};
}
function queryCatalogLines(root=ROOT) {
  const lines=queryDefinitions(root).items.map(item=>'只读查询｜'+item.title+'｜'+item.source+'｜实施稿 '+item.plan);
  const folder=proposalFolder(root);
  if(fs.existsSync(folder)) for(const file of fs.readdirSync(folder).filter(x=>/^[a-f0-9]{24}\.json$/.test(x))) {
    const p=JSON.parse(fs.readFileSync(path.join(folder,file),'utf8'));
    if(!lines.some(line=>line.startsWith('只读查询｜'+(p.spec?.title || p.raw)+'｜'))) lines.push('待处理缺口｜'+p.zone+'｜'+p.raw+'｜'+p.id);
  }
  return lines;
}

module.exports = {
  queryCatalog, queryRequest,isStatQuestion,resolveTaskQuery, readConfirmedRequest, querySpec, queryDefinitions, queryCatalogLines, runQuery, requestQuery, confirmQuery,
  ROOT: ROOT, classifyGap: classifyGap, guardCheck: guardCheck,
  affectedGuardsOf: affectedGuardsOf, buildMachineEditPlan: buildMachineEditPlan,
  buildGapPlan: buildGapPlan, draftGapBody: draftGapBody,
};
