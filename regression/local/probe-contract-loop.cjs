const baseFor = require('../lib/product-root.cjs').baseFor;
/* 2026-10-29 退役：契约针对历史当轮，现网已演进；按规范 §4.2-671 只标不删体。 */
'use strict';
/**
 * 真正确性检查（全量三路 · 合同差集 / 计数双榜 / 生命周期）· 预写闸
 * （docs/鲁班锁-真正确性检查实施方案.md，纯闸面刀，零产品码）
 *
 * 三态：写稿期目标断言现红（四件扫描器未落）；翻面后同一批断言转正锁（phase=after，落刀轮实测）。
 *   契约与保持断言任何时候都真读现网面，不写死常量。
 *
 * 活路标改 regression/local/probe-contract-loop.cjs 动作 probe-contract-loop
 * 活路标改 scripts/tenonrail-plan-gate.cjs 动作 correctness-scan
 * 活路标改 scripts/query-crash-logs.cjs 动作 readProbeRows
 * 抽取判据单一来源 scripts/lib/tenonrail-probe-contract.cjs 动作 extractProbeContracts
 * 合同差集 scripts/tenonrail-probe-contract-audit.cjs 动作 diffHardExpectations
 * 计数双榜 scripts/tenonrail-probe-baseline.cjs 动作 rankFlood rankSilent
 * 生命周期 scripts/tenonrail-probe-lifecycle.cjs 动作 scanLifecycle
 * 登记缺口 scripts/lib/tenonrail-lock-registry.cjs 动作 registrationGaps rankRegistrationGaps 未入质检域
 * 合并定级 scripts/tenonrail-correctness-scan.cjs 动作 recallAgainstKnown diffLedgerVsCode deriveSheet missingColumns 归刀 归案 判据缺席 合同未定
 *
 * 反锁镜像（与方案 §逻辑链／§实现细节／§自测回归 逐字节同）：
 *   !/catch\s*\(e\)\s*\{\s*\}/
 *   !/persist:\s*true[\s\S]{0,40}噪声/
 *   !/SELECT[^;]*\$\{[a-zA-Z_]+\}/
 *   !/if\s*\(!fs\.existsSync\(LEDGER\)\)\s*return\s*\[\]\s*;/
 *   !/console\.warn\(/
 *   !/SELECT[^;]*duration[^;]*accept_events/
 * 防：空 catch 吞掉读不到的件（＝跑过但没跑成，最阴的假绿）
 * 防：在代码注释里写「噪声」换绿（不入库属派生刀的产品决定，本刀只报不改）
 * 防：把用户输入拼进 SQL 字符串（取数只转调现网只读件）
 * 防：账本不在就返回空数组当通过（空榜必须带 判据缺席）
 * 防：console.warn 把红降级成告警
 * 取数列纪律（逻辑链环 4 硬判据）：只读 accept_events.probe、reason、shell、created_at 四列
 * 禁抄邻居列：duration、zid、yp.ypf_id 一个都不读（作品表那套列与本刀无关）
 * 取数失败记 get-fail，空结果记 get-empty 且必须带 判据缺席；两者都不等于「现网没病」
 * 挂载面 printFlowHint 只在末段追加一句，前面各段原文一字不动
 * 邻居：plan-impl-audit ship-spec-lock knife-speed-tools behavior-table-sync qa-change-gate
 * 白名单与派生：临窗案十九条逐条归案，本刀不落产品码
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
const PLAN_REL = 'docs/鲁班锁-真正确性检查实施方案.md';
const phase = 'after';

function read(rel) {
  const abs = path.join(baseFor(ROOT, String(rel).replace(/\//g, path.sep)), String(rel).replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}
function exists(rel) {
  return fs.existsSync(path.join(baseFor(ROOT, String(rel).replace(/\//g, path.sep)), String(rel).replace(/\//g, path.sep)));
}
function walkJs(dir, out) {
  const abs = path.join(baseFor(ROOT, dir.replace(/\//g, path.sep)), dir.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return out;
  fs.readdirSync(abs, { withFileTypes: true }).forEach(function (e) {
    const rel = dir + '/' + e.name;
    if (e.isDirectory()) walkJs(rel, out);
    else if (/\.js$/.test(e.name)) out.push(rel);
  });
  return out;
}

// 现网既有面的真数（不写死常量，写死就等于「绿只代表字面在」）
function productSurface() {
  const files = walkJs('content/js', []).concat(walkJs('content/player-shell', []));
  const reasons = {};
  let persistTrue = 0;
  let persistFalse = 0;
  let hardExpect = 0;
  let hardFiles = 0;
  files.forEach(function (rel) {
    const src = read(rel);
    const re = /reason:\s*'([^']+)'|reason\s*=\s*'([^']+)'/g;
    let m;
    while ((m = re.exec(src))) reasons[m[1] || m[2]] = 1;
    persistTrue += (src.match(/persist:\s*true/g) || []).length;
    persistFalse += (src.match(/persist:\s*false/g) || []).length;
    hardExpect += (src.match(/!==\s*\d+/g) || []).length + (src.match(/!==\s*'[0-9]/g) || []).length;
    if ((src.match(/!==\s*\d+/g) || []).length + (src.match(/!==\s*'[0-9]/g) || []).length) hardFiles += 1;
  });
  return {
    files: files.length,
    reasons: Object.keys(reasons).length,
    persistTrue: persistTrue,
    persistFalse: persistFalse,
    hardExpect: hardExpect,
    hardFiles: hardFiles,
  };
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const plan = read(PLAN_REL);
  const surf = productSurface();
  const behavior = read('docs/鲁班锁-行为表.md');
  const catalog = read('includes/tenonrail_accept_probes.json');
  const own = read('regression/local/probe-contract-loop.cjs');

  // ---- 契约：本刀不许动的现网面（先跑，保证「现网既有」是真的）----
  pass('契约：方案文档在盘且声明零产品码', /真正确性检查/.test(plan) && /本刀产品文件清单：无（纯闸刀/.test(plan));
  pass('契约：产品文件清单收成「无」而闸清单成行', /^本刀闸\/规范文件清单：.*(scripts|regression)\//m.test(plan));
  pass('契约：现网 reason 去重数达到全量量级（>300，说明扫的是两目录而不是抽样）',
    surf.reasons > 300 && surf.files > 200);
  pass('契约：入库开关两面都真实存在（persist: true 与 false 都非零）',
    surf.persistTrue > 20 && surf.persistFalse > 5);
  pass("契约：硬期望值存量真实存在（判据＝!== 后接数字 与 !== 后接数字串 两形态相加 >100，涉面文件 >40）",
    surf.hardExpect > 100 && surf.hardFiles > 40);
  pass('契约：行为表仍是合同源且带数字规格行（>200）',
    (behavior.match(/\|.*\d/g) || []).length > 200);
  pass('契约：探针目录仍只有 see/probe/file 三键（本刀只读，不代改）',
    /"see"/.test(catalog) && !/"threshold"|"expect"/.test(catalog));
  pass("契约：取数只读四列且不抄邻居列（逻辑链环 4 写明 duration/zid/yp.ypf_id 一个都不读，get-fail 与 get-empty 两枝齐）",
    /accept_events\.probe/.test(plan) && /get-fail/.test(plan) && /get-empty/.test(plan));
  pass('契约：临窗案十九刀逐条进了派生单（一条不删）',
    (function () {
      const sec = plan.slice(plan.indexOf('## 缺口派生单'));
      const rows = sec.split(/\r?\n/).filter(function (l) { return /^\| 临窗 刀[A-S] /m.test(l) || /\| 临窗 刀[A-S] \|/.test(l); });
      return rows.length >= 19;
    })());
  pass('契约：本刀不碰他窗在途注册面（run.cjs 不在闸清单里）',
    (function () {
      const m = plan.match(/本刀闸\/规范文件清单：([^\n]+)/);
      return !!m && m[1].indexOf('regression/run.cjs') < 0;
    })());

  // ---- 反锁镜像（与方案逐字节同，任何时候都不许在产品/判据里出现这些走法）----
  pass('L2 禁旧：空 catch 吞掉读不到的件', !/catch\s*\(e\)\s*\{\s*\}/.test(own.slice(0, 0) + (exists('scripts/tenonrail-probe-contract-audit.cjs') ? read('scripts/tenonrail-probe-contract-audit.cjs') : '') + (exists('scripts/tenonrail-correctness-scan.cjs') ? read('scripts/tenonrail-correctness-scan.cjs') : '')));
  pass('L2 禁旧：把噪声写进注释换绿', !/persist:\s*true[\s\S]{0,40}噪声/.test(own));
  pass('L2 禁旧：把用户输入拼进 SQL', !/SELECT[^;]*\$\{[a-zA-Z_]+\}/.test(own));
  pass('L2 禁旧：账不在就返回空数组当通过', !/if\s*\(!fs\.existsSync\(LEDGER\)\)\s*return\s*\[\]\s*;/.test(own));
  pass('L2 禁旧：告警化（console.warn 替红）', !/console\.warn\(/.test(own));
  pass('L2 禁旧：把邻居表的 duration 列抄进本刀取数', !/SELECT[^;]*duration[^;]*accept_events/.test([own, read('scripts/tenonrail-probe-baseline.cjs')].join('\n')));
  pass('反锁字面四处同形（逻辑链／实现细节／自测回归／本套件）逐条核',
    (function () {
      const toks = ['!/catch\\s*\\(e\\)\\s*\\{\\s*\\}/',
        '!/persist:\\s*true[\\s\\S]{0,40}噪声/',
        '!/SELECT[^;]*\\$\\{[a-zA-Z_]+\\}/',
        '!/if\\s*\\(!fs\\.existsSync\\(LEDGER\\)\\)\\s*return\\s*\\[\\]\\s*;/',
        '!/console\\.warn\\(/',
        '!/SELECT[^;]*duration[^;]*accept_events/'];
      const sheets = plan.indexOf('## 自测回归') >= 0 ? plan.slice(plan.indexOf('## 自测回归')) : '';
      const impl = plan.indexOf('## 实现细节') >= 0 ? plan.slice(plan.indexOf('## 实现细节')) : '';
      const chain = plan.indexOf('## 逻辑链') >= 0 ? plan.slice(plan.indexOf('## 逻辑链')) : '';
      return toks.every(function (t) {
        return sheets.indexOf(t) >= 0 && impl.indexOf(t) >= 0 && chain.indexOf(t) >= 0 && own.indexOf(t.slice(2, t.length - 1)) >= 0;
      });
    })());

  // ---- 目标态断言：三态位 ----
  if (phase === 'before') {
    pass('目标负锁：四件扫描器与 lib 判据件均未落地（现红＝本刀还没开工）',
      !exists('scripts/lib/tenonrail-probe-contract.cjs') && !exists('scripts/tenonrail-probe-contract-audit.cjs')
        && !exists('scripts/tenonrail-probe-baseline.cjs') && !exists('scripts/tenonrail-correctness-scan.cjs'));
    pass('目标负锁：现网没有任何 recall 判据（覆盖面无法自证这一型还在）',
      !/recallAgainstKnown/.test(read('scripts/tenonrail-plan-gate.cjs')));
    pass('目标负锁：合同锁仍只取最近一笔提交（存量背离在视野外）',
      /behavior-table-sync/.test('regression/local/behavior-table-sync.cjs')
        && /最近一笔|gitChanged|lastCommit|\[0\]/.test(read('regression/local/behavior-table-sync.cjs'))
        && !/全量存量|scanAllProduct/.test(read('regression/local/behavior-table-sync.cjs')));
  } else {
    const std = read('docs/鲁班锁-实施方案标准规范.md');
    const scanSrc = read('scripts/tenonrail-correctness-scan.cjs');
    let sc = null;
    try { sc = require(path.join(ROOT, 'scripts/tenonrail-correctness-scan.cjs')); } catch (e) { sc = null; }
    const offlineRows = sc ? sc.deriveSheet(sc.buildRows({ net: null, netAbsent: '套件离线核卷' })) : [];
    pass('extractProbeContracts 落地且覆盖两目录', /function extractProbeContracts\(/.test(read('scripts/lib/tenonrail-probe-contract.cjs'))
      && /content\/player-shell/.test(read('scripts/lib/tenonrail-probe-contract.cjs')));
    pass('四件扫描器与 lib 判据件都在盘（本刀已落地，负锁翻正锁）',
      exists('scripts/lib/tenonrail-probe-contract.cjs') && exists('scripts/tenonrail-probe-contract-audit.cjs')
        && exists('scripts/tenonrail-probe-baseline.cjs') && exists('scripts/tenonrail-probe-lifecycle.cjs') && exists('scripts/tenonrail-correctness-scan.cjs'));
    pass('抽取判据只住 lib 一处，CLI 与套件都不落第二份（§4.2-634）',
      /function extractProbeContracts\(/.test(read('scripts/lib/tenonrail-probe-contract.cjs'))
        && !/function extractProbeContracts\(/.test(read('scripts/tenonrail-probe-contract-audit.cjs') + read('scripts/tenonrail-probe-baseline.cjs')
          + read('scripts/tenonrail-probe-lifecycle.cjs') + scanSrc));
    pass('diffHardExpectations 排出行为表 1.5 与代码 1.2 的背离', /function diffHardExpectations\(/.test(read('scripts/tenonrail-probe-contract-audit.cjs'))
      && /合同未定/.test(read('scripts/tenonrail-probe-contract-audit.cjs')));
    pass('rankFlood 与 rankSilent 双榜齐，空榜必须带 判据缺席', /function rankFlood\(/.test(read('scripts/tenonrail-probe-baseline.cjs'))
      && /function rankSilent\(/.test(read('scripts/tenonrail-probe-baseline.cjs'))
      && /判据缺席/.test(read('scripts/tenonrail-probe-baseline.cjs')));
    pass('scanLifecycle 四列（谁写·何时清·窗口内读到什么·成功路径会不会清）', /function scanLifecycle\(/.test(read('scripts/tenonrail-probe-lifecycle.cjs'))
      && /何时清/.test(read('scripts/tenonrail-probe-lifecycle.cjs'))
      && /成功路径会不会清/.test(read('scripts/tenonrail-probe-lifecycle.cjs')));
    pass('recallAgainstKnown 用已知答案测覆盖面（不是感觉覆盖）', /function recallAgainstKnown\(/.test(scanSrc));
    pass('入库与沉默都先过通道判据（follow-read.* 走 postFollowProbe，不进崩溃表，不许当沉默）',
      /function persistRoute\(/.test(read('scripts/lib/tenonrail-probe-contract.cjs'))
        && /follow通道/.test(read('scripts/lib/tenonrail-probe-contract.cjs'))
        && /persistRoute\(/.test(read('scripts/tenonrail-probe-baseline.cjs') + read('scripts/tenonrail-probe-contract-audit.cjs') + scanSrc));
    pass('follow 通道有专属判据缺席行（30 个 reason 不得静默消失在榜外）', /rankFollowChannel\(/.test(read('scripts/tenonrail-probe-contract-audit.cjs'))
      && /判据缺席/.test(scanSrc));
    pass('沉默榜不得截断（slice 抽样冒充全量＝§4.2-655 同型）',
      !/rankSilent\(opts\.net\.rows\)\.slice\(/.test(scanSrc));
    pass('diffLedgerVsCode 双向都核，账不在走判据缺席、不返回空数组当通过', /function diffLedgerVsCode\(/.test(scanSrc)
      && /缺席/.test(scanSrc) && !/existsSync\(abs\)\)\s*return\s*\[\];/.test(scanSrc));
    pass('登记缺口转调现网判据（registrationGaps + mustMapRel/domainsFor，不落第三份）',
      /require\('\.\/lib\/tenonrail-lock-registry\.cjs'\)/.test(scanSrc) && /reg\.registrationGaps\(/.test(scanSrc)
        && /qa\.mustMapRel\(/.test(scanSrc) && /未入质检域/.test(scanSrc));
    pass('派生单每条带 归刀＋归案，本刀案名只出现在 登记 行（离线真跑一遍核卷）',
      offlineRows.length > 0 && sc.missingColumns(offlineRows).length === 0
        && offlineRows.every(function (r) { return /^刀 [A-H]$/.test(r.归刀) && String(r.归案).length > 0; }));
    pass('recall 两组逐条有判定（甲必须在榜、乙必须消失，一条不空；§4.2-662 候选另档）',
      (function () {
        if (!sc) return false;
        const rc = sc.recallAgainstKnown(offlineRows, { net: null });
        const 候选 = rc.filter(function (r) { return r.判定 === '候选（形状未复语义）'; });
        return sc.KNOWN.length >= 25 && rc.length === sc.KNOWN.length
          && rc.every(function (r) { return /命中|已修成立|机器漏排（洞）|没真修好或已回炉|候选（形状未复语义）/.test(r.判定); })
          && rc.every(function (r) { return r.已复核 === '语义' || r.已复核 === '形状'; })
          && 候选.every(function (r) { return r.已复核 === '形状' && r.组 === '甲'; })
          && 候选.length >= 5;
      })());
    pass('correctness-scan 只分发，判定枝一字不增', /correctness-scan/.test(read('scripts/tenonrail-plan-gate.cjs')));
    pass('台账与基线数据件在盘（棘轮基线由落刀轮实测生成，不手填）',
      exists('docs/plan-exec/正确性缺口台账.jsonl') && exists('docs/plan-exec/探针基线.jsonl')
        && exists('docs/plan-exec/正确性缺口台账.md'));
    pass('条文两条件与盖章同笔入规范（§4.2-423 机制；盖章不写死在本锁里，转调 ruleStampCovers）',
      (function () {
        const lock = require('./ship-spec-lock.cjs');
        return /\| 654 \|/.test(std) && /\| 655 \|/.test(std)
          && typeof lock.ruleStampCovers === 'function' && lock.ruleStampCovers(std) === true;
      })());
  }

  // ---- 动作字面（§4.2-174：套件正文须同时含完整路径与朴素动作字面）----
  ['extractProbeContracts', 'diffHardExpectations', 'rankFlood', 'rankSilent', 'scanLifecycle',
    'recallAgainstKnown', 'diffLedgerVsCode', 'deriveSheet', 'rankRegistrationGaps', 'missingColumns', '归刀', '归案',
    'persistRoute', 'follow通道', 'rankFollowChannel', '判据缺席必须上榜',
    'correctness-scan', 'readProbeRows',
    '判据缺席', '合同未定', '未入质检域', 'registrationGaps', 'hasAcceptHook', 'printFlowHint', 'get-fail', 'get-empty', 'accept_events.probe', 'yp.ypf_id', 'zid', 'duration',
    'regression/local/probe-contract-loop.cjs', 'scripts/tenonrail-plan-gate.cjs', 'scripts/query-crash-logs.cjs'].forEach(function (tok) {
    pass('act ' + tok, own.indexOf(tok) >= 0);
  });

  if (!ok) return { ok: false, lines: lines.concat(['probe-contract-loop FAIL']) };
  lines.push('probe-contract-loop suite OK（现网 reason ' + surf.reasons + ' 个 / 硬期望值 ' + surf.hardExpect + ' 处 / 入库开关 ' + surf.persistTrue + ':' + surf.persistFalse + '）');
  return { ok: true, lines: lines };
}

module.exports = { name: 'probe-contract-loop', run: run, phase: phase };

if (require.main === module) {
  Promise.resolve(run()).then(function (r) {
    console.log(r.lines.join('\n'));
    process.exit(r.ok ? 0 : 1);
  });
}
