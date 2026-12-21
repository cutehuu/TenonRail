#!/usr/bin/env node
'use strict';
/**
 * 审查机 · 审外部意见/盘点/建议（2026-11-25）
 *
 * 不重做方案门（plan-gate 六项章）、不重做提交审计——那些有专门机器。
 * 只做审查机该做的三件事（都是"机器能验的"，不替人判断方向）：
 *   ① 锚点真实性：报告里的 `path:line` 在当前磁盘存在（复用 verdict 思路，这里做纯核）
 *   ② 建议可执行性：报告里的 `node scripts/xxx.cjs --flag` 命令——脚本在盘、flag 在 usage 里登记
 *   ③ 归属明确性：命令/动作涉及的产品件走落刀、机器件走单写者、需拍板交人（AGENTS.md:125-127）
 * 输出三态 verdict：RUNNABLE / NEEDS_HUMAN / UNVERIFIABLE，绝不冒充"这个建议一定对"。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

function norm(rel) { return String(rel || '').replace(/\\/g, '/'); }
function read(rel) { try { return fs.readFileSync(path.join(ROOT, norm(rel)), 'utf8'); } catch (e) { return null; } }

/** 产品件判定（与 AGENTS.md:125-127 同源） */
function isProductFile(rel) {
  const t = norm(rel);
  return /^(content|api|includes|mobile|pay|download|share|legal)\//.test(t) || /\.(php|java|css)$/.test(t);
}
function isMachineFile(rel) {
  const t = norm(rel);
  return /^(scripts|regression)\//.test(t) || t === 'AGENTS.md' || /^docs\/(?!_drafts)/.test(t);
}
function classifyTarget(rel) {
  const t = norm(rel);
  if (isProductFile(t)) return { zone: 'product', route: '写稿机→落刀机', why: 'AGENTS.md:125 产品件必走刀' };
  if (isMachineFile(t)) return { zone: 'machine', route: '单写者放行面（直接改+刷账）', why: 'AGENTS.md:126 机器件不进落刀面' };
  return { zone: 'other', route: '人判断', why: '非产品非机器件，交人' };
}

/** 从报告抽命令：node scripts/xxx.cjs [--flag=...]（只收 scripts/ 下，避免把示例文字当命令） */
function extractCommands(md) {
  const out = [];
  const re = /node\s+(scripts\/[A-Za-z0-9_./-]+\.cjs)([^\n`]*)/g;
  let m;
  while ((m = re.exec(md || '')) !== null) {
    const flags = (m[2].match(/--[A-Za-z0-9-]+/g) || []);
    out.push({ script: m[1], flags: flags, raw: m[0],
      line: (md || '').slice(0, m.index).split(/\r?\n/).length });
  }
  return out;
}

/** 命令可执行性核：脚本在盘 + flag 在**命令面**登记。
 *  不能裸 indexOf 全文——断言/注释里写一个 flag 就会自证污染（实测踩过）。
 *  只认三种真登记形态：usage 数组里的 `'--flag…'`、argVal(argv,'flag')、argv.indexOf('--flag'…)。 */
function checkCommand(cmd) {
  const src = read(cmd.script);
  if (src == null) return { ok: false, verdict: 'UNVERIFIABLE', why: '脚本不在盘：' + cmd.script };
  const missing = (cmd.flags || []).filter(function (f) {
    const name = f.replace(/^--/, '');
    return src.indexOf("'--" + name) < 0 && src.indexOf('"--' + name) < 0
      && src.indexOf("indexOf('--" + name) < 0 && src.indexOf("argVal(argv, '" + name) < 0
      && src.indexOf("argV('" + name) < 0;
  });
  if (missing.length) return { ok: false, verdict: 'UNVERIFIABLE', why: 'flag 未在命令面登记：' + missing.join(',') };
  return { ok: true, verdict: 'RUNNABLE', why: '脚本在盘、flag 在命令面登记（未真跑，不承诺绿）' };
}

/** 从命令**参数**（不含命令自身）里抽目标件。
 *  病：`node scripts/x.cjs --check` 里 scripts/x.cjs 是命令不是目标，旧版把它当目标 ⇒ zone 永远 machine，假归属。 */
function targetOf(cmd) {
  const raw = String(cmd.raw || '');
  const scriptPos = raw.indexOf('.cjs');
  const args = scriptPos >= 0 ? raw.slice(scriptPos + 4) : raw;
  /* 优先带 --xxx= 的显式参数，其次裸路径（去掉 --check 这类 flag） */
  const eq = /--(?:plan|file|target|report|to|path)=([^\s`]+)/;
  let m = args.match(eq);
  if (m) return m[1];
  m = args.match(/((?:docs|content|api|includes|mobile|regression)\/[^\s`]+?\.(?:md|json|cjs|js|php))/);
  return m ? m[1] : '';
}

/** 主入口：审一份报告 → 建议清单 + 三态 + 归属 */
function reviewAdvice(rel, opts) {
  const md = read(rel);
  if (md == null) return { ok: false, lines: ['[审查机] 读不到报告 ' + rel], rows: [], status: 2 };
  const cmds = extractCommands(md);
  const human = [];
  /* 中文方向性建议（"要/该/需/补/修/加/做…"）：机器不判对错，只标 NEEDS_HUMAN 交人。
     不收"注："和纯描述行——那些不是建议。 */
  (md || '').split(/\r?\n/).forEach(function (line, i) {
    const t = line.trim();
    /* 只认列表项（待办/建议常写成 - 或 1.），不认表格行——表格里"需/修/补"多是描述不是建议。 */
    if (/^(?:[-*]|\d+[.)])\s+/.test(t) && /(?:要|该|需|补|修|加|做|落|审|改成|收敛|实施)/.test(t)
      && !/注[：:]/.test(t) && t.length > 8) {
      human.push({ line: i + 1, text: t.slice(0, 100) });
    }
  });
  const rows = cmds.map(function (c) {
    const check = checkCommand(c);
    const target = targetOf(c);
    const owner = target ? classifyTarget(target)
      : { zone: 'unknown', route: '按命令所属机判（命令本身不含目标件）', why: '未从参数抽到目标件' };
    return {
      line: c.line, script: c.script, flags: c.flags, target: target,
      verdict: check.verdict, why: check.why, owner: owner,
    };
  });
  human.forEach(function (h) {
    rows.push({ line: h.line, verdict: 'NEEDS_HUMAN', why: '方向性建议，机器不判对错：' + h.text,
      script: '', flags: [], target: '', owner: { zone: 'human', route: '人判断', why: '方向性建议' } });
  });
  rows.sort(function (a, b) { return a.line - b.line; });
  const lines = ['[审查机] 审建议 ' + rel + '：' + cmds.length + ' 条命令 + ' + human.length + ' 条方向性建议'];
  rows.forEach(function (r) {
    if (r.verdict === 'NEEDS_HUMAN') {
      lines.push('  [NEEDS_HUMAN] L' + r.line + ' ' + r.why);
      return;
    }
    lines.push('  [' + r.verdict + '] ' + r.script + ' ' + (r.flags || []).join(' ')
      + (r.target ? ' → ' + r.target + '（' + r.owner.zone + '：' + r.owner.route + '）'
        : '（目标件未从参数抽出，zone=' + r.owner.zone + '）'));
    lines.push('      ' + r.why);
  });
  const tally = { RUNNABLE: 0, NEEDS_HUMAN: 0, UNVERIFIABLE: 0 };
  rows.forEach(function (r) { tally[r.verdict] = (tally[r.verdict] || 0) + 1; });
  lines.push('  可执行 ' + tally.RUNNABLE + ' / 需人判 ' + tally.NEEDS_HUMAN + ' / 不可核 ' + tally.UNVERIFIABLE);
  lines.push('  注：审的是"建议能不能落、落给谁"，不替人判断建议本身对错（方案对错归 plan-gate）。');
  return { ok: true, lines: lines, rows: rows, tally: tally };
}

/** 审完派活（2026-11-25）：归属判定后直接给派活指令，不再等"开工"口令。
 *  技术自决＝已完成技术论证，监督方直接 --supervisor / 单写者直改；
 *  仅产品形态/优先级/线上不可逆留主人拍板（设计稿档 2 的四护栏之一）。
 *  本函数只**派活**（产可审计指令），不执行、不落刀、不 commit。 */
function dispatch(rows) {
  return (rows || []).map(function (r) {
    const zone = r && r.owner && r.owner.zone;
    const target = r && r.target || '';
    if (r && r.verdict === 'NEEDS_HUMAN') {
      return Object.assign({}, r, { dispatch: { to: 'human', cmd: '（方向性建议：主人定优先级/产品取舍）',
        why: '机器不判方向对错' } });
    }
    if (r && r.verdict === 'UNVERIFIABLE') {
      return Object.assign({}, r, { dispatch: { to: 'human', cmd: '（补命令或撤回建议，不硬跑）',
        why: '脚本/flag 不在命令面' } });
    }
    if (zone === 'machine') {
      return Object.assign({}, r, { dispatch: { to: 'machine',
        cmd: 'node scripts/tenonrail-audit-machine.cjs --recheck && --fix --apply（改完自动刷账+settle）',
        why: '机器件技术自决：配方+四类路由+改后重验，不等口令' } });
    }
    if (zone === 'product') {
      /* 2026-12-09 修：原派活口令直指 --draft-plan（写稿机内部件），把 agent 往黑箱里带——
         12-09 事故就是排障完自己喂 --ask 喂错关键词、绕出去查内部件。改为中控写稿正路，
         并把格式契约四要素 + 动作词避坑写进口令，排障完自然滑进正路，不靠 agent 记性。 */
      return Object.assign({}, r, { dispatch: { to: 'draft',
        cmd: 'node scripts/tenonrail-console.cjs "写稿" --ask="<症状+根因(path:line)+修法+产品路径>" --exec'
          + '（根因已查到就写"根因已印证/已确认：…"，别在同一段再写"写稿"二字；稿绿后再 tenonrail-kickoff-cut.cjs --supervisor <稿>）',
        why: '产品件：排障完走中控写稿正路（四要素一次给全+动作词避坑），稿绿再落刀；产品形态/优先级仍须主人拍板' } });
    }
    return Object.assign({}, r, { dispatch: { to: 'router',
      cmd: 'node scripts/tenonrail-machine-router.cjs --for="' + String(target || '该建议') + '"',
      why: '目标件未明，先指路再派活' } });
  });
}

module.exports = {
  ROOT: ROOT, isProductFile: isProductFile, isMachineFile: isMachineFile,
  classifyTarget: classifyTarget, extractCommands: extractCommands,
  checkCommand: checkCommand, targetOf: targetOf, reviewAdvice: reviewAdvice,
  dispatch: dispatch,
};
