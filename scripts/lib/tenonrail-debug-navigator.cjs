#!/usr/bin/env node
'use strict';
/**
 * 排障导航仪（2026-11-26，主人令：架构机是 agent 的领路工具／加速器）
 *
 * 排障机的"大脑"，对齐写稿机分析器（tenonrail-draft-analyze）的形状：
 *   给思路、方向、指引、思考方式——不替 agent 思考、不判根因、不出铁证结论。
 *   把 agent 从 8 分推到 10 分：机器把路铺到证据面前，导航卡摆出"下一步怎么想"，
 *   agent 做那一跳语义判断，判断完机器接着铺下一段。
 *
 * 四件事：
 *   ① 定起点：症状→听感层（复用 root-layer.classify），无层标"待探"不硬塞答案；
 *   ② 排 visit 顺序：把 code-tracer 的候选排成"先打开谁"，附为什么（命中词数/赋值密度/git 新旧）；
 *   ③ 出五句自审卡：听见/最后写入/错走法/对走法/证伪，逐条标已证/未证/待证；
 *   ④ 定召唤点：机器能力不可达时显式召唤 agent（needAgent + 待决 question + resumeAt）。
 *
 * 边界（对齐写稿分析器）：
 *   - 只出候选与待证，不出 path:line 铁证结论（那是 agent 打开代码后的产出）；
 *   - 不是答案表（与 code-tracer 纪律一致），不把已知路径抄成答案；
 *   - 不写盘产品件、不 spawn agent、不代拍板；召唤是"给 agent 一张待决卡"。
 *   - 纯函数（除 CLI 形态下只读调 root-layer/code-tracer），isArtifact:false。
 */
const path = require('path');

/** 五句自审（§4.2-650 的导航形态：给问法不给答案）。 */
const SELF_ASK = [
  { id: 'hear', ask: '听见：日志/原句对上哪一层？（先库→穷扫现网，记账行不是第一问）' },
  { id: 'lastWrite', ask: '最后写入：决定现象的那一次赋值是哪一个？（须打开代码填 path:line 原文）' },
  { id: 'wrongWalk', ask: '错走法：先前那次优化/赋值是失效、被覆盖、被删，还是没包住这一枝？' },
  { id: 'rightWalk', ask: '对走法：正确的走法要落到哪次赋值？（本卡不代选，打开后自填）' },
  { id: 'falsify', ask: '证伪：哪条证据能证明"不是根因"？（与错走法不同文件才算数）' },
];

/**
 * 判起点层：能定层就定，不能就"待探"，绝不硬塞。
 * @param {object} layer root-layer.classify 的结果（可为 null）
 */
function startOf(layer) {
  const lay = layer || {};
  const known = !!(lay.layer && lay.layer !== 'unknown' && lay.layer !== '待探');
  return {
    layer: known ? lay.layer : '待探',
    known: known,
    hint: known
      ? ('起点已定层「' + lay.layer + '」，按该层 open 列表逐枝打开；未证前不许当根因')
      : '层剧本没覆盖：症状太泛或未建层——先用代码追踪器探，别猜层',
    open: Array.isArray(lay.open) ? lay.open.slice() : [],
  };
}

/**
 * 排 visit 顺序：给 code-tracer 的 cites 排"先看谁"。
 * 排序理由可见（防抄第一个命中的近路），只挑路径与理由，不塞 path:line 结论。
 * @param {object} trace code-tracer.trace() 结果
 */
function visitOf(trace) {
  const cites = (trace && Array.isArray(trace.cites)) ? trace.cites : [];
  const byFile = {};
  cites.forEach(function (c) {
    const f = c.file || '';
    if (!byFile[f]) byFile[f] = { file: f, hits: 0, newestSha: '', reasons: [] };
    byFile[f].hits += 1;
    if (c.git && c.git.ok && c.git.sha && !byFile[f].newestSha) byFile[f].newestSha = c.git.sha;
  });
  const files = Object.keys(byFile).map(function (f) { return byFile[f]; });
  files.sort(function (a, b) {
    if (b.hits !== a.hits) return b.hits - a.hits;
    return a.file < b.file ? -1 : (a.file > b.file ? 1 : 0);
  });
  const visits = files.map(function (x, i) {
    const why = [];
    why.push('命中赋值 ' + x.hits + ' 处');
    if (x.newestSha) why.push('git 追到 ' + x.newestSha);
    /* 2026-12-07 修：原来只要排第 1 就说「证据最密」——实测命中总数只有 1 行 1 文件时也这么说，
       把人直接带去错的文件。现在要求「该文件命中 ≥3 处 且 追踪器判 confident」才算密。 */
    if (i === 0) {
      const dense = x.hits >= 3 && !!(trace && trace.confident);
      why.push(dense
        ? '证据最密，先看这里——但先看≠就是根因，仍要证伪'
        : ('仅 ' + x.hits + ' 处命中，不足以定向——先加探针或换更具体的症状词，别急着改产品'));
    }
    return { order: i + 1, file: x.file, why: why.join('；') };
  });
  return { visits: visits, totalFiles: files.length };
}

/**
 * 五句自审卡：逐条标状态。只认调用方给的 evidence 里已填的槽，不自己编。
 * @param {object} evidence { hear:'...', lastWrite:'...', wrongWalk:'...', rightWalk:'...', falsify:'...' }
 */
function selfAskOf(evidence) {
  const ev = evidence || {};
  return SELF_ASK.map(function (s) {
    const filled = typeof ev[s.id] === 'string' && ev[s.id].trim().length > 0;
    const hasCite = filled && /(?:content|api|includes|mobile)\/[\w./-]+\.(?:js|cjs|php|java):\d+/.test(ev[s.id]);
    return {
      id: s.id,
      ask: s.ask,
      status: filled ? (hasCite ? '已证' : '未证') : '待证',
      filled: filled ? ev[s.id] : '',
    };
  });
}

/**
 * 召唤判定：机器能力不可达 ⇒ needAgent，并给一个待决 question 与 resumeAt。
 * 四条触发（任一即召唤），对齐 §4 契约：
 *   a) trace 命中 0 文件； b) 层未定且无候选； c) 多枝证据冲突（≥3 文件且顶层命中并列）；
 *   d) 调用方显式标记为噪声/语义不明。
 */
function callOf(input, trace, visit, start) {
  const o = input || {};
  const reasons = [];
  const cites = (trace && trace.cites) || [];
  if (!trace || !trace.ok || cites.length === 0) reasons.push('代码追踪器未找到赋值候选（探针词命中不了代码）');
  if (!start.known && visit.totalFiles === 0) reasons.push('层未定且无候选路径：机器无法定起点');
  if (visit.totalFiles >= 3) reasons.push('多枝证据并存（' + visit.totalFiles + ' 文件），哪一枝是根因要语义判断');
  if (o.semanticUnclear === true) reasons.push('调用方标记语义不明，需 agent 辅助识别');
  const needAgent = reasons.length > 0;
  const evidence = cites.slice(0, 6).map(function (c) {
    /* 摆给 agent 看的候选证据是 trace 的原样 cite（含 path:line 原文）——
       这是"机器摆证据"，不是导航仪自己下的根因结论。 */
    return c.cite;
  });
  const question = needAgent
    ? (reasons.join('；') + '。请判：哪一个赋值最可能是决定现象的根因？须补哪条证伪证据？')
    : '';
  return {
    needAgent: needAgent,
    reasons: reasons,
    evidence: evidence,
    question: question,
    resumeAt: needAgent ? 'agent 判完回填 answer 后，从第③步五句自审继续' : '',
    /* 召唤必留痕：契约形状给出 kind，落账由接线方做（本库纯函数不写盘）。 */
    ledgerKind: needAgent ? 'debug-agent-call' : '',
  };
}

/**
 * 主入口：navigate(input) → 导航卡（人读 text + 机器读 card，isArtifact:false）。
 * @param {object} input { symptom, probe, reason, layer, evidence, semanticUnclear }
 * @param {object} deps  { trace: code-tracer.trace 结果, rootLayer: 可注入的定层库（测试用） }
 */
function navigate(input, deps) {
  const o = input || {};
  const d = deps || {};
  let layer = o.layer || null;
  if (!layer && d.rootLayer && typeof d.rootLayer.classify === 'function') {
    try { layer = d.rootLayer.classify(o.probe, o.reason, o.extra || {}); } catch (eL) { layer = null; }
  }
  const start = startOf(layer);
  const trace = d.trace || null;
  const visit = visitOf(trace);
  const askCard = selfAskOf(o.evidence);
  const call = callOf(o, trace, visit, start);
  const card = {
    isArtifact: false,
    symptom: String(o.symptom || o.probe || ''),
    start: start,
    visit: visit.visits,
    selfAsk: askCard,
    call: call,
    verdict: '', // 导航仪不判根因；此槽留给 agent，恒空
  };
  /* 2026-11-29 主人令：排障流程必须固定落地到机器——
     上轮加了探针的bug这轮先看日志；新bug穷尽本地排障才加探针。
     这条分流永远摆第①位，不让"日志最后一手"被一刀切误用。 */
  let probeRoute = { mode: 'unknown', probes: [], first: '' };
  try {
    probeRoute = require('./tenonrail-probe-watch.cjs').route(o.symptom || o.probe);
  } catch (eRoute) { /* 探针账不可用：退回原导航，不挡排障 */ }
  card.probeRoute = probeRoute.mode;
  card.probeFirst = probeRoute.first;

  const lines = [];
  lines.push('[排障导航仪] ' + (card.symptom || '(无症状)'));
  lines.push('⓪ 流程分流：' + probeRoute.first);
  lines.push('① 起点：' + start.layer + ' —— ' + start.hint);
  if (visit.visits.length) {
    lines.push('② 打开顺序（先看≠根因）：');
    visit.visits.slice(0, 5).forEach(function (v) { lines.push('   ' + v.order + '. ' + v.file + '　' + v.why); });
  } else {
    lines.push('② 打开顺序：暂无候选路径');
  }
  lines.push('③ 五句自审（铁证由你打开代码填，导航仪不伪造）：');
  askCard.forEach(function (a) { lines.push('   [' + a.status + '] ' + a.id + '：' + a.ask); });
  if (call.needAgent) {
    lines.push('④ 召唤 agent（机器能力不可达）：' + call.reasons.join('；'));
    lines.push('   已摆证据 ' + call.evidence.length + ' 条；待决：' + call.question);
    lines.push('   交还：' + call.resumeAt);
    lines.push('   留痕：这次召唤须写收工账 kind=' + call.ledgerKind + '（不写账＝没召唤，防幻觉）；agent 未回填前机器停在此处，不自己猜结论。');
  } else {
    lines.push('④ 召唤：暂不需要（证据已够你做那一跳判断）');
  }
  lines.push('※ 导航卡只给思路，不给根因结论；结论落在你的动作里。');
  card.text = lines.join('\n');
  return { ok: true, card: card, text: card.text };
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push({ name: n, ok: !!ok }); }
  /* 2026-11-29 主人令：排障流程固定落地——探针账在盘且分流正确，缺一即红 */
  const pw = require('./tenonrail-probe-watch.cjs');
  ck('探针账在盘可查（流程固定化）', Array.isArray(pw.rows()));
  ck('分流固定：新bug不被误判为probe-first', pw.route('__新bug_selfcheck_xyz__').mode === 'new');
  ck('分流固定：卡里带probeRoute字段', rProbeCard().probeRoute !== undefined);
  function rProbeCard() { return navigate({ symptom: '不存在的新症状__selfcheck__' }, {}).card; }
  const trace2 = { ok: true, cites: [
    { file: 'content/js/a.js', line: 10, cite: 'content/js/a.js:10 `x=1`' },
    { file: 'content/js/a.js', line: 20, cite: 'content/js/a.js:20 `y=2`' },
    { file: 'content/js/b.js', line: 5, cite: 'content/js/b.js:5 `z=3`', git: { ok: true, sha: 'abc1234' } },
  ] };
  const r = navigate({ symptom: '播放黑屏', probe: 'playerSource', layer: { layer: 'identity', open: ['content/js/a.js'] } }, { trace: trace2 });
  ck('起点定层', r.card.start.layer === 'identity' && r.card.start.known === true);
  ck('打开顺序按命中密度排（a 在 b 前）', r.card.visit[0].file === 'content/js/a.js' && r.card.visit[0].order === 1);
  ck('打开理由可见（防抄近路）', /命中赋值/.test(r.card.visit[0].why));
  ck('五句自审全待证（无 evidence 时）', r.card.selfAsk.every(function (a) { return a.status === '待证'; }));
  ck('导航仪不判根因（verdict 恒空）', r.card.verdict === '' && r.card.isArtifact === false);
  const rEv = navigate({ symptom: 'x', layer: { layer: 'x', open: [] }, evidence: { hear: 'content/js/a.js:10 `x=1`' } }, { trace: trace2 });
  ck('证据带 path:line 标已证', rEv.card.selfAsk[0].status === '已证');
  const rNo = navigate({ symptom: 'x', probe: 'zzz' }, { trace: { ok: false, cites: [], why: 'no' } });
  ck('机器够不到 ⇒ 召唤 agent', rNo.card.call.needAgent === true && rNo.card.call.ledgerKind === 'debug-agent-call');
  ck('召唤卡带待决问题与交还点', /哪一个赋值/.test(rNo.card.call.question) && /五句自审/.test(rNo.card.call.resumeAt));
  const rOk = navigate({ symptom: 'x', layer: { layer: 'identity', open: [] } }, { trace: trace2 });
  ck('证据够时不召唤（不甩锅）', rOk.card.call.needAgent === false && rOk.card.call.evidence.length > 0);
  /* 变异自证：把三枝改成零候选，召唤必须翻真 */
  ck('变异自证：抽掉证据召唤翻真', rOk.card.call.needAgent === false
    && navigate({ symptom: 'x' }, { trace: { ok: false, cites: [] } }).card.call.needAgent === true);
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[排障导航仪] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  /* CLI：只读消费 code-tracer，产出导航卡（不写盘、不判根因）。 */
  const val = function (n) {
    const p = '--' + n + '=';
    for (let i = 0; i < argv.length; i += 1) {
      if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
      if (argv[i] === '--' + n) return argv[i + 1] || '';
    }
    return '';
  };
  const symptom = val('symptom') || val('text');
  const probe = val('probe');
  let tr = null;
  try { tr = require('./tenonrail-code-tracer.cjs').trace({ probe: probe, symptom: symptom, reason: val('reason') }); } catch (eT) { tr = null; }
  const r = navigate({ symptom: symptom, probe: probe, reason: val('reason') }, { trace: tr });
  console.log(r.text);
  process.exit(0);
}
module.exports = { SELF_ASK: SELF_ASK, startOf: startOf, visitOf: visitOf, selfAskOf: selfAskOf,
  callOf: callOf, navigate: navigate, selfCheck: selfCheck };
