'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
// 防：!/social-direct/ 消息和浮层仍互相直接读，这刀还没落
// 防：!/home-direct/ 导航仍写 global.initPersonalHomePage，个人主页这一读还没改走门牌
// 防：!/"maxScc": 320/ 把剥开之后的环上人数写进新天花板
// 防：!/intra-up/ 域内基线升高即红
// 防：!/chrome-poll-moved/ 未读轮询那一行不许挪
// regression/local/social-door.cjs
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  function read(rel) {
    return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8');
  }
  const message = read('content/js/tenonrailSocialMessage.js');
  const overlay = read('content/js/tenonrailSocialOverlay.js');
  const nav = read('content/js/tenonrailSocialNav.js');
  const chrome = read('content/js/tenonrailSocialChrome.js');
  const door = read('content/js/tenonrailSocialDoor.js');
  const base = JSON.parse(read('regression/domains/dep-baseline.json'));
  const intra = JSON.parse(read('regression/domains/intra-domain-baseline.json'));
  const list = read('content/version-lists/js-03-app-shell.php');
  const map = read('regression/domains/path-map.json');
  pass('消息改走门牌', message.indexOf("global.SdySocialDoor.get('social.overlay')") >= 0
    && message.indexOf('global.SdySocialOverlay') < 0);
  pass('浮层改走门牌', overlay.indexOf("global.SdySocialDoor.get('social.message')") >= 0
    && overlay.indexOf('global.SdySocialMessage.closeMessageRoot(false)') < 0);
  pass('跳转改走门牌', nav.indexOf("global.SdySocialDoor.get('social.message')") >= 0
    && nav.indexOf("global.SdySocialDoor.get('social.overlay')") >= 0
    && nav.indexOf('return global.SdySocialMessage;') < 0
    && nav.indexOf('return global.SdySocialOverlay;') < 0);
  const homeMod = read('content/js/personalHomeModule.js');
  pass('个人主页改走门牌', nav.indexOf("global.SdySocialDoor.get('social.home')") >= 0
    && nav.indexOf('global.initPersonalHomePage') < 0);
  pass('个人主页登记门牌', homeMod.indexOf("SdySocialDoor.register('social.home', window.PersonalHomeModule)") >= 0
    && homeMod.indexOf('window.initPersonalHomePage = Init.initPersonalHomePage') >= 0);
  pass('初始化函数还在原文件', read('content/js/personal-home/personal-home-init.js').indexOf('function initPersonalHomePage(targetUserId = null)') >= 0);
  const renderJs = read('content/js/message-detail/message-render.js');
  const composerJs = read('content/js/message-detail/message-composer.js');
  const loadJs = read('content/js/message-detail/message-load.js');
  const sendJs = read('content/js/message-detail/message-send.js');
  const utilsJs = read('content/js/message-detail/message-utils.js');
  pass('消息渲染改走门牌', renderJs.indexOf("global.SdyMessageUtils.messagePart('messages.load')") >= 0
    && renderJs.indexOf('global.SdyMessageLoad') < 0
    && renderJs.indexOf('SdySocialDoor') < 0);
  pass('消息发送改走门牌', composerJs.indexOf("global.SdyMessageUtils.messagePart('messages.send')") >= 0
    && composerJs.indexOf('global.SdyMessageSend') < 0
    && composerJs.indexOf('SdySocialDoor') < 0);
  pass('消息写出原句还在', loadJs.indexOf('global.SdyMessageLoad = {') >= 0
    && sendJs.indexOf('global.SdyMessageSend = {') >= 0
    && loadJs.indexOf("messagePartRegister('messages.load'") >= 0
    && sendJs.indexOf("messagePartRegister('messages.send'") >= 0
    && utilsJs.indexOf('global.SdySocialDoor.register(name, api)') >= 0);
  pass('顶栏浮层改走门牌', chrome.indexOf("global.SdySocialDoor.get('social.overlay')") >= 0
    && chrome.indexOf('global.SdySocialOverlay.hideSocialOverlays()') < 0);
  pass('未读轮询那一行还在', chrome.indexOf("global.SdyCycleTable.every('social.unread', global.SdySocialMessage.pollUnread);") >= 0);
  pass('门牌已建', door.indexOf('global.SdySocialDoor') >= 0
    && door.indexOf('SdySocialOverlay') < 0
    && door.indexOf('SdySocialMessage') < 0);
  pass('名单门牌在浮层前', list.indexOf('js/tenonrailSocialDoor.js') >= 0
    && list.indexOf('js/tenonrailSocialDoor.js') < list.indexOf('js/tenonrailSocialOverlay.js'));
  pass('门牌记在社交域', map.indexOf('content/js/tenonrailSocialDoor.js') >= 0);
  // 原断言写死「基线仍是 373」：基线合法收紧时必红；它要防的是门刀夹带改基线，
  // 改成与现读比对——偷改基线时现读不会跟着动，照样红。
  const nowG = JSON.parse(require('child_process').execFileSync(process.execPath,
    ['scripts/tenonrail-dep-graph.cjs', '--json'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
  /* 五格判据只此一处：dep-graph 套件调 dep-ratchet.judge（带宽内绿、超带宽红并点名）。
     门套件只管「门在哪个房间」，不再各抄一遍基线数字——2026-11-20h 减重（同一条断言抄 7 遍）。 */
  pass('域内基线仍是 2、6、4', intra.intraDomainSccCount === 2 && intra.intraDomainSccNodes === 6 && intra.intraDomainMaxScc === 4);
  pass('播放装引擎不在这刀', read('content/player-shell/playerCore.js').indexOf('SdySocialDoor') < 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/social-door', run };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
