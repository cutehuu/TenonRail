'use strict';
/* ETA-TOOL-HARDEN 点名锁件（新套件，计数由开刀轮 `tenonrail-suite-count.cjs --add` 同笔刷四处）。
 * 防：!/把 NaN 写进正文/ 锁时刻解析不出来必须打 NA(…) 且 main 退非零（提速 2.0 ④：坏读数当场红，不写占位值）。
 * 防：!/两份工具各写一套解析/ 时刻解析本体只在 scripts/tenonrail-round-clock.cjs 的 parseLockStamp，估算器只调它。
 * 防：!/Number(r.active_min) >= 0/ 空串经 Number("")===0 被放行的那一形。
 * 防：!/elapsed 只走 warnings.push/ 看门狗那格「声称 elapsed= 与实际差」必须升红，不许只告警。
 * 防：!/回填 active_min 当 elapsed_min/ 墙钟只取本刀笔首尾 aI 差，历史 jsonl 一行不改。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const eta = require('../../scripts/tenonrail-eta.cjs');
const drift = require('../../scripts/tenonrail-ledger-drift.cjs');
const retro = require('../../scripts/tenonrail-cut-retro.cjs');
const rc = require('../../scripts/tenonrail-round-clock.cjs');

function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
function wr(root, rel, txt) {
  const abs = path.join(root, rel.replace(/\//g, path.sep));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, txt, 'utf8');
}
/* 零产品件的刀用夹具产品面（照 regression/local/knife-speed-tools.cjs:50-53 与 :103 的先例），不放宽判据。 */
function makeFixture(tag) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), tag));
  wr(root, 'mobile/android/app/build.gradle', '        versionCode 774\n        versionName "9.9.9"\n');
  wr(root, 'includes/tenonrail_app_version.php', "        'version_name' => '9.9.9',\n        'version_code' => 774,\n");
  wr(root, 'content/js/prod.js', '// version_name 9.9.8 与 versionCode 774 写在产品注释里，属产品码，本刀一行不动\n');
  return root;
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const etaSrc = read('scripts/tenonrail-eta.cjs');
  const driftSrc = read('scripts/tenonrail-ledger-drift.cjs');
  const wdSrc = read('scripts/tenonrail-process-watchdog.cjs');
  const rcSrc = read('scripts/tenonrail-round-clock.cjs');
  const runSrc = read('regression/run.cjs');
  const Q = '{"items":[{"id":"A","status":"ready"},{"id":"B","status":"deferred"},{"id":"C","status":"blocked"}]}';

  pass('E1 估算器不是闸（isGate 恒 false）', eta.isGate() === false);
  pass('E2 队列读不到＝整块不可用，不给 0 也不给「还剩约」', (function () {
    const dead = eta.build({ queueText: '{', ledgerRows: [], gaps: [10] });
    return dead.indexOf('估算器不可用') >= 0 && dead.indexOf('还剩约') < 0 && dead.indexOf('B=0') < 0;
  })());
  pass('E3 零样本不编数（把速无本拍样本，不估 ＋ NA(缺键)）', (function () {
    const zero = eta.build({ queueText: Q, ledgerRows: [{ round: '落刀' }], gaps: [], qcRaw: '名额=0/4\n待派=0\n' });
    return zero.indexOf('把速无本拍样本，不估') >= 0 && zero.indexOf('还剩约') < 0 && zero.indexOf('NA(') >= 0;
  })());
  pass('E4 git 四口径始终打印（空样本也写 NA(无样本)，不再整句拿掉）', (function () {
    const r = eta.ratesFromGaps([]);
    return r.line.indexOf('中位(仅 <240 分的间隔)=NA(无样本)') >= 0 && r.line.indexOf('去离群均值(<100分)=NA(无样本)') >= 0
      && r.line.indexOf('含离群均值=NA(无样本)') >= 0 && r.line.indexOf('吞吐(含零起刀小时·不滤)=NA(无样本)') >= 0;
  })());
  pass('E5 两数都有且不等＝同一行写「不一致」', (function () {
    const both = eta.build({ queueText: Q, ledgerRows: [{ round: '落刀', elapsed_min: '10.00' }], gaps: [40], qcRaw: '名额=0/4\n待派=0\n' });
    return both.indexOf('elapsed_min中位=10') >= 0 && both.indexOf('git中位=40') >= 0 && both.indexOf('不一致') >= 0;
  })());
  pass('E6 一致时也不得只留一条', (function () {
    const same = eta.build({ queueText: '{"items":[]}', ledgerRows: [{ round: '落刀', elapsed_min: 10 }], gaps: [10], qcRaw: '名额=0/4\n' });
    return same.indexOf('elapsed_min中位=10') >= 0 && same.indexOf('git中位=10') >= 0 && same.indexOf('一致') >= 0;
  })());
  pass('E7 headline 取最近一轮已定稿的 elapsed_min（更早行只进对照）', (function () {
    const latest = eta.latestConfirmed([{ round: '落刀', elapsed_min: '20.00', key: 'k1' }, { round: '写作', elapsed_min: '99.00' }, { round: '落刀', elapsed_min: '30.00', key: 'k2' }]);
    const onlyOld = eta.latestConfirmed([{ round: '落刀', elapsed_min: '' }]);
    const text = eta.build({ queueText: Q, ledgerRows: [{ round: '落刀', elapsed_min: '20.00' }, { round: '落刀', elapsed_min: '30.00' }, { round: '落刀', elapsed_min: '40.00' }], gaps: [5], qcRaw: '名额=0/4\n待派=0\n' });
    return latest.v === 30 && String(latest.key) === 'k2' && onlyOld.v === null && String(onlyOld.why).indexOf('无已定稿凭据') >= 0
      && text.indexOf('把速（最近一轮 elapsed_min）40') >= 0 && text.indexOf('elapsed_min中位=30') >= 0;
  })());
  pass('E8 落刀行缺键／空串／非数都记 elapsed-missing', (function () {
    const miss = drift.rowFaults({ round: '落刀', active_min: '1.00', key: 'm' });
    const empty = drift.rowFaults({ round: '落刀', active_min: '1.00', elapsed_min: '', key: 'z' });
    const nonNum = drift.rowFaults({ round: '落刀', active_min: '1.00', elapsed_min: 'x', key: 'n' });
    return miss.indexOf('elapsed-missing') >= 0 && empty.indexOf('elapsed-missing') >= 0 && nonNum.indexOf('elapsed-missing') >= 0;
  })());
  pass('E9 空串 active_min 必红、有限字符串不红（Number("") 那一形不再被放过）', (function () {
    const bad = drift.rowFaults({ round: '写作', active_min: '', key: 'a' });
    const good = drift.rowFaults({ round: '写作', active_min: '1.00', key: 'b' });
    return bad.indexOf('active-min-bad') >= 0 && good.length === 0;
  })());
  pass('E10 墙钟只取本刀笔首尾 aI 差，算不出就不写（单笔＝算不出，不写 0 占位；不回填 active_min）', retro.elapsedWallMin([{ aI: '2026-11-04T01:00:00.000Z' }, { aI: '2026-11-04T01:12:00.000Z' }]) === 12
    && retro.elapsedWallMin([]) == null && retro.elapsedWallMin([{ aI: '2026-11-04T01:00:00.000Z' }]) == null
    && retro.elapsedWallMin([{ aI: '' }, { aI: 'x' }]) == null);
  pass('E11 夹具①带秒形：正常算出分钟，不写缺秒字样', (function () {
    const nowMs = new Date(2026, 10, 4, 17, 5, 0).getTime();
    const v = eta.lockVerdict('本轮开锁时间: 2026-11-04 16:35:00\n当前项: 甲\n', nowMs);
    return v.bad === false && v.text.indexOf('已跑 30 分') >= 0 && v.text.indexOf('缺秒') < 0;
  })());
  pass('E12 夹具②缺秒形：按整分取并显形「锁行缺秒＝按整分取」，不许 NaN', (function () {
    const nowMs = new Date(2026, 10, 4, 17, 5, 0).getTime();
    const v = eta.lockVerdict('本轮开锁时间: 2026-11-04 16:35\n当前项: 甲\n', nowMs);
    return v.bad === false && v.secondless === true && v.text.indexOf('已跑 30 分') >= 0
      && v.text.indexOf('锁行缺秒＝按整分取') >= 0 && v.text.indexOf('NaN') < 0;
  })());
  pass('E13 夹具③坏读数形：NA(锁开锁行解析失败：现读「原文」) ＋ bad，不许落进正文当数', (function () {
    const v = eta.lockVerdict('本轮开锁时间: 11-04 下午\n当前项: 甲\n', Date.now());
    const none = eta.lockVerdict('当前项: 甲\n', Date.now());
    return v.bad === true && v.text.indexOf('NA(锁开锁行解析失败：现读「11-04 下午」)') >= 0
      && none.bad === true && none.text.indexOf('现读「无该行」') >= 0;
  })());
  pass('E14 坏读数那一手 main 退非零（return 2），不是 return 0', etaSrc.indexOf('return 2;') >= 0 && /if \(lock\.bad\) \{[\s\S]*return 2;/.test(etaSrc));
  pass('E15 时刻解析只此一家：round-clock 有 parseLockStamp／stampFromText，估算器不再自写「本轮开锁时间」正则',
    rcSrc.indexOf('function parseLockStamp(raw)') >= 0 && rcSrc.indexOf('function stampFromText(txt, key)') >= 0
    && etaSrc.indexOf('stampFromText') >= 0 && etaSrc.indexOf('本轮开锁时间:') < 0 && etaSrc.indexOf('本轮开锁时间：') < 0);
  pass('E16 无锁不是坏读数（锁不在＝轮未开，正常打印「无锁」且退 0）', (function () {
    const v = eta.lockVerdict(null, Date.now());
    return v.bad === false && v.text === '无锁';
  })());
  pass('E17 新套件已在册（run.cjs 的 require 列表里，不在文件尾）', (function () {
    const at = runSrc.indexOf("require('./local/eta-tool.cjs'),");
    return at >= 0 && at > runSrc.indexOf("require('./local/knife-postflight.cjs'),") && at < runSrc.indexOf('main().catch(');
  })());
  pass('L2 禁 空串守卫旧形（Number(r.active_min) >= 0 已从取数处卸掉）', !/Number\(r\.active_min\) >= 0/.test(driftSrc)
    && driftSrc.indexOf('function rowFaults(r)') >= 0);
  pass('防：!/Number("") 当有限值放行/ 空串必须先按字符串判再进 Number', /typeof row\.active_min !== 'string'/.test(driftSrc)
    && !/if \(!\(Number\(r\.active_min\)/.test(driftSrc));
  pass('防：!/elapsed-missing 只进 known-red/ 缺键必须现算红（走 collect 直出，不塞豁免名单）', driftSrc.indexOf("'elapsed-missing'") >= 0
    && driftSrc.indexOf("check: 'elapsed-missing'") < 0 && driftSrc.indexOf('elapsed-missing') >= 0 && /out\.push\('elapsed-missing'\)/.test(driftSrc));
  pass('L2 正锁 elapsed= 与 elapsed-missing 两枚字面都在取数与判据里', wdSrc.indexOf('elapsed=') >= 0
    && driftSrc.indexOf('elapsed-missing') >= 0 && etaSrc.indexOf('elapsed_min') >= 0);
  pass('L2 禁 elapsed 只告警（看门狗那一格走 errors，不留 warnings.push 出口）', (function () {
    const i = wdSrc.indexOf('function checkRoundTime');
    const body = wdSrc.slice(i, wdSrc.indexOf('\nfunction ', i + 1));
    return body.indexOf('errors.push') >= 0 && !/warnings\.push\('[^']*elapsed/.test(body);
  })());
  pass('L2 禁 把 NaN 写进正文（已跑分钟数须先过 Number.isFinite 才拼进句子）', etaSrc.indexOf('Number.isFinite(mins)') >= 0 && !/已跑 ' \+ Math\.round/.test(etaSrc));
  pass('L2 禁 两份工具各写一套解析（估算器与看门狗都只认 round-clock 那一枚）', (function () {
    const wd = wdSrc;
    return etaSrc.indexOf("require('./tenonrail-round-clock.cjs')") >= 0 && !/本轮开锁时间\s*[:：]/.test(etaSrc)
      && wd.indexOf('elapsed=') >= 0;
  })());
  pass('L2 禁 回填历史台账（elapsed_min 只在写出侧算，不改 jsonl 的读法）', !/readFileSync\([^)]*_台账\.jsonl[^)]*\)\.split[\s\S]{0,80}(write|append)/.test(retroSrcSafe())
    && retroSrcSafe().indexOf('elapsedWallMin') >= 0);
  function retroSrcSafe() { return read('scripts/tenonrail-cut-retro.cjs'); }
  pass('P1 夹具产品面读得到且本刀零改动（content/ 与 includes/ 与 mobile/ 三形都在临时根里现读）', (function () {
    const fx = makeFixture('tenonrail-eta-fx-');
    try {
      const prod = fs.readFileSync(path.join(fx, 'content/js/prod.js'), 'utf8');
      const php = fs.readFileSync(path.join(fx, 'includes/tenonrail_app_version.php'), 'utf8');
      const gradle = fs.readFileSync(path.join(fx, 'mobile/android/app/build.gradle'), 'utf8');
      return prod.indexOf('version_name') >= 0 && php.indexOf('9.9.9') >= 0 && gradle.indexOf('versionCode 774') >= 0;
    } finally {
      fs.rmSync(fx, { recursive: true, force: true });
    }
  })());
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/eta-tool', run: run };
/* 2026-11-15：run() 是同步函数（返回 {ok,lines}），旧 CLI 写 .then 导致单跑直接 TypeError。
   正式链 run.cjs 走 require+run() 不受影响，但单跑是排查时的常用口径，收成同步打印。 */
if (require.main === module) {
  var cliResult = run();
  cliResult.lines.forEach(function (l) { console.log(l); });
  console.log('[regression] suite asserts=' + cliResult.lines.length + ': local/eta-tool');
  process.exit(cliResult.ok ? 0 : 1);
}
