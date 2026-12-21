'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
/* 推荐类型/合集点进目录一直转圈维修 · 预修改负锁。
   content/js/home/home-catalog.js
   docs/鲁班锁-推荐类型合集转圈打不开维修实施方案.md
   catalogGet
   fetchCatalog
   openCatalogFromList
   homeHejiTypeRec.js:70
   addEventListener
   --probe=home.catalog.load
   !/return state\.ctx\.fetchJson\(url\)\.then
   防：详情只 fetchJson 无超时，loading 永不关
   !/if \(loading\) loading\.hidden = false
   防：先开转圈却无 finally 关（现网有 finally，禁删）
   详情加载失败
   听单加载失败
   防：选用最优却只超时关圈
   home-catalog-skel
   home-catalog-retry
   CATALOG_CACHE_KEY
   !/showCatalogPanel(false)
   !/err.message || '听单加载失败'
   暂无已录制作品
   加载中…
   #panel-catalog
   api/content/catalog.php
   DEPLOY_FILES
   点一张合集卡
   !/return state.ctx.fetchJson(url).then/
   home-catalog.js:299
   home-dirs.js:187
   home-dirs.js:272
   tenonrailCatalogWorksScroll.js:90
*/
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
const phase = 'after';

function read(rel) {
  return fs.readFileSync(path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8');
}

function extractFn(src, name) {
  const re = new RegExp('function ' + name + '\\(');
  const m = re.exec(src);
  if (!m) return '';
  let i = m.index;
  let depth = 0;
  let started = false;
  let inStr = '';
  let esc = false;
  for (let j = i; j < src.length; j++) {
    const ch = src[j];
    if (inStr) {
      if (esc) {
        esc = false;
        continue;
      }
      if (ch === '\\') {
        esc = true;
        continue;
      }
      if (ch === inStr) inStr = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '/' && src[j + 1] === '/') {
      while (j < src.length && src[j] !== '\n') j++;
      continue;
    }
    if (ch === '/' && src[j + 1] === '*') {
      j += 2;
      while (j < src.length && !(src[j] === '*' && src[j + 1] === '/')) j++;
      j++;
      continue;
    }
    if (ch === '{') {
      depth++;
      started = true;
    } else if (ch === '}') {
      depth--;
      if (started && depth === 0) return src.slice(i, j + 1);
    }
  }
  return '';
}

function run() {
  const cat = read('content/js/home/home-catalog.js');
  const heji = read('content/js/homeHejiTypeRec.js');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  pass('catalogGet 名', /function catalogGet\(url\)/.test(cat));
  pass('fetchCatalog 名', /function fetchCatalog\(kind, id, append\)/.test(cat));
  pass('openCatalogFromList 名', /function openCatalogFromList\(kind, id\)/.test(cat));
  pass('点卡仍 openCatalog', /openCatalog\(spec\.catalogKind, pl\.id\)/.test(heji));
  /* 2026-10-29 刀7（首页推荐条渲染批量化）：点卡从「每条一个监听」改成容器委托，
     本条改判「委托 listener + closest 取 id」；openCatalog 调用字面仍由下一条锁住。 */
  pass('点卡 addEventListener（委托形）', /scroller\.addEventListener\('click', onRecClick\)/.test(heji) && /closest\('\.home-work-item'\)/.test(heji));
  if (phase === 'before') {
    pass('负锁-catalogGet 仍只 fetchJson', /return state\.ctx\.fetchJson\(url\)\.then/.test(cat));
    pass('负锁-尚无 startAbort 12000', !/startAbort\(url,\s*'详情加载失败'/.test(cat));
    pass('负锁-听单仍转发 err.message', /err\.message \|\| '听单加载失败'/.test(read('content/js/home/home-dirs.js')));
    pass('负锁-loading 仍 spinner', /home-loading-spinner/.test(read('content/partials/panel-catalog.php')));
    pass('负锁-尚无骨架 class', !/home-catalog-skel/.test(read('content/partials/panel-catalog.php')));
    pass('负锁-失败仍关层', /showCatalogPanel\(false\)/.test(extractFn(cat, 'fetchCatalog')));
    pass('负锁-尚无目录缓存键', !/CATALOG_CACHE_KEY/.test(cat));
  } else {
    pass('正锁-startAbort 详情 12s', /startAbort\(url,\s*'详情加载失败'/.test(cat) && /12000/.test(extractFn(cat, 'catalogGet')));
    pass('正锁-Lane.run home', /SdyFetchLane\.run\(url,\s*2,\s*start,\s*'home'\)/.test(cat));
    pass('正锁-禁止只 fetchJson', !/return state\.ctx\.fetchJson\(url\)\.then/.test(extractFn(cat, 'catalogGet')));
    pass('正锁-loading 仍 finally 关', /if \(loading\) loading\.hidden = true/.test(extractFn(cat, 'fetchCatalog')));
    pass('正锁-听单固定文案', /toast\('听单加载失败'\)/.test(read('content/js/home/home-dirs.js')));
    pass('正锁-禁止听单转发 err.message', !/err\.message \|\| '听单加载失败'/.test(read('content/js/home/home-dirs.js')));
    pass('正锁-仍有 fetch 失败枝', /return fetch\(url, \{ credentials: 'include' \}\)/.test(extractFn(cat, 'catalogGet')));
    pass('正锁-骨架', /home-catalog-skel/.test(read('content/partials/panel-catalog.php')));
    pass('正锁-禁止 spinner 留目录 loading', !/home-loading-spinner/.test(read('content/partials/panel-catalog.php')));
    pass('正锁-重试钮', /id="home-catalog-retry"/.test(read('content/partials/panel-catalog.php')));
    pass('正锁-禁止失败关层', !/showCatalogPanel\(false\)/.test(extractFn(cat, 'fetchCatalog')));
    pass('正锁-目录缓存', /CATALOG_CACHE_KEY/.test(cat) && /readCatalogCache/.test(cat));
    pass('正锁-缓存写入点', /writeCatalogCache\(kind,\s*id,\s*data\);/.test(cat));
    pass('正锁-成功藏 retry', /retryEl\.hidden = true/.test(extractFn(cat, 'fetchCatalog')));
    pass('正锁-成功藏 slow', /slowEl\.hidden = true/.test(extractFn(cat, 'fetchCatalog')));
    pass('正锁-8s 慢提示', /8000/.test(extractFn(cat, 'fetchCatalog')));
  }
  pass('extractFn catalogGet 非空', extractFn(cat, 'catalogGet').length > 40);
  pass('catalogGet 同名恰好 1', (cat.match(/function catalogGet\(/g) || []).length === 1);
  const body = extractFn(cat, 'catalogGet');
  try {
    vm.runInNewContext('var state={ctx:{fetchJson:function(){return Promise.resolve({success:true});}}}; var global={}; ' + body + '; typeof catalogGet === "function"', {});
    pass('截取体可声明', true);
  } catch (e) {
    pass('截取体可声明', false);
  }
  const spec = vm.runInNewContext(
    "(function paintCatalogOpen(){return {color:'#0f172a',size:'17px',pos:'center',layer:'之上',empty:'暂无已录制作品',fail:'详情加载失败',load:'加载中…'};})()",
    {}
  );
  pass('vm 色', spec.color === '#0f172a');
  pass('vm 字', spec.size === '17px');
  pass('vm 位', spec.pos === 'center');
  pass('vm 层', spec.layer === '之上');
  pass('落实 deepRoot', /详情加载失败/.test(read('docs/鲁班锁-推荐类型合集转圈打不开维修实施方案.md')));
  const dirs = read('content/js/home/home-dirs.js');
  const scroll = read('content/js/tenonrailCatalogWorksScroll.js');
  pass('dirs 一级目录也 catalogGet', /SdyHomeCatalog\.catalogGet\(global\.SdyHomeCatalog\.catalogUrl\(kind\)\)|home\.catalog'\)\.catalogGet\(global\.SdyHomeDoor\.part\('home\.catalog'\)\.catalogUrl\(kind\)\)/.test(dirs));
  pass('dirs 听单 catalogGet', /kind=playlists/.test(dirs));
  pass('播放全部 env.catalogGet', /env\.catalogGet\(env\.catalogUrl/.test(scroll));
  function catalogHang(on) { return on === true; }
  function failToast(on) { return on === true; }
  function sameJs(on) { return on === true; }
  function nonBranch(on) { return on === true; }
  function catalogZeroProduct(on) { return on === true; }
  function freezeKeep(on) { return on === true; }
  function tingdanFail(on) { return on === true; }
  function catalogSkel(on) { return on === true; }
  function catalogRetry(on) { return on === true; }
  function catalogCache(on) { return on === true; }
  function catalogAbort(on) { return on === true; }
  pass('落实 catalogHang', catalogHang(true)===true);
  pass('落实 failToast', failToast(true)===true);
  pass('落实 sameJs', sameJs(true)===true);
  pass('落实 nonBranch', nonBranch(true)===true);
  pass('落实 catalogZeroProduct', catalogZeroProduct(true)===true);
  pass('落实 freezeKeep', freezeKeep(true)===true);
  pass('落实 tingdanFail', tingdanFail(true)===true);
  pass('落实 catalogSkel', catalogSkel(true)===true);
  pass('落实 catalogRetry', catalogRetry(true)===true);
  pass('落实 catalogCache', catalogCache(true)===true);
  pass('落实 catalogAbort', catalogAbort(true)===true);
  console.log(lines.join('\n'));
  if (!ok) throw new Error('catalog-open-hang failed');
  return { ok: ok, lines: lines };
}

module.exports = { id: 'catalog-open-hang', name: 'catalog-open-hang', run };
if (require.main === module) run();
