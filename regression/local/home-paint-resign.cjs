'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  function read(rel) { return fs.readFileSync(path.join(baseFor(root, rel || ''), rel), 'utf8'); }
  const rec = read('content/js/home/home-recommend.js');
  const apply = read('content/js/tenonrailHomeRecommendApply.js');
  const item = read('content/js/homeWorkGridItem.js');
  const idle = read('content/js/tenonrailHomeIdleAhead.js');
  const reg = read('regression/run.cjs');
  const clear = "gridEl.innerHTML = '';";
  const pageClear = "if (gridEl) gridEl.innerHTML = '';";
  const reset = 'global.__tenonrailHomePaintIds = [];';
  const paintFn = item.slice(item.indexOf('function paintPrefetch'), item.indexOf('function pressPrefetch'));
  pass('清空后再签', rec.indexOf(clear) >= 0 && rec.indexOf(reset) > rec.indexOf(clear));
  /* 2026-11-12：首页岛接管后，清空这一步要带条件（岛根是 Vue 的，innerHTML='' 会拆 vnode）。
     判据认两种形态：无条件的原句，和带 !island 守卫的同一句；顺序断言不变 ——
     只要发生了清空，就必须在同一处重置 __tenonrailHomePaintIds，否则预签名额会泄漏。 */
  pass('换页清空后再签',
    (apply.indexOf(pageClear) >= 0 || /if \(gridEl && !island\) gridEl\.innerHTML = '';/.test(apply))
    && apply.indexOf(reset) > apply.indexOf("gridEl.innerHTML = ''"));
  pass('防：重绘后不许整页签满', !/PAINT_N = 10/.test(rec + apply));
  pass('L2 防：清空与重画之间必须倒空名额', !/gridEl\.innerHTML = '';\s*items\.forEach/.test(rec));
  pass('防：画完那一次不许灌引擎', !/armEngine:\s*1/.test(paintFn) && paintFn.indexOf('armEngine: 0') >= 0);
  pass('只签地址', item.indexOf('prefetchWork(item, { armEngine: 0 })') >= 0 && item.indexOf('var PAINT_N = 2;') >= 0);
  pass('按下仍保留灌引擎', item.indexOf('prefetchWork(item, { armEngine: 1, press: 1 })') >= 0);
  pass('闲时旗标不清', idle.indexOf('if (global.__tenonrailHomePrefetchClaimed) return Promise.resolve();') >= 0);
  pass('缓存再画入口不改', rec.indexOf('paintRecommendItems(cached.items);') >= 0);
  pass('追加枝不倒空', apply.indexOf('recommendState.items = recommendState.items.concat(items);') >= 0);

  /* 首页岛三件（2026-11-12 排期第 3 刀）。
     此前这三件在 `home` 域里，却不在任何套件的 reads 中 —— 收窄只能退成「这个域的套件都跑」。
     这三条不是为收窄凑数，每条都对着今天实际踩过的坑：
       ① 先给老 grid 改名再挂载：反证里实测过一次「先挂载后按 id 找老节点」，
          结果拿到的是岛刚渲染出来的同名根，把岛自己改名藏了 —— 整页空；
       ② 桥的白名单只有点开和按下预取：不许再加第三个入口（铁律：岛只做投影）；
       ③ 岛根节点自带 #home-work-grid：这条是 ① 的前提，根不自带 id 就对不上，
          而且会和老节点形成两个同 id。 */
  const islandHost = read('content/js/vue-islands/home-host.js');
  const islandBridge = read('content/js/vue-islands/home-bridge.js');
  const islandArt = read('content/js/vue-islands/home-island.js');
  pass('首页岛：先给老 grid 改名再挂载（后改名会把岛自己藏了）',
    islandHost.indexOf('takeLegacyGrid()') > 0
      && islandHost.indexOf('takeLegacyGrid()') < islandHost.indexOf('.mount({'));
  pass('首页岛：桥的白名单只有点开和按下预取',
    /var ALLOW = \{ playWork: true, prefetchWork: true \};/.test(islandBridge)
      && /setPrefetchHandler/.test(read('content/js/tenonrailHomeRecommendApply.js')));
  pass('首页岛：岛根节点自带 #home-work-grid（改名逻辑的前提）',
    islandArt.indexOf('home-work-grid') >= 0);
  pass('点名套件已注册', reg.indexOf("require('./local/home-paint-resign.cjs'),") >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/home-paint-resign', run: run };
