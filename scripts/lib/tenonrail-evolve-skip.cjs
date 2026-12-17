'use strict';

/** 同一条命令、所读文件未变：记下一次，下一次直接停。不新开账本。 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const retro = require('../tenonrail-plan-retro.cjs');

const KEY = '_跳过|live';
const ROOT = path.join(__dirname, '..', '..');
// 一条命令的进程里 shouldSkip 与 note 各算一次指纹；闭包要读几十上百个文件，第二次没必要重走。
const watchedMemo = {};

function norm(argv) {
  const raw = typeof argv === 'string' ? argv : (argv || []).join(' ');
  const s = String(raw).replace(/\\/g, '/');
  const m = s.match(/(?:regression\/run\.cjs|scripts\/tenonrail-plan-gate\.cjs|scripts\/tenonrail-cut-retro\.cjs|scripts\/tenonrail-plan-retro\.cjs|scripts\/tenonrail-plan-preflight\.cjs)(?:\s+\S+)*/);
  if (m) return m[0].replace(/\s+/g, ' ').trim();
  const g = s.match(/gradlew(?:\.bat)?(?:\s+\S+)?/);
  if (g) return g[0].replace(/\.bat/, '').replace(/\s+/g, ' ').trim();
  return '';
}

function watched(cmd) {
  const memoKey = String(cmd);
  if (!watchedMemo[memoKey]) watchedMemo[memoKey] = watchedRaw(memoKey);
  return watchedMemo[memoKey];
}

// 指纹取的是「这条命令开始时」的那批文件状态；跑到一半有人改库，最多丢一次缓存命中，
// 不会把旧判定当成新结论回放——那才是这条缓存最该防的事。
function watchedRaw(cmd) {
  const rels = [];
  const only = (String(cmd).match(/--only=(\S+)/) || [])[1];
  if (only) {
    only.split(',').forEach(function (n) {
      const base = n.replace(/^regression\//,'').replace(/\.cjs$/, '');
      if (/^(?:local|locks|remote)\/[\w.-]+$/.test(base)) rels.push('regression/' + base + '.cjs');
      else if (/^[\w.-]+$/.test(base)) {
        rels.push('regression/local/' + base + '.cjs','regression/locks/' + base + '.cjs');
      }
    });
  } else if (/regression\/run\.cjs/.test(cmd)) {
    rels.push('regression/run.cjs');
  } else if (/gradlew/.test(cmd)) {
    rels.push('mobile/android/app/build.gradle');
  } else {
    const script = (String(cmd).match(/scripts\/tenonrail-[\w-]+\.cjs/) || [])[0];
    if (script) rels.push(script);
    const md = (String(cmd).match(/docs\/\S+\.md/) || [])[0];
    if (md) rels.push(md);
  }
  const seen = {};
  const out = [];
  rels.forEach(function (rel) {
    if (seen[rel]) return;
    seen[rel] = 1;
    out.push(rel);
    let src = '';
    try { src = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { src = ''; }
    const re = /(?:scripts|regression)\/[A-Za-z0-9_\-./]+\.cjs/g;
    let m;
    while ((m = re.exec(src))) {
      if (seen[m[0]]) continue;
      seen[m[0]] = 1;
      out.push(m[0]);
    }
  });
  // 上面那趟只认「字面带 scripts/ 或 regression/ 的路径」。gate 与 preflight 实际是这样引库的：
  //   require('./lib/tenonrail-plan-live.cjs')
  // ——一个都不落在扫描面里，于是改任何一个 lib 都不作废缓存，--check 会把旧判定当本轮结论回放。
  // 缓存的指纹必须等于「这条命令真读过的那些文件」，所以顺着 require 图把相对路径也解析进来。
  requireClosure(out, seen);
  return out;
}

function joinRel(dir, spec) {
  const acc = [];
  String(dir + '/' + spec).split('/').forEach(function (seg) {
    if (seg === '' || seg === '.') return;
    if (seg === '..') { acc.pop(); return; }
    acc.push(seg);
  });
  return acc.join('/');
}

function requireClosure(out, seen) {
  const queue = out.slice();
  while (queue.length) {
    const rel = queue.shift();
    let src = '';
    try { src = fs.readFileSync(path.join(ROOT, rel), 'utf8'); } catch (e) { continue; }
    const dir = rel.indexOf('/') >= 0 ? rel.slice(0, rel.lastIndexOf('/')) : '.';
    const re = /require\(['"](\.[^'"]+\.cjs)['"]\)/g;
    let m;
    while ((m = re.exec(src))) {
      const dep = joinRel(dir, m[1]);
      if (seen[dep]) continue;
      seen[dep] = 1;
      out.push(dep);
      queue.push(dep);
    }
  }
}

function stampOf(cmd) {
  let base = watched(cmd).map(function (rel) {
    try {
      const st = fs.statSync(path.join(ROOT, rel.split('/').join(path.sep)));
      return rel + ':' + st.size + ':' + Math.floor(st.mtimeMs);
    } catch (e) {
      return rel + ':0';
    }
  }).join('|');
  if (/gradlew/.test(cmd)) {
    const head = spawnSync('git', ['log', '-1', '--format=%H', '--', 'mobile/android'], { cwd: ROOT, encoding: 'utf8' });
    const por = spawnSync('git', ['status', '--porcelain', '--', 'mobile/android'], { cwd: ROOT, encoding: 'utf8' });
    base += '|android:' + String((head && head.stdout) || '').trim() + ':' + String((por && por.stdout) || '').trim();
  }
  return base;
}

function row() {
  const hit = retro.readJsonl(ROOT).filter(function (r) { return r && r.key === KEY; })[0];
  return hit || { key: KEY, plan: '_跳过', round: '跳过', samples: [], cut_sha: '', active_min: '' };
}

function shouldSkip(argv) {
  if (process.env.TENONRAIL_EVOLVE_RERUN === '1') return null;
  const cmd = norm(argv);
  if (!cmd || /remote/.test(cmd)) return null;
  const stamp = stampOf(cmd);
  const hit = (row().samples || []).filter(function (s) { return s && s.cmd === cmd && s.stamp === stamp && Number(s.n) >= 1; })[0];
  if (!hit || hit.code !== 0 || hit.exitVerified !== true) return null;
  return { cmd: cmd, code: 0 };
}

function note(argv, code, stampFixed) {
  const cmd = norm(argv) || (typeof argv === 'string' && argv.indexOf('read:') === 0 ? argv : '');
  if (!cmd) return;
  const stamp = stampFixed != null ? stampFixed : stampOf(cmd);
  const cur = row();
  const samples = (cur.samples || []).filter(function (s) { return s && s.cmd !== cmd; });
  const prev = (cur.samples || []).filter(function (s) { return s && s.cmd === cmd; })[0];
  const same = prev && prev.stamp === stamp;
  samples.push({ cmd: cmd, stamp: stamp, code: require('./tenonrail-exit-codes.cjs').childExit(code), exitVerified: true, n: same ? Number(prev.n || 0) + 1 : 1 });
  cur.samples = samples;
  retro.upsertLedger(ROOT, cur);
}

function armExit(argv) {
  if (process.exit && process.exit.__evolve) return;
  const orig = process.exit;
  function wrapped(code) {
    try { note(argv, code); } catch (e) { /* 记账失败不挡退出 */ }
    return orig.call(process, code);
  }
  wrapped.__evolve = true;
  process.exit = wrapped;
}

function readKey(filePath) {
  const rel = String(filePath || '').replace(/\\/g, '/');
  const abs = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
  let st = null;
  try { st = fs.statSync(abs); } catch (e) { st = null; }
  if (!st || !st.isFile()) return null;
  const cmd = 'read:' + (abs.indexOf(ROOT.replace(/\\/g, '/')) === 0 ? abs.slice(ROOT.length + 1) : rel);
  return { cmd: cmd.replace(/\\/g, '/'), stamp: st.size + ':' + Math.floor(st.mtimeMs) };
}

function shouldSkipRead(filePath) {
  if (process.env.TENONRAIL_EVOLVE_RERUN === '1') return null;
  const k = readKey(filePath);
  if (!k) return null;
  const hit = (row().samples || []).filter(function (s) { return s && s.cmd === k.cmd && s.stamp === k.stamp && Number(s.n) >= 1; })[0];
  return hit ? k : null;
}

function noteRead(filePath) {
  const k = readKey(filePath);
  if (!k) return;
  note(k.cmd, 0, k.stamp);
}

module.exports = {
  shouldSkip: shouldSkip,
  note: note,
  norm: norm,
  armExit: armExit,
  watched: watched,
  shouldSkipRead: shouldSkipRead,
  noteRead: noteRead,
};
