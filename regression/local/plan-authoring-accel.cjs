'use strict';
/**
 * 写方案加速 · 预写闸（docs/鲁班锁-写方案加速实施方案.md，纯闸刀）
 *
 * 目标字面量（活路表标改 token，闸核 body.indexOf(c.act)）：
 *   scripts/tenonrail-plan-gate.cjs   printShell   --lint-draft   runSelfTest
 *   scripts/lib/tenonrail-plan-lint-draft.cjs   runLintDraft   extractSection   analyzeSuiteL2
 *   docs/鲁班锁-实施方案标准规范.md   §4.2-635   规范规则至：2026-10-16g
 *
 * 覆盖 4 刀目标 + 契约（不放松既有闸）：
 * A：printShell 预填 已知漏类（pitNames）/本刀产品文件清单：/自测回归表头/SHA 关系三角色，且不删既有节。
 * B：--lint-draft 子命令 + runLintDraft（6 项写作期静态检查，只 warning、恒 exit 0、判据转调不写第二份）。
 * C：规范 §4.2-635 条文 + 戳抬 2026-10-16g（同笔）。
 * D：runSelfTest 三态夹具（红/绿/不追溯）。
 *
 * 防：!/lint 放松既有闸/ 防 --lint-draft 把 --check/--ready/--cut-guard 的判定改松（lint 仅附加告警）。
 * 事故句：15x 那把刀靠「把闸改松」换绿，一次把已发版内容判成合格——凡是新加的检查面，必须先证明旧门一根毛没动。
 * 防：!/lint 追溯旧方案/ 防 lint 对 文档版本 < 2026-10-16 的现存方案误报义务（版本门不追溯）。
 * 事故句：§4.2-423 定过口径——规范戳抬一次，现存 15 份方案集体变红，人只能把新条作废，规范再也长不动。
 * 防：!/新条不抬规范规则至/ 防 §4.2-635 落文首却忘抬戳致 ruleStampCovers（§4.2-423/64）级联红。
 * 事故句：闸语义刀实测红过一次「文首最新日期起 > 规范规则至」，那一笔只写了条文没抬戳。
 * 防：!/lint 阻断 --check 权威/ 防 lint 变成第二道放行门（exit 1 / 并进 --check 枝）。
 * 事故句：把「写作期提示」写成「硬拦」= 人为了跑通 lint 去改方案措辞，权威从 --check 漂到 lint。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
const GATE = path.join(ROOT, 'scripts', 'tenonrail-plan-gate.cjs');

function read(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function runGate(args) {
  /* §4.2-667：被调的 CLI 带进化缓存（scripts/lib/tenonrail-evolve-skip.cjs 读 TENONRAIL_EVOLVE_RERUN），
     子调用命中缓存会直接停、stdout 没有判据文本 ⇒ 本套件把「零告警」当成红（承袭表复核闸轮实测的假红）。
     套件里调仓内 CLI 一律自带重跑变量：缓存是给人省时间的，不是给断言省证据的。 */
  return spawnSync(process.execPath, [GATE].concat(args), {
    encoding: 'utf8',
    cwd: ROOT,
    /* TENONRAIL_SWEEP_OFF=1: gate 退出挂清扫机跑 git，受限环境写 .git 被拖成分钟级，子进程吐完内容却不退 => 同步 spawnSync 永久卡死（2026-11-21 qa_local 卡 26 分钟即此）。tenonrail-probe-env-gate 早要求 spawn CLI 探路带此旗标，本套件此前漏了。 */
    env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1', TENONRAIL_SWEEP_OFF: '1' }),
  });
}

/** 夹具方案：缺 token 的新方案（红态）与同文旧版本方案（不追溯态） */
function fixtureMd(ver) {
  return [
    '对照标准：docs/鲁班锁-实施方案标准规范.md',
    '文档版本：' + ver,
    '状态：未开刀',
    '写作成稿：齐',
    '',
    '## 逻辑链',
    '',
    '| 环 | 文件 | 必改 | 禁止岔路 | 空失败或问你 |',
    '|---|---|---|---|---|',
    '| X 夹具 | `scripts/tenonrail-plan-gate.cjs` | `tenonrailAccelFixtureToken` | `!/lint 阻断 --check 权威/` | 无 |',
    '| Y 夹具 | `scripts/tenonrail-plan-gate.cjs` | `printShell` | 无 | 无 |',
    '',
    '## 自测回归',
    '',
    '夹具故意不写目标列，只点套件。regression/local/plan-authoring-accel.cjs',
    '',
  ].join('\n');
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const gate = read('scripts/tenonrail-plan-gate.cjs');
  const lint = read('scripts/lib/tenonrail-plan-lint-draft.cjs');
  const std = read('docs/鲁班锁-实施方案标准规范.md');
  const shell = runGate(['--shell']).stdout || '';

  // A：骨架预填（第十拍把 printShell 拆成 shellLines＋printShell，字面在 shellLines 体里；
  // 判据本意是「骨架产出函数预填」＋「--shell 实出」，锚名跟着实现走，不因此放宽）
  const pitRows = (shell.match(/\| 待填：已查/g) || []).length;
  pass('A 目标：printShell 预填 已知漏类（取 pitNames）逐条出「待填」行',
    /## 已知漏类/.test(shell) && pitRows >= 20
    && /shellPitNames/.test(gate) && /harden\.pitNames\(/.test(gate));
  pass('A 目标：printShell 预填 本刀产品文件清单 冒号行',
    /function shellLines[\s\S]*?本刀产品文件清单：/.test(gate) && /^本刀产品文件清单：/m.test(shell));
  pass('A 目标：printShell 预填 自测回归 表头（禁止错赋值列）',
    /shellLines[\s\S]{0,4000}?自测回归[\s\S]{0,400}?禁止错赋值/.test(gate) && /禁止错赋值/.test(shell));
  pass('A 目标：printShell 预填 SHA 关系三角色（预修改后 SHA / 开刀 commit / 开刀父提交）',
    /## SHA 关系/.test(shell) && /预修改后 SHA：/.test(shell) && /开刀 commit：/.test(shell) && /开刀父提交/.test(shell));
  const mustHeads = require('../../scripts/lib/tenonrail-plan-deep-root.cjs').MUST_HEADS;
  pass('A 契约：预填不删既有节标题（MUST_HEADS 全部仍在壳里）',
    mustHeads.every(function (h) { return shell.indexOf('## ' + h) >= 0; }));
  // 防：取不到 pitNames 必须退化成空节，不许把 --shell 自己弄崩（§4.2-127 空失败枝）
  pass('A L2 禁旧：shellPitNames 取不到时退化空节而非抛出（!/shellPitNames[\\s\\S]{0,400}?throw new Error/）',
    !/shellPitNames[\s\S]{0,400}?throw new Error/.test(gate) && /catch \(e\) \{\s*return \[\];/.test(gate));

  // B：--lint-draft 子命令 + runLintDraft
  pass('B 目标：gate 分发 --lint-draft', /indexOf\('--lint-draft'\)/.test(gate));
  pass('B 目标：lint 导出 runLintDraft', /function\s+runLintDraft\s*\(/.test(lint) && /runLintDraft:\s*runLintDraft/.test(lint));
  pass('B 目标：lint 有 extractSection 与 analyzeSuiteL2（转调现成判据）',
    /function\s+extractSection\s*\(/.test(lint) && /analyzeSuiteL2/.test(lint));
  pass('B 目标：runLintDraft 版本门不追溯（<2026-10-16 直接 ok）', /2026-10-16/.test(lint));
  pass('B 目标：清单可解析性转调 tenonrail-lock-registry（不写第二份）',
    /tenonrail-lock-registry/.test(lint) && /listParseHealth/.test(lint));
  pass('B 目标：六项告警编号齐（① ② ③ ④ ⑤ ⑥）',
    ['①', '②', '③', '④', '⑤', '⑥'].every(function (t) { return lint.indexOf(t) >= 0; }));

  const redTmp = path.join(os.tmpdir(), 'tenonrail-accel-red.md');
  const oldTmp = path.join(os.tmpdir(), 'tenonrail-accel-old.md');
  fs.writeFileSync(redTmp, fixtureMd('2026-10-16g'), 'utf8');
  fs.writeFileSync(oldTmp, fixtureMd('2026-10-15y'), 'utf8');
  try {
    const lintRed = runGate(['--lint-draft', redTmp]);
    const checkRed = runGate(['--check', redTmp]);
    pass('B 目标：缺 token 的夹具方案 lint 出告警', /tenonrailAccelFixtureToken/.test(lintRed.stdout || ''));
    pass('B 契约：!/lint 阻断 --check 权威/ —— 同一份夹具 lint 恒 exit 0、--check 照旧判',
      lintRed.status === 0 && checkRed.status !== 0);
    const lintOld = runGate(['--lint-draft', oldTmp]);
    pass('B 契约：!/lint 追溯旧方案/ —— 夹具同文只改文档版本，lint 报「不追溯」且零告警',
      lintOld.status === 0 && /不追溯/.test(lintOld.stdout || '') && !/\[WARN\]/.test(lintOld.stdout || ''));
  } finally {
    try { fs.unlinkSync(redTmp); fs.unlinkSync(oldTmp); } catch (eUn) { /* 临时件删不掉不算红 */ }
  }
  // 防：lint 里出现自出口 = lint 变成第二道放行门（权威从 --check 漂走）
  pass('B L2 禁旧：!/runLintDraft[\\s\\S]{0,900}?process\\.exit\\(1\\)/（lint 不许 exit 1）',
    !/process\.exit\(1\)/.test(lint) && /runLintDraft/.test(lint));
  // 防：把 --lint-draft 塞进 --check/--ready 那条枝 = 同一扇门两种权威
  pass('B L2 禁旧：分发枝不并入 --check 判定（!/indexOf 检查项 与 lint-draft 同枝/）',
    !/indexOf\('--check'\)[\s\S]{0,140}?--lint-draft/.test(gate));
  pass('B L2 禁旧：清单前缀判据不在 lint 里另写一份（!/parseProductList 出现在 lint/，须转调 lock-registry）',
    !/parseProductList|parseGateList/.test(lint));

  // C：规范 §4.2-635 + 戳抬 g
  pass('C 目标：规范含 §4.2-635 条文与 §6 表行', (/§4\.2-635/g).test(std) && std.split('§4.2-635').length >= 3);
  pass('C 目标：规范规则至 抬到 2026-10-16g', /规范规则至：(?:2026-10-(?:16[g-z]|1[7-9]|[2-9]\d)|2026-1[1-2]-\d{2}|202[7-9]-\d{2}-\d{2})/.test(std));
  pass('C L2 禁旧：!/新条不抬规范规则至/（有 635 则戳须 ≥g）',
    !/§4\.2-635/.test(std) || /规范规则至：(?:2026-10-(?:16[g-z]|1[7-9]|[2-9]\d)|2026-1[1-2]-\d{2}|202[7-9]-\d{2}-\d{2})/.test(std));

  // D：runSelfTest 三态夹具
  pass('D 目标：runSelfTest 含 lint 三态夹具（红/绿/不追溯）',
    /runSelfTest[\s\S]{300,9000}?lint 红态[\s\S]{0,400}?lint 绿态[\s\S]{0,400}?不追溯/.test(gate));
  pass('D 目标：runSelfTest 含 --shell 预填四条断言（§4.2-363 反向验证靠夹具两侧都写）',
    /runSelfTest[\s\S]{0,9000}?--shell 预填[\s\S]{0,600}?--shell 漏类预填条数/.test(gate));

  // 契约：既有闸判定不被改松（lint 仅附加，不删 --check/--ready/--cut-guard 分发）
  pass('契约：!/lint 放松既有闸/ —— --check/--ready/--cut-guard/--review-copy 分发仍在',
    /indexOf\('--check'\)/.test(gate) && /indexOf\('--ready'\)/.test(gate)
    && /indexOf\('--cut-guard'\)/.test(gate) && /indexOf\('--review-copy'\)/.test(gate));
  pass('契约：预修改/硬化/L2 三把邻居判据仍被 gate require（lint 没顶替它们）',
    /tenonrail-plan-premod\.cjs/.test(gate) && /tenonrail-plan-harden\.cjs/.test(gate) && /tenonrail-plan-l2\.cjs/.test(gate));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'plan-authoring-accel', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
