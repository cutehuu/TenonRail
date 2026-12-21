'use strict';
/**
 * Vue 岛构建：tools/vue-* → content/js/vue-islands/*
 * 供 scripts/tenonrail-island-build.cjs 与落刀后 tenonrail-post-cut-islands 共用。
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');

/* 2026-12-08（拆耦合）：分家后 ROOT 是机器仓，产品件在项目仓。
   本库扫的 tools/ 与 content/js/vue-islands/ 都属产品件 ⇒ 应以项目根为基准。
   项目根从 registry 取；取不到就退回旧行为（不静默改变语义）。 */
let _PRODUCT = null;
function _productRoot() {
  if (_PRODUCT !== null) return _PRODUCT;
  try {
    const c = require('./tenonrail-project-config.cjs');
    const p = c.project();
    _PRODUCT = String((p && p.projectHome) || '').replace(/\\/g, '/') || '';
  } catch (e) { _PRODUCT = ''; }
  return _PRODUCT;
}
const _P = _productRoot() || ROOT;
const OUT_DIR = path.join(_P, 'content', 'js', 'vue-islands');

function norm(p) { return String(p || '').replace(/\\/g, '/'); }

function listVueToolDirs() {
  const tools = path.join(_P, 'tools');
  if (!fs.existsSync(tools)) return [];
  return fs.readdirSync(tools, { withFileTypes: true })
    .filter(function (d) { return d.isDirectory() && /^vue-/.test(d.name); })
    .map(function (d) { return path.join(tools, d.name); })
    .filter(function (abs) { return fs.existsSync(path.join(abs, 'package.json')); })
    .sort();
}

function islandArtifactBase(toolDir) {
  const rel = norm(path.relative(_P, toolDir));
  const vcPath = path.join(toolDir, 'vite.config.js');
  if (fs.existsSync(vcPath)) {
    const txt = fs.readFileSync(vcPath, 'utf8');
    const m = txt.match(/fileName:\s*\(\)\s*=>\s*'([^']+-island\.js)'/);
    if (m) return m[1].replace(/-island\.js$/, '');
    const m2 = txt.match(/entryFileNames:\s*'([^']+-island\.js)'/);
    if (m2) return m2[1].replace(/-island\.js$/, '');
  }
  return path.basename(toolDir).replace(/^vue-/, '');
}

function toolKey(toolDir) {
  return path.basename(toolDir).replace(/^vue-/, '');
}

function resolveTool(spec) {
  const key = String(spec || '').replace(/^vue-/, '').replace(/^tools\/vue-/, '');
  const dirs = listVueToolDirs();
  const hit = dirs.filter(function (d) { return toolKey(d) === key; })[0];
  return hit || null;
}

function copyDistToIslands(toolDir, lines) {
  const dist = path.join(toolDir, 'dist');
  if (!fs.existsSync(dist)) {
    return { ok: false, why: '无 dist：' + norm(path.relative(_P, toolDir)) };
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const copied = [];
  fs.readdirSync(dist).forEach(function (name) {
    if (!/\.(js|css)$/i.test(name)) return;
    const from = path.join(dist, name);
    const to = path.join(OUT_DIR, name);
    fs.copyFileSync(from, to);
    copied.push('content/js/vue-islands/' + name);
    if (lines) lines.push('[island-build] 已拷 ' + name);
  });
  if (!copied.length) return { ok: false, why: 'dist 里没有 js/css' };
  return { ok: true, copied: copied };
}

function npmBuild(toolDir, lines) {
  const nm = path.join(toolDir, 'node_modules');
  if (!fs.existsSync(nm)) {
    if (lines) lines.push('[island-build] 无 node_modules，先 npm ci…');
    const ci = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci'], {
      cwd: toolDir, encoding: 'utf8', timeout: 600000, shell: true,
    });
    if (ci.status !== 0) {
      return { ok: false, why: 'npm ci 失败：' + String(ci.stderr || ci.stdout || '').slice(0, 200) };
    }
  }
  const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
    cwd: toolDir, encoding: 'utf8', timeout: 600000, shell: true,
  });
  if (r.status !== 0) {
    return { ok: false, why: 'npm run build 失败：' + String(r.stderr || r.stdout || '').slice(0, 240) };
  }
  return { ok: true };
}

function buildOne(spec, opts) {
  const o = opts || {};
  const lines = o.lines || [];
  const toolDir = resolveTool(spec);
  if (!toolDir) return { ok: false, why: '认不出岛工具：' + spec };
  const key = toolKey(toolDir);
  if (lines) lines.push('[island-build] ' + key + ' ← ' + norm(path.relative(_P, toolDir)));
  const b = npmBuild(toolDir, lines);
  if (!b.ok) return b;
  const c = copyDistToIslands(toolDir, lines);
  if (!c.ok) return c;
  if (!o.skipOnboard) {
    try {
      const on = spawnSync(process.execPath, ['scripts/tenonrail-island-onboard.cjs', '--write'], {
        cwd: ROOT, encoding: 'utf8', timeout: 120000,
      });
      if (on.status !== 0 && lines) {
        lines.push('[island-build] onboard 红（产物已拷，记账可后补）');
      }
    } catch (eOn) { /* 不吞构建成功 */ }
  }
  return { ok: true, key: key, copied: c.copied };
}

/** 从实施方案正文解析要 rebuild 的 tools/vue-*（须有 rebuild / 建岛 口令） */
function toolsFromPlanMd(md) {
  const text = String(md || '');
  if (!/rebuild\s+island|npm\s+run\s+build|island-build|建岛器|tenonrail-island-build/i.test(text)) return [];
  const set = {};
  const re = /tools\/vue-([a-z0-9-]+)/gi;
  let m;
  while ((m = re.exec(text))) set[m[1].toLowerCase()] = 1;
  return Object.keys(set);
}

function buildFromPlan(md, opts) {
  const keys = toolsFromPlanMd(md);
  const lines = [];
  if (!keys.length) return { ok: true, skipped: true, lines: lines, keys: [] };
  let ok = true;
  const copied = [];
  keys.forEach(function (k) {
    const r = buildOne(k, { lines: lines, skipOnboard: (opts && opts.skipOnboard) });
    if (!r.ok) { ok = false; lines.push('[island-build] FAIL ' + k + '：' + r.why); }
    else if (r.copied) copied.push.apply(copied, r.copied);
  });
  return { ok: ok, skipped: false, lines: lines, keys: keys, copied: copied };
}

module.exports = {
  ROOT: ROOT,
  listVueToolDirs: listVueToolDirs,
  islandArtifactBase: islandArtifactBase,
  toolKey: toolKey,
  resolveTool: resolveTool,
  buildOne: buildOne,
  toolsFromPlanMd: toolsFromPlanMd,
  buildFromPlan: buildFromPlan,
};