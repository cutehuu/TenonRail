#!/usr/bin/env node
/**
 * 鲁班锁 · 验收表（需求：要求 / 现状 / 执行方案；排障：现象 / 原因 / 执行方案）
 *
 *   node scripts/tenonrail-req-accept.cjs --text "原句"
 *   node scripts/tenonrail-req-accept.cjs --check table.md
 *   node scripts/tenonrail-req-accept.cjs --report docs/验收单/<短名>-report.md
 *   node scripts/tenonrail-req-accept.cjs --self-test
 *
 * --text：只打出拆句分析，禁止把拆句当验收表。
 * Agent 打开会走到的函数后手填表。需求列是「要求 / 现状 / 执行方案」；
 * 排障列是「现象 / 原因 / 执行方案」。
 * --check：只认该套表头下三列都有具体内容、对照为过的表。
 * --report：任务做完给人看的报告单。必须有「情况 / 改了什么 / 验收 / 手测」，
 *   验收里必须有整理后的六列表（按任务表头 + 问你 / 对照）。
 *   脚本会把这张表打印出来给人；没有这张表不算做完。不合格不准发版。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const syntaxChanged = require('./assert-syntax-changed.cjs');

const REPO_ROOT = path.join(__dirname, '..');

const ASK_RE = /或者|好像|可能|大概|之类|看着办|不确定|随便/;
const HEADER_REQ = '| # | 要求 | 现状 | 执行方案 | 问你 | 对照 |';
const HEADER_BUG = '| # | 现象 | 原因 | 执行方案 | 问你 | 对照 |';
const KIND_PROBE = {
  req: 'accept.table.req',
  bug: 'accept.table.bug',
};

function readArgText(argv) {
  const iText = argv.indexOf('--text');
  if (iText >= 0) return String(argv[iText + 1] || '');
  const iFile = argv.indexOf('--file');
  if (iFile >= 0) {
    const p = argv[iFile + 1];
    if (!p) return '';
    return fs.readFileSync(p, 'utf8');
  }
  if (!process.stdin.isTTY) {
    return fs.readFileSync(0, 'utf8');
  }
  return '';
}

function numberedLines(raw) {
  const lines = String(raw || '').split(/\r?\n/);
  const out = [];
  lines.forEach(function (line) {
    const m = String(line || '').match(/^\s*\d+[\.、\)]\s*(.+)$/);
    if (m && m[1]) out.push(m[1].trim());
  });
  return out;
}

function splitSentences(raw) {
  const numbered = numberedLines(raw);
  if (numbered.length >= 2) return numbered;
  return String(raw || '')
    .replace(/\r/g, '')
    .split(/[。！？?\n]+/)
    .map(function (s) { return s.trim(); })
    .filter(Boolean);
}

function needAsk(see) {
  const s = String(see || '');
  if (/不确定的?就问/.test(s)) return false;
  return ASK_RE.test(s);
}

function printAnalysis(raw) {
  const parts = splitSentences(raw);
  if (!parts.length) {
    console.error('[tenonrail-req-accept] 原句空。');
    process.exit(2);
  }
  console.log('# 分析（拆句，禁止贴进验收表）');
  console.log('');
  parts.forEach(function (p, i) {
    console.log((i + 1) + '. ' + p);
  });
  console.log('');
  console.log('第二步（Agent，不准用脚本代填）：打开会走到的函数，把需求拆成可执行的行。');
  console.log('禁止把上面拆句原样抄成表行。缺列或方案 = 不是验收表。');
  console.log('任务种类不同，表头不同：加功能/改交互用「要求 · 现状 · 执行方案」；排障用「现象 · 原因 · 执行方案」。');
  console.log('探针名 ' + KIND_PROBE.req + ' / ' + KIND_PROBE.bug + '。');
  console.log('');
  console.log('# 验收表 · 需求（打开代码后手填）');
  console.log('');
  console.log(HEADER_REQ);
  console.log('|---|---|---|---|---|---|');
  console.log('| 1 |  |  |  | 否 |  |');
  console.log('');
  console.log('# 验收表 · 排障（打开代码后手填）');
  console.log('');
  console.log(HEADER_BUG);
  console.log('|---|---|---|---|---|---|');
  console.log('| 1 |  |  |  | 否 |  |');
  console.log('');
  if (needAsk(raw)) {
    console.log('原句含「或者 / 随便 / 看着办」一类：对应行「问你」填是，先停，不准改码。');
    console.log('「应该是」不是问你。');
    process.exit(3);
  }
  console.log('无不确定词。填完表贴给你，等你写「开工」或「开」或点头后再改码。你写「工单」= 这张验收表。');
  console.log('对照每一行还要写：上游字段空时你看见什么。写不出 = 没过（㉖）。');
  console.log('按钮布局（短字幕底栏 / 长字幕右下角 / 横屏钮）必须逐个单独定制，禁止一套顶全部（㉙）。');
  console.log('改完把「对照」列填成 过 / 没过，再跑：node scripts/tenonrail-req-accept.cjs --check <表>');
  console.log('对照过了还要写报告单给你：情况、改了什么、验收是否合格、怎么手测。');
  console.log('  node scripts/tenonrail-req-accept.cjs --report docs/验收单/<短名>-report.md');
}

function parseTable(raw) {
  const rows = [];
  String(raw || '').split(/\r?\n/).forEach(function (line) {
    if (!/^\|/.test(line) || /---/.test(line)) return;
    if (/人看见|你看见/.test(line) || /主语/.test(line)) return;
    const cells = line.split('|').map(function (c) { return c.trim(); }).filter(function (c, i, a) {
      return !(i === 0 || i === a.length - 1 && c === '');
    });
    if (cells.length < 5) return;
    if (cells[1] === '要求' && cells[2] === '现状') return;
    if (cells[1] === '现象' && cells[2] === '原因') return;
    rows.push({
      n: cells[0],
      see: cells[1],
      cause: cells[2],
      plan: cells[3],
      ask: cells[4],
      check: cells[5] || '',
    });
  });
  return rows;
}

function detectKind(raw) {
  var req = 0;
  var bug = 0;
  String(raw || '').split(/\r?\n/).forEach(function (line) {
    if (!/^\|/.test(line) || /---/.test(line)) return;
    if (!(/问你/.test(line) && /对照/.test(line) && /执行方案/.test(line))) return;
    if (/要求/.test(line) && /现状/.test(line)) req = 1;
    if (/现象/.test(line) && /原因/.test(line)) bug = 1;
  });
  if (req && bug) return 'mix';
  if (req) return 'req';
  if (bug) return 'bug';
  return '';
}

function headerForKind(kind) {
  if (kind === 'req') return HEADER_REQ;
  return HEADER_BUG;
}

function colLabel(kind) {
  return kind === 'req' ? '要求/现状/执行方案' : '现象/原因/执行方案';
}

function formatAcceptTable(rows, kind) {
  const lines = [headerForKind(kind), '|---|---|---|---|---|---|'];
  (rows || []).forEach(function (r) {
    lines.push('| ' + [r.n, r.see, r.cause, r.plan, r.ask, r.check].join(' | ') + ' |');
  });
  return lines.join('\n');
}

function tooThin(s) {
  return String(s || '').replace(/\s+/g, '').length < 8;
}

function checkTable(raw) {
  const result = { fail: 0, rows: [], errors: [], oks: [], kind: '' };
  if (/人看见|你看见/.test(raw) && /主语/.test(raw)) {
    result.fail += 1;
    result.errors.push('[tenonrail-req-accept] 这是拆句表，不是验收表。');
    return result;
  }
  result.kind = detectKind(raw);
  if (!result.kind) {
    result.fail += 1;
    result.errors.push('[tenonrail-req-accept] 读不到表头。需求用 要求/现状，排障用 现象/原因');
    return result;
  }
  if (result.kind === 'mix') {
    result.fail += 1;
    result.errors.push('[tenonrail-req-accept] 一张报告只许一套表头，不要要求和现象混用');
    return result;
  }
  result.rows = parseTable(raw);
  if (!result.rows.length) {
    result.fail += 1;
    result.errors.push('[tenonrail-req-accept] 读不到表。列必须是：# | ' + colLabel(result.kind) + ' | 问你 | 对照');
    return result;
  }
  result.rows.forEach(function (r) {
    var rowFail = 0;
    if (tooThin(r.see) || tooThin(r.cause) || tooThin(r.plan)) {
      rowFail += 1;
      result.errors.push('[FAIL] 第' + r.n + '步缺' + colLabel(result.kind) + '（不能是拆句碎片）');
    }
    if (r.ask === '是') {
      rowFail += 1;
      result.errors.push('[FAIL] 第' + r.n + '步仍是问你，不准改、不准发：' + r.see);
    }
    if (r.check !== '过' && r.check !== 'pass') {
      rowFail += 1;
      result.errors.push('[FAIL] 第' + r.n + '步对照不是过：' + (r.check || '空') + ' · ' + r.see);
    }
    result.fail += rowFail;
    if (!rowFail) result.oks.push('[OK] 第' + r.n + '步过 · ' + r.see);
  });
  return result;
}

function printCheck(raw) {
  const result = checkTable(raw);
  result.oks.forEach(function (l) { console.log(l); });
  result.errors.forEach(function (l) { console.error(l); });
  if (result.fail) {
    console.error('[tenonrail-req-accept] ' + result.fail + ' 行没过，不准 deploy:fast / ota-only');
    process.exit(1);
  }
  console.log('[tenonrail-req-accept] 验收表全过');
  console.log('[tenonrail-req-accept] 还要 --report 出报告单给人（情况 / 改了什么 / 验收是否合格 / 怎么手测）');
}

function normalizeHeading(title) {
  return String(title || '').replace(/[#\s：:]/g, '').trim();
}

function parseSections(raw) {
  const map = {};
  let cur = '';
  String(raw || '').split(/\r?\n/).forEach(function (line) {
    const m = String(line || '').match(/^#{1,3}\s+(.+)$/);
    if (m) {
      cur = normalizeHeading(m[1]);
      if (!map[cur]) map[cur] = '';
      return;
    }
    if (cur) map[cur] += line + '\n';
  });
  return map;
}

function findSection(map, names) {
  const keys = Object.keys(map);
  let i;
  let j;
  for (i = 0; i < keys.length; i++) {
    for (j = 0; j < names.length; j++) {
      if (keys[i].indexOf(names[j]) >= 0) return String(map[keys[i]] || '').trim();
    }
  }
  return '';
}

function runSyntaxGate() {
  const out = syntaxChanged.run([]);
  if (out.fails && out.fails.length) {
    return {
      ok: false,
      label: '没过',
      detail: out.fails.map(function (f) { return f.rel; }).join(', '),
    };
  }
  const n = (out.files && out.files.length) || 0;
  return {
    ok: true,
    label: '过',
    detail: n ? ('assert-syntax-changed ' + n + ' file(s)') : 'assert-syntax-changed（本轮无 js/php 改动）',
  };
}

function diffStat() {
  const r = spawnSync('git', ['diff', '--stat', 'HEAD'], {
    encoding: 'utf8',
    cwd: REPO_ROOT,
  });
  return String(r.stdout || '').trim().slice(0, 800);
}

function pickSettle(body) {
  const m = String(body || '').match(/闸[：:]\s*(iron|probes-ready|undetermined|skip-empty|skip-no-accept)/i);
  return m ? String(m[1]).toLowerCase() : '';
}

function bugSituationGaps(sit) {
  const need = ['环境', '根本原因', '为何没发现', '本次不改', '波及'];
  return need.filter(function (w) { return String(sit || '').indexOf(w) < 0; });
}

function pickVerdict(body, label) {
  const text = String(body || '');
  const re = new RegExp(label + '[：:\\s]*(没过|不合格|失败|FAIL|过|合格|pass|OK)', 'i');
  const m = text.match(re);
  const token = m && m[1] ? String(m[1]).toLowerCase() : '';
  if (token === '没过' || token === '不合格' || token === '失败' || token === 'fail') return '没过';
  if (token === '过' || token === '合格' || token === 'pass' || token === 'ok') return '过';
  return '';
}

function sampleReport() {
  return [
    '## 情况',
    '跟读退出后再点入口没反应。环境：App。根本原因：已授权仍二次 requestMic。为何没发现：失败没入库。本次不改：提示文案。波及：跟读入口。',
    '## 改了什么',
    'fullPlayerView.js 允许后先 enter，已授权则跳过第二次 requestMic。',
    '## 验收',
    HEADER_BUG,
    '|---|---|---|---|---|---|',
    '| 1 | 退出后再点跟读能进 | pickFollowRec 先等 mic | 允许后先 enter 再 armMic | 否 | 过 |',
    '自检：过（Q1 对着 extra.next=mic，Q6 入口不再等第二次 requestMic）',
    '对照：过',
    '闸：iron',
    '## 手测',
    '1. App 打开作品，学习 → 跟读 → 允许，应进跟读并提示点播放。',
    '2. 点退出，再学习 → 跟读 → 允许，应再次进入，不能没反应。',
  ].join('\n');
}

function printReport(raw) {
  const sit = findSection(parseSections(raw), ['情况']);
  const chg = findSection(parseSections(raw), ['改了什么', '改动']);
  const acc = findSection(parseSections(raw), ['验收']);
  const hand = findSection(parseSections(raw), ['手测']);
  const missing = [];
  if (tooThin(sit)) missing.push('情况');
  if (tooThin(chg)) missing.push('改了什么');
  if (tooThin(acc)) missing.push('验收');
  if (tooThin(hand)) missing.push('手测');
  if (missing.length) {
    console.error('[tenonrail-req-accept] 报告单缺：' + missing.join('、') + '。要用 ## 情况 / ## 改了什么 / ## 验收 / ## 手测');
    process.exit(2);
  }
  const table = checkTable(raw);
  table.oks.forEach(function (l) { console.log(l); });
  table.errors.forEach(function (l) { console.error(l); });
  const syn = runSyntaxGate();
  const desk = pickVerdict(acc, '自检');
  const settleV = pickSettle(acc);
  const rowOk = table.fail === 0;
  const stat = diffStat();
  if (!desk) {
    console.error('[tenonrail-req-accept] 验收里要写「自检：过/没过」（Q1–Q8 或对着表的对照）');
  }
  if (table.kind === 'bug' && !settleV) {
    console.error('[tenonrail-req-accept] 排障验收必须写「闸：iron / probes-ready / undetermined / skip-empty / skip-no-accept」');
  }
  const sitGaps = table.kind === 'bug' ? bugSituationGaps(sit) : [];
  if (sitGaps.length) {
    console.error('[tenonrail-req-accept] 排障情况要写：' + sitGaps.join('、'));
  }
  if (/自检[：:]\s*真机/.test(String(acc || ''))) {
    console.error('[tenonrail-req-accept] 自检不能用真机第二轮代替打开函数');
    desk = '没过';
  }
  if (/真机第二轮/.test(hand) && tooThin(hand.replace(/真机第二轮/g, ''))) {
    console.error('[tenonrail-req-accept] 手测不能只写真机第二轮，要写出点哪、看见什么算达标');
    process.exit(1);
  }
  const ok = rowOk && syn.ok && desk === '过' && (table.kind !== 'bug' || !!settleV) && !sitGaps.length;
  console.log('');
  console.log('======== 报告单 ========');
  console.log('');
  console.log('【情况】');
  console.log(sit);
  console.log('');
  console.log('【改了什么】');
  console.log(chg);
  if (stat) {
    console.log('');
    console.log(stat);
  }
  console.log('');
  console.log('【验收】');
  console.log('对照：' + (rowOk ? '合格（表全过）' : '不合格'));
  console.log('语法：' + syn.label + '（' + syn.detail + '）');
  console.log('自检：' + (desk || '没写'));
  if (table.kind === 'bug') {
    console.log('闸：' + (settleV || '没写'));
  }
  console.log('结论：' + (ok ? '合格' : '不合格'));
  console.log('');
  console.log(formatAcceptTable(table.rows, table.kind));
  console.log('');
  console.log('【怎么手测算达标】');
  console.log(hand);
  console.log('');
  console.log('========');
  if (!rowOk || !desk || !ok) {
    console.error('[tenonrail-req-accept] 报告单不合格，不准 deploy:fast / ota-only');
    process.exit(1);
  }
  console.log('[tenonrail-req-accept] 报告单合格，把上面四段和验收表贴给人');
}

function selfTest() {
  const sample = '开启跟读后请点击播放跑到页面上面去了。原声页有好几套按钮。';
  const parts = splitSentences(sample);
  if (parts.length < 2) {
    console.error('[FAIL] split is analysis only, still need >=2 sentences');
    process.exit(1);
  }
  const good = [
    HEADER_BUG,
    '|---|---|---|---|---|---|',
    '| 1 | 跟读开启后提示跑到页顶 | 列重排没带上 hint | 把 hint 编进 short 列、紧挨进度条下 | 否 | 过 |',
  ].join('\n');
  const rows = parseTable(good);
  if (rows.length !== 1 || rows[0].cause.indexOf('hint') < 0) {
    console.error('[FAIL] parse new table');
    process.exit(1);
  }
  const shouldNotAsk = needAsk('这句话应该是在进度条下面');
  if (shouldNotAsk) {
    console.error('[FAIL] 应该是 must not mark 问你');
    process.exit(1);
  }
  if (!needAsk('按钮用红的或者蓝的')) {
    console.error('[FAIL] 或者 should mark 问你');
    process.exit(1);
  }
  if (needAsk('不确定的就问我，把这个流程加入门禁')) {
    console.error('[FAIL] 不确定的就问 should not mark 问你');
    process.exit(1);
  }
  const rep = sampleReport();
  const sec = parseSections(rep);
  if (bugSituationGaps(findSection(sec, ['情况'])).length) {
    console.error('[FAIL] sample report 情况缺环境/根本原因/为何没发现/本次不改/波及');
    process.exit(1);
  }
  if (tooThin(findSection(sec, ['情况'])) || tooThin(findSection(sec, ['改了什么', '改动']))) {
    console.error('[FAIL] sample report sections');
    process.exit(1);
  }
  const tab = checkTable(rep);
  if (tab.fail) {
    console.error('[FAIL] sample report table');
    process.exit(1);
  }
  const acc = findSection(sec, ['验收']);
  if (pickVerdict(acc, '自检') !== '过') {
    console.error('[FAIL] sample report 自检');
    process.exit(1);
  }
  if (pickSettle(acc) !== 'iron') {
    console.error('[FAIL] sample report 闸');
    process.exit(1);
  }
  if (pickVerdict('自检：过（手写语法没过仍结论合格）', '自检') !== '过') {
    console.error('[FAIL] 自检过 must not be 没过 because later 没过 in the same line');
    process.exit(1);
  }
  if (pickVerdict('自检：没过（Q6 没闭环）', '自检') !== '没过') {
    console.error('[FAIL] 自检没过');
    process.exit(1);
  }
  const printed = formatAcceptTable(tab.rows, tab.kind);
  if (printed.indexOf(HEADER_BUG) < 0 || printed.indexOf('允许后先 enter') < 0) {
    console.error('[FAIL] report must print organized 验收表');
    process.exit(1);
  }
  const reqGood = [
    HEADER_REQ,
    '|---|---|---|---|---|---|',
    '| 1 | 点朗读直接进录制 | 现在会先出跟读对话框 | 学习 aloud 走 beginFollowOrAloud true | 否 | 过 |',
  ].join('\n');
  const reqTab = checkTable(reqGood);
  if (reqTab.fail || reqTab.kind !== 'req') {
    console.error('[FAIL] req table kind');
    process.exit(1);
  }
  const reqPrinted = formatAcceptTable(reqTab.rows, reqTab.kind);
  if (reqPrinted.indexOf(HEADER_REQ) < 0 || reqPrinted.indexOf(HEADER_BUG) >= 0) {
    console.error('[FAIL] req report must keep 要求 header');
    process.exit(1);
  }
  const syn = runSyntaxGate();
  if (!syn.ok) {
    console.error('[FAIL] sample report syntax gate');
    process.exit(1);
  }
  const missHand = '## 情况\n跟读入口卡住了啊这是真的。\n## 改了什么\n改了 enter 和 mic 两处函数。\n## 验收\n' + good + '\n语法：过\n自检：过\n## 手测\n';
  if (!tooThin(findSection(parseSections(missHand), ['手测']))) {
    console.error('[FAIL] empty 手测 should be thin');
    process.exit(1);
  }
  console.log('[OK] tenonrail-req-accept self-test');
}

function usage() {
  console.error('用法:');
  console.error('  node scripts/tenonrail-req-accept.cjs --text "你原句"   # 只分析，不是表');
  console.error('  node scripts/tenonrail-req-accept.cjs --check table.md');
  console.error('  node scripts/tenonrail-req-accept.cjs --report docs/验收单/<短名>-report.md  # 做完：打印报告单+验收表给人');
  console.error('  node scripts/tenonrail-req-accept.cjs --self-test');
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-test') >= 0) {
    selfTest();
    return;
  }
  if (argv.indexOf('--check') >= 0) {
    const i = argv.indexOf('--check');
    const file = argv[i + 1];
    const raw = file && file.charAt(0) !== '-'
      ? fs.readFileSync(file, 'utf8')
      : (!process.stdin.isTTY ? fs.readFileSync(0, 'utf8') : '');
    printCheck(raw);
    return;
  }
  if (argv.indexOf('--report') >= 0) {
    const i = argv.indexOf('--report');
    const file = argv[i + 1];
    const raw = file && file.charAt(0) !== '-'
      ? fs.readFileSync(file, 'utf8')
      : (!process.stdin.isTTY ? fs.readFileSync(0, 'utf8') : '');
    if (!String(raw || '').trim()) {
      console.error('[tenonrail-req-accept] --report 需要文件，内含 ## 情况 / ## 改了什么 / ## 验收 / ## 手测');
      process.exit(2);
    }
    printReport(raw);
    return;
  }
  if (argv.indexOf('--help') >= 0 || argv.indexOf('-h') >= 0) {
    usage();
    return;
  }
  const text = readArgText(argv);
  if (!String(text || '').trim()) {
    usage();
    process.exit(2);
  }
  printAnalysis(text);
}

main();
