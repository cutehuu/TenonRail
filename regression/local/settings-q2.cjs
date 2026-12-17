const { baseFor } = require('../lib/product-root.cjs');
/**
 * Settings main Q2, Vue iron-rule prep.
 * Hang later from the gate. This file does not edit version lists.
 *
 * Scan surface for the three bans is tools/vue-settings/src vue files only.
 * The packed IIFE is not scanned. Flag and old-entry checks run the live host.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..', '..');
const VUE_DIR = 'tools/vue-settings/src';
const BRIDGE = VUE_DIR + '/bridge.js';
const ISLAND = VUE_DIR + '/island.js';
const HOST = 'content/js/vue-islands/settings-main-host.js';
const SETTINGS_PHP = 'content/partials/profile-overlays/settings.php';
const PROFILE_PHP = 'content/partials/panel-profile.php';
const OPENER = 'content/js/tenonrailProfileUpdate.js';
const FLAG_KEY = 'tenonrail-vue-settings-main';

const OLD_IDS = [
  'profile-settings-overlay',
  'settings-vue-host',
  'profile-settings-close',
  'btn-settings-account',
  'btn-check-update',
  'btn-about-app',
  'btn-contact-us',
  'btn-settings-privacy',
  'btn-logout',
  'btn-switch-account',
];

function abs(rel) {
  return path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
}

function read(rel) {
  const file = abs(rel);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}

function vueRels() {
  const dir = abs(VUE_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(function (name) { return name.slice(-4) === '.vue'; })
    .sort()
    .map(function (name) { return VUE_DIR + '/' + name; });
}

function plainData(value, depth) {
  if (value === null) return true;
  const kind = typeof value;
  if (kind === 'string' || kind === 'number' || kind === 'boolean') return true;
  if (kind !== 'object' || depth > 4) return false;
  if (typeof value.nodeType === 'number') return false;
  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i++) {
    if (!plainData(value[keys[i]], depth + 1)) return false;
  }
  return true;
}

function allowNames(src) {
  const body = src.match(/ALLOW\s*=\s*\{([^}]*)\}/);
  if (!body) return [];
  const names = [];
  const re = /([A-Za-z_][A-Za-z0-9_]*)\s*:/g;
  let m;
  while ((m = re.exec(body[1]))) names.push(m[1]);
  return names;
}

function invokeNames(src) {
  const names = [];
  const re = /\.invoke\s*\(\s*'([A-Za-z_][A-Za-z0-9_]*)'/g;
  let m;
  while ((m = re.exec(src))) names.push(m[1]);
  return names;
}

function unguardedInvoke(src) {
  const re = /\.invoke\s*\(/g;
  let m;
  let n = 0;
  while ((m = re.exec(src))) {
    const before = src.slice(0, m.index);
    const tryAt = before.lastIndexOf('try');
    const catchAt = before.lastIndexOf('catch');
    if (tryAt < 0 || (catchAt > tryAt)) n += 1;
  }
  return n;
}

function bootHost(opts) {
  opts = opts || {};
  const store = opts.store || {};
  const hostEl = { hidden: true };
  const openBtn = {
    attrs: {},
    listeners: [],
    getAttribute: function (key) { return this.attrs[key] || null; },
    setAttribute: function (key, val) { this.attrs[key] = val; },
    addEventListener: function (type, fn) { this.listeners.push({ type: type, fn: fn }); },
  };
  const closeBtn = {
    attrs: {},
    listeners: [],
    getAttribute: function (key) { return this.attrs[key] || null; },
    setAttribute: function (key, val) { this.attrs[key] = val; },
    addEventListener: function (type, fn) { this.listeners.push({ type: type, fn: fn }); },
  };
  const ids = {
    'settings-main-vue-host': hostEl,
    'btn-profile-settings': openBtn,
    'profile-settings-close': closeBtn,
  };
  const context = {
    localStorage: {
      getItem: opts.breakStore
        ? function () { throw new Error('store'); }
        : function (key) {
          return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
        },
    },
    document: {
      readyState: 'complete',
      getElementById: function (id) { return ids[id] || null; },
      addEventListener: function () {},
    },
  };
  context.window = context;
  context.globalThis = context;
  if (opts.api) context.SdyVueSettingsMain = opts.api;
  if (opts.bridge) context.SdyVueSettingsMainBridge = opts.bridge;
  /* 宿主的 open 已交给调度器。这里只补「看开关、调用 mount」这一段，不拉脚本。
     返回值和宿主 mount 一样是布尔，套件仍直接比较，不改成等 Promise。 */
  context.SdyIslandHost = {
    run: function (call) {
      var stored = null;
      try { stored = context.localStorage.getItem(call && call.key); } catch (eStore) { return false; }
      var on = stored === 'vue' || (stored == null && call && call.defaultOn);
      if (!on) return false;
      try {
        var mounted = typeof call.mount === 'function' ? call.mount() : false;
        return mounted !== false;
      } catch (eRun) { return false; }
    },
  };
  vm.runInNewContext(read(HOST), context, { filename: HOST });
  return { context: context, hostEl: hostEl, openBtn: openBtn, closeBtn: closeBtn, ids: ids };
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const rels = vueRels();
  const vueAll = rels.map(read).join('\n');
  const island = read(ISLAND);
  const host = read(HOST);
  const settingsPhp = read(SETTINGS_PHP);
  const profilePhp = read(PROFILE_PHP);
  const opener = read(OPENER);

  pass('scan surface is only vue sources under tools/vue-settings/src',
    rels.length >= 1
    && rels.every(function (rel) { return /^tools\/vue-settings\/src\/[^/]+\.vue$/.test(rel); }));

  const bridgeMod = await import(pathToFileURL(abs(BRIDGE)).href);
  const api = bridgeMod.forSettings();
  const snap = api.snapshot();
  pass('fake bridge snapshot is plain data',
    plainData(snap, 0)
    && snap.userId === 0
    && snap.theme === 'light'
    && snap.sabPx === 0
    && JSON.stringify(snap) === JSON.stringify({ userId: 0, theme: 'light', sabPx: 0 }));
  pass('mount returns that snapshot and feeds the same bridge into createApp',
    /createApp\(\s*App\s*,\s*\{\s*bridge:\s*api\s*\}\s*\)/.test(island)
    && /return api\.snapshot\(\)/.test(island));

  let missed = false;
  try { api.invoke('notOnList'); } catch (e) { missed = true; }
  let allowedThrew = false;
  try { api.invoke('closeSettings'); } catch (eAllow) { allowedThrew = true; }
  pass('whitelist miss throws and a listed name does not',
    missed === true && allowedThrew === false);

  const allowed = allowNames(read(BRIDGE));
  const called = [];
  rels.forEach(function (rel) { invokeNames(read(rel)).forEach(function (name) { called.push(name); }); });
  pass('vue invoke names stay inside the bridge allow list',
    allowed.indexOf('closeSettings') >= 0
    && allowed.indexOf('switchTab') >= 0
    && allowed.indexOf('applyTheme') >= 0
    && called.every(function (name) { return allowed.indexOf(name) >= 0; }));
  pass('vue invoke sites sit inside try or do not exist',
    rels.every(function (rel) { return unguardedInvoke(read(rel)) === 0; }));

  pass('L2 vue sources reject member access on the page global', !/window\./.test(vueAll));
  pass('L2 vue sources reject a Door token', !/\bDoor\b/.test(vueAll));
  pass('L2 vue sources reject id lookup', !/document\.getElementById/.test(vueAll));

  const legacy = bootHost({});
  const off = bootHost({ store: { [FLAG_KEY]: 'off' } });
  const broken = bootHost({ breakStore: true });
  pass('flag other than vue hides the host and returns false',
    legacy.context.SdyVueSettingsMainHost.open() === false
    && legacy.hostEl.hidden === true
    && off.context.SdyVueSettingsMainHost.open() === false
    && off.hostEl.hidden === true
    && broken.context.SdyVueSettingsMainHost.open() === false
    && broken.hostEl.hidden === true);

  const boom = { unmounted: 0, mount: function () { throw new Error('mount'); }, unmount: function () { this.unmounted += 1; } };
  const failed = bootHost({ store: { [FLAG_KEY]: 'vue' }, api: boom });
  pass('mount failure hides the host and does not escape',
    failed.context.SdyVueSettingsMainHost.open() === false
    && failed.hostEl.hidden === true
    && boom.unmounted === 1);

  const live = { unmounted: 0, mount: function () {}, unmount: function () { this.unmounted += 1; } };
  const opened = bootHost({ store: { [FLAG_KEY]: 'vue' }, api: live });
  const openedOk = opened.context.SdyVueSettingsMainHost.open() === true && opened.hostEl.hidden === false;
  opened.context.SdyVueSettingsMainHost.close();
  pass('close after a good mount unloads the island and hides the host',
    openedOk && opened.hostEl.hidden === true && live.unmounted === 1);

  const stillThere = OLD_IDS.every(function (id) {
    return settingsPhp.indexOf('id="' + id + '"') >= 0;
  });
  pass('old settings entries stay in the overlay markup',
    stillThere
    && profilePhp.indexOf('id="btn-profile-settings"') >= 0
    && /getElementById\('profile-settings-overlay'\)/.test(opener)
    && /SdyStateWrite\.reveal\(panel\)/.test(opener));
  pass('host open leaves the old buttons in place',
    legacy.ids['btn-profile-settings'] === legacy.openBtn
    && legacy.ids['profile-settings-close'] === legacy.closeBtn
    && legacy.openBtn.listeners.length >= 1);
  pass('L2 host must not strip the old settings button',
    !/getElementById\('btn-profile-settings'\)\.remove/.test(host));
  pass('L2 host must not wipe the overlay markup',
    !/profile-settings-overlay[^;\n]{0,80}innerHTML\s*=/.test(host));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/settings-q2', run };
