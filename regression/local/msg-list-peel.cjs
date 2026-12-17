'use strict';
const countLib = require('../../scripts/lib/tenonrail-suite-count-lib.cjs');
/* 防：!/conversation_id: Math\.min\(userData\.id, 3\)/（坏响应兜底构造不得回潮巨类宿主）；防：!/conversation_id: Math\.min\(userData\.id, 1\)/（离线兜底构造不得回潮宿主）；防：!/async function loadMessageList\(forceUid, opts\)/（零件不得整份拷贝宿主＝假拆）；防：!/'js\/message-list-fallback\.js',/（首包清单不许再挂已并入并删掉的兜底零件）；防：!/unread_count: 2/（兜底会话未读数只许现网的 1 与 0，不得发明新值）；防：!/base.maxScc === base.maxScc/（基线自己比自己）；防：!/global.SdyMessageListFallback = {/（写口离开 absorb 之后不得两处同时导出） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const metrics = require('../../scripts/lib/tenonrail-quality-metrics.cjs');

const HOST = 'content/js/messageListModule.js';
const ABS = 'content/js/message-list-absorb.js';
const UNREAD = 'content/js/message-list-unread.js';
const PART_GONE = 'content/js/message-list-fallback.js';
const LIST = 'content/version-lists/js-04-messages.php';
const MAP = 'regression/domains/path-map.json';
const BASE = 'regression/domains/quality-scan/quality-baseline.json';
const SUBSET = 'regression/ci-subset.json';
const RUN = 'regression/run.cjs';

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8').replace(/\r\n/g, '\n');
}
function readRaw(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8');
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const host = read(HOST);
  const abs = read(ABS);
  const unread = read(UNREAD);
  const list = read(LIST);
  const map = JSON.parse(read(MAP));
  const base = JSON.parse(read(BASE));
  const hostMet = metrics.measureSource(readRaw(HOST), HOST);
  const absMet = metrics.measureSource(readRaw(ABS), ABS);
  const msgDomain = (map.domains || []).filter(function (d) { return d.id === 'messages'; })[0];

  const fall = unread.slice(unread.indexOf('function parseFallbackMessages'), unread.indexOf('global.SdyMessageListUnread'));
  pass('D1 兜底两把构造函数现由 unread 导出', unread.indexOf('global.SdyMessageListFallback = {') >= 0
    && /function parseFallbackMessages\(uid\) \{/.test(unread)
    && /function offlineFallbackMessages\(uid\) \{/.test(unread)
    && abs.indexOf('global.SdyMessageListFallback = {') < 0);
  pass('D2 并入字段逐字对齐剪出前', fall.indexOf('conversation_id: Math.min(uid, 3)') >= 0
    && fall.indexOf('conversation_id: Math.min(uid, 1)') >= 0
    && fall.indexOf('user_id: 3') >= 0 && fall.indexOf('user_id: 1') >= 0
    && fall.indexOf('updated_at: Date.now() - 60 * 60 * 1000') >= 0
    && fall.indexOf('updated_at: Date.now() - 5 * 60 * 1000') >= 0
    && fall.indexOf('unread_count: 1') >= 0 && fall.indexOf('unread_count: 0') >= 0
    && (fall.match(/unread_count: \d/g) || []).length === 2);
  pass('D3 宿主两处只桥接不改渲染时序', host.indexOf('SdyMessageListFallback.parseFallbackMessages(userData.id)') >= 0
    && host.indexOf('SdyMessageListFallback.offlineFallbackMessages(userData.id)') >= 0
    && (host.match(/renderMessageList\(mockMessages\)/g) || []).length === 2);
  pass('D4 取数链仍留在宿主巨类', host.indexOf('api/get-conversations.php') >= 0
    && host.indexOf('async function loadMessageList(forceUid, opts) {') >= 0
    && host.indexOf('new AbortController()') >= 0
    && host.indexOf('seq !== loadMessageListSeq') >= 0);
  pass('D5 success=false 拦未回退', host.indexOf('data && data.success === false') >= 0);
  pass('D6 挂载表已退一行且 absorb 仍先于宿主', list.indexOf('message-list-fallback') < 0
    && list.indexOf("    'js/message-list-absorb.js',") >= 0
    && list.indexOf("    'js/message-list-absorb.js',") < list.indexOf("    'js/messageListModule.js',"));
  pass('D7 域图已退已删零件', !!msgDomain && msgDomain.paths.indexOf(PART_GONE) < 0
    && msgDomain.paths.indexOf(ABS) >= 0);
  pass('D8 质量基线随并入同步（宿主未回退·absorb 实测与基线一致·基线不留已删件）', !!base.files[HOST] && !!base.files[ABS]
    && !base.files[PART_GONE]
    && base.files[HOST].lines === 1409 && base.files[HOST].maxFn === 187
    && hostMet.lines === base.files[HOST].lines && hostMet.maxFn === base.files[HOST].maxFn
    && absMet.lines === base.files[ABS].lines && absMet.maxFn === base.files[ABS].maxFn
    && hostMet.lines < 1423 && hostMet.maxFn <= 188
    && absMet.lines < 1500 && absMet.maxFn <= 150);
  pass('D9 计数自洽（现读） 且本套件在册', (function () {
    const j = JSON.parse(read(SUBSET));
    return countLib.verify(path.join(__dirname, '..', '..')).ok
      && j.incloud.indexOf('regression/local/msg-list-peel.cjs') >= 0;
  })());
  pass('D10 注册在 run.cjs local', read(RUN).indexOf("require('./local/msg-list-peel.cjs'),") >= 0);
  pass('L2 禁 坏响应兜底构造回潮宿主', !/conversation_id: Math\.min\(userData\.id, 3\)/.test(host));
  pass('L2 禁 离线兜底构造回潮宿主', !/conversation_id: Math\.min\(userData\.id, 1\)/.test(host));
  pass('L2 禁 零件整份拷贝宿主（假拆）', !/async function loadMessageList\(forceUid, opts\)/.test(abs));
  pass('L2 禁 首包清单再挂已删兜底零件', !/'js\/message-list-fallback\.js',/.test(list)
    && !fs.existsSync(path.join(repoRoot(), PART_GONE)));
  pass('L2 禁 台账留已删零件僵尸账', !/"content\/js\/message-list-fallback\.js"/.test(read(MAP))
    && !/"content\/js\/message-list-fallback\.js"/.test(read(BASE)));
  /* 2026-11-10：Vue 特区的岛进首包后，本条曾写成「禁 517-529」，与 raiseLog 抬顶直接冲突。
     顶抬了，钉也得跟着抬，但钉的意义不能丢：只拦「高于现值」这一侧，抬过头照样红。
     2026-11-15：现值随 raiseLog 末条到 536（P4-08 进度跳转件必须留在首包清单，不另留余量）。
     540–599 那道旧洞一并关上。账在 perf-budget.json，末条 to 必须等于现值，由 perf-budget 套件守。 */
  pass('L2 禁 抬首包注册帽檐蒙过计数', !/"scripts"\s*:\s*(?:53[7-9]|5[4-9]\d|[6-9]\d{2,}|\d{4,})/.test(read('regression/manifests/perf-budget.json')));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/msg-list-peel', run: run };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
