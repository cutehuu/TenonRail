#!/usr/bin/env node
'use strict';
/* 只读：8 个动态裸成功体的键/读方/锚，对照基线。 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = require('../regression/lib/product-root.cjs').productRoot(ROOT);
const OUT = 'regression/domains/api-dynamic-keys.json';

const ROWS = [
  {
    file: 'api/asset-manifest.php',
    family: '裸success',
    mode: 'resolved',
    keys: ['success', 'scope', 'revision', 'asset_count', 'assets'],
    anchor: 'includes/tenonrail_asset_manifest_core.php:106',
    text: "'success' => true,",
    note: 'asset manifest 成功返回'
  },
  {
    file: 'api/get-conversations.php',
    family: '裸success',
    mode: 'resolved',
    keys: ['conversations'],
    anchor: 'api/get-conversations.php:134',
    text: "sdy_api_json(['conversations' => $conversations]);",
    note: '成功体无 success 标志'
  },
  {
    file: 'api/get-unread-messages.php',
    family: '裸success',
    mode: 'resolved',
    keys: ['unread_count'],
    anchor: 'api/get-unread-messages.php:63',
    text: "sdy_api_json(['unread_count' => $totalUnread]);",
    note: '成功体无 success 标志'
  },
  {
    file: 'api/native-ota-manifest.php',
    family: '裸success',
    mode: 'runtime',
    staticKeys: ['success'],
    runtimeKeys: ['revision', 'bundle_base', 'file_count', 'files', 'apk_version_name', 'apk_url', 'apk_url_oss', 'apk_filename', 'min_shell_code'],
    keys: ['success', 'revision', 'bundle_base', 'file_count', 'files', 'apk_version_name', 'apk_url', 'apk_url_oss', 'apk_filename', 'min_shell_code'],
    anchor: 'api/native-ota-manifest.php:38',
    text: "sdy_api_json($out, empty($out['success']) ? 404 : 200, null, 'private, no-store, max-age=0, must-revalidate');",
    note: 'manifest JSON 驱动，只有 success 静态'
  },
  {
    file: 'api/release-promote.php',
    family: '裸success',
    mode: 'resolved',
    keys: ['success', 'message', 'revision', 'done', 'total', 'pct', 'stable_version_name', 'stable_version_code', 'stable_ota_revision'],
    anchor: 'includes/tenonrail_release_promote_run.php:239',
    text: "'success' => true,",
    note: '转正式线成功返回'
  },
  {
    file: 'api/release-promote-progress.php',
    family: '裸success',
    mode: 'resolved',
    keys: ['success', 'done', 'total', 'pct'],
    anchor: 'api/release-promote-progress.php:19',
    text: "sdy_api_json($prog, 200, null, 'no-store');",
    note: '进度读取 + success'
  },
  {
    file: 'api/skin-pack.php',
    family: '裸ok',
    mode: 'resolved',
    keys: ['ok', 'reason', 'url'],
    anchor: 'api/skin-pack.php:14',
    text: "['ok' => $ok, 'reason' => $reason, 'url' => $url],",
    note: '签名成功/失败同形'
  },
  {
    file: 'api/moments.php',
    family: '裸success',
    mode: 'router',
    keys: [],
    anchor: 'api/moments.php:16',
    text: "require __DIR__ . '/moments/actions/' . $action . '.php';",
    note: '路由，成功体在 9 个 action 文件（4-2a 已覆盖）'
  }
];

function walk(dir, out, filter) {
  fs.readdirSync(dir).forEach(function (name) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, out, filter);
    else if (filter(name)) out.push(full);
  });
  return out;
}
function clientFiles() {
  // vue-islands 是打包产物和岛宿主，.scope/.message/.done 不是动态成功体读方。
  return walk(path.join(SOURCE, 'content', 'js'), [], function (n) { return n.endsWith('.js') && !/\.min\.js$/.test(n); })
    .filter(function (f) { return f.replace(/\\/g, '/').indexOf('/vue-islands/') < 0; });
}
function readersFor(key, files) {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('\\.' + esc + '\\b|\\[\\s*[\'"]' + esc + '[\'"]\\s*\\]');
  return files.filter(function (f) { return re.test(fs.readFileSync(f, 'utf8')); })
    .map(function (f) { return path.relative(SOURCE, f).replace(/\\/g, '/'); }).sort();
}
function checkAnchors() {
  const fails = [];
  ROWS.forEach(function (r) {
    const at = r.anchor.lastIndexOf(':');
    const file = r.anchor.slice(0, at);
    const line = Number(r.anchor.slice(at + 1));
    const abs = path.join(SOURCE, file.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) { fails.push('锚文件不存在 ' + r.anchor); return; }
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    if ((lines[line - 1] || '').indexOf(r.text) < 0) fails.push('锚原文不在 ' + r.anchor);
  });
  return fails;
}
function build(files) {
  const keyMap = {};
  ROWS.forEach(function (r) {
    r.keys.forEach(function (k) {
      const row = keyMap[k] = keyMap[k] || { endpoints: [], readers: [] };
      if (row.endpoints.indexOf(r.file) < 0) row.endpoints.push(r.file);
    });
  });
  Object.keys(keyMap).sort().forEach(function (k) {
    keyMap[k].readers = readersFor(k, files);
    keyMap[k].target = k === 'success' || k === 'ok'
      ? '统一 success（4-3 定案）'
      : (keyMap[k].readers.length ? '保持' : '保持（无读方，待核）');
  });
  const rows = ROWS.map(function (r) {
    const out = { file: r.file, family: r.family, mode: r.mode, keys: r.keys.slice() };
    if (r.mode === 'runtime') out.staticKeys = r.staticKeys.slice();
    if (r.mode === 'runtime') out.runtimeKeys = r.runtimeKeys.slice();
    return out;
  });
  return {
    version: 1,
    scope: '裸三族动态/路由成功体',
    rows: rows,
    keys: keyMap,
    counts: {
      endpoints: rows.length,
      resolved: rows.filter(function (r) { return r.mode === 'resolved'; }).length,
      runtime: rows.filter(function (r) { return r.mode === 'runtime'; }).length,
      router: rows.filter(function (r) { return r.mode === 'router'; }).length,
      keys: Object.keys(keyMap).length,
      unreadKeys: Object.keys(keyMap).filter(function (k) { return keyMap[k].readers.length === 0; }).length
    }
  };
}
function judge(base, live) {
  const fails = [];
  if (!base || base.version !== 1) fails.push('基线缺/版本不对');
  if (JSON.stringify(base.rows) !== JSON.stringify(live.rows)) fails.push('8 行键表漂移');
  Object.keys(base.keys || {}).forEach(function (k) {
    if (!live.keys[k]) fails.push('键消失 ' + k);
    else if (JSON.stringify(base.keys[k].readers) !== JSON.stringify(live.keys[k].readers)) fails.push('读方漂移 ' + k);
    else if (base.keys[k].target !== live.keys[k].target) fails.push('目标键漂移 ' + k);
  });
  Object.keys(live.keys).forEach(function (k) { if (!base.keys[k]) fails.push('新键未登记 ' + k); });
  if (JSON.stringify(base.counts) !== JSON.stringify(live.counts)) fails.push('计数不符');
  return fails;
}
function main() {
  const files = clientFiles();
  const live = build(files);
  const anchors = checkAnchors();
  if (anchors.length) {
    anchors.forEach(function (f) { console.error('[FAIL] ' + f); });
    process.exit(1);
  }
  const abs = path.join(ROOT, OUT);
  if (process.argv.indexOf('--write') >= 0) {
    const before = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
    const eol = before?.includes('\r\n') ? '\r\n' : '\n';
    const next = JSON.stringify(live, null, 2).replace(/\n/g, eol) + eol;
    require('./lib/tenonrail-domain-book-output.cjs').publish(ROOT, 'tenonrail-api-dynamic-keys', [{file:OUT, before, next}]);
    console.log('[OK] 写出 ' + OUT + ' endpoints=' + live.counts.endpoints + ' keys=' + live.counts.keys + ' unread=' + live.counts.unreadKeys);
    return;
  }
  const base = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const fails = judge(base, live);
  if (fails.length) {
    fails.forEach(function (f) { console.error('[FAIL] ' + f); });
    process.exit(1);
  }
  console.log('[OK] 动态成功体 ' + live.counts.endpoints + ' 端点/' + live.counts.keys + ' 键；无读方 ' + live.counts.unreadKeys);
}
if (require.main === module) main();
module.exports = { build: build, judge: judge, checkAnchors: checkAnchors, clientFiles: clientFiles, ROWS: ROWS };
