#!/usr/bin/env node
'use strict';
/**
 * 建岛器：tools/vue-* 构建产物 → content/js/vue-islands/
 *
 *   node scripts/tenonrail-island-build.cjs --list
 *   node scripts/tenonrail-island-build.cjs --tool=settings-main
 *   node scripts/tenonrail-island-build.cjs --from-plan=docs/wip/_drafts/xxx.md
 *   node scripts/tenonrail-island-build.cjs --self-check
 */


const lib = require('./lib/tenonrail-island-build-lib.cjs');
const fs = require('fs');
const path = require('path');

const ROOT = lib.ROOT;

function argVal(name) {
  const p = '--' + name + '=';
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) if (a[i].indexOf(p) === 0) return a[i].slice(p.length);
  return '';
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(n, c) { lines.push((c ? '[OK] ' : '[FAIL] ') + n); if (!c) ok = false; }
  const dirs = lib.listVueToolDirs();
  /* 2026-12-08：岛目录从项目配置取（paths.islandsRoot）——概念通用，路径不写死。
     配置缺失或目录不存在就报红，并说清是哪个配置键指向哪里；不报"不适用"。 */
  let islandsRoot = '';
  try {
    islandsRoot = require('./lib/tenonrail-project-config.cjs').get(undefined, 'paths.islandsRoot');
  } catch (e) {
    return { ok: false, lines: ['[FAIL] 项目配置缺 paths.islandsRoot（' + e.message.slice(0, 80) + '）'] };
  }
  const outDir = path.join(islandsRoot, '..');
  if (!fs.existsSync(outDir)) {
    return { ok: false, lines: ['[FAIL] 配置键 paths.islandsRoot 指向的目录不存在：' + outDir] };
  }
  pass('至少一座 vue 工具', dirs.length > 0);
  pass('settings-main 可解析', !!lib.resolveTool('settings-main'));
  const sm = lib.resolveTool('settings-main');
  if (sm) pass('settings-main 产物名', lib.islandArtifactBase(sm) === 'settings-main');
  pass('OUT 目录常量（paths.islandsRoot 的上级可访问）', fs.existsSync(outDir));
  return { ok: ok, lines: lines };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.lines.forEach(function (ln) { process.stdout.write(ln + '\n'); });
    process.exit(r.ok ? 0 : 1);
  }
  if (argv.indexOf('--help') >= 0 || argv.indexOf('-h') >= 0) {
    process.stdout.write([
      '用法：',
      '  node scripts/tenonrail-island-build.cjs --list',
      '  node scripts/tenonrail-island-build.cjs --tool=<vue 目录名去 vue- 前缀>',
      '  node scripts/tenonrail-island-build.cjs --from-plan=<实施方案 md>',
      '落刀后：plan-cut --apply 成功且稿里点名 tools/vue-* + rebuild island 时自动调本件。',
    ].join('\n') + '\n');
    process.exit(0);
  }
  if (argv.indexOf('--list') >= 0) {
    lib.listVueToolDirs().forEach(function (d) {
      process.stdout.write(lib.toolKey(d) + '\t' + lib.islandArtifactBase(d) + '-island.js\n');
    });
    process.exit(0);
  }
  const fromPlan = argVal('from-plan');
  if (fromPlan) {
    const abs = path.isAbsolute(fromPlan) ? fromPlan : path.join(ROOT, fromPlan);
    const md = fs.readFileSync(abs, 'utf8');
    const r = lib.buildFromPlan(md, {});
    r.lines.forEach(function (ln) { process.stdout.write(ln + '\n'); });
    process.exit(r.ok ? 0 : 1);
  }
  const tool = argVal('tool');
  if (!tool) {
    process.stderr.write('缺 --tool= 或 --from-plan=\n');
    process.exit(2);
  }
  const lines = [];
  const r = lib.buildOne(tool, { lines: lines });
  lines.forEach(function (ln) { process.stdout.write(ln + '\n'); });
  if (!r.ok) {
    process.stderr.write('[island-build] ' + r.why + '\n');
    process.exit(1);
  }
  process.stdout.write('[island-build] 绿\n');
  process.exit(0);
}

if (require.main === module) main();

module.exports = { selfCheck: selfCheck };