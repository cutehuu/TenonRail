'use strict';
/* 防：!/eth0/（网络面不得跳过）；防：!/boot_completed/（未起完不得跑） */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const tool = require('../../scripts/tenonrail-emu-preflight.cjs');

function read(rel) { return fs.readFileSync(path.join(repoRoot(), rel), 'utf8'); }
async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); } }
  pass('V1 全绿', tool.judge({ device: true, boot: true, eth0: '10.0.2.15', net: true }).length === 0);
  pass('V2 无设备红', tool.judge({ device: false, boot: false, eth0: '', net: false }).length >= 4);
  pass('V3 boot 红', tool.judge({ device: true, boot: false, eth0: '10.0.2.15', net: true }).length > 0);
  pass('V4 eth0 红', tool.judge({ device: true, boot: true, eth0: '', net: true }).length > 0);
  pass('V5 网络红', tool.judge({ device: true, boot: true, eth0: '10.0.2.15', net: false }).length > 0);
  pass('V6 eth0 解析', tool.parseEth0('2: eth0: <BROADCAST> inet 10.0.2.15/24 brd') === '10.0.2.15');
  const emu = read('regression/emu/run.cjs');
  const src = read('scripts/tenonrail-emu-preflight.cjs');
  pass('V7 E2E 已接预检', emu.indexOf('tenonrail-emu-preflight.cjs') >= 0 && emu.indexOf('AVD 预检未过') >= 0);
  pass('V8 点名套件已注册', read('regression/run.cjs').indexOf("require('./local/emu-preflight.cjs'),") >= 0);
  pass('L2 禁 judge 空返回', !/function judge\(f\) \{\s*return \[\]/.test(src));
  pass('L2 禁 环境红退 1', !/process\.exit\(1\)/.test(src));
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/emu-preflight', run: run };
if (require.main === module) {
  run().then(function (r) { r.lines.forEach(function (x) { console.log(x); }); process.exit(r.ok ? 0 : 1); });
}
