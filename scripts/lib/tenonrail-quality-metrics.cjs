'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const m = require('./tenonrail-qa-path-map.cjs');

const BASELINE_REL = 'regression/domains/quality-scan/quality-baseline.json';

function isRatchetRel(rel, map) {
  const r = m.normRel(rel);
  if (!r || m.skipRel(r, map)) return false;
  if (r.indexOf('mobile/www/') === 0) return false;
  /* 构建产物不进质量棘轮：它们的行数/函数长度由打包器决定，重建一次就变一个数，
     留在这里只会让「基线未随质量上升更新」变成噪音（2026-11-11 抽共享运行时后实测踩到）。 */
  if (isModernPackArtifact(r)) return false;
  if (!/\.(js|cjs|mjs|php|java)$/i.test(r)) return false;
  return /^(content|api|includes|mobile\/android)\//.test(r);
}

function countLines(src) {
  return String(src || '').split(/\n/).length;
}

/* 2026-11-24（主人令：度量必须有定位才能谈拆分）：按**大括号配平**找真正最大的函数，
   返回 { size, start, head }。原来的 maxJsFn 只认「低缩进的 }」当结束，嵌套函数被提前截断，
   报出的数比真实小一个量级（实测 692 行的 install(box) 被报成 164）。 */
function maxJsFnInfo(src) {
  const lines = String(src || '').split(/\n/);
  const START = [
    /^\s*(async\s+)?function\s/,
    /=\s*(async\s+)?function\s*\(/,
    /=\s*(async\s+)?\([^)]*\)\s*=>\s*\{/,
    /^\s{4,}([A-Za-z0-9_$]+)\s*\([^)]*\)\s*\{\s*$/,
  ];
  let best = { size: 0, start: 0, head: '' };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!START.some(function (re) { return re.test(line); })) continue;
    let depth = 0;
    let end = -1;
    let started = false;
    for (let j = i; j < lines.length; j += 1) {
      const row = lines[j];
      for (let k = 0; k < row.length; k += 1) {
        if (row[k] === '{') { depth += 1; started = true; }
        else if (row[k] === '}') depth -= 1;
      }
      if (started && depth <= 0) { end = j; break; }
    }
    if (end < 0) continue;
    const size = end - i + 1;
    if (size > best.size) best = { size: size, start: i + 1, head: line.trim().slice(0, 80) };
  }
  return best;
}

function maxJsFn(src) {
  // Windows checkout and git archive must measure the same function boundaries.
  const lines = String(src || '').split(/\r?\n/);
  let max = 0;
  let cur = 0;
  let inFn = false;
  lines.forEach(function (line) {
    if (
      /^\s*(async\s+)?function\s/.test(line)
      || /=\s*(async\s+)?function\s*\(/.test(line)
      || /=\s*(async\s+)?\([^)]*\)\s*=>\s*\{/.test(line)
    ) {
      inFn = true;
      cur = 1;
      return;
    }
    if (inFn) {
      cur += 1;
      if (cur > max) max = cur;
      if (/^\}/.test(line) || /^\s{0,2}\}$/.test(line)) inFn = false;
    }
  });
  return max;
}

function maxJavaMethod(src) {
  const lines = String(src || '').split(/\n/);
  let max = 0;
  let depth = 0;
  let cur = 0;
  let inMethod = false;
  let pending = false;
  lines.forEach(function (line) {
    const trimmed = line.replace(/\/\/.*$/, '');
    if (!inMethod && !pending) {
      if (/^\s*(public|protected|private|static|final|synchronized|native)\b/.test(trimmed)
        && /\(/.test(trimmed)
        && !/;\s*$/.test(trimmed)
        && !/\b(if|for|while|switch|catch)\s*\(/.test(trimmed)) {
        pending = true;
        cur = 1;
      }
    } else if (pending && !inMethod) {
      cur += 1;
    }
    const open = (trimmed.match(/\{/g) || []).length;
    const close = (trimmed.match(/\}/g) || []).length;
    if (pending && open) {
      inMethod = true;
      pending = false;
      depth = open - close;
      if (depth <= 0) {
        if (cur > max) max = cur;
        inMethod = false;
        cur = 0;
      }
      return;
    }
    if (inMethod) {
      if (!pending) cur += 1;
      depth += open - close;
      if (depth <= 0) {
        if (cur > max) max = cur;
        inMethod = false;
        cur = 0;
        pending = false;
      }
    }
  });
  return max;
}

function measureSource(src, rel) {
  const java = /\.java$/i.test(rel);
  return {
    lines: countLines(src),
    maxFn: java ? maxJavaMethod(src) : maxJsFn(src),
  };
}

function measureFile(root, rel) {
  const abs = path.join(root, rel.replace(/\//g, path.sep));
  const src = fs.readFileSync(abs, 'utf8');
  return measureSource(src, rel);
}

function collectRatchetRels(root, map) {
  const out = [];
  const seen = {};
  (map.domains || []).forEach(function (d) {
    const rels = m.filesForDomain(root, d.id, map) || [];
    rels.forEach(function (rel) {
      if (!isRatchetRel(rel, map) || seen[rel]) return;
      seen[rel] = 1;
      out.push(rel);
    });
  });
  out.sort();
  return out;
}

function buildBaseline(root, map) {
  const files = {};
  collectRatchetRels(root, map).forEach(function (rel) {
    files[rel] = measureFile(root, rel);
  });
  return { version: 1, files: files };
}

function loadJson(abs) {
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

function headBaseline(root) {
  const r = spawnSync('git', ['show', 'HEAD:' + BASELINE_REL.replace(/\\/g, '/')], {
    encoding: 'utf8',
    cwd: root,
  });
  if (r.status !== 0) return null;
  try {
    return JSON.parse(String(r.stdout || ''));
  } catch (e) {
    return null;
  }
}

function workBaseline(root) {
  const abs = path.join(root, BASELINE_REL.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return null;
  try {
    return loadJson(abs);
  } catch (e2) {
    return null;
  }
}

const COPY = {
  grow: '代码质量下降：',
  newGod: '新文件超过质量上限：',
  raise: '基线上调：',
  missing: '质量基线缺少文件：',
  stale: '基线未随质量上升更新：',
  leftover: '基线残留已删文件：',
  mismatch: '基线与实测不一致：',
  noFile: '质量基线文件不存在',
};

function entry(obj, rel) {
  const files = obj && obj.files ? obj.files : {};
  return files[rel] || null;
}

/**
 * 构建产物豁免（2026-11-11 改成根因级）
 *
 * 原来这里是**枚举文件名**：`(?:[^/]*-island|vue-runtime)\.js`。
 * 于是「抽共享运行时」新增一个 vue-runtime.js 就漏了，被当手写代码审出 5 条 stmt-pack；
 * 白天在债务扫描上也犯过同一个错。枚举式修补的本质是「下次还会漏」——所以改成规则：
 *
 *   产物目录（ARTIFACT_DIRS）下的 .js 一律视为产物，
 *   只有明确列入手写名单的（宿主 / bridge / 工厂）才算手写。
 *
 * 新增产物文件不再需要改这里；新增**手写**文件到产物目录才需要加进 HANDWRITTEN。
 */
const ARTIFACT_DIRS = ['content/js/vue-islands/'];
const HANDWRITTEN_EXACT = ['bridge.js', 'island-host.js'];
const HANDWRITTEN_SUFFIX = /-(?:host|bridge)\.js$/;

function isModernPackArtifact(rel) {
  const p = String(rel || '').replace(/\\/g, '/');
  if (p.indexOf('mobile/www/') === 0) return true;            /* 镜像面整棵是产物 */
  const dir = ARTIFACT_DIRS.filter(function (d) { return p.indexOf(d) === 0; })[0];
  if (!dir) return false;
  const base = p.slice(dir.length);
  if (base.indexOf('/') >= 0) return false;                    /* 子目录不由这条管 */
  if (!/\.js$/.test(base)) return false;
  if (HANDWRITTEN_EXACT.indexOf(base) >= 0) return false;
  if (HANDWRITTEN_SUFFIX.test(base)) return false;
  return true;
}

function packedHits(src) {
  const out = [];
  String(src || '').split(/\n/).forEach(function (line, i) {
    const t = line.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');
    if (/\}\);\s*[A-Za-z_$]/.test(t)) out.push('stmt-pack:' + (i + 1));
    if (/\{\s*mod:\s*[^}]+\}\s*,\s*\{\s*mod:/.test(t)) out.push('mod-pack:' + (i + 1));
    if ((t.match(/<\/option>/g) || []).length >= 2) out.push('tag-pack:' + (i + 1));
  });
  return out;
}

function blankCount(src) {
  let n = 0;
  String(src || '').split(/\n/).forEach(function (line) {
    if (/^\s*$/.test(line)) n += 1;
  });
  return n;
}

function isStmtJoin(line) {
  let t = String(line || '').replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '');
  t = t.replace(/'(?:\\.|[^'])*'|"(?:\\.|[^"])*"/g, '""');
  if (/^\s*for\s*\(/.test(t)) return false;
  return /;\s*[A-Za-z_${</]/.test(t);
}

/**
 * §4.2-627：整份取回某一笔历史内容＝回退，不是「为过行数闸硬压行数」。
 * 判据不可伪造：新版必须与某一笔的该路径**逐字节相等**，挤行数永远凑不出这个等式。
 * 只在行数确实下降时才回查对象库，避免每次调用都跑 git。
 */
function isRevertToAncestor(root, rel, newSrc) {
  if (!root || !rel || typeof newSrc !== 'string') return null;
  const norm = newSrc.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const log = spawnSync('git', ['log', '--format=%H', '-n', '40', '--', rel], { cwd: root, encoding: 'utf8' });
  const refs = String(log.stdout || '').split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  for (let i = 0; i < refs.length; i++) {
    const shown = spawnSync('git', ['show', refs[i] + ':' + rel], { cwd: root, encoding: 'utf8', maxBuffer: 32e6 });
    if (shown.status !== 0) continue;
    const s = String(shown.stdout || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (s === norm) return refs[i];
  }
  return null;
}

function squeezeBlockers(hits) {
  return (hits || []).filter(function (h) { return h !== 'revert-to-ancestor'; });
}

function squeezeHits(oldSrc, newSrc, rel, ctx) {
  const out = [];
  if (typeof oldSrc !== 'string' || typeof newSrc !== 'string') return out;
  oldSrc = oldSrc.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  newSrc = newSrc.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (oldSrc === newSrc) return out;
  const name = rel || 'x.js';
  const oldMet = measureSource(oldSrc, name);
  const newMet = measureSource(newSrc, name);
  if (newMet.lines > oldMet.lines) return out;
  if (ctx && ctx.root && rel && isRevertToAncestor(ctx.root, rel, newSrc)) return ['revert-to-ancestor'];
  const peeled = oldMet.maxFn - newMet.maxFn >= 15;
  if (!peeled && blankCount(newSrc) < blankCount(oldSrc)) out.push('blank-drop');
  if (newMet.lines < oldMet.lines && oldSrc.replace(/\s+/g, '') === newSrc.replace(/\s+/g, '')) {
    out.push('ws-join');
  }
  if (peeled) return out;
  const bag = {};
  oldSrc.split(/\n/).forEach(function (line) {
    bag[line] = (bag[line] || 0) + 1;
  });
  const used = {};
  newSrc.split(/\n/).forEach(function (line, i) {
    const seen = used[line] || 0;
    if (seen < (bag[line] || 0)) {
      used[line] = seen + 1;
      return;
    }
    used[line] = seen + 1;
    if (isStmtJoin(line)) out.push('stmt-join:' + (i + 1));
  });
  return out;
}

function lineGrowthBlocked(now, old, godOpts) {
  if (!old || !(now.lines > old.lines)) return false;
  const godFile = Number((godOpts && godOpts.godFile) || 1500);
  if (isGodClass(old, godOpts)) return true;
  if (old.lines < godFile && now.lines >= godFile) return true;
  return false;
}

function fnGrowthBlocked(now, old, godOpts) {
  if (!old || !(now.maxFn > old.maxFn)) return false;
  const godFn = Number((godOpts && godOpts.godFn) || 150);
  if (now.maxFn <= godFn) return false;
  return true;
}

function worse(now, old, godOpts) {
  if (!old) return false;
  return lineGrowthBlocked(now, old, godOpts) || fnGrowthBlocked(now, old, godOpts);
}

function better(now, old) {
  if (!old) return false;
  /* 行数涨了不算质量上升：未过 150 函数块 / 1500 行时允许加行，禁止因 maxFn 略降误报 stale */
  if (now.lines > old.lines) return false;
  return now.lines < old.lines || now.maxFn < old.maxFn;
}

function same(a, b) {
  return a && b && a.lines === b.lines && a.maxFn === b.maxFn;
}

function isGodClass(met, opts) {
  const o = opts || {};
  const godFile = Number(o.godFile || 1500);
  const godFn = Number(o.godFn || 150);
  const doorFn = Number(o.doorFn || 50);
  if (!met) return false;
  if (met.maxFn > godFn) return true;
  if (met.lines >= godFile && met.maxFn > doorFn) return true;
  return false;
}

/**
 * 棘轮判据。2026-11-28 主人令：上帝类／行数硬线**退役**——不再因涨行/超函数/新文件超上限
 * 卡发版（"很多次发版都被这个卡"）。退役靠 opts.retireLimits=true 激活，默认 false 保留老判据
 * 以便自证/回滚；由 tenonrail-quality-scan.cjs 从 scan-rules.retireGodLimits 传入。
 * 边界：isGodClass 判定函数本身**不退役**——分析器触发自动拆分、plan-live、split-machine 仍要用它；
 * 只退役棘轮里"超线即判红"这一用途。账目一致性（missing/mismatch/raise/stale）照旧判红。
 */
function checkRatchet(opts) {
  const fails = [];
  const retireLimits = !!(opts && opts.retireLimits);
  const godFile = Number(opts.godFile || 1500);
  const godFn = Number(opts.godFn || 150);
  const doorFn = Number(opts.doorFn || 50);
  const godOpts = { godFile: godFile, godFn: godFn, doorFn: doorFn };
  const head = opts.head;
  const work = opts.work;
  const measured = opts.measured || {};
  const rels = opts.rels || Object.keys(measured);
  if (!work || !work.files) {
    fails.push(COPY.noFile);
    return fails;
  }
  if (!head || !head.files) {
    rels.forEach(function (rel) {
      const now = measured[rel];
      const wb = entry(work, rel);
      if (!now) return;
      if (!wb) fails.push(COPY.missing + rel);
      else if (!same(now, wb)) fails.push(COPY.mismatch + rel);
    });
    return fails;
  }
  rels.forEach(function (rel) {
    const now = measured[rel];
    if (!now) return;
    const hb = entry(head, rel);
    const wb = entry(work, rel);
    if (!hb) {
      /* 退役后：新文件超上限不再判红（质量靠自动拆分兜底，不靠硬卡行数） */
      if (!retireLimits && isGodClass(now, godOpts)) {
        fails.push(COPY.newGod + rel + ' 行' + now.lines + ' 函数块' + now.maxFn);
      }
      if (!wb) fails.push(COPY.missing + rel);
      else if (!same(now, wb)) fails.push(COPY.mismatch + rel);
      return;
    }
    /* 退役后：涨行/涨函数块不再判红；worse 仍用于 raise（私自上调基线）与账目一致性。 */
    if (!retireLimits && worse(now, hb, godOpts)) {
      if (hb.maxFn <= 20 && hb.lines <= 20 && now.maxFn > hb.maxFn && now.maxFn <= godFn && now.lines <= godFile) {
        if (!wb) fails.push(COPY.missing + rel);
        else if (!same(now, wb)) fails.push(COPY.mismatch + rel);
        return;
      }
      var note = ' 行' + now.lines + '>' + hb.lines + ' 函数块' + now.maxFn + '>' + hb.maxFn;
      if (now.lines > hb.lines && !(now.maxFn > hb.maxFn)) {
        note += '（最大函数块未涨，先看空行或文件顶层语句）';
      } else if (now.maxFn > hb.maxFn) {
        /* 2026-11-24（主人令：度量必须有定位）：把**真实最大函数**的名字与起始行写进红文本，
           否则只会说「函数块变长」，人还得自己找。顺带暴露 maxFn 的度量偏差。 */
        var loc = '';
        try {
          var info = maxJsFnInfo(now.src || '');
          if (info && info.size) loc = '　最大函数 @L' + info.start + ' ' + info.head + '（真实 ' + info.size + ' 行）';
        } catch (eLoc) { loc = ''; }
        note += '（最大函数块变长）' + loc;
      }
      fails.push(COPY.grow + rel + note);
    }
    if (wb && worse(wb, hb, godOpts) && !worse(now, hb, godOpts)) {
      fails.push(COPY.raise + rel);
    }
    if (better(now, hb)) {
      if (!wb || !same(now, wb)) fails.push(COPY.stale + rel);
    } else if (wb && !same(wb, hb) && !better(now, hb) && !worse(now, hb, godOpts)) {
      if (worse(wb, hb, godOpts)) fails.push(COPY.raise + rel);
    }
  });
  return fails;
}

/**
 * 基线能不能「自动跟账」（2026-11-11）：
 *   只允许三类自动重写——缺件（新文件入库要登记）、上升（质量变好、基线没跟上）、残留（文件已删）。
 *   这三类都是「账本没跟上现实」，不是「质量下降」。
 *   grow（下降）、newGod（新文件超上限）、raise（私自上调基线）、mismatch（与实测不一致）
 *   一律拒绝，必须人来判——否则棘轮就成了一张随时可以自己改的欠条。
 */
function isSafeToRewrite(fails) {
  const SAFE = [COPY.missing, COPY.stale, COPY.leftover];
  const list = fails || [];
  if (!list.length) return false;
  return list.every(function (m) {
    const s = String(m);
    return SAFE.some(function (pre) { return s.indexOf(pre) === 0; });
  });
}

function checkBaselineLeftovers(work, liveRels) {
  const fails = [];
  if (!work || !work.files) return fails;
  const live = {};
  (liveRels || []).forEach(function (r) { live[r] = 1; });
  Object.keys(work.files).forEach(function (rel) {
    if (!live[rel]) fails.push(COPY.leftover + rel);
  });
  return fails;
}

module.exports = {
  BASELINE_REL,
  COPY,
  maxJsFnInfo,
  isRatchetRel,
  isModernPackArtifact,
  isSafeToRewrite,
  countLines,
  measureSource,
  measureFile,
  collectRatchetRels,
  buildBaseline,
  headBaseline,
  workBaseline,
  checkRatchet,
  checkBaselineLeftovers,
  isGodClass,
  isModernPackArtifact,
  packedHits,
  squeezeHits,
  squeezeBlockers,
  isRevertToAncestor,
  maxJsFn,
  maxJavaMethod,
};
