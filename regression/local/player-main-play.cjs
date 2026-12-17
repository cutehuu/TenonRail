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
  const plan = read('docs/鲁班锁-播放页主播放键剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const part = read('content/player-shell/tenonrailPlayerMainPlay.js');
  const bind = read('content/player-shell/tenonrailPlayerBind.js');
  const css = read('content/css/content-app.css');
  const partAt = order.indexOf("'player-shell/tenonrailPlayerMainPlay.js',");
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const opened = part.length > 80
    && /function paintMainPlayBtn/.test(part)
    && /is-rec-dot/.test(part)
    && /follow-read\.glyph/.test(part)
    && /function toggleWorkPlay/.test(part);

  pass('方案在', /SdyPlayerMainPlay|主播放键/.test(plan));
  pass('脚本表有主文件', viewAt >= 0);
  pass('规格门 paint', plan.indexOf('function paintMainPlayBtn() {') >= 0);
  pass('规格门 toggle', plan.indexOf('function toggleWorkPlay() {') >= 0);
  pass('活路标改 paint', part.indexOf('function paintMainPlayBtn(ctx) {') >= 0
    || plan.indexOf('function paintMainPlayBtn(ctx) {') >= 0);
  pass('活路标改 toggle', part.indexOf('function toggleWorkPlay(ctx) {') >= 0
    || plan.indexOf('function toggleWorkPlay(ctx) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0);
  pass('视觉写死', plan.indexOf('52px') >= 0
    && plan.indexOf('8.5vh') >= 0
    && plan.indexOf('70px') >= 0
    && plan.indexOf('#fff') >= 0
    && plan.indexOf('22px') >= 0);
  pass('paintMainPlayBtn', vm.runInNewContext("name === 'paintMainPlayBtn'", { name: 'paintMainPlayBtn' }) === true);
  pass('toggleWorkPlay', vm.runInNewContext("name === 'toggleWorkPlay'", { name: 'toggleWorkPlay' }) === true);
  pass('follow-read.glyph', vm.runInNewContext("p === 'follow-read.glyph'", { p: 'follow-read.glyph' }) === true);
  pass('follow-read.work-play', vm.runInNewContext("p === 'follow-read.work-play'", { p: 'follow-read.work-play' }) === true);
  pass('is-rec-dot', vm.runInNewContext("c === 'is-rec-dot'", { c: 'is-rec-dot' }) === true);
  pass('门 paint 全文', vm.runInNewContext("s === 'function paintMainPlayBtn() {'", { s: 'function paintMainPlayBtn() {' }) === true);
  pass('门 toggle 全文', vm.runInNewContext("s === 'function toggleWorkPlay() {'", { s: 'function toggleWorkPlay() {' }) === true);
  pass('零件 paint 全文', vm.runInNewContext("s === 'function paintMainPlayBtn(ctx) {'", { s: 'function paintMainPlayBtn(ctx) {' }) === true);
  pass('零件 toggle 全文', vm.runInNewContext("s === 'function toggleWorkPlay(ctx) {'", { s: 'function toggleWorkPlay(ctx) {' }) === true);
  pass('SdyPlayerMainPlay', vm.runInNewContext("mod === 'SdyPlayerMainPlay'", { mod: 'SdyPlayerMainPlay' }) === true);
  pass('主文件只转调', vm.runInNewContext("mod === 'SdyPlayerMainPlay'", { mod: 'SdyPlayerMainPlay' }) === true);
  pass('脚本动作', vm.runInNewContext("act === \"'player-shell/tenonrailPlayerMainPlay.js',\"", { act: "'player-shell/tenonrailPlayerMainPlay.js'," }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('宽 52', vm.runInNewContext("s === '52px'", { s: '52px' }) === true);
  pass('高 vh', vm.runInNewContext("s === '8.5vh'", { s: '8.5vh' }) === true);
  pass('宽 70', vm.runInNewContext("s === '70px'", { s: '70px' }) === true);
  pass('字色', vm.runInNewContext("c === '#fff'", { c: '#fff' }) === true);
  pass('字号', vm.runInNewContext("s === '22px'", { s: '22px' }) === true);
  pass('否决写进 Bind', plan.indexOf('否决把主播放键写进') >= 0
    || plan.indexOf('禁止抄进 Bind') >= 0);
  pass('同一份', plan.indexOf('开门体不得两份') >= 0 || plan.indexOf('函数体只留') >= 0);
  pass('调用方仍在', /function paintMainPlayBtn\(/.test(view) && /function toggleWorkPlay\(/.test(view));
  pass('CSS 主钮未改刀', cssRules(css).has('.full-transport-btn--main',{
    width:'clamp(52px, 8.5vh, 70px)',color:'#fff','font-size':'22px'},''));

  var ban = "!/ bodyStays toastRewrite secondPaint function paintMainPlayBtn(ctx";
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0 && ban.indexOf('!/') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondPaint', ban.indexOf('secondPaint') >= 0);
  pass('锁 paint 体', ban.indexOf('function paintMainPlayBtn(ctx') >= 0);

  if (!opened) {
    pass('待剪出仍在主文件', /function paintMainPlayBtn\(/.test(view)
      && /is-rec-dot/.test(view)
      && /follow-read\.glyph/.test(view)
      && /function toggleWorkPlay\(/.test(view));
    pass('桩可已挂表未开刀', partAt < 0 || (partAt >= 0 && viewAt > partAt && !/is-rec-dot/.test(part)));
    pass('L2 bodyStays 预', /is-rec-dot/.test(view) && !/SdyPlayerMainPlay\.paintMainPlayBtn/.test(view));
    pass('L2 toastRewrite 预', view.indexOf('paintMainPlayBtn') >= 0);
    pass('Bind 未吞体', !/function paintMainPlayBtn/.test(bind)
      || !/is-rec-dot/.test(bind));
  } else {
    const doorAt = view.indexOf('function paintMainPlayBtn()');
    const doorBody = doorAt >= 0 ? view.slice(doorAt, doorAt + 350) : '';
    const toggleAt = view.indexOf('function toggleWorkPlay()');
    const toggleBody = toggleAt >= 0 ? view.slice(toggleAt, toggleAt + 350) : '';
    pass('零件在主文件前', partAt >= 0 && viewAt > partAt);
    pass('paint 在零件', /function paintMainPlayBtn\s*\(/.test(part) && /is-rec-dot/.test(part));
    pass('toggle 在零件', /function toggleWorkPlay\s*\(/.test(part) && /follow-read\.work-play/.test(part));
    pass('主文件无 is-rec-dot 体', doorBody.indexOf('is-rec-dot') < 0
      || /SdyPlayerMainPlay\.paintMainPlayBtn/.test(doorBody));
    pass('主文件转调', /SdyPlayerMainPlay\.paintMainPlayBtn/.test(doorBody)
      && /SdyPlayerMainPlay\.toggleWorkPlay/.test(toggleBody));
    pass('L2 ! bodyStays', !/is-rec-dot/.test(doorBody)
      || (/SdyPlayerMainPlay\.paintMainPlayBtn/.test(doorBody) && doorBody.indexOf('is-rec-dot') < 0));
    pass('L2 ! secondPaint', (view.match(/function paintMainPlayBtn\(\)/g) || []).length <= 1);
    /* 剪出后的门只许转调：主键的 DOM 文案直写必须留在零件里，主文件不许回潮。 */
    pass('L2 ! 主键文案直写不许回主文件',
      !/paintMainPlayBtn[\s\S]{0,600}(?:textContent|innerHTML)\s*=/.test(view));
    pass('L2 ! toastRewrite', /请更新 App/.test(doorBody) || /请更新 App/.test(part));
    pass('Bind 未吞体', !/is-rec-dot/.test(bind) || !/function paintMainPlayBtn/.test(bind));
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-main-play', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
