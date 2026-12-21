#!/usr/bin/env node
/* 本地市场刷新：从机器仓唯一单源重生成插件的 hooks/hooks.json。
 *
 * 为什么独立而不塞进 publish：publish 管的是"仓 → 发布物"的字节同步；
 * 本件是"单源 → 派生配置"的生成，性质不同。接到 post-commit 即在每次提交后保持最新。
 *
 * 用法：node workbuddy-market/refresh.cjs [--check | --write | --self-check]
 *   --check（默认）：比对现有 hooks.json 与生成结果，一致 0 / 不一致 1
 *   --write          ：不一致时重建
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const ADAPTER = path.join(ROOT, 'adapters', 'workbuddy-hooks.cjs');
const TARGET = path.join(__dirname, 'tenonrail', 'hooks', 'hooks.json');

// Git 在 Windows 上可能把完整模板检出为 CRLF。只沿用统一的换行，内容仍逐字比对。
function forCheckout(text, existing) {
  const crlf = existing.includes('\r\n') && !existing.replace(/\r\n/g, '').includes('\n');
  return text.replace(/\r?\n/g, crlf ? '\r\n' : '\n');
}

function generate() {
  const r = cp.spawnSync(process.execPath, [ADAPTER, '--plugin-hooks', '--root=' + ROOT], { encoding: 'utf8', timeout: 30000 });
  if (r.status !== 0) throw new Error('生成器失败：' + String(r.stderr || '').slice(0, 200));
  const existing = fs.existsSync(TARGET) ? fs.readFileSync(TARGET, 'utf8') : '';
  return forCheckout(r.stdout, existing);
}

function compare() {
  const want = generate();
  if (!fs.existsSync(TARGET)) return { ok: false, why: '缺件：' + path.relative(ROOT, TARGET) };
  return fs.readFileSync(TARGET, 'utf8') === want
    ? { ok: true, why: '市场 hook 与唯一单源一致' }
    : { ok: false, why: '市场 hook 与唯一单源不一致，需 --write' };
}

function write() {
  const want = generate();
  if (fs.existsSync(TARGET) && fs.readFileSync(TARGET, 'utf8') === want) return { ok: true, changed: false };
  fs.mkdirSync(path.dirname(TARGET), { recursive: true });
  fs.writeFileSync(TARGET, want, 'utf8');
  return { ok: true, changed: true };
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-check')) {
    const assert = require('assert').strict;
    const lf = '{\n  "command": "node launch.cjs"\n}\n';
    const crlf = lf.replace(/\n/g, '\r\n');
    assert.equal(forCheckout(crlf, ''), lf);
    assert.equal(forCheckout(crlf, lf), lf);
    assert.equal(forCheckout(lf, crlf), crlf);
    for (const bad of [lf.replace('\n', '\r\n'), crlf.replace('launch', 'other'), lf.trimEnd()]) {
      assert.notEqual(forCheckout(lf, bad), bad);
    }
    console.log('[市场刷新] 换行和内容差异自检通过');
  }
  if (argv.indexOf('--write') >= 0) {
    const r = write();
    console.log('[市场刷新] ' + (r.changed ? '已重建 hooks/hooks.json' : '一致，不落盘'));
    process.exit(r.ok ? 0 : 1);
  }
  const r = compare();
  console.log('[市场刷新] ' + r.why);
  process.exit(r.ok ? 0 : 1);
}

module.exports = { generate: generate, compare: compare, write: write, TARGET: TARGET };
