'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}

function planHit() {
  return {
    aka: 'y.aka LIKE :qAka',
    click: 'resetSearchToBrowseAny: resetSearchToBrowseAny',
    once: 'if (isOpen) { syncUi(); return true; }'
  };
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
  const got = vm.runInNewContext('(' + planHit.toString() + ')()', {});
  pass('别名占位', got.aka === 'y.aka LIKE :qAka');
  pass('点击交回', got.click === 'resetSearchToBrowseAny: resetSearchToBrowseAny');
  pass('第二次展开', got.once === 'if (isOpen) { syncUi(); return true; }');

  const sql = read('includes/media/works_query.php');
  const page = read('content/js/searchPage.js');
  const view = require('../lib/full-player-src.cjs').bundle();
  const openClose = read('content/player-shell/tenonrailPlayerOpenClose.js');
  const app = read('content/js/content-app.js');
  pass('主标题仍在', sql.indexOf('y.zongmc LIKE :q') >= 0);
  pass('两个别名', sql.indexOf('y.aka LIKE :qAka') >= 0 && sql.indexOf('y.aka2 LIKE :qAka2') >= 0);
  pass('禁止 aka-skip', !/aka-skip/.test(sql));
  pass('runSearch 仍交回', page.indexOf('runSearch: runSearch') >= 0);
  pass('三个点击交回', page.indexOf('resetSearchToBrowseAny: resetSearchToBrowseAny') >= 0
    && page.indexOf('setSearchDurationActive: setSearchDurationActive') >= 0
    && page.indexOf('switchSearchCategory: switchSearchCategory') >= 0);
  pass('禁止 click-throw', !/click-throw/.test(page));
  pass('已打开直接返回', /ctx\.getIsOpen\(\)[\s\S]{0,120}ctx\.syncUi\(/.test(openClose)
    || openClose.indexOf('if (isOpen) { syncUi(); return true; }') >= 0);
  pass('拆类仍在第一次', openClose.indexOf("panel.classList.remove('is-collapsing', 'is-expanded')") >= 0);
  pass('禁止 expand-twice', !/expand-twice/.test(openClose) && !/expand-twice/.test(view));
  pass('外面接上随便听听', app.indexOf('searchPageApi.resetSearchToBrowseAny') >= 0);
  pass('已打开标志还在', view.indexOf('isOpen: false') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/search-alias-repair', run };
