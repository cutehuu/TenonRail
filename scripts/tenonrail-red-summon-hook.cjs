#!/usr/bin/env node
'use strict';
/**
 * 修红器喊 Agent：与写稿机 --blueprint 同形。
 * Cursor sessionStart / beforeSubmitPrompt 把「立刻修」单塞进本对话，禁止只写 jsonl 没人接。
 */
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

function readStdin() {
  try { return require('fs').readFileSync(0, 'utf8'); } catch (e) { return ''; }
}

function main() {
  let ticket = '';
  try {
    ticket = require('./lib/tenonrail-red-repair-toolbox.cjs').readAgentTicket();
  } catch (e) { ticket = ''; }
  const raw = readStdin();
  let ev = '';
  try {
    const j = JSON.parse(raw || '{}');
    ev = String(j.hook_event_name || j.event || '');
  } catch (eJ) { /* */ }
  if (!ticket) {
    process.stdout.write('{}\n');
    return 0;
  }
  const ctx = [
    '【修红器立刻修 · 写稿机填空同形】机器步法已尽。监督会话 Agent 必须当轮修完这一格，禁止回主人「只能人修」。',
    ticket.slice(0, 4000),
  ].join('\n');
  const out = { additional_context: ctx };
  if (/stop/i.test(ev)) {
    out.followup_message = '修红器立刻修单还在：当轮修完再停。禁止回主人等人敲代码。';
  }
  process.stdout.write(JSON.stringify(out) + '\n');
  return 0;
}

if (require.main === module) process.exit(main());
module.exports = { main };
