'use strict';

/**
 * 鲁班锁 · 方案预修改判定（2026-09-29l / §4.2-235）
 *
 * 复杂横切（剥离接回、双频道、接缝焊死、闸不懂语义须登记穷扫）时，
 * 开刀前先做预修改：目标代码段 + 同义句/文件登记 + 穷扫套件，产品码仍等点头。
 * 2026-10-08q 起写方案默认预修改。Agent 用 judgePreMod(原句或方案正文, 文档版本)。
 */

var TRIGGERS = [
  { re: /预修改|启动预修改|要预修改|先预修改/, reason: '人点名预修改' },
  { re: /剥离|拿出来|拆下|接回|完美接回/, reason: '零件剥离/接回' },
  { re: /接缝|焊死|seam-weld/, reason: '接缝焊死，主干迭代不得碰' },
  { re: /双发版|发免费版|发付费版|ship:listing/, reason: '双频道发版' },
  { re: /同义句|穷扫|闸不理解语义/, reason: '闸不懂语义，须预演+登记' },
  { re: /免费版|listingFree|核查包|上架.*付费|付费.*上架/, reason: '付费面整包剥离' },
  { re: /邀请码|VIP\s*标|永久会员.*剥离|升级\/续费|no-invite|no-forever/, reason: '多产品面同方案横切' }
];

var ACTIONS = [
  '方案写「预修改：启动」',
  '写独立节「实施预演」：开刀后目标代码段（含代码块）',
  '写独立节「精确实现」：现网 → 目标对照',
  '写「同义句与文件登记」+「穷扫规则」；套件穷扫未登记即红',
  '若含接回/接缝：写「接缝焊死」并锁接缝原文',
  '写明我侧技术面 100% 范围；商店/茶座/旧包若排除必须写死',
  '域套件锁登记表 + 目标函数 ===；禁止只锁接线字样',
  '预修改当轮把闸写进 regression/local：方案里的 !/ 必须已在点名套件文件里。产品码仍等开工',
  '写方案先回归先扫：打开 run.cjs 里读同一产品文件的旧套件，当轮写好新回归；打架取舍：未打架或打架须问你/人确认换锁，不确定直接问你，禁止自判',
  '预修改阶段零产品 diff。只有人写「开工」或「开」才改 content/api/includes/mobile。选1、人确认换锁、方案过闸都不是开工'
];

function needsPreModVer(ver) {
  if (!ver) return false;
  var day = String(ver).slice(0, 10);
  var letter = String(ver).slice(10) || '';
  if (day > '2026-09-29') return true;
  if (day === '2026-09-29' && letter >= 'l') return true;
  return false;
}

function needsPreModGate(ver) {
  if (!ver) return false;
  var day = String(ver).slice(0, 10);
  var letter = String(ver).slice(10) || '';
  if (day > '2026-10-08') return true;
  if (day === '2026-10-08' && letter >= 'd') return true;
  return false;
}

function needsDefaultPreMod(ver) {
  if (!ver) return true;
  var day = String(ver).slice(0, 10);
  var letter = String(ver).slice(10) || '';
  if (day > '2026-10-08') return true;
  if (day === '2026-10-08' && letter >= 'q') return true;
  return false;
}

function needsKickWord(ver) {
  if (!ver) return false;
  var day = String(ver).slice(0, 10);
  var letter = String(ver).slice(10) || '';
  if (day > '2026-10-08') return true;
  if (day === '2026-10-08' && letter >= 't') return true;
  return false;
}

function hasHumanKick(md) {
  var src = String(md || '');
  return /(主人|人)写开工/.test(src) || /(主人|人)写开(?!刀)/.test(src);
}

function statusIsOpenedHead(md) {
  var head = String(md || '').split(/\r?\n/).slice(0, 12).join('\n');
  return /状态：[^\n]*已开刀/.test(head) && !/未开刀/.test(head);
}

function forbidInners(md) {
  var out = [];
  var re = /!\/([^/\n]{2,160})\//g;
  var m;
  while ((m = re.exec(String(md || '')))) {
    if (/[A-Za-z_]/.test(m[1]) && out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  return out;
}

function suitePaths(md) {
  var out = [];
  var re = /regression\/local\/[\w.-]+\.cjs/g;
  var m;
  while ((m = re.exec(String(md || '')))) {
    if (out.indexOf(m[0]) < 0) out.push(m[0]);
  }
  return out;
}

function judgePreMod(text, ver) {
  var src = String(text || '');
  var reasons = [];
  TRIGGERS.forEach(function (t) {
    if (t.re.test(src) && reasons.indexOf(t.reason) < 0) reasons.push(t.reason);
  });
  if (needsDefaultPreMod(ver)) {
    if (reasons.indexOf('写方案默认预修改') < 0) reasons.unshift('写方案默认预修改');
  }
  return {
    needed: reasons.length > 0,
    reasons: reasons,
    actions: reasons.length ? ACTIONS.slice() : []
  };
}

function extractSection(md, titleRe) {
  var lines = String(md || '').split(/\r?\n/);
  var start = -1;
  var startLevel = 0;
  var buf = [];
  for (var i = 0; i < lines.length; i++) {
    var m = lines[i].match(/^(#{2,3})\s+(.*)$/);
    if (m && titleRe.test(m[2])) {
      start = i + 1;
      startLevel = m[1].length;
      continue;
    }
    if (start < 0) continue;
    if (m && m[1].length <= startLevel) break;
    if (start >= 0) buf.push(lines[i]);
  }
  return buf.join('\n');
}

function checkPreMod(md, ver) {
  var fails = [];
  var judge = judgePreMod(md, ver || '');
  if (!judge.needed) return fails;
  if (!needsPreModVer(ver || '')) return fails;

  if (!/预修改：启动|预修改启动/.test(md)) {
    fails.push('判定须预修改：方案须写「预修改：启动」（规范 §4.2-237）');
  }
  var preview = extractSection(md, /实施预演/);
  var exact = extractSection(md, /精确实现/);
  if ((!preview || preview.length < 80) && (!exact || exact.length < 80)) {
    fails.push('预修改须有「实施预演」或「精确实现」且含目标代码（规范 §4.2-237）');
  } else {
    var body = (preview || '') + '\n' + (exact || '');
    if (!/```/.test(body)) {
      fails.push('预修改目标代码须用代码块写出开刀后形状（规范 §4.2-237）');
    }
  }
  if (!/同义句与文件登记|穷扫规则/.test(md)) {
    fails.push('预修改须有「同义句与文件登记」或「穷扫规则」（规范 §4.2-237）');
  }
  if (/接回|接缝|焊死|seam-weld/.test(md) && !/接缝焊死/.test(md)) {
    fails.push('含接回/接缝的预修改须有独立节「接缝焊死」（规范 §4.2-237）');
  }
  if (!/我侧技术面 100%|穷扫规则/.test(md)) {
    fails.push('预修改须写我侧技术面 100% 或穷扫规则范围（规范 §4.2-237）');
  }
  if (!/regression\/local\/[\w.-]+\.cjs/.test(md)) {
    fails.push('预修改须点名域套件路径锁登记/===（规范 §4.2-237）');
  }
  if (needsPreModGate(ver || '')) {
    var inners = forbidInners(md);
    var paths = suitePaths(md);
    if (!inners.length) {
      fails.push('预修改须写至少一条代码形态的 !/，并写进点名套件（规范 §4.2-502）');
    } else {
      var fs = require('fs');
      var path = require('path');
      var root = path.join(__dirname, '..', '..');
      var hit = false;
      paths.forEach(function (rel) {
        var abs = path.join(root, rel.replace(/\//g, path.sep));
        if (!fs.existsSync(abs)) return;
        var src = fs.readFileSync(abs, 'utf8');
        inners.forEach(function (inner) {
          if (src.indexOf('!/' + inner) >= 0) hit = true;
        });
      });
      if (!hit) {
        fails.push('预修改的 !/ 还没写进点名的 regression/local 套件（规范 §4.2-502）');
      }
    }
  }
  if (needsKickWord(ver || '') && statusIsOpenedHead(md) && !hasHumanKick(md)) {
    fails.push('已开刀须变更日志写「主人写开工」或「主人写开」（规范 §4.2-514；旧稿「人写」仍认）；选1/换锁不算开工');
  }
  return fails;
}

function selfTest() {
  var fails = [];
  var withGate = [
    '文档版本：2026-10-08d',
    '预修改：启动',
    '剥离',
    'regression/local/screen-one-id.cjs',
    '!/cutWant === tid && eng && eng === tid/',
    '## 实施预演',
    '```',
    'function a(){return 1}',
    '```',
    '穷扫规则'
  ].join('\n');
  var gateFails = checkPreMod(withGate, '2026-10-08d').filter(function (f) {
    return f.indexOf('502') >= 0;
  });
  if (gateFails.length) fails.push('已写入套件的 !/ 仍红');
  var missing = checkPreMod(withGate.replace('!/cutWant === tid && eng && eng === tid/\n', ''), '2026-10-08d');
  if (!missing.some(function (f) { return f.indexOf('502') >= 0; })) fails.push('缺 !/ 未红');
  var old = checkPreMod(withGate.replace('2026-10-08d', '2026-10-08c'), '2026-10-08c');
  if (old.some(function (f) { return f.indexOf('502') >= 0; })) fails.push('08c 被 502 追溯');
  var qBare = '文档版本：2026-10-08q\n对照标准：docs/鲁班锁-实施方案标准规范.md\n迷你条封面立刻揭条\n';
  if (!checkPreMod(qBare, '2026-10-08q').some(function (f) { return /预修改：启动/.test(f); })) {
    fails.push('08q 默认预修改未红');
  }
  var pBare = '文档版本：2026-10-08p\n对照标准：docs/鲁班锁-实施方案标准规范.md\n迷你条封面立刻揭条\n';
  if (checkPreMod(pBare, '2026-10-08p').some(function (f) { return /预修改：启动/.test(f); })) {
    fails.push('08p 被默认预修改追溯');
  }
  var openedNoKick = [
    '文档版本：2026-10-08t',
    '状态：已开刀',
    '预修改：启动',
    'regression/local/play-hit-now.cjs',
    '!/waitUntilNativeTrack(core, plug, track, token, \'\', 400)/',
    '## 实施预演',
    '```',
    'plug.play()',
    '```',
    '穷扫规则'
  ].join('\n');
  if (!checkPreMod(openedNoKick, '2026-10-08t').some(function (f) { return /人写开工/.test(f); })) {
    fails.push('08t 已开刀无人写开工未红');
  }
  if (checkPreMod(openedNoKick + '\n人写开工\n', '2026-10-08t').some(function (f) { return /人写开工/.test(f); })) {
    fails.push('08t 人写开工仍红');
  }
  var openedS = openedNoKick.replace(/2026-10-08t/g, '2026-10-08s');
  if (checkPreMod(openedS, '2026-10-08s').some(function (f) { return /人写开工/.test(f); })) {
    fails.push('08s 被开工词追溯');
  }
  var oldShape = '穷扫规则：未登记调用方红。\n## 自测回归\nregression/local/unit-tests.cjs\n';
  if (checkClosedReaderRescan(oldShape).length) fails.push('旧穷扫形状被 731 误伤');
  var prose = [
    '穷扫规则：文件外读者只许 a.js。',
    '| 写者 | 读者 | 符号 |',
    '## 自测回归',
    'regression/local/unit-tests.cjs'
  ].join('\n');
  if (!checkClosedReaderRescan(prose).some(function (f) { return /没有遍历 content/.test(f); })) {
    fails.push('封闭读者集套件不遍历仍绿');
  }
  var noTable = [
    '穷扫规则：只有 discoverRank.js 在读。',
    '## 自测回归',
    'regression/local/discover-square.cjs'
  ].join('\n');
  if (!checkClosedReaderRescan(noTable).some(function (f) { return /边清单/.test(f); })) {
    fails.push('封闭读者集缺边清单仍绿');
  }
  if (!checkClosedReaderRescan('本轮实例：穷扫规则原先只写内部互读，没有边。').some(function (f) {
    return /自测回归/.test(f);
  })) fails.push('全文里的内部互读仍绿');
  if (!checkClosedReaderRescan('## 实现细节\n这里只有 discoverRank.js 会调。\n').length) {
    fails.push('实现细节里的封闭读者集仍绿');
  }
  if (!checkClosedReaderRescan('## 影响面\n出去就这两条边。\n').length) {
    fails.push('影响面里的出去边仍绿');
  }
  // 反例样本取冻结件。借用日常会加断言的套件，样本性质一变造反例会静默失效（规范 §4.2-732）
  var badSample = 'regression/local/old-suite-freeze.cjs';
  var badSampleSrc = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'regression', 'local', 'old-suite-freeze.cjs'), 'utf8');
  if (suiteProvesOrder(badSampleSrc) || suiteProvesEmpty(badSampleSrc)) {
    fails.push('反例样本已含下标或空调用自证，需另换无自证的冻结件');
  }
  var orderBad = '排在前面就安全。\n## 自测回归\n' + badSample + '\n';
  if (!checkClosedReaderRescan(orderBad).some(function (f) { return /下标/.test(f); })) {
    fails.push('顺序句套件没有下标比较仍绿');
  }
  var emptyBad = '取空则跳过，空了就不会调用。\n## 自测回归\n' + badSample + '\n';
  if (!checkClosedReaderRescan(emptyBad).some(function (f) { return /空调用/.test(f); })) {
    fails.push('空调用句没有夹具仍绿');
  }
  var orderOk = '排在前面就安全。\n## 自测回归\nregression/local/discover-square.cjs\n';
  if (checkClosedReaderRescan(orderOk).some(function (f) { return /下标/.test(f); })) {
    fails.push('已有下标比较仍红');
  }
  var emptyOk = 'get 交回空则不调用。\n## 自测回归\nregression/local/discover-square.cjs\n';
  if (checkClosedReaderRescan(emptyOk).some(function (f) { return /空调用/.test(f); })) {
    fails.push('已有空调用夹具仍红');
  }
  if (suiteProvesEmpty('return null; return {}; n === 0;')) fails.push('空调用没点名函数仍绿');
  if (!suiteProvesEmpty('return null; return {}; nil.onBrowse === 0;')) fails.push('点名函数的空调用被拒');
  var chain = '先加载 a.js 再 b.js 再 c.js。\n## 自测回归\nregression/local/discover-square.cjs\n';
  if (!checkClosedReaderRescan(chain).some(function (f) { return /整链/.test(f); })) {
    fails.push('三文件链只比两名仍绿');
  }
  /* 2026-12-10（拆家后读根）：该方案在机器根可能缺（归档/未跟踪），直读会 ENOENT 把 selfTest 打断；
     缺件回落项目仓。 */
  var stepAAbs = require('path').join(__dirname, '..', '..', 'docs', 'wip', '大块A-广场门步骤A实施方案.md');
  if (!require('fs').existsSync(stepAAbs)) {
    try {
      var _ph = require('./tenonrail-paths.cjs').projectHome();
      if (_ph) stepAAbs = require('path').join(_ph, 'docs', 'wip', '大块A-广场门步骤A实施方案.md');
    } catch (ePh) { /* 读不到项目根就按原路径 */ }
  }
  var stepA = require('fs').readFileSync(stepAAbs, 'utf8');
  var stepAFails = checkClosedReaderRescan(stepA);
  if (stepAFails.length) fails.push('步骤A被误伤 ' + stepAFails.join(' | '));
  return fails;
}

function formatJudge(judge) {
  var lines = [];
  if (!judge.needed) {
    lines.push('[预修改] 判定：不启动（非剥离/接回/双频道/接缝/穷扫横切）');
    return lines.join('\n');
  }
  lines.push('[预修改] 判定：启动');
  judge.reasons.forEach(function (r) {
    lines.push('  - 原因：' + r);
  });
  lines.push('  动作：');
  judge.actions.forEach(function (a, i) {
    lines.push('  ' + (i + 1) + '. ' + a);
  });
  return lines.join('\n');
}

var CLOSED_READER = /文件外读者|读者集合|内部互读|只有[^。\n]{0,24}在读|只有[^。\n]{0,24}会调|只有[^。\n]{0,16}会读|出去就[^。\n]{0,8}边/;
var ORDER_CLAIM = /排在前面|先加载[^。\n]{0,40}再/;
var EMPTY_CLAIM = /空了就不会|取空则跳过|取空不|交回 null|交回空/;

function closedReaderClaims(md) {
  return String(md || '').split(/\r?\n/).filter(function (line) {
    return CLOSED_READER.test(line);
  });
}

function suiteWalksContent(src) {
  return /readdirSync/.test(src) && /['"]content['"]/.test(src);
}

function suiteSharesGraph(src) {
  return /tenonrail-dep-graph/.test(src) && /fileReadsSymbol\(/.test(src);
}

function suiteProvesExtra(src) {
  return suiteWalksContent(src)
    && /\.length === 0/.test(src)
    && /planted-extra\.js/.test(src)
    && /===\s*false/.test(src);
}

function suiteProvesOrder(src) {
  var n = String(src || '').split('.indexOf(').length - 1;
  return n >= 2 && /[A-Za-z_]\w*\s*[<>]\s*[A-Za-z_]\w*/.test(src);
}

function suiteProvesMonotonic(src) {
  return /\[[\s\S]{0,500}\.js['"][\s\S]{0,200}\.js['"][\s\S]{0,200}\.js['"]/.test(src)
    && /\[\s*i\s*-\s*1\s*\]/.test(src)
    && /\[\s*i\s*\]/.test(src)
    && /\.indexOf\(/.test(src);
}

function suiteProvesEmpty(src) {
  return /return null/.test(src) && /return \{\}/.test(src) && /\.\w+\s*===\s*0/.test(src);
}

function orderChainLines(md) {
  return String(md || '').split(/\r?\n/).filter(function (line) {
    if (!ORDER_CLAIM.test(line)) return false;
    var js = line.match(/[\w.-]+\.js/g) || [];
    var uniq = {};
    js.forEach(function (name) { uniq[name] = 1; });
    var links = line.match(/在[^。\n]{0,16}前/g) || [];
    return Object.keys(uniq).length >= 3 || links.length >= 2;
  });
}

function namedSuiteSrcs(md, fails, tag) {
  var self = extractSection(md, /^自测回归/);
  var paths = suitePaths(self);
  if (!paths.length) {
    fails.push(tag + '没有在自测回归点名 regression/local 套件（规范 §4.2-732）');
    return [];
  }
  var fs = require('fs');
  var path = require('path');
  var root = path.join(__dirname, '..', '..');
  var out = [];
  paths.forEach(function (rel) {
    var abs = path.join(root, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) {
      fails.push(tag + '点名的套件不在：' + rel + '（规范 §4.2-732）');
      return;
    }
    out.push({ rel: rel, src: fs.readFileSync(abs, 'utf8') });
  });
  return out;
}

function checkClosedReaderRescan(md) {
  var fails = [];
  var text = String(md || '');
  var closed = closedReaderClaims(text).length > 0;
  var order = ORDER_CLAIM.test(text);
  var empty = EMPTY_CLAIM.test(text);
  if (!closed && !order && !empty) return fails;
  if (closed && !/\|\s*写者\s*\|\s*读者\s*\|\s*符号\s*\|/.test(text)) {
    fails.push('封闭读者集没有写者/读者/符号边清单（规范 §4.2-731）');
  }
  var srcs = namedSuiteSrcs(md, fails, '事实句');
  srcs.forEach(function (item) {
    if (closed && !suiteWalksContent(item.src)) {
      fails.push('封闭读者集的点名套件没有遍历 content：' + item.rel + '（规范 §4.2-731）');
    }
    if (closed && suiteWalksContent(item.src) && !suiteProvesExtra(item.src)) {
      fails.push('封闭读者集的点名套件没有多余读者自证：' + item.rel + '（规范 §4.2-732）');
    }
    if (closed && suiteWalksContent(item.src) && !suiteSharesGraph(item.src)) {
      fails.push('封闭读者集的点名套件没有使用依赖图的读写判定：' + item.rel + '（规范 §4.2-733）');
    }
    if (order && !suiteProvesOrder(item.src)) {
      fails.push('顺序句的点名套件没有下标比较：' + item.rel + '（规范 §4.2-732）');
    }
    if (orderChainLines(text).length && !suiteProvesMonotonic(item.src)) {
      fails.push('顺序链的点名套件没有整链下标单调：' + item.rel + '（规范 §4.2-733）');
    }
    if (empty && !suiteProvesEmpty(item.src)) {
      fails.push('空调用句的点名套件没有空调用夹具：' + item.rel + '（规范 §4.2-732）');
    }
  });
  return fails;
}

function checkInnerEdgeList(md) {
  var fails = [];
  var src = String(md || '');
  if (src.indexOf('内部互读') < 0) return fails;
  if (!/\|\s*写者\s*\|\s*读者\s*\|\s*符号\s*\|/.test(src)) {
    fails.push('写了内部互读却没有写者/读者/符号边清单（规范 §4.2-730）');
  }
  var self = '';
  var parts = src.split(/^## /m);
  parts.forEach(function (part) {
    if (part.indexOf('自测回归') === 0) self = part;
  });
  if (self.indexOf('加载顺序') < 0) {
    fails.push('写了内部互读却没有加载顺序自测（规范 §4.2-730）');
  }
  if (self.indexOf('空值') < 0) {
    fails.push('写了内部互读却没有空值自测（规范 §4.2-730）');
  }
  return fails;
}

module.exports = {
  TRIGGERS: TRIGGERS,
  ACTIONS: ACTIONS,
  needsPreModVer: needsPreModVer,
  needsPreModGate: needsPreModGate,
  needsDefaultPreMod: needsDefaultPreMod,
  needsKickWord: needsKickWord,
  judgePreMod: judgePreMod,
  checkPreMod: checkPreMod,
  checkInnerEdgeList: checkInnerEdgeList,
  checkClosedReaderRescan: checkClosedReaderRescan,
  closedReaderClaims: closedReaderClaims,
  suiteWalksContent: suiteWalksContent,
  suiteProvesExtra: suiteProvesExtra,
  suiteProvesOrder: suiteProvesOrder,
  suiteProvesMonotonic: suiteProvesMonotonic,
  suiteProvesEmpty: suiteProvesEmpty,
  suiteSharesGraph: suiteSharesGraph,
  formatJudge: formatJudge,
  selfTest: selfTest
};
