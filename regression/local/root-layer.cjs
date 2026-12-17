'use strict';
/**
 * 日常排障定层：auth slow → layer=auth；cutP=1 tid-mis → ledger；claim 挡假修。
 * 防：只分桶就结案；persist/藏 slow 冒充听感
 */
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const root = repoRoot();
  const rl = require(path.join(root, 'scripts', 'lib', 'tenonrail-root-layer.cjs'));
  const st = rl.selfTest();
  st.lines.forEach(function (L) {
    lines.push(L);
  });
  if (!st.ok) ok = false;
  const daily = require('fs').readFileSync(path.join(root, 'scripts', 'tenonrail-daily-debug.cjs'), 'utf8');
  pass('daily wires root-layer', /tenonrail-root-layer/.test(daily) && /\.tmp-root-layers\.json/.test(daily));
  pass('daily asks claim before reply', /root-claim|--claim/.test(daily));
  const settle = require('fs').readFileSync(path.join(root, 'scripts', 'tenonrail-debug-settle.cjs'), 'utf8');
  pass('settle accepts --layers --claim', /argVal\('layers'\)/.test(settle) && /checkRootClaim/.test(settle));
  pass('settle L4 after-dump', /after-dump|checkRootRecheck/.test(settle));
  pass('L4 exported', typeof rl.checkRootRecheck === 'function');
  pass('walk cite exported', typeof rl.checkWalkCite === 'function');
  pass('drive formatDrive exported', typeof rl.formatDrive === 'function' && typeof rl.formatDriveBlock === 'function');
  pass('daily prints drive', /formatDriveBlock|内驱动|tmp-root-drive/.test(daily));
  pass('settle prints drive', /formatDriveBlock|内驱动/.test(settle));
  pass('ask checkRootAsk exported', typeof rl.checkRootAsk === 'function');
  pass('daily asks root-ask', /结案前自审|自审·是不是根因|§4\.2-650/.test(daily));
  pass('chase checkRootChase exported', typeof rl.checkRootChase === 'function' && typeof rl.formatChaseAsk === 'function');
  pass('daily asks chase', /脚本追问|追问·尽头|§4\.2-651/.test(daily));
  if (!ok) return { ok: false, lines: lines.concat(['root-layer FAIL']) };
  lines.push('root-layer suite OK');
  return { ok: true, lines: lines };
}

module.exports = { run, id: 'root-layer', name: 'root-layer' };
if (require.main === module) {
  run().then(function (r) {
    process.stdout.write((r.lines || []).join('\n') + '\n');
    process.exit(r.ok ? 0 : 1);
  });
}
