#!/usr/bin/env node
/* WorkBuddy 宿主适配器（P2-11 ⑥ 第四适配器）
 *
 * 唯一真相源：config/archon-hooks.json（与 cursor-hooks / generic-hooks 同源）
 * 产物：      .tenonrail/workbuddy-hooks.json —— WorkBuddy 侧 hook 注册清单 + 真接证据
 *
 * 为什么这样设计：
 *   WorkBuddy daemon 内部有 UserPromptSubmit/userPromptSubmit、SessionStart/sessionStart、
 *   PreToolUse、PostToolUse、Stop、SubagentStop、PreCompact、Notification 等事件符号
 *   （本机 CodeCache 字节码实测），系统提示模板也写明"用户可在 settings 配置 hooks"。
 *   但本机 ~/.workbuddy/settings.json 无 hooks 字段、公开文档无配置格式——
 *   所以不猜格式、不写宿主配置，只做三件有据的事：
 *     ① 把单源转换成 WorkBuddy 事件名的注册清单（供用户/宿主消费）
 *     ② 探测宿主配置里 hooks 是否已启用，给出真接状态
 *     ③ 未启用时落 skill 常驻兜底的注入文本（description + SKILL.md 开场），并给可复跑证据
 *
 * 用法：
 *   node adapters/workbuddy-hooks.cjs --check | --write | --json | --status | --self-check
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_REL = 'config/archon-hooks.json';
const TARGET_REL = '.tenonrail/workbuddy-hooks.json';
const SETTINGS = path.join(os.homedir(), '.workbuddy', 'settings.json');
const SETTINGS_LOCAL = path.join(os.homedir(), '.workbuddy', 'settings.local.json');

/* 仓单源(camelCase) → WorkBuddy daemon 实测事件名(PascalCase) */
const EVENT_MAP = {
  sessionStart: 'SessionStart',
  beforeSubmitPrompt: 'UserPromptSubmit',
  stop: 'Stop',
  beforeShellExecution: 'PreToolUse',
  afterShellExecution: 'PostToolUse',
  preToolUse: 'PreToolUse',
  postToolUse: 'PostToolUse',
};

function readSource(root) {
  const abs = path.join(root || ROOT, SOURCE_REL);
  if (!fs.existsSync(abs)) throw new Error('单源不存在：' + SOURCE_REL);
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

/* daemon 字节码实测：~/.workbuddy/settings.json 与 settings.local.json 并列加载，
   项目级 .workbuddy/settings*.json 亦然。探测必须两个都看，漏一个就误报 skill-resident。 */
/* 2026-12-09 14:49 实测坐实的宿主格式（推翻此前"settings 配置 hooks"的假设）：
   WorkBuddy 的 HookExtensionLoader 只从插件缓存加载：
     ~/.workbuddy/plugins/cache/<plugin>/<version>/hooks/hooks.json
   真实样例 workbuddy-docx / sheetagent：
     { "description": "...", "hooks": { "SessionStart": [ { "hooks": [
         { "type":"command", "command":"...", "timeout":5, "description":"..." } ] } ] } }
   支持 ${CODEBUDDY_PLUGIN_ROOT}、matcher、timeout。settings.json 的 hooks 字段不被读取。
   日志实证：[HookExtensionLoader] Loaded hooks configuration from extension: workbuddy-docx@workbuddy-builtin
   实际执行事件：SessionStart / Stop / FinalStop；UserPromptSubmit 事件名存在但需插件配置才会跑。 */
const PLUGIN_CACHE = path.join(os.homedir(), '.workbuddy', 'plugins', 'cache');

function detectHost(cache=PLUGIN_CACHE) {
  const seen = [];
  let hasHooks = false, error = '';
  /* 正确的真相源：插件缓存里的 hooks/hooks.json */
  try {
    if (fs.existsSync(cache)) {
      (function walk(d) {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const p = path.join(d, e.name);
          if (e.isDirectory()) {
            if (e.name === 'hooks' && fs.existsSync(path.join(p, 'hooks.json'))) {
              try {
                const j = JSON.parse(fs.readFileSync(path.join(p, 'hooks.json'), 'utf8'));
                const owned=path.relative(cache,p).split(path.sep).some(s=>s.toLowerCase()==='tenonrail');
                const commands=(Array.isArray(j.hooks?.PreToolUse)?j.hooks.PreToolUse:[]).flatMap(g=>g.hooks||[]);
                const contract=owned && commands.some(h=>h.type==='command' && /tenonrail-hand-knife-hook\.cjs/.test(h.command)
                  && /--contract=/.test(h.command) && /--host=workbuddy/.test(h.command));
                seen.push({file:path.join(p,'hooks.json'),readable:true,events:Object.keys(j.hooks||{}),owned,contract});
                if(contract)hasHooks=true;
              } catch (e2) { seen.push({ file: path.join(p, 'hooks.json'), readable: false, error: String((e2 && e2.message) || e2) }); }
            } else walk(p);
          }
        }
      })(cache);
    }
  } catch (e) { error = String((e && e.message) || e); }
  return {
    pluginCache: cache,
    hooksFiles: seen,
    /* 格式真相源：插件 hooks/hooks.json，不是 settings */
    formatSource: '插件缓存 <plugin>/<version>/hooks/hooks.json（HookExtensionLoader 实测）',
    formatSample: { hooks: { SessionStart: [{ hooks: [{ type: 'command', command: '...', timeout: 5, description: '...' }] }] } },
    hooksConfigured: hasHooks,
    settingsHooksIgnored: true,
    error: error,
    mode: hasHooks ? 'native-hook' : 'skill-resident',
    enforcement:'unverified',
    evidence:hasHooks?'本机存在鲁班锁调用前契约配置，实际执行需对照宿主事件和目标字节':
      '未取得本机鲁班锁调用前配置，其他内置插件不能证明本机已执行契约',
  };
}

/** 市场安装与缓存安装共用同一模板。插件定位自身，机器根到运行时再确定。 */
const launcher = 'node "${CODEBUDDY_PLUGIN_ROOT}/hooks/launch.cjs" ';
function pluginHooks(source) {
  if (!source || !source.hooks || typeof source.hooks !== 'object') throw new Error('单源缺 hooks 对象');
  const out = {
    description: '鲁班锁 · WorkBuddy 插件 hook 注册（由 adapters/workbuddy-hooks.cjs 从唯一单源生成；市场位于 scripts/workbuddy-market）',
    hooks: {},
  };
  Object.keys(source.hooks).forEach(function (k) {
    const ev = EVENT_MAP[k] || k;
    const list = (source.hooks[k] || []).map(function (h) {
      const cmd = String(h.command || '');
      if (!/^node (?:scripts|adapters)\/[\w-]+\.cjs(?: --[\w-]+(?:=[\w.-]+)?)*$/.test(cmd))
        throw Error('不支持的插件命令：' + cmd);
      const full = launcher + cmd.slice(5);
      const item = { type: 'command', command: full };
      if (h.matcher) item.matcher = h.matcher;
      item.timeout = 30;
      item.description = '鲁班锁单源事件 ' + k + ' → ' + ev;
      return item;
    });
    if (!out.hooks[ev]) out.hooks[ev] = [];
    out.hooks[ev].push({ hooks: list });
  });
  return JSON.stringify(out, null, 2) + '\n';
}

function render(source, host) {
  if (!source || typeof source !== 'object' || !source.hooks || typeof source.hooks !== 'object') {
    throw new Error('单源缺 hooks 对象：' + SOURCE_REL);
  }
  const events = {};
  Object.keys(source.hooks).forEach(function (k) {
    const target = EVENT_MAP[k] || k;
    if (!events[target]) events[target] = [];
    (source.hooks[k] || []).forEach(function (h) {
      events[target].push({ sourceEvent: k, command: h.command, matcher: h.matcher || '', failClosed: !!h.failClosed });
    });
  });
  return JSON.stringify({
    schema: 'tenonrail-workbuddy-hooks.v1',
    note: 'WorkBuddy 侧 hook 注册表，由 adapters/workbuddy-hooks.cjs 从宿主无关单源生成。'
      + '事件名按 WorkBuddy daemon 实测符号映射；native-hook 未启用时由 skill 常驻兜底。',
    version: source.version,
    host: host,
    events: events,
  }, null, 2) + '\n';
}

function targetPath(root) {
  const r = (root && path.resolve(root) !== path.resolve(ROOT)) ? path.resolve(root) : ROOT;
  return path.join(r, TARGET_REL);
}
function compare(opts) {
  const o = opts || {};
  const want = render(readSource(o.root), detectHost());
  const abs = targetPath(o.root);
  if (!fs.existsSync(abs)) return { ok: false, why: '产物不存在：' + TARGET_REL };
  return fs.readFileSync(abs, 'utf8') === want
    ? { ok: true, why: '产物与单源一致' }
    : { ok: false, why: '产物与单源不一致：' + TARGET_REL };
}
function write(opts) {
  const o = opts || {};
  const want = render(readSource(o.root), detectHost());
  const abs = targetPath(o.root);
  if (fs.existsSync(abs) && fs.readFileSync(abs, 'utf8') === want) return { ok: true, changed: false, why: '一致，不落盘' };
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, want, 'utf8');
  return { ok: true, changed: true, why: '已重建 ' + TARGET_REL };
}

function selfCheck() {
  const t = [];
  const ck = (n, ok) => t.push({ name: n, ok: !!ok });
  const src = readSource();
  const host = detectHost();
  const j = JSON.parse(render(src, host));
  ck('单源可读且含 hooks', !!(src.hooks && Object.keys(src.hooks).length));
  ck('产物是合法 JSON 且带 WorkBuddy schema', j.schema === 'tenonrail-workbuddy-hooks.v1');
  ck('UserPromptSubmit 映射存在', !!j.events.UserPromptSubmit && j.events.UserPromptSubmit.length > 0);
  ck('SessionStart 映射存在', !!j.events.SessionStart && j.events.SessionStart.length > 0);
  ck('PreToolUse 映射存在', !!j.events.PreToolUse && j.events.PreToolUse.length > 0);
  ck('事件数不超过单源', Object.keys(j.events).length <= Object.keys(src.hooks).length + 1);
  ck('宿主探测给得出 mode', host.mode === 'native-hook' || host.mode === 'skill-resident');
  ck('宿主探测走插件缓存真相源', host.pluginCache && /plugins[\\/]cache/.test(host.pluginCache));
  const ph = JSON.parse(pluginHooks(src));
  ck('插件 hook 格式含 description + hooks', !!ph.description && !!ph.hooks && !!ph.hooks.SessionStart);
  ck('插件 hook 条目有 type=command 与 timeout', ph.hooks.SessionStart[0].hooks[0].type === 'command' && typeof ph.hooks.SessionStart[0].hooks[0].timeout === 'number');
  const launch = require('../scripts/workbuddy-market/tenonrail/hooks/launch.cjs');
  const hooksDir = path.join(ROOT, 'scripts/workbuddy-market/tenonrail/hooks');
  const commands = Object.values(ph.hooks).flatMap(groups => groups.flatMap(group => group.hooks.map(h => h.command)));
  ck('所有插件命令只引用插件内的相对入口，参数与单源一致', commands.length === Object.values(src.hooks).flat().length
    && commands.every(cmd => cmd.startsWith(launcher) && !cmd.includes(ROOT)
      && launch.resolveHook(ROOT, cmd.slice(launcher.length).split(' ')).length > 0));
  ck('原位安装能回到机器根，缓存安装按显式绑定回到机器根', launch.findRoot({}, hooksDir, os.homedir()) === ROOT
    && launch.findRoot({ TENONRAIL_ARCHON_HOME: ROOT }, os.tmpdir(), os.homedir()) === ROOT);
  let rejected = false;
  try { launch.resolveHook(ROOT, ['scripts/../other.cjs']); } catch (_) { rejected = true; }
  ck('拒绝越界命令', rejected);
  ck('settings 的 hooks 字段被标记为不读取', host.settingsHooksIgnored === true);
  /* 隔离仓：write/check 幂等 */
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-workbuddy-hooks-'));
  try {
    const cache=path.join(d,'cache'), fixture=path.join(cache,'other','hooks');
    fs.mkdirSync(fixture,{recursive:true});
    const config=require('../scripts/tenonrail-hand-knife-hook.cjs').contractHook(d,'demo','workbuddy');
    fs.writeFileSync(path.join(fixture,'hooks.json'),JSON.stringify(config));
    ck('别的插件即使有同名事件也不算本机接管',!detectHost(cache).hooksConfigured);
    const own=path.join(cache,'tenonrail','v1','hooks');fs.mkdirSync(own,{recursive:true});
    fs.writeFileSync(path.join(own,'hooks.json'),JSON.stringify(config));
    const present=detectHost(cache);
    ck('本插件有配置也不等于拦截已实测',present.hooksConfigured && present.enforcement==='unverified');
    fs.mkdirSync(path.join(d, 'config'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, SOURCE_REL), path.join(d, SOURCE_REL));
    ck('隔离仓首次 write 落盘', write({ root: d }).changed === true);
    ck('隔离仓 check 一致', compare({ root: d }).ok === true);
    ck('隔离仓二次 write 幂等', write({ root: d }).changed === false);
  } finally {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { /* 夹具不判据 */ }
  }
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[workbuddy-hooks] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--status') >= 0) {
    console.log(JSON.stringify(detectHost(), null, 2));
    process.exit(0);
  }
  if(argv.includes('--contract-hooks')){
    const root=argv.find(a=>a.startsWith('--root='))?.slice(7),id=argv.find(a=>a.startsWith('--task-id='))?.slice(10);
    if(!root || !id || !require('../scripts/lib/tenonrail-console-gate.cjs').taskContract(root,id))throw Error('先登记项目契约');
    console.log(JSON.stringify(require('../scripts/tenonrail-hand-knife-hook.cjs').contractHook(root,id,'workbuddy'),null,2));
    process.exit(0);
  }
  if (argv.indexOf('--plugin-hooks') >= 0) {
    const rp = argv.find(function (a) { return a.indexOf('--root=') === 0; });
    const mr = rp ? path.resolve(rp.slice(7)) : ROOT;
    process.stdout.write(pluginHooks(readSource(mr)));
    process.exit(0);
  }
  if (argv.indexOf('--check') >= 0) {
    const r = compare(); console.log('[workbuddy-hooks] ' + r.why); process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--write') >= 0) {
    const r = write(); console.log('[workbuddy-hooks] ' + r.why); process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify(JSON.parse(render(readSource(), detectHost())), null, 2));
    process.exit(0);
  }
  console.log('用法：--contract-hooks --root=<项目根> --task-id=<已登记任务> | --check | --write | --json | --status | --plugin-hooks [--root=<机器根>] | --self-check');
  process.exit(2);
}

module.exports = { render: render, detectHost: detectHost, pluginHooks: pluginHooks, compare: compare, write: write, selfCheck: selfCheck, EVENT_MAP: EVENT_MAP, TARGET_REL: TARGET_REL };
