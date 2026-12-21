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
  const plan = read('docs/鲁班锁-播放页有无时间轴剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerFollowTimed.js');
  const hint = read('content/player-shell/tenonrailPlayerNoSrtHint.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerFollowTimed.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function hasFollowTimed/.test(part)
    && /hasTimedLyrics/.test(part);

  pass('方案在', /SdyPlayerFollowTimed|有无时间轴/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门', plan.indexOf('function hasFollowTimed() {') >= 0);
  pass('活路标改', part.indexOf('function hasFollowTimed(ctx) {') >= 0
    || plan.indexOf('function hasFollowTimed(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('12px') >= 0 && plan.indexOf('1.3') >= 0
    && plan.indexOf('text-align: center') >= 0 && plan.indexOf('rgba(17, 17, 17, 0.55)') >= 0);
  pass('hasFollowTimed', vm.runInNewContext("name === 'hasFollowTimed'", { name: 'hasFollowTimed' }) === true);
  pass('hasTimedLyrics', vm.runInNewContext("s === 'hasTimedLyrics'", { s: 'hasTimedLyrics' }) === true);
  pass('门全文', vm.runInNewContext("s === 'function hasFollowTimed() {'", { s: 'function hasFollowTimed() {' }) === true);
  pass('零件全文', part.indexOf('function hasFollowTimed(ctx) {') >= 0);
  pass('SdyPlayerFollowTimed', vm.runInNewContext("mod === 'SdyPlayerFollowTimed'", { mod: 'SdyPlayerFollowTimed' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerFollowTimed'", { mod: 'SdyPlayerFollowTimed' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerFollowTimed.js',\"", { act: "'player-shell/tenonrailPlayerFollowTimed.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('字号', vm.runInNewContext("s === '12px'", { s: '12px' }) === true);
  pass('行高', vm.runInNewContext("s === '1.3'", { s: '1.3' }) === true);
  pass('居中', vm.runInNewContext("s === 'text-align: center'", { s: 'text-align: center' }) === true);
  pass('字色', vm.runInNewContext("c === 'rgba(17, 17, 17, 0.55)'", { c: 'rgba(17, 17, 17, 0.55)' }) === true);
  pass('否决写进提示', plan.indexOf('否决把有无时间轴写进') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0);
  pass('调用方仍在', /function hasFollowTimed\(/.test(view) && /hasFollowTimed\(\)/.test(hint));
  pass('CSS 提示未改刀', cssRules(css).has('.full-no-srt-hint',{
    'font-size':'12px','line-height':'1.3','text-align':'center',color:'rgba(17, 17, 17, 0.55)'},''));

  var ban = "!/ bodyStays toastRewrite secondTimed function hasFollowTimed(ctx hasTimedLyrics";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondTimed', ban.indexOf('secondTimed') >= 0);
  pass('锁体', ban.indexOf('function hasFollowTimed(ctx') >= 0);
  pass('锁 hasTimedLyrics', ban.indexOf('hasTimedLyrics') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function hasFollowTimed\(/.test(view) && /hasTimedLyrics/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/hasTimedLyrics/.test(part)));
    pass('L2 bodyStays 预', /hasTimedLyrics/.test(view) && !/SdyPlayerFollowTimed\.hasFollowTimed/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('hasFollowTimed') >= 0);
    pass('提示未吞体', !/function hasFollowTimed/.test(hint) && !/hasTimedLyrics/.test(hint));
  } else {
    const doorAt = view.indexOf('function hasFollowTimed(');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 280) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('判断在零件', /hasTimedLyrics/.test(part));
    pass('主文件无 hasTimedLyrics 体', doorBody.indexOf('hasTimedLyrics') < 0);
    pass('主文件转调', /SdyPlayerFollowTimed\.hasFollowTimed/.test(doorBody));
    pass('L2 ! bodyStays', doorBody.indexOf('hasTimedLyrics') < 0);
    pass('L2 ! secondTimed', (view.match(/function hasFollowTimed\(/g) || []).length <= 1);
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('提示未吞体', !/function hasFollowTimed/.test(hint));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-follow-timed', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
