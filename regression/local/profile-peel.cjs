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
  const plan = read('docs/鲁班锁-个人中心剪出实施方案.md');
  const god = read('content/js/profileCenterModule.js');
  const list = read('content/version-lists/js-06-profile.php');
  const redeem = read('content/js/tenonrailProfileRedeem.js');
  const pwd = read('content/js/tenonrailProfilePassword.js');
  const phone = read('content/js/tenonrailProfilePhone.js');
  const apply = read('content/js/tenonrailProfileApply.js');
  pass('方案在', /个人中心并一轮/.test(plan));
  pass('活路标改', redeem.indexOf('function initRedemption(ctx) {') >= 0
    && redeem.indexOf('兑换零件桩（方案未开刀）。') >= 0
    && redeem.indexOf("inviteLink.addEventListener('click', function () {") >= 0
    && pwd.indexOf('function initPasswordChange(ctx) {') >= 0
    && pwd.indexOf('改密零件桩（方案未开刀）。') >= 0
    && phone.indexOf('function initChangePhone(ctx) {') >= 0
    && phone.indexOf('改号零件桩（方案未开刀）。') >= 0
    && apply.indexOf('function initApplyPage(ctx) {') >= 0
    && apply.indexOf('申请零件桩（方案未开刀）。') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0 && plan.indexOf('字段空时你看见') >= 0 && plan.indexOf('个人中心并一轮') >= 0);
  pass('兑换', vm.runInNewContext("n === 'initRedemption'", { n: 'initRedemption' }) === true);
  pass('改密', vm.runInNewContext("n === 'initPasswordChange'", { n: 'initPasswordChange' }) === true);
  pass('改号', vm.runInNewContext("n === 'initChangePhone'", { n: 'initChangePhone' }) === true);
  pass('申请', vm.runInNewContext("n === 'initApplyPage'", { n: 'initApplyPage' }) === true);
  pass('个人中心并一轮', vm.runInNewContext("n === '个人中心并一轮'", { n: '个人中心并一轮' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('不并首页', plan.indexOf('不并进首页') >= 0);
  pass('热更通道', plan.indexOf('deploy:ota-only') >= 0 && plan.indexOf('只改不发版') >= 0);
  pass('体在零件', /function initRedemption\(ctx\) \{/.test(redeem)
    && /selectedCardType/.test(redeem)
    && !/selectedCardType/.test(god)
    && /SdyProfileRedeem\.initRedemption/.test(god)
    && /function initPasswordChange\(ctx\) \{/.test(pwd)
    && /password-change-form/.test(pwd)
    && !/password-change-form/.test(god)
    && /SdyProfilePassword\.initPasswordChange/.test(god)
    && /function initChangePhone\(ctx\) \{/.test(phone)
    && /btn-change-phone/.test(phone)
    && !/btn-change-phone/.test(god)
    && /SdyProfilePhone\.initChangePhone/.test(god)
    && /function initApplyPage\(ctx\) \{/.test(apply)
    && /btn-profile-applies/.test(apply)
    && /SdyProfileApply\.initApplyPage/.test(god)
    && list.indexOf("'js/tenonrailProfileApply.js',") >= 0
    && list.indexOf("'js/tenonrailProfileApply.js',") < list.indexOf("'js/profileCenterModule.js',"));
  pass('L2 禁 bodyStays', !/bodyStays/.test(redeem) && !/secondPwd/.test(pwd));
  pass('L2 禁 secondPhone', !/secondPhone/.test(phone) && !/secondApply/.test(apply) && !/toastRewrite/.test(apply));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'profile-peel', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
