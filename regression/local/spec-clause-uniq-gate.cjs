'use strict';

/**
 * spec-clause-uniq-gate · 预写闸（未开刀态）
 *
 * 这把刀锁两个现网错走法，未开刀态直跑必须绿（`require(...).run().ok === true`）：
 *   ① 规范 §4.2 表存在重号（当轮实测 144／179／180／673 各两行）；
 *      673 撞号：行 678「把闸绿当成方案完美」四维条（git blame 2026-10-20，且是
 *      scripts/lib/tenonrail-plan-perfection.cjs / scripts/tenonrail-plan-gate.cjs:222 /
 *      regression/local/ship-spec-lock.cjs:846 / docs/鲁班锁-方案审核标准.md:315
 *      四处活闸的锁号）；行 679「取数的流不属取证面」（git blame 2026-10-19，
 *      引用面只在 docs/wip 夹具与 docs/历史方案 归档 + regression/local/ota-loaded-evidence.cjs:50）。
 *      保留四维条占 673，换号取数的流。
 *   ② 条文正文钉死他窗可变坐标：规范 §4.2-668 那行把 `poetry-lyric-break.cjs:125/:134`
 *      钉进正文，这对恒真两天内已漂到 :149/158→:184/193→:195/204；另有
 *      docs/历史方案/鲁班锁-原生层静态持有清理与APK版号实施方案.md 的
 *      versionCode 657/662（现网 build.gradle:10 已 663，由 plan-impl-audit 的归档壳号
 *      豁免已免检，本闸不复制那一份豁免判定去改那把刀）。
 *
 * 判据真 require 现网 lib：重号扫描复用 scripts/lib/tenonrail-plan-rows.cjs 的取号器
 * if (seen[n]) fails.push('已拍板编号重复：' + n
 * （§4.2-634 孪生面规矩：不另写一份行首数字正则），读文件复用
 * scripts/lib/tenonrail-docs-rel.cjs 的按归档回退读法（不在本件里硬拼中文路径 fs 读）。
 *
 * 本闸未注册进 regression/run.cjs；未注册期间的强制面写进方案 §变更日志。
 * 反锁用「非」正则判定，模式吃未归一真读字节（含反斜杠点号），只锁结构性字面。
 */

const fs = require('fs');
const path = require('path');

const { repoRoot } = require('../lib/repo-root.cjs');
const { readDocsMd } = require('../../scripts/lib/tenonrail-docs-rel.cjs');
const { rowNums } = require('../../scripts/lib/tenonrail-plan-rows.cjs');

const SPEC_REL = 'docs/鲁班锁-实施方案标准规范.md';
const PERF_REL = 'scripts/lib/tenonrail-plan-perfection.cjs';
// 号唯一性判据拟号、可变坐标判据拟号（§6 第 12 步：落刀当轮现查实测最大号＋1 起编，被占顺位后移）。
const OWN_REL = 'regression/local/spec-clause-uniq-gate.cjs';

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  const root = repoRoot();
  // 真读现网字节（取数面非空先证明；§4.2-668/673 取证面同口径）
  const spec = readDocsMd(SPEC_REL, root);
  const perf = fs.existsSync(path.join(root, PERF_REL.replace(/\//g, path.sep)))
    ? fs.readFileSync(path.join(root, PERF_REL.replace(/\//g, path.sep)), 'utf8') : '';
  const own = fs.readFileSync(path.join(root, OWN_REL.replace(/\//g, path.sep)), 'utf8');

  if (spec.length < 20000) {
    // 取数面为空即红，禁止把「读不到」当「没有重号」（§4.2-673 假干净同族）
    return { ok: false, lines: lines.concat(['[FAIL] 规范字节取数面为空（读不到不是没有重号）', 'spec-clause-uniq-gate FAIL']) };
  }

  // ---- ① 号唯一性：重号仍在＝现网错走法（未开刀态绿）----
  const nums = rowNums(spec); // 复用 §4.2-135 的取号器，不复制判定
  const seen = {};
  const dupGroups = [];
  nums.forEach(function (n) {
    if (seen[n] === 1) dupGroups.push(n);
    seen[n] = (seen[n] || 0) + 1;
  });
  const uniqDups = dupGroups.slice().sort(function (a, b) { return a - b; });
  const countOf = function (n) { return nums.filter(function (x) { return x === n; }).length; };

  // 当轮复算须与 `grep -oE '^\| [0-9]{2,3} \|' … | tr -d '| ' | sort | uniq -d` 同集
  pass('现网 §4.2 重号仍在：144/179/180/673 各 ≥2 行（未开刀态＝重号未清）',
    uniqDups.join(',') === '144,179,180,673');
  pass('现网 §4.2-673 是两行（四维条＋取数的流）——换号目标＝取数的流',
    countOf(673) === 2);
  // 保留侧证据：四维条住在活闸里，673 不许动
  pass('四维条 tenonrail-plan-perfection 仍锁 §4.2-673（保留给「把闸绿当成方案完美」）',
    /§4\.2-673/.test(perf) && /把闸绿当成方案完美|方案完美标准/.test(spec));

  // ---- ② 可变坐标：条文正文钉死他窗坐标＝现网错走法（未开刀态绿）----
  pass('规范 §4.2-668 正文仍钉 poetry-lyric-break.cjs:125（他窗可变坐标）',
    /poetry-lyric-break\.cjs:125/.test(spec));

  // ---- 反锁（L2，`!/…/` 吃真读未归一字节）：判据仍会红，没被削成恒绿 ----
  pass('L2 反向：号唯一性判据尚未进 §4.2（进则须撤本预写锁，现网仍缺＝未开刀）',
    !/§4\.2-\d+ \| \*\*条文号唯一/.test(spec));
  pass('L2 反向：可变坐标判据尚未进 §4.2（现网仍缺＝未开刀）',
    !/§4\.2-\d+ \| \*\*可变坐标/.test(spec));
  pass('L2 反向：四维活闸 tenonrail-plan-perfection 未被改指新号（错走法＝为放行动活闸锁号 §4.2-503）',
    !/§4\.2-6(8[7-9]|9[0-9])/.test(perf));
  pass('L2 反向：归档壳号豁免由 plan-impl-audit 那把刀持有，本闸不复制第二份豁免判定（§4.2-634 孪生面）',
    !/require\([^)]*plan-impl-audit/.test(own));

  // ---- 结构：本闸自身不得有自证恒真桩 / 硬拼中文路径读 / 越界改号 ----
  pass('结构：本闸无恒真桩（第二参不得写成或恒真），真读现网字节判定',
    !/[|][|]\s*true/.test(own) && !/readFileSync\([^)]*标准规范/.test(own));
  pass('结构：重号扫描走 rowNums 现算，不写死「数死四个号」的恒绿阈值',
    /rowNums\(spec\)/.test(own) && !/dupGroups\.length === 4/.test(own));

  if (!ok) return { ok: false, lines: lines.concat(['spec-clause-uniq-gate FAIL']) };
  lines.push('spec-clause-uniq-gate OK（未开刀态锁现网错走法；实测重号 ' + uniqDups.join('/')
    + '、673 ' + countOf(673) + ' 行、poetry:125 钉死 ' + (/poetry-lyric-break\.cjs:125/.test(spec) ? '在' : '无') + '）');
  return { ok: true, lines: lines };
}

module.exports = { name: 'local/spec-clause-uniq-gate', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
