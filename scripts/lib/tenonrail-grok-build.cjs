'use strict';
/**
 * 代理窗钩子：识别后登记会话加载和技能目录，并按原会话回读用量与复核原文
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { detectHost } = require('./tenonrail-host-notify.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const SESSION = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const TURN = /^[A-Za-z0-9._:-]{1,80}$/;

function textOf(event) {
  const content = event?.message?.content;
  if (!Array.isArray(content)) return '';
  return content.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('\n');
}

function transcriptFile(session, projectsRoot) {
  if (!SESSION.test(session || '')) throw Error('须指定代理窗会话标识');
  const root = projectsRoot || path.join(os.homedir(), '.grok', 'agent-host-daemon', 'projects');
  const hits = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(root, entry.name, 'agent-transcripts', session, session + '.jsonl');
    if (fs.existsSync(file)) hits.push(file);
  }
  if (hits.length !== 1) throw Error('代理窗会话不唯一或不存在');
  const file = hits[0];
  const st = fs.lstatSync(file);
  if (!st.isFile() || st.nlink !== 1 || st.size > 64 * 1024 * 1024 || fs.realpathSync(file) !== file) {
    throw Error('代理窗会话文件类型、路径或大小不符');
  }
  return file;
}

function readTranscript(session, projectsRoot) {
  return fs.readFileSync(transcriptFile(session, projectsRoot), 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}

function usageOf(events) {
  let inputTokens = 0, outputTokens = 0, found = false;
  const visit = value => {
    if (!value || typeof value !== 'object') return;
    if (Number.isSafeInteger(value.inputTokens) && value.inputTokens >= 0
        && Number.isSafeInteger(value.outputTokens) && value.outputTokens >= 0) {
      inputTokens += value.inputTokens;
      outputTokens += value.outputTokens;
      found = true;
      return;
    }
    for (const item of Array.isArray(value) ? value : Object.values(value)) visit(item);
  };
  visit(events);
  if (!found || !Number.isSafeInteger(inputTokens) || !Number.isSafeInteger(outputTokens)) return null;
  return { inputTokens, outputTokens, cacheReadTokens: null, cacheWriteTokens: null, costUsd: null };
}

function fromSession(session, task, book, root, projectsRoot) {
  if (!task || task.state !== 'completed' || task.exitCode !== 0 || !/^console-\d+-[a-f0-9]+$/.test(task.runId || '')) {
    throw Error('代理窗用量缺派发终态');
  }
  const events = readTranscript(session, projectsRoot);
  const clue = '[中控台] 执行结束 exit=0 runId=' + task.runId;
  const texts = events.map(textOf).filter(Boolean);
  if (texts.filter(text => text.includes(clue)).length !== 1) throw Error('代理窗会话没有唯一中控回执');
  const usage = usageOf(events);
  if (!usage) throw Error('代理窗会话没有用量读数');
  const sampleId = crypto.createHash('sha256').update(JSON.stringify(['grok-build', session, task.runId])).digest('hex');
  return { schema: 1, scope: 'dispatch-exclusive', provider: 'grok-build', project: task.project, taskId: task.taskId,
    runId: task.runId, sampleId, ...usage, agentMs: null };
}

function reviewOriginal(row, body, projectsRoot) {
  try {
    const events = readTranscript(row.session, projectsRoot);
    const texts = events.map(event => ({ role: event.role, text: textOf(event) }));
    const users = texts.filter(item => item.role === 'user' && item.text.includes(row.requestId));
    const matched = texts.filter(item => {
      if (item.role !== 'assistant' || !item.text) return false;
      try { return JSON.stringify(JSON.parse(item.text)) === JSON.stringify(body); }
      catch { return false; }
    });
    if (users.length !== 1 || matched.length !== 1) return false;
    const digest = crypto.createHash('sha256').update(matched[0].text).digest('hex');
    const sequence = events.findIndex(event => event.role === 'assistant' && textOf(event) === matched[0].text) + 1;
    return row.messageId === digest && row.sequence === sequence;
  } catch { return false; }
}

function installSkill(home = os.homedir()) {
  const source = path.join(home, '.codex', 'skills', 'tenonrail');
  const dest = path.join(home, '.cursor', 'skills', 'tenonrail');
  const marker = path.join(source, 'SKILL.md');
  const markerStat = fs.lstatSync(marker, { throwIfNoEntry: false });
  if (!markerStat?.isFile() || markerStat.isSymbolicLink()) return { ok: false, state: 'skill-source-missing' };
  if (fs.existsSync(path.join(dest, 'SKILL.md'))) return { ok: true, state: 'skill-present', file: dest };
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(source, dest, { recursive: true, dereference: false });
  return { ok: fs.existsSync(path.join(dest, 'SKILL.md')), state: 'skill-installed', file: dest };
}

function writeProjectHooks(projectHome) {
  const project = fs.realpathSync(projectHome);
  const folder = path.join(project, '.cursor');
  const file = path.join(folder, 'hooks.json');
  if (fs.lstatSync(folder, { throwIfNoEntry: false })?.isSymbolicLink()
      || fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw Error('项目钩子路径是符号链接');
  }
  const cursor = require('../../adapters/cursor-hooks.cjs');
  const want = cursor.render(cursor.readSource(ROOT));
  fs.mkdirSync(folder, { recursive: true });
  const have = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (have !== want) fs.writeFileSync(file, want, 'utf8');
  return { ok: true, state: 'registered', changed: have !== want, file };
}

function register(projectHome, options = {}) {
  const env = options.env || process.env;
  if (detectHost(env).id !== 'grok-build') return { ok: true, state: 'other-host' };
  try {
    const written = writeProjectHooks(projectHome);
    const skill = installSkill(options.home);
    return { ...written, skill };
  } catch (error) {
    return { ok: false, state: 'registration-failed', why: error.code || error.message };
  }
}

function hookResult(input, env = process.env, options = {}) {
  if (detectHost(env).id !== 'grok-build') return {};
  const event = String(input?.hook_event_name || '');
  const window = String(input?.conversation_id || input?.session_id || env.CURSOR_CONVERSATION_ID || '');
  const turnId = String(input?.generation_id || input?.turn_id || '');
  const prompt = String(input?.prompt || input?.user_prompt || '');
  const notes = [];
  if (SESSION.test(window) && TURN.test(turnId)) {
    try {
      const hub = require('./tenonrail-dialogue-hub.cjs');
      if (event === 'beforeSubmitPrompt' && prompt.trim()) {
        hub.writeTurn({ host: 'grok-build', window, turnId, ownerMessage: prompt }, { env, root: options.root });
        notes.push('对话账已记下本轮原话');
      }
      if (event === 'stop' && typeof input?.last_assistant_message === 'string' && input.last_assistant_message.trim()) {
        hub.writeTurn({ host: 'grok-build', window, turnId, agentReply: input.last_assistant_message, actions: [] }, { env, root: options.root });
        notes.push('对话账已记下本轮答复');
      }
    } catch { notes.push('对话账未记下本轮'); }
  }
  if (['sessionStart', 'beforeSubmitPrompt', 'stop'].includes(event)) {
    try {
      const file = require('./tenonrail-host-notify.cjs').grokNoticeFile?.(env.CURSOR_CONVERSATION_ID);
      if (file && fs.existsSync(file)) {
        const notice = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (notice?.channel === 'grok-native' && /^[a-f0-9]{64}$/.test(notice.digest || '')) {
          notes.push('宿主通知 runId=' + notice.runId + ' channel=' + notice.channel + ' digest=' + notice.digest);
        }
      }
    } catch { /* 没有可读通知就不显示 */ }
  }
  return notes.length ? { additional_context: notes.join('\n') } : {};
}

function selfCheck() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-grok-home-'));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-grok-project-'));
  const projects = path.join(home, 'projects');
  const session = 'a40efd29-d55c-4498-af50-86f2e03e4a76';
  const grok = { CURSOR_AGENT: '1', CURSOR_CONVERSATION_ID: session,
    CURSOR_AGENT_STORE_FILES_DIR: path.join(home, '.grok', 'agent-host-daemon', 'stores') };
  try {
    assert.equal(register(project, { env: { WORKBUDDY_APP_VERSION: '1' }, home }).state, 'other-host');
    assert.equal(fs.existsSync(path.join(project, '.cursor')), false);
    fs.mkdirSync(path.join(home, '.codex', 'skills', 'tenonrail'), { recursive: true });
    fs.writeFileSync(path.join(home, '.codex', 'skills', 'tenonrail', 'SKILL.md'), '---\nname: tenonrail\n---\n');
    const registered = register(project, { env: grok, home });
    assert.equal(registered.state, 'registered');
    assert.equal(registered.skill.state, 'skill-installed');
    assert.equal(register(project, { env: grok, home }).skill.state, 'skill-present');
    const hooks = fs.readFileSync(path.join(project, '.cursor', 'hooks.json'), 'utf8');
    assert.ok(hooks.includes('tenonrail-entrance-hook.cjs'));
    const source = fs.readFileSync(path.join(ROOT, 'config', 'archon-hooks.json'), 'utf8');
    assert.equal(hooks.includes('adapters/grok-build-hooks.cjs'), source.includes('adapters/grok-build-hooks.cjs'));

    const book = path.join(home, 'dialogue');
    const turn = hookResult({ hook_event_name: 'beforeSubmitPrompt', conversation_id: session, generation_id: 'turn-1', prompt: '原话' }, grok, { root: book });
    assert.match(turn.additional_context, /已记下本轮原话/);
    assert.deepEqual(hookResult({ hook_event_name: 'beforeSubmitPrompt', prompt: '原话' }, { WORKBUDDY_APP_VERSION: '1' }, { root: book }), {});

    const dir = path.join(projects, 'demo', 'agent-transcripts', session);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, session + '.jsonl');
    const body = { scope: 'demo', report: { ok: true } };
    const raw = JSON.stringify(body);
    const requestId = 'request-1';
    fs.writeFileSync(file, [
      { role: 'user', message: { content: [{ type: 'text', text: '复核 ' + requestId }] } },
      { role: 'assistant', message: { content: [{ type: 'text', text: raw }] } },
    ].map(row => JSON.stringify(row)).join('\n'));
    const row = { session, requestId, messageId: crypto.createHash('sha256').update(raw).digest('hex'), sequence: 2 };
    assert.equal(reviewOriginal(row, body, projects), true);
    assert.equal(reviewOriginal({ ...row, sequence: 1 }, body, projects), false);
    const task = { project: 'p', taskId: 'example-1', runId: 'console-123-123abcde', state: 'completed', exitCode: 0 };
    fs.appendFileSync(file, '\n' + JSON.stringify({ role: 'assistant', message: { content: [
      { type: 'text', text: '[中控台] 执行结束 exit=0 runId=' + task.runId },
    ] }, usage: { inputTokens: 3, outputTokens: 4 } }));
    const usage = fromSession(session, task, [], ROOT, projects);
    assert.equal(usage.provider, 'grok-build');
    assert.equal(usage.inputTokens, 3);
    assert.equal(usage.outputTokens, 4);
    assert.throws(() => fromSession(session, { ...task, runId: 'console-123-123abcdf' }, [], ROOT, projects));
    return { ok: true };
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
    fs.rmSync(project, { recursive: true, force: true });
  }
}

function main(argv = process.argv.slice(2)) {
  if (argv.includes('--self-check')) {
    const result = selfCheck();
    console.log(result.ok ? '[OK] 代理窗钩子自检通过' : '[FAIL] 代理窗钩子自检未过');
    process.exit(result.ok ? 0 : 1);
  }
  if (argv.includes('--register')) {
    const root = argv.find(item => item.startsWith('--root='))?.slice(7) || process.cwd();
    const result = register(root);
    console.log(JSON.stringify(result));
    process.exit(result.ok ? 0 : 1);
  }
  let input = {};
  try { input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { input = {}; }
  process.stdout.write(JSON.stringify(hookResult(input)) + '\n');
}

module.exports = { register, writeProjectHooks, installSkill, hookResult, fromSession, reviewOriginal, selfCheck, main };
if (require.main === module) main();
