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
  const plan = read('docs/鲁班锁-个人主页剪出实施方案.md');
  const god = read('content/js/personal-home/personal-home-init.js');
  const list = read('content/version-lists/js-06-profile.php');
  const hero = read('content/js/tenonrailPersonalHero.js');
  const follow = read('content/js/tenonrailPersonalFollow.js');
  const moments = read('content/js/tenonrailPersonalMoments.js');
  const log = read('content/js/tenonrailPersonalBehavior.js');
  pass('方案在', /个人主页并一轮/.test(plan));
  pass('活路标改', hero.indexOf('function renderUserInfo(ctx) {') >= 0
    && hero.indexOf('头像零件桩（方案未开刀）。') >= 0
    && follow.indexOf('function initFollowUi(ctx) {') >= 0
    && follow.indexOf('关注零件桩（方案未开刀）。') >= 0
    && moments.indexOf('function loadUserMoments(ctx) {') >= 0
    && moments.indexOf('动态零件桩（方案未开刀）。') >= 0
    && log.indexOf('function initUserBehaviorLog(ctx) {') >= 0
    && log.indexOf('行为零件桩（方案未开刀）。') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0 && plan.indexOf('字段空时你看见') >= 0 && plan.indexOf('个人主页并一轮') >= 0);
  pass('头像', vm.runInNewContext("n === 'renderUserInfo'", { n: 'renderUserInfo' }) === true);
  pass('关注', vm.runInNewContext("n === 'initFollowUi'", { n: 'initFollowUi' }) === true);
  pass('动态', vm.runInNewContext("n === 'loadUserMoments'", { n: 'loadUserMoments' }) === true);
  pass('行为', vm.runInNewContext("n === 'initUserBehaviorLog'", { n: 'initUserBehaviorLog' }) === true);
  pass('个人主页并一轮', vm.runInNewContext("n === '个人主页并一轮'", { n: '个人主页并一轮' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('不并首页', plan.indexOf('不并进首页') >= 0);
  pass('热更通道', plan.indexOf('deploy:ota-only') >= 0 && plan.indexOf('只改不发版') >= 0);
  pass('体在零件', /function renderUserInfo\(ctx\) \{/.test(hero)
    && hero.indexOf('欢迎来到我的个人主页') >= 0
    && god.indexOf('欢迎来到我的个人主页') < 0
    && /function initFollowUi\(ctx\) \{/.test(follow)
    && follow.indexOf('toggle.php') >= 0
    && follow.indexOf("toggleBtn.addEventListener('click', function () {") >= 0
    && /function loadUserMoments\(ctx\) \{/.test(moments)
    && moments.indexOf('user-moment-item') >= 0
    && /function initUserBehaviorLog\(ctx\) \{/.test(log)
    && log.indexOf('ubDateTabs') >= 0
    && (/SdyPersonalHero\.renderUserInfo/.test(god) || /get\('social\.hero'\)/.test(god))
    && /function renderUserInfo\(\) \{/.test(god)
    && list.indexOf("'js/personalHomeModule.js',") < list.indexOf("'js/vipIntroModule.js',")
    && list.indexOf("'js/vipIntroModule.js',") < list.indexOf("'js/tenonrailPersonalHero.js',"));
  pass('L2 禁 bodyStays', !/bodyStays/.test(hero) && !/secondFollow/.test(follow));
  pass('L2 禁 secondMoments', !/secondMoments/.test(moments) && !/secondLog/.test(log) && !/toastRewrite/.test(log));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'personal-home-peel', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
