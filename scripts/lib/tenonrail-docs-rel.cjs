'use strict';

const fs = require('fs');
const path = require('path');

const ARCHIVE_DIR = 'docs/历史方案';

/* 2026-12-09 主人令（拆家读盘）：方案/验收文档有一部分在项目仓（<PROJECT_HOME>/docs），
   不在机器仓。原来只按 root 找 ⇒ 机器仓没有的文档一律 ''，套件判「plan missing …」红。
   先按 root 找（夹具/临时根优先），找不到再回落项目仓。 */
function projectRootSafe() {
  try {
    const h = require('./tenonrail-paths.cjs').projectHome();
    if (h) return path.normalize(h);
  } catch (eH) { /* 回落调用方根 */ }
  return '';
}

function reviewMdAbs(root, base) {
  const stem = String(base || '').replace(/\.md$/i, '');
  if (!stem) return '';
  return path.join(root, 'docs', stem + '-待核文件', base);
}

function findUnder(n, root, isFile) {
  const abs = path.join(root, n.replace(/\//g, path.sep));
  if (isFile(abs)) return abs;
  const base = path.basename(n);
  if (!/\.md$/i.test(base)) return '';
  if (/^docs\//.test(n) && n.indexOf(ARCHIVE_DIR + '/') !== 0) {
    const review = reviewMdAbs(root, base);
    if (isFile(review)) return review;
    const hist = path.join(root, ARCHIVE_DIR.replace(/\//g, path.sep), base);
    if (isFile(hist)) return hist;
  }
  if (n.indexOf(ARCHIVE_DIR + '/') === 0) {
    const live = path.join(root, 'docs', base);
    if (isFile(live)) return live;
  }
  return '';
}

function fileCheck(abs) {
  try {
    return fs.existsSync(abs) && fs.statSync(abs).isFile();
  } catch (e) {
    return false;
  }
}

function realCheck(abs) {
  return realFile(abs);
}

function resolveDocsMd(rel, root) {
  const n = String(rel || '').replace(/\\/g, '/');
  if (!n) return '';
  let hit = findUnder(n, root, fileCheck);
  if (!hit) {
    const h = projectRootSafe();
    if (h && path.resolve(h) !== path.resolve(root)) hit = findUnder(n, h, fileCheck);
  }
  if (hit) return hit;
  return path.join(root, n.replace(/\//g, path.sep));
}

function readDocsMd(rel, root) {
  const abs = resolveDocsMd(rel, root);
  return fileCheck(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/** 实盘判定：不认 tenonrail-docs-read 打的 existsSync 补丁（写盘/挪文件必须用这个）。 */
function realFile(p) {
  try {
    return fs.lstatSync(p).isFile();
  } catch (e) {
    return false;
  }
}

/** 实盘路径：根 → 待核夹 → 历史方案；根里没有时回落项目仓。写方案正文前先解析。 */
function resolveDocsMdReal(rel, root) {
  const n = String(rel || '').replace(/\\/g, '/');
  if (!n) return '';
  let hit = findUnder(n, root, realCheck);
  if (!hit) {
    const h = projectRootSafe();
    if (h && path.resolve(h) !== path.resolve(root)) hit = findUnder(n, h, realCheck);
  }
  if (hit) return hit;
  return path.join(root, n.replace(/\//g, path.sep));
}

module.exports = {
  ARCHIVE_DIR: ARCHIVE_DIR,
  reviewMdAbs: reviewMdAbs,
  resolveDocsMd: resolveDocsMd,
  resolveDocsMdReal: resolveDocsMdReal,
  realFile: realFile,
  readDocsMd: readDocsMd
};
