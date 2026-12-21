'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const script = path.join(root, 'scripts', 'tenonrail-plan-gate.cjs');
  pass('tenonrail-plan-gate.cjs exists',fs.existsSync(script));
  const usage = spawnSync(process.execPath,[script,'--text','写方案：验证项目验收'],{
    cwd:root,encoding:'utf8',env:{...process.env,TENONRAIL_EVOLVE_RERUN:'1'}
  });
  const guide = String(usage.stdout);
  pass('写方案提示从正式入口给出',usage.status===0 && guide.includes('--check') && guide.includes('方案'));
  pass('严格把关和风险降低均有执行提示',/严格把关/.test(guide) && /风险/.test(guide));
  pass('发版前补监测及失败处理保留',/监测/.test(guide) && /当轮连贯/.test(guide) && /熔断/.test(guide));
  pass('明确列出套件执行和验收入口',/run\.cjs/.test(guide) && /req-accept/.test(guide));
  const gateSrc = fs.existsSync(script) ? fs.readFileSync(script, 'utf8') : '';
  pass('tenonrail-plan-gate checkPreShipStrict', /function checkPreShipStrict/.test(gateSrc) && /病毒库/.test(gateSrc));
  pass('tenonrail-plan-gate checkArgue', /function checkArgue/.test(gateSrc) && /needsArgue/.test(gateSrc));

  const self = spawnSync(process.execPath, [script, '--self-test'], { encoding: 'utf8', cwd: root });
  pass('tenonrail-plan-gate --self-test', self.status === 0);
  if (self.status !== 0) {
    lines.push((self.stderr || self.stdout || '').trim());
  }

  const boot = fs.readFileSync(path.join(root, 'scripts', 'tenonrail-agent-boot.cjs'), 'utf8');
  pass('agent-boot mentions plan-gate', /tenonrail-plan-gate\.cjs/.test(boot));

  const runSrc = fs.readFileSync(path.join(root, 'regression', 'run.cjs'), 'utf8');
  pass('run.cjs loads local/plan-gate', /local\/plan-gate\.cjs/.test(runSrc));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/plan-gate', run };
