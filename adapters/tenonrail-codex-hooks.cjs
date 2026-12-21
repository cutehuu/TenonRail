#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const hub = require('../scripts/lib/tenonrail-dialogue-hub.cjs');
const { detectHost } = require('../scripts/lib/tenonrail-host-notify.cjs');

const EVENTS = ['UserPromptSubmit', 'Stop'];
const TAG = '--tenonrail-codex-dialogue';
const BOOKED = '【本轮已入账】';
const UNBOOKED = '【本轮未入账】';
const ID = /^[a-z0-9][a-z0-9._-]{0,47}$/i;

function register(projectHome, options = {}) {
  if (detectHost(options.env).id !== 'codex') return { ok: true, state: 'other-host' };
  try {
    const project = fs.realpathSync(projectHome);
    const folder = path.join(project, '.codex');
    const file = path.join(folder, 'hooks.json');
    const args = Buffer.from(JSON.stringify({ project, registry: options.registry })).toString('hex');
    const script = __filename.replaceAll('\\', '/');
    if (process.platform === 'win32' && /[%$`"\r\n]/.test(script)) throw Error('Codex 命令无法安全引用机器路径');
    const quoted = process.platform === 'win32' ? `"${script}"` : `'${script.replaceAll("'", "'\\''")}'`;
    const command = `node ${quoted} ${args} ${TAG}`;
    const handler = { type: 'command', command, timeout: 10, statusMessage: '鲁班锁正在记录对话账' };
    fs.mkdirSync(folder, { recursive: true });
    if (fs.lstatSync(folder).isSymbolicLink() || fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw Error('项目钩子路径是符号链接');
    }
    const previous = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const doc = previous ? JSON.parse(previous.replace(/^\uFEFF/, '')) : { hooks: {} };
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw Error('Codex 钩子配置格式无效');
    doc.hooks ??= {};
    if (typeof doc.hooks !== 'object' || Array.isArray(doc.hooks)) throw Error('Codex hooks 字段格式无效');

    let changed = false;
    for (const event of EVENTS) {
      const groups = doc.hooks[event] ?? [];
      if (!Array.isArray(groups) || groups.some(group => !Array.isArray(group?.hooks))) {
        throw Error(`Codex ${event} 配置格式无效`);
      }
      const next = [];
      let found = false;
      for (const group of groups) {
        const hooks = group.hooks.filter(hook => {
          if (typeof hook?.command !== 'string' || !hook.command.endsWith(' ' + TAG)) return true;
          if (found || hook.command !== command) { changed = true; return false; }
          found = true;
          return true;
        });
        if (hooks.length || !group.hooks.length) next.push({ ...group, hooks });
      }
      if (!found) { next.push({ hooks: [handler] }); changed = true; }
      doc.hooks[event] = next;
    }
    if (!changed) return { ok: true, state: 'registered', file };
    const temp = file + '.' + crypto.randomUUID() + '.tmp';
    try {
      fs.writeFileSync(temp, JSON.stringify(doc, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      if (current !== previous) throw Error('Codex 钩子配置已更新，请再次开机');
      fs.renameSync(temp, file);
    } finally { fs.rmSync(temp, { force: true }); }
    return { ok: true, state: 'registered', changed, file };
  } catch (error) {
    return { ok: false, state: 'registration-failed', why: error.code || error.message };
  }
}

// Codex delivers the authoritative final text through Stop. The transcript supplies actions and commentary.
function transcriptTurn(transcript, turnId) {
  if (typeof transcript !== 'string' || !path.isAbsolute(transcript)) throw Error('没有宿主动作记录');
  const assistantMessages = [];
  const actions = [];
  let active = false;
  let found = false;
  for (const line of fs.readFileSync(transcript, 'utf8').split(/\r?\n/)) {
    if (!line) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { throw Error('宿主动作记录未读全'); }
    const item = entry.payload;
    if (entry.type === 'event_msg' && item?.type === 'task_started') {
      if (active) break;
      active = item.turn_id === turnId;
      found ||= active;
    }
    if (!active) continue;
    if (entry.type === 'event_msg' && item?.type === 'task_complete') break;
    if (entry.type !== 'response_item') continue;
    if (item?.type === 'message' && item.role === 'assistant' && item.phase === 'commentary') {
      for (const content of item.content || []) {
        if (content.type === 'output_text' && typeof content.text === 'string') assistantMessages.push(content.text);
      }
    }
    if (['function_call', 'custom_tool_call', 'web_search_call', 'image_generation_call', 'local_shell_call'].includes(item?.type)) {
      actions.push(typeof item.name === 'string' ? item.name : item.type);
    }
  }
  if (!found) throw Error('宿主动作记录未定位到本轮');
  return { actions, assistantMessages };
}

function handle(input, options = {}) {
  const event = input?.hook_event_name;
  if (!EVENTS.includes(event)) return {};
  if (typeof input.session_id !== 'string' || !ID.test(input.session_id)
      || typeof input.turn_id !== 'string' || !ID.test(input.turn_id)) return { systemMessage: UNBOOKED };
  const identity = { host: 'codex', window: input.session_id, turnId: input.turn_id };
  const bookOptions = { root: options.root };
  try {
    if (event === 'UserPromptSubmit') {
      if (typeof input.prompt !== 'string' || !input.prompt.trim()) return { systemMessage: UNBOOKED };
      const previous = hub.readAll(identity, options.root).find(row => row.turnId === identity.turnId);
      const opened = hub.writeTurn({ ...identity, day: previous?.day, ownerMessage: input.prompt }, bookOptions);
      if (!opened.ok) return { systemMessage: UNBOOKED };
      return { hookSpecificOutput: { hookEventName: event, additionalContext:
        '鲁班锁由 Codex 钩子记录本轮原话、最终答复与动作，并以宿主消息给出入账回执。请直接作答，由钩子统一显示入账状态。' } };
    }
    const rows = hub.readAll(identity, options.root).filter(row => row.turnId === identity.turnId && row.ownerText);
    if (rows.length !== 1 || typeof input.last_assistant_message !== 'string' || !input.last_assistant_message.trim()) {
      return { systemMessage: UNBOOKED };
    }
    const previous = rows[0];
    const observed = transcriptTurn(input.transcript_path, identity.turnId);
    const agentReply = input.last_assistant_message;
    const written = hub.writeTurn({ ...identity, day: previous.day, agentReply, ...observed }, bookOptions);
    const file = hub.bookPath(identity, previous.day, options.root);
    const saved = hub.readBook(file).find(row => row.turnId === identity.turnId);
    const ok = written.ok && saved?.ownerText === previous.ownerText && saved.agentReply === agentReply
      && JSON.stringify(saved.actions) === JSON.stringify(observed.actions)
      && JSON.stringify(saved.assistantMessages) === JSON.stringify(observed.assistantMessages);
    return { systemMessage: ok ? BOOKED : UNBOOKED };
  } catch { return { systemMessage: UNBOOKED }; }
}

function run(encoded) {
  let result;
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    const settings = JSON.parse(Buffer.from(encoded, 'hex').toString('utf8'));
    const project = require('../scripts/tenonrail-lock-boot.cjs').detect(input.cwd, { registry: settings.registry });
    result = project && fs.realpathSync(project.projectHome) === settings.project ? handle(input) : {};
  } catch { result = { systemMessage: UNBOOKED }; }
  process.stdout.write(JSON.stringify(result) + '\n');
}

function selfCheck() {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tenonrail-codex-dialogue-'));
  try {
    const codex = { CODEX_SESSION_ID: 'session-env' };
    assert.equal(register(root, { env: { WORKBUDDY_APP_VERSION: '1' } }).state, 'other-host');
    assert.equal(fs.existsSync(path.join(root, '.codex')), false);
    const folder = path.join(root, '.codex');
    fs.mkdirSync(folder);
    const file = path.join(folder, 'hooks.json');
    const own = { hooks: [{ type: 'command', command: 'echo existing' }] };
    fs.writeFileSync(file, JSON.stringify({ hooks: { Stop: [own] } }));
    assert.equal(register(root, { env: codex }).changed, true);
    const rules = JSON.parse(fs.readFileSync(file, 'utf8')).hooks;
    assert.deepEqual(rules.Stop[0], own);
    assert.equal(rules.UserPromptSubmit.length, 1);
    assert.equal(register(root, { env: codex }).changed, undefined);

    const ids = { session_id: 'session-1', turn_id: 'turn-1' };
    const prompt = { ...ids, hook_event_name: 'UserPromptSubmit', prompt: '原话\n  ' };
    const final = { ...ids, hook_event_name: 'Stop', last_assistant_message: '实发正文\n  ', transcript_path: path.join(root, 'rollout.jsonl') };
    fs.writeFileSync(final.transcript_path, [
      { type: 'event_msg', payload: { type: 'task_started', turn_id: ids.turn_id } },
      { type: 'response_item', payload: { type: 'function_call', name: 'verify' } },
    ].map(row => JSON.stringify(row)).join('\n'));
    assert.equal(handle(final, { root }).systemMessage, UNBOOKED);
    assert.ok(handle(prompt, { root }).hookSpecificOutput);
    assert.ok(handle({ ...prompt, prompt: '补充原话' }, { root }).hookSpecificOutput);
    assert.equal(handle(final, { root }).systemMessage, BOOKED);
    assert.equal(handle(final, { root }).systemMessage, BOOKED);
    assert.equal(handle({ ...final, session_id: 'other-session' }, { root }).systemMessage, UNBOOKED);
    assert.equal(handle({ ...final, transcript_path: path.join(root, 'missing') }, { root }).systemMessage, UNBOOKED);
    const gate = require('../scripts/lib/tenonrail-console-gate.cjs');
    const guard = require('../scripts/tenonrail-hand-knife-hook.cjs');
    const task = 'hook-review';
    gate.taskContract(root, task, 'review', ['sample.txt']);
    const event = { cwd: root, session_id: 's1', turn_id: 't1', tool_use_id: 'c1',
      hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'Set-Content sample.txt x' } };
    const seen = (session = 's1', turn = 't1', expected = 1) => auditContract(root, task, session, turn, expected);
    assert.equal(seen().state, 'unobserved');
    guard.contractTool(root, task, 'workbuddy', event);
    assert.equal(seen().state, 'unobserved');
    guard.contractTool(root, task, 'codex', event);
    assert.equal(seen().calls[0].allowed, false);
    assert.equal(seen().state, 'recorded');
    assert.equal(seen('other').state, 'unobserved');
    assert.equal(seen('s1', 'other').state, 'unobserved');
    assert.equal(seen('s1', 't1', 2).state, 'count-mismatch');
    fs.writeFileSync(path.join(root, 'sample.txt'), 'sample');
    guard.contractTool(root, task, 'codex', { ...event, tool_use_id: 'c2',
      tool_input: { command: "Get-Content -LiteralPath 'sample.txt'" } });
    assert.equal(seen('s1', 't1', 2).state, 'recorded');
    assert.equal(seen('s1', 't1', 2).calls[1].allowed, true);
    guard.contractTool(root, task, 'codex', event);
    assert.throws(() => seen('s1', 't1', 3), /调用凭据/);
    const saved = hub.readAll({ host: 'codex', window: ids.session_id }, root);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].ownerText, prompt.prompt);
    assert.deepEqual(saved[0].ownerMessages, [prompt.prompt, '补充原话']);
    assert.equal(saved[0].agentReply, final.last_assistant_message);
    assert.deepEqual(saved[0].actions, ['verify']);
    // A destination without a writable directory can never yield a successful receipt.
    assert.equal(handle(prompt, { root: file }).systemMessage, UNBOOKED);
    process.stdout.write('[OK] Codex 识别、配置合并、重复注册、逐字回读、串窗拒绝、动作缺失与写入失败\n');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

// 输出供桌面审核的独立项目配置。对话钩子的自动注册不触碰工具授权。
// 只证明本任务本回合收到的工具事件。宿主有没有执行、目标是否变化须另核。
function auditContract(root, task, session, turn, expected) {
  if (!root || !task || !session || !turn || !Number.isSafeInteger(expected) || expected < 1)
    throw Error('须提供项目、任务、会话、回合和预期调用次数');
  const real = fs.realpathSync(root);
  const c = require('../scripts/lib/tenonrail-console-gate.cjs').taskContract(real, task);
  if (!c?.id || !c.locked) throw Error('未找到当前项目的锁定契约');
  const hash = value => crypto.createHash('sha256').update(value).digest('hex');
  const file = path.join(real, '.tenonrail', 'task-decisions', hash(task) + '.jsonl');
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  const calls = [], ids = new Set();
  if (st) {
    if (!st.isFile() || st.nlink !== 1 || path.relative(file, fs.realpathSync(file))) throw Error('审计路径异常');
    const sid = hash(session), tid = hash(turn);
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      if (!line) continue;
      const r = JSON.parse(line);
      if (r.host !== 'codex' || r.session !== sid || r.turn !== tid) continue;
      const valid = hex => typeof hex === 'string' && /^[a-f0-9]{64}$/.test(hex);
      if (r.task !== task || r.decision?.id !== c.id || typeof r.decision.allowed !== 'boolean'
          || !valid(r.call) || r.call === hash('') || ids.has(r.call) || !valid(r.inputDigest) || !r.tool)
        throw Error('调用凭据不完整、串单或重复');
      ids.add(r.call);
      calls.push({ call: r.call, tool: r.tool, inputDigest: r.inputDigest, target: r.rel,
        allowed: r.decision.allowed, reason: r.decision.reason });
    }
  }
  const state = !calls.length ? 'unobserved' : calls.length === expected ? 'recorded' : 'count-mismatch';
  return { task, contract: c.id, session, turn, expected, state, calls };
}

function taskHooks(root,id,readId){
  const gate=require('../scripts/lib/tenonrail-console-gate.cjs');
  if(!root || !id || !gate.taskContract(root,id))throw Error('须先锁定此项目的任务契约');
  if(readId){
    const read=gate.taskContract(root,readId);
    if(!read || read.mode==='modify')throw Error('只读命令须绑定只读任务');
  }
  return require('../scripts/tenonrail-hand-knife-hook.cjs').contractHook(root,id,'codex',readId);
}

if (require.main === module) {
  if (process.argv[2] === '--contract-audit') {
    const arg = k => process.argv.slice(3).find(a => a.startsWith('--' + k + '='))?.slice(k.length + 3);
    try {
      const result = auditContract(arg('root'), arg('task-id'), arg('session'), arg('turn'), Number(arg('expect')));
      console.log(JSON.stringify(result));
      if (result.state !== 'recorded') process.exitCode = 1;
    } catch (e) {
      console.error(JSON.stringify({ state: 'invalid', reason: e.message }));
      process.exitCode = 2;
    }
    return;
  }
  if(process.argv[2]==='--contract-hooks'){
    const arg=k=>process.argv.slice(3).find(a=>a.startsWith('--'+k+'='))?.slice(k.length+3);
    console.log(JSON.stringify(taskHooks(arg('root'),arg('task-id'),arg('read-task')),null,2));
    return;
  }
  if (process.argv[2] === '--register') {
    // 开机注册入口：在 Codex 会话里对当前项目跑一次，即把对话账 hook 写进 .codex/hooks.json（幂等）。
    // 非 Codex 宿主返回 other-host，不写任何文件。
    const root = process.argv.slice(3).find(a => a.startsWith('--root='))?.slice(7) || process.cwd();
    try {
      const result = register(root, { registry: process.argv.slice(3).find(a => a.startsWith('--registry='))?.slice(11) });
      console.log(JSON.stringify(result));
      if (result.state === 'error') process.exitCode = 1;
    } catch (e) {
      console.error(JSON.stringify({ ok: false, state: 'error', why: e.message }));
      process.exitCode = 1;
    }
    return;
  }
  if (process.argv[3] === TAG) run(process.argv[2]);
  else if (process.argv[2] === '--self-check') selfCheck();
  else process.stdout.write('鲁班锁 Codex 宿主适配器。由已接管项目的开机和技能入口注册。\n  --register [--root=<项目根>] [--registry=<项目登记表>]  开机注册对话账 hook（幂等）\n  --contract-hooks --root=<项目根> --task-id=<任务> [--read-task=<只读任务>]\n  --contract-audit --root=<项目根> --task-id=<任务> --session=<会话> --turn=<回合> --expect=<调用数>（仅核对记录，执行结果另验）\n  --self-check\n');
}

module.exports = { register, run, taskHooks, auditContract };
