'use strict';

/**
 * 禁止为放行改旧回归套件（规范 §4.2-503 · ≥2026-10-08e / 08f）。
 * 1 同一笔不能既写实施方案又改旧套件或哈希。
 * 2 方案目标和旧正锁打架，红的是方案。
 * 3 旧套件按索引 blob 钉死，不跟工作区行尾走。
 * 路径跟改／哈希刷新：机器自决写 revoke（§4.2-768），且不得和新方案捆在一起。
 * 为放行削弱断言仍红。
 */

var fs = require('fs');
var path = require('path');
var spawnSync = require('child_process').spawnSync;

var OLD = [
  'cut-lyric-land',
  'lyric-split-short',
  'play-open-cues',
  'player-lyric-stuck',
  'screen-one-id'
];
/* five-tweaks：主人 2026-10-10 写「撤销冻结：five-tweaks」已移出；见 old-suite-freeze.json revoke */

var FREEZE_REL = 'regression/local/old-suite-freeze.json';

function repoRoot() {
  return path.join(__dirname, '..', '..');
}

function planDocVer(md) {
  var m = String(md || '').match(/文档版本：\s*([0-9]{4}-[0-9]{2}-[0-9]{2}[a-z]*)/);
  return m ? m[1] : '';
}

function needsSuiteKeep(ver) {
  if (!ver) return false;
  var day = String(ver).slice(0, 10);
  var letter = String(ver).slice(10) || '';
  if (day > '2026-10-08') return true;
  return day === '2026-10-08' && letter >= 'e';
}

function checkSuiteKeep(md) {
  var fails = [];
  var ver = planDocVer(md);
  if (!needsSuiteKeep(ver)) return fails;
  if (!/regression\/local\//.test(md) && !/预修改：启动/.test(md)) return fails;
  if (!/旧套件不改/.test(md)) {
    fails.push('文档≥2026-10-08e 须写「旧套件不改」，禁止为放行改旧回归（规范 §4.2-503）');
  }
  var src = String(md || '');
  OLD.forEach(function (name) {
    var bad = new RegExp('开工同轮改.{0,80}' + name);
    var deny = new RegExp('禁止开工同轮改.{0,80}' + name);
    if (bad.test(src) && !deny.test(src)) {
      fails.push('禁止开工同轮改旧套件 ' + name + '（规范 §4.2-503）');
    }
  });
  if (/为放行/.test(src) && /翻闸|改成绿|改旧套件/.test(src) && !/禁止为放行/.test(src)) {
    fails.push('禁止为放行改旧回归套件（规范 §4.2-503）');
  }
  return fails;
}

function oldSuiteRels() {
  return OLD.map(function (n) {
    return 'regression/local/' + n + '.cjs';
  });
}

function normRel(ln) {
  return String(ln || '').replace(/\\/g, '/').trim();
}

function gitNames(args) {
  var r = spawnSync('git', args, { cwd: repoRoot(), encoding: 'utf8' });
  var out = [];
  String((r && r.stdout) || '').split(/\r?\n/).forEach(function (ln) {
    ln = normRel(ln);
    if (ln && out.indexOf(ln) < 0) out.push(ln);
  });
  return out;
}

function changedRels() {
  var a = gitNames(['diff', '--name-only', 'HEAD']);
  var b = gitNames(['diff', '--cached', '--name-only']);
  var out = a.slice();
  b.forEach(function (ln) {
    if (out.indexOf(ln) < 0) out.push(ln);
  });
  return out;
}

function isPlanPath(rel) {
  rel = normRel(rel);
  return /^docs\//.test(rel) && /实施方案\.md$/.test(rel);
}

function isOldSuitePath(rel) {
  return oldSuiteRels().indexOf(normRel(rel)) >= 0;
}

function isFreezePath(rel) {
  return normRel(rel) === FREEZE_REL;
}

function suiteNameOf(rel) {
  var base = path.basename(normRel(rel));
  return base.replace(/\.cjs$/, '');
}

function isProductSuitePath(rel) {
  rel = normRel(rel);
  if (!/^regression\/local\/[A-Za-z0-9_-]+\.cjs$/.test(rel)) return false;
  var name = suiteNameOf(rel);
  if (name === 'ship-spec-lock' || name === 'old-suite-freeze') return false;
  return true;
}

function allowedNewFromPlans(plans) {
  var names = [];
  (plans || []).forEach(function (rel) {
    var abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
    /* 2026-12-10（拆家后读根）：方案收口后归档到**产品仓** docs/历史方案/；只读机器根会当「没有方案」，
       进而把方案点名的新套件误判成「非本方案新套件」（selfTest 点名新套件同笔误伤即此）。 */
    if (!fs.existsSync(abs)) {
      try {
        var h = require('./tenonrail-paths.cjs').projectHome();
        if (h) abs = path.join(h, rel.replace(/\//g, path.sep));
      } catch (ePh) { /* 读不到项目根就按原路径 */ }
    }
    if (!fs.existsSync(abs)) return;
    namedNewSuites(fs.readFileSync(abs, 'utf8')).forEach(function (n) {
      if (names.indexOf(n) < 0) names.push(n);
    });
  });
  return names;
}

function dirtyOldSuites() {
  return changedRels().filter(isOldSuitePath);
}

function checkOldSuiteClean(dirty) {
  var list = dirty || dirtyOldSuites();
  if (!list.length) return [];
  return ['旧套件被改了，灯不能绿：' + list.join('、') + '（规范 §4.2-503）'];
}

function checkPlanOldCouple(changed) {
  var list = changed || changedRels();
  var plans = list.filter(isPlanPath);
  var olds = list.filter(isOldSuitePath);
  var freeze = list.filter(isFreezePath);
  var fails = [];
  if (plans.length && olds.length) {
    fails.push(
      '同一笔不能既写实施方案又改旧套件：' +
        plans.concat(olds).join('、') +
        '（规范 §4.2-503）'
    );
  }
  if (plans.length && freeze.length) {
    fails.push('同一笔不能既写实施方案又改旧套件哈希（规范 §4.2-503）');
  }
  if (plans.length) {
    var allow = allowedNewFromPlans(plans);
    var extras = list.filter(isProductSuitePath).filter(function (rel) {
      return allow.indexOf(suiteNameOf(rel)) < 0;
    });
    if (extras.length) {
      fails.push(
        '同一笔不能既写实施方案又改非本方案新套件：' +
          extras.join('、') +
          '（规范 §4.2-505）'
      );
    }
  }
  return fails;
}

var NEVER_GRADUATE = {
  'ship-spec-lock': 1,
  'old-suite-freeze': 1
};

var CONFLICTS = [
  {
    id: 'cap20',
    unless: /不删先20|禁止删.*20|先20句再全文保持|人不撤销.*短篇拆句一次/,
    when: /去掉先20句|恢复一次推全文|一次推完全文|删掉两段推送|删.*cuesFromTrack\(track, 20\)/,
    fail: '方案与 lyric-split-short / play-open-cues 正锁打架：先20句再全文。红的是方案（规范 §4.2-503）'
  },
  {
    id: 'engTid',
    unless: /不恢复\s*`?eng === tid|不加回\s*`?eng === tid|禁止本刀加回\s*`?eng === tid|不恢复 24/,
    when: /恢复 eng === tid|加回 eng === tid|_loadWantId\s*=\s*eng0|恢复 24\s*帧/,
    fail: '方案与 screen-one-id 正锁打架：禁止恢复 eng===tid。红的是方案（规范 §4.2-503）'
  },
  {
    id: 'loadCut23',
    unless: /不改第 23 行|禁止本刀改第 23 行|本刀不改 `tenonrailLoadCut\.js:23`/,
    when: /改回.*tenonrailLoadCut\.js:23|删掉.*_loadWantId = core\._cutNextId/,
    fail: '方案与屏上 id 正锁打架：禁止改 tenonrailLoadCut.js:23。红的是方案（规范 §4.2-503）'
  },
  {
    id: 'loadedPush',
    unless: /不改 `?loadedPush|本刀不改 `?loadedPush/,
    when: /改 loadedPush|恢复 loadedPush|loadedPush.*eng === tid/,
    fail: '方案与切曲窗正锁打架：禁止改 loadedPush。红的是方案（规范 §4.2-503）'
  },
  {
    id: 'forceRepush',
    unless: /不新写第二套|沿用现有.*forceRepush|本刀不新写第二套/,
    when: /拆掉双 forceRepush|只留一处 forceRepush|删掉.*forceRepush/,
    fail: '方案与双 forceRepush 正锁打架：禁止拆掉。红的是方案（规范 §4.2-503）'
  }
];

function wantsDropCap20(md) {
  return conflictHits(md).some(function (r) {
    return r.id === 'cap20';
  });
}

function conflictHits(md) {
  var src = String(md || '');
  return CONFLICTS.filter(function (row) {
    if (row.unless && row.unless.test(src)) return false;
    return row.when.test(src);
  });
}

function checkPlanOldConflict(md) {
  return conflictHits(md).map(function (row) {
    return row.fail;
  });
}

function needsSuiteIterate(ver) {
  if (!ver) return false;
  var day = String(ver).slice(0, 10);
  var letter = String(ver).slice(10) || '';
  if (day > '2026-10-08') return true;
  return day === '2026-10-08' && letter >= 'k';
}

function liveLocalSuites() {
  var abs = path.join(repoRoot(), 'regression', 'run.cjs');
  var src = '';
  try {
    src = fs.readFileSync(abs, 'utf8');
  } catch (eRead) {
    return [];
  }
  var names = [];
  var re = /require\('\.\/local\/([A-Za-z0-9_-]+)\.cjs'\)/g;
  var m;
  while ((m = re.exec(src))) {
    if (names.indexOf(m[1]) < 0) names.push(m[1]);
  }
  return names;
}

function needsGlobalEvolve(ver) {
  if (!ver) return false;
  var day = String(ver).slice(0, 10);
  var letter = String(ver).slice(10) || '';
  if (day > '2026-10-08') return true;
  return day === '2026-10-08' && letter >= 'l';
}

function neighborStayNames(md) {
  var src = String(md || '');
  var news = namedNewSuites(src);
  var live = liveLocalSuites();
  var names = [];
  var from = 0;
  while (from < src.length) {
    var hit = src.indexOf('邻居套件须仍绿', from);
    if (hit < 0) break;
    var zone = src.slice(hit, hit + 400);
    var re = /`([A-Za-z0-9_-]+)`/g;
    var m;
    while ((m = re.exec(zone))) {
      var name = m[1];
      if (news.indexOf(name) >= 0) continue;
      if (live.indexOf(name) < 0) continue;
      if (names.indexOf(name) < 0) names.push(name);
    }
    from = hit + 7;
  }
  return names;
}

function checkGlobalEvolve(md) {
  var fails = [];
  var ver = planDocVer(md);
  if (!needsGlobalEvolve(ver)) return fails;
  var src = String(md || '');
  [
    ['全局视野', '须写全局视野（规范 §4.2-508）'],
    ['整项目合理进化', '须写整项目合理进化（规范 §4.2-508）'],
    ['不倒退', '须写不倒退（规范 §4.2-508）'],
    ['不准只顾眼前绿灯', '须写不准只顾眼前绿灯（规范 §4.2-508）'],
    ['更多岔路', '须写杜绝更多岔路（规范 §4.2-508）'],
    ['冗余', '须写杜绝更多冗余（规范 §4.2-508）']
  ].forEach(function (row) {
    if (src.indexOf(row[0]) < 0) fails.push(row[1]);
  });
  var news = namedNewSuites(src);
  if (!news.length) return fails;
  if (/本方案无邻居套件/.test(src)) return fails;
  if (src.indexOf('邻居套件须仍绿') < 0) {
    fails.push('有新套件须写邻居套件须仍绿（规范 §4.2-508）');
    return fails;
  }
  if (src.indexOf('开刀须带邻居') < 0) {
    fails.push('有新套件须写开刀须带邻居（规范 §4.2-508）');
  }
  if (!neighborStayNames(src).length) {
    fails.push('邻居套件须仍绿须点名仍在 run.cjs 的邻居套件（规范 §4.2-508）');
  }
  return fails;
}

function needsEvolveAct(ver) {
  if (!ver) return false;
  var day = String(ver).slice(0, 10);
  var letter = String(ver).slice(10) || '';
  if (day > '2026-10-08') return true;
  return day === '2026-10-08' && letter >= 'm';
}

function needsEvolveKeep(ver) {
  if (!ver) return false;
  var day = String(ver).slice(0, 10);
  var letter = String(ver).slice(10) || '';
  if (day > '2026-10-08') return true;
  return day === '2026-10-08' && letter >= 'n';
}

function checkEvolveAct(md) {
  var fails = [];
  var ver = planDocVer(md);
  if (!needsEvolveAct(ver)) return fails;
  var src = String(md || '');
  [
    ['本轮进化：', '须写本轮进化：更快/更准/旁路（规范 §4.2-509）'],
    ['更快', '本轮进化须写更快（规范 §4.2-509）'],
    ['更准', '本轮进化须写更准（规范 §4.2-509）'],
    ['不增旁路', '本轮进化须写不增旁路（规范 §4.2-509）'],
    ['禁止第二扇门', '须写禁止第二扇门（规范 §4.2-509）'],
    ['质量只许进步', '须写质量只许进步（规范 §4.2-509）']
  ].forEach(function (row) {
    if (src.indexOf(row[0]) < 0) fails.push(row[1]);
  });
  if (needsEvolveKeep(ver)) {
    [
      ['旁路只许保持原样', '须写旁路只许保持原样（规范 §4.2-509）'],
      ['不允许变慢', '须写不允许变慢（规范 §4.2-509）'],
      ['不允许变不准', '须写不允许变不准（规范 §4.2-509）']
    ].forEach(function (row) {
      if (src.indexOf(row[0]) < 0) fails.push(row[1]);
    });
  }
  var chain = '';
  var parts = String(md || '').split(/^## /m);
  parts.forEach(function (p) {
    if (/^逻辑链/.test(p)) chain = p;
  });
  String(chain).split(/\r?\n/).forEach(function (line) {
    if (!/^\|\s*\d+\s*\|/.test(line)) return;
    var cells = line.split('|').map(function (c) { return c.trim(); });
    var file = cells[3] || '';
    var must = cells[4] || '';
    if (must.indexOf('不改，本轮不涉及') < 0) return;
    if (!/(content|mobile|includes|api)\/[\w./-]+\.\w+:\d+/.test(file)) {
      fails.push('不改须调用方文件:行号（规范 §4.2-509）：环 ' + (cells[1] || ''));
    }
  });
  checkSharedEvidence(src, ver).forEach(function (f) { fails.push(f); });
  return fails;
}

function needsShared510(ver) {
  if (!ver) return false;
  var day = String(ver).slice(0, 10);
  var letter = String(ver).slice(10) || '';
  if (day > '2026-10-08') return true;
  return day === '2026-10-08' && letter >= 'o';
}

function needsSharedMs544(ver) {
  if (!ver) return false;
  var day = String(ver).slice(0, 10);
  var letter = String(ver).slice(10) || '';
  if (day > '2026-10-10') return true;
  return day === '2026-10-10' && letter >= 's';
}

function sectionOf(src, title) {
  var found = '';
  String(src || '').split(/^## /m).forEach(function (p) {
    if (p.indexOf(title) === 0) found = p;
  });
  return found;
}

function checkSharedEvidence(src, ver) {
  var fails = [];
  if (!needsShared510(ver)) return fails;
  var risk = sectionOf(src, '各刀风险与降低');
  var self = sectionOf(src, '自测回归');
  if (!/本刀无共享函数/.test(src)) {
    if (src.indexOf('共享函数') < 0) {
      fails.push('须写共享函数或本刀无共享函数（规范 §4.2-510）');
    } else {
      if (!/开刀前实测/.test(src)) {
        fails.push('共享函数须贴开刀前实测（规范 §4.2-510）');
      }
      if (!/同一探针复测/.test(src) || src.indexOf('10%') < 0) {
        fails.push('共享函数须写同一探针复测、偏差 >10% 须停（规范 §4.2-510）');
      }
      var hit = risk.indexOf('共享函数');
      var zone = hit >= 0 ? risk.slice(hit, hit + 900) : src;
      var calls = zone.match(/(?:content|regression|scripts)\/[\w./-]+\.(?:js|cjs):\d+/g) || [];
      var uniq = [];
      calls.forEach(function (c) {
        if (uniq.indexOf(c) < 0) uniq.push(c);
      });
      if (uniq.length < 2) {
        fails.push('共享函数须点出 >1 个调用方路径:行号（规范 §4.2-510）');
      }
      if (self.indexOf('同一个门') < 0) {
        fails.push('共享函数每个调用方须「同一个门」断言（规范 §4.2-510）');
      } else {
        uniq.forEach(function (u) {
          if (self.indexOf(u) < 0) {
            fails.push('自测须带共享调用方 ' + u + '（规范 §4.2-510）');
          }
        });
      }
      if (needsSharedMs544(ver)) {
        if (!/`--probe=[^`]+`/.test(src) && !/--probe=[\w.-]+/.test(src)) {
          fails.push('共享函数须译 `--probe=`（规范 §4.2-544）');
        }
        if (/状态：已开刀|已开刀。/.test(src)) {
          var exec = sectionOf(src, '执行记录');
          if (!/开刀前\s*\d+\s*ms/.test(exec) || !/复测\s*\d+\s*ms/.test(exec)) {
            fails.push('已开刀共享函数执行记录须开刀前 Nms 与复测 Nms（规范 §4.2-544）');
          }
        }
      }
    }
  }
  checkPeelLayers(src, ver).forEach(function (f) { fails.push(f); });
  var news = namedNewSuites(src);
  if (news.length && src.indexOf('防：') < 0) {
    fails.push('方案须写防：事故句（规范 §4.2-511）');
  }
  news.forEach(function (name) {
    var rel = 'regression/local/' + name + '.cjs';
    var abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
    var body = '';
    try {
      body = fs.readFileSync(abs, 'utf8');
    } catch (eRead) {
      return;
    }
    if (!/!\//.test(body)) return;
    if (body.indexOf('防：') < 0) {
      fails.push(rel + ' 的 !/ 旁须写防：事故句（规范 §4.2-511）');
    }
  });
  return fails;
}

function checkPeelLayers(src, ver) {
  var fails = [];
  if (!needsShared510(ver)) return fails;
  var risk = sectionOf(src, '各刀风险与降低');
  var split = sectionOf(src, '分刀');
  if (!/剪出/.test(split)) return fails;
  if (!/剪出前[\s\S]{0,160}层/.test(split) || !/剪出后[\s\S]{0,160}层/.test(split)) {
    fails.push('剪出须写剪出前/后调用链层数（规范 §4.2-510）');
    return fails;
  }
  var bm = split.match(/剪出前[\s\S]{0,160}?(\d+)\s*层/);
  var am = split.match(/剪出后[\s\S]{0,160}?(\d+)\s*层/);
  if (bm && am && parseInt(am[1], 10) > parseInt(bm[1], 10) && !/值得/.test(risk + split)) {
    fails.push('剪出后层数增了须写为什么这层值得（规范 §4.2-510）');
  }
  return fails;
}

var REG_AHEAD_SKIP = {
  'ship-spec-lock': 1,
  'old-suite-freeze': 1,
  'plan-leak-audit': 1,
  'plan-impl-audit': 1,
  'syntax-changed': 1,
  'hotupdate-guards': 1,
  'iron-rules': 1,
  'qa-change-gate': 1,
  'code-quality-arch': 1,
  'native-page-compose': 1,
  'qa-gate-peel': 1,
  'behavior-table-sync': 1,
  'lane-spec-first': 1
};

function needsRegAhead(ver) {
  if (!ver) return false;
  var day = String(ver).slice(0, 10);
  var letter = String(ver).slice(10) || '';
  if (day > '2026-10-08') return true;
  return day === '2026-10-08' && letter >= 'r';
}

function planProductRels(src) {
  var out = [];
  var re = /(?:content|api|includes)\/[\w./-]+\.(?:js|php)/g;
  var m;
  while ((m = re.exec(String(src || '')))) {
    if (out.indexOf(m[0]) < 0) out.push(m[0]);
  }
  return out;
}

function suitesReadingPlanFiles(md) {
  var news = namedNewSuites(md);
  var rels = planProductRels(md);
  if (!rels.length) return [];
  var names = [];
  liveLocalSuites().forEach(function (name) {
    if (news.indexOf(name) >= 0) return;
    if (REG_AHEAD_SKIP[name]) return;
    var p = path.join(repoRoot(), 'regression', 'local', name + '.cjs');
    var body = '';
    try {
      body = fs.readFileSync(p, 'utf8');
    } catch (eRead) {
      return;
    }
    var hit = rels.some(function (rel) {
      return body.indexOf("'" + rel + "'") >= 0 || body.indexOf('"' + rel + '"') >= 0;
    });
    if (hit && names.indexOf(name) < 0) names.push(name);
  });
  return names;
}

function checkRegAhead(md) {
  var fails = [];
  var ver = planDocVer(md);
  if (!needsRegAhead(ver)) return fails;
  var src = String(md || '');
  if (!/预修改：启动/.test(src) && !namedNewSuites(src).length) return fails;
  if (src.indexOf('回归先扫') < 0) {
    fails.push('写方案须回归先扫，并写好新回归（规范 §4.2-515）');
  }
  if (!namedNewSuites(src).length) {
    fails.push('回归先扫后须套件锁登记新 regression/local（规范 §4.2-515）');
  }
  if (!/打架取舍：/.test(src)) {
    fails.push('回归先扫须写打架取舍：未打架或打架（规范 §4.2-515）');
  } else {
    var line = '';
    var hm = src.match(/打架取舍：[^\n]+/);
    if (hm) line = hm[0];
    if (/不确定/.test(line) && !/问你/.test(line)) {
      fails.push('回归取舍不确定须问你（规范 §4.2-515）');
    } else if (!/未打架/.test(line) && /打架/.test(line) && !/问你|问主人/.test(line) && !/(主人|人)确认换锁/.test(line)) {
      fails.push('新旧回归打架须问主人或主人确认换锁，禁止自判（规范 §4.2-515 / §4.2-532）');
    }
  }
  if (/不确定/.test(src) && !/问你/.test(src)) {
    fails.push('回归取舍不确定须问你（规范 §4.2-515）');
  }
  if (/问你/.test(src) && !/问你：无/.test(src) && !/问你:无/.test(src)) {
    var gains = (src.match(/收益/g) || []).length;
    var losses = (src.match(/损失/g) || []).length;
    if (gains < 2 || losses < 2) {
      fails.push('问你须写每种选择的收益和损失（规范 §4.2-515）');
    }
  }
  if (!/邻居套件须仍绿/.test(src)) {
    suitesReadingPlanFiles(src).forEach(function (name) {
      if (src.indexOf(name) < 0) {
        fails.push('回归先扫漏邻居套件 ' + name + '（规范 §4.2-515）');
      }
    });
  }
  return fails;
}

function checkSuiteIterate(md) {
  var fails = [];
  var ver = planDocVer(md);
  if (!needsSuiteIterate(ver)) return fails;
  var src = String(md || '');
  var news = namedNewSuites(src);
  if (!news.length) return fails;
  var shadow = [];
  liveLocalSuites().forEach(function (name) {
    if (news.indexOf(name) >= 0) return;
    if (OLD.indexOf(name) >= 0) return;
    var swap = new RegExp(
      '(论证换锁|退役正锁).{0,80}' + name + '|' + name + '.{0,80}(论证换锁|退役正锁)'
    );
    if (swap.test(src)) shadow.push(name);
  });
  if (!shadow.length) return fails;
  var confirmed = /(主人|人)确认换锁/.test(src)
    && /正常迭代/.test(src)
    && /论证换锁/.test(src)
    && shadow.every(function (name) { return src.indexOf(name) >= 0; });
  if (!confirmed) {
    fails.push(
      '新旧套件打架须主人确认换锁、论证正常迭代，禁止新套件架空仍在 run.cjs 的旧正锁（规范 §4.2-507 / §4.2-532）：'
      + shadow.join(',')
    );
  }
  return fails;
}

function namedNewSuites(md) {
  var src = String(md || '');
  var names = [];
  var re = /(?:新 `!\/` 只进|套件锁登记：)`regression\/local\/([A-Za-z0-9_-]+)\.cjs`/g;
  var m;
  while ((m = re.exec(src))) {
    if (names.indexOf(m[1]) < 0) names.push(m[1]);
  }
  return names;
}

function checkGraduate(md) {
  var src = String(md || '');
  if (!/已开刀/.test(src) || !/已验/.test(src)) return [];
  if (/未开刀/.test(src)) return [];
  var fails = [];
  namedNewSuites(src).forEach(function (name) {
    if (NEVER_GRADUATE[name]) return;
    if (OLD.indexOf(name) >= 0) return;
    fails.push('已验套件未入冻结：' + name + '（规范 §4.2-505）');
  });
  return fails;
}

function loadPins() {
  var abs = path.join(repoRoot(), FREEZE_REL.replace(/\//g, path.sep));
  var raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
  return raw;
}

function fileHash(rel) {
  rel = normRel(rel);
  /* 索引 blob 是 LF 真值；裸 hash-object 会吃工作区 CRLF */
  var idx = spawnSync('git', ['rev-parse', ':' + rel], {
    cwd: repoRoot(),
    encoding: 'utf8'
  });
  var got = String((idx && idx.stdout) || '').trim();
  if (idx && idx.status === 0 && got) return got;
  var r = spawnSync('git', ['hash-object', '--', rel], {
    cwd: repoRoot(),
    encoding: 'utf8'
  });
  return String((r && r.stdout) || '').trim();
}

function freezeRevokeIsMachine(stdText) {
  var t = String(stdText || '');
  return /机器自决写/.test(t) && !/撤销冻结须人点名/.test(t);
}

function checkOldSuiteHash(opts) {
  opts = opts || {};
  var pins = opts.pins || loadPins().files;
  var revoke = opts.revoke != null ? opts.revoke : String((loadPins().revoke || ''));
  var changed = opts.changed || changedRels();
  var hashes = opts.hashes || {};
  var fails = [];
  var bundledPlan = changed.some(isPlanPath);
  oldSuiteRels().forEach(function (rel) {
    var got = hashes[rel] || fileHash(rel);
    var exp = pins[rel];
    if (!exp) {
      fails.push('旧套件哈希表缺 ' + rel + '（规范 §4.2-503）');
      return;
    }
    if (got === exp) return;
    var name = path.basename(rel, '.cjs');
    var allowed = /撤销冻结：/.test(revoke) && revoke.indexOf(name) >= 0 && !bundledPlan;
    if (!allowed) {
      fails.push('旧套件哈希不对：' + rel + '（规范 §4.2-503）');
    }
  });
  return fails;
}

function selfTest() {
  var fails = [];
  var good = [
    '文档版本：2026-10-08e',
    '预修改：启动',
    'regression/local/lyric-click-order.cjs',
    '旧套件不改。禁止为放行改 five-tweaks。'
  ].join('\n');
  if (checkSuiteKeep(good).length) fails.push('写了旧套件不改仍红');
  var rewrite = [
    '文档版本：2026-10-08e',
    '预修改：启动',
    'regression/local/lyric-click-order.cjs',
    '旧套件不改',
    '开工同轮改 cut-lyric-land 正锁'
  ].join('\n');
  if (!checkSuiteKeep(rewrite).some(function (f) { return /cut-lyric-land/.test(f); })) {
    fails.push('开工同轮改 cut-lyric-land 未红');
  }
  var denyOk = [
    '文档版本：2026-10-08e',
    '预修改：启动',
    'regression/local/lyric-click-order.cjs',
    '旧套件不改。禁止开工同轮改 cut-lyric-land。'
  ].join('\n');
  if (checkSuiteKeep(denyOk).length) fails.push('禁止开工同轮改旧名仍红');
  var missing = [
    '文档版本：2026-10-08e',
    '预修改：启动',
    'regression/local/lyric-click-order.cjs'
  ].join('\n');
  if (!checkSuiteKeep(missing).some(function (f) { return /旧套件不改/.test(f); })) {
    fails.push('缺旧套件不改未红');
  }
  var old = [
    '文档版本：2026-10-08d',
    '预修改：启动',
    'regression/local/screen-one-id.cjs'
  ].join('\n');
  if (checkSuiteKeep(old).length) fails.push('08d 被追溯');
  if (!checkOldSuiteClean(['regression/local/cut-lyric-land.cjs']).length) {
    fails.push('有 diff 未红');
  }
  if (checkOldSuiteClean([]).length) fails.push('无 diff 仍红');
  if (
    !checkPlanOldCouple([
      'docs/历史方案/鲁班锁-切曲字幕仍按旧点击出现维修实施方案.md',
      'regression/local/cut-lyric-land.cjs'
    ]).length
  ) {
    fails.push('方案加旧套件同笔未红');
  }
  if (checkPlanOldCouple(['regression/local/lyric-click-order.cjs']).length) {
    fails.push('只改新套件被误伤');
  }
  if (
    !checkPlanOldCouple([
      'docs/历史方案/鲁班锁-切曲字幕仍按旧点击出现维修实施方案.md',
      'regression/local/discover-square.cjs'
    ]).length
  ) {
    fails.push('方案加非新套件未红');
  }
  if (
    checkPlanOldCouple([
      'docs/历史方案/鲁班锁-切曲字幕仍按旧点击出现维修实施方案.md',
      'regression/local/lyric-click-order.cjs'
    ]).some(function (f) {
      return /非本方案新套件/.test(f);
    })
  ) {
    fails.push('点名新套件同笔误伤');
  }
  if (
    checkPlanOldCouple([
      'docs/历史方案/鲁班锁-切曲字幕仍按旧点击出现维修实施方案.md',
      'regression/local/ship-spec-lock.cjs'
    ]).length
  ) {
    fails.push('方案加病毒库误伤');
  }
  if (!checkPlanOldConflict('去掉先20句再全文，恢复一次推全文。').length) {
    fails.push('删20句方案未红');
  }
  if (checkPlanOldConflict('先20句再全文保持。不删先20句。人不撤销短篇拆句一次。').length) {
    fails.push('保持20句被误伤');
  }
  if (!checkPlanOldConflict('恢复 eng === tid，加回 24 帧等待。').length) {
    fails.push('恢复 eng===tid 方案未红');
  }
  if (checkPlanOldConflict('不恢复 eng === tid，不恢复 24 帧等待。').length) {
    fails.push('不恢复 eng 被误伤');
  }
  if (
    !checkGraduate(
      '状态：已开刀\n已验\n套件锁登记：`regression/local/lyric-click-order.cjs`'
    ).length
  ) {
    fails.push('已验未冻结未红');
  }
  if (
    checkGraduate('状态：未开刀\n套件锁登记：`regression/local/lyric-click-order.cjs`').length
  ) {
    fails.push('未开刀毕业误伤');
  }
  if (
    !checkSuiteIterate([
      '文档版本：2026-10-08k',
      '套件锁登记：`regression/local/cut-beyond-1003.cjs`',
      '论证换锁 cut-lyric-stack'
    ].join('\n')).length
  ) {
    fails.push('新套件架空旧正锁未红');
  }
  if (
    checkSuiteIterate([
      '文档版本：2026-10-08k',
      '套件锁登记：`regression/local/cut-beyond-1003.cjs`',
      '禁止开工同轮改 cut-lyric-stack'
    ].join('\n')).length
  ) {
    fails.push('禁止改旧套件被当成换锁');
  }
  if (
    checkSuiteIterate([
      '文档版本：2026-10-08k',
      '套件锁登记：`regression/local/cut-beyond-1003.cjs`',
      '人确认换锁',
      '正常迭代',
      '论证换锁 cut-lyric-stack'
    ].join('\n')).length
  ) {
    fails.push('人确认换锁误伤');
  }
  if (
    checkSuiteIterate(
      '文档版本：2026-10-08e\n套件锁登记：`regression/local/lyric-click-order.cjs`\n禁止开工同轮改 cut-lyric-stack'
    ).length
  ) {
    fails.push('08e 换锁闸误伤');
  }
  var aheadBare = [
    '文档版本：2026-10-08r',
    '预修改：启动',
    '套件锁登记：`regression/local/play-hit-now.cjs`'
  ].join('\n');
  if (!checkRegAhead(aheadBare).some(function (f) { return /回归先扫/.test(f); })) {
    fails.push('08r 缺回归先扫未红');
  }
  if (checkRegAhead(aheadBare.replace('2026-10-08r', '2026-10-08q')).length) {
    fails.push('08q 被回归先扫追溯');
  }
  var aheadOk = [
    aheadBare,
    '回归先扫',
    '打架取舍：未打架'
  ].join('\n');
  if (checkRegAhead(aheadOk).length) {
    fails.push('08r 未打架误伤');
  }
  if (
    checkRegAhead(
      [
        aheadBare,
        '回归先扫',
        '打架取舍：未打架',
        '问你：无',
        '邻居套件须仍绿：play-hit-now',
        'content/js/tenonrailCutAlign.js'
      ].join('\n')
    ).length
  ) {
    fails.push('问你：无或须仍绿点名误伤');
  }
  var aheadFight = [
    aheadBare,
    '回归先扫',
    '打架取舍：打架 play-start-speed'
  ].join('\n');
  if (!checkRegAhead(aheadFight).some(function (f) { return /问主人|问你/.test(f); })) {
    fails.push('打架未问你未红');
  }
  var aheadAsk = [
    aheadBare,
    '回归先扫',
    '打架取舍：打架 play-start-speed 问你',
    '选择1 收益 损失 选择2 收益 损失'
  ].join('\n');
  if (checkRegAhead(aheadAsk).length) {
    fails.push('打架已问你误伤');
  }
  var aheadAskBare = [
    aheadBare,
    '回归先扫',
    '打架取舍：打架 play-start-speed 问你'
  ].join('\n');
  if (!checkRegAhead(aheadAskBare).some(function (f) { return /收益和损失/.test(f); })) {
    fails.push('问你无收益损失未红');
  }
  var aheadUnsure = [
    aheadBare,
    '回归先扫',
    '打架取舍：不确定'
  ].join('\n');
  if (!checkRegAhead(aheadUnsure).some(function (f) { return /不确定须问你/.test(f); })) {
    fails.push('不确定未问你未红');
  }
  var aheadLeak = [
    aheadBare,
    '回归先扫',
    '打架取舍：未打架',
    'content/player-shell/nativePlaylistSeek.js'
  ].join('\n');
  if (!checkRegAhead(aheadLeak).some(function (f) { return /play-start-speed/.test(f); })) {
    fails.push('漏扫 play-start-speed 未红');
  }
  if (
    !checkGlobalEvolve([
      '文档版本：2026-10-08l',
      '套件锁登记：`regression/local/cut-beyond-1003.cjs`'
    ].join('\n')).length
  ) {
    fails.push('无全局视野未红');
  }
  if (
    checkGlobalEvolve([
      '文档版本：2026-10-08l',
      '套件锁登记：`regression/local/cut-beyond-1003.cjs`',
      '全局视野 整项目合理进化 不倒退 不准只顾眼前绿灯 更多岔路 冗余',
      '邻居套件须仍绿 `cut-lyric-stack` `lyric-click-order`',
      '开刀须带邻居 `--only=`'
    ].join('\n')).length
  ) {
    fails.push('全局进化误伤');
  }
  if (
    checkGlobalEvolve(
      '文档版本：2026-10-08k\n套件锁登记：`regression/local/cut-beyond-1003.cjs`'
    ).length
  ) {
    fails.push('08k 全局进化误伤');
  }
  if (
    !checkEvolveAct('文档版本：2026-10-08m\n套件锁登记：`regression/local/cut-beyond-1003.cjs`').length
  ) {
    fails.push('无本轮进化未红');
  }
  if (
    checkEvolveAct([
      '文档版本：2026-10-08m',
      '本轮进化：更快 更准 不增旁路',
      '禁止第二扇门',
      '质量只许进步',
      '## 逻辑链',
      '| # | 环 | 文件 | 必改 | 禁止岔路 | 空失败 |',
      '| 3 | 切窗 | `content/js/tenonrailContentPlayer.js:94` | 不改，本轮不涉及 | 删门 | 无 |'
    ].join('\n')).length
  ) {
    fails.push('本轮进化误伤');
  }
  if (
    !checkEvolveAct([
      '文档版本：2026-10-08m',
      '本轮进化：更快 更准 不增旁路',
      '禁止第二扇门',
      '质量只许进步',
      '## 逻辑链',
      '| # | 环 | 文件 | 必改 | 禁止岔路 | 空失败 |',
      '| 3 | 切窗 | `content/js/tenonrailContentPlayer.js` | 不改，本轮不涉及 | 删门 | 无 |'
    ].join('\n')).length
  ) {
    fails.push('不改无行号未红');
  }
  if (
    checkEvolveAct('文档版本：2026-10-08l\n本轮进化：').length
  ) {
    fails.push('08l 进化动作误伤');
  }
  if (
    !checkEvolveAct([
      '文档版本：2026-10-08n',
      '本轮进化：更快 更准 不增旁路',
      '禁止第二扇门',
      '质量只许进步'
    ].join('\n')).length
  ) {
    fails.push('旁路须保持原样未红');
  }
  if (
    checkEvolveAct([
      '文档版本：2026-10-08n',
      '本轮进化：更快 更准 不增旁路',
      '禁止第二扇门',
      '质量只许进步',
      '旁路只许保持原样',
      '不允许变慢',
      '不允许变不准'
    ].join('\n')).length
  ) {
    fails.push('旁路保持原样误伤');
  }
  if (
    !checkEvolveAct([
      '文档版本：2026-10-08o',
      '本轮进化：更快 更准 不增旁路',
      '禁止第二扇门',
      '质量只许进步',
      '旁路只许保持原样',
      '不允许变慢',
      '不允许变不准',
      '套件锁登记：`regression/local/cut-beyond-1003.cjs`'
    ].join('\n')).length
  ) {
    fails.push('共享函数声称未红');
  }
  if (
    checkEvolveAct([
      '文档版本：2026-10-08o',
      '本轮进化：更快 更准 不增旁路',
      '禁止第二扇门',
      '质量只许进步',
      '旁路只许保持原样',
      '不允许变慢',
      '不允许变不准',
      '本刀无共享函数'
    ].join('\n')).length
  ) {
    fails.push('本刀无共享函数误伤');
  }
  if (
    !checkEvolveAct([
      '文档版本：2026-10-08o',
      '本轮进化：更快 更准 不增旁路',
      '禁止第二扇门',
      '质量只许进步',
      '旁路只许保持原样',
      '不允许变慢',
      '不允许变不准',
      '本刀无共享函数',
      '套件锁登记：`regression/local/lyric-click-order.cjs`'
    ].join('\n')).length
  ) {
    fails.push('套件无防：未红');
  }
  if (
    !checkPeelLayers([
      '文档版本：2026-10-08o',
      '## 分刀',
      '剪出 syncFromTrack'
    ].join('\n'), '2026-10-08o').length
  ) {
    fails.push('剪出无层数未红');
  }
  var shareBare = [
    '文档版本：2026-10-10s',
    '本轮进化：更快 更准 不增旁路',
    '禁止第二扇门',
    '质量只许进步',
    '旁路只许保持原样',
    '不允许变慢',
    '不允许变不准',
    '共享函数',
    '开刀前实测',
    '同一探针复测',
    '10%',
    '## 各刀风险与降低',
    '共享函数 content/js/a.js:1 content/js/b.js:2',
    '## 自测回归',
    '同一个门 content/js/a.js:1 content/js/b.js:2'
  ].join('\n');
  if (!checkEvolveAct(shareBare).some(function (f) { return /§4\.2-544/.test(f); })) {
    fails.push('共享函数无 probe 未红');
  }
  if (
    checkEvolveAct(
      shareBare.replace('2026-10-10s', '2026-10-10r')
    ).some(function (f) { return /§4\.2-544/.test(f); })
  ) {
    fails.push('10r 共享耗时误伤');
  }
  if (
    !checkEvolveAct(
      shareBare + '\n`--probe=mini-bar.loading`\n状态：已开刀\n## 执行记录\n无毫秒'
    ).some(function (f) { return /开刀前 Nms/.test(f); })
  ) {
    fails.push('已开刀无毫秒未红');
  }
  if (
    checkEvolveAct(
      shareBare.replace('文档版本：2026-10-10s', '文档版本：2026-10-10s\n`--probe=mini-bar.loading`')
    ).some(function (f) { return /§4\.2-544/.test(f); })
  ) {
    fails.push('未开刀有 probe 误伤');
  }
  if (
    checkEvolveAct([
      shareBare,
      '`--probe=mini-bar.loading`',
      '状态：已开刀',
      '## 执行记录',
      '开刀前 12ms 复测 13ms'
    ].join('\n')).some(function (f) { return /§4\.2-544/.test(f); })
  ) {
    fails.push('已开刀有两毫秒误伤');
  }
  var pins = {
    'regression/local/cut-lyric-land.cjs': 'b',
    'regression/local/lyric-split-short.cjs': 'c',
    'regression/local/play-open-cues.cjs': 'd',
    'regression/local/player-lyric-stuck.cjs': 'e',
    'regression/local/screen-one-id.cjs': 'f'
  };
  var hashes = {
    'regression/local/cut-lyric-land.cjs': 'bbb',
    'regression/local/lyric-split-short.cjs': 'c',
    'regression/local/play-open-cues.cjs': 'd',
    'regression/local/player-lyric-stuck.cjs': 'e',
    'regression/local/screen-one-id.cjs': 'f'
  };
  if (
    !checkOldSuiteHash({ pins: pins, hashes: hashes, revoke: '', changed: [] }).length
  ) {
    fails.push('哈希不对未红');
  }
  if (
    checkOldSuiteHash({
      pins: pins,
      hashes: hashes,
      revoke: '撤销冻结：cut-lyric-land',
      changed: ['regression/local/cut-lyric-land.cjs', FREEZE_REL]
    }).length
  ) {
    fails.push('revoke 已写仍红');
  }
  if (
    !checkOldSuiteHash({
      pins: pins,
      hashes: hashes,
      revoke: '撤销冻结：cut-lyric-land',
      changed: [
        'docs/历史方案/鲁班锁-切曲字幕仍按旧点击出现维修实施方案.md',
        'regression/local/cut-lyric-land.cjs',
        FREEZE_REL
      ]
    }).length
  ) {
    fails.push('撤销绑新方案未红');
  }
  if (OLD.indexOf('five-tweaks') >= 0) {
    fails.push('five-tweaks 仍在冻结 OLD（须已撤销）');
  }
  if (!freezeRevokeIsMachine('路径跟改由机器自决写 revoke')) {
    fails.push('机器自决夹具未绿');
  }
  if (freezeRevokeIsMachine('撤销冻结须人点名才能改哈希')) {
    fails.push('须人点名夹具未红');
  }
  if (freezeRevokeIsMachine('机器自决写。撤销冻结须人点名。')) {
    fails.push('禁句夹具未红');
  }
  if (freezeRevokeIsMachine('')) {
    fails.push('空文夹具未红');
  }
  return fails;
}

module.exports = {
  OLD: OLD,
  isPlanPath: isPlanPath,
  FREEZE_REL: FREEZE_REL,
  needsSuiteKeep: needsSuiteKeep,
  checkSuiteKeep: checkSuiteKeep,
  oldSuiteRels: oldSuiteRels,
  changedRels: changedRels,
  dirtyOldSuites: dirtyOldSuites,
  checkOldSuiteClean: checkOldSuiteClean,
  checkPlanOldCouple: checkPlanOldCouple,
  isProductSuitePath: isProductSuitePath,
  checkPlanOldConflict: checkPlanOldConflict,
  checkGraduate: checkGraduate,
  namedNewSuites: namedNewSuites,
  checkSuiteIterate: checkSuiteIterate,
  needsSuiteIterate: needsSuiteIterate,
  checkRegAhead: checkRegAhead,
  needsRegAhead: needsRegAhead,
  suitesReadingPlanFiles: suitesReadingPlanFiles,
  checkGlobalEvolve: checkGlobalEvolve,
  needsGlobalEvolve: needsGlobalEvolve,
  neighborStayNames: neighborStayNames,
  checkEvolveAct: checkEvolveAct,
  needsEvolveAct: needsEvolveAct,
  needsEvolveKeep: needsEvolveKeep,
  needsShared510: needsShared510,
  needsSharedMs544: needsSharedMs544,
  checkPeelLayers: checkPeelLayers,
  CONFLICTS: CONFLICTS,
  checkOldSuiteHash: checkOldSuiteHash,
  freezeRevokeIsMachine: freezeRevokeIsMachine,
  fileHash: fileHash,
  wantsDropCap20: wantsDropCap20,
  selfTest: selfTest
};
