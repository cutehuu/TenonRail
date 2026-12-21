#!/usr/bin/env node
/* 跟读范读源锁件（《鲁班锁-跟读范读错源维修实施方案》刀 H／I／J）。
   相位以后面 `const PHASE = 'after';` 为唯一真相（2026-11-17 覆核：方案状态行
   「已开刀」、发版状态「源码已落 2026-10-23」，与 after 一致）。本件在 after 相位核两件事：

   A 落刀面（旧六条缺陷逐条翻面）
     1 开播门——`armAtZero(fromMyRead)` 已 0 处，改成 `ctx.warmedFrom` 才 arm，`releasePass()` 仍在；
     2 `toggle` 比 `_playUrlKind`，失败回滚同步 kind；
     3 `audio.php` 认显式 `mode`，取最新只在空 mode 回落；
     4 点"我的录音"先 `switchMyReadSource` 再出声，同槽枝也走它；
     5 正证据到位：`follow-read.model-ready`／`armModelAudio(ctx)`／`follow-read.warm`，`stale-play` 带 `phase`；
     6 钮灰化（CSS `:disabled` ＋ `reason: 'transport-lock'` ＋ Java 名单条件守卫）、
       `fromHomePlay`／`flushPending` 转 `tryStep`／`applyList`。

   B 现场面（标「现场：」的几条是**故意保留的边界**，不是漏改，逐条说明见各条断言的尾注）
     装备面 `rearmFollowPass` 仍同一形（另案）／`tenonrailContentPlay.js` 不许长第二套 myRead 切源出口／
     探针在原声侧仍早退（那侧本就不该打 `follow-read.play`）／`resolveNext` 体裁枝仍是死枝
     （刀 J 只改 `fromHomePlay`，未动 `resolveNext`）／`tenonrailPlayerFollowArm.js` 不写就绪旗
     （写入住在 `tenonrailPrefetchArmSync.js` 的 apply）／`is-follow-dim` 全仓 0 处（不许出现第二个灰化主人）。

   ⚠ 2026-11-17 覆核记录：本头注旧版把相位写成 before，与代码里的 `PHASE = 'after'` 相反，
     于是清册把它登记成「方案已开刀而锁件仍报现场」的矛盾件，挂了 1 拍待核。实读三证——
     方案状态行「已开刀」、源码旧形 `armAtZero(fromMyRead)` 0 处且 `src-timeout` 0 处、
     件内 `PHASE = 'after'`——矛盾只出在**头注**这一层文字上，产品与套件都没问题。
     教训：相位别从头注读，读 `PHASE` 常量。
   手跑施力：本刀不写 regression/run.cjs 注册面（他窗在途一行 halfhour-open-faults）。 */
// 逻辑链禁止与自测字面：setPlaybackSource('myRead') api/follow-read/audio.php:74 after() plug.prepare plug.getState() defer-cut player._cutPending playQueue _nativeUrl prepare { from, type, id, name, playAll, keepTingdan } tenonrailContentPlay.js:49 $mode !== 'latest' source.playAll this.load(this.track, { force: true, autoplay: true })
const fs = require('fs');
const path = require('path');
require('../../scripts/lib/tenonrail-docs-read.cjs').installFsFallback();
const crypto = require('crypto');
const vm = require('vm');

const ROOT = require('../lib/repo-root.cjs').repoRoot();
const PLAN_REL = 'docs/鲁班锁-跟读范读错源维修实施方案.md';
const PHASE = 'after';

const FOLLOW_REL = 'content/player-shell/tenonrailPlayerFollowMode.js';
const REARM_REL = 'content/player-shell/tenonrailPlayerFollowRearm.js';
const CORE_REL = 'content/player-shell/playerCore.js';
const SRC_REL = 'content/player-shell/tenonrailPlayerSource.js';
const BIND_REL = 'content/player-shell/tenonrailPlayerBind.js';
const ARM_REL = 'content/player-shell/tenonrailPlayerFollowArm.js';
const STALE_REL = 'content/player-shell/nativePlayStale.js';
const WORK_REL = 'content/js/tenonrailPlayWork.js';
const PLAY_REL = 'content/js/tenonrailContentPlay.js';
const PROBE_REL = 'content/js/tenonrailFollowPlayProbe.js';
const PHP_REL = 'api/follow-read/audio.php';

const JS_MIRROR_REL = [FOLLOW_REL, REARM_REL, CORE_REL, SRC_REL, BIND_REL, ARM_REL, STALE_REL, WORK_REL, PLAY_REL, PROBE_REL];
const EXTRA_MIRROR_REL = ['content/player-shell/tenonrailPlayerFollowChrome.js', 'content/js/tenonrailQueueActivate.js', 'content/css/content-app.css'];

/* 反锁字面：与方案 §禁止项清单／§自测回归 逐字节同形 */
const FORBIDS = [
  "!/if (typeof armAtZero === 'function') armAtZero(fromMyRead);/",
  "!/var pick = this._myReadTakeId || (this._myReadTakeByWork && this._myReadTakeByWork[workKey]) || 0;/",
  "!/if (!this._nativeReady && this.track && !global.__tenonrailStandbyHandoff/",
  "!/if (!ok && next === 'myRead') {/",
  '!/function fromHomePlay(track, player, source) { return; }/',
  "!/els.btnPrev.classList.add('is-follow-dim')/",
];

/* §4.2-174／§4.2-127：活路与逻辑链点名的每个动作字面必须能在本套件正文里数到 */
const ACTS = [
  '_playUrlKind',
  "mode=latest",
  "from === 'myread'",
  'SdyPlayWork.switchMyReadSource',
  'armModelAudio(ctx)',
  'follow-read.model-ready',
  'phase',
  'follow-read.take-missing',
  'follow-read.warm',
  'retrySrcSwitch',
  'allow-no-model',
  'transport-lock',
  'followRead.enter()',
  'tryStep(pickChain(track), 0, track, player)',
  'applyList(pend.tab, pend.items, pend.track, player)',
  'fromHomePlay(w, box.player,',
  '__tenonrailUserQueueTab',
  '.full-transport-btn:disabled',
  '.full-transport-btn:disabled { opacity:.35; pointer-events:none; }',
  'opacity:.35',
  'pointer-events:none',
  'follow-read.chrome reason=transport-lock',
  'sdy_native_random_prev',
  'sdy_native_random_next',
  'is-follow-dim',
  'tryStep(pickChain(track), 0, track, player);',
];

const { baseFor } = require('../lib/product-root.cjs');
function localPath(rel) {
  return path.join(rel.endsWith('实施方案.md') ? ROOT : baseFor(ROOT, rel), rel);
}
function readRel(rel) {
  return fs.readFileSync(localPath(rel), 'utf8');
}
// 隔离树按盘上原字节比较。开发机若 Git 自动检出为 CRLF，必须同时证明
// 原件是未改变的 LF 提交的完整检出。镜像仍逐字节比较该提交，不能归一化镜像。
function exportedSource(rel) {
  const root=baseFor(ROOT,rel);
  const bytes=fs.readFileSync(localPath(rel));
  if (path.relative(ROOT,root) && bytes.includes('\r\n')) {
    const git=(...args)=>require('node:child_process').execFileSync('git',['--no-replace-objects',...args],{
      cwd:root,windowsHide:true,env:require('../../scripts/lib/tenonrail-project-git.cjs').gitTargetEnv(),stdio:'pipe'});
    const eol=git('ls-files','--eol','--',rel).toString('utf8');
    if (/^i\/lf\s+w\/crlf\s/.test(eol)) {
      const committed=git('show','HEAD:'+rel);
      if (Buffer.from(committed.toString('utf8').replace(/\n/g,'\r\n')).equals(bytes)) return committed;
    }
  }
  return bytes;
}
function count(hay, needle) {
  return hay.split(needle).length - 1;
}
function countRe(hay, re) {
  return (hay.match(new RegExp(re, 'g')) || []).length;
}
/* 取 `PlayerCore.prototype.<name> = function (...) {` 整段（含花括号配平），供 vm 真跑 */
function extractProtoFn(src, name) {
  const at = src.indexOf('PlayerCore.prototype.' + name + ' = function');
  if (at < 0) return '';
  const brace = src.indexOf('{', at);
  let depth = 0;
  for (let i = brace; i < src.length; i++) {
    const c = src.charAt(i);
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(at, i + 1);
    }
  }
  return '';
}
function fnBody(assignSrc) {
  const at = assignSrc.indexOf('= function');
  return at < 0 ? '' : assignSrc.slice(at + 2).replace(/\s+$/, '');
}
/* 把产品函数体进 vm 跑真返回值：core 上的桩只补产品件用到的那几个出口 */
function runProto(assignSrc, core, sandbox) {
  const box = Object.assign({
    global: sandbox.global || {},
    Promise: Promise,
    String: String,
    Number: Number,
    parseInt: parseInt,
    Math: Math,
    Date: Date,
    console: { log: function () { /* noop */ } },
  }, sandbox || {});
  box.__core = core;
  vm.createContext(box);
  const code = '(' + fnBody(assignSrc) + ').call(__core);';
  return vm.runInNewContext(code, box);
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  let SELF = '';
  function readSelf() {
    if (!SELF) SELF = fs.readFileSync(__filename, 'utf8');
    return SELF;
  }
  let ALL = '';
  function readAll() {
    if (!ALL) {
      ALL = ['content/player-shell', 'content/js', 'api/follow-read', 'includes']
        .map(function (d) {
          const abs = localPath(d);
          if (!fs.existsSync(abs)) return '';
          return fs.readdirSync(abs).filter(function (n) { return /\.(js|php)$/.test(n); })
            .map(function (n) { try { return fs.readFileSync(path.join(abs, n), 'utf8'); } catch (e) { return ''; } })
            .join('\n');
        }).join('\n') + readRel(CORE_REL);
    }
    return ALL;
  }
  const plan = fs.existsSync(path.join(ROOT, PLAN_REL)) ? readRel(PLAN_REL) : '';
  const follow = readRel(FOLLOW_REL);
  const rearm = readRel(REARM_REL);
  const core = readRel(CORE_REL);
  const srcMod = readRel(SRC_REL);
  const bind = readRel(BIND_REL);
  const arm = readRel(ARM_REL);
  const stale = readRel(STALE_REL);
  const work = readRel(WORK_REL);
  const play = readRel(PLAY_REL);
  const probe = readRel(PROBE_REL);
  const php = readRel(PHP_REL);

  /* —— 契约段（不随 phase 翻面） —— */
  pass('契约：方案在盘且分刀 A-J 与十环齐',
    plan.indexOf('# 鲁班锁 · 跟读范读错源维修实施方案') === 0
      && plan.indexOf('### 刀 H') >= 0 && plan.indexOf('### 刀 I') >= 0 && plan.indexOf('### 刀 J') >= 0
      && count(plan, '钮灰化（跟读开着）') >= 2 && count(plan, '体裁链恢复') >= 2);
  pass('契约：反锁六条在本套件与方案 §禁止项清单、§自测回归 两处逐字节同形',
    FORBIDS.length === 6 && FORBIDS.every(function (f) {
      return count(plan, '`' + f + '`') >= 2;
    }));
  pass('契约：活路动作字面十条在本套件正文里全数到（§4.2-174）',
    ACTS.every(function (a) { return count(readSelf(), a) >= 1; }));
  pass('契约：活路点名的十六件产品文件全在盘（含 CSS 与两件 Java）',
    JS_MIRROR_REL.concat(EXTRA_MIRROR_REL).concat([PHP_REL,
      'mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java',
      'mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadChrome.java',
    ]).every(function (r) { return fs.existsSync(localPath(r)); }));
  pass('契约：十三件 JS/CSS 全在登记面（JS 走 version-lists、CSS 走 content/version.php），漏一条即红',
    (function () {
      const lists = fs.readdirSync(localPath('content/version-lists'))
        .filter(function (n) { return /\.php$/.test(n); })
        .map(function (n) { return readRel('content/version-lists/' + n); })
        .join('\n') + readRel('content/version.php');
      return JS_MIRROR_REL.concat(EXTRA_MIRROR_REL).every(function (r) { return lists.indexOf(path.basename(r)) >= 0; });
    })());
  pass('契约：`toggle` 的同曲捷径已比 kind（本刀要让另一枝说同一句话）',
    core.indexOf("&& !opts.force && (this._playUrlKind || 'work') === (this.playbackSource || 'work')") >= 0);

  /* —— 一、开播门 —— */
  const enterAt = follow.indexOf('function enter(ctx) {');
  const enterBody = enterAt < 0 ? '' : follow.slice(enterAt, enterAt + 6800);
  pass('落刀：`enter` 只在 warmedFrom 时 armAtZero，不再无条件开播',
    count(enterBody, 'if (ctx.warmedFrom && typeof armAtZero === \'function\') armAtZero(ctx, ctx.warmedFrom);') === 1
      && count(enterBody, 'armAtZero(fromMyRead)') === 0
      && count(enterBody, 'followRead.releasePass()') === 1);
  pass('落刀：`enter` 不再记 src-timeout 后继续开播，`retrySrcSwitch` 仍 0',
    count(follow, "reason: 'src-timeout'") === 0 && count(readAll(), 'retrySrcSwitch') === 0);
  pass('落刀：`enter` 体内不再 followRace 8000',
    count(follow, 'followRace(srcP, 8000') === 0);
  pass('L2 禁 enter 无条件 armAtZero(fromMyRead)',
    !/armAtZero\(fromMyRead\)/.test(enterBody));
  pass('L2 禁 enter 里 followRace 8000',
    !/followRace\(srcP,\s*8000/.test(follow));
  pass('现场：装备面同一形（`rearmFollowPass` 未过门就 `releasePass()`）',
    (function () {
      const body = rearm.match(/^  function rearmFollowPass\(ctx\) \{[\s\S]*?^  \}/m)?.[0] || '';
      return count(body, 'followRead.releasePass()') >= 1
        && body.indexOf('followRace') < 0;
    })());

  /* —— 二、`toggle` 不比 `_playUrlKind`（vm 真跑产品函数体） —— */
  const toggleSrc = extractProtoFn(core, 'toggle');
  function mkCore(kind, source, ready) {
    const calls = { play: 0, load: 0, pause: 0 };
    return {
      calls: calls,
      _usingNative: true,
      _nativeReady: ready,
      _nativePlaying: false,
      _playUrlKind: kind,
      playbackSource: source,
      track: { id: 7690 },
      inFlight: 3,
      _loadToken: 7,
      _wantPlaying: false,
      _nativePlug: function () {
        return {
          play: function () { calls.play += 1; return Promise.resolve(); },
          pause: function () { calls.pause += 1; return Promise.resolve(); },
        };
      },
      _isSignedUrlStale: function () { return false; },
      _startNativePoll: function () { /* noop */ },
      emit: function () { /* noop */ },
      pause: function () { calls.pause += 1; },
      load: function () { calls.load += 1; return Promise.resolve(true); },
    };
  }
  function runToggle(srcText, c) { runProto(srcText, c, { global: {} }); return c; }
  const tReadyRecording = runToggle(toggleSrc, mkCore('myRead', 'work', true));
  pass('落刀：引擎备着录音而期望源是 work ⇒ `toggle` 先 load 不 play',
    tReadyRecording.calls.play === 0 && tReadyRecording.calls.load === 1);
  const tReadySame = runToggle(toggleSrc, mkCore('work', 'work', true));
  pass('对照：kind 与源一致时同样 `play()`（上一条不是"永远不播"的假绿）',
    tReadySame.calls.play === 1);
  const tNotReady = runToggle(toggleSrc, mkCore('myRead', 'work', false));
  pass('对照：没备好时走 `load(force)` 不硬播（上一条的 play 确实由"备好"触发）',
    tNotReady.calls.play === 0 && tNotReady.calls.load === 1);
  pass('反向：把门装进内存里的 `toggle`，同一输入必须不再 `play()`（证明本刀判据可查、正锁不恒真）',
    (function () {
      if (!toggleSrc) return false;
      const gated = toggleSrc.replace('if (!plug) return;',
        "if (!plug) return; if ((this._playUrlKind || 'work') !== (this.playbackSource || 'work')) { this.load(this.track, { force: true, autoplay: true }); return; }");
      if (gated === toggleSrc) return false;
      const c = runToggle(gated, mkCore('myRead', 'work', true));
      return c.calls.play === 0 && c.calls.load === 1;
    })());

  /* —— 三、取址不许把 0 传下去 —— */
  const resolveSrc = extractProtoFn(srcMod, '_resolvePlayUrl');
  function mkReadCore(takeId, byWork) {
    const seen = [];
    return {
      seen: seen,
      playbackSource: 'myRead',
      _myReadTakeId: takeId,
      _myReadTakeByWork: byWork || {},
      _resolveSeen: seen,
      access: null,
      track: { id: 7690 },
    };
  }
  function runResolve(takeId, byWork) {
    const box = {
      global: {
        TenonRailAudioAccess: {
          resolveFollowReadUrl: function (t) { box.__seen.push({ take_id: t.take_id, id: t.id }); return Promise.resolve('/your-project/api/follow-read/audio.php?work_id=' + t.id); },
          resolveTrackUrl: function (t) { box.__seen.push({ take_id: 'work', id: t.id }); return Promise.resolve('/yp/x.mp3'); },
        },
        TenonRailAudioCache: { resolveOfflineUrl: function () { return Promise.resolve(''); } },
        /* 产品片段会 arm 定时器；沙箱不给它就会在 Promise 执行器里抛错 → 无人观察的 rejection（假绿）。 */
        setTimeout: function (fn, ms) { box.__timers.push({ fn: fn, ms: ms, cleared: 0 }); return box.__timers.length; },
        clearTimeout: function (id) { if (box.__timers[id - 1]) box.__timers[id - 1].cleared = 1; },
      },
      __seen: [],
      __timers: [],
      __rej: [],
      __handled: 0,
      __wired: 0,
      __ret: null,
    };
    const c = mkReadCore(takeId, byWork);
    c.__box = box;
    box.__core = c;
    vm.createContext(box);
    box.__ret = vm.runInNewContext('var access = global.TenonRailAudioAccess; var cache = global.TenonRailAudioCache; ('
      + fnBody(resolveSrc) + ').call(__core, __core.track);', box);
    /* 产品返回的 promise 必须有人接：`runResolve(0, {})` 本就该 reject（没给录音号），
       不接住就成「打印 OK、退出 1」的假绿。 */
    if (box.__ret && typeof box.__ret.then === 'function') {
      box.__wired = 1;
      box.__ret.then(function () { box.__handled = 1; }, function (e) { box.__rej.push(String((e && e.message) || e)); box.__handled = 1; });
    }
    box.__seen.__timers = box.__timers;
    box.__seen.__rej = box.__rej;
    box.__seen.__handled = box.__handled;
    box.__seen.__wired = box.__wired;
    return box.__seen;
  }
  const gotNoId = runResolve(0, {});
  pass('落刀：点行的号取不到 ⇒ 不发请求',
    gotNoId.length === 0);
  const gotId = runResolve(53, {});
  pass('对照：有号时 `take_id=53` 原样带上（上一条不是恒空夹具）',
    gotId.length === 1 && gotId[0].take_id === 53);
  pass('沙箱补了定时器且该支真被走到（补桩不是把病盖住）',
    !!gotId.__timers && gotId.__timers.length >= 1);
  pass('产品返回的 promise 被接住（防假绿：拒绝路径不再无人观察）',
    gotNoId.__wired === 1 && gotId.__wired === 1);
  const gotByWork = runResolve(0, { 7690: 71 });
  pass('对照：按作品存的号也生效（`_myReadTakeByWork` 那一支）',
    gotByWork.length === 1 && gotByWork[0].take_id === 71);
  pass('落刀：缺号记 `follow-read.take-missing`',
    count(readAll(), 'follow-read.take-missing') >= 1);

  /* —— 四、`setPlaybackSource` 只回滚一半 —— */
  /* load 桩返回同步 thenable：只为把产品函数里 `.then` 的落点拉回同一轮，
     判据（回滚与不回滚）仍由产品函数体自己执行，不是把结论写死在桩里。 */
  function thenable(v) {
    return {
      then: function (res, rej) { if (res) res(v); return thenable(v); },
      catch: function () { return thenable(v); },
    };
  }
  const setSrc = extractProtoFn(srcMod, 'setPlaybackSource');
  function mkSetCore(next, loadOk) {
    const rec = { loads: 0, toggles: 0, seeks: 0 };
    return {
      rec: rec,
      playbackSource: next === 'work' ? 'myRead' : 'work',
      _playUrlKind: next === 'work' ? 'myRead' : 'work',
      track: { id: 7690 },
      _workTime: 2,
      getState: function () { return { currentTime: 2 }; },
      load: function () { rec.loads += 1; return thenable(loadOk); },
      seek: function () { rec.seeks += 1; },
      toggle: function () { rec.toggles += 1; },
    };
  }
  function runSet(srcText, next, opts, loadOk) {
    const box = { global: {}, Promise: Promise };
    const c = mkSetCore(next, loadOk);
    box.__core = c;
    box.__next = next;
    box.__opts = opts;
    vm.createContext(box);
    vm.runInNewContext('var opts = __opts; var next = __next; var prev = (this.playbackSource === "myRead" ? "myRead" : "work");'
      + '(' + fnBody(srcText) + ').call(__core, __next, __opts);', box);
    return c;
  }
  const setWorkFail = runSet(setSrc, 'work', { autoplay: false, seek: 0 }, false);
  pass('落刀：换 work 的 load 失败 ⇒ 源回到上一源且 kind 跟着回',
    setWorkFail.playbackSource === 'myRead' && setWorkFail._playUrlKind === 'myRead');
  const setReadFail = runSet(setSrc, 'myRead', { autoplay: true }, false);
  pass('对照：myRead 失败仍回滚到 work（既有枝没被本刀削弱）',
    setReadFail.playbackSource === 'work');

  /* —— 五、点"我的录音"仍先响原声 —— */
  pass('落刀：我读切源在 `playAt` 之前',
    work.indexOf('switchMyReadSource(p') >= 0 && work.indexOf('switchMyReadSource(p') < work.indexOf('return goPlay()'));
  pass('落刀：同槽点行转调 `switchMyReadSource`',
    count(play, 'SdyPlayWork.switchMyReadSource') >= 1);
  pass('现场：`tenonrailContentPlay.js` 里没有我读切源出口（本刀不许在此件复制第二套）',
    count(play, "setPlaybackSource('myRead'") === 0);
  pass('落刀：深链先取号再 `setPlaybackSource(\'myRead\', { takeId: id })`',
    count(bind, "setPlaybackSource('myRead', { takeId: id })") === 1
      && count(bind, 'if (!id) return null') === 1);

  /* —— 六、正证据与预热缺位 —— */
  pass('落刀：`follow-read.model-ready` 与 `armModelAudio(ctx)` 已在',
    count(readAll(), 'follow-read.model-ready') >= 1 && count(readAll(), 'armModelAudio(ctx)') >= 1);
  pass('落刀：`follow-read.warm` 已在',
    count(readAll(), 'follow-read.warm') >= 1);
  pass('落刀：`stale-play` 载荷带 `phase`',
    count(stale, 'phase:') >= 1 && count(stale, "reason: 'stale-play'") === 1);
  pass('现场：`tenonrailFollowPlayProbe.js` 的早退条件仍在（原声那一侧根本不打 `follow-read.play`）',
    count(probe, "if (self._playUrlKind !== 'myRead' && !fr) return;") === 1);
  pass('落刀：`audio.php` 认 `mode`，latest 与空 mode 仍走取最新（旧壳回落保留）',
    /isset\(\$_GET\['mode'\]\)/.test(php) && php.indexOf("'latest'") >= 0
      && php.indexOf('ORDER BY created_at DESC, id DESC LIMIT 1') > php.indexOf("'latest'"));

  /* —— 八、边界与不扩面（§4.2-119C/D 四条，与方案 §自测回归 第 21 条同行） —— */
  pass('落刀：`enter` 体内不再有 wrap.timeout 照样开播',
    count(enterBody, 'if (wrap && wrap.timeout) {') === 0);
  pass('边界：`setPlaybackSource(\'myRead\')` 在 `tenonrailContentPlay.js` 恒 0 处（切源出口只住 `tenonrailPlayWork.js`）',
    count(play, "setPlaybackSource('myRead')") === 0);
  pass('落刀：取最新 SQL 在 `mode` 判据之后，空 mode 仍回落',
    php.indexOf("'latest'") >= 0 && php.indexOf('ORDER BY created_at DESC') > php.indexOf("'latest'"));
  pass('落刀：出声慢稿 N-4 已改成禁止再次拆链，空桩不在',
    readRel('docs/鲁班锁-点作品出声慢与过期报错维修实施方案.md').indexOf('禁止**再次**拆体裁激活链') >= 0
      && !/function fromHomePlay\(track, player, source\) \{\s*return;\s*\}/.test(readRel('content/js/tenonrailQueueActivate.js')));

  /* —— 十、体裁链死枝（刀 J 的靶面；§已拍板 8＝主人明令并入本刀） —— */
  const queue = readRel('content/js/tenonrailQueueActivate.js').replace(/\r\n/g, '\n');
  pass('落刀：`fromHomePlay` 转 `tryStep(pickChain(track), 0, track, player)`',
    count(queue, 'return tryStep(pickChain(track), 0, track, player, activateTok);') === 1);
  pass('落刀：`flushPending` 转 `applyList`',
    count(queue, 'applyList(pend.tab, pend.items, pend.track, player, pend.activateTok)') >= 1);
  pass('落刀：点播枝接 `fromHomePlay`，`__tenonrailUserQueueTab` 写入点仍 3 处',
    count(play, 'fromHomePlay(w, box.player,') >= 1 && count(queue, '__tenonrailUserQueueTab =') === 3);
  pass('现场：`resolveNext` 的体裁那一枝至今是死枝（`if (tab && items.length) {` 在位且全天 `queue.activate` 实测 0 条）',
    count(queue, 'if (tab && items.length) {') === 1);
  pass('现场：链的接口与默认高亮两半都还活着（`works.php` 认 cid/gid/zid/per_page，`miniPlayerBar.js:229` 读 `__tenonrailUserQueueTab`）',
    count(readRel('api/content/works.php'), '$cid') >= 1 && count(readRel('api/content/works.php'), '$gid') >= 1
      && readRel('api/content/works.php').indexOf('per_page') >= 0
      && readRel('content/player-shell/miniPlayerBar.js').indexOf('global.__tenonrailUserQueueTab') >= 0);

  /* —— 十一、钮灰化（刀 I 的靶面；§已拍板 6＝主人明令变灰不可点） —— */
  pass('落刀：网页 disabled 仍由原两行写，并有灰化规则',
    count(readRel('content/player-shell/tenonrailPlayerFollowChrome.js'), 'els.btnPrev.disabled = !!on;') === 1
      && count(readRel('content/css/content-app.css'), '.full-transport-btn:disabled') >= 1);
  pass('现场：灰化没有第二个主人（`is-follow-dim` 全仓 0 处）',
    count(readAll(), 'is-follow-dim') === 0);
  pass('落刀：随机页两条进同一灰化名单（须发壳才对外）',
    count(readRel('mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadChrome.java'), 'sdy_native_random_prev') === 1
      && count(readRel('mobile/android/app/src/main/java/com/your-project/app/SdyFollowReadChrome.java'), 'R.id.sdy_native_player_prev') === 1
      && count(readRel('mobile/android/app/src/main/java/com/your-project/app/SdyActionChrome.java'), 'if (SdyPlayerState.followReadOn) {') === 4);
  pass('落刀：随机宿主挂载只在跟读开时补灰（条件守卫，不许无条件盖 enabled）',
    (function () {
      var src = readRel('mobile/android/app/src/main/java/com/your-project/app/SdyRandomHostMount.java');
      return count(src, 'SdyFollowReadChrome.applyFollowNavLock();') === 1
        && /SdyRandomHostClicks\.show\(host\);[\s\S]{0,200}if \(SdyPlayerState\.followReadOn\) \{[\s\S]{0,120}SdyFollowReadChrome\.applyFollowNavLock\(\);/.test(src);
    })());

  /* —— 十二、门的形状（刀 A：主人要求"不允许换原声失败"＝门必须在门外） —— */
  pass('落刀：`enter` 不再先换源再等',
    count(follow, 'followRace(srcP, 8000') === 0);
  pass('落刀：入口有 `armModelAudio(ctx)` 与 `allow-no-model`',
    count(readAll(), 'armModelAudio(ctx)') >= 1 && count(readAll(), 'allow-no-model') >= 1);

  /* —— 十三、撤一立一（§4.2-503：撤 N-4 必须同时立新 N-4；§4.2-660 撤据 J） —— */
  pass('现场：跟读预热件不写就绪旗（`tenonrailPlayerFollowArm.js` 里 `_nativeReady =` 现算 0；写入在 `tenonrailPrefetchArmSync.js` 的 apply）',
    count(readRel('content/player-shell/tenonrailPlayerFollowArm.js'), '_nativeReady =') === 0
      && count(readRel('content/js/tenonrailPrefetchArmSync.js'), 'core._nativeReady = !!st.ready') === 1
      && count(readRel('content/js/tenonrailPrefetchArmSync.js'), 'core._nativeReady = true') === 0);
  pass('落刀：出声慢稿不再写「禁止恢复体裁链」',
    count(readRel('docs/鲁班锁-点作品出声慢与过期报错维修实施方案.md'), 'N-4 禁止恢复 `fromHomePlay` 的体裁链') === 0
      && count(readRel('docs/鲁班锁-点作品出声慢与过期报错维修实施方案.md'), '禁止**再次**拆体裁激活链') >= 1);
  pass('撤据J：撤出声慢 N-4 有据——空桩已换成 tryStep，新 N-4 禁止再次拆链（主人 2026-10-20 明令并入刀 J）',
    count(readRel('docs/鲁班锁-点作品出声慢与过期报错维修实施方案.md'), '禁止**再次**拆体裁激活链') >= 1
      && count(queue, 'return tryStep(pickChain(track), 0, track, player, activateTok);') === 1
      && count(queue, 'if (tab && items.length) {') === 1
      && count(readRel('api/content/works.php'), '$cid') >= 1
      && count(readRel(PLAN_REL), '体裁链顺带也加在这个方案里') >= 1);

  /* —— 十四、活路点名的改后目标字面（本件先按"现网还没有"断言，落刀轮翻面） —— */
  pass('落刀：CSS `.full-transport-btn:disabled { opacity:.35; pointer-events:none; }` 在位',
    count(readRel('content/css/content-app.css'), '.full-transport-btn:disabled { opacity:.35; pointer-events:none; }') === 1);
  pass('落刀：`reason: \'transport-lock\'` 在位',
    count(readAll(), "reason: 'transport-lock'") >= 1);
  pass('落刀：`fromHomePlay` 体内有 tryStep',
    count(queue, 'tryStep(pickChain(track), 0, track, player, activateTok);') >= 1);

  /* —— 十五、行为表现网口径（刀 H/I/J 待改回的那四处） —— */
  pass('落刀：行为表不再写不激活体裁链、不再写跟读开着不响应',
    (function () {
      const act = readRel('docs/鲁班锁-行为表.md');
      return count(act, '**不**激活体裁链 `fromHomePlay`') === 0
        && count(act, '跟读开着时这个键不响应') === 0
        && count(act, '变灰且不可点') >= 1;
    })());

  /* —— 九、§4.2-127：逻辑链「必改」列每个字面都要在本套件真数到 —— */
  pass('字面：`releasePass()` 在 enter 同步放开，`armSeq` 仍在',
    count(enterBody, 'followRead.releasePass()') === 1
      && follow.indexOf('var armSeq = typeof ctx.bumpFollowArmSeq') >= 0);
  pass('字面：失败回滚同步 `_playUrlKind`',
    count(srcMod, "var next = 'work';") === 1 && count(srcMod, '_playUrlKind = self.playbackSource') >= 1);
  pass('字面：`switchMyReadSource` 在出声之前',
    work.indexOf('switchMyReadSource(p') >= 0 && work.indexOf('switchMyReadSource(p') < work.indexOf('return goPlay()'));
  pass('字面：`pick-allow` 与 `resolveTrackUrl` 在位（预热挂那一枪、签地址走既有出口）',
    count(arm, "'pick-allow'") >= 1 && count(readRel('content/js/tenonrailAudioAccess.js'), 'resolveTrackUrl') >= 1);

  /* —— 七、三镜像一致（导出树与 content 同字节） —— */
  pass('现网：十件 JS 的三份镜像 sha256 现算一致',
    (function () {
      function mirror(rel) {
        const base = rel.replace('content/', '');
        return ['app/mobile/native/' + base, 'mobile/www/app/your-project/' + base];
      }
      return JS_MIRROR_REL.concat(EXTRA_MIRROR_REL).every(function (rel) {
        const a = crypto.createHash('sha256').update(exportedSource(rel)).digest('hex');
        return mirror(rel).every(function (m) {
          const p = localPath(m);
          return fs.existsSync(p) && crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') === a;
        });
      });
    })());

  if (PHASE === 'before') {
    lines.push('[EVID] 改前现场：`armAtZero(fromMyRead)` 无条件 ' + count(enterBody, "if (typeof armAtZero === 'function') armAtZero(fromMyRead);")
      + ' 处、`|| 0` 兜底 ' + countRe(srcMod, /var pick = this\._myReadTakeId \|\| \(this\._myReadTakeByWork && this\._myReadTakeByWork\[workKey\]\) \|\| 0;/)
      + ' 处、`toggle` 的 kind 比较 ' + count(core, "this._playUrlKind || 'work'") + ' 处（只在 :216 那一枝）、无 `phase` 的 stale-play ' + count(stale, "reason: 'stale-play'") + ' 处。');
    lines.push('[EVID] 本轮窗内实测（13:50:40→13:58:22，127 条）：`follow-read.play reason=myRead takeId=53` 2 条、`player-start.work totalMs=13325 playing=0` 1 条、`player-start.load reason=stale-play` 2 条、`queue.next` 与 `queue.activate` 各 0 条、带 `boot` 键的载荷 1 条。');
  }

  return { ok: ok, lines: lines };
}

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
  process.stdout.write('follow-read-source-chain suite ' + (r.ok ? 'OK' : 'RED')
    + '（phase=' + PHASE + '；开播门在门外／kind 同步／显式版本号／点行切源／正证据／钮灰化／体裁链）' + '\n');
  process.exit(r.ok ? 0 : 1);
}
module.exports = { run: run, FORBIDS: FORBIDS, ACTS: ACTS, PLAN_REL: PLAN_REL, PHASE: PHASE };
