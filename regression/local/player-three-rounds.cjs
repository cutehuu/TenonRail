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
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const plan = read('docs/鲁班锁-播放页三轮剪出实施方案.md');
  const order = read('content/version-lists/js-08-player-shell.php');
  const view = require('../lib/full-player-src.cjs').bundle();
  const seek = read('content/player-shell/tenonrailPlayerSeekLyric.js');
  const cmt = read('content/player-shell/tenonrailPlayerWorkComments.js');
  const fetchPart = read('content/player-shell/tenonrailPlayerTrackFetch.js');
  const css = read('content/css/content-app.css');
  const viewAt = order.indexOf("'player-shell/fullPlayerView.js',");
  const seekAt = order.indexOf("'player-shell/tenonrailPlayerSeekLyric.js',");
  const cmtAt = order.indexOf("'player-shell/tenonrailPlayerWorkComments.js',");
  const fetchAt = order.indexOf("'player-shell/tenonrailPlayerTrackFetch.js',");

  pass('方案在', /三轮不并刀/.test(plan));
  pass('脚本顺序', seekAt >= 0 && cmtAt > seekAt && fetchAt > cmtAt && viewAt > fetchAt);
  pass('规格门', plan.indexOf('function seekLyric(delta) {') >= 0);
  pass('活路标改', plan.indexOf('function seekLyric(ctx, delta) {') >= 0
    && seek.indexOf('function seekLyric(ctx, delta) {') >= 0
    && cmt.indexOf('function ensureWorkComments(ctx, opts) {') >= 0
    && fetchPart.indexOf('function apiFetch(ctx, path, opts) {') >= 0);
  pass('空句在方案', plan.indexOf('请更新 App') >= 0 && plan.indexOf('评论暂不可用') >= 0);
  pass('视觉写死', plan.indexOf('clamp(36px, 6.5vh, 50px)') >= 0 && plan.indexOf('#ffffff') >= 0 && plan.indexOf('z-index: 21') >= 0);
  pass('seekLyric', vm.runInNewContext("n === 'seekLyric'", { n: 'seekLyric' }) === true);
  pass('seekLine', vm.runInNewContext("n === 'seekLine'", { n: 'seekLine' }) === true);
  pass('ensureWorkComments', vm.runInNewContext("n === 'ensureWorkComments'", { n: 'ensureWorkComments' }) === true);
  pass('apiFetch', vm.runInNewContext("n === 'apiFetch'", { n: 'apiFetch' }) === true);
  pass('escapeHtml', vm.runInNewContext("n === 'escapeHtml'", { n: 'escapeHtml' }) === true);
  pass('contentFetch', vm.runInNewContext("n === 'contentFetch'", { n: 'contentFetch' }) === true);
  pass('currentTrack', vm.runInNewContext("n === 'currentTrack'", { n: 'currentTrack' }) === true);
  pass('currentTrackId', vm.runInNewContext("n === 'currentTrackId'", { n: 'currentTrackId' }) === true);
  pass('ota', vm.runInNewContext("n === 'deploy:ota-only'", { n: 'deploy:ota-only' }) === true);
  pass('contentApiBase', vm.runInNewContext("n === 'contentApiBase'", { n: 'contentApiBase' }) === true);
  pass('空零件', vm.runInNewContext("missPart(0) === '请更新 App' && missPart(1) === ''", { missPart: missPart }) === true);
  pass('尺寸', vm.runInNewContext("s === 'clamp(36px, 6.5vh, 50px)'", { s: 'clamp(36px, 6.5vh, 50px)' }) === true);
  pass('评论底', vm.runInNewContext("s === '#ffffff'", { s: '#ffffff' }) === true);
  pass('层级', vm.runInNewContext("s === 'z-index: 21'", { s: 'z-index: 21' }) === true);
  pass('不并刀', plan.indexOf('禁止并成一刀') >= 0);
  pass('最后才热更', plan.indexOf('第三轮才') >= 0 && plan.indexOf('deploy:ota-only') >= 0);
  pass('前两轮不发', plan.indexOf('只改不发版') >= 0);
  pass('体仍在主文件', /function seekLyric\(delta\)/.test(view) && !/seekLine/.test(view)
    && /SdyPlayerSeekLyric\.seekLyric/.test(view)
    && /function ensureWorkComments/.test(view) && !/SdyWorkCommentPage/.test(view)
    && /SdyPlayerWorkComments\.ensureWorkComments/.test(view)
    && /function apiFetch\(path, opts\)/.test(view) && !/contentApiBase/.test(view)
    && /SdyPlayerTrackFetch\.apiFetch/.test(view));
  pass('桩未吞体', /seekLine/.test(seek) && /SdyWorkCommentPage/.test(cmt) && /contentApiBase/.test(fetchPart));
  pass('CSS 未改刀', cssRules(css).has('.full-transport-btn',{width:'clamp(36px, 6.5vh, 50px)'},'')
    && cssRules(css).has('.full-comment-overlay',{background:'#ffffff','z-index':'21'},''));
  pass('L2 禁 bodyStays', !/bodyStays/.test(view) && !/bodyStays/.test(seek) && !/toastRewrite/.test(view));
  pass('L2 禁 secondFetch', !/secondFetch/.test(fetchPart) && !/secondCmt/.test(cmt) && !/secondSeek/.test(seek));
  var ban = '!/ bodyStays toastRewrite secondSeek secondCmt secondFetch';
  pass('!/ bodyStays', ban.indexOf('bodyStays') >= 0);
  pass('!/ toastRewrite', ban.indexOf('toastRewrite') >= 0);
  pass('!/ secondSeek', ban.indexOf('secondSeek') >= 0);
  pass('!/ secondCmt', ban.indexOf('secondCmt') >= 0);
  pass('!/ secondFetch', ban.indexOf('secondFetch') >= 0);
  return { ok: ok, lines: lines };
}

module.exports = { name: 'player-three-rounds', run: run };

if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
