const { baseFor } = require('../lib/product-root.cjs');
/**
 * 消息特区 · 围墙认领、名单、离开全量、发版闸（M-01／M-05／M-06）
 *
 * 认领：图纸围墙每一个文件都必须出现在本套件 `reads`。少一件红。
 * 名单：挂 tenonrail-dep-graph WRITE_RE（global.X=）。围墙外读了围墙内的名、又不在对外表上，红。
 * 消息壳方法是对象字段（MessageListModule.init 之类），不把内部 function 名当出口。
 * 表行：对外／依赖／骨和老画面／加载／行为表，只有表头没有数据行，红。
 * 离开全量：本套件 claim 为 true。只改围墙 content/ 时 selectShipSuites 排他。混改仍跑邻居。
 * 发版闸：只改围墙 content/ 时 productHitsExpireClean 为 false。混改仍过期。墙文件仍是产品面。不改 isProductFile。
 *
 * 防：!/空断言会恒绿/
 * 防：!/围墙还没被套件逐件打开/
 * 防：!/围墙改动仍跑邻居/
 * 防：!/墙改动仍打全量 clean/
 * 防：!/左滑被收进围墙/
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const DRAWING = 'docs/02-在途-鲁班锁-消息特区总图纸-2026-11-18.md';
const LABELS = 'regression/suite-labels.json';
const SUITE_KEY = 'message-zone';
const zone = require(path.join(ROOT, 'scripts/lib/tenonrail-draft-zone.cjs'));
const dep = require(path.join(ROOT, 'scripts/tenonrail-dep-graph.cjs'));
const sel = require(path.join(ROOT, 'regression/lib/suite-select.cjs'));

const GENERIC = {
  init: 1, mount: 1, close: 1, show: 1, hide: 1, open: 1, load: 1, run: 1,
  ready: 1, start: 1, stop: 1, bind: 1, click: 1, apply: 1, reset: 1, setup: 1,
  draw: 1, update: 1, render: 1, paint: 1, next: 1, prev: 1, set: 1, get: 1
};

/* 左滑留在启动包，不进围墙（图纸「围墙」节末段）。它一旦被收进来，
   消息这一块就会把整个社交门那一包拖进「离开全量」，等于用认领刀改发版闸。 */
const LEFT_SWIPE = [
  'content/js/tenonrailSocialMessage.js',
  'content/js/tenonrailSocialNav.js',
  'content/js/tenonrailSocialChrome.js',
  'content/js/personal-home/personal-home-message.js',
  'content/js/tenonrailChazuoSocialAdapter.js'
];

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
    return n.length >= 6 || /^(paint|Sdy|tenonrail|close|Message|Notification)/.test(n);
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
  ck('对外含 MessageListModule', !!exported.MessageListModule);
  ck('对外含 MessageDetailModule', !!exported.MessageDetailModule);
  ck('对外含 NotificationModule', !!exported.NotificationModule);
  /* 叠层关层和左滑定义在围墙外，不许被写成这一块的对外 */
  ck('对外不含 SdySocialMessage',
    exp.every(function (n) { return String(n).replace(/`/g, '').trim() !== 'SdySocialMessage'; }));
  ck('对外不含 switchToMessageListPage',
    exp.every(function (n) { return String(n).replace(/`/g, '').trim() !== 'switchToMessageListPage'; }));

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
  const missingReads = wall.filter(function (rel) { return reads.indexOf(rel) < 0; });
  ck('认领：围墙每一件都在本套件 reads', missingReads.length === 0,
    missingReads.slice(0, 6).join('；') + (missingReads.length > 6 ? '…共' + missingReads.length : ''));

  const leaks = listLeaks(wall, exported, outside);
  ck('名单：围墙外不读未列对外的围墙名', leaks.length === 0,
    leaks.slice(0, 8).join('；') + (leaks.length > 8 ? '…共' + leaks.length : ''));

  /* 左滑那一组不许出现在围墙里：它们在启动包，收进来就等于把社交门那一包拖进本块 */
  const swipeInWall = LEFT_SWIPE.filter(function (p) { return wall.indexOf(p) >= 0; });
  ck('左滑与社交门不进围墙', swipeInWall.length === 0, swipeInWall.join('；'));

  const pass = ck;
  const suiteJson = JSON.stringify(labels[SUITE_KEY] || {});
  pass('L2 认领不得空 reads 防：空断言会恒绿',
    wall.length > 0 && missingReads.length === 0 && !/"reads"\s*:\s*\[\s*\]/.test(suiteJson));
  pass('L2 对外不得空表 防：围墙还没被套件逐件打开', exp.length > 0);

  /* 本轮三格都落地：M-01 认领、M-05 离开全量、M-06 发版闸。
     三条一起验，缺一条这块就没离开全量：
       ① claim 为真，且只改围墙时 selectShipSuites 排他；
       ② 只改围墙 content/ 时 productHitsExpireClean 为 false；
       ③ 墙文件仍是产品面（不许靠改 isProductFile 把闸绕过去）。 */
  const claimed = labels[SUITE_KEY] && labels[SUITE_KEY].claim === true;
  ck('离开全量：本套件 claim', claimed, 'message-zone.claim');

  const wallSample = wall.filter(function (p) { return p.indexOf('content/') === 0; })[0];
  const fake = [
    { name: 'floor', always: true },
    { name: 'message-zone', claim: true, reads: wall.slice() },
    { name: 'message-peel', reads: wall.slice() },
    { name: 'other', reads: ['content/js/content-app.js'] }
  ];
  const onlyWall = sel.selectShipSuitesWithReport(fake, [wallSample], { domains: [] });
  const namesOnly = (onlyWall.suites || []).map(function (s) { return s.name; });
  const mixed = sel.selectShipSuitesWithReport(fake, [wallSample, 'content/js/content-app.js'], { domains: [] });
  const namesMixed = (mixed.suites || []).map(function (s) { return s.name; });
  pass('L2 离开全量不得空 claim 防：围墙改动仍跑邻居',
    claimed && onlyWall.report && onlyWall.report.claimExclusive === true
    && namesOnly.indexOf('message-zone') >= 0
    && namesOnly.indexOf('floor') >= 0
    && namesOnly.indexOf('message-peel') < 0
    && namesMixed.indexOf('message-peel') >= 0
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
    && ready.productHitsExpireClean(wallProd.concat(['content/js/content-app.js']), claimedWall) === true
    && surface.isProductFile(wallProd[0]) === true
    && !/"claim"\s*:\s*false/.test(suiteJson));

  return { ok: red === 0, red: red, lines: lines, wall: wall.length, leakList: leaks };
}

module.exports = { name: SUITE_KEY, run: run };

if (require.main === module) {
  const r = run();
  process.exit(r.ok ? 0 : 1);
}
