'use strict';

/**
 * 鲁班锁 · 写方案加速 · 写作期静态 lint（docs/鲁班锁-写方案加速实施方案.md 刀 B）
 *
 * 全部告警都在写作期能算：不必翻「已开刀」，也不必等 --check 把整份方案跑一遍。
 * 项数以代码为准（①…⑧）：2026-10-19a 起新增 ⑦ 承袭四问与撤据对账、⑧ 判据读数源与可达。
 * 判据一律转调现成的那扇门（chain / l2 / harden / premod / audit-std / lock-registry），
 * 本文件不写第二份判定；唯一的自有判据是 ⑥「非 SQL 刀误触 §4.2-129/130」——
 * 现网闸只有版本门，没有「本刀根本不碰 SQL」这一维，补在告警面而不是闸面。
 */

const fs = require('fs');
const path = require('path');

/** 版本门：早于这天的现存方案一律不追溯（规范 §4.2-635） */
const DRAFT_LINT_FROM = '2026-10-16';

function readRel(root, rel) {
  const abs = path.join(root, String(rel || '').replace(/\//g, path.sep));
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return '';
  return fs.readFileSync(abs, 'utf8');
}

/** 与 tenonrail-plan-gate.cjs:304 同形的取节法（闸面那份不导出，此处按同一层级规则取节） */
function extractSection(md, titleRe) {
  /* 标准化：节提取收拢到 tenonrail-plan-section.sectionBody（不含标题行），不再自带副本 */
  return require('./tenonrail-plan-section.cjs').sectionBody(md, titleRe);
}

function planDocVer(md) {
  return (String(md || '').match(/文档版本：([0-9]{4}-[0-9]{2}-[0-9]{2}[a-z]{0,3})/) || [])[1] || '';
}

function suitePaths(md) {
  return require('./tenonrail-plan-l2.cjs').suitePathsFromSelfTest(md) || [];
}

/** ⑥ 触发词出现在被扫节、但本刀逻辑链里一个 SQL/PHP 文件都没有 = 误触 */
function sqlTriggerWarn(md) {
  const chainSec = extractSection(md, /逻辑链/) || '';
  const claim = (extractSection(md, /已拍板/) || '') + chainSec + (extractSection(md, /实现细节/) || '');
  const hit = (claim.match(/对照作者|同一写路|复\s*用/g) || [])[0];
  if (!hit) return '';
  if (/\.(?:php|sql)\b/i.test(chainSec) || /SELECT/i.test(chainSec)) return '';
  return '⑥ 被扫节出现触发词「' + hit + '」但本刀逻辑链不含 SQL/PHP 文件：'
    + '§4.2-129/130 会按对照邻居写路索要 duration/yp/ypf/get-fail（本刀无关）。'
    + '把这词挪出 已拍板/逻辑链/实现细节（如写进术语词典），或按 129 补齐列名。';
}

function runLintDraft(root, mdPath) {
  const warnings = [];
  const abs = path.isAbsolute(mdPath) ? mdPath : path.join(root, String(mdPath).replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) {
    return { ok: false, skipped: true, warnings: ['方案读不到：' + mdPath + '（本项跳过，不算红）'] };
  }
  const md = fs.readFileSync(abs, 'utf8');
  const ver = planDocVer(md);
  if (!(String(ver).slice(0, 10) >= DRAFT_LINT_FROM)) {
    return { ok: true, notRetro: true, version: ver, warnings: [] };
  }

  // ① 逻辑链必改须进自测回归与点名套件；实现审计逐环；已知漏类逐条
  try {
    require('./tenonrail-plan-harden.cjs').checkHarden(md).forEach(function (f) {
      warnings.push('① ' + f);
    });
  } catch (eH) {
    warnings.push('① harden 判据取不到（' + eH.message + '），本项跳过');
  }

  // ② 方案里的 !/x/ 须逐字进点名的 regression/local 套件（§4.2-502 同款）
  // 只取 502 那一条：premod 的 §4.2-237 旧清单在 ≥2026-10-16 的方案上已由 --check 让位给
  // checkPlanLeakOnly，lint 把它们当告警报＝和绿着的 --check 打架，等于架空权威。
  try {
    require('./tenonrail-plan-premod.cjs').checkPreMod(md, ver).forEach(function (f) {
      if (/§4\.2-502/.test(f)) warnings.push('② ' + f);
    });
  } catch (eP) {
    warnings.push('② premod 判据取不到（' + eP.message + '），本项跳过');
  }

  // ③ 已开刀态的 SHA 角色：预修改后 SHA 非占位、≠ 开刀 commit（转调 audit-std）
  const opened = require('./tenonrail-plan-l2.cjs').statusIsOpened(md);
  try {
    require('./tenonrail-plan-audit-std.cjs').checkPlanAuditStd(md).forEach(function (f) {
      if (opened && /SHA/.test(f)) warnings.push('③ ' + f);
    });
  } catch (eS) {
    warnings.push('③ audit-std 判据取不到（' + eS.message + '），本项跳过');
  }

  // ④ 套件 L2 强度：真产品体反锁 <2 条（analyzeSuiteL2 的 survives-escaping 口径）
  const suites = suitePaths(md);
  let suiteBody = '';
  suites.forEach(function (rel) {
    const body = readRel(root, rel);
    if (!body) warnings.push('④ 点名套件读不到：' + rel + '（本项跳过，不误判红）');
    else suiteBody += body + '\n';
  });
  if (suiteBody) {
    const r = require('./tenonrail-plan-l2.cjs').analyzeSuiteL2(suiteBody);
    if ((r.realStrongForbid || 0) < 2) {
      warnings.push('④ 套件 realStrongForbid=' + (r.realStrongForbid || 0)
        + ' <2：中文标记/裸标识符的 !/ 恒绿不算，须写能对产品体回退真实违反的正则（§4.2-496）');
    }
  }

  // ⑤ 两份清单的可解析性（转调 tenonrail-lock-registry，别写第二份）
  try {
    const health = require('./tenonrail-lock-registry.cjs').listParseHealth(md);
    (health.formatFails || []).forEach(function (f) {
      warnings.push('⑤ ' + f);
    });
  } catch (eL) {
    warnings.push('⑤ lock-registry 判据取不到（' + eL.message + '），本项跳过');
  }

  // ⑦ 承袭复核：四问有没有答、撤的条目有没有留据（转调 tenonrail-claim-verify，不写第二份判据）
  try {
    const CV = require('./tenonrail-claim-verify.cjs');
    if (/承袭表|考卷甲组|考卷乙组/.test(md) && !CV.fourAsked(md)) {
      warnings.push('⑦ 稿面引用承袭表／考卷，却没写「四问：已逐条」这一行（§4.2-661）：'
        + '逐条答 时序／读数源／可达／反向验收，答案落 §开工前查漏，声明落文首或 §分刀 引言。');
    }
    const w = CV.withdrawGap(md, root);
    if (w.档 === '撤案无据') {
      warnings.push('⑦ 撤 ' + w.撤数 + ' 条只留 ' + w.据数 + ' 条撤据（缺 ' + (w.缺号.join('、') || '派生单行') + '）（§4.2-660）：'
        + '撤一条要在点名套件里留一条真读现网的撤据断言，并在 §缺口派生单 登记。');
    }
  } catch (eC) {
    warnings.push('⑦ 承袭复核判据取不到（' + eC.message + '），本项跳过');
  }

  // ⑧ 判据读数源与可达：取数面住 tenonrail-claim-verify（与 --check 的硬拦同源，这里只提前告警）
  try {
    const CV = require('./tenonrail-claim-verify.cjs');
    CV.scanPlanForStateFields(md).forEach(function (p) {
      const o = CV.stateOwner(root, p.文件, p.字段);
      if (o.档 === '判据读数源缺席') {
        warnings.push('⑧ ' + p.文件 + ' 读 st.' + p.字段 + '，但被调插件方法不回这个字段；实际供方：'
          + ((o.实际供方 || [])[0] || {}).件 + '（§4.2-657）');
      } else if (o.档 === '判据缺席') {
        warnings.push('⑧ ' + p.文件 + ' 的 st.' + p.字段 + ' 找不到供方（' + o.原因 + '），别当已核（§4.2-657）');
      }
    });
    CV.scanPlanForFloodClaims(md, root).forEach(function (p) {
      warnings.push('⑧ 该行以「' + p.reason + '」为毛病依据，但现网台账里它零条＝只能写「待证」，不得进 §精确实现（§4.2-658）');
    });
  } catch (eD) {
    warnings.push('⑧ 读数源判据取不到（' + eD.message + '），本项跳过');
  }

  const sqlWarn = sqlTriggerWarn(md);
  if (sqlWarn) warnings.push(sqlWarn);

  return { ok: warnings.length === 0, version: ver, warnings: warnings, suites: suites };
}

module.exports = {
  DRAFT_LINT_FROM: DRAFT_LINT_FROM,
  runLintDraft: runLintDraft,
};
