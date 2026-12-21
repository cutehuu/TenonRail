'use strict';

/**
 * 退出码一致性锁：被检件在 **require 路径**（regression/run.cjs 与各探针的跑法）下，
 * 「打印结论」与「进程退出码」必须同向——假绿当场红。
 *
 * 防：!/--unhandled-rejections/、!/--unhandled-rejections=warn/（不许靠运行时开关掩盖未处理 rejection）
 * 防：!/setTimeout = undefined/（沙箱不许再把定时器摘掉）
 * 防：!/process\.exit\(0\)|status === 0 \|\|/（不许把退出码当可选）
 */
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

const REL = 'regression/local/follow-read-source-chain.cjs';
const NEEDLE = 'suite OK';

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const abs = path.join(repoRoot(), REL.replace(/\//g, path.sep));
  /* main 路径会 process.exit(0) 把未处理 rejection 甩在身后；require 路径才是它被打分的那条路。 */
  const code = 'var m=require(process.argv[1]);'
    + 'Promise.resolve(m.run({})).then(function(r){process.stdout.write("RESULT="+(r&&r.ok));},'
    + 'function(e){process.stdout.write("RESULT=reject");});';
  const srcText = (function () { try { return require('fs').readFileSync(abs, 'utf8'); } catch (e) { return ''; } })();
  pass('被检件沙箱提供 setTimeout 桩', /setTimeout: function \(fn, ms\)/.test(srcText));
  pass('沙箱没有被摘掉定时器（反锁）', srcText.length > 500 && !/setTimeout = undefined/.test(srcText));
  pass('不许用运行时开关掩盖（反锁）', srcText.length > 500 && !/--unhandled-rejections/.test(srcText));
  pass('不许把退出码写死为 0（反锁）', srcText.length > 500 && !/process\.exitCode\s*=\s*0/.test(srcText));
  pass('不许把定时器当可选（反锁）', srcText.length > 500 && !/typeof\s+global\.setTimeout\s*!==/.test(srcText));
  const r = spawnSync(process.execPath, ['-e', code, abs], { encoding: 'utf8', timeout: 90000 });
  const so = String(r.stdout || '');
  const se = String(r.stderr || '');
  const saidOk = /RESULT=true/.test(so);
  pass('require 路径：RESULT=true 且退出 0（' + NEEDLE + ' 口径同向）', saidOk && r.status === 0);
  pass('无未处理 rejection（stderr 无 TypeError）', r.status === 0 && !/TypeError/.test(se));
  if (!saidOk || r.status !== 0) {
    const tail = (se.split(/\r?\n/).filter(Boolean)[0] || '').slice(0, 160);
    lines.push('[EVID] status=' + r.status + ' stdout=' + so.slice(0, 60) + ' err=' + tail);
  }
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/follow-read-chain-exit', run: run };
