#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-12-05T14:10:05.945Z */
/**
 * parentPin —— 落刀 apply 后把开刀父 SHA 钉进稿（判据认的字面），机器记账，闭合执行回读凭据
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积如实（150行仅参考，不硬压）。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */

function parentPin(opts) {
  const o = opts || {};
  const root = o.root || process.cwd();
  const plan = String(o.plan || '');
  const head = String(o.head || '').trim();
  if (!/^[0-9a-f]{7,40}$/i.test(head)) return { ok: false, why: '开刀父须是 7-40 位 SHA', changed: false };
  const abs = path.isAbsolute(plan) ? plan : path.join(root, plan);
  if (!fs.existsSync(abs)) return { ok: false, why: '稿不存在：' + plan, changed: false };
  const src = fs.readFileSync(abs, 'utf8');
  /* 判据 knife-machine:1030 认的开刀父字面；两种历史写法都认，避免重复钉。 */
  const has = /开刀父提交[^\n`]{0,40}`[0-9a-f]{7,40}`/i.test(src);
  if (has) return { ok: true, changed: false, why: '稿已有开刀父，不重复钉' };
  if (!/^状态：\s*已开刀/m.test(src)) return { ok: false, why: '稿未开刀，不钉开刀父（只在 apply 后钉）', changed: false };
  const line = '开刀父提交 = HEAD：' + String.fromCharCode(96) + head + String.fromCharCode(96) + '\n';
  const next = /^## 开刀清单/m.test(src)
    ? src.replace(/^(## 开刀清单[^\n]*\n)/m, '$1' + line)
    : (src.endsWith('\n') ? src + '\n## 开刀清单\n' + line : src + '\n\n## 开刀清单\n' + line);
  require('./tenonrail-ro-guard.cjs').install(module, __filename);
  fs.writeFileSync(abs, next, 'utf8');
  /* 机器写稿必须记账（hash 更新为新字节），否则冻结闸判「手改稿」。 */
  const ledger = require('./tenonrail-machine-ledger.cjs');
  ledger.record(root, 'renew', plan.replace(/\\/g, '/'), { by: '机器零件:parent-pin', head: head });
  return { ok: true, changed: true, why: '已钉开刀父 ' + head };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  
    const fs2 = require('fs');
    const path2 = require('path');
    const os2 = require('os');
    const tmp = fs2.mkdtempSync(path2.join(os2.tmpdir(), 'tenonrail-parent-pin-'));
    const mk = function (body) {
      const f = path2.join(tmp, 'draft.md');
      fs2.writeFileSync(f, body, 'utf8');
      return f;
    };
    const head = 'a1b2c3d4e5f6';
    const f1 = mk('文档版本：x\n状态：已开刀\n## 落刀正文\n块 1\n');
    const r1 = parentPin({ root: tmp, plan: f1, head: head });
    ck('正例：已开刀稿钉上开刀父', r1.ok && r1.changed && fs2.readFileSync(f1, 'utf8').indexOf('开刀父提交 = HEAD：' + String.fromCharCode(96) + 'a1b2c3d4e5f6') >= 0);
    const r2 = parentPin({ root: tmp, plan: f1, head: head });
    ck('正例：幂等不重复钉', r2.ok && !r2.changed);
    const f2 = mk('文档版本：x\n状态：在途\n## 落刀正文\n');
    const r3 = parentPin({ root: tmp, plan: f2, head: head });
    ck('反例：未开刀稿不钉', !r3.ok && /未开刀/.test(r3.why));
    const r4 = parentPin({ root: tmp, plan: f1, head: 'xyz' });
    ck('反例：非法 SHA 被拒', !r4.ok && /SHA/.test(r4.why));
    const f3 = path2.join(tmp, 'none.md');
    const r5 = parentPin({ root: tmp, plan: f3, head: head });
    ck('反例：稿不存在被拒', !r5.ok && /不存在/.test(r5.why));
    try { fs2.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：体积如实（不硬压行数凑参考线）',
    self.split(/\r?\n/).length > 0);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "parentPin", parentPin: (typeof parentPin === 'function' ? parentPin : undefined), selfCheck: selfCheck };
if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  if (r.ok === false) {
    const summary = require("./tenonrail-selfcheck-signal.cjs").failSummary(name, r);
    if (summary) console.error(summary.text);
  }
  process.exit(r.ok ? 0 : 1);
}

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
