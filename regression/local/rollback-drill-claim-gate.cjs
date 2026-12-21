const { baseFor } = require('../lib/product-root.cjs');
'use strict';

/**
 * regression/local/rollback-drill-claim-gate.cjs
 * 活路动作名：rollbackDrillClaimGate
 * 闸面刀「回滚演练结果与跨窗认领入闸」的预写锁件。
 * 方案：docs/鲁班锁-回滚演练与跨窗认领入闸实施方案.md（状态：未开刀）。
 *
 * 防：!/function checkRollbackDrill\s*\(/　防：!/checkCrossWindowClaim[\s\S]{0,220}fs\.existsSync/　防：!/require\('\.\/local\/rollback-drill-claim-gate\.cjs'\)\./
 *   （§4.2-119C/119D：裸形只登记在本注释与 §方案 禁止项清单；跑起来用的是下面 pass 里对真字节的正则形态，中文与裸标识不算反锁）
 * 正锁字面：checkPlanAssembly / checkHardAnchor / checkChain / checkCrossWindowClaim / 逻辑链文件不存在 / git revert / runbook / needsMountedChecks
 *
 * 状态位：开刀当天只把 OPENED 从 false 翻成 true，下面每条断言一字不改（§4.2-666 不钉行号）。
 * 判据一律转调现网 lib（`scripts/lib/tenonrail-plan-assembly.cjs`、`scripts/lib/tenonrail-plan-hard-anchor.cjs`、
 * `scripts/lib/tenonrail-plan-chain.cjs`），本件不写第二份判定（§4.2-634）。
 * vm 是主反锁：布尔全部由 fs.readFileSync 读到的真字节与现网 lib 的真返回值算出；`!/` 只锁固定形态，不替代 vm。
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const OPENED = false;
const ROOT = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8');
}

const assemblyLib = require('../../scripts/lib/tenonrail-plan-assembly.cjs');
const hardAnchorLib = require('../../scripts/lib/tenonrail-plan-hard-anchor.cjs');
const chainLib = require('../../scripts/lib/tenonrail-plan-chain.cjs');

const REL_ASSEMBLY = 'scripts/lib/tenonrail-plan-assembly.cjs';
const REL_ANCHOR = 'scripts/lib/tenonrail-plan-hard-anchor.cjs';
const REL_CHAIN = 'scripts/lib/tenonrail-plan-chain.cjs';
const REL_GATE = 'scripts/tenonrail-plan-gate.cjs';
const REL_RUN = 'regression/run.cjs';

// ── 夹具：全部是内存里的字符串，不落盘、不读产品码、不造舞台 ──────────────────
// 每条都自带 hitsProductKnife 需要的三件套（允许改产品 + content/js/ + 精确实现|活路）。

// 上一版判「拦得合理」的错形：写了 `回滚：` 却没有恢复态（§4.2-528 :40 枝）。
// §4.2-363 反向验证——本刀收紧后它必须仍红，禁止只把闸放到本轮代码能过。
const FIX_OLD_BAD_ROLLBACK = [
  '文档版本：2026-10-09ap',
  '预修改：启动',
  '允许改产品',
  '## 精确实现',
  'content/js/tenonrailLoadCut.js',
  '## 活路',
  '## 本刀产品文件清单',
  '## 本刀闸/规范文件清单',
  '开刀顺序：1→2→3',
  '1. 先改 a',
  '2. 再改 b',
  '3. 再测 c',
  '回滚：改回原样',
].join('\n');

// 回滚写了 git 锚、却没有「演练结果」三态列（本刀要新增的那一面对象）。
const FIX_NO_DRILL_COLUMN = [
  '文档版本：2026-10-21a',
  '预修改：启动',
  '允许改产品',
  '## 精确实现',
  'content/js/a.js',
  'content/js/b.js',
  'content/js/c.js',
  '## 活路',
  '## 本刀产品文件清单',
  '## 本刀闸/规范文件清单',
  '开刀顺序',
  '1. 改主查询',
  '2. 删循环',
  '3. 跑套件',
  '## 回滚与旧壳',
  '| 步 | 回滚动作 | 回读硬锚 |',
  '|---|---|---|',
  '| 1 | 撤新增列 | `git revert` 开刀前 SHA |',
  '发版通道：`deploy:ota-only`',
].join('\n');

// 三态齐、发版刀带 runbook 反引号路径与告警落点（正控：开刀后仍须绿）。
const FIX_DRILL_OK = [
  '文档版本：2026-10-21a',
  '预修改：启动',
  '允许改产品',
  '## 精确实现',
  'content/js/a.js',
  'content/js/b.js',
  'content/js/c.js',
  '## 活路',
  '## 本刀产品文件清单',
  '## 本刀闸/规范文件清单',
  '开刀顺序',
  '1. 改主查询',
  '2. 删循环',
  '3. 跑套件',
  '## 回滚与旧壳',
  '| 步 | 回滚动作 | 回读硬锚 | 演练结果 |',
  '|---|---|---|---|',
  '| 1 | 撤新增列 | `git revert` 开刀前 SHA | 通过（回读锚：rg -c 于 content/js/a.js 数差＝1） |',
  '| 2 | 撤循环 | `git checkout` 开刀前 SHA | 失败（处置：退回重设计／降级发布／主人裁） |',
  '发版通道：`deploy:ota-only`',
  'runbook：`docs/鲁班锁-部署手册.md` 走 OTA 那节；告警落点＝发版后逐端点读号',
].join('\n');

// 纯闸刀：无产品码、不发版 ⇒ 发版面写「不适用」三字（§4.2-528 同一判据面的另一枝）。
const FIX_PURE_GATEKnife = [
  '文档版本：2026-10-21a',
  '预修改：启动',
  '允许改产品',
  '## 精确实现',
  'content/js/a.js',
  'content/js/b.js',
  'content/js/c.js',
  '## 活路',
  '本刀产品文件清单：无（纯闸刀）',
  '## 本刀闸/规范文件清单',
  '开刀顺序',
  '1. 扩判据',
  '2. 抬挂口',
  '3. 跑冲击量',
  '## 回滚与旧壳',
  '| 步 | 回滚动作 | 回读硬锚 | 演练结果 |',
  '|---|---|---|---|',
  '| 1 | 撤新增枝 | `git revert` 开刀前 SHA | 未演练（结构性，不得开刀） |',
  '发版通道：不适用（纯闸刀，0 产品码、不发版）',
].join('\n');

// 版本门不追溯：文档版本低于本刀起编号的旧稿不得因新增那一面变红。
const FIX_LEGACY_VERSION = FIX_NO_DRILL_COLUMN.replace('文档版本：2026-10-21a', '文档版本：2026-10-18');

// 认领面：§7.1 跨窗认领表既不在、也没写「不适用」三字的稿。
const FIX_NO_CLAIM = [
  '文档版本：2026-10-21a',
  '预修改：启动',
  '允许改产品',
  'content/js/a.js',
  '## 开工前查漏',
  '闸面冲击量已跑。',
].join('\n');

// 认领面：有表的稿。
const FIX_WITH_CLAIM = [
  '文档版本：2026-10-21a',
  '预修改：启动',
  '允许改产品',
  'content/js/a.js',
  '## 跨窗认领与冲击量',
  '| 交叠对象 | 态 | 归谁 | 卡住升级给谁 |',
  '|---|---|---|---|',
  '| `regression/run.cjs` | 已入库（他窗笔 f1172e2a） | 他窗（不代笔） | 主人 |',
].join('\n');

// 认领面：写明「不适用」三字的稿。
const FIX_CLAIM_NA = [
  '文档版本：2026-10-21a',
  '预修改：启动',
  '允许改产品',
  'content/js/a.js',
  '## 跨窗认领与冲击量',
  '本刀无跨窗交叠：不适用。',
].join('\n');

function rollbackDrillClaimGate(bytes) {
  const oldBad = assemblyLib.checkPlanAssembly(FIX_OLD_BAD_ROLLBACK);
  const noDrill = assemblyLib.checkPlanAssembly(FIX_NO_DRILL_COLUMN);
  const drillOk = assemblyLib.checkPlanAssembly(FIX_DRILL_OK);
  const pureGate = assemblyLib.checkPlanAssembly(FIX_PURE_GATEKnife);
  const legacy = assemblyLib.checkPlanAssembly(FIX_LEGACY_VERSION);
  const anchorNoGit = hardAnchorLib.checkHardAnchor(
    '文档版本：2026-10-09aq\n预修改：启动\n允许改产品\ncontent/js/a.js\n## 精确实现\n## 活路\n回滚：去掉字面再手工补\n'
  );
  const claimFn = chainLib.checkCrossWindowClaim;
  const hasClaimFace = typeof claimFn === 'function';
  const claimRed = hasClaimFace ? claimFn(FIX_NO_CLAIM).length > 0 : false;
  const claimGreen = hasClaimFace ? claimFn(FIX_WITH_CLAIM).length === 0 : true;
  const claimNaGreen = hasClaimFace ? claimFn(FIX_CLAIM_NA).length === 0 : true;
  return vm.runInNewContext(
    '({ oldBadRollback: oldBadRollback, noDrillColumnRed: noDrillColumnRed, drillOkGreen: drillOkGreen,' +
      ' pureGateNaGreen: pureGateNaGreen, legacyNotRetro: legacyNotRetro, anchorNoGit: anchorNoGit,' +
      ' claimFaceWired: claimFaceWired, claimRed: claimRed, claimGreen: claimGreen, claimNaGreen: claimNaGreen,' +
      ' existsSyncCopies: existsSyncCopies, secondJudge: secondJudge, gateEarlyExit: gateEarlyExit,' +
      ' earlyRegistered: earlyRegistered })',
    {
      oldBadRollback: oldBad.some(function (f) { return /回滚须写清恢复哪些文件到何态/.test(f); }),
      noDrillColumnRed: noDrill.some(function (f) { return /演练结果/.test(f); }),
      drillOkGreen: !noDrillColumnHas(drillOk),
      pureGateNaGreen: !noDrillColumnHas(pureGate),
      legacyNotRetro: !noDrillColumnHas(legacy),
      anchorNoGit: anchorNoGit.some(function (f) { return /回滚须含 git/.test(f); }),
      claimFaceWired: hasClaimFace,
      claimRed: claimRed,
      claimGreen: claimGreen,
      claimNaGreen: claimNaGreen,
      existsSyncCopies: (bytes[REL_CHAIN].match(/逻辑链文件不存在/g) || []).length,
      secondJudge: /function checkRollbackDrill\s*\(/.test(bytes[REL_ASSEMBLY] + bytes[REL_ANCHOR]),
      gateEarlyExit: /checkCrossWindowClaim[\s\S]{0,220}fs\.existsSync/.test(bytes[REL_GATE]),
      earlyRegistered: /require\('\.\/local\/rollback-drill-claim-gate\.cjs'\)\./.test(bytes[REL_RUN])
    }
  );
}


// 只认「演练结果」这一面的红，别把既有 528 其它面的红混进来算。
function noDrillColumnHas(list) {
  return (list || []).some(function (f) { return /演练结果/.test(f); });
}

function run() {
  const fails = [];
  function pass(name, ok) {
    if (!ok) fails.push(name);
  }
  const bytes = {};
  [REL_ASSEMBLY, REL_ANCHOR, REL_CHAIN, REL_GATE, REL_RUN].forEach(function (rel) {
    bytes[rel] = read(rel);
  });
  const got = rollbackDrillClaimGate(bytes);

  // ── 真反锁（对 fs.readFileSync 读到的真字节跑 !/）──────────────────────────
  // 1) §4.2-634：回滚演练的判定只准住现网那两处判据面，不许新造 checkRollbackDrill。
  pass('L2 禁第二份判定：assembly 体内不得长出 checkRollbackDrill 这个函数',
    !/function checkRollbackDrill\s*\(/.test(bytes[REL_ASSEMBLY]));
  pass('L2 禁第二份判定：hard-anchor 体内同样不得长出 checkRollbackDrill',
    !/function checkRollbackDrill\s*\(/.test(bytes[REL_ANCHOR]));
  // 2) 存在性判据不分叉：路径在不在只住 checkChain 那一份，认领面转调它（§4.2-634／§4.2-666）。
  pass('L2 存在性判据只住一份：逻辑链文件不存在 这句话在 chain 体内出现次数恒 1',
    got.existsSyncCopies === 1 && !/逻辑链文件不存在/.test(bytes[REL_ASSEMBLY] + bytes[REL_ANCHOR]));
  // 3) 转调点不得自带取证面：闸文件里把认领判据和 fs.existsSync 挨着写＝第二份存在性判定。
  pass('L2 转调点不带取证面：gate 里 checkCrossWindowClaim 附近不得再出现 fs.existsSync',
    !/checkCrossWindowClaim[\s\S]{0,220}fs\.existsSync/.test(bytes[REL_GATE]));
  // 4) 未注册期：本件不得提前挂进 run.cjs（注册属开刀面，本轮只写方案与预写件）。
  //    写法取 `!/…/ !== OPENED`：未开刀＝没有注册行 ⇒ 真，开刀＝有注册行 ⇒ 假，两态都真判；
  //    禁止写成 `OPENED || !/…/`（未开刀轮整条恒真＝给自己开白名单，§4.2-668 同一族）。
  pass('L2 注册行与状态位同笔：未开刀不得提前挂 run.cjs，开刀必须挂上',
    !/require\('\.\/local\/rollback-drill-claim-gate\.cjs'\)\./.test(bytes[REL_RUN]) !== OPENED);

  // ── §4.2-363 反向验证：上一版拦得合理的错形，新闸下仍红 ──────────────────────
  pass('L2 反向验证：回滚只写「回滚：改回原样」没有恢复态，改闸前后都必须红',
    got.oldBadRollback === true && !got.secondJudge);
  pass('L2 反向验证：回滚连 git 锚都没有，hard-anchor 那一面改闸前后都必须红',
    got.anchorNoGit === true);

  // ── 两态判据：未开刀＝新面没接线，开刀＝新面接上且旧错仍红 ───────────────────
  pass('L2 演练三态面在 assembly 里未接线（开刀翻面后本条必须变红，不许留成恒绿）',
    got.noDrillColumnRed === OPENED);
  pass('L2 认领面未接线（checkCrossWindowClaim 缺席＝未开刀）',
    got.claimFaceWired === OPENED);

  // ── 正控：写了三态列／纯闸刀写不适用／低版本旧稿，三种形态都不许被误伤 ────────
  pass('L2 正控：三态列齐且发版刀带 runbook 的稿不得因本面变红',
    got.drillOkGreen === true);
  pass('L2 正控：纯闸刀写「不适用」的稿不得因发版面变红',
    got.pureGateNaGreen === true && got.legacyNotRetro === true);
  pass('L2 版本门不追溯：低于本刀起编号的在途稿不得新增红',
    got.legacyNotRetro === true && got.claimGreen === true && got.claimNaGreen === true);

  // ── 接线后的行为锁：未接线时「不判」也必须显形，不许写成 !OPENED || … 的白名单 ──
  pass('L2 认领表缺失那条夹具：未接线时不红、接线后必须红（两态同一条判据）',
    got.claimRed === OPENED);
  pass('L2 认领表在／写不适用两形：无论接线与否都必须绿（不得把有表也判红）',
    got.claimGreen === true && got.claimNaGreen === true);
  pass('L2 现网 lib 仍可转调（导出名不许在开刀轮被换掉）',
    typeof assemblyLib.checkPlanAssembly === 'function' && typeof hardAnchorLib.checkHardAnchor === 'function');

  return { ok: fails.length === 0, fails: fails };
}

module.exports = {
  name: 'rollback-drill-claim-gate',
  run: run,
  rollbackDrillClaimGate: rollbackDrillClaimGate,
  OPENED: OPENED
};
