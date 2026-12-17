'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function listPhp(dirRel) {
  const abs = path.join(baseFor(repoRoot(), dirRel.replace(/\//g, path.sep)), dirRel.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return [];
  return fs.readdirSync(abs).filter((n) => n.endsWith('.php')).map((n) => dirRel + '/' + n);
}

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

  const rule = read('.cursor/rules/plan-leak-audit.mdc');
  const gate = read('.cursor/rules/plan-gate.mdc');
  const std = read('docs/鲁班锁-实施方案标准规范.md');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const home = require('../lib/home-shell-src.cjs').bundle();
  const html = require('../lib/index-src.cjs').bundle() + read('content/home-heji-type-strips.php');
  const closest = (home.match(/el\.closest\('([^']+)'/) || [])[1] || '';

  pass('规则 alwaysApply 查漏补缺', /alwaysApply: true/.test(rule) && /查漏补缺：/.test(rule));
  pass('调用形参不少于实参', /形参不得少于实参/.test(rule));
  pass('plan-gate 7.25', /7\.25/.test(gate) && /查漏补缺/.test(gate));
  pass('规范 §4.2-259', /方案执行完未查漏补缺就发版/.test(std));
  pass('规范流程 5.0a', /5\.0a/.test(std) && /查漏补缺/.test(std));
  const leakLib = read('scripts/lib/tenonrail-plan-leak.cjs');
  pass(
    '写方案时译查漏',
    /查漏补缺译闸/.test(rule)
      && /checkLeakTranslate/.test(leakLib)
      && /§4\.2-370/.test(std)
      && /checkLeakTranslate/.test(read('scripts/tenonrail-plan-gate.cjs'))
  );

  const ids = [];
  const re = /id="(home-[a-z0-9-]*scroller)"/g;
  let m;
  while ((m = re.exec(html))) ids.push(m[1]);
  const uniq = ids.filter((id, i) => ids.indexOf(id) === i);
  pass('推荐区至少有听单 scroller', uniq.indexOf('home-tingdan-rec-scroller') >= 0);
  uniq.forEach((id) => {
    pass('recHScroller 含 #' + id, closest.indexOf('#' + id) >= 0);
  });

  listPhp('api/library').filter((rel) => /\/home-[a-z0-9-]+\.php$/i.test(rel)).forEach((rel) => {
    pass('DEPLOY_FILES ' + rel, deploy.indexOf("'" + rel + "'") !== -1);
  });

  if (/id="home-heji-rec"/.test(html)) {
    const btn = read('content/js/catalogHomeRecBtn.js') + home;
    const rec = read('includes/media/catalog_home_rec.php') + read('includes/media/catalog_query.php');
    pass('合集类型钮表', /collection:/.test(btn) && /home-heji\.php/.test(btn) && /home-type\.php/.test(btn));
    pass('合集类型 catalog 旗', /tenonrailCatalogAttachHejiRec/.test(rec) && /tenonrailCatalogAttachTypeRec/.test(rec));
    pass('合集零件无 openPlaylist', !/openPlaylist/.test(read('content/js/homeHejiTypeRec.js')));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/plan-leak-audit', run };
