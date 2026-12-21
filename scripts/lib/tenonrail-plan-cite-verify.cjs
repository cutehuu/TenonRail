'use strict';

/**
 * 方案路径:行号现网回读（规范 §4.2-537 ≥bb）。
 * 剥变更日志后：凡产品树 `路径:行号` 须行号在现网文件内；
 * `路径:行号` 紧邻反引号原文时，原文须落在该行±2（精确实现/实施预演节只核范围，因含目标字面）。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer } = require('./tenonrail-impl-audit.cjs');

// §4.2-632：闸/工具文件（scripts|regression）的证据面同样要回读——只认产品前缀时，
// 纯闸刀方案里的 path:line 全部免检。实测放宽零倒退（15 份在审方案 73 条此类引用全可落）。
const CITE_RE =
  /((?:content|api|includes|mobile|scripts|regression)\/[\w./-]+\.(?:js|php|java|css|cjs)):(\d+)(?:-(\d+))?/g;
// 行号与反引号之间必须有空白，避免 `` `path:line` | 说明 `` 把收尾反引号当原文
const PAIR_RE =
  /((?:content|api|includes|mobile|scripts|regression)\/[\w./-]+\.(?:js|php|java|css|cjs)):(\d+)(?:-(\d+))?[ \t]+`([^`]{4,200})`/g;

function needsCiteVerify(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-09') return true;
  return day === '2026-10-09' && letter >= 'bb';
}

function stripSections(md, titleRe) {
  let src = String(md || '');
  const re = new RegExp('^##\\s*(?:' + titleRe + ')\\s*$', 'im');
  for (;;) {
    const m = re.exec(src);
    if (!m) break;
    const start = m.index;
    const after = src.slice(start + m[0].length);
    const next = after.search(/^##\s+/m);
    const end = next < 0 ? src.length : start + m[0].length + next;
    src = src.slice(0, start) + '\n' + src.slice(end);
    re.lastIndex = 0;
  }
  return src;
}

/** 2026-10-21j 起：精确实现散文里的行号要回读。更早的稿仍整段拿掉，避免旧稿目标字面误红。 */
function needsExactCite(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-21') return true;
  return day === '2026-10-21' && letter >= 'j';
}

/** ```diff 围栏整段不参与行号回读。先剥 \\r，否则 Windows 行尾让围栏行匹配失败，补丁行会漏进扫面。收尾必须是单独一行 ```，与 parseReviewBlocks 同一条。 */
function maskDiffFences(section) {
  const lines = String(section || '').replace(/\r/g, '').split('\n');
  let inDiff = false;
  const out = [];
  lines.forEach(function (l) {
    if (/^```diff[ \t]*$/.test(l)) { inDiff = true; return; }
    if (inDiff && /^```[ \t]*$/.test(l)) { inDiff = false; return; }
    if (inDiff) return;
    out.push(l);
  });
  return out.join('\n');
}

function planOpened(md) {
  return /状态：\s*已开刀/.test(String(md || ''));
}

function extractSection(md, title) {
  const re = new RegExp('^##\\s*' + title + '[^\\n]*$', 'im');
  const m = re.exec(String(md || ''));
  if (!m) return '';
  const rest = md.slice(m.index + m[0].length);
  const next = rest.search(/^##\s+/m);
  return md.slice(m.index, next < 0 ? md.length : m.index + m[0].length + next);
}

function bodyForScan(md) {
  if (planOpened(md)) {
    let exact = extractSection(md, '精确实现');
    if (!needsExactCite(planDocVer(md))) exact = '';
    else exact = maskDiffFences(exact);
    return exact + '\n' + extractSection(md, '开刀清单');
  }
  let src = stripSections(md, '变更日志');
  if (needsExactCite(planDocVer(md))) {
    src = src.replace(/^##\s*精确实现[\s\S]*?(?=^##\s+)/im, function (sec) {
      return maskDiffFences(sec);
    });
  } else {
    src = src.replace(/^##\s*精确实现[\s\S]*?(?=^##\s+)/im, '## 精确实现\n');
  }
  src = src.replace(/^##\s*实施预演[\s\S]*?(?=^##\s+)/im, '## 实施预演\n');
  return src;
}

function checkCiteVerify(md, opts) {
  const fails = [];
  if (!needsCiteVerify(planDocVer(md))) return fails;
  const root = (opts && opts.root) || path.join(__dirname, '..', '..');
  const body = bodyForScan(md);
  const maxFail = (opts && opts.maxFail) || 25;
  let nFail = 0;
  const fileCache = Object.create(null);

  function fileLines(rel) {
    if (fileCache[rel]) return fileCache[rel];
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) {
      fileCache[rel] = { miss: true, lines: [] };
      return fileCache[rel];
    }
    fileCache[rel] = { miss: false, lines: fs.readFileSync(abs, 'utf8').split(/\r?\n/) };
    return fileCache[rel];
  }

  function pushFail(msg) {
    if (nFail >= maxFail) return;
    fails.push(msg);
    nFail++;
    if (nFail === maxFail) {
      fails.push('路径:行号现网回读失败已达 ' + maxFail + ' 条，其余省略（规范 §4.2-537 bb）');
    }
  }

  // 1) 所有引用：范围
  const boundSeen = new Set();
  let bm;
  CITE_RE.lastIndex = 0;
  while ((bm = CITE_RE.exec(body))) {
    const rel = bm[1];
    const a = Number(bm[2]);
    const b = bm[3] ? Number(bm[3]) : a;
    const bk = rel + ':' + a + '-' + b;
    if (boundSeen.has(bk)) continue;
    boundSeen.add(bk);
    if (a > b) {
      pushFail('行号范围颠倒：' + rel + ':' + a + '-' + b + '（规范 §4.2-537 bb 现网回读）');
      continue;
    }
    const fl = fileLines(rel);
    if (fl.miss) {
      pushFail('路径不存在：' + rel + '（规范 §4.2-537 bb 现网回读）');
      continue;
    }
    if (a < 1 || b > fl.lines.length) {
      pushFail(
        '行号越界：' + rel + ':' + a + (b !== a ? '-' + b : '') +
        '（文件 ' + fl.lines.length + ' 行）（规范 §4.2-537 bb 现网回读）'
      );
    }
  }

  // 2) 紧邻反引号对：原文
  let pm;
  PAIR_RE.lastIndex = 0;
  const pairSeen = new Set();
  while ((pm = PAIR_RE.exec(body))) {
    if (nFail >= maxFail) break;
    const rel = pm[1];
    const a = Number(pm[2]);
    const b = pm[3] ? Number(pm[3]) : a;
    const tick = pm[4];
    if (/…|\.\.\./.test(tick)) continue; // 省略号=非可贴抄原文
    if (/^\s*\|/.test(tick)) continue; // 表单元格噪声
    if (!/[(){};=._]|function |return |var |const |let |if \(/.test(tick)) continue;
    if (/^[\u4e00-\u9fff\s，。；：、→|]+$/.test(tick)) continue;
    const pk = rel + ':' + a + '`' + tick + '`';
    if (pairSeen.has(pk)) continue;
    pairSeen.add(pk);
    const fl = fileLines(rel);
    if (fl.miss || a < 1 || b > fl.lines.length || a > b) continue; // 已报范围
    const slice = fl.lines.slice(Math.max(0, a - 3), Math.min(fl.lines.length, b + 2)).join('\n');
    if (slice.indexOf(tick) < 0) {
      pushFail(
        '原文不在现网 ' + rel + ':' + a +
        ' 附近：`' + tick.slice(0, 72) + (tick.length > 72 ? '…' : '') +
        '`（规范 §4.2-537 bb 现网回读）'
      );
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
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'rail-cite-'));
  try {
  const real = 'content/js/tenonrailLoadCut.js';
  const file = path.join(root,real);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,Array.from({length:60},(_,i)=>'const row'+i+' = '+(i+1)+';').join('\n'));
  const L = fs.readFileSync(path.join(root, real), 'utf8').split(/\r?\n/);
  const n = 29;
  const bit = String(L[n - 1] || '').replace(/^\s+/, '').slice(0, 48);
  const good =
    '文档版本：2026-10-09bb\n\n## 活路\n\n| x | ' + real + ':' + n + ' `' + bit + '` |\n';
  pass('对齐绿', checkCiteVerify(good, { root: root }).length === 0);
  const bad =
    '文档版本：2026-10-09bb\n\n## 活路\n\n| x | content/js/tenonrailLoadCut.js:23 `core._loadWantId = core._cutNextId;` |\n';
  pass('错行红', checkCiteVerify(bad, { root: root }).some(function (f) { return /原文不在现网/.test(f); }));
  const miss =
    '文档版本：2026-10-09bb\n\n## 活路\n\n| x | content/js/no-such-cite-xx.js:1 |\n';
  pass('缺文件红', checkCiteVerify(miss, { root: root }).some(function (f) { return /路径不存在/.test(f); }));
  pass(
    '旧文档不追溯',
    checkCiteVerify(
      '文档版本：2026-10-09ba\n\n| x | content/js/tenonrailLoadCut.js:23 `core._loadWantId = core._cutNextId;` |\n',
      { root: root }
    ).length === 0
  );
  const withLog =
    '文档版本：2026-10-09bb\n\n## 变更日志\n\n- content/js/tenonrailLoadCut.js:23 `core._loadWantId = core._cutNextId;`\n\n## 活路\n\n| x | ' +
    real + ':' + n + ' `' + bit + '` |\n';
  pass('变更日志不扫', checkCiteVerify(withLog, { root: root }).length === 0);
  const invert =
    '文档版本：2026-10-09bb\n\n## 活路\n\n| x | content/js/tenonrailLoadCut.js:29-20 |\n';
  pass('颠倒红', checkCiteVerify(invert, { root: root }).some(function (f) { return /颠倒/.test(f); }));
  const proseFake =
    '文档版本：2026-10-21j\n## 精确实现\n' + real + ':45 `function notReally(md) {`\n## 下一\n';
  const proseFails = checkCiteVerify(proseFake, { root: root });
  pass('21j 散文假原文红', proseFails.some(function (f) { return /原文不在现网/.test(f); }));
  pass('21j 散文假原文不是缺文件', !proseFails.some(function (f) { return /路径不存在|行号越界/.test(f); }));
  const inFence =
    '文档版本：2026-10-21j\r\n## 精确实现\r\n```diff\r\n--- a/x.cjs\r\n+++ b/x.cjs\r\n@@ -1 +1 @@\r\n+' +
    real + ':45 `function notReally(md) {`\r\n```\r\n## 下一\r\n';
  pass('21j 回车换行围栏不核', checkCiteVerify(inFence, { root: root }).length === 0);
  const oldStrip =
    '文档版本：2026-10-21i\n## 精确实现\n' + real + ':45 `function notReally(md) {`\n## 下一\n';
  pass('21i 仍整段拿掉', checkCiteVerify(oldStrip, { root: root }).length === 0);
  const openedOld =
    '状态：已开刀\n文档版本：2026-10-21j\n## 函数推演\ncontent/js/tenonrailLoadCut.js:23 `core._loadWantId = core._cutNextId;`\n## 开刀清单\n' +
    real + ':' + n + ' `' + bit + '`\n';
  pass('已开刀不回读旧错', checkCiteVerify(openedOld, { root: root }).length === 0);
  const openedList =
    '状态：已开刀\n文档版本：2026-10-21j\n## 开刀清单\ncontent/js/tenonrailLoadCut.js:23 `core._loadWantId = core._cutNextId;`\n## 下一\n';
  pass('已开刀开刀清单仍回读', checkCiteVerify(openedList, { root: root }).some(function (f) { return /原文不在现网/.test(f); }));
  return { ok: ok, lines: lines };
  } finally { fs.rmSync(root,{recursive:true,force:true}); }
}

module.exports = {
  needsCiteVerify: needsCiteVerify,
  needsExactCite: needsExactCite,
  maskDiffFences: maskDiffFences,
  bodyForScan: bodyForScan,
  planOpened: planOpened,
  checkCiteVerify: checkCiteVerify,
  selfCheck: selfCheck
};

if (require.main === module) {
  const r = selfCheck();
  r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
  process.exit(r.ok ? 0 : 1);
}
