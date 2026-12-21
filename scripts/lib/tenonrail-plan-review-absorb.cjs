'use strict';

/**
 * 人审反馈须当轮吸纳漏因进规范与闸（规范 §4.2-527 · 文档≥2026-10-09ao）。
 * §4.2-536（旧）：文档 09ax～12* 仍可认「少做了」+ 已吸纳。
 * §4.2-582 / §4.2-588 / §4.2-589：文档≥2026-10-13 起删掉「少做了」强制字样；
 *   只认错误完成标准/刀心偏置 + 已吸纳；深锚只认吸纳区；表层禁「未贴行号」类。
 * §4.2-590：文档≥2026-10-13q 起，吸纳区「少做了/少想了」须**同行**深锚；
 *   禁止区级一词放行全篇；禁止「扩了方案正文」冒充已升闸。
 * §4.2-591：文档≥2026-10-13r 起「真吸纳」：已吸纳的 §号须在标准规范、
 *   点名闸须在 scripts、§号须在 ship-spec-lock；禁止同质「错误完成标准」句≥3 条。
 * 闸不理解语义：只认字样与仓内落点，不审对口是否完美（§4.3）。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

const REPO = path.join(__dirname, '..', '..');

function needsReviewAbsorb(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'ao';
}

/** 写方案漏步 + 已吸纳口径（§4.2-536） */
function needsAbsorbStep(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'ax';
}

/** §4.2-582 起：吸纳区必须有深漏因词（文档≥2026-10-13） */
function needsDeepLeak(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  return day >= '2026-10-13';
}

/** §4.2-588：深锚只认吸纳区，禁止全文旧深锚放行本轮窄读（文档≥2026-10-13m） */
function needsZoneOnlyDeep(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-13') return true;
  return day === '2026-10-13' && letter >= 'm';
}

/** §4.2-590：少做了/少想了须同行深锚（文档≥2026-10-13q） */
function needsPerBulletDeep(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-13') return true;
  return day === '2026-10-13' && letter >= 'q';
}

/** §4.2-591：真吸纳仓内落点 + 禁同质深句（文档≥2026-10-13r） */
function needsTrueAbsorb(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-13') return true;
  return day === '2026-10-13' && letter >= 'r';
}

function readRepo(rel) {
  const abs = path.join(REPO, rel);
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch (e) {
    return '';
  }
}

let _scriptsHay = '';
function scriptsHaystack() {
  if (_scriptsHay) return _scriptsHay;
  const parts = [readRepo('scripts/tenonrail-plan-gate.cjs')];
  const libDir = path.join(REPO, 'scripts', 'lib');
  try {
    fs.readdirSync(libDir).forEach(function (n) {
      // 假闸名只出现在字符串里，配不上 function / .name( ，可以扫本文件
      if (/\.cjs$/.test(n)) parts.push(readRepo(path.join('scripts', 'lib', n)));
    });
  } catch (e) {
    /* ignore */
  }
  _scriptsHay = parts.join('\n');
  return _scriptsHay;
}

function gateExistsInScripts(name) {
  const hay = scriptsHaystack();
  return (
    new RegExp('function\\s+' + name + '\\b').test(hay) ||
    new RegExp('\\.' + name + '\\s*\\(').test(hay) ||
    new RegExp(name + '\\s*:\\s*function').test(hay)
  );
}

function checkTrueAbsorbLanded(zone, fails, standard) {
  const std = standard === undefined ? readRepo('docs/鲁班锁-实施方案标准规范.md') : standard;
  const ship = readRepo('regression/local/ship-spec-lock.cjs');
  const scripts = scriptsHaystack();
  const claimedSecs = {};
  const secRe = /已吸纳[^§\n]{0,24}§4\.2-(\d{3})|规范[：:]已吸纳\s*§4\.2-(\d{3})|写回规范\s*§4\.2-(\d{3})/g;
  let m;
  while ((m = secRe.exec(zone))) {
    const n = m[1] || m[2] || m[3];
    if (n) claimedSecs[n] = 1;
  }
  Object.keys(claimedSecs).forEach(function (n) {
    const hitStd = new RegExp('§4\\.2-' + n + '|\\|\\s*' + n + '\\s*\\|').test(std);
    if (!hitStd) {
      fails.push(
        '「已吸纳 §4.2-' + n + '」但标准规范无该号（规范 §4.2-591）；禁止只写已吸纳'
      );
    }
    if (!new RegExp('§4\\.2-' + n).test(ship)) {
      fails.push(
        '「已吸纳 §4.2-' + n + '」但 ship-spec-lock 无该号样本（规范 §4.2-591）；真吸纳须进病毒库'
      );
    }
  });
  const gateRe = /闸[：:](?:已吸纳\s*)?`?(check[A-Z][A-Za-z]+|ship-spec)`?/g;
  const claimedGates = {};
  while ((m = gateRe.exec(zone))) {
    claimedGates[m[1]] = 1;
  }
  Object.keys(claimedGates).forEach(function (g) {
    if (g === 'ship-spec') {
      if (!/ship-spec-lock/.test(ship) && !/ship-spec/.test(scripts)) {
        fails.push('「闸：已吸纳 ship-spec」但仓内无 ship-spec 落点（规范 §4.2-591）');
      }
      return;
    }
    if (!gateExistsInScripts(g)) {
      fails.push(
        '「闸：已吸纳 `' + g + '`」但 scripts 无该函数名（规范 §4.2-591）；禁止只写已吸纳'
      );
    }
  });
}

function checkAntiCloneDeep(zone, fails) {
  const re = /错误完成标准[：:]([^；\n]{12,100})/g;
  const counts = {};
  let m;
  while ((m = re.exec(zone))) {
    const key = m[1].replace(/\s+/g, ' ').trim();
    counts[key] = (counts[key] || 0) + 1;
  }
  Object.keys(counts).forEach(function (k) {
    if (counts[k] >= 3) {
      fails.push(
        '错误完成标准同质句≥3（规范 §4.2-591）；禁止模板粘贴冒充对口深漏因'
      );
    }
  });
}

function hitsReview(src) {
  return /主人贴|人贴|主人审|人审|审核意见|开刀前补|为何还能被挑|吸纳：|现网缺口补证|主人反馈/.test(src);
}

const DEEP_LEAK = /证据闭合|完成标准|闸绿|行号能点到|刀心偏置|错误完成标准|根因类/;
const SURFACE_LEAK =
  /少做了贴原文|少打开某行|各少打开|各少一步|未贴行号|少贴行号|缺现网行号|未贴两端|未给现网行号|各写未贴/;

function absorbZone(src, ver) {
  const log = extractSection(src, /变更日志/) || '';
  const argue = extractSection(src, /论证/) || '';
  const gap = extractSection(src, /现网缺口补证|漏因总表/) || '';
  // §4.2-588：深锚区不加文首 2500，避免无关节「错误完成标准」放行本轮窄读
  if (needsZoneOnlyDeep(ver)) {
    return log + '\n' + argue + '\n' + gap;
  }
  return log + '\n' + argue + '\n' + gap + '\n' + src.slice(0, 2500);
}

function checkReviewAbsorb(md) {
  return verifyReviewWithSpec(md);
}

function verifyReviewWithSpec(md, standard) {
  const fails = [];
  if (!needsReviewAbsorb(planDocVer(md))) return fails;
  const src = String(md || '');
  if (!hitsReview(src)) return fails;

  const ver = planDocVer(md);
  const zone = absorbZone(src, ver);

  if (!/为何漏|为何还能被挑|漏因：/.test(zone)) {
    fails.push('人审/吸纳须写「为何漏」或「为何还能被挑」漏因类（规范 §4.2-527）');
  }
  if (!/§4\.2-\d{3}|规范 §4\.2/.test(zone)) {
    fails.push('人审吸纳须写回规范 §4.2 号（规范 §4.2-527）');
  }
  if (!/check[A-Z][A-Za-z]+|ship-spec|闸 `/.test(zone) && !/闸：`/.test(zone)) {
    fails.push('人审吸纳须点名闸函数或 ship-spec（规范 §4.2-527）');
  }
  const oralZone = zone
    .replace(/禁止只口头认|不准只口头认|不得只口头认/g, '')
    .replace(/禁止下轮再补闸|禁止以后补闸|不准下轮再补闸/g, '');
  if (/只口头认|口头认了|下轮再补闸|以后补闸/.test(oralZone)) {
    fails.push('禁止人审只口头认或不补闸（规范 §4.2-527）');
  }
  if (needsAbsorbStep(ver)) {
    // §4.2-589：≥2026-10-13 删掉「少做了」强制字样（窄读完成标准）；旧文档仍认 536
    if (!needsDeepLeak(ver) && !/少做了|少想了|写方案时/.test(zone)) {
      fails.push('吸纳须写「写方案时少做了/少想了哪一步」（规范 §4.2-536；旧文档）');
    }
    if (!/已吸纳/.test(zone)) {
      fails.push('吸纳须写规范/闸「已吸纳」（规范 §4.2-536/589）');
    }
  }
  // §4.2-582 / §4.2-588 / §4.2-589：深锚须在吸纳区；禁止全文旧词放行；禁止只靠「少做了」
  const deepHay = needsZoneOnlyDeep(ver) ? zone : zone + '\n' + src;
  if (needsDeepLeak(ver) && !DEEP_LEAK.test(deepHay)) {
    fails.push(
      '吸纳须点名错误完成标准或刀心偏置（规范 §4.2-582/588/589）；禁止「少做了」字样当漏因根因'
    );
  }
  if (/现网缺口补证/.test(src) && !DEEP_LEAK.test(deepHay)) {
    fails.push(
      '现网缺口补证漏因须点名错误完成标准（闸绿/行号能点到当成现网已对齐）或刀心偏置（规范 §4.2-582）'
    );
  }
  if (SURFACE_LEAK.test(zone) && !DEEP_LEAK.test(zone)) {
    fails.push(
      '吸纳漏因禁止只写表层「少做了贴原文/未贴行号」；须同段点名错误完成标准或刀心偏置（规范 §4.2-582/588）'
    );
  }
  // §4.2-590：区级一词放行 → 逐条同行深锚
  if (needsPerBulletDeep(ver)) {
    const narrowLines = String(zone)
      .split(/\r?\n/)
      .filter(function (ln) {
        return /少做了|少想了/.test(ln) && ln.trim().length > 8;
      });
    narrowLines.forEach(function (ln) {
      if (!DEEP_LEAK.test(ln)) {
        fails.push(
          '吸纳区「少做了/少想了」须同行错误完成标准或刀心偏置（规范 §4.2-590）；禁止区级一词放行全篇'
        );
      }
    });
  }
  if (needsTrueAbsorb(ver)) {
    checkTrueAbsorbLanded(zone, fails, standard);
    checkAntiCloneDeep(zone, fails);
  }
  checkSwapChain(md, fails);
  checkLeakClassWide(md, fails);
  return fails;
}

function needsSwapChain(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-17') return true;
  return day === '2026-10-17' && letter >= 'q';
}

function outsideAbsorb(md) {
  let rest = String(md || '');
  [/变更日志/, /论证/, /漏因总表/, /现网缺口补证/, /漏因类/].forEach(function (re) {
    const sec = extractSection(rest, re) || '';
    if (sec) rest = rest.replace(sec, '\n');
  });
  return rest;
}

function checkSwapChain(md, fails) {
  if (!needsSwapChain(planDocVer(md))) return;
  const zone = (absorbZone(md, planDocVer(md)) || '') + '\n' + (extractSection(md, /漏因类/) || '');
  if (!/错误完成标准[：:]/.test(zone)) return;
  const outside = outsideAbsorb(md);
  const re = /错误完成标准[：:]([^。\n]{8,180})/g;
  let m;
  let seen = 0;
  while ((m = re.exec(zone))) {
    seen += 1;
    const sent = m[1];
    const chain = /换链：`([^`]{4,24})`/.exec(sent);
    if (!chain) {
      fails.push('错误完成标准没有换链名词（规范 §4.2-644）');
      continue;
    }
    if (/(?:scripts|docs|regression|content|api|includes|mobile)\/|\.cjs|\.md\b|\.php\b/.test(sent)) {
      fails.push('错误完成标准夹了本方案路径（规范 §4.2-644）');
    }
    if (outside.indexOf(chain[1]) >= 0) {
      fails.push('换链名词在方案正文里还有（规范 §4.2-644）');
    }
  }
  if (!seen) fails.push('错误完成标准没有换链名词（规范 §4.2-644）');
}

/** §4.2-652：类格本身不得夹本方案词；不挂「主人审」也拦；禁止类格窄+换链装饰并存 */
function needsLeakClassWide(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-18') return true;
  return day === '2026-10-18' && letter >= 'k';
}

// 类格禁词：路径/扩展名/方案节名/探针字段/产品符号。本轮实例行不扫。
const LEAK_CLASS_SCHEME =
  /(?:scripts|docs|regression|content|api|includes|mobile)\/|\.cjs\b|\.js\b|\.md\b|\.php\b|开刀清单|精确实现|产品清单|逻辑链|自测回归|实现细节|活路|验收表|函数推演|闸面登记|各刀风险|分刀|现网零件|authMs|prepMs|persist|accept\(|extra\.|playback_url|resolveTrackUrl|_cutPending|tid-mis|signedUrlStillFresh|lastAuth|tabHome|flush-nat-miss/;

function needsLeakClassShape(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-20') return true;
  return day === '2026-10-20' && letter >= 'e';
}

const LEAK_CLASS_NARROW_SHAPE =
  /第[0-9一二三四五六七八九十]+参|[三四五六七八九十0-9]+句|透明度|字号|宽度|旗标|没开/;

function checkLeakClassWide(md, failsOpt) {
  const fails = failsOpt || [];
  if (!needsLeakClassWide(planDocVer(md))) return fails;
  const src = String(md || '');
  const lines = src.split(/\r?\n/);
  const shapeOn = needsLeakClassShape(planDocVer(md));
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (!/^\s*漏因类[：:]/.test(ln)) continue;
    if (LEAK_CLASS_SCHEME.test(ln)) {
      fails.push('漏因类夹了本方案词（规范 §4.2-652）；类格只许换链，本方案词只进本轮实例');
    }
    if (shapeOn && LEAK_CLASS_NARROW_SHAPE.test(ln)) {
      fails.push('漏因类写了这一次的参数序号、个数、这一种量或结束态（规范 §4.2-681）；这些只许写在本轮实例');
    }
    // 窄宽并存：类格自己又写换链装饰、同时又夹方案词（上一分支已红）；另拦「类格后紧跟换链句却类格仍窄」由上一分支覆盖。
    // 再拦：同一条目块内「漏因类」窄（已红）与「错误完成标准：换链」并存 —— 若类格已宽则不红。
  }
  return fails;
}

function selfCheck() {
  // 只注入两条规则的可用性，闸函数和在册反例仍从实际代码核对。
  const checkReviewAbsorb = md=>verifyReviewWithSpec(md,'§4.2-590\n§4.2-644');
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const bare = [
    '文档版本：2026-10-09ao',
    '## 变更日志',
    '- 人贴审核。吸纳：改了方案。',
  ].join('\n');
  pass('无漏因红', checkReviewAbsorb(bare).some(function (f) { return /为何漏|漏因/.test(f); }));
  pass('无规范号红', checkReviewAbsorb(bare).some(function (f) { return /§4\.2/.test(f); }));

  const full = [
    '文档版本：2026-10-09ao',
    '## 变更日志',
    '- 人贴审核。吸纳：…。为何漏：只开半截。写回规范 §4.2-527。闸：`checkReviewAbsorb`。禁止只口头认。',
    '## 论证',
    '为何还能被挑：…。',
  ].join('\n');
  pass('全齐绿', checkReviewAbsorb(full).length === 0);
  pass(
    '裸口头认红',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-09ao',
        '## 变更日志',
        '- 人贴审核。吸纳：改了。为何漏：x。写回规范 §4.2-527。闸：`checkReviewAbsorb`。只口头认了。',
      ].join('\n')
    ).some(function (f) {
      return /口头认/.test(f);
    })
  );
  pass('旧文档不追溯', checkReviewAbsorb('文档版本：2026-10-09an\n人贴审核\n').length === 0);
  const noStep = [
    '文档版本：2026-10-09ax',
    '## 变更日志',
    '- 主人贴审核。吸纳：改了。为何漏：只开半截。写回规范 §4.2-536。闸：`checkReviewAbsorb`。禁止只口头认。',
  ].join('\n');
  pass(
    '无写方案漏步红',
    checkReviewAbsorb(noStep).some(function (f) {
      return /少做了|少想了|写方案时/.test(f);
    })
  );
  const withStep = [
    '文档版本：2026-10-09ax',
    '## 变更日志',
    '- 主人贴审核。吸纳：…。写方案时少做了：建闸后未勾本刀闸清单。为何漏：清单未跟新闸同行。规范：已吸纳 §4.2-536。闸：已吸纳 `checkReviewAbsorb`。禁止只口头认。',
  ].join('\n');
  pass('写方案漏步+已吸纳绿', checkReviewAbsorb(withStep).length === 0);
  const gapOnly = '文档版本：2026-10-12e\n## 现网缺口补证\n只补了行号。\n';
  pass(
    '缺口补证无漏因红',
    checkReviewAbsorb(gapOnly).some(function (f) {
      return /为何漏|漏因/.test(f);
    })
  );
  const gapFull = [
    '文档版本：2026-10-12e',
    '## 现网缺口补证',
    '写方案时少做了：停在行号能点到。为何漏：闸只认审核意见等词，缺口补证没进触发。规范：已吸纳 §4.2-569。闸：已吸纳 `checkReviewAbsorb`。禁止只口头认。',
  ].join('\n');
  pass('缺口补证写齐绿', checkReviewAbsorb(gapFull).length === 0);
  pass(
    '缺口补证表层漏因红',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13',
        '## 现网缺口补证',
        '写方案时少做了：贴原文。为何漏：少打开。规范：已吸纳 §4.2-569。闸：已吸纳 checkCiteFull。禁止只口头认。',
      ].join('\n')
    ).some(function (f) {
      return /错误完成标准|§4\.2-582|窄读/.test(f);
    })
  );
  pass(
    '缺口补证深漏因绿',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13',
        '## 现网缺口补证',
        '写方案时少想了：完成标准错了，行号能点到当成现网已对齐。为何漏：证据闭合用闸绿。规范：已吸纳 §4.2-582。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
      ].join('\n')
    ).length === 0
  );
  pass(
    '少做了贴原文无深锚红',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13',
        '## 变更日志',
        '- 主人反馈。写方案时少做了贴原文。为何漏：各少打开。规范：已吸纳 §4.2-536。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
      ].join('\n')
    ).some(function (f) {
      return /少做了贴原文|§4\.2-582|窄读/.test(f);
    })
  );
  pass(
    '588 无关节深锚不放行',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13m',
        '## 实现细节',
        '错误完成标准：这是无关节。',
        '## 变更日志',
        '- 主人反馈。写方案时少做了：未贴行号。为何漏：各少一步。规范：已吸纳 §4.2-536。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
      ].join('\n')
    ).some(function (f) {
      return /窄读|未贴行号|错误完成标准|§4\.2-588/.test(f);
    })
  );
  pass(
    '588 漏因总表深锚可绿',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13m',
        '## 漏因总表',
        '| # | 错误完成标准：覆盖差已落分刀当成锚齐 | §4.2-588 | checkReviewAbsorb |',
        '## 变更日志',
        '- 主人反馈。写方案时少想了：见漏因总表。为何漏：证据闭合偷换。规范：已吸纳 §4.2-588。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
      ].join('\n')
    ).length === 0
  );
  pass(
    '588 吸纳区深锚绿',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13m',
        '## 变更日志',
        '- 主人反馈。写方案时少想了：错误完成标准=覆盖差已落分刀当成锚齐；刀心偏置。为何漏：证据闭合偷换。规范：已吸纳 §4.2-588。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
      ].join('\n')
    ).length === 0
  );
  pass(
    '589 无少做了字样有深锚绿',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13n',
        '## 变更日志',
        '- 主人反馈。为何漏：错误完成标准=536 逼少做了半截绿。规范：已吸纳 §4.2-589。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
      ].join('\n')
    ).length === 0
  );
  pass(
    '589 只有少做了无深锚红',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13n',
        '## 变更日志',
        '- 主人反馈。写方案时少做了：未贴行号。为何漏：各少一步。规范：已吸纳 §4.2-536。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
      ].join('\n')
    ).some(function (f) {
      return /错误完成标准|少做了|窄读|§4\.2-589/.test(f);
    })
  );
  pass(
    '590 区级深锚不放行窄条',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13q',
        '## 变更日志',
        '- 主人反馈。错误完成标准：区头一句。规范：已吸纳 §4.2-590。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
        '- 主人反馈。写方案时少做了：未贴行号。为何漏：各少一步。规范：已吸纳 §4.2-536。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
      ].join('\n')
    ).some(function (f) {
      return /§4\.2-590|同行|区级/.test(f);
    })
  );
  pass(
    '590 同行深锚绿',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13q',
        '## 变更日志',
        '- 主人反馈。错误完成标准：把区级一词当成条条已齐。写方案时少做了：第二条无深锚。为何漏：区级放行。规范：已吸纳 §4.2-590。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
      ].join('\n')
    ).length === 0
  );
  pass(
    '591 假 § 号已吸纳红',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13r',
        '## 变更日志',
        '- 主人反馈。为何漏：错误完成标准=只写已吸纳。规范：已吸纳 §4.2-999。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
      ].join('\n')
    ).some(function (f) {
      return /§4\.2-591|标准规范无该号/.test(f);
    })
  );
  pass(
    '591 假闸名已吸纳红',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13r',
        '## 变更日志',
        '- 主人反馈。为何漏：错误完成标准=只写闸名。规范：已吸纳 §4.2-590。闸：已吸纳 checkNoSuchGateEver。禁止只口头认。',
      ].join('\n')
    ).some(function (f) {
      return /§4\.2-591|scripts 无该函数名/.test(f);
    })
  );
  pass(
    '591 同质深句红',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13r',
        '## 变更日志',
        '- 主人反馈。错误完成标准：把闸认字样当成齐ABCDEF。规范：已吸纳 §4.2-590。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
        '- 主人反馈。错误完成标准：把闸认字样当成齐ABCDEF。规范：已吸纳 §4.2-590。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
        '- 主人反馈。错误完成标准：把闸认字样当成齐ABCDEF。规范：已吸纳 §4.2-590。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
      ].join('\n')
    ).some(function (f) {
      return /同质句|§4\.2-591/.test(f);
    })
  );
  pass(
    '591 真落点绿',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-13r',
        '## 变更日志',
        '- 主人反馈。为何漏：错误完成标准=把只写已吸纳当成仓内已落。规范：已吸纳 §4.2-590。闸：已吸纳 checkReviewAbsorb。禁止只口头认。',
      ].join('\n')
    ).length === 0
  );
  const anyFb = '文档版本：2026-10-12f\n主人反馈：以后都要走。只改了正文。\n';
  pass(
    '主人反馈无漏因红',
    checkReviewAbsorb(anyFb).some(function (f) {
      return /为何漏|漏因/.test(f);
    })
  );
  pass(
    'aw 不追溯 536',
    checkReviewAbsorb(
      [
        '文档版本：2026-10-09aw',
        '## 变更日志',
        '- 主人贴审核。吸纳：改了。为何漏：x。写回规范 §4.2-535。闸：`checkPlanOpenState`。禁止只口头认。',
      ].join('\n')
    ).length === 0
  );
  const swapBare = [
    '文档版本：2026-10-17q',
    '## 变更日志',
    '- 主人贴审核。为何漏：错误完成标准：把标签当成已经换过链。规范：已吸纳 §4.2-644。闸：已吸纳 checkSwapChain。',
  ].join('\n');
  pass(
    '17q 没有换链名词红',
    checkReviewAbsorb(swapBare).some(function (f) { return /没有换链名词/.test(f); })
  );
  const swapHit = [
    '文档版本：2026-10-17q',
    '## 活路',
    '菜谱火候旋钮',
    '## 变更日志',
    '- 主人贴审核。为何漏：错误完成标准：把标签当成已经换过链，换链：`菜谱火候旋钮`。规范：已吸纳 §4.2-644。闸：已吸纳 checkSwapChain。',
  ].join('\n');
  pass(
    '17q 换链名词在正文里还有红',
    checkReviewAbsorb(swapHit).some(function (f) { return /换链名词在方案正文里还有/.test(f); })
  );
  const swapOk = swapHit.replace('## 活路\n菜谱火候旋钮\n', '## 活路\n别的格子\n');
  const okFails = checkReviewAbsorb(swapOk);
  pass('17q 换链名词不在正文绿', okFails.length === 0);
  if (okFails.length) okFails.forEach(function (f) { lines.push('  swap-ok: ' + f); });
  const swapOld = swapBare.replace('文档版本：2026-10-17q', '文档版本：2026-10-17p');
  pass(
    '17p 不追溯换链',
    !checkReviewAbsorb(swapOld).some(function (f) { return /换链/.test(f); })
  );

  const narrowClass = [
    '文档版本：2026-10-18k',
    '## 漏因类',
    '漏因类：把「开刀清单已写第三文件」当成「风险/活路也已同步」。',
    '本轮实例：hydrate。',
    '错误完成标准：换链：`冷库过期料`。',
  ].join('\n');
  pass(
    '18k 类格夹方案词红（不靠主人审）',
    checkLeakClassWide(narrowClass).some(function (f) { return /§4\.2-652/.test(f); })
  );
  const wideClass = [
    '文档版本：2026-10-18k',
    '## 漏因类',
    '漏因类：把「出餐单头写了新料」当成「后厨备料表五栏也改完」。',
    '本轮实例：开刀清单/风险/活路未同步。',
    '错误完成标准：换链：`冷库过期料`。',
  ].join('\n');
  pass('18k 类格只换链绿', checkLeakClassWide(wideClass).length === 0);
  const slotClass = [
    '文档版本：2026-10-20e',
    '漏因类：把「调用时传了第三参」当成「下游正在读这个第三参」',
  ].join('\n');
  pass(
    '20e 类格参数序号红',
    checkLeakClassWide(slotClass).some(function (f) { return /§4\.2-681/.test(f); })
  );
  const slotWide = [
    '文档版本：2026-10-20e',
    '漏因类：把「调用时多传了一个值」当成「下游正在读这个值」',
  ].join('\n');
  pass('20e 类格不写序号则绿', checkLeakClassWide(slotWide).length === 0);
  const oldClass = narrowClass.replace('2026-10-18k', '2026-10-18j');
  pass('18j 不追溯类格宽', checkLeakClassWide(oldClass).length === 0);
  // 无主人审触发时 checkReviewAbsorb 早退，但 checkLeakClassWide 仍须红
  pass(
    '18k 无主人审也拦类格窄',
    checkLeakClassWide(narrowClass).length > 0 && checkReviewAbsorb(narrowClass).length === 0
  );

  return { ok: ok, lines: lines };
}

module.exports = {
  needsReviewAbsorb: needsReviewAbsorb,
  needsAbsorbStep: needsAbsorbStep,
  needsDeepLeak: needsDeepLeak,
  needsZoneOnlyDeep: needsZoneOnlyDeep,
  needsPerBulletDeep: needsPerBulletDeep,
  needsTrueAbsorb: needsTrueAbsorb,
  needsLeakClassWide: needsLeakClassWide,
  checkReviewAbsorb: checkReviewAbsorb,
  checkSwapChain: checkSwapChain,
  checkLeakClassWide: checkLeakClassWide,
  selfCheck: selfCheck,
};
