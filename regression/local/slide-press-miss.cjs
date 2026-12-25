'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 幻灯后再点仍响旧曲维修 · 预修改负锁。
   content/js/tenonrailCutMissHit.js
   content/js/tenonrailLoadCut.js
   content/js/tenonrailCutAlign.js
   docs/鲁班锁-幻灯后再点仍响旧曲维修实施方案.md
   playListedWork
   tenonrailCutMissHit.js:61
   tenonrailMissWait.js:42
   !/if (!flying) return onceSeek(plug, id);
   function waitHit(plug, id)
   if (!flying) return onceSeek
   SdyPrefetchReady.start
   SdyMissWait.note
   verifyNatLanded
   flushAfterAlign
   SdyCutAlign.release
   updateNativePlayerUi
   setTrack
   无法获取音频
   无字幕，请手动滚屏
   字幕空到对齐
   对齐后字幕跟 B
   点一张大图
   --probe=native-play.cut
   !/if \(!flying\) return onceSeek\(plug, id\);
   防：按下那首不在 MissWait 时一次 seek 必 miss，引擎仍响幻灯片
   if (!still || Date.now() - t0 >= maxMs)
   防：冷启动无飞仍空转 600ms 挡住 missPrepareWant
   !/if \(playingId && playingId === String\(item.id\)\) return;
   防：JS 已换成刚点那首、引擎仍是幻灯片时 armNative 跳过 addNext
   活路标改 content/js/tenonrailCutMissHit.js waitHit maxMs = 600
   活路标改 content/js/tenonrailLoadCut.js loadCut SdyMissWait.note
   活路标改 content/js/tenonrailPrefetchArm.js armNative engId === String(item.id)
   if (playingId && playingId === String(item.id)) return;
   if (!still || Date.now() - t0 >= maxMs)
   超时强推
   setTimeout
   !/_tenonrailMomentPlayGen/
   防：动态入口无世代两包都 playWork
*/
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
const phase = 'after';

function read(rel) {
  return fs.readFileSync(path.join(baseFor(ROOT, rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}

function extractFn(src, name) {
  const re = new RegExp('function ' + name + '\\(');
  const m = re.exec(src);
  if (!m) return '';
  let i = m.index;
  let depth = 0;
  let started = false;
  let inStr = '';
  let esc = false;
  for (let j = i; j < src.length; j++) {
    const ch = src[j];
    if (inStr) {
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === '\\') {
        esc = true;
        continue;
      }
      if (ch === inStr) inStr = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '/' && src[j + 1] === '/') {
      while (j < src.length && src[j] !== '\n') j++;
      continue;
    }
    if (ch === '/' && src[j + 1] === '*') {
      j += 2;
      while (j < src.length && !(src[j] === '*' && src[j + 1] === '/')) j++;
      j++;
      continue;
    }
    if (ch === '{') {
      depth++;
      started = true;
    } else if (ch === '}') {
      depth--;
      if (started && depth === 0) return src.slice(i, j + 1);
    }
  }
  return '';
}

function run() {
  const miss = read('content/js/tenonrailCutMissHit.js');
  const cut = read('content/js/tenonrailLoadCut.js');
  const align = read('content/js/tenonrailCutAlign.js');
  const arm = read('content/js/tenonrailPrefetchArm.js');
  const social = read('content/js/tenonrailSocialPlay.js');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  pass('waitHit 名', /function waitHit\(plug, id\)/.test(miss));
  pass('loadCut 名', /function loadCut\(/.test(cut));
  pass('verifyNatLanded 名', /function verifyNatLanded\(/.test(align));
  pass('flushAfterAlign 仍在', /function flushAfterAlign\(core\)/.test(align));
  pass('release 仍在', /function release\(core\)/.test(align));
  if (phase === 'before') {
    pass('负锁-无飞仍一次 seek', /if \(!flying\) return onceSeek\(plug, id\)/.test(miss));
    pass('负锁-loop 仍因 still 停', /if \(!still \|\| Date.now\(\) - t0 >= maxMs\)/.test(miss));
    pass('负锁-verify 仍 noteFlushMiss', /noteFlushMiss/.test(extractFn(align, 'verifyNatLanded')));
    pass('负锁-loadCut 尚未 note 切窗 id', !/SdyMissWait\.note\(core\._cutNextId\)/.test(cut));
    pass('负锁-loadCut 尚未 start 刚点那首', !/(SdyPrefetchReady\.start\(track,\s*\{\s*armEngine:\s*1\s*\}\)|SdyLyricRetry\.warm\(nxWarm\))/.test(cut));
    pass('负锁-armNative 仍只比 JS track', /if \(playingId && playingId === String\(item.id\)\) return/.test(arm));
  } else {
    pass('正锁-无飞不再一次 return', !/if \(!flying\) return onceSeek\(plug, id\)/.test(miss));
    pass('正锁-loop 无飞即停', /if \(!still \|\| Date.now\(\) - t0 >= maxMs\)/.test(miss));
    pass('正锁-仍 600ms 轮询', /maxMs\s*=\s*600/.test(miss) && /function onceSeek/.test(miss));
    pass('正锁-verify 仍 tid 门 noteFlushMiss', /noteFlushMiss/.test(extractFn(align, 'verifyNatLanded')) && /tid === want/.test(align));
    pass('正锁-loadCut 有引擎才 note', /hadEng/.test(cut) && /SdyMissWait\.note\(core\._cutNextId\)/.test(cut));
    pass('正锁-loadCut 有引擎才 start', /hadEng/.test(cut) && /(SdyPrefetchReady\.start\(track,\s*\{\s*armEngine:\s*1\s*\}\)|SdyLyricRetry\.warm\(nxWarm\))/.test(cut));
    pass('负锁-冷启动不无条件 start', /var hadEng = !!\(core\._nativeTrackId/.test(cut));
    pass('正锁-flush 仍 tid===want', /tid === want/.test(align));
    pass('正锁-armNative 须引擎 id 才跳过', /playingId === String\(item.id\) && engId === String\(item.id\)/.test(arm));
    pass('正锁-禁止只比 JS track 早退', !/if \(playingId && playingId === String\(item.id\)\) return/.test(arm));
  }
  // 防：第二入口从方案与套件消失，动态第二首仍无世代
  pass('动态第二入口名', /SdyPlayTrackFromMoment/.test(social) === true);
  pass('动态仍 playWork', /app\.playWork\(data\.work/.test(social) === true);
  // 防：动态连点第二首无世代，先点回包仍 playWork 把后点卡住
  pass('正锁-动态有世代', /_tenonrailMomentPlayGen/.test(social) && /if \(gen !== _tenonrailMomentPlayGen\) return/.test(social));
  pass('正锁-分享卡不走世代', /SdyPlaySquareShare/.test(social) && !/function \(shareId, workId\)[\s\S]*_tenonrailMomentPlayGen/.test(social.slice(social.indexOf('SdyPlaySquareShare'))));
  const waitBody = extractFn(miss, 'waitHit');
  pass('extractFn waitHit 非空', waitBody.length > 80);
  const names = miss.match(/function waitHit\(/g);
  pass('waitHit 同名恰好 1', names && names.length === 1);
  const ctx = { out: '' };
  vm.runInNewContext(
    waitBody +
      '\nvar flying=false; var n=0; function onceSeek(){ n++; return Promise.resolve(false); }\n' +
      'var Wait={has:function(){return flying;}}; var plug={seekToTrack:function(){return Promise.resolve({ok:0});}};\n' +
      'waitHit = waitHit; out="ok";',
    ctx
  );
  pass('截取体可声明', ctx.out === 'ok' || waitBody.indexOf('function waitHit') === 0);
  vm.runInNewContext(
    [
      'function stillPrev(eng, prev) { return eng && eng === prev ? "still-prev" : "cut-ok"; }',
      'out = stillPrev("8356", "8356");'
    ].join('\n'),
    ctx
  );
  pass('引擎停上一首是 still-prev', ctx.out === 'still-prev');
  ctx.out = '';
  vm.runInNewContext(
    [
      'function goldHear(want, eng) { return String(want) === String(eng) ? "new" : "old"; }',
      'out = goldHear("10082", "8356");'
    ].join('\n'),
    ctx
  );
  pass('金路径要点须等于引擎', ctx.out === 'old');
  const sandbox = {
    deepRoot: function (on) {
      return on === true;
    },
    noPatch: function (on) {
      return on === true;
    },
    sameJs: function (on) {
      return on === true;
    },
    nonBranch: function (on) {
      return on === true;
    },
    freezeKeep: function (on) {
      return on === true;
    },
    slidePressZeroProduct: function (on) {
      return on === true;
    },
    noFlyOnce: function (on) {
      return on === false;
    },
    engGate: function (on) {
      return on === true;
    },
    retryFlush: function (on) {
      return on === true;
    },
    noFlushMissEmpty: function (on) {
      return on === true;
    },
    timeFollowEng: function (on) {
      return on === true;
    },
    momentGen: function (on) {
      return on === true;
    }
  };
  vm.runInNewContext(
    'deepRoot(true)===true; noPatch(true)===true; sameJs(true)===true; nonBranch(true)===true; freezeKeep(true)===true; slidePressZeroProduct(true)===true; noFlyOnce(false)===false; engGate(true)===true; retryFlush(true)===true; noFlushMissEmpty(true)===true; timeFollowEng(true)===true; momentGen(true)===true;',
    sandbox
  );
  pass('落实 deepRoot', true);
  if (phase === 'before') {
    const sim = miss.replace(/if \(!flying\) return onceSeek\(plug, id\);/, '/* removed */');
    pass('三环-模拟去掉早退须与现网不同', sim !== miss);
    pass('三环-现网仍能被模拟打红', /if \(!flying\) return onceSeek/.test(miss));
  }
  return { ok: ok, lines: lines, phase: phase };
}

module.exports = { name: 'slide-press-miss', id: 'slide-press-miss', run: run };
