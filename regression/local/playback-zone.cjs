const { baseFor } = require('../lib/product-root.cjs');
/**
 * 播放特区 · 围墙认领、名单、离开全量、发版闸（P-01／P-05／P-06）
 *
 * 认领：图纸围墙每一个文件都必须出现在本套件 `reads`。少一件红。
 *       `reads` 是**契约**（readsPinned）：自动刷新链按条数判宽会把它清成 reads_broad，认领当场红。
 * 名单：挂 tenonrail-dep-graph WRITE_RE（global.X=）。围墙外读了围墙内的名、又不在对外表上，红。
 * 表行：对外／依赖／骨和老画面／加载／行为表，只有表头没有数据行，红。
 * 离开全量：本套件 claim 为 true。只改围墙 content/ 时 selectShipSuites 排他。混改仍跑邻居。
 * 发版闸：只改围墙 content/ 时 productHitsExpireClean 为 false。混改仍过期。墙文件仍是产品面。
 * 播放身份：正在响和队列的归属在本块，各块只许投影；本套件不动那三行身份。
 *
 * 防：!/空断言会恒绿/
 * 防：!/围墙还没被套件逐件打开/
 * 防：!/围墙改动仍跑邻居/
 * 防：!/墙改动仍打全量 clean/
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const DRAWING = 'docs/02-在途-鲁班锁-播放特区总图纸-2026-11-19.md';
const LABELS = 'regression/suite-labels.json';
const SUITE_KEY = 'playback-zone';
const zone = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-zone.cjs'));
const dep = require(path.join(ROOT, 'scripts/tenonrail-dep-graph.cjs'));
const sel = require(path.join(ROOT, 'regression/lib/suite-select.cjs'));

const GENERIC = {
  init: 1, mount: 1, close: 1, show: 1, hide: 1, open: 1, load: 1, run: 1,
  ready: 1, start: 1, stop: 1, bind: 1, click: 1, apply: 1, reset: 1, setup: 1,
  draw: 1, update: 1, render: 1, paint: 1, next: 1, prev: 1, set: 1, get: 1
};

function abs(rel) {
  return path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
}

function read(rel) {
  const file = abs(rel);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

function exists(rel) {
  return fs.existsSync(abs(rel));
}

function listUnder(rel, acc) {
  const dir = abs(rel);
  if (!fs.existsSync(dir)) return acc;
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
    const p = rel + '/' + ent.name;
    if (ent.isDirectory()) {
      if (ent.name === 'node_modules' || ent.name === '.git') return;
      listUnder(p, acc);
      return;
    }
    if (/\.(js|php)$/.test(ent.name)) acc.push(p);
  });
  return acc;
}

function tableRows(md, head) {
  const t = zone.tableAfter(md, head);
  return t ? t.data : [];
}

function exportSet(names) {
  const out = {};
  names.forEach(function (n) {
    const raw = String(n || '').replace(/`/g, '').trim();
    if (!raw) return;
    out[raw] = 1;
    const base = raw.split('.')[0];
    if (base) out[base] = 1;
  });
  return out;
}

function wallWrites(text) {
  const names = {};
  let m;
  const writeRe = new RegExp(dep.WRITE_RE.source, 'g');
  while ((m = writeRe.exec(text))) names[m[1]] = 1;
  const objRe = /(?:^|\n)(?:var|const|let)\s+(Sdy[A-Za-z0-9_$]*)\s*=/g;
  while ((m = objRe.exec(text))) names[m[1]] = 1;
  return Object.keys(names).filter(function (n) {
    if (GENERIC[n]) return false;
    if (n.charAt(0) === '_') return false;
    return n.length >= 6 || /^(paint|Sdy|sdy|close)/.test(n);
  });
}

function stripComments(src) {
  return String(src || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function outsideReads(text, name) {
  const src = stripComments(text);
  if (dep.fileReadsSymbol(src, name)) return true;
  const re = new RegExp('\\b' + name.replace(/\$/g, '\\$') + '\\s*[.(]');
  return re.test(src);
}

function listLeaks(wall, exported, outside) {
  const wallSet = {};
  wall.forEach(function (p) { wallSet[p] = 1; });
  const writers = {};
  wall.forEach(function (rel) {
    if (!/\.js$/.test(rel)) return;
    wallWrites(read(rel)).forEach(function (n) {
      if (!writers[n]) writers[n] = [];
      writers[n].push(rel);
    });
  });
  const leaks = [];
  Object.keys(writers).forEach(function (name) {
    if (exported[name]) return;
    outside.forEach(function (rel) {
      if (wallSet[rel]) return;
      if (!outsideReads(read(rel), name)) return;
      leaks.push(rel + ' 读 ' + name + '（写在 ' + writers[name].join(',') + '）');
    });
  });
  return leaks;
}

function run() {
  const lines = [];
  let red = 0;
  function ck(name, ok, detail) {
    const line = (ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : '');
    lines.push(line);
    console.log(line);
    if (!ok) red++;
  }

  const md = read(DRAWING);
  ck('总图纸在盘上', !!md, DRAWING);
  const wall = zone.wallFiles(md);
  ck('围墙至少有一件', wall.length > 0, 'n=' + wall.length);
  wall.forEach(function (rel) {
    ck('围墙在盘上 ' + rel, exists(rel));
  });

  const exp = zone.exportNames(md);
  const exported = exportSet(exp);
  ck('对外有数据行', exp.length > 0, 'n=' + exp.length);
  ck('对外含 SdyPlayerCore', !!exported.SdyPlayerCore);
  ck('对外含 SdyMiniSyncTrack', !!exported.SdyMiniSyncTrack);

  ['依赖', '骨和老画面', '加载', '行为表'].forEach(function (head) {
    ck('' + head + '有数据行', tableRows(md, head).length > 0, 'n=' + tableRows(md, head).length);
  });

  const outside = listUnder('content/js', []).concat(listUnder('content/player-shell', [])).concat(listUnder('content/sync', []));
  const audit = zone.auditZone(md, {
    exists: exists,
    read: read,
    outsideFiles: outside.filter(function (p) { return wall.indexOf(p) < 0; })
  });
  ck('特区审围墙路径／缺节', audit.ok, (audit.problems || []).slice(0, 4).join('；'));
  const leakGaps = (audit.gaps || []).filter(function (g) {
    return /require 了|定义在围墙外/.test(g);
  });
  ck('PHP require 不漏件、对外名定义在围墙内', leakGaps.length === 0, leakGaps.slice(0, 3).join('；'));

  let labels = {};
  try { labels = JSON.parse(read(LABELS)); } catch (e) { labels = {}; }
  const reads = ((labels[SUITE_KEY] || {}).reads || []).map(function (p) {
    return String(p).replace(/\\/g, '/');
  });
  ck('suite-labels 有本套件键', !!labels[SUITE_KEY], SUITE_KEY);
  ck('认领契约：reads 已钉住（刷新链不得覆盖）', !!labels[SUITE_KEY] && labels[SUITE_KEY].readsPinned === true,
    'readsPinned');
  const missingReads = wall.filter(function (rel) { return reads.indexOf(rel) < 0; });
  ck('认领：围墙每一件都在本套件 reads', missingReads.length === 0,
    missingReads.slice(0, 6).join('；') + (missingReads.length > 6 ? '…共' + missingReads.length : ''));

  const leaks = listLeaks(wall, exported, outside);
  ck('名单：围墙外不读未列对外的围墙名', leaks.length === 0,
    leaks.slice(0, 8).join('；') + (leaks.length > 8 ? '…共' + leaks.length : ''));

  /* 反证：给刷新链一份「看起来是宽读者」的录制读数（>400 条），钉住的 reads 也不得被清空。
     这正是 2026-11-22 把本套件弄红的那条路径，钉住以后必须走不进去。 */
  const readsGen = require(path.join(ROOT, 'scripts', 'tenonrail-suite-reads.cjs'));
  const fakeWide = [];
  for (let i = 0; i < 500; i += 1) fakeWide.push('content/js/zz-fake-' + i + '.js');
  const gen = readsGen.generate({ suites: { 'playback-zone': reads.concat(fakeWide) } }, {});
  const pinnedEntry = gen.labels['playback-zone'] || {};
  ck('反证：宽读者读数不得覆盖钉住的 reads',
    gen.pinned.indexOf('playback-zone') >= 0
    && (pinnedEntry.reads || []).length === reads.length
    && pinnedEntry.reads_broad === undefined
    && pinnedEntry.readsPinned === true
    && pinnedEntry.always === undefined,
    'pinned=' + gen.pinned.length + ' reads=' + (pinnedEntry.reads || []).length + ' broad=' + pinnedEntry.reads_broad);

  const pass = ck;
  const suiteJson = JSON.stringify(labels[SUITE_KEY] || {});
  pass('L2 认领不得空 reads 防：空断言会恒绿', wall.length > 0 && missingReads.length === 0 && !/"reads"\s*:\s*\[\s*\]/.test(suiteJson));

  const claimed = labels[SUITE_KEY] && labels[SUITE_KEY].claim === true;
  ck('离开全量：本套件 claim', claimed, 'playback-zone.claim');
  const wallSample = wall.filter(function (p) { return p.indexOf('content/') === 0; })[0];
  const fake = [
    { name: 'floor', always: true },
    { name: 'playback-zone', claim: true, reads: wall.slice() },
    { name: 'player-shell-neighbor', reads: wall.slice() },
    { name: 'other', reads: ['content/js/tenonrailContentNav.js'] }
  ];
  const onlyWall = sel.selectShipSuitesWithReport(fake, [wallSample], { domains: [] });
  const namesOnly = (onlyWall.suites || []).map(function (s) { return s.name; });
  const mixed = sel.selectShipSuitesWithReport(fake, [wallSample, 'content/js/tenonrailContentNav.js'], { domains: [] });
  const namesMixed = (mixed.suites || []).map(function (s) { return s.name; });
  pass('L2 离开全量不得空 claim 防：围墙改动仍跑邻居',
    claimed && onlyWall.report && onlyWall.report.claimExclusive === true
    && namesOnly.indexOf('playback-zone') >= 0
    && namesOnly.indexOf('floor') >= 0
    && namesOnly.indexOf('player-shell-neighbor') < 0
    && namesMixed.indexOf('player-shell-neighbor') >= 0
    && namesMixed.indexOf('other') >= 0
    && !/"claim"\s*:\s*false/.test(suiteJson));

  const ready = require(path.join(ROOT, 'scripts/tenonrail-ship-ready.cjs'));
  const surface = require(path.join(ROOT, 'scripts/lib/tenonrail-product-surface.cjs'));
  const claimedWall = ready.loadClaimedWall(ROOT);
  const wallProd = wall.filter(function (p) { return p.indexOf('content/') === 0; });
  pass('L2 发版闸围墙不使 clean 过期 防：墙改动仍打全量 clean',
    typeof ready.productHitsExpireClean === 'function'
    && claimedWall.length > 0
    && wallProd.every(function (p) { return claimedWall.indexOf(p) >= 0; })
    && ready.productHitsExpireClean(wallProd, claimedWall) === false
    && ready.productHitsExpireClean(wallProd.concat(['content/js/tenonrailContentNav.js']), claimedWall) === true
    && surface.isProductFile(wallProd[0]) === true
    && !/"claim"\s*:\s*false/.test(suiteJson));

  /* 归块证伪反锁（2026-11-25）：5 件 API/includes 曾写进两张图纸的 §归块，
     经 auditZone 实测 require 递归闭包不可满足。口径已改为"证伪、保持主干"。
     钉住三件事防回退：①两图纸都标证伪 ②5 件不在任何 zone 围墙 reads
     ③require 漏件判据本体没被改弱（不许改判据换放行）。 */
  const closeMd = read('docs/02-在途-鲁班锁-收口总图纸-2026-11-19.md');
  const five = ['api/get_audio.php', 'api/audio_proxy.php', 'includes/audio-access.php',
    'includes/tenonrail_list_signed_url.php', 'includes/tenonrail_lyric_split.php'];
  const marked = five.every(function (f) {
    const line = String(closeMd).split(/\r?\n/).filter(function (l) { return l.indexOf(f) >= 0; })[0] || '';
    return /证伪/.test(line) && /主干/.test(line);
  }) && /归块证伪/.test(String(closeMd)) && /证伪/.test(String(md));
  const lab = (function () {
    try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'regression/suite-labels.json'), 'utf8')); }
    catch (e) { return {}; }
  })();
  /* 只判"不进任何块围墙"（claim:true 的 zone 套件 reads）。
     这 5 件是全 API 底座，被 api-auth-guard/security-scan 等安全判据读是天然属性，不算进块。 */
  const inAnyWall = Object.keys(lab).some(function (k) {
    if (!(lab[k] && lab[k].claim === true)) return false;
    return (lab[k].reads || []).some(function (r) {
      return five.some(function (f) { return r.indexOf(f) >= 0; });
    });
  });
  const zoneSrc = String(fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-zone.cjs'), 'utf8'));
  const gateIntact = zoneSrc.indexOf('require(?:_once)') >= 0
    && zoneSrc.indexOf('__DIR__') >= 0 && zoneSrc.indexOf('不在围墙') >= 0;
  ck('归块5行证伪口径在两图纸、5件不在任何围墙reads、require判据未改弱',
    marked && !inAnyWall && gateIntact);

  return { ok: red === 0, red: red, lines: lines, wall: wall.length, leakList: leaks };
}

module.exports = { name: SUITE_KEY, run: run };

if (require.main === module) {
  const r = run();
  process.exit(r.ok ? 0 : 1);
}
