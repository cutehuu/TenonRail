#!/usr/bin/env node
'use strict';
/* 旧宿主配置兼容。正式入口使用 TenonRail。 */
const hook = require('./tenonrail-entrance-hook.cjs');
if (require.main === module) {
  process.exitCode = process.argv.includes('--self-check') ? (hook.selfCheck() ? 0 : 1) : hook.main();
}
module.exports = hook;
