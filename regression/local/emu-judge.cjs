'use strict';
/* L2 模拟器自判 禁止热更后自动跑
   活路标改 docs/鲁班锁-改码规范.md 模拟器自判
   活路标改 .cursor/rules/emu-judge.mdc 模拟器： */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(repoRoot(), rel.replace(/\//g, path.sep)), 'utf8');
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const spec = read('docs/鲁班锁-改码规范.md');
  const std = read('docs/鲁班锁-实施方案标准规范.md');
  const rule = read('.cursor/rules/emu-judge.mdc');
  const desk = read('.cursor/rules/desk-check-after-change.mdc');
  const ship = read('.cursor/rules/deploy-after-changes.mdc');
  const orch = read('scripts/deploy-orchestrator.cjs');
  pass('改码规范有模拟器自判', /## 7\. 模拟器自判/.test(spec) && /同一套 JS/.test(spec)
    && /Java \/ Manifest/.test(spec) && /禁止热更脚本结束后自动跑模拟器/.test(spec));
  pass('改码规范有写方案到金路径', /## 8\. 写方案到金路径/.test(spec)
    && /目录冻结：/.test(spec) && /对上解压号再测/.test(spec)
    && /开工前/.test(spec) && /function checkFlowDir/.test(read('scripts/tenonrail-plan-gate.cjs')));
  pass('改码规范有冻结合同和合同测试', /## 5\. 冻结合同/.test(spec) && /## 6\. 合同测试/.test(spec)
    && /禁止另开 Jest/.test(spec));
  pass('回人必须模拟器', /「模拟器：」/.test(spec) && /模拟器：/.test(rule)
    && /模拟器：/.test(desk) && /模拟器：/.test(ship));
  pass('规范 391', /改码流程没有模拟器自判/.test(std));
  pass('热更管线不跑模拟器', !/emulator/.test(orch) && !/adb /.test(orch)
    && /ota_fast:/.test(orch));
  pass('规则禁止热更后自动跑', /禁止挂在/.test(rule) && /ota-only/.test(rule));
  const daily = read('scripts/tenonrail-emu-daily.cjs');
  const cdp = read('scripts/tenonrail-emu-cdp.cjs');
  pass('日常模拟器脚本对上解压号再测', /native-ota-manifest\.php/.test(cdp)
    && /#mini-playlist/.test(daily)
    && /full-btn-next/.test(daily)
    && /data-action="random"/.test(daily)
    && /is-active/.test(daily)
    && /SdyPlaylistRowInView/.test(daily)
    && /random-pick-close/.test(daily)
    && /home-foryou-row/.test(daily)
    && /#home-work-grid/.test(daily)
    && /discover-rank-pager/.test(daily)
    && /SdyPlayDirectFetch/.test(daily)
    && /SdyHomeForYouPress/.test(daily)
    && /SdyMissWait/.test(daily)
    && /SdyPlaylistSheetKeep/.test(daily)
    && /scrollLeft/.test(daily)
    && /TenonRailCrashLog\.accept/.test(daily)
    && /emu\.daily\./.test(daily)
    && /TenonRailCrashLog\.flush/.test(daily)
    && !/1791086776/.test(daily + cdp));
  pass('日常模拟器会点设置里刷新', /btn-check-update/.test(cdp)
    && /data-tenonrail-ota-reload/.test(cdp)
    && /btn-profile-settings/.test(cdp)
    && /tenonrail-ota\\\/current/.test(cdp));
  pass('日常脚本不挂热更管线', !/tenonrail-emu-daily/.test(orch) && !/tenonrail-emu-cdp/.test(orch)
    && !/tenonrail-emu-boot/.test(orch) && !/tenonrail-emu-apk/.test(orch));
  const boot = read('scripts/tenonrail-emu-boot.cjs');
  const apk = read('scripts/tenonrail-emu-apk.cjs');
  pass('基础脚本会点检查更新并装壳', /tenonrail-emu-cdp/.test(boot)
    && /tenonrail-apk-required-ok/.test(apk)
    && /adb install/.test(apk)
    && /tenonrail\.apk/.test(apk)
    && /ensureReady/.test(boot));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'emu-judge', run };
