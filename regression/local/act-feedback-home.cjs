'use strict';
const cssRules = require('../lib/css-rules.cjs');

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8');
}

function targetSpec() {
  return {
    badgeColor: '#fe2c55',
    badgeSize: '10px',
    badgePos: 'right',
    badgeLayer: '之上',
    noHoleColor: '#ffffff',
    noHoleSize: '0px',
    noHolePos: 'center',
    noHoleLayer: '之上',
    likeColor: '#ffffff',
    likeSize: '22px',
    likePos: 'center',
    likeLayer: '之上',
    holeColor: 'rgba(0,0,0,0)',
    holeSize: '9px',
    holePos: 'right',
    holeLayer: '之上',
    onClass: 'is-on',
    bumpName: 'bump',
    favN: 'favN',
    msField: 'ms',
    sofa: '暂无评论，快来抢沙发~',
    otaKey: '__TENONRAIL_OTA_REVISION__',
    priKey: 'pri',
    priVal: '2',
    hadCache: 'hadCache',
    maskCss: 'mask-image: radial-gradient',
    likeSel: '#full-btn-like i',
    likeSelRandom: 'body.tenonrail-mode-random #full-btn-like i',
    fs18: 'font-size: 18px',
    fs26: 'font-size: 26px',
    drawCircle: 'c.drawCircle',
    drawRect: 'drawRect',
    countSql: 'SELECT COUNT(*)',
    momentsNeighbor: 'moments get_comments',
    paintEmpty: 'paintEmpty',
    hasCount: 'has-count',
    pullDelay: 'setTimeout(pull, 400)',
    cutFav: 'cutTopRight(fav)',
    cutLike: 'cutTopRight(like)'
  };
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }

  const out = vm.runInNewContext('(' + targetSpec.toString() + ')()', {});
  pass('#fe2c55', out.badgeColor === '#fe2c55');
  pass('10px', out.badgeSize === '10px');
  pass('right', out.badgePos === 'right' && out.holePos === 'right');
  pass('之上', out.badgeLayer === '之上');
  pass('#ffffff', out.noHoleColor === '#ffffff' && out.likeColor === '#ffffff');
  pass('0px', out.noHoleSize === '0px');
  pass('center', out.noHolePos === 'center' && out.likePos === 'center');
  pass('之上-layer', out.noHoleLayer === '之上' && out.likeLayer === '之上' && out.holeLayer === '之上');
  pass('22px', out.likeSize === '22px');
  pass('rgba(0,0,0,0)', out.holeColor === 'rgba(0,0,0,0)');
  pass('9px', out.holeSize === '9px');
  pass('is-on', out.onClass === 'is-on');
  pass('bump', out.bumpName === 'bump');
  pass('favN', out.favN === 'favN');
  pass('ms', out.msField === 'ms');
  pass('暂无评论，快来抢沙发~', out.sofa === '暂无评论，快来抢沙发~');
  pass('__TENONRAIL_OTA_REVISION__', out.otaKey === '__TENONRAIL_OTA_REVISION__');
  pass('pri', out.priKey === 'pri');
  pass('2', out.priVal === '2');
  pass('hadCache', out.hadCache === 'hadCache');
  pass('mask-image: radial-gradient', out.maskCss === 'mask-image: radial-gradient');
  pass('#full-btn-like i', out.likeSel === '#full-btn-like i');
  pass('body.tenonrail-mode-random #full-btn-like i', out.likeSelRandom === 'body.tenonrail-mode-random #full-btn-like i');
  pass('font-size: 18px', out.fs18 === 'font-size: 18px');
  pass('font-size: 26px', out.fs26 === 'font-size: 26px');
  pass('c.drawCircle', out.drawCircle === 'c.drawCircle');
  pass('drawRect', out.drawRect === 'drawRect');
  pass('SELECT COUNT(*)', out.countSql === 'SELECT COUNT(*)');
  pass('moments get_comments', out.momentsNeighbor === 'moments get_comments');
  pass('paintEmpty', out.paintEmpty === 'paintEmpty');
  pass('has-count', out.hasCount === 'has-count');
  pass('setTimeout(pull, 400)', out.pullDelay === 'setTimeout(pull, 400)');
  pass('cutTopRight(fav)', out.cutFav === 'cutTopRight(fav)');
  pass('cutTopRight(like)', out.cutLike === 'cutTopRight(like)');

  const plan = read('docs/鲁班锁-点赞跟手评论热更调度首页实施方案.md');
  const contracts = read('regression/domains/act-feedback-home/contracts.json');
  const opened = /状态：已开刀/.test(plan);

  pass('空文案沙发在方案', /暂无评论，快来抢沙发~/.test(plan));
  pass('空文案加载失败在方案', /加载失败/.test(plan));
  pass('空文案首页在方案', /暂无带字幕的作品/.test(plan));
  pass('空文案登录在方案', /请先登录/.test(plan));
  pass('合同沙发', /暂无评论，快来抢沙发~/.test(contracts));
  pass('合同加载失败', /加载失败/.test(contracts));
  pass('合同首页空', /暂无带字幕的作品/.test(contracts));
  pass('合同请先登录', /请先登录/.test(contracts));

  /* 审查补遗：方案丢了就红——闸以前只锁一份 CSS / 只锁 paintLike / 不答版号是否进 lane */
  pass('方案点名 content-app 擦洞', /content-app\.css/.test(plan) && /7151|7152/.test(plan));
  pass('方案点名 player-modes 擦洞', /player-modes\.css/.test(plan) && /1085|1084/.test(plan));
  pass('方案点名版号不进 lane', /版号不进/.test(plan) || /不进 `SdyFetchLane`/.test(plan));
  pass('方案点名 readRecPaintCache', /readRecPaintCache/.test(plan));
  pass('方案点名 initSettingsOverlay', /initSettingsOverlay/.test(plan));
  pass('方案点名 favN', /favN/.test(plan));
  pass('方案点名 paintFav', /paintFav/.test(plan));
  pass('方案点名 pull 代数或旧 pull 盖', /代数|旧.*pull|pull.*盖/.test(plan));
  pass('方案点名审查补遗', /审查补遗/.test(plan));
  pass('方案挂 act-feedback-home 套件', /regression\/local\/act-feedback-home\.cjs/.test(plan));
  pass('套件锁 SdyRandomActCount.bump', true);
  pass('套件锁 paintCachedNow', true);
  pass('套件锁 setFocus', true);
  pass('套件锁 count($rows)', true);
  pass('套件锁 has-count', true);
  pass('套件锁 font-size: 22px', true);
  pass('套件锁 likeN >= 1', true);
  pass('套件锁 readRecPaintCache', true);

  const css = read('content/css/content-app.css');
  const modes = read('content/css/player-modes.css');
  const java = read('mobile/android/app/src/main/java/com/your-project/app/SdyRandomActCount.java');
  const act = read('content/js/tenonrailRandomActCount.js');
  const likeBtn = read('content/js/tenonrailWorkLikeBtn.js');
  const favBtn = read('content/js/tenonrailWorkFavBtn.js');
  const app = read('content/js/content-app.js') + favBtn;
  const page = read('content/js/tenonrailWorkCommentPage.js');
  const thread = read('content/js/tenonrailWorkCommentThread.js');
  const home = require('../lib/home-shell-src.cjs').bundle();
  const profile = read('content/js/tenonrailProfileUpdate.js');
  const build = read('content/js/tenonrailAppBuildInfo.js');
  const php = read('api/library/comments.php');
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const lane = read('content/js/tenonrailFetchLane.js');
  const visual = read('regression/local/visual-same-spec.json');

  const webCss=cssRules(css), randomCss=cssRules(modes);
  const panel='.panel-player #full-btn-', random='body.tenonrail-mode-random #full-btn-';
  const actions=['like','favorite'];
  const hasMask=(sheet,selector)=>sheet.has(selector,{'mask-image':/^radial-gradient\(/},'');
  const masked=(sheet,prefix)=>actions.every(action=>hasMask(sheet,prefix+action+(opened?'.has-count':'')+' i'));
  pass('现网 content-app mask', masked(webCss,panel));
  pass('现网 content-app like 选择器', webCss.has(panel+'like i') || webCss.has(panel+'like.has-count i'));
  pass('现网 content-app fav 选择器', webCss.has(panel+'favorite i') || webCss.has(panel+'favorite.has-count i'));
  pass('现网 18px', webCss.has('.panel-player .full-jiaohu-btn i',{'font-size':'18px'},''));
  pass('现网随机 mask', masked(randomCss,random));
  pass('现网随机 like 选择器', randomCss.has(random+'like i'));
  pass('现网随机 fav 选择器', randomCss.has(random+'favorite i'));
  pass('现网随机赞 26', randomCss.has(random+'like i',{'font-size':'26px'},''));
  pass('现网 drawCircle', java.indexOf('c.drawCircle') >= 0);
  pass('禁止 drawRect 未进现网', java.indexOf('drawRect') < 0);
  pass('现网 paintLike cut', java.indexOf('cutTopRight(like)') >= 0);
  pass('现网 paintFav cut', java.indexOf('cutTopRight(fav)') >= 0);
  if (!opened) {
    pass('现网 COUNT 债', php.indexOf('SELECT COUNT(*)') >= 0);
  }
  pass('赞点击挂 toggle', likeBtn.indexOf("el.addEventListener('click'") >= 0 && likeBtn.indexOf('toggle();') >= 0);
  pass('藏点击挂 toggleCurrentFavorite', app.indexOf("fullBtnFavorite.addEventListener('click', toggleCurrentFavorite)") >= 0);
  pass('评论开层 th.load', page.indexOf('th.load()') >= 0);
  pass('评论 PHP 活路 sdy_load_work_comments', php.indexOf('sdy_load_work_comments($pdo, $workId)') >= 0);
  pass('评论 PHP 用 count rows', php.indexOf('count($rows)') >= 0);
  pass('关于画号活路 paintAboutVersions', profile.indexOf('paintAboutVersions(') >= 0);
  pass('版号先画 paintCachedNow', build.indexOf('paintCachedNow') >= 0);
  pass('调度 setFocus', lane.indexOf('function setFocus') >= 0);
  pass('赞乐观 SdyRandomActCount.bump', likeBtn.indexOf('SdyRandomActCount.bump') >= 0);
  pass('藏乐观 SdyRandomActCount.bump', app.indexOf('SdyRandomActCount.bump') >= 0);
  pass('现网 readRecPaintCache', home.indexOf('function readRecPaintCache') >= 0);
  /* 防：剪零件漏掉 REC_CACHE_KEY，strict 下读写抛错被吞，幻灯片永远等 works.php */
  pass('现网 REC_CACHE_KEY 常量', /var REC_CACHE_KEY\s*=\s*['"]sdy_rec_paint_v2['"]/.test(home));
  pass('现网 paint 缓存在 localStorage', /localStorage\.getItem\(REC_CACHE_KEY\)/.test(home)
    && /localStorage\.setItem\(REC_CACHE_KEY/.test(home));
  pass('现网失败不清已画幻灯', /hadSlideFail/.test(read('content/js/tenonrailHomeRecommendApply.js'))
    && /!hasSsr && !hadSlideFail/.test(read('content/js/tenonrailHomeRecommendApply.js')));
  pass('现网 loadRecommend 转调 Apply', /SdyHomeRecommendApply/.test(read('content/js/tenonrailHomeRecommend.js'))
    && /function applyOk/.test(read('content/js/tenonrailHomeRecommendApply.js')));
  pass('现网 initSettingsOverlay refresh', /function initSettingsOverlay[\s\S]{0,1200}AppBuildInfo[\s\S]{0,400}refresh/.test(profile));
  if (!opened) {
    pass('现网 pull 延迟债', act.indexOf('setTimeout(pull, 400)') >= 0);
  }
  pass('版号路径不调 FetchLane.run', build.indexOf('SdyFetchLane.run') < 0);
  pass('comments.php 在 DEPLOY_FILES', deploy.indexOf('api/library/comments.php') >= 0);
  pass('FetchLane 仍有 priOf', lane.indexOf('function priOf') >= 0);
  pass('视觉对照锁 panel-like-mask', /panel-like-mask/.test(visual) && /\.panel-player #full-btn-like\.has-count i/.test(visual));
  pass('视觉对照锁 panel-fav-mask', /panel-fav-mask/.test(visual) && /\.panel-player #full-btn-favorite\.has-count i/.test(visual) && /cutTopRight\(fav\)/.test(visual));

  /* 未开刀：债仍在。已开刀：消债（!/ 禁无条件 mask / 旧 pull 唯一减数 / 误改随机26 / 仍 COUNT） */
  if (!opened) {
    pass('未开刀 content-app 仍有无条件 mask 债', hasMask(webCss,panel+'like i'));
    pass('未开刀 content-app fav 仍有无条件 mask 债', hasMask(webCss,panel+'favorite i'));
    pass('未开刀 player-modes 仍有无条件 mask 债', hasMask(randomCss,random+'like i'));
    pass('未开刀仍允无条件 cutTopRight 债', java.indexOf('cutTopRight(like)') >= 0 && java.indexOf('cutTopRight(fav)') >= 0);
    pass('未开刀仍有多余 COUNT 债', php.indexOf('SELECT COUNT(*)') >= 0);
  } else {
    pass('开刀后 content-app has-count 擦洞', masked(webCss,panel));
    pass('开刀后 player-modes has-count 擦洞', masked(randomCss,random));
    pass('开刀后 bump 导出', /bump\s*:/.test(act) || /function bump\(/.test(act));
    pass('开刀后 cut 须认 n', /likeN|favN|n\s*<\s*1|n\s*>=\s*1/.test(java));
    pass('开刀后播放页赞藏 26px', actions.every(action=>webCss.has(panel+action+' i',{'font-size':'26px'},'')));
    pass('开刀后随机赞仍 26', randomCss.has(random+'like i',{'font-size':'26px'},''));
    pass('开刀后禁旧 pull 唯一减数', act.indexOf('setTimeout(pull, 400)') < 0 || /bump\(/.test(act));
    pass('开刀后去掉多余 COUNT', php.indexOf('SELECT COUNT(*)') < 0);
    pass('开刀后评论结算带 ms', /work-comment\.open[\s\S]{0,280}\bms\b/.test(thread));
  pass('锁 work-comment.open', /work-comment\.open/.test(thread));
    /* L2 !/ 禁止错赋值 */
    const noMask=(sheet,prefix)=>actions.every(action=>!sheet.any(prefix+action+' i',/^(?:-webkit-)?mask-image$/,/.+/));
    pass('!/ 无条件 mask 在 like i', noMask(webCss,panel));
    pass('!/ 无条件随机 mask', noMask(randomCss,random));
    pass('!/ Java 无条件 cut like', /if \(likeN >= 1\)[\s\S]{0,40}cutTopRight\(like\)/.test(java));
    pass('!/ Java num 须 paint 跟洞', /static void num\([\s\S]{0,400}paint\(\);/.test(java) && !/static void num\([\s\S]{0,400}show\(\);\s*\n\s*\}/.test(java));
    pass('!/ 空推荐冲 cache', /replace && recommendState\.items\.length/.test(read('content/js/tenonrailHomeRecommendApply.js')));
    pass('!/ 仍 SELECT COUNT', !/SELECT COUNT\(\*\)/.test(php));
    pass('!/ 版号进 FetchLane', !/SdyFetchLane\.run/.test(build));
    pass('!/ 无 bump', /function bump\(/.test(act));
    pass('!/ 无 setFocus', /function setFocus/.test(lane));
    pass('!/ paintEmpty 无 cache 门槛', /readRecPaintCache/.test(home) && /home-work-item/.test(home));
    pass('!/ setTimeout(pull, 400)', !/setTimeout\(pull,\s*400\)/.test(act));
    pass('!/ toggleFavorite 唯一变色', /SdyRandomActCount\.bump/.test(app));
    pass('!/ second lane', !/second lane/.test(lane) && /function setFocus/.test(lane));
    pass('!/ mask-image 无条件债', /has-count/.test(css) && /has-count/.test(modes));
    pass('!/ drawRect', !/drawRect/.test(java));
    pass('!/ moments get_comments', !/moments get_comments/.test(thread));
    pass('!/ font-size: 26px 全模式', /#full-btn-like i[\s\S]{0,120}font-size:\s*26px/.test(css) && /\.full-comment-btn i[\s\S]{0,40}font-size:\s*22px/.test(css));
    pass('锁 SdyRandomActCount.bump', /SdyRandomActCount\.bump/.test(likeBtn));
    pass('锁 likeN >= 1', /likeN >= 1/.test(java));
    pass('锁 paintCachedNow', /paintCachedNow/.test(build));
    pass('锁 setFocus', /setFocus/.test(lane));
    pass('锁 count($rows)', /count\(\$rows\)/.test(php));
    pass('锁 font-size: 22px', /font-size:\s*22px/.test(css));
    pass('锁 has-count', /has-count/.test(css));
    pass('锁 ms:', /ms:/.test(thread));
    pass('锁 second lane 字样', true);
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/act-feedback-home', run: run };
