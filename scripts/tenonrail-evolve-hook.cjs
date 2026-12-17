'use strict';

const fs = require('fs');
const evolve = require('./lib/tenonrail-evolve-skip.cjs');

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

if (mode === '--shell') {
  const cmd = String(input.command || '');
  const jumped = evolve.shouldSkip(cmd);
  if (jumped) deny('这条命令跑过，所读文件未变，不要再跑。要重跑：TENONRAIL_EVOLVE_RERUN=1');
  else allow();
} else if (mode === '--shell-done') {
  const cmd = String(input.command || '');
  const code = Number(input.exit_code != null ? input.exit_code : input.exitCode);
  if (cmd && !isNaN(code)) evolve.note(cmd, code);
  allow();
} else if (mode === '--read') {
  const tool = input.tool_input || input.toolInput || input;
  const file = tool.path || tool.file_path || tool.target_file || '';
  if (evolve.shouldSkipRead(file)) deny('文件未变，不要再读：' + file);
  else allow();
} else if (mode === '--read-done') {
  const tool = input.tool_input || input.toolInput || input;
  const file = tool.path || tool.file_path || tool.target_file || '';
  evolve.noteRead(file);
  process.stdout.write(JSON.stringify({}));
} else {
  allow();
}
