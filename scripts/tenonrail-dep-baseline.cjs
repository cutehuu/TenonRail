#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 依赖图棘轮基线写入（只重算五格读数，不改图、不改产品码）
 *   node scripts/tenonrail-dep-baseline.cjs           # 打印将写入的内容
 *   node scripts/tenonrail-dep-baseline.cjs --write   # 写 regression/domains/dep-baseline.json
 * 环用 SCC 精确口径（Tarjan），无条数上限；sccCount 只报告不判。
 * --write 保留既有 raiseLog，不冲掉历史抬基线记录；同样保留 planned（预授权申报面），否则一次重算就把主窗的批准抹掉。
 *
 * 抬顶（2026-11-17 新增，见 regression/local/dep-raise-chain.cjs）：
 *   node scripts/tenonrail-dep-baseline.cjs --raise --key=crossDomainEdges --to=1490 \
 *     --knife="B-11 xxx" --why="为什么必须抬，涨的是哪几条边" [--write]
 *
 * 存在的理由：抬顶要动两个地方——dep-baseline 的 raiseLog ＋ ship-spec-lock 的硬线字面。
 * 手工改两处必然漏一处：B-07 记了 1474→1477、B-09 记了 1477→1482，两次都没抬硬线（停在 1476），
 * 于是硬线恒红 6 条，谁看都以为是别的原因。**规矩写在文案里不算规矩，得让正确的做法变成最容易的做法。**
 * 本命令一次改全：追加记账 + 抬硬线字面 + 改读数文字里的「不得多于 N」，并在写盘前核「不许抬到低于现读」。
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TOOL = path.join(ROOT, 'scripts', 'tenonrail-dep-graph.cjs');
const OUT = path.join(ROOT, 'regression', 'domains', 'dep-baseline.json');
const SHIP = path.join(ROOT, 'regression', 'local', 'ship-spec-lock.cjs');
const { KEYS } = require(path.join(ROOT, 'scripts', 'lib', 'dep-ratchet.cjs'));

const KNIFE_MIN = 12;
const WHY_MIN = 20;

function arg(name, dflt) {
  const hit = process.argv.slice(2).filter(function (a) { return a.indexOf('--' + name + '=') === 0; })[0];
  return hit === undefined ? dflt : hit.slice(name.length + 3);
}

/* 现读（只为「不许抬到低于现读」这一条；--no-live 可跳过，沙箱里 spawn 不通也不该卡住抬顶） */
function liveReading() {
  try {
    const raw = execFileSync(process.execPath, [TOOL, '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

/** 抬顶：记账 + 硬线同笔。返回 { ok, msgs } */
function raise() {
  const key = String(arg('key', ''));
  const to = Number(arg('to', 'NaN'));
  const knife = String(arg('knife', ''));
  const why = String(arg('why', ''));
  const write = process.argv.slice(2).indexOf('--write') >= 0;
  const skipLive = process.argv.slice(2).indexOf('--no-live') >= 0;
  const msgs = [];

  if (KEYS.indexOf(key) < 0) return { ok: false, msgs: ['--key 必须是五格之一：' + KEYS.join(' / ')] };
  if (!isFinite(to) || to !== Math.floor(to) || to < 0) return { ok: false, msgs: ['--to 必须是非负整数，收到 ' + arg('to', '(空)')] };
  if (knife.trim().length < KNIFE_MIN) return { ok: false, msgs: ['--knife 至少 ' + KNIFE_MIN + ' 字，写清是哪一把刀（收到「' + knife + '」）'] };
  if (why.trim().length < WHY_MIN) return { ok: false, msgs: ['--why 至少 ' + WHY_MIN + ' 字，写清涨的是哪几条边、为什么正当（收到「' + why + '」）'] };

  let base;
  try { base = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { return { ok: false, msgs: ['读不到基线：' + OUT] }; }
  const from = base[key];
  if (typeof from !== 'number') return { ok: false, msgs: ['基线里没有 ' + key + ' 这个数'] };
  if (to === from) return { ok: false, msgs: [key + ' 已经是 ' + from + '，没有要抬的东西（无操作）'] };
  if (to < from) return { ok: false, msgs: [key + ' 从 ' + from + ' 降到 ' + to + ' 是降不是抬——**降不记账**，直接 --write 重算基线即可，硬线不要跟着降（棘轮只许降不许升，硬线回落等于放水）'] };

  const live = skipLive ? null : liveReading();
  if (live && typeof live[key] === 'number' && live[key] > to) {
    return { ok: false, msgs: [key + ' 现读 ' + live[key] + ' > 要抬到的 ' + to + '：抬到这个数仍会红（现值不得超过账本末笔），先核清读数再抬'] };
  }
  if (!live && !skipLive) msgs.push('[提示] 现读没取到（spawn 失败或环境限制），本条未做「不许抬到低于现读」校验；可用 --no-live 显式跳过');

  const now = new Date();
  const at = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const rec = { at: at, knife: knife.trim(), from: {}, to: {}, why: why.trim() };
  rec.from[key] = from;
  rec.to[key] = to;
  if (!Array.isArray(base.raiseLog)) base.raiseLog = [];
  base.raiseLog.push(rec);
  base[key] = to;
  msgs.push('[记账] raiseLog 追加第 ' + (base.raiseLog.length - 1) + ' 笔：' + key + ' ' + from + ' → ' + to);

  /* 硬线：同笔抬。找到就改，找不到就只记基线（该键本来就没有硬线闸）。 */
  let ship = fs.readFileSync(SHIP, 'utf8');
  const reLit = new RegExp('K40_DEP\\.' + key + '\\s*<=\\s*(\\d+)', 'g');
  const olds = [];
  let m;
  while ((m = reLit.exec(ship))) { const n = Number(m[1]); if (olds.indexOf(n) < 0) olds.push(n); }
  if (olds.length > 1) {
    return { ok: false, msgs: msgs.concat(['ship-spec-lock 里 ' + key + ' 有两处不同硬线（' + olds.join(' / ') + '），先人工合并成一处再抬——本命令不替你选']) };
  }
  if (olds.length === 1) {
    const old = olds[0];
    const reCode = new RegExp('(K40_DEP\\.' + key + '\\s*<=\\s*)' + old, 'g');
    const nCode = (ship.match(reCode) || []).length;
    ship = ship.replace(reCode, '$1' + to);
    /* 读数文字里的「不得多于 N」一并改，否则判据说明与代码各说各话 */
    const reText = new RegExp('不得多于 ' + old + '(?![0-9])', 'g');
    const nText = (ship.match(reText) || []).length;
    ship = ship.replace(reText, '不得多于 ' + to);
    msgs.push('[硬线] ship-spec-lock：' + key + ' 硬线 ' + old + ' → ' + to + '（代码 ' + nCode + ' 处、读数文字 ' + nText + ' 处）');
  } else {
    msgs.push('[硬线] ship-spec-lock 里没有 ' + key + ' 的硬线字面，本次只改基线（该键无闸面硬线）');
  }

  if (write) {
    fs.writeFileSync(OUT, JSON.stringify(base, null, 2) + '\n');
    if (olds.length === 1) fs.writeFileSync(SHIP, ship);
    msgs.push('[写入] 已落盘：' + path.relative(ROOT, OUT).replace(/\\/g, '/') + (olds.length === 1 ? ' ＋ ' + path.relative(ROOT, SHIP).replace(/\\/g, '/') : ''));
    msgs.push('[复核] node scripts/tenonrail-suite-stats.cjs --only=dep-raise-chain,dep-graph,ship-spec-lock');
  } else {
    msgs.push('[演练] 未写盘（加 --write 才落）。上面三行就是要改的全部内容。');
  }
  return { ok: true, msgs: msgs };
}

function main() {
  if (process.argv.slice(2).indexOf('--raise') >= 0) {
    const r = raise();
    r.msgs.forEach(function (l) { console.log(l); });
    process.exit(r.ok ? 0 : 1);
  }
  const raw = execFileSync(process.execPath, [TOOL, '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  });
  const s = JSON.parse(raw);
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch (e) { prev = null; }
  const now = new Date();
  const out = {
    measuredAt: new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10),
    note: '只许降不许升；升基线须在方案/审查里说明新增跨域边或 SCC 的正当性',
    tool: 'scripts/tenonrail-dep-graph.cjs --json（SCC 口径）',
    raiseLog: prev && Array.isArray(prev.raiseLog) ? prev.raiseLog : [],
    planned: prev && Array.isArray(prev.planned) ? prev.planned : []
  };
  out.files = s.files;
  out.edges = s.edges;
  KEYS.forEach(function (k) { out[k] = s[k]; });
  out.sccCount = s.sccCount;
  const text = JSON.stringify(out, null, 2) + '\n';
  if (process.argv.slice(2).indexOf('--write') >= 0) {
    fs.writeFileSync(OUT, text);
    console.log('[dep-baseline] written ' + path.relative(ROOT, OUT).replace(/\\/g, '/')
      + ' sccCount=' + out.sccCount + ' sccNodes=' + out.sccNodes + ' maxScc=' + out.maxScc
      + ' crossDomainEdges=' + out.crossDomainEdges
      + ' multiWriter=' + out.multiWriterSymbols + ' unmapped=' + out.unmappedFiles);
  } else {
    process.stdout.write(text);
  }
}

main();
