#!/usr/bin/env node
'use strict';
/**
 * Vue 岛包体预算与「重复运行时」闸（2026-11-11 EVOLVE-3 地基一）
 *
 * 实测：三座已上线岛各带一份完整 Vue 运行时（about 66.7 KB／contact 69.9 KB／settings-main 75.0 KB），
 * 合计 211 KB、三份 `@vue/shared v3.5.45`。10 座岛就是 700 KB 起步，而 perf-budget 只管首屏/首声，
 * 这件事**不会红**——会一路涨到用户抱怨。
 *
 * 本件做两件事：
 *   1. 预算：岛产物总字节、单岛最大字节，超了判红；
 *   2. 重复运行时：同一个 Vue 版本出现在 >1 个岛里 ⇒ 判红（要么抽共享 runtime，要么显式 --allow-dup 记账）。
 *
 * 用法：
 *   node scripts/tenonrail-vue-island-budget.cjs                 体检（默认）
 *   node scripts/tenonrail-vue-island-budget.cjs --json
 *   node scripts/tenonrail-vue-island-budget.cjs --allow-dup     只报不拦（过渡期记账用）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = require('../regression/lib/product-root.cjs').productRoot(ROOT);
const DIR = path.join(SOURCE, 'content', 'js', 'vue-islands');
const BUDGET = path.join(ROOT, 'regression', 'manifests', 'perf-budget.json');

function main() {
  const argv = process.argv.slice(2);
  const asJson = argv.indexOf('--json') >= 0;
  const allowDup = argv.indexOf('--allow-dup') >= 0;
  let budget = {};
  try { budget = JSON.parse(fs.readFileSync(BUDGET, 'utf8')).vueIsland || {}; } catch (e) { budget = {}; }
  const maxStartup = Number(budget.maxStartupKb || 0);
  const maxPer = Number(budget.maxPerIslandKb || 0);

  let files = [];
  try {
    files = fs.readdirSync(DIR).filter(function (f) {
      return /-island\.js$/.test(f) || /-view\.js$/.test(f);
    });
  } catch (e) { files = []; }
  if (!files.length) {
    console.log('[vue-budget] 没有岛产物（' + path.relative(SOURCE, DIR).replace(/\\/g, '/') + '）——不算红，但也没验到');
    process.exit(0);
  }
  const rows = files.map(function (f) {
    const abs = path.join(DIR, f);
    const src = fs.readFileSync(abs, 'utf8');
    const bytes = Buffer.byteLength(src, 'utf8');
    const ver = (/@vue\/shared v([0-9.]+)/.exec(src) || [])[1] || '';
    return { file: f, bytes: bytes, kb: Math.round(bytes / 1024), vue: ver };
  }).sort(function (a, b) { return b.bytes - a.bytes; });
  /* 共享运行时也算总包体：三座岛各自打包时它是「重复的 65–75KB×3」，
     抽出来之后它只该出现一次——所以总量 = runtime + 各岛。 */
  function fileKb(name) {
    try {
      /* 2026-11-22：量 LF 口径，不量工作树字节——干净 worktree 检出 CRLF 会把 15KB 撑成 16KB，
         主树绿、发版快照红（同一份文件两套读数）。 */
      const raw = fs.readFileSync(path.join(DIR, name), 'utf8');
      return Math.round(Buffer.byteLength(raw.replace(/\r\n/g, '\n'), 'utf8') / 1024);
    } catch (e) { return 0; }
  }
  const runtimeKb = fileKb('vue-runtime.js');
  const dispatcherKb = fileKb('island-host.js');
  const startupKb = runtimeKb + dispatcherKb;
  const versions = {};
  rows.forEach(function (r) { if (r.vue) versions[r.vue] = (versions[r.vue] || 0) + 1; });
  const dup = Object.keys(versions).filter(function (v) { return versions[v] > 1; });
  const overPer = rows.filter(function (r) { return maxPer > 0 && r.kb > maxPer; });
  const overStartup = maxStartup > 0 && startupKb > maxStartup;

  const problems = [];
  /* 2026-11-12：导出面闸（真机白屏之后加）。
     共享运行时是逐个具名导出的，岛在**渲染期**调了没导出的 API 时，Vue 只 console.error、
     不冒泡 —— mount 照样成功，宿主照样把老页面藏掉，用户看到整页白。
     设置页就是这么白的（缺 createVNode），而查这个错误花了一整轮。
     所以把「岛要用的 API 必须都在运行时导出里」提前到构建期：加岛、改岛、改运行时，谁破了当场红。 */
  /* 2026-11-12：清单已改为构建期自动生成（scripts/tenonrail-vue-runtime-exports.cjs），
     运行时源里现在只有一行 export *，拿它做分母等于没比。
     这里对「vue 真实导出集」比：岛用到的东西必须是 vue 真有的（拼错/内部属性当场红）；
     「运行时是否导出了它」由生成器保证，另有一条查产物落后。 */
  const generatedPath = path.join(SOURCE, 'tools', 'vue-runtime', 'src', 'exports.generated.js');
  const generatedSrc = (function () {
    /* 读进来先去掉注释：注释里也有英文词（scripts/tenonrail/API…），全文抓标识符会把它们当导出名 */
    try { return fs.readFileSync(generatedPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''); } catch (e) { return ''; }
  })();
  const provided = {};
  (function () {
    try {
      const { createRequire } = require('module');
      const req = createRequire(path.join(SOURCE, 'tools', 'vue-runtime', 'package.json'));
      Object.keys(req('vue')).forEach(function (n) { provided[n] = 1; });
    } catch (e) { /* 拿不到就退化成用生成清单里的名字 */ }
    (generatedSrc.match(/[A-Za-z_$][\w$]*/g) || []).forEach(function (n) { provided[n] = 1; });
  })();
  const runtimeDist = (function () {
    try { return fs.readFileSync(path.join(DIR, 'vue-runtime.js'), 'utf8'); } catch (e) { return ''; }
  })();
  const missingByIsland = {};
  fs.readdirSync(DIR).filter(function (f) {
    return /-island\.js$/.test(f) || /-view\.js$/.test(f) || f === 'island-host.js';
  }).forEach(function (f) {
    const src = fs.readFileSync(path.join(DIR, f), 'utf8');
    /* IIFE 形如 (function(exports, vue){...})({}, Vue) —— Vue 是最后一个参数 */
    const m = /= ?\(function\(([^)]*)\)/.exec(src);
    if (!m) {
      const usedFree = {};
      const freeRe = /\bVue\.([A-Za-z_$][\w$]*)\s*[\(.]/g;
      let fx;
      while ((fx = freeRe.exec(src))) usedFree[fx[1]] = 1;
      const missingFree = Object.keys(usedFree).filter(function (n) { return !provided[n]; }).sort();
      if (missingFree.length) missingByIsland[f] = missingFree;
      return;
    }
    const params = m[1].split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    const vueParam = params[params.length - 1];
    if (!vueParam) return;
    const re = new RegExp('\\b' + vueParam + '\\.([A-Za-z_$][\\w$]*)\\s*[\\(.]', 'g');
    const used = {};
    let x;
    while ((x = re.exec(src))) used[x[1]] = 1;
    const missing = Object.keys(used).filter(function (n) { return !provided[n]; }).sort();
    if (missing.length) missingByIsland[f] = missing;
  });
  Object.keys(missingByIsland).forEach(function (f) {
    problems.push(f + ' 用了运行时没导出的 API：' + missingByIsland[f].join(', ')
      + '（渲染期会 TypeError，而 mount 照样成功 → 整页白）');
  });
  /* 生成清单里的每个名字都必须真的出现在运行时产物里：改了 src 忘了重建，就是这条红 */
  if (generatedSrc) {
    const genNames = Array.from(new Set((generatedSrc.match(/[A-Za-z_$][\w$]*/g) || [])))
      .filter(function (n) { return ['import', 'export', 'from', 'vue'].indexOf(n) < 0; });
    const absent = genNames.filter(function (n) { return runtimeDist.indexOf(n) < 0; });
    if (absent.length) {
      problems.push('运行时产物落后于生成清单（缺 ' + absent.slice(0, 6).join(',')
        + (absent.length > 6 ? ' 等 ' + absent.length + ' 个' : '') + '）—— 重建 tools/vue-runtime');
    }
  }

  if (overStartup) problems.push('启动账 ' + startupKb + ' KB 超预算 ' + maxStartup + ' KB（只数运行时和调度器）');
  overPer.forEach(function (r) { problems.push(r.file + ' 单岛 ' + r.kb + ' KB 超预算 ' + maxPer + ' KB'); });
  if (dup.length && !allowDup) {
    dup.forEach(function (v) { problems.push('Vue ' + v + ' 被打进 ' + versions[v] + ' 个岛（应抽共享 runtime，一份只加载一次）'); });
  }

  if (asJson) {
    process.stdout.write(JSON.stringify({
      ok: problems.length === 0, startupKb: startupKb, runtimeKb: runtimeKb, dispatcherKb: dispatcherKb,
      budget: { maxStartupKb: maxStartup, maxPerIslandKb: maxPer },
      rows: rows, duplicateRuntime: dup, problems: problems,
      exportGaps: missingByIsland,
    }, null, 2) + '\n');
    process.exit(problems.length ? 1 : 0);
  }
  console.log('[vue-budget] 启动 运行时 ' + runtimeKb + ' KB ＋ 调度器 ' + dispatcherKb + ' KB ＝ ' + startupKb + ' KB'
    + '（启动上限 ' + (maxStartup || '未设') + ' KB）');
  console.log('[vue-budget] 页面 ' + rows.length + ' 份，单页上限 ' + (maxPer || '未设') + ' KB。没打开的页不计入启动账');
  rows.forEach(function (r) {
    console.log('  ' + r.file.padEnd(26) + String(r.kb).padStart(4) + ' KB' + (r.vue ? '  vue ' + r.vue : ''));
  });
  if (problems.length) {
    problems.forEach(function (p) { console.log('[FAIL] ' + p); });
    console.log('[vue-budget] 判红 ' + problems.length + ' 条');
    process.exit(1);
  }
  console.log('[vue-budget] 通过' + (dup.length && allowDup ? '（重复运行时已记账放行）' : ''));
}

if (require.main === module) main();
