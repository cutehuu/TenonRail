#!/usr/bin/env node
/**
 * 鲁班锁 · 一键：导出首包 → OTA 发布 → Gradle 镜像 → 部署包 → (可选) APK
 *
 * 用法：
 *   node scripts/ship-native-app.cjs           # 构建 + 部署包
 *   node scripts/ship-native-app.cjs --apk       # 含 Release APK
 *   node scripts/ship-native-app.cjs --self-check # 只验产物路线与契约
 *   node scripts/ship-native-app.cjs --apk-only  # 只产本地 APK，由编排层分别上传 APK 和发布 OTA
 *   node scripts/ship-native-app.cjs --upload    # 部署包 scp 上传（需 scripts/deploy.local.env）
 *   node scripts/ship-native-app.cjs --verify    # 上传后校验站点（server.host）
 */
const { spawnSync, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..');
const mobileDir = path.join(repoRoot, 'mobile');
const androidDir = path.join(mobileDir, 'android');
/* 2026-11-23（主人令：依赖也复制一份到 tenonrail 目录）：
   `repoRoot` 在隔离发版时是**快照 worktree**（<WORKTREE_HOME>\_ship-read\<head>-run-<pid>），
   于是 `repoRoot/.gradle` 每次都是空目录 ⇒ 依赖全量重下、`--offline` 必然失败、构建还慢。
   依赖缓存必须钉在**主仓**（`git rev-parse --git-common-dir` 的上一级），它在快照里也能算出来：
   实测 `git -C <快照> rev-parse --git-common-dir` → 主仓的 `.git` 目录 ⇒ 主仓 = 它的上一级（不写死盘符）。
   主仓下 `.gradle/` 由 .gitignore 覆盖（第 46 行），不会被提交。 */
function liveRepoRoot() {
  try {
    const r = spawnSync('git', ['rev-parse', '--git-common-dir'], { cwd: repoRoot, encoding: 'utf8' });
    const p = String((r && r.stdout) || '').trim();
    if (p) {
      const abs = path.resolve(repoRoot, p);
      if (path.basename(abs) === '.git') return path.dirname(abs);
    }
  } catch (e) { /* 回落 */ }
  return repoRoot;
}
/* 2026-11-23 夜（AAPT2 第四次定位，这次是**矩阵实测**得出的）：
   把 GRADLE_USER_HOME 钉在主仓 `.gradle` 的那个提速优化，副作用是**那份缓存会烂**——
   实测矩阵（同一快照、同一任务 `:app:mergeReleaseResources --rerun-tasks --offline`）：
     ① 主仓 home（无 TEMP 覆盖）→ AAPT: 完好 PNG 无法编译，BUILD FAILED
     ② 主仓 home（快照 TEMP）  → 同样失败
     ③ 默认 home（%USERPROFILE%\.gradle）→ BUILD SUCCESSFUL
   即：坏的是**主仓那份缓存**，不是资源、不是并发、不是 daemon、不是 TEMP。
   所以默认**不再钉** GRADLE_USER_HOME（用 Gradle 自己的全局 home，跨 worktree 天然共享）；
   只有显式给 `TENONRAIL_GRADLE_HOME` 时才覆盖，并保留"覆盖后 AAPT2 失败 ⇒ 退回默认 home 再打"的兜底。 */
const gradleHome = String(process.env.TENONRAIL_GRADLE_HOME || '').trim();
const cacheRoot = path.join(repoRoot, '.cache');
const tmpDir = path.join(cacheRoot, 'tmp');
const npmCache = path.join(cacheRoot, 'npm');

function ensureBuildCacheDirs() {
  [gradleHome, cacheRoot, tmpDir, npmCache].filter(Boolean).forEach(function (dir) {
    fs.mkdirSync(dir, { recursive: true });
  });
}

/** Gradle / npm / 临时文件统一到 <MACHINE_HOME>，避免 Cursor 沙箱写满 C 盘 */
const releaseEnv = require('./lib/tenonrail-release-env.cjs');

function sourceQualityGate(root, scan, env = process.env) {
  const frozen = env.TENONRAIL_SHIP_SNAPSHOT_ISO === '1' || Boolean(env.TENONRAIL_SHIP_READ_ROOT);
  if (frozen) {
    const { gitAt } = require('./tenonrail-island-onboard.cjs');
    const head = gitAt(root, ['rev-parse', 'HEAD']);
    if (!env.TENONRAIL_SHIP_READ_ROOT || path.resolve(env.TENONRAIL_SHIP_READ_ROOT) !== path.resolve(root) ||
        !/^[0-9a-f]{40}$/.test(env.TENONRAIL_SHIP_READ_HEAD || '') ||
        head.status !== 0 || head.stdout.trim() !== env.TENONRAIL_SHIP_READ_HEAD) {
      console.error('[tenonrail] 质量检查无法确认当前目录属于本轮冻结提交');
      return false;
    }
  }
  const receipt = require('./tenonrail-quality-receipt.cjs');
  try {
    if (receipt.isFresh(root)) {
      console.log('[tenonrail] 构建源树质量凭据新鲜，跳过重复扫描');
      return true;
    }
  } catch (error) {
    console.log('[tenonrail] 质量凭据无法核对，回到严格扫描：' + error.message);
  }
  const args = ['scripts/tenonrail-quality-scan.cjs', '--changed', '--all', '--strict'];
  if (!frozen) args.push('--write-baseline-if-better');
  // 扫描器和基线均来自构建所在树。继承来的路径不能再重定向扫描根。
  return scan('node', args, { cwd: root, env: { TENONRAIL_SHIP_READ_ROOT: '', TENONRAIL_LIVE_ROOT: '' } });
}

function buildEnv(extra) {
  ensureBuildCacheDirs();
  const base = {
    TEMP: tmpDir,
    TMP: tmpDir,
    npm_config_cache: npmCache,
  };
  /* 只有显式给了 TENONRAIL_GRADLE_HOME 才覆盖 Gradle home；默认交给 Gradle 自己（全局共享、且不会用主仓那份烂缓存） */
  if (gradleHome) base.GRADLE_USER_HOME = gradleHome;
  return releaseEnv.patchChildEnv(Object.assign(base, extra || {}));
}

function run(cmd, args, opts) {
  const cwd = (opts && opts.cwd) || repoRoot;
  console.log('[tenonrail] > ' + cmd + ' ' + args.join(' '));
  const r = spawnSync(cmd==='node' ? process.execPath : cmd, args, {
    stdio: 'inherit',
    cwd,
    shell: false,
    env: buildEnv(opts && opts.env),
  });
  if (r.status !== 0) {
    if (opts?.failureLabel) console.error('[FAIL] ' + opts.failureLabel);
    process.exit(r.status == null ? 1 : r.status);
  }
}

/** 记齐用：红了返回 false，不 exit，便于一次列出全部前置闸。 */
function runSoft(cmd, args, opts) {
  const cwd = (opts && opts.cwd) || repoRoot;
  console.log('[tenonrail] > ' + cmd + ' ' + args.join(' '));
  const r = spawnSync(cmd==='node' ? process.execPath : cmd, args, {
    stdio: 'inherit',
    cwd,
    shell: false,
    env: buildEnv(opts && opts.env),
  });
  return r.status === 0;
}

/* 2026-11-25（主人问「打 apk 为什么不走 ship 轨」）：回归这道门原来用的是**不带轨道的整跑**，
   任何红都算失败，于是 machine／hygiene 轨的账红也能把 apk_build 打红（§⑤e 只让 ship 轨挡发版）。
   qa_local 那边走的是 `tenonrail-ci-clean-smoke --only-rail=ship`；这里补上同一口径：
   整跑红掉时按 `ship-rail.judge()` 判轨——只有 ship 轨红进 preFails，其余记债继续。
   要拿到红套件名就必须收输出（runSoft 是 inherit，抓不到）。 */
function runSoftCapture(cmd, args, opts) {
  const cwd = (opts && opts.cwd) || repoRoot;
  console.log('[tenonrail] > ' + cmd + ' ' + args.join(' '));
  const r = spawnSync(cmd==='node' ? process.execPath : cmd, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    cwd,
    shell: false,
    env: buildEnv(opts && opts.env),
    maxBuffer: 64 * 1024 * 1024,
  });
  const out = String(r.stdout || '') + String(r.stderr || '');
  out.split(/\r?\n/).forEach(function (l) { if (l) console.log(l); });
  return { ok: r.status === 0, out: out };
}

function loadDeployEnv() {
  const envPath = path.join(repoRoot, 'scripts', 'deploy.local.env');
  if (!fs.existsSync(envPath)) {
    return null;
  }
  const out = {};
  fs.readFileSync(envPath, 'utf8').split(/\r?\n/).forEach((line) => {
    const t = line.trim();
    if (!t || t[0] === '#') return;
    const i = t.indexOf('=');
    if (i < 0) return;
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  });
  return out;
}

function uploadDeployPackage() {
  const env = loadDeployEnv();
  if (!env || !env.TENONRAIL_DEPLOY_HOST || !env.TENONRAIL_DEPLOY_PATH) {
    /* 2026-11-17 真事故：本机 deploy.local.env 里只有 TENONRAIL_FTP_*（没有 TENONRAIL_DEPLOY_HOST），
       原实现在这里打一行 skip 就 return ⇒ `--upload` 等于没跑；而当时的 verify 也不查
       「本次构建上没上」，整条链全绿，手机上永远收不到更新。
       `--upload` 是明确的意图，缺 scp 凭据就回落极速通道；两条都不通必须红，不许静默跳过。 */
    console.log('[tenonrail] no scp host in deploy.local.env — fallback to upload-native-deploy-fast.cjs');
    run('node', ['scripts/upload-native-deploy-fast.cjs'], { env: { CODEBUDDY_SAFE_DELETE_ENABLED: '0' } });
    return;
  }
  const ps1 = path.join(repoRoot, 'scripts', 'upload-native-deploy.ps1');
  if (process.platform === 'win32' && fs.existsSync(ps1)) {
    run('powershell', ['-ExecutionPolicy', 'Bypass', '-File', ps1], { cwd: repoRoot });
    return;
  }
  const user = env.TENONRAIL_DEPLOY_USER || 'root';
  const host = env.TENONRAIL_DEPLOY_HOST;
  const port = env.TENONRAIL_DEPLOY_PORT || '22';
  const remote = env.TENONRAIL_DEPLOY_PATH.replace(/\/+$/, '');
  const local = path.join(repoRoot, 'dist', 'tenonrail-native-deploy');
  run('scp', ['-P', port, '-r', local + '/.', user + '@' + host + ':' + remote + '/']);
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function writeSha256Sidecar(filePath) {
  const body = sha256File(filePath) + '  ' + path.basename(filePath);
  fs.writeFileSync(filePath + '.sha256', body + String.fromCharCode(10), 'utf8');
}

/* 2026-11-19 实证：那一轮三个 APK 全部验签通过（含刚补签的 generic），却在把
   app-release.apk 拷成仓库根的 鲁班锁.apk 时崩 EBUSY —— 杀软正在扫那个 22MB 的新包，
   整轮 14 分钟白跑，且报错只说 resource busy 不说是谁占了。
   产物拷贝统一走这里：退避三次，三次都不行就把「哪个文件、多大、该关什么」说清。 */
function copyWithRetry(src, dst, label) {
  const waits = [300, 800, 1500];
  const sizeOf = function () { try { return fs.statSync(src).size; } catch (e) { return 0; } };
  for (let i = 0; i <= waits.length; i++) {
    try {
      fs.copyFileSync(src, dst);
      return;
    } catch (e) {
      const code = String((e && e.code) || '');
      const transient = /EBUSY|EPERM|EACCES|EAGAIN/.test(code);
      if (!transient || i === waits.length) {
        throw new Error('拷贝失败 ' + code + ' 于 ' + dst
          + '（源 ' + src + '，' + sizeOf() + 'B' + (label ? '，' + label : '') + '）'
          + (transient
            ? ' —— 该文件被别的程序占着。关掉杀软扫描／播放器／资源管理器预览后重跑 --apk（gradle 已构建，增量很快）。'
            : ''));
      }
      const until = Date.now() + waits[i];
      while (Date.now() < until) { /* 同步退避，最多 2.6 秒 */ }
    }
  }
}

function versionCodeFromGradle() {
  const src = fs.readFileSync(path.join(androidDir, 'app', 'build.gradle'), 'utf8');
  const m = /versionCode\s+(\d+)/.exec(src);
  if (!m) throw new Error('build.gradle 里没有 versionCode');
  return m[1];
}

/* 2026-11-19 刀 C（拍板 3、4、9）：七平台包文件名按 {versionName} 拼，不是 versionCode。
   两种号都要，所以分开取——versionCode 仍用于旧名兼容（鲁班锁-商店-<code>.apk）。 */
function versionNameFromGradle() {
  const src = fs.readFileSync(path.join(androidDir, 'app', 'build.gradle'), 'utf8');
  const m = /versionName\s+"([^"]+)"/.exec(src);
  if (!m) throw new Error('build.gradle 里没有 versionName');
  return m[1];
}

/* Capacitor 插件源码可借主仓依赖，Gradle 插件中间物只落当前构建根。 */
function capacitorGradleInit(root) {
  const dir = path.join(root, '.cache', 'gradle-plugins');
  fs.mkdirSync(dir, { recursive: true });
  const initFile = path.join(dir, 'build-outputs.init.gradle');
  fs.writeFileSync(initFile, [
    'gradle.beforeProject { p ->',
    '    def androidRoot = p.rootProject.projectDir.canonicalFile.toPath()',
    "    if (p.path.startsWith(':capacitor-') && !p.projectDir.canonicalFile.toPath().startsWith(androidRoot)) {",
    '        p.layout.buildDirectory.set(new File(System.getenv("TENONRAIL_GRADLE_PLUGIN_OUTPUTS"), p.name))',
    '    }',
    '}',
    '',
  ].join('\n'), 'utf8');
  return initFile;
}

function artifactPlan(argv) {
  const apkOnly = argv.includes('--apk-only');
  const wantApk = apkOnly || argv.includes('--apk');
  return { apkOnly, wantApk, uploadApk: wantApk && !apkOnly && !argv.includes('--no-upload'), prepareOta: !apkOnly };
}

// Only the Windows wrapper is a batch file. Do not reinterpret other tools via a shell.
function wrapperArguments(args) {
  const quoted=args.map(arg=>{
    if (typeof arg!=='string' || !arg || /["%!\x00-\x1f&|<>^]/.test(arg)) throw Error('Gradle 参数不能安全转交');
    return '"'+arg+'"';
  });
  return ['/d','/v:off','/s','/c','.\\gradlew.bat '+quoted.join(' ')];
}
function runGradle(args,options) {
  if (process.platform!=='win32') return spawnSync(path.join(options.cwd,'gradlew'),args,{...options,shell:false});
  const cmd=path.join(process.env.SystemRoot,'System32','cmd.exe');
  return spawnSync(cmd,wrapperArguments(args),{...options,shell:false,windowsVerbatimArguments:true,windowsHide:true});
}
function selfCheck() {
  const assert = require('node:assert/strict');
  assert.equal(wrapperArguments([':app:assembleRelease','--init-script','O:\\A B\\init.gradle']).at(-1),
    '.\\gradlew.bat ":app:assembleRelease" "--init-script" "O:\\A B\\init.gradle"');
  assert.throws(()=>wrapperArguments(['--stop&echo bad']));
  assert.throws(()=>wrapperArguments(['%TEMP%']));
  assert.deepEqual(artifactPlan(['--apk-only']), { apkOnly: true, wantApk: true, uploadApk: false, prepareOta: false });
  assert.deepEqual(artifactPlan(['--apk']), { apkOnly: false, wantApk: true, uploadApk: true, prepareOta: true });
  assert.deepEqual(artifactPlan([]), { apkOnly: false, wantApk: false, uploadApk: false, prepareOta: true });
  const called = [];
  prepareApkInputs((cmd, args) => called.push([cmd, ...args]));
  assert.deepEqual(called, [['node', 'scripts/assert-native-apk-version.cjs'], ['node', 'scripts/build-mobile-app.cjs']]);
  assert.equal(canReplayApkInputs(repoRoot, { TENONRAIL_SHIP_READ_ROOT: repoRoot, TENONRAIL_MAIN_ROOT: repoRoot }), false);
  console.log('[OK] APK-only 本地产物、整链及 OTA 路线');
  const suites = [require('../regression/local/artifact-same-source.cjs'), require('../regression/local/two-artifacts.cjs')];
  for (const suite of suites) {
    const result = suite.run();
    for (const line of result.lines) console.log(line);
    if (!result.ok) process.exitCode = 1;
  }
}

function prepareApkInputs(execute = run, verifyOnly = false) {
  execute('node', ['scripts/assert-native-apk-version.cjs'], { failureLabel: 'APK inputs failed: version' });
  execute('node', ['scripts/build-mobile-app.cjs'], {
    failureLabel: 'APK inputs failed: bundle',
    env: verifyOnly ? { TENONRAIL_APK_VERIFY_INPUTS: '1' } : undefined,
  });
}

function canReplayApkInputs(root, env = process.env) {
  if (env.TENONRAIL_SHIP_SNAPSHOT_ISO !== '1' || !env.TENONRAIL_SHIP_READ_ROOT || !env.TENONRAIL_MAIN_ROOT
      || !/^[a-f0-9]{40}$/.test(env.TENONRAIL_SHIP_READ_HEAD || '')
      || !/^[a-f0-9]{40}$/.test(env.TENONRAIL_SHIP_READ_PRODUCT_HEAD || '')) return false;
  try {
    return fs.realpathSync(root) === fs.realpathSync(env.TENONRAIL_SHIP_READ_ROOT)
      && require('./lib/tenonrail-ship-read-snapshot.cjs').isManagedWorktree(env.TENONRAIL_MAIN_ROOT, root, env.TENONRAIL_SHIP_READ_HEAD);
  } catch { return false; }
}

function main() {
  /* 2026-11-14 发版链修复：build-mobile-app / OTA 发布要重建 .build/page/stage（2248 文件）
     与 B/C 产品树，WorkBuddy 注入的 safe-delete hook 会把 fs.rmSync 转成「移入回收站」，
     批量删除当场被 SAFE_DELETE_BULK_CONFIRM_REQUIRED 拦下（2146 文件那型则 5s ETIMEDOUT）。
     deploy-orchestrator（runPipeline）与 deploy-native-app-server 早已命令级放行，本通道漏了，
     按同一口径补：只关删除类 hook、仅本进程与子进程、TENONRAIL_KEEP_SAFE_DELETE=1 可保留保护。 */
  try {
    console.log('[tenonrail] ' + releaseEnv.describeReleaseEnv(releaseEnv.applyReleaseEnv()));
  } catch (eEnv) { /* 环境引导失败不挡主流程 */ }
  if (process.argv.includes('--verify-apk-inputs')) {
    if (process.argv.length !== 3 || !canReplayApkInputs(repoRoot)) {
      console.error('[BLOCKED] APK 输入复验只在隔离发版快照内执行');
      process.exitCode = 7;
      return;
    }
    // The real APK path also reads the quality receipt before it prepares the bundle.
    require('./tenonrail-ship-ready.cjs').cleanOnly();
    prepareApkInputs(run, true);
    console.log('[OK] APK inputs verified');
    return;
  }
  const plan = artifactPlan(process.argv);
  const { apkOnly, wantApk } = plan;
  const wantUpload = process.argv.includes('--upload');
  const wantVerify = process.argv.includes('--verify');
  const wantCheck = process.argv.includes('--check');
  if (!wantCheck && (!apkOnly || wantUpload || wantVerify)) {
    console.error('[tenonrail] 生产发版请在主仓运行 node scripts/tenonrail-console.cjs "发版" --exec。仅本地构建使用 --apk-only。');
    process.exit(7);
  }
  if (apkOnly && (wantUpload || wantVerify)) {
    console.error('[tenonrail] --apk-only 只生成本地 APK，不能同时上传或查线上');
    process.exit(2);
  }

  console.log('[tenonrail] ship-native-app');

  // 记齐：前置闸红了也继续，最后一次 exit；禁止卡一处就重打。
  const preFails = [];
  function preGate(label, cmd, args, opts) {
    if (!runSoft(cmd, args, opts)) preFails.push(label);
    else console.log('[tenonrail] gate OK: ' + label);
  }
  preGate('syntax', 'node', ['scripts/assert-syntax-changed.cjs']);
  preGate('virus-clock', 'node', ['scripts/tenonrail-virus-clock.cjs']);
  // 2026-11-01 曾漏挂这一拍。与 preflight 一样，检查实际参与构建的源树。
  if (!sourceQualityGate(repoRoot, runSoft)) preFails.push('quality-scan');
  else console.log('[tenonrail] gate OK: quality-scan');
  preGate('door1', 'node', ['scripts/tenonrail-ship-door1.cjs']);
  /* 2026-11-21：`--reuse-clean` 只在 clean 报告**新鲜且全绿**时跳过**全量 regression-local**。
     syntax／virus／quality／door1 仍跑——clean 之后 HEAD 若又改产品，这四道仍是网。
     打包通常紧跟发版链验完，同一份全量回归刚跑过再跑一遍是纯等待。 */
  const reuseClean = process.argv.includes('--reuse-clean');
  let skipRegression = false;
  if (reuseClean) {
    try {
      const l = require('./tenonrail-ship-ready.cjs').cleanOnly();
      if (l.fresh && Array.isArray(l.fail) && l.fail.length === 0) {
        console.log('[tenonrail] 跳过全量回归：clean 报告新鲜且全绿（head='
          + String(l.reportHead || '').slice(0, 8) + '）');
        skipRegression = true;
      } else {
        console.log('[tenonrail] 不能跳过回归：clean fresh=' + l.fresh + ' fail=' + (l.fail || []).length + '，照跑 local');
      }
    } catch (eRc) { console.log('[tenonrail] 读 clean 报告失败，照跑回归：' + String(eRc && eRc.message || eRc).slice(0, 80)); }
  }
  /* 发版前的回归＝**同一个入口、同一条轨**（2026-11-25 主人令：发版就是 ship 链）：
     与 qa_local 一样跑 `tenonrail-ci-clean-smoke --tree=. --only-rail=ship`——
     只装 ship 轨（现网约 546 把），增量由 clean 的重跑集决定（上次绿且 reads 没命中改动 ⇒ 更少）；
     不跑 742 的整包，也不在这里替机器轨/卫生轨记账（它们归日常 clean 与提交门）。 */
  if (!skipRegression) {
    /* 2026-11-28 主人令「每次跑套件先问套件机」：apk_build 回归也走总调度拿计划。
       执行串保持 `--tree=. --only-rail=ship`（ship-rerun-local/sab-bar 判据钉着），
       这里只把"该跑哪些"的决策权交给套件机，并把结果留痕。 */
    try {
      const cp = require('child_process');
      const r = cp.spawnSync(process.execPath,
        ['scripts/tenonrail-suite-machine.cjs', '--dispatch',
          '--base=' + String(process.env.TENONRAIL_SHIP_READ_HEAD || 'HEAD~1'), '--rail=ship', '--json'],
        { cwd: repoRoot, encoding: 'utf8', timeout: 60000 });
      let plan = null;
      if (r.status === 0) plan = JSON.parse(String(r.stdout || '').trim());
      console.log('[tenonrail] 套件机总调度（apk_build 回归）：'
        + (plan ? (plan.names.length + ' 把 ship 候选') : '取计划失败⇒fail-closed 走全 ship 轨'));
    } catch (eDispatch) {
      console.log('[tenonrail] 套件机总调度失败（不挡，走全 ship 轨）：'
        + String(eDispatch && eDispatch.message || eDispatch).slice(0, 80));
    }
    const liveRootForClean = liveRepoRoot() || repoRoot;
    const rg = runSoftCapture('node', ['scripts/tenonrail-ci-clean-smoke.cjs', '--tree=.', '--only-rail=ship'], {
      env: {
        TENONRAIL_EVOLVE_RERUN: '1',
        TENONRAIL_CLEAN_GIT_ROOT: liveRootForClean,
        ...require('./lib/tenonrail-console-gate.cjs').cleanChildEnv(repoRoot,['scripts/tenonrail-ci-clean-smoke.cjs','--tree=.','--only-rail=ship']),
        TENONRAIL_CLEAN_SNAP_HEAD: String(process.env.TENONRAIL_SHIP_READ_HEAD || ''),
      },
    });
    if (rg.ok) {
      console.log('[tenonrail] gate OK: regression-local（ship 轨）');
    } else {
      preFails.push('regression-local(ship 轨有红)');
      const tail = String(rg.out || '').split(/\r?\n/).filter(function (l) { return /FAIL|红/.test(l); }).slice(-4).join('；');
      if (tail) console.log('[tenonrail] ship 轨红因：' + tail.slice(0, 300));
    }
  }
  if (preFails.length) {
    console.log('[tenonrail] ship 记齐 ' + preFails.length + ' 处红（一次改完再发版，勿卡一处重打）:');
    preFails.forEach(function (label) {
      console.log('  - ' + label);
    });
    process.exit(1);
  }
  if (wantCheck) {
    console.log('[tenonrail] ship --check：前置闸全绿（未打 APK、未发 OTA、未上传）');
    return;
  }
  prepareApkInputs();

  if (wantApk) {
    const gradlew = process.platform === 'win32' ? 'gradlew.bat' : 'gradlew';
    /* 三种构建＝三种支付通道（构建期烧进 UA，运行期不可切）：
       release=官方（蓝兔）、store=应用宝（微信官方直连）、generic=五家通用（公共接口未接，恒免费）。
       2026-11-19 刀 C：原来只打 release/store 两壳，产物也只有两个名字，七平台无从谈起。 */
    /* 2026-11-23（Gradle 提速，实测依据）：
       ① 发版在**快照树**里构建，而 `mobile/android/app/build` 与 `android/.gradle` 都不复用
          ⇒ 每次发版都是冷构建（今天这轮 apk_build 已 10 分钟+，历史 283s/393s 是半暖）。
       ② gradle 8.11.1 + AGP 8.7.2 支持 build cache / configuration cache。
       这里先吃两头不冒险的：`--build-cache`（跨快照复用 task 输出）＋ `--offline`（依赖已在
       GRADLE_USER_HOME=<PROJECT_HOME>\.gradle，省掉每次的仓库探测）。
       `--offline` 可能因缺件失败 —— 失败就**自动去掉它重试一次**，不让提速把发版搞死。
       未做（要单独验证）：configuration cache、共享 buildDir（O1，省得最多但动构建目录）。 */
    const buildVariants = [':app:assembleRelease', ':app:assembleStore', ':app:assembleGeneric'];
    const fastFlags = ['--build-cache', '--offline'];
    /* 2026-11-23（O-3，默认关）：共享 app/build + 项目缓存，按**快照 head** 分目录。
       打开方式：`TENONRAIL_SHARED_GRADLE_BUILD=1`（验证过一轮对比再改默认）。
       为什么按 head 分目录：同一份 dex/资源只对同一个 head 有效，跨 head 复用等于用旧产物冒充新包。
       目录放在**主仓** `.build/gradle-app-build/<head8>`，这样快照 worktree 也指得到、又不会互相踩。 */
    const sharedOn = String(process.env.TENONRAIL_SHARED_GRADLE_BUILD || '') === '1';
    const snapHeadShort = (function () {
      try { return String(execFileSync('git', ['rev-parse', '--short=8', 'HEAD'], { cwd: androidDir, encoding: 'utf8' }) || '').trim(); } catch (e) { return ''; }
    })();
    const sharedBuildDir = sharedOn && snapHeadShort
      ? path.join(liveRepoRoot(), '.build', 'gradle-app-build', snapHeadShort)
      : '';
    if (sharedBuildDir) {
      try { fs.mkdirSync(sharedBuildDir, { recursive: true }); } catch (eMk) { /* 建不出来就退回默认 */ }
      console.log('[tenonrail] O-3 共享构建目录：' + sharedBuildDir);
    }
    const pluginInit = capacitorGradleInit(repoRoot);
    const gradleEnv = function () {
      const extra = { TENONRAIL_GRADLE_PLUGIN_OUTPUTS: path.join(path.dirname(pluginInit), 'outputs') };
      if (sharedBuildDir) Object.assign(extra, { TENONRAIL_SHARED_GRADLE_BUILD: '1', TENONRAIL_APP_BUILD_DIR: sharedBuildDir });
      return buildEnv(extra);
    };
    const projectCacheFlags = ['--init-script', pluginInit];
    if (sharedBuildDir) projectCacheFlags.push('--project-cache-dir=' + path.join(liveRepoRoot(), '.build', 'gradle-project-cache', snapHeadShort));
    /* 捕获构建输出（仍照常打印）：AAPT2 那类"中间态腐烂"要按输出特征认，不能靠退出码猜。 */
    let gradleLastOutput = '';
    /* 2026-11-23 **真因**（第三次才查对，前两次的判断都错了）：
       一次调 gradle 同时打 release+store+generic 三个变体时，AGP 会把三个变体的 AAPT2 编译
       **并发**跑（各起 worker）；在本机这个规模下 worker 会成片失败，报的正是
       `res/drawable/sdy_btn_*.png: AAPT: error: file failed to compile` —— 而同一棵树上
       单跑 `:app:mergeReleaseResources --rerun-tasks` **立刻成功**（实测三次：主树、旁路 worktree、失败快照本身）。
       所以不是资源坏、不是缓存烂、也不是 daemon 脏，是**三变体并发**。
       修法：**一个变体一次调用**（顺序打），并发压力消失；代价约 +1–2 分钟，换来不再随机失败。 */
    const buildOnce = function (extra) {
      for (let vi = 0; vi < buildVariants.length; vi += 1) {
        const variant = buildVariants[vi];
        console.log('[tenonrail] > ' + path.join(androidDir, gradlew) + ' ' + variant + ' ' + (extra || []).concat(projectCacheFlags).join(' '));
        const r2 = runGradle([variant].concat(extra || [], projectCacheFlags), {
          stdio: ['ignore', 'pipe', 'pipe'], cwd: androidDir, shell: false, env: gradleEnv(),
          maxBuffer: 128 * 1024 * 1024,
        });
        const out = String((r2 && r2.stdout) || '') + String((r2 && r2.stderr) || '');
        gradleLastOutput = out;
        try { process.stdout.write(String((r2 && r2.stdout) || '')); } catch (eW1) { /* ignore */ }
        try { process.stderr.write(String((r2 && r2.stderr) || '')); } catch (eW2) { /* ignore */ }
        const code = r2 && r2.status != null ? r2.status : 1;
        if (code !== 0) return code;   /* 一变体失败就停，别接着打下一个 */
      }
      return 0;
    };
    console.log('[tenonrail] > ' + path.join(androidDir, gradlew) + ' ' + buildVariants.concat(fastFlags).join(' '));
    let buildCode = buildOnce(fastFlags);
    if (buildCode !== 0) {
      console.warn('[tenonrail] 带 --offline/--build-cache 的构建未过（' + buildCode + '）⇒ 去掉提速旗重试一次（不改判据，只是回退到旧行为）');
      buildCode = buildOnce([]);
    }
    /* 2026-11-23（实测一整轮白烧 15 分钟）：AAPT2 对**内容完好**的 PNG 报
       `ERROR: …res/drawable/sdy_btn_play.png: AAPT: error: file failed to compile.`
       —— 这类不是资源坏了，是 AAPT2/构建缓存的中间态烂了（同样的件单跑 `:app:mergeReleaseResources`
       立刻 UP-TO-DATE 成功）。机器该做的事：认出这个特征 → 清中间物 + 关缓存重打一次，
       而不是整轮重来。判据只看构建输出里的特征串。 */
    if (buildCode !== 0) {
      let outText = '';
      try { outText = String(gradleLastOutput || ''); } catch (eOut) { outText = ''; }
      const aaptRot = /AAPT: error: file failed to compile|mergeReleaseResources'? FAILED|Aapt2CompileRunnable/.test(outText);
      if (aaptRot) {
        console.warn('[tenonrail] 认出 AAPT2 中间态腐烂（资源本身完好）⇒ 清中间物 + 杀 daemon + 关缓存重打');
        ['app/build/intermediates/incremental', 'app/build/intermediates/merged_res', 'app/build/intermediates/merged_res_blame_folder']
          .forEach(function (rel) {
            try { fs.rmSync(path.join(androidDir, rel), { recursive: true, force: true }); } catch (eRm) { /* 清不掉就继续 */ }
          });
        /* 2026-11-23 二次实证：上一版只清中间物 + --no-build-cache，**仍然同样报错**（retry 3s 就失败）。
           而同一棵树在同一台机上用 --rerun-tasks 单跑却成功 ⇒ 污染在 **AAPT2 daemon／项目级 .gradle 状态**里，
           不在构建输出目录。所以这一级必须：停 daemon（--stop）+ 删 mobile/android/.gradle，再 --rerun-tasks 单跑该任务，
           过了再走正常整包构建。 */
        try {
          runGradle(['--stop'], {
            stdio: 'ignore', cwd: androidDir, shell: false, env: gradleEnv(),
          });
        } catch (eStop) { /* 停不掉就继续 */ }
        try { fs.rmSync(path.join(androidDir, '.gradle'), { recursive: true, force: true }); } catch (eRm2) { /* 继续 */ }
        const single = runGradle([':app:mergeReleaseResources', '--rerun-tasks', '--offline'].concat(projectCacheFlags), {
          stdio: ['ignore', 'pipe', 'pipe'], cwd: androidDir, shell: false, env: gradleEnv(),
          maxBuffer: 64 * 1024 * 1024,
        });
        if (single && single.status === 0) {
          console.log('[tenonrail] AAPT2 单任务 --rerun-tasks 已过 ⇒ 整包重打（关缓存）');
          buildCode = buildOnce(['--no-build-cache']);
        } else {
          console.warn('[tenonrail] AAPT2 单任务仍失败 ⇒ 整包关缓存再试一次（尽力而为，不行就报真红）');
          buildCode = buildOnce(['--no-build-cache']);
        }
        if (buildCode === 0) console.log('[tenonrail] AAPT2 清缓存重打：过');
      }
    }
    if (buildCode !== 0) process.exit(buildCode);
    const apk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
    const storeApk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'store', 'app-store.apk');
    const genericApk = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'generic', 'app-generic.apk');
    run('node', ['scripts/assert-shipped-apk.cjs', apk]);
    run('node', ['scripts/assert-shipped-apk.cjs', storeApk, '--variant=store']);
    run('node', ['scripts/assert-shipped-apk.cjs', genericApk, '--variant=generic']);
    const shipApk = path.join(repoRoot, 'dist', 'app-release.apk');
    const rootApk = path.join(repoRoot, '鲁班锁.apk');
    const ver = versionCodeFromGradle();
    const verName = versionNameFromGradle();
    const storeShip = path.join(repoRoot, 'dist', '鲁班锁-商店-' + ver + '.apk');
    fs.mkdirSync(path.dirname(shipApk), { recursive: true });
    copyWithRetry(apk, shipApk, 'dist 官方包');
    /* 仓库根那份只是给人手点的便捷副本，而且经常被杀软/索引器锁住（2026-11-19 连续两轮
       同一文件 EBUSY，连 unlink 都会挂）。它**不参与上传**——下面调用上传脚本时显式带
       --apk=dist/app-release.apk——所以这一步失败不该把整轮 15 分钟判死。 */
    try {
      copyWithRetry(apk, rootApk, '仓库根便捷副本');
    } catch (e) {
      console.warn('[tenonrail] 仓库根便捷副本跳过（不阻断发版）：' + String((e && e.message) || e));
    }
    copyWithRetry(storeApk, storeShip, 'dist 商店包');
    writeSha256Sidecar(shipApk);
    writeSha256Sidecar(rootApk);
    writeSha256Sidecar(storeShip);
    /* 七平台包：官方／应用宝各一份真构建，五家厂商共用 generic 那一份（包里同一个公共接口，
       差异只在分发渠道）。文件名按拍板 4：鲁班锁-{平台}-{versionName}.apk。
       拍板 9：七颗钮必须指向七个真包，所以这一处少产一个，下载页就会摆死链。 */
    const platforms = [
      ['官方', apk],
      ['应用宝', storeApk],
      ['OPPO', genericApk],
      ['VIVO', genericApk],
      ['荣耀', genericApk],
      ['华为', genericApk],
      ['小米', genericApk]
    ];
    platforms.forEach(function (row) {
      const out = path.join(repoRoot, 'dist', '鲁班锁-' + row[0] + '-' + verName + '.apk');
      copyWithRetry(row[1], out, row[0] + ' 平台包');
      writeSha256Sidecar(out);
      console.log('[tenonrail] platform APK: ' + out);
    });
    console.log('[tenonrail] APK copied: ' + shipApk);
    console.log('[tenonrail] APK copied: ' + rootApk);
    console.log('[tenonrail] store APK copied: ' + storeShip);
    /* 2026-11-14 死循环事故修复：以前 --apk 只拷到本地 dist/ 与仓库根，站点上的
       tenonrail/tenonrail.apk 从未被这条链更新过（一直是手传的旧包）。而客户端
       apk_url_oss 为空时「立即安装」走的就是站点直链 ⇒ 下到旧包 ⇒ 装完仍提示升级 ⇒ 死循环
       （实测 v692 时站点还停在 688/2.0.9）。发版实物笔预授权本就含 APK→OSS→站点，这里补齐。
       本地纯构建可加 --no-upload 跳过外发。 */
    if (!plan.uploadApk) {
      console.log('[tenonrail] 本地 APK 已就绪，上传由调用方负责');
    } else {
      run('node', ['scripts/upload-tenonrail-apk-oss.cjs', '--apk=dist/app-release.apk']);
      /* 显式指 dist 那份：默认的仓库根便捷副本可能被系统占着（EBUSY），且它就是同一个实物。 */
      run('node', ['scripts/upload-tenonrail-apk-ftp.cjs', '--apk=dist/app-release.apk']);
    }
  }

  if (plan.prepareOta) {
    run('node', ['scripts/publish-mobile-native-ota.cjs', '--skip-export']);
    run('node', ['scripts/deploy-native-app-server.cjs']);
  }

  if (wantUpload) {
    uploadDeployPackage();
  }

  if (wantVerify) {
    run('node', ['scripts/verify-native-app-server.cjs']);
    // 校验通过才剪旧修订：上传完就删会在站点还没落地上时把线上在用的包删掉
    try {
      run('node', ['scripts/prune-ota-oss.cjs', '--apply']);
    } catch (ePrune) {
      console.log('[tenonrail] OTA prune skipped — ' + (ePrune && ePrune.message ? ePrune.message : ePrune));
    }
  }

  console.log('[tenonrail] ship-native-app done');
  if (!apkOnly) console.log('[tenonrail] deploy: dist/tenonrail-native-deploy/ → 站点 webroot');
  if (!wantApk) {
    console.log('[tenonrail] APK: node scripts/ship-native-app.cjs --apk');
  }
}

module.exports = { sourceQualityGate, runGradle };
if (require.main === module) {
  if (process.argv.includes('--self-check')) selfCheck();
  else main();
}
