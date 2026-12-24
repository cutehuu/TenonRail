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

  const leak = require('../../scripts/lib/tenonrail-plan-leak.cjs');
  const tests = leak.selfCheck();
  pass('查漏规则正反例已执行', tests.ok && tests.lines.length>0);
  pass('写方案时译查漏：漏写整节必须指出具体缺口，旧稿口径保留',
    leak.checkLeakTranslate('文档版本：2026-10-03f\n## 分刀\n').some(line=>line.includes('查漏补缺译闸'))
      && leak.checkLeakTranslate('文档版本：2026-10-03e\n## 分刀\n').length===0);
  pass('方案检查接入实际查漏逻辑',typeof leak.checkLeakTranslate==='function'
    && read('scripts/tenonrail-plan-gate.cjs').includes('checkLeakTranslate'));
  if (!require('../lib/project-cases.cjs').productCases('plan-leak-audit')) {
    lines.push('[INFO] 无原项目时不读取推荐区、部署名单与 PHP 文件');
    return {ok,lines};
  }
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const home = require('../lib/home-shell-src.cjs').bundle();
  const html = require('../lib/index-src.cjs').bundle() + read('content/home-heji-type-strips.php');
  const closest = (home.match(/el\.closest\('([^']+)'/) || [])[1] || '';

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
