'use strict';
/* 防：!/(?:asset-manifest|get-conversations|get-unread-messages|native-ota-manifest|release-promote|release-promote-progress|skin-pack|moments)\.php/（8 动态点名）；防：!/200错误体/；防：!/success/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const dyn = require('../../scripts/tenonrail-api-dynamic-keys.cjs');

const BASE = 'regression/domains/api-dynamic-keys.json';
const EXPECT = {
  counts: { endpoints: 8, resolved: 6, runtime: 1, router: 1, keys: 25, unreadKeys: 6 },
  rows: [
    { file: 'api/asset-manifest.php', family: '裸success', mode: 'resolved', keys: ['success', 'scope', 'revision', 'asset_count', 'assets'] },
    { file: 'api/get-conversations.php', family: '裸success', mode: 'resolved', keys: ['conversations'] },
    { file: 'api/get-unread-messages.php', family: '裸success', mode: 'resolved', keys: ['unread_count'] },
    { file: 'api/native-ota-manifest.php', family: '裸success', mode: 'runtime', keys: ['success', 'revision', 'bundle_base', 'file_count', 'files', 'apk_version_name', 'apk_url', 'apk_url_oss', 'apk_filename', 'min_shell_code'], staticKeys: ['success'], runtimeKeys: ['revision', 'bundle_base', 'file_count', 'files', 'apk_version_name', 'apk_url', 'apk_url_oss', 'apk_filename', 'min_shell_code'] },
    { file: 'api/release-promote.php', family: '裸success', mode: 'resolved', keys: ['success', 'message', 'revision', 'done', 'total', 'pct', 'stable_version_name', 'stable_version_code', 'stable_ota_revision'] },
    { file: 'api/release-promote-progress.php', family: '裸success', mode: 'resolved', keys: ['success', 'done', 'total', 'pct'] },
    { file: 'api/skin-pack.php', family: '裸ok', mode: 'resolved', keys: ['ok', 'reason', 'url'] },
    { file: 'api/moments.php', family: '裸success', mode: 'router', keys: [] }
  ],
  keys: ['apk_filename', 'apk_url', 'apk_url_oss', 'apk_version_name', 'asset_count', 'assets', 'bundle_base', 'conversations', 'done', 'file_count', 'files', 'message', 'min_shell_code', 'ok', 'pct', 'reason', 'revision', 'scope', 'stable_ota_revision', 'stable_version_code', 'stable_version_name', 'success', 'total', 'unread_count', 'url'],
  unread: ['asset_count', 'assets', 'bundle_base', 'file_count', 'apk_version_name', 'stable_version_code']
};

function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel), rel), 'utf8'); }
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const base = JSON.parse(read(BASE));
  const live = dyn.build(dyn.clientFiles());
  pass('D1 计数 8/6/1/1/25/6', JSON.stringify(live.counts) === JSON.stringify(EXPECT.counts) && JSON.stringify(base.counts) === JSON.stringify(EXPECT.counts));
  pass('D2 8 行键表点名', JSON.stringify(live.rows) === JSON.stringify(EXPECT.rows));
  pass('D3 25 键点名', JSON.stringify(Object.keys(live.keys).sort()) === JSON.stringify(EXPECT.keys));
  pass('D4 7 无读方键点名', JSON.stringify(Object.keys(live.keys).filter(function (k) { return !live.keys[k].readers.length; })) === JSON.stringify(EXPECT.unread));
  pass('D5 每键有目标与读方数组', Object.keys(live.keys).every(function (k) { return typeof live.keys[k].target === 'string' && live.keys[k].target.length > 0 && Array.isArray(live.keys[k].readers); }));
  pass('D6 信封目标统一 success', ['success', 'ok'].every(function (k) { return live.keys[k] && live.keys[k].target.indexOf('统一 success') === 0; }));
  const anchors = dyn.checkAnchors();
  pass('D7 8 锚原文在位', anchors.length === 0);
  if (anchors.length) anchors.forEach(function (x) { lines.push('[FAIL] ' + x); });
  const drift = dyn.judge(base, live);
  pass('D8 基线零漂移', drift.length === 0);
  if (drift.length) drift.forEach(function (x) { lines.push('[FAIL] ' + x); });
  const badBase = JSON.parse(JSON.stringify(base));
  delete badBase.keys[Object.keys(badBase.keys)[0]];
  pass('D9 负向：缺键红', dyn.judge(badBase, live).length > 0);
  const badLive = JSON.parse(JSON.stringify(live));
  badLive.keys.zz_unregistered = { endpoints: ['api/x.php'], readers: [], target: '保持' };
  pass('D10 负向：新键红', dyn.judge(base, badLive).length > 0);
  pass('D11 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/n2-route-batch4-2b.cjs'),") >= 0);
  const baseSrc = read(BASE);
  const BRIDGE = 'content/js/native/native-player-bridge.js';
  pass('D12 min_shell_code 读方恰＝桥件一件（契约并入既有节点，不另立文件）',
    JSON.stringify(((live.keys || {}).min_shell_code || {}).readers || []) === JSON.stringify([BRIDGE]));
  pass('D13 基线登记面随实物（同笔读方入册，不另建第二本账）',
    JSON.stringify(((base.keys || {}).min_shell_code || {}).readers || []) === JSON.stringify([BRIDGE]));
  pass('L2 禁 基线键表被清空', !/keys:\s*\{\s*\}/.test(baseSrc));
  pass('L2 禁 基线行被清空', !/rows:\s*\[\s*\]/.test(baseSrc));
  pass('L2 禁 把 min_shell_code 的读方写回空数组冒充零漂移', !/"min_shell_code":[\s\S]{0,180}"readers":\s*\[\s*\]/.test(baseSrc));
  const selfSrc2b = read('regression/local/n2-route-batch4-2b.cjs');
  const CAT = 'regression/local/accept-node-probes.json';
  const cat = JSON.parse(read(CAT));
  const catNodes = Array.isArray(cat.nodes) ? cat.nodes : [];
  const mine = catNodes.filter(function (n) { return n.probe === 'shell-contract.refuse'; });
  pass('D14 契约探针已在册（accept 钩子不许无目录登记，且落点＝桥件一件）',
    mine.length === 1 && mine[0].file === BRIDGE);
  pass('D15 在册条目 file 非空（目录不许只记名不记落点件）',
    mine.every(function (n) { return typeof n.file === 'string' && n.file.length > 0 && n.file.indexOf('content/js/') === 0; }));
  pass('L2 禁 申报面把无读方键数回写成七（＝把新读方从申报里抹掉）', !/unreadKeys: ?7/.test(selfSrc2b));
  pass('L2 禁 EXPECT.unread 写回七键（＝把新读方抹掉）', !/unread: \[[^\]]*'min_shell_code'[^\]]*\]/.test(selfSrc2b));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/n2-route-batch4-2b', run: run };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
