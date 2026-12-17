#!/usr/bin/env node
/**
 * 口令「维修单」= 查日志 + 时段/用户/版本去重 + 四列表 + 判定维修单或写方案。
 * 参数与 scripts/tenonrail-repair-table.cjs 相同：--since --until --hours --user --users --ota --apk --dump
 */
'use strict';
const { spawnSync } = require('child_process');
const path = require('path');
const r = spawnSync(process.execPath, [path.join(__dirname, 'tenonrail-repair-table.cjs')].concat(process.argv.slice(2)), {
  cwd: path.join(__dirname, '..'),
  stdio: 'inherit'
});
console.log('[热更] 进首页不再自动换页。核对：node scripts/tenonrail-ota-escape.cjs');
process.exit(require('./lib/tenonrail-exit-codes.cjs').childExit(r.status,r.signal,r.error));
