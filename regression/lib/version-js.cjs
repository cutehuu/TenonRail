'use strict';
/** regression 共用：合并后的 JS 加载表文本，代替扫 content/version.php 旧 $jsFiles */
const path = require('path');
const { collectJsFiles } = require('../../scripts/lib/tenonrail-version-js-files.cjs');
const { repoRoot } = require('../lib/repo-root.cjs');

function versionJsList(root) {
  return collectJsFiles(root || repoRoot());
}

function versionJsText(root) {
  return versionJsList(root).join('\n');
}

function versionJsIndex(rel, root) {
  return versionJsList(root).indexOf(rel);
}

module.exports = {
  versionJsList,
  versionJsText,
  versionJsIndex,
};
