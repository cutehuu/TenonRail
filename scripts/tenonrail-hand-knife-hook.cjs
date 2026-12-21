#!/usr/bin/env node
/**
 * 鲁班锁 · 编辑器手落刀钩
 *
 * 机器账在提交时拒绝没有 apply 记录的落刀面。那一步太晚：文件已经改脏。
 * 本钩在 Cursor 写入工具动手之前拒绝同一批路径。
 * 落刀机 --apply 用自己的进程写盘，不经过这个钩子。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ledger = require('./lib/tenonrail-machine-ledger.cjs');
const freezeSt = require('./lib/tenonrail-draft-freeze-state.cjs');

const ROOT = path.resolve(__dirname, '..');
const DENY_MSG = '落刀面只能由落刀机 --apply 写入。先有稿（文首写「快稿：小改」或「快稿：发版阻断」），再由 tenonrail-knife-line --apply 写这个文件。编辑器直接改会被拒。';
const DRAFT_DENY = '已有稿禁止编辑器改（Write／StrReplace）。文首体裁为总规划／总图纸／子稿／快稿的一律拦，不限路径。新建走 --seed，改稿走 --fill／--renew。差格先 --blueprint。';
const FREEZE_LOCK_DENY = 'plan-freeze.lock 只能由写稿机 refreshFreezeLock 刷新（--fill／--renew --write 写盘后），禁止编辑器或手改锁内 sha256／slotsVersion。';
const FREEZE_DRAFT_DENY = '已冻结未开刀稿禁止编辑器改。只准 --fill（台账墙／引文，或 --claims= 的 R1–R3）或 --renew --write；写盘后机器会更新 plan-freeze.lock，再手跑 --check 与 --deliver。';

function allow() {
  process.stdout.write(JSON.stringify({ permission: 'allow' }));
  process.exit(0);
}

function deny(msg) {
  process.stdout.write(JSON.stringify({
    permission: 'deny',
    user_message: msg,
    agent_message: msg,
  }));
  process.exit(0);
}

function relFrom(abs) {
  const norm = String(abs || '').replace(/\\/g, '/');
  const root = ROOT.replace(/\\/g, '/');
  const low = norm.toLowerCase();
  const rlow = root.toLowerCase();
  if (low.indexOf(rlow) === 0) return norm.slice(rlow.length + 1);
  return norm.replace(/^\.\//, '');
}

function judgePath(p) {
  const rel = relFrom(p);
  if (freezeSt.isPlanFreezeLockRel(rel)) return FREEZE_LOCK_DENY;
  return ledger.isKnifeFace(rel) ? DENY_MSG : '';
}

function isDraftWriteTool(name) {
  return /^(Write|StrReplace|Edit|NotebookEdit)$/i.test(String(name || ''));
}

function toolContents(input) {
  const t = input.tool_input || input.input || input.arguments || input;
  if (t && t.contents != null) return String(t.contents);
  const p = toolPath(input);
  if (!p) return '';
  try {
    const abs = path.isAbsolute(p) ? p : path.join(ROOT, String(p).replace(/\\/g, '/'));
    return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
  } catch (e) { return ''; }
}

function judgeFrozenDraft(rel, contents) {
  if (!ledger.isDraftPath(rel, contents) && !ledger.isDraftFace(rel, contents)) return '';
  try {
    const win = freezeSt.resolveWindow(ROOT, rel);
    if (win && win.frozenNotOpened) return FREEZE_DRAFT_DENY;
  } catch (e) { /* fail open → 仍走通用 DRAFT_DENY */ }
  return '';
}

function judgeTool(input) {
  const p = relFrom(toolPath(input));
  const knife = judgePath(p);
  if (knife) return knife;
  if (!isDraftWriteTool(input && (input.tool_name || input.tool))) return '';
  // 宿主在 Write/StrReplace 真正碰文件前调用，创建、覆盖和删除后重建用同一路由。
  const abs = path.resolve(ROOT, toolPath(input));
  const target = path.relative(ROOT, abs).split(path.sep).join('/');
  if (/^(scripts|regression|config)\//.test(target)) return '机器件请走中控「改机器件」和直写者。';
  const contents = toolContents(input);
  const frozen = judgeFrozenDraft(p, contents);
  if (frozen) return frozen;
  if (ledger.isDraftPath(p)) return DRAFT_DENY;
  if (ledger.isDraftFace(p, contents)) return DRAFT_DENY;
  return '';
}

const WRITE_VERB_RE = /(?:Set-Content|Out-File|Add-Content|New-Item|Copy-Item|Move-Item|writeFileSync|appendFileSync|writeFile\s*\(|WriteAllText|git\s+apply|patch\s+|(?:\|\s*tee\b))/;
function judgeShell(cmd) {
  const c = String(cmd || '').replace(/\\/g, '/');
  if (WRITE_VERB_RE.test(c)) {
    if (/-plan-freeze\.lock/i.test(c) && /docs\/wip\//i.test(c)) return FREEZE_LOCK_DENY;
    const mdRe = /docs\/[^\s"'`]+\.md/g;
    let m;
    while ((m = mdRe.exec(c))) {
      if (ledger.isDraftFace(m[0])) return DRAFT_DENY;
    }
  }
  if (!/(?:content|api|includes|mobile|tools|pay|download|share|legal)\//.test(c) && !/(?:^|[\s"'`])(?:index|player|manifest|sw)\.php/.test(c) && !/(?:^|[\s"'`])sw\.js/.test(c)) {
    return '';
  }
  if (WRITE_VERB_RE.test(c)) return DENY_MSG;
  if (/[>]{1,2}\s*['"]?(?:content|api|includes|mobile|tools|pay|download|share|legal)\//.test(c)) return DENY_MSG;
  return '';
}

function toolPath(input) {
  const t = input.tool_input || input.input || input.arguments || input;
  return t.path || t.file_path || t.target_file || t.file || '';
}

function readStdin() {
  return new Promise(function (resolve) {
    let raw = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', function (c) { raw += c; });
    process.stdin.on('end', function () { resolve(raw); });
  });
}

function selfCheck() {
  const checks = [];
  /* 2026-12-08：缺仓外配置记进 skipped，不冒充绿。 */
  const skipped = [];
  function t(name, ok) { checks.push({ name: name, ok: !!ok }); }
  t('产品路径拒绝', judgePath('content/js/a.js') === DENY_MSG
    && judgePath(ROOT + '/content/js/a.js') === DENY_MSG
    && judgePath(ROOT.toLowerCase() + '/content/js/a.js') === DENY_MSG);
  t('pay/download/share/legal 产品路径也拒绝',
    ['pay/a.php', 'download/i.html', 'share/s.php', 'legal/l.md'].every(function (p) { return judgePath(p) === DENY_MSG; }));
  t('反斜杠产品路径拒绝', judgePath('content\\js\\a.js') === DENY_MSG);
  t('稿和脚本放行', judgePath('docs/a.md') === '' && judgePath('scripts/a.cjs') === '');
  t('已有稿 Write 拒绝', judgeTool({ tool_name: 'Write', tool_input: { path: 'docs/wip/_drafts/A.md' } }) === DRAFT_DENY);
  t('已有稿 StrReplace 拒绝', judgeTool({ tool_name: 'StrReplace', tool_input: { path: 'docs/wip/_drafts/A.md' } }) === DRAFT_DENY);
  t('Edit 改config机器件拒绝', judgeTool({ tool_name: 'Edit', tool_input: { path: 'config/archon-hooks.json' } }) === '机器件请走中控「改机器件」和直写者。');
  t('Edit 改scripts机器件拒绝', judgeTool({ tool_name: 'Edit', tool_input: { path: 'scripts/tenonrail-x.cjs' } }) === '机器件请走中控「改机器件」和直写者。');
  t('Edit 改普通docs放行(防误伤)', judgeTool({ tool_name: 'Edit', tool_input: { path: 'docs/a.md' } }) === '');
  t('Edit 改已有稿也拒绝', judgeTool({ tool_name: 'Edit', tool_input: { path: 'docs/wip/_drafts/A.md' } }) === DRAFT_DENY);
  t('在途子稿 StrReplace 拒绝', judgeTool({
    tool_name: 'StrReplace',
    tool_input: { path: 'docs/02-在途-产品功能-2026-11-18.md' }
  }) === DRAFT_DENY);
  t('体裁子稿不在在途路径也拒', judgeTool({
    tool_name: 'Write',
    tool_input: { path: 'docs/wip/elsewhere.md', contents: '体裁：子稿\n通道：日常\n' }
  }) === DRAFT_DENY);
  t('无体裁行的手册不拒', judgeTool({
    tool_name: 'Write',
    tool_input: { path: 'docs/wip/elsewhere.md', contents: '# 手册\n文档版本：2026-11-18\n' }
  }) === '');
  t('已有稿带 old_string 仍拒', judgeTool({
    tool_name: 'Write',
    tool_input: { path: 'docs/wip/_drafts/A.md', old_string: '待填', new_string: '已填' }
  }) === DRAFT_DENY);
  t('读产品文件的命令放行', judgeShell('node --check content/js/a.js') === '');
  t('往产品路径写的命令拒绝', judgeShell('Set-Content -Path content/js/a.js -Value x') === DENY_MSG);
  t('Copy-Item／Move-Item／git apply 写产品也拒绝',
    judgeShell('Copy-Item a content/js/a.js') === DENY_MSG
    && judgeShell('Move-Item a mobile/android/app/src/x.java') === DENY_MSG
    && judgeShell('git apply -- 0001.patch content/js/a.js') === DENY_MSG);
  t('往稿面写的命令拒绝', judgeShell('Set-Content -Path docs/wip/_drafts/A.md -Value x') === DRAFT_DENY);
  t('往在途稿写的命令拒绝', judgeShell('Set-Content -Path docs/02-在途-x.md -Value x') === DRAFT_DENY);
  t('plan-freeze.lock Write 拒绝', judgeTool({
    tool_name: 'Write',
    tool_input: { path: 'docs/wip/x-plan-freeze.lock' },
  }) === FREEZE_LOCK_DENY);
  t('shell 写 plan-freeze.lock 拒绝', judgeShell('Set-Content -Path docs/wip/x-plan-freeze.lock -Value x') === FREEZE_LOCK_DENY);
  t('冻结窗文案在钩子里', FREEZE_DRAFT_DENY.indexOf('--claims=') >= 0 && FREEZE_LOCK_DENY.indexOf('refreshFreezeLock') >= 0);
  if (process.platform === 'win32') {
    // 宿主从 cmd /C 进入，不能只测解析器。畸形输入须由真实子进程拒绝，不写契约账。
    const groups = contractHook(ROOT, 'write-test', 'codex', 'read-test').hooks.PreToolUse;
    for (const g of groups) {
      const probe = require('node:child_process').spawnSync(process.env.ComSpec,
        ['/D', '/C', g.hooks[0].command], { input: '{', encoding: 'utf8',
          windowsVerbatimArguments: true, windowsHide: true, timeout: 8000 });
      let result;
      try { result = JSON.parse(probe.stdout).hookSpecificOutput; } catch {}
      t('Windows 原生启动并取得拒绝 ' + g.matcher, probe.status === 0 &&
        result?.hookEventName === 'PreToolUse' && result.permissionDecision === 'deny');
    }
  }
  const _hooksPath = path.join(ROOT, '.cursor', 'hooks.json');
  const hooks = fs.existsSync(_hooksPath) ? JSON.parse(fs.readFileSync(_hooksPath, 'utf8')) : null;
  const pre = (hooks && hooks.hooks && hooks.hooks.preToolUse) || [];
  if (!hooks) skipped.push('hooks.json 断言：本机缺 .cursor/hooks.json');
  else t('hooks.json 在写入工具上挂了本钩', pre.some(function (h) {
    return String(h.command || '').indexOf('tenonrail-hand-knife-hook.cjs') >= 0 && h.matcher === 'Write|StrReplace';
  }));
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks, skipped: skipped };
}

// 项目显式配置才启用。宿主命令中固化根和契约号，工具输入无权覆盖。
function contractHook(root,task,host,readTask){
  const quote=s=>{
    if(!s || /["\r\n$%!\x60]/.test(s))throw Error('钩子参数不合法');
    return '"'+s.replace(/\\/g,'/')+'"';
  };
  if(!['codex','workbuddy','grok-build'].includes(host))throw Error('未登记宿主');
  // cmd /C 会把以双引号开头的多参数命令首尾引号剥掉，导致宿主跳过拦截。
  // 无特殊字符的绝对路径可直接执行。带空格时用 cmd 的 @ 前缀保留引号。
  const exe = quote(process.execPath);
  const win = process.platform === 'win32' && host === 'codex';
  const launch = !win ? exe : /^"[a-z]:[a-z0-9_./-]+"$/i.test(exe) ? exe.slice(1, -1) : '@' + exe;
  const group=(matcher,id)=>({matcher,hooks:[{type:'command',timeout:10,
    command:launch+' '+[__filename,'--contract='+id,'--host='+host,'--root='+fs.realpathSync(root)].map(quote).join(' ')}]});
  const hooks={PreToolUse:readTask?[group('^Bash$',readTask),group('^(apply_patch|Edit|Write|StrReplace|Read)$',task)]:[group('.*',task)]};
  if(require('./lib/tenonrail-console-gate.cjs').taskContract(root,task)?.window)
    hooks.PostToolUse=[group('^(apply_patch|Edit|Write|StrReplace)$',task)];
  return {hooks};
}
function contractTool(root,task,host,input){
  const gate=require('./lib/tenonrail-console-gate.cjs');
  const digest=s=>require('node:crypto').createHash('sha256').update(String(s)).digest('hex');
  const tool=input?.tool_name, body=input?.tool_input||{};
  let view,rel='',decision;
  try{
    const post=input?.hook_event_name==='PostToolUse';
    if(!['codex','workbuddy','grok-build','generic'].includes(host)||!post&&input?.hook_event_name!=='PreToolUse'||!task||!root)throw Error('缺少调用身份');
    const real=fs.realpathSync(root);
    if(!input.cwd || path.relative(real,fs.realpathSync(input.cwd)))throw Error('宿主工作目录不属于已绑定项目');
    const c=gate.taskContract(real,task);
    if(!c)throw Error('没有已锁定的任务契约');
    view=gate.taskView(real,c);
    const child=input.tool_use_id?digest(input.tool_use_id):'';
    const session=typeof input.session_id==='string'&&input.session_id.trim();
    const windowDigest=session?digest(JSON.stringify([host,session])):null;
    const toolDigest=digest(JSON.stringify([tool,body]));
    if(post){
      if(!c.window||!child)throw Error('宿主完成事件未绑定契约或调用号');
      gate.finishTask(real,c,child,windowDigest,toolDigest);
      return {decision:{allowed:true,reason:'已核对工具完成并归还并发名额'}};
    }
    if(!c.window)gate.checkWindow(real,c,windowDigest);
    const command=String(body.command||'');
    let target,reading=false;
    if(tool==='apply_patch'){
      const lines=command.replace(/\r\n/g,'\n').trim().split('\n');
      const headers=lines.filter(x=>/^\s*\*{3}/.test(x));
      if(headers[0]!=='*** Begin Patch'||headers.at(-1)!=='*** End Patch'||headers.length!==3)
        throw Error('仅接受单文件修改，拒绝删除、搬移与复合动作');
      target=/^\*\*\* (?:Update|Add) File: (.+)$/.exec(headers[1])?.[1];
    }else if(['Write','Edit','StrReplace','Read'].includes(tool)){
      // 不替宿主选择冲突的路径。只能放行已证明唯一的实际目标。
      const fields=['file_path','path','filePath'].filter(k=>Object.hasOwn(body,k));
      if(!fields.length || fields.some(k=>typeof body[k]!=='string'||!body[k].trim()||body[k].trim()!==body[k]))
        throw Error('文件工具未明确目标');
      target=body[fields[0]];
      if(fields.some(k=>path.resolve(real,body[k])!==path.resolve(real,target)))throw Error('工具路径字段不一致');
      reading=tool==='Read';
    }else if(tool==='Bash'){
      const exact=/^Get-Content -LiteralPath '([A-Za-z0-9._/-]+)'$/.exec(command);
      if(!exact)throw Error(c.mode==='modify'?'任意命令不能证明单件范围':'当前模式不允许写入');
      reading=true;target=exact[1];
    }
    if(typeof target!=='string'||!target.trim()||target.trim()!==target)throw Error('无法核对工具的单一目标');
    if(!reading && c.mode==='modify' && !c.targets.length)throw Error('宿主写入须点名目标');
    rel=path.relative(real,path.resolve(real,target)).split(path.sep).join('/');
    if(!rel||rel.startsWith('../')||path.isAbsolute(rel))throw Error('目标越出工作区');
    if(reading){
      gate.checkWindow(real,c,windowDigest);
      if(!c.targets.includes(rel) && !c.policy?.dependencies.includes(rel))throw Error('读取目标未登记');
      const actual=fs.realpathSync(path.resolve(real,rel));
      if(path.relative(actual,path.resolve(real,rel)))throw Error('读取目标重定向');
      decision={...view,allowed:true,reason:'只读'};
    }else{
      const reason=judgePath(rel);
      if(reason || /^(?:scripts|regression|adapters|config)\//i.test(rel)||ledger.isDraftPath(rel))throw Error(reason||'受管路径只走机器写口');
      decision=gate.decideTask(real,c,'host-write',['--path='+rel],{child:c.policy?.budget===undefined?undefined:child,reserve:true,windowDigest,toolDigest});
    }
  }catch(e){decision={...view,allowed:false,reason:e.message};}
  const record={at:new Date().toISOString(),task,host,tool,rel,call:digest(input?.tool_use_id||''),
    turn:input?.turn_id?digest(input.turn_id):null,inputDigest:digest(JSON.stringify(body)),
    session:input?.session_id?digest(input.session_id):null,decision};
  const audit=path.join(root,'.sdy','task-decisions');
  fs.mkdirSync(audit,{recursive:true});
  if(path.relative(audit,fs.realpathSync(audit)))throw Error('授权审计目录重定向');
  const file=path.join(audit,digest(task)+'.jsonl');
  const st=fs.lstatSync(file,{throwIfNoEntry:false});
  if(st && (!st.isFile() || st.nlink!==1))throw Error('授权审计目标异常');
  fs.appendFileSync(file,JSON.stringify(record)+'\n',{flush:true});
  return record;
}
function contractOutput(decision,host){
  if(host==='generic')return {permission:decision.allowed?'allow':'deny',reason:decision.reason};
  if(decision.allowed)return {};
  return {hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'deny',permissionDecisionReason:'鲁班锁 '+decision.reason}};
}

module.exports = {
  contractHook, contractTool, contractOutput,
  judgePath: judgePath,
  judgeTool: judgeTool,
  judgeShell: judgeShell,
  judgeFrozenDraft: judgeFrozenDraft,
  DENY_MSG: DENY_MSG,
  DRAFT_DENY: DRAFT_DENY,
  FREEZE_LOCK_DENY: FREEZE_LOCK_DENY,
  FREEZE_DRAFT_DENY: FREEZE_DRAFT_DENY,
  selfCheck: selfCheck,
};

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    console.log('[自检] ' + (r.ok ? '全绿' : '有红') + '（' + r.checks.length + ' 项）');
    process.exit(r.ok ? 0 : 1);
  }
  if(argv.some(x=>x.startsWith('--contract='))){
    const value=key=>argv.find(x=>x.startsWith(key+'='))?.slice(key.length+1);
    const host=value('--host');
    let decision,post=false;
    try{
      const input=JSON.parse(fs.readFileSync(0,'utf8').replace(/^\uFEFF/,''));
      post=input?.hook_event_name==='PostToolUse';
      decision=contractTool(value('--root'),value('--contract'),host,input).decision;
    } catch(e){decision={allowed:false,reason:'未能核实工具调用或审计回执'};}
    if(post){if(!decision.allowed){console.error(decision.reason);process.exitCode=7;}return;}
    console.log(JSON.stringify(contractOutput(decision,host)));
    return;
  }
  const mode = argv.indexOf('--shell') >= 0 ? 'shell' : 'hook';
  readStdin().then(function (raw) {
    let input = {};
    try { input = JSON.parse(String(raw || '{}').replace(/^\uFEFF/, '')); } catch (e) { allow(); }
    const reason = mode === 'shell'
      ? judgeShell(input.command || input.cmd || '')
      : judgeTool(input);
    if (reason) deny(reason);
    allow();
  }).catch(function () { allow(); });
}
