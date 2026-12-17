#!/usr/bin/env node
'use strict';

// 已接过旧钩子的检出可显式摘除登记。旧宿主即使尚未迁移也不会读取提问。
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const FILE = '.cursor/hooks.json';
const COMMAND = 'node scripts/tenonrail-memory-recall-hook.cjs';

function detach() {
  const file = path.join(ROOT, FILE);
  if (!fs.existsSync(file)) return false;
  const before = fs.readFileSync(file, 'utf8');
  const config = JSON.parse(before);
  const prompts = config.hooks?.beforeSubmitPrompt;
  if (!Array.isArray(prompts) || !prompts.some(item => item.command === COMMAND)) return false;
  config.hooks.beforeSubmitPrompt = prompts.filter(item => item.command !== COMMAND);
  const eol = before.includes('\r\n') ? '\r\n' : '\n';
  const after = (JSON.stringify(config, null, 2) + '\n').replace(/\n/g, eol);
  if (fs.readFileSync(file, 'utf8') !== before) throw new Error('钩子配置已变更，请从当前配置重读');
  fs.writeFileSync(file, after);
  try {
    require('./lib/tenonrail-machine-ledger.cjs').record(ROOT, 'apply', FILE, {
      machine: 'tenonrail-memory-recall-hook', why: 'detach-retired-hook'
    });
  } catch (error) {
    if (fs.readFileSync(file, 'utf8') === after) fs.writeFileSync(file, before);
    throw error;
  }
  return true;
}

if (require.main === module) {
  if (process.argv.length === 3 && process.argv[2] === '--detach') {
    console.log(detach() ? '已摘除旧记忆钩子' : '旧记忆钩子未挂载');
  } else {
    process.stdout.write('{}\n');
  }
}
