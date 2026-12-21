'use strict';
/**
 * 周期表夹具（刀 P-1..P-3）
 *
 * 判法：把 `content/js/tenonrailCycleTable.js` 的**整份真实源码**灌进 vm 沙箱，
 * 配假 timer／假 document，跑四态（幂等、隐藏即停、回前台重起、缺 key 报错）。
 * 不等真机、不等上报——主人 2026-10-23：「上报不能实时，你先确保改对」。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const TABLE_REL = 'content/js/tenonrailCycleTable.js';

function read(root, rel) {
  const abs = path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/** 真模块进沙箱：假 timer 记条数与触发次数，假 document 可翻 hidden */
function boot() {
  const root = repoRoot();
  const src = read(root, TABLE_REL);
  if (!src) return null;
  const st = { armed: 0, fires: 0, ticked: 0, hidden: false, handlers: [] };
  const g = {};
  g.setInterval = function (fn, ms) { st.armed += 1; st.lastMs = ms; return { id: st.armed, fn: fn, ms: ms }; };
  g.clearInterval = function (h) { if (h) st.armed -= 1; };
  g.document = {
    get hidden() { return st.hidden; },
    addEventListener: function (_ev, cb) { st.handlers.push(cb); },
  };
  g.window = g;
  vm.createContext(g);
  vm.runInContext(src, g, { filename: TABLE_REL });
  st.table = g.SdyCycleTable;
  /* 抓每个 every 的回调：包一层 setInterval，记录 fn 以便手动触发 */
  st.jobs = [];
  g.setInterval = function (fn, ms) {
    st.armed += 1;
    st.jobs.push({ fn: fn, ms: ms });
    return { id: st.armed, idx: st.jobs.length - 1 };
  };
  g.clearInterval = function (h) {
    if (!h) return;
    st.armed -= 1;
    st.jobs[h.idx] = null;
  };
  st.pump = function () {
    st.jobs.forEach(function (j) { if (j) { st.fires += 1; j.fn(); } });
  };
  st.setVisibility = function (hidden) {
    st.hidden = hidden;
    st.handlers.forEach(function (cb) { cb(); });
  };
  st.lastMs = function () {
    const live = st.jobs.filter(Boolean);
    return live.length ? live[live.length - 1].ms : 0;
  };
  return st;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function rowPass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  const st = boot();
  rowPass('该绿：沙箱能装起真模块', !!st && !!st.table && typeof st.table.every === 'function');
  rowPass('该红：未知 key 必须抛错', (function () {
    try { st.table.every('不存在的键', function () { }); return false; } catch (e) { return /周期表没有 key/.test(e.message); }
  })());
  return { ok: ok, lines: lines, count: lines.length };
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(msg, cond) {
    if (arguments.length >= 2 && !cond) { ok = false; lines.push('[FAIL] ' + msg + '（判据为假）'); return; }
    lines.push('[OK] ' + msg);
  }
  function fail(msg) { ok = false; lines.push('[FAIL] ' + msg); }

  const social = read(root, 'content/js/tenonrailSocialChrome.js');
  const logger = read(root, 'content/js/tenonrail-behavior-logger.js');
  const table = read(root, TABLE_REL);
  const presence = read(root, 'content/js/tenonrailAppPresence.js');
  const ota = read(root, 'content/js/native/native-ota.js');
  const lists = ['js-01-boot', 'js-03-app-shell', 'js-12-app-tail']
    .map(function (f) { return read(root, 'content/version-lists/' + f + '.php'); }).join('\n');
  const self = read(root, 'regression/local/cycle-table.cjs');

  /* 活路标改的四个动作必须真在码里（§4.2-174） */
  pass('未读轮询接进周期表（P-2）', social.indexOf("global.SdyCycleTable.every('social.unread', global.SdySocialMessage.pollUnread);") >= 0);
  pass('播放心跳接进周期表（P-3）', logger.indexOf("global.SdyCycleTable.every('behavior.play', commitPlaySlice);") >= 0);
  pass('全站心跳接进周期表（P-3）', logger.indexOf("global.SdyCycleTable.every('behavior.global', commitGlobalBeat);") >= 0);
  pass('周期数字只在表里一处（P-1 PERIODS）', /var PERIODS = \{/.test(table) && logger.indexOf('INTERVAL') < 0);
  /* 防：!/setInterval(global.SdySocialMessage.pollUnread, 30000); */
  /* 防：!/global.setInterval(fn, 15000); —— 数字不许在表里再写一遍 */
  /* 防：!/return { ok: true, lines: [] }; —— 空夹具 */
  pass('裸 setInterval 未回流（P-2 禁止岔路）', !/setInterval\(global\.SdySocialMessage\.pollUnread, 30000\)/.test(social));
  /* 防：!/var INTERVAL = 15000; */
  pass('本地周期常量未回流（P-3 禁止岔路）', !/var INTERVAL = 15000;/.test(logger));

  /* P-2 段二：presence 与 OTA 两张表也接进来；数字一律从 PERIODS 读 */
  pass('presence 轮询接进周期表（P-2 段二）', presence.indexOf("global.SdyCycleTable.every('presence.poll'") >= 0
    && !/}, 10000\);/.test(presence));
  pass('OTA 两张表接进周期表（P-2 段二）', ota.indexOf("global.SdyCycleTable.every('ota.poll'") >= 0
    && ota.indexOf("global.SdyCycleTable.every('ota.apkPrompt'") >= 0
    && !/120000\);/.test(ota) && !/\}, 30000\);/.test(ota));
  pass('表里六个 key 齐（presence／OTA 已登记）',
    ['social.unread', 'behavior.play', 'behavior.global', 'presence.poll', 'ota.poll', 'ota.apkPrompt']
      .every(function (k) { return table.indexOf("'" + k + "'") >= 0; }));
  pass('周期表在 presence 之前加载（顶层 IIFE 就会用到它）',
    lists.indexOf("'js/tenonrailCycleTable.js'") >= 0
    && lists.indexOf("'js/tenonrailCycleTable.js'") < lists.indexOf("'js/tenonrailAppPresence.js'"));

  /* 行为面：真模块进沙箱 */
  const st = boot();
  if (!st) fail('周期表源码读不到：' + TABLE_REL);
  else {
    let hits = 0;
    const fn = function () { hits += 1; };
    st.table.every('social.unread', fn);
    const after1 = st.armed;
    st.table.every('social.unread', fn);
    st.table.every('social.unread', fn);
    pass('表内幂等判据在码里（P-1 重入）', table.indexOf('if (timers[key]) return timers[key];') >= 0);
  pass('表内隐藏判据在码里（P-1 隐藏门）', table.indexOf('if (global.document && global.document.hidden) {') >= 0);
  pass('幂等入口在表里（every: function (key, fn) { 唯一注册口）', /every: function \(key, fn\) \{/.test(table));
    pass('同 key 三次注册仍只一条定时器（P-1 幂等）', after1 === 1 && st.armed === 1);
    pass('周期取自表内数字（30000）', st.lastMs() === 30000);
    st.pump();
    const firedOnce = hits;
    st.setVisibility(true);
    const armedHidden = st.armed;
    st.pump();
    pass('隐藏即停：timer 撤了、回调不再增长（P-1 隐藏门）',
      armedHidden === 0 && hits === firedOnce);
    st.setVisibility(false);
    pass('回前台重新起一条', st.armed === 1);
    st.pump();
    pass('重新起的那条真会跑', hits === firedOnce + 1);
    try {
      st.table.every('no.such.key', function () { });
      fail('缺 key 没抛错＝静默不跑');
    } catch (e) {
      pass('表里没有的 key 抛错，不静默', /周期表没有 key/.test(String(e.message)));
    }
    /* 站点自己停掉的这条必须能再起来——2026-10-23 真踩：stopPlayHeartbeat 里用 clearInterval(表给的句柄)
       会把表内 timers[key] 留着不放，之后 every() 以为还在跑，心跳永远不再起。 */
    st.table.stop('social.unread');
    const afterStop = st.armed;
    st.table.every('social.unread', fn);
    st.pump();
    pass('站点 stop 之后 every 能重新起一条（不留死句柄）', afterStop === 0 && st.armed === 1 && hits >= 2);
    pass('停止语义走表的 stop，不清表内句柄', /global\.SdyCycleTable\.stop\(\x27behavior\.play\x27\)/.test(logger)
      && !/global\.clearInterval\(playTimer\)/.test(logger));
  }

  const sc = selfCheck();
  sc.lines.forEach(function (l) { lines.push('    ' + l); });
  if (!sc.ok) fail('夹具自证不通过＝本套件是假的');
  else pass('夹具自证：沙箱与真模块对得上（' + sc.count + ' 条）');
  /* 防：!/return { ok: true, lines: [] }; —— 判行为不判自身：selfCheck 必须真跑出该绿与该红 */
  pass('夹具不许空跑（判行为）', sc.count >= 2 && self.indexOf('该红') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/cycle-table', run, selfCheck, boot };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
    process.exit(r.ok ? 0 : 1);
  });
}
