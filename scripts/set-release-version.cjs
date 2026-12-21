#!/usr/bin/env node
const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const targetFile = path.join(repoRoot, 'release-version.txt');

function pad(n) {
  return String(n).padStart(2, '0');
}

function buildTimestamp(date) {
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

function parseArgs(argv) {
  const args = { version: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const part = argv[i];
    if (part === '--version' || part === '-v') {
      args.version = String(argv[i + 1] || '').trim();
      i += 1;
    }
  }
  return args;
}

function normalizeVersion(input) {
  const value = String(input || '').trim();
  if (!value) {
    return buildTimestamp(new Date());
  }
  if (!/^[A-Za-z0-9._-]+$/.test(value)) {
    throw new Error('发布号仅允许字母、数字、点、下划线、中划线。');
  }
  return value;
}

(function main() {
  const argv=process.argv.slice(2);
  if(!((argv.length===1 && argv[0]==='--write')||
      (argv.length===2 && ['--version','-v'].includes(argv[0]) && argv[1].trim()))){
    console.log('用法：--write 生成时间戳，或 --version <发布号> 写入指定版本');
    if(argv.length)process.exitCode=2;
    return;
  }
  const args = parseArgs(process.argv.slice(2));
  const version = normalizeVersion(args.version);
  fs.writeFileSync(targetFile, version + '\n', 'utf8');
  console.log('[tenonrail] release-version.txt updated');
  console.log('[tenonrail] version = ' + version);
  console.log('[tenonrail] file    = ' + targetFile);
})();
