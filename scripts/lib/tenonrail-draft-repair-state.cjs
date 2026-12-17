'use strict';
/**
 * 写稿机 · 状态复原能力（2026-11-26 主人令"把写稿机修好"）
 *
 * 病：稿被开刀后状态行写"已开刀"，fill 冻结、语义槽拒改；若开刀动作做了但**产品件没落**，
 *     稿卡在"已开刀未落"的半截态，修稿机 diagnose 报 state-conflict/ready=false，
 *     人只能手 sed 状态行——违背唯一入口，也违背"遇红先修机器"。
 *
 * 治：本件给 state-conflict 一个真底层能力 `repairState()`：
 *   - 只在**产品件未落**（现网不含稿落刀正文的"换成"字面）时允许回退到"未开刀"；
 *   - 只改文首状态行一行，不碰正文/拍板/引文/账；
 *   - 留一条收工账证据（what/why/before/after），防偷偷回退掩错误；
 *   - 幂等：已是"未开刀"就 no-op。
 *
 * 安全：产品件已落（换成字面在盘）时**拒回退**——那是真已落刀，回退状态会掩盖事实。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');

/** 从稿文首读状态。 */
function stateOf(src) {
  const m = /^状态：\s*(\S+)/m.exec(String(src || ''));
  return m ? m[1] : '';
}

/** 取稿落刀正文的"换成"围栏字面（第一个），用来判产品件是否已落。 */
function landingNeedle(src) {
  const m = /换成：\s*\r?\n\r?\n```[^\n]*\r?\n([\s\S]*?)\r?\n```/.exec(String(src || ''));
  if (!m) return '';
  const line = String(m[1] || '').split(/\r?\n/).filter(function (x) { return x.trim(); })[0] || '';
  return line.trim();
}

/** 判现网产品件是否已含落刀字面。needle 太长/含正则元字符只做字面包含，不构造正则。 */
function productLanded(needle, files) {
  if (!needle || needle.length < 8) return false;
  const list = Array.isArray(files) ? files : [];
  return list.some(function (rel) {
    let s = '';
    try { s = fs.readFileSync(path.isAbsolute(rel) ? rel : path.join(ROOT, rel), 'utf8'); } catch (e) { return false; }
    return s.indexOf(needle) >= 0;
  });
}

/**
 * 回退开刀状态。opts: { file?, files?, why?, noLedger? }
 * 只改状态行；产品件已落则拒。
 */
function repairStateForProject(planRel, opts) {
  const o = opts || {};
  const abs = path.isAbsolute(planRel) ? planRel : path.join(ROOT, planRel);
  if (!fs.existsSync(abs)) return { ok: false, why: '稿不在盘：' + planRel, changed: 0 };
  const raw = fs.readFileSync(abs, 'utf8');
  const face = stateOf(raw);
  if (face === '未开刀') return { ok: true, changed: 0, noop: true, state: face };
  if (face !== '已开刀') return { ok: false, why: '状态不是"已开刀"（当前 ' + face + '），不许复原', changed: 0 };

  const needle = landingNeedle(raw);
  const files = o.files || (function () {
    const m = /块\s*\d+：`([^`]+)`/.exec(raw);
    return m ? [m[1]] : [];
  })();
  if (productLanded(needle, files)) {
    return { ok: false, why: '产品件已含落刀字面，稿是真已落刀，不许回退状态（防掩错误）', changed: 0, landed: true };
  }

  const next = raw.replace(/^状态：\s*\S+/m, '状态：未开刀');
  if (next === raw) return { ok: false, why: '状态行未变（原文格式不认）', changed: 0 };
  /* 写盘前窄核对：文件不能被并发改动 */
  if (fs.readFileSync(abs, 'utf8') !== raw) return { ok: false, why: '写盘前稿已被他人改动，一字不写', changed: 0 };
  fs.writeFileSync(abs, next, 'utf8');

  if (!o.noLedger) {
    try {
      const wr = require('./tenonrail-work-report.cjs');
      wr.end({ machine: 'draft', phase: 'repair-state', ok: true, head: '',
        signals: [], next: '',
        runId: 'draft-repair-state-' + String(planRel).replace(/[^A-Za-z0-9]/g, '').slice(0, 30),
        detail: '状态复原 ' + face + '→未开刀；产品件未落（needle 不在盘）；只改状态行',
      }, o.file ? { file: o.file } : {});
    } catch (e) { /* 账写不下不挡复原，人话会说明 */ }
  }
  return { ok: true, changed: 1, from: face, to: '未开刀', needle: needle.slice(0, 80), why: String(o.why || '开刀未落：状态复原') };
}

function repairState(planRel, opts) {
  const grant=require('./tenonrail-console-gate.cjs').verifyDraftRepair(ROOT,planRel);
  if(!grant.ok) return {ok:false,why:grant.why,changed:0};
  return repairStateForProject(grant.absolute,{why:opts?.why});
}

function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  const os = require('os');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-repair-state-'));
  const plan = path.join(d, 'x.md');
  const body = '# x\n状态：已开刀\n\n## 落刀正文\n\n块 1：`a.js`。原文：\n\n```\nold line;\n```\n\n换成：\n\n```\nLONG_UNIQUE_NEEDLE_XYZ_12345;\n```\n';
  fs.writeFileSync(plan, body, 'utf8');
  const target = path.join(d, 'a.js');
  fs.writeFileSync(target, '// nothing\n', 'utf8');
  const r = repairStateForProject(plan, { files: [target], noLedger: true, why: '自检' });
  ck('产品件未落 → 回退到未开刀', r.ok === true && r.changed === 1 && stateOf(fs.readFileSync(plan, 'utf8')) === '未开刀');
  ck('幂等：再跑一次 no-op', (function () { const r2 = repairStateForProject(plan, { files: [target], noLedger: true }); return r2.ok && r2.noop === true; })());
  /* 变异：产品件已落 → 必须拒回退 */
  fs.writeFileSync(plan, body, 'utf8');
  fs.writeFileSync(target, '// has LONG_UNIQUE_NEEDLE_XYZ_12345;\n', 'utf8');
  const r3 = repairStateForProject(plan, { files: [target], noLedger: true });
  ck('变异自证：产品件已落 → 拒回退', r3.ok === false && r3.landed === true && stateOf(fs.readFileSync(plan, 'utf8')) === '已开刀');
  try { fs.unlinkSync(plan); fs.unlinkSync(target); fs.rmdirSync(d); } catch (e) { /* 无 */ }
  checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  const ok = checks.every(function (c) { return c.ok; });
  console.log('[状态复原] ' + (ok ? '全绿' : '有红') + '（' + checks.length + ' 项）');
  return { ok: ok, checks: checks };
}

if (require.main === module) {
  if (process.argv.indexOf('--self-check') >= 0) process.exit(selfCheck().ok ? 0 : 1);
  const p = process.argv[2] || '';
  if (!p) { console.error('用法：node scripts/lib/tenonrail-draft-repair-state.cjs <稿> [--self-check]'); process.exit(2); }
  const r = repairState(p, { why: 'CLI 点名状态复原' });
  console.log(JSON.stringify(r, null, 2));
  if(r.why?.startsWith('[BLOCKED]')) console.error(r.why);
  process.exit(r.ok ? 0 : r.why?.startsWith('[BLOCKED]') ? 7 : 1);
}
module.exports = { ROOT: ROOT, stateOf: stateOf, landingNeedle: landingNeedle, productLanded: productLanded,
  repairState: repairState, selfCheck: selfCheck };
