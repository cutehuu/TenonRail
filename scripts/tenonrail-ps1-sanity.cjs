#!/usr/bin/env node
'use strict';
/* ps1 内容 sanity（纯 Node 读文件验标记，给 edit-guard 记账用） */
const fs = require('fs');
const path = require('path');
const rel = process.argv[2] || 'scripts/setup-build-env.ps1';
const s = fs.readFileSync(path.join(__dirname, '..', rel.replace(/\\/g, '/')), 'utf8');
if (s.length < 100 || !/^\s*#|\$[\w]+\s*=/.test(s)) {
  console.error('[ps1-sanity] 内容不完整：' + rel);
  process.exit(1);
}
console.log('[ps1-sanity] OK ' + rel);
