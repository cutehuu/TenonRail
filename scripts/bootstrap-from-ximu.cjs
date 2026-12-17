#!/usr/bin/env node
/**
 * 鲁班锁 · 从鲁班锁复制 scripts + mobile 并做品牌/路径替换
 *
 * 2026-12-10 产生端防护改造（原因：12-09 两次无参调用误删整棵 scripts/）：
 *   · 无参 = dry-run，只打印将删清单，绝不删树、绝不写盘；
 *   · --apply 才真执行；删除前校验源目录存在、目标落在允许根内；
 *   · --self-check 在一次性临时目录里跑行为判据，不碰真树。
 *
 * 用法：
 *   node scripts/bootstrap-from-other-project.cjs                  # dry-run（默认，零写入）
 *   node scripts/bootstrap-from-other-project.cjs --apply          # 真执行
 *   node scripts/bootstrap-from-other-project.cjs --self-check     # 自证
 */
'use strict';
const TENONRAIL_HOST = require('./lib/tenonrail-project-config.cjs').host();
const fs = require('fs');
const os = require('os');
const path = require('path');

const XIMU_ROOT = path.resolve(__dirname, '..', '..', 'your-project');
const TENONRAIL_ROOT = path.resolve(__dirname, '..');

/** 仅跳过仓库根级业务目录；勿跳过 mobile/android/app */
const SKIP_DIRS = new Set([
  'node_modules',
  '.gradle',
  'build',
  '.git',
  'dist',
  '.cache',
  '6yao',
  'qimen',
  'meihua',
  'bazi',
  'luopan',
  'jiuxing',
  'goldpnl',
  'notes',
  'record-shell',
  'sync',
]);

const SKIP_FILES = new Set([
  'deploy.local.env',
  '鲁班锁.apk',
  'tenonrail_db_config.local.php',
]);

const REPLACEMENTS = [
  [/tenonrail-native-deploy\.zip/g, 'tenonrail-native-deploy.zip'],
  [/tenonrail-native-deploy/g, 'tenonrail-native-deploy'],
  [/com\.ximua\.app/g, 'com.tenonrail.app'],
  [/ximua\.com/g, TENONRAIL_HOST],
  [/X-TenonRail-App/g, 'X-TenonRail-App'],
  [/TenonRailApp\//g, 'TenonRailApp/'],
  [/tenonrailNativeOta/g, 'tenonrailNativeOta'],
  [/tenonrail-app-config/g, 'tenonrail-app-config'],
  [/TENONRAIL_APP_CONFIG/g, 'TENONRAIL_APP_CONFIG'],
  [/TENONRAIL_DEPLOY_/g, 'TENONRAIL_DEPLOY_'],
  [/TENONRAIL_FTP_/g, 'TENONRAIL_FTP_'],
  [/TENONRAIL_REGRESSION_/g, 'TENONRAIL_REGRESSION_'],
  [/TENONRAIL_EXPECT_REVISION/g, 'TENONRAIL_EXPECT_REVISION'],
  [/app\/your-project/g, 'app/tenonrail'],
  [/tenonrail_offline_v1/g, 'tenonrail_offline_v1'],
  [/tenonrailNativeApp/g, 'tenonrailNativeApp'],
  [/tenonrail_native_/g, 'tenonrail_native_'],
  [/tenonrail_deploy_/g, 'tenonrail_deploy_'],
  [/tenonrail_session/g, 'tenonrail_session'],
  [/tenonrail_db_/g, 'tenonrail_db_'],
  [/tenonrail_html_/g, 'tenonrail_html_'],
  [/tenonrail_rate_/g, 'tenonrail_rate_'],
  [/tenonrail_offline_/g, 'tenonrail_offline_'],
  [/鲁班锁\.apk/g, '鲁班锁.apk'],
  [/鲁班锁 Android/g, '鲁班锁 Android'],
  [/鲁班锁 App/g, '鲁班锁 App'],
  [/鲁班锁 ·/g, '鲁班锁 ·'],
  [/鲁班锁 /g, '鲁班锁 '],
  [/鲁班锁/g, '鲁班锁'],
  [/\[tenonrail\]/g, '[tenonrail]'],
  [/tenonrail-mobile/g, 'tenonrail-mobile'],
  [/package\.json" name": "tenonrail-mobile"/g, 'package.json" name": "tenonrail-mobile"'],
];

function shouldSkip(rel) {
  const norm = rel.replace(/\\/g, '/');
  if (/^app\//.test(norm) && !/^app\/(tenonrail|mobile\/native)\//.test(norm)) {
    return true;
  }
  const parts = rel.split(/[/\\]/);
  for (const p of parts) {
    if (SKIP_DIRS.has(p)) return true;
  }
  const base = path.basename(rel);
  if (SKIP_FILES.has(base)) return true;
  if (base.endsWith('.apk')) return true;
  if (base.endsWith('.local.php')) return true;
  return false;
}

function copyDir(src, dest, relBase) {
  if (!fs.existsSync(src)) {
    console.warn('[tenonrail] skip missing:', src);
    return 0;
  }
  fs.mkdirSync(dest, { recursive: true });
  let count = 0;
  for (const name of fs.readdirSync(src)) {
    const srcPath = path.join(src, name);
    const rel = path.join(relBase, name).replace(/\\/g, '/');
    if (shouldSkip(rel)) continue;
    const destPath = path.join(dest, name);
    const st = fs.statSync(srcPath);
    if (st.isDirectory()) {
      count += copyDir(srcPath, destPath, rel);
    } else {
      fs.copyFileSync(srcPath, destPath);
      count++;
    }
  }
  return count;
}

function transformFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const textExts = new Set([
    '.cjs', '.js', '.json', '.php', '.html', '.css', '.md', '.gradle',
    '.properties', '.xml', '.ts', '.tsx', '.ps1', '.env', '.example',
  ]);
  if (!textExts.has(ext) && !filePath.endsWith('capacitor.config.json')) return;
  let text = fs.readFileSync(filePath, 'utf8');
  let changed = false;
  for (const [re, rep] of REPLACEMENTS) {
    if (re.test(text)) {
      text = text.replace(re, rep);
      changed = true;
    }
  }
  if (changed) fs.writeFileSync(filePath, text, 'utf8');
}

function walkTransform(dir) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (!SKIP_DIRS.has(name)) walkTransform(p);
    } else {
      transformFile(p);
    }
  }
}

/** 目标必须落在允许根目录内——删树前硬校验，越界即抛。 */
function assertWithin(target, root, label) {
  const rel = path.relative(root, target);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    throw new Error('拒绝：' + label + ' 越出允许根目录 ' + root);
  }
}

/** 不删自身与本地环境样例：老版排除名写错（bootstrap-from-tenonrail.cjs），导致自删。 */
function deletableScripts(scriptsDest) {
  if (!fs.existsSync(scriptsDest)) return [];
  return fs.readdirSync(scriptsDest).filter(function (f) {
    return f !== 'bootstrap-from-other-project.cjs' && f !== 'bootstrap-from-tenonrail.cjs'
      && f !== 'deploy.local.env.example' && f !== 'deploy.local.env';
  });
}

/**
 * 主体。opts: { apply:boolean, log:function }
 * 返回计划/结果读数，供 self-check 断言。
 */
function bootstrap(ximuRoot, tenonrailRoot, opts) {
  const o = opts || {};
  const log = o.log || function () { console.log.apply(console, arguments); };
  const apply = o.apply === true;
  const scriptsSrc = path.join(ximuRoot, 'scripts');
  const scriptsDest = path.join(tenonrailRoot, 'scripts');
  const mobileSrc = path.join(ximuRoot, 'mobile');
  const mobileDest = path.join(tenonrailRoot, 'mobile');

  /* 产生端防线一：源必须存在，目标必须在根内。任一不满足，连 dry-run 都拒绝。 */
  for (const pair of [[scriptsSrc, 'scripts 源'], [mobileSrc, 'mobile 源']]) {
    if (!fs.existsSync(pair[0])) throw new Error(pair[1] + '不存在：' + pair[0]);
  }
  assertWithin(scriptsDest, tenonrailRoot, 'scripts 目标');
  assertWithin(mobileDest, tenonrailRoot, 'mobile 目标');

  const existing = deletableScripts(scriptsDest);
  const mobileExists = fs.existsSync(mobileDest);
  log('[tenonrail] ' + (apply ? 'APPLY' : 'DRY-RUN') + ' mode');
  log('[tenonrail] scripts 源: ' + scriptsSrc);
  log('[tenonrail] 待删 scripts 顶层项: ' + (existing.length ? existing.join(', ') : '(空)'));
  log('[tenonrail] 待删 mobile 目录: ' + (mobileExists ? mobileDest : '(无)'));

  /* 产生端防线二：无参只报计划，零写入。 */
  if (!apply) {
    log('[tenonrail] dry-run 结束：未删除、未写入。真执行请加 --apply');
    return { applied: false, scriptsToDelete: existing.length, mobileToDelete: mobileExists };
  }

  for (const f of existing) {
    const p = path.join(scriptsDest, f);
    assertWithin(p, scriptsDest, '待删项');
    const st = fs.statSync(p);
    if (st.isDirectory()) fs.rmSync(p, { recursive: true, force: true });
    else fs.unlinkSync(p);
  }
  const scriptCount = copyDir(scriptsSrc, scriptsDest, 'scripts');
  if (mobileExists) {
    assertWithin(mobileDest, tenonrailRoot, 'mobile 目标');
    fs.rmSync(mobileDest, { recursive: true, force: true });
  }
  const mobileCount = copyDir(mobileSrc, mobileDest, 'mobile');
  log('[tenonrail] 品牌替换...');
  walkTransform(scriptsDest);
  walkTransform(mobileDest);

  /* 老版此处自读自写 deploy.local.env.example（目标缺就从自己读，必抛 ENOENT）。
     正解：从源复制，且只在 apply 时；源无则跳过。 */
  const exampleEnv = path.join(scriptsDest, 'deploy.local.env.example');
  const exampleSrc = path.join(scriptsSrc, 'deploy.local.env.example');
  if (!fs.existsSync(exampleEnv) && fs.existsSync(exampleSrc)) {
    fs.copyFileSync(exampleSrc, exampleEnv);
  }
  log('[tenonrail] applied: scripts ' + scriptCount + ', mobile ' + mobileCount);
  return { applied: true, scriptsCopied: scriptCount, mobileCopied: mobileCount };
}

/** 一次性副本里跑行为判据；任何一条红则 exit 1。不碰真树。 */
function selfCheck() {
  const rows = [];
  const ck = function (name, ok) { rows.push({ name: name, ok: !!ok }); };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-bootstrap-'));
  try {
    const other-project = path.join(tmp, 'your-project');
    const tenonrail = path.join(tmp, 'tenonrail');
    fs.mkdirSync(path.join(other-project, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(other-project, 'mobile'), { recursive: true });
    fs.writeFileSync(path.join(other-project, 'scripts', 'new-tool.cjs'), '// new\n');
    fs.writeFileSync(path.join(other-project, 'mobile', 'app.js'), '// mobile\n');
    fs.mkdirSync(path.join(tenonrail, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(tenonrail, 'scripts', 'sentinel.cjs'), '// keep\n');
    fs.writeFileSync(path.join(tenonrail, 'scripts', 'deploy.local.env.example'), '// example\n');
    fs.mkdirSync(path.join(tenonrail, 'mobile'), { recursive: true });
    fs.writeFileSync(path.join(tenonrail, 'mobile', 'sentinel.js'), '// keep\n');

    const logs = [];
    const capture = function () { logs.push(Array.prototype.join.call(arguments, ' ')); };

    /* 判据一：无参不删树（这就是 12-09 事故的直接反锁） */
    bootstrap(other-project, tenonrail, { apply: false, log: capture });
    ck('无参不删 scripts 哨兵', fs.existsSync(path.join(tenonrail, 'scripts', 'sentinel.cjs')));
    ck('无参不删 mobile 哨兵', fs.existsSync(path.join(tenonrail, 'mobile', 'sentinel.js')));
    ck('无参不复制新件', !fs.existsSync(path.join(tenonrail, 'scripts', 'new-tool.cjs')));
    ck('无参输出 DRY-RUN 标记', logs.join(' ').indexOf('DRY-RUN') >= 0);

    /* 判据二：--apply 真执行，删旧件、复制新件 */
    bootstrap(other-project, tenonrail, { apply: true, log: capture });
    ck('apply 删掉旧 scripts 哨兵', !fs.existsSync(path.join(tenonrail, 'scripts', 'sentinel.cjs')));
    ck('apply 复制新 scripts 件', fs.existsSync(path.join(tenonrail, 'scripts', 'new-tool.cjs')));
    ck('apply 输出 APPLY 标记', logs.join(' ').indexOf('APPLY') >= 0);

    /* 判据三：源缺失时拒绝执行，在途工作树不动 */
    const sdy2 = path.join(tmp, 'sdy2');
    fs.mkdirSync(path.join(sdy2, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(sdy2, 'scripts', 'sentinel.cjs'), '// keep\n');
    let refused = false;
    try {
      bootstrap(path.join(tmp, 'no-such-source'), sdy2, { apply: true, log: capture });
    } catch (e) {
      refused = /源|不存在/.test(e.message);
    }
    ck('源缺失拒绝执行', refused);
    ck('源缺失时哨兵仍在', fs.existsSync(path.join(sdy2, 'scripts', 'sentinel.cjs')));

    /* 判据四（变异自证）：目标越界必拒；拆掉该校验此条即红 */
    let blocked = false;
    try {
      assertWithin(path.join(tenonrail, '..', 'outside'), tenonrail, '目标');
    } catch (e) {
      blocked = true;
    }
    ck('越界目标被拒', blocked);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  rows.forEach(function (r) { console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name); });
  const bad = rows.filter(function (r) { return !r.ok; });
  console.log('self-check: ' + (rows.length - bad.length) + '/' + rows.length);
  return bad.length === 0;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    process.exit(selfCheck() ? 0 : 1);
  }
  const apply = argv.indexOf('--apply') >= 0;
  bootstrap(XIMU_ROOT, TENONRAIL_ROOT, { apply: apply });
}

main();
