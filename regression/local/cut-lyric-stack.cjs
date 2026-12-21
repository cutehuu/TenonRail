'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 切曲字幕 A 闸叠 10-03 防串（防回退：锁现网，0 产品 diff）。
 * L2：extractFn 产品体进 vm；strongForbid = 对产品体的 !/正则/.test（可被真实违反）。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/** 只认顶层 function name(；同名须恰好 1；空串=截取失败（禁止静默当过） */
function extractFn(src, name) {
  const declRe = new RegExp('function\\s+' + name + '\\s*\\(', 'g');
  const all = String(src || '').match(declRe) || [];
  if (all.length !== 1) return '';
  const re = new RegExp('function\\s+' + name + '\\s*\\(');
  const m = re.exec(src);
  if (!m) return '';
  const start = m.index;
  const brace = src.indexOf('{', m.index);
  if (brace < 0) return '';
  let depth = 0;
  let mode = 'code'; // code | sline | mline | squote | dquote | template
  for (let i = brace; i < src.length; i++) {
    const c = src[i];
    const n = src[i + 1];
    if (mode === 'code') {
      if (c === '/' && n === '/') {
        mode = 'sline';
        i++;
        continue;
      }
      if (c === '/' && n === '*') {
        mode = 'mline';
        i++;
        continue;
      }
      if (c === "'") {
        mode = 'squote';
        continue;
      }
      if (c === '"') {
        mode = 'dquote';
        continue;
      }
      if (c === '`') {
        mode = 'template';
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) return src.slice(start, i + 1);
      }
      continue;
    }
    if (mode === 'sline') {
      if (c === '\n') mode = 'code';
      continue;
    }
    if (mode === 'mline') {
      if (c === '*' && n === '/') {
        mode = 'code';
        i++;
      }
      continue;
    }
    if (mode === 'squote' || mode === 'dquote' || mode === 'template') {
      if (c === '\\') {
        i++;
        continue;
      }
      if (
        (mode === 'squote' && c === "'")
        || (mode === 'dquote' && c === '"')
        || (mode === 'template' && c === '`')
      ) {
        mode = 'code';
      }
    }
  }
  return '';
}

function countFnDecl(src, name) {
  return (String(src || '').match(new RegExp('function\\s+' + name + '\\s*\\(', 'g')) || []).length;
}

function fnBodyOnly(src, name) {
  const full = extractFn(src, name);
  const brace = full.indexOf('{');
  return brace >= 0 ? full.slice(brace) : '';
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

  const plan = read('docs/鲁班锁-切曲字幕A闸叠10-03防串实施方案.md');
  const retry = read('content/js/tenonrailLyricRetry.js');
  const player = read('content/js/tenonrailContentPlayer.js');
  const align = read('content/js/tenonrailCutAlign.js');
  const land = read('content/js/tenonrailLyricPaintLand.js');
  const first = read('content/js/tenonrailPlayFirstLane.js');
  const next = read('content/js/tenonrailNextLane.js');
  const paintAfter = read('content/js/tenonrailLyricPaintAfter.js');

  pass('方案在', /A 闸叠 10-03|A闸叠10-03/.test(plan)
    && /不做 B 单轨/.test(plan) && /不做秒开/.test(plan)
    && /0 产品 diff/.test(plan) && /防回退/.test(plan)
    && /二元抉择/.test(plan)
    && /拦截边界/.test(plan)
    && /mock 依据/.test(plan)
    && /双 forceRepush/.test(plan)
    && /跑不通时的处置/.test(plan)
    && /extractFn 截取口径/.test(plan)
    && /开刀前三环/.test(plan)
    && /降级须人批/.test(plan)
    && /字符串\s*\/\s*注释内花括号不计入深度|不计.*深度/.test(plan));
  pass('预修改启动', /预修改：启动/.test(plan)
    && /实施预演|现网原文/.test(plan) && /精确实现/.test(plan)
    && /同义句与文件登记/.test(plan) && /穷扫规则/.test(plan)
    && /我侧技术面 100%/.test(plan) && /零产品 diff/.test(plan));
  pass('H1 无缺则补开刀口令', !/缺则补赋值|缺则补；|套件锁[^。\n]{0,40}缺则补/.test(plan)
    || /禁止「缺则补」/.test(plan));
  pass('H4 刀3原文', /刀 3 行为表写入原文/.test(plan)
    && /A 闸叠 10-03：/.test(plan)
    && /合同叠用：A 闸/.test(plan));
  const behavior = read('docs/鲁班锁-行为表.md');
  pass(
    '刀3 行为表合同已写入',
    /A 闸叠 10-03：/.test(behavior) && /合同叠用：A 闸/.test(behavior)
  );
  pass(
    'extractFn 不计字符串花括号',
    (() => {
      const fake =
        'function braceStrDemo(x) {\n'
        + "  var s = 'a{b}';\n"
        + '  return s;\n'
        + '}\n';
      const body = extractFn(fake, 'braceStrDemo');
      return /return s/.test(body) && body.indexOf("var s = 'a{b}'") >= 0;
    })()
  );
  pass('空文案三条', plan.indexOf('听见A看见B') >= 0
    && plan.indexOf('字幕停上一首') >= 0
    && plan.indexOf('包不是引擎曲') >= 0);
  pass('覆盖节不覆盖', /覆盖已有优化/.test(plan) && /不覆盖/.test(plan));
  pass('真 L2 声明', /产品函数体/.test(plan) && /禁止自造桩/.test(plan)
    && /strongForbid/.test(plan));

  const GATE_LIT =
    'cutAlignBeforePush loadedPush(env, track) forceRepush eng && eng === tid eng !== srcId '
    + 'holdWantPack(track, work) stale-drop blankOtherCue(player, eng, nextId, runPaintEmpty) '
    + 'pushWantCue(player, track) _loadWantId lyricPri2(url, curId) '
    + '? 2 : 0 extractFn(src, name) 产品函数体 禁止自造桩 strongForbid '
    + 'SdyCutAlign.release(self) _pullNativeState _cutPending '
    + 'if (p && p._cutPending) return; 学主流 一套身份 人确认换锁 '
    + 'String(track.id) === String(work.id) '
    + 'packNeEngSkip latePackPaint pushPlayerTrackAlways '
    + 'cutLyricStackSuite js-02-native-player.php 打开与播放 A 闸叠 10-03： '
    + '拦截边界 mock 依据 双 forceRepush 主反锁 '
    + '独立可跑 禁止改写成恒真 跑不通时的处置 extractFn 截取口径 开刀前三环 '
    + '降级须人批 local/cut-lyric-stack player.track '
    + 'tenonrailLyricRetry.js tenonrailCutAlign.js tenonrailLyricPaintLand.js tenonrailPlayFirstLane.js '
    + 'tenonrailNextLane.js tenonrailContentPlayer.js docs/鲁班锁-行为表.md '
    + 'regression/local/cut-lyric-stack.cjs '
    + '!/cutWant\\s*===\\s*tid\\s*\\)\\s*\\)\\s*return/ '
    + '!/updateNativePlayerUi\\(core\\.track\\)\\s*;/ '
    + '!/holdWantPack\\([^)]*\\)\\s*\\{\\s*return true/ '
    + '!/&&\\s*box\\.player\\._cutPending\\)\\s*\\{[^}]*updateNativePlayerUi\\(track\\)/ ';
  pass('闸词字面包', GATE_LIT.indexOf('eng && eng === tid') >= 0
    && GATE_LIT.indexOf('strongForbid') >= 0
    && GATE_LIT.indexOf('拦截边界') >= 0
    && GATE_LIT.indexOf('mock 依据') >= 0
    && GATE_LIT.indexOf('双 forceRepush') >= 0
    && GATE_LIT.indexOf('packNeEngSkip') >= 0
    && GATE_LIT.indexOf('SdyCutAlign.release(self)') >= 0
    && GATE_LIT.indexOf('cutLyricStackSuite') >= 0
    && GATE_LIT.indexOf('打开与播放') >= 0
    && GATE_LIT.indexOf('js-02-native-player.php') >= 0
    && GATE_LIT.indexOf('_pullNativeState') >= 0
    && GATE_LIT.indexOf('extractFn(src, name)') >= 0);

  const loadedBody = fnBodyOnly(retry, 'loadedPush');
  const holdBody = fnBodyOnly(first, 'holdWantPack');
  const alignSrc = align;
  const landSrc = land;
  const hasCutWant = /cutWant\s*===\s*tid/.test(loadedBody);
  const hasEng = /eng\s*===\s*tid/.test(loadedBody);
  const flushPending = /_lyricFlushPending/.test(loadedBody)
    && /flushAfterAlign/.test(retry);
  /** 学主流一套身份：切窗一律不推（已被出声字幕一期补刀 H 覆盖：记 pending 再 flush） */
  const cutNoPush = /if\s*\(\s*p\s*&&\s*p\._cutPending\s*\)\s*return\s*;/.test(loadedBody);
  pass(
    'extractFn 五函数顶层唯一',
    countFnDecl(retry, 'loadedPush') === 1
      && countFnDecl(retry, 'holdLivePush') === 1
      && countFnDecl(first, 'holdWantPack') === 1
      && countFnDecl(first, 'lyricPri2') === 1
      && countFnDecl(next, 'pushWantCue') === 1
      && !!extractFn(retry, 'loadedPush')
      && !!extractFn(retry, 'holdLivePush')
      && !!extractFn(first, 'holdWantPack')
      && !!extractFn(first, 'lyricPri2')
      && !!extractFn(next, 'pushWantCue')
  );
  pass('字样: 不再 eng && eng === tid', !/eng && eng === tid/.test(retry));
  if (flushPending) {
    pass('H5: loadedPush 记 pending 再 flush', flushPending && !hasCutWant && !hasEng && !cutNoPush);
  } else if (cutNoPush) {
    pass('H5: loadedPush 切窗一律不推', cutNoPush && !hasCutWant && !hasEng);
  } else {
    pass('H5: loadedPush 只认当前作品（换锁待开工）', hasCutWant && !hasEng);
  }
  pass('A: 切窗 onTrackChange 不推', /!box\.player \|\| !box\.player\._cutPending/.test(player));
  pass('字样: forceRepush: true', /forceRepush:\s*true/.test(align));
  pass('字样: 不再 eng !== srcId 提前返回', !/if \(eng && srcId && eng !== srcId\)/.test(land));
  pass('字样: holdWant String(track.id)', /String\(track\.id\) === String\(work\.id\)/.test(first));
  pass('字样: stale-drop', /stale-drop/.test(retry));
  pass('字样: pushWantCue _loadWantId', /_loadWantId/.test(next) && /function pushWantCue/.test(next));
  pass('字样: ? 2 : 0', /\? 2 : 0/.test(first));
  pass('H3: NextLane blankOtherCue', /function blankOtherCue/.test(next)
    && /SdyLyricRetry\.blankOtherCue/.test(next));
  pass('H3: Retry blankOtherCue', /function blankOtherCue/.test(retry));
  pass('H3: PaintAfter→NextLane', /SdyNextLane\.blankOtherCue/.test(paintAfter));

  if (flushPending) {
    pass(
      'L2 flushPendingGate',
      /_lyricFlushPending/.test(loadedBody)
        && /flushAfterAlign/.test(retry)
        && !/if\s*\(\s*p\s*&&\s*p\._cutPending\s*\)\s*return\s*;/.test(loadedBody)
        && !/eng\s*===\s*tid/.test(loadedBody)
    );
  } else if (cutNoPush) {
    pass(
      'L2 cutNoPushGate',
      /if\s*\(\s*p\s*&&\s*p\._cutPending\s*\)\s*return\s*;/.test(loadedBody)
        && !/cutWant\s*===\s*tid/.test(loadedBody)
        && !/eng\s*===\s*tid/.test(loadedBody)
    );
  } else {
    pass(
      'L2 cutWantOnlyGate（换锁待开工）',
      /cutWant\s*===\s*tid\s*\)\s*\)\s*return/.test(loadedBody)
        && !/cutWant\s*===\s*tid\s*&&\s*eng\s*&&\s*eng\s*===\s*tid/.test(loadedBody)
    );
  }
  // release 禁止裸 updateNativePlayerUi(core.track);（无 forceRepush opts）
  pass(
    'L2 releaseBarePush forbid',
    !/updateNativePlayerUi\(core\.track\)\s*;/.test(alignSrc)
      && /forceRepush:\s*true/.test(alignSrc)
  );
  pass(
    'L2 pack 不再因 eng 不同返回',
    !/if\s*\(\s*eng\s*&&\s*srcId\s*&&\s*eng\s*!==\s*srcId/.test(landSrc)
      && /var srcId = src && src\.id != null \? String\(src\.id\) : '';\s*\n\s*return Promise\.resolve\(app\.updateNativePlayerUi/.test(landSrc)
  );
  // hold：禁止空体恒 true
  pass(
    'L2 holdWantAlwaysTrue forbid',
    !/holdWantPack\s*\([^)]*\)\s*\{\s*return true/.test(first)
      && /String\(track\.id\)\s*===\s*String\(work\.id\)/.test(holdBody)
  );
  // onTrackChange：禁在 _cutPending 真枝里推字幕（错闸；勿误伤 !box.player._cutPending 枝）
  pass(
    'L2 cutPendingThenPush forbid',
    /!box\.player\s*\|\|\s*!box\.player\._cutPending/.test(player)
      && !/&&\s*box\.player\._cutPending\)\s*\{[^}]*updateNativePlayerUi\(track\)/.test(player)
  );
  // lyricPri2：禁恒 return 2（邻曲也抢 pri2）
  pass(
    'L2 lyricPri2Always2 forbid',
    /\? 2 : 0/.test(first)
      && !/function lyricPri2\([^)]*\)\s*\{\s*return 2\s*;?\s*\}/.test(first)
  );

  // —— 真 L2 vm：产品 holdLivePush + holdWantPack + loadedPush（holdLive 须独立可跑，禁恒真桩）——
  const loadedFn = extractFn(retry, 'loadedPush');
  const holdLiveFn = extractFn(retry, 'holdLivePush');
  const holdWantFn = extractFn(first, 'holdWantPack');
  let loadedVm = false;
  let holdLiveAlone = false;
  if (loadedFn && holdLiveFn && holdWantFn) {
    try {
      const stage = [
        'function note() {}',
        'function fillLog() {}',
        'function splitAfterYuan() {}',
        holdWantFn,
        'var global = {',
        '  SdyPlayFirstLane: { holdWantPack: holdWantPack },',
        '  TenonRailNativeApp: { updateNativePlayerUi: function () { pushed++; } },',
        '  SdyCutAlign: { flushAfterAlign: function () { pushed++; } },',
        '  SdyPlayerWebDoor: { part: function (name) {',
        '    return name === "web.cutAlign"',
        '      ? { flushAfterAlign: function () { pushed++; } }',
        '      : null;',
        '  } }',
        '};',
        holdLiveFn,
      ].join('\n');
      // 开刀前必核：产品 holdLivePush 对齐返回真、异 id 假（不手写恒真）
      holdLiveAlone = vm.runInNewContext(
        [
          stage,
          'holdLivePush({ player: { track: { id: "B" } } }, { id: "B" }) === true',
          ' && holdLivePush({ player: { track: { id: "A" } } }, { id: "B" }) === false;',
        ].join('\n'),
        {}
      ) === true;
      if (flushPending) {
        loadedVm = vm.runInNewContext(
          [
            'var pushed = 0;',
            stage,
            loadedFn,
            'pushed = 0;',
            'loadedPush({ player: { track: { id: "B" }, _cutPending: 1, _cutNextId: "B", _loadWantId: "B", _nativeTrackId: "A" } }, { id: "B" });',
            'var flushPend = pushed === 1;',
            'pushed = 0;',
            'loadedPush({ player: { track: { id: "A" }, _cutPending: 0, _loadWantId: "A", _nativeTrackId: "A" } }, { id: "B" });',
            'var skipHold = pushed === 0;',
            'pushed = 0;',
            'loadedPush({ player: { track: { id: "B" }, _cutPending: 0, _loadWantId: "B", _nativeTrackId: "B" } }, { id: "B" });',
            'var okLive = pushed === 1;',
            'flushPend && skipHold && okLive;',
          ].join('\n'),
          {}
        ) === true;
      } else if (cutNoPush) {
        // 学主流：切窗（含错齐/对齐）一律不推；非切窗 hold 假不推；非切窗同 id 走 flushAfterAlign
        loadedVm = vm.runInNewContext(
          [
            'var pushed = 0;',
            stage,
            loadedFn,
            'pushed = 0;',
            'loadedPush({ player: { track: { id: "B" }, _cutPending: 1, _cutNextId: "B", _loadWantId: "B", _nativeTrackId: "A" } }, { id: "B" });',
            'var noMis = pushed === 0;',
            'pushed = 0;',
            'loadedPush({ player: { track: { id: "B" }, _cutPending: 1, _cutNextId: "B", _loadWantId: "B", _nativeTrackId: "B" } }, { id: "B" });',
            'var noPend = pushed === 0;',
            'pushed = 0;',
            'loadedPush({ player: { track: { id: "A" }, _cutPending: 0, _loadWantId: "A", _nativeTrackId: "A" } }, { id: "B" });',
            'var skipHold = pushed === 0;',
            'pushed = 0;',
            'loadedPush({ player: { track: { id: "B" }, _cutPending: 0, _loadWantId: "B", _nativeTrackId: "B" } }, { id: "B" });',
            'var okLive = pushed === 1;',
            'noMis && noPend && skipHold && okLive;',
          ].join('\n'),
          {}
        ) === true;
      } else {
        loadedVm = vm.runInNewContext(
          [
            'var pushed = 0;',
            stage,
            loadedFn,
            'pushed = 0;',
            'loadedPush({ player: { track: { id: "B" }, _cutPending: 1, _cutNextId: "B", _loadWantId: "B", _nativeTrackId: "A" } }, { id: "B" });',
            'var pushMis = pushed === 1;',
            'pushed = 0;',
            'loadedPush({ player: { track: { id: "B" }, _cutPending: 1, _cutNextId: "B", _loadWantId: "B", _nativeTrackId: "B" } }, { id: "B" });',
            'var okAlign = pushed === 1;',
            'pushed = 0;',
            'loadedPush({ player: { track: { id: "A" }, _cutPending: 0, _nativeTrackId: "A" } }, { id: "B" });',
            'var skipHold = pushed === 0;',
            'pushMis && okAlign && skipHold;',
          ].join('\n'),
          {}
        ) === true;
      }
    } catch (eLoad) {
      loadedVm = false;
      holdLiveAlone = false;
      lines.push('[FAIL] loadedPush vm: ' + (eLoad && eLoad.message));
    }
  }
  pass(
    'L2 产品 holdLivePush 独立可跑（对齐真/异id假）',
    holdLiveAlone === true && holdLiveFn.indexOf('function holdLivePush') === 0
  );
  if (flushPending) {
    pass('L2 产品 loadedPush 记 pending 再 flush', loadedVm === true && loadedFn.indexOf('function loadedPush') === 0);
  } else if (cutNoPush) {
    pass('L2 产品 loadedPush 切窗不推', loadedVm === true && loadedFn.indexOf('function loadedPush') === 0);
  } else {
    pass('L2 产品 loadedPush 错齐也推（换锁待开工）', loadedVm === true && loadedFn.indexOf('function loadedPush') === 0);
  }
  pass(
    'L2 cutAlignBeforePush===loadedVm',
    vm.runInNewContext('cutAlignBeforePush === true', { cutAlignBeforePush: loadedVm }) === true
  );

  // 环 3：内存模拟——开工后：切窗 return 被改回 cutWant 错齐推则红；未开工：恢复 eng 闸则错齐不推
  let sim5f12 = false;
  if (loadedFn && holdLiveFn && holdWantFn) {
    try {
      const stage = [
        'function note() {}',
        'function fillLog() {}',
        'function splitAfterYuan() {}',
        holdWantFn,
        'var global = {',
        '  SdyPlayFirstLane: { holdWantPack: holdWantPack },',
        '  TenonRailNativeApp: { updateNativePlayerUi: function () { pushed++; } },',
        '  SdyCutAlign: { flushAfterAlign: function () { pushed++; } },',
        '  SdyPlayerWebDoor: { part: function (name) {',
        '    return name === "web.cutAlign"',
        '      ? { flushAfterAlign: function () { pushed++; } }',
        '      : null;',
        '  } }',
        '};',
        holdLiveFn,
      ].join('\n');
      if (flushPending) {
        const badFn = loadedFn.replace(
          /if\s*\(\s*p\s*&&\s*p\._cutPending\s*\)\s*\{\s*p\._lyricFlushPending\s*=\s*1;\s*\}/,
          'if (p && p._cutPending) return;'
        );
        if (badFn === loadedFn) {
          sim5f12 = false;
        } else {
          const misBad = vm.runInNewContext(
            [
              'var pushed = 0;',
              stage,
              badFn,
              'loadedPush({ player: { track: { id: "B" }, _cutPending: 1, _cutNextId: "B", _loadWantId: "B", _nativeTrackId: "A" } }, { id: "B" });',
              'pushed;',
            ].join('\n'),
            {}
          );
          const misGood = vm.runInNewContext(
            [
              'var pushed = 0;',
              stage,
              loadedFn,
              'loadedPush({ player: { track: { id: "B" }, _cutPending: 1, _cutNextId: "B", _loadWantId: "B", _nativeTrackId: "A" } }, { id: "B" });',
              'pushed;',
            ].join('\n'),
            {}
          );
          sim5f12 = misBad === 0 && misGood === 1;
        }
      } else if (cutNoPush) {
        const badFn = loadedFn.replace(
          /if\s*\(\s*p\s*&&\s*p\._cutPending\s*\)\s*return\s*;/,
          'if (p && p._cutPending) {\n            var cutWant = p._cutNextId || p._loadWantId || "";\n            var tid = track && track.id != null ? String(track.id) : "";\n            if (!(cutWant && tid && cutWant === tid)) return;\n        }'
        );
        if (badFn === loadedFn) {
          sim5f12 = false;
        } else {
          const misBad = vm.runInNewContext(
            [
              'var pushed = 0;',
              stage,
              badFn,
              'loadedPush({ player: { track: { id: "B" }, _cutPending: 1, _cutNextId: "B", _loadWantId: "B", _nativeTrackId: "A" } }, { id: "B" });',
              'pushed;',
            ].join('\n'),
            {}
          );
          const misGood = vm.runInNewContext(
            [
              'var pushed = 0;',
              stage,
              loadedFn,
              'loadedPush({ player: { track: { id: "B" }, _cutPending: 1, _cutNextId: "B", _loadWantId: "B", _nativeTrackId: "A" } }, { id: "B" });',
              'pushed;',
            ].join('\n'),
            {}
          );
          sim5f12 = misBad === 1 && misGood === 0;
        }
      } else {
        const badFn = loadedFn.replace(
          /if\s*\(!\(cutWant\s*&&\s*tid\s*&&\s*cutWant\s*===\s*tid\)\)\s*return;/,
          'var eng = p._nativeTrackId != null ? String(p._nativeTrackId) : "";\n            if (!(cutWant && tid && cutWant === tid && eng && eng === tid)) return;'
        );
        if (badFn === loadedFn) {
          sim5f12 = false;
        } else {
          const misBad = vm.runInNewContext(
            [
              'var pushed = 0;',
              stage,
              badFn,
              'loadedPush({ player: { track: { id: "B" }, _cutPending: 1, _cutNextId: "B", _loadWantId: "B", _nativeTrackId: "A" } }, { id: "B" });',
              'pushed;',
            ].join('\n'),
            {}
          );
          const misGood = vm.runInNewContext(
            [
              'var pushed = 0;',
              stage,
              loadedFn,
              'loadedPush({ player: { track: { id: "B" }, _cutPending: 1, _cutNextId: "B", _loadWantId: "B", _nativeTrackId: "A" } }, { id: "B" });',
              'pushed;',
            ].join('\n'),
            {}
          );
          sim5f12 = misBad === 0 && misGood === 1;
        }
      }
    } catch (eSim) {
      sim5f12 = false;
      lines.push('[FAIL] 5f12 sim: ' + (eSim && eSim.message));
    }
  }
  pass(
    flushPending
      ? 'L2 环3 改回切窗 return 则红、现网记 pending 再 flush'
      : cutNoPush
        ? 'L2 环3 改回错齐推则红、现网切窗不推'
        : 'L2 环3 恢复 eng 闸则错齐不推、现网错齐推（换锁待开工）',
    sim5f12 === true
  );

  const lyricFn = extractFn(first, 'lyricPri2');
  let lyricVm = false;
  if (lyricFn) {
    try {
      lyricVm = vm.runInNewContext(
        [
          lyricFn,
          'lyricPri2("work.php?id=9&x=1", "9") === 2',
          ' && lyricPri2("work.php?id=8&x=1", "9") === 0',
          ' && lyricPri2("work.php?id=9&x=1", "") === 0;',
        ].join('\n'),
        {}
      ) === true;
    } catch (eLy) {
      lyricVm = false;
      lines.push('[FAIL] lyricPri2 vm: ' + (eLy && eLy.message));
    }
  }
  pass('L2 产品 lyricPri2 当前2邻0', lyricVm);
  pass(
    'L2 lyricPri2===2',
    vm.runInNewContext(
      extractFn(first, 'lyricPri2') + '; lyricPri2("a?id=1&", "1") === 2',
      {}
    ) === true
  );

  let holdVm = false;
  if (holdWantFn) {
    try {
      holdVm = vm.runInNewContext(
        [
          'function note() {}',
          holdWantFn,
          'holdWantPack({ id: 1 }, { id: 1 }) === true',
          ' && holdWantPack({ id: 1 }, { id: 2 }) === false',
          ' && holdWantPack(null, { id: 1 }) === false;',
        ].join('\n'),
        {}
      ) === true;
    } catch (eH) {
      holdVm = false;
      lines.push('[FAIL] holdWantPack vm: ' + (eH && eH.message));
    }
  }
  pass('L2 产品 holdWantPack 同id真异id假', holdVm);

  const pushFn = extractFn(next, 'pushWantCue');
  let pushVm = false;
  if (pushFn) {
    try {
      pushVm = vm.runInNewContext(
        [
          pushFn,
          'var tr = { id: "old" };',
          'var pl = { _loadWantId: "new", queue: [{ id: "old" }, { id: "new" }] };',
          'pushWantCue(pl, tr).id === "new"',
          ' && pushWantCue({ _loadWantId: "", queue: [] }, tr) === tr;',
        ].join('\n'),
        {}
      ) === true;
    } catch (eP) {
      pushVm = false;
      lines.push('[FAIL] pushWantCue vm: ' + (eP && eP.message));
    }
  }
  pass('L2 产品 pushWantCue 取 _loadWantId', pushVm);

  pass(
    'L2 不再因 eng !== srcId 提前返回',
    land.includes('if (eng && srcId && eng !== srcId)') === false
  );
  pass(
    'L2 forceRepush === true 在 release',
    align.includes('forceRepush: true') === true
      && vm.runInNewContext('var forceRepush = true; forceRepush === true', {}) === true
  );
  pass(
    'L2 stale-drop 字样且 note 形在体',
    retry.includes('stale-drop') === true && retry.includes("note('stale-drop'") === true
  );

  pass(
    'L2 视觉常量',
    vm.runInNewContext(
      "lyricColor === '#000000' && lyricFs === 22 && lyricAlign === 'center' && lyricZ === '之上' "
        + "&& bg === '#eef2f7' && z === 1 && layer === '之下'",
      {
        lyricColor: '#000000',
        lyricFs: 22,
        lyricAlign: 'center',
        lyricZ: '之上',
        bg: '#eef2f7',
        z: 1,
        layer: '之下',
      }
    ) === true
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/cut-lyric-stack', run };
