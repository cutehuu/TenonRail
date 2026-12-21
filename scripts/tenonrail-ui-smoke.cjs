#!/usr/bin/env node
'use strict';
/* UI 首屏/视觉冒烟：个人主页不先闪游客、播放器样式预览封面可见；A12/A13 走 known-red 基线。 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = 'regression/emu/evidence/ui-smoke-2026-10-31.json';
const KNOWN = 'regression/domains/ui-smoke-baseline.json';
const GUEST = /游客|访客/;
const CONTENT_MS = 5000;

function isExpired(entry, now) {
  if (!entry || !entry.expires) return false;
  const t = Date.parse(entry.expires);
  return Number.isFinite(t) && t < (now || Date.now());
}
function judge(ev, baseline, now) {
  const reds = [];
  const p = ev && ev.profile;
  if (!p) reds.push({ check: 'profile-missing', id: 'A12' });
  else {
    if (p.guestBeforeContent) reds.push({ check: 'profile-guest-flash', id: 'A12', detail: String(p.firstText || '') });
    if (!(p.initMs >= 0)) reds.push({ check: 'profile-init-missing', id: 'A12', detail: String(p.initMs) });
    if (!(p.contentMs >= 0) || p.contentMs > CONTENT_MS) reds.push({ check: 'profile-content-timeout', id: 'A12', detail: String(p.contentMs) });
    if (p.finalText !== p.username) reds.push({ check: 'profile-name-mismatch', id: 'A12', detail: String(p.finalText || '') });
  }
  const ps = (ev && ev.previews) || [];
  const op = ev && ev.opened;
  if (op && (!op.card || !op.previewOpen)) reds.push({ check: 'preview-not-open', id: 'A13', detail: JSON.stringify(op) });
  else if (!ps.length) reds.push({ check: 'preview-missing', id: 'A13' });
  ps.forEach(function (x) {
    if (!(x.naturalWidth > 0) || !x.visible || !(x.opacity > 0) || !(x.width > 0) || !(x.height > 0)) {
      reds.push({ check: 'preview-cover-invisible', id: 'A13', detail: String(x.id || '') });
    }
  });
  const base = (baseline && baseline.knownRed) || [];
  const known = [];
  const fresh = [];
  reds.forEach(function (r) {
    const b = base.filter(function (x) { return x && x.check === r.check && (!x.id || x.id === r.id); })[0];
    if (b && !isExpired(b, now)) known.push(r);
    else fresh.push(r);
  });
  base.forEach(function (b) { if (isExpired(b, now)) fresh.push({ check: 'baseline-expired', id: String(b.id || b.check || '') }); });
  return { reds: reds, known: known, fresh: fresh };
}
function loadKnown() {
  const p = path.join(ROOT, KNOWN);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { version: 1, knownRed: [] };
}
function screenshot(name) {
  const dev = path.join(ROOT, 'regression', 'emu', 'evidence', 'ui-smoke-2026-10-31');
  fs.mkdirSync(dev, { recursive: true });
  const adb = process.env.ANDROID_HOME ? path.join(process.env.ANDROID_HOME, 'platform-tools', 'adb.exe') : 'G:\\Android\\Sdk\\platform-tools\\adb.exe';
  const serial = process.env.TENONRAIL_EMU_SERIAL || 'emulator-5554';
  cp.spawnSync(adb, ['-s', serial, 'shell', 'screencap', '-p', '/sdcard/' + name + '.png'], { timeout: 20000 });
  cp.spawnSync(adb, ['-s', serial, 'pull', '/sdcard/' + name + '.png', path.join(dev, name + '.png')], { timeout: 20000 });
}
async function main() {
  const emu = require('./tenonrail-emu-cdp.cjs');
  let ws = await emu.connect();
  ws = (await emu.ensureReady(ws)).ws || ws;
  const prof = await emu.evalIn(ws, `(async function(){
    var u = window.UserInfo || {};
    var t0 = Date.now();
    if (window.switchToPersonalHomePage) window.switchToPersonalHomePage(u.id);
    var first = '', final = '', firstAt = 0, contentAt = -1, initAt = -1;
    while (Date.now() - t0 < ${CONTENT_MS}) {
      if (initAt < 0 && typeof window.initPersonalHomePage === 'function') initAt = Date.now() - t0;
      var el = document.getElementById('heroName');
      var txt = el ? String(el.textContent || '').trim() : '';
      if (txt) {
        if (!first) { first = txt; firstAt = Date.now() - t0; }
        final = txt;
        if (u.username && txt === u.username) { contentAt = Date.now() - t0; break; }
      }
      await new Promise(function(r){ setTimeout(r, 100); });
    }
    var box = document.getElementById('personal-home-container');
    return { username: String(u.username || ''), firstText: first, firstAt: firstAt, finalText: final, contentMs: contentAt, initMs: initAt, overlayVisible: !!(box && !box.hidden && window.getComputedStyle(box).display !== 'none'), guestBeforeContent: !!first && /游客|访客/.test(first) && contentAt > 0 };
  })()`, true, 8000);
  screenshot('home');
  await emu.evalIn(ws, `(function(){ if (window.SdyContentApp && SdyContentApp.openFullPlayer) SdyContentApp.openFullPlayer(); return 1; })()`, false, 5000);
  await emu.sleep(1200);
  await emu.evalIn(ws, `(function(){ if (window.SdyFullPlayerView && SdyFullPlayerView.active) SdyFullPlayerView.active.openModeSheet(); return 1; })()`, false, 5000);
  await emu.sleep(1200);
  const opened = await emu.evalIn(ws, `(function(){
    var btn = document.querySelector('.full-player-mode-option--cloud') || document.querySelector('.full-player-mode-option');
    if (!btn) return { card: false, previewOpen: false };
    btn.click();
    var pv = document.getElementById('full-player-mode-preview');
    return { card: true, previewOpen: !!(pv && !pv.hidden) };
  })()`, false, 5000);
  await emu.sleep(1200);
  const previews = await emu.evalIn(ws, `(function(){
    var out = [];
    var nodes = document.querySelectorAll('.full-player-mode-preview__art-img');
    Array.prototype.forEach.call(nodes, function(img){
      var cs = window.getComputedStyle(img);
      var r = img.getBoundingClientRect ? img.getBoundingClientRect() : { width: 0, height: 0 };
      var slide = img.closest ? img.closest('.full-player-mode-preview__slide') : null;
      out.push({ id: (slide && slide.getAttribute('data-preview-id')) || '', src: String(img.getAttribute('src') || ''), naturalWidth: img.naturalWidth || 0, visible: cs.display !== 'none' && cs.visibility !== 'hidden' && !img.hidden, opacity: Number(cs.opacity || 1), width: r.width || 0, height: r.height || 0 });
    });
    return out;
  })()`, false, 5000);
  screenshot('player-mode');
  const ev = { version: 1, at: new Date().toISOString(), profile: prof, opened: opened, previews: previews };
  fs.mkdirSync(path.dirname(path.join(ROOT, OUT)), { recursive: true });
  fs.writeFileSync(path.join(ROOT, OUT), JSON.stringify(ev, null, 2) + '\n');
  const v = judge(ev, loadKnown());
  console.log('[ui-smoke] reds=' + v.reds.length + ' known=' + v.known.length + ' fresh=' + v.fresh.length);
  if (v.fresh.length) {
    v.fresh.forEach(function (x) { console.error('[FAIL] ' + x.check + ' ' + (x.id || '') + ' ' + (x.detail || '')); });
    process.exit(1);
  }
}
if (require.main === module) main().catch(function (e) { console.error('[FAIL] ' + ((e && e.message) || e)); process.exit(2); });
module.exports = { judge: judge, isExpired: isExpired, CONTENT_MS: CONTENT_MS };
