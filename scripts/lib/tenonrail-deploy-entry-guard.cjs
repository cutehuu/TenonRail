'use strict';
/**
 * 发版机单入口闸（2026-11-26 主人令：只留一个入口，内部组件不许外部调用，堵住所有错误用法）
 *
 * 两道：
 *  ① guardEntry(argv, env) —— 发版机 deploy-orchestrator.cjs 只认白名单命令：
 *     - 只读查询：--status / --alive / --steps / --daemon-check
 *     - 真发版：一个 preset（ota_fast/store/...）或 resume/restart，且必须 TENONRAIL_DEPLOY_DAEMON=1
 *     其它（乱带 flag、多 preset、未知子命令、前台发版）一律拒，并给唯一正路。
 *  ② guardInternal(script, env) —— 步骤件（preflight/ship-ready/...）只有链内
 *     （TENONRAIL_DEPLOY_DAEMON=1）能调；外部直调一律拒。
 *
 * 边界：日常工具 tenonrail-ship-machine.cjs 不是"步骤件"——它是日常体检/收口入口，
 * 不在禁列（手册 §日常 明确可直调）。只禁 STEPS 映射的发版专属步骤件。
 *
 * 纯函数，不写盘、不 spawn；接入方在 main 开头调用，拒就 process.exit(2)。
 */
const PRESETS_ALLOW = ['ota_fast', 'store', 'web_fast'];
const READ_ONLY = ['--status', '--alive', '--steps', '--daemon-check', '--sandbox-check', '--self-check'];
const INTERNAL_STEPS = [
  'tenonrail-deploy-preflight.cjs', 'tenonrail-ship-ready.cjs', 'tenonrail-virus-clock.cjs',
  'tenonrail-commit.cjs', 'tenonrail-ship-machine.cjs', 'tenonrail-build-page.cjs',
  'tenonrail-mirror-sync.cjs', 'tenonrail-suite-machine.cjs', 'check-release.cjs',
  'tenonrail-assert-shipped-apk.cjs', 'tenonrail-upload-native-deploy-fast.cjs',
  'verify-native-app-server.cjs', 'deploy-orchestrator.cjs',
];
/* 注意：tenonrail-ship-machine 既是步骤件又是日常工具——按 env 区分：
   链内（DAEMON=1）可 --ship，链外只允许只读/日常旗标（--status/--print/--once/--repair）。 */
const DAILY_ALLOW = { 'tenonrail-ship-machine.cjs': ['--status', '--print', '--once', '--repair', '--repair-env', '--self-check'] };

/** 链内凭证：发版 daemon 或显式内部调用标记。 */
function isInternal(env) {
  const e = env || process.env;
  return String(e.TENONRAIL_DEPLOY_DAEMON || '') === '1' || String(e.TENONRAIL_RELEASE_INTERNAL || '') === '1';
}

/** 发版入口闸。argv 不含 node 与脚本名。 */
function guardEntry(argv, env) {
  const a = (Array.isArray(argv) ? argv : String(argv || '').split(/\s+/)).filter(Boolean);
  const e = env || process.env;
  if (!a.length) return { ok: false, code: 2, why: '发版请在主仓运行 node scripts/tenonrail-console.cjs "发版" --exec' };
  /* 只读查询任何环境都放行（秒回，不发版） */
  if (a.some(function (x) { return READ_ONLY.indexOf(x) >= 0; })) {
    return a.length === 1 ? { ok: true, readOnly: true }
      : { ok: false, code: 2, why: '查询只接受一个操作' };
  }
  const words = a.filter(function (x) { return x.charAt(0) !== '-' && x.indexOf('--') !== 0; });
  /* --why= / --allow-head-change 是 resume/restart 的附带旗标，单独出现也算错误用法 */
  if (words.length !== 1) return { ok: false, code: 2, why: '入口只认一个命令（preset 或 resume/restart），不许多参数：' + words.join(' ') };
  const cmd = words[0];
  /* resume/restart 是前台指路+状态机命令（内部自己 daemonize），不走"前台发版"禁令。 */
  if (cmd === 'resume' || cmd === 'restart') return { ok: true, command: cmd, stateMachine: true };
  if (PRESETS_ALLOW.indexOf(cmd) >= 0) {
    if (!isInternal(e)) return { ok: false, code: 2, why: '发版请在主仓运行 node scripts/tenonrail-console.cjs "发版" --exec' };
    return { ok: true, command: cmd };
  }
  return { ok: false, code: 2, why: '未知发版命令 ' + cmd + '，请从主仓中控台发版' };
}

/** 内部步骤件闸。script 是脚本文件名（如 tenonrail-deploy-preflight.cjs）。 */
function guardInternal(script, env) {
  const name = String(script || '').replace(/^.*\//, '');
  if (INTERNAL_STEPS.indexOf(name) < 0) return { ok: true, why: '非发版步骤件' };
  if (isInternal(env)) return { ok: true, internal: true };
  /* 日常工具的日常旗标链外允许 */
  const allow = DAILY_ALLOW[name];
  if (allow) {
    const argv = (env && env.__argv) || [];
    if (argv.length && argv.every(function (x) { return allow.indexOf(x) >= 0; })) {
      return { ok: true, daily: true };
    }
  }
  return { ok: false, code: 2, why: name + ' 是内部步骤。请在主仓运行 node scripts/tenonrail-console.cjs "发版" --exec' };
}

// 编排器在外写步骤开始时签给具体程序和冻结目录。子进程在同一目录验签。
const artifactSteps = new Map([
  ['scripts/upload-tenonrail-apk-oss.cjs', 'apk_upload'],
  ['scripts/upload-tenonrail-apk-ftp.cjs', 'apk_upload'],
  ['scripts/publish-mobile-native-ota.cjs', 'publish_ota'],
  ['scripts/upload-native-deploy-fast.cjs', 'upload_fast'],
  ['scripts/prune-ota-oss.cjs','prune_ota'],
  ['scripts/prune-retired-bundle-files.cjs','prune_ota'],
]);
const destinationKeys = ['OSS_BUCKET','OSS_ENDPOINT','OSS_PUBLIC_ENDPOINT','TENONRAIL_VERIFY_BASE','TENONRAIL_DEPLOY_HOST','TENONRAIL_DEPLOY_PATH','TENONRAIL_FTP_HOST','TENONRAIL_FTP_PORT','FTP_HOST','FTP_PORT','FTP_REMOTE_DIR','TENONRAIL_FTP_STAGING_ZIP','TENONRAIL_PRUNE_EXPECT_LATEST','TENONRAIL_EXPECT_REVISION','TENONRAIL_EXPECT_LATEST_REVISION','TENONRAIL_LIVE_ROOT','TENONRAIL_MAIN_ROOT','TENONRAIL_SHIP_READ_ROOT'];
function artifactTarget(script, root, kind, args, env) {
  const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
  const actual=fs.realpathSync.native(root);
  const physical=process.platform==='win32'?actual.toLowerCase():actual;
  const owner=require('./tenonrail-console-gate.cjs').releaseSource(root).primary || root;
  // 配置中只取目的地。凭据和私钥既不参与授权内容也不进回执。
  const destinations=destinationKeys.map(k=>[k,env[k] || '']);
  const files=new Set([path.join(owner,'scripts','deploy.local.env'),path.join(root,'scripts','deploy.local.env'),
    path.join(owner,'includes','oss-config.local.php'),path.join(root,'includes','oss-config.local.php')]);
  for(const file of files) {
    let data;try{data=fs.readFileSync(file,'utf8');}catch(e){if(e.code==='ENOENT')continue;throw e;}
    const selected=data.split(/\r?\n/).filter(line=>destinationKeys.includes(line.split('=')[0].trim())
      || /^\s*['"](?:bucket|endpoint|public_endpoint)['"]\s*=>/.test(line));
    destinations.push(selected);
  }
  return 'release-effect-'+crypto.createHash('sha256').update(JSON.stringify([physical,script,kind,args,destinations])).digest('hex');
}
function artifactEnv(script, root, runId, rollback=false, args=[], env=process.env) {
  if(!artifactSteps.has(script)) return {};
  const kind=rollback===true?'rollback':rollback==='retained'?'retained':'step';
  if(!runId || !Array.isArray(args) || args.some(a=>typeof a!=='string')) throw Error('发版外写缺少具体轮次或参数');
  if(kind==='rollback' && !['scripts/upload-native-deploy-fast.cjs','scripts/prune-ota-oss.cjs'].includes(script)
     || kind==='retained' && !['scripts/upload-native-deploy-fast.cjs','scripts/upload-tenonrail-apk-ftp.cjs'].includes(script)) throw Error('恢复入口与外写动作不匹配');
  const role=artifactTarget(script,root,kind,args,env);
  return {TENONRAIL_ARTIFACT_TOKEN:require('./tenonrail-console-gate.cjs').issueEnv(runId,role).TENONRAIL_CONSOLE_TOKEN,TENONRAIL_ARTIFACT_KIND:kind};
}
function requireArtifact(script,root,env=process.env,args=process.argv.slice(2)) {
  function denied(){throw Error('发版步骤未经本轮项目、目的地和动作授权。请从主仓中控进入');}
  if(!artifactSteps.has(script) || !env.TENONRAIL_ARTIFACT_TOKEN) denied();
  const path=require('node:path'), owner=require('./tenonrail-console-gate.cjs').releaseSource(root).primary;
  if(!owner) denied();
  const kind=env.TENONRAIL_ARTIFACT_KIND || 'step';
  if(!['step','rollback','retained'].includes(kind)) denied();
  const gate=require(path.join(owner,'scripts/lib/tenonrail-console-gate.cjs'));
  const grant=gate.verify({TENONRAIL_CONSOLE_TOKEN:env.TENONRAIL_ARTIFACT_TOKEN},artifactTarget(script,root,kind,args,env));
  if(!grant.ok) denied();
  const consume=()=>{
    const fs=require('node:fs'), crypto=require('node:crypto');
    const dir=path.join(owner,'.tenonrail','artifact-claims');
    const key=crypto.createHash('sha256').update(env.TENONRAIL_ARTIFACT_TOKEN).digest('hex');
    fs.mkdirSync(dir,{recursive:true});
    try {fs.writeFileSync(path.join(dir,key+'.json'),JSON.stringify({runId:grant.runId,step:artifactSteps.get(script)}),{flag:'wx',mode:0o600,flush:true});}
    catch(e){if(e.code==='EEXIST')throw Error('同次外写已认领，请按原轮实物回执核对');throw e;}
  };
  if(kind==='rollback') {
    if(!['scripts/upload-native-deploy-fast.cjs','scripts/prune-ota-oss.cjs'].includes(script) || env.TENONRAIL_CONSOLE_RUNID!==grant.runId) denied();
    return consume();
  }
  const state=require(path.join(owner,'scripts/lib/tenonrail-deploy-state.cjs')).readState({strict:true});
  if(!state || state.runId!==grant.runId) denied();
  if(kind==='retained') {
    if (script === 'scripts/upload-tenonrail-apk-ftp.cjs') {
      const apk = state.effects?.apk_upload;
      const request = apk?.request;
      const key = args[0];
      const bundle = key === 'site:release' && args.length === 4 && /^[a-f0-9]{64}$/.test(args[3] || '');
      if (bundle && (state.preset !== 'store' || state.effects.publish_ota || state.effects.upload_fast
          || !state.steps?.some(step => step.id === 'apk_upload' && step.status === 'error'))) denied();
      const target = (bundle || ['site:official','site:compat'].includes(key))
        && request?.targets?.find(item => item.key === (bundle ? 'site:official' : key));
      const realpath = require('node:fs').realpathSync;
      if (!target || !['started','uncertain'].includes(apk.phase) || !state.shipReadRoot ||
          realpath(state.shipReadRoot) !== realpath(root) || args.length !== (bundle ? 4 : 3) ||
          args[1] !== String(request.code) || args[2] !== target.sha256) denied();
      return consume();
    }
    const request=state.effects?.upload_fast?.request;
    if(script!=='scripts/upload-native-deploy-fast.cjs' || !request || args[0]!==request.revision || args[1]!==request.sha256) denied();
    return consume();
  }
  if(state.state!=='running' || !state.steps.some(s=>s.id===artifactSteps.get(script) && s.status==='running')) denied();
  consume();
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('正路 ota_fast + daemon 放行', guardEntry(['ota_fast'], { TENONRAIL_DEPLOY_DAEMON: '1' }).ok === true);
  ck('只读查询链外放行', guardEntry(['--status'], {}).ok === true && guardEntry(['--alive'], {}).ok === true);
  ck('沙箱自检只读放行', guardEntry(['--sandbox-check'], {}).ok === true && guardEntry(['--sandbox-check'], { TENONRAIL_DEPLOY_DAEMON: '1' }).readOnly === true);
  ck('前台发版被拒', guardEntry(['ota_fast'], {}).ok === false);
  ck('resume/restart 前台状态机放行', guardEntry(['resume'], {}).ok === true && guardEntry(['restart'], {}).ok === true);
  ck('多 preset 被拒', guardEntry(['ota_fast', 'store'], { TENONRAIL_DEPLOY_DAEMON: '1' }).ok === false);
  ck('未知命令被拒', guardEntry(['evil'], { TENONRAIL_DEPLOY_DAEMON: '1' }).ok === false);
  ck('内部件链内可跑', guardInternal('tenonrail-deploy-preflight.cjs', { TENONRAIL_DEPLOY_DAEMON: '1' }).ok === true);
  ck('内部件链外被拒', guardInternal('tenonrail-deploy-preflight.cjs', {}).ok === false);
  ck('日常工具日常旗标链外可用', guardInternal('tenonrail-ship-machine.cjs', { __argv: ['--status'] }).ok === true);
  /* 变异自证：把链内凭证去掉，正路翻红 */
  ck('变异自证：去掉 daemon 正路翻红',
    guardEntry(['ota_fast'], { TENONRAIL_DEPLOY_DAEMON: '1' }).ok === true
    && guardEntry(['ota_fast'], { TENONRAIL_DEPLOY_DAEMON: '0' }).ok === false);
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[发版单入口闸] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return { ok: ok, checks: checks };
}

if (require.main === module) {
  if (process.argv.indexOf('--self-check') >= 0) process.exit(selfCheck().ok ? 0 : 1);
  console.error('用法：node scripts/lib/tenonrail-deploy-entry-guard.cjs --self-check（本件是纯函数库，由发版机/步骤件在入口调用）');
  process.exit(2);
}
module.exports = { artifactEnv, requireArtifact, PRESETS_ALLOW: PRESETS_ALLOW, INTERNAL_STEPS: INTERNAL_STEPS,
  isInternal: isInternal, guardEntry: guardEntry, guardInternal: guardInternal, selfCheck: selfCheck };
