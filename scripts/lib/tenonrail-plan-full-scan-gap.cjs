'use strict';

/**
 * 全量扫可执行缺口（规范 §4.2-537 · 文档≥2026-10-09ax）。
 * 漏因：方案写换锁/删句/新字段/金路径却无可执行字面 → 开刀猜。
 * 闸不打开产品函数：只认方案字样。
 */

const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

function needsFullScanGap(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'ax';
}

function hitsFullScanTopic(src) {
  return /换锁|fromHomePlay|flushAfterAlign|_lyricFlushPending|金路径手测|写入原文|全量扫/.test(src);
}

function checkFullScanGap(md) {
  const fails = [];
  if (!needsFullScanGap(planDocVer(md))) return fails;
  const src = String(md || '');
  if (!hitsFullScanTopic(src)) return fails;

  if (
    /换锁/.test(src)
    && /five-tweaks|fromHomePlay/.test(src)
    && !/不改 five-tweaks|未换锁/.test(src)
  ) {
    if (!/旧正锁|新正锁/.test(src)) {
      fails.push('换锁须写旧正锁与新正锁字面（规范 §4.2-537）');
    }
    // ay：禁止只用 ~ 范围；须精确行号与源码原文
    const day = String(planDocVer(md) || '').slice(0, 10);
    const letter = String(planDocVer(md) || '').slice(10) || '';
    const needsAy = day > '2026-10-09' || (day === '2026-10-09' && letter >= 'ay');
    if (needsAy) {
      const lockSec = extractSection(src, /换锁正锁字面/) || '';
      if (lockSec && /~\d/.test(lockSec)) {
        fails.push('换锁正锁字面节禁止用 ~ 范围，须精确行号（规范 §4.2-537 ay）');
      }
      if (!/five-tweaks\.cjs:57|:57-58/.test(src) || !/pass\('开刀后体裁激活'/.test(src)) {
        fails.push('five-tweaks 须贴 :57-58 源码原文（规范 §4.2-537 ay）');
      }
      if (!/:4263|:5206/.test(src)) {
        fails.push('ship-spec-lock 须点名 :4263/:5206（规范 §4.2-537 ay）');
      }
      if (!/:154/.test(src) || !/mini-paint-now/.test(src)) {
        fails.push('mini-paint-now 须点名精确行含 :154（规范 §4.2-537 ay）');
      }
      const needsAz = day > '2026-10-09' || (day === '2026-10-09' && letter >= 'az');
      if (needsAz && /cut-lyric-stack/.test(src)) {
        if (/见套件内/.test(src) && !/:239/.test(src)) {
          fails.push('cut-lyric-stack 禁止「见套件内」代行号，须 :239 等精确行（规范 §4.2-537 az）');
        }
        if (!/:239/.test(src) && !/:247/.test(src)) {
          fails.push('cut-lyric-stack 须点名 :239/:247 精确行（规范 §4.2-537 az）');
        }
      }
      if (needsAz && /cut-beyond-1003/.test(src) && !/:84/.test(src)) {
        fails.push('cut-beyond-1003 须点名 :84 精确行（规范 §4.2-537 az）');
      }
      if (needsAz && /新正锁/.test(src) && /\{\\s\*return/.test(src) && !/注释|允许.*return|允许废弃注释/.test(src)) {
        fails.push('five-tweaks 新正锁须容注释枝，禁止仅 {\\s*return（规范 §4.2-537 az）');
      }
      if (needsAz && /checkFullScanGap/.test(src) && !/:1023/.test(src)) {
        fails.push('checkFullScanGap 须写挂口 tenonrail-plan-gate.cjs:1023（规范 §4.2-537 az）');
      }
      if (needsAz && /checkFullScanGap/.test(src) && !/ok=true/.test(src)) {
        fails.push('checkFullScanGap 须贴 selfCheck 实输出 ok=true（规范 §4.2-537 az）');
      }
      if (needsAz && /accept/.test(src) && /persist/.test(src) && !/function accept\(probe/.test(src)) {
        fails.push('点名 accept 须贴 function accept(probe 原文（规范 §4.2-537 az）');
      }
      const needsBa = day > '2026-10-09' || (day === '2026-10-09' && letter >= 'ba');
      if (needsBa && /az 硬锚绿|az 见套件内红/.test(src) && !/检查什么|检查语义/.test(src)) {
        fails.push('FullScanGap selfCheck 新项须写检查语义（规范 §4.2-537 ba）');
      }
      if (needsBa && /旧文档不追溯/.test(src) && !/文档版本|按方案文首/.test(src)) {
        fails.push('旧文档不追溯须写边界：按方案文档版本跳过（规范 §4.2-537 ba）');
      }
      if (needsBa && /新正锁/.test(src) && /fromHomePlay/.test(src) && !/剥注释|stripJsComments|actCompact/.test(src)) {
        fails.push('five-tweaks 新正锁须剥注释再核（规范 §4.2-537 ba）');
      }
      const needsBb = day > '2026-10-09' || (day === '2026-10-09' && letter >= 'bb');
      if (needsBb && /tenonrailLoadCut\.js:23/.test(src) && /_loadWantId/.test(src)) {
        fails.push('tenonrailLoadCut _loadWantId 不得仍写 :23（现网 :29）（规范 §4.2-537 bb）');
      }
      if (needsBb && /防注释枝，az|允许 `\{` 与 `return;` 之间有注释/.test(src)) {
        fails.push('禁止 az 脆弱正锁与 ba 剥注释核并存（规范 §4.2-537 bb）');
      }
      if (needsBb && /待改（收束产品已在/.test(src)) {
        fails.push('活路不得「待改（收束产品已在）」（规范 §4.2-537 bb）');
      }
      if (needsBb && /自查漏因/.test(src) === false && /对齐后字幕补冲/.test(src)) {
        // only require for this plan family when it hits 收束/增量
        if (/收束基线 vs 本方案增量/.test(src) && !/自查漏因/.test(src)) {
          fails.push('合订补冲方案须有自查漏因节（规范 §4.2-537 bb）');
        }
      }
      const needsBc = day > '2026-10-09' || (day === '2026-10-09' && letter >= 'bc');
      if (needsBc && /现网回读|路径:行号/.test(src) && !/checkCiteVerify/.test(src)) {
        fails.push('≥bc 须挂/点名 checkCiteVerify（规范 §4.2-537 bc）');
      }
      const needsBd = day > '2026-10-09' || (day === '2026-10-09' && letter >= 'bd');
      if (
        needsBd &&
        /checkMasterCall/.test(src) &&
        !/旧版不追溯/.test(src) &&
        !/主人写开绿/.test(src) &&
        !/禁旧称写开红/.test(src)
      ) {
        fails.push('≥bd 点名 checkMasterCall 须贴 selfCheck（规范 §4.2-537 bd）');
      }
      if (needsBd && /预修改后 SHA/.test(src) && !/SHA 关系/.test(src)) {
        fails.push('≥bd 须写 SHA 关系表（规范 §4.2-537 bd）');
      }
      if (needsBd && /预修改后 SHA 钉死/.test(src) && !/≠ 开刀|不等于.*开刀|开刀 commit 的父/.test(src)) {
        fails.push('≥bd 须写预修改后 SHA ≠ 开刀父提交（规范 §4.2-537 bd）');
      }
      if (needsBd && /stripJsComments|actCompact/.test(src) && !/five-tweaks\.cjs|:57-58|开工新正锁落点/.test(src)) {
        fails.push('≥bd 换锁辅助 JS 须写套件落点（规范 §4.2-537 bd）');
      }
      const needsBe = day > '2026-10-09' || (day === '2026-10-09' && letter >= 'be');
      if (needsBe) {
        // 剥变更日志，避免历史叙述触发
        const body = src.replace(/^##\s*变更日志[\s\S]*?(?=^##\s+)/m, '\n');
        if (/tenonrailPlayerNative\.js:414/.test(body) && /release/.test(body)) {
          fails.push('tenonrailPlayerNative release 不得写 :414（现网 :431）（规范 §4.2-537 be）');
        }
        if (/`:419` early return|:419` early return/.test(body) && /cutPMs|tenonrailPlayerNative/.test(body)) {
          fails.push('cutPMs early return 不得写 :419（现网 :436）（规范 §4.2-537 be）');
        }
      }
    }
  }
  if (/删旧|fromHomePlay/.test(src) && /写入原文|行为表/.test(src)) {
    if (!/旧句原文/.test(src)) {
      fails.push('行为表删句须贴旧句原文（规范 §4.2-537）');
    }
    const day = String(planDocVer(md) || '').slice(0, 10);
    const letter = String(planDocVer(md) || '').slice(10) || '';
    if ((day > '2026-10-09' || (day === '2026-10-09' && letter >= 'ay')) && /打开与播放|进页字幕/.test(src)) {
      if (!/操作：补/.test(src)) {
        fails.push('打开与播放/进页节须标「操作：补」（规范 §4.2-537 ay）');
      }
      if (!/rg -n/.test(src)) {
        fails.push('对上判据须给 rg -n 命令（规范 §4.2-537 ay）');
      }
    }
  }
  if (/_lyricFlushPending/.test(src)) {
    // 勿用 extractSection(/_cutPending/)：会命中文首其它 _cutPending
    if (!/\|\s*写 1/.test(src) || !/\|\s*清 0/.test(src) || !/\|\s*读\s*\|/.test(src)) {
      fails.push('_lyricFlushPending 须进生命周期（写/读/清表行）（规范 §4.2-537）');
    }
  }
  if (/金路径手测|拆掉.*链|fromHomePlay/.test(src)) {
    if (!/拆激活后下一首|下一首.*index\+1|不相邻/.test(src)) {
      fails.push('拆激活方案金路径须有下一首判据（规范 §4.2-537）');
    }
  }
  if (/一窗|每窗一个/.test(src) && !/「一窗」定义|一窗」定义/.test(src)) {
    fails.push('写每窗/一窗须给「一窗」定义（规范 §4.2-537）');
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
  const bare = [
    '文档版本：2026-10-09ax',
    '换锁 five-tweaks fromHomePlay',
    '写入原文 删旧 fromHomePlay',
    '_lyricFlushPending=1',
    '金路径手测 拆掉这一条链',
    '每窗一个',
  ].join('\n');
  const f = checkFullScanGap(bare);
  pass('无旧新正锁红', f.some(function (x) { return /旧正锁/.test(x); }));
  pass('无旧句红', f.some(function (x) { return /旧句原文/.test(x); }));
  pass('无生命周期红', f.some(function (x) { return /_lyricFlushPending/.test(x); }));
  pass('无下一首判据红', f.some(function (x) { return /下一首判据/.test(x); }));
  pass('无一窗定义红', f.some(function (x) { return /一窗/.test(x); }));

  const full = [
    '文档版本：2026-10-09ax',
    '换锁 旧正锁 新正锁 five-tweaks',
    '写入原文 旧句原文 删旧 fromHomePlay',
    '_lyricFlushPending',
    '| 写 1 | x |',
    '| 读 | y |',
    '| 清 0 | z |',
    '金路径 拆激活后下一首 index+1 不相邻',
    '「一窗」定义：自 loadCut',
  ].join('\n');
  pass('全齐绿', checkFullScanGap(full).length === 0);
  pass('旧文档不追溯', checkFullScanGap('文档版本：2026-10-09aw\n换锁 five-tweaks\n').length === 0);
  const ayGood = [
    '文档版本：2026-10-09ay',
    '## 换锁正锁字面',
    '旧正锁 新正锁 five-tweaks.cjs:57-58',
    "pass('开刀后体裁激活'",
    ':4263 :5206',
    'mini-paint-now :154',
    '写入原文 旧句原文 删旧 fromHomePlay',
    '打开与播放 操作：补',
    'rg -n "点播',
    '_lyricFlushPending',
    '| 写 1 |',
    '| 读 |',
    '| 清 0 |',
    '拆激活后下一首',
    '「一窗」定义',
  ].join('\n');
  pass('ay 硬锚绿', checkFullScanGap(ayGood).length === 0);
  const ayTilde = ayGood.replace('## 换锁正锁字面', '## 换锁正锁字面\n~57');
  pass('ay ~范围红', checkFullScanGap(ayTilde).some(function (x) { return /~/.test(x); }));
  const azGood = [
    ayGood.replace('2026-10-09ay', '2026-10-09az'),
    'cut-lyric-stack :239 :247',
    'cut-beyond-1003 :84',
    '允许废弃注释',
    'checkFullScanGap :1023 ok=true',
    'function accept(probe, extra) {',
  ].join('\n');
  pass('az 硬锚绿', checkFullScanGap(azGood).length === 0);
  const azBareCut = azGood.replace(/cut-lyric-stack :239 :247/, 'cut-lyric-stack 见套件内');
  pass('az 见套件内红', checkFullScanGap(azBareCut).some(function (x) { return /见套件内|:239/.test(x); }));
  const baGood = [
    azGood.replace('2026-10-09az', '2026-10-09ba'),
    '检查什么 az 硬锚绿 检查语义',
    '旧文档不追溯 按方案文首文档版本',
    '新正锁 fromHomePlay 剥注释 actCompact',
  ].join('\n');
  pass('ba 硬锚绿', checkFullScanGap(baGood).length === 0);
  const baNoMean = baGood.replace(/检查什么[\s\S]*?检查语义/, 'az 硬锚绿 az 见套件内红');
  pass('ba 缺检查语义红', checkFullScanGap(baNoMean).some(function (x) { return /检查语义/.test(x); }));
  const bbGood = [
    baGood.replace('2026-10-09ba', '2026-10-09bb'),
    '自查漏因',
    '收束基线 vs 本方案增量',
    'tenonrailLoadCut.js:29',
    'actCompact',
  ].join('\n');
  pass('bb 硬锚绿', checkFullScanGap(bbGood).length === 0);
  pass('bb 旧行号:23 红', checkFullScanGap(bbGood + '\ntenonrailLoadCut.js:23 _loadWantId').some(function (x) { return /:23/.test(x); }));
  const bcGood = [
    bbGood.replace('2026-10-09bb', '2026-10-09bc'),
    '现网回读',
    'checkCiteVerify',
  ].join('\n');
  pass('bc 硬锚绿', checkFullScanGap(bcGood).length === 0);
  pass(
    'bc 缺 cite 红',
    checkFullScanGap(bcGood.replace(/checkCiteVerify/, '')).some(function (x) {
      return /checkCiteVerify/.test(x);
    })
  );
  const bdGood = [
    bcGood.replace('2026-10-09bc', '2026-10-09bd'),
    'checkMasterCall',
    '旧版不追溯',
    'as 禁旧称写开红',
    'as 主人写开绿',
    '预修改后 SHA 钉死：38b0e69d',
    'SHA 关系',
    '预修改后 SHA ≠ 开刀 commit 的父提交',
    '开工新正锁落点 five-tweaks.cjs :57-58',
    'stripJsComments actCompact',
  ].join('\n');
  pass('bd 硬锚绿', checkFullScanGap(bdGood).length === 0);
  pass(
    'bd 缺 master selfCheck 红',
    checkFullScanGap(
      bdGood
        .replace(/旧版不追溯/g, 'x')
        .replace(/主人写开绿/g, 'x')
        .replace(/禁旧称写开红/g, 'x')
    ).some(function (x) {
      return /checkMasterCall|selfCheck/.test(x);
    })
  );
  const beGood = [
    bdGood.replace('2026-10-09bd', '2026-10-09be'),
    'tenonrailPlayerNative.js:431 release',
    '`:436` early return cutPMs',
  ].join('\n');
  pass('be 硬锚绿', checkFullScanGap(beGood).length === 0);
  pass(
    'be release:414 红',
    checkFullScanGap(beGood + '\ntenonrailPlayerNative.js:414 release').some(function (x) {
      return /:414/.test(x);
    })
  );
  return { ok: ok, lines: lines };
}

module.exports = {
  needsFullScanGap: needsFullScanGap,
  checkFullScanGap: checkFullScanGap,
  selfCheck: selfCheck
};
