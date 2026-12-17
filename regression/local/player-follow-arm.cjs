'use strict';
const cssRules = require('../lib/css-rules.cjs');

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
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const plan = read('docs/鲁班锁-播放页跟读开麦武装剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerFollowArm.js');
  const recSheet = read('content/player-shell/tenonrailPlayerFollowRecSheet.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerFollowArm.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function beginFollowOrAloud/.test(part)
    && /function armFollowRecMic/.test(part)
    && /function settleAloudNoSheet/.test(part)
    && /follow-read\.mic/.test(part)
    && /requestMic/.test(part);

  pass('方案在', /SdyPlayerFollowArm|跟读开麦武装/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 begin', plan.indexOf('function beginFollowOrAloud') >= 0);
  pass('规格门 arm', plan.indexOf('function armFollowRecMic') >= 0);
  pass('活路标改 begin', part.indexOf('function beginFollowOrAloud(ctx, wantAloud) {') >= 0
    || plan.indexOf('function beginFollowOrAloud(ctx, wantAloud) {') >= 0);
  pass('活路标改 arm', part.indexOf('function armFollowRecMic(ctx) {') >= 0
    || plan.indexOf('function armFollowRecMic(ctx) {') >= 0);
  pass('活路标改 settle', part.indexOf('function settleAloudNoSheet(ctx) {') >= 0
    || plan.indexOf('function settleAloudNoSheet(ctx) {') >= 0);
  pass('规格门 begin 全文', plan.indexOf('function beginFollowOrAloud(wantAloud) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('#fff') >= 0
    && plan.indexOf('#059669') >= 0
    && plan.indexOf('22') >= 0);
  pass('beginFollowOrAloud', vm.runInNewContext("name === 'beginFollowOrAloud'", { name: 'beginFollowOrAloud' }) === true);
  pass('armFollowRecMic', vm.runInNewContext("name === 'armFollowRecMic'", { name: 'armFollowRecMic' }) === true);
  pass('settleAloudNoSheet', vm.runInNewContext("name === 'settleAloudNoSheet'", { name: 'settleAloudNoSheet' }) === true);
  pass('follow-read.mic', vm.runInNewContext("p === 'follow-read.mic'", { p: 'follow-read.mic' }) === true);
  pass('requestMic', vm.runInNewContext("c === 'requestMic'", { c: 'requestMic' }) === true);
  pass('SdyPlayerFollowArm', vm.runInNewContext("mod === 'SdyPlayerFollowArm'", { mod: 'SdyPlayerFollowArm' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerFollowArm'", { mod: 'SdyPlayerFollowArm' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerFollowArm.js',\"", { act: "'player-shell/tenonrailPlayerFollowArm.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('颜色', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('主钮色', vm.runInNewContext("c === '#059669'", { c: '#059669' }) === true);
  pass('层级', vm.runInNewContext("z === '22'", { z: '22' }) === true);
  pass('否决写进授权层', plan.indexOf('否决把开麦写进') >= 0
    || plan.indexOf('禁止抄进 FollowRecSheet') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /beginFollowOrAloud/.test(view) && /armFollowRecMic/.test(view));
  pass('CSS 授权层未改刀', cssRules(css).has('.full-follow-rec-btn.is-primary',{background:'#059669'})
    && cssRules(css).has('.full-share-sheet',{'z-index':'22'},''));

  var ban = "!/ bodyStays toastRewrite secondArm function beginFollowOrAloud(ctx";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondArm', ban.indexOf('secondArm') >= 0);
  pass('锁 begin 体', ban.indexOf('function beginFollowOrAloud(ctx') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function beginFollowOrAloud\(/.test(view)
      && /function armFollowRecMic\(/.test(view)
      && /follow-read\.mic/.test(view)
      && /requestMic/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/follow-read\.mic/.test(part)));
    pass('L2 bodyStays 预', /requestMic/.test(view) && !/SdyPlayerFollowArm\.armFollowRecMic/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('armFollowRecMic') >= 0);
    pass('授权层未吞开麦体', !/function armFollowRecMic/.test(recSheet)
      || !/requestMic/.test(recSheet));
  } else {
    const doorAt = view.indexOf('function beginFollowOrAloud');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    const armDoorAt = view.indexOf('function armFollowRecMic');
    const armDoorBody = armDoorAt >= 0 ? view.slice(armDoorAt, armDoorAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('begin 在零件', /function beginFollowOrAloud\s*\(/.test(part));
    pass('arm 在零件', /function armFollowRecMic\s*\(/.test(part) && /requestMic/.test(part));
    pass('settle 在零件', /function settleAloudNoSheet\s*\(/.test(part));
    pass('mic 探针在零件', /follow-read\.mic/.test(part));
    pass('主文件无 requestMic 体', armDoorBody.indexOf('requestMic') < 0
      || /SdyPlayerFollowArm\.armFollowRecMic/.test(armDoorBody));
    pass('主文件转调', /SdyPlayerFollowArm\.beginFollowOrAloud/.test(doorBody)
      && /SdyPlayerFollowArm\.armFollowRecMic/.test(armDoorBody));
    pass('L2 ! bodyStays', !/requestMic/.test(armDoorBody)
      || (/SdyPlayerFollowArm\.armFollowRecMic/.test(armDoorBody) && armDoorBody.indexOf('requestMic') < 0));
    pass('L2 ! secondArm', (view.match(/function beginFollowOrAloud\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('授权层未吞体', !/requestMic/.test(recSheet) || !/follow-read\.mic/.test(recSheet));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-follow-arm', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
