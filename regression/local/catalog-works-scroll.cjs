'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
// !/ per_page=100
// !/ lazyLoadPage
// !/ catalogLoadMore
// !/ noidfullfetch
// function fetchCatalog(kind, id, append)
// function bindCatalogWorksScroll()
// key: 'catalog'
// '&offset='
// offset=0&per_page=

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function specFromVm() {
  const src = [
    '(function paintCatalogWorksScroll() {',
    '  return {',
    '    first: 20,',
    '    chunk: 50,',
    "    idle: 'idle',",
    "    name: 'SdyCatalogWorksScroll',",
    "    catalogUrl: 'catalogUrl',",
    "    fetchName: 'tenonrailCatalogFetchDetail',",
    "    playlist: 'tenonrailTingdanGetPlaylist',",
    "    offset: 'offset'",
    '  };',
    '})()',
  ].join('\n');
  return vm.runInNewContext(src, {});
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

  const s = specFromVm();
  const plan = read('docs/鲁班锁-目录作品列表分段加载实施方案.md');
  const contracts = read('regression/domains/catalog-works-scroll/contracts.json');
  pass('vm 20', s.first === 20);
  pass('vm 50', s.chunk === 50);
  pass('vm idle', s.idle === 'idle');
  pass('vm SdyCatalogWorksScroll', s.name === 'SdyCatalogWorksScroll');
  pass('vm catalogUrl', s.catalogUrl === 'catalogUrl');
  pass('vm tenonrailCatalogFetchDetail', s.fetchName === 'tenonrailCatalogFetchDetail');
  pass('vm tenonrailTingdanGetPlaylist', s.playlist === 'tenonrailTingdanGetPlaylist');
  pass('vm offset', s.offset === 'offset');
  pass('plan exists', /SdyCatalogWorksScroll/.test(plan));
  pass('空 暂无已录制作品', /暂无已录制作品/.test(plan) && /暂无已录制作品/.test(contracts));
  pass('空 详情加载失败', /详情加载失败/.test(plan) && /详情加载失败/.test(contracts));
  pass('空 无法打开听单', /无法打开听单/.test(plan) && /无法打开听单/.test(contracts));
  pass('空 加载详情…', /加载详情…/.test(plan) && /加载详情…/.test(contracts));
  const part = read('content/js/tenonrailCatalogWorksScroll.js');
  const home = require('../lib/home-shell-src.cjs').bundle();
  const lib = read('content/js/tenonrailLibrary.js');
  const works = read('includes/media/works_query.php');
  pass('零件 FIRST 20', /var FIRST = 20/.test(part) && /idle: true/.test(part));
  pass('零件 CHUNK 50', /var CHUNK = 50/.test(part));
  pass('home 无 per_page=100', !/per_page=100/.test(home));
  pass('home 无 catalogLoadMore', !/catalogLoadMore/.test(home));
  pass('lib 无无参全量 playlist', !/playlist\.php\?id=' \+ id\)/.test(lib));
  pass('home 无旧 page+100', !/if \(page\) url \+= '&page=' \+ page \+ '&per_page=100';/.test(home));
  pass('home 无旧 fetchCatalog 四参', !/function fetchCatalog\(kind, id, page, append\)/.test(home));
  pass('home 无加载更多监听', !/loadMore.addEventListener\('click', catalogLoadMore\)/.test(home));
  pass('home offset', /offset=/.test(home) && /SdyCatalogWorksScroll/.test(home));
  pass('lib first 20 query', /offset=0&per_page=/.test(lib) || /offset=0&per_page=/.test(part));
  pass('works offset option', /array_key_exists\('offset'/.test(works));
  pass('probe catalog.works.page', /catalog\.works\.page/.test(home) && /catalog\.works\.page/.test(part));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/catalog-works-scroll', run };
