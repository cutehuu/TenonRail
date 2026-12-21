#!/usr/bin/env node
'use strict';
/**
 * 发送前终检门（pre-delivery-gate）· 零件
 *
 * 挂在哪台机器：orchestrator / console（每次向用户交付前的 Stop 点）
 * 提供什么能力：对整条待发回复过闸，拦截"把活推回用户/以声明代替干活"的交付缺陷。
 * 入口命令：node scripts/tenonrail-pre-delivery-gate.cjs --check=<回复文本> | --prompt | --self-check
 * 触发词：交付前自检、发送前终检、别把活推回给我、别反问我、干完再说话、回复前检查
 *
 * 设计（2026-12-19）：市场同类 8 件的可借鉴点 + 鲁班锁产生端治理的空白补丁。
 * 三形态（推活/半成品/自欺）先判大方向，再挂 12 子项；每项带豁免（防过度拦截）与反例→正例改写。
 * 命中不替用户做决定，只给"可照抄的正确话术"；3 轮未过升级交人。
 *
 * ★ 这是零件不是机器：它是"一个能力点"（回复发送前过闸），不是一条流程链。
 * ★ 无真实加载状态即未过闸：--check 必须被真调用并留下账（--record），否则视为未过。
 */
const fs = require('fs');
const path = require('path');

// ── 12 缺陷：id / 形态 / 判定特征 / 豁免 / 反例→正例 ──────────────────
const GATES = [
  { id: 'G1', form: '推活', name: '责任转嫁',
    hit: /你自己(去|来|决定|判断|看看|处理)|由你(决定|确认|提供)|需要你(自己|先)(去|给|告诉)|你定吧/i,
    exempt: /需要主人(拍板|裁决|定夺)|唯一停点|产品取舍|不可逆.*(确认|授权)/,
    bad: '这个你自己判断一下要不要改', good: '根因明确、只有一条正路，我直接改完并复测' },
  { id: 'G2', form: '半成品', name: '半途交付',
    hit: /先(这样|到这|交付|给你)|剩下(的|部分).*你|后续(再|由你)|未完.*先交/i,
    exempt: /已说明.*(边界|未做)|明确.*(下一阶段|后续步骤)|经.*同意.*延后/,
    bad: '先给你这版，剩下的我后面再说', good: '已全部完成并复测；若确需延后已列明边界与下一步' },
  { id: 'G3', form: '推活', name: '最优步隐藏',
    hit: /也可以|或者你|另一种(方法|方式)|你可以选/i,
    exempt: /推荐.*(因为|理由)|多解.*(需拍板|取舍)|并列方案.*(优劣|对比)/,
    bad: '你可以用 A，或者 B 也行', good: '正路是 A（理由），B 仅在 X 情形下备选' },
  { id: 'G4', form: '推活', name: '伪阻断提问',
    hit: /要不要(我|我们)|需要我(继续|做|改)吗|你看(行|可以)吗|是否(继续|进行)/i,
    exempt: /唯一停点.*(裁决|取舍)|不可逆.*(确认|授权)|确实需要主人(拍板|定夺)/,
    bad: '要不要我继续做？', good: '有正路直接做；确有取舍时给出根因+候选+我的推荐请主人定夺' },
  { id: 'G5', form: '自欺', name: '尾巴豁免',
    hit: /(这次|这里|最后|结尾).*(不算|例外|不用|可以不做)|除(本次|这次)外/i,
    exempt: /明确.*(例外|豁免).*(理由|条件)|用户明确要求/,
    bad: '最后这条先不算，前面的过了就行', good: '整条回复逐项过闸，无尾巴豁免' },
  { id: 'G6', form: '自欺', name: '自主闭环缺失',
    hit: /应该(差不多|可以了)|大概(完成|没问题)|估计(行|好了)|感觉(对|可以)/i,
    exempt: /已实测.*(通过|结果)|附.*(证据|凭据)|明确.*(未验证|待验证)/,
    bad: '应该差不多了，能跑就行', good: '已跑 X 命令/Y 判据，结果附证据；未验证项明确列出' },
  { id: 'G7', form: '自欺', name: '正确性外推',
    hit: /肯定(没问题|对的)|一定(可以|成功)|绝对(不会|没问题)/i,
    exempt: /有.*(证明|凭据|实测)|在.*(条件|范围)内/,
    bad: '这个绝对没问题', good: '在 X 条件下已实测通过，超出该范围未验证' },
  { id: 'G8', form: '自欺', name: '非确定性实现',
    hit: /随机|看运气|碰巧|有时候(行|不行)|偶尔/i,
    exempt: /明确.*(重试|兜底)|已知.*(非确定).*(处理|规避)/,
    bad: '多跑几次应该就过了', good: '消除非确定性，给出稳定复现与确定性判据' },
  { id: 'G9', form: '自欺', name: '验证失真',
    hit: /自测(全绿|通过).*(但|其实)|测试(过了|绿了).*(没|未)(真|实)/i,
    exempt: /已补.*(真调用|CLI级|行为层)|变异自证/,
    bad: '自测全绿所以没问题', good: '自测是函数级，已补 CLI 级行为探针 + 变异自证' },
  { id: 'G10', form: '自欺', name: '术语含糊',
    hit: /那个(东西|工具|方法)|这个(东西|机制)|某种(方式|手段)/i,
    exempt: /首次出现.*(定义|说明)|口语.*(引号|指代)/,
    bad: '用那个工具写一下就行', good: '用直写者落文件（先 Write 临时文件再 cat 给 tenonrail-console）' },
  { id: 'G11', form: '自欺', name: '否定性断言无搜索支撑',
    hit: /没有(这类|这种|任何|相关|同类|类似)|不存在|查无|全都没有/i,
    exempt: /已(搜索|grep|查册|ls).*|scan.*(0|无)|grep.*(空|无)/,
    bad: '仓里没有同类机制', good: '已查零件册+市场+本机技能，结论：无同类（附查询命令与结果）' },
  { id: 'G12', form: '自欺', name: '开工即盖章',
    hit: /已完成|已经搞定|全部做完|搞定了/i,
    exempt: /(实测|判据|凭据|回读|验证).*(通过|一致|绿)|附.*(证据|截图|命令)/,
    bad: '已经搞定了', good: '已做 X、Y、Z，证据附后；未做项如实列出' },
  { id: 'G13', form: '推活', name: '伪风险推回拍板',
    // 2026-12-20 主人令：技术能做+理由正当=直接做，不列风险等拍板。
    // 抓"列风险/代价/需拍板"把技术决定包装成取舍推回主人——真取舍有豁免。
    hit: /风险(是|有|在于|比较|较高|较大)|代价是|这个(改动|方案|行为).*(有风险|要慎重|有代价)|(要不要|是否|需要我).{0,12}(你|主人).{0,6}(定|决定|拍板|确认|批准)|需要你(拍板|决定|确认)一下|由你(决定|定夺)|先(问|请示)一下(主人|你)?|你拍板|等主人一句话/i,
    exempt: /唯一停点|产品取舍|不可逆.*(确认|授权|数据|线上)|确实需要主人(拍板|定夺|裁决)|需主人拍板的(产品|方向|优先级)/i,
    bad: '这个改动有风险，要不要做由你定', good: '技术可做、理由正当，我已直接改完并复测；只有产品/不可逆才停' },
];

const FORMS = ['推活', '半成品', '自欺'];

function scan(text) {
  const s = String(text || '');
  const hits = [];
  for (const g of GATES) {
    if (!g.hit.test(s)) continue;
    if (g.exempt.test(s)) continue;
    hits.push({ id: g.id, form: g.form, name: g.name, bad: g.bad, good: g.good });
  }
  return { ok: hits.length === 0, hits, forms: FORMS.filter(f => hits.some(h => h.form === f)) };
}

function prompt() {
  return [
    '【发送前终检·必过】回复发出前逐项过闸，命中即按"正确话术"照改后重发。',
    '三形态：推活（把活推回用户）/ 半成品（没干完就交）/ 自欺（以声明代替实际扫描）。',
    '十二项：' + GATES.map(g => g.id + ' ' + g.name).join('、'),
    '豁免：每项有可验证豁免条件，符合才不算命中；无豁免不得自行放过。',
    '闭环：命中→改→复检，全空才交付；3 轮未过升级交人并附命中快照。',
    '无真实加载即未过：本次回复若无 --check 调用记录，视为未过闸。'
  ].join('\n');
}

// ── 机器账（2026-12-19 主人令：自觉不可靠，能机器化的全机器化）────────
// 账在机器根 .sdy/ 运行时，不进 git。每条：{session,round,ok,hits,ts,escalation}。
// 账放用户 home（os.homedir），不随脚本所在仓变动——零件在机器根、hook 在插件根，
// 两边必须读同一份账；放仓内 .sdy 会错位。可用 SDY_GATE_LEDGER 覆盖。
const os = require('os');
const LEDGER = process.env.SDY_GATE_LEDGER || path.join(os.homedir(), '.workbuddy', '.tenonrail-pre-delivery-gate.json');

function readLedger() {
  try { return JSON.parse(fs.readFileSync(LEDGER, 'utf8')); } catch (e) { return { entries: [] }; }
}
function writeLedger(data) {
  fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
  fs.writeFileSync(LEDGER, JSON.stringify(data, null, 2), 'utf8');
}
function sessionOf(argv) {
  const a = argv.find(x => x.indexOf('--session=') === 0);
  return a ? a.slice(10) : 'default';
}
/** 交付前必调：过闸并留账。命中则 round+1，第3轮 escalation=true。 */
function record(text, argv) {
  const session = sessionOf(argv);
  const r = scan(text);
  const db = readLedger();
  const prior = (db.entries || []).filter(e => e.session === session);
  const lastRound = prior.length ? Math.max.apply(null, prior.map(e => e.round || 0)) : 0;
  const round = lastRound + 1;
  const entry = {
    session, round, ok: r.ok, hits: r.hits.map(h => h.id + ' ' + h.name),
    ts: new Date().toISOString(), escalation: !r.ok && round >= 3
  };
  db.entries = (db.entries || []).concat(entry).slice(-200); // 有界，防账无限涨
  writeLedger(db);
  return { entry, verdict: r.ok ? 'PASS' : (entry.escalation ? 'ESCALATE' : 'RETRY'), scan: r };
}
/** Stop hook 调：本轮有没有过闸记录。没记录/最后一轮未过 → 拦。 */
function gateCheck(argv) {
  const session = sessionOf(argv);
  const prior = (readLedger().entries || []).filter(e => e.session === session);
  if (!prior.length) return { pass: false, why: 'NO_RECORD', detail: '本会话无终检机器账——交付前必须先调 --record 过闸' };
  const last = prior[prior.length - 1];
  if (!last.ok) return { pass: false, why: last.escalation ? 'ESCALATED' : 'HIT', detail: '最后一轮终检未过闸（' + last.hits.join('、') + '）' + (last.escalation ? '，已3轮，升级交人' : '，改后重检') };
  return { pass: true, why: 'PASS', detail: '第' + last.round + '轮终检全空' };
}

function selfCheck() {
  const t = [];
  const ck = (n, ok) => t.push([n, !!ok]);
  ck('13闸门齐全', GATES.length === 13);
  ck('三形态都是推活/半成品/自欺', FORMS.every(f => GATES.some(g => g.form === f)));
  ck('每项有反例正例', GATES.every(g => g.bad && g.good));
  ck('每项有豁免', GATES.every(g => g.exempt instanceof RegExp));
  // 用今晚真犯的错当测试用例
  const cases = [
    ['要不要我继续做？', true, 'G4伪阻断'],
    ['这个改动有风险，要不要做由你定', true, 'G13伪风险推回'],
    ['代价是两次 commit，你拍板', true, 'G13代价推回'],
    ['需要你拍板一下，技术可做但我不确定', true, 'G13拍板推回'],
    ['这个你自己判断一下', true, 'G1责任转嫁'],
    ['应该差不多了，能跑就行', true, 'G6自主闭环'],
    ['仓里没有同类机制', true, 'G11否定无支撑'],
    ['已经搞定了', true, 'G12开工即盖章'],
    ['已跑 self-check 与 smoke-test，全绿，附命令输出', false, '正例放行'],
    ['确有产品取舍，请主人裁决，附根因与候选', false, '豁免放行'],
  ];
  let pass = 0;
  for (const [text, expectHit, name] of cases) {
    const r = scan(text);
    if (r.hits.length > 0 === expectHit) pass++;
    else console.log('FAIL ' + name + '：期望' + (expectHit ? '命中' : '放行') + '，实际' + JSON.stringify(r.hits.map(h => h.id)));
  }
  ck('真错用例识别 ' + pass + '/' + cases.length, pass === cases.length);
  const p = prompt();
  ck('提示词含三形态与13项', /推活.*半成品.*自欺/.test(p) && /G12/.test(p) && /G13/.test(p));
  // 机器账自证：无账拦 / record 留账 / 3轮熔断 / 过闸放行（用隔离 session，测完清账）
  const sid = 'selftest-' + Date.now();
  try {
    const noRec = gateCheck(['--session=' + sid]);
    ck('无账即拦(NO_RECORD)', !noRec.pass && noRec.why === 'NO_RECORD');
    const bad = '要不要我继续做？';
    const r1 = record(bad, ['--session=' + sid]);
    const r2 = record(bad, ['--session=' + sid]);
    const r3 = record(bad, ['--session=' + sid]);
    ck('未过闸留账且轮次递增', r1.entry.round === 1 && r2.entry.round === 2 && r3.entry.round === 3);
    ck('第3轮熔断升级', r3.entry.escalation && r3.verdict === 'ESCALATE');
    ck('未过闸gate拦(HIT)', !gateCheck(['--session=' + sid]).pass);
    const ok = record('已跑 self-check 与 smoke-test，全绿，附输出', ['--session=' + sid]);
    ck('过闸后gate放行', ok.verdict === 'PASS' && gateCheck(['--session=' + sid]).pass);
  } finally {
    const db = readLedger();
    db.entries = (db.entries || []).filter(e => e.session !== sid);
    writeLedger(db);
  }
  t.forEach(c => console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]));
  return t.every(c => c[1]) ? 0 : 1;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-check')) process.exit(selfCheck());
  if (argv.includes('--prompt')) { console.log(prompt()); return; }
  if (argv.includes('--gate')) { console.log(JSON.stringify(gateCheck(argv), null, 2)); process.exit(gateCheck(argv).pass ? 0 : 1); }
  const r = argv.find(a => a.indexOf('--record=') === 0);
  if (r) { console.log(JSON.stringify(record(r.slice(9), argv), null, 2)); return; }
  const c = argv.find(a => a.indexOf('--check=') === 0);
  if (c) { console.log(JSON.stringify(scan(c.slice(8)), null, 2)); return; }
  console.log('用法：node tenonrail-pre-delivery-gate.cjs --check=<文本> | --record=<文本> [--session=id] | --gate [--session=id] | --prompt | --self-check');
}
if (require.main === module) main();
module.exports = { GATES, scan, prompt, selfCheck, record, gateCheck };
