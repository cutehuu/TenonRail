'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 防：!/known-red/；防：!/const rows = \[\];/；防：!/read\('scripts\/tenonrail-ui-matrix\.cjs'\)/；防：!/profileName\.textContent\s*=\s*''/；防：!/entry\.thumb\s*=\s*''/；防：!/profile-guest-stuck/ */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const tool = require('../../scripts/tenonrail-ui-matrix.cjs');
const EVIDENCE = 'regression/emu/evidence/ui-smoke-2026-10-31.json';
const BASE = 'regression/domains/ui-matrix-baseline.json';
function read(rel) { return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel), 'utf8'); }
function json(rel) { return JSON.parse(read(rel)); }
async function run() {
  const lines = []; let ok = true;
  function pass(n, c) { if (c) lines.push('[OK] ' + n); else { ok = false; lines.push('[FAIL] ' + n); } }
  const ev = json(EVIDENCE);
  const base = json(BASE);
  const view = read('content/js/tenonrailProfileView.js');
  const mode = read('content/player-shell/mode/playerModeSheet.js');
  const msg = read('content/js/messageListModule.js');
  const notif = read('content/js/notificationModule.js');
  const cache = read('content/js/tenonrailContentAudioCache.js');
  const theme = read('content/js/tenonrailThemeEngine.js');
  function maybe(rel) { try { return json(rel); } catch (e) { return null; } }
  const states = maybe('regression/emu/evidence/ui-states-2026-10-31.json');
  const themes = maybe('regression/emu/evidence/ui-themes-2026-10-31.json');
  const web = maybe('regression/emu/evidence/web-ui-2026-10-31.json');
  const src = read('scripts/tenonrail-ui-matrix.cjs');
  const reds = tool.collect(ev, { view: view, mode: mode });
  const checks = reds.map(function (r) { return r.check; });
  pass('E1 真实证据可读', !!(ev.profile && ev.profile.username) && Array.isArray(ev.previews) && ev.previews.length >= 10);
  pass('E2 产品锚在行级', view.indexOf("el.profileName.textContent = '游客'") >= 0 && mode.indexOf("thumbStableKey('preview'") >= 0);
  const retired = ['profile-guest-stuck', 'profile-content-timeout', 'profile-name-mismatch', 'preview-cover-invisible', 'preview-dead-host'];
  const baseChecks = (Array.isArray(base['known-red']) ? base['known-red'] : []).map(function (b) { return b.check; });
  pass('E3 证据红都有基线依据且已修项不再出现', Array.isArray(ev.previews) && ev.previews.length >= 10 && Array.isArray(base['known-red']) && base['known-red'].length >= 2 && checks.every(function (c) { return baseChecks.indexOf(c) >= 0; }) && baseChecks.every(function (c) { return retired.indexOf(c) < 0; }) && retired.every(function (c) { return checks.indexOf(c) < 0; }));
  pass('E4 基线非空且每条有证据依据/或 T5C', Array.isArray(base['known-red']) && base['known-red'].length >= 2 && base['known-red'].every(function (b) { return b.id === 'T5C' || checks.indexOf(b.check) >= 0; }));
  pass('E5 负向：断证据红', tool.collect({}, { view: '', mode: '' }).length >= 2);
  pass('L2 禁空跑 rows=[]', !/const rows = \[\];/.test(src));
  pass('L2 禁自读脚本', !/read\('scripts\/tenonrail-ui-matrix\.cjs'\)/.test(src));
  pass('L2 禁清空 heroName', !/profileName\.textContent\s*=\s*''/.test(view));
  pass('L2 禁清空预览 thumb', !/entry\.thumb\s*=\s*''/.test(mode));
  const extra = tool.collectExtra(states, themes, web, { msg: msg, notif: notif, cache: cache, theme: theme });
  const ex = extra.map(function (r) { return r.check; });
  pass('X1 四态证据', !!(states && states.states && states.states.loading && states.states.loading.observed && states.states.empty && states.states.empty.observed && states.states.error && states.states.error.blocked && states.states.offline && states.states.offline.blocked));
  pass('X2 主题分母', !!(themes && themes.builtin && themes.builtin.length === 7 && themes.catalog && themes.catalog.length === 14 && themes.covered && themes.covered.length >= 20));
  pass('X3 Web 读数', !!(web && (web.status === 200 || web.status === 302) && web.anchors && web.anchors.emptyState >= 1 && web.catalog && web.catalog.count >= 14));
  pass('X4 产品锚在行级', msg.indexOf('正在加载消息...') >= 0 && notif.indexOf('暂无评论通知') >= 0 && notif.indexOf('加载失败') >= 0 && cache.indexOf('暂无离线音频') >= 0 && theme.indexOf('BUILTIN_IDS') >= 0);
  pass('X5 阻塞入基线', ex.indexOf('state-error-blocked') >= 0 && ex.indexOf('state-offline-blocked') >= 0 && Array.isArray(base['known-red']) && base['known-red'].filter(function (b) { return b.id === 'T5C'; }).length >= 2);
  pass('X6 负向：缺证据红', tool.collectExtra(null, null, null, { msg: '', notif: '', cache: '', theme: '' }).length >= 5);
  pass('E6 注册', read('regression/run.cjs').indexOf("require('./local/ui-matrix.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/ui-matrix', run: run };
if (require.main === module) run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
