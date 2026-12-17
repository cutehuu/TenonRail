#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 写稿机探针（2026-11-27 主人令：测试要能撤回、杜绝污染）
 *
 * 跑一个模拟产品需求过 --ask 全链，核产物，然后调 tenonrail-draft-rollback 撤回——
 * 稿从建到删都在本脚本内闭环，不留临时稿在 docs/wip/_drafts/ 里。
 *
 * 模式：
 *   --mode=reuse（默认）：预置带 tenonrail:probe 的探针稿 → --ask 走 reuse→fill→deliver（快，测主链）
 *   --mode=full：让 --ask 自己 seed 新稿 → 跑完给稿补 tenonrail:probe 标记 → 撤回（测全链含 seed）
 *
 * 安全：撤回只认 tenonrail:probe 标记（tenonrail-draft-rollback 的反锁），误删真稿不可能。
 * 用法（先无参 usage）：
 *   node scripts/tenonrail-draft-probe.cjs [--mode=reuse|full] [--ask="模拟需求"] [--keep]
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const ASK = '修探针稿：content/js/tenonrailProfileView.js 的 refreshProfile 收到 data.unknown 时做有限重试（模拟需求，测完撤回）';
const VER = new Date().toISOString().slice(0, 10);

function slug(s) {
  return String(s || '').replace(/[^\u4e00-\u9fffA-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'probe';
}
function run(argv, env) {
  const t0 = Date.now();
  const r = cp.spawnSync(process.execPath, argv, {
    cwd: ROOT, encoding: 'utf8', timeout: 900000, env: Object.assign({}, process.env, env || {}),
  });
  return { status: r.status == null ? 1 : r.status, ms: Date.now() - t0,
    out: String(r.stdout || ''), err: String(r.stderr || '') };
}
function log(line) { process.stdout.write(line + '\n'); }

function main() {
  const a = process.argv.slice(2);
  if (!a.length) {
    log([
      '写稿机探针 · 模拟需求写稿后撤回，杜绝污染',
      '  [--mode=reuse|full]  默认 reuse（预置探针稿测 fill/deliver；full 测含 seed）',
      '  [--ask="..."]        模拟需求（默认内置一条）',
      '  --keep               跑完不撤回（调试用；注意会留探针稿）',
    ].join('\n'));
    return 0;
  }
  const arg = function (k, d) {
    const h = a.filter(function (x) { return x.indexOf('--' + k + '=') === 0; })[0];
    return h ? h.slice(k.length + 3) : d;
  };
  const mode = arg('mode', 'reuse');
  const ask = arg('ask', ASK);
  const keep = a.indexOf('--keep') >= 0;
  const rb = require('./tenonrail-draft-rollback.cjs');
  const draftDir = path.join(ROOT, 'docs', 'wip', '_drafts');
  let planRel = '';

  if (mode === 'reuse') {
    /* 预置带标记的探针稿——--ask 的 slug 派生路径必须与之相同才走 reuse */
    planRel = 'docs/wip/_drafts/' + slug(ask) + '-' + VER + '.md';
    const full = path.join(ROOT, planRel);
    if (!fs.existsSync(draftDir)) fs.mkdirSync(draftDir, { recursive: true });
    fs.writeFileSync(full, '<!-- tenonrail:probe -->\n# ' + ask + '\n\n体裁：快稿\n通道：日常\n写作成稿：未齐\n状态：未开刀\n\n## 已拍板\n\n## 落刀正文\n');
    log('[探针] 预置探针稿：' + planRel);
    const r = run(['scripts/tenonrail-draft-machine.cjs', '--ask=' + ask], { TENONRAIL_ASK_PLAN: planRel });
    log('[探针] --ask 退码 ' + r.status + ' 用时 ' + r.ms + 'ms');
    log('[探针] 阶段：' + (r.out.match(/阶段：[^\n]+/) || ['(无)'])[0]);
  } else {
    /* full：让 --ask 自己建稿，跑完找最新稿补标记再撤回 */
    const before = new Set(fs.readdirSync(draftDir));
    const r = run(['scripts/tenonrail-draft-machine.cjs', '--ask=' + ask]);
    log('[探针] --ask 退码 ' + r.status + ' 用时 ' + r.ms + 'ms');
    const created = fs.readdirSync(draftDir).filter(function (f) { return !before.has(f) && /\.md$/.test(f); });
    if (!created.length) { log('[探针] 红：没造出新稿'); return 1; }
    planRel = 'docs/wip/_drafts/' + created[0];
    const full = path.join(ROOT, planRel);
    fs.writeFileSync(full, '<!-- tenonrail:probe -->\n' + fs.readFileSync(full, 'utf8'));
    log('[探针] --ask 新建稿：' + planRel);
  }

  /* 核产物：稿在盘、有体裁、有阶段记录 */
  const exists = fs.existsSync(path.join(ROOT, planRel));
  log('[探针] 产物在盘：' + (exists ? '是' : '否') + (exists ? '（' + fs.statSync(path.join(ROOT, planRel)).size + ' 字节）' : ''));
  if (!exists) return 1;

  if (keep) { log('[探针] --keep：保留探针稿（记得手工撤回）'); return 0; }
  const back = rb.rollback(planRel, { why: '探针测试撤回：' });
  log('[探针] 撤回：' + back.why + '（' + back.removed.length + ' 件）');
  if (!back.ok) { log('[探针] 红：撤回失败，污染未清'); return 1; }
  const left = back.removed.filter(function (f) { return fs.existsSync(path.join(ROOT, f)); });
  log('[探针] 残留检查：' + (left.length ? '红，仍有 ' + left.length + ' 件' : '干净'));
  return left.length ? 1 : 0;
}

if (require.main === module) process.exit(main());
module.exports = { ROOT: ROOT, slug: slug, run: run };
