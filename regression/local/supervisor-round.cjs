'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');

function run() {
  try { require('../lib/product-root.cjs').productRoot(ROOT); } catch (e) {
    if (/产品根缺唯一接管项目/.test(e.message)) return { name: 'local/supervisor-round', ok: true, lines: ['[OK] 独立公开仓未接管产品：产品套件不适用，跳过'] };
    throw e;
  }
  const lib = require(path.join(ROOT, 'scripts/lib/tenonrail-supervisor-round.cjs'));
  const r = lib.selfCheck();
  const lines = r.lines.slice();
  if (!r.ok) return { ok: false, lines: lines };
  const src = fs.readFileSync(path.join(ROOT, 'scripts/tenonrail-draft-machine.cjs'), 'utf8');
  const passHook = /tenonrail-supervisor-round/.test(src);
  lines.push((passHook ? '[OK] ' : '[FAIL] ') + '写稿机 claims 配对');
  const pair = fs.readFileSync(path.join(ROOT, 'docs/wip/_claims-pair.json'), 'utf8');
  const passPair = pair.indexOf('网页四修') >= 0 && pair.indexOf('快照发版实施方案') < 0;
  lines.push((passPair ? '[OK] ' : '[FAIL] ') + '_claims-pair 无作废快照稿');
  const ok = r.ok && passHook && passPair;
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/supervisor-round', run: run };