#!/usr/bin/env node
'use strict';
/**
 * Cursor 钩（可选加速）：默认仅登记待收口；即时入库须 TENONRAIL_CURSOR_HOOK_COMMIT=1。
 * 正路：写者命令 writer-exit / preflight gray-tail / --flush（不依赖本钩）。
 */

const fs = require('fs');
const tail = require('./lib/tenonrail-edit-tail.cjs');

function readStdin() {
  try { return fs.readFileSync(0, 'utf8'); } catch (e) { return ''; }
}

function allow() {
  process.stdout.write(JSON.stringify({ permission: 'allow' }));
}

function deny(msg) {
  process.stdout.write(JSON.stringify({
    permission: 'deny',
    user_message: msg,
    agent_message: msg,
  }));
}

const mode = process.argv[2] || '';
let input = {};
try { input = JSON.parse(readStdin() || '{}'); } catch (e) { input = {}; }

if (process.env.TENONRAIL_EDIT_TAIL_OFF === '1') {
  allow();
  process.exit(0);
}

if (mode === '--post-write') {
  const tool = input.tool_input || input.toolInput || input;
  const p = tool.path || tool.file_path || tool.target_file || '';
  if (!p) { allow(); process.exit(0); }
  try {
    const r = tail.saveCommitOnWrite(p, { source: 'cursor-write' });
    if (r.sha) {
      process.stderr.write('[改件尾] Save 已跟尾入库 ' + r.sha + '\n');
    } else if (r.deferred) {
      process.stderr.write('[改件尾] ' + (r.why || '发版链中登记待收口') + '\n');
    } else if (r.ok && r.next) {
      process.stderr.write('[改件尾] 已登记；收口正路：' + r.next + '\n');
    } else if (!r.ok && r.next) {
      process.stderr.write('[指路] ' + r.next + '\n');
    }
  } catch (eW) { /* 钩不挡写入 */ }
  allow();
  process.exit(0);
}

if (mode === '--after-shell') {
  const cmd = String(input.command || input.cmd || '');
  const code = Number(input.exit_code != null ? input.exit_code : input.exitCode);
  if (!cmd || isNaN(code)) { allow(); process.exit(0); }
  try {
    const r = tail.followAfterCommand(cmd, code);
    if (r && r.sha) {
      process.stderr.write('[改件尾] 命令成功后自动入库 ' + r.sha + '\n');
    } else if (r && !r.ok && r.next) {
      process.stderr.write('[指路] ' + r.next + '\n');
    } else if (r && r.code === 'ship-pause') {
      process.stderr.write('[改件尾] 发版链中：等 release-commit 同笔入库，勿旁路 git\n');
    }
  } catch (e) { /* 钩失败不挡命令 */ }
  allow();
  process.exit(0);
}

allow();
process.exit(0);