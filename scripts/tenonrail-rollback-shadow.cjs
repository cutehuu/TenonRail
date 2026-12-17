#!/usr/bin/env node
'use strict';
/**
 * 回滚「影子演练」（2026-11-11 EVOLVE-2 第五步）
 *
 * `tenonrail-rollback-drill --check` 只证明「回滚计划能生成」；它不证明**归档本身是完整的**。
 * 真出事时才发现归档缺件，就等于没有回滚资产。本件把最新归档逐件验一遍：
 *   manifest.json 里的每一件均以文件字节数及 SHA-256 与归档实物比对；
 * 并比对「归档清单的 revision」与目录名是否一致（防止把旧目录当新归档）。
 *
 * 只读：不写发布位、不上 OSS、不部署、不改任何文件。
 *
 * 用法：
 *   node scripts/tenonrail-rollback-shadow.cjs              验最新一份归档
 *   node scripts/tenonrail-rollback-shadow.cjs --all        验全部归档（慢）
 *   node scripts/tenonrail-rollback-shadow.cjs --json
 *
 * 退出码：0 完整或本机无归档（无归档时明说，不当红）；1 有缺口（点名）。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { archiveRoot, orderArchiveRevisions } = require('./ota-history.cjs');

const ROOT = path.resolve(__dirname, '..');
function dirs(historyRoot = archiveRoot(ROOT)) {
  try {
    return orderArchiveRevisions(fs.readdirSync(historyRoot, { withFileTypes: true })
      .filter(entry => entry.isDirectory()).map(entry => entry.name));
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

function verify(dir, historyRoot = archiveRoot(ROOT)) {
  if (!/^\d{1,16}$/.test(dir)) throw new Error('无有效归档编号');
  const abs = path.join(historyRoot, dir);
  const manPath = path.join(abs, 'manifest.json');
  const out = { dir: dir, ok: false, files: 0, missing: [], sizeBad: [], hashBad: [], problems: [] };
  let man = null;
  try { man = JSON.parse(fs.readFileSync(manPath, 'utf8')); } catch (e) {
    out.problems.push('manifest.json 读不到或不是 JSON：' + ((e && e.message) || e));
    return out;
  }
  const list = Array.isArray(man.files) ? man.files : [];
  if (!list.length) out.problems.push('manifest.files 为空');
  if (String(man.revision || '') !== dir) out.problems.push('清单修订与归档目录不同');
  const seen = new Set();
  const archive = fs.realpathSync(abs);
  for (const row of list) {
    const rel = row && row.path;
    if (typeof rel !== 'string' || !rel || seen.has(rel)
        || !/^[a-f0-9]{64}$/i.test(row.hash || '') || !Number.isSafeInteger(Number(row.size ?? row.bytes)) || Number(row.size ?? row.bytes) < 0) {
      out.problems.push('归档清单存在重复或缺少路径、长度、摘要');
      continue;
    }
    seen.add(rel);
    out.files += 1;
    try {
      const file = fs.realpathSync(path.resolve(archive, rel));
      const inside = path.relative(archive, file);
      if (!inside || path.isAbsolute(inside) || inside === '..' || inside.startsWith('..' + path.sep)) {
        out.problems.push('归档文件超出本目录：' + rel);
        continue;
      }
      const bytes = fs.readFileSync(file);
      if (bytes.length !== Number(row.size ?? row.bytes)) out.sizeBad.push(rel);
      if (crypto.createHash('sha256').update(bytes).digest('hex') !== row.hash.toLowerCase()) out.hashBad.push(rel);
    } catch (error) { out.missing.push(rel + '（' + (error.code || '读取失败') + '）'); }
  }
  out.ok = !out.problems.length && !out.missing.length && !out.sizeBad.length && !out.hashBad.length && out.files > 0;
  return out;
}

function main() {
  const argv = process.argv.slice(2);
  const all = argv.indexOf('--all') >= 0;
  const asJson = argv.indexOf('--json') >= 0;
  const list = dirs();
  if (!list.length) {
    console.log('[shadow] 本机没有 .ota-history 归档——不算红，但证明不了可回滚');
    process.exit(0);
  }
  const targets = all ? list : [list[list.length - 1]];
  const results = targets.map(dir => verify(dir));
  if (asJson) {
    process.stdout.write(JSON.stringify({ ok: results.every(function (r) { return r.ok; }), results: results }, null, 2) + '\n');
    process.exit(results.every(function (r) { return r.ok; }) ? 0 : 1);
  }
  results.forEach(function (r) {
    console.log('[shadow] ' + r.dir + '：' + (r.ok ? '完整' : '有缺口') + '（' + r.files + ' 件）');
    r.problems.forEach(function (p) { console.log('  ! ' + p); });
    r.missing.slice(0, 5).forEach(function (m) { console.log('  缺件 ' + m); });
    r.sizeBad.slice(0, 5).forEach(function (m) { console.log('  尺寸不符 ' + m); });
    r.hashBad.slice(0, 5).forEach(m => console.log('  摘要不符 ' + m));
  });
  process.exit(results.every(function (r) { return r.ok; }) ? 0 : 1);
}

module.exports = { verify: verify, dirs: dirs };

if (require.main === module) main();
