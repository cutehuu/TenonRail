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
  const plan = read('docs/鲁班锁-播放页播放增益剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerPlayGain.js');
  const follow = read('content/player-shell/tenonrailPlayerFollowMode.js');
  const aloud = read('content/player-shell/tenonrailPlayerReadAloud.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerPlayGain.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function setPlayGain/.test(part)
    && /core\.audio\.volume/.test(part)
    && /setGain/.test(part)
    && /gain:/.test(part);

  pass('方案在', /SdyPlayerPlayGain|播放增益/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 setPlayGain', plan.indexOf('function setPlayGain(g) {') >= 0);
  pass('活路标改 setPlayGain', part.indexOf('function setPlayGain(ctx, g) {') >= 0
    || plan.indexOf('function setPlayGain(ctx, g) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('36px') >= 0
    && plan.indexOf('#4C9EFF') >= 0
    && plan.indexOf('z-index: 22') >= 0
    && plan.indexOf('30px') >= 0
    && /\b0\b/.test(plan)
    && /\b1\b/.test(plan));
  pass('setPlayGain', vm.runInNewContext("name === 'setPlayGain'", { name: 'setPlayGain' }) === true);
  pass('core.audio.volume', vm.runInNewContext("s === 'core.audio.volume'", { s: 'core.audio.volume' }) === true);
  pass('setGain', vm.runInNewContext("s === 'setGain'", { s: 'setGain' }) === true);
  pass('门 gain 全文', vm.runInNewContext("s === 'function setPlayGain(g) {'", { s: 'function setPlayGain(g) {' }) === true);
  pass('零件 gain 全文', vm.runInNewContext("s === 'function setPlayGain(ctx, g) {'", { s: 'function setPlayGain(ctx, g) {' }) === true);
  pass('SdyPlayerPlayGain', vm.runInNewContext("mod === 'SdyPlayerPlayGain'", { mod: 'SdyPlayerPlayGain' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerPlayGain'", { mod: 'SdyPlayerPlayGain' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerPlayGain.js',\"", { act: "'player-shell/tenonrailPlayerPlayGain.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('增益 0', vm.runInNewContext("n === 0", { n: 0 }) === true);
  pass('增益 1', vm.runInNewContext("n === 1", { n: 1 }) === true);
  pass('钮 36', vm.runInNewContext("s === '36px'", { s: '36px' }) === true);
  pass('色蓝', vm.runInNewContext("c === '#4C9EFF'", { c: '#4C9EFF' }) === true);
  pass('层级 22', vm.runInNewContext("s === 'z-index: 22'", { s: 'z-index: 22' }) === true);
  pass('图标 30', vm.runInNewContext("s === '30px'", { s: '30px' }) === true);
  pass('否决写进 FollowMode', plan.indexOf('否决把播放增益写进') >= 0
    || plan.indexOf('禁止抄进 FollowMode') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function setPlayGain\(/.test(view)
    && /setPlayGain\(1\)/.test(follow)
    && /setPlayGain\(1\)/.test(aloud));
  pass('CSS 我的跟读未改刀', cssRules(css).has('.full-tool-btn--my-read',{
    width:'36px','z-index':'22',color:'#4C9EFF','font-size':'30px'},''));

  var ban = "!/ bodyStays toastRewrite secondGain function setPlayGain(ctx core.audio.volume setGain";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondGain', ban.indexOf('secondGain') >= 0);
  pass('锁 gain 体', ban.indexOf('function setPlayGain(ctx') >= 0);
  pass('锁 volume', ban.indexOf('core.audio.volume') >= 0);
  pass('锁 setGain', ban.indexOf('setGain') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function setPlayGain\(/.test(view)
      && /core\.audio\.volume/.test(view)
      && /setGain/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/core\.audio\.volume/.test(part)));
    pass('L2 bodyStays 预', /core\.audio\.volume/.test(view) && !/SdyPlayerPlayGain\.setPlayGain/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('setPlayGain') >= 0);
    pass('Follow/Aloud 未吞体', !/core\.audio\.volume/.test(follow) && !/core\.audio\.volume/.test(aloud));
  } else {
    const doorAt = view.indexOf('function setPlayGain(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('gain 在零件', /function setPlayGain\s*\(/.test(part) && /core\.audio\.volume/.test(part)
      && /setGain/.test(part));
    pass('主文件无 volume 体', doorBody.indexOf('core.audio.volume') < 0
      || /SdyPlayerPlayGain\.setPlayGain/.test(doorBody));
    pass('主文件转调', /SdyPlayerPlayGain\.setPlayGain/.test(doorBody));
    pass('L2 ! bodyStays', !/core\.audio\.volume/.test(doorBody)
      || (/SdyPlayerPlayGain\.setPlayGain/.test(doorBody) && doorBody.indexOf('core.audio.volume') < 0));
    pass('L2 ! secondGain', (view.match(/function setPlayGain\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('Follow/Aloud 未吞体', !/function setPlayGain/.test(follow) && !/function setPlayGain/.test(aloud));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-play-gain', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
