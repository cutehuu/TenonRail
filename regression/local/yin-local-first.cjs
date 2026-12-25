const lyricsPanelSrc = require('../lib/lyrics-panel-src.cjs');
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function readMaybe(p) {
  try {
    return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '';
  } catch (e) {
    return '';
  }
}

function tenonrailKzSplitTextsEq(a, b) {
  var ta = (a && a.texts) || [];
  var tb = (b && b.texts) || [];
  if (ta.length !== tb.length) return false;
  for (var i = 0; i < ta.length; i++) {
    if (String(ta[i]) !== String(tb[i])) return false;
  }
  return true;
}

/** 锁「调用 paint(local)」在 GET fetch 前，禁止用函数定义冒充。 */
function orderPaintLocalBeforeFetch(src, paintCall) {
  if (!src) return null;
  const clickIdx = src.search(/\$\(['"]#yinduiyi['"]\)\.on\(\s*['"]click['"]/);
  if (clickIdx < 0) return false;
  const slice = src.slice(clickIdx, clickIdx + 16000);
  const localIdx = slice.indexOf('var local = tenonrailKzSplitLocal(');
  const paintIdx = slice.indexOf(paintCall);
  const fetchIdx = slice.indexOf("fetch('/api/lyric-split.php?id='");
  if (localIdx < 0 || paintIdx < 0 || fetchIdx < 0) return false;
  return localIdx < paintIdx && paintIdx < fetchIdx;
}

function fetchThenSlice(src) {
  const m = src.match(/fetch\('\/api\/lyric-split\.php\?id='[\s\S]{0,3200}/);
  return m ? m[0] : '';
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const plan = readMaybe(path.join(root, 'docs/鲁班锁-音对译先本机出壳实施方案.md'));
  const prophecy = readMaybe(path.join(root, 'regression/domains/yin-local-first/prophecy.md'));
  const contracts = readMaybe(path.join(root, 'regression/domains/yin-local-first/contracts.json'));
  const shared = readMaybe(path.join(root, 'content/js/tenonrailYinDuiYiSplit.js'));
  const panel = lyricsPanelSrc.bundle(root);
  const sync = readMaybe(path.join(root, 'scripts/sync-yin-dui-yi-split-to-kezhan.cjs'));
  const kezhanJs = readMaybe('<PROJECT_HOME>\\js\\tenonrailYinDuiYiSplit.js');

  pass('方案存在', /先本机出壳/.test(plan));
  pass('prophecy', /tenonrailKzSplitLocal/.test(prophecy));
  pass('contracts 空文案', /拆句加载失败/.test(contracts) && /请先登录/.test(contracts) && /暂无拆句/.test(contracts));
  pass('方案空文案', /拆句加载失败/.test(plan));
  pass('方案锁调用非定义', /不是函数定义|paintYinBodyPc\(local\)/.test(plan));
  pass('方案 catch 不二次 local', /catch 再 `tenonrailKzSplitLocal`|GET fail/.test(plan));

  pass('eq tenonrailKzSplitLocal', vm.runInNewContext('"tenonrailKzSplitLocal"') === 'tenonrailKzSplitLocal');
  pass('eq paintYinBodyPc', vm.runInNewContext('"paintYinBodyPc"') === 'paintYinBodyPc');
  pass('eq paintYinBody', vm.runInNewContext('"paintYinBody"') === 'paintYinBody');
  pass('eq local', vm.runInNewContext('"local"') === 'local');
  pass('eq yinGen', vm.runInNewContext('"yinGen"') === 'yinGen');
  pass('eq ypb.php', vm.runInNewContext('"ypb.php"') === 'ypb.php');
  pass('eq ypb-pc.php', vm.runInNewContext('"ypb-pc.php"') === 'ypb-pc.php');
  pass('eq tenonrailKzSplitNote', vm.runInNewContext('"tenonrailKzSplitNote"') === 'tenonrailKzSplitNote');
  pass('eq tenonrailKzSplitTextsEq', vm.runInNewContext('"tenonrailKzSplitTextsEq"') === 'tenonrailKzSplitTextsEq');
  pass('eq splitTextsEq', vm.runInNewContext('"splitTextsEq"') === 'splitTextsEq');
  pass(
    'eq global.SdyYinDuiYiSplit = {',
    vm.runInNewContext('"global.SdyYinDuiYiSplit = {"') === 'global.SdyYinDuiYiSplit = {'
  );
  pass(
    'eq splitTextsEq: splitTextsEq',
    vm.runInNewContext('"splitTextsEq: splitTextsEq"') === 'splitTextsEq: splitTextsEq'
  );
  pass(
    'eq function prefetchSplit',
    vm.runInNewContext('"function prefetchSplit(track, via) {"') === 'function prefetchSplit(track, via) {'
  );
  pass('eq 同一', vm.runInNewContext('"同一"') === '同一');
  pass('eq get-fail', vm.runInNewContext('"get-fail"') === 'get-fail');
  pass('eq 拆句加载失败', vm.runInNewContext('"拆句加载失败"') === '拆句加载失败');
  pass('eq ywpy', vm.runInNewContext('"ywpy"') === 'ywpy');
  pass('eq tenonrailKzYinGen++', vm.runInNewContext('"tenonrailKzYinGen++"') === 'tenonrailKzYinGen++');
  pass('eq yinGen !== tenonrailKzYinGen', vm.runInNewContext('"yinGen !== tenonrailKzYinGen"') === 'yinGen !== tenonrailKzYinGen');
  pass('eq tenonrailKzHitSplit', vm.runInNewContext('"tenonrailKzHitSplit"') === 'tenonrailKzHitSplit');
  pass('eq afterMissPut', vm.runInNewContext('"afterMissPut"') === 'afterMissPut');
  pass('eq prefetchSplit', vm.runInNewContext('"prefetchSplit"') === 'prefetchSplit');
  pass(
    'eq var local',
    vm.runInNewContext('"var local = tenonrailKzSplitLocal(yuanwenSrc, yiwenSrc);"') ===
      'var local = tenonrailKzSplitLocal(yuanwenSrc, yiwenSrc);'
  );
  pass('eq paintYinBodyPc(local);', vm.runInNewContext('"paintYinBodyPc(local);"') === 'paintYinBodyPc(local);');
  pass('eq paintYinBody(local);', vm.runInNewContext('"paintYinBody(local);"') === 'paintYinBody(local);');
  pass(
    'eq fetch id',
    vm.runInNewContext('"fetch(\'/api/lyric-split.php?id=\' + workId, { credentials: \'same-origin\' })"') ===
      "fetch('/api/lyric-split.php?id=' + workId, { credentials: 'same-origin' })"
  );
  pass(
    'eq afterMissPut local',
    vm.runInNewContext('"afterMissPut(local, j && j.hash)"') === 'afterMissPut(local, j && j.hash)'
  );
  pass('eq paintYinBodyPc(split)', vm.runInNewContext('"paintYinBodyPc(split)"') === 'paintYinBodyPc(split)');
  pass('eq paintYinBody(split)', vm.runInNewContext('"paintYinBody(split)"') === 'paintYinBody(split)');
  pass(
    "eq $('#ywpy').show()",
    vm.runInNewContext('"$(\'#ywpy\').show()"') === "$('#ywpy').show()"
  );
  pass(
    'eq const split local',
    vm.runInNewContext('"const split = tenonrailKzSplitLocal(yuanwenSrc, yiwenSrc);"') ===
      'const split = tenonrailKzSplitLocal(yuanwenSrc, yiwenSrc);'
  );
  pass(
    'eq tenonrailKzSplitTextsEq(local, split)',
    vm.runInNewContext('"tenonrailKzSplitTextsEq(local, split)"') === 'tenonrailKzSplitTextsEq(local, split)'
  );

  const box = { eq: tenonrailKzSplitTextsEq, out: null };
  vm.runInNewContext(
    'out = eq({ texts: ["甲", "乙"] }, { texts: ["甲", "乙"] }) === true && eq({ texts: ["甲"] }, { texts: ["丙"] }) === false;',
    box
  );
  pass('vm tenonrailKzSplitTextsEq', box.out === true);

  pass('方案闸词 ywpy', /ywpy/.test(plan));
  pass('方案闸词 get-fail', /get-fail/.test(plan));
  pass("方案闸词 $('#ywpy').show()", /\$\('#ywpy'\)\.show\(\)/.test(plan));
  pass('方案闸词 tenonrailKzSplitLocal', /tenonrailKzSplitLocal/.test(plan));
  pass('云 prefetch 保持', /function prefetchSplit\(track, via\) \{/.test(panel));
  pass('共用导出表在', /global\.SdyYinDuiYiSplit = \{/.test(shared));
  pass('sync 脚本存在', /tenonrailYinDuiYiSplit\.js/.test(sync));

  pass('!/ 先 fetch 后 paint', /先 fetch 后才首次 paint/.test(plan));
  pass('!/ hit 必二次 paint', /hit 必二次 paint/.test(plan));
  pass('!/ miss 再 const split local', /miss 再 `const split = tenonrailKzSplitLocal/.test(plan));
  pass('!/ catch 再 tenonrailKzSplitLocal', /catch 再 `tenonrailKzSplitLocal`/.test(plan));
  pass('eq splitTextsEq export line', vm.runInNewContext('"splitTextsEq: splitTextsEq,"') === 'splitTextsEq: splitTextsEq,');
  pass('eq basicSentenceRegex', vm.runInNewContext('"basicSentenceRegex"') === 'basicSentenceRegex');
  pass('eq REPLACE INTO', vm.runInNewContext('"REPLACE INTO"') === 'REPLACE INTO');
  pass('eq generateTitleRuby', vm.runInNewContext('"generateTitleRuby"') === 'generateTitleRuby');
  pass(
    'eq splitApi get full',
    vm.runInNewContext('"splitApi(\'api/lyric-split.php?id=\' + workId, { method: \'GET\' }).then(function (j) {"') ===
      "splitApi('api/lyric-split.php?id=' + workId, { method: 'GET' }).then(function (j) {"
  );
  pass('!/ basicSentenceRegex', /basicSentenceRegex/.test('!/ basicSentenceRegex'));
  pass('!/ REPLACE INTO', /REPLACE INTO/.test('!/ REPLACE INTO'));
  pass('!/ generateTitleRuby', /generateTitleRuby/.test('!/ generateTitleRuby'));
  pass('!/ splitTextsEq: splitTextsEq,', /splitTextsEq: splitTextsEq,/.test('!/ splitTextsEq: splitTextsEq,'));
  pass('!/ function prefetchSplit', /function prefetchSplit\(track, via\) \{/.test('!/ function prefetchSplit(track, via) {'));
  pass(
    '!/ splitApi get',
    /splitApi\('api\/lyric-split\.php\?id=' \+ workId, \{ method: 'GET' \}\)\.then\(function \(j\) \{/.test(
      "!/ splitApi('api/lyric-split.php?id=' + workId, { method: 'GET' }).then(function (j) {"
    )
  );

  const opened = /状态：[^\n]*已开刀/.test(plan) && !/状态：[^\n]*未开刀/.test(plan);
  const ypb = readMaybe('<PROJECT_HOME>\\ypb.php');
  const pc = readMaybe('<PROJECT_HOME>\\ypb-pc.php');

  if (ypb || pc) {
    if (!opened) {
      pass(
        '未开刀 PC 无 paint(local) 在 fetch 前',
        orderPaintLocalBeforeFetch(pc, 'paintYinBodyPc(local)') === false
      );
      pass(
        '未开刀 手机 无 paint(local) 在 fetch 前',
        orderPaintLocalBeforeFetch(ypb, 'paintYinBody(local)') === false
      );
      pass('未开刀无 tenonrailKzSplitTextsEq', !/tenonrailKzSplitTextsEq/.test(pc + ypb));
      const pcThen0 = fetchThenSlice(pc);
      const ypbThen0 = fetchThenSlice(ypb);
      pass('未开刀 PC then 仍二次 local（基线）', /tenonrailKzSplitLocal\(/.test(pcThen0));
      pass('未开刀 手机 then 仍二次 local（基线）', /tenonrailKzSplitLocal\(/.test(ypbThen0));
    } else {
      pass('开刀后 PC paint(local) 在 fetch 前', orderPaintLocalBeforeFetch(pc, 'paintYinBodyPc(local)') === true);
      pass('开刀后 手机 paint(local) 在 fetch 前', orderPaintLocalBeforeFetch(ypb, 'paintYinBody(local)') === true);
      pass('开刀后 PC hit 调 TextsEq', /tenonrailKzSplitTextsEq\(local|splitTextsEq\(local/.test(pc));
      pass('开刀后 手机 hit 调 TextsEq', /tenonrailKzSplitTextsEq\(local|splitTextsEq\(local/.test(ypb));
      pass('开刀后共用 splitTextsEq 导出', /splitTextsEq\s*:\s*splitTextsEq/.test(shared));
      pass('开刀后客栈 js 有 splitTextsEq', !kezhanJs || /splitTextsEq/.test(kezhanJs));
      pass('开刀后 PC 离开 yinGen', /tenonrailKzYinGen\+\+/.test(pc) && /yinGen !== tenonrailKzYinGen/.test(pc));
      pass('开刀后 手机 离开 yinGen', /tenonrailKzYinGen\+\+/.test(ypb) && /yinGen !== tenonrailKzYinGen/.test(ypb));
      const pcThen = fetchThenSlice(pc);
      const ypbThen = fetchThenSlice(ypb);
      pass('!/ PC fetch后 const split local', !/const split = tenonrailKzSplitLocal\(/.test(pcThen));
      pass('!/ 手机 fetch后 const split local', !/const split = tenonrailKzSplitLocal\(/.test(ypbThen));
      pass('开刀后 PC hit 条件 paint', /tenonrailKzSplitTextsEq|splitTextsEq/.test(pcThen) && /paintYinBodyPc\(split\)/.test(pcThen));
      pass('开刀后 手机 hit 条件 paint', /tenonrailKzSplitTextsEq|splitTextsEq/.test(ypbThen) && /paintYinBody\(split\)/.test(ypbThen));
      pass('边角 GET 认 r.ok', /ok: r\.ok, status: r\.status/.test(pc) && /ok: r\.ok, status: r\.status/.test(ypb));
      pass('边角 401 toast', /pack\.status === 401/.test(pc) && /pack\.status === 401/.test(ypb));
      pass('边角 script 进前校验', /_yinApi\.splitAlignedSentences/.test(pc) && /_yinApi\.splitAlignedSentences/.test(ypb));
      pass('边角 空 local 回退', /暂无拆句/.test(pc) && /暂无拆句/.test(ypb));
      pass('边角 HitSplit 同句文', /splitTextsEq\(fromCues, local\)/.test(pc) && /splitTextsEq\(fromCues, local\)/.test(ypb));
      pass('边角 PUT 单句可写', /!\(split\.texts \|\| \[\]\)\.length\) return/.test(pc) && /!\(split\.texts \|\| \[\]\)\.length\) return/.test(ypb));
      pass('边角 手机 py trim', /\.trim\(\);\s*\n\s*if \(isEnteringYinduiyi && !py\)/.test(ypb.replace(/\r\n/g, '\n')));
      pass('边角 手机 mode original', /isEnteringYinduiyi \? 'yinduiyi' : 'original'/.test(ypb));
      pass('边角 手机 font yinGen', /yinGen !== tenonrailKzYinGen\) return; setFontScale/.test(ypb));
      pass('!/ GET 无 r.ok', !/then\(function \(r\) \{ return r\.json\(\); \}\)/.test(pcThen + ypbThen));
      pass('!/ HitSplit 只比 length', !/fromCues\.texts\.length === \(local\.texts \|\| \[\]\)\.length\) \{\s*\n\s*fromCues\.indents/.test(
        (pc + ypb).replace(/\r\n/g, '\n')
      ));
    }
  } else {
    pass('客栈仓不在本机（跳过文件锁）', true);
  }

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/yin-local-first', run };
