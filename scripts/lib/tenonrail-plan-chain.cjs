'use strict';

/**
 * tenonrail-plan-chain · 逻辑链闸（规范 §4.2-126 · 2026-09-25i）：
 * 方案必须把整条河写清：每环文件+必改+禁止岔路；已拍板名词触发的环不能缺；
 * 已开刀则核仓库文件里有必改字样、套件有禁止岔路 !/。
 * 旧方案不追溯。闸仍不理解语义（§4.3）。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');
const l2 = require('./tenonrail-plan-l2.cjs');

function needsChain(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-25') return true;
  if (day === '2026-09-25' && letter >= 'i') return true;
  return false;
}

function ticks(s) {
  const out = [];
  const re = /`([^`]{3,120})`/g;
  let m;
  const src = String(s || '');
  while ((m = re.exec(src))) {
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  return out;
}

function needsNounSkip(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-05') return true;
  return day === '2026-10-05' && letter >= 'p';
}

function nounDeferred(claim, re) {
  return String(claim || '').split(/\r?\n/).some(function (ln) {
    return re.test(ln) && /本轮不改|本方案不改|本轮不涉及/.test(ln);
  });
}

function hintFails(claim, chain, opt) {
  const fails = [];
  const c = String(claim || '');
  const k = String(chain || '');
  opt = opt || {};
  function skip(re, label) {
    if (!opt.allowSkip || !nounDeferred(c, re)) return false;
    if (!/不改[，,]\s*本轮不涉及/.test(k)) {
      fails.push('已拍板写本轮不改' + label + '：逻辑链须写「不改，本轮不涉及」（规范 §4.2-126 / §4.5）');
    }
    return true;
  }
  if (/浮层|全屏页|overlay|sheet/.test(c)) {
    if (!skip(/浮层|全屏页|overlay|sheet/, '浮层')) {
      if (!/开/.test(k) || !/关/.test(k)) fails.push('已拍板有浮层/全屏：逻辑链必须写开和关（规范 §4.2-126）');
      if (!/层级|z-index|sheet/.test(k)) fails.push('已拍板有浮层/全屏：逻辑链必须写层级/sheet（规范 §4.2-126）');
    }
  }
  if (/正下|水平|位置|同行|上一首/.test(c)) {
    if (!skip(/正下|水平|位置|同行|上一首/, '位置')) {
      if (!/水平/.test(k) || !/垂直/.test(k)) fails.push('已拍板有位置：逻辑链必须写水平和垂直（规范 §4.2-126）');
    }
  }
  if (/自选/.test(c) && /随机/.test(c)) {
    if (!skip(/自选|随机/, '随机自选')) {
      if (!/切池|换队|setQueue|playRandom/.test(k)) fails.push('已拍板有随机/自选：逻辑链必须写切池/换队（规范 §4.2-126）');
      if (!/状态|文案|按钮/.test(k)) fails.push('已拍板有随机/自选：逻辑链必须写状态切换（规范 §4.2-126）');
    }
  }
  if (/勾选|标签/.test(c)) {
    if (!skip(/勾选|标签/, '勾选')) {
      if (!/服务器|账号|问你/.test(k)) fails.push('已拍板有勾选/标签：逻辑链必须写存服务器或问你（规范 §4.2-126）');
    }
  }
  if (/体裁榜|类型榜|古籍榜|三榜/.test(c)) {
    if (!skip(/体裁榜|类型榜|古籍榜|三榜/, '三榜')) {
      if (!/作者/.test(k)) fails.push('已拍板有三榜：逻辑链必须对照作者榜写路（规范 §4.2-126）');
      if (!/差|复用|针对性/.test(k)) fails.push('已拍板有三榜：逻辑链必须写与作者的差/复用/针对性调整（规范 §4.2-126）');
    }
  }
  return fails;
}

function dataRows(sec) {
  return String(sec || '').split(/\r?\n/).filter(function (ln) {
    if (!/^\|/.test(ln)) return false;
    if (/\|\s*-+\s*\|/.test(ln)) return false;
    if (/环\s*\|\s*文件/.test(ln) || /必改/.test(ln) && /禁止岔路/.test(ln) && /\| 环 \|/.test(ln)) return false;
    if (/^\|\s*环\s*\|/.test(ln)) return false;
    return ln.split('|').length >= 5;
  });
}

/* ── PLAN-CHAIN-EISDIR（11-02 13:53 写窗三撞、14:0x 主窗现读复核）──
   旧形状是 existsSync 之后裸 readFileSync：目录的 existsSync 同样为真 ⇒ 直接抛 EISDIR，
   preflight 崩退时 stdout 一条 FAIL 都不打印，退出码却和「有红」同为 1＝判据静默消失。
   现在「读不到」必须显形：目录／非常规文件／stat 或 read 失败都推一条点名 路径:行号 的 FAIL，
   返回 null 表示这条判据不成立。不许 catch 后 return ''（那等于把缺陷藏进空串），
   也不许遇目录就跳过（那是把缺口留下不报）。 */
function readFlagOf(e) {
  return String((e && e.code) || e || '未知').slice(0, 24);
}

/**
 * @returns {string|null} 正文；null＝已推 FAIL，调用方不得再当成读到了
 */
function plainFileOrFlag(abs, clean, lineNo, fails, what) {
  const label = what || '逻辑链引用';
  if (!fs.existsSync(abs)) return '';
  let st = null;
  try {
    st = fs.statSync(abs);
  } catch (eStat) {
    fails.push(label + '读不到（stat ' + readFlagOf(eStat) + '）：`' + clean
      + '`（本稿第 ' + lineNo + ' 行）⇒ 该写一件读得到的文件路径');
    return null;
  }
  if (st.isDirectory()) {
    fails.push(label + '指到目录，不是一件文件：`' + clean
      + '`（本稿第 ' + lineNo + ' 行）⇒ 该写具体文件路径，不能写目录');
    return null;
  }
  if (!st.isFile()) {
    fails.push(label + '不是普通文件，读不到：`' + clean
      + '`（本稿第 ' + lineNo + ' 行）⇒ 该写具体文件路径');
    return null;
  }
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch (eRead) {
    fails.push(label + '读不到（read ' + readFlagOf(eRead) + '）：`' + clean
      + '`（本稿第 ' + lineNo + ' 行）⇒ 该写一件读得到的文件路径');
    return null;
  }
}

/** 某一行在本稿里的行号（0＝定位不到）——FAIL 要命名到 路径:行号 才追得回去。 */
function lineNoOf(md, row) {
  const lines = String(md || '').split(/\r?\n/);
  const want = String(row || '').trim();
  for (let i = 0; i < lines.length; i += 1) {
    if (String(lines[i]).trim() === want) return i + 1;
  }
  return 0;
}

function productBody(root, clean, lineNo, fails) {
  const bundles = {
    'content/player-shell/fullPlayerView.js': '../../regression/lib/full-player-src.cjs',
    'content/player-shell/lyricsPanel.js': '../../regression/lib/lyrics-panel-src.cjs',
    'content/js/homeShell.js': '../../regression/lib/home-shell-src.cjs',
    'content/js/tenonrailVideoPager.js': '../../regression/lib/video-pager-src.cjs',
    'content/js/messageDetailModule.js': '../../regression/lib/message-detail-src.cjs',
    'content/index.php': '../../regression/lib/index-src.cjs',
    'content/js/divineModeEarlyInit/plugins/background/starfieldBackgroundPlugin.js': '../../regression/lib/starfield-src.cjs'
  };
  if (bundles[clean]) {
    try {
      return require(bundles[clean]).bundle(root);
    } catch (eBundle) { /* 出口件取不到不静默：落到下面按真实路径显形 */ }
  }
  const abs = path.join(root, clean.replace(/\//g, path.sep));
  return plainFileOrFlag(abs, clean, lineNo, fails, '逻辑链引用');
}

function checkChain(md) {
  const fails = [];
  if (!needsChain(planDocVer(md))) return fails;
  const chain = extractSection(md, /逻辑链/);
  if (!chain || !/禁止岔路/.test(chain) || !/必改/.test(chain) || !/环/.test(chain)) {
    fails.push('文档≥2026-09-25i 必须有独立节「逻辑链」：环 / 文件 / 必改 / 禁止岔路 / 空失败或问你（规范 §4.2-126）');
    return fails;
  }
  const rows = dataRows(chain);
  if (rows.length < 2) {
    fails.push('逻辑链至少两环（规范 §4.2-126）');
  }
  const claim = (extractSection(md, /已拍板/) || '') + (extractSection(md, /实现细节/) || '');
  hintFails(claim, chain, { allowSkip: needsNounSkip(planDocVer(md)) }).forEach(function (f) { fails.push(f); });
  const opened = l2.statusIsOpened(md) && !l2.statusIsHalf(md);
  if (!opened && !l2.needsPreAudit(planDocVer(md))) return fails;
  const root = path.join(__dirname, '..', '..');
  const suites = l2.suitePathsFromSelfTest(md);
  const head = String(chain || '').split(/\r?\n/).filter(function (ln) {
    return /必改/.test(ln) && /禁止岔路/.test(ln) && /\|/.test(ln);
  })[0] || '';
  const headCells = head.split('|').map(function (c) { return c.trim(); });
  /* 2026-11-19：表头缺「文件」列时，下游三个判定全部按错位的格读——
     症状是「逻辑链文件不存在：hasPendingOtaReload()」「必改未进代码」「禁止岔路未进套件」
     一涌二十几条，真因（少一列）被整片假红埋掉。这里先指路并短路，不再产假红。 */
  if (head && headCells.indexOf('文件') < 0) {
    fails.push('逻辑链表头缺「文件」列：规范 §4.2-126 要求 环 / 文件 / 必改 / 禁止岔路 四列。'
      + '现按位置读，会把「必改」「禁止岔路」整体错一位，下游「文件不存在／必改未进代码／'
      + '禁止岔路未进套件」全是假红。改法：表头加一格「文件」，每行把裸路径单独放进这一格。');
    return fails;
  }
  const fileAt = headCells.indexOf('文件') > 0 ? headCells.indexOf('文件') : 2;
  const mustAt = headCells.indexOf('必改') > 0 ? headCells.indexOf('必改') : 3;
  const forbidAt = headCells.indexOf('禁止岔路') > 0 ? headCells.indexOf('禁止岔路') : 4;
  rows.forEach(function (ln) {
    const rowLine = lineNoOf(md, ln);
    const cols = ln.split('|').map(function (c) { return c.trim(); });
    const fileCol = cols[fileAt] || '';
    const mustCol = cols[mustAt] || '';
    const forbidCol = cols[forbidAt] || '';
    const files = ticks(fileCol).concat(ticks(ln).filter(function (t) {
      return /^(content|api|includes|mobile|regression|scripts)\//.test(t.replace(/\\/g, '/'));
    }));
    if (!files.length && fileCol && /^(content|api|includes|mobile)\//.test(fileCol.replace(/\\/g, '/'))) {
      files.push(fileCol.split(/\s/)[0]);
    }
    files.forEach(function (rel) {
      const clean = rel.replace(/:\d+$/, '').replace(/\\/g, '/').split(':')[0];
      const abs = path.join(root, clean.replace(/\//g, path.sep));
      if (!fs.existsSync(abs)) {
        fails.push('逻辑链文件不存在：' + clean);
      }
    });
    // 代码侧判据只属已开刀态：方案未开工时字面不可能已在代码体里，
    // 让它对未开刀方案生效＝每把 ≥16f 的产品刀一落笔就把全量回归钉红（跨窗口共享）。
    // 写作期该提前的一维（必改进自测回归、禁止岔路进套件 !/）仍照常跑；
    // 落刀前预演（tenonrail-plan-preflight）在内存里翻成已开刀后再跑，本条照样报，没丢。
    if (files.length && opened) {
      const bodyFiles = files.map(function (rel) {
        const clean = rel.replace(/:\d+$/, '').split(':')[0].replace(/\\/g, '/');
        return productBody(root, clean, rowLine, fails) || '';
      }).join('\n');
      ticks(mustCol).forEach(function (t) {
        if (t.length < 6) return;
        if (!/[A-Za-z_]{4,}/.test(t)) return;
        if (bodyFiles.indexOf(t) < 0) {
          fails.push('逻辑链必改未进代码：`' + t + '`');
        }
      });
    }
    const mustTicks = ticks(mustCol);
    ticks(forbidCol).slice(0, 6).forEach(function (tok) {
      if (tok.length < 4) return;
      if (!/[A-Za-z_.]{4,}/.test(tok)) return;
      if (mustTicks.indexOf(tok) >= 0) return;
      const hit = suites.some(function (rel) {
        const clean = String(rel || '').replace(/\\/g, '/');
        const abs = path.join(root, clean.replace(/\//g, path.sep));
        const body = plainFileOrFlag(abs, clean, rowLine, fails, '自测回归套件');
        if (!body) return false;
        return body.indexOf(tok) >= 0 && /!\//.test(body);
      });
      if (!hit) {
        fails.push('逻辑链禁止岔路未进套件 !/：`' + tok + '`');
      }
    });
  });
  return fails;
}

module.exports = {
  needsChain: needsChain,
  checkChain: checkChain,
  hintFails: hintFails,
  dataRows: dataRows,
  ticks: ticks,
  needsNounSkip: needsNounSkip,
  plainFileOrFlag: plainFileOrFlag,
  lineNoOf: lineNoOf,
};
