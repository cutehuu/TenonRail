'use strict';

/**
 * 落刀测试器（开工链末步）
 *
 * 落刀 ≠ 完工：产品刀须真跑模拟器（tenonrail-emu-gate），回执绿才算 knife-done。
 * 红 → 记台账 → 可选派生维修稿 → 写稿机续填 → 再 kickoff。
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const LEDGER_DIR = path.join(ROOT, 'docs', 'wip', '_knife-test');

function norm(p) { return String(p || '').replace(/\\/g, '/'); }
function abs(rel) { return path.isAbsolute(rel) ? rel : path.join(ROOT, norm(rel)); }

function headSha() {
  try {
    return String(spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout || '').trim();
  } catch (e) { return ''; }
}

function needsProductTest(md) {
  if (/本刀产品文件清单[：:]\s*无/.test(md)) return false;
  if (require('./tenonrail-knife-machine.cjs').productFiles(md).some(require('./tenonrail-product-surface.cjs').isDraftProductPath)) return true;
  // 旧稿可能没有结构化清单，保留原来会触发测试的范围。
  return /(content|api|includes|mobile|pay)\/[^\s、,]+/.test(md);
}

function hasProductSurface(planRel) {
  try {
    const md = fs.readFileSync(abs(planRel), 'utf8');
    return needsProductTest(md);
  } catch (e) { return false; }
}

function goldPathLine(planRel) {
  try {
    const md = fs.readFileSync(abs(planRel), 'utf8');
    const m = md.match(/^金路径：\s*(.+)$/m);
    return m ? m[1].trim() : '';
  } catch (e) { return ''; }
}

function appendLedger(planRel, row) {
  fs.mkdirSync(LEDGER_DIR, { recursive: true });
  const file = path.join(LEDGER_DIR, slugOf(planRel) + '.jsonl');
  fs.appendFileSync(file, JSON.stringify(row) + '\n', 'utf8');
  return norm(path.relative(ROOT, file).replace(/\\/g, '/'));
}

function slugOf(planRel) {
  return path.basename(norm(planRel), '.md');
}

function runEmuGate(planRel, noStart) {
  const args = ['scripts/tenonrail-emu-gate.cjs', '--plan=' + norm(planRel)];
  if (noStart) args.push('--no-start');
  /* 2026-11-24（主人追问“没新包你验的是什么”之后补的）：稿里可以声明**改动级断言**，
     形如 `assert: <js 表达式>`（可多行）。有就透传给 emu-gate——冒烟绿不再等于改动绿。 */
  /* 断言册（机器写、机器读）：稿面不许人手改，所以断言单独成册，见 scripts/tenonrail-emu-asserts.cjs */
  try {
    const book = require('./tenonrail-emu-asserts.cjs').read(path.basename(norm(planRel), '.md'));
    book.forEach(function (e) { args.push('--assert=' + String(e)); });
  } catch (eBook) { /* 没册子就退回稿里的 assert 行 */ }
  try {
    const md = fs.readFileSync(path.join(ROOT, norm(planRel)), 'utf8');
    const re = /assert:\s*(.+)/g;
    let m;
    let n = 0;
    while ((m = re.exec(md)) && n < 8) {
      const expr = String(m[1] || '').replace(/`/g, '').trim();
      if (expr) { args.push('--assert=' + expr); n += 1; }
    }
  } catch (eA) { /* 读不到稿就不透传：退回冒烟判据 */ }
  const r = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    timeout: 600000,
    env: Object.assign({}, process.env, { TENONRAIL_VIA_KNIFE_TEST: '1' }),
  });
  return {
    ok: r.status === 0,
    status: r.status,
    out: String(r.stdout || '') + String(r.stderr || ''),
  };
}

/**
 * @param {string} planRel
 * @param {{ skip?: boolean, noStart?: boolean, spawnRepair?: boolean }} opts
 */
function runKnifeTest(planRel, opts) {
  opts = opts || {};
  const plan = norm(planRel);
  const steps = [];
  if (opts.skip || String(process.env.TENONRAIL_SKIP_KNIFE_TEST || '') === '1') {
    steps.push({ id: 'tester-skip', ok: true, note: 'TENONRAIL_SKIP_KNIFE_TEST' });
    return { ok: true, code: 0, steps: steps, skipped: true };
  }
  /* 2026-11-24 主人令：口径不符维修单未关闭 ⇒ 不许结案（杜绝「我报已修」）。
     取稿的 `## 产品文件清单` 里的路径，跟未关闭的维修单比对。 */
  try {
    const mdAll = fs.readFileSync(path.join(ROOT, norm(plan)), 'utf8');
    const secM = /##\s*产品文件清单([\s\S]*?)(?=\n##\s|$)/.exec(mdAll);
    const rels = [];
    if (secM) {
      secM[1].split(/\r?\n/).forEach(function (line) {
        const t = line.trim().replace(/^[-*]\s*/, '').replace(/`/g, '').trim();
        if (/^(content|api|includes|mobile|pay)\//.test(t)) rels.push(t);
      });
    }
    const ticketMod = require('../../tenonrail-repair-ticket.cjs');
    const openTickets = ticketMod.openForFiles(rels);
    if (openTickets.length) {
      const names = openTickets.map(function (t) { return t.slug; }).join('、');
      steps.push({ id: 'repair-ticket', ok: false, note: '未关闭的口径不符维修单：' + names });
      return { ok: false, code: 7, blocked: true, steps: steps, why: '口径不符维修单未关闭：' + names };
    }
  } catch (eTk) { /* 单子系统不在盘上不挡结案 */ }

  if (!hasProductSurface(plan)) {
    steps.push({ id: 'tester-skip', ok: true, note: '无产品面，不测模拟器' });
    return { ok: true, code: 0, steps: steps, skipped: true };
  }

  /* 2026-11-24 主人令：「模拟器太麻烦，取消这一步，落刀就直接结案，我自己手测。」
     所以默认**不再跑模拟器**：只要本轮套件绿就结案，并在账里写明「设备验收＝主人手测」。
     想恢复设备门：环境变量 `TENONRAIL_EMU_GATE=1`（或在稿面声明 `emu: required`）。 */
  const planText = (function () {
    try { return fs.readFileSync(path.join(ROOT, norm(plan)), 'utf8'); } catch (eP) { return ''; }
  })();
  const emuWanted = String(process.env.TENONRAIL_EMU_GATE || '') === '1' || /emu:\s*required/.test(planText);
  if (!emuWanted) {
    steps.push({ id: 'emu-skip', ok: true, note: '按主人令不跑模拟器：设备验收＝主人手测' });
    appendLedger(plan, {
      at: new Date().toISOString(),
      plan: plan,
      head: headSha(),
      pass: true,
      phase: 'knife-close',
      note: 'emu-skipped-by-owner',
    });
    return { ok: true, code: 0, steps: steps, closed: true };
  }

  const emu = require(path.join(__dirname, '..', 'tenonrail-emu-gate.cjs'));
  const pre = emu.check ? emu.check(plan) : { ok: false };
  if (pre.ok && !opts.forceRun) {
    steps.push({ id: 'emu-check', ok: true, note: '已有当前 HEAD 模拟器回执' });
    appendLedger(plan, {
      at: new Date().toISOString(),
      plan: plan,
      head: headSha(),
      pass: true,
      phase: 'knife-close',
      note: 'reuse-receipt',
    });
    return { ok: true, code: 0, steps: steps, closed: true };
  }

  const run = runEmuGate(plan, !!opts.noStart);
  steps.push({ id: 'emu-run', ok: run.ok, note: run.ok ? '模拟器已跑' : '模拟器红' });
  const recRel = 'docs/wip/_emu/' + slugOf(plan) + '.json';
  let rec = null;
  try { rec = JSON.parse(fs.readFileSync(path.join(ROOT, recRel), 'utf8')); } catch (e) { rec = null; }

  const row = {
    at: new Date().toISOString(),
    plan: plan,
    head: headSha(),
    pass: !!run.ok,
    phase: run.ok ? 'knife-close' : 'knife-blocked',
    goldPath: goldPathLine(plan),
    emuReceipt: recRel,
    why: rec && rec.why ? rec.why : (run.ok ? '' : run.out.trim().slice(-200)),
  };
  const ledger = appendLedger(plan, row);

  if (run.ok) {
    return {
      ok: true,
      code: 0,
      steps: steps,
      closed: true,
      ledger: ledger,
      receipt: recRel,
    };
  }

  let repairPath = '';
  if (opts.spawnRepair !== false) {
    const repair = require('./tenonrail-repair-draft.cjs');
    process.env.TENONRAIL_FROM_KNIFE_TESTER = '1';
    const w = repair.writeRepairDraft({
      parentPlan: plan,
      requirement: row.goldPath || '父稿金路径／已拍板',
      observed: (rec && rec.why) || '模拟器验收未过',
      gap: '设备侧未满足要求（见回执）',
      cause: '落刀后未过模拟器验收',
      fix: '填 §改法 与 ## 落刀正文 后 node scripts/tenonrail-kickoff-cut.cjs <维修稿>',
    });
    if (w.ok) repairPath = w.path;
    steps.push({ id: 'repair-seed', ok: w.ok, note: w.ok ? w.path : (w.why || '维修稿未起') });
  }

  return {
    ok: false,
    code: 5,
    why: '落刀测试未过：须真机/模拟器绿后才算完工',
    steps: steps,
    ledger: ledger,
    repairPlan: repairPath,
    out: run.out,
    closed: false,
  };
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const repair = require('./tenonrail-repair-draft.cjs');
  pass('维修稿禁人手 seed', !repair.assertTesterMaySeed().ok);
  process.env.TENONRAIL_FROM_KNIFE_TESTER = '1';
  pass('测试器可调起维修稿模板', typeof repair.buildRepairMarkdown({}) === 'string');
  delete process.env.TENONRAIL_FROM_KNIFE_TESTER;
  pass('隐私政策两版均按清单执行刀测', ['legal/privacy.html','legal/paid/privacy.html'].every(
    file=>needsProductTest('本刀产品文件清单：'+file+'。')));
  pass('无产品面和旧产品稿分开处理', !needsProductTest('本刀产品文件清单：无\n参考 content/a.js') &&
    needsProductTest('content/a.js') && !needsProductTest('本刀产品文件清单：scripts/x.cjs'));
  return { ok: ok, lines: lines };
}

module.exports = {
  runKnifeTest: runKnifeTest,
  hasProductSurface: hasProductSurface,
  appendLedger: appendLedger,
  selfCheck: selfCheck,
};
