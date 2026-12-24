#!/usr/bin/env node
'use strict';
/**
 * 产品面占用牌（2026-11-23 主人令）
 *
 * 主人原话：「做成机器能力，识别哪个文件在被占着，如果你要改的和他的不重合，那你就可以改。」
 *
 * 背景：写稿机以前只判「产品面树干净不干净」（布尔）。两窗并行时，别窗在改 A 件，
 * 我这刀只动 B 件，却被整片挡住——正确口径是**看重合**：
 *   ① 占用面 = `git status` 里属于产品面的脏件（未入库）；
 *   ② 本刀面 = 稿里的「本刀产品文件清单」（或调用方 --check 点名的路径）；
 *   ③ 交集为空 ⇒ 放行（并在日志里写明"避开谁"）；有交集 ⇒ 挡住并**点名**是哪个文件被谁占着。
 *
 * 用法：
 *   node scripts/tenonrail-product-lane.cjs                    # 列当前占用（谁占着哪些产品件）
 *   node scripts/tenonrail-product-lane.cjs --check=a.js,b.js  # 我这刀要改这些：空交集 → exit 0；重合 → exit 7 并点名
 *   node scripts/tenonrail-product-lane.cjs --check-file=<稿>  # 从稿里读「本刀产品文件清单」
 *   node scripts/tenonrail-product-lane.cjs --json
 *
 * 退出码：0 可改（无重合）｜7 被占（有重合）｜2 用法错
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const EXIT = require('./lib/tenonrail-exit-codes.cjs');

function norm(p) { return String(p || '').replace(/\\/g, '/').replace(/^\.\//, '').trim(); }

/** 产品面判定：与写稿机同一套（tenonrail-product-surface） */
function isProduct(rel) {
  try { return require('./lib/tenonrail-product-surface.cjs').isProductFile(rel); } catch (e) { return false; }
}

/** 当前占用：产品面的脏件 + 每件最后改动时间（同一仓里另一窗写的） */
function occupied() {
  /* 2026-12-23 拆仓修：占用面读产品根，不读机器仓里陈旧的嵌入式副本。 */
  const productRoot = require('./lib/tenonrail-paths.cjs').projectHome() || ROOT;
  const r = cp.spawnSync('git', ['status', '--porcelain', '-z'], { cwd: productRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) return { ok: false, why: 'git status 取不到', files: [] };
  const out = String(r.stdout || '');
  const rows = out.split('\0').filter(Boolean);
  const files = [];
  rows.forEach(function (row) {
    const rel = norm(row.slice(3).split('\0')[0]);
    if (!rel || !isProduct(rel)) return;
    let mtime = 0;
    try { mtime = fs.statSync(path.join(productRoot, rel)).mtimeMs; } catch (e) { mtime = 0; }
    files.push({ file: rel, status: row.slice(0, 2).trim() || '?', mtime: mtime, ago: mtime ? Math.round((Date.now() - mtime) / 1000) : -1 });
  });
  return { ok: true, files: files };
}

/** 稿里「本刀产品文件清单」解析（只认产品面路径） */
function scopeFromDraft(rel) {
  let src = '';
  const target = path.resolve(ROOT, String(rel || ''));
  try { src = fs.readFileSync(target, 'utf8'); } catch (e) { return { ok: false, why: '稿读不到：' + rel, files: [] }; }
  const out = [];
  const re = /((?:content|api|includes|mobile|pay|download|share|legal)\/[^\s`|,，、)）]+)/g;
  let m;
  while ((m = re.exec(src))) {
    const f = norm(m[1]).replace(/[.:：]+$/, '');
    if (isProduct(f) && out.indexOf(f) < 0) out.push(f);
  }
  return { ok: out.length > 0, why: out.length ? '' : '稿里没写出本刀要改的产品件（本刀产品文件清单为空）', files: out };
}

function main() {
  const argv = process.argv.slice(2);
  const occ = occupied();
  if (!occ.ok) { console.error('[product-lane] ' + occ.why); return 2; }
  const checkArg = (argv.filter(function (a) { return a.indexOf('--check=') === 0; })[0] || '').slice('--check='.length);
  const checkFile = (argv.filter(function (a) { return a.indexOf('--check-file=') === 0; })[0] || '').slice('--check-file='.length);
  const asJson = argv.indexOf('--json') >= 0;

  let mine = [];
  if (checkArg) mine = checkArg.split(',').map(norm).filter(Boolean);
  else if (checkFile) {
    const sc = scopeFromDraft(checkFile);
    if (!sc.ok && !asJson) console.warn('[product-lane] ' + sc.why + '（按"未知范围"处理：只警告不拦）');
    mine = sc.files;
  }

  if (asJson) {
    const overlap = mine.filter(function (f) { return occ.files.some(function (o) { return o.file === f; }); });
    console.log(JSON.stringify({ occupied: occ.files, mine: mine, overlap: overlap }, null, 2));
    return overlap.length ? 7 : 0;
  }

  if (!checkArg && !checkFile) {
    if (!occ.files.length) { console.log('[product-lane] 产品面空闲：没有未入库的产品改动，谁都能改'); return 0; }
    console.log('[product-lane] 产品面被占用 ' + occ.files.length + ' 件（未入库）：');
    occ.files.slice(0, 20).forEach(function (f) {
      console.log('  ' + f.status + '  ' + f.file + (f.ago >= 0 ? '　（' + f.ago + 's 前改动）' : ''));
    });
    if (occ.files.length > 20) console.log('  …其余 ' + (occ.files.length - 20) + ' 件略');
    return 0;
  }

  const overlap = mine.filter(function (f) { return occ.files.some(function (o) { return o.file === f; }); });
  if (!overlap.length) {
    console.log('[product-lane] 可改：本刀 ' + mine.length + ' 件，与占用面 ' + occ.files.length + ' 件**不重合**');
    if (occ.files.length) console.log('  避开：' + occ.files.slice(0, 10).map(function (f) { return f.file; }).join('、'));
    return 0;
  }
  console.error('[product-lane] 被占：本刀要改的这 ' + overlap.length + ' 件正被别处改着（未入库）');
  overlap.forEach(function (f) { console.error('  - ' + f); });
  console.error('  正路：等那件入库（或由它那侧提交）再动；不重合的件可以照改');
  return 7;
}

if (require.main === module) {
  const rc = main();
  /* --json 的调用方是机器：只输出纯 JSON，不追 [exit] 说明行（否则 JSON.parse 失败） */
  if (process.argv.indexOf('--json') >= 0) process.exit(rc);
  if (rc === 0) process.exit(EXIT.emit(EXIT.CODES.OK));
  if (rc === 7) process.exit(EXIT.emit(EXIT.CODES.BLOCKED));
  process.exit(EXIT.emit(EXIT.CODES.USAGE));
}
/** 供写稿机调用：给出"本刀范围 vs 占用面"的重合结论（不做 IO 之外的判断） */
function overlapFor(scopeFiles) {
  const occ = occupied();
  const mine = (scopeFiles || []).map(norm).filter(Boolean);
  const overlap = mine.filter(function (f) {
    return occ.ok && occ.files.some(function (o) { return o.file === f; });
  });
  return {
    ok: occ.ok,
    mine: mine,
    occupied: occ.ok ? occ.files : [],
    overlap: overlap,
    /** true = 必须停（有重合，或占用面取不到时保守停） */
    block: !occ.ok || overlap.length > 0,
  };
}

/** 从稿里读范围再判（写稿机三个门都用这个）。
    口径（2026-11-23 主人令）：**重合才停**；但"稿里还没写清单"时不能瞎放行——
    占用面为空就放（谁都没占，写进去也不会撞）；占用面非空则保守停，并说明"先把清单写出来"。 */
function overlapForDraft(draftRel) {
  const sc = scopeFromDraft(draftRel);
  const r = overlapFor(sc.files);
  r.scopeKnown = sc.ok;
  r.scopeWhy = sc.why;
  /* 是否因"清单未知"而保守停，由调用方决定：填槽阶段只告警（写的是稿），交付阶段才严格。 */
  r.scopeUnknownRisk = !sc.ok && r.occupied.length > 0;
  return r;
}

module.exports = { occupied: occupied, scopeFromDraft: scopeFromDraft, isProduct: isProduct, overlapFor: overlapFor, overlapForDraft: overlapForDraft };
