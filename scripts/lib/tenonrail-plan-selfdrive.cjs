'use strict';

/**
 * 自查驱动（扩 §4.2-513）。--check 不看文档版本。
 * 依据必须落在目标原文里，并且那一行写着这一处的路径或符号。
 */

const fs = require('fs');
const path = require('path');
const callers = require('./tenonrail-plan-callers.cjs');

const ROOT = path.join(__dirname, '..', '..');
const SKIP_DIR = callers && {
  node_modules: 1, www: 1, build: 1, dist: 1, '.gradle': 1,
  coverage: 1, intermediates: 1, '.git': 1
};
const FLAG_ROOTS = ['content', 'api', 'includes', 'mobile'];
const EXT = { '.js': 1, '.cjs': 1, '.mjs': 1, '.php': 1, '.java': 1 };
const FLAG_SKIP = {
  track: 1, opts: 1, global: 1, function: 1, return: 1, const: 1, true: 1,
  false: 1, null: 1, home: 1, name: 1, type: 1, from: 1, next: 1, focus: 1,
  scope: 1, start: 1, state: 1, item: 1, data: 1, error: 1, local: 1, this: 1,
  apply: 1, call: 1, bind: 1, then: 1, catch: 1, value: 1, index: 1,
  reason: 1, trackId: 1, message: 1, source: 1, persist: 1, extra: 1
};
function needsSelfDrive() {
  return true;
}

function sectionOf(md, title) {
  const re = new RegExp('^##\\s*' + title + '\\s*$', 'im');
  const m = re.exec(String(md || ''));
  if (!m) return '';
  const rest = md.slice(m.index + m[0].length);
  const next = rest.search(/^##\s+/m);
  return next < 0 ? rest : rest.slice(0, next);
}

function goalText(md) {
  const src = String(md || '');
  const head = src.split(/^## /m)[0];
  const sections = ['已拍板', '明确不做', '更合适', '禁止岔路', '修法对照', '逻辑链', '分刀', '禁止项清单'].map(function (t) {
    return sectionOf(src, t);
  }).join('\n');
  const labels = [];
  src.split('\n').forEach(function (line) {
    if (line.indexOf('更合适') >= 0 || line.indexOf('禁止岔路') >= 0 || line.indexOf('明确不做') >= 0) {
      labels.push(line);
    }
  });
  return head + '\n' + sections + '\n' + labels.join('\n');
}

function wholeToken(text, word) {
  if (!word) return false;
  const re = new RegExp('(?:^|[^A-Za-z0-9_])' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?:[^A-Za-z0-9_]|$)');
  return re.test(String(text || ''));
}

function basisAnchored(md, quote, symbol, site) {
  const src = String(quote || '');
  if (!src || String(md || '').indexOf(src) < 0) return false;
  if (site && src.indexOf(site) >= 0) return true;
  const sym = String(symbol || '');
  const tail = sym.split('.').pop();
  return wholeToken(src, sym) || wholeToken(src, tail);
}

function maskFences(text) {
  return String(text || '').replace(/```[\s\S]*?```/g, '\n');
}

function proseFlags(md) {
  const src = String(md || '');
  const blob = maskFences(['分刀', '修法对照', '论证', '逻辑链', '实现细节', '已拍板', '函数推演', '实施预演', '精确实现'].map(function (t) {
    return sectionOf(src, t);
  }).join('\n'));
  const seen = {};
  function take(re) {
    let m;
    while ((m = re.exec(blob))) {
      if (m[1].length >= 4 && !FLAG_SKIP[m[1]]) seen[m[1]] = 1;
    }
  }
  take(/([A-Za-z_][A-Za-z0-9_]*)\s*:/g);
  take(/(?:opts|lo)\.([A-Za-z_][A-Za-z0-9_]*)/g);
  return Object.keys(seen);
}

function paragraphsOf(md) {
  const out = [];
  let buf = [];
  function flush() {
    if (buf.length) out.push(buf);
    buf = [];
  }
  maskFences(md).split('\n').forEach(function (line) {
    const raw = String(line || '');
    if (!raw.trim()) { flush(); return; }
    if (raw.trim().charAt(0) === '|') {
      flush();
      out.push([raw]);
      return;
    }
    buf.push(raw);
  });
  flush();
  return out;
}

function ifSites(root, site, number) {
  const bits = String(site || '').split(':');
  const lineNo = Number(bits.pop());
  const rel = bits.join(':');
  if (!rel || !lineNo) return [];
  let text = '';
  try { text = fs.readFileSync(path.join(root || ROOT, rel), 'utf8'); } catch (e) { return []; }
  const lines = text.split(/\r?\n/);
  const idx = lineNo - 1;
  let start = idx;
  for (let i = idx; i >= 0 && i >= idx - 80; i--) {
    if (!/function\b/.test(lines[i])) continue;
    const endTry = callers.braceEnd(lines, i);
    if (endTry >= idx) { start = i; break; }
  }
  const end = callers.braceEnd(lines, start);
  const vars = {};
  const numRe = new RegExp('([A-Za-z_$][\\w$]*)\\s*=\\s*' + number + '\\b');
  for (let i = start; i <= end && i < lines.length; i++) {
    const hit = numRe.exec(lines[i]);
    if (hit) vars[hit[1]] = 1;
  }
  const found = [];
  for (let i = start; i <= end && i < lines.length; i++) {
    if (!/\bif\b/.test(lines[i])) continue;
    if (lines[i].indexOf(String(number)) >= 0) {
      found.push(rel + ':' + (i + 1));
      continue;
    }
    const named = Object.keys(vars).some(function (name) {
      return wholeToken(lines[i], name);
    });
    if (named) found.push(rel + ':' + (i + 1));
  }
  return found;
}

function numberSites(md, root) {
  const items = [];
  const numRe = /(?:maxMs\s*=\s*|满\s*)(\d{2,4})|(\d{2,4})\s*(?:ms|毫秒)/g;
  const pathRe = /((?:content|api|includes|mobile|scripts)\/[A-Za-z0-9_./-]+\.(?:js|cjs|mjs|php|java)):(\d+)/g;
  paragraphsOf(md).forEach(function (buf) {
    const para = buf.join('\n');
    const nums = [];
    const nr = new RegExp(numRe.source, 'g');
    let nm;
    while ((nm = nr.exec(para))) nums.push(nm[1] || nm[2]);
    if (!nums.length) return;
    const pr = new RegExp(pathRe.source, 'g');
    let m;
    while ((m = pr.exec(para))) {
      const site = m[1] + ':' + m[2];
      nums.forEach(function (n) {
        items.push({ kind: '数字', symbol: n, site: site });
        ifSites(root, site, n).forEach(function (ifSite) {
          items.push({ kind: '数字', symbol: n, site: ifSite });
        });
      });
    }
  });
  return items;
}

function locateLine(root, file, raw, near) {
  const want = String(raw || '').replace(/^\s/, '').trim();
  if (!want || want === '{' || want === '}' || want.length < 12) return 0;
  let text = '';
  try { text = fs.readFileSync(path.join(root || ROOT, file), 'utf8'); } catch (e) { return 0; }
  const lines = text.split(/\r?\n/);
  let best = 0;
  let dist = 1e9;
  lines.forEach(function (line, i) {
    if (line.trim() !== want) return;
    const d = Math.abs(i + 1 - near);
    if (d < dist) { dist = d; best = i + 1; }
  });
  return best;
}

function changedSites(md, root) {
  const items = [];
  String(md || '').split('```diff').slice(1).forEach(function (block) {
    const end = block.indexOf('```');
    const body = (end < 0 ? block : block.slice(0, end)).split('\n');
    let file = '';
    let near = 1;
    let pending = false;
    let sawDel = false;
    body.forEach(function (line) {
      const plus = /^\+\+\+\s+b\/(\S+)/.exec(line);
      if (plus) { file = plus[1]; pending = false; sawDel = false; return; }
      const at = /^@@\s+-(\d+)/.exec(line);
      if (at) { near = Number(at[1]); pending = false; sawDel = false; return; }
      if (!file || line.indexOf('---') === 0) return;
      const mark = line.charAt(0);
      if (mark === '-') {
        const hit = locateLine(root, file, line.slice(1), near);
        if (hit) items.push({ kind: '改行', symbol: file.split('/').pop().replace(/\.\w+$/, ''), site: file + ':' + hit });
        near += 1;
        sawDel = true;
        pending = false;
        return;
      }
      if (mark === '+') {
        if (!sawDel) pending = true;
        return;
      }
      const ctx = line.charAt(0) === ' ' ? line.slice(1) : line;
      if (pending) {
        const hit = locateLine(root, file, ctx, near);
        if (hit) items.push({ kind: '改行', symbol: file.split('/').pop().replace(/\.\w+$/, ''), site: file + ':' + hit });
      }
      pending = false;
      sawDel = false;
      near += 1;
    });
  });
  return items;
}

function newFlags(md) {
  const plus = {};
  const minus = {};
  function grab(line, bag) {
    const re = /(?:opts|lo)\.([A-Za-z_][A-Za-z0-9_]*)/g;
    let m;
    while ((m = re.exec(line))) bag[m[1]] = 1;
  }
  String(md || '').split('```diff').slice(1).forEach(function (block) {
    const end = block.indexOf('```');
    const body = end < 0 ? block : block.slice(0, end);
    body.split(/\n/).forEach(function (line) {
      if (line.charAt(0) === '+') grab(line, plus);
      else if (line.charAt(0) === '-') grab(line, minus);
    });
  });
  return Object.keys(plus).filter(function (k) { return !minus[k] && !FLAG_SKIP[k]; });
}

function diffBody(md) {
  return String(md || '').split('```diff').slice(1).map(function (block) {
    const end = block.indexOf('```');
    return end < 0 ? block : block.slice(0, end);
  }).join('\n');
}

function changedDiff(md) {
  const lines = [];
  diffBody(md).split('\n').forEach(function (line) {
    const mark = line.charAt(0);
    if ((mark !== '+' && mark !== '-') || line.indexOf('+++') === 0 || line.indexOf('---') === 0) return;
    lines.push(line.slice(1));
  });
  return lines.join('\n');
}

function diffFlags(md) {
  const seen = {};
  const re = /([A-Za-z_][A-Za-z0-9_]*)\s*:/g;
  let m;
  const body = changedDiff(md);
  while ((m = re.exec(body))) {
    if (m[1].length >= 4 && !FLAG_SKIP[m[1]]) seen[m[1]] = 1;
  }
  return Object.keys(seen);
}

function diffFns(md) {
  const seen = {};
  const re = /function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  diffBody(md).split('\n').forEach(function (line) {
    if (line.indexOf('@@') === 0 || line.indexOf('---') === 0 || line.indexOf('+++') === 0) return;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(line))) {
      if (m[1].length >= 4 && !FLAG_SKIP[m[1]]) seen[m[1]] = 1;
    }
  });
  return Object.keys(seen);
}

function indexFlags(root, flags) {
  const hits = Object.create(null);
  flags.forEach(function (flag) { hits[flag] = []; });
  if (!flags.length) return hits;
  function walk(dir) {
    let names;
    try { names = fs.readdirSync(dir); } catch (e) { return; }
    names.forEach(function (name) {
      if (SKIP_DIR[name]) return;
      const abs = path.join(dir, name);
      if (abs.replace(/\\/g, '/').indexOf('/assets/public/') >= 0) return;
      let st;
      try { st = fs.statSync(abs); } catch (e2) { return; }
      if (st.isDirectory()) {
        walk(abs);
        return;
      }
      if (!EXT[path.extname(name).toLowerCase()]) return;
      let text = '';
      try { text = fs.readFileSync(abs, 'utf8'); } catch (e3) { return; }
      const rel = path.relative(root, abs).replace(/\\/g, '/');
      const re = /(?:^|[^\w.])([A-Za-z_][A-Za-z0-9_]*)\s*:/g;
      text.split(/\r?\n/).forEach(function (line, i) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(line))) {
          if (hits[m[1]]) hits[m[1]].push(rel + ':' + (i + 1));
        }
      });
    });
  }
  const base = root || ROOT;
  FLAG_ROOTS.forEach(function (r) { walk(path.join(base, r)); });
  return hits;
}

function choiceLine(md, site) {
  const lines = String(md || '').split(/\n/);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].indexOf(site) < 0) continue;
    if (lines[i].indexOf('取舍：要改') >= 0 || lines[i].indexOf('取舍：不改') >= 0) return lines[i];
  }
  return '';
}

function collect(md, root) {
  const base = root || ROOT;
  const items = [];
  callers.symbolsOf(md).forEach(function (symbol) {
    callers.callerSites(base, symbol).forEach(function (site) {
      items.push({ kind: '调用', symbol: symbol, site: site });
    });
  });
  const fresh = {};
  newFlags(md).forEach(function (flag) { fresh[flag] = 1; });
  const named = diffFlags(md).concat(proseFlags(md));
  const flags = named.slice();
  Object.keys(fresh).forEach(function (flag) {
    if (flags.indexOf(flag) < 0) flags.push(flag);
  });
  const indexed = indexFlags(base, flags);
  flags.forEach(function (flag) {
    const sites = indexed[flag] || [];
    if (!sites.length) {
      if (fresh[flag]) items.push({ kind: '新旗标未写入', symbol: flag, site: '' });
      return;
    }
    sites.forEach(function (site) {
      items.push({ kind: '旗标', symbol: flag, site: site });
    });
  });
  diffFns(md).forEach(function (fn) {
    callers.callerSites(base, fn).forEach(function (site) {
      items.push({ kind: '调用', symbol: fn, site: site });
    });
  });
  numberSites(md, base).forEach(function (it) { items.push(it); });
  const have = {};
  items.forEach(function (it) { if (it.site) have[it.site] = 1; });
  changedSites(md, base).forEach(function (it) {
    if (have[it.site]) return;
    have[it.site] = 1;
    items.push(it);
  });
  const seen = {};
  return items.filter(function (it) {
    const k = it.kind + '|' + it.symbol + '|' + it.site;
    if (seen[k]) return false;
    seen[k] = 1;
    return true;
  });
}

function snippet(root, site, span) {
  const bits = String(site || '').split(':');
  const lineNo = Number(bits.pop());
  const rel = bits.join(':');
  if (!rel || !lineNo) return '';
  let text = '';
  try { text = fs.readFileSync(path.join(root || ROOT, rel), 'utf8'); } catch (e) { return ''; }
  const lines = text.split(/\r?\n/);
  const pad = span || 2;
  const from = Math.max(0, lineNo - 1 - pad);
  return lines.slice(from, lineNo + pad).join('\n');
}

function judge(md, fails, root) {
  const src = String(md || '');
  const goals = goalText(src);
  const base = root || ROOT;
  collect(src, base).forEach(function (it) {
    if (it.kind === '新旗标未写入') {
      const diffs = src.split('```diff').slice(1).join('\n');
      if (diffs.indexOf(it.symbol + ':') < 0 && diffs.indexOf(it.symbol + ' =') < 0) {
        fails.push('新旗标 ' + it.symbol + ' 现网没有写入，精确实现也没写它（规范 §4.2-513）');
      }
      return;
    }
    if (it.kind === '旗标过宽' || it.kind === '调用过宽') {
      const label = it.kind + '：`' + it.symbol + '`';
      if (src.indexOf(label) < 0) {
        fails.push(it.kind + '：' + it.symbol + ' 有 ' + it.n + ' 处。方案要写 ' + label + ' 并写范围（规范 §4.2-513）');
      }
      return;
    }
    const row = choiceLine(src, it.site);
    if (!row) {
      fails.push('调用取舍未写：' + it.kind + ' ' + it.symbol + ' ' + it.site + '（规范 §4.2-513）');
      return;
    }
    const basis = /依据：`([^`]+)`/.exec(row);
    if (!basis || goals.indexOf(basis[1]) < 0) {
      fails.push('取舍依据不在方案目标里：' + it.site + '（规范 §4.2-513）');
      return;
    }
    if (!basisAnchored(src, basis[1], it.symbol, it.site)) {
      fails.push('取舍依据对不上这一处：' + it.site + '（依据原文里要有这一处的路径或符号，规范 §4.2-513）');
    }
  });
}

function checkSelfDrive(md, fails, root) {
  judge(md, fails, root);
}

function report(md, root) {
  const base = root || ROOT;
  const goals = goalText(md).replace(/\s+/g, ' ').trim().slice(0, 500);
  const lines = [];
  lines.push('目标摘录：' + goals);
  lines.push('');
  collect(md, base).forEach(function (it) {
    if (!it.site) {
      lines.push('【' + it.kind + '】' + it.symbol + (it.n ? ' ' + it.n + ' 处' : ''));
      return;
    }
    const row = choiceLine(md, it.site);
    lines.push('【' + it.kind + '】' + it.symbol + ' ' + it.site + (row ? ' 已写取舍' : ' 待论证'));
    const code = snippet(base, it.site, it.kind === '数字' ? 12 : 2);
    if (code) lines.push(code);
    if (!row) {
      lines.push('写回一行：`取舍：不改` `' + it.site + '` `依据：方案目标里的原句`');
    }
    lines.push('');
  });
  return lines.join('\n');
}

function selfCheck() {
  const out = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) out.push('[OK] ' + name);
    else { ok = false; out.push('[FAIL] ' + name); }
  }
  const sample = [
    '文档版本：2026-10-21g',
    '## 已拍板',
    '只按下那一首',
    '无飞不空转满 600 content/js/tenonrailCutMissHit.js:36',
    '开屏只走正门',
    '## 修法对照',
    '| 更合适：切曲与空闲预取不传 press |',
    '## 逻辑链',
    '| 禁止岔路 | 不传 press |',
    '## 分刀',
    'armEngine: 1',
    '## 精确实现',
    '```diff',
    '+        if (Number(opts.press) === 1) return false;',
    '+        { armEngine: 1, press: 1 }',
    '```',
    '穷扫：',
    '穷扫符号：`isPrefetch`'
  ].join('\n');
  pass('更合适不在独立标题里也能当依据', goalText(sample).indexOf('切曲与空闲预取不传 press') >= 0);
  pass('禁止岔路不在独立标题里也能当依据', goalText(sample).indexOf('不传 press') >= 0);
  const open = [];
  checkSelfDrive(sample, open, ROOT);
  pass('没写取舍会红', open.some(function (f) { return f.indexOf('调用取舍未写') >= 0; }));
  pass('空闲预取的 armEngine 被拿来论证', open.some(function (f) { return f.indexOf('tenonrailHomeIdleAhead.js') >= 0; }));
  pass('毫秒数和路径写在同一行就要论证', open.some(function (f) { return f.indexOf('tenonrailCutMissHit.js:36') >= 0; }));
  pass('打包副本不拿来论证', open.every(function (f) { return f.indexOf('assets/public/') < 0; }));
  pass('旧文档版本也要取舍', open.length > 0);
  const rows = collect(sample, ROOT).filter(function (it) { return it.site; });
  const goalLine = '只按下那一首 ' + rows.map(function (it) {
    return it.symbol + ' ' + it.site;
  }).join(' ');
  const withGoal = sample.replace('只按下那一首', goalLine);
  const again = collect(withGoal, ROOT).filter(function (it) { return it.site; });
  const filled = withGoal + '\n' + again.map(function (it) {
    return '取舍：不改 ' + it.site + ' 依据：`' + goalLine + '`';
  }).join('\n');
  const closed = [];
  checkSelfDrive(filled, closed, ROOT);
  pass('依据那一行写着路径或符号就不红', closed.length === 0);
  const stray = withGoal + '\n' + again.map(function (it) {
    return '取舍：不改 ' + it.site + ' 依据：`开屏只走正门`';
  }).join('\n');
  const loose = [];
  checkSelfDrive(stray, loose, ROOT);
  pass('依据对不上这一处会红', loose.some(function (f) { return f.indexOf('对不上') >= 0; }));
  pass('同一行的另一句不算依据', basisAnchored('列表仍 MAX=4 armEngine', '列表仍 MAX=4', 'armEngine', 'content/js/a.js:1') === false);
  pass('press 不是 pressPrefetch', basisAnchored('保持 pressPrefetch', '保持 pressPrefetch', 'press', 'content/js/a.js:1') === false);
  pass('依据原文写了符号就算', basisAnchored('只改 armEngine', '只改 armEngine', 'armEngine', 'content/js/a.js:1') === true);
  const split = numberSites('满 600\ncontent/js/tenonrailCutMissHit.js:32\n', ROOT);
  pass('毫秒数和路径隔一行也要论证', split.some(function (it) { return it.site.indexOf('tenonrailCutMissHit.js') === 0 || it.site.indexOf('content/js/tenonrailCutMissHit.js:') === 0; }));
  pass('装着这个数的 if 也要论证', split.some(function (it) {
    const n = Number(String(it.site).split(':').pop());
    const line = fs.readFileSync(path.join((function(){try{var p=require('./tenonrail-project-config.cjs').project();return String((p&&p.projectHome)||'').replace(/\\/g,'/')||ROOT}catch(e){return ROOT}})(), 'content/js/tenonrailCutMissHit.js'), 'utf8').split(/\n/)[n - 1] || '';
    return line.indexOf('if') >= 0 && line.indexOf('maxMs') >= 0;
  }));
  const table = [
    '| A | 并不空转满 600 |',
    '| B | `content/js/tenonrailLoadCut.js:51` |'
  ].join('\n');
  pass('表格另一行的路径不配这个数', numberSites(table, ROOT).every(function (it) {
    return it.site.indexOf('tenonrailLoadCut.js') < 0;
  }));
  const speed = fs.readFileSync(path.join(ROOT, 'docs/鲁班锁-全站速度优化实施方案.md'), 'utf8');
  const speedNums = numberSites(speed, ROOT);
  pass('速度方案的 600 不配到切曲行', speedNums.every(function (it) { return it.site.indexOf('tenonrailLoadCut.js') < 0; }));
  const speedCuts = changedSites(speed, ROOT);
  pass('删 release 的那一行要论证', speedCuts.some(function (it) { return it.site === 'content/js/tenonrailContentNav.js:90'; }));
  pass('setFocus 那一行不算改行', speedCuts.every(function (it) { return it.site !== 'content/js/tenonrailContentNav.js:91'; }));
  pass('afterMiss 的 waitHit 行要论证', speedCuts.some(function (it) {
    return it.site.indexOf('content/js/tenonrailCutMissHit.js:') === 0 && it.site !== 'content/js/tenonrailCutMissHit.js:36';
  }));
  pass('isPrefetch 函数体要论证', speedCuts.some(function (it) { return it.site.indexOf('content/js/tenonrailPlayDirectFetch.js:') === 0; }));
  const forged = withGoal + '\n' + again.map(function (it) {
    return '取舍：要改 ' + it.site + ' 依据：`仓库里没有这句`';
  }).join('\n');
  const bad = [];
  checkSelfDrive(forged, bad, ROOT);
  pass('依据不在目标里会红', bad.some(function (f) { return f.indexOf('依据不在') >= 0; }));
  return { ok: ok, lines: out };
}

module.exports = {
  needsSelfDrive: needsSelfDrive,
  collect: collect,
  checkSelfDrive: checkSelfDrive,
  judge: judge,
  report: report,
  selfCheck: selfCheck
};

if (require.main === module) {
  const r = selfCheck();
  r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
  process.exit(r.ok ? 0 : 1);
}
