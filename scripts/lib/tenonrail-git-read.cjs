'use strict';
/** 只读 git 读数（入库机等入口不得直接 spawn git；由此 lib 统一） */
const { spawnSync } = require('child_process');

function shortHead(root) {
  const r = spawnSync('git', ['-c', 'core.quotepath=false', 'rev-parse', '--short', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  });
  return r.status === 0 ? String(r.stdout || '').trim() : '';
}

module.exports = { shortHead: shortHead };