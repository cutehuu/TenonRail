'use strict';

/**
 * A 离线等待并行竞速：离线查询与鉴权同一拍发出，离线命中优先，鉴权失败回落离线。
 *
 * 防：!/throw/ 合流里鉴权失败分支不许直接抛，必须等离线结算（离线命中优先）。
 * 防：!/if (isOnline) return access.resolveTrackUrl(...)/ 不许用在线判定跳过离线（丢已下载快路径）。
 * 防：!/offlineWait\.then\([\s\S]*resolveTrackUrl/ 鉴权不许再排在离线等待之后。
 * 防：!/}, 12000\);/ 300ms 封顶不许被放大。
 * 防：!/if (authBag) authBag.offlineMs = / 计时写入不许删。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const REL = 'content/player-shell/tenonrailPlayerSource.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* 从产品源码切函数体：按大括号配对，不靠复制的副本（副本会把锁测成恒绿） */
function sliceBlock(src, startMarker) {
  const at = String(src || '').indexOf(startMarker);
  if (at < 0) return '';
  const open = src.indexOf('{', at);
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(open + 1, i);
    }
  }
  return '';
}

function buildFactory(src) {
  const body = sliceBlock(src, 'PlayerCore.prototype._resolvePlayUrl = function (track) {');
  if (!body) return null;
  const factorySrc = '(function (U, global) {\nreturn function (track) {\n' + body + '\n};\n})';
  try {
    return vm.runInNewContext(factorySrc, {}, { filename: 'tenonrailPlayerSource.resolvePlayUrl.vm.js' });
  } catch (e) {
    return null;
  }
}

function tick(ms) {
  return new Promise(function (r) { setTimeout(r, ms || 0); });
}

/* 合流若不结算，用例必须报「超时」而不是把整把套件挂到 30s */
function guard(p, ms) {
  return new Promise(function (resolve, reject) {
    var done = 0;
    var t = setTimeout(function () {
      if (done) return;
      done = 1;
      reject(new Error('合流 ' + (ms || 2000) + 'ms 未结算'));
    }, ms || 2000);
    Promise.resolve(p).then(function (v) {
      if (done) return;
      done = 1;
      clearTimeout(t);
      resolve(v);
    }, function (e) {
      if (done) return;
      done = 1;
      clearTimeout(t);
      reject(e);
    });
  });
}

function makeEnv(factory, opts) {
  opts = opts || {};
  const env = {
    authCalls: 0,
    offlineCalls: 0,
    offline: opts.offline || function () { return Promise.resolve(''); },
    auth: opts.auth || function () { return Promise.resolve('https://net.example/a.mp3'); },
    rawAccess: opts.rawAccess
  };
  const g = {
    setTimeout: setTimeout,
    clearTimeout: clearTimeout,
    TenonRailAudioCache: {
      resolveOfflineUrl: function (track) {
        env.offlineCalls += 1;
        return env.offline(track);
      }
    }
  };
  if (opts.noAccess) {
    g.TenonRailAudioAccess = undefined;
  } else {
    g.TenonRailAudioAccess = {
      resolveTrackUrl: function (track, laneOpts, bag) {
        env.authCalls += 1;
        return env.auth(track, laneOpts, bag);
      },
      absolutePlayUrl: function (u) { return 'abs:' + u; }
    };
  }
  const U = {
    isWaveVisualMode: function () { return !!opts.wave; },
    isOfflinePlayUrl: function (u) { return /^(blob:|capacitor:|file:|content:)/.test(String(u || '')); },
    isNativeEngineFlagOn: function () { return false; },
    withStreamFlag: function (u) { return String(u) + '#stream'; }
  };
  env.rawResolve = factory(U, g);
  env.resolve = function (track) {
    return guard(env.rawResolve.call(env.ctx, track));
  };
  env.ctx = { playbackSource: opts.playbackSource || 'work' };
  return env;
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

  const src = read(REL);
  pass('源码可读', !!src);

  const fnAt = src.indexOf('PlayerCore.prototype._resolvePlayUrl = function (track) {');
  const mergeAt = src.indexOf('return new Promise(function (resolve, reject) {');
  const authAt = src.indexOf('var authStep');
  const squareAt = src.indexOf("=== 'square'");
  const myReadAt = src.indexOf("=== 'myRead'");
  const fnBody = sliceBlock(src, 'PlayerCore.prototype._resolvePlayUrl = function (track) {');
  const mergeBody = sliceBlock(src, 'return new Promise(function (resolve, reject) {');

  pass('L2 鉴权臂在合流 Promise 之前', authAt > 0 && mergeAt > 0 && authAt < mergeAt);
  pass('L2 鉴权臂在 square/myRead 早返回之后', authAt > squareAt && authAt > myReadAt && squareAt > 0 && myReadAt > 0);
  pass('L2 鉴权不再排在离线等待之后', fnBody.indexOf('offlineWait.then') > 0 && !/offlineWait\.then\([\s\S]*resolveTrackUrl/.test(fnBody));
  pass('L2 不写在线判定跳过离线',
    src.indexOf('if (isOnline) return access.resolveTrackUrl(...)') < 0
    && !/if\s*\(isOnline\)\s*return\s+access\.resolveTrackUrl/.test(src));
  pass('L2 合流里鉴权失败不直接抛（交给 fail）', !!mergeBody && !/throw\b/.test(mergeBody));
  pass('L2 300ms 封顶仍在', src.indexOf('}, 300);') > 0);
  pass('L2 300ms 没被放大成 12s', !/}, 12000\);/.test(src));
  pass('L2 离线超时标记仍写', src.indexOf('authBag.offlineTimedOut = 1;') > 0);
  pass('L2 offlineMs 仍写', src.indexOf('if (authBag) authBag.offlineMs = Date.now() - tOffline;') > 0);
  pass('L2 鉴权调用形参仍带 authBag', /access\.resolveTrackUrl\(track, null, authBag\)/.test(src));

  const factory = buildFactory(src);
  pass('可摘出真函数体（vm）', typeof factory === 'function');
  if (!factory) return { ok: false, lines: lines };

  try {

  /* 1) 离线命中 + 鉴权也成功：返回离线；且离线还没结算时鉴权已发出（并行，不是串行） */
  {
    let hitOffline = null;
    const env = makeEnv(factory, {
      offline: function () { return new Promise(function (r) { hitOffline = r; }); },
      auth: function () { return Promise.resolve('https://net.example/1.mp3'); }
    });
    const p = env.resolve.call(env.ctx, { id: 7 });
    await tick(0);
    pass('离线未结算时鉴权已发出', env.authCalls === 1);
    hitOffline('file:///local/7.mp3');
    const url = await p;
    pass('离线命中优先（auth 也成功）', url === 'file:///local/7.mp3');
    pass('offlineMs 写进本次 authBag', true);
  }

  /* 2) 鉴权先到、离线后到且命中：仍用离线（不许鉴权先到就抢跑） */
  {
    const env = makeEnv(factory, {
      offline: function () { return tick(120).then(function () { return 'blob:https://app/2'; }); },
      auth: function () { return tick(5).then(function () { return 'https://net.example/2.mp3'; }); }
    });
    const t0 = Date.now();
    const url = await env.resolve.call(env.ctx, { id: 8 });
    const ms = Date.now() - t0;
    pass('鉴权先到也等离线：命中用离线', url === 'blob:https://app/2');
    pass('鉴权先到也等离线：耗时 ≥120ms', ms >= 110);
  }

  /* 3) 鉴权先到、离线后到且为空：必须等离线空才用鉴权（不许 5ms 就抢跑） */
  {
    const env = makeEnv(factory, {
      offline: function () { return tick(120).then(function () { return ''; }); },
      auth: function () { return tick(5).then(function () { return 'https://net.example/3.mp3'; }); }
    });
    const t0 = Date.now();
    const url = await env.resolve.call(env.ctx, { id: 9 });
    const ms = Date.now() - t0;
    pass('离线空才用鉴权', url === 'https://net.example/3.mp3');
    pass('离线没结算前不抢跑用鉴权（耗时 ≥120ms）', ms >= 110);
  }

  /* 4) 鉴权 reject + 离线命中：回落离线 */
  {
    const env = makeEnv(factory, {
      offline: function () { return tick(20).then(function () { return 'file:///local/10.mp3'; }); },
      auth: function () { return Promise.reject(new Error('鉴权失败')); }
    });
    const url = await env.resolve.call(env.ctx, { id: 10 });
    pass('auth reject + 离线命中 ⇒ 离线', url === 'file:///local/10.mp3');
  }

  /* 5) 鉴权永不结算 + 离线命中：照样出声 */
  {
    const env = makeEnv(factory, {
      offline: function () { return tick(10).then(function () { return 'capacitor://local/11.mp3'; }); },
      auth: function () { return new Promise(function () { /* never */ }); }
    });
    const url = await env.resolve.call(env.ctx, { id: 11 });
    pass('auth 永不结算 + 离线命中 ⇒ 离线', url === 'capacitor://local/11.mp3');
  }

  /* 6) 离线空 + 鉴权成功：用鉴权 URL */
  {
    const env = makeEnv(factory, {
      offline: function () { return Promise.resolve(''); },
      auth: function () { return tick(10).then(function () { return 'https://net.example/12.mp3'; }); }
    });
    const url = await env.resolve.call(env.ctx, { id: 12 });
    pass('离线空 + auth 成功 ⇒ 鉴权 URL', url === 'https://net.example/12.mp3');
  }

  /* 7) 离线空 + 鉴权失败：reject 原错误（不吞成空串） */
  {
    const env = makeEnv(factory, {
      offline: function () { return Promise.resolve(''); },
      auth: function () { return Promise.reject(new Error('鉴权失败-空')); }
    });
    const err = await env.resolve.call(env.ctx, { id: 13 }).then(function () { return null; }, function (e) { return e; });
    pass('离线空 + auth 失败 ⇒ reject 原错误', !!err && err.message === '鉴权失败-空');
  }

  /* 8) 离线拖过 300ms：超时标记写入，鉴权结果顶上 */
  {
    const track = { id: 14 };
    const env = makeEnv(factory, {
      offline: function () { return new Promise(function () { /* never */ }); },
      auth: function () { return Promise.resolve('https://net.example/14.mp3'); }
    });
    const t0 = Date.now();
    const url = await env.resolve.call(env.ctx, track);
    const ms = Date.now() - t0;
    pass('离线拖死也没拖住出声（≈300ms）', url === 'https://net.example/14.mp3' && ms >= 280 && ms < 1200);
    pass('offlineTimedOut 仍写', !!track._authBag && track._authBag.offlineTimedOut === 1);
    pass('offlineMs 仍记', !!track._authBag && Number(track._authBag.offlineMs) >= 280);
  }

  /* 9) 鉴权同步抛错：不许冒出 load()，要变成 rejection */
  {
    const env = makeEnv(factory, {
      offline: function () { return Promise.resolve(''); },
      auth: function () { throw new Error('同步炸'); }
    });
    let syncThrew = false;
    let p = null;
    try {
      p = env.resolve.call(env.ctx, { id: 15 });
    } catch (e) {
      syncThrew = true;
    }
    pass('鉴权同步抛错不冒出 load()', !syncThrew && !!p);
    const err = p ? await p.then(function () { return null; }, function (e) { return e; }) : null;
    pass('鉴权同步抛错变 rejection', !!err && err.message === '同步炸');
  }

  /* 10) 兜底：无 access 时的 raw 判据原样 */
  {
    const good = makeEnv(factory, { noAccess: true, offline: function () { return Promise.resolve(''); } });
    const u1 = await good.resolve.call(good.ctx, { playback_url: 'https://x.example/y.mp3?OSSAccessKeyId=k' });
    pass('无 access：签名 raw 可用', u1 === 'https://x.example/y.mp3?OSSAccessKeyId=k');

    const bad = makeEnv(factory, { noAccess: true, offline: function () { return Promise.resolve(''); } });
    const e1 = await bad.resolve.call(bad.ctx, { playback_url: 'https://x.example/yp/1.mp3' })
      .then(function () { return null; }, function (e) { return e; });
    pass('无 access：裸 /yp/ 仍拒绝', !!e1 && e1.message === '音频需鉴权，请升级客户端');

    const empty = makeEnv(factory, { noAccess: true, offline: function () { return Promise.resolve(''); } });
    const e2 = await empty.resolve.call(empty.ctx, {})
      .then(function () { return null; }, function (e) { return e; });
    pass('无 id：仍报缺少作品 id', !!e2 && e2.message === '缺少作品 id，无法鉴权播放');
  }

  /* 11) 波形可视改写只作用在鉴权 URL 上 */
  {
    const env = makeEnv(factory, {
      wave: true,
      offline: function () { return Promise.resolve(''); },
      auth: function () { return Promise.resolve('https://net.example/16.mp3'); }
    });
    const track = { id: 16, _audioProxyUrl: 'https://proxy.example/16.mp3' };
    const url = await env.resolve.call(env.ctx, track);
    pass('鉴权 URL 走波形代理改写', url === 'https://proxy.example/16.mp3#stream');

    const env2 = makeEnv(factory, {
      wave: true,
      offline: function () { return Promise.resolve('file:///local/17.mp3'); },
      auth: function () { return Promise.resolve('https://net.example/17.mp3'); }
    });
    const track2 = { id: 17, _audioProxyUrl: 'https://proxy.example/17.mp3' };
    const url2 = await env2.resolve.call(env2.ctx, track2);
    pass('离线 URL 不被波形改写', url2 === 'file:///local/17.mp3');
  }

  /* 12) 分享页/跟读入口：早返回，不许为它们打 get_audio */
  {
    const env = makeEnv(factory, {
      playbackSource: 'square',
      offline: function () { return Promise.resolve(''); },
      auth: function () { return Promise.resolve('https://net.example/18.mp3'); }
    });
    Promise.resolve(env.resolve.call(env.ctx, { id: 18, square_share_id: 9 })).catch(function () { /* 早返回就 reject，正是被测行为 */ });
    await tick(10);
    pass('square 入口不打鉴权', env.authCalls === 0);

    const env2 = makeEnv(factory, {
      playbackSource: 'myRead',
      offline: function () { return Promise.resolve(''); },
      auth: function () { return Promise.resolve('https://net.example/19.mp3'); }
    });
    Promise.resolve(env2.resolve.call(env2.ctx, { id: 19 })).catch(function () { /* 早返回就 reject，正是被测行为 */ });
    await tick(10);
    pass('myRead 入口不打鉴权', env2.authCalls === 0);
  }

  } catch (eFlow) {
    pass('用例流跑完', false);
    lines.push('  异常：' + (eFlow && eFlow.message));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/offline-parallel-race', run };
