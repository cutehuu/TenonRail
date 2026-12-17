'use strict';
/**
 * 产品读盘根（2026-12-09，拆家第5缺口的共用口）。
 *
 * 背景：套件与打包器住在机器仓（<MACHINE_ROOT>），产品件在项目仓（registry 的 projectHome）。
 * 这两个根不是同一个之后，任何「按 repoRoot() 拼 content/… / api/…」的读盘都会 ENOENT，
 * 把质量口径判成红、把产品提交硬拦下来。
 *
 * 用法：root = require('./product-root.cjs')(root || repoRoot());
 * 规则：扫的是产品面（content/api/includes/mobile/pay/download/share/legal/tools）→ 项目根；
 *       其余（scripts/regression/docs/…）→ 调用方给的机器仓根。
 */
const path = require('path');
const fs = require('node:fs');
const productPaths = () => require('../../scripts/lib/tenonrail-paths.cjs');

const MACHINE_ROOT = path.resolve(__dirname,'..','..');
const SHELL_FILES = new Set(['mobile/android/app/build.gradle','includes/tenonrail_app_version.php','.cursor/rules/tenonrail-sab-bar.mdc']);


function frozen(root) {
  if (!root) return false;
  const selected = process.env.TENONRAIL_SHIP_READ_ROOT || process.env.TENONRAIL_CLEAN_VERIFY_ROOT;
  return !!selected && path.relative(root,selected)==='';
}

const PROJECT_DOCS = /^docs\//;
const trackedDocs = new Map();
// The test runner reads hundreds of documents from an immutable pair of
// revisions. Index each repository once per run, ignoring inherited Git hooks.
function ownsDocument(repo, name) {
  if (!trackedDocs.has(repo)) {
    const result=require('../../scripts/lib/tenonrail-project-git.cjs').gitAt(repo,['ls-files','-z','--','docs']);
    if (result.status!==0) throw Error('无法核对文档所属仓库 '+repo);
    trackedDocs.set(repo,new Set(result.stdout.split('\0').filter(Boolean)));
  }
  return trackedDocs.get(repo).has(name);
}

function baseFor(root, rel) {
  const source = root || MACHINE_ROOT;
  const name = String(rel || '').replace(/\\/g, '/');
  if (frozen(source) || path.relative(source, MACHINE_ROOT) !== '') return source;
  if (productPaths().isProductPath(name) || SHELL_FILES.has(name)) return productRoot(source);
  if (PROJECT_DOCS.test(name) && !name.split('/').includes('..')) {
    const product=productPaths().projectHome();
    if (!product || !path.relative(source,product) || ownsDocument(source,name)) return source;
    if (ownsDocument(product,name)) return product;
    // Legacy references to a root plan can denote a tracked archived plan.
    if (/^docs\/[^/]+实施方案\.md$/.test(name)) {
      const archived='docs/历史方案/'+path.basename(name);
      if (ownsDocument(source,archived)) return source;
      if (ownsDocument(product,archived)) return product;
    }
    if (!fs.existsSync(path.join(source,name))) return product;
  }
  return source;
}

/** 生产机器根换到登记产品根。隔离调用者保留给定的目录。 */
function productRoot(root) {
  const source = root || MACHINE_ROOT;
  if (frozen(source) || path.relative(source, MACHINE_ROOT) !== '') return source;
  const home = productPaths().projectHome();
  if (!home) throw Error('产品根缺唯一接管项目');
  return home;
}

/** Git 对象来自真实仓库。冻结合并目录的索引只属于机器仓。 */
function productGitRoot(root) {
  if (!frozen(root)) return productRoot(root);
  const product = productGitRef(root);
  const machine = process.env.TENONRAIL_SHIP_READ_HEAD || process.env.TENONRAIL_CLEAN_VERIFY_HEAD;
  if (!product || product === machine) return root;
  const home = productPaths().projectHome();
  if (!home) throw new Error('找不到冻结产品提交所属仓库：' + product);
  return home;
}

function productGitRef(root) {
  if (!frozen(root)) return '';
  return process.env.TENONRAIL_SHIP_READ_PRODUCT_HEAD || process.env.TENONRAIL_CLEAN_VERIFY_PRODUCT_HEAD || '';
}

productRoot.productGitRef = productGitRef;
productRoot.productGitRoot = productGitRoot;
productRoot.baseFor = baseFor;
productRoot.productRoot = productRoot;

module.exports = productRoot;
