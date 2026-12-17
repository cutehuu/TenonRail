'use strict';

/**
 * 已开刀方案必须有「实现审计」节：网页枝/App枝、完成度、漏洞、改坏。
 * 2026-09-25e 起（规范 §4.2-116）。
 * 2026-10-16f 起（§4.2-630）：文档版本够新时写作期就预演——本节的判据只看文档，不等落刀。
 */

const { needsPreAudit } = require('./tenonrail-plan-l2.cjs');

function planDocVer(md) {
  const m = String(md || '').match(/文档版本：(\d{4}-\d{2}-\d{2})([a-z]+)?/);
  if (!m) return '';
  return m[1] + (m[2] || '');
}

function needsImplAudit(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-09-25') return true;
  if (day === '2026-09-25' && letter >= 'e') return true;
  return false;
}

function statusIsOpened(md) {
  const head = String(md || '').split(/\r?\n/).slice(0, 12).join('\n');
  return /状态：[^\n]*已开刀/.test(head);
}

/** §4.2-663：完成度值核只对够新的稿生效（不追溯旧稿，含 docs/历史方案/ 里那批） */
function needsAuditValueGate(ver) {
  if (!ver) return false;
  const day = ver.slice(0, 10);
  const letter = ver.slice(10) || '';
  if (day > '2026-10-19') return true;
  if (day === '2026-10-19' && letter >= 'c') return true;
  return false;
}

/** 节里出现的产品/闸件相对路径（去重、去行号） */
function citeFiles(sec) {
  const out = [];
  const re = /((?:content|api|includes|mobile|scripts|regression|docs)\/[\w./\u4e00-\u9fff-]+\.(?:js|cjs|php|md|jsonl|json|java|css))(?::\d+)?/g;
  let m;
  while ((m = re.exec(String(sec || '')))) {
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  return out;
}

/** §执行记录 里点到的落刀件（与 citeFiles 同一套抽取，只是取数节不同）。
 *  两处取数姿势当轮实测都是错的，一起修：
 *  ① 收尾边界原按 `^#{1,3}\s+` 收——本节常带 `###` 子标题（三角色 SHA／逐文件回读／漂移表…），
 *     会在第一个子标题处截断 ⇒ 抽到空清单，把有账的稿误判成无交集；改成只认同级或更高级标题。
 *  ② 原来先 `src.slice(at)` 再 `rest.slice(1).search(...)`：标题自身被削成 `# 执行记录` 后
 *     **自己就匹配**边界正则 ⇒ nxt 恒为 0，而 `nxt > 0` 那一支把整份余文当本节扫（越界取数）。
 *     改成从标题行尾起算，边界只在正文里找。 */
function execLogFiles(md) {
  const src = String(md || '');
  const m = src.match(/^#{1,3}[ \t]+.*执行记录.*$/im);
  if (!m || m.index == null) return [];
  const rest = src.slice(m.index + m[0].length);
  const nxt = rest.search(/^#{1,2}[ \t]+/m);
  return citeFiles(nxt >= 0 ? rest.slice(0, nxt) : rest);
}

const { extractSection: extractSectionBody } = require('./tenonrail-plan-section.cjs');

function extractSection(md, titleRe) {
  return extractSectionBody(md, titleRe);
}

function checkImplAudit(md) {
  const fails = [];
  const ver = planDocVer(md);
  if (!needsImplAudit(ver) || !(statusIsOpened(md) || needsPreAudit(ver))) return fails;
  const sec = extractSection(md, /实现审计/);
  if (!sec || sec.length < 120) {
    fails.push((statusIsOpened(md) ? '已开刀' : '写作期预演（§4.2-630）') + '必须有独立节「实现审计」（网页枝/App枝、完成度、漏洞、改坏），发版前必过（规范 §4.2-116）');
    return fails;
  }
  if (!/网页枝/.test(sec)) fails.push('实现审计必须写网页枝函数');
  if (!/App 枝|App枝/.test(sec)) fails.push('实现审计必须写 App 枝函数');
  if (!/完成度/.test(sec)) fails.push('实现审计必须写完成度');
  /* §4.2-663：已开刀稿的完成度不得停在「未落刀」，且网页枝/App枝 须与 §执行记录 的落刀件有交集。
     只挂 statusIsOpened 这一侧——挂进 needsPreAudit 枝＝写作期不可能满足，每把新刀落笔就钉红共享回归（§4.2-630）。 */
  if (statusIsOpened(md) && needsAuditValueGate(ver)) {
    if (/未落刀/.test(sec)) {
      fails.push('已开刀稿的实现审计不得停在「未落刀」：完成度须与文首状态同值，逐环回写实测（规范 §4.2-663）');
    }
    const cited = citeFiles(sec);
    const landed = execLogFiles(md);
    if (!cited.length || !cited.some(function (f) { return landed.indexOf(f) >= 0; })) {
      fails.push('已开刀稿的实现审计网页枝/App枝 须与 §执行记录 的落刀件有交集（规范 §4.2-663）');
    }
  }
  if (!/漏洞|洞/.test(sec)) fails.push('实现审计必须写漏洞');
  if (!/改坏/.test(sec)) fails.push('实现审计必须写是否改坏');
  return fails;
}

module.exports = {
  planDocVer: planDocVer,
  needsImplAudit: needsImplAudit,
  needsAuditValueGate: needsAuditValueGate,
  statusIsOpened: statusIsOpened,
  extractSection: extractSection,
  citeFiles: citeFiles,
  execLogFiles: execLogFiles,
  checkImplAudit: checkImplAudit,
};
