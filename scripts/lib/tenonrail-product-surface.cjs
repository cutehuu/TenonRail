#!/usr/bin/env node
'use strict';
/**
 * 「产品面」单一来源（2026-11-11）
 *
 * 为什么要有这个文件：
 *   产品面的定义原先散在 4 个地方，且**只覆盖 content/api/includes/android.src**，
 *   把真正会上线的站点目录 `download/`、`share/`、`legal/`、`pay/` 全漏了。
 *   后果很具体：11-11 改下载页接微下载、改分享页修深链，这两件都是**用户直接看得见**的
 *   线上内容，可 virus-clock 的 dirtyProd 和五检的 cleanFresh 都认为「你没动产品」——
 *   于是它们可以常年挂着不提交，没人拦。这就是「留债」的口子。
 *
 * 口径：与 deploy-native-app-server 的 DEPLOY_TREES 对齐（content/download/legal/pay/share），
 *   去掉 vendor（第三方）与 uploads（用户上传），再加上 api/includes 与安卓壳源码。
 *   scripts/、regression/ 不算产品：改它们不影响线上行为，只影响下次能不能过闸，
 *   算进来会让「每改一条判据都触发病毒库时钟闸」，得不偿失。
 */
const PRODUCT_PREFIXES = [
  'content/',
  'download/',
  'share/',
  'legal/',
  'pay/',
  'api/',
  'includes/',
  'mobile/android/app/src/',
];

const SITE_ENTRY_FILES = ['index.php', 'version_tenonrail.php'];

const PRODUCT_EXACT = [
  ...SITE_ENTRY_FILES,
  'scripts/tenonrail-repair-table.cjs',
  'scripts/content-export-html.cjs',
  'mobile/android/app/build.gradle',
];

const IGNORE_BASENAME = ['.gitkeep', '.gitattributes', '.gitignore', '.keep'];

function normRel(rel) {
  return String(rel || '').trim().replace(/^"|"$/g, '').replace(/\\/g, '/');
}

/** 这一件算不算「产品改动」（会上线、用户看得见） */
function isProductFile(rel) {
  const p = normRel(rel);
  if (!p) return false;
  const base = p.split('/').pop();
  if (IGNORE_BASENAME.indexOf(base) >= 0) return false;
  if (PRODUCT_EXACT.indexOf(p) >= 0) return true;
  return PRODUCT_PREFIXES.some(function (pre) { return p.indexOf(pre) === 0; });
}

// 稿面路径只接受仓内产品。保留旧稿和旧工具分册使用的移动目录。
function isDraftProductPath(rel) {
  const p = normRel(rel).replace(/^\.\//,'');
  if (!p || p.split('/').some(part=>!part || part==='.' || part==='..') || /^(scripts|regression)\//.test(p)) return false;
  return isProductFile(p) || /^(mobile|app)\//.test(p);
}

function draftProductPaths(text) {
  const values = String(text || '').match(/[\w.-]+(?:[\/\\][\w.-]+)*\.(?:js|css|php|java|cjs|html|ts|xml|gradle)(?![\w./-])/gi) || [];
  return [...new Set(values.map(value=>normRel(value).replace(/^\.\//,'')).filter(isDraftProductPath))];
}

module.exports = {
  SITE_ENTRY_FILES,
  isDraftProductPath,
  draftProductPaths,
  PRODUCT_PREFIXES: PRODUCT_PREFIXES,
  PRODUCT_EXACT: PRODUCT_EXACT,
  IGNORE_BASENAME: IGNORE_BASENAME,
  isProductFile: isProductFile,
  normRel: normRel,
};
