'use strict';
/**
 * 清扫机 · 回收站与任务侧车。
 * 只按 $I 原路径认机器脏件，不整仓清空系统回收站（桌面音频／直播文档留着）。
 * WorkBuddy／Cursor／Qoder／豆包／系统 TEMP 的缓存与临时文件：额度内每次抽一点。
 * 活 TEMP（本机 TMP=<MACHINE_HOME>\\.tmp）禁止整目录 rd。登录态／对话／sqlite 不动。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

try { require('./tenonrail-release-env.cjs').applyReleaseEnv(); } catch (e) {
  process.env.CODEBUDDY_SAFE_DELETE_ENABLED = '0';
}

function recName() {
  return String.fromCharCode(36) + 'Recycle.Bin';
}

function offSafeDelete() {
  try { require('./tenonrail-release-env.cjs').applyReleaseEnv(); } catch (e) {
    process.env.CODEBUDDY_SAFE_DELETE_ENABLED = '0';
  }
}

function parseOrigFromI(buf) {
  if (!buf || !buf.length) return '';
  const u = Buffer.from(buf).toString('utf16le');
  const m = u.match(/[A-Za-z]:\\[^\u0000]+|<[^>]+>\\[^\u0000]+/);
  return m ? m[0].replace(/\u0000.*$/, '') : '';
}

function posix(p) {
  return String(p || '').replace(/\\/g, '/');
}

function globalJunk(n) {
  if (/\\agent-tools\\/i.test(n)) return true;
  if (/ps-script-/i.test(n)) return true;
  if (/statsig-cache\.json\./i.test(n)) return true;
  if (/\\other-project\\\.cache\\tmp\\/i.test(n)) return true;
  if (/\\cursor-compile-cache\\/i.test(n)) return true;
  if (/\\(Cache|Code Cache|GPUCache|CachedData|Crashpad|DawnGraphiteCache|DawnWebGPUCache)\\/i.test(n)
    && /Cursor|CodeBuddy|Qoder|Doubao|WorkBuddy/i.test(n)) return true;
  if (/\\\.qoder(-cn)?\\(\.cache|tmp|logs)\\/i.test(n)) return true;
  if (/\\\.workbuddy\\(cache|logs|knowledge-upload-tmp)\\/i.test(n)) return true;
  if (/\\tenonrail-worktrees\\/i.test(n)) return true;
  if (/\\\.workbuddy\\tmp\\/i.test(n)) return true;
  if (/\\\.tmp-/i.test(n)) return true;
  if (/\\\.build\\/i.test(n) && /your-project/i.test(n)) return true;
  if (/\\node_modules\\/i.test(n) && /your-project/i.test(n)) return true;
  if (/\\scripts\\_probe-/i.test(n) || /\\scripts\\_rev-tmp-/i.test(n)) return true;
  return false;
}

function isRecycleJunkOrig(orig, deps) {
  const n = String(orig || '').replace(/\//g, '\\');
  if (!n) return false;
  const root = posix((deps && deps.root) || '').replace(/\//g, '\\');
  const prefix = root ? root.toLowerCase() + '\\' : '';
  if (prefix && n.toLowerCase().indexOf(prefix) === 0) {
    /* 仓内文件只按仓内相对路径判：clean-smoke 把 worktree 建在缓存 TEMP 下，
       整条绝对路径会命中 \other-project\.cache\tmp\，把 AGENTS.md 误判成垃圾（2026-11-20 事故）。 */
    const rel = posix(n.slice(root.length + 1));
    const relWin = String(rel).replace(/\//g, '\\');
    const junk = deps && deps.isJunk;
    const eph = deps && deps.isAlwaysEphemeral;
    if (typeof junk === 'function' && junk(rel)) return true;
    if (typeof eph === 'function' && eph(rel)) return true;
    return globalJunk('\\' + relWin);
  }
  return globalJunk(n);
}

function rName(iName) {
  if (iName.charAt(0) === '$' && (iName.charAt(1) === 'I' || iName.charAt(1) === 'i')) {
    return '$R' + iName.slice(2);
  }
  return '';
}

function nativePath(abs) {
  return String(abs || '').split('/').join(path.sep);
}

function unlinkAny(abs) {
  try {
    const p = nativePath(abs);
    if (!fs.existsSync(p)) return false;
    offSafeDelete();
    const st = fs.lstatSync(p);
    if (st.isDirectory()) fs.rmSync(p, { recursive: true, force: true });
    else fs.unlinkSync(p);
    return true;
  } catch (e) {
    return false;
  }
}

function listDriveBins() {
  const name = recName();
  const out = [];
  ['C:', 'D:', 'E:'].forEach(function (d) {
    const p = path.join(d + '\\', name);
    try {
      if (fs.existsSync(p) && fs.statSync(p).isDirectory()) out.push(p);
    } catch (e) { /* 盘符没有回收站就跳过 */ }
  });
  return out;
}

const JUNK_MIN_AGE_MS = 10 * 60 * 1000;
const AGED_MIN_AGE_MS = 2 * 60 * 60 * 1000;
const RD_IF = 200;
const KICK_CAP = 2;

function forEachName(dir, t0, budget, onName) {
  if (typeof fs.opendirSync !== 'function') return true;
  let dh;
  try { dh = fs.opendirSync(dir); } catch (e) { return false; }
  let trunc = false;
  try {
    for (;;) {
      if (Date.now() - t0 > budget) { trunc = true; break; }
      const ent = dh.readSync();
      if (!ent) break;
      onName(ent.name);
    }
  } finally {
    try { dh.closeSync(); } catch (e) { /* 关句柄失败不挡 */ }
  }
  return trunc;
}

function purgeRecycle(opts) {
  const o = opts || {};
  const budget = o.budgetMs > 0 ? o.budgetMs : 8000;
  const t0 = Date.now();
  const bins = o.bins || listDriveBins();
  const deps = { root: o.root, isJunk: o.isJunk, isAlwaysEphemeral: o.isAlwaysEphemeral };
  const minAge = o.minAgeMs != null ? Number(o.minAgeMs) : JUNK_MIN_AGE_MS;
  let scanned = 0;
  let removed = 0;
  let truncated = false;
  bins.forEach(function (bin) {
    if (Date.now() - t0 > budget) { truncated = true; return; }
    const sidTrunc = forEachName(bin, t0, budget, function (sid) {
      if (Date.now() - t0 > budget) { truncated = true; return; }
      const dir = path.join(bin, sid);
      try {
        if (!fs.statSync(dir).isDirectory()) return;
      } catch (e) { return; }
      /* SID 里可能有几十万条：opendir 边读边停，禁止一次 readdir 进内存。 */
      const innerTrunc = forEachName(dir, t0, budget, function (n) {
        if (n.charAt(0) !== '$' || (n.charAt(1) !== 'I' && n.charAt(1) !== 'i')) return;
        scanned += 1;
        const ip = path.join(dir, n);
        if (minAge > 0) {
          try {
            if (Date.now() - fs.statSync(ip).mtimeMs < minAge) return;
          } catch (e) { return; }
        }
        let buf;
        try { buf = fs.readFileSync(ip); } catch (e) { return; }
        const orig = parseOrigFromI(buf);
        if (!isRecycleJunkOrig(orig, deps)) return;
        const rp = path.join(dir, rName(n));
        if (unlinkAny(rp)) removed += 1;
        if (unlinkAny(ip)) removed += 1;
      });
      if (innerTrunc) truncated = true;
    });
    if (sidTrunc) truncated = true;
  });
  return { removed: removed, scanned: scanned, truncated: truncated, ms: Date.now() - t0 };
}

function isKeepCacheName(name) {
  if (!name || name === '.' || name === '..') return true;
  if (/^desktop\.ini$/i.test(name)) return true;
  return false;
}

function isXimuCacheJunkName(name) {
  return !isKeepCacheName(name);
}

function isSysTempJunkName(name) {
  if (isKeepCacheName(name)) return false;
  if (/^ps-script-/i.test(name)) return true;
  if (/^tenonrail-sweep-/i.test(name)) return true;
  if (/^ns[a-z0-9]+\.tmp$/i.test(name)) return true;
  if (/statsig-cache\.json\./i.test(name) && /\.tmp$/i.test(name)) return true;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(tmp|png|txt|json|log)$/i.test(name)) return true;
  if (/^tmp-/i.test(name)) return true;
  if (/\.(tmp|temp)$/i.test(name)) return true;
  return false;
}

function isSysTempAgedName(name) {
  if (/\.(log|etl|dmp)$/i.test(name)) return true;
  return isSysTempJunkName(name);
}

function agentToolsDirs() {
  const root = path.join(os.homedir(), '.cursor', 'projects');
  const out = [];
  let ents = [];
  try { ents = fs.readdirSync(root); } catch (e) { return out; }
  ents.forEach(function (n) {
    out.push(path.join(root, n, 'agent-tools'));
  });
  return out;
}

function repoTmp() {
  return path.join('G:', 'your-project', '.tmp');
}

function electronLeaves() {
  return [
    'Cache', 'Code Cache', 'GPUCache', 'CachedData', 'DawnGraphiteCache',
    'DawnWebGPUCache', 'DawnCache', 'Crashpad', 'CrashReport',
    'CachedExtensionVSIXs', 'logs', 'GrShaderCache', 'GraphiteDawnCache',
    'gecko_cache', 'component_crx_cache', 'local_cache'
  ];
}

function cacheCatalog() {
  const home = os.homedir();
  const roam = process.env.APPDATA || '';
  const local = process.env.LOCALAPPDATA || '';
  const rows = [];
  function add(p) { rows.push({ dir: p }); }
  const electronRoots = [
    path.join(roam, 'Cursor'),
    path.join(roam, 'CodeBuddy'),
    path.join(roam, 'WorkBuddy'),
    path.join(roam, 'com.qoder.app.stable'),
    path.join(roam, 'com.qodercn.app.stable'),
    path.join(local, 'CodeBuddyExtension')
  ];
  electronRoots.forEach(function (root) {
    electronLeaves().forEach(function (leaf) { add(path.join(root, leaf)); });
    add(path.join(root, 'Service Worker', 'CacheStorage'));
  });
  const doubao = path.join(local, 'Doubao', 'User Data');
  ['Crashpad', 'GrShaderCache', 'GraphiteDawnCache', 'gecko_cache'].forEach(function (leaf) {
    add(path.join(doubao, leaf));
  });
  ['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache'].forEach(function (leaf) {
    add(path.join(doubao, 'Default', leaf));
  });
  add(path.join(home, '.qoder', '.cache'));
  add(path.join(home, '.qoder', 'tmp'));
  add(path.join(home, '.qoder', 'logs'));
  add(path.join(home, '.qoder-cn', '.cache'));
  add(path.join(home, '.qoder-cn', 'tmp'));
  add(path.join(home, '.qoder-cn', 'logs'));
  add(path.join(home, '.codebuddy', 'logs'));
  add(path.join(home, '.workbuddy', 'cache'));
  add(path.join(home, '.workbuddy', 'logs'));
  add(path.join(home, '.workbuddy', 'knowledge-upload-tmp'));
  add(path.join(home, '.cursor', 'browser-logs'));
  add(path.join(local, 'cursor-compile-cache'));
  agentToolsDirs().forEach(add);
  return rows;
}

function snapSidecarRoots() {
  const rows = agentToolsDirs().map(function (dir) { return { dir: dir, all: true }; });
  rows.push({
    dir: path.join(os.homedir(), '.cursor'),
    matchName: function (n) { return /statsig-cache\.json\./i.test(n) && /\.tmp$/i.test(n); }
  });
  return rows;
}

function listDirJunk(spec) {
  const out = [];
  let ents = [];
  try { ents = fs.readdirSync(spec.dir); } catch (e) { return out; }
  ents.forEach(function (n) {
    if (spec.all || (spec.matchName && spec.matchName(n))) out.push(posix(path.join(spec.dir, n)));
  });
  return out;
}

function countXimu() {
  try { return fs.readdirSync(repoTmp()).length; } catch (e) { return 0; }
}

function listSidecar() {
  const out = [];
  snapSidecarRoots().forEach(function (spec) {
    listDirJunk(spec).forEach(function (p) { out.push(p); });
  });
  return out;
}

function sameDir(a, b) {
  return nativePath(a).toLowerCase() === nativePath(b).toLowerCase();
}

function isKickable(dir, catalog) {
  const n = nativePath(dir);
  if (n.length < 12) return false;
  if (sameDir(n, os.tmpdir())) return false;
  if (sameDir(n, repoTmp())) return false;
  if (sameDir(n, 'C:\\Windows\\Temp')) return false;
  return (catalog || []).some(function (r) { return sameDir(r.dir, n); });
}

function kickRd(dir) {
  offSafeDelete();
  const env = Object.assign({}, process.env, { CODEBUDDY_SAFE_DELETE_ENABLED: '0' });
  try {
    const child = spawn('cmd.exe', ['/c', 'rd /s /q "' + nativePath(dir) + '" & mkdir "' + nativePath(dir) + '"'], {
      env: env, windowsHide: true, detached: true, stdio: 'ignore'
    });
    child.unref();
    return true;
  } catch (e) {
    return false;
  }
}

function drainMixedTemp(dir, t0, budget) {
  let removed = 0;
  let truncated = false;
  let ents = [];
  try { ents = fs.readdirSync(dir); } catch (e) { return { removed: 0, truncated: false }; }
  const now = Date.now();
  ents.forEach(function (n) {
    if (Date.now() - t0 > budget) { truncated = true; return; }
    if (isKeepCacheName(n)) return;
    const abs = path.join(dir, n);
    let st;
    try { st = fs.lstatSync(abs); } catch (e) { return; }
    const age = now - st.mtimeMs;
    const junk = isSysTempJunkName(n);
    if (junk && age < JUNK_MIN_AGE_MS) return;
    if (!junk) {
      if (age < AGED_MIN_AGE_MS) return;
      if (!isSysTempAgedName(n) && !(st.isDirectory() && /^tmp/i.test(n))) return;
    }
    if (unlinkAny(abs)) removed += 1;
  });
  return { removed: removed, truncated: truncated };
}

function drainDir(spec, t0, budget, before, once) {
  let removed = 0;
  let truncated = false;
  const rows = listDirJunk(spec);
  rows.forEach(function (abs) {
    if (Date.now() - t0 > budget) { truncated = true; return; }
    const key = posix(abs);
    if (!once && before[key]) return;
    if (unlinkAny(abs)) removed += 1;
  });
  return { removed: removed, truncated: truncated };
}

function dirEntCount(dir) {
  try { return fs.readdirSync(dir).length; } catch (e) { return -1; }
}

function purgeSidecar(opts) {
  const o = opts || {};
  const budget = o.budgetMs > 0 ? o.budgetMs : 8000;
  const t0 = Date.now();
  const before = o.beforeSet || {};
  const once = !!o.once;
  let removed = 0;
  let truncated = false;
  let kicked = 0;
  let kickN = 0;
  offSafeDelete();
  /* 宿主退出 light：只抽 agent-tools，不扫活 TEMP／Cache 目录表（那是 --once 的活）。 */
  if (o.light) {
    snapSidecarRoots().forEach(function (spec) {
      if (sameDir(spec.dir, os.tmpdir()) || sameDir(spec.dir, repoTmp())) return;
      const r = drainDir(spec, t0, budget, before, once);
      removed += r.removed;
      if (r.truncated) truncated = true;
    });
    return { removed: removed, truncated: truncated, kicked: 0, ms: Date.now() - t0 };
  }
  /* 活 TEMP 禁止整目录 rd（本机 TMP 就是 <PROJECT_HOME>\.tmp）。额度内按名+年龄抽。 */
  const temps = [os.tmpdir(), repoTmp(), 'C:\\Windows\\Temp'];
  const seenTemp = {};
  temps.forEach(function (dir) {
    const key = nativePath(dir).toLowerCase();
    if (seenTemp[key]) return;
    seenTemp[key] = true;
    if (Date.now() - t0 > budget) { truncated = true; return; }
    const r = drainMixedTemp(dir, t0, budget);
    removed += r.removed;
    if (r.truncated) truncated = true;
  });
  if (Date.now() - t0 <= budget) {
    snapSidecarRoots().forEach(function (spec) {
      if (sameDir(spec.dir, os.tmpdir()) || sameDir(spec.dir, repoTmp())) return;
      const r = drainDir(spec, t0, budget, before, once);
      removed += r.removed;
      if (r.truncated) truncated = true;
    });
  } else {
    truncated = true;
  }
  const catalog = cacheCatalog();
  catalog.forEach(function (row) {
    if (Date.now() - t0 > budget) { truncated = true; return; }
    if (sameDir(row.dir, os.tmpdir()) || sameDir(row.dir, repoTmp())) return;
    const n = dirEntCount(row.dir);
    if (n < 0) return;
    if (n > RD_IF && kickN < KICK_CAP && isKickable(row.dir, catalog)) {
      if (kickRd(row.dir)) {
        kickN += 1;
        kicked += n;
        truncated = true;
      }
      return;
    }
    const r = drainDir({ dir: row.dir, all: true }, t0, budget, {}, true);
    removed += r.removed;
    if (r.truncated) truncated = true;
  });
  return { removed: removed, truncated: truncated, kicked: kicked, ms: Date.now() - t0 };
}

module.exports = {
  parseOrigFromI: parseOrigFromI,
  isRecycleJunkOrig: isRecycleJunkOrig,
  isXimuCacheJunkName: isXimuCacheJunkName,
  isSysTempJunkName: isSysTempJunkName,
  isKickable: isKickable,
  cacheCatalog: cacheCatalog,
  listDriveBins: listDriveBins,
  listSidecar: listSidecar,
  countXimu: countXimu,
  purgeRecycle: purgeRecycle,
  purgeSidecar: purgeSidecar,
  recName: recName,
  rName: rName
};
