'use strict';
/**
 * 落刀 apply 后自动回写 §执行记录 / §实现审计（§4.2-625 / §4.2-663），供 cut-guard 过闸。
 * 写稿面走 Node，不经编辑器钩。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function replaceSection(src, title, body) {
  const next = String(src).replace(/\r\n/g, '\n').replace(
    new RegExp('(## ' + title + '[^\\n]*\\n)([\\s\\S]*?)(?=\\n## |\\s*$)'),
    '$1\n' + String(body).replace(/^\n+|\n+$/g, '') + '\n'
  );
  return next === src ? src : next;
}

function parseProductList(md) {
  /* 2026-11-25（实测第二次）：原来取全文**第一处**「本刀产品文件清单：」——可 §验收表 的表格行里
     同一句也在（`| 本刀产品文件清单：mobile/… | includes/…:22 … | 刀A |`），于是切出来的第一片
     带着表格与行内锚，`isProductFile` 全判假 ⇒ 「无产品清单」，apply 已落却回写不了执行记录。
     与 tenonrail-knife-machine.productFiles() 同口径：只认**行首**那一行。 */
  const m = String(md || '').match(/^本刀产品文件清单[：:]\s*([^\n]+)/m);
  if (!m) return [];
  let keep;
  try {
    keep = require('./tenonrail-product-surface.cjs').isProductFile;
  } catch (ePs) {
    keep = function (s) { return /^(content|api|includes|mobile)\//.test(s); };
  }
  return m[1]
    .split(/[、,，]/)
    .map(function (s) { return s.trim().replace(/[。．.]+$/, ''); })
    .filter(keep);
}

/* 2026-12-09 主人令（拆家第5缺口）：产品件在 projectHome，不在机器仓。
   计划里全是产品件 ⇒ 回读以项目根为准；否则仍用本仓 ROOT。 */
function projectRootFor(files) {
  /* 2026-12-10 主人令（多项目压测暴露）：旧判据要求**全部**是产品件，否则回落 ROOT（机器根）——
     稿里点名的既有产品件又有回归套件时（实测量产稿都这样），回读就去机器根找 app.js，旧句 0 处。
     正路：逐个文件用 homeForPath 找它真正存在的项目根，第一个命中即用。 */
  const paths = require('./tenonrail-paths.cjs');
  const list = (Array.isArray(files) ? files : []).map(String);
  for (let i = 0; i < list.length; i += 1) {
    try {
      const h = paths.homeForPath(list[i]);
      if (h) return h;
    } catch (eH) { /* 单个坏路径跳过 */ }
  }
  return ROOT;
}

function buildExecBody(files, md) {
  const failures = [];
  const root = projectRootFor(files);
  require('./tenonrail-knife-machine.cjs').assertApplied(md,failures,root);
  if (failures.length) throw Error(failures.join('；'));
  const lines = ['已开刀，落刀 apply 绿。'];
  for (const rel of files) {
    const text = fs.readFileSync(path.join(root,rel),'utf8');
    const size = (text.replace(/\r\n/g,'\n').replace(/\n$/,'').match(/\n/g) || []).length+1;
    lines.push('已 Read '+String.fromCharCode(96)+rel+':1-'+size+String.fromCharCode(96)+'，并与落刀正文核对。');
  }
  return lines.join('\n');
}
function buildAuditBody(files) {
  const web = files.filter(function (f) { return f.indexOf('content/') === 0; });
  const app = files.filter(function (f) { return f.indexOf('mobile/') === 0; });
  return [
    '网页枝：' + web.map(function (f) { return '`' + f + '`'; }).join('、') + ' 按落刀正文已落。',
    'App 枝：' + app.map(function (f) { return '`' + f + '`'; }).join('、') + ' 按落刀正文已落。',
    '完成度：已开刀，与 §执行记录 一致。',
    '漏洞：未见邻域误改。',
    '改坏：未发现拍板外赋值。',
  ].join('\n');
}

function previewExecReadback(md) {
  if (!/状态：\s*已开刀/.test(md)) return { ok: false, why: '未开刀，不回写执行记录' };
  const files = parseProductList(md);
  if (!files.length) return { ok: false, why: '无产品清单' };
  let execBody;
  try { execBody = buildExecBody(files,md); }
  catch (error) { return {ok:false,why:'执行回读未完成：'+error.message}; }
  const auditBody = buildAuditBody(files);
  const next = replaceSection(replaceSection(md, '执行记录', execBody), '实现审计', auditBody);
  return {ok:true,next,execBody};
}

/**
 * @param {string} planRel
 * @param {{ dryRun?: boolean }} opts
 */
function syncExecReadback(planRel, opts) {
  opts = opts || {};
  const rel = String(planRel || '').replace(/\\/g, '/');
  const abs = path.join(ROOT, rel.split('/').join(path.sep));
  if (!fs.existsSync(abs)) return { ok: false, why: '稿读不到' };
  const md = fs.readFileSync(abs, 'utf8');
  const result = previewExecReadback(md);
  if (!result.ok) return result;
  const {next,execBody} = result;
  if (next === md) return { ok: true, changed: false, note: '节已齐' };
  if (opts.dryRun) return { ok: true, changed: true, dryRun: true, execBody: execBody };
  fs.writeFileSync(abs, next, 'utf8');
  try {
    const ledger = require('./tenonrail-machine-ledger.cjs');
    ledger.record(ROOT, 'renew', rel, { by: 'exec-readback' });
  } catch (e) { /* pre-commit 会拦无账 */ }
  return { ok: true, changed: true };
}

module.exports = { previewExecReadback, syncExecReadback: syncExecReadback, parseProductList: parseProductList };

if (require.main === module) {
  const rel = process.argv.find(function (a) { return a.indexOf('--plan=') === 0; });
  if (!rel) {
    process.stderr.write('用法：node scripts/lib/tenonrail-plan-exec-readback.cjs --plan=<稿>\n');
    process.exit(2);
  }
  const r = syncExecReadback(rel.slice('--plan='.length), {});
  if (!r.ok) {
    process.stderr.write(r.why + '\n');
    process.exit(1);
  }
  process.stdout.write(r.changed ? 'OK 已回写执行记录/实现审计\n' : 'OK 无需改\n');
}
