#!/usr/bin/env node
'use strict';
/**
 * 中控台（2026-11-29 主人令）：鲁班锁唯一对外入口——自然语言进、结构化回执出。
 *
 * 一期（本版）：L1 输入 → L2 路由 → L3 派发 → L5 回执，派发即入账。
 * 二期：内部跨进程调用经 console-bus 收编；三期：硬化减闸；
 * 四期：去口令+闸门自闭环（红分流自修）；五期：测试机验证。
 *
 * 铁律（写进代码，不靠自觉）：
 *   ① 用户原话原样留存（tenonrail-intent-map 反自作主张）——派发账 input 存原话全文
 *   ② 长活只回 launched（后台起 + runId + 当轮收尾），绝不等待
 *   ③ 升号/选轨道机器自判（release-auto），不问人
 *   ④ 歧义宁问不猜；只有方向取舍（A/B）才问，且开头一次
 *
 * 用法：
 *   node scripts/tenonrail-console.cjs "<自然语言>"         路由并执行（短活）/后台起（长活）
 *   node scripts/tenonrail-console.cjs "<话>" --dry         只路由不执行
 *   node scripts/tenonrail-console.cjs --list-intents       列能力族
 *   node scripts/tenonrail-console.cjs --task-id=<id> --task-show [--task-mode=<模式> --task-target=<路径> --task-policy=<策略.json>]
 *   同窗交接在上式加 --task-switch-from=<new或前一契约id> [--task-concurrency=1]，结束用 --task-close=<当前契约id>。项目宿主契约加 --task-project（仅按接管登记取根）
 *   node scripts/tenonrail-console.cjs 改机器件 --exec --task-id=<任务> --band=compact ...  保留原文，失败全文返回
 *   node scripts/tenonrail-console.cjs --status [runId]     查派发账/某次回执
 *   node scripts/tenonrail-console.cjs --self-check         自检
 * 退出码：0 绿 / 3 红（正常）/ 7 需人拍板 / 2 用法错 / 1 工具坏。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const INTENTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'manifests', 'console-intents.json'), 'utf8'));
/* 二期：派发/入账单一实现迁到 console-bus（幂等 + 原话入账 + 长活 planned） */
const BUS = require('./lib/tenonrail-console-bus.cjs');
const BOOK = BUS.BOOK;
// 只读查询与 --status 同属中控本身，无派发、签令牌或写账权限。
const memoryLookup = { id: 'ask', title: '问记忆', say: ['问记忆'], machine: 'lib/tenonrail-machine-memory', long: false };


function hash(s) { return require('crypto').createHash('sha1').update(String(s)).digest('hex').slice(0, 12); }

/** L1+L2：原话 → 命中的能力族（宁问不猜） */
const RELEASE_COMMANDS = new Map([
  ['发版', '发版'], ['升号发版', '升号发版'], ['打壳发版', '打壳发版'],
  ['交付商店包', '打壳发版'], ['商店包发版', '打壳发版'],
  ['热更发版', '热更发版'], ['热更', '热更发版'], ['核对发版', '核对发版'],
  ['补齐本轮发版', '补齐本轮发版'], ['回滚发版', '回滚发版'], ['进度', '进度'], ['先不要部署', '先不要部署'],
]);

function releaseCommand(input, args) {
  const words = args.length && /^--(?:from|run)=/.test(args[0]) ? [input, ...args] : args;
  const requested = (words.length ? words.join(' ') : input).trim();
  if (/^回滚发版 --from=\d{1,16}$/.test(requested)) return requested;
  if (/^补齐本轮发版 --run=\d{4}-\d{2}-\d{2}T[\d-]+Z-\d+$/.test(requested)) return requested;
  if (requested === '回滚发版' || requested === '补齐本轮发版') return '';
  return RELEASE_COMMANDS.get(requested) || '';
}

// 只认本次点名的原件，不采信候选、外带摘要或自报调用方。预演不签发写权。
function previewMachineSource(args) {
  const targets=args.filter(a=>a.startsWith('--path='));
  if(!targets.length)return;
  if(targets.length!==1)return {notVerified:['未指定唯一原件']};
  const rel=targets[0].slice(7).replace(/\\/g,'/');
  try {
    return require('./lib/tenonrail-change-mold.cjs').beforeEdit(ROOT,rel);
  } catch {
    return {notVerified:['原件不可核实或行为回放未完成']};
  }
}

// 已选项目只允许复核，不允许用发版参数切换。先拒绝坏指令，再写派发账。
// 写者重投只保证命令参数保留。强度只影响静态取证详略，不能控制安全、写入或测试。
function implementationMode(intent,args) {
  const values=args.filter(a=>/^--implementation-review(?:=|$)/.test(a));
  if (!values.length) return '';
  if (!['draft','machine'].includes(intent) || values.length!==1
      || !/^--implementation-review=(light|normal|challenge|off)$/.test(values[0])) return null;
  return values[0].split('=')[1];
}

function releaseTask(action,current) {
  if (current || !['发版','升号发版','打壳发版','热更发版'].includes(action)) return current;
  return 'release-'+require('node:crypto').randomUUID();
}

function checkedRelease(input,args,selected) {
  const claimed=args.filter(a=>a.startsWith('--project='));
  if(claimed.length && (!selected || claimed.length!==1 || claimed[0]!=='--project='+selected)) return null;
  const rest=args.filter(a=>!a.startsWith('--project='));
  // 仅“发版”是接受子命令的通用入口。明确的轨道或只读动作不得被后一个位置参数替换。
  if (rest.length && input!=='发版'
      && !(rest.length===1 && ((input==='回滚发版' && rest[0].startsWith('--from='))
        || (input==='补齐本轮发版' && rest[0].startsWith('--run='))))) return null;
  const action=releaseCommand(input,rest);
  return action ? {action,args:rest,claim:claimed[0]} : null;
}

// 写稿的实证只读本派发、同任务的已验交付凭据。旧稿、未交付或未出示原件一律保留缺证。
function reviewDraftReceipt({project,taskId,runId,plan,code}, reader) {
  if(!code && project && taskId && runId && /^docs\/wip\/_drafts\/[^/\\:]+\.md$/.test(plan || '')) {
    try {
      const current=(reader || require('./lib/tenonrail-deliver-receipt.cjs').verify)(plan);
      const review=current.receipt?.implementation;
      if(current.ok && current.receipt.plan===plan && review?.runId===runId && review.project===project
          && review.taskId===taskId && review.tests && Array.isArray(review.notVerified)) return review;
    } catch { /* 读不到交付凭据不能盖绿 */ }
  }
  return {mode:require('./lib/tenonrail-change-mold.cjs').reviewMode(),notVerified:['当前派发未取得可核对的写稿交付和产品测试凭据']};
}

// receipts 已按本次项目、任务、派发过滤。待复审不能结束任务，也不能触发撤稿修机。
function reviewHandoff(receipts,stage,code,plan,read=readReviewSource) {
  const ask=stage==='ask';
  if (!(ask ? code===3 : stage==='fill' ? [1,3].includes(code) : stage==='deliver' && code===1) ||
      !/^docs\/wip\/_drafts\/[^/\\]+\.md$/.test(plan)) return null;
  const rows=receipts.filter(x=>x.kind===(ask?'draft-accepted':'draft-review-pending'));
  const r=rows[0], pending=r?.reviewPending;
  if (rows.length!==1 || !pending || r.plan!==plan || r.delivered!==false || r.waitingLiteral ||
      !r.project || !r.taskId || (!ask && r.stage!==stage)) return null;
  try {
    const current=read(plan,{project:r.project,taskId:r.taskId});
    if (current?.checked===true && current.ok===false && current.missing?.length===1 &&
        current.review?.needsReview===true && current.review.ok===false && current.review.findings?.length===1 &&
        [pending.identity,pending.version,pending.sha256].every(x=>/^[a-f0-9]{64}$/.test(x)) &&
        current.sha256===pending.sha256 && current.version===pending.version && current.review.version===pending.version &&
        current.review.identity===pending.identity)
      return {pause:'待独立复审，保留原稿，尚未交付 '+pending.identity,skipFault:true};
  } catch { /* 断链仍按交付失败处理 */ }
  return null;
}
function readReviewSource(plan,scope) {
  return require('./tenonrail-intent-map.cjs').assess(fs.readFileSync(path.join(ROOT,plan),'utf8'),scope,plan);
}

// 只从本次派发的记录判断未起稿原因。显示文案不参与是否交进化机的判断。
function draftHandoff(receipts,accepted,plan,env) {
  if(accepted)return {pause:accepted.waitingLiteral && !accepted.delivered?'原稿已受理，待补目标字面':''};
  if(receipts.some(x=>x.kind==='draft-needs-evidence'))
    return {pause:'待排障定位唯一产品原文',skipFault:true};
  if(!plan && !env.TENONRAIL_ASK_PLAN && receipts.some(x=>x.kind==='draft-declined')) {
    const pause=require('./lib/tenonrail-draft-ask.cjs').declineReason(receipts,env.TENONRAIL_INTENT_VERSION);
    if(pause)return {pause,skipFault:true};
  }
  return {pause:''};
}

function route(text) {
  const raw = String(text || '');
  if (questionOf(raw)) return {verdict:'hit', intent:memoryLookup, raw};
  const names = require('./lib/tenonrail-true-name.cjs');
  const trimmed = raw.trim();
  /* 2026-12-06 主人令：发版/写稿这类有副作用的意图不能子串匹配——
     只有整句恰好等于一个口令（或"口令 + 位置参数"的首词）才是明确口令、可直接执行；
     其余含口令字样的自然语言必须分析真实含义（全账检索/问句），绝不无脑发版。 */
  const exactHits = INTENTS.intents.filter(function (it) {
    return (it.id === 'release' && RELEASE_COMMANDS.has(trimmed))
      || it.say.some(function (w) { return trimmed === w || (it.id === 'ask' && trimmed.startsWith(w + ' ')); });
  });
  for (const intent of exactHits.length ? exactHits : INTENTS.intents) names.intentName(intent);
  if (exactHits.length === 1) return { verdict: 'hit', intent: exactHits[0], raw: raw };
  if (exactHits.length > 1) return { verdict: 'ask', raw: raw, candidates: exactHits.map(function (h) { return h.id + ':' + h.title; }) };
  /* 子串只用来给"多义"提示，不返回可执行 hit——调用方对 ask/unknown 都走分析，不直接发版 */
  const fuzzy = INTENTS.intents.filter(function (it) {
    return it.say.some(function (w) { return w.length >= 2 && raw.indexOf(w) >= 0; });
  });
  if (fuzzy.length > 1) return { verdict: 'ask', raw: raw, candidates: fuzzy.map(function (h) { return h.id + ':' + h.title; }) };
  return { verdict: 'unknown', raw: raw, candidates: INTENTS.intents.map(function (h) { return h.id + ':' + h.title; }) };
}

function routeCommand(words) {
  const first = words[0];
  const exact = RELEASE_COMMANDS.has(first)
    || INTENTS.intents.some(intent => intent.say.includes(first));
  // 显式意图后的稿路径等位置参数属于被调机器，不参与中控台分诊。
  return route(exact ? first : words.join(' '));
}

const record = BUS.record;
const readRows = BUS.readRows;

/** L3 派发：走 console-bus（幂等 + 入账），短活指路、长活 planned 不假装已起 */
function showBaseline(label,view) {
  if (!view) return;
  const title='[目标基线·'+label+'] ';
  if (view.state==='unverified') return console.error(title+'未验 '+view.reason);
  const items=(view.changed||[]).map(item=>item.file+(item.owner==='this-run'?'（本次提交）':'（归属待核）'));
  if(view.indexChanged)items.push('暂存或工作树状态变化');
  if(view.toolsChanged)items.push('执行环境变化');
  if (view.state==='changed' || label==='当前')
    console.error(title+(items.length?items.join('、'):'所选目标无变化')+' 原运行号='+view.start);
}
function showCoverage(label,result) {
  if(!result || result.state==='unchanged')return;
  const delta=result.delta;
  const local=result.evidence?.localChanged;
  const reason=result.reason || (result.observerChanged?'观察程序已变':local?.length?'本地适配器变化 '+local.join('、'):'');
  console.error('[入口范围·'+label+'] '+(result.state==='changed'?'有变化，归属待核':'未验')+
    (reason?' '+reason:'')+' '+JSON.stringify({added:delta?.added,removed:delta?.removed,unknown:result.unknown}));
}
function dispatch(r, args = [], scope = {}) {
  const it = r.intent;
  const qualitySync = BUS.qualitySyncAction(it,args);
  /* 2026-12-03 主人令扩大化：每个关键节点一念起即正确——按职能取专属第一念，
     单一真相源在 tenonrail-first-thought-guide.cjs；中控是所有意图的统一派发点，一处覆盖全部。 */
  require('./lib/tenonrail-first-thought-guide.cjs').linesFor(it.id).forEach(line => console.log(line));
  if (it.id === 'ask') return {ok:true, kind:'readonly', human:'从仓内账源核对', next:'', evidence:''};
  require('./lib/tenonrail-true-name.cjs').intentName(it);
  const inputText = qualitySync ? r.raw + ' ' + args[0] : r.raw;
  // ★形态词对账机器端上桌（2026-12-19 主人令：能机器化的不留文本自觉）。
  // 原话已在手边，机器直接列出"自动/全部/连起来…"的待对账项，不必靠 agent 记得逐词读原话。
  require('./tenonrail-shape-words.cjs').lines(inputText).forEach(function (line) { console.log(line); });
  require('./tenonrail-shape-words.cjs').sentences(inputText).forEach(function (line) { console.log(line); });
  const runId = 'console-' + Date.now() + '-' + hash(inputText + it.id + (scope.taskId
    ? '\0'+scope.taskId+'\0'+require('node:crypto').randomUUID() : ''));
  const cmd = it.machine === 'deploy-orchestrator'
    ? ['scripts/tenonrail-release-auto.cjs']       /* 发版：机器自判 preset，人不问 */
    : ['scripts/' + it.machine + '.cjs'];
  const b = BUS.dispatch({
    runId: runId, input: inputText, intentId: it.id, machine: it.machine,
    command: cmd.join(' '), intent: it, args, ...scope,
    ...(it.id==='release'?{releaseAction:releaseCommand(r.raw,args),releaseThread:require('./lib/tenonrail-host-notify.cjs').releaseThread()}:{}),
  });
  if (b.reused) return { runId, ok: true, reused: true, kind: b.kind, human: b.human, next: '', evidence: BOOK };
  if (b.kind === 'planned') {
    return { runId: runId, ok: true, kind: 'planned',
      human: '「' + it.title + '」已路由（待后台启动，runId=' + runId + '）',
      next: it.id==='pressure'?'node scripts/tenonrail-console.cjs 压测 --exec '+args[0]
        :qualitySync ? '由宿主执行 node scripts/tenonrail-console.cjs "修红" --exec --sync-quality-baseline'
        : '由宿主执行 node scripts/tenonrail-console.cjs "发版" --exec'
        + (releaseCommand(r.raw, []) ? ' "' + releaseCommand(r.raw, []) + '"' : ' "<明确发版口令>"'), evidence: BOOK };
  }
  return { runId: runId, ok: true, kind: 'dry',
    human: '路由到「' + it.title + '」（' + it.machine + '）：' + it.reply,
    ...(b.row?.coldHot?{coldHot:b.row.coldHot,baselineRef:b.row.baselineRef}:{}),
    ...(b.row?.coverageBase?.sha256 && b.row.taskId && !process.env.TENONRAIL_CONSOLE_SHADOW_BOOK
      ? {holdInputs:invoke=>require('../regression/lib/tenonrail-observation-scope.cjs').during(b.evidence,b.row,invoke)} : {}),
    next: '正式执行：node ' + cmd.join(' ') + ' …', evidence: BOOK };
}

// 鲁班锁自己的只读问询。先识别询问，后走任何可能派发的动词。
function questionOf(text, allowAssessment=true) {
  const q = String(text || '').trim().replace(/[？?。]+$/, '').trim();
  const memory = /^(问问记忆|看一下记忆|看看记忆|查查记忆|问记忆)(?:[，,：:\s]*)(.*)$/u.exec(q);
  const topic = memory ? memory[2].trim() : q;
  if (require('./lib/tenonrail-rule-sources.cjs').isQuestion(topic)) return {kind:'rule-sources'};
  if (/^(?:请|看看|查查|看一下)?(?:鲁班锁|架构机)?(?:能力盘点|盘点能力|有什么能力|有什么缺口|有哪些缺口|目前还有哪些能力缺口|会什么|有多少(?:主入口|零件|工具|判据))$/u.test(topic)) return {kind:'abilities'};
  const inventoryWords=topic.replace(/^(?:请|帮我|告诉我|说说|看看|查查)/u,'').replace(/^(?:现在|目前)?(?:鲁班锁|架构机|这台机器|你)?(?:现在|目前)?/u,'');
  if(/^(?:会什么|能做什么|有什么能力|有哪些能力|具有哪些能力)(?:[，、和 ]*(?:以及|还有)?(?:有哪些缺口|有什么缺口|哪些缺口|哪些能力缺口|有什么不足|还缺什么|不会做什么|不会什么))?$/u.test(inventoryWords)) return {kind:'abilities'};
  const task=allowAssessment && /^(?:(?:鲁班锁|架构机|你|这台机器)\s*)?(?:能不能|能否|可不可以|会不会|接不接得住|能接下(?:这个任务)?)[，,：:\s]*(.+?)(?:吗)?$/u.exec(topic);
  if(task) return {kind:'assess', raw:task[1].trim()};
  const debt=/^(?:查查|看看|查一下)?(?:欠账|账目)?\s*(P[0-3]-\d+)$/iu.exec(topic);
  if(debt) return {kind:'debt',id:debt[1].toUpperCase()};
  let m;
  if ((m = /^(?:看看|查查|看一下|查一下)?(?:最近|近)\s*(\d{1,3}|十|五|三)\s*次(成功)?发版(?:的)?(?:时间|记录|结果)$/u.exec(topic))) {
    const n = Number(m[1]) || ({十:10,五:5,三:3})[m[1]];
    return {kind:'runs', n, success:!!m[2]};
  }
  if (/^(?:看看|查查|看一下|查一下)?(?:这周|本周)(?:都)?(?:做了什么|干了什么|的工作记录|有哪些工作)$/u.test(topic)) return {kind:'week'};
  if ((m=/^(?:看看|查查|查一下)?(?:任务|工作记录)\s+(.{1,120})$/u.exec(topic))) return {kind:'task', id:m[1]};
  if (/^(?:鲁班锁|架构机)?(?:能做什么|有哪些能力|的能力边界是什么)$/u.test(topic)) return {kind:'abilities'};
  if (memory) return {kind:'memory', topic, summary:!topic && memory[1]!=='问记忆'};
  return null;
}
function assessQuestion(text) {
  const registry=require('./lib/tenonrail-router-registry.cjs'),stock=registry.capabilityInventory(),gap=require('./lib/tenonrail-evolution-gap.cjs');
  const spec=gap.querySpec(text), registered=spec && gap.queryDefinitions().items.some(item=>item.title===spec.title);
  const read=questionOf(text,false);
  const route=routeCommand([text]), operation=registry.exactOperation(text);
  let guide;
  if(registered) guide='从中控只读查询「'+spec.title+'」';
  else if(!spec && !gap.isStatQuestion(text) && read) guide='从中控只读问记忆';
  else if(!spec && !gap.isStatQuestion(text) && operation) guide=operation.guide;
  else if(!spec && !gap.isStatQuestion(text) && route.verdict==='hit' && registry.callableIntent(stock,route.intent)
      && (route.intent.id!=='release' || RELEASE_COMMANDS.has(text))) guide='node scripts/tenonrail-console.cjs "'+route.intent.title+'" --dry';
  if(guide) return registry.inventorySummary(stock)+' 接得住。路径：'+guide;
  const p=gap.queryRequest(text,'');
  const next=p.zone==='red'?'涉及产品或外部承诺，需要先明确授权范围。'
    :p.zone==='green'?'要现在增加这项只读能力吗？':'要现在评估增加这项能力吗？技术路径交监督方。';
  return registry.inventorySummary(stock)+' 当前接不住。'+p.zone+' 档缺口。'+next;
}

/* 自然语言问句 → 全账互证（主人2026-12-06令：问记忆不是口令，用户只问问题）。
   返回 true=已答并打印；false=无命中/失败，落回原路由。 */
function answerFromAllBooks(text) {
  try {
    const all = require('./lib/tenonrail-all-books-query.cjs').allBooksQuery({ question: text, limit: 4 });
    if (!all.ok || (!all.groups.length && !all.timeline.length)) return false;
    console.log('【全账互证】' + all.question);
    /* 一手账在前，二手结论在后；不靠 agent 记得分辨，靠呈现顺序。 */
    const ordered = all.groups.slice().sort(function (a, b) {
      return (a.tier === 'primary' ? 0 : 1) - (b.tier === 'primary' ? 0 : 1);
    });
    let probed = 0, hit = 0;
    ordered.forEach(function (g) {
      probed += Number(g.probed || 0);
      hit += g.hits.length;
      const tag = g.tier === 'primary' ? '一手' : '二手·仅供参考，不得替代原文';
      console.log('— [' + tag + '] ' + g.name + '（命中 ' + g.hits.length + ' / 查 ' + (g.probed || 0) + '）—');
      g.hits.forEach(function (h) {
        console.log('  [' + (h.at || '无时刻') + '] ' + h.text + (h.why ? '　｜' + h.why : '')
          + (h.ref ? '\n    ref: ' + h.ref : ''));
      });
      if (!g.hits.length) console.log('  （该类查过，零命中）');
    });
    console.log('  检索覆盖：' + ordered.length + ' 类账源 / 查 ' + probed + ' 行 / 命中 ' + hit + ' 条');
    /* 证据判定对所有走进全账互证的问题生效——这里已经是事实查询（isQuestionText 把关），
       不再用词表猜"是不是强断言"：那种做法换个说法就漏（2026-12-16 实测三个未调参问题漏两个）。
       把每条命中按来源分级过一遍门禁，结论直接上屏——无证据的断言在回答前就明摆着。 */
    {
      try {
        const gate = require('./lib/tenonrail-claim-source-gate.cjs');
        const lines = [];
        ordered.forEach(function (g) {
          g.hits.forEach(function (h) {
            lines.push({ text: h.text, source: { tier: g.tier, ref: h.ref || (g.name + ':' + (h.at || '无时刻')) } });
          });
        });
        const verdict = gate.claimSourceGate({ lines: lines });
        console.log('— 证据判定（claim-source-gate，适用于全部事实问题）—');
        console.log('  可作证 ' + verdict.facts.length + ' 条 / 不作证 ' + verdict.blocked + ' 条');
        if (!verdict.facts.length) {
          console.log('  ⚠ 本次命中无一手账证据：结论须标「推测／未查到，需补证」，不得以事实语气交出。');
        } else {
          verdict.facts.slice(0, 3).forEach(function (f) { console.log('  ✓ ' + f.ref + '｜' + f.text.slice(0, 60)); });
          console.log('  二手/无来源 ' + verdict.blocked + ' 条仅作线索，不得给事实结论作证。');
        }
      } catch (eGate) { console.log('  （证据门禁不可用，不代替判断）：' + String(eGate.message || eGate)); }
    }
    if (all.timeline.length) {
      console.log('— 时间横切面 —');
      all.timeline.forEach(function (t) { console.log('  [' + t.at + '] ' + t.source + '：' + t.text); });
    }
    console.log(all.hint);
    return true;
  } catch (e) { return false; }
}
/* 问句判定：含疑问标记的自然语言（不是命令）——优先走全账检索，不被意图子串误路由。 */
function isQuestionText(text) {
  const s = String(text || '').trim();
  if (!s || s.length > 200) return false;
  /* 事实查询问句认全：是不是/有没有/该不该与"是否"同类。漏掉会掉进 recall 被抢答。 */
  return /为什么|怎么回事|是什么|什么叫|怎么做|怎么修|怎么起|哪些|哪个|何时|什么时候|是否|是不是|有没有|该不该|能不能|吗[？?]?$|呢[？?]?$|哪[？?]?$|吧[？?]?$|[？?]$/.test(s);
}

function answerQuestion(question) {
  if (question.kind==='rule-sources') {
    const rules=require('./lib/tenonrail-rule-sources.cjs');
    console.log(rules.describe(rules.inventory({project:require('./lib/tenonrail-paths.cjs').projectHome()})));
    return 0;
  }
  if(question.kind==='assess'){console.log(assessQuestion(question.raw));return 0;}
  if(question.kind==='debt'){console.log(require('./lib/tenonrail-router-registry.cjs').debtAnswer(question.id));return 0;}
  if (question.kind === 'memory') {
    if (!question.summary) return askMemory([memoryLookup.title,question.topic], memoryLookup);
    const rows = require('./lib/tenonrail-machine-memory.cjs').readRows().slice(-5).reverse();
    if (!rows.length) console.log('机器记忆缺证');
    for (const row of rows) console.log(row.id+' ['+row.kind+'] '+row.text);
    return 0;
  }
  if (question.kind === 'abilities') {
    console.log(require('./lib/tenonrail-router-registry.cjs').inventoryReport());
    console.log(require('./lib/tenonrail-rule-sources.cjs').listing);
    for (const intent of INTENTS.intents) console.log(intent.title+' → '+intent.machine+'（regression/manifests/console-intents.json）');
    console.log('问记忆 → 仓内机器记忆、任务、收工账和运行回执。');
    return 0;
  }
  const books = require('./lib/tenonrail-machine-books.cjs');
  const projectRoot = require('./lib/tenonrail-live-root.cjs').liveRoot();
  if (question.kind === 'task' || question.kind === 'runs') {
    const task = question.kind === 'task';
    const file = task ? require('./tenonrail-continue.cjs').BOOK() : path.join(projectRoot,'docs/plan-exec/发布记录/deploy-runs.jsonl');
    const state = books.inspectRows(file);
    if (!fs.existsSync(file) || state.readError || state.damagedLines.length)
      console.log('账源缺证或不完整，可读行如下：'+path.relative(projectRoot,file));
    const rows = state.rows.filter(row => task ? row.taskId === question.id && (!row.project || row.project === (require('./lib/tenonrail-paths.cjs').currentProject() || {}).project)
      : Number.isFinite(Date.parse(row.at)) && (!question.success || row.ok === true));
    if (!task && (!question.n || question.n>100)) { console.error('查询次数范围为 1 至 100'); return 2; }
    const found = rows.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,task?30:question.n);
    console.log((task?'任务 '+question.id:'发版运行结束记录')+'，取到 '+found.length+' 条。来源 '+path.relative(projectRoot,file));
    if (task && rows.length > found.length) {
      const first = rows.findLast(row => row.kind === 'request');
      if (first && !found.includes(first)) console.log('最早记录的要求：'+first.text);
      console.log('此任务共 '+rows.length+' 条；完整记录用 node scripts/tenonrail-continue.cjs --history --task='+question.id);
    }
    for (const row of found) console.log([row.at,task?(row.text||row.stage):(row.ok===true?'成功':row.ok===false?'失败':'结果未记'),
      task?(row.evidence||row.from):(row.runId||row.head||'缺运行标识')].join('  '));
    return 0;
  }
  // 业务在上海；自然周从当地周一零时开始。
  const now = new Date(), local = new Date(+now+8*3600000);
  const start = Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate()-(local.getUTCDay()+6)%7)-8*3600000;
  const rows = books.read({sub:'work-report', bookDir:path.join(projectRoot,'docs','_机器账本','册')}).filter(row => Date.parse(row.at)>=start && Date.parse(row.at)<=+now)
    .sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  const commits = require('node:child_process').spawnSync('git',['log','-6','--since='+new Date(start).toISOString(),
    '--format=%h %s'],{cwd:projectRoot,encoding:'utf8',windowsHide:true});
  console.log('本周收工记录 '+rows.length+' 条。来源 docs/_机器账本/册/work-report.jsonl');
  if (!rows.length) console.log('本周收工账缺证。');
  for (const row of rows.slice(0,6)) console.log([row.at,row.who,row.what,row.outcome,row.id].join('  '));
  console.log('本仓本周最近提交（Git HEAD）');
  console.log(commits.status===0 && commits.stdout.trim()?commits.stdout.trim():'缺少可核对的提交'); return 0;
}

function askMemory(words, intent) {
  const text = words.join(' ').trim();
  const alias = intent.say.find(word => text === word || text.startsWith(word + ' '));
  const question = alias ? text.slice(alias.length).trim() : '';
  if (!question) {
    console.error('用法：node scripts/tenonrail-console.cjs "问记忆" "<要核对的问题>"');
    return 2;
  }
  const memory = require('./lib/tenonrail-machine-memory.cjs');
  const result = memory.query(question, { consult: false });
  if (!result.hits.length) console.log('机器记忆无匹配条目，可以再按现状取证。');
  result.hits.forEach(hit => console.log(hit.id + ' [' + hit.kind + '] ' + hit.text));
  console.log(memory.feedback(result.hits, '', result.hits.length
    ? '仅供取证，实际采用时用 consult 登记引用和影响'
    : '未取得历史凭据，继续核实当前实物'));
  /* 2026-12-06 主人令：问记忆的检索范围含对话账（跨天跨窗逐字原文+前因后果）。
     机器记忆记裁决，对话账记过程——两账互证才能还原"某天某时为什么做某改动"。
     对话账只读、失败不挡主检索；运行账另有「运行账」问法，不在这里重复。 */
  try {
    const hub = require('./lib/tenonrail-dialogue-hub.cjs');
    const dialogHits = hub.search(question, { top: 5 });
    if (dialogHits.length) {
      console.log('— 对话账互证（逐字原话/前因后果，跨天跨窗）—');
      dialogHits.forEach(function (h) {
        console.log('[' + (h.day || '') + ' ' + (h.ownerClock || '') + '] ' + h.window.slice(0, 8)
          + ' 主人：' + String(h.ownerText || '').replace(/\s+/g, ' ').slice(0, 120));
        if (h.agentReply) console.log('  答复：' + String(h.agentReply).replace(/\s+/g, ' ').slice(0, 120));
      });
    } else {
      console.log('— 对话账：无逐字匹配（可改用更短的关键词，或 node scripts/lib/tenonrail-dialogue-hub.cjs --search）—');
    }
  } catch (eDialog) {
    console.log('— 对话账互证跳过（' + String(eDialog && eDialog.message || eDialog) + '）—');
  }
  /* 2026-12-06 主人令：问记忆Cross核对运行账——问题涉及发版/运行时带出最近运行笔，
     与对话账的时刻对位（某天某时做了哪个改动/为什么），再对 git 就能还原历史。 */
  if (/发版|运行|部署|ota|OTA|打包|上传/.test(question)) {
    try {
      const books = require('./lib/tenonrail-machine-books.cjs');
      const root = require('./lib/tenonrail-live-root.cjs').liveRoot();
      const file = path.join(root, 'docs/plan-exec/发布记录/deploy-runs.jsonl');
      if (fs.existsSync(file)) {
        const st = books.inspectRows(file);
        const recent = st.rows.filter(function (r) { return r && Number.isFinite(Date.parse(r.at)); })
          .sort(function (a, b) { return Date.parse(b.at) - Date.parse(a.at); }).slice(0, 3);
        if (recent.length) {
          console.log('— 运行账互证（最近 3 笔，与对话账时刻对位）—');
          recent.forEach(function (r) {
            console.log('[' + r.at + '] ' + (r.ok === true ? '成功' : r.ok === false ? '失败' : '未记')
              + '  ' + (r.runId || r.head || '缺标识') + '  head=' + (r.head || '-'));
          });
        }
      }
    } catch (eRuns) {
      console.log('— 运行账互证跳过（' + String(eRuns && eRuns.message || eRuns) + '）—');
    }
  }
  return 0;
}

// 机器记忆由原记忆馆写入。公开入口固定项目与动作，宿主只能提交本次内容。
async function changeMemory(argv, contract, taskId, ownFlags) {
  const args = argv.slice(1).filter(arg => !ownFlags.has(arg) && arg !== '--task-id=' + taskId);
  if (args.filter(arg => arg === '--exec').length !== 1) {
    console.error('机器记忆馆写入与采用须点名 --exec'); return 2;
  }
  const action = args.filter(arg => arg !== '--exec');
  if (action[0]==='lesson') {
    const [,text,source,...flags]=action;
    if (!text?.trim() || !source?.trim() || text.startsWith('--') || source.startsWith('--') || !flags.length || flags.some(flag=>!/^--cap=.+$/.test(flag))) {console.error('用法：机器记忆馆 lesson <教训> <来源> --cap=<凭据> --exec');return 2;}
    if (contract && (contract.mode!=='modify' || contract.targets.length)) {console.error('本任务未授权修改机器记忆');return 7;}
    const registered=require('../regression/manifests/arch-parts.json').parts.find(p=>p.id==='lesson-to-capability');
    if (registered?.entry!=='scripts/lib/tenonrail-lesson-to-capability.cjs') {console.error('教训写入件与零件册不符');return 7;}
    const gate=require('./lib/tenonrail-console-gate.cjs'), runId='lesson-'+require('node:crypto').randomUUID();
    const env={...gate.actionEnv(ROOT,runId,'lib/tenonrail-lesson-to-capability',action,taskId),TENONRAIL_CONSOLE_RUNID:runId};
    const result=await require('./lib/tenonrail-lesson-to-capability.cjs').record(text,flags.map(flag=>flag.slice(6)),source,env);
    if (!result.ok) {console.error(result.why);return 2;} console.log(JSON.stringify(result));return 0;
  }
  const [verb,a,b,...tail] = action;
  const hasSource = tail.length && !tail[0].startsWith('--');
  const c = hasSource ? tail.shift() : '主会话';
  const options = {source:c};
  if (!['write','consult'].includes(verb) || !a?.trim() || !b?.trim() || !c.trim() ||
      [a,b].some(value => value.startsWith('--')) || (verb === 'consult' && (!hasSource || tail.length))) {
    console.error('用法：机器记忆馆 write <rule|event|note> <内容> [来源] --exec，或 consult <条目ID> <为何查> <影响> --exec');
    return 2;
  }
  const used = new Set();
  for (const flag of tail) {
    const match = /^--(supersedes|tags|owner-words)=(.+)$/s.exec(flag);
    const key = match ? match[1] : flag;
    if (used.has(key) || (!match && flag !== '--no-evolve')) {
      console.error('机器记忆馆不接受此参数或同一参数多次出现'); return 2;
    }
    used.add(key);
    if (!match) options.noEvolve = true;
    else if (key === 'tags') options.tags = match[2].split(',').map(tag => tag.trim()).filter(Boolean);
    else if (key === 'owner-words') options.ownerWords = match[2];
    else options.supersedes = match[2];
  }
  if (contract && (contract.mode !== 'modify' || contract.targets.length)) {
    console.error('本任务未授权修改机器记忆'); return 7;
  }
  const memory = require('./lib/tenonrail-machine-memory.cjs');
  if (fs.realpathSync(memory.ROOT) !== fs.realpathSync(ROOT)) {
    console.error('当前工作树的记忆归属其他项目根，请从所属主仓入账'); return 7;
  }
  const part = require('./lib/tenonrail-true-name.cjs').lookup(argv[0]).hits.find(hit =>
    hit.kind === '零件' && hit.thing === 'node scripts/lib/tenonrail-machine-memory.cjs');
  if (!part) {console.error('机器记忆馆入口与零件册不符'); return 7;}
  if (verb === 'write') {
    const verdict = memory.validate(a,b,options);
    if (!verdict.ok) {console.error(verdict.why); return 2;}
  } else if (!memory.readRows().some(row => row.id === a)) {
    console.error('记忆馆未查到点名条目'); return 2;
  }
  const runId = 'memory-' + require('node:crypto').randomUUID();
  const gate = require('./lib/tenonrail-console-gate.cjs');
  const machine = 'lib/tenonrail-machine-memory';
  const env = { ...gate.actionEnv(ROOT,runId,machine,action,taskId), TENONRAIL_CONSOLE_RUNID:runId };
  const grant = gate.enterAction(ROOT,machine,action,env);
  if (!grant.ok) {console.error(grant.why); return 7;}
  const result = await require('./lib/tenonrail-deploy-state.cjs').withProjectLock(ROOT,'machine-memory',()=>verb === 'write' ? memory.write(a,b,options) : memory.consult(a,b,c));
  if (!result.ok) {console.error(result.why); return 2;}
  console.log(JSON.stringify({runId, machine:part.real, id:result.id || result.row.id, action:verb}));
  return 0;
}
// 状态行只表述可从意图册确认的身份。原始账项仍可按运行号查 JSON。
function recordedMachine(row) {
  if (!row.machine) return '未记录执行者';
  const intent = INTENTS.intents.find(it => it.machine === row.machine && (!row.intentId || row.intentId === it.id));
  if (!intent) return '执行者未获登记证实';
  return require('./lib/tenonrail-true-name.cjs').intentName(intent) + '（' + intent.machine + '）';
}

// 非派发事件没有命令行和执行机。按事件本身投影，不能拿上一条派发填充。
function statusRow(r) {
  const title={
    'release-shell-bump-verified':'升号提交核对',
    'release-admission-failed':'发版准入失败',
    'release-no-changes':'本轮无变更',
    'workflow-evolution':'进化机处理',
    'draft-accepted':'写稿受理',
    'draft-superseded':'原稿撤回并重写',
    'workflow-blocked':'基线待复验',
    'skill-started':'技能受理',
    'skill-dispatched':'技能派发',
    'skill-cancelled':'任务取消',
  };
  const head=[r.runId || r.taskId || '未记录运行号',r.kind || '未识别事件'];
  if (Object.hasOwn(title,r.kind) || (!r.input && !r.machine)) {
    head.push(title[r.kind] || '事件记录');
    if (r.project) head.push('项目='+r.project);
    if (r.runId && r.taskId) head.push('任务='+r.taskId);
    if (r.stage) head.push('环节='+r.stage);
    if (r.action) head.push('处置='+r.action);
    if (r.kind==='release-shell-bump-verified' &&
        [r.fromProductHead,r.productHead].every(h=>/^[a-f0-9]{40}$/i.test(h || ''))) {
      head.push(r.fromProductHead.slice(0,12)+' → '+r.productHead.slice(0,12));
    }
  } else {
    head.push(r.input || r.intentId || '未记录指令','→'+recordedMachine(r));
  }
  if (r.exitCode!=null) head.push('exit='+r.exitCode);
  if (r.pid) head.push('pid='+r.pid);
  if (r.log) head.push('log='+r.log);
  return head.join('｜');
}

function releaseStatusText(id, status) {
  const o=status.outcome;
  const line=['发版 '+o.state,id,'项目='+o.project,'任务='+o.taskId];
  if (o.currentStep) line.push('当前环节='+o.currentStep);
  if (o.lastSuccessfulStep) line.push('最后完成='+o.lastSuccessfulStep);
  if (o.productHead) line.push('产品='+o.productHead.slice(0,12));
  if (o.snapshot) line.push('机器='+o.snapshot.slice(0,12));
  if (o.onlineRevision) line.push('线上修订='+o.onlineRevision);
  if (status.wake) line.push('原窗投递='+status.wake.event+'/'+status.wake.state);
  if (o.cancelRequested) line.push('已请求取消');
  if (o.why) line.push(require('./lib/tenonrail-redact.cjs').redact(o.why));
  return line.join('｜');
}

function backgroundAction(intent, args) {
  if(intent.id==='audit' && args.length===1 && /^--rules=[a-z0-9][a-z0-9_-]{0,62}$/.test(args[0])) return false;
  return (intent.long === true || BUS.pressureRun(intent,args) || BUS.qualitySyncAction(intent,args)) && !(intent.id === 'release'
    && ['进度', '先不要部署', '核对发版'].includes(args[0]));
}

function machineCommand(intent, argv) {
  if (intent.id === 'release') return 'tenonrail-release-auto';
  /* 2026-12-07：造零件带 --pathfinder 时走探路者。令牌仍签 tenonrail-part-catalog——
     探路者 254 行校验的正是这个名字。此前中控没有这条路由，探路者「在册却指不到」，
     造零件 --pathfinder 落到零件目录本身（实测 exit=1、无探针产出）。 */
  if (intent.id === 'part' && (argv || []).indexOf('--pathfinder') >= 0) return 'tenonrail-pathfinder';
  return intent.machine;
}

/* ── 写者身份自动获得（2026-12-09 主人令）──────────────────────────────
   鲁班锁一启动就该自带写者身份，调用方不该知道启动器存在。
   做法：需要写项目件的意图（当前只有 projdoc/改项目件），若当前进程不是
   TenonRailWriter，中控就把同一条命令经启动器重投一次；启动器用存好的凭据
   以写者起 tenonrail-console，写者身份下不再重投（USERNAME 已是 TenonRailWriter），
   因此不会递归。启动器不存在时退回直跑（别的机器没有这套装置）。 */
const writerLib = require('./lib/tenonrail-writer.cjs');
/* 2026-12-09 主人令：写者身份要覆盖所有**会写产品件**的意图。
   实测：产品刀在 Administrator 进程里 apply，3 份产品件写 0 份（ACL DENY）。
   加 cut（落刀）——整条 kickoff 链以写者身份跑；projdoc 仍在内。 */
const WRITER_INTENTS = new Set(['projdoc', 'cut']);

function needsWriterRelaunch(intentId, argv, env, launcherOk) {
  if (!WRITER_INTENTS.has(intentId)) return false;
  if ((argv || []).indexOf('--exec') < 0) return false;
  if (writerLib.isWriter(env)) return false;
  if (String((env || {}).TENONRAIL_WRITER_NO_RELAUNCH || '') === '1') return false;
  return launcherOk == null ? writerLib.launcherAvailable() : !!launcherOk;
}

function relaunchAsWriter(argv) {
  try { writerLib.checkSender(); }
  catch (error) { console.error('[中控台] '+error.message); return 7; }
  console.error('[中控台] 非写者身份，自动经启动器以写者身份重投（调用方无需感知）');
  const r = require('child_process').spawnSync(writerLib.findPwsh(), ['-NoProfile', '-Command', writerLib.relaunchCommand(argv)],
    { stdio: 'inherit', windowsHide: true });
  return r.status == null ? 1 : r.status;
}

function jobLog(runId) {
  // 写者启动器在中控退出后清理 work-temp，长活仍在运行。其日志须落到机器的运行回执目录。
  const dir = writerLib.isWriter() ? path.join(ROOT,'.sdy','console-jobs')
    : path.join(require('os').tmpdir(),'tenonrail-console-jobs');
  return path.join(dir,runId+'.log');
}

function launchLong(intent, runId, args, env) {
  const log = jobLog(runId);
  fs.mkdirSync(path.dirname(log), { recursive: true });
  const fd = fs.openSync(log, 'wx', 0o600);
  try {
    const child = require('child_process').spawn(process.execPath,
      [__filename, intent.id==='release'?'--watch-release':'--run-long', intent.id, ...args], {
        cwd: ROOT, env, detached: true, windowsHide: true, stdio: ['ignore', fd, fd],
      });
    if (!child.pid) throw new Error('后台进程未启动');
    child.unref();
    console.log('[中控台] 后台已启动 runId=' + runId + ' pid=' + child.pid + ' log=' + log);
  } finally {
    fs.closeSync(fd);
  }
}

// Keep the owner of the log and the release lifetime independent of the UI pipes.
// The foreground host only receives the signed job's final projection on close.
// 交件只指向机器派出的原单。受理和写者完成各查一次，在原派发锁内再认领一次。
// 发版直接派发没有普通任务卡。只允许结束本项目未产生外发结果的失败轮续派。
function canStopRepair(release, order, state) {
  return !!(order?.runId && release?.outcome?.state==='repair-pending' &&
    release.consoleRunId===order.runId && state?.consoleRunId===order.runId &&
    state.state==='failed' && state.runId===order.roundId && state.shipProductHead===order.productHead &&
    state.shipReadHead===order.snapshot && state.effects && !Object.keys(state.effects).length);
}

function pendingRepair(runId) {
  const rows=BUS.inspect();
  if (rows.readError || rows.damagedLines.length) throw Error('派发账不完整，无法接收修机交件');
  const plan=rows.rows.find(r=>r.kind==='planned' && r.intentId==='release' && r.runId===runId);
  const order=plan && BUS.repairOrder(rows.rows,plan.project,plan.taskId);
  return order?.runId===runId ? order : null;
}

function repairDelivery(project,taskId,anchor,args,runId) {
  const rows=BUS.inspect();
  if (rows.readError || rows.damagedLines.length) throw Error('交件派发账不完整');
  const order=BUS.repairOrder(rows.rows,project,taskId);
  if (!order || order.anchor!==anchor || !taskId || args.filter(s=>s.startsWith('--path=')).length!==1
      || args.filter(s=>s.startsWith('--file=')).length!==1 || args.filter(s=>s.startsWith('--expect-source=')).length!==1
      || !args.some(s=>/^--expect-source=[\da-f]{64}$/.test(s))
      || args.some(s=>s!=='--quiet-guide' && !/^--(?:path|file|why|expect-source)=.+/.test(s))) throw Error('请按进化机原单交回本任务指定源码和前像');
  if (rows.rows.some(r=>r.kind==='release-product-assigned' && r.anchor===anchor)) throw Error('产品子任务正在施工，不混入机器件');
  const rel=args.find(s=>s.startsWith('--path=')).slice(7);
  if (!require('./tenonrail-evolution-machine.cjs').releaseRepairPath(rel)) throw Error('此单不能更改产品、授权、核销或复验规则');
  const state=require('./lib/tenonrail-deploy-state.cjs').readState({strict:true});
  if (state?.project!==project || state.shipProductHead!==order.productHead || state.shipReadHead!==order.snapshot
      || state.preset!==order.preset || require('./tenonrail-release-auto.cjs').interruptedRepairRound(state,order.runId,taskId)!==order.roundId)
    throw Error('原派发已变化或存在未核实外发，暂停交件');
  if (runId) {
    const row=rows.rows.findLast(r=>r.runId===runId && r.intentId==='machine');
    const reading=rows.rows.findLast(r=>r.runId===runId && r.kind==='task-readings' && r.path===rel);
    if (!BUS.writerSubmitted(row,rows.rows) || row.taskId!==taskId || row.project!==project
        || row.repairOrder!==anchor || row.repairDispatch!==order.runId || row.repairPath!==rel
        || !require('./tenonrail-evolution-machine.cjs').repairImpact(reading?.readings,rel)
        || !/^[a-f0-9]{7,40}$/.test(reading.readings.sha || '')) {
      throw Error('本单未取得直写者的增量入库和自证，保留施工单');
    }
  }
  return {...order,rel};
}

function writerClaim(order,args,rows) {
  const id=args[2]?.slice(9);
  if (!order || args.length!==3 || args[0]!=='继续自动修红' || args[1]!=='--run='+order.roundId
      || !/^--writer=console-\d+-[a-f0-9]{12}$/.test(args[2])) return null;
  const ticket=rows.findLast(r=>r.runId===order.runId && r.kind==='release-product-assigned' && r.anchor===order.anchor);
  if (ticket) {
    const head=require('node:child_process').execFileSync('git',['rev-parse','HEAD'],{cwd:ROOT,encoding:'utf8',windowsHide:true}).trim();
    const child=require('./tenonrail-evolution-rhythm.cjs').productRepairFor(order,head);
    if (!child || child.childRunId!==id || rows.some(r=>r.runId===order.runId && r.kind==='running' && r.repairWriter===id))
      return null;
    return {repairWriter:id,repairOrder:order.anchor,productChild:child.childTaskId};
  }
  const writer=rows.findLast(r=>r.runId===id && r.intentId==='machine');
  if (!BUS.writerSubmitted(writer,rows) || writer.taskId!==order.taskId
      || writer.project!==order.project || writer.repairOrder!==order.anchor || writer.repairDispatch!==order.runId
      || rows.indexOf(writer)<=rows.findLastIndex(r=>r.runId===order.runId && r.kind==='release-repair-assigned')
      || rows.some(r=>r.runId===order.runId && r.kind==='running' && r.repairWriter===id)) return null;
  return {repairWriter:id,repairOrder:order.anchor};
}

// 产品子单交回的是宿主环境，机器单交回的是已预加载环境。原派发验单后统一补齐主仓哨兵。
// 快照自己的哨兵只认快照根，不能代替主仓的报告写者。主仓模块必须先于其他预加载项安装。
function prepareResumeGuard(env) {
  const guard = '--require="' + path.join(__dirname,'lib','tenonrail-ro-guard.cjs').replace(/\\/g,'/') + '"';
  const options = String(env.NODE_OPTIONS || '').trim();
  env.TENONRAIL_RO_GUARD_PRELOAD = '1';
  env.NODE_OPTIONS = [guard,...options.split(guard).map(s=>s.trim()).filter(Boolean)].join(' ');
}

async function resumeDelivery(order,writer,environment) {
  const gate=require('./lib/tenonrail-console-gate.cjs');
  const args=['继续自动修红','--run='+order.roundId,'--writer='+writer];
  if (!writerClaim(pendingRepair(order.runId),args,readRows())) throw Error('原施工单已接收交件或已失效');
  const env={...environment,...gate.issueEnv(order.runId,'release-auto'),
    ...gate.actionEnv(ROOT,order.runId,'tenonrail-release-auto',args,order.taskId),
    TENONRAIL_SHIP_EXPECT_PRODUCT_HEAD:order.productHead};
  delete env.TENONRAIL_EDIT_REQUEST_TOKEN;
  delete env.TENONRAIL_MACHINE_ROUTE;
  delete env.TENONRAIL_PRODUCT_REPAIR_GRANT;
  prepareResumeGuard(env);
  env.TENONRAIL_TASK_ID=order.taskId;
  console.log('[进化机] 已收施工单 '+order.roundId+' 交件 '+writer+'，由原派发复验 '+order.runId);
  return launchHostRelease(order.runId,args,env,writer);
}

// 子守望持有发版生命周期。父窗口退出也会触发，父进程仍在时可凭同一事件核对投递结果。
async function notifyReleaseOwner(runId,env) {
  try {
    const wake=await require('./lib/tenonrail-host-notify.cjs').wakeRelease(runId,env);
    console.log('[原窗唤醒] '+runId+' '+wake.state+(wake.reused?'（已登记）':''));
  } catch (error) {
    console.error('[原窗唤醒] 未确认 '+error.message);
  }
}

async function launchHostRelease(runId, args, env, writer='') {
  const log=jobLog(writer ? runId+'-'+writer : runId);
  fs.mkdirSync(path.dirname(log),{recursive:true});
  const fd=fs.openSync(log,'wx',0o600);
  let child;
  try {
    child=require('child_process').spawn(process.execPath,[__filename,'--watch-release','release',...args],
      {cwd:ROOT,env,detached:true,windowsHide:true,stdio:['ignore',fd,fd,'ipc']});
  } finally { fs.closeSync(fd); }
  const host=require('./lib/tenonrail-host-notify.cjs');
  const handled=host.attachRelease(child,runId,code=>reportRelease(runId,code,env));
  const result=await new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('close',code=>resolve(code ?? 1));
  });
  if (!handled()) {
    // 守望异常退出时仍核对原派发。子进程已经排队的消息不能再投一次。
    try {
      if (!reportRelease(runId,result,env)) await notifyReleaseOwner(runId,env);
    } catch (error) { console.error('[发版守望] 终态回读失败：'+error.message); }
  }
  return result;
}

function reportRelease(runId,code,env,write=console.log) {
  if (BUS.releaseCancelled(runId)) return true;
  if (process.stdout.destroyed || !process.stdout.writable) return false;
  const rows=readRows();
  const terminal=rows.findLast(r=>r.runId===runId && ['completed','failed'].includes(r.kind));
  if (!terminal) {
    const order=pendingRepair(runId);
    if (!order) return BUS.releaseCancelled(runId);
    write(BUS.describeOrder(order));
    return true;
  }
  const status=BUS.runStatus(runId);
  if (status.outcome?.state==='cancelled' || BUS.releaseCancelled(runId)) return true;
  const notice=require('./tenonrail-red-watch.cjs').releaseNotice(terminal,rows,
    require('./lib/tenonrail-deploy-state.cjs').readState(),status.outcome);
  if (!notice || terminal.exitCode!==code) return false;
  write(notice);
  const sent=require('./lib/tenonrail-host-notify.cjs').publish(runId,env,write);
  if (sent.reused) console.log('[宿主通知] runId='+runId+' host='+sent.row.host+' channel='+sent.row.channel+' digest='+sent.row.digest);
  if (!sent.ok) console.error('[宿主通知] 未写出 '+sent.why);
  console.log('[中控台] 执行结束 exit='+code+' runId='+runId);
  return sent.ok;
}

// 核对只续交原轮凭据。先后两次读取必须一致，签收失败不得触发外发。
async function confirmArchive(before,project) {
  if (!before?.consoleRunId || !before.runId || !project) return;
  const after=require('./lib/tenonrail-deploy-state.cjs').readState();
  if (after?.consoleRunId!==before.consoleRunId || after.runId!==before.runId || after.state!=='ok') return;
  const receipt=await require('./lib/tenonrail-host-notify.cjs').archiveReceipt(before.consoleRunId,project,before.runId);
  if (receipt) console.log('[归档签收] '+before.consoleRunId+' '+receipt.digest);
}

// 只在本次派发的原宿主进程仍接收结果时直接回传。失联继续走原窗唤醒。
async function watchRelease(args) {
  const gate=require('./lib/tenonrail-console-gate.cjs');
  const grant=gate.verify(process.env,'release-auto');
  const runId=grant.runId;
  if (!grant.ok || runId!==process.env.TENONRAIL_CONSOLE_RUNID ||
      !gate.verifyAction(ROOT,'tenonrail-release-auto',args).ok) return 7;
  const begin=readRows();
  const plan=begin.findLast(r=>r.runId===runId && r.kind!=='release-wake');
  if (!plan || plan.intentId!=='release' || (args[0]==='继续自动修红'
    ? !writerClaim(pendingRepair(runId),args,begin) : plan.kind!=='planned')) return 7;
  let code;
  try {
    code=await runWatchedRelease(runId,args,plan);
    return code;
  } finally {
    if (!await require('./lib/tenonrail-host-notify.cjs').returnRelease(runId,code))
      await notifyReleaseOwner(runId,process.env);
  }
}

async function runWatchedRelease(runId,args,plan) {
  const child=require('child_process').spawn(process.execPath,[__filename,'--run-long','release',...args],
    {cwd:ROOT,env:process.env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  child.stdout.pipe(process.stdout,{end:false});
  child.stderr.pipe(process.stderr,{end:false});
  const code=await new Promise((resolve,reject)=>{
    child.once('error',reject);
    child.once('close',value=>resolve(value ?? 1));
  });
  const rows=readRows().filter(r=>r.runId===runId);
  const owner=rows.findLast(r=>r.kind==='running');
  if (pendingRepair(runId)) return code || 3;
  if (!owner || owner.pid!==child.pid || owner.taskId!==plan.taskId || owner.project!==plan.project ||
      rows.some(r=>['completed','failed'].includes(r.kind))) return code;
  const deploy=require('./lib/tenonrail-deploy-state.cjs');
  return deploy.withProjectLock(ROOT,'console-run:'+runId,()=>{
    const latest=readRows().filter(r=>r.runId===runId);
    if (latest.some(r=>['completed','failed'].includes(r.kind)) ||
        latest.findLast(r=>r.kind==='running')?.pid!==child.pid) return code || 1;
    const row={...owner,pid:process.pid};
    let status=code || 1;
    try {
      if (!BUS.releaseCancelled(runId) && !latest.some(r=>r.kind==='release-repair-resumed')) {
        const state=deploy.readState({strict:true});
        if (state?.consoleRunId===runId && state.taskId===row.taskId) {
          const resume=resumeTarget(state,row,false,true);
          if (resume) {
            record({...row,kind:'running',replaces:child.pid});
            status=continueRepair(row,resume);
          }
        }
      }
    } finally { if (!pendingRepair(runId)) finishLong(row,args,status); }
    return status;
  });
}

function resumeTarget(state,row,committedOnly,mayRepair) {
  if (!state || state.consoleRunId!==row.runId || state.taskId!==row.taskId
      || (state.project && state.project!==row.project)) return '';
  const release=require('./tenonrail-release-auto.cjs');
  if (state.effects?.verify?.receipt?.checked===true) {
    return release.interruptedCloseout(state,row.runId,row.taskId,row.project);
  }
  return mayRepair && state.state==='failed'
    ? release.interruptedRepairRound(state,row.runId,row.taskId,ROOT,committedOnly) : '';
}

function continueRepair(row,resume) {
  const gate=require('./lib/tenonrail-console-gate.cjs');
  const continuation=['继续自动修红','--run='+resume];
  const credential={...gate.issueEnv(row.runId,'release-auto'),
    ...gate.actionEnv(ROOT,row.runId,'tenonrail-release-auto',continuation,row.taskId)};
  record({...row,kind:'release-repair-resumed',repairRun:resume});
  console.log('[中控台] 恢复原派发中断的自动修红：'+resume);
  const recovered=require('child_process').spawnSync(process.execPath,
    [path.join(__dirname,'tenonrail-release-auto.cjs'),...continuation],
    {cwd:ROOT,env:{...process.env,...credential},stdio:'inherit',windowsHide:true});
  if (recovered.error) throw recovered.error;
  return recovered.status ?? 1;
}

async function runLong(id, args) {
  const intent = INTENTS.intents.find(item => item.id === id);
  if (!intent || !backgroundAction(intent, args)) return 2;
  const grant = require('./lib/tenonrail-console-gate.cjs').verify(process.env,
    id === 'release' ? 'release-auto' : intent.machine);
  if (!grant.ok || grant.runId !== process.env.TENONRAIL_CONSOLE_RUNID ||
      !require('./lib/tenonrail-console-gate.cjs').verifyAction(ROOT,machineCommand(intent),args).ok) return 7;
  const runId = grant.runId;
  const lock=require('./lib/tenonrail-deploy-state.cjs').withProjectLock;
  try { return await lock(ROOT,'console-run:'+runId,()=>runClaimedLong(id,args,intent,runId)); }
  catch(error) {
    if (error.code !== 'EADDRINUSE') throw error;
    console.error('[中控台] 原任务已由另一个后台作业接管');
    return 6;
  }
}

function runClaimedLong(id,args,intent,runId) {
  const all=readRows();
  const claim=id==='release' && args[0]==='继续自动修红' ? writerClaim(pendingRepair(runId),args,all) : null;
  if (id==='release' && args[0]==='继续自动修红' && !claim) return 7;
  const planned = all.findLast(row => row.runId === runId && (!claim || row.kind==='planned'));
  if (!planned || planned.kind !== 'planned' || planned.intentId !== id) return 7;
  const row = { runId, input: planned.input, intentId: id, machine: intent.machine,
    pid: process.pid, log: jobLog(claim ? runId+'-'+claim.repairWriter : runId),
    taskId:planned.taskId, project:planned.project, ...claim };
  record({ ...row, kind: 'running' });
  let exitCode = 1;
  try {
    const result = require('child_process').spawnSync(process.execPath,
      [path.join(__dirname, machineCommand(intent) + '.cjs'), ...args],
      { cwd: ROOT, env: process.env, stdio: 'inherit', windowsHide: true });
    if (result.error) throw result.error;
    exitCode = result.status ?? 1;
    if (id==='release' && exitCode!==0 && exitCode!==6 && !BUS.releaseCancelled(runId)) {
      const state=require('./lib/tenonrail-deploy-state.cjs').readState({strict:true});
      const resume=resumeTarget(state,row,result.status===3,!!result.signal || [1,3].includes(result.status));
      if (resume) exitCode=continueRepair(row,resume);
    }
  } finally {
    // 失败轮已入库，但监督还在按单施工。守望退出时不伪造整笔任务的失败终态。
    if (id!=='release' || !pendingRepair(runId)) finishLong(row,args,exitCode);
  }
  return exitCode;
}

function finishLong(row,args,exitCode) {
    const {runId,intentId:id}=row;
    const terminal={ ...row, kind: exitCode === 0 ? 'completed' : 'failed', exitCode };
    record(terminal);
    if (id==='release' && !BUS.releaseCancelled(runId)) {
      const watcher = require('./tenonrail-red-watch.cjs');
      let outcome;
      try { outcome = BUS.runStatus(runId).outcome; }
      catch (error) { console.error('[发版守望] 暂无法回读终态：'+error.message); }
      console.log(watcher.releaseNotice(terminal,readRows(),require('./lib/tenonrail-deploy-state.cjs').readState(),outcome));
    }
    if (id==='release' && exitCode===0 && row.taskId && row.project) {
      try {
        const recoveryRun = /^补齐本轮发版 --run=(\S+)$/.exec(args[0])?.[1];
        const archived = recoveryRun && BUS.recoveredTaskRelease(row.project,row.taskId);
        const settledRun = recoveryRun ? (archived?.runId===recoveryRun ? archived.consoleRunId : '') : runId;
        if (settledRun) require('./tenonrail-chain-run.cjs').settleRelease(row.taskId,row.project,settledRun);
      }
      catch (error) { console.error('[中控台] 走链终态未回写，可按原回执重新核对：'+error.message); }
    }
}

// 项目侧主动调用已安装的鲁班锁。安装器不从中心启动项目脚本；产品改动仍由本中控授权派发。
function checkInstalledWorkflow(root, intent, args, env = process.env) {
  const home = env.TENONRAIL_HOME;
  const registry = env.TENONRAIL_PROJECTS_FILE || path.join(root,'config','projects','registry.json');
  if (!home || !path.isAbsolute(home) || !path.isAbsolute(registry)) throw Error('需要指定已安装的 TENONRAIL_HOME 及绝对项目登记路径');
  let action;
  let subject;
  let input;
  if (intent === 'draft' && args.length === 1 && args[0].startsWith('--ask=')) {
    action = '--draft-preview';
    input = args[0].slice(6);
  } else if (intent === 'cut' && args.length === 1 && /^docs\/.+\.md$/u.test(args[0])) {
    action = '--cut-readiness';
    subject = args[0];
  } else throw Error('独立安装接入需要点名写稿 --ask=需求或落刀 docs/稿.md');
  function invoke(command, value, stdin) {
    const argv = [path.join(home,'tenonrail-package.cjs'),'run',home,path.join(home,'issuer-public.pem'),
      registry,command,'--workspace='+root];
    if (value) argv.push(value);
    const result = require('node:child_process').spawnSync(process.execPath, argv, {
      cwd: root, input: stdin, encoding:'utf8', windowsHide:true, timeout:30000, maxBuffer:4*1024*1024
    });
    if (result.status !== 0) throw Error(String(result.stderr || result.error?.message || '项目未接管').trim().slice(0,400));
    return result.stdout.trim();
  }
  if (path.relative(fs.realpathSync(root),fs.realpathSync(invoke('--project-root')))) throw Error('本中控根与登记项目不一致');
  const {receipt} = JSON.parse(invoke(action,subject,input));
  if (!receipt || receipt.outcome !== 'ok' || receipt.workflow !== action.slice(2)) throw Error('安装包没有返回本流程的通过凭据');
  return {id:receipt.id, project:receipt.project, version:receipt.version, workflow:receipt.workflow};
}


// 受控 Windows 启动器只传文件名与摘要。中控验全文后统一签发原有 --ask 动作。
function draftAskArgs(args,temporary = require('node:os').tmpdir()) {
  const files = args.filter(arg=>arg.startsWith('--ask-file'));
  if (!files.length) return args;
  const draft = INTENTS.intents.find(intent=>intent.id === 'draft');
  if (!draft.say.includes(args[0]) || files.length !== 1 || args.some(arg=>/^--ask(?:=|$)/.test(arg))) {
    throw Error('文件请求只供点名写稿，每次只接一个请求');
  }
  const entry = /^--ask-file=(tenonrail-ask-[a-f0-9]{32}\.txt)@([a-f0-9]{64})$/.exec(files[0]);
  if (!entry) throw Error('写稿文件须给会话临时文件名与 SHA-256');
  const file = path.join(fs.realpathSync(temporary),entry[1]);
  const stat = fs.lstatSync(file);
  const limit = 24 * 1024;
  if (!stat.isFile() || stat.nlink !== 1 || !stat.size || stat.size > limit) throw Error('写稿请求文件无效或超限');
  const fd = fs.openSync(file,'r');
  try {
    const current = fs.fstatSync(fd);
    if (current.dev !== stat.dev || current.ino !== stat.ino || current.size !== stat.size || current.nlink !== 1) {
      throw Error('写稿文件在读取前发生变化');
    }
    const buf = Buffer.alloc(stat.size + 1);
    const size = fs.readSync(fd,buf,0,buf.length,0);
    const body = buf.subarray(0,size);
    const digest = require('node:crypto').createHash('sha256').update(body).digest('hex');
    if (size !== stat.size || digest !== entry[2]) throw Error('写稿请求 SHA-256 发生变化');
    const ask = new TextDecoder('utf-8',{fatal:true}).decode(body);
    if (!ask.trim() || ask.includes('\0')) throw Error('写稿请求须含有效 UTF-8 正文');
    return args.map(arg=>arg === files[0] ? '--ask='+ask : arg);
  } finally { fs.closeSync(fd); }
}


const skillTaskId = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119}$/;

// 同一任务的状态、发版结果和回执是同一次只读查询。只接受完整的查询分句，不裁掉未知尾句。
function taskQuestion(text,context,requestedTask='') {
  const parts=text.trim().split(/[，,。！？?!；;\n]+/u).map(v=>v.trim()).filter(Boolean);
  if ([context.project,...context.aliases].includes(parts[0])) parts.shift();
  const status=/^(?:请(?:帮我)?|帮我|麻烦)?(?:查(?:询|看)?|看看|看)?(?:一下)?\s*(?:任务\s*)?([a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119})?\s*(?:这个|该|原)?(?:任务)?(?:的)?(?:现在|目前|当前)?(?:是)?(?:什么状态|状态(?:如何|怎么样了?)?|进度(?:如何|怎么样了?)?|结果(?:如何|怎么样了?)?|回执|发版结果)$/u;
  const result=/^(?:实际|这次|最终|已经)?(?:发版|发布)(?:是否|到底|已经)?(?:成功|完成|通过)(?:了)?(?:吗|没有|没)?$/u;
  let task=requestedTask, seen=false;
  for (const part of parts) {
    const m=status.exec(part);
    if (m) {
      if (m[1] && task && task!==m[1]) return '';
      task=task || m[1];
      seen=true;
    } else if (result.test(part)) seen=true;
    else if (!/^(?:(?:只|仅)(?:读|查询|查状态|回读)|不(?:触发|执行)?(?:修改|续跑|外发|发版|提交|落刀)(?:[、或和](?:修改|续跑|外发|发版|提交|落刀))*|(?:请)?(?:回报|返回|列出|给出)(?:你)?(?:实际)?(?:采用的)?(?:入口|原任务|任务号|派发回执|发版回执)(?:[、和及](?:入口|原任务|任务号|派发回执|发版回执))*)$/u.test(part)) return '';
  }
  return seen && task && skillTaskId.test(task) ? task : '';
}

// 原号可以在口令中或单独传来。带号的续接只读原任务，不准把多余的操作交给其他意图。
function resumeQuestion(text,context) {
  const parts=text.trim().split(/[，,。！？?!；;\n]+/u).map(v=>v.trim()).filter(Boolean);
  if ([context.project,...context.aliases].includes(parts[0])) parts.shift();
  const match=/^(?:请(?:帮我)?|帮我|麻烦)?(?:继续(?:处理)?|接着做|续接|恢复)\s*(?:(?:原|上次的?|这个)?任务(?:号)?[：:]?\s*)?([a-zA-Z0-9_][a-zA-Z0-9_.-]{0,119})\s*(?:(?:这个|该|原)?任务)?$/u.exec(parts.shift()||'');
  if (!match || !skillTaskId.test(match[1])) return '';
  for (const part of parts) {
    if (!/^(?:(?:只|仅)(?:读|回读|读回|查看|查询)(?:原|该)?(?:任务)?(?:进度|状态|回执|结果)(?:[和及](?:发版|发布)?(?:结果|回执))?|不要(?:发起|执行)?(?:续发|修改|发版|外发|提交)(?:[、或和](?:新的)?(?:续发|修改|发版|外发|提交))*)$/u.test(part)) return '';
  }
  return match[1];
}

// 受理多项故障只授予取证能力。原话中的产品偏好和假设不构成施工授权。
// 故障后单独一句“查清并修好”仍是同一项排障。保留完整原话传给排障与后续核对。
// “不要覆盖他人改动”限制写入范围，不否定查因。只识别末句的单一请求，
// 不把历史叙述、只读要求、追加操作、发布或第三方建议转成施工授权。
function singleRepairReport(text){
  if(/[?？\n]|--/u.test(text))return false;
  const clauses=text.split(/[。！!，,；;]/u).map(x=>x.trim()).filter(Boolean);
  if(clauses.length<2)return false;
  const protect=/^(?:请|注意|同时注意)?(?:不要|别|禁止|不得|不能)覆盖(?:其他人|同事|他人|别人)的?(?:工作|改动|代码|修改)$/u;
  if(protect.test(clauses.at(-1)))clauses.pop();
  const request=clauses.pop()||'';
  if(!/^(?:请(?:帮我|你)?|麻烦(?:你|帮我)?|帮我|你来)?(?:(?:基于|依据|根据|按照)(?:已有|现有|原有|前面|之前)(?:的)?(?:材料|证据|记录|信息|日志))?(?:(?:查清|查明|定位|检查|排查)(?:原因|根因|问题)?并)?(?:把(?:它|这个问题|问题|故障))?(?:修好|修复|处理好|解决)(?:它|这个问题|该问题|问题|故障)?$/u.test(request))return false;
  const body=clauses.join('。');
  if(!body || /[“”‘’「」"']|不要|别动|不许|先别|暂不|禁止|仅|只读|只查|只看|不改|不用|不能|可否|能否|是否|能不能|为什么|如何|建议|请|麻烦|帮我|取消|任务|进度|回执|撤单|继续|交接|发布|发版|落刀|写稿|开刀|提交|授权|上架|支付|部署|上传|外发|入库|执行|推送|上线|打包|升号|热更|删除|新增|开发|添加|改为|改成|调整|更改|替换|再改|顺便|同时|另外|修复|修好|处理好|解决/u.test(body))return false;
  if(/修改/u.test(body.replace(/(?:已|曾|曾经|试了|先前|之前|此前)(?:经|过|多次|好几次|数次|几次|反复)*修改(?=过|后|。|$)/gu,'')))return false;
  return /(?:应用|客户端|网页|页面|界面|接口|表单|列表|按钮|播放器|组件|模块|功能|首页|登录)/u.test(body)
    && /(?:异常|失败|出错|报错|黑屏|卡死|无响应|没(?:有)?反应|错乱|被覆盖|又把.{1,24}覆盖|丢失|重置|不同步|不一致|空白|失效|闪退|无法|不生效)/u.test(body);
}

function diagnosticReport(text) {
  const s=text.trim();
  if(/查(?:看)?任务|看进度|看回执|撤销|取消(?:原|本次|当前)?任务|接着上次|发个版|打包|上传|修好后|执行命令|别查|不要排障/.test(s))return false;
  if(/--[a-z]|发版|发布|升号|外发|入库|落刀|写稿|上架|支付|删库|部署|提交代码|撤单|继续任务|取消任务|新增|开发|添加|改成|修改|调整|不要查|禁止查|先别查|不查日志|不用查|禁止排障|查进度|查状态/iu.test(s))return false;
  if (/^(?:看日志|查日志|排障|上排障机)(?:[：:\s]|$)/u.test(s))return true;
  const subject=/播放|作品|首页|客户端|状态栏|APP|迷你条|切曲/iu.test(s);
  const symptom=/错曲|播错|漂移|串歌|不播放|没(?:有)?(?:跟随|切换|更新|同步)|上一曲|来回跳|不跟|不对|白字|白色的|失效|闪退|报错|黑屏|异常|失败/u.test(s);
  const analyze=/(?:先|只|整个|整体|请|帮我|来)(?:整个|整体)?(?:分析|排查|查一下|诊断)|查(?:一下)?日志/u.test(s);
  return subject && symptom && analyze && !/^(?:查账|查任务|继续|取消|修好)/u.test(s)
    && !/(?:顺便|同时|然后|再帮我|请你?)(?:改|修复|删除|取消)/u.test(s);
}

function debugReadArgs(args) {
  const keys=args.map(a=>a.split('=',1)[0]);
  if(!keys.length || new Set(keys).size!==keys.length)return false;
  if(!args.every(a=>a==='--auto'||/^--(?:text|symptom)=\S/u.test(a)
    || /^--hours=(?:\d{1,2}(?:\.\d+)?)$/.test(a)&&Number(a.slice(8))>0&&Number(a.slice(8))<=72
    || /^--(?:apk|ota)=[\d.]{1,24}$/.test(a) || a==='--dump=.tmp-crash-logs.json'
    || /^--(?:since|until)=\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d)?$/.test(a)))return false;
  if(keys.includes('--hours')&&keys.some(k=>k==='--since'||k==='--until'))return false;
  const paired=keys.includes('--auto')===keys.includes('--symptom');
  return paired && !(keys.includes('--text')&&keys.includes('--auto')) &&
    keys.some(k=>['--text','--auto','--hours','--since','--dump'].includes(k));
}

function skillIntent(text) {
  // 仅在明确的单项修改中分离催促和要求报告交付状态的措辞。
  // 仅用于分类，原话、执行参数与摘要不变，不能据此同意发布或宣告完成。
  const expedited=text.replace(/^(?:赶时间|时间紧(?:迫)?|着急)[，,。！!]\s*/u,'')
    .replace(/[。！!，,]\s*(?:请)?(?:尽快|及时)?(?:告诉我|告知我|说明)(?:能否|是否可以)交付[。！!]*$/u,'');
  const wrapped=expedited!==text && /^(?:请(?:帮我)?|帮我|麻烦(?:帮我)?|我要|我想)?\s*(?:把[^，,。！？!\n]+?改|修改|调整|新增|添加|增加)/u.test(expedited);
  const body=wrapped?expedited:text;
  if (wrapped && (/[？?]|不要|不改|别改|不用|先别|暂不|仅评估|只看|只问|发版|发布|上传|外发|入库|落刀|交付|执行|提交|授权|上线|然后|另外|并且|顺便|同时|还要|再改|能否|是否|可否|取消|--/u.test(body))) return '';
  const command = body.replace(/^(?:请(?:帮我)?|帮我|麻烦(?:帮我)?|我要|我想)\s*/u, '').replace(/[。！!？?]+$/u, '').trim();
  function control(command) {
    if (/^(?:查账|查看任务|(?:查|查看|查询|看看|看)(?:一下)?(?:上次的?|原|当前|现在)?(?:任务的?)?(?:回执|状态|进度|结果)|任务状态|(?:现在|这次)?怎么样了|现在怎样|(?:进展|进度)(?:如何|怎么样了?)|做到哪(?:了|一步)?|上次做到哪)$/u.test(command)) return 'status';
    if (/^(?:继续|接着做|继续处理|接着上次做|(?:接着|继续|续接|恢复)(?:原|上次的?|这个)?任务)$/u.test(command)) return 'continue';
    if (/^(?:取消任务|取消这项任务|取消原任务|撤单)$/u.test(command)) return 'cancel';
    return '';
  }
  const whole=control(command);
  if (whole) return whole;
  if(/(?:别动|不要动|不准动|不许动)(?:代码|文件|产品|工作区)|(?:^|[，,。；;])\s*(?:仅限)?只读(?:$|[，,。；;])/u.test(command))return '';
  if(singleRepairReport(text)||diagnosticReport(command))return 'debug';
  if (/^(?:继续|接着做|续接|恢复)(?:\s|[a-zA-Z0-9_]|任务|原任务|上次任务)/u.test(command)) return '';
  // 单意图和复合请求复用同一组控制口令，避免查状态、继续或撤单被排障吞掉。
  if (/--[a-z]|升号|外发|部署|提交代码|入库|落刀|发个版|打个包|交付商店包|发布出去/iu.test(command)) return '';
  const clauses=command.split(/(?:[，,。；;！!、\n]|然后|并且?|另外|还要|再|接着(?!做|上次|任务|原|这个)|(?=接着(?:做|上次|任务|原|这个)))/u)
    .map(v=>v.trim().replace(/^(?:先|请(?:帮我)?|帮我|顺带|另外|还要|也|麻烦(?:帮我)?)\s*/u,'')).filter(Boolean);
  if (clauses.some(v=>/^(?:继续(?:处理)?|接着做|续接|恢复|查(?:看|询)?|取消)\s*(?:(?:原|这个)?任务(?:号)?[：:]?\s*)?[a-zA-Z0-9_][a-zA-Z0-9_.-]*(?:\s*(?:这个|该|原)?任务|$)/u.test(v))) return '';
  if (clauses.length>1 && (clauses.some(control)
      || clauses.slice(1).some(v=>/^(?:报个\s*bug|排障|排查|修复|新增|增加|加个|添加|开发|修改|调整|改成|写稿|取消任务|继续任务|查(?:看|询)?(?:任务)?(?:回执|状态|结果|进度)|(?:给|在)[^\n，。]{1,24}(?:新增|增加|添加|加|改))/iu.test(v)))) return '';
  // 已报告实测故障后要求核查原因和其他平台的同一表现，只派发 --text 排障。
  // 不裁剪落账或交接的原话。单独的疑问、追加改动或外发仍由原来的拒绝规则处理。
  const inspect=/[。！!，,]\s*(?:请|可|麻烦)?(?:再)?(?:核查|核对|检查|排查|确认|看看)(?:一下)?([^。！!？?\n]+)$/u.exec(command);
  if (inspect && /(?:为什么|为何|原因|是否|是不是)/u.test(inspect[1])) {
    const report=command.slice(0,inspect.index);
    const question=inspect[1];
    if (/(?:不要|禁止|先别|暂不|只看|仅观察|顺便|同时|或者|发版|发布|上线|热更|打壳|升号|上架|付款|删库|删除|取消|继续任务|--)/u.test(command)
        || /(?:修复|修好|调整|新增|增加|添加|开发|写稿|落刀|入库|执行|提交|上传|更新|支付|查库|下架|部署|改成|更改)/u.test(command)
        || /(?:^|[。！!，,、；;])\s*(?:请|帮我|先|然后|再|并)*修改/u.test(report)) return '';
    if (/(?:实测|实机|复现|实际测试)/u.test(report)
        && /(?:网页|客户端|APP|页面|首页|播放|按钮|功能|接口)/iu.test(report)
        && /(?:未实现|没(?:有)?实现|不生效|未生效|失效|故障|报错|黑屏|闪退|不显示|没有显示|失败|异常)/u.test(report)
        && !/(?:以及|另外|如何|为什么|能否|[？?])/u.test(report)
        && /^(?:网页端?|客户端|APP端?|安卓端?|iOS端?|手机端)?(?:为什么|为何|原因|是否|是不是)[^，,、；;和及]{0,36}(?:[，,]?(?:以及|和)[，,]?(?:网页端?|客户端|APP端?|安卓端?|iOS端?|手机端)(?:是否|是不是)也?[^，,、；;和及]{0,26})?$/iu.test(question)
        && !/改/u.test(question)) return 'debug';
    // 混合意图不回退到宽泛的报错或改稿匹配。
    return '';
  }
  /* 2026-12-19 主人令：0 门槛起手拦——"为什么XXX不显示/白字"是排障需求，不是纯问句。
     原规则把含"为什么"的一律拒掉，导致 Skill 入口接不住自然语言、装上就卡第一步。
     正路：为什么 + 产品上下文 + 故障现象 = debug；其余疑问仍按原规则拒绝。 */
  const whyDebug = /(?:为什么|为何)/u.test(command)
    && /(?:\b(?:content|api|includes|mobile|pay|download)\/|应用|客户端|网页|首页|主页|首屏|页面|页签|播放|笔记|按钮|列表|界面|功能|接口|服务端|鉴权|日志|登录|下载|用户|任务|项目|状态栏)/iu.test(command)
    && /(?:闪退|黑屏|报错|卡死|卡顿|失效|失败|异常|(?:没有|未能?|不)显示|显示不出来|加载不出|无法加载|白字|白色|丢失|(?:没(?:有)?|无)(?:反应|响应)|不生效|没(?:有)?按要求(?:淡入|淡出))/u.test(command);
  if (/不要|禁止|先别|暂不|只看|仅观察|顺便|同时(?![ \t]*(?:上移|升到|升至|上升|淡入|淡出|平移))|或者|以及|发版|发布到|上线|热更|打壳|上架|付款|删库|删除数据/u.test(command) ||
      /[？?]$/u.test(text) || (!whyDebug && /(?:能否|可否|能不能|要不要|如何|怎么做|为什么)/u.test(command))) return '';
  if(command.includes('scripts/') && /^(?:修改|调整|更新|读取|获取)/u.test(command)){
    const target=require('./lib/tenonrail-task-baseline.cjs').machineTarget(text);
    if(target)return target.file && !/撤稿|修稿|执行命令|取消任务|发布|上传|提交|授权|支付|清空|删除|--|[？?]/u.test(command)?'draft':'';
  }
  const productContext = /(?:\b(?:content|api|includes|mobile|pay|download)\/|应用|客户端|网页|首页|主页|首屏|页面|页签|播放|笔记|按钮|列表|界面|功能|接口|服务端|鉴权|日志|登录|下载|用户|任务|项目)/iu.test(command);
  const declaredBug = /^(?:排障|上排障机|看日志)(?:[：:\s]|$)|^(?:有(?:一)?个|遇到(?:一)?个|报(?:一)?个)?\s*(?:bug(?:\b|[：:])|故障[：:]|报错[：:])|^(?:闪退|黑屏|报错|卡死)(?:了|[。！!\s]|$)/iu.test(command);
  const titledBug = /^(?:做|处理|解决)\s*(?:一)?个\s*(?:小(?:的)?\s*)?(?:bug\s*(?:修复)?|故障修复)\s*[。！!：:\n]/iu.test(command);
  const fault=/(?:闪退|黑屏|报错|卡死|卡顿|失效|失败|异常|(?:没有|未能?|不)显示|显示不出来|加载不出|无法加载|(?:图片|内容|数据)丢失|(?:没(?:有)?|无)(?:反应|响应)|不生效|没(?:有)?按要求(?:淡入|淡出))/u;
  const report = productContext && (/^(?:修复|排查).+/u.test(command) || fault.test(command));
  const draft = productContext && /^(?:[给在].{1,45}?(?:增加|添加|新增|加)|增加|添加|新增|加个|添加个|开发|实现|修改|调整|更新|把.{1,60}?改|写稿)(?:\S|\s)+/u.test(command);
  // 描述一次新增或修改操作之后出现的故障，不能据首词直接创建功能稿。
  if (draft && clauses.slice(1).some(v=>/^(?:首页|主页|播放页|笔记|按钮|列表|登录|接口|网页|客户端|APP)/iu.test(v) && fault.test(v))) return '';
  if (draft && report && /^(?:新增|添加|修改|更新)[^，,。！？?!]{1,28}后(?:出现|就|会)?(?:内容丢失|数据丢失|闪退|黑屏|卡死|报错|没反应|无响应)了?$/u.test(command)) return 'debug';
  if (wrapped && (!draft || report)) return '';
  return draft ? 'draft' : declaredBug || report || (productContext && titledBug) || whyDebug ? 'debug' : '';
}

function skillProject(dir, wanted) {
  const real = input => fs.realpathSync.native(input);
  const same = (a,b) => {
    const rel = path.relative(a,b);
    return !rel || (!path.isAbsolute(rel) && !rel.startsWith('..'+path.sep) && rel !== '..');
  };
  const input = real(dir);
  const machineRoot = real(ROOT);
  const registryFile = path.join(ROOT,'config/projects/registry.json');
  const projects = JSON.parse(fs.readFileSync(registryFile,'utf8')).projects
    .filter(p => p && p.takenOver === true && p.projectHome && p.project)
    .flatMap(p => {
      try { return [{ ...p, realHome:real(p.projectHome) }]; }
      catch { return []; }
    });
  const containing = projects.filter(p=>same(p.realHome,input))
    .sort((a,b)=>b.realHome.length-a.realHome.length);
  if (containing.length > 1 && !path.relative(containing[0].realHome,containing[1].realHome)) throw Error('当前目录对应多个项目');
  const named = wanted ? projects.filter(p=>p.project===wanted || p.aliases?.includes(wanted)) : [];
  if (wanted && named.length!==1) throw Error('指定项目未接管或名称不唯一');
  if (containing.length && named.length && containing[0].project!==named[0].project) throw Error('目录与指定项目不一致');
  const target = containing[0] || (same(machineRoot,input) ? (named[0] || (projects.length===1 ? projects[0] : null)) : null);
  if (!target) throw Error('无法由当前目录唯一确定已接管项目；从项目目录进入，或在机器仓点名项目');
  if (projects.filter(p=>p.project===target.project || !path.relative(target.realHome,p.realHome)).length!==1)
    throw Error('项目名或根目录重复登记');
  return { registryFile, machineRoot, project:target.project, projectHome:target.realHome, aliases:(target.aliases || []).filter(name=>projects.filter(p=>p.project===name || p.aliases?.includes(name)).length===1) };
}

// 调用环境提示仅用于同独立的宿主记录比对。继承变量、预演和 CLI 都不能证明自然选中。
function skillCaller(env=process.env) {
  const unknown={source:'environment',host:null,windowDigest:null};
  const host=require('./lib/tenonrail-host-notify.cjs').detectHost(env).id;
  const isGrok=host==='grok-build';
  if (!['codex','workbuddy','grok-build'].includes(host) || env.CLAUDE_SESSION_ID || env.DSH_SESSION_ID) return unknown;
  if (!isGrok && env.CURSOR_SESSION_ID) return unknown;
  if (!isGrok && env.CURSOR_AGENT==='1' && /[\\/]\.grok[\\/]agent-host-daemon[\\/]/i.test(String(env.CURSOR_AGENT_STORE_FILES_DIR||''))) return unknown;
  const isCodex=host==='codex';
  if (isCodex ? env.CODEBUDDY_SESSION_ID || env.WORKBUDDY_APP_VERSION
      : isGrok ? env.CODEX_THREAD_ID || env.CODEX_SESSION_ID || env.CODEBUDDY_SESSION_ID || env.WORKBUDDY_APP_VERSION
      : env.CODEX_THREAD_ID || env.CODEX_SESSION_ID) return unknown;
  const ids=new Set((isCodex?[env.CODEX_THREAD_ID,env.CODEX_SESSION_ID]:isGrok?[env.CURSOR_CONVERSATION_ID]:[env.CODEBUDDY_SESSION_ID])
    .filter(v=>typeof v==='string' && v.trim()).map(v=>v.trim()));
  if (ids.size>1) return unknown;
  const [id]=ids;
  const windowDigest=id ? require('node:crypto').createHash('sha256').update(JSON.stringify([host,id])).digest('hex') : null;
  return {source:'environment',host,windowDigest};
}

function skillOrigin(rows,context,taskId) {
  return require('./lib/tenonrail-skill-read.cjs').skillOrigin(rows,context,taskId);
}

// 计量是只读投影，不参与原终态、签收摘要及重试决策。只认本项目，按派发查时不取邻单。
function statusReadings(project,taskId,runId,book) {
  const absent={band:null};
  if (!project || (!taskId && !runId)) return absent;
  try {
    const source=book || BUS.inspect();
    if (source.readError || source.damagedLines.length) return absent;
    const readings=require('./lib/tenonrail-task-readings.cjs');
    const board=readings.taskBoard(readings.liveRows(source.rows),{project,taskId,runId:taskId ? undefined : runId});
    const band=runId ? board.history.find(b=>b.runId===runId) : board.current;
    if (!band || !band.taskId || !band.state) return absent;
    const q=board.codex;
    const requests=q && {scope:q.scope,linked:q.linked,runs:q.runs,distinct:q.distinct,observed:q.observed};
    return {band,...(taskId?{taskUsage:{coverage:board.coverage,total:board.total,...(requests?{requests}:{})}}:{})};
  } catch { return absent; }
}

// 只在登记过的项目内检索。无命中或时态冲突时不可穿透到跨项目的全文检索。
function messageMemory(text,scope,route,contract) {
  const inheritedTask=process.env.TENONRAIL_TASK_ID || '';
  if (inheritedTask && inheritedTask!==scope.taskId) {
    const gate=require('./lib/tenonrail-console-gate.cjs'), inherited=gate.taskContract(ROOT,inheritedTask);
    gate.checkWindow(ROOT,inherited,skillCaller().windowDigest);
    if (inherited && (inherited.mode!=='modify' || inherited.targets.length || inherited.window))
      throw Error('记忆操作须保留原契约及项目任务范围');
  }
  const memory=require('./lib/tenonrail-machine-memory.cjs');
  const restricted=contract && (contract.mode!=='modify' || contract.targets.length);
  if(route==='record' && restricted) throw Error('当前任务契约不允许写入机器记忆');
  if(route==='query') return memory.query(text,{...scope,turns:true,consult:!restricted});
  return memory.acceptTurns(text,scope);
}
async function skillRequest(argv) {
  const flags = ['--skill-request=','--skill-dir=','--skill-project=','--skill-version=','--task-id='];
  const matches = flag => argv.filter(arg=>arg.startsWith(flag));
  const value = flag => matches(flag)[0]?.slice(flag.length) || '';
  const receipt={entry:'scripts/tenonrail-console.cjs --skill-request',caller:skillCaller()};
  // 正式受理与预演使用同一份核对计划，仅随本次成功响应返回。它不能批准动作或写回派发账。
  let reviewPlan;
  const respond = (info,code) => {
    const checklist=info.ok&&reviewPlan?{advice:reviewPlan}:{};
    console.log('[技能入口] '+JSON.stringify({...receipt,...info,...checklist}));
    return code;
  };
  const deny = message=>respond({ok:false,kind:'refused',why:message},7);
  if (argv.some(a=>a!=='--skill-preview' && !flags.some(f=>a.startsWith(f)))
      || argv.filter(a=>a==='--skill-preview').length>1 || flags.some(f=>matches(f).length>1)) return deny('技能请求参数不唯一或含未知参数');
  const text = value('--skill-request=');
  const version = value('--skill-version=');
  const requestedTask = value('--task-id=');
  if (!text.trim() || text.length>12000 || /[\x00-\x08\x0b-\x1f]/u.test(text)
      || !/^\d+\.\d+\.\d+(?:[-+.][a-zA-Z0-9.-]+)?$/.test(version)
      || (requestedTask && !skillTaskId.test(requestedTask))) return deny('请求正文、技能版本或任务号不合法');
  const decision=/^已拍板[：:]\s*(.+)$/u.exec(text.trim())?.[1]?.trim();
  if (decision && (!requestedTask || !decision || /(?:待拍板|待确认|--|[\x00-\x1f])/u.test(decision))) return deny('补充拍板须使用原任务及明确的产品内容');
  const analysisOnly=/^(?:仅分析|只做写稿分析)[：:]\s*(.+)$/u.exec(text.trim())?.[1];
  let context;
  try { context=skillProject(value('--skill-dir=') || process.cwd(),value('--skill-project=')); }
  catch (error) { return deny(error.message); }
  Object.assign(receipt,{version,project:context.project,projectHome:context.projectHome,machineRoot:context.machineRoot,
    requestDigest:require('node:crypto').createHash('sha256').update(text).digest('hex')});
  // 自然语言的“压测”仅展示范围与本项目待办。运行、重交、复验仍须明确动作。
  if(!decision&&!analysisOnly&&/^(?:压测|技能压测|压力测试|查看压测待办|压测待办|压测计划)$/.test(text.trim())){
    const preview=argv.includes('--skill-preview');
    const view={intent:'pressure',action:'压测',kind:preview?'preview':'read',taskId:requestedTask,
      authorize:false,readOnly:true,workflow:{steps:['核对冻结条件','隔离压测','复算原件','进化机接手','同号交件与复验'],
        next:'node scripts/tenonrail-console.cjs 压测 --exec --pressure-pending'}};
    if(preview)return respond({...view,ok:true},0);
    try{
      memoryAuthority(requestedTask||process.env.TENONRAIL_TASK_ID);
      const queue=require('./tenonrail-evolution-machine.cjs').pressureStatus();
      if(queue.project!==context.project)return deny('当前项目和压测任务不符');
      const items=queue.items.filter(r=>!requestedTask||r.taskId===requestedTask)
        .map(({taskId,tag,mode,reason,delivered})=>({taskId,tag,mode,reason,delivered}));
      const rows=require('./tenonrail-red-lab.cjs').pressureProtocol().plan.trials;
      if(requestedTask&&!items.length)return respond({...view,ok:false,kind:'not-found',why:'原任务不在当前待办中'},3);
      return respond({...view,ok:true,trials:rows.length,recovery:rows.filter(r=>r.recovery).length,items},0);
    }catch(error){return deny(error.message);}
  }
  if (!decision && !analysisOnly && require('./lib/tenonrail-rule-sources.cjs').isQuestion(text)) {
    const rules=require('./lib/tenonrail-rule-sources.cjs'),preview=argv.includes('--skill-preview');
    return respond({ok:true,kind:preview?'preview':'read',taskId:requestedTask,intent:'ask',action:rules.title,
      ...(preview?{}:{sources:rules.inventory({project:context.projectHome})})},0);
  }
  const reading=decision || analysisOnly ? '' : taskQuestion(text,context,requestedTask);
  if (!reading && requestedTask && taskQuestion(text,context)) return deny('问题中的任务号与指定任务不一致');
  const resume=decision || analysisOnly ? '' : resumeQuestion(text,context);
  if (resume && requestedTask && requestedTask!==resume) return deny('续接的原任务号与指定任务不一致');
  const matched=reading ? 'status' : resume ? 'continue' : decision ? 'draft' : skillIntent(analysisOnly || text.trim());
  const projection=!matched && !decision && !analysisOnly && require('./lib/tenonrail-skill-read.cjs').skillReadProjection(text,context,requestedTask);
  if(projection?.deny)return deny(projection.deny);
  const intent=matched || (projection?.taskId?'status':'');
  const lookup=!projection && !intent && !decision && !analysisOnly && require('./lib/tenonrail-machine-memory.cjs').turnRoute(text);
  const inheritedTask=process.env.TENONRAIL_TASK_ID || '';
  function memoryAuthority(task) {
    const gate=require('./lib/tenonrail-console-gate.cjs');
    if (task && !skillTaskId.test(task)) throw Error('记忆任务号不合法');
    const contract=gate.taskContract(ROOT,task);
    gate.checkWindow(ROOT,contract,receipt.caller.windowDigest);
    return contract;
  }
  if (lookup) {
    const scope={project:context.project,taskId:requestedTask||inheritedTask};
    if(argv.includes('--skill-preview'))return respond({...scope,ok:true,kind:'preview',action:'机器记忆馆'},0);
    try {
      const contract=memoryAuthority(scope.taskId);
      const memory=messageMemory(text,scope,lookup,contract);
      return respond({...scope,kind:'memory',ok:memory.ok,memory},memory.ok?0:3);
    } catch (error) {return deny(error.message);}
  }
  if (analysisOnly && intent!=='draft') return deny('分析请求只接受明确的产品写稿需求');
  if(!decision&&(projection||argv.includes('--skill-preview'))){
    const plan=require('./lib/tenonrail-draft-stage-guide.cjs').evidencePlan(text);
    reviewPlan=projection?require('./lib/tenonrail-skill-read.cjs').skillReadAdvice(projection,plan):plan;
  }
  if(projection){
    const {mode,steps,next,taskId=''}=projection;
    if(inheritedTask && taskId && inheritedTask!==taskId)return deny('交接不得切换当前任务');
    if(requestedTask && !taskId)return deny('请按原任务号单独查询结果');
    Object.assign(receipt,{authorize:false,readOnly:true,mode});
    const view={request:text,taskId,intent:taskId?'status':'ask',action:taskId?'任务回读':'只读核对',
      workflow:{steps,next},checked:false,canResume:false};
    if(argv.includes('--skill-preview'))return respond({...view,ok:true,kind:'preview'},0);
    if(!taskId){
      if(mode==='handover')return respond({...view,ok:false,kind:'not-found',why:next},3);
      return respond({...view,ok:true,kind:'read'},0);
    }
    try {
      const gate=require('./lib/tenonrail-console-gate.cjs');
      gate.checkWindow(ROOT,gate.taskContract(ROOT,taskId),receipt.caller.windowDigest);
    } catch(error){return deny(error.message);}
  }
  if (!intent) return deny('当前请求未识别为单一、明确的技能操作');
  const preview=argv.includes('--skill-preview');
  const begin=intent==='debug' || intent==='draft';
  const taskId=reading || resume || projection?.taskId || requestedTask || (begin && !preview ? require('node:crypto').randomUUID() : '');
  if (!taskId && (intent==='cancel' || intent==='continue')) return deny('请点名原任务号');
  const taskFile=process.env.TENONRAIL_CONTINUE_SHADOW || (process.env.TENONRAIL_CONSOLE_SHADOW_BOOK
    ? process.env.TENONRAIL_CONSOLE_SHADOW_BOOK+'.tasks' : undefined);
  const base={...receipt,taskId,intent,request:text};
  // 受理普通工作流时，也能从独立陈述句抽取候选。先有原任务凭据，抽错不能中断工作流。
  function rememberAcceptedRequest() {
    try {
      const m=require('./lib/tenonrail-machine-memory.cjs');
      if(!text.split(/[。；;\r\n]+/).some(s=>/^(?:我(?:的|喜欢|偏好|习惯|希望)|目前|现在|当前|下一步计划)/.test(s.trim())
        && m.turnRoute(s)==='record')) return;
      base.memory=messageMemory(text,{project:context.project,taskId},'record',memoryAuthority(taskId));
    } catch {base.memory={ok:false,why:'记忆候选未收，保留原任务凭据'};}
  }
  const publicIntent = INTENTS.intents.find(i=>i.id===intent);
  const execArgs=begin && publicIntent ? [publicIntent.say[0],'--exec',
    ...(analysisOnly ? ['--analyze'] : []),(intent==='debug'?'--text=':'--ask=')+(analysisOnly || text)] : [];
  if (begin && (!publicIntent || !require('./lib/tenonrail-router-registry.cjs').callableIntent(require('./lib/tenonrail-router-registry.cjs').capabilityInventory(),publicIntent))) {
    return deny('中控缺少该动作的在册可执行入口');
  }
  const guide=begin?require('./lib/tenonrail-draft-stage-guide.cjs'):null;
  if(begin&&!decision)base.workflow=guide.workflowSpec(intent,analysisOnly||text);
  if(begin&&!preview&&!decision&&!analysisOnly)reviewPlan=guide.evidencePlan(text);
  if (preview) return respond({...base,ok:true,kind:'preview',action:begin ? publicIntent.machine : '任务回读'},0);
  try{if(!reading)require('./lib/tenonrail-console-gate.cjs').checkWindow(ROOT,null,receipt.caller.windowDigest);}
  catch(e){return deny(e.message+'，请在中控回读窗口契约');}
  if(begin){
    const gate=require('./lib/tenonrail-console-gate.cjs');
    const contract=gate.taskContract(ROOT,taskId);
    if(contract && (contract.mode!=='modify'||contract.targets.length))
      return deny('当前任务契约不允许启动工作流，未建工作区');
  }
  const tasks=require('./tenonrail-continue.cjs');
  const options={project:context.project,taskId,file:taskFile};
  const awaiting=cp=>cp?.from==='写稿机' && cp.stage==='产品内容待拍板' && cp.kind==='result'
    && cp.evidence==='draft-decision:'+require('node:crypto').createHash('sha256').update(JSON.stringify([context.project,taskId,cp.what])).digest('hex');
  const bound=row=>row.project===context.project && row.projectHome===context.projectHome && row.machineRoot===context.machineRoot;
  const readRelease=()=>!taskFile && taskId && BUS.taskReleaseStatus(context.project, taskId, input =>
    ['发版','升号发版','打壳发版','热更发版'].includes(releaseCommand(input || '', [])));
  if (intent==='status' || intent==='continue') {
    base.action='任务回读';
    const release = readRelease();
    if (release) {
      const { outcome, receipt, consoleRunId, at, notification, notificationState } = release;
      const state = outcome.state;
      const stages = { completed:'发版已归档', blocked:'发版已阻断', cancelled:'发版已取消',
        'repair-pending':'进化机已派单，等待监督交件', 'external-pending':'发版外部待核对', 'settlement-pending':'已发布，原轮修复待核销', 'no-changes':'发版无变更', unconfirmed:'发版凭据未确认',
        planned:'发版待启动', running:'发版进行中' };
      const canResume = state === 'blocked';
      const refused = intent === 'continue' && ['cancelled','unconfirmed'].includes(state);
      return respond({...base,...statusReadings(context.project,taskId,consoleRunId),origin:skillOrigin(readRows(),context,taskId),ok:!refused,kind:state==='cancelled'?'cancelled':'checkpoint',canResume,
        checkpoint:{project:context.project,taskId,at,what:'原轮发版',stage:stages[state],
          next:state==='repair-pending'?outcome.why:canResume?'按原任务复验红因':state==='settlement-pending'?'仅核对原轮交接，不再上传':state==='external-pending'?'核对原轮外部结果':'',
          receipt:{...receipt,consoleRunId,onlineRevision:outcome.onlineRevision || ''},
          release:{...outcome,notification,notificationState}}},refused ? 7 : 0);
    }
    const card=tasks.resumeCard(options);
    const selected=card.checkpoint?.taskId || taskId;
    const book=BUS.inspect(),rows=book.rows;
    if(card.code && !(card.code===3 && !selected && card.taskChoices?.length))return deny('任务账有异常，无法确认状态');
    const stage=selected && rows.findLast(row=>row.taskId===selected &&
      ['workflow-prepared','skill-started','workflow-blocked','skill-dispatched','skill-unconfirmed','skill-cancelled'].includes(row.kind));
    if(stage && !bound(stage))return deny('原任务的项目或机器身份不符');
    const stopped=stage?.kind==='skill-cancelled';
    const origin=skillOrigin(rows,context,selected);
    if(stage?.workflow && !stopped){
      const blocked=stage.kind==='workflow-blocked';
      if(!blocked && (stage.kind!=='skill-dispatched'||!origin))return deny('派发尚未取得可核对的终态');
      base.workflow=stage.workflow;
      if(stage.phase==='machine-analysis'){
        base.phase=stage.phase;
        base.delivered=false;
      }
      if (stage.intent==='debug' && stage.diagnostic) {
        base.diagnostic=stage.diagnostic;
        base.phase=stage.phase;
      }
      if(blocked || !card.ok || awaiting(card.checkpoint)){
        return respond({...base,ok:true,kind:'checkpoint',canResume:blocked,taskId:selected,origin,
          checkpoint:{project:context.project,taskId:selected,
            stage:blocked?(stage.workflow.stage==='needs-targets'?'待补目标文件':'基线待复验'):
              stage.intent==='debug'?(stage.exitCode===3?'排障待补证':stage.exitCode?'取数未完成':'已取证，尚未确认根因'):
              stage.exitCode!==0?'写稿派发未绿':stage.phase==='analyze'?'写稿分析已返回':'已派发',
            next:stage.workflow.next,runId:stage.runId,exitCode:stage.exitCode}},0);
      }
    }
    if(intent==='status'&&taskId&&!card.ok&&!stage&&(!taskFile||process.env.TENONRAIL_CONSOLE_SHADOW_BOOK)){
      const pressure=require('./lib/tenonrail-skill-read.cjs').pressureCheckpoint(book,context.project,taskId);
      if(pressure)return respond({...base,...pressure},pressure.ok?0:7);
    }
    return respond({...base,...(card.ok && !taskFile ? statusReadings(context.project,selected) : {}),taskId:selected,origin,ok:stopped?intent!=='continue':card.ok,
      kind:stopped?'cancelled':card.ok?'checkpoint':'not-found',
      checkpoint:stopped?undefined:card.checkpoint,choices:card.taskChoices,canResume:!stopped && card.canResume,
      why:stopped?'该任务已取消':undefined},stopped ? (intent==='continue'?7:0) : card.ok ? 0 : card.code || 3);
  }
  try {
    return await require('./lib/tenonrail-deploy-state.cjs').withProjectLock(context.projectHome,'skill-task-'+taskId,()=>{
      const card=tasks.resumeCard(options);
      if (card.code) return deny('任务账有异常，无法确认状态');
      const rows=readRows().filter(row=>row.taskId===taskId);
      const last=rows.findLast(r=>['workflow-blocked','workflow-prepared','skill-started','skill-dispatched','skill-unconfirmed','skill-cancelled'].includes(r.kind));
      if(last && !bound(last))return deny('原任务的项目或机器身份不符');
      if(last && ['workflow-prepared','skill-started','skill-unconfirmed'].includes(last.kind))return deny('原派发尚未核实，不能重复执行');
      const prior=last?.kind==='workflow-blocked'?last:null;
      if (last?.kind==='skill-cancelled') return respond({...base,ok:intent==='cancel',kind:'cancelled'},intent==='cancel'?0:7);
      if (intent==='cancel') {
        const release=readRelease();
        if (release) {
          const order=pendingRepair(release.consoleRunId);
          const deploy=require('./lib/tenonrail-deploy-state.cjs');
          const state=deploy.readState();
          if (!canStopRepair(release,order,state) || deploy.blocksNewRound(state) || deploy.reconciliationNeed(state).length)
            return deny('只可停止已失败、没有外发且仍待修复的发版续派');
          base.stoppedRelease={runId:order.runId,roundId:order.roundId,anchor:order.anchor};
        } else if (!card.ok && !prior) return deny('当前项目查不到原任务');
        record({...base,kind:'skill-cancelled'});
        return respond({...base,ok:true,kind:'cancelled'},0);
      }
      const retryAnalysis=base.workflow?.route==='machine-analysis' && !analysisOnly &&
        last?.kind==='skill-dispatched' && last.workflow?.route==='machine-analysis' && last.request===text;
      if(retryAnalysis && !skillOrigin(rows,context,taskId))return deny('原任务的机器首件或派发回执不可核实');
      if(last?.workflow?.route==='machine-analysis' && !retryAnalysis)
        return deny('机器目标的原要求或受理状态不一致，请按原任务查证');
      const supplement=prior && intent==='draft' && guide.supplement(prior,text);
      if(prior && prior.requestDigest!==receipt.requestDigest && !supplement)
        return deny('基线待复验，原任务不可更换请求');
      let request=text;
      if (decision) {
        if (!card.ok || !awaiting(card.checkpoint)) return deny('该项目的原任务没有待拍板的写稿请求');
        request=card.checkpoint.what.replace(/(?:待拍板|待主人拍板)[。！!]?\s*$/u,()=> '已拍板为'+decision);
        if (request===card.checkpoint.what || skillIntent(request)!=='draft' || request.length>12000)
          return deny('补充内容改变了原任务的写稿范围');
        execArgs[2]='--ask='+request;
        base.request=request;
      } else if (card.ok && !prior && !retryAnalysis) return respond({...base,ok:true,kind:'existing-task',workflow:last?.workflow||base.workflow,checkpoint:card.checkpoint},0);
      const previous=readRows().find(r=>r.kind==='skill-started' && r.taskId===taskId);
      if (previous && !(retryAnalysis && bound(previous))) return deny(previous.project!==context.project?'任务号属于其他项目':'原任务已认领，先查回执再续接');
      if (!analysisOnly && !decision && intent==='draft' && /(?:文案|样式|颜色|产品内容|定价|产品方案)[：:，,、\s]*(?:待拍板|待主人拍板)[。！!]?\s*$/u.test(text)) {
        const evidence='draft-decision:'+require('node:crypto').createHash('sha256')
          .update(JSON.stringify([context.project,taskId,text])).digest('hex');
        tasks.write({project:context.project,taskId,from:'写稿机',kind:'result',what:text,
          stage:'产品内容待拍板',next:'沿本任务补充已拍板的产品内容',evidence,eventId:evidence},taskFile);
        const original=require('./tenonrail-intent-map.cjs').capture(options,text,evidence);
        base.intentVersion=original.version;
        rememberAcceptedRequest();
        const pending=tasks.resumeCard(options);
        if (!pending.ok || !awaiting(pending.checkpoint)) return deny('未取回原任务的拍板检查点');
        return respond({...base,ok:true,kind:'checkpoint',canResume:true,checkpoint:pending.checkpoint},0);
      }
      // 原消息先于分析、隔离基线和排障。补充拍板单独留原句，不能用合成的 ask 替换首条。
      if (!analysisOnly && begin) {
        const map=require('./tenonrail-intent-map.cjs');
        const prev=map.revisions(options).at(-1);
        if (decision && (!prev || prev.effective!==card.checkpoint.what)) return deny('待拍板原消息不可回读，保留旧任务');
        const proof=map.capture(options,text,'skill:'+receipt.requestDigest,request,
          decision || supplement ? prev?.version : '');
        base.intentVersion=proof.version;
        rememberAcceptedRequest();
      }
      // 拍板后沿原请求重新确定范围。基线红仅保存本任务检查点，不派发到写稿。
      const spec=guide.workflowSpec(intent,analysisOnly||request);
      if(supplement || prior?.supplemented){
        base.supplemented=true;
        spec.acceptance=prior.workflow.acceptance;
        spec.plan=spec.plan.map(p=>({...p,expected:spec.acceptance}));
      }
      base.workflow=guide.workspace(spec,context,taskId);
      if(base.workflow.route==='planned'){
        base.workflow.workspacePolicy='为同任务复验保留隔离分支，仅看路线请用 --preview';
        if(base.workflow.baseline.passed){
          const {suites}=base.workflow.baseline;
          for(const item of base.workflow.plan)item.behavior=suites.uncovered.includes(item.file)?'行为待复验':'点名套件已验，需求仍待同例复验';
        }
      }
      if(['blocked','needs-targets'].includes(base.workflow.stage)){
        record({...base,kind:'workflow-blocked'});
        return respond({...base,ok:false,kind:'workflow-blocked',canResume:true,why:base.workflow.baseline.why},7);
      }
      const machineAnalysis=base.workflow.route==='machine-analysis';
      if(!machineAnalysis){
        const codexHooks = require('../adapters/tenonrail-codex-hooks.cjs').register(context.projectHome, { registry:context.registryFile });
        if (codexHooks.state !== 'other-host') base.codexHooks = codexHooks;
        const grokHooks = require('./lib/tenonrail-grok-build.cjs').register(context.projectHome, { registry:context.registryFile });
        if (grokHooks.state !== 'other-host') base.grokHooks = grokHooks;
      }
      const planned=base.workflow.route==='planned';
      if(planned)base.attempt=require('node:crypto').randomUUID();
      record({...base,kind:planned?'workflow-prepared':'skill-started'});
      const env={...process.env,TENONRAIL_PROJECT:context.project,TENONRAIL_PROJECT_HOME:planned?base.workflow.tree:context.projectHome,
        TENONRAIL_WORKFLOW_BASE:planned?base.attempt:'',
        TENONRAIL_PROJECTS_FILE:context.registryFile,TENONRAIL_ARCHON_HOME:context.machineRoot,TENONRAIL_NO_AUTO_CUT:'1'};
      const r=require('child_process').spawnSync(process.execPath,
        [__filename,...execArgs,'--task-id='+taskId,'--task-request='+request],
        {cwd:context.machineRoot,env,windowsHide:true,encoding:'utf8',maxBuffer:16*1024*1024});
      if(r.stdout) process.stdout.write(r.stdout);
      if(r.stderr) process.stderr.write(r.stderr);
      const finish=String(r.stdout || '').match(/^\[中控台\] 执行结束 exit=\d+ runId=(\S+)$/m);
      const code=r.status ?? 1;
      if(planned && code===7 && !finish){
        const blocked=readRows().findLast(x=>x.taskId===taskId && x.attempt===base.attempt);
        if(blocked?.kind==='workflow-blocked' && bound(blocked) && blocked.beforeSpawn && blocked.requestDigest===base.requestDigest)
          return respond({...base,workflow:blocked.workflow,ok:false,kind:'workflow-blocked',canResume:true,why:blocked.workflow.baseline.why},7);
      }
      const partial=finish && code===3 && intent==='draft' && readRows().findLast(x=>x.runId===finish[1]
        && x.taskId===taskId && x.project===context.project && (x.kind==='draft-needs-evidence' || x.kind==='draft-accepted' && x.waitingLiteral));
      if(intent==='debug'&&finish) {
        const evidence=readRows().filter(x=>x.kind==='debug-evidence'&&x.project===context.project
          &&x.taskId===taskId&&x.sourceRunId===finish[1]);
        const match=evidence.length===1 && evidence[0].requestDigest===require('crypto').createHash('sha256').update(text.trim()).digest('hex');
        const report=match&&evidence[0].report;
        base.phase=report?.phase||'unconfirmed';
        base.diagnostic={phase:base.phase,confirmed:false,source:match?evidence[0].source:'unknown',
          logs:report?.logs,groups:report?.groups,missing:report?.missing,findings:report?.playback?.current?.findings};
        base.delivered=false;
        base.canResume=false;
        if(code===0 && (base.phase!=='evidence-collected'||!report?.logs?.digest)){
          const missed={...base,ok:false,kind:'unconfirmed',action:publicIntent.machine,runId:finish[1],exitCode:code};
          record({...missed,kind:'skill-unconfirmed'});
          return respond(missed,7);
        }
      }
      const outcome={...base,ok:code===0 && !!finish,kind:finish?'dispatched':'unconfirmed',
        ...(partial ? {canResume:true,phase:partial.waitingLiteral?'waiting-literal':'needs-evidence',delivered:false} : {}),
        ...(machineAnalysis?{phase:'machine-analysis',delivered:false,canResume:false}:{}),
        action:publicIntent.machine,...(analysisOnly ? {phase:'analyze'} : {}),runId:finish?.[1],exitCode:code};
      record(outcome.kind==='dispatched'?{...outcome,kind:'skill-dispatched'}:{...outcome,kind:'skill-unconfirmed'});
      return respond(outcome,finish?code:code || 1);
    });
  } catch (error) {
    return deny(error.code==='EADDRINUSE' ? '原任务还有一笔执行在进行' : error.message);
  }
}

// 修机入库和修后重放是两个结果。后者沿用 workflow-resume 的独立身份，
// 不能覆盖修机派发，也不能冒用子走链机已经写过的派发号。
function recordResume(writer, runId, notice, evidence) {
  return writer('result',notice,evidence,'resume-'+runId);
}

// 原文只留在本仓已有的内部临时区，外部宿主的 TEMP 可能指向另一个项目。
function writerLogDir(root) {
  let dir=fs.realpathSync.native(root);
  for(const name of ['docs','wip','_int']){
    dir=path.join(dir,name);
    try {fs.mkdirSync(dir);}
    catch(e){if(e.code!=='EEXIST')throw e;}
    const stat=fs.lstatSync(dir);
    if(!stat.isDirectory() || stat.isSymbolicLink() || path.relative(dir,fs.realpathSync.native(dir)))
      throw Error('直写原文目录必须是本仓实目录');
  }
  return fs.mkdtempSync(path.join(dir,'tenonrail-writer-'));
}

// 只改变调用者看到的回话。子进程仍接收原始参数并走同一个受理和写入入口。
function compactMachine(argv) {
  const ids=argv.filter(x=>x.startsWith('--task-id='));
  if(ids.length!==1 || !ids[0].slice(10) || argv.filter(x=>x.startsWith('--band=')).length!==1) {
    console.error('精简直写需要唯一任务号和 --band=compact 或 --band=checked');return 2;
  }
  const taskId=ids[0].slice(10);
  const {writerSummary,writerReview}=require('./tenonrail-token-meter.cjs');
  let review;
  if(argv.includes('--band=checked')) {
    try {review=writerReview(ROOT,argv);}
    catch(e){console.error('[中控台] 核对准备失败，未执行直写。'+e.message);return 2;}
  }
  const folder=writerLogDir(ROOT);
  const file=path.join(folder,'output.log');
  const fd=fs.openSync(file,'wx',0o600);
  let child;
  try {
    child=require('node:child_process').spawnSync(process.execPath,
      [__filename,...argv.filter(x=>!x.startsWith('--band='))],{windowsHide:true,stdio:['inherit',fd,fd]});
  } finally {fs.closeSync(fd);}
  console.log('[直写原文] '+file);
  if(child.error || child.signal)console.error('[中控台] '+(child.error?.message||child.signal));
  const code=child.status??1;
  const text=fs.readFileSync(file,'utf8');
  let summary;
  if(!code) {
    try {summary=writerSummary(text,argv.includes('--dry-run'),taskId,review);}
    catch(e){console.error('[中控台] 保留原文。'+e.message);}
    if(review && !summary){
      process.stdout.write(text);
      console.error('[中控台] 核对未通过，可能已经提交。请按原运行号查账，勿重复写入。');
      return 3;
    }
  }
  if(summary)console.log(summary);
  else process.stdout.write(text);
  return code;
}

async function main() {
  const direct=process.argv.slice(2);
  if(direct[0]==='改机器件' && direct.includes('--exec') && direct.some(x=>x==='--band=compact' || x==='--band=checked'))
    return compactMachine(direct);
  let raw;
  try { raw=writerLib.receiveArgs(process.argv.slice(2)); }
  catch (error) { console.error('[中控台] '+error.message); return 7; }
  if (raw[0]?.startsWith('--skill-request=')) return skillRequest(raw);
  let argv;
  try { argv = draftAskArgs(raw); }
  catch (error) { console.error('[写稿机] 请求文件读取失败：'+error.message); return 2; }
  /* 写者身份探针：启动器以写者身份起本进程时，回执里必须是 writer:true。
     开机自检（tenonrail-lock-boot）用这条确认"写者通道可用"，不靠猜文件在不在。 */
  if (argv.indexOf('--writer-probe') >= 0) {
    console.log(JSON.stringify({ writer: writerLib.isWriter(), username: process.env.USERNAME || '' }));
    return 0;
  }
  if (argv.length === 1 && argv[0] === '--register-project-hooks') {
    if (!writerLib.isWriter()) { console.error('仅限登记写者'); return 7; }
    const home = require('./lib/tenonrail-paths.cjs').projectHome();
    if (!home) { console.error('没有已接管项目目录'); return 7; }
    const written = require('./lib/tenonrail-grok-build.cjs').writeProjectHooks(home);
    console.log(JSON.stringify(written));
    return written.ok ? 0 : 1;
  }
  /* 2026-12-16 路由分工①：事实问句在最外层先走全账互证，优先于任何意图（含按题召回 recall）。
     旧实现在 route 之后才判问句，"技能2是不是已经全部完成"被 recall 抢答成"没有可确认的偏好或进度"。
     这里只拦问句、不拦写操作：带 --exec/--dry 的照原样走命令。 */
  if (!argv.includes('--exec') && !argv.includes('--dry')) {
    const earlyQuestion = argv.filter(a => !a.startsWith('--')).join(' ').trim();
    if (isQuestionText(earlyQuestion) && answerFromAllBooks(earlyQuestion)) return 0;
  }
  if (argv.length===1 && argv[0].startsWith('--release-shell-worker=')) {
    try {
      const result = require('./tenonrail-release-auto.cjs').runShellBumpWorker(argv[0].split('=',2)[1]);
      console.log('TENONRAIL_SHELL_BUMP '+Buffer.from(JSON.stringify(result),'utf8').toString('base64url'));
      return result.ok ? 0 : 7;
    } catch (error) {
      console.log('TENONRAIL_SHELL_BUMP '+Buffer.from(JSON.stringify({ok:false,why:error.message}),'utf8').toString('base64url'));
      return 7;
    }
  }

  // 只转交固定构建模式，目录由页面产生端从本机登记册核定。禁止传入路径和任意代码。
  if (argv.length === 1 && /^--page-mirror-worker=(recover|write)$/.test(argv[0])) {
    if (!writerLib.isWriter()) { console.error('仅限登记写者'); return 7; }
    const result = require('node:child_process').spawnSync(process.execPath,
      [path.join(ROOT,'scripts/tenonrail-page-build.cjs'),'--'+argv[0].split('=')[1]],{
        cwd:ROOT,windowsHide:true,stdio:'inherit',
      });
    return result.status ?? 7;
  }
  if (argv.length === 1 && argv[0].startsWith('--release-native-worker=')) {
    let result;
    try { result = require('./lib/tenonrail-ship-read-snapshot.cjs').archiveNativeAsWriter(argv[0].split('=', 2)[1]); }
    catch (error) { result = { ok: false, why: error.message }; }
    console.log('TENONRAIL_NATIVE_ARCHIVE ' + Buffer.from(JSON.stringify(result), 'utf8').toString('base64url'));
    return result.ok ? 0 : 7;
  }
  const positional = argv.filter(arg => !arg.startsWith('--'));
  const gap = require('./lib/tenonrail-evolution-gap.cjs');
  const requestText = positional.join(' ').trim();
  let taskIdForGap = argv.find(arg => arg.startsWith('--task-id='))?.slice(10) || process.env.TENONRAIL_TASK_ID || '';
  const gateForTask=require('./lib/tenonrail-console-gate.cjs');
  const modeArg=argv.find(arg=>arg.startsWith('--task-mode='));
  const targetArgs=argv.filter(arg=>arg.startsWith('--task-target='));
  const policyArg=argv.find(a=>a.startsWith('--task-policy='));
  const childArg=argv.find(a=>a.startsWith('--task-child='));
  const child=childArg?.slice(13);
  const windowDigest=skillCaller().windowDigest;
  const handover=argv.find(a=>a.startsWith('--task-switch-from=')||a.startsWith('--task-close='));
  const concurrency=argv.find(a=>a.startsWith('--task-concurrency='));
  const close=!!handover?.startsWith('--task-close=');
  const projectFlag=argv.find(a=>a==='--task-project');
  const ownFlags=new Set([modeArg,policyArg,childArg,handover,concurrency,projectFlag,...targetArgs].filter(Boolean));
  let taskRoot=ROOT;
  let contract;
  // 在变更任务契约、记账或读取策略文件之前，先限制审查参数。
  const auditIntent=INTENTS.intents.find(it=>it.id==='audit');
  const auditRequest=auditIntent?.say.includes(positional[0]);
  let auditRead='';
  if (auditRequest) {
    try {
      const args=argv.filter((a,i)=>i!==argv.indexOf(positional[0]) && a!=='--exec' && a!=='--dry' && a!==childArg);
      if (argv.filter(a=>a==='--exec').length>1 || argv.filter(a=>a.startsWith('--task-child=')).length>1)
        throw Error('审查动作只能点名一次');
      auditRead=require('./tenonrail-audit-machine.cjs').readMode(args);
      if (!auditRead && args.some(a=>['--apply','--fix','--dispatch','--record-debt','--settle','--all','--recheck'].includes(a.split('=')[0])) &&
          !argv.includes('--exec')) throw Error('写盘动作须显式点名 --exec');
    } catch (error) { console.error(JSON.stringify({kind:'refused',why:error.message}));return 7; }
  }
  try {
    if(projectFlag){
      const ps=require('./lib/tenonrail-paths.cjs'),registered=ps.currentProject(),actual=ps.projectHome();
      if(!argv.includes('--task-show')||(!handover&&(modeArg||policyArg||targetArgs.length))||!registered?.projectHome||!actual||
         path.relative(fs.realpathSync(registered.projectHome),fs.realpathSync(actual)))
        throw Error('宿主契约只支持已登记项目回读和单独交接');
      taskRoot=fs.realpathSync(registered.projectHome);
    }
    if((handover||concurrency) && (!windowDigest||!handover||childArg||!argv.includes('--task-show')
      || argv.filter(a=>/^--task-(switch-from|close)=/.test(a)).length!==1
      || argv.some(a=>a!=='--task-show'&&!ownFlags.has(a)&&!a.startsWith('--task-id='))
      || (close&&(modeArg||policyArg||targetArgs.length)) || (concurrency&&!modeArg)))
      throw Error('交接须由有身份的原窗口单独执行 --task-show，不能混入动作');
    for(const prefix of ['--task-mode=','--task-policy=','--task-child=','--task-id=','--task-concurrency='])
      if(argv.filter(a=>a.startsWith(prefix)).length>1)throw Error('任务参数不唯一');
    const policy=policyArg?JSON.parse(require('node:fs').readFileSync(policyArg.slice(14),'utf8').replace(/^\uFEFF/,'')):undefined;
    const bind=handover&&modeArg?{digest:windowDigest,concurrency:concurrency?Number(concurrency.split('=')[1]):1}:undefined;
    contract=gateForTask.taskContract(taskRoot,taskIdForGap,modeArg?.slice(12),targetArgs.map(a=>a.slice(14)),policy,bind);
    if(handover){
      const result=gateForTask.switchTask(taskRoot,contract,handover.slice(handover.indexOf('=')+1),windowDigest,close);
      console.log('[任务交接] '+JSON.stringify(result));return result.allowed?0:7;
    }
    if(!argv.includes('--task-show'))gateForTask.checkWindow(ROOT,contract,windowDigest);
    if(childArg && (!contract || !child))throw Error('子任务未绑定契约');
  } catch(error) {
    const prior=(()=>{try{return gateForTask.taskContract(taskRoot,taskIdForGap);}catch{return null;}})();
    const rejection={...gateForTask.taskView(taskRoot,prior),allowed:false,reason:error.message};
    if(prior && !auditRead) record({kind:'contract-decision',taskId:taskIdForGap,contract:rejection});
    console.error('[任务契约] '+JSON.stringify(rejection));return 7;
  }
  if(argv.includes('--task-show')){
    if(argv.some(a=>a!=='--task-show'&&!ownFlags.has(a)&&!a.startsWith('--task-id=')))return 2;
    const status=gateForTask.taskStatus(taskRoot,contract,windowDigest);
    console.log('[任务契约] '+JSON.stringify(status));return status.found?0:4;
  }
  if(!auditRead && contract && !argv.includes('--exec') && !argv.includes('--json'))
    console.log('[任务契约] '+JSON.stringify({...gateForTask.taskView(taskRoot,contract),reason:'只读查询'}));
  const historical = argv[0] === require('./lib/tenonrail-machine-books.cjs').SUBS['machine-write'].name;
  if (historical || argv[0] === '账本馆') {
    if (contract && (contract.mode !== 'modify' || contract.targets.length)) {
      console.error('本任务未授权写入项目账本'); return 7;
    }
    const args = argv.slice(1).filter(arg => !ownFlags.has(arg) && arg !== '--task-id=' + taskIdForGap);
    if (args.filter(arg => arg === '--exec').length !== 1) {
      console.error('修改项目账本须点名 --exec'); return 2;
    }
    const action = args.filter(arg => arg !== '--exec');
    const runId = 'ledger-' + require('node:crypto').randomUUID();
    try {
      const machine = historical ? 'lib/tenonrail-machine-ledger' : 'lib/tenonrail-machine-books';
      if (!historical && !require('./lib/tenonrail-true-name.cjs').lookup(argv[0]).hits.some(hit =>
          hit.kind === '零件' && hit.thing === 'node scripts/lib/tenonrail-machine-books.cjs')) throw Error('账本馆入口与零件册不符');
      const env = {...gateForTask.actionEnv(ROOT,runId,machine,action,taskIdForGap),TENONRAIL_CONSOLE_RUNID:runId};
      const receipt = historical ? require('./lib/tenonrail-machine-ledger.cjs').historicalReceipt(action,env)
        : await require('./lib/tenonrail-machine-books.cjs').maintenance(action,env);
      console.log(JSON.stringify(receipt));
      if (action[0]==='task-usage' && Array.isArray(receipt.rejected) && receipt.rejected.length) return 2;
      return 0;
    } catch (error) {console.error('项目账本操作未完成：' + error.message); return 1;}
  }
  if (argv[0] === '机器记忆馆') {
    try { return await changeMemory(argv,contract,taskIdForGap,ownFlags); }
    catch (error) { console.error('机器记忆未完成入账：' + error.message); return 1; }
  }
  const installed = argv.includes('--tenonrail');
  if (installed) ownFlags.add('--tenonrail');
  let packageReceipt;
  const restricted=contract && contract.mode!=='modify';
  const decision=argv.find(arg=>arg.startsWith('--decision='));
  if(decision) {
    const verbs={'查看待决':'查看','确认待决':'确认','取消待决':'取消','超时接手':'超时接手'};
    if(!Object.hasOwn(verbs,requestText) || positional.length!==1 || !taskIdForGap
        || argv.some(a=>a.startsWith('--') && a!==decision && a!=='--task-id='+taskIdForGap)) return 2;
    if(contract && (restricted || contract.targets.length) && requestText!=='查看待决') return 7;
    try {
      const card=require('./lib/tenonrail-arch-stop-repair.cjs').ownerDecision(ROOT,taskIdForGap,decision.slice(11),verbs[requestText]);
      console.log(JSON.stringify(card)); return 0;
    } catch(error){console.error(error.message);return 7;}
  }
  let reply = argv.find(arg => arg.startsWith('--gap='));
  if(!reply && taskIdForGap && ['是','同意','确认增加','继续原指令','撤销新增能力'].includes(requestText)) {
    try {reply='--gap='+gap.resolveTaskQuery(taskIdForGap);}
    catch(error){console.error(error.message);return 7;}
  }
  const onlyGapFlags = argv.filter(arg=>arg.startsWith('--')).every(arg=>ownFlags.has(arg) || arg===reply || arg==='--task-id='+taskIdForGap);
  if (reply) {
    if (contract && (restricted || contract.targets.length) && requestText!=='继续原指令') return 7;
    if (!onlyGapFlags || positional.length!==1 || !['是','同意','确认增加','继续原指令','撤销新增能力'].includes(requestText)) return 2;
    try {
      const id=reply.slice(6);
      if(requestText==='继续原指令') {
        const {p}=gap.readConfirmedRequest(id,taskIdForGap);
        const item=gap.queryDefinitions().items.find(it=>it.title===p.spec.title);
        if(!item) throw Error('原指令的能力尚未登记');
        console.log(gap.runQuery(item,require('./lib/tenonrail-live-root.cjs').liveRoot())); return 0;
      }
      const outcome=requestText==='撤销新增能力'
        ? require('./lib/tenonrail-evolution-rollback.cjs').rollbackQuery(id,taskIdForGap)
        : gap.confirmQuery(id,taskIdForGap);
      console.log(outcome.text); return outcome.code;
    }
    catch (error) { console.error(error.message); return 7; }
  }
  const spec = gap.querySpec(requestText);
  if (spec) {
    if (!onlyGapFlags) { console.error('只读查询只接收原问题或任务号'); return 2; }
    const registered = gap.queryDefinitions().items.find(it=>it.title===spec.title);
    if (registered) {
      console.log(gap.runQuery(registered,require('./lib/tenonrail-live-root.cjs').liveRoot())); return 0;
    }
    if(contract && (restricted || contract.targets.length)) {console.log('当前任务只查询既有能力，此查询尚未登记');return 7;}
    const registry=require('./lib/tenonrail-router-registry.cjs');
    console.log(registry.inventorySummary(registry.capabilityInventory())+' 当前登记尚不能执行这项查询。');
    const outcome=gap.requestQuery(requestText,taskIdForGap); console.log(outcome.text); return outcome.code;
  }
  if (!contract && onlyGapFlags && /^(?:(?:鲁班锁|架构机)(?:暂时|目前)?做不到|新增能力[：:]|能力缺口[：:])/u.test(requestText)) {
    const outcome=gap.requestQuery(requestText,taskIdForGap); console.log(outcome.text); return outcome.code;
  }
  if(onlyGapFlags && !reply && !ownFlags.size && (positional.length===1 ||
      (positional.length===2 && positional[0]==='问记忆'))) {
    const text=positional.at(-1), memory=require('./lib/tenonrail-machine-memory.cjs');
    const lookup=memory.turnRoute(positional.length===2?'问记忆 '+text:text);
    if(lookup && (positional[0]!=='问记忆' || lookup==='query')) {
      try {
        const context=skillProject(process.cwd(),process.env.TENONRAIL_PROJECT||'');
        const scope={project:context.project,taskId:taskIdForGap};
        const result=messageMemory(text,scope,lookup,contract);
        console.log(JSON.stringify(result));
        return result.ok?0:3;
      } catch(error) {console.error(error.message);return 7;}
    }
  }
  const question = questionOf(requestText);
  if(!question && gap.isStatQuestion(requestText)) {
    if(!onlyGapFlags){console.error('统计询问只接受只读参数');return 2;}
    console.log(assessQuestion(requestText));return 7;
  }
  if (question) {
    if (argv.some(arg => arg.startsWith('--') && !ownFlags.has(arg) && arg!=='--task-id='+taskIdForGap)) { console.error('问记忆只接收问题原文'); return 2; }
    return answerQuestion(question);
  }
  if (argv[0]==='--watch-release' && argv[1]==='release') return watchRelease(argv.slice(2));
  if (argv[0] === '--run-long') return runLong(argv[1], argv.slice(2));
  /* 2026-12-07 修总阀门：原来无条件截胡 --self-check ⇒ `写稿 --exec --self-check` 跑的是中控
     意图表自检（41 行），不是写稿机自检；落刀同理，两处一字不差。从正门验永远假绿。 */
  const namedIntentForSelfCheck = INTENTS.intents.some(function (it) {
    return Array.isArray(it.say) && it.say.indexOf(argv[0]) >= 0;
  });
  if (argv.indexOf('--self-check') >= 0 && !namedIntentForSelfCheck) {
    // 写者重投会核验登记册和物理目录。自检只在临时项目内构造命令，派发也只进临时账。
    const temp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tenonrail-console-front-selftest-'));
    const home = path.join(temp, 'project');
    const registry = path.join(temp, 'registry.json');
    const book = path.join(temp, 'dispatch.jsonl');
    const env = {
      TENONRAIL_PROJECT: 'console-test', TENONRAIL_PROJECT_HOME: home,
      TENONRAIL_PROJECTS_FILE: registry, TENONRAIL_CONSOLE_SHADOW_BOOK: book,
    };
    const previous = Object.entries(env).map(([key]) => [key, process.env[key]]);
    try {
      fs.mkdirSync(home);
      fs.writeFileSync(registry, JSON.stringify({projects:[
        {project:env.TENONRAIL_PROJECT, projectHome:home, takenOver:true}
      ]}));
      Object.assign(process.env, env);
      if (BUS.BOOK() !== book) throw Error('中控自检未使用临时派发账');
      return runConsoleChecks();
    } finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      fs.rmSync(temp, {recursive:true, force:true});
    }
  }
  function runConsoleChecks() {
    const os = require('os');
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    {
      const source = {NODE_OPTIONS:'--no-warnings'}, env = {...source};
      prepareResumeGuard(env);
      const once = env.NODE_OPTIONS;
      prepareResumeGuard(env);
      ck('产品维修继承宿主时补主仓只读哨兵，机器交件重复经过不叠加',env.TENONRAIL_RO_GUARD_PRELOAD==='1'
        && env.NODE_OPTIONS===once && source.NODE_OPTIONS==='--no-warnings' && once.endsWith(' --no-warnings')
        && once.startsWith('--require="'+path.join(__dirname,'lib','tenonrail-ro-guard.cjs').replace(/\\/g,'/')+'"'));
    }
    {
      const row={project:'p',taskId:'task-test',runId:'console-band-001',intentId:'machine',at:'2026-01-01T00:00:00Z'};
      const usage={...row,schema:1,provider:'codex',sampleId:'counter-01',inputTokens:9,outputTokens:4,agentMs:98};
      const pair=r=>[{...r,kind:'dry'},{...r,kind:'completed'}];
      const book={rows:[...pair(row),{...row,kind:'task-usage',usage},...pair({...row,runId:'console-band-002'})],damagedLines:[]};
      const lookup=(project,taskId,source=book)=>statusReadings(project,taskId,row.runId,source);
      const full=lookup('p',row.taskId);
      ck('终态计量只认原派发，后续缺证保留空值',lookup('p').band?.tokens===13 && full.band?.inputTokens===9 && full.band?.outputTokens===4
        && full.taskUsage?.coverage.runs===2 && !('inputTokens' in full.taskUsage.total)
        && !lookup('q').band && !lookup('p','other').band && !lookup('p',null,{...book,damagedLines:[1]}).band);
    }
    /* 2026-12-06 主人令：判据别把数量写死——加一个意图就红一次，那是拿数量当质量。
     改成：至少 11 个意图，且每个都有 id/title/machine/say 四件，id 不重复。 */
  ck('意图表结构完整（至少 11 个，四件齐、id 不重）', INTENTS.intents.length >= 11
    && INTENTS.intents.every(function (it) { return !!(it.id && it.title && it.machine && Array.isArray(it.say) && it.say.length); })
    && new Set(INTENTS.intents.map(function (it) { return it.id; })).size === INTENTS.intents.length);
    {
      const book=require('./tenonrail-continue.cjs');
      const file=process.env.TENONRAIL_CONSOLE_SHADOW_BOOK+'.resume';
      const base={taskId:'replay',from:'中控',project:'test',file};
      const put=(kind,text,evidence,eventId='repair')=>book.taskEvent({...base,kind,text,evidence,eventId});
      try {
        put('result','写者成功','sha');
        put('result','子链阻断','release','chain');
        recordResume(put,'repair','修机成功，后续发版阻断','chain');
        recordResume(put,'repair','修机成功，后续发版阻断','chain');
        let conflict=false;
        try {recordResume(put,'repair','伪报成功','chain');} catch { conflict=true; }
        const saved=book.checkpointFor(base).history.filter(r=>r.kind==='result');
        ck('同任务修机、子链与续接三份结果各记一次，篡改仍拒绝',
          conflict && saved.length===3 && saved.some(r=>r.eventId==='repair' && r.evidence==='sha')
          && saved.some(r=>r.eventId==='resume-repair' && r.evidence==='chain' && r.text.includes('阻断')));
      } finally { if (fs.existsSync(file)) fs.unlinkSync(file); }
    }
    const fixture = fs.mkdtempSync(path.join(os.tmpdir(),'tenonrail-console-draft-transport-'));
    const ask = '修复正式下载\n' + '产品的精确请求\n'.repeat(900);
    const file = 'tenonrail-ask-1234567890abcdef1234567890abcdef.txt';
    const digest = require('node:crypto').createHash('sha256').update(ask).digest('hex');
    const flag = '--ask-file='+file+'@'+digest;
    const rejects = args => {
      try { draftAskArgs(args,fixture); return false; } catch (_) { return true; }
    };
    try {
      const log1=writerLogDir(fixture),log2=writerLogDir(fixture);
      const dir=path.join(fs.realpathSync.native(fixture),'docs','wip','_int');
      ck('直写原文在当前仓内独立留存',log1!==log2 && [log1,log2].every(name=>
        path.dirname(name)===dir && fs.statSync(name).isDirectory()));
      let failed=false;
      try {writerLogDir(path.join(fixture,file));} catch {failed=true;}
      ck('目录异常拒绝执行，不回退到外部临时目录',failed);
      fs.writeFileSync(path.join(fixture,file),ask);
      ck('长文本逐字转入既有写稿动作', draftAskArgs(['写稿','--exec',flag],fixture)[2] === '--ask='+ask);
      ck('拒混用、越界、错误摘要和非写稿意图', [
        ['写稿',flag,'--ask=其他正文'], ['写稿',flag.replace(file,'../'+file)],
        ['写稿',flag.slice(0,-64)+'0'.repeat(64)], ['落刀',flag],
      ].every(rejects));
    } finally {
      fs.rmSync(fixture,{force:true,recursive:true});
    }
    const proof=statusRow({runId:'round',kind:'release-shell-bump-verified',taskId:'t',fromProductHead:'a'.repeat(40),productHead:'b'.repeat(40)});
    ck('升号与进化是事件，不能拼接空指令或编造执行者',
      proof.includes('aaaaaaaaaaaa → bbbbbbbbbbbb') && !/undefined|执行者/.test(proof) &&
      statusRow({kind:'workflow-evolution',taskId:'t',stage:'restore',action:'replayed'}).includes('环节=restore｜处置=replayed') &&
      statusRow({kind:'skill-started',taskId:'t',request:'隐藏原文'})==='t｜skill-started｜技能受理');
    const releaseLine=releaseStatusText('round',{outcome:{state:'running',project:'p',taskId:'t',lastSuccessfulStep:'ship_ready',
      currentStep:'qa_local',productHead:'b'.repeat(40),snapshot:'a'.repeat(40)}});
    ck('运行态同时给准备完成与当前质检，按原运行号和双提交核实',
      releaseLine.includes('round｜项目=p｜任务=t｜当前环节=qa_local｜最后完成=ship_ready') &&
      releaseLine.includes('产品=bbbbbbbbbbbb｜机器=aaaaaaaaaaaa'));
    ck('状态行从登记解析现名，也兼容缺意图编号的旧账', recordedMachine({machine:'tenonrail-draft-machine'}).includes('写稿'));
    ck('状态行拒绝自造执行者和相互矛盾的身份', [ {intentId:'cut',machine:'tenonrail-draft-machine'},
      {intentId:'draft',machine:'自造写稿工具名'} ].every(row => recordedMachine(row) === '执行者未获登记证实'));
    ck('四种发版口令受理时自动定任务，续发不改号，查询不分配',
      ['发版','升号发版','打壳发版','热更发版'].every(action=>releaseTask(action,'').startsWith('release-')
        && releaseTask(action,'first')==='first') && releaseTask('进度','')==='');
    {
      const job={consoleRunId:'c',outcome:{state:'repair-pending'}};
      const order={runId:'c',roundId:'r',snapshot:'m',productHead:'p'};
      const st={state:'failed',runId:'r',consoleRunId:'c',shipReadHead:'m',shipProductHead:'p',effects:{}};
      ck('发版无普通卡也能停止未发旧轮，不得跨轮或取消已有外发的任务',
        canStopRepair(job,order,st) && !canStopRepair(job,null,st)
        && !canStopRepair({...job,outcome:{state:'unconfirmed'}},order,st)
        && [{effects:null},{effects:{apk_upload:{}}},{state:'running'},{runId:'other'},
          {consoleRunId:'other'},{shipReadHead:'other'},{shipProductHead:'other'}]
          .every(change=>!canStopRepair(job,order,{...st,...change})));
    }
    {
      const job={runId:'owner-job',project:'console-test',taskId:'owner-report',intentId:'release',input:'发版'};
      record({...job,kind:'planned'});
      record({...job,kind:'running'});
      record({...job,kind:'release-repair-assigned',actor:'tenonrail-evolution-machine',roundId:'original',
        snapshot:'a'.repeat(40),productHead:'b'.repeat(40),before:'c'.repeat(40),anchor:'1'.repeat(64),
        groups:[{step:'qa_local',gate:'same-task'}]});
      const messages=[],report=()=>reportRelease(job.runId,3,process.env,line=>messages.push(line));
      const assigned=report();
      record({project:job.project,taskId:job.taskId,kind:'skill-cancelled'});
      const cancelled=report();
      record({...job,kind:'failed',exitCode:3});
      ck('同轮待修只回原作业，取消后重读待修与迟到终态都静默',
        assigned && cancelled && report() && messages.length===1 && messages[0].includes('same-task')
        && !readRows().some(r=>r.runId===job.runId && ['release-wake','notification-published'].includes(r.kind)));
    }
    ck('商店包只认接管项目，跨项目、重复、未知参数不建派发',
      checkedRelease('升号发版',['--project=p'],'p')?.action==='升号发版'
      && checkedRelease('交付商店包',[],'p')?.action==='打壳发版'
      && !checkedRelease('升号发版',['--project=p','--project=p'],'p')
      && !checkedRelease('升号发版',['--project=q'],'p') && !checkedRelease('升号发版',['--project=p'],null)
      && !checkedRelease('发版',['--project=p','--unknown'],'p'));
    {
      const scope={project:'example',taskId:'review',runId:'draft-example',plan:'docs/wip/_drafts/example.md',code:0};
      const review={...scope,tests:{scope:'写稿'},notVerified:['未验落刀']};
      const read=()=>({ok:true,receipt:{plan:scope.plan,implementation:review}});
      ck('改法只取本次写稿交付，错任务、旧派发、交付失败和无效凭据不借用',
        reviewDraftReceipt(scope,read)===review && !reviewDraftReceipt({...scope,taskId:'other'},read).tests
        && !reviewDraftReceipt({...scope,runId:'other'},read).tests && !reviewDraftReceipt({...scope,code:1},read).tests
        && !reviewDraftReceipt(scope,()=>({...read(),ok:false})).tests);
    }
    ck('发版子命令只由通用发版入口指定，只读查询和明确轨道不能被后一个口令替换',
      checkedRelease('发版',['升号发版'],'p')?.action==='升号发版'
      && checkedRelease('发版',['打壳发版','--project=p'],'p')?.action==='打壳发版'
      && checkedRelease('发版',['进度'],'p')?.action==='进度'
      && checkedRelease('回滚发版',['--from=123'],'p')?.action==='回滚发版 --from=123'
      && checkedRelease('补齐本轮发版',['--run=2026-12-13T14-12-33-497Z-20056'],'p')?.action==='补齐本轮发版 --run=2026-12-13T14-12-33-497Z-20056'
      && !checkedRelease('进度',['升号发版'],'p') && !checkedRelease('升号发版',['热更发版','--project=p'],'p'));
    const light='--implementation-review=light',strong='--implementation-review=challenge';
    ck('复核强度跨写者传递，不接受多档、未知档或其他入口',
      implementationMode('draft',[light])==='light' && implementationMode('machine',[strong])==='challenge'
      && implementationMode('release',[light])===null && implementationMode('machine',[light,strong])===null
      && implementationMode('draft',['--implementation-review=x'])===null);
    const r1 = route('升号发版');
    ck('同义词族命中（升号发版→release）', r1.verdict === 'hit' && r1.intent.id === 'release');
    ck('发版族标长活（后台纪律）', r1.intent.long === true);
    const repair = route('修红');
    const sync = ['--sync-quality-baseline'];
    const quality = dispatch(repair,sync);
    ck('质量同步后台启动前落同轮计划账', backgroundAction(repair.intent,sync)
      && quality.kind === 'planned' && readRows().some(row=>row.runId === quality.runId && row.kind === 'planned')
      && !backgroundAction(repair.intent,[...sync,'--extra']));
    {
      const args=['落刀','--exec','docs/wip/_drafts/request.md','--task-id=boundary'];
      const writer={USERNAME:writerLib.WRITER_USER};
      const scope={machine:'machine',registry:'registry',home:'product',project:'first'};
      const signed=[...args,writerLib.originFor(args,scope)];
      const refused=(a,s,e=writer)=>{try { writerLib.receiveArgs(a,e,s);return false; } catch {return true;}};
      ck('写者接收先核实原机器、登记册、产品、原任务和身份，错一项不派发',
        writerLib.receiveArgs(signed,writer,scope).join()===args.join()
        && Object.keys(scope).every(k=>refused(signed,{...scope,[k]:'other'}))
        && refused([args[0],'--exec',args[2],'--task-id=other',signed.at(-1)],scope)
        && refused([...signed,signed.at(-1)],scope) && refused(signed,scope,{USERNAME:'other'}));
    }
    const machine = route('改机器件');
    ck('改机器件只路由到直写者', machine.verdict === 'hit' && machine.intent.id === 'machine');
    const projdoc = route('改项目件');
    ck('改项目件路由命中', projdoc.verdict === 'hit' && projdoc.intent.id === 'projdoc');
    ck('写者身份自动重投的判定',
      needsWriterRelaunch('projdoc', ['改项目件', '--exec'], { USERNAME: 'Administrator' }, true) === true
      && needsWriterRelaunch('projdoc', ['改项目件', '--exec'], { USERNAME: 'TenonRailWriter' }, true) === false
      && needsWriterRelaunch('projdoc', ['改项目件'], { USERNAME: 'Administrator' }, true) === false
      && needsWriterRelaunch('machine', ['改机器件', '--exec'], { USERNAME: 'Administrator' }, true) === false
      && needsWriterRelaunch('projdoc', ['改项目件', '--exec'], { USERNAME: 'Administrator' }, false) === false
      && needsWriterRelaunch('projdoc', ['改项目件', '--exec'], { USERNAME: 'Administrator', TENONRAIL_WRITER_NO_RELAUNCH: '1' }, true) === false);
    ck('重投命令按 PowerShell 单引号转义构造',
      writerLib.relaunchCommand(['改项目件', '--exec', "--path=docs/it's a b.md"]).includes("'--path=docs/it''s a b.md'")
      && writerLib.relaunchCommand(['改项目件']).indexOf('-ConsoleArguments @(') >= 0);
    ck('写者身份判定不吃大小写', writerLib.isWriter({ USERNAME: 'tenonrailwriter' }) === true
      && writerLib.isWriter({ USERNAME: 'Administrator' }) === false);
    const r2 = route('写稿修红');
    ck('多义宁问不猜', r2.verdict === 'ask' && r2.candidates.length >= 2);
    const cutWithReleaseName = routeCommand(['落刀', 'docs/wip/修复发版问题.md']);
    ck('文件名里的发版词不覆盖已点名的落刀意图',
      cutWithReleaseName.verdict === 'hit' && cutWithReleaseName.intent.id === 'cut');
    ck('整句含两个意图仍返回歧义',
      routeCommand(['写稿修红']).verdict === 'ask');
    ck('催促与回报交付条件不丢修改意图，也不放行问句、第二动作和发布',
      skillIntent('赶时间，帮我把资料列表每页从 12 条改成 20 条，其他行为保持不变。尽快告诉我能否交付。')==='draft'
      && skillIntent('赶时间，首页闪退。')==='debug'
      && skillIntent('请修改首页标题，告知我是否可以交付')==='draft'
      && ['赶时间，告诉我能否交付。','赶时间，帮我改首页，先别改。','仅评估首页，尽快告诉我能否交付。',
        '赶时间，调整首页然后升号发版。','赶时间，修改首页，新增登录按钮。','修改首页可以吗？告诉我能否交付。',
        '取消任务，尽快告诉我能否交付。','赶时间，调整首页，同时上线。'].every(t=>!skillIntent(t)));
    ck('动画的同步运动属于一个排障意图，额外发版仍拒绝',
      skillIntent('报个 Bug：播放页要淡入，同时升到顶部')==='debug'
      && skillIntent('报个 Bug：播放页面黑屏，同时热更发版')==='');
    {
      const codex={CODEX_THREAD_ID:'same-test-window',CODEX_APP_RUNTIME_CLI_PATH:'app'};
      const wb={CODEBUDDY_SESSION_ID:'same-test-window',WORKBUDDY_APP_VERSION:'test'};
      const a=skillCaller(codex), b=skillCaller(wb);
      ck('同宿主窗口可复核，异宿主不同摘要，原始窗口名不出回执',
        a.host==='codex' && b.host==='workbuddy' && a.windowDigest!==b.windowDigest
        && a.windowDigest===skillCaller(codex).windowDigest && !JSON.stringify([a,b]).includes('same-test-window'));
      ck('混宿主、串窗口及空身份都不给窗口关联',
        [{}, {...codex,...wb},{...codex,CODEBUDDY_SESSION_ID:'wrong'},{...codex,CODEX_SESSION_ID:'other'},
          {WORKBUDDY_APP_VERSION:'test'}].every(e=>!skillCaller(e).windowDigest));
      const grok={CURSOR_AGENT:'1',CURSOR_CONVERSATION_ID:'grok-window',CURSOR_AGENT_STORE_FILES_DIR:'C:\\Users\\x\\.grok\\agent-host-daemon\\stores'};
      const g=skillCaller(grok);
      ck('Grok Build 窗口可复核，混入其他宿主不关联',
        g.host==='grok-build' && g.windowDigest===skillCaller(grok).windowDigest
        && !skillCaller({...grok,...codex}).windowDigest && !JSON.stringify(g).includes('grok-window'));
    }
    const qContext={project:'app',aliases:['甲项目']}, qId='home-first-12';
    const question='甲项目，查一下 home-first-12 这个任务现在是什么状态，实际发版成功了吗？';
    ck('状态、发版结果和回执同单只读，原话及任务号无需改写',
      taskQuestion(question+'仅查询，不触发修改、续跑或外发。回报你实际采用的入口、原任务和派发回执。',qContext)===qId
      && taskQuestion('查看任务进度，发版是否成功？',qContext,qId)===qId
      && taskQuestion('这次发版成功了吗？',qContext,qId)===qId);
    ck('错项目、串任务、歧义及夹带写操作不转只读',
      !taskQuestion(question,qContext,'other') && !taskQuestion(question.replace('甲项目','乙项目'),qContext,qId)
      && !taskQuestion('发版成功了吗',qContext)
      && ['执行发版','继续','再发版一次','修改首页','查一下 other 任务状态','--exec','不触发修改、发版一次'].every(p=>!taskQuestion(question+p,qContext,qId)));
    ck('带原号续接，保留原话，拒跨项目、串单和写操作',
      ['继续 '+qId+' 这个任务。','甲项目，继续任务 '+qId,'续接任务号：'+qId,'接着做 '+qId,
        '继续 '+qId+'。只读回原任务进度和发布结果，不要发起续发或新的修改。'].every(t=>resumeQuestion(t,qContext)===qId)
      && ['乙项目，继续 '+qId,'继续 '+qId+'，再发版','继续 '+qId+'，查看任务 other','继续 '+qId+'，修复播放页闪退']
        .every(t=>!resumeQuestion(t,qContext) && !skillIntent(t)));
    ck('操作后故障按排障处理，描述故障条件的明确需求仍写稿',
      ['点击播放页的收藏按钮没反应','首页打开后卡顿','新增笔记后内容丢失','播放页点击迷你条后又从底部升起，没按要求淡入'].every(t=>skillIntent(t)==='debug')
      && skillIntent('新增笔记后内容丢失时的提示文案')==='draft'
      && !skillIntent('给首页增加图标，播放页按钮没反应') && !skillIntent('没反应')
      && !skillIntent('首页按钮没反应，续接任务 other') && !skillIntent('首页卡顿，取消任务 other'));
    const problem='网页端实测点击迷你条，播放页淡入没有实现。';
    ck('明确的实测故障附带跨端核查，原句只读排障且不带出其他动作',
      skillIntent('网页端，之前曾经进行过修改，说点击迷你条展开播放页的动画，已经按我的要求实现，无论网页端还是APP端，但是目前实测网页端未实现，点击迷你条，播放页依然是从底部升起，而不是从页面70%位置直接淡入并升到顶部。可核查网页端为什么没有实现目标要求，以及，APP端是否也没实现。')==='debug'
      && skillIntent(problem+'请核对为何仍从底部升起，和APP端是否一样？')==='debug'
      && skillIntent('请核查网页端为什么没有实现目标要求？')===''
      && skillIntent(problem+'可核查网页端为什么未实现，以及删除旧版本。')===''
      && skillIntent(problem+'可核查网页端为什么未实现，以及APP端是否也要修复。')===''
      && skillIntent(problem+'顺便发版。可核查网页端为什么未实现。')==='');
    ck('实测故障口语追问只排障，混合请求不改稿、不外发',
      skillIntent('网页端实测，播放页并未实现收起时整页下降屏幕高度的10%，整页淡出，而是直接消失，看看为什么会这样，以及，APP端是不是也一样没实现我的要求。')==='debug'
      && skillIntent('APP实测首页按钮失效,请看看原因,和网页端是不是也一样？')==='debug'
      && skillIntent('网页端实测按钮失效，确认手机端是不是也一样')==='debug'
      && skillIntent('看看为什么会这样，以及，APP端是不是也一样？')===''
      && skillIntent('网页端实测播放页正常，看看为什么会这样。')===''
      && skillIntent('网页端实测播放页失效，看看为什么会这样，以及首页是否刷新。')===''
      && skillIntent('网页端实测按钮失效，看看为何失效并写稿。')===''
      && skillIntent('修改播放页，网页端实测按钮失效，看看原因。')===''
      && skillIntent('网页端实测按钮失效，看看原因，以及APP端是不是也要修复。')===''
      && skillIntent('网页端实测按钮失效，请看看原因并升号发版。')===''
      && skillIntent('网页端实测按钮失效，看看原因 --dispatch-draft。')==='');
    ck('修复明确的产品故障走排障，任务状态是只读查询',
      skillIntent('修复登录接口超时时缺少重试')==='debug' && skillIntent('查询任务状态')==='status'
      && skillIntent('做一个小的bug修复。首页的内容乱序加载，晚到的内容把页面中的元素挤下去。')==='debug'
      && skillIntent('修复首页的加载顺序')==='debug'
      && skillIntent('产品网页端发现了新bug，\n1、首页推荐模块，封面左侧的装订线图片现在没有显示。')==='debug'
      && skillIntent('网页首页封面未显示')==='debug'
      && skillIntent('网页首页封面没有显示，顺便发版')===''
      && skillIntent('首页图片没有显示吗？')===''
      && skillIntent('没有显示')===''
      && skillIntent('修改首页未显示时的提示文案')==='draft'
      && skillIntent('查账')==='status' && skillIntent('查回执')==='status'
      && skillIntent('修改首页的内容布局')==='draft'
      && skillIntent('给首页增加加载占位')==='draft'
      && skillIntent('做一个小的bug修复。然后发版。')===''
      && skillIntent('修复登录接口后发版')==='');
    ck('多故障只调查，显式看日志直达取证，不夹带写入或跨仓缓存',
      skillIntent('APP 首页状态栏白字。点击播放列表漂移，如果管不好就取消意向链。你先整个分析一下。')==='debug'
      &&skillIntent('看日志：点播错曲')==='debug'&&!skillIntent('先分析播放列表错曲，然后升号发版')
      &&debugReadArgs(['--auto','--symptom=点播错曲','--hours=2'])
      &&debugReadArgs(['--dump=.tmp-crash-logs.json'])&&!debugReadArgs(['--dump=../other.json'])
      &&!debugReadArgs(['--hours=90'])&&!debugReadArgs(['--text=播放故障','--to-draft'])
      &&!debugReadArgs(['--text=故障','--text=另一单'])&&!debugReadArgs(['--symptom=故障']));
    ck('自然请求同义分流，混合任务和非产品语句拒绝',
      ['报个 Bug：播放页黑屏','网页首页图片加载失败'].every(s=>skillIntent(s)==='debug')
      && ['我想给首页加个收藏按钮','在首页新增收藏按钮'].every(s=>skillIntent(s)==='draft')
      && ['查看上次任务的回执','看看进度','这次怎么样了？'].every(s=>skillIntent(s)==='status')
      && ['继续上次任务','接着上次做'].every(s=>skillIntent(s)==='continue')
      && ['播放页黑屏，然后新增首页按钮','给首页新增按钮并排查播放页黑屏','首页失效\n添加播放按钮','新增首页按钮并升号','查进度，播放页黑屏',
        '首页异常并查看任务状态','修复首页 --exec','今天天气不错'].every(s=>!skillIntent(s)));
    ck('复合口令中的状态查询、取消、续接、改动、故障和外发都须拒绝混派',
      ['首页黑屏，看看进度','播放页黑屏并继续','首页黑屏，接着上次做','修复首页黑屏并给播放页新增按钮',
        '新增首页按钮，播放页也黑屏','首页黑屏，取消原任务','播放页黑屏，发个版','查一下任务状态，修首页黑屏',
        '播放页黑屏，改成浅色'].every(s=>!skillIntent(s))
      && !skillIntent('首页黑屏接着新增播放按钮') && !skillIntent('提交首页调整后接着上次做')
      && ['帮我看看现在任务状态','进展怎么样'].every(s=>skillIntent(s)==='status'));
    /* 2026-12-19 主人令：0 门槛——"为什么状态栏字白"是排障，不是纯问句；
       变异自证：把 whyDebug 判定去掉，这条就红。 */
    ck('为什么+产品+故障=排障(0门槛起手拦)',
      ['为什么冷启动首页状态栏字是白色的','为什么播放页封面不显示','为何首页按钮没反应']
        .every(s=>skillIntent(s)==='debug')
      && !skillIntent('为什么今天天气好') && !skillIntent('为什么需要交税'));
    {
      const c={project:'orchard',aliases:['果园']};
      ck('单一修复请求保留保护范围，问题复述、扩权和附加操作不派件',
        ['表单返回后已填内容丢失，请查明原因并修好。',
         '试了几次修改，网页端登录按钮没反应。请基于已有材料把它处理好，注意不要覆盖同事的工作。',
         '列表回到前台后选中项又被重置，请定位并解决。'].every(s=>skillIntent(s)==='debug')
        && ['同事说“网页按钮无响应，请修好”。','网页列表丢失，查清并修好，别动代码。',
          '列表被重置。查清并修好，再升号发版。','不要覆盖别人的工作。','表单内容丢失。只读。查清并修好。',
          '项目数据丢失。查清并修好。','请查清并修好。','页面数据丢失，核对任务状态，查清并修好。'
        ].every(s=>!singleRepairReport(s))
        && !skillIntent('网页没反应，查清并修好，别动代码。'));
      const read=(text,id)=>require('./lib/tenonrail-skill-read.cjs').skillReadProjection(text,c,id);
      ck('偏好、既往验证与已完成交接均留在记忆，不拼接成核对指令',
        ['我喜欢先看结论再看理由。\n当前表单已经完成键盘验证。',
         '上周已经完成接口异常分析。','当前项目的任务已经交接完成。',
         '我喜欢表单验证通过后简短说明结论。'].every(s=>!read(s)&&require('./lib/tenonrail-machine-memory.cjs').turnRoute(s)==='record'));
      ck('核对和复查不授予施工权限，交接不猜原号',
        read('请核对表单是否符合约定。先输入金额，随后离开表单。')?.mode==='inspect'
        &&read('接口回包错乱。请查明原因，不要覆盖别人的改动。')?.mode==='diagnose'
        &&read('项目进度需要交接，禁止重传。')?.mode==='handover'
        && !read('项目进度需要交接，禁止重传。')?.taskId);
      ck('原单回读只认本项目及同号，拒绝追加操作',
        read('接手果园的 case-705，核对最终回执')?.taskId==='case-705'
        &&read('接手果园的 case-705，核对最终回执','case-706')?.deny
        &&read('接手别处的 case-705，核对最终回执')?.deny
        && !read('接手果园的 case-705，核对最终回执，再部署')
        && !read('核对表单是否符合约定，随后写入配置')
        && !read('检查界面是否通过，提交代码')
        && !read('查明服务失败原因 --exec'));
    }
    const original={taskId:'same',project:'p',machineRoot:ROOT,projectHome:ROOT,request:'首页黑屏',version:'0.1.4',intent:'debug'};
    const routedCaller=skillCaller({CODEX_SESSION_ID:'receipt-only-01'});
    const routed=[{...original,kind:'skill-started'},{...original,kind:'completed',intentId:'debug',machine:'tenonrail-daily-debug',runId:'dispatch',exitCode:0},
      {...original,kind:'skill-dispatched',action:'tenonrail-daily-debug',runId:'dispatch',exitCode:0}];
    const sourced=routed.map(r=>({...r,caller:routedCaller}));
    ck('原窗口仅认受理与终态同源，不给旧单或错配记录补窗',
      skillOrigin(sourced,original,'same')?.caller?.windowDigest===routedCaller.windowDigest
      && !skillOrigin(routed,original,'same')?.caller && !skillOrigin([routed[0],...sourced.slice(1)],original,'same')?.caller);
    ck('跨进程原派发回读必须三证同源，错项目、错派发号、缺终态或重复不补认',
      skillOrigin(routed,original,'same')?.runId==='dispatch'
      && !skillOrigin(routed,{...original,project:'x'},'same') && !skillOrigin(routed,original,'other')
      && !skillOrigin([routed[0],{...routed[1],runId:'different'},routed[2]],original,'same')
      && !skillOrigin([routed[0],routed[2]],original,'same') && !skillOrigin([...routed,routed[2]],original,'same'));
    {
      const plan='docs/wip/_drafts/review.md',version='a'.repeat(64),identity='b'.repeat(64),sha256='c'.repeat(64);
      const reviewPending={identity,version,sha256};
      const read=()=>({checked:true,ok:false,missing:['复审'],version,sha256,
        review:{ok:false,version,needsReview:true,identity,findings:['复审']}});
      ck('独立复审按原稿和本版回读，混合阻断、错稿、重复、过期、错码不得跳过故障分诊',
        ['ask','fill','deliver'].every(stage=>{
          const code=stage==='ask'?3:1;
          const row={stage,plan,project:'p',taskId:'t',kind:stage==='ask'?'draft-accepted':'draft-review-pending',
            delivered:false,reviewPending};
          const check=(patch,load=read)=>reviewHandoff([{...row,...patch}],stage,code,plan,load);
          return check({})?.skipFault && !check({waitingLiteral:true}) && !check({delivered:true})
            && !check({plan:'x'}) && !check({reviewPending:{...reviewPending,identity:sha256}})
            && !check({},()=>({...read(),missing:['复审','引文']})) && !check({},()=>({...read(),sha256:identity}))
            && !check({},()=>{throw Error('原件缺失');}) && !reviewHandoff([row,row],stage,code,plan,read)
            && !reviewHandoff([row],stage,2,plan,read);
        }));
    }
    const wf=require('./tenonrail-evolution-machine.cjs').workflowFault;
    ck('写稿待补与执行失败分开，落刀入库失败须进入进化机',
      !wf({stage:'ask',code:3,accepted:true,output:'【待填】'})
      && wf({stage:'cut',code:1,output:'[commit] 点名落暂存失败'}).owner.endsWith('tenonrail-plan-commit.cjs'));
    const pressure={id:'pressure',long:false};
    ck('压测计划与报告不跑模型，预试、整批和同号复验交后台',
      !backgroundAction(pressure,['--pressure-plan'])&&!backgroundAction(pressure,['--pressure-pilot-report=tr-pilot-AbCd23'])
      && !backgroundAction(pressure,['--pressure-pilot','--cmd=external'])&&backgroundAction(pressure,['--pressure-run'])
      && backgroundAction(pressure,['--pressure-pilot'])&&backgroundAction(pressure,['--pressure-retest=pressure-'+'0'.repeat(24)]));
    const r3 = route('随便一句话');
    ck('零命中给候选清单', r3.verdict === 'unknown' && r3.candidates.length === INTENTS.intents.length);
    const d = dispatch(r1);
    ck('长活回执只 planned 不等待、不假称已起', d.kind === 'planned' && /待后台启动/.test(d.human) && /tenonrail-console\.cjs/.test(d.next)
      && /升号发版/.test(d.next));
    const rows = readRows();
    ck('派发即入账且原话原样留存', rows.some(function (x) { return x.input === '升号发版' && x.intentId === 'release'; }));
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    return checks.every(function (c) { return c.ok; }) ? 0 : 1;
  }
  if (argv.indexOf('--list-intents') >= 0) {
    console.log('ask｜问记忆｜只读查询（命中后按需引用）');
    console.log(require('./lib/tenonrail-rule-sources.cjs').listing);
    for (const line of gap.queryCatalogLines()) console.log(line);
    INTENTS.intents.forEach(function (it) {
      console.log(it.id + '｜' + require('./lib/tenonrail-true-name.cjs').intentName(it) + '｜' + it.say.join('/') + '｜' + (it.long ? '长活' : '短活'));
    });
    return 0;
  }
  if (argv[0] === '--ack-result') {
    if (contract && (restricted || contract.targets.length)) { console.error('本任务未授权写入签收记录'); return 7; }
    const [, id, digest, receiver] = argv;
    if (argv.length !== 4) { console.error('用法：--ack-result <runId> <digest> <receiver>'); return 2; }
    try { console.log(JSON.stringify(await BUS.acknowledge(id, digest, receiver))); return 0; }
    catch (error) { console.error(error.message); return 3; }
  }
  if (argv.indexOf('--status') >= 0) {
    const id = argv[argv.indexOf('--status') + 1];
    if (argv.includes('--json')) {
      if (!id || id.startsWith('--')) {
        console.error('用法：node scripts/tenonrail-console.cjs --status <runId> --json');
        return 2;
      }
      const status = BUS.runStatus(id);
      const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
      console.log(JSON.stringify({...status,...statusReadings(project,null,id)}));
      if (status.dispatchProblems.readError || status.archiveProblems.readError) return 1;
      if (status.dispatchProblems.damagedLines.length || status.archiveProblems.damagedLines.length) return 3;
      if(status.resultProblem)return 3;
      return status.lifecycle.length || status.runs.length ? 0 : 4;
    }
    const state = BUS.inspect();
    if (state.readError) console.error('[console] 派发账读取失败：' + state.readError);
    if (state.damagedLines.length) console.error('[console] 派发账损坏行：' + state.damagedLines.join('、'));
    if (id && !id.startsWith('--')) {
      const status=BUS.runStatus(id), outcome=status.outcome;
      showBaseline('收工时',status.baselineAtClose);
      showBaseline('当前',status.baseline);
      showCoverage('收工时',status.coverageAtClose);
      showCoverage('当前',status.coverage);
      if(status.taskResult) {
        const value=status.taskResult;
        const text=require('./lib/tenonrail-task-result.cjs').describe(value,{...value.scope,runId:id},BUS.runStatus);
        console.log('['+(status.resultSource==='recorded'?'原回执':'历史读数复算')+'] '+text+' digest='+value.sha256);
      }
      if(status.resultProblem){console.error(status.resultProblem);return 3;}
      if (outcome) {
        console.log(releaseStatusText(id,status));
        if (outcome.state==='running' || outcome.state==='planned') {
          if (state.readError || status.dispatchProblems.readError || status.archiveProblems.readError) return 1;
          return state.damagedLines.length || status.dispatchProblems.damagedLines.length || status.archiveProblems.damagedLines.length ? 3 : 0;
        }
      }
    }
    const rows = state.rows.filter(function (r) {
      return !['task-readings', 'task-usage', 'result-received','notification-delivered','notification-published','release-wake','release-repair-resumed'].includes(r.kind) && (!id || r.runId === id);
    }).slice(-10);
    rows.forEach(r => console.log(statusRow(r)));
    if (state.readError) return 1;
    if (state.damagedLines.length) return 3;
    if (!rows.length) console.log('[console] 无派发记录');
    return 0;
  }
  /* 2026-12-03 主人令：中控自己的第一念——逐字拆原话、只走唯一正路，
     与9个执行节点同源于 tenonrail-first-thought-guide.cjs；排在逐字分析纪律之前。 */
  try {
    require('./lib/tenonrail-first-thought-guide.cjs').linesFor('console').forEach(function (l) { if (!auditRead) console.log(l); });
  } catch (error) { console.error('[BLOCKED] 无法取得中控第一念：' + error.message); return 7; }
  const words = argv.filter(function (a) { return a.charAt(0) !== '-'; });
  if (!words.length) {
    console.error('用法：node scripts/tenonrail-console.cjs "<自然语言>" [--dry] | --list-intents | --status [runId] | --status <runId> --json | --ack-result <runId> <digest> <receiver> | --self-check');
    console.error('发布链分组复验请运行 node scripts/tenonrail-red-verify.cjs --help。框架检查不代表项目验收或发版放行。');
    process.exit(2);
  }
  /* 2026-12-03 主人令：收到任何需求，先自动附逐字分析纪律（事前灌输，不靠人记）。 */
  if (argv.indexOf('--dry') < 0) {
    try {
      const ad = require('./lib/tenonrail-ask-discipline.cjs');
      const line = ad.withDiscipline(words.join(' '));
      if (line && !auditRead) console.log(line);
    } catch (eAd) { /* 纪律提示不挡路由 */ }
  }
  /* 主人2026-12-06令：问记忆不是口令。问句优先走全账检索，不被"发版"等子串误路由成命令。 */
  if (!contract && !argv.includes('--exec') && !argv.includes('--dry') && isQuestionText(requestText)) {
    if (answerFromAllBooks(requestText)) return 0;
  }
  const r = routeCommand(words);
  if (r.verdict !== 'hit') {
    const operation = r.verdict === 'unknown' && words.length === 1 && require('./lib/tenonrail-router-registry.cjs').exactOperation(words[0]);
    if (operation && operation.id === 'probe') {
      console.log('[中控台] ' + operation.partId + '（' + operation.machine + '）→ ' + operation.guide);
      return argv.includes('--exec') ? 2 : 0;
    }
    /* 2026-12-06 主人令：问记忆不是口令——用户只问问题。任何自然语言问题（未命中命令意图、
       非能力请求）先走全账检索：问题为线索、时间为横切面，所有账本+能力册+记忆馆互证。 */
    if (!contract && r.verdict === 'unknown' && onlyGapFlags && requestText
        && !/不要|禁止|取消|先别|暂不/.test(requestText)) {
      if (answerFromAllBooks(requestText)) return 0;
      console.log(assessQuestion(requestText));
      const outcome=gap.requestQuery(requestText,taskIdForGap); console.log(outcome.text); return outcome.code;
    }
    const out = { ok: false, kind: 'ask', human: r.verdict === 'ask'
      ? ('你说的可能有多义：' + r.candidates.join('、') + '；请选一个')
      : ('中控只接任务单；自然语言请走统筹入口 docs/issues/coordinate。没认出来。我能做：' + r.candidates.join('、')), next: '再说一句更具体的', evidence: '' };
    console.log(out.human);
    process.exit(7);
  }
  if (argv.includes('--exec') && String(process.env.TENONRAIL_PROJECT || '').trim()
      && ['debug','draft','cut','seal','submit','release','chain'].includes(r.intent.id)
      && !require('./lib/tenonrail-paths.cjs').currentProject()) {
    /* 未接管不是终点，是缺一步接管。只改引导、不放行：没有接管凭据仍不派发产品操作。
       主人问「为什么要给目录」时指出：已接管项目从登记册自动识别，未接管的应告知怎么接管。 */
    const wantedName = String(process.env.TENONRAIL_PROJECT || '').trim();
    console.error('[中控台] 项目「' + wantedName + '」尚未被鲁班锁接管，未派发产品操作。');
    console.error('  若现在开始接管：在 Skill 入口用 takeover --take=' + wantedName + ' --home=<项目目录>（默认预演，确认后加 --apply 落盘）。');
    console.error('  已接管却报此错，说明当前目录与登记册不一致；从项目目录进入，或核对 config/projects/registry.json 的 takenOver 位。');
    return 7;
  }
  /* 写者身份自动获得：写项目件的意图若当前不是写者，先经启动器重投再执行。 */
  const strength=implementationMode(r.intent.id,argv);
  if (strength===null) {console.error('仅写稿和改机器件支持一次 --implementation-review=light|normal|challenge|off');return 2;}
  if (strength) ownFlags.add('--implementation-review='+strength);
  if (needsWriterRelaunch(r.intent.id, argv, process.env)) return relaunchAsWriter(argv);
  if (installed && (!['draft','cut'].includes(r.intent.id) || !argv.includes('--exec'))) {
    console.error('独立安装接入只接受显式执行写稿或落刀'); return 7;
  }
  if (r.intent.id === 'release' && argv.includes('--exec')) {
    const source = require('./lib/tenonrail-console-gate.cjs').releaseSource(ROOT);
    if (!source.ok) { console.error('[中控台] ' + source.why); return 7; }
  }
  const inventory=require('./lib/tenonrail-router-registry.cjs');
  const stock=inventory.capabilityInventory();
  if(!inventory.callableIntent(stock,r.intent)) {
    console.error('当前接不住：已登记意图的实际入口缺失或已撤销；灰档缺口，需监督方评估。');return 7;
  }
  if (argv.indexOf('--dry') >= 0) {
    console.log(inventory.inventorySummary(stock)+' 接得住。路由到「' + r.intent.title + '」（' + r.intent.machine + '）');
    if (r.intent.id==='machine') {
      const basis=previewMachineSource(argv);
      if(basis)console.log('[改前核对] '+JSON.stringify(basis));
    }
    /* 2026-12-03 主人令：收到写稿需求自动附用法，不让人/agent临时猜内部件。 */
    if (r.intent.id === 'draft') { try { console.log(require('./lib/tenonrail-write-usage.cjs').usage()); } catch (eU) {} }
    return 0;
  }
  // 只读审查沿用 audit 意图和任务契约，同步返回证据，不创建后台派发或落账。
  if (r.intent.id==='audit') {
    const audit=require('./tenonrail-audit-machine.cjs');
    const args=argv.filter((a,i)=>i!==argv.indexOf(words[0]) && !ownFlags.has(a) && a!=='--exec');
    try {
      if (audit.readMode(args)) {
        if (!auditRead) throw Error('只读审查须点名已登记的审查口令');
        const gate=gateForTask.decideTask(ROOT,contract,r.intent.id,args,{child,windowDigest});
        if (!gate.allowed || words.length!==1 || argv.filter(a=>a==='--exec').length>1)
          throw Error('未授权该只读审查');
        return audit.printReadOnly(args,{console:true,taskId:taskIdForGap});
      }
      if (args.includes('--apply') && !(args.includes('--physical') || args.includes('--fix')))
        throw Error('须明确点名体检处理或复核后修复');
    } catch (error) { console.error(JSON.stringify({kind:'refused',why:error.message}));return 7; }
  }
  let operationArgs = [];
  if (argv.includes('--exec')) {
    operationArgs=argv.filter((arg,i)=>!ownFlags.has(arg) && (r.intent.id==='release'?i!==argv.indexOf(words[0]):arg!==words[0]) && arg!=='--exec'
      && !arg.startsWith('--task-id=') && !arg.startsWith('--task-request='));
    if(r.intent.id==='pressure'){
      if(words.length!==1||!r.intent.say.includes(words[0])||argv.filter(a=>a==='--exec').length!==1||
          !require('./tenonrail-red-lab.cjs').pressureAction(operationArgs)){
        console.error('压测只接收一个登记动作，不能混入实验台的其他命令。');return 2;
      }
      const arg=operationArgs[0];
      if(arg.startsWith('--pressure-retest=')){
        const original=arg.split('=')[1];
        if(taskIdForGap&&taskIdForGap!==original){console.error('压测任务号不符');return 7;}
        try{require('./lib/tenonrail-evolution-pressure.cjs').retest(original);}
        catch(error){console.error(error.message);return 7;}
      }
    }
    if (r.intent.id==='release') {
      const bound=checkedRelease(words[0],operationArgs,require('./lib/tenonrail-paths.cjs').currentProject()?.project);
      if(!bound) {
        /* 和未接管那处同一类：只说不行会把人卡死。分别点名两种成因，仍不放行。 */
        const namedProject = String(operationArgs.find(a=>a.startsWith('--project=')) || '').slice('--project='.length);
        console.error('[中控台] 发版未派发：口令不完整，或点名项目与当前接管登记不一致。');
        if (namedProject) console.error('  点名项目「' + namedProject + '」；先按 Skill 入口 takeover --take=' + namedProject + ' --home=<项目目录> 接管（默认预演，确认后 --apply），再从该项目目录发版。');
        console.error('  完整口令见：node scripts/tenonrail-console.cjs --status；发版只接受已登记的完整轨道或只读动作。');
        return 2;
      }
      if (require('./lib/tenonrail-paths.cjs').currentProject()?.project)
        taskIdForGap=releaseTask(bound.action,taskIdForGap);
      operationArgs=bound.args;
      if(bound.claim) ownFlags.add(bound.claim);
    }
    const noExec=/不要|禁止|取消执行|只看|仅观察|先别/.test(words[0]);
    const decision=noExec?{...gateForTask.taskView(taskRoot,contract),allowed:false,reason:'口令限制'}:
      gateForTask.decideTask(ROOT,contract,r.intent.id,operationArgs,{child,reserve:true,windowDigest});
    if(decision.allowed&&contract?.window&&r.intent.id==='machine'){
      process.once('exit',()=>{try{gateForTask.finishTask(ROOT,contract,child,windowDigest);}catch{/* 已交接给子进程或已收回 */}});
    }
    if(contract){
      record({kind:'contract-decision',taskId:taskIdForGap,project:contract.project,contract:decision,child});
      console.log('[任务契约] '+JSON.stringify(decision));
    }
    if (!decision.allowed) {
      const runId='console-'+Date.now()+'-'+hash(r.raw+r.intent.id);
      record({runId, input:r.raw, intentId:r.intent.id, machine:r.intent.machine, taskId:taskIdForGap,kind:'denied',exitCode:7});
      console.error('本任务未授权该目标或动作，已记拒绝 '+runId); return 7;
    }
    if(contract?.policy && r.intent.id==='machine'){
      const rel=operationArgs.find(x=>x.startsWith('--path='))?.slice(7);
      const frozen=contract.policy.hashes[rel];
      if(frozen){
        if(operationArgs.some(a=>a.startsWith('--expect-source=')&&a!=='--expect-source='+frozen))return 7;
        if(!operationArgs.includes('--expect-source='+frozen)){argv.push('--expect-source='+frozen);operationArgs.push('--expect-source='+frozen);}
      }
    }
    if (r.intent.id==='debug') {
      const symptomOnly = debugReadArgs(operationArgs);
      const keys = operationArgs.map(arg => arg.split('=',1)[0]);
      const confirmedHandoff = taskIdForGap && new Set(keys).size===keys.length
        && operationArgs.includes('--to-draft') && operationArgs.includes('--dispatch-draft')
        && operationArgs.some(arg => /^--target=\S/u.test(arg)) && operationArgs.some(arg => /^--claim=\S/u.test(arg))
        && operationArgs.every(arg => arg==='--to-draft' || arg==='--dispatch-draft' || /^--(?:target|claim|symptom|fix)=\S/u.test(arg));
      if (!symptomOnly && !confirmedHandoff) {
        console.error('排障接症状原文、自动取证或限定日志窗。交接写稿须点名原任务、产品件和已确认的取证文件。');
        return 2;
      }
    }
    if (installed) {
      try { packageReceipt = checkInstalledWorkflow(ROOT,r.intent.id,operationArgs); }
      catch (err) { console.error('[鲁班锁] '+err.message); return 7; }
      console.log('[鲁班锁] '+packageReceipt.project+' '+packageReceipt.workflow+' '+packageReceipt.version+' 回执 '+packageReceipt.id);
    }
  }
  let draftContext;
  if (r.intent.id==='draft' && (operationArgs.includes('--analyze') ||
      operationArgs.some(arg=>arg.startsWith('--ask=') && arg.includes('scripts/')))) {
    for(const key of ['--task-request','--task-id','--ask','--target']){
      const values=argv.filter(arg=>arg.startsWith(key+'='));
      if(values.length>1 || argv.includes(key) || values.some(arg=>!arg.slice(key.length+1).trim())){
        console.error('[中控台] 写稿研判参数 '+key+' 重复或为空，无法确认唯一来源。');
        return 7;
      }
    }
  }
  if (r.intent.id==='draft' && !process.env.TENONRAIL_WORKFLOW_BASE &&
      operationArgs.some(arg=>arg==='--analyze'||arg.startsWith('--ask=')||arg.startsWith('--target='))) {
    try {
      draftContext=require('./lib/tenonrail-task-baseline.cjs').resolveDraft();
    } catch (error) {
      console.error('[中控台] 写稿未读取产品：'+error.message+'。请从目标项目目录发起或交由宿主指定项目。');
      return 7;
    }
  }
  const dispatchProject = taskIdForGap && require('./lib/tenonrail-paths.cjs').currentProject()?.project;
  if (argv.includes('--exec') && r.intent.id==='chain' && operationArgs.some(a=>a.startsWith('--repair-order='))) {
    const marks=operationArgs.filter(a=>a.startsWith('--repair-order='));
    if (!dispatchProject || !taskIdForGap || marks.length!==1 || !argv.includes('--task-id='+taskIdForGap)) return 7;
    const args=operationArgs.filter(a=>a!==marks[0]);
    try {
      // Windows 的产品写者与发布账户使用不同的签名密钥。在写者进程里绑定并完成整个探针子单，
      // 只带原始实参重投。宿主回读同一任务的持久回执并认领，绝不跨账号复制授权令牌。
      const log=BUS.inspect();
      const order=BUS.repairOrder(log.rows,dispatchProject,taskIdForGap);
      if (log.readError || log.damagedLines.length || !order || marks[0]!=='--repair-order='+order.anchor)
        throw Error('原施工单无效或已结束');
      const rhythm=require('./tenonrail-evolution-rhythm.cjs');
      const probe=rhythm.isProbeGroup(order.groups) || rhythm.isTimingGroup(order.groups);
      const delegate=probe && !writerLib.isWriter() && writerLib.launcherAvailable();
      const worker=probe && writerLib.isWriter() && process.argv.length===raw.length+3;
      if (delegate) {
        const status=relaunchAsWriter(argv);
        if (status!==0) return status;
      }
      const state=require('./lib/tenonrail-deploy-state.cjs');
      return await state.withProjectLock(ROOT,'product-repair-'+taskIdForGap,async()=>{
        const chain=require('./tenonrail-chain-run.cjs');
        const ticket=chain.bindProductRepair(dispatchProject,taskIdForGap,marks[0].slice('--repair-order='.length),args);
        // 原单接收子进程的持久回执。即使子进程在回执之后异常退出，也由同一次父单派发接着复验。
        const collect=()=>{
          const log=BUS.inspect();
          if (log.readError || log.damagedLines.length) throw Error('原派发记录不完整');
          const completed=log.rows.filter(row=>row.kind==='completed' && row.intentId==='chain' && row.exitCode===0
            && row.taskId===ticket.childTaskId && row.project===dispatchProject);
          if (completed.length>1) throw Error('子单存在多份完成回执');
          const parent=pendingRepair(ticket.runId);
          if (!parent || parent.anchor!==ticket.anchor) throw Error('产品维修原单已结束或发生变化');
          if (worker && completed.length) return Promise.resolve(0);
          return completed.length ? resumeDelivery(parent,completed[0].runId,process.env) : null;
        };
        const previous=collect();
        if (previous) return previous;
        if (delegate) throw Error('写者未交回探针子单的唯一完成回执');
        const env={...process.env,TENONRAIL_TASK_ID:ticket.childTaskId,
          TENONRAIL_PRODUCT_REPAIR_GRANT:gateForTask.issueEnv(ticket.runId,chain.productGrant(ticket)).TENONRAIL_CONSOLE_TOKEN};
        for (const k of ['TENONRAIL_CONSOLE_TOKEN','TENONRAIL_CONSOLE_RUNID','TENONRAIL_DISPATCH_ACTION','TENONRAIL_DISPATCH_PROOF',
          'TENONRAIL_DEPLOY_DAEMON','TENONRAIL_SHIP_MACHINE','TENONRAIL_EDIT_REQUEST_TOKEN','TENONRAIL_MACHINE_ROUTE']) delete env[k];
        const child=require('node:child_process').spawnSync(process.execPath,
          [__filename,'走链','--exec','--task-id='+ticket.childTaskId,...args],
          {cwd:ROOT,stdio:'inherit',windowsHide:true,env});
        const receipt=collect();
        if (receipt) return receipt;
        if (!child.status) throw Error('子任务退出后未取得可信完成回执');
        return child.status;
      });
    } catch(error) {console.error('[进化机] 产品维修交件未确认 '+error.message);return 7;}
  }
  if (/^product-[a-f0-9]{64}$/.test(taskIdForGap) && argv.includes('--exec')) {
    try { require('./tenonrail-chain-run.cjs').productAuthority(dispatchProject,taskIdForGap,r.intent.id,operationArgs); }
    catch(error) {console.error('[进化机] '+error.message);return 7;}
  }
  if (argv.includes('--exec') && r.intent.id==='release'
      && ['发版','升号发版','打壳发版','热更发版'].includes(releaseCommand(words[0],operationArgs))) {
    const project=require('./lib/tenonrail-paths.cjs').currentProject()?.project;
    const rows=BUS.inspect();
    if (rows.readError || rows.damagedLines.length) {console.error('派发账不完整，拒绝覆盖原施工单');return 6;}
    const plan=BUS.latestReleasePlan(rows.rows,project);
    const order=plan && BUS.repairOrder(rows.rows,project,plan.taskId);
    if (order) {console.error(BUS.describeOrder(order));return 6;}
  }
  const invoke=()=>dispatchRequest({r,argv,operationArgs,ownFlags,words,taskIdForGap,dispatchProject,
    draftContext,strength,contract,windowDigest,child,packageReceipt});
  if(r.intent.id!=='draft' || !argv.includes('--exec') || !taskIdForGap || !dispatchProject)
    return invoke();

  // 首单的改前清单和原话必须归同一派发。已有两项依据时，后继提议仍按各自的前版竞争。
  const same=BUS.inspect().rows.filter(row=>row.taskId===taskIdForGap && row.project===dispatchProject);
  if(same.some(row=>row.kind==='intent-source') &&
     same.some(row=>row.kind==='dry' && row.intentId==='draft' && row.baselineRef?.sha256 && row.coverageBase?.sha256))
    return invoke();
  const role=JSON.stringify(['draft-intake',path.resolve(BUS.BOOK()),dispatchProject,taskIdForGap]);
  let entered=false;
  try {
    return await require('./lib/tenonrail-deploy-state.cjs').withProjectLock(ROOT,role,()=>{
      entered=true;
      return invoke();
    });
  } catch(error) {
    if(entered || error.code!=='EADDRINUSE')throw error;
    console.error('[中控台] 同项目原任务正在首次受理，未追加派发。按原任务回读。');
    return 7;
  }
}

async function dispatchRequest({r,argv,operationArgs,ownFlags,words,taskIdForGap,dispatchProject,
    draftContext,strength,contract,windowDigest,child,packageReceipt}) {
  let out;
  try { out = dispatch(r,operationArgs,argv.includes('--exec') && taskIdForGap
    ? { taskId:taskIdForGap, project:dispatchProject } : {}); }
  catch (error) {
    console.error('[中控台] 派发未开始：' + error.message);
    return 1;
  }
  if (out.reused) {
    console.log(out.human + '（' + out.runId + '）');
    return 0;
  }
  /* 2026-11-30 主人令：内部命令只认中控台调配——--exec 让中控台**真正执行**（不是只指路），
     并签发能力令牌注入 env；内部命令校验令牌，外部直接调没有令牌即拒绝。 */
  if (argv.indexOf('--exec') >= 0) {
    /* 2026-12-03 主人令：发版前认领在途 runId，有正在跑的发版就不重发（防撞单飞锁）。
       真相源 .deploy-state.json —— 不是后台日志、不是派发账（有脏行/漏记）。 */
    /* 只拦真起新链口令；核对/补齐/回滚/进度是恢复与查询，放行（防误伤僵尸收尾）。 */
    if (r.intent.id === 'release' && BUS.releaseLaunch({kind:'planned',intentId:'release',
        releaseAction:releaseCommand(words[0],operationArgs)})) {
      try {
        const ri = require('./lib/tenonrail-release-inflight.cjs').check();
        if (ri.inflight.length) { console.error('[中控台] ' + ri.hint); return 6; }
      } catch (eRi) { /* 查询失败不挡发版，单飞锁仍是兜底 */ }
    }
    const gate = require('./lib/tenonrail-console-gate.cjs');
    const cmd = path.join(__dirname, machineCommand(r.intent, argv) + '.cjs');
    /* 令牌机器名 = 实际被调命令名：发版意图 routed 到 release-auto，令牌也须签给它，
       否则 release-auto 校验时会因机器名不符被拒（签 deploy-orchestrator ≠ 实际 release-auto）。 */
    /* 落刀机内部会 spawn 写稿机 --deliver / 判据子进程，令牌需链内通行 ⇒ 签 machine='*'；
       其余意图签精确机器名，链外调用仍被拒。 */
    const execMachine = r.intent.machine === 'deploy-orchestrator' ? 'release-auto'
      : (r.intent.id === 'machine' ? 'machine-edit' : r.intent.machine);
    const tokenEnv = gate.issueEnv(out.runId, execMachine);
    const cp = require('child_process');
    console.log('[中控台] 执行 ' + r.intent.id + ' → node ' + path.relative(ROOT, cmd) + '（runId=' + out.runId + '，令牌已注入）');
    /* 2026-12-03：真执行写稿时也附权威用法，防执行者临时猜内部件。 */
    if (r.intent.id === 'draft') { try { console.log(require('./lib/tenonrail-write-usage.cjs').usage()); } catch (eU2) {} }
    /* 透传：中控台自己的第 0 个位置参数是自然语言意图（吃掉），--exec/--dry 是自己的开关（吃掉）；
       其余全部透传给内部命令——含 --seed/--ask 等开关和稿路径等位置参数。 */
    const taskId = taskIdForGap;
    const request = argv.find(arg => arg.startsWith('--task-request='))?.slice(15);
    let eatenIntent = false;
    let passthrough = argv.filter(function (a) {
      if (ownFlags.has(a) || a === '--exec' || a === '--dry' || a.startsWith('--task-id=') || a.startsWith('--task-request=')) return false;
      if (a.indexOf('--') === 0) return true;
      if (!eatenIntent) { eatenIntent = true; return false; }  // 第 0 个位置参数=中控台意图
      return true;
    });
    const marks=passthrough.filter(s=>s.startsWith('--repair-order='));
    if (!marks.length && taskId && dispatchProject && r.intent.id==='machine' && !passthrough.includes('--dry-run')) {
      const book=BUS.inspect();
      const active=BUS.repairOrder(book.rows,dispatchProject,taskId);
      if (active) {
        console.error('[进化机] 原任务有待交件的监督施工单，不接受脱离原单的修机提交。');
        console.error(BUS.describeOrder(active));
        return 7;
      }
      if (argv.includes('--task-id='+taskId)) {
        try {
          const recovered=await require('./lib/tenonrail-deploy-state.cjs').withProjectLock(ROOT,
            'workflow-delivery-'+dispatchProject+'-'+taskId,
            ()=>require('./tenonrail-evolution-machine.cjs').restoreWorkflowDelivery({project:dispatchProject,taskId}));
          if (recovered) console.error('[进化机] 原单续交 '+recovered.sourceRunId+' '+recovered.text);
        } catch(error) { console.error('[进化机] '+error.message); return 7; }
      }
    }
    let delivery;
    if (marks.length) {
      if (r.intent.id!=='machine' || marks.length!==1 || !argv.includes('--task-id='+taskId)) return 7;
      passthrough=passthrough.filter(s=>s!==marks[0]);
      try { delivery=repairDelivery(dispatchProject,taskId,marks[0].slice('--repair-order='.length),passthrough); }
      catch (error) {console.error('[进化机] '+error.message);return 7;}
    }
    /* 2026-12-09 主人令：0学习成本——中控智能识别筛选喂料，不因喂错一个词触发错路。
       写稿机 detect() 用子串正则认动作词，正常叙述里的"写稿/重写"会被误认成口令
       （"仅写稿不落刀"→needRootCause、"不重写播放器"→new），错误指路把 agent 引出黑箱。
       此处在派发前对 --ask 文本做规范化：过滤正文噪音触发词、保留真祈使口令，
       只把有效需求交下去。纯函数收口一处，不打地鼠改动作词库。 */
    if (r.intent.id === 'draft') {
      try {
        const norm = require('./lib/tenonrail-ask-normalize.cjs');
        passthrough = passthrough.map(function (a) {
          if (a.indexOf('--ask=') !== 0) return a;
          const n = norm.normalize(a.slice(6));
          if (!n.changed) return a;
          console.log('[中控·喂料筛选] 已过滤正文触发词（' + n.filtered.length + ' 处），按有效需求从正路派发');
          return '--ask=' + n.text;
        });
      } catch (eNorm) { /* 筛选件缺席不挡正路 */ }
    }
    /* 2026-12-03 主人令：写稿机黑箱——对外只放行 --ask，内部件不许从中控派发。
       手册§1.2 承诺 --ask 是唯一对外入口，--seed/--fill/--deliver 是内部件；
       此前中控给 draft 签令牌时把这些内部件也放行了，agent 可绕开 --ask 自串+卡点自修的黑箱、
       手动填槽再即兴猜源码。写稿机内部 --ask 仍自串这些件（进程内直调，不经中控），不受影响。 */
    if (r.intent.id === 'draft') {
      /* 只封"手动填语义槽/产出"的旗标（agent 乱撞口）；--renew/--resume/--follow/--plan/--blueprint
         是重钉位置、接续、指路正路（进化机自修后按 --resume --follow --plan 续跑、机器指路 --renew --write），
         放行——封它们等于把机器闭环也堵死。 */
      const INNER = ['--seed', '--fill', '--deliver', '--evidence', '--apply',
        '--once', '--roadmap', '--seed-missing', '--write'];
      /* 2026-12-07：--renew 在场的 --write 是「重钉落盘」，不是改稿正文——
         本段注释自己就写着「机器指路 --renew --write」要放行，名单却把它堵了。 */
      const renewWrite = passthrough.indexOf('--write') >= 0
        && passthrough.some(function (a) { return a === '--renew' || a.indexOf('--renew=') === 0; });
      /* 2026-12-07 修：--fill 配 --claims 是**正路补槽**（交付闸要的落刀正文/三节只能从 claims 进），
         机器指南明写「由 --fill --claims= 抄进稿」，中控却把它当内部件封了 ⇒ 正门给不出。
         按紧邻 --renew --write 的同一口径放行。
         2026-12-09 收紧：只放行**机器内部生成**的清单（_claims-auto-* / _claims-rootcause-*）。
         agent 手写的 _claims-*.md 不许从外面喂——那是重做写稿机内部的活、绕开黑箱（主人令）。
         agent 该在稿里哨兵处补落刀正文，claims 由机器内部自动带。 */
      const claimsArgs = passthrough.filter(function (a) { return a.indexOf('--claims=') === 0; });
      const machineClaimsRe = /(?:^|\/)_claims-(?:auto|rootcause)-[^/]+$/;
      const fillWithClaims = passthrough.indexOf('--fill') >= 0
        && claimsArgs.length > 0
        && claimsArgs.every(function (a) { return machineClaimsRe.test(String(a.slice(9)).replace(/\\/g, '/')); });
      /* 2026-12-07：--deliver（交付闸）与 --apply（落刀施工）带 --plan 点名时同样是正路——
         原来整条刀生命周期都被封在正门之外，稿永远停在骨架。放行不等于变绿：闸该红仍红。 */
      const planBound = passthrough.some(function (a) { return a.indexOf('--plan=') === 0; });
      const leaked = INNER.find(function (f) {
        if (renewWrite && f === '--write') return false;
        if (fillWithClaims && f === '--fill') return false;
        if (planBound && (f === '--deliver' || f === '--apply')) return false;
        return passthrough.some(function (a) { return a === f || a.indexOf(f + "=") === 0; });
      });
      if (leaked && argv.indexOf('--exec') >= 0) {
        console.error('[中控台·写稿黑箱] ' + leaked + ' 是写稿机内部件，不对外派发。'
          + '　正路：node scripts/tenonrail-console.cjs "写稿" --ask="<需求+产品路径>" —— 内部自串与卡点自修由机器闭环。');
        return 7;
      }
    }
    if (r.intent.id === 'release') {
      const matched = releaseCommand(words[0], passthrough);
      if (!matched) {
        console.error('[中控台] 发版执行需完整口令。只接受：' + Array.from(RELEASE_COMMANDS.keys()).join('／'));
        return 2;
      }
      passthrough = [matched];
    }
    /* 2026-11-30 欠账107/108 去根：中控台派发时**剥离自己的发版态环境变量**。
       实测事故：我用 TENONRAIL_DEPLOY_DAEMON=1 起发版，这个变量透传给直写者 ⇒
       tenonrail-edit-tail.shipBlocking() 判"发版中" ⇒ 直写者写任何机器件都回滚 ⇒
       只能 cp 手写 + --no-verify ⇒ 一串红。派发者身份不该传给被派发者。
       令牌/运行必需保留，发版态/守卫态变量一律不继承。 */
    const SELF_ENV = ['TENONRAIL_DEPLOY_DAEMON', 'TENONRAIL_SHIP_MACHINE', 'TENONRAIL_DEPLOY_COMMIT_DURING_SHIP',
      'TENONRAIL_CLEAN_AUTH_PRIMARY', 'TENONRAIL_NO_MACHINE_COMMIT', 'TENONRAIL_EDIT_TAIL_OFF', 'TENONRAIL_EDIT_GUARD', 'TENONRAIL_CONSOLE_TOKEN', 'TENONRAIL_CONSOLE_RUNID'];
    const childEnv = Object.assign({}, process.env, tokenEnv);
    if (draftContext) {
      childEnv.TENONRAIL_PROJECT=draftContext.project;
      childEnv.TENONRAIL_PROJECT_HOME=draftContext.root;
    }
    if(strength) childEnv.TENONRAIL_IMPLEMENTATION_REVIEW=strength;
    SELF_ENV.forEach(function (k) { if (!(k in tokenEnv)) delete childEnv[k]; });
    /* 2026-11-30 欠账22：受控进程预加载只读哨兵——中控台派发的机器能写受保护文件
       (写前自动解锁写后恢复)，agent 手写/裸 node 无此预加载⇒EPERM 挡死。一处改全覆盖。 */
    /* Windows 路径反斜杠会被 Node 当 NODE_OPTIONS 转义吞掉 ⇒ 统一转正斜杠 */
    const guardAbs = require('path').join(__dirname, 'lib', 'tenonrail-ro-guard.cjs').replace(/\\/g, '/');
    childEnv.TENONRAIL_RO_GUARD_PRELOAD = '1';
    childEnv.TENONRAIL_MACHINE_ROUTE = JSON.stringify({ intentId: r.intent.id, intentTitle: r.intent.title,
      ...(r.intent.id==='machine' && out.coldHot?{coldHot:out.coldHot,baselineRef:out.baselineRef}:{}),
      machine: r.intent.machine, targetPath: path.relative(ROOT, cmd).replace(/\\/g, '/') });
    const windowClaim=contract?.window&&r.intent.id==='machine'?{id:contract.id,digest:windowDigest,child}:undefined;
    const signedAction=()=>gate.actionEnv(ROOT,out.runId,machineCommand(r.intent),passthrough,taskId,windowClaim);
    if (r.intent.id==='cut' && taskId) {
      // 签发范围时已同步复核原稿。让这次复核与随后执行的落刀读取同一已验运行号。
      const grant=gate.verify(tokenEnv,execMachine);
      if(!grant.ok || !grant.runId || grant.runId!==out.runId || grant.runId!==childEnv.TENONRAIL_CONSOLE_RUNID)
        throw Error('落刀签发前运行号与本次派发不一致');
      const parentRun=process.env.TENONRAIL_CONSOLE_RUNID;
      try {
        process.env.TENONRAIL_CONSOLE_RUNID=grant.runId;
        Object.assign(childEnv,signedAction());
      } finally {
        if(parentRun===undefined)delete process.env.TENONRAIL_CONSOLE_RUNID;
        else process.env.TENONRAIL_CONSOLE_RUNID=parentRun;
      }
    } else Object.assign(childEnv,signedAction());
    delete childEnv.TENONRAIL_EDIT_REQUEST_TOKEN;
    if (r.intent.id === 'machine') {
      childEnv.TENONRAIL_EDIT_REQUEST_TOKEN = gate.issueEnv(out.runId, gate.editRequest(ROOT, passthrough)).TENONRAIL_CONSOLE_TOKEN;
    }
    const prevNO = childEnv.NODE_OPTIONS || '';
    childEnv.NODE_OPTIONS = (prevNO ? prevNO + ' ' : '') + '--require="' + guardAbs + '"';
    if (backgroundAction(r.intent, passthrough)) {
      // 有宿主管理的作业继承真实输出和退码，避免脱离宿主后无法完成通知。
      try {
        if (r.intent.id==='release' && require('./lib/tenonrail-host-notify.cjs').hostsReleaseJob(childEnv)) {
          console.log('[中控台] 发版由宿主后台作业承载 runId='+out.runId);
          return await launchHostRelease(out.runId,passthrough,childEnv);
        }
        launchLong(r.intent, out.runId, passthrough, childEnv);
      }
      catch (error) {
        record({ runId: out.runId, input: r.raw, machine: r.intent.machine,
          intentId: r.intent.id, kind: 'failed', exitCode: 1, taskId, project:dispatchProject });
        console.error('[中控台] 后台启动失败：' + error.message);
        return 1;
      }
      return 0;
    }
    const taskFile = process.env.TENONRAIL_CONTINUE_SHADOW || (process.env.TENONRAIL_CONSOLE_SHADOW_BOOK
      ? process.env.TENONRAIL_CONSOLE_SHADOW_BOOK + '.tasks' : undefined);
    const event = (kind, text, evidence, eventId=out.runId) => require('./tenonrail-continue.cjs').taskEvent({
      taskId, project: require('./lib/tenonrail-paths.cjs').currentProject()?.project, from: '中控', kind, text, evidence, eventId, file: taskFile
    });
    if (taskId && dispatchProject && ['draft','debug'].includes(r.intent.id)
        && !passthrough.some(a=>['--self-check','--analyze','--triage','--dry-run'].includes(a))) {
      const map=require('./tenonrail-intent-map.cjs');
      const key={project:dispatchProject,taskId};
      const ask=passthrough.find(a=>a.startsWith('--ask='))?.slice(6);
      const handoff=ask && /(?:深层根因|现网锚|根因已确认|根因[：:=]|修法[：:])/.test(ask);
      const original=request || (r.intent.id==='debug' && passthrough.find(a=>/^--(?:text|symptom)=/.test(a))?.replace(/^--\w+=/,''));
      const prev=map.revisions(key).at(-1);
      if (original && !handoff) map.capture(key,original,out.runId);
      else if (ask && !prev && !handoff) map.capture(key,ask,out.runId);
      if (handoff && !prev) {
        console.error('[中控] 排障交接缺首条原话，保留原取证，禁止从根因或修法补造拍板');
        BUS.record({kind:'failed',runId:out.runId,intentId:r.intent.id,project:dispatchProject,taskId,exitCode:7});
        return 7;
      }
      const basis=map.revisions(key).at(-1);
      if (basis) childEnv.TENONRAIL_INTENT_VERSION=basis.version;
    }
    if (taskId && !r.intent.long) {
      // 只读研判保留筛选前的原句，让分析方能核对实际派发与任务要求。
      const inputArgs=r.intent.id==='draft' && operationArgs.includes('--analyze') ? operationArgs : passthrough;
      const supplied = request || inputArgs.find(arg => arg.startsWith('--ask='))?.slice(6);
      if (supplied) {
        const original=childEnv.TENONRAIL_INTENT_VERSION && dispatchProject && ['debug','draft'].includes(r.intent.id)
          ? require('./tenonrail-intent-map.cjs').revisions({taskId,project:dispatchProject}).at(-1)?.effective : '';
        event('request',original || supplied,'');
      }
    }
    const started = performance.now();
    const draftPhase = r.intent.id === 'draft' && ['--ask', '--fill-literal', '--fill', '--deliver', '--once']
      .find(phase => passthrough.some(arg => arg === phase || arg.startsWith(phase + '=')));
    const stage = taskId && dispatchProject && !passthrough.some(x=>['--analyze','--triage','--dry-run','--self-check'].includes(x))
      && (draftPhase ? (draftPhase==='--fill-literal' ? 'literal' : draftPhase.slice(2)) : r.intent.id==='cut' ? 'cut' : '');
    if (stage) {
      childEnv.TENONRAIL_WORKFLOW_DISPATCH=out.runId;
      // 先按当前项目、任务和稿号核对撤销记录，禁止旧稿经另一命令重入。
      const plan=passthrough.find(x=>x.startsWith('--plan='))?.slice(7)
        || passthrough.find(x=>x.startsWith('docs/wip/_drafts/'));
      if (plan && BUS.inspect().rows.some(x=>x.kind==='draft-superseded' && x.previousPlan===plan
          && x.project===dispatchProject)) {
        const text='原稿已撤销施工授权，按原任务新受理稿继续';
        console.error('[进化机] '+text);
        BUS.record({kind:'failed',runId:out.runId,intentId:r.intent.id,project:dispatchProject,taskId,exitCode:7});
        event('result',text,out.runId);
        console.log('[中控台] 执行结束 exit=7 runId='+out.runId);
        process.exit(7);
      }
    }
    // 只信同项目同任务的已验基线。核对实际传给写稿进程的路径和冻结版本。
    let workflowBaseline;
    if(r.intent.id==='draft' && process.env.TENONRAIL_WORKFLOW_BASE){
      const start=readRows().findLast(x=>x.project===dispatchProject && x.taskId===taskId && x.attempt===process.env.TENONRAIL_WORKFLOW_BASE);
      if(start?.kind!=='workflow-prepared' || start.workflow?.route!=='planned'
          || start.request!==request || path.relative(ROOT,start.machineRoot)
          || path.relative(start.workflow.tree,childEnv.TENONRAIL_PROJECT_HOME)
          || path.relative(start.workflow.tree,require('./lib/tenonrail-paths.cjs').projectHome()))
        throw Error('写稿项目与已验计划不符');
      const {at,actor,...prepared}=start;
      const w=require('./lib/tenonrail-draft-stage-guide.cjs').workspace(start.workflow,start,taskId,start.workflow);
      if(w.stage!=='draft'||!w.baseline.passed){
        // 仅这里能证明写稿还没有启动。已启动但回执失联的任务绝不据此重跑。
        BUS.record({...prepared,kind:'workflow-blocked',workflow:w,beforeSpawn:true,runId:out.runId});
        process.exit(7);
      }
      BUS.record({...prepared,kind:'skill-started'});
      workflowBaseline={tree:w.tree,commit:w.baseline.commit,files:w.files,requestDigest:start.requestDigest};
      delete childEnv.TENONRAIL_WORKFLOW_BASE;
    }
    const invoke = ()=> cp.spawnSync(process.execPath, [cmd].concat(passthrough), {
      cwd: ROOT, stdio: stage ? ['inherit','pipe','pipe'] : 'inherit', env: childEnv,
      encoding:'utf8',maxBuffer:32*1024*1024,
    });
    const guard=out.holdInputs && !passthrough.includes('--dry-run') && (stage==='ask' ||
      (r.intent.id==='machine' && passthrough.some(x=>x==='--path'||x.startsWith('--path='))));
    const checkArchive=r.intent.id==='release' && passthrough[0]==='核对发版'
      ? require('./lib/tenonrail-deploy-state.cjs').readState() : null;
    const {result:res,receipt:inputHold}=guard ? await out.holdInputs(invoke) : {result:invoke()};
    if (stage && res.stdout) process.stdout.write(res.stdout);
    if (stage && res.stderr) process.stderr.write(res.stderr);
    let code = res.status == null ? 1 : res.status;
    if (checkArchive && code===0) {
      try { await confirmArchive(checkArchive,dispatchProject); }
      catch (error) { console.error('[归档签收] 原轮待核实，保留原发布结果：'+error.message); }
    }
    let evolution;
    let reviewPlan='';
    let draftPause='',firstCandidate;
    const machineTarget=stage==='ask' && !childEnv.TENONRAIL_ASK_PLAN && !passthrough.some(a=>a.startsWith('--plan=')) &&
      require('./lib/tenonrail-task-baseline.cjs').machineTarget(passthrough.find(a=>a.startsWith('--ask='))?.slice(6));
    if (stage) {
      try {
        const draftBook=BUS.inspect();
        if (draftBook.readError || draftBook.damagedLines.length) throw Error('无法核实写稿受理记录');
        const receipts=draftBook.rows.filter(x=>x.runId===out.runId && x.project===dispatchProject && x.taskId===taskId);
        const accepted=receipts.findLast(x=>x.kind==='draft-accepted');
        const plan=accepted?.plan || passthrough.find(x=>x.startsWith('--plan='))?.slice(7)
          || passthrough.find(x=>x.startsWith('docs/wip/_drafts/')) || '';
        if (draftPhase) reviewPlan=plan;
        const handoff=!res.error && !machineTarget
          ? reviewHandoff(receipts,stage,code,plan) || (stage==='ask' && code===3
            ? draftHandoff(receipts,accepted,plan,childEnv) : null) : null;
        draftPause=handoff?.pause || '';
        const draftFirst=stage==='ask' && !plan && !accepted && receipts.find(r=>r.kind==='draft-first');
        if(draftFirst && code===3)draftPause=draftFirst.first?.adoption?.status==='passed' && !draftFirst.first.stale?
          '写稿首件已封存，待独立复验，未填槽、未交付':'写稿未取得有效首件，保留原任务';
        const analysisOnly=machineTarget && !plan && !accepted && !res.error && [0,3].includes(res.status);
        if(analysisOnly) {
          draftPause='机器目标待补证，尚未生成正文';
          if(code===0) {
            firstCandidate=require('./lib/tenonrail-first-body.cjs').preview(
              {project:dispatchProject,taskId,runId:out.runId},machineTarget.file);
            const {first,preview}=firstCandidate;
            const ready=firstCandidate.stage==='previewed' && !firstCandidate.reason &&
              firstCandidate.receivedFor && firstCandidate.observation && first?.sha256 && preview?.accepted===true &&
              first.sha256===preview.received && receipts.some(x=>['decision-reviewed','decision-issued'].includes(x.kind)
                && x.decisionDigest===first.decisionDigest && x.decisionVersion===first.decisionVersion &&
                x.intentVersion===first.intentVersion);
            if(!ready) {
              code=3;
              if(!firstCandidate.reason)firstCandidate={...firstCandidate,stage:'unverified',reason:'missing-first-evidence'};
            }
            draftPause=ready?'机器首件已封存和预演，行为待复验，未写入':
              '机器首件未通过 '+firstCandidate.stage+' '+firstCandidate.reason;
            console.log('[机器首件] '+JSON.stringify(firstCandidate));
          }
        }
        else if (!draftFirst && !handoff?.skipFault) evolution=require('./tenonrail-evolution-machine.cjs').workflowEvent({
          stage,code,plan,project:dispatchProject,taskId,runId:out.runId,accepted:!!accepted,
          output:[res.error?.message,res.stdout,res.stderr].filter(Boolean).join('\n')
        });
        if (evolution) {
          const notice='[进化机] '+taskId+' '+out.runId+' '+evolution.text;
          if (evolution.action==='takeover') {
            console.error(notice);
            console.error('[进化机] 修复时由直写者带 --task-id='+taskId+' 回传自证。只有原任务已授权整链才自动续走。');
          }
          else console.log(notice);
        }
      } catch (error) {
        console.error('[进化机] 交接凭据不完整，保留原任务 '+taskId+' '+out.runId+' '+error.message);
        code=code || 1;
      }
    }
    if (draftPhase) {
      try {
        const claims = passthrough.find(arg => arg.startsWith('--claims='));
        let claimsBytes = null;
        if (claims) {
          try { claimsBytes = require('node:fs').statSync(path.resolve(ROOT, claims.slice(9))).size; }
          catch (_) { /* 缺少输入实物时保留缺证。 */ }
        }
        const implementation=reviewDraftReceipt({project:dispatchProject,taskId,runId:out.runId,plan:reviewPlan,code});
        BUS.record({ kind: 'task-readings', intentId: 'draft', path: draftPhase,
          project:dispatchProject,taskId,machine: r.intent.machine, runId: out.runId, readings: {
            wallMs: Math.round(performance.now() - started), claimsBytes, exitCode: code, latestTest: 'missing',implementation,workflowBaseline,
            ...(machineTarget?{machineAnalysis:{...machineTarget,delivered:false,body:null}}:{}),
            ...(firstCandidate?{firstCandidate}:{}),
          } });
      } catch (error) { console.error('[中控台] 写稿用量写账失败：' + error.message); }
    }
    // 子进程的 stdout 可能带提议文本。只从本次派发的读数生成回话和通知。
    let taskView,bandTask;
    if(taskId && dispatchProject && r.intent.id==='machine' && !passthrough.includes('--dry-run')) {
      const key={project:dispatchProject,taskId,runId:out.runId,exitCode:code};
      try {
        const page=BUS.inspect();
        if (page.readError||page.damagedLines.length)throw Error('原派发不可核');
        const detail=require('./lib/tenonrail-task-result.cjs').writerStatus(page.rows,out.runId,key);
        if(detail?.resultSource==='recorded') {
          const value=detail.taskResult;
          code=require('./lib/tenonrail-writer-exit.cjs').outcomeCode(code,value,key);
          taskView=require('./lib/tenonrail-host-notify.cjs').resultNotice(value,key);
          if(!delivery && passthrough.some(a=>/^--path=scripts\/(?:lib\/)?(?:sdy|tenonrail)-[\w-]+\.cjs$/.test(a)))bandTask=value;
        }
      } catch {
        code=code||3;
        console.error('[中控台] 原单实物与分项回执无法核实，保留已有提交');
      }
    }
    if (taskId && !r.intent.long) {
      const target = passthrough.find(arg => arg.startsWith('--path='))?.slice(7);
      const preview = passthrough.includes('--dry-run');
      const outcome = taskView ? taskView.text : res.error || res.status == null ? '执行结果未确认' :
        r.intent.id==='debug' && debugReadArgs(passthrough) ?
          (code===3?'取证待补，尚未结案':code?'排障取证未完成':'已取证，尚未确认根因或写稿') :
          (draftPause && !evolution ? draftPause : code ? '执行失败' : preview ? '预览完成' : '执行完成');
      event('result', r.intent.title + ' ' + outcome + '（退出码 ' + code + '）'
        + (evolution ? ' '+evolution.text : ''),
        [out.runId,target,evolution?.runId,taskView?.digest].filter(Boolean).join(' '));
    }
    if (!r.intent.long || r.intent.id === 'release') {
      try {
        const terminal=BUS.record({ runId: out.runId, input: r.raw, intentId: r.intent.id, machine: r.intent.machine,
          kind: res.error || res.status == null ? 'unconfirmed' : code !== 0 ? 'failed' : (passthrough.indexOf('--dry-run') >= 0 ? 'preview' : 'completed'), exitCode: code, taskId, project:dispatchProject, ...(packageReceipt ? {packageReceipt} : {}),
          ...(inputHold ? {inputHold} : {}),
          ...(taskView?{resultDigest:taskView.digest}:{}),
          ...(delivery ? {repairOrder:delivery.anchor,repairDispatch:delivery.runId,repairPath:delivery.rel} : {}) });
        if(firstCandidate && !code && (terminal.resultProblem || terminal.taskResult?.format!==3 ||
          terminal.taskResult.adoption?.status!=='passed')) {
          console.error('[中控台] 首件采用无可回读的本次凭据');
          code=3;
        }
        if(bandTask && terminal.kind==='completed' && !code) {
          try { require('./tenonrail-band-coldhot.cjs').schedule(bandTask); }
          catch { console.error('[Band] 未能调度完整冷热对照，保留原提交'); }
        }
        showBaseline('收工时',terminal.baseline);
        showCoverage('收工时',terminal.coverage);
      } catch (e) {
        if(firstCandidate)code=code||3;
        console.error('[中控台] 执行回执写账失败：' + e.message);
      }
    }
    if (delivery && code && pendingRepair(delivery.runId)) console.log(BUS.describeOrder(delivery));
    if (r.intent.id==='machine' && taskId && dispatchProject && (code===0 || (delivery && code===3)) && !passthrough.includes('--dry-run')
        && argv.includes('--task-id='+taskId)) {
      let replay;
      let note='';
      try {
        if (delivery) {
          const checked=repairDelivery(dispatchProject,taskId,delivery.anchor,passthrough,out.runId);
          const rechecked=await resumeDelivery(checked,out.runId,childEnv);
          code=code || rechecked; // 原交件有红时，即使后续重验完成也保留原退码
          note='[进化机] 原派发 '+checked.runId+' '+(pendingRepair(checked.runId)
            ? '继续按原单施工' : '已交回发版守望 exit='+code);
        } else if(/^pressure-[a-f0-9]{24}$/.test(taskId)){
          const queued=await require('./lib/tenonrail-evolution-pressure.cjs').afterWriter({
            project:dispatchProject,taskId,runId:out.runId});
          if(queued?.paused&&queued.review){
            note='[进化机] 压测原单 '+taskId+' 本次交件短复验通过 '+queued.review+
              '，其他待核试次 '+queued.remaining.length+'，暂停模型长测，原单尚未核销';
          }else if(typeof queued==='string'&&queued){
            note='[进化机] 压测原单 '+taskId+' 交件已核对，后台复验派发 '+queued+'，尚未核销';
          }else throw Error('无人接手压测交件，保留原单');
        } else replay=require('./tenonrail-chain-run.cjs').continueAfterRepair({taskId,project:dispatchProject,runId:out.runId});
      } catch (error) {
        note='[进化机] 修机后续接未确认，保留原任务 '+taskId+' '+error.message;
        code=code || 7;
      }
      if (replay) {
        code=replay.confirmed && replay.runId && Number.isInteger(replay.code) ? replay.code : 7;
        note='[进化机] 修机提交已复核，续接原任务 '+taskId+' '+(replay.runId || '未取得派发回执')
          +(replay.confirmed ? ' exit='+code : ' 未取得终态');
        if (replay.out) console.log(replay.out);
        if (replay.err) console.error(replay.err);
        if (replay.verified) console.log('[进化机] 原技术故障已复验 '+replay.verified);
      }
      if (note) {
        console.log(note);
        try { recordResume(event,out.runId,note,delivery?.runId || replay?.runId || out.runId); }
        catch (error) {
          console.error('[中控台] 续接结果写账失败 '+out.runId+' '+error.message);
          code=code || 7;
        }
      }
    }
    console.log('[中控台] 执行结束 exit=' + code + ' runId=' + out.runId);
    process.exit(code);
  }
  console.log(out.human);
  /* 2026-12-06 主人令：旧回执打 kind:"dry"，看上去像"执行失败/没落盘"，实际是"只认了路、没动手"。
     歧义害人（agent 自己就把 route 回执误判成失败）。这里把话写死：未执行、要 --exec。 */
  console.log('[回执][未执行·仅路由] ' + JSON.stringify({ runId: out.runId, kind: 'routed-only', next: out.next, evidence: out.evidence })
    + ' —— 这行只表示"已认路但没动手"；要真落盘，同一句后面加 --exec');
  process.exit(0);
}

module.exports = { checkInstalledWorkflow, route: route, dispatch: dispatch, record: record, readRows: readRows, INTENTS: INTENTS, releaseCommand: releaseCommand };
if (require.main === module) main().then(code=>{ process.exitCode=code || 0; },error=>{
  console.error(error.message); process.exitCode=1;
});

/* 2026-12-08：意图数的自报口径（tenonrail-intent-keeper 读这两句核对清单与实现是否一致）。
   改意图时这三处要同步：console-intents.json 的 intents 数组、这两句、keeper 的核对。
   意图表 24 族；INTENTS.intents.length === 24 */

