'use strict';

/**
 * 两道门（规范 §4.2-504 / §4.2-505 · 2026-10-08g/h）。闸：tenonrail-two-door。
 * 第一道：冻结旧回归。未点名冻结域则收窄跳过产品套件。
 * 同 git 树缓存，避免写方案反复 spawn。
 * 红则按回归改产品或停方案；未开工只停，禁止改产品。
 * 第二道：方案闸。红则按闸改方案，禁止退回改回归。
 */

var fs = require('fs');
var path = require('path');
var spawnSync = require('child_process').spawnSync;
var keep = require('./tenonrail-plan-suite-keep.cjs');

var DOOR1_ONLY = keep.OLD.concat(['old-suite-freeze']).join(',');

var DOOR1_FAIL = '第一道门回归未过，先按回归改产品或停方案，禁止改旧套件';
var DOOR1_NO_PRODUCT = '未开工门1红只停方案，禁止改产品';
var DOOR2_FAIL = '第二道门闸未过，按闸改方案，禁止退回改回归';
var DOOR1_SCOPE_SKIP = '门1按方案收窄：未点名冻结域';
var SHIP_WAIT = '可以说继续发版';

var CACHE_REL = '.tmp-door1-cache.json';

function repoRoot() {
  return path.join(__dirname, '..', '..');
}

function door1Needed(md) {
  var src = String(md || '');
  if (!src) return true;
  if (
    keep.OLD.some(function (n) {
      return src.indexOf(n) >= 0;
    })
  ) {
    return true;
  }
  return /lyric-click-order|lyricSplitMiss|切曲字幕|先20句|_loadWantId|pushLyricHeavy|screen-one-id/.test(
    src
  );
}

function cachePath() {
  return path.join(repoRoot(), CACHE_REL);
}

function cacheKey() {
  var root = repoRoot();
  var head = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8'
  });
  var paths = keep.oldSuiteRels().concat([keep.FREEZE_REL, 'content/js', 'content/player-shell']);
  var st = spawnSync('git', ['status', '--porcelain', '--'].concat(paths), {
    cwd: root,
    encoding: 'utf8'
  });
  return String((head && head.stdout) || '').trim() + '\n' + String((st && st.stdout) || '');
}

function readCache() {
  try {
    return JSON.parse(fs.readFileSync(cachePath(), 'utf8'));
  } catch (e) {
    return null;
  }
}

function writeCache(row) {
  try {
    fs.writeFileSync(cachePath(), JSON.stringify(row));
  } catch (e) {
    /* ignore */
  }
}

function runDoor1(opts) {
  opts = opts || {};
  var md = opts.md || '';
  if (md && !door1Needed(md)) {
    return { ok: true, skipped: true, cached: false, out: DOOR1_SCOPE_SKIP };
  }
  var key = cacheKey();
  var hit = readCache();
  if (hit && hit.key === key && typeof hit.ok === 'boolean') {
    return {
      ok: hit.ok,
      cached: true,
      skipped: false,
      out: hit.out || (hit.ok ? '门1缓存绿' : '门1缓存红'),
      status: hit.ok ? 0 : 1
    };
  }
  var r = spawnSync(
    process.execPath,
    ['regression/run.cjs', 'local', '--only=' + DOOR1_ONLY],
    {
      cwd: repoRoot(),
      encoding: 'utf8',
      env: Object.assign({}, process.env, { TENONRAIL_EVOLVE_RERUN: '1' })
    }
  );
  var out = String((r && r.stdout) || '') + String((r && r.stderr) || '');
  var ok = r && r.status === 0;
  writeCache({ key: key, ok: ok, out: out });
  return { ok: ok, out: out, status: r ? r.status : 1, cached: false, skipped: false };
}

function door1Fails(door, md) {
  if (door && door.ok) return [];
  var extra = [];
  String((door && door.out) || '')
    .split(/\r?\n/)
    .forEach(function (ln) {
      if (/\[FAIL\]/.test(ln)) extra.push(ln.replace(/^\s+/, ''));
    });
  var list = [DOOR1_FAIL].concat(extra);
  if (/未开刀/.test(String(md || ''))) list.push(DOOR1_NO_PRODUCT);
  return list;
}

function door2Fails(planFails) {
  var list = (planFails || []).slice();
  if (!list.length) return [];
  return [DOOR2_FAIL].concat(list);
}

function selfTest() {
  var fails = [];
  if (door1Fails({ ok: true }).length) fails.push('门1 绿仍红');
  if (!door1Fails({ ok: false, out: '[FAIL] x\n' }).some(function (f) { return f === DOOR1_FAIL; })) {
    fails.push('门1 红无第一道门句');
  }
  if (
    !door1Fails({ ok: false, out: '[FAIL] x\n' }, '状态：未开刀').some(function (f) {
      return f === DOOR1_NO_PRODUCT;
    })
  ) {
    fails.push('未开工门1红无只停句');
  }
  if (door2Fails([]).length) fails.push('门2 绿仍红');
  if (!door2Fails(['方案缺节']).some(function (f) { return f === DOOR2_FAIL; })) {
    fails.push('门2 红无第二道门句');
  }
  if (door2Fails(['方案缺节']).some(function (f) { return /改旧套件/.test(f) && f !== DOOR2_FAIL; })) {
    fails.push('门2 误导向回归');
  }
  if (door1Needed('发现广场实施方案 无冻结名')) fails.push('发现广场被门1误伤');
  if (!door1Needed('切曲字幕 lyric-click-order 先20句')) fails.push('切曲方案门1未触发');
  if (SHIP_WAIT !== '可以说继续发版') fails.push('发版停轮句丢了');
  return fails;
}

module.exports = {
  DOOR1_ONLY: DOOR1_ONLY,
  DOOR1_FAIL: DOOR1_FAIL,
  DOOR1_NO_PRODUCT: DOOR1_NO_PRODUCT,
  DOOR2_FAIL: DOOR2_FAIL,
  DOOR1_SCOPE_SKIP: DOOR1_SCOPE_SKIP,
  SHIP_WAIT: SHIP_WAIT,
  door1Needed: door1Needed,
  cacheKey: cacheKey,
  runDoor1: runDoor1,
  door1Fails: door1Fails,
  door2Fails: door2Fails,
  selfTest: selfTest
};
