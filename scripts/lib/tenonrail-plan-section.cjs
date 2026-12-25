'use strict';

/**
 * 方案 md 取节：标题行允许多余后缀（如 `<!-- tenonrail:fill -->`），与 extractSection 同口径。
 * 2026-11-20：审结 suiteRels、活路闸等不再因严格 `^## 标题$` 漏节。
 */

function lf(s) {
  return String(s || '').replace(/\r\n/g, '\n');
}

/** 标题行：#{1,3} + 含 titleRe 的整行（至行尾）。 */
function headingRe(titleRe) {
  return new RegExp('^#{1,3}\\s+.*' + titleRe.source + '(?:[^\\n]*)$', 'm');
}

/** 节正文（不含标题行）；无则 ''。 */
function sectionBody(md, titleRe) {
  const src = lf(md);
  const re = headingRe(titleRe);
  const m = re.exec(src);
  if (!m) return '';
  const rest = src.slice(m.index + m[0].length);
  const n = rest.search(/^#{1,3}\s+/m);
  return n < 0 ? rest : rest.slice(0, n);
}

/** 含标题行的整节切片（与旧 tenonrail-impl-audit.extractSection 一致）。 */
function extractSection(md, titleRe) {
  const src = lf(md);
  const re = headingRe(titleRe);
  const m = src.match(re);
  if (!m || m.index == null) return '';
  const start = m.index;
  const rest = src.slice(start + m[0].length);
  const next = rest.search(/^#{1,3}\s+/m);
  return src.slice(start, next < 0 ? src.length : start + m[0].length + next);
}

/** 去掉 `##` 标题行尾部的 fill 标记（仅排版；不写回稿时保留标记供手写闸）。 */
function stripFillMarkFromHeadings(md) {
  const FILL_MARK = '<!-- tenonrail:fill -->';
  return lf(md).split('\n').map(function (line) {
    if (!/^#{1,3}\s+/.test(line)) return line;
    return line.replace(/\s*<!--\s*tenonrail:fill\s*-->\s*$/, '');
  }).join('\n');
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const md = '## 自测回归 <!-- tenonrail:fill -->\n| a |\n|---|\n| 1 |\n\n## 下一节\n';
  pass('sectionBody 认 fill 后缀', /^\| a \|/.test(sectionBody(md, /自测回归/).trim()));
  pass('extractSection 含标题', extractSection(md, /自测回归/).indexOf('<!-- tenonrail:fill -->') >= 0);
  pass('stripFillMark', stripFillMarkFromHeadings(md).indexOf('tenonrail:fill') < 0);
  return { ok: ok, lines: lines };
}

module.exports = {
  sectionBody: sectionBody,
  extractSection: extractSection,
  stripFillMarkFromHeadings: stripFillMarkFromHeadings,
  selfCheck: selfCheck
};