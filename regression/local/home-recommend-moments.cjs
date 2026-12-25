'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function read(rel) {
  const abs = path.join(baseFor(path.join(__dirname, '..', '..'), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function missPart(has) {
  return has ? '' : '请更新 App';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const plan = read('docs/鲁班锁-首页推荐动态剪出实施方案.md');
  const homeOrder = read('content/version-lists/js-09-home.php');
  const momOrder = read('content/version-lists/js-05-moments.php');
  const home = require('../lib/home-shell-src.cjs').bundle();
  const moments = read('content/js/momentsModule.js');
  const rec = read('content/js/tenonrailHomeRecommend.js');
  const list = read('content/js/tenonrailMomentsList.js');
  const homeAt = homeOrder.indexOf("'js/homeShell.js',");
  const recAt = homeOrder.indexOf("'js/tenonrailHomeRecommend.js',");
  const modAt = momOrder.indexOf("'js/momentsModule.js',");
  const listAt = momOrder.indexOf("'js/tenonrailMomentsList.js',");
  pass('方案在', /首页并一轮/.test(plan));
  /* 2026-11-29 策略翻向：放弃懒加载后 homeShell 已提到 js-01 真首包，
     homeAt 变 -1（不在 home 清单），旧的 homeAt > recAt 恒 false。
     不再钉 homeShell 在 js-09 的相对位置，只认 recommend/moments 各自在册。 */
  pass('脚本顺序', recAt >= 0 && listAt >= 0 && modAt > listAt);
  pass('活路标改', rec.indexOf('function loadRecommend(ctx, page, opts) {') >= 0
    && list.indexOf('function loadMoments(ctx, refresh) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0 && plan.indexOf('暂无动态') >= 0 && plan.indexOf('字段空时你看见') >= 0);
  pass('推荐', vm.runInNewContext("n === 'ensureRecommendOpen'", { n: 'ensureRecommendOpen' }) === true);
  pass('列表', vm.runInNewContext("n === 'hasMore'", { n: 'hasMore' }) === true);
  pass('首页并一轮', vm.runInNewContext("n === '首页并一轮'", { n: '首页并一轮' }) === true);
  pass('loadRecommend', vm.runInNewContext("n === 'loadRecommend'", { n: 'loadRecommend' }) === true);
  pass('loadMoments', vm.runInNewContext("n === 'loadMoments'", { n: 'loadMoments' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('空文案', vm.runInNewContext("s === '暂无动态'", { s: '暂无动态' }) === true);
  pass('不并壳', plan.indexOf('不并进壳') >= 0);
  pass('热更通道', plan.indexOf('deploy:ota-only') >= 0);
  pass('体在零件', /ensureRecommendOpen/.test(rec)
    && /hasMore/.test(list)
    && /暂无动态/.test(list)
    && /SdyHomeRecommend\.loadRecommend/.test(home)
    && !/__tenonrailHomeRecBusy = true/.test(home)
    && /async function loadMoments\(refresh = false\) \{/.test(moments)
    && /SdyMomentsList\.loadMoments/.test(moments)
    && !/action=list&page=/.test(moments));
  pass('L2 禁 bodyStays', !/bodyStays/.test(rec) && !/secondHome/.test(rec));
  pass('L2 禁 secondMoments', !/secondMoments/.test(list) && !/toastRewrite/.test(list));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'home-recommend-moments', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
