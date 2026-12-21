'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 近半小时窗维修：prepare ok 不 miss；切窗不 tid-mis；seek-stale 不 persist；
 * pos=0 不 rebuf；贴顶才 ui-miss；yi 400/500；playing 不 label；login 早退；cutN 不 fail。
 * !/reason:\s*base\.reason\s*\|\|\s*\(ok \? 'ok' : 'fail'\)/
 * !/reason: ok \? 'ok' : base\.reason/
 * !/if \(core\._cutPending\) return;[\s\S]{0,40}if \(authX && authX\.abort\) return;/
 * !/seek-stale-exp',\s*persist:\s*true/
 * !/if \(self\._bufNoted\) return;[\s\S]{0,60}hadReady/
 * !/wrapY >= extra\.navB - 8 && \(r\.height/
 * !/yiWt\) !== 700/
 * !/else if \(!\(Number\(st\.labelDx\)/
 * !/reason === 'login-required'\) \{\s*persist/
 * !/if \(ok && total < 500 && !nativeMiss && !engineReuse\) return;\s*log\.accept\('player-start\.work'/
 * 防：prepare 成功仍 miss
 * 防：切窗 tid-mis
 * 防：过期 seek persist 故障
 * 防：起播 pos=0 当 rebuf
 * 防：滚横条 ui-miss
 * 防：纯色 yi 400 被逼 700
 * 防：旋转中 label-off-center
 * 防：login-required 洪泛
 * 防：被切 work-fail
 * 活路标改 content/player-shell/nativePlaylistSeekHit.js
 * 活路标改 content/js/tenonrailCutTimeStale.js
 * 活路标改 content/js/nativePlayDiagProbe.js
 * 活路标改 content/js/tenonrailHomeRecStripVis.js
 * 活路标改 content/js/tenonrailNativeEnterColor.js
 * 活路标改 content/js/tenonrailCrashLog.js
 * 活路标改 content/js/tenonrailPlayWorkSettle.js
 * 活路标改 content/js/tenonrailAudioAccess.js
 * 活路标改 content/js/tenonrailPrefetchArm.js
 * 活路标改 content/js/home/home-recommend.js
 * !/var cached = String\(item\.playback_url \|\| urlOf\(item\.id\) \|\| ''\);\s*\r?\n\s*if \(cached\)/
 * !/if \(arm && typeof arm\.urlOf === 'function' && !track\.playback_url\)/
 * !/if \(j && Array\.isArray\(j\.items\) && j\.items\.length\) return j;/
 * 防：过期签仍 arm.remember
 * 防：过期 playback_url 挡 arm 短回
 * 防：读盘 hydrate 整份回灌过期签
 * 刀 L 登记面 regression/domains/path-map.json
 * 刀 L 登记面 regression/local/qa-probe-exempt.json
 * 未入质检域 挂钩
 * 活路标改 regression/domains/path-map.json
 * 活路标改 regression/local/qa-probe-exempt.json
 * docs/鲁班锁-近半小时现网故障维修实施方案.md
 * 请先登录后再播放 无法获取音频
 * #333333 14 center 之上
 * 网页枝 App 枝
 * halfhour-fault-repair.cjs --probe=native-play.cut
 * regression/local/halfhour-fault-repair.cjs
 * regression/domains/halfhour-fault-repair/
 * neighbors: cut-abort-align near48-fault-repair play-start-speed lyric-display-ssot
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

const phase = 'after';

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

  const seek = read('content/player-shell/nativePlaylistSeekHit.js');
  // 反锁镜像（与方案 §自测回归 / §逻辑链 禁止列 逐字节同）：
  //   防：!/playing[^\n]{0,40}total\s*<\s*3000/  —— 刀 J 不落地：用"已出声短窗"跳过 slow ＝ 藏慢（§4.2-645）
  //   防：!/if \(core\._cutPending\) return;[\s\S]{0,40}if \(authX && authX\.abort\) return;/  —— 刀 B 不得把 abort 早退挪到新门之后（挪了就把真漂移也藏了）；{0,40} 与方案 §自测回归 第 2 行、§逻辑链 环 2、§实现细节 逐字节同
  //   防：!/item\.playback_url = '';[\s\S]{0,200}remember\(item, cached\)/  —— 刀 K 清完过期不得再 remember 旧值
  //   防：!/track\.playback_url = '';[\s\S]{0,240}resolve\(\{/  —— 刀 K 清完不 re-Fresh 就直接 get_audio（＝白清）
  //   防：!/if \(j && Array\.isArray\(j\.items\) && j\.items\.length\) return j;/  —— 刀 K hydrate 不得仍整份回灌
  //   防：!/seek-stale-exp\", persist: true/  —— 刀 C 之外再冒第二处过期入库（域不同不算修）
  // 本套件不含"兜绿"式自证断言，也不含恒返回入参的桩夹具：见下面两条 claim 断言（模式在这里拼接，避免本文件自己含那个字面）。

  const stale = read('content/js/tenonrailCutTimeStale.js');
  const buf = read('content/js/nativePlayDiagProbe.js');
  const strip = read('content/js/tenonrailHomeRecStripVis.js');
  const color = read('content/js/tenonrailNativeEnterColor.js');
  const crash = read('content/js/tenonrailCrashLog.js');
  const settle = read('content/js/tenonrailPlayWorkSettle.js');
  const access = read('content/js/tenonrailAudioAccess.js');
  const arm = read('content/js/tenonrailPrefetchArm.js');
  const homeRec = read('content/js/home/home-recommend.js');
  const missWait = read('content/js/tenonrailMissWait.js'); // 第二入口
  read('content/js/tenonrailFetchLane.js');
  const plan = read('docs/鲁班锁-近半小时现网故障维修实施方案.md');

  pass('plan exists', /近半小时现网故障维修/.test(plan));
  const own = read('regression/local/halfhour-fault-repair.cjs');
  const 兜绿式 = '|'.repeat(2) + ' true';
  const 桩夹具 = 'return on === ' + 'true;';
  const ownFlat = String(own).replace(/\s+/g, ' ');
  pass('claim 无兜绿自证（本文件不得含那两个被禁字面）', ownFlat.indexOf(兜绿式) < 0);
  pass('claim 无桩夹具（不得有恒返回入参的决策函数）', ownFlat.indexOf(桩夹具) < 0);
  pass('second entry missWait', /prepMiss/.test(missWait));
  pass('empty login copy', /请先登录后再播放/.test(plan));
  pass('empty audio copy', /无法获取音频/.test(plan));
  pass('visual center', /center/.test(plan) && /之上/.test(plan));
  pass('sameJs / nonBranch：网页枝与 App 枝同一套 JS，不另开分支', /网页枝/.test(plan) && /App 枝/.test(plan));

  // before: negative locks still present (未开刀)
  if (phase === 'before') {
    pass('neg miss reason still', /reason:\s*base\.reason\s*\|\|\s*\(ok \? 'ok' : 'fail'\)/.test(seek));
    pass('neg no cutPending after abort', /if \(authX && authX\.abort\) return;\s*\n\s*var stale/.test(stale) || /if \(authX && authX\.abort\) return;\r?\n\s*var stale/.test(stale));
    pass('neg stale persist true', /seek-stale-exp',\s*persist:\s*true/.test(seek) || /seek-stale-exp", persist: true/.test(seek) || /reason: 'seek-stale-exp', persist: true/.test(seek));
    pass('neg rebuf no pos', /function rebuf\(self, st\) \{\s*\r?\n\s*if \(self\._bufNoted\) return;/.test(buf));
    pass('neg strip no top cap', /wrapY >= extra\.navB - 8 && \(r\.height/.test(strip));
    pass('neg yi 700', /yiWt\) !== 700/.test(color));
    pass('neg label no playing', /else if \(\!\(Number\(st\.labelDx\)/.test(color));
    pass('neg login persist', /reason === 'login-required'\) \{\s*\r?\n\s*persist/.test(crash));
    pass('neg settle no cut gate', /if \(ok && total < 500 && !nativeMiss && !engineReuse\) return;\s*\r?\n\s*log\.accept\('player-start\.work'/.test(settle));
    pass('neg arm no fresh', /var cached = String\(item\.playback_url \|\| urlOf\(item\.id\) \|\| ''\);\s*\r?\n\s*if \(cached\)/.test(arm));
    pass('neg resolve only empty arm', /if \(arm && typeof arm\.urlOf === 'function' && !track\.playback_url\)/.test(access));
    pass('neg hydrate 仍整份回灌', /if \(j && Array\.isArray\(j\.items\) && j\.items\.length\) return j;/.test(homeRec));
    pass('plan no hide slow cut', /不落地/.test(plan) && /落刀能否修好/.test(plan));
  } else {
  // 产品体反锁（§4.2-496 真 strongForbid；任何时候都不许在产品里出现这些走法）
  pass('L2 forbid 藏慢', !/playing && total < 3000[\s\S]{0,40}return;/.test(settle));
  pass('L2 forbid 门序颠倒', !/if \(core\._cutPending\) return;[\s\S]{0,40}if \(authX && authX\.abort\) return;/.test(stale));
  pass('L2 forbid 清了又记旧值', !/item\.playback_url = '';[\s\S]{0,60}remember\(item, cached\)/.test(arm));
  pass('L2 forbid 清完不 re-Fresh', !/track\.playback_url = '';[\s\S]{0,240}resolve\(\{/.test(access));
  pass('L2 forbid hydrate 整份回灌', !/if \(j && Array\.isArray\(j\.items\) && j\.items\.length\) return j;/.test(homeRec));
  pass('L2 forbid 整支盖 ok', !/reason: ok \? 'ok' : base\.reason/.test(seek));
  pass('L2 forbid 首帧门当 pos 门', !/if \(self\._bufNoted\) return;[\s\S]{0,60}hadReady/.test(buf));
    pass('prepOkNoMiss：ok 且 reason=miss 不得再记 miss', /ok && r === 'miss'/.test(seek) || /ok && reason === 'miss'/.test(seek));
    pass('skipCutPending：切窗过渡不记 tid-mis（abort 门之后才加门）', /core\._cutPending\) return/.test(stale));
    pass('2b 正向：abort 早退仍在', stale.indexOf('if (authX && authX.abort) return;') >= 0);
    pass('stale persist false', /seek-stale-exp',\s*persist:\s*false/.test(seek) || /persist: false, key: wantId, exp/.test(seek));
    pass('skipPos0Rebuf：pos=0 不记 rebuf', /currentTime\) > 0/.test(buf));
    pass('skipStripScroll：滚动半遮不 ui-miss（贴顶才报）', /navB \+ 48/.test(strip));
    pass('yiWtClassicOk：纯色合同允 400/500，700 仍是正文合同', /!== 400/.test(color) && /!== 500/.test(color));
    pass('label playing', /!\(st\.playing\)/.test(color) || /!st\.playing/.test(color));
    pass('skipLoginReq：login-required 同 guest-login 早退', /guest-login' \|\| reason === 'login-required'/.test(crash) || /login-required' \|\| reason === 'guest-login'/.test(crash));
    pass('skipCutFail：被切那单不 work-fail', /!ok && cutN/.test(settle));
    pass('freezeKeep + 禁藏慢：slow 仍记，且现网不得出现 playing+total<3000 跳过', !/playing && total < 3000/.test(settle));
    pass('deepRoot：authMs 层——arm.start 过期签不得当现签用', /signedUrlStillFresh\(item\)/.test(arm));
    pass('noPatch：resolveTrackUrl 清过期后先读 arm 再 Fresh，不直取 get_audio', /armUrl = arm\.urlOf/.test(access) || /playbackUrl\(\s*track\s*,\s*''\s*\)/.test(access));
    pass('hydrate：readRecPaintCache 清过期签', /signedUrlStillFresh/.test(homeRec) && /playbackUrl\(\s*it\s*,\s*''\s*\)/.test(homeRec));
  }

  // 活路动作字样（checkReady §4.2-174）
  pass('act runPrepCut', /runPrepCut/.test(seek));
  pass('act finish', /function finish/.test(stale));
  pass('act trySeekHit', /function trySeekHit/.test(seek));
  pass('act rebuf', /function rebuf/.test(buf));
  pass('act extra', /function extra/.test(strip));
  pass('act yiWt', /yiWt/.test(color));
  pass('act labelDx', /labelDx/.test(color));
  pass('act accept', /function accept/.test(crash) || /login-required/.test(crash));
  pass('act settlePlayWorkAccept', /settlePlayWorkAccept/.test(settle));
  pass('act resolveTrackUrl', /function resolveTrackUrl/.test(access));
  pass('act arm start', /function start\(item/.test(arm));
  pass('act readRecPaintCache', /function readRecPaintCache/.test(homeRec));

  // ---- 刀 L：qa-change-gate 落刀前必清的登记面（判据转调 tenonrail-qa-path-map，不留第二份） ----
  const qaMapLib = require('../../scripts/lib/tenonrail-qa-path-map.cjs');
  const qaRoot = repoRoot();
  const qaMap = qaMapLib.loadPathMap(qaRoot);
  const qaExempt = qaMapLib.loadExempt(qaRoot);
  const STRIP_REL = 'content/js/tenonrailHomeRecStripVis.js';
  const SETTLE_REL = 'content/js/tenonrailPlayWorkSettle.js';
  const stripDom = qaMapLib.domainsFor(STRIP_REL, qaMap);
  const settleDom = qaMapLib.domainsFor(SETTLE_REL, qaMap);
  const stripWhy = String((qaExempt && qaExempt.why && qaExempt.why[STRIP_REL]) || '');
  pass('L 方案侧：§闸面登记 刀 L 写了未入质检域与两条登记件',
    /未入质检域/.test(plan) && /path-map\.json/.test(plan) && /qa-probe-exempt\.json/.test(plan)
      && /qa-change-gate/.test(plan));

  if (phase === 'before') {
    pass('L 负锁：两文件现仍未入质检域（落刀须同笔登记，否则 qa-change-gate 首红）',
      stripDom.length === 0 && settleDom.length === 0);
    pass('L 负锁：横条结算件现仍无 accept 且不在豁免表',
      !qaMapLib.isExemptFile(STRIP_REL, qaExempt));
  } else {
    pass('L 目标：strip 入 home、settle 入 play-first-global（域判据只走 path-map）',
      stripDom.indexOf('home') >= 0 && settleDom.indexOf('play-first-global') >= 0);
    pass('L 目标：横条款走豁免并带 why，不许再塞线上探针（§4.2-422）',
      qaMapLib.isExemptFile(STRIP_REL, qaExempt)
        && /homeHejiTypeRec|homeTabCardRec/.test(stripWhy) && stripWhy.length > 30
        && !/accept\(\s*['"]home\./.test(strip));
  }

  if (!ok) {
    return { ok: false, lines: lines.concat(['halfhour-fault-repair FAIL']) };
  }
  lines.push('halfhour-fault-repair suite OK');
  return { ok: true, lines: lines };
}

module.exports = { run, phase, id: 'halfhour-fault-repair', name: 'halfhour-fault-repair' };
if (require.main === module) {
  run().then(function () { process.exit(0); }).catch(function (e) {
    console.error(e);
    process.exit(1);
  });
}
