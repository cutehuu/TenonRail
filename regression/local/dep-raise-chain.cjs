'use strict';

/**
 * dep-raise-chain · 依赖基线「抬顶记账」与「闸面硬线」同笔闸
 *
 * 存在的理由（2026-11-17 两笔真账）：
 *   B-07 把跨域边记账 1474→1477、B-09 记账 1477→1482，两笔都写进了
 *   dep-baseline.json 的 raiseLog，却都没同笔抬 ship-spec-lock 的 K40-S3 硬线（停在 1476）。
 *   结果：硬线恒红 6 条，且从留言看谁都以为「红是别的原因」，一直没人认领。
 *   当时的补救只是往判据文案里写一句「硬线与 raiseLog 必须同笔抬」——
 *   **写在文案里的规矩不是规矩**，下一笔还会漏。
 *
 * 本闸把这件事变成可判的等式。三个数必须对得上：
 *   ① 账本末笔：raiseLog 里最后一笔声明该键的记录（`keys[k]` 或 `to[k]`）
 *   ② 闸面硬线：ship-spec-lock 里 `K40_DEP.<key> <= <数字>`
 *   ③ 基线现值：dep-baseline.json 的 <key>
 * 不变量：
 *   - 有硬线的键：**硬线 === 账本末笔**（差一格就红：抬了线没记账 / 记了账没抬线，两种都拦）
 *   - 任何键：**现值 <= 账本末笔**（图涨过最后一次经批准的上限，说明有人跳过记账直接改了基线）
 *
 * 为什么不判「末笔 === 现值」：raiseLog 只记抬升，降是不记的（拆环、收域都靠降）。
 * 本日实测 sccNodes 末笔记 379、现值 207——这不是账错，正是「降不记账」的正常形状。
 * 判它会把正常形状判成红，那种闸第一次跑就会被关掉。
 *
 * 也不判「每笔 from === 上一笔 to」：同上，中间若有未记账的下降，from 必然对不上上一笔 to。
 * 本日 [23]/[24] 就是这种形状（1473→1472、1476→1474）。真值已不可复原，不去编理由。
 *
 * 用法：node scripts/tenonrail-suite-stats.cjs --only=dep-raise-chain
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

const ROOT = repoRoot();
const BASE_REL = 'regression/domains/dep-baseline.json';
const SHIP_REL = 'regression/local/ship-spec-lock.cjs';
const RUN_REL = 'regression/run.cjs';

const KEYS = ['unmappedFiles', 'crossDomainEdges', 'sccNodes', 'maxScc', 'multiWriterSymbols'];
/* 一把刀的名字至少要说得出来（现网最短的那笔也远超此数），空 knife＝没法追责 */
const KNIFE_MIN = 12;

function read(rel) {
  const abs = path.join(ROOT, rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function isNum(v) {
  return typeof v === 'number' && isFinite(v);
}

/* 一笔记录声明了哪些键、各自的值。两种形态：早期 {keys:{...}}，后期 {from,to}。 */
function declared(rec) {
  const out = { keys: [], from: {}, to: {}, shape: '' };
  if (rec && rec.keys && typeof rec.keys === 'object') {
    out.shape = 'keys';
    Object.keys(rec.keys).forEach(function (k) { out.from[k] = null; out.to[k] = rec.keys[k]; out.keys.push(k); });
    return out;
  }
  if (rec && rec.from && typeof rec.from === 'object' && rec.to && typeof rec.to === 'object') {
    out.shape = 'from-to';
    Object.keys(rec.to).forEach(function (k) { if (k in rec.from) out.keys.push(k); });
    Object.keys(rec.to).forEach(function (k) { out.to[k] = rec.to[k]; });
    Object.keys(rec.from).forEach(function (k) { out.from[k] = rec.from[k]; });
    return out;
  }
  return out;
}

/* 硬线：只认 `K40_DEP.<key> <= <数字>` 这一种形态。命中 0 条＝该键没有硬线；
   命中多条且数值不一＝同一键两处阈值，锁自己打架。 */
function parseHardLines(src) {
  const map = {};
  KEYS.forEach(function (k) {
    const re = new RegExp('K40_DEP\\.' + k + '\\s*<=\\s*(\\d+)', 'g');
    const vals = [];
    let m;
    while ((m = re.exec(src))) {
      const n = Number(m[1]);
      if (vals.indexOf(n) < 0) vals.push(n);
    }
    map[k] = vals;
  });
  return map;
}

function registered(runSrc, name) {
  return new RegExp("require\\(\\s*'\\./local/" + name + "\\.cjs'\\s*\\)").test(runSrc);
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond, detail) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name + (detail ? ' :: ' + detail : ''));
    }
  }

  const baseRaw = read(BASE_REL);
  const shipSrc = read(SHIP_REL);
  const runSrc = read(RUN_REL);

  let base = null;
  try { base = JSON.parse(baseRaw); } catch (e) { base = null; }
  pass('基线可解析', !!base, BASE_REL + (base ? '' : ' 解析失败或缺失'));
  if (!base) return { ok: false, lines: lines };

  const log = Array.isArray(base.raiseLog) ? base.raiseLog : null;
  pass('账本是数组且非空', !!log && log.length > 0, 'raiseLog 缺失或为空——账本没了，本闸无从判起');
  if (!log || !log.length) return { ok: false, lines: lines };

  /* ---- 一、账本每笔的形态与可追责性 ---- */
  const badAt = [];
  const badKnife = [];
  const badShape = [];
  const badVal = [];
  const badPair = [];
  const decs = [];

  log.forEach(function (rec, i) {
    const tag = '[' + i + '] ' + String((rec && rec.knife) || '(无 knife)').slice(0, 40);
    if (!rec || typeof rec.at !== 'string' || isNaN(Date.parse(rec.at))) badAt.push(tag + ' at=' + (rec && rec.at));
    if (!rec || typeof rec.knife !== 'string' || rec.knife.trim().length < KNIFE_MIN) badKnife.push(tag);
    const d = declared(rec);
    decs.push(d);
    if (!d.keys.length) { badShape.push(tag + '（既无 keys，也无成对的 from/to）'); return; }
    d.keys.forEach(function (k) {
      const v = d.to[k];
      if (!isNum(v)) badVal.push(tag + ' ' + k + '=' + JSON.stringify(v));
      if (d.shape === 'from-to') {
        const f = d.from[k];
        if (!isNum(f)) badPair.push(tag + ' ' + k + ' from 缺失或非数（' + JSON.stringify(f) + '）');
      }
    });
    /* 只声明本闸不认识的键，等于记了但没说清是五格里的哪一格 */
    if (d.keys.every(function (k) { return KEYS.indexOf(k) < 0; })) {
      badShape.push(tag + '（声明的键全不在五格之内：' + d.keys.join(',') + '）');
    }
  });

  pass('每笔都有可解析的 at', badAt.length === 0, badAt.slice(0, 3).join(' ; '));
  pass('每笔都说得出是哪一把刀（knife 非空且 ≥' + KNIFE_MIN + ' 字）', badKnife.length === 0, badKnife.slice(0, 3).join(' ; '));
  pass('每笔都声明了五格之内的键', badShape.length === 0, badShape.slice(0, 3).join(' ; '));
  pass('每笔声明的值都是数（不是 "1482" 这种字符串）', badVal.length === 0, badVal.slice(0, 3).join(' ; '));
  pass('每笔 from/to 成对：声明了 to 的键必须同时有 from（否则无从比对方向）', badPair.length === 0, badPair.slice(0, 3).join(' ; '));

  /* ---- 二、账本末笔：每个键最后一次被抬到多少 ---- */
  const lastTo = {};
  log.forEach(function (rec, i) {
    const d = decs[i];
    d.keys.forEach(function (k) { if (KEYS.indexOf(k) >= 0 && isNum(d.to[k])) lastTo[k] = { value: d.to[k], index: i }; });
  });
  const ledgerLine = KEYS.map(function (k) {
    return k + '=' + (lastTo[k] ? lastTo[k].value + '(第' + lastTo[k].index + '笔)' : '未记账');
  }).join('  ');
  lines.push('[OK] 账本末笔读数：' + ledgerLine);

  /* ---- 三、闸面硬线 ---- */
  const hard = parseHardLines(shipSrc);
  const hardKeys = KEYS.filter(function (k) { return hard[k].length > 0; });
  const conflict = hardKeys.filter(function (k) { return hard[k].length > 1; });
  /* 2026-11-20j：K40-S3 不再写死「不得超过 1482」，改成调 dep-ratchet.judge（带宽在 BAND 一处）。
     于是这里扫不到 K40_DEP.crossDomainEdges <= N，误报「硬线被删光」。
     口径改成「硬线 **或** 带宽」：ship-spec-lock 里确有 K40_RATCHET 判据在跑，
     且该键在 BAND 表内，就算这一格有约束——本闸要防的是「一格约束都没有、闸空转」，不是只认一种写法。 */
  const BAND = require('../../scripts/lib/dep-ratchet.cjs').BAND || {};
  const usesRatchet = /K40_RATCHET\s*&&\s*K40_RATCHET\.ok/.test(shipSrc)
    || /K40_RATCHET\.ok\s*===\s*true/.test(shipSrc);
  const coveredKeys = KEYS.filter(function (k) {
    return hard[k].length > 0 || (usesRatchet && typeof BAND[k] === 'number');
  });

  pass('有约束的格至少两处（砍到一处以下说明硬线与带宽都被删光了，本闸会空转）', coveredKeys.length >= 2,
    '当前只有：' + (coveredKeys.join(',') || '(无)') + '——K40_DEP.<key> <= <数> 与 dep-ratchet.BAND 都没了？');
  pass('同一键不得出现两个不同的硬线值', conflict.length === 0,
    conflict.map(function (k) { return k + '=' + hard[k].join('/'); }).join(' ; '));

  /* ---- 四、三方一致（本闸的全部意义） ---- */
  const missingLedger = [];
  const drift = [];
  hardKeys.forEach(function (k) {
    const h = hard[k][0];
    if (!lastTo[k]) { missingLedger.push(k + '（硬线 ' + h + ' 但账本从没记过这个键）'); return; }
    /* 硬线必须等于最后一次经批准的值。降了不回落（棘轮），所以是等式不是不等式。 */
    if (h !== lastTo[k].value) {
      drift.push(k + '：硬线 ' + h + ' ≠ 账本末笔 ' + lastTo[k].value
        + (h < lastTo[k].value ? '（记了账没抬线）' : '（抬线没有账本依据）'));
    }
  });
  pass('硬线 === 账本末笔（记账与抬线必须同笔）', drift.length === 0, drift.join(' ; '));
  pass('凡有硬线的键都必须有记账', missingLedger.length === 0, missingLedger.join(' ; '));

  /* ---- 五、现值不得越过最后一次经批准的上限 ---- */
  const over = [];
  KEYS.forEach(function (k) {
    const v = base[k];
    if (!isNum(v) || !lastTo[k]) return;
    if (v > lastTo[k].value) over.push(k + '：现值 ' + v + ' > 账本末笔 ' + lastTo[k].value);
  });
  pass('现值不超过账本末笔（跳过记账直接改基线也会在这里现形）', over.length === 0, over.join(' ; '));

  /* ---- 六、注册面：这两件都得真在跑，否则上面全是纸上作业 ---- */
  pass('本闸已注册进 run.cjs', registered(runSrc, 'dep-raise-chain'), RUN_REL + ' 里找不到 require(\'./local/dep-raise-chain.cjs\')');
  pass('被查硬线的那把套件已注册进 run.cjs', registered(runSrc, 'ship-spec-lock'), '硬线所在的套件没在跑＝硬线没人看');

  /* ---- 反锁：三条「坏形态不许出现」 ---- */
  pass('反锁：硬线不得写成常量赋值绕过解析', !/\bK40_DEP\.[a-zA-Z]+\s*=\s*\d+;/.test(shipSrc));
  pass('反锁：账本数值不得写成字符串', !/"(crossDomainEdges|multiWriterSymbols|sccNodes|maxScc|unmappedFiles)"\s*:\s*"/.test(baseRaw));
  pass('反锁：本闸不得把末笔直接当硬线用（那就成了自证）', !/hard\s*=\s*lastTo\[/.test(fs.readFileSync(__filename, 'utf8')));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'dep-raise-chain', run: run };
