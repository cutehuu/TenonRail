'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');

const LIVE = path.resolve(__dirname, '..', '..');

/** 主工作树（写帐、产物、commit 始终落这里） */
function repoLiveRoot() {
  return LIVE;
}

/**
 * 回归读盘根：发版窗内 TENONRAIL_SHIP_READ_ROOT 指向 worktree 快照，旁路改主树不影响套件读数。
 */
/** 临时夹具（心跳/队列沙箱）不跟发版快照走。快照只改主树和全量树的读盘。 */
function isTempTree(dir) {
  const tmp = path.resolve(os.tmpdir());
  const rel = path.relative(tmp, path.resolve(dir));
  return !!rel && rel !== '.' && rel.indexOf('..') !== 0 && !path.isAbsolute(rel);
}

function rootFor(live, env) {
  const here = path.resolve(live);
  const snap = String((env && env.TENONRAIL_SHIP_READ_ROOT) || '').trim();
  if (snap && fs.existsSync(path.join(snap, 'regression', 'run.cjs'))) {
    if (isTempTree(here)) return here;
    return path.resolve(snap);
  }
  return here;
}

function repoRoot() {
  return rootFor(LIVE, process.env);
}

module.exports = { repoRoot: repoRoot, repoLiveRoot: repoLiveRoot, rootFor: rootFor, isTempTree: isTempTree };
