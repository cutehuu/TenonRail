#!/usr/bin/env node
'use strict';
/* UI 状态/资产矩阵：读真实 AVD ui-smoke 证据＋产品锚，不再空跑 rows=[]。 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE = 'regression/emu/evidence/ui-smoke-2026-10-31.json';
const BASE = 'regression/domains/ui-matrix-baseline.json';
const STATES = 'regression/emu/evidence/ui-states-2026-10-31.json';
const THEMES = 'regression/emu/evidence/ui-themes-2026-10-31.json';
const WEB = 'regression/emu/evidence/web-ui-2026-10-31.json';
const GUEST = /游客|访客/;
function readJson(rel) { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); }
function readText(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
function hostOf(u) {
  try { return new URL(String(u || '')).host; } catch (e) { return ''; }
}
function collect(ev, product) {
  const reds = [];
  const p = (ev && ev.profile) || null;
  if (!p) reds.push({ id: 'A12', check: 'profile-missing', detail: 'no profile row' });
  else {
    if (p.firstText && GUEST.test(String(p.firstText)) && (!p.username || p.finalText === p.firstText)) {
      reds.push({ id: 'A12', check: 'profile-guest-stuck', detail: String(p.finalText || p.firstText) });
    }
    if (!(p.contentMs >= 0) || p.contentMs > 5000) reds.push({ id: 'A12', check: 'profile-content-timeout', detail: String(p.contentMs) });
    if (p.username && p.finalText !== p.username) reds.push({ id: 'A12', check: 'profile-name-mismatch', detail: String(p.finalText || '') });
  }
  if (!(ev && ev.opened && ev.opened.card && ev.opened.previewOpen)) reds.push({ id: 'A13', check: 'preview-not-open', detail: JSON.stringify(ev && ev.opened || {}) });
  const ps = (ev && ev.previews) || [];
  if (!ps.length) reds.push({ id: 'A13', check: 'preview-missing', detail: '0 previews' });
  const invisible = ps.filter(function (x) {
    return !(x.naturalWidth > 0) || !x.visible || !(x.opacity > 0) || !(x.width > 0) || !(x.height > 0);
  });
  if (invisible.length) reds.push({ id: 'A13', check: 'preview-cover-invisible', detail: invisible.map(function (x) { return String(x.id || ''); }).join(',') });
  const dead = ps.filter(function (x) { return hostOf(x.src) === 'example.invalid'; });
  if (dead.length) reds.push({ id: 'A13', check: 'preview-dead-host', detail: dead.map(function (x) { return String(x.id || ''); }).join(',') });
  if (!product || product.view.indexOf("el.profileName.textContent = '游客'") < 0) reds.push({ id: 'A12', check: 'guest-anchor-missing', detail: 'tenonrailProfileView.js' });
  if (!product || product.mode.indexOf("thumbStableKey('preview'") < 0) reds.push({ id: 'A13', check: 'preview-anchor-missing', detail: 'playerModeSheet.js' });
  return reds;
}
function collectExtra(states, themes, web, product) {
  const reds = [];
  const st = (states && states.states) || {};
  ['loading', 'empty', 'error', 'offline'].forEach(function (id) {
    const s = st[id];
    if (!s) reds.push({ id: 'T5C', check: 'state-' + id + '-missing', detail: 'no state row' });
    else if (s.blocked) reds.push({ id: 'T5C', check: 'state-' + id + '-blocked', detail: String(s.reason || 'blocked') });
    else if (!s.observed) reds.push({ id: 'T5C', check: 'state-' + id + '-unobserved', detail: String(s.reason || '') });
    else if (!s.text) reds.push({ id: 'T5C', check: 'state-' + id + '-text-missing', detail: '' });
  });
  if (!themes) reds.push({ id: 'T5C', check: 'themes-missing', detail: 'no theme evidence' });
  else {
    const covered = themes.covered || [];
    const builtin = themes.builtin || [];
    const cat = themes.catalog || [];
    builtin.concat(cat).filter(function (id, i, a) { return a.indexOf(id) === i; }).forEach(function (id) {
      if (id !== 'random' && covered.indexOf(id) < 0) reds.push({ id: 'T5C', check: 'theme-missing:' + id, detail: 'no preview' });
    });
    if (cat.length < 14) reds.push({ id: 'T5C', check: 'catalog-short', detail: String(cat.length) });
  }
  if (!web) reds.push({ id: 'T5C', check: 'web-missing', detail: 'no web evidence' });
  else {
    if (!(web.status === 200 || web.status === 302)) reds.push({ id: 'T5C', check: 'web-status', detail: String(web.status) });
    if (!(web.anchors && web.anchors.emptyState >= 1)) reds.push({ id: 'T5C', check: 'web-empty-anchor', detail: '' });
    if (!(web.catalog && web.catalog.count >= 14)) reds.push({ id: 'T5C', check: 'web-catalog', detail: '' });
  }
  if (!product || product.msg.indexOf('正在加载消息...') < 0) reds.push({ id: 'T5C', check: 'loading-anchor', detail: 'messageListModule.js' });
  if (!product || product.notif.indexOf('暂无评论通知') < 0 || product.notif.indexOf('加载失败') < 0) reds.push({ id: 'T5C', check: 'empty-error-anchor', detail: 'notificationModule.js' });
  if (!product || product.cache.indexOf('暂无离线音频') < 0) reds.push({ id: 'T5C', check: 'offline-anchor', detail: 'tenonrailContentAudioCache.js' });
  if (!product || product.theme.indexOf('BUILTIN_IDS') < 0) reds.push({ id: 'T5C', check: 'theme-anchor', detail: 'tenonrailThemeEngine.js' });
  return reds;
}
function baselineOf(reds) {
  return reds.map(function (r) {
    return { id: r.id, check: r.check, evidence: String(r.detail || r.check), expires: '2026-12-31' };
  });
}
function main() {
  if (!fs.existsSync(path.join(ROOT, EVIDENCE))) {
    console.error('[STOP] evidence missing: ' + EVIDENCE);
    process.exit(2);
  }
  const ev = readJson(EVIDENCE);
  const product = {
    view: readText('content/js/tenonrailProfileView.js'),
    mode: readText('content/player-shell/mode/playerModeSheet.js'),
    msg: readText('content/js/messageListModule.js'),
    notif: readText('content/js/notificationModule.js'),
    cache: readText('content/js/tenonrailContentAudioCache.js'),
    theme: readText('content/js/tenonrailThemeEngine.js'),
  };
  function maybe(rel) { try { return readJson(rel); } catch (e) { return null; } }
  const reds = collect(ev, product).concat(collectExtra(maybe(STATES), maybe(THEMES), maybe(WEB), product));
  if (process.argv.indexOf('--write') >= 0) {
    fs.mkdirSync(path.dirname(path.join(ROOT, BASE)), { recursive: true });
    const out = { version: 1, 'known-red': baselineOf(reds) };
    fs.writeFileSync(path.join(ROOT, BASE), JSON.stringify(out, null, 2) + '\n');
    console.log('[write] known-red=' + out['known-red'].length);
    return;
  }
  const base = readJson(BASE);
  const known = (base && base['known-red']) || [];
  const fresh = reds.filter(function (r) {
    return !known.some(function (b) { return b && b.check === r.check && (!b.id || b.id === r.id); });
  });
  reds.forEach(function (r) { console.log('[RED] ' + r.id + ' ' + r.check + ' ' + String(r.detail || '')); });
  console.log('[matrix] evidence=' + EVIDENCE + ' previews=' + ((ev && ev.previews) || []).length + ' reds=' + reds.length + ' known=' + known.length + ' fresh=' + fresh.length);
  if (fresh.length) process.exit(1);
}
if (require.main === module) main();
module.exports = { collect: collect, collectExtra: collectExtra, baselineOf: baselineOf };
