#!/usr/bin/env node
'use strict';
/**
 * 发版窗只读快照（2026-11-21 · 第三段）
 *
 * 病：全量 clean 已在 worktree 里跑，但 qa_local 仍读主工作树 ⇒ 旁路改 scripts/regression
 *     会触发并发污染／假红，HEAD 漂移还会拦续跑。
 *
 * 法：链起跑时 git worktree --detach @startHead，回归读 TENONRAIL_SHIP_READ_ROOT；
 *     主树照常 commit／修机器；产物与帐写回主树。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');
const crypto = require('crypto');

const ENV_READ = 'TENONRAIL_SHIP_READ_ROOT';
const ENV_ISO = 'TENONRAIL_SHIP_SNAPSHOT_ISO';
const ENV_HEAD = 'TENONRAIL_SHIP_READ_HEAD';
const ENV_PRODUCT_HEAD = 'TENONRAIL_SHIP_READ_PRODUCT_HEAD';
const ENV_GENERATED = 'TENONRAIL_SHIP_READ_GENERATED_SHA';
const GENERATED_REL = '.build/ship-snapshot-generated.json';

function runGit(root, args) {
  return cp.spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
    windowsHide:true,env:require('./tenonrail-project-git.cjs').gitTargetEnv() });
}

function worktreesBase(liveRoot) {
  const env = String(process.env.TENONRAIL_SHIP_WORKTREES || '').trim();
  if (env) return path.resolve(env);
  const drive = path.parse(liveRoot).root || 'G:\\';
  return path.join(drive, 'tenonrail-worktrees', '_ship-read');
}

/* 快照树是 git worktree：只含 HEAD 的已跟踪件。打包要用的**主机依赖**（gitignore 的）
   必须链/拷进去，否则 gradle 没签名、没 SDK 路径。 */
const HOST_FILES = [
  path.join('mobile', 'android', 'local.properties'),
  path.join('mobile', 'android', 'signing.properties'),
];

function linkOneFile(liveRoot, wt, rel) {
  const src = path.join(liveRoot, rel);
  const dest = path.join(wt, rel);
  if (!fs.existsSync(src) || fs.existsSync(dest)) return false;
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
    return true;
  } catch (e) {
    return false;
  }
}

/* signing.properties 里的 storeFile 是相对 app/ 的路径；把 keystore 也带进快照树。 */
function ownedRelative(root, file) {
  const base=fs.realpathSync(root);
  const resolved=fs.realpathSync(file);
  const rel=path.relative(base,resolved);
  if (!rel || path.isAbsolute(rel) || rel==='..' || rel.startsWith('..'+path.sep)) throw Error('Android 宿主输入超出登记项目根');
  return rel;
}

function keystoreRels(liveRoot) {
  const props = path.join(liveRoot,'mobile','android','signing.properties');
  if (!fs.existsSync(props)) return [];
  ownedRelative(liveRoot,props);
  const lines=fs.readFileSync(props,'utf8').split(/\r?\n/);
  const files=[];
  for (const line of lines) {
    const match=/^\s*storeFile\s*=\s*(.+?)\s*$/.exec(line);
    if (!match) continue;
    const file=path.resolve(liveRoot,'mobile','android','app',match[1]);
    const rel=path.relative(liveRoot,file);
    if(path.isAbsolute(rel) || rel==='..' || rel.startsWith('..'+path.sep)) throw Error('签名输入超出登记项目根');
    if (fs.existsSync(file)) {ownedRelative(liveRoot,file);files.push(rel);}
  }
  return files;
}

/* 快照树是 git worktree：gitignore 的**主机产物**要拷进去，否则按镜像读数的闸
   （quality-scan 的 mobile/www 副本、OTA 探针等）在快照里读到的与主树不同
   （2026-11-21 夜 186>184 那型：主树 www 是旧的 184、快照缺 www 读 content 的 186）。 */
const SEED_DIRS = [path.join('mobile', 'www')];
/* 2026-11-22：未跟踪的单件构建产物也要 seed——`capacitor.plugins.json` 由 Capacitor 构建时生成，
   git 不跟踪；快照没有它，locks/native-custom-plugins 就判「没登记自定义插件」永远红。
   同日体检（主树有 / git 不跟踪 / 而 regression 会读）又补出两件：`capacitor.config.json`、`Arimo-Regular.ttf`。 */
const SEED_FILES = [
  // 质检直接核对这些规则，冻结时收录到本轮判据输入。
  path.join('.cursor','rules','plan-gate.mdc'),
  path.join('.cursor','rules','plan-audit-selfcheck.mdc'),
  path.join('.cursor','rules','absorb-audit-reply.mdc'),
  path.join('mobile', 'android', 'app', 'src', 'main', 'assets', 'capacitor.plugins.json'),
  path.join('mobile', 'android', 'app', 'src', 'main', 'assets', 'capacitor.config.json'),
  path.join('mobile', 'android', 'app', 'src', 'main', 'assets', 'Arimo-Regular.ttf'),
  /* 2026-11-24（clean 唯一真红 native-assets-seed ④：覆盖集为空）：
     主树根级还有这两件，git 不跟踪 ⇒ 快照里会缺。`fa-solid-900.ttf` 正是 703 闪退那支字体
     （`SdyFaIcons.java:47` 无 try/catch），必须静态点名，不能只靠动态扫描。 */
  path.join('mobile', 'android', 'app', 'src', 'main', 'assets', 'fa-solid-900.ttf'),
  path.join('mobile', 'android', 'app', 'src', 'main', 'assets', 'Arimo-OFL.txt'),
  /* 2026-11-28：PHP 已迁到 G:\php 公共运行时，快照无需 seed 仓内 .tools/php。 */
];

/* 2026-11-26 D1/D2：机器自检读的"实时账"清单——建树后强制从主树覆盖进快照。
   只放"验发版机自己状态"的运行时账，不放产品面（产品必须锁 HEAD）。 */
const LIVE_LEDGER_SEED = [
  'docs/plan-exec/发布记录/ship-hygiene.json',
];

/**
 * 2026-11-23（真事故：703 装机点迷你条闪退）：
 * `mobile/android/app/src/main/assets/` **整目录在 .gitignore 里**，而 `SdyFaIcons.java:47` 用
 * `Typeface.createFromAsset(assets, "fa-solid-900.ttf")` 取根级字体且**没有 try/catch**。
 * 快照是 git worktree ⇒ 该目录里只有上面 SEED_FILES 那三件，**FA 字体没进去** ⇒
 * 打出的 APK 缺 `assets/fa-solid-900.ttf` ⇒ 展开迷你条重绘云图标即 `Font asset not found` 闪退。
 *
 * 修法不再逐件点名（列一个漏一个）：**把主树该目录下的根级文件全量 seed**（只一层，不递归
 * `public/`——那是 cap sync 的产物，必须由快照自己生成）。以后加字体/图标不用再改清单。
 */
const ASSETS_REL = path.join('mobile', 'android', 'app', 'src', 'main', 'assets');
const AVASUIJI_DEST = path.join(ASSETS_REL,'public','app','tenonrail','avasuiji');

function asRel(rel) { return rel.replace(/\\/g,'/'); }
const PAGE_INDEX = 'regression/domains/page-build.json';
function generatedPath(rel) {
  if (!rel.split('/').every(seg=>seg && seg!=='.' && seg!=='..')) return false;
  if (rel===PAGE_INDEX || rel.startsWith('mobile/www/')) return true;
  const prefix = asRel(ASSETS_REL)+'/';
  return rel.startsWith(prefix) && (/^[^/]+$/.test(rel.slice(prefix.length)) ||
    rel.startsWith(asRel(AVASUIJI_DEST)+'/') && /^\d+\.webp$/.test(rel.slice(asRel(AVASUIJI_DEST).length+1)));
}
function artifactHash(bytes) { return crypto.createHash('sha256').update(bytes).digest('hex'); }

function writeGenerated(wt, machine, product, hashes) {
  const mirror = path.join(wt,SEED_DIRS[0]);
  const scan = dir => {
    for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
      const abs = path.join(dir,entry.name);
      if (entry.isDirectory()) scan(abs);
      else if (entry.isFile()) hashes.set(asRel(path.relative(wt,abs)),artifactHash(fs.readFileSync(abs)));
    }
  };
  scan(mirror);
  hashes.set(PAGE_INDEX,artifactHash(fs.readFileSync(path.join(wt,PAGE_INDEX))));
  const text = JSON.stringify({machine,product,files:Object.fromEntries(hashes)})+'\n';
  const target = path.join(wt,GENERATED_REL);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.writeFileSync(target,text,{flag:'wx'});
  return artifactHash(text);
}

function readGenerated(wt, machine, product, expected) {
  if (!/^[a-f0-9]{64}$/.test(expected || '')) throw Error('缺本轮快照生成件摘要');
  const bytes = fs.readFileSync(path.join(wt,GENERATED_REL));
  if (artifactHash(bytes)!==expected) throw Error('快照生成件摘要不一致');
  const receipt = JSON.parse(bytes.toString('utf8'));
  if (receipt.machine!==machine || receipt.product!==product || !receipt.files) throw Error('快照生成件提交身份不一致');
  const files = new Map(Object.entries(receipt.files));
  if ([...files].some(([rel,hash])=>rel.includes('\\') || !generatedPath(rel) || !/^[a-f0-9]{64}$/.test(hash))) {
    throw Error('快照生成件范围或字节摘要不合法');
  }
  return files;
}
function dynamicSeedFiles(liveRoot) {
  const out = [];
  try {
    fs.readdirSync(path.join(liveRoot, ASSETS_REL), { withFileTypes: true }).forEach(function (e) {
      if (!e.isFile()) return;                       /* public/ 等目录跳过 */
      out.push(path.join(ASSETS_REL, e.name));
    });
  } catch (e) { /* 读不到就给空：退回 SEED_FILES */ }
  return out;
}

function needsPageMirror(names) {
  return names.some(name => name === 'follow-read-source-chain' || name === 'ota-loaded-evidence');
}

function mirrorFailure(result) {
  const lines=[result.error?.message,result.stderr,result.stdout].filter(Boolean).join('\n')
    .split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  const memory=/\b(?:ENOMEM|EAGAIN|out of memory|allocation failed|failed to commit|not enough memory|paging file is too small)\b|虚拟内存不足|页面文件太小/i;
  const allocation=lines.find(line=>memory.test(line));
  const cause=allocation || lines.find(line=>/^(?:\[FAIL\]|(?:\w*Error|FATAL ERROR):)|EPERM|EACCES|ENOSPC/.test(line))
    || lines.find(line=>!/^\d+:\s*[0-9a-f]+/i.test(line));
  const status=String(result.error?.code || result.signal || result.status);
  return {resource:!!allocation || ['ENOMEM','EAGAIN','3221225495','3221225773'].includes(status),
    why:'快照内页面镜像失败 ('+status+')：'+require('./tenonrail-redact.cjs').redact(cause || '子进程无诊断输出').slice(0,300)};
}

function buildSnapshotMirror(live, wt, mode = '--write') {
  if (typeof live !== 'string' || !path.isAbsolute(live) || typeof wt !== 'string' || !path.isAbsolute(wt)) {
    return {ok:false, why:'快照内页面镜像必须给出主仓和执行树的绝对路径'};
  }
  const rel = path.join('scripts', 'tenonrail-page-build.cjs');
  // This is a local mirror in an unactivated tree. Retry only a proven
  // allocation failure, once, in a fresh, smaller process. Never enter a release CLI.
  const invoke=compact=>cp.spawnSync(process.execPath,[
    '--v8-pool-size=1','--max-semi-space-size=2',...(compact ? ['--optimize-for-size','--jitless'] : []),rel,mode],{
    cwd:wt,env:{...process.env,[ENV_READ]:wt,TENONRAIL_MAIN_ROOT:live},windowsHide:true,
    encoding:'utf8',maxBuffer:8*1024*1024,timeout:300000,
  });
  let result=invoke(false);
  if (result.status!==0) {
    const first=mirrorFailure(result);
    if (!first.resource) return {ok:false,why:first.why};
    console.error('[发版快照] '+first.why+'，保留双树，仅复验页面镜像一次');
    result=invoke(true);
    if (result.status!==0) return {ok:false,why:first.why+' / '+mirrorFailure(result).why};
  }
  const index = path.join(wt, SEED_DIRS[0], 'index.html');
  if (!fs.existsSync(index)) return { ok: false, why: '快照内页面镜像缺入口文件' };
  return { ok: true };
}

function captureSeedFiles(liveRoot, productRoot=liveRoot) {
  const started = Number(process.env.TENONRAIL_RELEASE_T0) || 0;
  const inputs = new Map();
  for (const rel of new Set(SEED_FILES.concat(dynamicSeedFiles(productRoot)))) {
    const base=asRel(rel).startsWith('mobile/') ? productRoot : liveRoot;
    const src = path.join(base,rel);
    if (!fs.existsSync(src)) continue;
    if (asRel(rel).startsWith('mobile/')) ownedRelative(base,src);
    const before = fs.statSync(src);
    const bytes = fs.readFileSync(src);
    const after = fs.statSync(src);
    if ((started && after.mtimeMs > started) || before.mtimeMs !== after.mtimeMs || before.size !== bytes.length
        || before.ino !== after.ino) throw new Error('发版开始后 Android 宿主资源变更：' + rel);
    inputs.set(rel, bytes);
  }
  return inputs;
}

function seedArtifacts(liveRoot, wt, captured) {
  const created = new Map();
  /* 2026-12-01 cover-instant 三轮真红根修：APK assets 下的 260 张随机封面是 untracked
     （git worktree 里没有，public/ 又被种子明确跳过），判据数 assets/public/.../avasuiji 恒为 0。
     正解：从**快照自己的 content/avasuiji**（tracked、随 worktree 在）同步过去，
     与主树无关——保持「主树改动不进本轮」，同时补上 APK 侧静态资源。 */
  (function seedAvasuijiIntoApk() {
    const srcRel = path.join('content', 'avasuiji');
    const dstRel = AVASUIJI_DEST;
    const src = path.join(wt, srcRel);
    const dest = path.join(wt, dstRel);
    try {
      const imgs = fs.readdirSync(src).filter(function (f) { return /^\d+\.webp$/.test(f); });
      if (!imgs.length) return;
      fs.mkdirSync(dest, { recursive: true });
      imgs.forEach(function (f) {
        const d = path.join(dest, f);
        if (fs.existsSync(d)) return;
        const bytes=fs.readFileSync(path.join(src,f));
        fs.writeFileSync(d,bytes,{flag:'wx'});
        created.set(asRel(path.join(dstRel,f)),artifactHash(bytes));
      });
    } catch (e) { /* 同步失败不挡建树，判据会如实红 */ }
  })();

  // Android 忽略的根级资源按开树前实际抓取的字节安装。实时机器账仍走下面的专用来源。
  for (const [rel, bytes] of captured) {
    const dest = path.join(wt, rel);
    if (fs.existsSync(dest)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes, { flag: 'wx' });
    if (generatedPath(asRel(rel))) created.set(asRel(rel),artifactHash(bytes));
  }

  /* 2026-11-26 D1/D2：实时机器账**强制覆盖**进快照（与上面"只补缺"的构建产物不同）。
     病：ship-hygiene.json 是 git 跟踪的运行时账，随 worktree --detach 冻结在起跑 HEAD；
     主树当天已清的债在快照里仍判超期 ⇒ ship-rail 假红（机器自检读冻结账）。
     法：只读拷贝主树实时账覆盖快照版——产品面(content/api/includes/mobile)仍来自 HEAD，
     只有"验发版机自己状态"的账用实时值。不动 forceShip/regArgs/判据，改动面最小。
     拷不动不挡建树（退回 HEAD 冻结版，最坏还是老行为）。 */
  LIVE_LEDGER_SEED.forEach(function (rel) {
    const src = path.join(liveRoot, rel);
    const dest = path.join(wt, rel);
    if (!fs.existsSync(src)) return;
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    } catch (e) { /* 拷不动不挡建树 */ }
  });
  return created;
}

function linkHostDeps(liveRoot, wt, productRoot=liveRoot, verification=false) {
  const rel = path.join('tools', 'vue-home', 'node_modules');
  const src = path.join(liveRoot, rel);
  const dest = path.join(wt, rel);
  if (fs.existsSync(src) && !fs.existsSync(dest)) {
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.symlinkSync(src, dest, process.platform === 'win32' ? 'junction' : 'dir');
    } catch (e) { /* 缺 jsdom 时岛套件可能红，不挡建树 */ }
  }
  /* 2026-11-28：PHP 走 G:\php 公共运行时，快照树不再链 .tools/php。 */
  if (verification) return;
  for(const rel of HOST_FILES.concat(keystoreRels(productRoot))) {
    const src=path.join(productRoot,rel);
    if (!fs.existsSync(src)) continue;
    ownedRelative(productRoot,src);
    const dest=path.join(wt,rel);
    let existing=dest;
    while (!fs.existsSync(existing) && existing!==wt) existing=path.dirname(existing);
    if (existing!==wt) ownedRelative(wt,existing);
    if (!fs.existsSync(dest) && !linkOneFile(productRoot,wt,rel)) throw Error('登记项目的 Android 宿主输入无法安装');
  }
}

function unlinkHostDeps(wt) {
  const dest = path.join(wt, 'tools', 'vue-home', 'node_modules');
  try {
    if (!fs.existsSync(dest)) return;
    fs.rmdirSync(dest);
  } catch (e) {
    try { fs.unlinkSync(dest); } catch (e2) { /* */ }
  }
}

function removeWorktree(liveRoot, wt) {
  unlinkHostDeps(wt);
  runGit(liveRoot, ['worktree', 'remove', '--force', wt]);
  runGit(liveRoot, ['worktree', 'prune']);
}

/**
 * @param {{ root: string, sha?: string, runId?: string, reusePath?: string }} opts
 * @returns {{ ok: boolean, wt?: string, sha?: string, why?: string }}
 */
/* 2026-12-10 主人令（拆家后发版快照要覆盖两棵树）：快照建的是**机器仓** worktree，
   产品件（content/mobile/api/…）拆家后在产品仓 ⇒ 快照里没有 content/ ⇒ 页面镜像
   `scandir …/content` ENOENT、整条发版 7 秒即死。
   正路：建完机器 worktree 后，把**产品仓当前 HEAD 的产品面**用 git archive 合进快照，
   得到一份「机器 HEAD + 产品 HEAD」的冻结树；之后镜像/seed/套件都按原路径读，零改判据。 */
function mergeProductTree(live, wt, expectedProductSha) {
  let productHome = '';
  try {
    productHome = require('./tenonrail-paths.cjs').projectHome() || '';
  } catch (ePh) { productHome = ''; }
  if (!productHome) return { ok: false, merged: false, why:'未定位唯一的快照产品仓' };
  const norm = (p) => path.resolve(p).replace(/\\/g, '/').toLowerCase();
  if (norm(productHome) === norm(live)) return { ok: true, merged: false };   /* 旧单仓布局 */
  /* 2026-12-10（拆家后修）：旧判断看 `live/content` 是否存在——拆家后它是 junction，永远存在，
     于是整段合并被跳过，快照 worktree 里没有 content/ ⇒ 页面镜像 ENOENT。
     改为按「机器仓 git 是否跟踪产品件」判：没跟踪就是要合并。 */
  const prodTracked = String(runGit(live, ['ls-files', '--', 'content/version.php']).stdout || '').trim();
  if (prodTracked) return { ok: true, merged: false };
  /* 产品 HEAD 必须能取到：取不到就是身份不明，不能发 */
  const headRes = runGit(productHome, ['rev-parse', 'HEAD']);
  const productHead = expectedProductSha || String(headRes.stdout || '').trim();
  if (!/^[0-9a-f]{40}$/i.test(productHead) || runGit(productHome,['cat-file','-e',productHead+'^{commit}']).status!==0) {
    return { ok: false, why: '产品仓 HEAD 取不到：' + String(headRes.stderr || '').slice(0, 120) };
  }
  const tarPath = path.join(os.tmpdir(), 'tenonrail-product-' + process.pid + '-' + Date.now() + '.tar');
  /* 2026-12-10（拆家补全）：产品面不止这 8 个目录——`tools/vue-runtime`（产品仓已跟踪）
     不在清单里时快照缺它，vue-budget 回落解析运行时 ⇒ 误判 24 个岛「缺导出」整批红。
     清单按产品仓实际目录补全（+ app/assets/products/skins/splash/sync/uploads/vendor/player-shell/contracts/images/tools）。 */
  const dirs = ['content', 'mobile', 'api', 'includes', 'pay', 'download', 'share', 'legal', 'tools',
    'app', 'assets', 'products', 'skins', 'splash', 'sync', 'uploads', 'vendor', 'player-shell', 'contracts', 'images',
    '.gitignore', '.cursor/rules', 'AGENTS.md', 'docs',
    ...require('./tenonrail-product-surface.cjs').SITE_ENTRY_FILES, 'changelog.json'];
  /* 2026-12-10：清单是「产品面全集」，但某个目录在产品仓 HEAD 里未必存在（如 app/）；
     git archive 带不存在的 pathspec 会整笔失败 ⇒ 先按 ls-tree 过滤成实存目录。 */
  const present = dirs.filter(function (d) {
    const r = runGit(productHome, ['ls-tree', '-z', '--name-only', productHead, '--', d]);
    if (r.status !== 0) throw new Error('冻结产品路径取证失败：' + d);
    return String(r.stdout || '').split('\0').includes(d);
  });
  if (!present.length) return { ok: true, merged: false };
  // Product-owned history must be materialized at the pinned commit. A local
  // ignored copy is neither required nor allowed to override either owner.
  const excluded=[];
  if (present.includes('docs')) {
    const productRows=runGit(productHome,['ls-tree','-rz','--name-only',productHead,'--','docs']);
    const machineRows=runGit(fs.existsSync(path.join(wt,'.git')) ? wt : live,['ls-files','-z','--','docs']);
    if (machineRows.status!==0 || productRows.status!==0) return {ok:false,why:'无法核对双仓文档归属'};
    const owned=new Set(machineRows.stdout.split('\0').filter(Boolean).map(s=>s.toLowerCase()));
    const runtime=path.relative(path.resolve(__dirname,'../..'),require('./tenonrail-deploy-state.cjs').FILE).replace(/\\/g,'/');
    const productFiles=productRows.stdout.split('\0').filter(Boolean);
    const {isProductDocument}=require('./tenonrail-paths.cjs');
    const missing=[...owned].find(name=>isProductDocument(name) && !productFiles.includes(name));
    if (missing) return {ok:false,why:'冻结产品提交缺少产品在册文档 '+missing};
    for (const name of productFiles) {
      if ((owned.has(name.toLowerCase()) && !isProductDocument(name)) || name===runtime || name.startsWith(runtime+'.')
          || /^docs\/(?:_机器账本|_机器记忆|plan-exec\/发布记录)\//.test(name)) excluded.push(':(exclude,literal)'+name);
    }
  }
  // 快照解包按提交 blob 的字节校验，产品仓的本机 autocrlf 不能改写归档。
  const arc = cp.spawnSync('git', ['-c','core.autocrlf=false','-c','core.eol=lf','-C', productHome,
    'archive','--format=tar','-o',tarPath,productHead,'--',...present,...excluded],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 300000,
      env: require('./tenonrail-project-git.cjs').gitTargetEnv() });
  if (arc.status !== 0) {
    return { ok: false, why: '产品树打包失败：' + String(arc.stderr || arc.stdout || '').slice(0, 160) };
  }
  try {
    // Git 归档的路径是 UTF-8。Windows bsdtar 缺省按本机代码页解码，会静默解成乱码。
    // 仅 bsdtar 使用 hdrcharset。GNU tar 直接保留路径字节，不支持这一选项。
    const version = cp.spawnSync('tar', ['--version'], {
      encoding: 'utf8', windowsHide: true, timeout: 10000, cwd: path.dirname(tarPath) });
    if (version.status !== 0) return { ok: false, why: '无法识别产品快照解包工具 tar' };
    const charset = /\bbsdtar\b/i.test(version.stdout) ? ['--options', 'hdrcharset=UTF-8'] : [];
    /* GNU tar 在 Windows 把反斜杠绝对路径 G:\... 误当 remote:path（Cannot connect to G:），
       归档与目标目录都统一成正斜杠绝对路径再交给 tar。 */
    const normTar = p => path.resolve(p).replace(/\\/g, '/');
    /* GNU tar 把 -f G:/... 里的 G: 当 remote host（Cannot connect to G:）。
       cwd 切到归档所在目录、-f 只给裸文件名；-C 目标用绝对正斜杠（已验证可解）。 */
    const ext = cp.spawnSync('tar', [...charset,'-x','-f',path.basename(tarPath),'-C',normTar(wt)],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 300000, cwd: path.dirname(tarPath) });
    if (ext.status !== 0) return { ok: false, why: '产品树解包失败：' + String(ext.stderr || '').slice(0, 160) };
  } finally {
    try { fs.rmSync(tarPath, { force: true }); } catch (eRm) { /* 临时包清不掉不挡链 */ }
  }
  return { ok: true, merged: true, productHead: productHead };
}

/* 2026-12-10（拆家后补判据输入）：快照是 git worktree，只含**跟踪件**；而机器根的判据输入
   有一大批未跟踪 docs（方案/账本/反证册，2302 件 84MB）。缺它们 ⇒ 快照里一批套件读不到稿而红，
   活树里同样套件却是绿——这是「发版轮红、活树不红」的最大共因。
   正路：把活树 docs 里快照缺的件复制进快照（只读输入，不改判据语义、不碰产品）。 */
function seedUntrackedDocs(live, wt) {
  const from = path.join(live, 'docs');
  const to = path.join(wt, 'docs');
  const state = require('./tenonrail-deploy-state.cjs');
  const runtime = path.relative(path.resolve(__dirname, '../../docs'), state.FILE);
  if (!fs.existsSync(from)) return { copied: 0 };
  let copied = 0;
  const walk = function (rel) {
    let ents = [];
    try { ents = fs.readdirSync(path.join(from, rel), { withFileTypes: true }); } catch (e) { return; }
    for (const ent of ents) {
      const childRel = rel ? path.join(rel, ent.name) : ent.name;
      // 发版进度由编排机在主仓维护。复制它会让隔离树把旧运行态当作自己的写入锁。
      if (childRel === runtime || childRel.startsWith(runtime + '.')) continue;
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) { walk(childRel); continue; }
      const target = path.join(to, childRel);
      if (fs.existsSync(target)) continue;
      try {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(path.join(from, childRel), target);
        copied += 1;
      } catch (eCp) { /* 单件失败不挡链 */ }
    }
  };
  walk('');
  return { copied: copied };
}
function materialize(opts) {
  const o = opts || {};
  const live = path.resolve(o.root || path.join(__dirname, '..', '..'));
  const shaIn = String(o.sha || '').trim();
  const head = shaIn || String(runGit(live, ['rev-parse', 'HEAD']).stdout || '').trim();
  if (!/^[0-9a-f]{7,40}$/i.test(head)) {
    return { ok: false, why: '取不到有效 startHead' };
  }
  const req = require('./tenonrail-ship-required-tracked.cjs').check(live, head);
  if (!req.ok) {
    return {
      ok: false,
      code: 'untracked-required',
      why: '快照 SHA 缺零件：' + require('./tenonrail-ship-required-tracked.cjs').summary(req),
    };
  }
  const reuse = String(o.reusePath || '').trim();
  if (reuse && o.generatedSha && fs.existsSync(path.join(reuse, 'regression', 'run.cjs'))) {
    const cur = String(runGit(reuse, ['rev-parse', 'HEAD']).stdout || '').trim();
    if (cur === head) {
      const mg0 = mergeProductTree(live, reuse, o.productSha);
      if (!mg0.ok) return { ok: false, why: mg0.why };
      if (o.productSha && (mg0.productHead || head)!==o.productSha) return {ok:false,why:'产品快照与原任务提交不一致'};
      let mirror = buildSnapshotMirror(live, reuse, '--check-mirror');
      if (!mirror.ok && mirror.why.includes('未知选项 --check-mirror')) mirror = buildSnapshotMirror(live, reuse, '--check');
      if (!mirror.ok) return { ...mirror, wt:reuse };
      try { readGenerated(reuse,head,mg0.productHead || head,o.generatedSha); }
      catch (error) { return {ok:false,wt:reuse,why:error.message}; }
      return {ok:true,wt:reuse,sha:head,productSha:mg0.productHead || head,generatedSha:o.generatedSha,reused:true};
    }
  }
  let captured,productRoot=live,productSha=o.productSha;
  try {
    const registered=require('./tenonrail-paths.cjs').projectHome();
    if (!registered) throw Error('缺唯一接管项目，不能选择主树种子');
    const split=path.relative(live,registered)!==''
      && !String(runGit(live,['ls-files','--','content/version.php']).stdout || '').trim();
    if (split) {
      productRoot=registered;
      const ref=require('./tenonrail-project-git.cjs').gitAt(productRoot,['rev-parse','--verify',(productSha || 'HEAD')+'^{commit}']);
      if (ref.status!==0 || !/^[0-9a-f]{40}$/.test(ref.stdout.trim())) throw Error('登记项目内无该冻结产品提交');
      productSha=ref.stdout.trim();
    } else if(productSha && productSha!==head) throw Error('产品冻结提交不属于当前登记布局');
    captured = captureSeedFiles(live,productRoot);
  }
  catch (error) { return { ok: false, why: '无法冻结 Android 宿主资源：' + error.message }; }
  runGit(live, ['worktree', 'prune']);
  const base = worktreesBase(live);
  fs.mkdirSync(base, { recursive: true });
  const short = head.slice(0, 12);
  const slot = String(o.runId || process.pid).replace(/[:.]/g, '-');
  const wt = path.join(base, short + '-' + slot);
  if (fs.existsSync(wt)) {
    try { removeWorktree(live, wt); } catch (eR) { /* */ }
  }
  const add = runGit(live, ['worktree', 'add', '--detach', wt, head]);
  if (add.status !== 0) {
    return { ok: false, why: 'git worktree 失败：' + String(add.stderr || add.stdout || '').slice(0, 200) };
  }
  try { linkHostDeps(live,wt,productRoot,o.purpose==='verification'); }
  catch(error) { return {ok:false,wt,why:'Android 宿主输入归属无效：'+error.message}; }
  /* 产品面合进快照（拆家后必需）：机器 worktree 只有 scripts/regression，没有 content/ */
  const merged = mergeProductTree(live, wt, productSha);
  if (!merged.ok) return { ok: false, wt, why: merged.why };
  // Only after both committed trees are present may the runtime books be added.
  const seeded = seedUntrackedDocs(live, wt);
  if (o.productSha && (merged.productHead || head)!==o.productSha) return {ok:false,why:'产品快照与原任务提交不一致'};
  const mirror = buildSnapshotMirror(live, wt);
  if (!mirror.ok) return { ...mirror, wt };
  let generatedSha;
  try { generatedSha = writeGenerated(wt,head,merged.productHead || head,seedArtifacts(live,wt,captured)); }
  catch (error) { return { ok: false, wt, why: '快照安装 Android 宿主资源失败：' + error.message }; }
  const got = String(runGit(wt, ['rev-parse', 'HEAD']).stdout || '').trim();
  if (got !== head) {
    return { ok: false, why: '快照树 head=' + got + ' ≠ 期望 ' + head };
  }
  return { ok: true, wt: wt, sha: head, productSha:merged.productHead || head, generatedSha, reused:false };
}

function applyProcessEnv(mat) {
  if (!mat || !mat.ok || !mat.wt) return;
  process.env[ENV_READ] = mat.wt;
  process.env[ENV_ISO] = '1';
  process.env[ENV_HEAD] = mat.sha;
  process.env[ENV_PRODUCT_HEAD] = mat.productSha || mat.sha;
  if (mat.generatedSha) process.env[ENV_GENERATED] = mat.generatedSha;
  else delete process.env[ENV_GENERATED];
  /* 2026-11-23（接缝普查 / lib/tenonrail-live-root.cjs）：快照不是 git 仓库，链上要读 git 的脚本必须知道
     **主仓在哪**。这里一并注入 `TENONRAIL_MAIN_ROOT`（`applyProcessEnv` 只在主树进程里调，此时 cwd 就是主仓），
     子进程继承后 `liveRootFor()` 才能正确回到主仓，而不是在快照里拿空串。 */
  try { process.env.TENONRAIL_MAIN_ROOT = String(process.cwd() || '').trim() || process.env.TENONRAIL_MAIN_ROOT; } catch (eMr) { /* 缺了也行，liveRootFor 会退回快照判定 */ }
}

function clearProcessEnv() {
  delete process.env[ENV_READ];
  delete process.env[ENV_ISO];
  delete process.env[ENV_HEAD];
  delete process.env[ENV_PRODUCT_HEAD];
  delete process.env[ENV_GENERATED];
}

/** 子进程 env 补丁（发版链 regression 读快照） */
function patchEnv(extra) {
  const base = Object.assign({}, process.env, extra || {});
  /* 2026-11-27：调用方显式传空串（extra[ENV_READ]===''）＝「这道子进程要回主仓读」——
     如 apk_build 的 quality preGate：它已把脚本/cwd 换到主仓，若这里再按父进程 env 硬填回
     快照指针，quality-scan 内 repoRoot() 仍返回快照，读旧代码对主树基线必然假红。
     不传（undefined）才沿用父进程的快照语义。 */
  const explicitLive = extra && Object.prototype.hasOwnProperty.call(extra, ENV_READ) && extra[ENV_READ] === '';
  if (process.env[ENV_READ] && !explicitLive) {
    base[ENV_READ] = process.env[ENV_READ];
    base[ENV_ISO] = '1';
    base[ENV_HEAD] = process.env[ENV_HEAD] || '';
  }
  if (explicitLive) { delete base[ENV_ISO]; delete base[ENV_HEAD]; delete base[ENV_PRODUCT_HEAD]; delete base[ENV_GENERATED]; }
  return base;
}

/* 隔离发版：产物与台账在快照树生成，链末拷回主树。
   主树其后任意改/提交都不影响本轮已发内容；下一轮再按新 HEAD 钉。
   只回写派生产物。www 下的首包与 native 一起按同轮索引激活，其余壳源码不覆盖。 */
// dist 同时存放 Skill 分发物、旧发布包与拍内临时文件，只归档发版产出。
const RELEASE_DIST = [
  'app-release.apk',
  'app-release.apk.sha256',
  path.basename(require('../deploy-paths.cjs').getDeployZipPath()),
  'tenonrail-last-deploy-hashes.json',
  'tenonrail-last-webroot-hashes.json',
  'tenonrail-delta-files.txt',
];
const SYNC_BACK = [
  'dist',
  'app/mobile/native',
  '.ota-history',
  'regression/domains/page-build.json',
  // clean 的 ACCOUNT_ROOT 是主仓。冻结树中随检出带来的旧报告没有本轮写入权。
  'regression/ship-ready-last.json',
];

/* Windows 递归 cp 的内部写入绕过只读哨兵。native 镜像逐件回写，清单最后交付。 */
function copyNativeMirror(src, dest, manifestLast) {
  const from = fs.lstatSync(src);
  let to;
  try { to = fs.lstatSync(dest); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (from.isDirectory() && (!to || to.isDirectory())) {
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) {
      if (manifestLast && name === 'manifest.json') continue;
      copyNativeMirror(path.join(src, name), path.join(dest, name), false);
    }
    if (manifestLast && fs.existsSync(path.join(src, 'manifest.json'))) {
      copyNativeMirror(path.join(src, 'manifest.json'), path.join(dest, 'manifest.json'), false);
    }
    return;
  }
  if (!from.isFile() || (to && !to.isFile())) throw new Error('native 回写路径类型不符：' + dest);
  if (to && from.size === to.size && fs.readFileSync(src).equals(fs.readFileSync(dest))) return;
  const restore = to && !(to.mode & 0o200) ? require('./tenonrail-ro-guard.cjs').unlockSync(dest) : null;
  try { fs.copyFileSync(src, dest); }
  finally { if (restore) restore(); }
}


function archiveDist(src, dest) {
  fs.mkdirSync(dest, {recursive:true});
  if (!fs.lstatSync(src).isDirectory() || !fs.lstatSync(dest).isDirectory()) {
    throw Error('发版产物归档目录类型不符');
  }
  for (const name of RELEASE_DIST) {
    const from = path.join(src,name);
    if (!fs.existsSync(from)) continue;
    if (!fs.lstatSync(from).isFile()) throw Error('发版归档须为普通文件：' + name);
    copyNativeMirror(from,path.join(dest,name),false);
  }
}

// 页面与 OTA 同轮时，首包、发布目录必须和冻结树的锁同号。不能只回写 C 和锁。
// 确认归属后才会进入这里。测试根与实根复用同一组安装和回滚路径。
function activateFrozenPage(live, product, frozen, id) {
  live=path.resolve(live); product=path.resolve(product); frozen=path.resolve(frozen);
  if (live===frozen || product===frozen) throw Error('禁止用当前镜像冒充冻结来源');
  const page=require('../tenonrail-page-build.cjs');
  const bundle='mobile/www/app/tenonrail', native='app/mobile/native';
  const src=path.join(frozen,native), b=path.join(frozen,bundle);
  const target=path.join(product,native), local=path.join(live,bundle);
  const receipt=JSON.parse(fs.readFileSync(path.join(frozen,'regression/domains/page-build.json')));
  if (receipt.build_id!==id || receipt.c_source!=='canonical' || receipt.mirror?.ok!==true || receipt.dual_product_touched!==false) {
    throw Error('冻结镜像与生成回执不一致');
  }
  for (const [base, rel] of [[frozen,bundle],[frozen,native],[product,bundle],[product,native],[live,bundle]]) {
    for (let dir=path.join(base,rel);dir!==base;dir=path.dirname(dir)) {
      if (fs.existsSync(dir) && path.relative(fs.realpathSync(dir),dir)) throw Error('页面归档路径越界：'+rel);
    }
  }
  const bytes=page.pageIdentity(src,id);
  if (!page.validBundle(b,bytes)) throw Error('冻结首包与发布索引不符');
  // 不覆盖未确认的本地文件。只保留原来在册的历史压缩包，其余由本轮快照整目录交付。
  const same=page.validBundle(local,bytes);
  return page.withStage(live,txn=>{
    const incoming=path.join(txn.stage,'bundle');
    if (!same) copyNativeMirror(b,incoming,false);
    const deliver=work=>product===live ? work() : page.withProductBundle(product,b,work);
    return deliver(()=>page.withStage(product,productTxn=>{
      const c=path.join(productTxn.stage,'native');
      copyNativeMirror(src,c,true);
      if (fs.existsSync(target)) {
        for (const name of fs.readdirSync(target)) {
          if (!/^\d+\.zip$/.test(name) || fs.existsSync(path.join(c,name))) continue;
          copyNativeMirror(path.join(target,name),path.join(c,name),false);
        }
      }
      if (!page.pageIdentity(c,id).equals(bytes)) throw Error('归档期间发布索引变化');
      return page.install(productTxn,[[c,target]],()=>page.install(txn,same?[]:[[incoming,local]],()=>{
        if (!page.validBundle(local,bytes) || !page.validBundle(path.join(product,bundle),bytes)
          || !page.pageIdentity(target,id).equals(bytes)) throw Error('双仓页面镜像回读不一致');
        // 成功发版后存在可核验的本地回滚点。重复接续不覆盖已核实的同号历史。
        const prior=path.join(live,'.page-history',id);
        if (!fs.existsSync(prior)) {
          if (!page.archivePage(txn,id,live)) throw Error('发布后页面归档缺件');
        } else {
          const before=JSON.parse(fs.readFileSync(path.join(prior,'b/asset-index.json')));
          if (before.build_id!==id || !page.pageIdentity(path.join(prior,'c'),id).equals(fs.readFileSync(path.join(prior,'b/asset-index.json')))
            || !page.validBundle(path.join(prior,'b'),fs.readFileSync(path.join(prior,'b/asset-index.json')))) {
            throw Error('旧页面归档未通过复验，保留现场');
          }
        }
        page.notePageIndex(live,id);
        return true;
      }));
    }));
  });
}

/* 运行账号负责发版和核验，登记写者只回写本项目同轮的派生镜像。 */
function archiveNativeAsWriter(runId) {
  const root = path.resolve(__dirname, '..', '..');
  const writer = require('./tenonrail-writer.cjs');
  if (!writer.isWriter()) throw Error('仅登记写者可回写发布镜像');
  const rollback = /^rollback-\d+-[a-f0-9]{12}$/.test(runId || '')
    ? require('../rollback-native-ota.cjs').rollbackMirrorForWriter(runId, root) : null;
  const state = rollback || require('./tenonrail-deploy-state.cjs').readState({ strict: true });
  if (!rollback && (!runId || state?.runId !== runId || !state.isolated || !state.shipReadRoot)) {
    throw Error('发布镜像缺原轮冻结身份');
  }
  const project = require('./tenonrail-project-config.cjs').project();
  const bus = require('./tenonrail-console-bus.cjs').inspect();
  if (bus.readError || bus.damagedLines.length || !bus.rows.some(row =>
    row.kind === 'running' && row.intentId === 'release'
    && row.runId === state.consoleRunId && row.project === project.project)) {
    throw Error('发布镜像缺当前项目的派发凭据');
  }
  const checkpoint = state.localOutputs;
  const prepared = ['running', 'ok'].includes(state.state)
    && ['copy', 'measure'].includes(checkpoint?.phase)
    && checkpoint.proof?.runId === runId && checkpoint.proof.head === state.shipReadHead
    && checkpoint.frozen === state.shipReadRoot;
  const recovered = !rollback && require('../tenonrail-release-auto.cjs').recoveredStoreProof(state, runId);
  if ((!rollback && !prepared && !recovered) || !isManagedWorktree(root, state.shipReadRoot, state.shipReadHead)) {
    throw Error('发布镜像缺同轮归档凭据或冻结树已变');
  }
  const rel = 'app/mobile/native';
  const src = path.join(fs.realpathSync(state.shipReadRoot), rel);
  const projectRoot = fs.realpathSync(project.projectHome);
  const dest = path.join(projectRoot, rel);
  const liveApp = path.join(fs.realpathSync(root), 'app');
  if (fs.realpathSync(src) !== src) throw Error('发布镜像来源目录越界');
  if (fs.existsSync(liveApp) && fs.realpathSync(liveApp) !== path.join(projectRoot, 'app')) {
    throw Error('发布镜像回写目标与接管登记不符');
  }
  for (let dir = dest; dir !== projectRoot; dir = path.dirname(dir)) {
    if (fs.existsSync(dir) && fs.realpathSync(dir) !== dir) throw Error('发布镜像回写目录越界');
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
  const verify = state.effects?.verify;
  const proof = rollback?.proof || recovered || (verify?.phase === 'confirmed' && verify.receipt);
  if (proof && (proof.checked !== true || (proof.snapshotHead && proof.snapshotHead !== state.shipReadHead)
      || !/^\d{1,16}$/.test(proof.revision || '') || String(manifest.revision) !== proof.revision)) {
    throw Error('发布镜像与同轮线上回执不符');
  }
  if (proof) {
    const zip = fs.readFileSync(path.join(src, proof.revision + '.zip'));
    if (zip.length !== manifest.zip_bytes || crypto.createHash('sha256').update(zip).digest('hex') !== manifest.zip_sha256) {
      throw Error('发布镜像 ZIP 与原轮清单不符');
    }
  }
  if (!rollback && manifest.build_id) {
    activateFrozenPage(root,projectRoot,fs.realpathSync(state.shipReadRoot),manifest.build_id);
  } else {
    copyNativeMirror(src, dest, true);
  }
  return { ok: true, runId, revision: String(manifest.revision) };
}

function archiveNativeMirror(liveRoot, src, dest, proof) {
  const root = path.resolve(__dirname, '..', '..');
  const writer = require('./tenonrail-writer.cjs');
  if (!proof?.runId || path.resolve(liveRoot) !== root || process.platform !== 'win32') {
    if (proof?.page) {
      const frozen=path.resolve(src,'..','..','..');
      const product=require('../../regression/lib/product-root.cjs').productRoot(liveRoot);
      const id=JSON.parse(fs.readFileSync(path.join(frozen,'regression/domains/page-build.json'))).build_id;
      return activateFrozenPage(liveRoot,product,frozen,id);
    }
    return copyNativeMirror(src, dest, true);
  }
  if (writer.isWriter()) return archiveNativeAsWriter(proof.runId);
  const launched = cp.spawnSync(writer.findPwsh(), ['-NoProfile', '-Command',
    writer.relaunchCommand(['--release-native-worker=' + proof.runId])], {
    cwd: root, encoding: 'utf8', windowsHide: true, timeout: 180000,
  });
  const marker = 'TENONRAIL_NATIVE_ARCHIVE ';
  const line = String(launched.stdout || '').split(/\r?\n/).find(value => value.startsWith(marker));
  const receipt = line && JSON.parse(Buffer.from(line.slice(marker.length), 'base64url').toString('utf8'));
  if (launched.status !== 0 || !receipt?.ok || receipt.runId !== proof.runId) {
    throw Error(receipt?.why || ('登记写者未交回镜像归档凭据：' + (launched.error?.message || launched.stderr || launched.status)));
  }
}
function isManagedWorktree(root, wt, head) {
  try {
    const repo = fs.realpathSync(root);
    const tree = fs.realpathSync(wt);
    const base = fs.realpathSync(worktreesBase(repo));
    if (path.dirname(tree) !== base || tree === repo || !path.basename(tree).startsWith(head.slice(0, 12) + '-')) return false;
    const { gitAt } = require('./tenonrail-project-git.cjs');
    const trust = dir => ['-c', 'safe.directory=' + dir.split(path.sep).join('/')];
    const registered = gitAt(repo, [...trust(repo), 'worktree', 'list', '--porcelain', '-z']);
    const entries = registered.stdout?.split('\0') || [];
    if (registered.status !== 0 || !entries.some((entry, index) => {
      if (!entry.startsWith('worktree ') || entries[index + 1] !== 'HEAD ' + head) return false;
      try { return fs.realpathSync(entry.slice(9)) === tree; } catch { return false; }
    })) return false;
    // 先由受信机器仓逐轮列名，再对刚列名的绝对路径单次授信。
    const observed = gitAt(tree, [...trust(tree), 'rev-parse', '--path-format=absolute', '--git-common-dir', 'HEAD']);
    const [common, sha] = (observed.stdout || '').trim().split(/\r?\n/);
    return observed.status === 0 && sha === head
      && fs.realpathSync(common) === fs.realpathSync(path.join(repo, '.git'));
  } catch { return false; }
}
const PAGE_RECEIPT = 'regression/domains/page-build.json';

function pageMeasurement(live, frozen, head, runId) {
  const {gitAt, atHead} = require('../tenonrail-island-onboard.cjs');
  const git = (root,args) => {
    const result = gitAt(root,args);
    if (result.status !== 0) throw Error('页面归档无法读取 Git 身份');
    return result.stdout.trim();
  };
  if (!runId || !/^[0-9a-f]{40}$/.test(head || '') || git(frozen,['rev-parse','HEAD']) !== head ||
      fs.realpathSync(git(frozen,['rev-parse','--path-format=absolute','--git-common-dir'])) !==
      fs.realpathSync(git(live,['rev-parse','--path-format=absolute','--git-common-dir']))) {
    throw Error('页面归档与本轮冻结树不符');
  }
  const file = path.join(frozen,PAGE_RECEIPT);
  const text = fs.readFileSync(file,'utf8');
  const proof = {runId,head,page:null};
  if (atHead(frozen,file,text)) return proof;
  const data = JSON.parse(text);
  if (data.source_commit !== head || !/^[0-9a-f]{64}$/.test(data.build_id || '') || data.mirror?.ok !== true) {
    throw Error('本轮页面输出缺少冻结版本或镜像凭据');
  }
  const ledger = require('./tenonrail-machine-ledger.cjs');
  const row = ledger.lastFor(ledger.readLedger(frozen),PAGE_RECEIPT);
  if (!row || row.machine !== 'tenonrail-page-build' || row.hash !== ledger.hashOfFile(frozen,PAGE_RECEIPT)) {
    throw Error('页面产生端写入凭据与冻结实物不符');
  }
  proof.page = require('node:crypto').createHash('sha256').update(text.replace(/\r\n/g,'\n')).digest('hex');
  proof.parentBlob = git(frozen,['rev-parse','HEAD:'+PAGE_RECEIPT]);
  return proof;
}

function copyMeasuredPage(live, frozen, proof) {
  if (!proof.page) return;
  const {gitAt, atHead} = require('../tenonrail-island-onboard.cjs');
  const ledger = require('./tenonrail-machine-ledger.cjs');
  const src = fs.readFileSync(path.join(frozen,PAGE_RECEIPT),'utf8');
  const dest = path.join(live,PAGE_RECEIPT);
  const before = fs.readFileSync(dest,'utf8');
  const digest = text => require('node:crypto').createHash('sha256').update(text.replace(/\r\n/g,'\n')).digest('hex');
  if (digest(src) !== proof.page) throw Error('待回写的冻结页面实物已变');
  const same = digest(before) === proof.page;
  if (same && atHead(live,dest,before)) return;
  const git = args => {
    const r=gitAt(live,args);
    if(r.status!==0)throw Error('不能核对主仓页面文件');
    return r.stdout.trim();
  };
  const base = git(['rev-parse','HEAD:'+PAGE_RECEIPT]);
  if (base !== proof.parentBlob || git(['rev-parse',':'+PAGE_RECEIPT]) !== base ||
      (!same && !atHead(live,dest,before))) throw Error('主仓页面回执已由其他工作更新，保留两份');
  if (!same) ledger.replaceTrackedText(dest,before,src);
  const row=ledger.record(live,'apply',PAGE_RECEIPT,{machine:'tenonrail-ship-read-snapshot',
    releaseRun:proof.runId,sourceHead:proof.head,sourceDigest:proof.page});
  if (!row || row.hash !== ledger.hashOfFile(live,PAGE_RECEIPT) || digest(fs.readFileSync(dest,'utf8')) !== proof.page) {
    throw Error('页面归档写入或回读不一致');
  }
}

function syncBack(liveRoot, wt, rels, proof) {
  const out = [];
  (rels && rels.length ? rels : SYNC_BACK).forEach(function (rel) {
    const src = path.join(wt, rel);
    if (!fs.existsSync(src)) return;
    const dest = path.join(liveRoot, rel);
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (rel === PAGE_RECEIPT && proof) {
        if (proof.page && !out.includes('app/mobile/native')) throw Error('同轮镜像未成功交付，保留原有页面锁');
        if (proof.page) {
          const id=JSON.parse(fs.readFileSync(src)).build_id;
          const page=require('../tenonrail-page-build.cjs');
          const expected=page.pageIdentity(path.join(liveRoot,'app/mobile/native'),id);
          const product=require('../../regression/lib/product-root.cjs').productRoot(liveRoot);
          for (const dir of new Set([liveRoot,product])) {
            if (!page.validBundle(path.join(dir,'mobile/www/app/tenonrail'),expected)) throw Error('本轮首包未交付，保留原有页面锁');
          }
        }
        copyMeasuredPage(liveRoot,wt,proof);
      }
      else if (rel === 'app/mobile/native') archiveNativeMirror(liveRoot, src, dest, proof);
      else if (rel === 'dist') archiveDist(src,dest);
      else if (rel === PAGE_RECEIPT) {
        // 旧调用没有本轮凭据。检出自带的历史账不回写，实际新件留在原树。
        const {atHead}=require('../tenonrail-island-onboard.cjs');
        if (!atHead(wt,src,fs.readFileSync(src,'utf8'))) throw Error('页面输出待本轮归档凭据');
      } else fs.cpSync(src, dest, { recursive: true, force: true });
      out.push(rel);
    } catch (e) {
      out.push(rel + '!ERR:' + String((e && e.message) || e).slice(0, 240));
    }
  });
  return out;
}

/**
 * @param {{ root: string, wt?: string }} opts
 */
function teardown(opts) {
  const o = opts || {};
  const live = path.resolve(o.root || path.join(__dirname, '..', '..'));
  const wt = String(o.wt || process.env[ENV_READ] || '').trim();
  clearProcessEnv();
  if (!wt) return { ok: true, skipped: true };
  try {
    if (fs.existsSync(wt)) removeWorktree(live, wt);
    return { ok: true };
  } catch (e) {
    return { ok: false, why: String(e && e.message || e) };
  }
}

function isActive() {
  return process.env[ENV_ISO] === '1' && !!process.env[ENV_READ]
    && fs.existsSync(path.join(process.env[ENV_READ], 'regression', 'run.cjs'));
}


// 为拆仓遗留的机器兼容目录重新安装已存在的文件。只对本次亲自产出的冻结树签收。
// 机器跟踪件、项目私配、联接到项目的文件以及缺少独立来源的文件均不进入此口。
function createMobileProjectionInstaller() {
  const root = fs.realpathSync(path.join(__dirname,'..','..'));
  const project = fs.realpathSync(require('./tenonrail-project-config.cjs').project().projectHome);
  if (!path.relative(root,project)) throw Error('只适用于已拆仓的机器兼容目录');
  const tracked = (cwd,ref) => {
    const result = runGit(cwd,['ls-tree','-r','-z',ref,'--','mobile']);
    if (result.status !== 0) throw Error('移动端 Git 树无法核对');
    const files = new Map();
    for (const line of result.stdout.split('\0')) {
      const m = /^100(?:644|755) blob ([a-f0-9]{40})\t(.+)$/.exec(line);
      if (m) files.set(m[2],m[1]);
    }
    return files;
  };
  const mat = materialize({purpose:'verification',runId:'projection-'+crypto.randomUUID()});
  if (!mat.ok) throw Error(mat.why);
  try {
    const generated = readGenerated(mat.wt,mat.sha,mat.productSha,mat.generatedSha);
    const productFiles = tracked(project,mat.productSha);
    const machineFiles = tracked(root,mat.sha);
    const ledger = require('./tenonrail-machine-ledger.cjs');
    function install(rel) {
      if (!/^mobile\//.test(rel) || rel.includes('\\') || rel.split('/').some(x=>!x || x==='.' || x==='..')
          || machineFiles.has(rel) || /(?:^|\/)(?:node_modules|\.git)(?:\/|$)|\.(?:keystore|jks|pem|key)$|\/(?:signing\.properties|keystore-credentials\.local\.txt|google-services\.json)$/i.test(rel)) throw Error('越出兼容副本范围');
      const dest = path.join(root,rel);
      if (fs.realpathSync(dest)!==dest || !fs.lstatSync(dest).isFile()) throw Error('目标必须是机器仓独立普通文件');
      const old = fs.readFileSync(dest);
      const proof = generated.get(rel) || productFiles.get(rel);
      if (!proof) throw Error('冻结产品与生成清单均未登记该路径');
      let bytes;
      if (generated.has(rel)) {
        const source = path.join(mat.wt,rel);
        if (fs.realpathSync(source)!==source) throw Error('生成件路径越界');
        bytes = fs.readFileSync(source);
        if (artifactHash(bytes)!==proof) throw Error('生成件已变化');
      } else {
        const file = path.join(project,rel);
        if (fs.realpathSync(file)!==file) throw Error('产品件路径越界');
        bytes = fs.readFileSync(file);
        const blob = require('./tenonrail-project-git.cjs').gitAt(project,['cat-file','blob',proof],undefined,null);
        if (blob.status!==0 || !(blob.stdout.equals(bytes) || (!blob.stdout.includes(0)
          && Buffer.from(blob.stdout.toString('utf8')).equals(blob.stdout)
          && Buffer.from(blob.stdout.toString('utf8').replace(/\r?\n/g,'\r\n')).equals(bytes)))) throw Error('登记产品的当前字节偏离冻结 Git 对象');
      }
      const digest = artifactHash(bytes), tmp = dest+'.'+crypto.randomUUID()+'.tmp';
      try {
        fs.writeFileSync(tmp,bytes,{flag:'wx',flush:true});
        fs.chmodSync(tmp,fs.statSync(dest).mode & 0o777);
        if (!old.equals(fs.readFileSync(dest))) throw Error('目标在安装前已变化');
        const relock=require('./tenonrail-ro-guard.cjs').unlockSync(dest);
        try { fs.renameSync(tmp,dest); } finally { relock(); }
      } finally { if (fs.existsSync(tmp)) fs.rmSync(tmp,{force:true}); }
      if (artifactHash(fs.readFileSync(dest))!==digest) throw Error('安装后回读不一致');
      const receipt=ledger.record(root,'apply',rel,{machine:'tenonrail-ship-read-snapshot',
        sourceMachine:mat.sha,sourceProduct:mat.productSha,sourceInventory:mat.generatedSha,sourceObject:proof,sourceBytes:digest});
      if (receipt?.hash!==digest.slice(0,16)) throw Error('兼容副本写账不完整');
      return digest;
    }
    return {install,material:mat,close:()=>teardown({root,wt:mat.wt})};
  } catch(error) {teardown({root,wt:mat.wt});throw error;}
}
module.exports = {
  createMobileProjectionInstaller,
  ENV_READ: ENV_READ,
  ENV_ISO: ENV_ISO,
  ENV_HEAD: ENV_HEAD,
  SEED_DIRS: SEED_DIRS,
  mirrorFailure, buildSnapshotMirror: buildSnapshotMirror,
  needsPageMirror,
  linkHostDeps,
  captureSeedFiles: captureSeedFiles,
  SEED_FILES: SEED_FILES,
  materialize: materialize,
  readGenerated,
  mergeProductTree: mergeProductTree,
  seedUntrackedDocs,
  applyProcessEnv: applyProcessEnv,
  clearProcessEnv: clearProcessEnv,
  patchEnv: patchEnv,
  teardown: teardown,
  isActive: isActive,
  linkHostDeps: linkHostDeps,
  unlinkHostDeps: unlinkHostDeps,
  syncBack: syncBack, archiveNativeAsWriter, activateFrozenPage, pageMeasurement, copyMeasuredPage, isManagedWorktree,
  SYNC_BACK: SYNC_BACK,
  HOST_FILES: HOST_FILES,
};
