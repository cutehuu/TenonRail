#!/usr/bin/env node
'use strict';
/**
 * 轻型制图机（tenonrail-blueprint-machine）—— 主人 2026-12-18 命名并定职责
 *
 * 为什么要有它：直写者写机器件过去是「想到哪写到哪」——一个 path + 临时文件正文就落盘，
 * 没有图纸固定思路、没有要素清单、没有构思顺序。产品件有写稿机的稿作中间物，
 * 机器件这一路缺的正是这个环节。本件补上它，但不照抄写稿机的多体裁：
 *   「一个轻型的制图机，负责把要素补齐，不必像写稿机那样分那么多体裁，
 *     图纸的长短，完全取决于实际的工作量。」——主人 2026-12-18 原话
 *
 * ★模具优先（2026-12-18 主人纠正：要素补齐不能靠闸，要靠模具+初始正确）：
 *   主路径是 --mold——开工前把「带槽位的空图纸」当任务指令端上桌，槽位本身引导 agent
 *   在正确的位置填依据/原话/正文/验收/依赖，思考的起点就是对的。照仓里 tenonrail-change-mold.cjs
 *   的正解：模具是任务指令、不检查答案、不拦，只保证开工前必然看过、照着做。
 *   checkInputs（缺任一判红）降级为兜底闸——只在 agent 绕过模具、自己造卡时才拦，
 *   是万分之一的兜底，不是主路径。9999 靠模具产生端正确。
 *
 * 职责（只做这些，不越界）：
 *   - --mold：端出带槽位的空图纸任务指令（含反例、实施步骤、验收），不检查、不拦；
 *   - 把一张研判卡 + 各 claim 的正文文件，组装成一张持久图纸（落 docs/wip/_drafts/ 白名单区）；
 *   - 图纸有长短：claims 几个就几节，不套固定模板。
 *
 * 不做的：不研判自然语言（那是 agent）、不写正文（那是 agent）、不落产品件、
 *         不接 dispatch（那是编排器的事）。机器只负责「端模具 + 组装 + 持久化图纸」。
 *
 * 用法：
 *   node scripts/tenonrail-blueprint-machine.cjs --mold[=<klass>]     端出模具（开工第一动作）
 *   node scripts/tenonrail-blueprint-machine.cjs --card=<卡> --out=<图纸.md> [--dry]
 *   node scripts/tenonrail-blueprint-machine.cjs --check=<图纸.md>
 *   node scripts/tenonrail-blueprint-machine.cjs --self-check
 * 退出码：0 绿；1 兜底闸红；2 用法/读文件错。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..');
const DRAFTS = path.join(ROOT, 'docs', 'wip', '_drafts');
const load = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } };

/** 一张图纸必须具备的要素（缺任一即红）。 */
const REQUIRED = ['origin', 'claims', 'order', 'basis'];
const claimRequired = (kind) => kind === 'harvest'
  ? ['id', 'verb', 'builds', 'accept', 'body']
  : ['id', 'verb', 'accept'];   // cure 可带 path/body（machine 类必须有），但这里只做最小集；细化见 checkBody

/**
 * 组装图纸内容：要素逐节摊开，长短随工作量（claims 数）。
 * 正文从内容文件读入图纸，使图纸成为正文的持久归宿（不再依赖临时文件）。
 */
function compose(card, bodies, opts) {
  const o = opts || {};
  const claims = card.claims || [];
  const lines = [];
  lines.push('# 机器件图纸：' + String(card.title || card.runId || '未命名'));
  lines.push('');
  lines.push('> 制图机产出（tenonrail-blueprint-machine）。图纸固定思路与顺序，改动皆依此。');
  lines.push('');
  lines.push('## 依据（为什么改）');
  lines.push(String(card.basis || (card.capabilityCheck && card.capabilityCheck.reason) || '（缺依据）'));
  lines.push('');
  lines.push('## 原话（依谁改）');
  lines.push(String(card.origin || card.raw || '（缺原话）'));
  lines.push('');
  lines.push('## 诉求与顺序（' + claims.length + ' 节）');
  (card.order || claims.map(c => c.id)).forEach((id, i) => {
    const c = claims.find(x => x.id === id);
    if (!c) { lines.push(''); lines.push('### ' + (i + 1) + '. ' + id + ' —— （order 指向不存在的 claim）'); return; }
    lines.push('');
    lines.push('### ' + (i + 1) + '. [' + (c.kind || 'cure') + '] ' + c.verb);
    lines.push('- id：' + c.id);
    if (c.path) lines.push('- 目标文件：' + c.path);
    if (c.builds) lines.push('- 采药产物：' + c.builds);
    lines.push('- 验收：' + (c.accept || '（空）'));
    if (c.dependsOn && c.dependsOn.length) lines.push('- 依赖：' + c.dependsOn.join('、'));
    const body = bodies && bodies[c.id];
    if (body !== undefined) lines.push('- 正文来源：已随图纸固化（SHA-256 ' + crypto.createHash('sha256').update(body).digest('hex').slice(0, 16) + '）');
  });
  lines.push('');
  lines.push('## 正文（落盘内容，逐 claim 一节）');
  (card.order || claims.map(c => c.id)).forEach((id) => {
    const c = claims.find(x => x.id === id);
    const body = bodies && bodies[c.id];
    if (body === undefined) return;
    lines.push('');
    lines.push('### ' + id + ' · 正文');
    lines.push('```');
    lines.push(body.replace(/```/g, '\\```'));
    lines.push('```');
  });
  return lines.join('\n') + '\n';
}

/** 校验图纸要素齐不齐（只验齐不齐，不研判对不对）。 */
function checkDoc(doc) {
  const checks = [];
  const ck = (n, ok) => checks.push({ name: n, ok: !!ok });
  // 修假绿（2026-12-18）：原正则 [\s\S]+ 连空白换行都算"有内容"，空标题也判绿。
  // 改成抽取标题下的实际正文，去空白后必须非空——验内容填没填，不是验标题在不在。
  const sectionBody = (title) => {
    const m = new RegExp('^## ' + title + '[^\\n]*\\n([\\s\\S]*?)(?=^## |$)', 'm').exec(doc);
    return m ? m[1].replace(/\s/g, '') : '';
  };
  ck('有依据节', sectionBody('依据（为什么改）').length > 0 && !/（缺依据）/.test(doc));
  ck('有原话节', sectionBody('原话（依谁改）').length > 0 && !/（缺原话）/.test(doc));
  const ids = [...doc.matchAll(/^### \d+\. \[(?:harvest|cure)\] /gm)].length;
  ck('至少一节诉求', ids >= 1);
  ck('每节有验收', !/验收：\(空\)|验收：（空）/.test(doc));
  ck('无 order 悬空', !/order 指向不存在的 claim/.test(doc));
  ck('正文节存在或无需正文', /## 正文/.test(doc));
  const ok = checks.every(c => c.ok);
  return { ok, checks };
}

/**
 * 兜底闸（不是主路径）：校验研判卡 + 正文是否要素齐全。
 * 主路径是 --mold 模具引导 agent 一次填对；本闸只拦「绕过模具自己造卡」的万一。
 * 9999 靠模具产生端正确，这道闸只兜万分之一——不可反过来把它当主路径。
 */
function checkInputs(card, bodies) {
  const checks = [];
  const ck = (n, ok) => checks.push({ name: n, ok: !!ok });
  const claims = card.claims || [];
  ck('有原话', !!(String(card.origin || card.raw || '').trim()));
  ck('有依据', !!(String(card.basis || (card.capabilityCheck && card.capabilityCheck.reason) || '').trim()));
  ck('有诉求', claims.length > 0);
  ck('有顺序', Array.isArray(card.order) && card.order.length === claims.length);
  const missingBody = claims.filter(c => (c.kind === 'harvest' || c.path) && !(bodies && bodies[c.id]));
  ck('需正文的claim都有正文', missingBody.length === 0);
  const emptyAccept = claims.filter(c => !String(c.accept || '').trim());
  ck('每诉求有验收', emptyAccept.length === 0);
  const ok = checks.every(c => c.ok);
  return { ok, checks, missingBody: missingBody.map(c => c.id), emptyAccept: emptyAccept.map(c => c.id) };
}

/**
 * ★模具（主路径）：端出带槽位的空图纸任务指令。
 * 照 tenonrail-change-mold.cjs 正解——这是任务指令，不是闸：不检查答案、不拦，
 * 只保证 agent 开工前必然看过；槽位本身引导 agent 在正确位置填，思考起点就对。
 * 图纸长短随实际工作量（claims 数），不预设固定节数。
 */
function moldTask(klass) {
  const k = String(klass || '机器件改动').trim();
  return [
    '【制图任务指令 · 开工前必读】类型：' + k,
    '目标：先照下面的槽位把图纸填对——每个槽位就是这一节要回答的问题，填的时候就在对的位置。',
    '',
    '槽位（照填，槽名即要素；图纸长短随实际 claims 数，不必凑节）：',
    '  ① 依据槽：为什么改（能力盘点结论：药够/不足/缺前置，查了哪些册）',
    '  ② 原话槽：依谁改（主人原话逐字，形态词自动/全部/连起来标出来）',
    '  ③ 诉求槽：逐条拆（每条一个 claim：id／verb／kind 采药或治病）',
    '  ④ 路径槽：每个 claim 的目标文件（cure 必填；harvest 填产物名）',
    '  ⑤ 正文槽：每个要落盘的 claim 的正文（写成文件、卡里只点名来源——正文不进卡，图纸固化带 SHA）',
    '  ⑥ 验收槽：每个 claim 的 accept（形态词必须有对应验收项）',
    '  ⑦ 依赖槽：dependsOn（采药必排在治病前，别做着做着发现没工具）',
    '',
    '反例（上次就是这么错的，照着防）：',
    '  - 想到哪写到哪：一个 path + 临时正文就落盘 → 先摊槽位成图纸，再动手',
    '  - 把「自动」缩水成「点名手动」→ 形态词必须在验收槽有对应项',
    '  - 正文放临时文件被清扫机清掉 → 正文随图纸固化在持久区、带 SHA',
    '  - 缺要素靠判红返工（闸思维）→ 槽位引导一次填对，判红只兜绕过模具的情况',
    '',
    '实施步骤（照做，不跳步）：',
    '  ① 先看这份模具（槽位即在手边）→ ② 按槽位填图纸、正文写持久文件 →',
    '  ③ 制图机组装成图纸 → ④ 兜底闸过一遍（正常不会被拦）→ ⑤ 编排/落盘按图纸走。',
    '',
    '验收：每个槽位都填了、形态词有验收、采药排在治病前。',
    '这份是任务指令，不是闸——没人拦你，但开工前必须看过、照着填。',
  ].join('\n');
}

function selfCheck() {
  const checks = [];
  const ck = (n, ok) => checks.push([n, !!ok]);
  const mold = moldTask();
  ck('模具端出7个槽位', ['依据槽', '原话槽', '诉求槽', '路径槽', '正文槽', '验收槽', '依赖槽'].every(s => mold.indexOf(s) >= 0));
  ck('模具是任务指令不是闸', /这份是任务指令，不是闸/.test(mold) && /没人拦你/.test(mold));
  ck('模具带反例与实施步骤', /反例（上次就是这么错的/.test(mold) && /实施步骤（照做，不跳步）/.test(mold));
  const card = {
    runId: 'bp-test', title: '测试图纸',
    origin: '造一个零件，提交后自动同步', basis: '现有工具做不到提交后自动同步',
    capabilityCheck: { verdict: '药不足', reason: '缺增量自动档' },
    claims: [
      { id: 'p1', kind: 'harvest', verb: '造增量同步', builds: 'tenonrail-publish-sync', accept: '提交后自动同步' },
      { id: 'c1', kind: 'cure', verb: '改机器件', path: 'scripts/tenonrail-x.cjs', accept: '不需人手', dependsOn: ['p1'] }
    ],
    order: ['p1', 'c1']
  };
  const bodies = { p1: "module.exports = function () { return 'x'; };\n", c1: "'use strict';\nmodule.exports = 1;\n" };
  const inputs = checkInputs(card, bodies);
  ck('要素齐全的输入绿', inputs.ok);
  const doc = compose(card, bodies);
  ck('图纸含依据/原话/两节', /## 依据/.test(doc) && /## 原话/.test(doc) && /### 1\./.test(doc) && /### 2\./.test(doc));
  ck('图纸正文固化(不指临时文件)', /SHA-256/.test(doc) && /```/.test(doc));
  ck('图纸校验绿', checkDoc(doc).ok);
  const noBody = checkInputs(card, { p1: bodies.p1 });
  ck('缺正文判红', !noBody.ok && noBody.missingBody.includes('c1'));
  const noAccept = JSON.parse(JSON.stringify(card));
  noAccept.claims[0].accept = '';
  ck('验收空判红', !checkInputs(noAccept, bodies).ok);
  const noOrder = JSON.parse(JSON.stringify(card));
  noOrder.order = ['p1'];
  ck('顺序不全判红', !checkInputs(noOrder, bodies).ok);
  const badDoc = compose({ ...card, basis: '', origin: '' }, bodies);
  ck('图纸缺依据原话判红', !checkDoc(badDoc).ok);
  // 假绿反例：标题在、内容空白——必须判红（registryFacts 同类病）
  const emptyBodyDoc = '## 依据（为什么改）\n\n\n## 原话（依谁改）\n\n\n## 诉求与顺序（1 节）\n### 1. [cure] x\n- 验收：有\n## 正文\n';
  ck('空内容假图纸判红(验内容不验标题)', !checkDoc(emptyBodyDoc).ok);
  let bad = 0;
  checks.forEach(([n, ok]) => { console.log((ok ? '[OK] ' : '[BAD] ') + n); if (!ok) bad++; });
  console.log('[轻型制图机] ' + (bad ? bad + ' 项红' : '全绿'));
  if (bad) process.exitCode = 1;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-check')) return selfCheck();
  const arg = k => argv.find(a => a.startsWith('--' + k + '='))?.slice(k.length + 3);
  // 模具优先：开工第一动作端出带槽位的任务指令，不检查、不拦
  const moldArg = argv.find(a => a === '--mold' || a.startsWith('--mold='));
  if (moldArg) {
    console.log(moldTask(moldArg.startsWith('--mold=') ? moldArg.slice(7) : undefined));
    return;
  }
  const checkFile = arg('check');
  if (checkFile) {
    const doc = String(fs.readFileSync(path.resolve(checkFile), 'utf8'));
    const r = checkDoc(doc);
    console.log(JSON.stringify(r, null, 2));
    if (!r.ok) process.exitCode = 1;
    return;
  }
  const cardPath = arg('card');
  const outPath = arg('out');
  if (!cardPath || !outPath) {
    console.log('用法：--card=<研判卡> --out=<图纸.md> [--dry] | --check=<图纸.md> | --self-check');
    process.exitCode = 2; return;
  }
  const card = load(path.resolve(cardPath));
  if (!card) { console.error('读研判卡失败：' + cardPath); process.exitCode = 2; return; }
  // 正文来源：卡里每个 body 字段可为 {id: 文件路径}，或从 --body=<id>=<路径> 读
  const bodies = {};
  for (const a of argv.filter(x => x.startsWith('--body='))) {
    const [id, file] = a.slice(7).split('=');
    if (id && file) bodies[id] = String(fs.readFileSync(path.resolve(file), 'utf8'));
  }
  const ci = checkInputs(card, bodies);
  if (!ci.ok) { console.log(JSON.stringify(ci, null, 2)); process.exitCode = 1; return; }
  const doc = compose(card, bodies);
  const dc = checkDoc(doc);
  if (!dc.ok) { console.log(JSON.stringify(dc, null, 2)); process.exitCode = 1; return; }
  if (argv.includes('--dry')) { console.log('[制图机] 预演绿，未写图纸（' + doc.split('\n').length + ' 行）'); return; }
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(path.resolve(outPath), doc, 'utf8');
  console.log('[制图机] 图纸已落：' + path.relative(ROOT, outPath) + '（' + doc.split('\n').length + ' 行，' + (card.claims || []).length + ' 节）');
}
if (require.main === module) main();
module.exports = { moldTask, compose, checkDoc, checkInputs, selfCheck };
