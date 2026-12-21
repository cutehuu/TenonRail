'use strict';

/**
 * 论证闭环（规范 §4.2-525 · 文档≥2026-10-09ad）。
 * 「闭环：」是完整一环：人目标 → 每一中间赋值（文件:行号）→ 人看见的结果。
 * 禁止半截：只证接线、缺中间环、或无人目标/无结果。
 * 闸不理解语义：只认节名、环数、路径行号形态、结果箭头。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsArgueLoop(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'ad';
}

function checkArgueLoop(md) {
  const fails = [];
  if (!needsArgueLoop(planDocVer(md))) return fails;
  const argue = extractSection(md, /论证/) || '';
  if (!argue) {
    fails.push('论证节缺失，无法闭环（规范 §4.2-525）');
    return fails;
  }
  if (!/闭环：/.test(argue)) {
    fails.push('论证必须写「闭环：」从头到尾每一环（规范 §4.2-525）');
    return fails;
  }
  const i = argue.indexOf('闭环：');
  const zone = argue.slice(i, i + 2000);
  const rings = zone.match(/(?:^|\n)\s*(?:\d+[\.、]|环\s*\d+)/g) || [];
  const paths = zone.match(/(?:content|api|includes|mobile|regression|scripts)\/[\w./-]+\.(?:js|cjs|php|java|json|css):\d+/g) || [];
  const hasOutcome = /(?:^|\n)\s*→/.test(zone) || /(主人|人)看见|现象消失|变短|变少|不再/.test(zone);
  if (rings.length < 3) {
    fails.push('闭环：至少三环编号，禁止半截论证（规范 §4.2-525）');
  }
  if (paths.length < 3) {
    fails.push('闭环：至少三处文件:行号，禁止半截论证（规范 §4.2-525）');
  }
  if (!/(主人|人)目标/.test(zone)) {
    fails.push('闭环：须点名主人目标（规范 §4.2-525 / §4.2-532）');
  }
  if (!hasOutcome) {
    fails.push('闭环：须写到主人看见的结果（→ 或现象句），禁止停在接线（规范 §4.2-525 / §4.2-532）');
  }
  if (/只证接线|过滤函数已接线|已接\s*$/.test(zone) && !hasOutcome) {
    fails.push('闭环：禁止只证接线（规范 §4.2-525）');
  }
  // §4.2-584：维修/排障论证须钉窗内层字段，并写改完该字段怎么变（防刀心偏置）
  const ver = planDocVer(md);
  const day = String(ver || '').slice(0, 10);
  const letter = String(ver || '').slice(10) || '';
  const needIron = day > '2026-10-13' || (day === '2026-10-13' && letter >= 'b');
  if (needIron && /维修|排障|卡顿|声延|字幕漂/.test(md)) {
    const iron = /aheadHit|authMs|seekHit|cutPMs|tid-mis|plugTid|armMeta|engHas/;
    if (!iron.test(argue)) {
      fails.push('维修论证须点名窗内层字段（aheadHit/authMs/seekHit 等）（规范 §4.2-584）');
    }
    if (!/改完.{0,40}(变|消|降|升|为 0|为0|>0|<)/.test(argue) && !/消得掉|会变|应变为|改完该字段/.test(argue)) {
      fails.push('维修论证须写改完后层字段怎么变（禁止只证接线字样）（规范 §4.2-584）');
    }
  }
  return fails;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const half = [
    '文档版本：2026-10-09ad',
    '## 论证',
    '可修。过滤函数已接线。'
  ].join('\n');
  pass('无闭环红', checkArgueLoop(half).length >= 1);
  const halfRings = [
    '文档版本：2026-10-09ad',
    '## 论证',
    '闭环：人目标发版变短。',
    '1. regression/run.cjs:302 贴标签',
    '2. 有键',
    '→ 变短。'
  ].join('\n');
  pass('缺路径红', checkArgueLoop(halfRings).length >= 1);
  const full = [
    '文档版本：2026-10-09ad',
    '## 论证',
    '可修。',
    '闭环：人目标发版变短。',
    '1. regression/run.cjs:302 贴标签',
    '2. regression/suite-labels.json:1 有键',
    '3. regression/lib/suite-select.cjs:27 过滤留下相关套',
    '→ 套件数变少。'
  ].join('\n');
  pass('有闭环绿', checkArgueLoop(full).length === 0);
  pass('旧文档不追溯', checkArgueLoop('文档版本：2026-10-09ac\n## 论证\n可修。\n').length === 0);
  return { ok: ok, lines: lines };
}

module.exports = {
  needsArgueLoop: needsArgueLoop,
  checkArgueLoop: checkArgueLoop,
  selfCheck: selfCheck
};
