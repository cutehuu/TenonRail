'use strict';
const fs = require('fs');
const path = require('path');

function readJson(abs) {
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

function namesOf(obj) {
  if (!obj || typeof obj !== 'object') return [];
  return Object.keys(obj);
}

async function run() {
  const root = path.resolve(__dirname, '..', '..');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const pkgPath = path.join(root, 'mobile', 'package.json');
  const lockPath = path.join(root, 'mobile', 'package-lock.json');
  const rotPath = path.join(root, 'regression', 'manifests', 'credential-rotation.json');
  const giPath = path.join(root, '.gitignore');
  const runSrc = fs.readFileSync(path.join(root, 'regression/run.cjs'), 'utf8');
  const scanSrc = fs.readFileSync(path.join(root, 'scripts/tenonrail-security-scan.cjs'), 'utf8');
  const suiteSrc = fs.readFileSync(path.join(root, 'regression/local/security-scan.cjs'), 'utf8');
  const lockOk = fs.existsSync(pkgPath) && fs.existsSync(lockPath);
  pass('lock-missing', lockOk);
  const pkg = lockOk ? readJson(pkgPath) : {};
  const lock = lockOk ? readJson(lockPath) : {};
  const rootPkg = (lock.packages && lock.packages['']) || {};
  const want = namesOf(pkg.dependencies);
  const have = namesOf(rootPkg.dependencies);
  const miss = want.filter(function (n) { return have.indexOf(n) < 0; });
  pass('dep-names', miss.length === 0);
  const rotOk = fs.existsSync(rotPath);
  pass('rotation-missing', rotOk);
  const rot = rotOk ? readJson(rotPath) : {};
  pass('rotation-rows', Array.isArray(rot.rows) && rot.rows.length > 0);
  const gi = fs.existsSync(giPath) ? fs.readFileSync(giPath, 'utf8') : '';
  pass('gitignore-local', gi.indexOf('**/*.local.php') >= 0 && gi.indexOf('**/*.local.env') >= 0 && gi.indexOf('scripts/deploy.local.env') >= 0);
  const scanAct = "require('./local/security-scan.cjs'),";
  const depAct = "require('./local/dep-audit.cjs'),";
  pass('scan-next', runSrc.indexOf(scanAct) >= 0 && runSrc.indexOf(depAct) > runSrc.indexOf(scanAct));
  pass('汇点闸仍只比汇点', scanSrc.indexOf('compareBaseline') >= 0 && scanSrc.indexOf('return added.length ? 1 : 0') >= 0);
  pass('权限矩阵仍仅报告', suiteSrc.indexOf('/仅报告/.test(cli)') >= 0 && suiteSrc.indexOf('unguarded') >= 0);
  pass('防：不拉外网漏洞库', !/child_process\.(exec|spawn)/.test(scanSrc + runSrc));
  pass('防：无守卫不接进退出码', !/return\s+added\.length\s*\?[^;]*unguarded/.test(scanSrc));
  pass('防：表里不许写口令', !/"rotated":\s*"[^"]+"/.test(rotOk ? fs.readFileSync(rotPath, 'utf8') : ''));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/dep-audit', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (l) { console.log(l); });
    process.exit(r.ok ? 0 : 1);
  });
}
