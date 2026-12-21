#!/usr/bin/env node
/**
 * 从甲项目同步鲁班锁登录 DB 配置（FTP 上传）
 *
 * 实现见 sync-login-db-from-other-project.cjs
 *
 * 用法：
 *   node scripts/restore-login-db-from-backup.cjs
 *   node scripts/restore-login-db-from-backup.cjs --dry-run
 */
const { spawnSync } = require('child_process');
const path = require('path');

const script = path.join(__dirname, 'sync-login-db-from-other-project.cjs');
const args = process.argv.slice(2);
const r = spawnSync(process.execPath, [script].concat(args), { stdio: 'inherit' });
process.exit(r.status === null ? 1 : r.status);
