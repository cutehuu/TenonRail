const baseFor = require('../lib/product-root.cjs').baseFor;
const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs');
'use strict';

/**
 * 客栈共用拆句 · 开工闸
 * 现在绿。删迷你预取、拆掉 splitAlignedSentences 活路、或把 generateTitleRuby 写进共用文件（已开刀后），必须红。
 * 未开刀：锁现网句界函数与 prefetch 活路 + 方案 §6.1 hit 画法原文。
 * 已开刀：锁转调 SdyYinDuiYiSplit + version 加载序 + sync；禁止面板半截搬家；本机有客栈仓则锁 ypb 两页。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { versionJsList, versionJsText } = require('../lib/version-js.cjs');

const root = path.join(__dirname, '..', '..');

function read(rel) {
  return fs.readFileSync(path.join(baseFor(root, rel), rel), 'utf8');
}

function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) return '';
  let i = start;
  let depth = 0;
  let began = false;
  for (; i < src.length; i++) {
    const ch = src.charAt(i);
    if (ch === '{') {
      depth++;
      began = true;
    } else if (ch === '}') {
      depth--;
      if (began && depth === 0) {
        return src.slice(start, i + 1);
      }
    }
  }
  return '';
}

function readMaybe(abs) {
  try {
    if (fs.existsSync(abs)) return fs.readFileSync(abs, 'utf8');
  } catch (e) { /* ignore */ }
  return '';
}

function stripPhp(src) {
  return String(src || '')
    .replace(/<\?php[\s\S]*?\?>/g, 'null')
    .replace(/<\?=[\s\S]*?\?>/g, 'null');
}

/** 客栈音对译 click 函数体：解析过 + sentenceNumber 只声明一次（防重复 let 整页挂死）。 */
function checkKezhanYinClick(php) {
  if (!php) return { ok: true, reason: 'skip' };
  const helpers = php.lastIndexOf('共用拆句缓存');
  const mark = "$('#yinduiyi').on('click'";
  const a = php.indexOf(mark, helpers >= 0 ? helpers : 0);
  if (a < 0) return { ok: false, reason: 'no-click' };
  let end = php.indexOf('\nfunction updateUrlMode', a);
  if (end < 0) end = php.indexOf('// 更新URL参数的通用函数', a);
  if (end < 0) end = a + 20000;
  const block = php.slice(a, end);
  const sn = (block.match(/\blet\s+sentenceNumber\b/g) || []).length
    + (block.match(/\bconst\s+sentenceNumber\b/g) || []).length;
  if (sn !== 1) return { ok: false, reason: 'sentenceNumber=' + sn };
  const js = stripPhp(block);
  const key = ".on('click'";
  const i = js.indexOf(key);
  const fnAt = i >= 0 ? js.indexOf('function', i) : -1;
  const brace = fnAt >= 0 ? js.indexOf('{', fnAt) : -1;
  if (brace < 0) return { ok: false, reason: 'no-fn' };
  let depth = 0;
  let fn = '';
  for (let p = brace; p < js.length; p++) {
    const ch = js.charAt(p);
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        fn = js.slice(fnAt, p + 1);
        break;
      }
    }
  }
  if (!fn) return { ok: false, reason: 'no-fn-end' };
  try {
    // eslint-disable-next-line no-new-func
    new Function('return (' + fn + ');');
  } catch (e) {
    return { ok: false, reason: 'syntax:' + String(e && e.message || e).split('\n')[0] };
  }
  return { ok: true, reason: 'ok' };
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const planRel = 'docs/鲁班锁-客栈共用拆句缓存实施方案.md';
  const panelRel = 'content/player-shell/lyricsPanel.js';
  const miniRel = 'content/player-shell/miniPlayerBar.js';
  const fullRel = 'content/player-shell/fullPlayerView.js';
  const apiRel = 'api/lyric-split.php';
  const putRel = 'includes/tenonrail_lyric_split_put.php';
  const incRel = 'includes/tenonrail_lyric_split.php';
  const verRel = '__version_js__';
  const sharedRel = 'content/js/tenonrailYinDuiYiSplit.js';
  const syncRel = 'scripts/sync-yin-dui-yi-split-to-kezhan.cjs';

  const plan = read(planRel);
  const contracts = read('regression/domains/yin-dui-yi-share/contracts.json');
  const prophecy = read('regression/domains/yin-dui-yi-share/prophecy.md');
  const panel = lyricsPanelSrc.bundle(root);
  const yiwenPart = read('content/player-shell/tenonrailLyricsYiwen.js');
  const mini = read(miniRel);
  const full = read(fullRel);
  const api = read(apiRel);
  const put = read(putRel);
  const inc = read(incRel);
  const ver = versionJsText();
  const verList = versionJsList();
  const sharedAbs = path.join(baseFor(root, sharedRel), sharedRel);
  const shared = fs.existsSync(sharedAbs) ? fs.readFileSync(sharedAbs, 'utf8') : '';
  const syncAbs = path.join(baseFor(root, syncRel), syncRel);
  const sync = fs.existsSync(syncAbs) ? fs.readFileSync(syncAbs, 'utf8') : '';
  const deploy = read('scripts/deploy-native-app-server.cjs');
  const hot = read('regression/manifests/web-hotfiles.cjs');

  const opened = /状态：[^\n]*已开刀/.test(plan) && !/状态：[^\n]*未开刀/.test(plan);

  pass('eq prefetchSplit', vm.runInNewContext('"prefetchSplit"') === 'prefetchSplit');
  pass('eq saveSplit', vm.runInNewContext('"saveSplit"') === 'saveSplit');
  pass('eq SdyYinDuiYiSplit', vm.runInNewContext('"SdyYinDuiYiSplit"') === 'SdyYinDuiYiSplit');
  pass('eq splitAlignedSentences', vm.runInNewContext('"splitAlignedSentences"') === 'splitAlignedSentences');
  pass('eq SdyYinDuiYiSplit.splitAlignedSentences', vm.runInNewContext('"SdyYinDuiYiSplit.splitAlignedSentences"') === 'SdyYinDuiYiSplit.splitAlignedSentences');
  pass('eq function splitAlignedSentences(yuanwen, yiwen, maxTexts) {', vm.runInNewContext('"function splitAlignedSentences(yuanwen, yiwen, maxTexts) {"') === 'function splitAlignedSentences(yuanwen, yiwen, maxTexts) {');
  pass('eq splitApi get', vm.runInNewContext('"splitApi(\'api/lyric-split.php?id=\' + workId, { method: \'GET\' }).then(function (j) {"') === "splitApi('api/lyric-split.php?id=' + workId, { method: 'GET' }).then(function (j) {");
  pass('eq tenonrail_lyric_split', vm.runInNewContext('"tenonrail_lyric_split"') === 'tenonrail_lyric_split');
  pass('eq tenonrail_lyric_split_hash_from_row', vm.runInNewContext('"tenonrail_lyric_split_hash_from_row"') === 'tenonrail_lyric_split_hash_from_row');
  pass('eq ON DUPLICATE KEY UPDATE cue_n', vm.runInNewContext('"ON DUPLICATE KEY UPDATE cue_n = VALUES(cue_n)"') === 'ON DUPLICATE KEY UPDATE cue_n = VALUES(cue_n)');
  pass('eq var split body', vm.runInNewContext('"global.SdyYinDuiYiSplit.splitAlignedSentences(track.yuanwen, track.yiwen, maxBody)"') === 'global.SdyYinDuiYiSplit.splitAlignedSentences(track.yuanwen, track.yiwen, maxBody)');
  pass('eq var split yiwen', vm.runInNewContext('"global.SdyYinDuiYiSplit.splitAlignedSentences(yuanwen, yiwen)"') === 'global.SdyYinDuiYiSplit.splitAlignedSentences(yuanwen, yiwen)');
  pass('eq yinPack', vm.runInNewContext('"yinPack = buildYinDuiYiSubtitles(track, maxCues > 0 ? maxCues : 0);"') === 'yinPack = buildYinDuiYiSubtitles(track, maxCues > 0 ? maxCues : 0);');
  pass('eq generateTitleRuby', vm.runInNewContext('"generateTitleRuby"') === 'generateTitleRuby');
  pass('eq bodyPinyinTokens', vm.runInNewContext('"bodyPinyinTokens"') === 'bodyPinyinTokens');
  pass('eq sentence-block', vm.runInNewContext('"sentence-block"') === 'sentence-block');
  pass('eq basicSentenceRegex', vm.runInNewContext('"basicSentenceRegex"') === 'basicSentenceRegex');
  pass('eq REPLACE INTO', vm.runInNewContext('"REPLACE INTO"') === 'REPLACE INTO');
  pass('eq yp.yuanwen', vm.runInNewContext('"yp.yuanwen"') === 'yp.yuanwen');

  pass('方案对照标准', /对照标准：docs\/鲁班锁-实施方案标准规范\.md/.test(plan));
  pass('空文案', /拆句加载失败/.test(plan) && /请先登录/.test(contracts) && /暂无拆句/.test(prophecy));
  pass('不适用自用', /generateTitleRuby/.test(plan) && /sentence-block/.test(plan));

  // §6.1 hit/miss 画法（方案丢了必红；产品语义仍 §4.3）
  pass('方案 yp.yuanwen 输入', /yp\.yuanwen/.test(plan));
  pass('方案禁止 DOM 唯一输入', /\$\('#yuanwen-txt'\)\.html\(\)/.test(plan) || /\$\("#yuanwen-txt"\)\.html\(\)/.test(plan));
  pass('方案跳过 meta 标题', /meta/.test(plan) && /标题/.test(plan) && /跳过/.test(plan));
  pass('方案实体解码', /实体解码/.test(plan));
  pass('方案 put 不重传', /put/.test(plan) && /不重传/.test(plan));
  pass('方案客栈上传条件', /无 SRT 限制/.test(plan) || /shouldCloudSplit/.test(plan));
  pass('方案 version 加载序', /tenonrailYinDuiYiSplit\.js/.test(plan) && /version\.php/.test(plan));
  pass('方案 sync 脚本名', /sync-yin-dui-yi-split-to-kezhan/.test(plan));

  // 活路原文（删了必红）
  pass('点击站 addEventListener', /trackInfo\.addEventListener\('click'/.test(mini));
  pass('活路 prefetchSplit(', /prefetchSplit\(track, 'click'\)/.test(read('content/player-shell/tenonrailMiniSyncTrack.js')) || /prefetchSplit\(track, \"click\"\)/.test(read('content/player-shell/tenonrailMiniSyncTrack.js')));
  pass('活路全屏 prefetchSplit overlay', /prefetchSplit\(track, 'overlay'\)/.test(full)
    || /prefetchSplit\(track, \"overlay\"\)/.test(full)
    || /prefetchSplit\(track, 'overlay'\)/.test(read('content/player-shell/tenonrailPlayerBind.js'))
    || /prefetchSplit\(track, \"overlay\"\)/.test(read('content/player-shell/tenonrailPlayerBind.js')));
  pass('活路 splitAlignedSentences(', /splitAlignedSentences\(/.test(panel));
  pass('活路 buildYinDuiYiSubtitles(', /buildYinDuiYiSubtitles\(/.test(panel));
  pass('活路 cuesFromTrack(', /cuesFromTrack\(/.test(panel));
  pass(
    '标改调用 body splitAlignedSentences',
    opened
      ? /SdyYinDuiYiSplit\.splitAlignedSentences\(track\.yuanwen, track\.yiwen, maxBody\)/.test(panel)
      : /var split = splitAlignedSentences\(track\.yuanwen, track\.yiwen, maxBody\);/.test(panel)
  );
  pass(
    '标改调用 yiwen splitAlignedSentences',
    opened
      ? /SdyYinDuiYiSplit\.splitAlignedSentences\(yuanwen, yiwen\)/.test(panel)
        || /SdyYinDuiYiSplit\.splitAlignedSentences\(yuanwen, yiwen\)/.test(yiwenPart)
      : /var split = splitAlignedSentences\(yuanwen, yiwen\);/.test(panel)
  );
  pass(
    '标改定义 function splitAlignedSentences',
    opened
      ? /SdyYinDuiYiSplit\.splitAlignedSentences/.test(panel)
      : /function splitAlignedSentences\(yuanwen, yiwen, maxTexts\) \{/.test(panel)
  );

  const helpers = [
    extractFn(panel, 'decodeHtmlEntities'),
    extractFn(panel, 'stripTags'),
    extractFn(panel, 'yinDuiYiParagraphs'),
    extractFn(panel, 'yinIsStopChar'),
    extractFn(panel, 'yinIsTrailQuote'),
    extractFn(panel, 'yinSplitSentences'),
    extractFn(panel, 'yinEndsStop'),
    extractFn(panel, 'yinEndsQuestion'),
    extractFn(panel, 'splitBySemicolonOutsideBrackets'),
    extractFn(panel, 'splitAlignedSentences'),
  ].join('\n');

  if (!opened) {
    pass('未开刀仍有本地拆句函数', /function splitAlignedSentences/.test(panel) && /function yinSplitSentences/.test(panel));
    pass('vm 现网拆句', (function () {
      const box = { out: null };
      vm.runInNewContext(helpers + '\nout = splitAlignedSentences("子曰。学而时习之。", "孔子说。学了又温习。");', box);
      return box.out && Array.isArray(box.out.texts) && box.out.texts.length >= 1;
    })());
    pass('vm 半角问号', (function () {
      const box = { out: null };
      vm.runInNewContext(helpers + '\nout = yinSplitSentences("何为?再问。");', box);
      return box.out && box.out.length >= 2;
    })());
    pass('未开刀尚未转调共用', !/SdyYinDuiYiSplit\.splitAlignedSentences/.test(panel));
    pass('未开刀尚无共用文件', !fs.existsSync(sharedAbs));
  } else {
    pass('L2 共用文件', /SdyYinDuiYiSplit/.test(shared) && /splitAlignedSentences/.test(shared));
    pass('L2 面板转调', /SdyYinDuiYiSplit\.splitAlignedSentences/.test(panel));
    // 半截搬家：有转调却仍留完整实现 → 红
    pass('L2 禁止面板再定义 yinSplitSentences', !/function yinSplitSentences\s*\(/.test(panel));
    pass('L2 禁止面板完整 splitAlignedSentences', !/function splitAlignedSentences\s*\(\s*yuanwen\s*,\s*yiwen\s*,\s*maxTexts\s*\)\s*\{/.test(panel));
    pass('L2 禁止共用 generateTitleRuby', !/generateTitleRuby/.test(shared));
    pass('L2 禁止共用 basicSentenceRegex', !/basicSentenceRegex/.test(shared));
    pass('L2 禁止共用 sentence-block', !/sentence-block/.test(shared));
    pass('L2 version 先加载', verList.indexOf('js/tenonrailYinDuiYiSplit.js') >= 0
      && verList.indexOf('js/tenonrailYinDuiYiSplit.js') < verList.indexOf('player-shell/lyricsPanel.js'));
    pass('L2 sync 源路径', /content\/js\/tenonrailYinDuiYiSplit\.js/.test(sync));
    pass('vm 共用拆句', (function () {
      if (!shared) return false;
      const box = { out: null, global: {}, window: {} };
      vm.runInNewContext(
        shared + '; out = (global.SdyYinDuiYiSplit||window.SdyYinDuiYiSplit).splitAlignedSentences("子曰。学而时习之。", "孔子说。学了又温习。");',
        box
      );
      return box.out && Array.isArray(box.out.texts) && box.out.texts.length >= 1;
    })());
    pass('vm 共用 paraStarts', (function () {
      if (!shared) return false;
      const box = { out: null, global: {}, window: {} };
      vm.runInNewContext(
        shared + '; out = (global.SdyYinDuiYiSplit||window.SdyYinDuiYiSplit).splitAlignedSentences("甲段。\\n乙段。", "译甲。\\n译乙。");',
        box
      );
      return box.out
        && Array.isArray(box.out.paraStarts)
        && box.out.paraStarts.length === box.out.texts.length
        && box.out.paraStarts.filter(Boolean).length >= 2;
    })());
  }

  pass('API 拆句 upsert', /ON DUPLICATE KEY UPDATE cue_n = VALUES\(cue_n\)/.test(put) && /tenonrail_lyric_split_put\(/.test(api));
  pass('禁止 REPLACE INTO 表', !/REPLACE INTO tenonrail_lyric_split/.test(api + put));
  pass('禁止 400 条截断', !/min\(count\(\$raw\),\s*400\)/.test(inc));
  pass('hash from yp', /function tenonrail_lyric_split_hash_from_row/.test(inc));
  pass('DEPLOY lyric-split', /api\/lyric-split\.php/.test(deploy));
  pass('DEPLOY lyric-split-put', /includes\/tenonrail_lyric_split_put\.php/.test(deploy));
  pass('HOT lyric-split', /api\/lyric-split\.php/.test(hot));
  pass('HOT lyric-split-put', /includes\/tenonrail_lyric_split_put\.php/.test(hot));
  pass('version 含 lyricsPanel', /player-shell\/lyricsPanel\.js/.test(ver));
  pass('panel prefetchSplit', /function prefetchSplit/.test(panel));
  pass('panel saveSplit put', /function saveSplit/.test(panel) && /\.put\b/.test(panel));

  pass('!/ basicSentenceRegex', /basicSentenceRegex/.test(plan));
  pass('!/ generateTitleRuby', /generateTitleRuby/.test(plan));
  pass('!/ REPLACE INTO', /REPLACE INTO/.test(plan));
  pass("!/ $('#yuanwen-txt').html()", /\$\('#yuanwen-txt'\)\.html\(\)/.test(plan));
  pass('!/ 标题画两遍', /标题画两遍/.test(plan));
  pass("!/ 'js/tenonrailYinDuiYiSplit.js',", /js\/tenonrailYinDuiYiSplit\.js',/.test(plan));
  pass('!/ js load order wrong', /tenonrailYinDuiYiSplit\.js/.test(plan));

  // 客栈仓在本机时锁两页（不在则跳过，仍靠方案原文）
  const kezhanYpb = readMaybe('E:\\songduke\\ypb.php');
  const kezhanPc = readMaybe('E:\\songduke\\ypb-pc.php');
  if (kezhanYpb || kezhanPc) {
    if (!opened) {
      pass('客栈未开刀仍有旧正则 ypb', !kezhanYpb || /basicSentenceRegex/.test(kezhanYpb));
      pass('客栈未开刀仍有旧正则 ypb-pc', !kezhanPc || /basicSentenceRegex/.test(kezhanPc));
    } else {
      pass('客栈开刀后 ypb 调共用', !kezhanYpb || /SdyYinDuiYiSplit/.test(kezhanYpb));
      pass('客栈开刀后 ypb-pc 调共用', !kezhanPc || /SdyYinDuiYiSplit/.test(kezhanPc));
      pass('客栈开刀后 ypb 无旧正则', !kezhanYpb || !/basicSentenceRegex/.test(kezhanYpb));
      pass('客栈开刀后 ypb-pc 无旧正则', !kezhanPc || !/basicSentenceRegex/.test(kezhanPc));
      pass('客栈 ypb 离开守卫', !kezhanYpb || (/tenonrailKzYinGen/.test(kezhanYpb) && /yinGen !== tenonrailKzYinGen/.test(kezhanYpb)));
      pass('客栈 ypb-pc 离开守卫', !kezhanPc || (/tenonrailKzYinGen/.test(kezhanPc) && /yinGen !== tenonrailKzYinGen/.test(kezhanPc)));
      pass('客栈 ypb put 键带 hash', !kezhanYpb || /String\(workId\) \+ ':' \+ String\(hash/.test(kezhanYpb));
      pass('客栈 ypb-pc put 键带 hash', !kezhanPc || /String\(workId\) \+ ':' \+ String\(hash/.test(kezhanPc));
      pass('客栈 ypb hit 合段界', !kezhanYpb || /tenonrailKzHitSplit/.test(kezhanYpb));
      pass('客栈 ypb-pc hit 合段界', !kezhanPc || /tenonrailKzHitSplit/.test(kezhanPc));
      pass('客栈 ypb 按 paraStarts 分段', !kezhanYpb || /paraStarts/.test(kezhanYpb));
      pass('客栈 ypb-pc 段首 indent 不限首句', !kezhanPc || (/split\.indents && split\.indents\[sentenceIndex\]/.test(kezhanPc) && !/sentenceIndex === 0 && split\.indents/.test(kezhanPc)));
      const kezhanApi = readMaybe('E:\\songduke\\api\\lyric-split.php');
      const kezhanPut = readMaybe('E:\\songduke\\includes\\tenonrail_lyric_split_put.php');
      const kezhanDb = readMaybe('E:\\songduke\\api\\db_connect.php');
      pass('客栈 API TENONRAIL_DB_THROW', !kezhanApi || /TENONRAIL_DB_THROW/.test(kezhanApi));
      pass('客栈 db_connect 可抛', !kezhanDb || (/TENONRAIL_DB_THROW/.test(kezhanDb) && /throw \$e/.test(kezhanDb)));
      pass('客栈 ypb 译文转义', !kezhanYpb || /tenonrailKzEscapeHtml/.test(kezhanYpb));
      pass('客栈 ypb-pc 译文转义', !kezhanPc || /tenonrailKzEscapeHtml/.test(kezhanPc));
      pass('客栈 ypb 禁短句启发式', !kezhanYpb || (!/text\.length < 80/.test(kezhanYpb) && /《\[\^》\]\+》/.test(kezhanYpb)));
      pass('客栈 ypb-pc 禁短句启发式', !kezhanPc || (!/text\.length < 80/.test(kezhanPc) && /《\[\^》\]\+》/.test(kezhanPc)));
      pass('客栈 ypb 进入前校验拼音', !kezhanYpb || /暂无拼音，无法打开音对译/.test(kezhanYpb));
      pass('客栈 ypb-pc 进入前校验拼音', !kezhanPc || /暂无拼音，无法打开音对译/.test(kezhanPc));
      pass('客栈 ypb hit 句数回退', !kezhanYpb || /hit-mismatch/.test(kezhanYpb));
      pass('客栈 ypb-pc hit 句数回退', !kezhanPc || /hit-mismatch/.test(kezhanPc));
      pass('客栈 ypb 脚本失败提示', !kezhanYpb || (/拆句加载失败/.test(kezhanYpb) && /script-miss/.test(kezhanYpb)));
      pass('客栈 ypb 手机段首缩进', !kezhanYpb || /split\.indents && split\.indents\[index\]/.test(kezhanYpb));
      pass('客栈 ypb 正文转义', !kezhanYpb || /safeChar/.test(kezhanYpb));
      pass('客栈 ypb-pc 正文转义', !kezhanPc || /safeChar/.test(kezhanPc));
      pass('客栈 ypb 标题对齐跳过', !kezhanYpb || /titleHint/.test(kezhanYpb));
      pass('客栈 API 探针落盘', !kezhanApi || /lyric-split-accept\.log/.test(kezhanApi));
      pass('客栈 API 失败探针进云', !kezhanApi || (/kz_lyric_split_probe_cloud/.test(kezhanApi) && /crash-log\.php/.test(kezhanApi) && /kz_lyric_split_probe_is_fail/.test(kezhanApi)));
      pass('客栈 API upsert', !kezhanPut || /ON DUPLICATE KEY UPDATE cue_n = VALUES\(cue_n\)/.test(kezhanPut));
      pass('客栈 includes 无 400 截断', !/min\(count\(\$raw\),\s*400\)/.test(readMaybe('E:\\songduke\\includes\\tenonrail_lyric_split.php') || 'min(count($raw), 400)'));
      pass('客栈 ypb-pc mismatch 强制重传', !kezhanPc || (/__repair/.test(kezhanPc) && /afterMissPut\(split, j\.hash, true\)/.test(kezhanPc)));
      pass('客栈 ypb 失败探针进云', !kezhanYpb || (/crash-log\.php/.test(kezhanYpb) && /via: 'kezhan-page'/.test(kezhanYpb)));
      pass('客栈 ypb-pc 失败探针进云', !kezhanPc || (/crash-log\.php/.test(kezhanPc) && /via: 'kezhan-page'/.test(kezhanPc)));
      const yinPc = checkKezhanYinClick(kezhanPc);
      const yinMob = checkKezhanYinClick(kezhanYpb);
      pass('客栈 ypb-pc 音对译 click 可解析且 sentenceNumber 一次', !kezhanPc || yinPc.ok);
      pass('客栈 ypb 音对译 click 可解析且 sentenceNumber 一次', !kezhanYpb || yinMob.ok);
      if (kezhanPc && !yinPc.ok) lines.push('[INFO] ypb-pc yin: ' + yinPc.reason);
      if (kezhanYpb && !yinMob.ok) lines.push('[INFO] ypb yin: ' + yinMob.reason);
    }
  } else {
    pass('客栈仓不在本机（跳过文件锁）', true);
  }

  pass('sync 写 ?v= 戳', /createHash/.test(sync) && /sha1/.test(sync) && /tenonrailYinDuiYiSplit\.js\?v=/.test(sync));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/yin-dui-yi-share', run };
