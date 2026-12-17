#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 红因提取库（发版机用）
 *
 * 病灶（2026-11-20）：发版机 qa_local 红了，链末只记 "node exited with code 1"，
 *   真因（哪条反证红、污染了哪几件、哪个套件 FAIL）只在 stdout 里一闪而过。
 *   人要回头翻几十万字符的发版日志才看得到——「红了还得专门去查」本身就是缺口。
 *
 * 本库：把子进程输出行里的红因抽成结构化摘要，供发版机
 *   ① 当场打印② 写进 ship-chain-reds.json 的 causes 字段。
 *   机器记红因，不再靠人翻日志。
 *
 * 判据全部是正向读数：只认输出里写死的红标记，不解析 OK、不猜、不涂绿。
 */

/* 红行选择器：命中即收，按出现顺序保留。 */
const CAUSE_PATTERNS = [
  { key: 'site-deploy-identity', re: /\[站点部署身份\]\s+(.+)$/, pick: '站点部署身份' },
  { key: 'preflight-blocker', re: /^\s*\[preflight\]\s*!\s*.*?：\s*(.+)$/, pick: '预检红' },
  { key: 'suite-fail', re: /suite FAIL:\s*(.+)$/, pick: '套件红' },
  { key: 'fail-list', re: /FAIL list:\s*(.+)$/, pick: '失败清单' },
  { key: 'assert-fail', re: /^\s*\[FAIL\]\s*(.+)$/, pick: '断言红' },
  { key: 'counterproof-red', re: /^\[反证\]\s*红名单：\s*(.+)$/, pick: '反证红' },
  /* 11-19 真实日志里的另一形：「[反证] 红 1 件／共 26 件」。红 0 件不是红，必须有 [1-9]。 */
  { key: 'counterproof-count', re: /^\[反证\]\s*红\s*([1-9]\d*)\s*件/, pick: '反证红数' },
  { key: 'pollution', re: /污染工作区\s*(\d+)\s*件/, pick: '工作树污染' },
  { key: 'gate-fail', re: /gate FAIL:(.+)$/, pick: '闸红' },
  { key: 'step-fail', re: /step failed:(.+)$/, pick: '步骤红' },
  { key: 'npm-fail', re: /npm ERR!\s*(.+)$/, pick: '依赖红' },
  { key: 'error-line', re: /^\s*(?:\[error\]\s*)?(?:Error|TypeError|ReferenceError|MODULE_NOT_FOUND)[:：]/, pick: '异常' },
  /* 2026-11-26 三层断链①：clean-smoke 的真实输出形态原来一个都不认，
     导致 ship-chain-reds 只记 "node exited with code 1"、causes 恒空——
     发版机的"红必配防红"因此对着空气工作。补齐三种形态，红因逐条进账。 */
  { key: 'clean-verdict', re: /判据未过[：:]\s*(.+)$/, pick: 'clean判据未过' },
  { key: 'clean-diagnose', re: /(?:diagnose|chunk)\s+\S+\s+(?:exit=[1-9]\d*|LIST-FAIL|FAIL)/, pick: 'clean套件红' },
  { key: 'clean-fail-count', re: /total=\d+\s+ran=\d+\s+pass=\d+\s+fail=([1-9]\d*)/, pick: 'clean红数' },
];

/** 单行是否红因行：发版机的有界缓存用它保住早期红因，不让 tail 截断把原因丢掉。 */
function matchCause(line) {
  const s = String(line == null ? '' : line).replace(/\s+$/, '');
  if (!s || /\[OK\]/.test(s)) return [];
  const out = [];
  CAUSE_PATTERNS.forEach(function (p) {
    const m = p.re.exec(s);
    if (!m) return;
    out.push({ kind: p.key, label: p.pick, text: m[1] ? String(m[1]).trim() : s });
  });
  return out;
}

/** 从输出行里提取红因。lines 可以是字符串数组或带换行的大字符串。 */
function extractCauses(lines) {
  const arr = Array.isArray(lines) ? lines : String(lines || '').split(/\r?\n/);
  const causes = [];
  const seen = {};
  arr.forEach(function (raw) {
    matchCause(raw).forEach(function (c) {
      const key = c.kind + '|' + c.text;
      if (seen[key]) return;
      seen[key] = 1;
      causes.push(c);
    });
  });
  return causes;
}

/** 摘要：去重后限量，超出记 truncated，保证日志/账本都短。 */
function summarize(causes, max) {
  const cap = Math.max(1, Number(max) || 8);
  const rows = (causes || []).slice(0, cap);
  const out = rows.map(function (c) { return c.label + '：' + c.text; });
  if ((causes || []).length > cap) out.push('…另有 ' + ((causes || []).length - cap) + ' 条红因');
  return out;
}

/** 给红账条目挂上 causes（结构化 + 一行人读的 summary）。不修改原对象。 */
function attachToRed(red, lines, max) {
  const causes = extractCauses(lines);
  return Object.assign({}, red, {
    causes: causes,
    causeSummary: summarize(causes, max),
  });
}

/** 打印用：把一条红的红因缩进成多行，直接进 stdout 摘要。 */
function formatCauses(red) {
  const rows = (red && red.causeSummary) || [];
  if (!rows.length) return '';
  return rows.map(function (s) { return '      - ' + s; }).join('\n');
}

function selfCheck() {
  const checks = [];
  function add(name, ok) { checks.push({ name: name, ok: !!ok }); }
  const sample = [
    '[OK]   _account-island-counterproof.cjs  0s',
    '[FAIL] docs/wip/_int/_discover-island-counterproof.cjs  19s',
    '        [OK] 41 项，红 0',
    '        污染工作区 2 件（已按快照还原）：',
    '[反证] 红名单：_discover-island-counterproof.cjs',
    '[regression] suite FAIL: local/sweep-machine',
    '[regression] FAIL list (4): local/sweep-machine, local/machine-road',
    'FAIL list: local/chain-red-record',
    'gate FAIL: counterproof-all — node exited with code 1',
  ];
  const c = extractCauses(sample);
  const preflight = extractCauses([
    '[preflight] ! 源码侧红线（质量棘轮） → 待人工：本轮源树质量棘轮红：[FAIL] 基线未随质量上升更新：content/js/fixture.js',
    '[preflight] [OK] 源码侧红线（质量棘轮）：本轮源树质量棘轮未下降',
  ]);
  const site = extractCauses(['[tenonrail] fast deploy failed — [站点部署身份] 受控账号无法读取 SFTP 私钥']);
  add('站点部署身份保留凭据类别，成功行不入红账', site.length === 1
    && site[0].kind === 'site-deploy-identity' && site[0].text === '受控账号无法读取 SFTP 私钥'
    && extractCauses(['[tenonrail] fast deploy upload done']).length === 0);
  add('预检行保留质量基线跟账原因，成功行不触发修复', preflight.length === 1
    && preflight[0].kind === 'preflight-blocker' && preflight[0].text.includes('基线未随质量上升更新'));
  add('抽出断言红', c.some(function (x) { return x.kind === 'assert-fail' && /discover-island/.test(x.text); }));
  add('抽出污染件', c.some(function (x) { return x.kind === 'pollution' && /2/.test(x.text); }));
  add('抽出反证红名单', c.some(function (x) { return x.kind === 'counterproof-red' && /discover-island/.test(x.text); }));
  add('抽出套件红', c.some(function (x) { return x.kind === 'suite-fail' && /sweep-machine/.test(x.text); }));
  add('抽出失败清单', c.some(function (x) { return x.kind === 'fail-list'; }));
  add('抽出闸红', c.some(function (x) { return x.kind === 'gate-fail' && /counterproof/.test(x.text); }));
  add('OK 行不进红因', !c.some(function (x) { return /account-island/.test(x.text) || /41 项/.test(x.text); }));
  add('抽出反证红件数（真实日志形）', extractCauses(['[反证] 红 2 件／共 26 件']).some(function (x) {
    return x.kind === 'counterproof-count' && /2/.test(x.text);
  }));
  add('反证红 0 件不造假红', extractCauses(['[反证] 红 0 件／共 26 件']).length === 0);
  add('matchCause 单行抽取与全量同源', matchCause('[FAIL] x.cjs  3s').some(function (x) { return x.kind === 'assert-fail'; })
    && matchCause('[OK] x.cjs  0s').length === 0);
  const red = attachToRed({ gate: 'x', message: 'exited 1' }, sample, 3);
  add('挂账不改原字段', red.gate === 'x' && red.message === 'exited 1');
  add('挂账带摘要与截断', red.causeSummary.length === 4 && /另有/.test(red.causeSummary[3]));
  add('打印格式带缩进', /^\s+- /.test(formatCauses(red).split('\n')[0]));
  add('空输入不造假红因', extractCauses('').length === 0);
  const capError = '[error] Error: EPERM: operation not permitted, open capacitor.config.json';
  add('Capacitor 保留完整错误句', extractCauses([capError]).some(function (r) {
    return r.kind === 'error-line' && r.text === capError;
  }));
  /* 2026-11-26 变异自证：clean-smoke 三种真实形态必须抽得出，exit=0 的 OK 行不许造假红。 */
  add('抽 clean 判据未过（真实日志形）', extractCauses([
    '[clean-smoke] 判据未过：须 清单件全覆盖、pass=ran（失败 60 条（线=all）：a1-native-url,ship-rail）',
  ]).some(function (x) { return x.kind === 'clean-verdict' && /失败 60 条/.test(x.text); }));
  add('抽 clean 套件红（diagnose exit=2 / LIST-FAIL）', extractCauses([
    '[clean-smoke] diagnose content-player-heart exit=2',
    '[clean-smoke] chunk 1/7 LIST-FAIL',
  ]).some(function (x) { return x.kind === 'clean-diagnose' && /content-player-heart/.test(x.text); }));
  add('抽 clean 红数（total/ran/pass/fail）', extractCauses([
    '[clean-smoke] total=572 ran=635 pass=575 fail=60',
  ]).some(function (x) { return x.kind === 'clean-fail-count' && /60/.test(x.text); }));
  add('clean 的 exit=0 OK 行不造假红', extractCauses([
    '[clean-smoke] diagnose content-js-sdylazylists-js-sy-heart exit=0',
  ]).length === 0);
  return { ok: checks.every(function (x) { return x.ok; }), checks: checks };
}

module.exports = {
  CAUSE_PATTERNS: CAUSE_PATTERNS,
  matchCause: matchCause,
  extractCauses: extractCauses,
  summarize: summarize,
  attachToRed: attachToRed,
  formatCauses: formatCauses,
  selfCheck: selfCheck,
};

if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'); });
  process.stdout.write('[自检] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）\n');
  process.exit(r.ok ? 0 : 1);
}
