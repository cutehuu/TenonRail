#!/usr/bin/env node
/* Cursor 宿主适配器（P2-11 ⑥）。
 *
 * 唯一真相源：config/archon-hooks.json
 * 产物：      .cursor/hooks.json（Cursor 实际读的注册文件）
 *
 * 为什么要有它：卸载 Cursor 后，鲁班锁的规则与钩子不能只存在于 .cursor/；
 * 单源放在宿主无关的 config/，各 IDE 的实际注册文件由对应适配器生成。
 * 新增一个宿主 = 新增一个 adapters/<host>.cjs，单源不动。
 *
 *   node adapters/cursor-hooks.cjs --check      只比对，不写（退出码：0 一致 / 1 不一致）
 *   node adapters/cursor-hooks.cjs --write      不一致时重建
 *   node adapters/cursor-hooks.cjs --self-check 自证
 *   node adapters/cursor-hooks.cjs --json       打印两侧摘要
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE_REL = 'config/archon-hooks.json';
const TARGET_REL = '.cursor/hooks.json';

/** 从单源算出该宿主应有的注册内容。只取宿主认的字段。 */
function render(source) {
  if (!source || typeof source !== 'object' || !source.hooks || typeof source.hooks !== 'object') {
    throw new Error('单源缺 hooks 对象：' + SOURCE_REL);
  }
  return JSON.stringify({ version: source.version, hooks: source.hooks }, null, 2) + '\n';
}

function readSource(root) {
  const abs = path.join(root || ROOT, SOURCE_REL);
  if (!fs.existsSync(abs)) throw new Error('单源不存在：' + SOURCE_REL);
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

/* TARGET_PROJECT_SIDE_20261208：hook 是按工作区注册的，产物落项目侧。
   分家前 projectHome == ROOT（同一目录），行为不变；分家后落到 <PROJECT_HOME>/.cursor。 */
/* TARGET_ROOT_FIX_20261208：只有「显式指定且不等于 ROOT」的根才算隔离测试；
   其余一律走 projectHome()。否则 compare() 把 root 默认成 ROOT 会让项目侧解析永远不生效。 */
function targetRoot(root) {
  if (root && path.resolve(root) !== path.resolve(ROOT)) return path.resolve(root);
  try { return require('../scripts/lib/tenonrail-paths.cjs').projectHome() || ROOT; } catch (e) { return ROOT; }
}
function targetPath(root) { return path.join(targetRoot(root), TARGET_REL); }

function compare(opts) {
  const root = (opts && opts.root) || ROOT;
  const want = render(readSource(root));
  const abs = targetPath(root);   /* 根由 targetRoot 统一决定（项目侧） */
  const have = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
  return { ok: have === want, want: want, have: have, abs: abs };
}

function write(opts) {
  const root = (opts && opts.root) || ROOT;
  const c = compare({ root: root });
  if (c.ok) return { ok: true, changed: false, why: '已一致，不写（幂等）', abs: c.abs };
  fs.writeFileSync(c.abs, c.want, 'utf8');
  const after = compare({ root: root });
  return { ok: after.ok, changed: true, abs: c.abs };
}

function selfCheck() {
  const t = [];
  const ck = function (n, ok) { t.push({ name: n, ok: !!ok }); };
  const os = require('os');

  ck('render 只取 version/hooks', (function () {
    const out = render({ schema: 'x', note: 'y', version: 1, hooks: { a: [] } });
    const j = JSON.parse(out);
    return Object.keys(j).join(',') === 'version,hooks';
  })());
  ck('render 对缺 hooks 抛错', (function () {
    try { render({ version: 1 }); return false; } catch (e) { return true; }
  })());
  ck('单源存在且含 7 类事件', (function () {
    const s = readSource(ROOT);
    return Object.keys(s.hooks).length === 7;
  })());
  ck('实仓：产物与单源逐字节一致', (function () { return compare({ root: ROOT }).ok; })());
  ck('幂等：一致时 write 不落盘', (function () {
    const r = write({ root: ROOT });
    return r.ok && r.changed === false;
  })());
  /* 隔离仓：单源改动后 --check 必须变红，--write 后恢复一致 */
  ck('隔离仓：改了单源，check 变红、write 修好', (function () {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-adapter-'));
    try {
      fs.mkdirSync(path.join(tmp, 'config'), { recursive: true });
      fs.mkdirSync(path.join(tmp, '.cursor'), { recursive: true });
      fs.writeFileSync(path.join(tmp, SOURCE_REL), JSON.stringify({ version: 1, hooks: { sessionStart: [] } }, null, 2) + '\n', 'utf8');
      fs.writeFileSync(path.join(tmp, TARGET_REL), JSON.stringify({ version: 1, hooks: { sessionStart: [{ command: 'old' }] } }, null, 2) + '\n', 'utf8');
      const before = compare({ root: tmp }).ok;
      const w = write({ root: tmp });
      const after = compare({ root: tmp }).ok;
      return before === false && w.changed === true && after === true;
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* 尽力 */ }
    }
  })());
  return { ok: t.every(function (x) { return x.ok; }), checks: t };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  try {
    if (argv.indexOf('--self-check') >= 0) {
      const r = selfCheck();
      r.checks.forEach(function (c) { process.stdout.write((c.ok ? '[OK] ' : '[FAIL] ') + c.name + '\n'); });
      process.exit(r.ok ? 0 : 1);
    }
    if (argv.indexOf('--json') >= 0) {
      const c = compare({});
      console.log(JSON.stringify({ target: TARGET_REL, source: SOURCE_REL, same: c.ok,
        sourceBytes: c.want.length, targetBytes: c.have === null ? null : c.have.length }, null, 2));
      process.exit(c.ok ? 0 : 1);
    }
    if (argv.indexOf('--write') >= 0) {
      const r = write({});
      console.log('[cursor-hooks] ' + (r.changed ? '已重建 ' : '已一致（幂等未写）') + TARGET_REL);
      process.exit(r.ok ? 0 : 1);
    }
    const c = compare({});
    console.log('[cursor-hooks] ' + TARGET_REL + ' ' + (c.ok ? '与单源一致' : '与单源不一致（--write 重建）'));
    process.exit(c.ok ? 0 : 1);
  } catch (e) {
    console.error('[cursor-hooks] ' + (e && e.message));
    process.exit(2);
  }
}

module.exports = { render: render, readSource: readSource, compare: compare, write: write, selfCheck: selfCheck, SOURCE_REL: SOURCE_REL, TARGET_REL: TARGET_REL };
