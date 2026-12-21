#!/usr/bin/env node
'use strict';
/* 崩溃栈指纹对账（CRASH-M3-FIX 闸①）。只读——读 dump＋manifest，一件不改。
 *
 * 用法：node scripts/tenonrail-crash-fingerprint.cjs [--dump=.tmp-crash-logs.json] [--check]
 *   --check   只校验 manifest 自身形状（不读 dump）
 *   --dump    取数件（node scripts/query-crash-logs.cjs --since … --until … 的产物）
 * 退出：0＝窗内每条崩溃栈都已登记；1＝出现未登记栈（＝新崩溃，发版后红就落在这）；
 *       2＝缺件（manifest 不在，或要判现网却没 dump）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MANIFEST_REL = 'regression/manifests/crash-fingerprints.json';
const DUMP_REL = '.tmp-crash-logs.json';
const QUERY_HINT = 'node scripts/query-crash-logs.cjs --since "YYYY-MM-DD HH:mm:ss" --until "YYYY-MM-DD HH:mm:ss"';
const STATES = ['open', 'fixing', 'fixed', 'history'];

function arg(argv, name) {
  const pre = '--' + name + '=';
  const hit = argv.filter(function (a) { return String(a).slice(0, pre.length) === pre; })[0];
  return hit ? String(hit).slice(pre.length) : '';
}
function hasFlag(argv, name) { return argv.indexOf('--' + name) >= 0; }
function lines(stack) {
  return String(stack || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
}
function framesOf(stack) {
  return lines(stack).filter(function (s) { return s.indexOf('at ') === 0; }).map(function (s) { return s.slice(3).trim(); });
}
function headOf(stack) {
  const ls = lines(stack);
  return ls.length ? ls[0] : '';
}
function sigOf(row) {
  const frames = framesOf(row && row.stack);
  return { exception: headOf(row && row.stack), frames: frames, top: frames.length ? frames[0] : '' };
}
function crashRows(rows) {
  return (rows || []).filter(function (r) { return r && r.log_table === 'crash' && framesOf(r.stack).length > 0; });
}
function validateManifest(m) {
  const f = [];
  if (!m || m.version !== 1 || !Array.isArray(m.fingerprints) || !m.fingerprints.length) {
    f.push('manifest 形状不合规：version 必须 1，fingerprints 必须是非空数组');
    return f;
  }
  const ids = {};
  m.fingerprints.forEach(function (fp, i) {
    const tag = fp && fp.id ? fp.id : '第 ' + (i + 1) + ' 条';
    if (!fp || !fp.id) f.push(tag + ' 缺 id');
    else if (ids[fp.id]) f.push('id 重复：' + fp.id);
    else ids[fp.id] = 1;
    if (!fp || !fp.exception || !fp.frame) f.push(tag + ' 缺 exception 或 frame');
    if (!fp || !Array.isArray(fp.chain) || !fp.chain.length) f.push(tag + ' 缺 chain（至少一帧）');
    if (!fp || !fp.firstSeen) f.push(tag + ' 缺 firstSeen（首现时间，用来证明它是新栈还是旧栈）');
    if (!fp || STATES.indexOf(fp.status) < 0) f.push(tag + ' status 不在 ' + STATES.join('/') + ' 之内');
    if (fp && fp.status === 'fixed' && !fp.verifiedAt) f.push(tag + ' 标了 fixed 却没 verifiedAt（fixed 必须有复跑凭据）');
  });
  return f;
}
function matches(fp, sig) {
  if (!fp || !sig) return false;
  if (String(sig.exception).indexOf(String(fp.exception)) < 0) return false;
  return sig.frames.indexOf(fp.frame) >= 0;
}
function judge(rows, manifest) {
  const fails = validateManifest(manifest);
  const out = { fails: fails, known: [], unknown: [], total: 0 };
  if (fails.length) return out;
  const crash = crashRows(rows);
  out.total = crash.length;
  const buckets = {};
  crash.forEach(function (r) {
    const sig = sigOf(r);
    const fp = manifest.fingerprints.filter(function (x) { return matches(x, sig); })[0];
    const key = fp ? fp.id : sig.exception + ' @ ' + sig.top;
    if (!buckets[key]) buckets[key] = { id: fp ? fp.id : '', exception: sig.exception, top: sig.top, hits: 0, firstAt: r.created_at, lastAt: r.created_at, sampleId: r.id, users: {}, shells: {} };
    const b = buckets[key];
    b.hits += 1;
    if (String(r.created_at) < String(b.firstAt)) b.firstAt = r.created_at;
    if (String(r.created_at) > String(b.lastAt)) b.lastAt = r.created_at;
    b.users['uid' + r.user_id] = 1;
    b.shells[(r.app_version || '?') + '/' + (r.ota_revision || '?')] = 1;
  });
  Object.keys(buckets).forEach(function (k) {
    const b = buckets[k];
    if (b.id) {
      const fp = manifest.fingerprints.filter(function (x) { return x.id === b.id; })[0];
      b.status = fp.status;
      b.fix = fp.fix || '';
      out.known.push(b);
    } else {
      out.unknown.push(b);
    }
  });
  return out;
}
function readDump(abs) {
  const raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
  return { rows: Array.isArray(raw) ? raw : (raw.items || []), since: raw.since || '', until: raw.until || '' };
}
function main(argv) {
  const dumpRel = arg(argv, 'dump') || DUMP_REL;
  const absDump = path.isAbsolute(dumpRel) ? dumpRel : path.join(ROOT, dumpRel);
  const absManifest = path.join(ROOT, MANIFEST_REL);
  if (!fs.existsSync(absManifest)) {
    process.stdout.write('[FAIL] 闸①缺件：' + MANIFEST_REL + ' 不在（本刀应落三件：manifest／本工具／对账套件）\n');
    return 2;
  }
  const manifest = JSON.parse(fs.readFileSync(absManifest, 'utf8'));
  if (hasFlag(argv, 'check')) {
    const f = validateManifest(manifest);
    if (f.length) {
      f.forEach(function (x) { process.stdout.write('[FAIL] ' + x + '\n'); });
      return 1;
    }
    process.stdout.write('[OK] manifest 合规：' + manifest.fingerprints.length + ' 条指纹（' + manifest.fingerprints.map(function (x) { return x.id + '=' + x.status; }).join('、') + '）\n');
    return 0;
  }
  if (!fs.existsSync(absDump)) {
    process.stdout.write('[FAIL] 没有对账件：' + dumpRel + ' 不在。先取数再对账：' + QUERY_HINT + '\n');
    return 2;
  }
  const d = readDump(absDump);
  const r = judge(d.rows, manifest);
  if (r.fails.length) {
    r.fails.forEach(function (x) { process.stdout.write('[FAIL] ' + x + '\n'); });
    return 1;
  }
  process.stdout.write('[窗] ' + (d.since || '?') + ' → ' + (d.until || '?') + '｜crash 表带栈行 ' + r.total + ' 条\n');
  r.known.forEach(function (b) {
    process.stdout.write('[已知] ' + b.id + '（' + b.status + '）命中 ' + b.hits + ' 条 ' + b.firstAt + '…' + b.lastAt + ' 用户 ' + Object.keys(b.users).join(',') + ' 壳 ' + Object.keys(b.shells).join(',') + '\n');
  });
  r.unknown.forEach(function (b) {
    process.stdout.write('[新指纹] ' + b.exception + ' @ ' + b.top + ' 命中 ' + b.hits + ' 条，首见 ' + b.firstAt + '（样本 id=' + b.sampleId + '）⇒ 须归因并登记进 ' + MANIFEST_REL + '\n');
  });
  if (r.unknown.length) { process.stdout.write('[FAIL] 未登记栈 ' + r.unknown.length + ' 族\n'); return 1; }
  process.stdout.write('[OK] 窗内 ' + r.known.length + ' 族全部已登记\n');
  return 0;
}

module.exports = {
  framesOf: framesOf,
  sigOf: sigOf,
  crashRows: crashRows,
  validateManifest: validateManifest,
  matches: matches,
  judge: judge,
  main: main,
  MANIFEST_REL: MANIFEST_REL,
  STATES: STATES
};

if (require.main === module) process.exit(main(process.argv.slice(2)));
