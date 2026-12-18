#!/usr/bin/env node
'use strict';
/**
 * 研判卡校验器（tenonrail-judgement-card）—— 阶段 B 数据件（2026-12-18）
 *
 * 只验证 agent 产出的研判卡在结构上完整、可执行，绝不替 agent 研判：
 *   - 不判断 capabilityCheck.verdict 对不对（那是 agent 的研判）
 *   - 不判断 claim 是否真的对症（那是 agent 的研判）
 *   - 只验：原话全覆盖、形态词有验收、抽屉在册、采药在前、依赖无环、验收冻结、盘点凭据发生过
 *
 * 真相源（册，不是方案 md）：
 *   regression/manifests/judgement-shape-words.json   形态词册
 *   regression/manifests/judgement-capability-sources.json  盘点凭据规范册
 *   regression/manifests/console-intents.json         药柜（抽屉）
 *
 * 用法：
 *   node scripts/lib/tenonrail-judgement-card.cjs --card=<json文件> [--frozen=<json文件>]
 *   node scripts/lib/tenonrail-judgement-card.cjs --self-check
 * 退出码：0 校验全绿；1 有红；2 用法/读卡错。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const M = f => path.join(ROOT, 'regression', 'manifests', f);
const SHAPE = M('judgement-shape-words.json');
const CAPSRC = M('judgement-capability-sources.json');
const INTENTS = M('console-intents.json');

function loadJSON(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { return null; }
}

/** 形态词：卡里声明的 shapeWords 与词册的交集，必须都落在词的 why 有验收。 */
function shapeWordsOf(card, shapeBook) {
  const known = new Set((shapeBook && shapeBook.words || []).map(w => w.word));
  const declared = new Set();
  (card.claims || []).forEach(c => (c.shapeWords || []).forEach(w => declared.add(w)));
  return { known, declared: [...declared], hits: [...declared].filter(w => known.has(w)), unknown: [...declared].filter(w => !known.has(w)) };
}

/** 依赖图是否有环 + order 是否满足拓扑序。 */
function graphCheck(card) {
  const ids = new Set((card.claims || []).map(c => c.id));
  const edges = [];
  (card.claims || []).forEach(c => (c.dependsOn || []).forEach(d => edges.push([d, c.id])));
  const badEdge = edges.filter(([a, b]) => !ids.has(a) || !ids.has(b));
  const indeg = new Map([...ids].map(id => [id, 0]));
  edges.forEach(([a, b]) => { if (indeg.has(b)) indeg.set(b, indeg.get(b) + 1); });
  const queue = [...ids].filter(id => indeg.get(id) === 0);
  const topo = [];
  while (queue.length) {
    const n = queue.shift(); topo.push(n);
    edges.filter(([a]) => a === n).forEach(([, b]) => {
      indeg.set(b, indeg.get(b) - 1);
      if (indeg.get(b) === 0) queue.push(b);
    });
  }
  const cyclic = topo.length !== ids.size;
  // order 里每个 claim 必须存在；且必须满足拓扑序（依赖在前）
  const order = card.order || [];
  const missingInOrder = [...ids].filter(id => !order.includes(id));
  const extraInOrder = order.filter(id => !ids.has(id));
  const pos = new Map(order.map((id, i) => [id, i]));
  const orderViolation = edges.filter(([a, b]) => pos.has(a) && pos.has(b) && pos.get(a) > pos.get(b));
  return { cyclic, badEdge, missingInOrder, extraInOrder, orderViolation, topo };
}

/** 六道校验（结构，不研判）。 */
function verify(card, opts) {
  const o = opts || {};
  const out = [];
  const fail = (name, why) => out.push({ name, ok: false, why });
  const pass = (name, why) => out.push({ name, ok: true, why });

  if (!card || !Array.isArray(card.claims)) return { ok: false, checks: [{ name: '卡结构', ok: false, why: '无 claims 数组' }] };

  // 1) 原话覆盖：原话非空，claims 的 verb 非空（不判语义对不对，只验都有非空表述）
  const verbs = card.claims.map(c => String(c.verb || '').trim());
  // 模具（--mold）槽位名是 origin，raw 是旧夹具名——两者都认，以模具为准（2026-12-18 端到端走查发现的接线断点）
  const originText = String(card.origin || card.raw || '').trim();
  if (!originText) fail('①原话在', 'origin/raw 为空');
  else if (verbs.some(v => !v)) fail('①原话覆盖', '有 claim 的 verb 为空');
  else pass('①原话覆盖', 'raw 非空、每个 claim 有 verb');

  // 2) 形态词验收：命中的形态词必须有 accept；声明了表外词给线索不判红
  const shapeBook = o.shapeBook || loadJSON(SHAPE);
  const sw = shapeWordsOf(card, shapeBook);
  const noAccept = (card.claims || []).filter(c => (c.shapeWords || []).some(w => sw.known.has(w)) && !String(c.accept || '').trim());
  if (noAccept.length) fail('②形态词验收', noAccept.map(c => c.id).join(',') + ' 命中形态词但无 accept');
  else pass('②形态词验收', '命中形态词的 claim 都有 accept' + (sw.unknown.length ? '（表外词线索：' + sw.unknown.join(',') + '）' : ''));

  // 3) 抽屉在册 / harvest 有产物
  const intents = o.intents || loadJSON(INTENTS);
  const drawerIds = new Set(((intents && intents.intents) || []).map(i => i.id));
  const badDrawer = (card.claims || []).filter(c => c.kind === 'cure' && c.drawer && !drawerIds.has(c.drawer)).map(c => c.id);
  const emptyHarvest = (card.claims || []).filter(c => c.kind === 'harvest' && !String(c.builds || '').trim()).map(c => c.id);
  if (badDrawer.length || emptyHarvest.length) fail('③抽屉与产物', (badDrawer.length ? '抽屉不在册:' + badDrawer.join(',') : '') + (emptyHarvest.length ? ' 空采药:' + emptyHarvest.join(',') : ''));
  else pass('③抽屉与产物', 'cure 抽屉在册、harvest 有产物');

  // 4) 采药先在药方：cure 依赖的 harvest 必须在 order 中排在前
  const pos = new Map((card.order || []).map((id, i) => [id, i]));
  const harvestIds = new Set((card.claims || []).filter(c => c.kind === 'harvest').map(c => c.id));
  const lateHarvest = [];
  (card.claims || []).forEach(c => {
    if (c.kind !== 'cure') return;
    (c.dependsOn || []).forEach(d => {
      if (harvestIds.has(d) && pos.has(d) && pos.has(c.id) && pos.get(d) > pos.get(c.id)) lateHarvest.push(c.id + '←' + d);
    });
  });
  if (lateHarvest.length) fail('④采药在前', lateHarvest.join(','));
  else pass('④采药在前', '无治病排在采药前');

  // 5) 依赖无环 + order 拓扑序
  const g = graphCheck(card);
  if (g.cyclic || g.badEdge.length || g.missingInOrder.length || g.extraInOrder.length || g.orderViolation.length) {
    fail('⑤依赖拓扑', (g.cyclic ? '有环 ' : '') + (g.badEdge.length ? '悬空边 ' : '') + (g.missingInOrder.length ? 'order缺:' + g.missingInOrder.join(',') : '') + (g.extraInOrder.length ? 'order多:' + g.extraInOrder.join(',') : '') + (g.orderViolation.length ? '逆序:' + g.orderViolation.map(e => e.join('←')).join(',') : ''));
  } else pass('⑤依赖拓扑', '无环、order 满足拓扑序');

  // 6) 验收冻结：若给 frozen 快照，逐字比对 accept/verify；未给快照则标注未冻结（不判红，阶段C接线）
  if (o.frozen) {
    const a = JSON.stringify((card.claims || []).map(c => [c.id, c.accept || '', c.verify || '']));
    const b = JSON.stringify((o.frozen.claims || []).map(c => [c.id, c.accept || '', c.verify || '']));
    if (a !== b) fail('⑥验收冻结', 'accept/verify 与快照不一致（事后改口径＝涂绿）');
    else pass('⑥验收冻结', '与快照逐字一致');
  } else pass('⑥验收冻结', '未提供快照，跳过比对（阶段C接线）');

  // 7) 盘点凭据：必带 checkedSources 非空、均为真册；verdict/reason 非空——但不判 verdict 对不对
  const capBook = o.capBook || loadJSON(CAPSRC);
  const cs = (card.capabilityCheck || {}).checkedSources || [];
  const valid = new Set((capBook && capBook.validSources) || []);
  const cc = card.capabilityCheck || {};
  // 合法来源两类：①册里点名的真册 ②真实在盘的实物（能力盘点必须看实物——册说有不算真挂了）。
  // 实物须是仓内真实存在的路径，不许编造；命令型来源(带空格/--list)只认册里的。
  const isRealArtifact = s => /^(?:scripts|regression|config|docs|\.git\/hooks)\//.test(s)
    && fs.existsSync(path.join(ROOT, s));
  const badSrc = cs.filter(s => !valid.has(s) && !isRealArtifact(s));
  const missingField = ['verdict', 'reason'].filter(k => !String(cc[k] || '').trim());
  if (!cs.length || badSrc.length || missingField.length) {
    fail('⑦盘点凭据', (!cs.length ? 'checkedSources 为空＝没做盘点 ' : '') + (badSrc.length ? '查了假册:' + badSrc.join(',') : '') + (missingField.length ? '缺字段:' + missingField.join(',') : ''));
  } else pass('⑦盘点凭据', '盘点查了 ' + cs.length + ' 个真册；不判结论对错（那是 agent 研判）');

  const ok = out.every(c => c.ok);
  return { ok, checks: out, shape: sw, graph: g };
}

function selfCheck() {
  const base = {
    raw: '造一个零件，本仓先改，发布仓自动同步，然后自动推上去。和之前自动推送的工具连起来。',
    capabilityCheck: { verdict: '药不足', reason: '缺增量自动档', checkedSources: ['regression/manifests/console-intents.json', 'regression/manifests/arch-parts.json'] },
    claims: [
      { id: 'p1', kind: 'harvest', verb: '造增量同步能力', builds: 'tenonrail-publish-sync', shapeWords: ['自动', '连起来'], accept: '提交后自动同步并推', verify: '端到端验证' },
      { id: 'c1', kind: 'cure', verb: '造零件', drawer: 'part', shapeWords: [] },
      { id: 'c2', kind: 'cure', verb: '自动同步', drawer: 'machine', dependsOn: ['p1'], shapeWords: ['自动'], accept: '不需人手触发' }
    ],
    order: ['p1', 'c1', 'c2']
  };
  const checks = [];
  const ck = (n, ok) => checks.push([n, !!ok]);
  const r = verify(base);
  ck('正常卡全绿', r.ok && r.checks.every(c => c.ok));
  ck('形态词命中被识别', r.shape.hits.includes('自动'));
  const noCureAccept = JSON.parse(JSON.stringify(base));
  noCureAccept.claims[2].accept = '';
  ck('变异:形态词无accept判红', !verify(noCureAccept).ok);
  const noSources = JSON.parse(JSON.stringify(base));
  noSources.capabilityCheck.checkedSources = [];
  ck('变异:跳过盘点判红', !verify(noSources).ok);
  const fakeSrc = JSON.parse(JSON.stringify(base));
  fakeSrc.capabilityCheck.checkedSources = ['docs/瞎编.md'];
  ck('变异:查假册判红', !verify(fakeSrc).ok);
  const realArt=JSON.parse(JSON.stringify(base));
  realArt.capabilityCheck.checkedSources=['scripts/tenonrail-publish-sync.cjs'];
  ck('真实物作为盘点凭据绿', verify(realArt).ok);
  const fakeArt=JSON.parse(JSON.stringify(base));
  fakeArt.capabilityCheck.checkedSources=['scripts/totally-fake-xyz.cjs'];
  ck('变异:编造的实物凭据红', !verify(fakeArt).ok);
  const cycle = JSON.parse(JSON.stringify(base));
  cycle.claims[0].dependsOn = ['c2'];
  ck('变异:依赖环判红', !verify(cycle).ok);
  const late = JSON.parse(JSON.stringify(base));
  late.order = ['c1', 'c2', 'p1'];   // p1(harvest) 排到依赖它的 c2 之后
  ck('变异:治病排在采药前判红', !verify(late).ok);
  const frozen = JSON.parse(JSON.stringify(base));
  frozen.claims[2].accept = '点名同步也行';
  ck('变异:验收口径被改判红', !verify(base, { frozen }).ok);
  ck('不判verdict对错(机器研判边界)', verify({ ...base, capabilityCheck: { ...base.capabilityCheck, verdict: '药足' } }).ok);

  let bad = 0;
  checks.forEach(([n, ok]) => { console.log((ok ? '[OK] ' : '[BAD] ') + n); if (!ok) bad++; });
  console.log('[研判卡校验器] ' + (bad ? bad + ' 项红' : '全绿'));
  if (bad) process.exitCode = 1;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-check')) return selfCheck();
  const arg = k => argv.find(a => a.startsWith('--' + k + '='))?.slice(k.length + 3);
  const cardPath = arg('card');
  if (!cardPath && process.stdin.isTTY) {
    console.log('用法：--card=<json> [--frozen=<json>] | <stdin> | --self-check');
    process.exitCode = 2; return;
  }
  // stdin 入参：agent 研判完可管道喂卡（与直写者 stdin 同形态），不经中控主流程
  let card;
  if (cardPath) {
    card = loadJSON(path.resolve(cardPath));
    if (!card) { console.error('读卡失败：' + cardPath); process.exitCode = 2; return; }
  } else {
    try { card = JSON.parse(fs.readFileSync(0, 'utf8')); }
    catch (e) { console.error('读 stdin 卡失败：' + e.message); process.exitCode = 2; return; }
  }
  const frozen = arg('frozen') ? loadJSON(path.resolve(arg('frozen'))) : null;
  const r = verify(card, { frozen });
  console.log(JSON.stringify({ ok: r.ok, checks: r.checks, shape: r.shape, graph: { cyclic: r.graph.cyclic, badEdge: r.graph.badEdge } }, null, 2));
  if (!r.ok) process.exitCode = 1;
}
if (require.main === module) main();
module.exports = { verify, graphCheck, shapeWordsOf, selfCheck };
