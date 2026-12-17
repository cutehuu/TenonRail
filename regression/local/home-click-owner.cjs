'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

/* 已开刀。开工同轮把 OPENED 改成 true，并让产品出现 pickClickOwner。 */
var OPENED = true;

/* L2 正锁：pickClickOwner(press, hitId, Date.now())；playListedWork(found)；if (!wantId) { */
/* 防：!/preventDefault/（无条件拦截正常点击） */
/* 防：!/playListedWork({ id: hitId })/；防：!/press.id = hitId/；
   防：!/Date.now() - press.at > 60000/；防：!/Math.abs((e.clientX || 0) - press.x) > 999/ */
function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function controlledPlayer(src) {
  const calls = [];
  const waits = [];
  const ignore = function () {};
  const installNothing = { install: ignore };
  const scope = {
    clearTimeout: ignore,
    setTimeout: function () { return 1; },
    SdyPlayerUtils: { readStoredLoopMode: function () { return 'list'; }, writeQueueSnapshot: ignore },
    SdyStateWrite: { cutPending: function (player, value) { player._cutPending = value; } },
    SdyAudioBuffered: { bind: ignore },
    SdyPlayerSource: installNothing,
    SdyPlayerNative: installNothing,
    SdyPlayerHtml: installNothing,
    SdyAudioStandby: {
      drop: function () {
        return new Promise(function (resolve, reject) { waits.push({ resolve: resolve, reject: reject }); });
      }
    }
  };
  vm.runInNewContext(src, scope);
  const player = scope.SdyPlayerCore.getCore({ addEventListener: ignore });
  player.load = function (work) { calls.push(work && work.id); return Promise.resolve(true); };
  return { player: player, waits: waits, calls: calls };
}

async function checkPlayAtOrdering(pass) {
  const src = read('content/player-shell/playerCore.js');
  const first = { id: 'A' };
  const last = { id: 'B' };
  const extra = { id: 'genre-other' };
  for (const releaseOrder of [[0, 1], [1, 0]]) {
    const fixture = controlledPlayer(src);
    fixture.player.submitQueue([first, last], 0, 'play');
    const older = fixture.player.playAt(0);
    const latest = fixture.player.playAt(1);
    fixture.player.submitQueue([last, extra], 0, 'play');
    for (const index of releaseOrder) {
      fixture.waits[index].resolve();
      await (index === 0 ? older : latest);
    }
    pass('队列重排且原生回调顺序为 ' + releaseOrder.join(',') + ' 时只提交最后点的作品',
      await older === false && await latest === true && fixture.calls.join(',') === 'B');
  }
  const fallback = controlledPlayer(src);
  fallback.player.submitQueue([first], 0, 'play');
  const earlier = fallback.player.playAt(0);
  fallback.player._playWantId = last.id;
  fallback.player._playWantTrack = last;
  fallback.player._playWantAt = Date.now();
  const pending = fallback.player.playAt(0);
  fallback.waits[1].reject(new Error('native release failed'));
  fallback.waits[0].resolve();
  pass('原生释放失败且作品未进队列时只使用本次点中的对象',
    await earlier === false && await pending === true && fallback.calls.join(',') === 'B');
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

  const src = read('content/js/home/home-recommend.js');
  const applySrc = read('content/js/tenonrailHomeRecommendApply.js');
  const plan = read('docs/历史方案/鲁班锁-首页推荐换序点击归属修复实施方案.md')
    || read('docs/鲁班锁-首页推荐换序点击归属修复实施方案.md');
  const fnSrc = (src.match(/function pickClickOwner\(press, hitId, now\) \{[\s\S]*?\n\}/) || [''])[0];
  let pick = null;
  try { pick = fnSrc ? vm.runInNewContext(fnSrc + '\npickClickOwner;', {}) : null; } catch (e) { pick = null; }

  pass('方案在', /首页推荐换序点击归属/.test(plan));

  if (!OPENED) {
    pass('错走法仍在：点击只认抬手命中格', /grid\.addEventListener\('click', function \(e\)/.test(src) && !/pickClickOwner/.test(src));
    pass('尚未记按下 id', !/press = \{ id: String\(id\)/.test(src));
    pass('尚未清位移与取消', !/pointercancel/.test(src));
  } else {
    pass('按下归属函数在', /function pickClickOwner\(press, hitId, now\)/.test(src));
    pass('命中同格不重定向', typeof pick === 'function' && pick({ id: '89', at: 1000 }, '89', 1200) === '');
    pass('命中错格按按下格', typeof pick === 'function' && pick({ id: '89', at: 1000 }, '7737', 1200) === '89');
    pass('落空按按下格', typeof pick === 'function' && pick({ id: '89', at: 1000 }, '', 1200) === '89');
    pass('超时不再兜底', typeof pick === 'function' && pick({ id: '89', at: 1000 }, '7737', 3000) === '');
    pass('没有按下不猜', typeof pick === 'function' && pick(null, '89', 1200) === '');
    pass('按下记 id 与坐标', /press = \{ id: String\(id\), x: e\.clientX \|\| 0, y: e\.clientY \|\| 0, at: Date\.now\(\) \}/.test(src));
    pass('位移超 12 清按下态', /Math\.abs\(\(e\.clientX \|\| 0\) - press\.x\) > 12 \|\| Math\.abs\(\(e\.clientY \|\| 0\) - press\.y\) > 12/.test(src));
    pass('pointercancel 清按下态', /pointercancel/.test(src));
    pass("错配走 home.rec.click-owner", /home\.rec\.click-owner/.test(src) && /reason: 'press-owner'/.test(src));
    pass('错配按按下项播', /playListedWork\(found\)/.test(src));
    pass('正常点击不被拦', /if \(!wantId\) \{[\s\S]{0,80}?return;/.test(src));
    pass('按下预装仍 armEngine 1, press: 1', /armEngine: 1, press: 1/.test(src));
    pass('捕获阶段挂 click', /\}, true\);\s*\n\s*grid\.addEventListener\('click'/.test(src));
    pass('第二入口 item 闭包仍在', /ctx\.renderWorkGridItem\(item, function \(\) \{ ctx\.playListedWork\(item\); \}/.test(applySrc));
    pass('L2 禁止按命中格起播', !/playListedWork\(\{ id: hitId \}\)/.test(src));
    pass('L2 禁止拿命中 id 覆盖按下 id', !/press\.id = hitId/.test(src));
    pass('L2 禁止把兜底窗口放宽到一分钟', !/Date\.now\(\) - press\.at > 60000/.test(src));
    pass('L2 禁止取消位移阈值', !/Math\.abs\(\(e\.clientX \|\| 0\) - press\.x\) > 999/.test(src));
  }

  await checkPlayAtOrdering(pass);
  lines.push(ok ? 'home-click-owner: OK' : 'home-click-owner: FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/home-click-owner', run };
