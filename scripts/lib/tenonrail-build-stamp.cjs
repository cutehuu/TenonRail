'use strict';
/* 构建时间显式化：SOURCE_DATE_EPOCH → git 提交时间 → 当前时间。 */
const { execSync } = require('child_process');

function buildStamp(opts) {
  const o = opts || {};
  const env = String(o.env || process.env.SOURCE_DATE_EPOCH || '').trim();
  if (/^\d+$/.test(env)) return new Date(Number(env) * 1000).toISOString();
  try {
    const iso = execSync('git log -1 --format=%cI', { encoding: 'utf8', cwd: o.cwd || process.cwd() }).trim();
    if (iso) return new Date(iso).toISOString();
  } catch (e) { /* 无 git 时回落到当前时间 */ }
  return new Date().toISOString();
}

module.exports = { buildStamp: buildStamp };
