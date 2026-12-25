#!/usr/bin/env node
'use strict';
/**
 * 验红器（2026-11-29 主人令）：判定套件"真红/真绿/脚本坏"，产出结构化红因。
 *
 * 为什么需要它：2026-11-29 踩坑——用 `grep -c '^\[FAIL\]'` 数红，遇到把换行写成 \n 字面量的
 * 套件（de0992 等）FAIL 不在行首 ⇒ 漏判 ⇒ 把真红误报成"自愈"。验红这件固定动作不该靠手写命令。
 *
 * 唯一可信口径：**退出码**（0=绿，非0=红/坏）+ 完整 stdout 文本（含 \n 转义的 FAIL）。
 *
 * 用法：
 *   node scripts/tenonrail-red-verify.cjs <套件名> [<套件名>...]   逐个验，打印结构化结果
 *   node scripts/tenonrail-red-verify.cjs --all                    验 ci-subset 在册套件
 *   node scripts/tenonrail-red-verify.cjs --json <套件名>           机器消费的 JSON
 *   node scripts/tenonrail-red-verify.cjs --self-check              自检
 *   node scripts/tenonrail-red-verify.cjs --scope=framework         空项目下检查框架
 *   node scripts/tenonrail-red-verify.cjs --scope=installation      检查本地安装
 *   node scripts/tenonrail-red-verify.cjs --scope=project --project=<已接管项目>
 *   node scripts/tenonrail-red-verify.cjs --scope=combined --project=<已接管项目>
 *   分组可加 --json 或 --list。清单不算通过，分组不签发发布放行。
 * 退出码：0 全绿 / 3 有红（正常，等人修）/ 1 工具自身坏。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..');

// 测试继承项目根和冻结读面，不能继承派发者的产品任务与施工授权。
function suiteEnv(parent) {
  const env={...parent,TENONRAIL_EVOLVE_RERUN:'1'};
  for (const key of Object.keys(env)) {
    if (/^(?:SDY|TENONRAIL)_(?:CONSOLE_TOKEN|CONSOLE_RUNID|DISPATCH_ACTION|DISPATCH_PROOF|EDIT_REQUEST_TOKEN|TASK_ID)$/i.test(key)) delete env[key];
  }
  return env;
}

// 本地事故复现含独立进程和多个项目副本，完整运行实测超过两分钟。
function verificationBudget(suite,explicit) {
  if(explicit)return explicit;
  if(suite?.[1]==='local'){
    if(suite[2]==='red-lab')return 300000;
    if(suite[2]==='release-selfheal-verify')return require('./tenonrail-band-coldhot.cjs').releaseTrialBudgetMs || 120000;
  }
  return 120000;
}

function verify(name, timeoutMs, scopedEnv) {
  /* 路径解析：绝对路径直接用；以 / 或 docs/ 开头相对 ROOT；否则当套件名拼 regression/local/ */
  let file;
  let rel;
  if (path.isAbsolute(name)) {
    file = name;
    rel = path.relative(ROOT, file).replace(/\\/g, '/');
  } else if (/^(docs|scripts|regression)\//.test(name)) {
    file = path.join(ROOT, name);
    rel = name;
  } else {
    const id = String(name).replace(/\.cjs$/, '');
    // 已限定的名字不跨目录。历史裸名只在本地套件缺席时认同名锁。
    const lockOnly = /^[\w.-]+$/.test(id) && !fs.existsSync(path.join(ROOT,'regression/local',id+'.cjs'))
      && fs.existsSync(path.join(ROOT,'regression/locks',id+'.cjs'));
    rel = /^(local|locks)\//.test(id) ? id : (lockOnly ? 'locks/' : 'local/') + id;
    file = path.join(ROOT, 'regression', rel + '.cjs');
  }
  if (!fs.existsSync(file)) {
    return { name: rel, kind: 'missing', red: false, ok: false, fails: [], out: '套件文件不在盘：' + file };
  }
  const suite = /^regression\/(local|locks|remote)\/([\w.-]+)\.cjs$/.exec(
    path.relative(ROOT, file).replace(/\\/g, '/'));
  const args = suite
    ? [path.join(ROOT, 'regression', 'run.cjs'), suite[1] === 'remote' ? 'remote' : 'local',
      '--only=' + suite[1] + '/' + suite[2]]
    : [file];
  const release = suite && suite[1]==='local' && suite[2]==='release-selfheal-verify';
  const budget = verificationBudget(suite,timeoutMs);
  const startedAtMs=Date.now(), started = performance.now();
  let r;
  try {
    r = cp.spawnSync(process.execPath, args, {
      cwd: ROOT, encoding: 'utf8', timeout: budget, maxBuffer: 16 * 1024 * 1024,
      env: suite ? suiteEnv(scopedEnv || process.env) : {...process.env,TENONRAIL_EVOLVE_RERUN:'1'},
    });
  } catch (e) {
    r = { error:e, status:null };
  }
  return judgeRun(rel, suite, {...r,startedAtMs,timeoutMs:budget,durationMs:Math.round(performance.now()-started)}, release || !!scopedEnv);
}

function judgeRun(rel, suite, r, strictName = false) {
  const out = String(r.stdout || '');
  const err = String(r.stderr || '');
  /* 关键：把 \n 字面量当换行拆，再抓所有 [FAIL]——不依赖行首 */
  const flat = out.replace(/\\n/g, '\n') + '\n' + err.replace(/\\n/g, '\n');
  const fails = flat.split(/\r?\n/).map(function (l) { return l.trim(); })
    .filter(function (l) { return /^\[FAIL\]/.test(l); });
  const code = r.status;
  const terminal = out.split(/\r?\n/).filter(line => /^\[regression\] suite (?:OK|FAIL): /.test(line));
  // 并行任务还要核对套件身份，兼容运行器输出的本地裸名。
  const actual = terminal[0]?.replace(/^\[regression\] suite (?:OK|FAIL): /,'');
  const expected = Array.isArray(suite) ? suite[1]+'/'+suite[2] : rel;
  const matched = actual===expected || 'local/'+actual===expected;
  const witnessed = !suite || (terminal.length===1 && (!strictName ||
    (matched && (code!==0 || terminal[0].startsWith('[regression] suite OK: ')))));
  let kind;
  if (r.error || r.signal || code == null || !witnessed) {
    kind = 'broken';
    if (!witnessed) fails.push('[FAIL] 点名套件没有收到唯一可辨认的真实运行回执');
  } else if (code === 0) kind = fails.length ? 'green-with-fail-text' : 'green';
  else kind = 'red';
  const ok = kind === 'green' && (!suite || terminal[0].startsWith('[regression] suite OK: '));
  // 独立公开仓未接管任何产品时，明确报「产品根缺唯一接管项目」的产品套件不适用，不算红。
  // 公开仓不携带产品历史方案：产品套件先因缺 docs/历史方案 方案档 ENOENT 时，同样按无产品不适用，不记工程红。
  const productDocMissing = /ENOENT[^\n]*docs[\\/](?:历史方案[\\/])?[^\n]*实施方案\.md/.test(flat);
  const noProduct = !ok && (productDocMissing || /产品根缺唯一接管项目/.test(flat))
    && standalone(require('./lib/tenonrail-project-config.cjs'), process.env);
  // 此函数同时序列化给并行进程。只保留进程分类、数字和输出摘要，异常正文不入账。
  const errorCode = /^[A-Z][A-Z_0-9]{1,63}$/.test(r.error?.code) ? r.error.code : null;
  const signal = /^SIG[A-Z0-9]{1,20}$/.test(r.signal) ? r.signal : null;
  const outcome = errorCode==='ETIMEDOUT' || r.timedOut ? 'timeout'
    : r.error || r.signal || code==null ? 'interrupted'
    : !witnessed ? terminal.length ? 'invalid-receipt' : 'missing-receipt' : 'complete';
  const evidence = {exit:Number.isInteger(code)?code:null,signal,errorCode,outcome,
    startedAtMs:r.startedAtMs,timeoutMs:r.timeoutMs,durationMs:r.durationMs,terminalCount:terminal.length,
    outputDigest:require('node:crypto').createHash('sha256').update(JSON.stringify([out,err])).digest('hex')};
  return {
    name: rel, kind: noProduct ? 'green' : kind, red: noProduct ? false : !ok, ok: noProduct || ok, skipped: noProduct ? 'no-product' : undefined, process:evidence,
    exit: code, fails: noProduct ? [] : fails,
    /* 红因摘要：去掉 [FAIL] 前缀，取前 180 字 */
    causes: noProduct ? [] : fails.map(function (l) { return l.replace(/^\[FAIL\]\s*/, '').slice(0, 180); }),
    out: out.slice(0, 2000),
  };
}

// 直写者的首轮只并发已核对的独立本地用例。按预计耗时先起长项，结果仍按原序交接。
// 核对的是用例的隔离条件，摘要变化只退回逐个实跑。任何情况下都不缓存测试结果。
const ISOLATED = new Map([
  ['single-writer','8cd1f37a914ed4a837d5ea4d2b818d70496472d5dffe8072edac23d2731cad70'],
  ['audit-machine','1fb2e019b3f5e0d134364d2478292f6d9f47817cfbcc7af6ba79001c805d0d5f'],
  ['contract-registry','e0079e375364cf721dd5cf80fb901301ce0cdc02cb883358e590d4177cafe306'],
  ['preflight-blockers','0db045337c0fe7ab340cfbb014a9e36b2ebcf032c53cd119dd11995f13549b6a'],
  ['git-commit-gate','49df8e792d973a6cf31e5880e2ee0d7125256d20115a4e01559b44cf2cd8fee1'],
  ['stroke-discipline','9b6175ffdbb8a474533d226949c5d28abf3b1c13a004e8c7cea4d98439d4f14d'],
  ['near-gate-precommit','f62407355cdced343b3c72af120ea929842bb2758e59a80a1fa18720ae776d61'],
  ['quality-scan','fe7cb1fc7fb4aaf388c70c5fb1b72896d4326cde5a918e5c3f61b5b5933bc863'],
  ['prevention-audit','9fe12b35a9e7ccde93c17ad25cbdf5e697407c1d0e26ea848466ddff0372e68a'],
  ['docs-steward','46ab860024ecd36e95802caf64cd6dafd1dc1ac93f955c273252ebbcb931c71a'],
  ['ship-machine','7bd63fe77a3eb3b98df0b5a0ef1be6fbfe46097f923384d4c4186d4ac555ed07'],
  ['doc-consistency','0ee9482658793f5533aa46557df339371ce4e7a3d43d283c3cb6b50d75969e2c'],
  ['seam-tree-declaration','2350034bcd3f41fcb1db51ccee288e6ffcbc58e34ccb240ddf825faae5cfff16'],
  ['release-scope-rule','53153f513de66d7d3f60494ca12ca7f8637f61dfadcff13fafb732347668a996'],
  ['chain-red-record','78ee092f12a279663be6e06e35d1126b9db703062328d251f8d26c815a87389a'],
  ['retired-docs','4ec49685c54ffb356169730e55066722b5ad07cea7de76e642797c55dac92314'],
  ['inventory-hosts','dce80bd2605a8b35e02e5896620204172cd665507c0504eeedf6ea22e1c04954'],
  ['part-registry','cb5e05432b689e77a3dfe1cc54ef98390ffdead6527cc2cc43a09dc4b64296b0'],
  ['arch-parts-sync','c0b40dc5394158961e1c32ec1fbf5d1d0b099a41234c6d70d43d366b734b84fb'],
  ['part-auto-dispatch','668a04c9ab3f8d63a97982a4da01dc21d60fcaf4a00fac22556bf22f0d97c694'],
  ['docs-closure','0058e7061a4d838676c32933f5eea86af877a1bf57f607b32978615ad6bb644f'],
  ['derived-pen-guard','7d36807c996689bc4b5b8552a292e99697cf792ce810f9e00bb0cd300207cf4e'],
  ['tool-registry','74fa35e285cf9a78a22a130c203d2d023ef68a3e94479923ce61b310aa4310ae'],
]);

function isolated(name) {
  if (!ISOLATED.has(name)) return false;
  try {
    const file = path.join(ROOT,'regression/local',name+'.cjs');
    if (!fs.lstatSync(file).isFile()) return false;
    const source = fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
    return require('node:crypto').createHash('sha256').update(source).digest('hex') === ISOLATED.get(name);
  } catch { return false; }
}

function writerWidth() {
  try {
    const os = require('node:os');
    const width = Math.min(4, Math.floor(os.availableParallelism()/2), Math.floor(os.freemem()/2**30)-2);
    if (width < 2) return 1;
    // 运行账按行原子追加。若宿主另启可整本改写的跳过账，须保持串行。
    const retro = require('./tenonrail-plan-retro.cjs');
    const skip = retro.readJsonl(ROOT).find(row=>row?.key==='_跳过|live');
    return skip && !retro.ledgerShapeMiss(skip).length ? 1 : width;
  } catch { return 1; }
}

// 调度进程异步收齐各子进程的输出。每个用例独占进程和超时预算，互不共享模块状态。
async function runIsolated(jobs, width, judge) {
  const {execFile} = require('node:child_process');
  const rows = [];
  let cursor = 0;
  async function worker() {
    while (cursor < jobs.length) {
      const job = jobs[cursor++];
      rows[job.index] = await new Promise(resolve => {
        const startedAtMs=Date.now(), started = performance.now();
        // execFile 自身仍负责超时终止。区分本进程到期终止和外部信号、输出越界。
        let expired=false;
        const mark=setTimeout(()=>{ expired=true; },job.timeout);
        const child = execFile(process.execPath,job.args,{
          cwd:process.cwd(),windowsHide:true,encoding:'utf8',timeout:job.timeout,maxBuffer:16*1024*1024,
          env:{...process.env,TENONRAIL_EVOLVE_RERUN:'1'},
        }, (err,stdout,stderr)=>{
          clearTimeout(mark);
          const status = err ? err.code : 0;
          const error = err && (err.killed || err.signal || !Number.isInteger(status)) ? err : null;
          resolve(judge(job.rel,true,{stdout,stderr,status:error ? null : status,error,signal:err?.signal,
            timedOut:expired && err?.killed && err.signal==='SIGTERM' && status==null,
            startedAtMs,timeoutMs:job.timeout,durationMs:Math.round(performance.now()-started)},true));
        });
        child.stdin.end();
      });
    }
  }
  await Promise.all(Array.from({length:Math.min(width,jobs.length)},worker));
  return rows;
}

function checkBatch(names, width) {
  const rank = new Map([...ISOLATED.keys()].map((name,i)=>[name,i]));
  const jobs = names.map((name,index)=>({
    index,rel:'local/'+name,timeout:120000,
    args:[path.join(ROOT,'regression/run.cjs'),'local','--only=local/'+name],
  })).sort((a,b)=>rank.get(names[a.index])-rank.get(names[b.index]));
  return launchBatch(names, jobs, width);
}

function launchBatch(names, jobs, width) {
  const script = '('+runIsolated.toString()+')(JSON.parse(require("fs").readFileSync(0,"utf8")),'+
    width+','+judgeRun.toString()+').then(rows=>process.stdout.write(JSON.stringify(rows))).catch(e=>{console.error(e.message);process.exitCode=1;});';
  const started=performance.now(), timeoutMs=Math.ceil(jobs.length/width)*120000+10000;
  const r = cp.spawnSync(process.execPath,['-e',script],{
    cwd:ROOT,windowsHide:true,encoding:'utf8',input:JSON.stringify(jobs),env:suiteEnv(process.env),
    timeout:timeoutMs,maxBuffer:16*1024*1024,
  });
  return decodeBatch(names,{...r,timeoutMs,durationMs:Math.round(performance.now()-started)});
}

function decodeBatch(names,r) {
  try {
    if (r.error || r.signal || r.status!==0) throw Error(r.error?.message || '调度进程异常退出');
    const rows = JSON.parse(r.stdout);
    if (!Array.isArray(rows) || rows.length!==names.length || rows.some((row,i)=>
      row?.name!=='local/'+names[i] || typeof row.ok!=='boolean' || !Array.isArray(row.fails)
      || row.ok!==(row.kind==='green' && row.exit===0 && !row.fails.length))) {
      throw Error('回执缺失、错序或状态矛盾');
    }
    return rows;
  } catch (e) {
    // 批次回执异常只能定位到调度进程，不能归因给某一套。
    const process={...judgeRun('',true,r,true).process,scope:'batch',terminalCount:null};
    if (r.status===0 && !r.signal && !r.error) process.outcome='invalid-receipt';
    return names.map(name=>({name:'local/'+name,kind:'broken',red:true,ok:false,
      fails:['[FAIL] 并行复验未取齐可信回执'],out:'',process}));
  }
}

// 遇到未知用例先收齐前组，再单独运行。任何修复尝试都令其后的预取结果失效。
function verifyInOrder(names, consume, discard) {
  const width = names.length > 1 && names.some(name=>ISOLATED.has(name)) ? writerWidth() : 1;
  // 并发批次共享环境。空登记下需要独立临时项目的检查单独派发，写入凭据始终核验实际仓库。
  const fixture = new Set(names.filter(needsFrameworkFixture));
  return runOrdered(names,consume,width,n=>!fixture.has(n) && isolated(n),
    n=>fixture.has(n) ? withFixture(env=>verify(n,undefined,env)) : verify(n),checkBatch,discard);
}

function runOrdered(names,consume,width,eligible,one,batch,discard) {
  let repeated = 0;
  for (let i=0; i<names.length;) {
    let end=i;
    if (width>1) while (end<names.length && eligible(names[end])) end++;
    if (end-i<2) {
      consume(names[i],one(names[i]));
      i++;
      continue;
    }
    const start=i, rows=batch(names.slice(i,end),width);
    for (const row of rows) {
      const changed=consume(names[i++],row);
      if (changed==='invalidate') {
        // 已经启动的检查仍计入资源消耗，但旧结果不能参与修复后的判断。
        if(discard)for(let j=i;j<end;j++)discard(names[j],rows[j-start]);
        repeated+=end-i;
        break;
      }
    }
  }
  return repeated;
}

function allNames() {
  const sub = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'ci-subset.json'), 'utf8'));
  return (sub.incloud || []).slice();
}

// 项目验收和自动影响检查共用产品归属。显式点名仍可独立诊断原套件。
const FRAMEWORK = [
  'ship-snapshot', 'tenonrail-package', 'chain-red-record', 'release-scope-rule',
  'ship-machine', 'ship-quality-gate', 'suite-domain-ship', 'deploy-single-entry',
  'inventory-hosts', 'part-registry', 'red-prevention-guards', 'seam-census',
  'seam-tree-declaration', 'ship-rerun-local', 'sweep-machine', 'tool-registry', 'tenonrail-no-handwrite'
];
const INSTALLATION = ['ota-rollback', 'prevention-audit'];
const ANDROID_WEB = [
  'artifact-hash', 'ota-oss', 'audit-machine', 'near-gate-precommit', 'contract-registry',
  'emu-judge', 'qa-gate-peel', 'domain-fold', 'enter-close-www', 'hotupdate-guards',
  'iron-rules', 'listing-switch-gate', 'obs-desk', 'page-single-build', 'quality-scan',
  'release-channel', 'release-single-source', 'ship-ready', 'ship-spec-lock',
  'tenonrail-sab-bar', 'vip-pay-free-strip'
];

// 以下整套用例要求同一产品的渠道、播放器、源文件或依赖图。
// 已有完整发布契约的项目继续执行。其他项目只能逐项声明，不能因同名目录继承。
const PRODUCT_INPUTS = [
  'apk-oss-download','listing-resident','native-assets-seed','play-speed-exhaust','two-artifacts',
  'heart-anchor-fresh','heart-drift','s6-impact','accept-req-gate','stroke-discipline','version-lists-recursion'
];

// 这些用例只在读到对应改件时随项目复验，不是每次发版额外必跑的清单。
// 按真实产品依赖登记，不能仅凭 ship 标签、目录同名或历史失败记录排除框架检查。
const PROJECT_IMPACT = [
  // 源码、产品依赖图与原项目 Git 记录
  'bundle-deps','code-quality-arch','cut-hunk-apply','dep-scan','db-drill','debt-register',
  'dep-audit','dep-graph','domain-deps-home','domain-deps-messages','domain-deps-player',
  'domain-intra-cycle','knife-cost','known-defects','ledger-drift','module-readiness','supply-scan','write-guard',
  // 播放器、页面、原生应用及部署实物
  'a1-native-url','a12-profile-first','a13-immersive-cover','a14-lockscreen-skip','a2-standby-refresh',
  'a3-catch-migrate','a4-subtitle-cold','artifact-same-source','crash-fingerprint-ledger','crash-obs-split',
  'emu-golden-pause-dump','emu-golden-split-read','emu-golden-stable-cut','home-paint-resign',
  'lyrics-cues-pure','mini-play-icon-sync','n1-native-queue','n1-single-fallback','n1-single-trackid',
  'net-e2e','ota-matrix','random-page','synthetic-monitor','ui-matrix',
  // 上架专项读取真实的隐私页、支付页面、安卓应用及渠道，空项目无此验收合同。
  'listing-health','lyric-display-slim','lyric-release-flush','hot-path-pool',
  // 直接读取项目原生播放器、业务页、隐私接口及部署文件的用例。
  'halfhour-fault-repair','crash-log-infra','follow-read-privacy','library',
  'moments','native-page-arch','native-page-close','native-page-no-gap',
  'native-page-peel','notifications','ota-loaded-evidence','play-lock-end',
  'playlist-list-warm','room-once','scroll-hold-shape','search',
  'social-door','sync-offline','user-works','vip-pay',
  'work-comment-page','lyric-fork-close','player-native-perf','vue-page-gate',
  // 网页导出、三份镜像和用户列表的用例都需要真实网页、接口和应用资源。
  'content-export-html-heart','app-users','lazy-lists-moments','lazy-lists-profile',
  'mirror-sync','native-splash-heart','web-js-bundle',
  // 这些页面、原生插件、API、歌词及跨仓协议依赖已登记应用的实物。
  'chazuo-boot-merge','content-js-cfg-boot-js-d838a-heart','cover-instant','cross-repo-contract',
  'discover-square','home-recommend-srt','n2-route-batch9','n2-route-batch9b','n2-route-batch9c',
  'n2-route-batch9d','native-boot-threads','native-page-feel','player-skin-store',
  'poetry-lyric-break','security-proxy-cors',
  // 原生页、播放器进场、目录与推荐条依赖应用 content 下的真实脚本。
  'native-page-refine','repair-dan-20260923','native-page-home','near48-fault-repair',
  // 产品 API 的逐批迁移验收
  'api-route-boot','n2-route-batch2-3','n2-route-batch4','n2-route-batch4-3','n2-route-batch4-3b',
  'n2-route-batch5','n2-route-batch6','n2-route-batch6b','n2-route-batch7','n2-route-batch7b',
  'n2-route-batch8','n2-route-batch8b','n2-route-batch8c'
];
const PRODUCT_POLICY = Object.freeze([...ANDROID_WEB,...PRODUCT_INPUTS,...PROJECT_IMPACT]);

function projectSuites(entry, automatic = false) {
  // 旧项目用已登记的整套发布契约识别，不按项目名、默认项目或单个目录猜测。
  const has = (values, ...keys) => Array.isArray(values) && keys.every(k=>values.includes(k));
  const android = has(entry.productDirs,'mobile','content','includes','api','pay');
  const legacy = android && has(entry.workflows,'release-preflight') &&
    has(entry.releaseFiles,'mobile/android/app/build.gradle','scripts/content-export-html.cjs','scripts/tenonrail-repair-table.cjs');
  const config = entry.acceptance;
  if (config !== undefined && (!config || typeof config !== 'object' || Array.isArray(config)
    || Object.keys(config).some(k=>!['profile','suites'].includes(k)))) throw Error('acceptance 只接受 profile、suites');
  if (config?.profile !== undefined && (config.profile!=='android-web' || !android))
    throw Error('项目验收类型未知或与产品目录不符');
  const core = legacy ? ANDROID_WEB.concat(PRODUCT_INPUTS) : config?.profile==='android-web' ? ANDROID_WEB : [];
  const extra = config?.suites === undefined ? [] : config.suites;
  if (!Array.isArray(extra) || extra.some(n=>typeof n!=='string' || !/^[\w][\w-]*$/.test(n)))
    throw Error('acceptance.suites 须逐个登记本地套件的裸名');
  if (automatic && !core.length && config === undefined) return [];
  if (!core.length && !extra.length) throw Error('没有适用的项目验收规则，须在接管登记中配置 acceptance');
  // 旧配置已主动登记的新必验项只跑一次。登记自身重复仍须拒绝。
  if (new Set(extra).size !== extra.length) throw Error('项目验收重复登记');
  const names = core.concat(extra.filter(n=>!legacy || !PRODUCT_INPUTS.includes(n)));
  if (new Set(names).size!==names.length || names.some(n=>FRAMEWORK.includes(n) || INSTALLATION.includes(n)))
    throw Error('项目验收重复或混入框架、安装检查');
  if (extra.length) {
    const registered = new Set(allNames());
    const rail = JSON.parse(fs.readFileSync(path.join(ROOT,'regression/manifests/ship-rail.json'),'utf8')).rail;
    if (extra.some(n=>!registered.has('regression/local/'+n+'.cjs') ||
        ((PRODUCT_INPUTS.includes(n) || PROJECT_IMPACT.includes(n)) ? !['ship','machine'].includes(rail[n] || rail['local/'+n]) : rail[n]!=='ship')))
      throw Error('扩展项目验收只接受在册的产品输入检查或 ship 轨本地套件');
  }
  return automatic && legacy ? [...new Set(names.concat(PROJECT_IMPACT))] : names;
}

// 只在确实命中产品输入时查登记。空登记与损坏、错目标、多项目歧义须区分。
function standalone(cfg, env) {
  const book = cfg.registry();
  return !env.TENONRAIL_PROJECT && !env.TENONRAIL_PROJECT_HOME && !book.defaultProject &&
    book.projects.every(row=>row?.takenOver===false);
}

function needsFrameworkFixture(name) {
  return name!=='tenonrail-no-handwrite' && name!=='part-registry' && (FRAMEWORK.includes(name) || INSTALLATION.includes(name) || name==='emu-preflight')
    && !process.env.TENONRAIL_SHIP_READ_ROOT && !process.env.TENONRAIL_CLEAN_VERIFY_ROOT
    && standalone(require('./lib/tenonrail-project-config.cjs'),process.env);
}

function verifyAutomatic(name) {
  return needsFrameworkFixture(name) ? withFixture(env=>verify(name,undefined,env)) : verify(name);
}

function applicableProductInputs(cfg = require('./lib/tenonrail-project-config.cjs'), env = process.env) {
  if (standalone(cfg,env)) return new Set();
  const entry = cfg.project(env.TENONRAIL_PROJECT);
  if (env.TENONRAIL_PROJECT_HOME && (!path.isAbsolute(env.TENONRAIL_PROJECT_HOME) ||
      cfg.projectAtRoot(env.TENONRAIL_PROJECT_HOME)?.project !== entry.project))
    throw Error('自动选验的项目根与登记不符');
  return new Set(projectSuites(entry, true));
}

function gitHead(dir) {
  const {gitAt} = require('./lib/tenonrail-project-git.cjs');
  const result = gitAt(dir,['rev-parse','--show-toplevel','HEAD']);
  const [top,head] = result.stdout?.trim().split(/\r?\n/) || [];
  if (result.status!==0 || !/^[a-f0-9]{40,64}$/.test(head) ||
    path.relative(fs.realpathSync.native(top),fs.realpathSync.native(dir))) throw Error('查不到此根目录自己的 Git 提交');
  return head;
}

function projectPlan(id) {
  if (!id) throw Error('项目验收必须用 --project= 点名已接管项目');
  const cfg = require('./lib/tenonrail-project-config.cjs');
  const entry = cfg.project(id);
  const home = entry.projectHome;
  if (cfg.projectAtRoot(home)?.project!==entry.project ||
    !path.relative(fs.realpathSync.native(ROOT),fs.realpathSync.native(home)))
    throw Error('产品根未唯一登记或与机器根相同');
  const names = projectSuites(entry);
  const env = {...process.env,TENONRAIL_PROJECT:entry.project,TENONRAIL_PROJECTS_FILE:path.resolve(cfg.registryFile())};
  if (env.TENONRAIL_PROJECT_HOME && (!path.isAbsolute(env.TENONRAIL_PROJECT_HOME) ||
    cfg.projectAtRoot(env.TENONRAIL_PROJECT_HOME)?.project!==entry.project)) throw Error('环境指定的产品根与接管登记不一致');
  const machine = gitHead(ROOT);
  let product = gitHead(home);
  const frozen = [env.TENONRAIL_SHIP_READ_ROOT,env.TENONRAIL_CLEAN_VERIFY_ROOT].filter(Boolean);
  if (frozen.length) {
    const expected = env.TENONRAIL_SHIP_READ_ROOT ? env.TENONRAIL_SHIP_READ_HEAD : env.TENONRAIL_CLEAN_VERIFY_HEAD;
    product = env.TENONRAIL_SHIP_READ_ROOT ? env.TENONRAIL_SHIP_READ_PRODUCT_HEAD : env.TENONRAIL_CLEAN_VERIFY_PRODUCT_HEAD;
    const {gitAt} = require('./lib/tenonrail-project-git.cjs');
    if (frozen.length!==1 || !path.isAbsolute(frozen[0]) ||
      path.relative(fs.realpathSync.native(frozen[0]),fs.realpathSync.native(ROOT)) || expected!==machine ||
      !/^[a-f0-9]{40}$/.test(product) || gitAt(home,['cat-file','-e',product+'^{commit}']).status!==0)
      throw Error('冻结读面与当前机器、登记产品提交不一致');
  }
  return {names,env,identity:{project:entry.project,machine,product,frozen:!!frozen.length}};
}

function parseScope(argv) {
  const scope = argv.filter(a=>a.startsWith('--scope='));
  const project = argv.filter(a=>a.startsWith('--project='));
  const name = scope[0]?.slice(8);
  const id = project[0]?.slice(10).trim();
  if (scope.length!==1 || !['framework','installation','project','combined'].includes(name) ||
    project.length>1 || (project.length && (!id || !['project','combined'].includes(name))) ||
    new Set(argv).size!==argv.length || argv.some(a=>![...scope,...project,'--list','--json'].includes(a)))
    throw Error('用法：--scope=framework|installation|project|combined [--project=项目] [--list] [--json]，不能与点名、全量或自检混用');
  return {name,id,list:argv.includes('--list')};
}

// 部分规则会向项目配置处询问根目录。框架检查只提供空 Git 项目，不借用户的产品、凭据或历史。
function withFixture(run) {
  const {gitAt,gitTargetEnv} = require('./lib/tenonrail-project-git.cjs');
  const temp = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'rail-framework-'));
  try {
    const home = path.join(temp,'project');
    fs.mkdirSync(home);
    if (gitAt(home,['init','-q']).status!==0) throw Error('无法初始化框架自检用的空项目');
    const file = path.join(temp,'registry.json');
    const sample = {project:'sample',productName:'示例项目',projectHome:home,takenOver:true,
      productDirs:['src'],paths:{webRoot:'.'},server:{host:'sample.invalid',webBase:'/sample',verifyBase:'https://sample.invalid/sample'},
      oss:{endpoint:'oss.invalid'},workflows:['draft-preview','cut-readiness']};
    fs.writeFileSync(file,JSON.stringify({projects:[sample]}));
    const env = gitTargetEnv();
    for (const k of Object.keys(env)) {
      if (/^(?:SDY|TENONRAIL)_(PROJECT|ARCHON_HOME|SHIP_READ_|CLEAN_)/i.test(k)) delete env[k];
    }
    return run({...env,TENONRAIL_PROJECT:sample.project,TENONRAIL_PROJECTS_FILE:file});
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
}

function scopedReport(options) {
  const {name,id,list} = options;
  const report = {scope:name,mode:list?'list':'run',releaseDecision:'not-evaluated',groups:[]};
  const redact = text=>require('./lib/tenonrail-redact.cjs').redactEvidence(text).slice(0,320);
  function group(scope,names,env,identity) {
    const rows = [];
    const result = {scope,identity,names,rows};
    report.groups.push(result);
    if (list) return;
    for (const suite of names) {
      // 必须来自本地套件，不让同名锁代跑。冻结树的写入检查保留真实快照环境。
      const frozenProof = suite==='tenonrail-no-handwrite' &&
        (process.env.TENONRAIL_CLEAN_VERIFY_ROOT || process.env.TENONRAIL_SHIP_READ_ROOT);
      const r = verify('local/'+suite,undefined,frozenProof ? process.env : env);
      const reason = r.fails?.[0] || r.process?.outcome || r.kind;
      rows.push({name:r.name,ok:r.ok,kind:r.kind,exit:r.exit,process:r.process,
        reason:r.ok ? undefined : redact(reason)});
    }
    if (identity) {
      const current = projectPlan(id);
      if (JSON.stringify(identity)!==JSON.stringify(current.identity) || names.join()!==current.names.join())
        throw Error('验收期间项目登记或提交发生变化，请重新验收');
    }
    result.passed = rows.filter(r=>r.ok).length;
    result.unverified = rows.filter(r=>['missing','broken'].includes(r.kind)).length;
    result.failed = names.length-result.passed-result.unverified;
    result.ok = result.passed===names.length && names.length>0;
  }
  for (const scope of name==='combined' ? ['framework','installation','project'] : [name]) {
    const start = report.groups.length;
    try {
      if (scope==='project') {
        const {names,env,identity} = projectPlan(id);
        group(scope,names,env,identity);
      } else {
        const names = scope==='framework' ? FRAMEWORK : INSTALLATION;
        if (list) group(scope,names);
        else withFixture(env=>group(scope,names,env));
      }
    } catch (e) {
      const row = report.groups[start] || (report.groups[start]={scope});
      row.ok = false;
      row.blocked = redact(e.message);
    }
  }
  const blocked = report.groups.some(g=>g.blocked);
  report.status = blocked ? 'blocked' : list ? 'planned' : report.groups.every(g=>g.ok) ? 'passed' : 'failed';
  report.ok = report.status==='passed';
  return report;
}

function scopedMain(argv) {
  const json = argv.includes('--json');
  let report;
  try { report = scopedReport(parseScope(argv)); }
  catch (e) {
    if (json) console.log(JSON.stringify({ok:false,status:'invalid',error:e.message}));
    else console.error(e.message);
    return 2;
  }
  if (json) console.log(JSON.stringify(report,null,2));
  else {
    for (const g of report.groups) {
      console.log('['+g.scope+'] '+(g.blocked ? '未验收，'+g.blocked : report.mode==='list'
        ? '计划检查 '+g.names.join(', ') : '通过 '+g.passed+'/'+g.names.length+'，失败 '+g.failed+'，未验 '+g.unverified));
      for (const row of g.rows || []) if (!row.ok) console.log('  '+row.name+' ['+row.kind+'] '+row.reason);
    }
    console.log('本次只报告所选范围，未作发布放行判定。');
  }
  return report.ok || report.status==='planned' ? 0 : 3;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length===1 && argv[0]==='--help') {
    console.log([
      'node scripts/tenonrail-red-verify.cjs <套件名>... | --all | --self-check | --scope=范围 [--project=项目] [--json] [--list]',
      'framework 在临时空项目中检查框架，installation 检查当前仓的提交钩子与回滚目录规则。',
      'project 点名已接管的 Git 项目。combined 同时报告三组，任何一组失败或未验收都退出 3。',
      '原 Android 与网页发布契约保留全部检查。其他项目在登记条目中配置 acceptance.suites，',
      '填写在册产品输入检查或 ship 轨本地套件的裸名数组。可用 acceptance.profile=android-web 选用完整专用规则。',
      '--list 仅列清单。分组不替代全量、连带复验或发布放行。'
    ].join('\n'));
    return;
  }
  if (argv.some(a=>/^--(?:scope|project|list)(?:=|$)/.test(a))) process.exit(scopedMain(argv));
  if (argv.indexOf('--self-check') >= 0) {
    const checks = [];
    function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
    /* 夹具：写一个把 \n 当字面量、FAIL 不在行首的假套件——旧 grep 法会漏判，验红器必须抓到 */
    /* 2026-12-08 册外修绿：docs/wip 是受锁稿面（ACL 拒写），自检夹具改放 .sdy 临时目录。 */
    const tmp = path.join(ROOT, '.tenonrail', 'selftest-tmp');
    try { fs.mkdirSync(tmp, { recursive: true }); } catch (e) {}
    const parent={TENONRAIL_PROJECT:'p',TENONRAIL_SHIP_READ_ROOT:'frozen',TENONRAIL_TASK_ID:'original',TENONRAIL_DISPATCH_ACTION:'reserved',TENONRAIL_CONSOLE_TOKEN:'parent'};
    const child=suiteEnv(parent);
    ck('复验保留项目及冻结面，不继承真实任务和令牌，也不改父进程',child.TENONRAIL_PROJECT==='p'&&child.TENONRAIL_SHIP_READ_ROOT==='frozen'
      && !child.TENONRAIL_TASK_ID&&!child.TENONRAIL_DISPATCH_ACTION&&!child.TENONRAIL_CONSOLE_TOKEN&&parent.TENONRAIL_TASK_ID==='original');
    ck('旧、新宿主任务均不传入复验', Object.keys(suiteEnv({['SDY'+'_TASK_ID']:'old',TENONRAIL_TASK_ID:'new'}))
      .every(k=>!k.endsWith('_TASK_ID')));
    const fake = path.join(tmp, 'redverify-probe.cjs');
    /* 用 String.fromCharCode(92) 构造 \n 字面量，避免多层转义歧义：FAIL 不在行首 */
    const bs = String.fromCharCode(92);
    fs.writeFileSync(fake, "console.log('[OK] a" + bs + "n[FAIL] 真红被抓到');process.exit(1);" + bs + "n");
    const r = verify(fake);
    ck('验红器抓到 \\n 字面量里的 FAIL（旧行首 grep 会漏）', r.red === true && r.fails.some(function (f) { return /真红被抓到/.test(f); }));
    try { fs.unlinkSync(fake); } catch (e) {}
    /* 2026-12-08 册外修绿：原用 writing-machine 真套件判绿，机器仓没有产品面时它必 missing；
       改用自建绿探针，判定对象仍是「退出码 0 且无 FAIL」。 */
    const greenFake = path.join(tmp, 'redverify-green-probe.cjs');
    fs.writeFileSync(greenFake, "console.log('[OK] 绿探针');process.exit(0);\n");
    const green = verify(greenFake);
    fs.writeFileSync(greenFake, "console.log('[FAIL] 退出为零也不得签绿');process.exit(0);" );
    const conflict = verify(greenFake);
    ck('退出零但明确报告失败不算绿', conflict.kind==='green-with-fail-text' && !conflict.ok && conflict.red);
    try { fs.unlinkSync(greenFake); } catch (e) {}
    ck('绿套件判绿', green.ok && green.kind === 'green');
    const lab=['','local','red-lab'];
    ck('本地事故复现单项延时，不覆盖显式限时或其他套件',
      verificationBudget(lab)===300000 && verificationBudget(lab,23)===23 &&
      verificationBudget(['','locks','red-lab'])===120000 &&
      verificationBudget(['','local','red-lab-other'])===120000 && verificationBudget(null)===120000);
    const missing = verify('__no_such_suite__');
    ck('缺套件报 missing 不算红', missing.kind === 'missing' && missing.red === false);
    const names=['late','quick','other','repeated','timeout','conflict','failed','empty'];
    const probes=[
      "setImmediate(()=>console.log('[regression] suite OK: local/late'))",
      "console.log('[regression] suite OK: quick')",
      "console.log('[regression] suite OK: local/quick')",
      "console.log('[regression] suite OK: repeated');console.log('[regression] suite OK: repeated')",
      "setInterval(()=>{},10000)",
      "console.log('[regression] suite OK: conflict');console.error('[FAIL] hidden')",
      "console.log('[regression] suite FAIL: failed');process.exitCode=3",
      "process.exitCode=0",
    ];
    const jobs=names.map((name,index)=>({rel:'local/'+name,index,args:['-e',probes[index]],timeout:name==='timeout'?250:10000}));
    const rows=launchBatch(names,jobs.reverse(),2);
    ck('异序调度与裸名回执按原点名顺序核对',rows[0].ok && rows[1].ok && rows[0].name==='local/late');
    ck('错名、重复、超时、缺终态均未验', [2,3,4,7].every(i=>rows[i].kind==='broken' && !rows[i].ok));
    ck('超时、终态缺失与重复分别留证',rows[4].process?.outcome==='timeout' && rows[4].process.timeoutMs===250
      && rows[7].process?.outcome==='missing-receipt' && rows[3].process?.outcome==='invalid-receipt');
    ck('零退出含失败文本和真实失败均保留',rows[5].kind==='green-with-fail-text' && !rows[5].ok
      && rows[6].kind==='red' && rows[6].exit===3);
    const invalid=[rows.slice(1),[rows[1],rows[0],...rows.slice(2)], [{...rows[0],exit:1},...rows.slice(1)]];
    ck('整批回执缺项、串序、状态矛盾均拒绝',
      invalid.every(sample=>decodeBatch(names,{status:0,stdout:JSON.stringify(sample)}).every(row=>!row.ok)));
    ck('串行和并行的每项检查都有实际启动时间和用时，调度故障不冒充单项',
      [green,...rows].every(row=>Number.isSafeInteger(row.process.startedAtMs) && row.process.durationMs>=0)
      && decodeBatch(names,{status:1})[0].process.scope==='batch');
    const ops=[], observed=[], discarded=[];
    let revision=1;
    const repeated=runOrdered(['a','b','c','serial','d','e'],(name,row)=>{
      observed.push(name+row);
      if (name==='a') { revision++; return 'invalidate'; }
    },3,name=>name!=='serial',name=>{ops.push(name);return revision;},
    group=>{ops.push(group.join(''));return group.map(()=>revision);},(name,row)=>discarded.push(name+row));
    ck('修复前预取的失效检查单列，保留原结果',discarded.join()==='b1,c1');
    ck('修复后丢弃旧结果并重验剩余项，未知用例前后互不并发',repeated===2
      && ops.join()==='abc,bc,serial,de' && observed.join()==='a1,b2,c2,serial2,d2,e2');
    ck('最终写入凭据及未登记项保持单独运行',!isolated('tenonrail-no-handwrite') && !isolated('unreviewed'));
    const all = [...FRAMEWORK,...INSTALLATION,...PRODUCT_POLICY];
    const rejects = fn=>{try { fn();return false; } catch { return true; }};
    ck('发布链分组互斥，三组原检查均在本地',FRAMEWORK.length===17 && INSTALLATION.length===2 &&
      ANDROID_WEB.length===21 && PRODUCT_INPUTS.length===11 && new Set(all).size===all.length && all.every(n=>
        fs.existsSync(path.join(ROOT,'regression/local',n+'.cjs'))));
    ck('范围不能混入全量、点名套件、错拼或重复参数',[
      ['--all'],['--self-check'],['--project=x'],['tool-registry'],['--scope=project'],['--json','--json']
    ].every(rest=>rejects(()=>parseScope(['--scope=framework',...rest]))) &&
      rejects(()=>parseScope(['--scope=other'])));
    const sample={productDirs:['mobile','content','includes','api','pay']};
    const legacy={...sample,workflows:['release-preflight'],
      releaseFiles:['mobile/android/app/build.gradle','scripts/content-export-html.cjs','scripts/tenonrail-repair-table.cjs']};
    ck('相同目录不足以选中专用套件，旧发布契约保留全部硬检查',rejects(()=>projectSuites(sample)) &&
      projectSuites({...legacy,acceptance:{suites:[]}}).join()===ANDROID_WEB.concat(PRODUCT_INPUTS).join() &&
      projectSuites({...sample,acceptance:{profile:'android-web'}}).join()===ANDROID_WEB.join());
    const runner = fs.readFileSync(path.join(ROOT,'regression/run.cjs'),'utf8');
    ck('项目改件检查与发版必验分开，局部登记只启用指定检查，文档和单测保留',
      projectSuites(legacy,true).join()===PRODUCT_POLICY.join() &&
      projectSuites({...sample,acceptance:{suites:['a1-native-url']}},true).join()==='a1-native-url' &&
      PROJECT_IMPACT.every(n=>runner.includes("require('./local/"+n+".cjs')")) &&
      ['native-page-refine','repair-dan-20260923','native-page-home','near48-fault-repair'].every(n=>PROJECT_IMPACT.includes(n)) &&
      ['assert-contract-sync','docs-closure','cut-guard','unit-tests'].every(n=>!PRODUCT_POLICY.includes(n)));
    const opted = {...sample,acceptance:{suites:['apk-oss-download']}};
    const noOwner = {registry:()=>({projects:[]}),project:()=>{throw Error('项目不可选');}};
    ck('自动影响检查区分空登记、停用、无关项目及错误点名',
      applicableProductInputs(noOwner,{}).size===0 &&
      applicableProductInputs({...noOwner,registry:()=>({projects:[{takenOver:false}]})},{}).size===0 &&
      projectSuites(sample,true).length===0 && rejects(()=>applicableProductInputs(noOwner,{TENONRAIL_PROJECT:'missing'})));
    ck('明确选择一个渠道不会带入其他产品用例，原项目既有登记不重复执行',
      projectSuites(opted).join()==='apk-oss-download' &&
      projectSuites({...legacy,acceptance:opted.acceptance}).length===ANDROID_WEB.length+PRODUCT_INPUTS.length &&
      rejects(()=>projectSuites({...legacy,acceptance:{suites:['apk-oss-download','apk-oss-download']}})));
    ck('拒绝空验收、框架代验、路径注入和重复登记',[
      {suites:[]},{suites:[FRAMEWORK[0]]},{suites:[INSTALLATION[0]]},{suites:['../outside']},
      {suites:['unknown-acceptance']},{suites:['x','x']},{profile:'other'}
    ].every(acceptance=>rejects(()=>projectSuites({...sample,acceptance}))));
    const plan = scopedReport(parseScope(['--scope=framework','--list']));
    const blocked = scopedReport(parseScope(['--scope=combined','--list']));
    ck('列清单不签绿，未点名项目明确阻断合验',!plan.ok && plan.status==='planned' &&
      plan.groups[0].rows.length===0 && !blocked.ok && blocked.groups.length===3 &&
      blocked.status==='blocked' && !!blocked.groups[2].blocked);
    ck('点名运行只有本套件唯一成功回执可通过',
      !judgeRun('local/x',['','local','x'],{status:0,stdout:'[regression] suite OK: y'},true).ok);
    const lines = checks.map(function (c) { return (c.ok ? '[OK] ' : '[FAIL] ') + c.name; });
    console.log(lines.join('\n'));
    process.exit(checks.every(function (c) { return c.ok; }) ? 0 : 1);
  }
  const asJson = argv.indexOf('--json') >= 0;
  let names = argv.filter(function (a) { return a !== '--json'; });
  if (argv.indexOf('--all') >= 0) names = allNames();
  if (!names.length) {
    console.error('用法：node scripts/tenonrail-red-verify.cjs <套件名>... | --all | --self-check | --scope=framework|installation|project|combined [--project=项目] [--list] [--json]');
    process.exit(2);
  }
  const results = names.map(function (n) { return verify(n); });
  if (asJson) { console.log(JSON.stringify(results, null, 2)); }
  else {
    results.forEach(function (r) {
      console.log('[' + (r.ok ? '绿' : r.kind === 'missing' || r.kind === 'broken' ? '未验' : '红') + '] ' + r.name
        + ' exit=' + r.exit + ' fails=' + r.fails.length);
      (r.causes || []).slice(0, 3).forEach(function (c) { console.log('    ' + c); });
    });
  }
  process.exit(results.some(function (r) { return r.ok !== true; }) ? 3 : 0);
}

module.exports = { verify: verify, verifyInOrder, allNames: allNames, applicableProductInputs, verifyAutomatic, productInputs: PRODUCT_POLICY };
if (require.main === module) main();
