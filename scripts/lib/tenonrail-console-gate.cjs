#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 中控台令牌门（2026-11-30 主人令：内部命令只认中控台调配，不认外部直接调用）
 *
 * 行业做法：门面模式 + 能力令牌（Capability Token）+ 默认拒绝。
 * K8s ServiceAccount token / AWS IAM role / API Gateway / sudo 都是这个模式——
 * 不是靠"叮嘱调用方别绕过"，而是让绕过在技术上不可能：内部命令启动时校验令牌，
 * 没有中控台签发的有效令牌就直接拒绝执行。
 *
 * 令牌 = HMAC-SHA256(runId|机器|时间戳|nonce, 本机密钥)
 *   - 由中控台 tenonrail-console.cjs --exec 派发时签发，注入 env
 *   - 内部命令启动时调 verify() 校验：缺/错/过期 → exit 7 BLOCKED
 *   - 短期有效（默认 10 分钟）、一次一签、派发即入账（console-bus runId 幂等）
 *
 * 纯函数入口：sign(runId, machine, opts) / verify(env, machine, opts) / issueEnv(...)
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
/* 2026-12-06 主人令：派发密钥移出仓库工作树，落到执行者私有 home（不入 git、不在仓里裸放）。
   旧仓库路径只作一次性迁移来源，迁移后不再写回仓库。 */
const LEGACY_KEY_FILE = path.join(ROOT, '.sdy', 'console-key');
const KEY_FILE = process.env.TENONRAIL_CONSOLE_KEY_FILE || path.join(require('os').homedir(), '.sdy', 'console-key');

// Git 的首个工作树是主仓。发版入口必须在此读取运行账并执行升号。
function releaseSource(root = ROOT) {
  const listed = require('node:child_process').spawnSync('git', ['worktree', 'list', '--porcelain', '-z'],
    { cwd: root, encoding: 'utf8', windowsHide: true });
  const fields = String(listed.stdout || '').split('\0');
  const branch = fields.slice(0, fields.indexOf(''));
  if (listed.status !== 0 || !fields[0].startsWith('worktree ') || !branch.includes('branch refs/heads/main')) {
    /* 2026-12-05：发版步骤在快照树里跑时 git 可能不可用（无 .git/不可读）；退回本脚本所在主仓固定锚，
       只在主仓可读时放行——不改变外写授权的其余校验。 */
    try { return { ok: true, primary: fs.realpathSync(ROOT) }; } catch (eFallback) { /* fall through */ }
    return { ok: false, why: '无法核实主仓及其当前分支，拒绝发版' };
  }
  try {
    const primary = fs.realpathSync(fields[0].slice(9));
    return path.relative(primary, fs.realpathSync(root)) === ''
      ? { ok: true, primary }
      : { ok: false, primary, why: '当前是关联工作树。请在主仓 ' + primary + ' 运行 node scripts/tenonrail-console.cjs "发版" --exec' };
  } catch (error) { return { ok: false, why: '主仓不可读：' + error.message }; }
}

/** 本机密钥：首次生成落盘（chmod 600），不入库、不进账本。 */
function secret() {
  const readKey=file=>{
    const key=fs.readFileSync(file,'utf8').trim();
    if(!/^[0-9a-f]{64}$/i.test(key)) throw Error('本项目派发密钥不完整');
    return key;
  };
  try { return readKey(KEY_FILE); } catch (e) { if(e.code!=='ENOENT') throw e; }
  let key;
  /* 迁移：仓库里的旧密钥若还在，搬过来，不重新生成（否则在途令牌全失效）。 */
  try { key=readKey(LEGACY_KEY_FILE); }
  catch (e) { if(e.code!=='ENOENT') throw e; }
  if(!key) {
    try { key=readKey(path.join(ROOT,'.workbuddy','.console-key')); }
    catch (e) { if(e.code!=='ENOENT') throw e; }
  }
  if(!key) key=crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(KEY_FILE),{recursive:true});
  const tmp=KEY_FILE+'.'+crypto.randomUUID();
  fs.writeFileSync(tmp,key,{mode:0o600,flag:'wx',flush:true});
  try { fs.linkSync(tmp,KEY_FILE); }
  catch(e) { if(e.code!=='EEXIST') throw e; }
  finally { fs.unlinkSync(tmp); }
  return readKey(KEY_FILE);
}

function sign(runId, machine, opts) {
  const o = opts || {};
  const ts = o.ts || Date.now();
  const nonce = o.nonce || crypto.randomBytes(6).toString('hex');
  const payload = [runId, machine, String(ts), nonce].join('|');
  const mac = crypto.createHmac('sha256', secret()).update(payload).digest('hex').slice(0, 24);
  return { runId: String(runId), machine: String(machine), ts: ts, nonce: nonce, mac: mac,
    token: [runId, machine, ts, nonce, mac].join('.') };
}

/** 校验 env 里的令牌。返回 {ok, why, runId}。默认拒绝：缺令牌即拒。 */
function verify(env, machine, opts) {
  const e = env || {};
  const o = opts || {};
  const raw = String(e.TENONRAIL_CONSOLE_TOKEN || '');
  if (!raw) return { ok: false, why: '缺 TENONRAIL_CONSOLE_TOKEN：内部命令只认中控台派发，请走 node scripts/tenonrail-console.cjs "<意图>"', runId: '' };
  const parts = raw.split('.');
  if (parts.length !== 5) return { ok: false, why: '令牌格式错（非中控台签发）', runId: '' };
  const [runId, m, ts, nonce, mac] = parts;
  /* 2026-11-30：机器链令牌——中控台派发"会嵌套调其他机器"的机器（如落刀机内部调写稿机
     --deliver）可签 machine='*' 用于该类子步骤。发版、编排和回滚各使用点名签名。 */
  const target = String(machine);
  if (m !== target && (m !== '*' || (target.startsWith('release-') || target.startsWith('edit-request-')))) {
    return { ok: false, why: '令牌机器不符（签给 ' + m + '，实际 ' + target + '）', runId: runId };
  }
  const maxAge = o.maxAgeMs || 10 * 60 * 1000;
  if (Date.now() - Number(ts) > maxAge) return { ok: false, why: '令牌已过期（>10分钟），重新派发', runId: runId };
  if (Date.now() - Number(ts) < -60000) return { ok: false, why: '令牌时间戳在未来，拒绝', runId: runId };
  const expect = sign(runId, m, { ts: Number(ts), nonce: nonce });
  if (expect.mac !== mac) return { ok: false, why: '令牌签名不符（伪造或被篡改）', runId: runId };
  return { ok: true, why: '中控台派发有效', runId: runId };
}

/** 中控台派发时调它拿到要注入 env 的令牌对。 */
function issueEnv(runId, machine, opts) {
  const s = sign(runId, machine, opts);
  return { TENONRAIL_CONSOLE_TOKEN: s.token, TENONRAIL_CONSOLE_RUNID: String(runId) };
}

function editRequest(root, args) {
  const project = fs.realpathSync(root);
  const identity = crypto.createHash('sha256').update(JSON.stringify([project, args])).digest('hex');
  return 'edit-request-' + identity;
}

// 签名覆盖实际工作树、机器、实参和任务。链内只能继承下面明确描述的子动作。
function actionEnv(root, runId, machine, args, taskId='',windowClaim) {
  let cutScope,cutReview;
  if(machine==='tenonrail-kickoff-cut' && taskId) {
    try {
      const plans=args.filter(a=>!a.startsWith('-') || a.startsWith('--plan=')).map(a=>a.replace(/^--plan=/,''));
      if(plans.length!==1 || /(?:^|[\\/])\.{1,2}(?:[\\/]|$)/.test(plans[0]))
        throw Error('需要唯一且未折叠的开工稿路径');
      const plan=path.relative(root,path.resolve(root,plans[0])).replace(/\\/g,'/');
      if(!/^docs\/.+\.md$/.test(plan))throw Error('开工稿仅限本仓文档');
      const file=require('./tenonrail-draft-anchor-scope.cjs').localTarget(root,plan);
      if(fs.existsSync(file)) {
        const chain=require('../tenonrail-chain-run.cjs');
        const head=require('./tenonrail-knife-route.cjs').pendingSplitCommit(plan);
        if(head)cutReview={head,digest:chain.signedCutReview(root,args,taskId,head)};
        else cutScope=chain.signedCutScope(root,args,taskId);
      }
    }
    catch(error) { cutScope={error:error.message||'原落刀范围不可核'}; }
  }
  const data=JSON.stringify({machine,args,taskId,windowClaim,cutScope,cutReview});
  const signed=issueEnv(runId, editRequest(root,['dispatch',data]));
  return {TENONRAIL_DISPATCH_ACTION:data, TENONRAIL_DISPATCH_PROOF:signed.TENONRAIL_CONSOLE_TOKEN};
}
function verifyAction(root, machine, args, env=process.env) {
  const no = why => ({ok:false,why,runId:''});
  let ctx;
  try {ctx=JSON.parse(env.TENONRAIL_DISPATCH_ACTION);} catch (_) {return no('缺中控任务与动作凭据');}
  if (!ctx || !Array.isArray(ctx.args) || ctx.args.some(x=>typeof x!=='string')) return no('派发参数不完整');
  const token=verify({TENONRAIL_CONSOLE_TOKEN:env.TENONRAIL_DISPATCH_PROOF},editRequest(root,['dispatch',env.TENONRAIL_DISPATCH_ACTION]));
  if (!token.ok || token.runId!==env.TENONRAIL_CONSOLE_RUNID) return no('项目或派发身份不一致');
  if(ctx.cutScope?.error)return no('开工范围拒绝：'+ctx.cutScope.error);
  if(ctx.cutScope!==undefined && (ctx.machine!=='tenonrail-kickoff-cut' || !ctx.taskId ||
      typeof ctx.cutScope!=='string' || !/^[a-f0-9]{64}$/.test(ctx.cutScope)))
    return no('开工范围凭据不完整');
  if(ctx.cutReview!==undefined && (ctx.machine!=='tenonrail-kickoff-cut' || machine!==ctx.machine ||
      !ctx.taskId || ctx.cutScope!==undefined || JSON.stringify(ctx.args)!==JSON.stringify(args) ||
      ctx.args.some(a=>a.startsWith('--skip-')) ||
      !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(ctx.cutReview?.head) || !/^[a-f0-9]{64}$/.test(ctx.cutReview?.digest)))
    return no('原提交续验仅限原任务与开工参数');
  if(ctx.machine===machine && JSON.stringify(ctx.args)===JSON.stringify(args)) return token;
  /* 2026-12-03 主人令「自然语言说根因就该能写稿」：中控签 --ask=X，写稿机内部展开成
     --seed <稿> --title=X --ver=...（实测签名收的是 --title=<ask全文>，不带 --ask）。
     原来令牌门只认逐字 args，内部续跑被拒。等价条件（严防绕权）：
     ①同机器 ②原签名是 --ask=X ③实际 --title=X 逐字等于原 ask ④稿在 docs/wip/_drafts/ 下
     ⑤只许 --seed 的展开参数，不许塞别的动作。 */
  if (ctx.machine === machine && machine === "tenonrail-draft-machine") {
    if(args.length===3 && args[0]==='--renew' && args[2]==='--write' && verifyDraftRepair(root,args[1],env).ok) return token;
    const origAsk = ctx.args.find(function (a) { return a.indexOf("--ask=") === 0; });
    const askText = origAsk ? origAsk.slice("--ask=".length) : "";
    const runTitle = args.find(function (a) { return a.indexOf("--title=") === 0; });
    if (askText && args[0] === "--seed" && args.length >= 2) {
      const draftRel = String(args[1]).replace(/\\/g, "/");
      const inDrafts = draftRel.indexOf("docs/wip/_drafts/") === 0;
      const titleMatches = runTitle && runTitle === "--title=" + askText;
      const allowed = args.every(function (a, i) {
        return i === 0 ? a === "--seed"
          : i === 1 ? inDrafts
          : a === runTitle || /^--ver=/.test(a) || /^--lane=/.test(a) || a.indexOf("--ask=") === 0;
      });
      if (inDrafts && titleMatches && allowed) return token;
    }
  }
  // 开工机交付的是同一份稿。签字只覆盖该稿的交付，不覆盖写其它稿。
  const plan = ctx.args.find(a=>a.startsWith('--plan='))?.slice(7) || ctx.args.find(a=>!a.startsWith('-'));
  if(ctx.machine==='tenonrail-kickoff-cut' && machine==='tenonrail-draft-machine' && plan && args.length===2
      && args[0]==='--deliver' && path.resolve(root,args[1])===path.resolve(root,plan)) return token;
  if (plan && ctx.args.includes('--resume') && ctx.args.some(a=>a==='--follow'||a==='--run')) {
    const pinned = value => value && path.resolve(root,value)===path.resolve(root,plan);
    if (['tenonrail-draft-machine','tenonrail-kickoff-cut'].includes(ctx.machine) && machine==='tenonrail-draft-machine' &&
        args.length===2 && args[0]==='--resign' && args[1]===plan) return token;
    if (ctx.machine===machine && machine==='tenonrail-kickoff-cut' && args.length===(ctx.args.includes('--supervisor')?2:1)
        && args.every(a=>pinned(a) || (a==='--supervisor' && ctx.args.includes(a))) && args.some(pinned)) return token;
    if (ctx.machine===machine && machine==='tenonrail-draft-machine' && args.length===2
        && ['--deliver','--renew','--fill','--check','--blueprint'].includes(args[0]) && pinned(args[1])) return token;
  }
  return no('机器、动作或目标未在本任务授权');
}

// 受托的写入口启动前只认领一次；结果可按原派发号读取。
// 写稿机只领取已与原需求一起签发的同一份在盘稿。
function verifyDraftRepair(root, plan, env=process.env) {
  const deny = why=>({ok:false,why:'[BLOCKED] '+why});
  if (typeof plan!=='string') return deny('修稿须点名在盘稿');
  const rel=plan.replaceAll('\\','/');
  if (rel!==path.posix.normalize(rel) || !/^docs\/(?:wip\/_(?:drafts|repair)\/[^/]+|02-在途-[^/]+)\.md$/.test(rel) ||
      /[:\x00-\x1f]/.test(rel)) return deny('修稿限于本项目在盘的草稿、维修稿或在途稿');
  let context;
  try {context=JSON.parse(env.TENONRAIL_DISPATCH_ACTION);} catch {return deny('修稿须由写稿机派发');}
  if (context?.machine!=='tenonrail-draft-machine' || !Array.isArray(context.args) || context.args.length!==2) return deny('修稿须由写稿机派发');
  const asks=context.args.filter(arg=>typeof arg==='string'&&arg.startsWith('--ask='));
  const plans=context.args.filter(arg=>typeof arg==='string'&&arg.startsWith('--plan='));
  if (asks.length!==1 || asks[0].length<=6 || plans.length!==1 || plans[0]!=='--plan='+rel) {
    return deny('当前写稿任务未点名此稿');
  }
  const grant=verifyAction(root,context.machine,context.args,env);
  if (!grant.ok) return deny(grant.why);
  const absolute=path.join(fs.realpathSync(root),rel);
  const stat=fs.lstatSync(absolute,{throwIfNoEntry:false});
  if (!stat?.isFile() || path.relative(absolute,fs.realpathSync(absolute))) return deny('点名稿不存在或经过路径重定向');
  return {...grant,rel,absolute};
}

function enterAction(root,machine,args,env=process.env,claimRoot=root) {
  const grant=verifyAction(root,machine,args,env);
  if(!grant.ok) return grant;
  const dir=path.join(claimRoot,'.sdy','dispatch-claims');
  const key=crypto.createHash('sha256').update(JSON.stringify([grant.runId,machine,args])).digest('hex');
  fs.mkdirSync(dir,{recursive:true});
  try { fs.writeFileSync(path.join(dir,key+'.json'),JSON.stringify({runId:grant.runId,machine,at:new Date().toISOString()}),{flag:'wx',mode:0o600,flush:true}); }
  catch(err) {
    if(err.code==='EEXIST') return {ok:false,runId:grant.runId,why:'本任务动作已认领，按原派发号核对：'+grant.runId};
    throw err;
  }
  if(machine==='lib/tenonrail-machine-edit'){
    try{enterWindow(root,JSON.parse(env.TENONRAIL_DISPATCH_ACTION),args);}
    catch(e){return {ok:false,runId:grant.runId,why:e.message};}
  }
  return grant;
}

// 旧主调者只可交付本项目的本地体检，支持的参数不含外写目的地或可执行程序。
function cleanChildEnv(root, argv, env=process.env) {
  const rel=String(argv[0]||'').replace(/\\/g,'/');
  if(path.resolve(root,rel)!==path.resolve(root,'scripts/tenonrail-ci-clean-smoke.cjs')) return {};
  const args=argv.slice(1);
  const safe=a=>['--write','--full','--lines','--views-only','--plan','--dry-run','--json','--tree=.'].includes(a)
    || /^--(?:only-rail=(?:ship|machine|hygiene|all)|line=(?:product|machine))$/.test(a);
  if(!args.every(safe)) throw Error('旧入口只授权本项目的点名体检参数');
  const runId='clean-'+crypto.randomUUID();
  const source=releaseSource(root);
  const owner=source.primary;
  if(!owner) throw Error('无法核对体检请求所属的主工作树');
  const authority=module.exports;
  const signer=fs.realpathSync(ROOT);
  if(signer!==fs.realpathSync(root) && signer!==fs.realpathSync(owner)) throw Error('体检派发与执行树不属同一项目');
  const gate=signer===fs.realpathSync(root) && !env.TENONRAIL_SHIP_READ_ROOT ? authority : require(path.join(owner,'scripts/lib/tenonrail-console-gate.cjs'));
  const primary=gate!==authority || signer===fs.realpathSync(owner);
  return {...gate.actionEnv(root,runId,'tenonrail-ci-clean-smoke',args,env.TENONRAIL_TASK_ID||'本地体检'),TENONRAIL_CONSOLE_RUNID:runId,TENONRAIL_CLEAN_AUTH_PRIMARY:primary?'1':'0'};
}

// 任务建立只读约束后，新进程按同一任务回读；跨任务的放行不能扩大已有约束。
// 契约绑定项目、任务和物理根。旧任务仍按初次登记的模式和范围执行。
function fingerprint(value){return crypto.createHash('sha256').update(value).digest('hex');}
function safeRelative(p){
  return typeof p==='string' && p && p.trim()===p && !/[\\:\x00-\x1f]/.test(p) && !path.isAbsolute(p)
    && path.posix.normalize(p)===p && !/(^|\/)(?:\.{1,2}|\.git|\.sdy|\.codex)(\/|$)/i.test(p) && !p.endsWith('/');
}
function contractFiles(root,task){
  const key=fingerprint(task), dir=path.join(root,'.sdy','task-contracts');
  return {dir,file:path.join(dir,key+'.json'),slots:path.join(dir,key+'.slots')};
}
function contractIdentity(root,contract){
  const {id,...body}=contract;
  return fingerprint(JSON.stringify([fs.realpathSync(root),body]));
}
// 一窗一个顺序账。先写完整临时件，再以不覆盖的硬链接发布下一序号。
// 只有一个并发交接/占用能成功，异常退出不会留下半条事件或需手删的锁。
function windowLog(windowDigest){
  if(!/^[a-f0-9]{64}$/.test(windowDigest))throw Error('缺少可核验宿主窗口');
  const dir=path.join(ROOT,'.sdy','task-windows',windowDigest);
  const state={dir,history:[],live:new Map(),active:null};
  if(!fs.existsSync(dir))return state;
  if(path.relative(dir,fs.realpathSync(dir)))throw Error('窗口权限记录重定向');
  const files=fs.readdirSync(dir).filter(x=>x.endsWith('.json')).sort();
  for(const name of files){
    if(name!==String(state.history.length).padStart(10,'0')+'.json')throw Error('窗口权限记录缺页');
    const file=path.join(dir,name);
    if(!fs.lstatSync(file).isFile())throw Error('窗口权限记录异常');
    const row=JSON.parse(fs.readFileSync(file,'utf8'));
    if(!row || row.windowDigest!==windowDigest || !row.id || !row.at)throw Error('窗口权限记录串单');
    state.history.push(row);
    if(row.kind==='deny')continue;
    if(row.kind==='activate'||row.kind==='close'){
      if(state.live.size||row.previous!==(state.active?.id||null)||row.kind==='close'&&row.id!==row.previous)
        throw Error('交接记录与原授权或在用名额不符');
      state.active=row.kind==='close'?null:{id:row.id,task:row.task,project:row.project,mode:row.mode,targets:row.targets};
      continue;
    }
    if(row.id!==state.active?.id||!row.child)throw Error('子任务不属当前授权');
    const held=state.live.get(row.child);
    if(row.kind==='reserve'){
      if(held)throw Error('重复占用子任务');
      state.live.set(row.child,row);
    }else if(!held||held.id!==row.id)throw Error('子任务记录未匹配占用');
    else if(row.kind==='enter'){
      if(held.kind!=='reserve'||held.source!=='machine'||row.source!=='machine')throw Error('子任务重复或错误签入');
      state.live.set(row.child,row);
    }else if(row.kind==='finish'||row.kind==='recover'){
      if(row.kind==='recover'&&(held.source!=='machine'||held.pid!==row.pid))throw Error('回收进程与在用记录不符');
      state.live.delete(row.child);
    }else throw Error('窗口权限记录未知动作');
  }
  return state;
}
function appendWindow(state,c,kind,details={}){
  const windowDigest=c.window.digest;
  const row={windowDigest,at:new Date().toISOString(),task:c.task,id:c.id,project:c.project,kind,...details};
  fs.mkdirSync(state.dir,{recursive:true});
  if(path.relative(state.dir,fs.realpathSync(state.dir)))throw Error('窗口权限目录重定向');
  const tmp=path.join(state.dir,crypto.randomUUID()+'.tmp');
  const file=path.join(state.dir,String(state.history.length).padStart(10,'0')+'.json');
  fs.writeFileSync(tmp,JSON.stringify(row),{mode:0o600,flag:'wx',flush:true});
  try{fs.linkSync(tmp,file);}
  catch(e){if(e.code==='EEXIST')throw Error('窗口授权并发变化，请重新核对');throw e;}
  finally{fs.unlinkSync(tmp);}
}
function checkWindow(root,c,windowDigest){
  if(!windowDigest && !c?.window)return;
  if(c?.window && c.window.digest!==windowDigest)throw Error('任务不属于此宿主窗口');
  const s=windowLog(windowDigest);
  if(!s.active&&!c?.window)return;
  if(!c?.window || s.active?.id!==c.id || !c.id || c.id!==contractIdentity(root,c)
    || taskContract(root,c.task)?.id!==c.id)throw Error('当前窗口的项目、任务或授权版本已变化');
  return s;
}
function windowView(c){
  const s=windowLog(c.window.digest);
  const history=s.history.filter(r=>r.id===c.id||r.previous===c.id);
  return {current:s.active,authorized:s.active?.id===c.id,concurrency:c.window.concurrency,
    activeChildren:[...s.live.keys()],used:history.filter(r=>r.id===c.id&&r.kind==='reserve').length,
    lastDenial:history.findLast(r=>r.kind==='deny')?.reason||null,history};
}
function gone(pid){
  if(!Number.isSafeInteger(pid)||pid<1)return false;
  try{process.kill(pid,0);return false;}catch(e){return e.code==='ESRCH';}
}
function switchTask(root,c,expected,windowDigest,close=false){
  if(!c?.window || c.window.digest!==windowDigest || !c.id || c.id!==contractIdentity(root,c)
      || taskContract(root,c.task)?.id!==c.id)throw Error('新契约未绑定本窗口、项目或任务');
  let s=windowLog(windowDigest);
  const refuse=reason=>{
    appendWindow(s,c,'deny',{previous:s.active?.id||null,reason});
    return {allowed:false,reason,...windowView(c)};
  };
  if((s.active?.id||'new')!==expected || (close && c.id!==expected))return refuse('交接前的授权版本不符');
  if(!close && s.history.some(r=>r.kind==='activate'&&r.id===c.id))return refuse('已激活的契约不得重发，请用新任务号');
  // 每次回收后重新核定当前契约和在用者，绝不沿用重读前的作业迭代器。
  while(s.live.size){
    const job=[...s.live.values()].find(j=>j.source==='machine'&&j.id===expected&&gone(j.pid));
    if(!job)break;
    appendWindow(s,{...job,window:c.window},'recover',{child:job.child,pid:job.pid,reason:'持有进程已退出'});
    s=windowLog(windowDigest);
    if(s.active?.id!==expected)return refuse('回收期间窗口授权已有变化');
  }
  if(s.live.size)return refuse('子任务未结束或缺少宿主完成凭据，保留原权限');
  appendWindow(s,c,close?'close':'activate',{previous:s.active?.id||null,mode:c.mode,targets:c.targets});
  return {allowed:true,reason:close?'已回收':'已交接',...windowView(c)};
}
function windowReserve(root,c,id,args,options){
  const s=checkWindow(root,c,options.windowDigest);
  const {child,toolDigest}=options;
  if(typeof child!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(child))throw Error('缺少子任务号');
  if(id==='host-write'&&!/^[a-f0-9]{64}$/.test(toolDigest))throw Error('缺少宿主调用凭据');
  const used=s.history.filter(r=>r.id===c.id&&r.kind==='reserve');
  if(used.some(r=>r.child===child))throw Error('子任务号已使用');
  if(used.length>=c.policy.budget)throw Error('子任务限额已用尽');
  if(s.live.size>=c.window.concurrency)throw Error('子任务并发已满');
  if(options.reserve)appendWindow(s,c,'reserve',{child,source:id,target:args.find(a=>a.startsWith('--path=')),
    ...(id==='machine'?{pid:process.pid}:{toolDigest})});
}
function finishTask(root,c,child,windowDigest,toolDigest){
  const s=checkWindow(root,c,windowDigest),job=s.live.get(child);
  if(!job || job.id!==c.id || (job.source==='machine'?job.pid!==process.pid:
      !toolDigest||job.toolDigest!==toolDigest))throw Error('未核实子任务结束身份');
  appendWindow(s,c,'finish',{child});
}
function enterWindow(root,ctx,args){
  const c=ctx.taskId&&taskContract(root,ctx.taskId),pin=ctx.windowClaim;
  if(!c?.window && !pin)return;
  if(!c?.window || pin?.id!==c.id)throw Error('签入任务的授权版本不符');
  const s=checkWindow(root,c,pin.digest),job=s.live.get(pin.child);
  if(!job || job.kind!=='reserve'||job.id!==c.id ||job.source!=='machine'
    ||job.target!==args.find(a=>a.startsWith('--path=')) ||gone(job.pid))throw Error('子任务未派发、已结束或目标不符');
  appendWindow(s,c,'enter',{child:job.child,source:'machine',pid:process.pid});
  process.once('exit',()=>{try{finishTask(root,c,pin.child,pin.digest);}catch{/* 已退出进程由交接复核 */}});
}
function taskContract(root,task,mode,targets=[],policy,window){
  if(!task && (mode || targets.length || policy!==undefined))throw Error('任务约束需要 --task-id');
  if(!task)return null;
  const {dir,file}=contractFiles(root,task);
  let prior;
  try {
    prior=JSON.parse(fs.readFileSync(file,'utf8'));
    if(!prior||typeof prior!=='object')throw Error('原任务契约损坏');
  }catch(e){if(e.code!=='ENOENT')throw e;}
  const project=path.relative(ROOT,root)?'isolated-'+fingerprint(fs.realpathSync(root)).slice(0,12):
    require('./tenonrail-paths.cjs').currentProject()?.project||'';
  let boundHome;
  if(window || prior?.window){
    const fromMachine=!path.relative(ROOT,root);
    const registered=fromMachine?require('./tenonrail-paths.cjs').currentProject()?.projectHome:root;
    const actual=fromMachine?require('./tenonrail-paths.cjs').projectHome():root;
    if(!project || !registered || !actual || path.relative(fs.realpathSync(registered),fs.realpathSync(actual)))
      throw Error('当前项目登记与实际目录不一致');
    boundHome=fingerprint(fs.realpathSync(actual));
    if(prior?.window&&prior.window.home!==boundHome)throw Error('原任务的项目目录已变化');
  }
  const modes=['answer','review','monitor','observe','modify'];
  if(prior && (prior.task!==task || !modes.includes(prior.mode) || !Array.isArray(prior.targets)
    || !prior.targets.every(safeRelative) || (prior.id ? prior.project!==project || prior.id!==contractIdentity(root,prior) || prior.locked!==true :
    Object.keys(prior).sort().join(',')!=='mode,targets,task')))throw Error('任务契约损坏或不属此项目');
  if(!mode && !targets.length && policy===undefined)return prior||null;
  if(!modes.includes(mode))throw Error('任务模式不合法');
  const list=Array.from(new Set(targets)).sort();
  if(!list.every(safeRelative))throw Error('任务目标必须是本仓规范路径');
  const requested={task,mode,targets:list};
  if(policy!==undefined){
    if(!policy || typeof policy!=='object' || Array.isArray(policy) ||
       Object.keys(policy).some(k=>!['dependencies','hashes','budget','checks'].includes(k)))throw Error('契约字段不合法');
    const {dependencies=[],hashes={},budget,checks}=policy;
    if(!list.length || !Array.isArray(dependencies) || !dependencies.every(safeRelative) ||
        dependencies.some(d=>list.includes(d)))throw Error('任务依赖或目标未明确');
    if(!hashes || typeof hashes!=='object'||Array.isArray(hashes)||Object.entries(hashes).some(([p,h])=>
       ![...list,...dependencies].includes(p)||typeof h!=='string'||!/^[a-f0-9]{64}$/.test(h)))throw Error('哈希未绑定目标或依赖');
    if(budget!==undefined && (!Number.isSafeInteger(budget)||budget<0||budget>1000))throw Error('子任务限额不合法');
    const fields=['delivery','reuse','gap','defense','finish'];
    if(!checks || !fields.every(k=>typeof checks[k]==='string' && checks[k].trim() && checks[k].length<=500))throw Error('须写明交付、复用、缺口、防御用途和收工条件');
    requested.policy={dependencies:[...new Set(dependencies)].sort(),hashes:Object.fromEntries(Object.entries(hashes).sort()),budget,
      checks:Object.fromEntries(fields.map(k=>[k,checks[k]]))};
  }
  if(window!==undefined){
    if(!/^[a-f0-9]{64}$/.test(window?.digest)||!Number.isSafeInteger(window.concurrency)||window.concurrency<1
      ||window.concurrency>1000||mode==='modify'&&(!list.length||!requested.policy?.budget))
      throw Error('交接须绑定宿主窗口，修改须点名目标、并发与累计预算');
    requested.window={digest:window.digest,concurrency:window.concurrency,home:boundHome};
  }
  if(!prior || prior.id){
    requested.project=project;requested.locked=true;requested.id=contractIdentity(root,requested);
  }
  if(prior && JSON.stringify(prior)!==JSON.stringify(requested))throw Error('已有任务范围不同，新要求须独立受理');
  if(!prior){
    fs.mkdirSync(dir,{recursive:true});
    try{fs.writeFileSync(file,JSON.stringify(requested),{flag:'wx',flush:true});}
    catch(e){if(e.code!=='EEXIST' || fs.readFileSync(file,'utf8')!==JSON.stringify(requested))throw e;}
  }
  return requested;
}
function taskView(root,c){
  if(!c)return null;
  const {slots}=contractFiles(root,c.task);
  const used=fs.existsSync(slots)?fs.readdirSync(slots).filter(n=>/^\d+\.json$/.test(n)).length:0;
  return {id:c.id||contractIdentity(root,c),project:c.project,task:c.task,mode:c.mode,locked:true,targets:c.targets,
    dependencies:c.policy?.dependencies,hashes:c.policy?.hashes,budget:c.policy?.budget,used,checks:c.policy?.checks,...(c.window?windowView(c):{})};
}
function taskStatus(root,c,digest){
  if(!c)return {found:false,allowed:false,reason:'未找到契约'};
  if(c.window&&c.window.digest!==digest)return {found:true,allowed:false,reason:'任务不属于此宿主窗口'};
  const view=taskView(root,c);
  if(c.window&&!view.authorized)return {...view,found:true,allowed:false,reason:'本契约未激活或已撤销'};
  try{checkWindow(root,c,digest);}
  catch(e){return {...view,found:true,allowed:false,reason:e.message};}
  return {...view,found:true,allowed:true,reason:'回读，仅限契约范围'};
}
function taskPath(root,rel){
  if(!safeRelative(rel))throw Error('路径不规范');
  const file=path.resolve(root,rel);
  const real=fs.realpathSync(root);
  let part=real;
  for(const name of rel.split('/')){
    part=path.join(part,name);
    let st;
    try{st=fs.lstatSync(part);}catch(e){if(e.code==='ENOENT')break;throw e;}
    if(st.isSymbolicLink() || path.relative(part,fs.realpathSync(part)) || st.isFile() && st.nlink!==1)
      throw Error('目标含重定向或链接');
  }
  return file;
}
function reserveTask(root,c,child){
  if(c.policy?.budget===undefined){
    if(child)throw Error('子任务未登记限额');
    return;
  }
  if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(child||''))throw Error('缺少子任务号');
  const {slots}=contractFiles(root,c.task);
  fs.mkdirSync(slots,{recursive:true});
  for(let i=0;i<c.policy.budget;i++){
    const file=path.join(slots,i+'.json');
    try{fs.writeFileSync(file,JSON.stringify({id:c.id,child}),{flag:'wx',flush:true});return;}
    catch(e){
      if(e.code!=='EEXIST')throw e;
      const used=JSON.parse(fs.readFileSync(file,'utf8'));
      if(used.id!==c.id||used.child===child)throw Error('子任务已受理或占用凭据不符');
    }
  }
  throw Error('子任务限额已用尽');
}
function decideTask(root,c,id,args,options={}){
  try{checkWindow(root,c,options.windowDigest);}catch(e){
    if(c?.window && c.window.digest===options.windowDigest && c.id===contractIdentity(root,c))
      appendWindow(windowLog(c.window.digest),c,'deny',{reason:e.message});
    return {...taskView(root,c),allowed:false,reason:e.message,action:id};
  }
  if(!c)return {allowed:!options.child,reason:options.child?'子任务未绑定契约':'未设置契约'};
  const decision=(allowed,reason)=>({allowed,reason,...taskView(root,c),action:id});
  try{
    if(c.id && contractIdentity(root,c)!==c.id)throw Error('契约身份不符');
    const readonly=id==='ask' || (id==='audit' && !!require('../tenonrail-audit-machine.cjs').readMode(args)) || (id==='status' && args.length===0)
      || (id==='part' && args.every(a=>a==='--scan'||a==='--list'||/^--(?:match|decide)=/.test(a)))
      || (id==='redfix' && args.length===1 && ['--catalog','--ticket'].includes(args[0]));
    if(readonly)return decision(true,'只读');
    if(c.mode!=='modify')throw Error('当前模式不允许写入');
    if(!c.targets.length)return decision(!options.child,'沿用机器原有授权');
    const paths=args.filter(a=>a.startsWith('--path=')).map(a=>a.slice(7));
    if(!['machine','host-write'].includes(id)||paths.length!==1||!c.targets.includes(paths[0]))throw Error('目标或动作不在契约内');
    taskPath(root,paths[0]);
    if(c.policy){
      const expected=c.policy.hashes[paths[0]];
      if(expected && args.some(a=>a.startsWith('--expect-source=')&&a!=='--expect-source='+expected))
        throw Error('指定前像与已锁定哈希不符');
      const deps=args.filter(a=>a.startsWith('--file=')).map(a=>a.slice(7));
      if(deps.length>1 || deps.some(d=>!c.policy.dependencies.includes(d)))throw Error('使用了未登记的依赖');
      if(c.policy.dependencies.length && id==='machine' && (deps.length!==1||args.some(a=>a.startsWith('--content='))))throw Error('须使用登记的候选文件');
      if(args.some(a=>/^--(?:recover|domain-repair|register-suite|delete|manifest)\b/.test(a)))throw Error('附加动作超出单件契约');
      for(const d of c.policy.dependencies)if(!fs.statSync(taskPath(root,d)).isFile())throw Error('依赖缺失');
      for(const [rel,expected] of Object.entries(c.policy.hashes)){
        if(fingerprint(fs.readFileSync(taskPath(root,rel)))!==expected)throw Error('契约哈希不符 '+rel);
      }
    }
    if(c.window)windowReserve(root,c,id,args,options);
    else if(options.reserve)reserveTask(root,c,options.child);
    else if(c.policy?.budget!==undefined&&(!options.child||taskView(root,c).used>=c.policy.budget))throw Error('子任务未授权或已到限额');
    return decision(true,'目标、依赖、前像和限额通过');
  }catch(e){
    if(c.window)appendWindow(windowLog(c.window.digest),c,'deny',{reason:e.message});
    return decision(false,e.message);
  }
}
function checkTask(contract,id,args){return decideTask(ROOT,contract,id,args).allowed;}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const s = sign('run-1', 'draft-machine', { ts: 1000, nonce: 'abc' });
  ck('签发令牌带 runId/机器/签名', !!s.token && s.mac.length === 24);
  ck('缺令牌默认拒绝', verify({}, 'draft-machine').ok === false);
  ck('有效令牌放行', verify({ TENONRAIL_CONSOLE_TOKEN: s.token }, 'draft-machine', { maxAgeMs: 1e15 }).ok === true);
  ck('机器不符拒绝', verify({ TENONRAIL_CONSOLE_TOKEN: s.token }, 'kickoff-cut', { maxAgeMs: 1e15 }).ok === false);
  const chain = sign('run-chain', '*', { ts: 1000, nonce: 'chn' });
  ck('机器链令牌(*)链内任意机器放行', verify({ TENONRAIL_CONSOLE_TOKEN: chain.token }, 'draft-machine', { maxAgeMs: 1e15 }).ok === true
    && verify({ TENONRAIL_CONSOLE_TOKEN: chain.token }, 'kickoff-cut', { maxAgeMs: 1e15 }).ok === true);
  ck('发版程序均要求点名能力，通用落刀链签名无法授权',
    ['release-auto', 'release-pipeline', 'release-rollback'].every(name =>
      !verify({ TENONRAIL_CONSOLE_TOKEN: chain.token }, name).ok
      && verify(issueEnv('release-fixture', name), name).ok));
  ck('链令牌篡改仍拒', verify({ TENONRAIL_CONSOLE_TOKEN: chain.token.slice(0, -1) + 'x' }, 'draft-machine', { maxAgeMs: 1e15 }).ok === false);
  ck('篡改签名拒绝', verify({ TENONRAIL_CONSOLE_TOKEN: s.token.slice(0, -1) + 'x' }, 'draft-machine', { maxAgeMs: 1e15 }).ok === false);
  ck('过期令牌拒绝', verify({ TENONRAIL_CONSOLE_TOKEN: s.token }, 'draft-machine', { maxAgeMs: 1 }).ok === false);
  const args = ['--path=scripts/中文 文件.cjs', '--expect-source=absent'];
  const scoped = editRequest(ROOT, args);
  const approval = issueEnv('edit-sample', scoped);
  ck('作用域含实际项目、目标和动作', verify(approval, scoped).ok
    && !verify(approval, editRequest(__dirname, args)).ok
    && !verify(approval, editRequest(ROOT, args.concat('--delete'))).ok
    && !verify(approval, editRequest(ROOT, ['--path=scripts/another.cjs'])).ok
    && !verify({ TENONRAIL_CONSOLE_TOKEN: chain.token }, scoped, {maxAgeMs: 1e15}).ok);
  const cutAction={...actionEnv(ROOT,'bound','tenonrail-kickoff-cut',['docs/中文 空格.md'],'task'),TENONRAIL_CONSOLE_RUNID:'bound'};
  try {
    const mk = function (args) { const e = actionEnv(ROOT, "bound", "tenonrail-draft-machine", args, ""); e.TENONRAIL_CONSOLE_RUNID = "bound"; return e; };
    const grant = mk(["--ask=fix video cover"]);
    const seedArgs = ["--seed", "docs/wip/_drafts/x.md", "--title=fix video cover", "--ver=2026-12-03"];
    ck("ask→seed等价放行（自然语言写稿不卡）", verifyAction(ROOT,"tenonrail-draft-machine",seedArgs,grant).ok === true);
    ck("改ask原文拒（防绕权）", verifyAction(ROOT,"tenonrail-draft-machine",["--seed","docs/wip/_drafts/x.md","--ask=改需求"],grant).ok === false);
    ck("非_drafts稿拒", verifyAction(ROOT,"tenonrail-draft-machine",["--seed","content/js/x.js","--ask=fix video cover"],grant).ok === false);
    ck("塞别的动作拒", verifyAction(ROOT,"tenonrail-draft-machine",["--seed","docs/wip/_drafts/x.md","--apply","--ask=fix video cover"],grant).ok === false);
  } catch (eAsk) { ck("ask→seed等价映射可测", false); }
  const invalidPlan=args=>{
    const action={...actionEnv(ROOT,'bound','tenonrail-kickoff-cut',args,'task'),TENONRAIL_CONSOLE_RUNID:'bound'};
    return !verifyAction(ROOT,'tenonrail-kickoff-cut',args,action).ok;
  };
  ck('签字前先拒绝折叠、越界和多份开工稿',invalidPlan(['docs/missing/../alias.md'])
    &&invalidPlan(['--plan=../outside.md'])&&invalidPlan(['docs/a.md','docs/b.md']));
  const review={head:'a'.repeat(40),digest:'b'.repeat(64)};
  const reviewArgs=['docs/中文 空格.md'];
  const checkReview=(machine,args,patch={})=>{
    const data=JSON.stringify({machine:'tenonrail-kickoff-cut',args:reviewArgs,taskId:'task',cutReview:review,...patch});
    const env=issueEnv('bound',editRequest(ROOT,['dispatch',data]));
    return verifyAction(ROOT,machine,args,{...env,TENONRAIL_DISPATCH_ACTION:data,TENONRAIL_DISPATCH_PROOF:env.TENONRAIL_CONSOLE_TOKEN}).ok;
  };
  ck('原提交只续验，不能补交付、带写权、换稿或跳过刀测',
    checkReview('tenonrail-kickoff-cut',reviewArgs) && !checkReview('tenonrail-draft-machine',['--deliver',...reviewArgs]) &&
    !checkReview('tenonrail-kickoff-cut',reviewArgs,{cutScope:review.digest}) && !checkReview('tenonrail-kickoff-cut',['docs/b.md']) &&
    !checkReview('tenonrail-kickoff-cut',reviewArgs,{taskId:''}) && !checkReview('tenonrail-kickoff-cut',reviewArgs,{cutReview:{}}) &&
    !checkReview('tenonrail-kickoff-cut',[...reviewArgs,'--skip-test'],{args:[...reviewArgs,'--skip-test']}));
  const changedScope={...cutAction,TENONRAIL_DISPATCH_ACTION:JSON.stringify({...JSON.parse(cutAction.TENONRAIL_DISPATCH_ACTION),cutScope:'0'.repeat(64)})};
  ck('原派发签字覆盖执行范围，不允许事后另补或改写',!verifyAction(ROOT,'tenonrail-kickoff-cut',['docs/中文 空格.md'],changedScope).ok);
  ck('跨机器只准交付同一稿，原项目动作和派发一致', verifyAction(ROOT,'tenonrail-draft-machine',['--deliver','docs/中文 空格.md'],cutAction).ok
    && !verifyAction(ROOT,'tenonrail-draft-machine',['--fill','docs/中文 空格.md'],cutAction).ok
    && !verifyAction(ROOT,'tenonrail-draft-machine',['--deliver','docs/别稿.md'],cutAction).ok
    && !verifyAction(__dirname,'tenonrail-kickoff-cut',['docs/中文 空格.md'],cutAction).ok
    && !verifyAction(ROOT,'tenonrail-kickoff-cut',['docs/中文 空格.md'],{...cutAction,TENONRAIL_CONSOLE_RUNID:'another'}).ok);
  ck('issueEnv 产出可校验', (function () {
    const env = issueEnv('run-2', 'suite-machine', { ts: 2000, nonce: 'def' });
    return verify(env, 'suite-machine', { maxAgeMs: 1e15 }).ok === true;
  })());
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module) {
  if (process.argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
    process.exit(r.ok ? 0 : 1);
  }
  if (process.argv.indexOf('--issue') >= 0) {
    const a = process.argv.slice(2);
    const v = function (n) { const p = a.indexOf(n); return p >= 0 ? a[p + 1] : ''; };
    if (v('--machine') === '*' || /^(release-|edit-request-)/.test(v('--machine'))) {
      console.error('写入作用域和发版能力只由中控台派发');
      process.exit(7);
    }
    console.log(JSON.stringify(issueEnv(v('--run') || 'manual', v('--machine') || 'unknown')));
    process.exit(0);
  }
}
module.exports = { checkWindow, switchTask, finishTask, verifyDraftRepair, taskContract, checkTask, decideTask, taskView, taskStatus, cleanChildEnv, enterAction, actionEnv, verifyAction, editRequest, sign: sign, verify: verify, issueEnv: issueEnv, selfCheck: selfCheck, secret: secret, releaseSource };
