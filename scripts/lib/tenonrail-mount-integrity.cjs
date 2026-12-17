'use strict';
/* 挂载清单引用完整性——单一实现，提交前闸与回归套件都走这里，不许在两套代码里各写一遍。
   判据只认 HEAD 的 blob：工作区会被别的窗改（2026-11-01 16:06 那起＝docs 笔把别的窗暂存的删除扫进 HEAD，
   清单行还在、件已没了，当时看工作区却一切正常）。 */
const cp = require('child_process');

const LIST_DIR = 'content/version-lists';
const ENTRY_RE = /'[^']+\.js'/g;

function gitOut(root, args) {
  const r = cp.spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? String(r.stdout || '') : null;
}
/* HEAD 里 content/ 下的全部 blob 路径，一次 ls-tree 建集合；读不到就返 null（调用方按红处理，不静默放行） */
function contentBlobs(root, ref) {
  const out = gitOut(root, ['ls-tree', '-r', '--name-only', ref, '--', 'content']);
  if (out === null) return null;
  return new Set(out.split('\n').filter(Boolean));
}
/* 清单名也取自 HEAD，不 readdir 工作区：工作区多一张没提交的清单不算数，少一张已提交的不能被当没发生 */
function headLists(root, ref) {
  const out = gitOut(root, ['ls-tree', '--name-only', ref + ':' + LIST_DIR]);
  if (out === null) return null;
  return out.split('\n').filter(function (f) { return /\.php$/.test(f) && f !== 'manifest.php'; }).sort();
}
function checkMounts(root, ref) {
  const at = ref || 'HEAD';
  const have = contentBlobs(root, at);
  const names = have === null ? null : headLists(root, at);
  if (have === null || names === null) {
    return { lists: 0, entries: 0, missing: [{ list: LIST_DIR, line: 0, rel: at + ' 的 HEAD 树读不到（git ls-tree 非 0）' }] };
  }
  let entries = 0;
  const missing = [];
  names.forEach(function (name) {
    const listRel = LIST_DIR + '/' + name;
    const src = gitOut(root, ['show', at + ':' + listRel]);
    if (src === null) {
      entries += 1;
      missing.push({ list: listRel, line: 0, rel: '清单 blob 读不到（git show 非 0）' });
      return;
    }
    src.split('\n').forEach(function (line, i) {
      (line.match(ENTRY_RE) || []).forEach(function (hit) {
        entries += 1;
        const rel = 'content/' + hit.slice(1, -1);
        if (!have.has(rel)) missing.push({ list: listRel, line: i + 1, rel: rel });
      });
    });
  });
  return { lists: names.length, entries: entries, missing: missing };
}
/* 真读数：0 缺失也要把三个数打出来，不许只打个「挂载完整」标签冒充跑过 */
function summarize(r) {
  return '挂载 ' + r.lists + ' 清单/' + r.entries + ' 条目/缺失 ' + r.missing.length;
}
/* 点名到清单第几行引用了哪个不存在的件 */
function pointAt(r) {
  return r.missing.map(function (x) { return x.list + ':' + x.line + ' 引用了不存在的件 ' + x.rel; }).join('；');
}

module.exports = { checkMounts: checkMounts, summarize: summarize, pointAt: pointAt, LIST_DIR: LIST_DIR };
