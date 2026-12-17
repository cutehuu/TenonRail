#!/usr/bin/env node
'use strict';
/**
 * 共享运行时的导出清单生成器（2026-11-12）
 *
 * 为什么要有它：共享运行时是「逐个具名导出」的，岛在渲染期调了没导出的 API，
 * Vue 只 console.error 不冒泡 → mount 照样成功 → 宿主把老页面藏掉 → 整页白。
 * 设置页就是这么白的（缺 createVNode）。事后补一个、加一条闸，都是「拦下来再补」。
 *
 * 这里改成构建期机器化：**扫所有岛产物实际用到的 Vue API，自动写进导出清单**。
 * 加岛、改岛、换编译器版本，跑一次构建就自动跟上，不需要人记名单。
 * 三种取用形态都认：
 *   ① 成员调用/访问   e.createVNode(...)  e.Fragment
 *   ② 解构           const { createVNode: h2, ref } = e
 *   ③ 字符串索引     e['createVNode']
 * 只保留 vue 真实导出过的名字（拼错/内部属性不会被塞进清单）。
 *
 * 用法：node scripts/tenonrail-vue-runtime-exports.cjs [--check]
 *   --check 只报差异、不写文件（给判据用）
 */
const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = require('../regression/lib/product-root.cjs').productRoot(ROOT);
const DIR = path.join(SOURCE, 'content', 'js', 'vue-islands');
const OUT = path.join(SOURCE, 'tools', 'vue-runtime', 'src', 'exports.generated.js');

/* 核心集：即使某个岛暂时没用到、但模板编译必然产物会调的，也留着。
   这是「下限」，不是「全集」——全集由扫描决定。 */
const CORE = [
  'createApp', 'h', 'Fragment', 'defineComponent',
  'createVNode', 'createElementVNode', 'createElementBlock', 'createBlock', 'openBlock',
  'createTextVNode', 'createCommentVNode', 'toDisplayString', 'normalizeClass', 'normalizeStyle',
  'mergeProps', 'withDirectives', 'withModifiers', 'withCtx', 'withKeys',
  'renderList', 'toHandlers', 'createSlots', 'renderSlot',
  'resolveComponent', 'resolveDirective', 'resolveDynamicComponent',
  'ref', 'reactive', 'computed', 'watch', 'watchEffect', 'nextTick',
  'onMounted', 'onUnmounted', 'Transition', 'Teleport',
  'vModelText', 'vModelCheckbox', 'vModelRadio', 'vModelSelect', 'vModelDynamic',
  'useSlots', 'useAttrs',
];

function vueExportSet() {
  const req = createRequire(path.join(SOURCE, 'tools', 'vue-runtime', 'package.json'));
  const vue = req('vue');
  return new Set(Object.keys(vue).filter(function (k) { return k !== 'default'; }));
}

function islandFiles() {
  try {
    return fs.readdirSync(DIR).filter(function (f) { return /-island\.js$/.test(f); }).sort();
  } catch (e) { return []; }
}

function vueParamOf(src) {
  const m = /= ?\(function\(([^)]*)\)/.exec(src);
  if (!m) return '';
  const params = m[1].split(',').map(function (x) { return x.trim(); }).filter(Boolean);
  return params[params.length - 1] || '';
}

function usedApis(src, p) {
  const out = new Set();
  if (!p) return out;
  const esc = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let m;
  /* ① 成员：e.xxx */
  const reMember = new RegExp('\\b' + esc + '\\.([A-Za-z_$][\\w$]*)', 'g');
  while ((m = reMember.exec(src))) out.add(m[1]);
  /* ② 解构：const { a, b: c } = e */
  const reDestr = new RegExp('\\{([^{}]*)\\}\\s*=\\s*' + esc + '\\b', 'g');
  while ((m = reDestr.exec(src))) {
    m[1].split(',').forEach(function (piece) {
      const seg = piece.trim().split(':')[0].trim();
      if (/^[A-Za-z_$][\w$]*$/.test(seg)) out.add(seg);
    });
  }
  /* ③ 字符串索引：e['xxx'] */
  const reStr = new RegExp('\\b' + esc + '\\[\\s*[\'"]([A-Za-z_$][\\w$]*)[\'"]\\s*\\]', 'g');
  while ((m = reStr.exec(src))) out.add(m[1]);
  return out;
}

function main() {
  const checkOnly = process.argv.slice(2).indexOf('--check') >= 0;
  const vueKeys = vueExportSet();
  const files = islandFiles();
  const perIsland = {};
  const all = new Set(CORE);

  files.forEach(function (f) {
    const src = fs.readFileSync(path.join(DIR, f), 'utf8');
    const p = vueParamOf(src);
    const used = usedApis(src, p);
    const real = [];
    used.forEach(function (n) { if (vueKeys.has(n)) real.push(n); });
    perIsland[f] = { param: p, used: used.size, api: real.sort() };
    real.forEach(function (n) { all.add(n); });
  });

  const names = Array.from(all).filter(function (n) { return vueKeys.has(n); }).sort();
  const body = [
    '/* 自动生成，勿手改：node scripts/tenonrail-vue-runtime-exports.cjs',
    '   内容 = 核心集 ∪ 所有岛产物实际用到的 Vue API（含解构与字符串索引形态）。',
    '   加岛/改岛后跑一次构建即自动补齐；手改会在下次构建被覆盖。 */',
    'import {',
    '  ' + names.join(', '),
    "} from 'vue';",
    '',
    'export {',
    '  ' + names.join(', '),
    '};',
    '',
  ].join('\n');

  let before = '';
  try { before = fs.readFileSync(OUT, 'utf8'); } catch (e) { before = ''; }
  const changed = before !== body;

  if (checkOnly) {
    console.log('[runtime-exports] ' + names.length + ' 个导出；' + (changed ? '文件不是最新（跑一次构建或去掉 --check 生成）' : '与产物一致'));
    perIsland && Object.keys(perIsland).forEach(function (f) {
      console.log('  ' + f.padEnd(26) + ' 用到 ' + perIsland[f].used + ' / 有效 ' + perIsland[f].api.length);
    });
    process.exit(changed ? 1 : 0);
  }

  fs.writeFileSync(OUT, body, 'utf8');
  console.log('[runtime-exports] 写入 ' + path.relative(SOURCE, OUT).replace(/\\/g, '/') + '：' + names.length + ' 个导出'
    + (changed ? '（有变化）' : '（无变化）'));
  Object.keys(perIsland).forEach(function (f) {
    console.log('  ' + f.padEnd(26) + ' 用到 ' + perIsland[f].used + ' → 有效 ' + perIsland[f].api.length);
  });
}

if (require.main === module) main();
module.exports = { main: main, CORE: CORE };
