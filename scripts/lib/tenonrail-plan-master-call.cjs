'use strict';

/**
 * 称呼用户一律「主人」（规范 §4.2-532 · 文档≥2026-10-09as）。
 * 漏因：规则里「人」指用户与日常汉语混用 → 方案/对话口径漂移。
 * 闸仍不理解语义（§4.3）：只拦称呼字面。
 * 匹配须 (?<!主)，避免「主人写」被当成「人写」。
 */

const { planDocVer } = require('./tenonrail-impl-audit.cjs');

function needsMasterCall(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'as';
}

/** 指用户的旧称呼（长词优先；均带 (?<!主)） */
const FORBID = [
  [/(?<!主)人确认换锁/g, '主人确认换锁'],
  [/(?<!主)人原句点名撤销/g, '主人原句点名撤销'],
  [/(?<!主)人看见的行为仍由/g, '主人看见的行为仍由'],
  [/(?<!主)人写开工/g, '主人写开工'],
  [/(?<!主)人写开(?!刀)/g, '主人写开'],
  [/(?<!主)人写[「"]/g, '主人写「'],
  [/(?<!主)人原句/g, '主人原句'],
  [/(?<!主)人点名/g, '主人点名'],
  [/(?<!主)人点头/g, '主人点头'],
  [/(?<!主)回人/g, '回主人'],
  [/(?<!主)等人写/g, '等主人写'],
  [/(?<!主)等人/g, '等主人'],
  [/(?<!主)人审/g, '主人审'],
  [/(?<!主)人贴/g, '主人贴'],
  [/(?<!主)人确认/g, '主人确认'],
  [/(?<!主)人看见/g, '主人看见'],
  [/(?<!主)人要的/g, '主人要的'],
  [/(?<!主)人目标/g, '主人目标'],
  [/\| 人原句 \|/g, '| 主人原句 |']
];

function checkMasterCall(md) {
  const fails = [];
  if (!needsMasterCall(planDocVer(md))) return fails;
  const src = String(md || '');
  FORBID.forEach(function (row) {
    const re = row[0];
    const want = row[1];
    re.lastIndex = 0;
    if (re.test(src)) {
      fails.push(
        '称呼用户须用「主人」，禁止旧称呼 → 改为「' + want + '」（规范 §4.2-532）'
      );
    }
  });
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
  pass(
    '旧版不追溯',
    checkMasterCall('文档版本：2026-10-09ar\n人写开\n人原句\n').length === 0
  );
  pass(
    'as 人写开红',
    checkMasterCall('文档版本：2026-10-09as\n状态：已开刀。人写开。\n').some(function (f) {
      return /§4\.2-532/.test(f);
    })
  );
  pass(
    'as 主人写开绿',
    checkMasterCall('文档版本：2026-10-09as\n状态：已开刀。主人写开。\n主人原句\n').length === 0
  );
  pass(
    'as 人原句红',
    checkMasterCall('文档版本：2026-10-09as\n| 人原句 | x |\n').some(function (f) {
      return /§4\.2-532/.test(f);
    })
  );
  return { ok: ok, lines: lines };
}

module.exports = {
  needsMasterCall: needsMasterCall,
  checkMasterCall: checkMasterCall,
  selfCheck: selfCheck
};
