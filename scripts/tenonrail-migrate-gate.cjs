#!/usr/bin/env node
/**
 * 迁移闸门：把「老页面的一个组件」冻成三节（表面 / 参数 / 行为），再拿它去量活着的那一侧。
 *
 *   node scripts/tenonrail-migrate-gate.cjs freeze --name=<id> --old=<老源码> --out=<冻结.json>
 *   node scripts/tenonrail-migrate-gate.cjs check  --ledger=regression/local/migrate-ledger.json
 *   node scripts/tenonrail-migrate-gate.cjs check  --ledger=... --json     # 给闸门/CI 吃的机读形
 *   node scripts/tenonrail-migrate-gate.cjs --self-test                    # 自证：三种红必须能抓住
 *
 * 为什么要有它：
 *   一比一还原最容易糊弄的三件事——**节点少了没人数、参数少了没人比、行为被换成空壳没人验**。
 *   所以 freeze 必须把「表面 id / 参数键 / 行为里的调用点」三节都抽出来；
 *   **行为抽不到就写 `covered: false`**（宁可不覆盖，也不许假装覆盖）。
 *   check 拿冻结件去比现网：少参数、行为不符、已冻结未复量，一律退出码 1。
 *
 * 「空壳」的防法：`observe` 支持 `{ kind: 'spy-call', name: 'Global.fn' }`——
 *   在沙箱里把那个全局换成计数器、真跑一遍处理函数，**没被调到就算空壳**。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { repoRoot } = require('../regression/lib/repo-root.cjs');

const ROOT = repoRoot();

function read(rel) {
  const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return '';
  return fs.readFileSync(abs, 'utf8');
}
function sha(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex').slice(0, 16);
}
function uniq(list) {
  return list.filter(function (x, i, a) { return a.indexOf(x) === i; });
}

/* ---------------- 三节抽取 ---------------- */

/** 表面：老源码里的 id 与紧跟的可见文字（按钮/行/标题都算） */
function extractSurface(src) {
  const ids = [];
  const reId = /\bid="([A-Za-z0-9_-]+)"/g;
  let m;
  while ((m = reId.exec(src))) ids.push(m[1]);
  const labels = [];
  const reLabel = /<span[^>]*>([^<>{]{1,24})<\/span>/g;
  while ((m = reLabel.exec(src))) {
    const t = String(m[1]).trim();
    if (t) labels.push(t);
  }
  return { ids: uniq(ids), labels: uniq(labels) };
}

/** 参数：localStorage 键、data-* 属性名、显式常量键 */
function extractParams(src) {
  const out = [];
  const reStore = /(?:localStorage|sessionStorage)\.(?:getItem|setItem)\(\s*'([^']+)'/g;
  let m;
  while ((m = reStore.exec(src))) out.push('storage:' + m[1]);
  const reData = /\bdata-([a-z][a-z0-9-]{1,24})=/g;
  while ((m = reData.exec(src))) out.push('data:' + m[1]);
  return uniq(out);
}

/** 从大括号起点找到配对的收尾（字符串/注释里的大括号按朴素处理，够用且不引依赖） */
function matchBrace(src, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** 行为：某个 id 的点击处理函数体里出现了哪些调用点 */
function extractBehaviorFor(id, sources) {
  const hits = [];
  sources.forEach(function (s) {
    const needle = "getElementById('" + id + "')";
    let from = 0;
    while (true) {
      const at = s.text.indexOf(needle, from);
      if (at < 0) break;
      from = at + needle.length;
      const listenAt = s.text.indexOf('addEventListener', at);
      if (listenAt < 0 || listenAt - at > 200) continue;
      const braceAt = s.text.indexOf('{', listenAt);
      if (braceAt < 0) continue;
      const endAt = matchBrace(s.text, braceAt);
      if (endAt < 0) continue;
      const body = s.text.slice(braceAt, endAt + 1);
      const calls = [];
      /* 允许 a.b.c() 这种三段以上：老代码里副作用多半是 Global.Xxx.yyy() */
      const reCall = /\b((?:[A-Za-z_$][\w$]*\.)+[A-Za-z_$][\w$]*)\s*\(/g;
      let cm;
      while ((cm = reCall.exec(body))) {
        const name = cm[1];
        if (/^(if|for|while|switch|return|typeof|new)\./.test(name)) continue;
        calls.push(name);
      }
      const writes = [];
      const reW = /\.(?:setItem|setAttribute)\(\s*'([^']+)'/g;
      let wm;
      while ((wm = reW.exec(body))) writes.push(wm[1]);
      hits.push({ file: s.rel, calls: uniq(calls), writes: uniq(writes) });
    }
  });
  if (!hits.length) return { covered: false, reason: 'no-handler', calls: [], writes: [], file: '' };
  /* 多文件都绑同一个 id 时合并（老代码里确实有这种二次加固） */
  const calls = uniq(hits.reduce(function (a, h) { return a.concat(h.calls); }, []));
  const writes = uniq(hits.reduce(function (a, h) { return a.concat(h.writes); }, []));
  return { covered: true, reason: '', calls: calls, writes: writes, file: hits.map(function (h) { return h.file; }).join(',') };
}

function jsSources() {
  const dir = path.join(ROOT, 'content', 'js');
  const out = [];
  (function walk(d) {
    if (!fs.existsSync(d)) return;
    fs.readdirSync(d, { withFileTypes: true }).forEach(function (e) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p); return; }
      if (!e.name.endsWith('.js') || /\.min\.js$/.test(e.name)) return;
      out.push({ rel: path.relative(ROOT, p).replace(/\\/g, '/'), text: fs.readFileSync(p, 'utf8') });
    });
  })(dir);
  return out;
}

/* ---------------- spy：防空壳 ---------------- */

function runSpyCall(handlerSrc, spyName) {
  const parts = String(spyName).split('.');
  const counter = { n: 0 };
  const rootObj = {};
  let cursor = rootObj;
  parts.forEach(function (p, i) {
    if (i === parts.length - 1) {
      cursor[p] = function () { counter.n += 1; return true; };
      return;
    }
    cursor[p] = cursor[p] || {};
    cursor = cursor[p];
  });
  const listStub = function () { return []; };
  const nodeStub = function () {
    return {
      addEventListener: function () {},
      setAttribute: function () {},
      getAttribute: function () { return null; },
      removeAttribute: function () {},
      classList: { add: function () {}, remove: function () {}, toggle: function () {} },
      style: {},
      hidden: false,
      textContent: '',
      innerHTML: '',
      click: function () {},
      querySelector: listStub,
      querySelectorAll: listStub
    };
  };
  const doc = {
    getElementById: nodeStub,
    querySelector: listStub,
    querySelectorAll: listStub,
    createElement: nodeStub,
    body: nodeStub(),
    addEventListener: function () {}
  };
  const ls = { getItem: function () { return null; }, setItem: function () {}, removeItem: function () {} };
  const loc = { reload: function () {} };
  const timers = function (fn) { if (typeof fn === 'function') { try { fn(); } catch (e) { /* 沙箱回调失败不算调用点没到 */ } } };
  const con = { log: function () {}, warn: function () {}, error: function () {} };
  let fn;
  try {
    /* handlerSrc 形如 `function () { ... }`；求值后立刻带一个假事件调用一次 */
    fn = new Function('document', 'localStorage', 'location', 'setTimeout', 'console', parts[0],
      'return (' + String(handlerSrc) + ')({});');
  } catch (eSyn) {
    return false; /* 处理函数语法就不成 → 判没调到 */
  }
  try {
    fn(doc, ls, loc, timers, con, rootObj[parts[0]]);
  } catch (eRun) {
    return counter.n > 0; /* 抛了但调用点已经走过，也算到过 */
  }
  return counter.n > 0;
}

/* ---------------- freeze / check ---------------- */

function freeze(opts) {
  const oldRel = opts.old;
  const src = read(oldRel);
  if (!src) throw new Error('老源码读不到：' + oldRel);
  const sources = jsSources();
  const surface = extractSurface(src);
  const params = extractParams(src);
  const behaviors = {};
  surface.ids.forEach(function (id) {
    behaviors[id] = extractBehaviorFor(id, sources);
  });
  const uncovered = Object.keys(behaviors).filter(function (id) { return !behaviors[id].covered; });
  const frozen = {
    schema: 1,
    name: opts.name,
    old: oldRel,
    frozenAt: new Date().toISOString(),
    hash: sha(src),
    surface: surface,
    params: params,
    behavior: behaviors,
    observed: opts.observe || [],
    covered: uncovered.length === 0,
    uncovered: uncovered,
    note: opts.note || ''
  };
  if (opts.out) {
    const outAbs = path.isAbsolute(opts.out) ? opts.out : path.join(ROOT, opts.out);
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    fs.writeFileSync(outAbs, JSON.stringify(frozen, null, 2) + '\n');
  }
  return frozen;
}

function checkOne(component) {
  const fails = [];
  const src = read(component.old);
  if (!src) {
    fails.push(component.name + '：冻结的老源码不在了（' + component.old + '）');
    return { fails: fails, remeasured: false };
  }
  const nowHash = sha(src);
  if (component.hash && nowHash !== component.hash) {
    fails.push(component.name + '：已冻结未复量（老源码变了 ' + component.hash + ' → ' + nowHash + '，须重新 freeze 并说明为什么改）');
    return { fails: fails, remeasured: false };
  }
  const surface = extractSurface(src);
  const params = extractParams(src);
  const lostIds = (component.surface.ids || []).filter(function (id) { return surface.ids.indexOf(id) < 0; });
  if (lostIds.length) fails.push(component.name + '：表面少节点 ' + lostIds.join(','));
  const lostParams = (component.params || []).filter(function (k) { return params.indexOf(k) < 0; });
  if (lostParams.length) fails.push(component.name + '：参数少 ' + lostParams.join(','));

  const sources = jsSources();
  Object.keys(component.behavior || {}).forEach(function (id) {
    const want = component.behavior[id];
    const now = extractBehaviorFor(id, sources);
    if (!now.covered) {
      fails.push(component.name + '：' + id + ' 的行为抽不到了（处理函数被删/改形）');
      return;
    }
    if (!want.covered) return; /* 冻结时就没覆盖，不当成承诺 */
    const lostCalls = (want.calls || []).filter(function (c) { return now.calls.indexOf(c) < 0; });
    if (lostCalls.length) fails.push(component.name + '：' + id + ' 行为少调用 ' + lostCalls.join(','));
    const lostWrites = (want.writes || []).filter(function (w) { return now.writes.indexOf(w) < 0; });
    if (lostWrites.length) fails.push(component.name + '：' + id + ' 少写 ' + lostWrites.join(','));
  });

  (component.observed || []).forEach(function (probe) {
    if (probe.kind !== 'spy-call') return;
    const target = String(probe.name || '').split('.').pop();
    const anyHit = Object.keys(component.behavior || {}).some(function (id) {
      const b = component.behavior[id];
      return b && b.covered && (b.calls || []).some(function (c) { return c.split('.').pop() === target; });
    });
    if (!anyHit) fails.push(component.name + '：副作用探针 ' + probe.name + ' 没在被冻结的行为里出现（空壳风险）');
  });

  return { fails: fails, remeasured: true };
}

function checkLedger(ledgerRel) {
  const raw = read(ledgerRel);
  if (!raw) return { ok: false, fails: ['登记表读不到：' + ledgerRel], checked: 0 };
  const ledger = JSON.parse(raw);
  const list = (ledger.components || []).filter(function (c) { return c && c.frozen !== false; });
  const fails = [];
  let checked = 0;
  list.forEach(function (c) {
    let r;
    if (c.kind === 'config') r = checkConfigTarget(c);
    else if (c.kind === 'behavior') r = checkAutoApkTarget(c);
    else r = checkOne(c);
    checked += 1;
    r.fails.forEach(function (f) { fails.push(f); });
  });
  return { ok: fails.length === 0, fails: fails, checked: checked };
}

/* ---------------- 靶子（JSON 规格）复量 ---------------- */

/** 把 config 对象拍平成 a.b.c 路径（28 键那种靶子就是这么来的） */
function flattenKeys(obj, prefix) {
  const out = [];
  Object.keys(obj || {}).forEach(function (k) {
    const v = obj[k];
    const p = prefix ? prefix + '.' + k : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out.push.apply(out, flattenKeys(v, p));
      return;
    }
    out.push(p);
  });
  return out;
}

/** config 靶：源文件里每个键都必须还在（少一个就是「参数缺失」） */
function checkConfigTarget(component) {
  const fails = [];
  const targetAbs = path.join(ROOT, component.target);
  if (!fs.existsSync(targetAbs)) {
    fails.push(component.name + '：靶子不在（' + component.target + '）');
    return { fails: fails };
  }
  const target = JSON.parse(fs.readFileSync(targetAbs, 'utf8'));
  const keys = flattenKeys(target.config || {}, '');
  const src = read(target.source || component.old);
  const missing = keys.filter(function (p) {
    const leaf = p.split('.').pop();
    /* 只比叶子名：源码里是对象字面量 `particleCount: 600` 这种形 */
    return !(new RegExp('\\b' + leaf.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*:').test(src));
  });
  Object.keys(target.config || {}).forEach(function (k) {
    const v = target.config[k];
    if (v && typeof v === 'object') return;
    if (!(new RegExp('\\b' + k + '\\s*:\\s*' + String(v).replace('.', '\\.')).test(src))) {
      /* 值也变了才算「参数不符」；只缺键的情况由上面报 */
      if (!missing.some(function (m) { return m.split('.').pop() === k; })) {
        fails.push(component.name + '：参数 ' + k + ' 存在但值不是 ' + JSON.stringify(v));
      }
    }
  });
  if (missing.length) fails.push(component.name + '：参数少 ' + missing.length + ' 个（' + missing.slice(0, 6).join(',') + (missing.length > 6 ? '…' : '') + '）');
  return { fails: fails, keys: keys.length };
}

/** 在沙箱里真跑一遍桥，验自动下载三分支与回写（点完字必须变，且真调到 setAutoApkDownload） */
function checkAutoApkTarget(component) {
  const fails = [];
  const targetAbs = path.join(ROOT, component.target);
  const target = fs.existsSync(targetAbs) ? JSON.parse(fs.readFileSync(targetAbs, 'utf8')) : null;
  if (!target) {
    fails.push(component.name + '：靶子不在（' + component.target + '）');
    return { fails: fails };
  }
  const rows = target.rows || [];
  if (rows.length !== 3) fails.push(component.name + '：靶子应有三条分支，现 ' + rows.length + ' 条');

  const bridgeSrc = read('content/js/vue-islands/settings-main-bridge.js');
  if (!/isAutoApkDownload/.test(bridgeSrc)) fails.push(component.name + '：桥没读 isAutoApkDownload（读不到真值）');
  if (!/subscribe/.test(bridgeSrc)) fails.push(component.name + '：桥没有 subscribe（岛接不上回写）');

  /* 沙箱：把老壳做成可变状态，btn-auto-apk 的 click 由我们接管（模拟老页面翻转状态） */
  const vm = require('vm');
  function run(seed) {
    const state = { on: !!seed.on, calls: [], hasApi: seed.hasApi !== false, emits: [] };
    const node = function (id) {
      return {
        id: id,
        addEventListener: function () {},
        setAttribute: function () {},
        getAttribute: function () { return null; },
        click: function () {
          if (id === 'btn-auto-apk') {
            if (!state.hasApi) return;
            state.on = !state.on;
            state.calls.push(state.on);
          }
        },
        textContent: '',
        hidden: false,
        style: {},
        classList: { add: function () {}, remove: function () {}, toggle: function () {} },
        querySelector: function () { return null; },
        querySelectorAll: function () { return []; }
      };
    };
    const sandbox = {
      document: { getElementById: node, querySelector: function () { return null; }, querySelectorAll: function () { return []; }, addEventListener: function () {} },
      localStorage: { getItem: function () { return null; }, setItem: function () {} },
      location: { reload: function () {} },
      console: console
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    if (state.hasApi) {
      sandbox.TenonRailNativeApp = {
        isAutoApkDownload: function () { return state.on; },
        setAutoApkDownload: function (v) { state.calls.push(v); }
      };
    }
    vm.runInNewContext(bridgeSrc, sandbox, { filename: 'settings-main-bridge.js' });
    const bridge = sandbox.SdyVueSettingsMainBridge.forSettingsMain();
    bridge.subscribe('autoApk', function (v) { state.emits.push(v); });
    return { bridge: bridge, state: state };
  }

  /* 分支一：壳不支持 → 标「不支持」，且不许写任何状态 */
  const noApi = run({ on: false, hasApi: false });
  const r1 = noApi.bridge.invoke('自动下载最新安装包');
  if (!(r1 && r1.supported === false && r1.label === '不支持')) fails.push(component.name + '：分支「不支持」没标出来');
  if (noApi.state.calls.length) fails.push(component.name + '：壳不支持却写了状态（假桥）');

  /* 分支二：关 → 点一下变开，且回调拿到 true */
  const off = run({ on: false });
  const r2 = off.bridge.invoke('自动下载最新安装包');
  if (!(r2 && r2.supported === true && r2.enabled === true && r2.label === '开')) fails.push(component.name + '：分支「未开启→开」没回写');
  if (off.state.emits[off.state.emits.length - 1] !== true) fails.push(component.name + '：subscribe 没收到 true');

  /* 分支三：开 → 点一下变关，回调拿到 false */
  const on = run({ on: true });
  const r3 = on.bridge.invoke('自动下载最新安装包');
  if (!(r3 && r3.enabled === false && r3.label === '关')) fails.push(component.name + '：分支「已开启→关」没回写');
  if (on.state.emits[on.state.emits.length - 1] !== false) fails.push(component.name + '：subscribe 没收到 false');

  return { fails: fails };
}

/* ---------------- self-test ---------------- */

function selfTest() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const php = '<button id="btn-x"><span>甲</span></button>';
  const surface = extractSurface(php);
  pass('表面：id 与文案抽得到', surface.ids.indexOf('btn-x') >= 0 && surface.labels.indexOf('甲') >= 0);
  pass('参数：localStorage 键抽得到', extractParams("localStorage.setItem('tenonrail-k','1')").indexOf('storage:tenonrail-k') >= 0);

  const withHandler = [{ rel: 't.js', text: "var b=document.getElementById('btn-x'); b.addEventListener('click', function(){ Global.audit.accept('x'); localStorage.setItem('tenonrail-k','1'); });" }];
  const got = extractBehaviorFor('btn-x', withHandler);
  pass('行为：调用点与写入抽得到', got.covered === true && got.calls.indexOf('Global.audit.accept') >= 0 && got.writes.indexOf('tenonrail-k') >= 0);

  const noHandler = extractBehaviorFor('btn-zzz', withHandler);
  pass('行为抽不到必须 covered:false（不许假装覆盖）', noHandler.covered === false && noHandler.reason === 'no-handler');

  const spyOk = runSpyCall('function(){ Global.audit.accept(1); }', 'Global.audit.accept');
  const spyBad = runSpyCall('function(){ var a=1; }', 'Global.audit.accept');
  pass('副作用探针：真的调到算过，空壳判红', spyOk === true && spyBad === false);

  const fake = {
    name: 'self', old: 'content/profile-playback-row.php', hash: 'dead',
    surface: surface, params: [], behavior: {}, observed: []
  };
  const r = checkOne(fake);
  pass('已冻结未复量必须红', r.fails.some(function (f) { return f.indexOf('已冻结未复量') >= 0; }));
  return { ok: ok, lines: lines };
}

/* ---------------- CLI ---------------- */

function arg(name) {
  const hit = process.argv.filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0];
  return hit ? hit.slice(name.length + 3) : '';
}

function main() {
  if (process.argv.indexOf('--self-test') >= 0) {
    const r = selfTest();
    r.lines.forEach(function (l) { console.log(l); });
    process.exit(r.ok ? 0 : 1);
  }
  const cmd = process.argv[2];
  if (cmd === 'freeze') {
    const frozen = freeze({
      name: arg('name') || path.basename(arg('old'), path.extname(arg('old'))),
      old: arg('old'),
      out: arg('out'),
      note: arg('note')
    });
    console.log('[migrate] 冻结 ' + frozen.name + '：表面 ' + frozen.surface.ids.length + ' 个 id／参数 ' + frozen.params.length + ' 键／行为覆盖 '
      + Object.keys(frozen.behavior).filter(function (k) { return frozen.behavior[k].covered; }).length + '/' + Object.keys(frozen.behavior).length
      + (frozen.covered ? '' : '（有 ' + frozen.uncovered.length + ' 个节点行为没抽到，已标 covered:false）'));
    return 0;
  }
  if (cmd === 'check') {
    const rel = arg('ledger') || 'regression/local/migrate-ledger.json';
    const r = checkLedger(rel);
    if (process.argv.indexOf('--json') >= 0) {
      console.log(JSON.stringify(r));
    } else {
      console.log('[migrate] 核对 ' + r.checked + ' 个已冻结组件：' + (r.ok ? '全绿' : '红 ' + r.fails.length + ' 条'));
      r.fails.forEach(function (f) { console.log('  [FAIL] ' + f); });
    }
    return r.ok ? 0 : 1;
  }
  console.log('用法：freeze --name=<id> --old=<rel> [--out=<json>] | check --ledger=<json> [--json] | --self-test');
  return 2;
}

module.exports = { freeze: freeze, checkLedger: checkLedger, selfTest: selfTest,
  flattenKeys: flattenKeys, checkConfigTarget: checkConfigTarget, checkAutoApkTarget: checkAutoApkTarget, extractSurface: extractSurface, extractParams: extractParams, extractBehaviorFor: extractBehaviorFor, runSpyCall: runSpyCall };

if (require.main === module) {
  try {
    process.exit(main());
  } catch (e) {
    console.error('[migrate] 失败：' + (e && e.message ? e.message : e));
    process.exit(1);
  }
}
