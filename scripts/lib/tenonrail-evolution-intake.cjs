#!/usr/bin/env node
'use strict';
/**
 * 进化机 intake 接盘：去重、下一步命令、发版窗推迟（2026-11-24）
 * 灰区少 spam、不写 edit-guard --check 误导；写稿灰交给 --resume --follow。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const LOCK_REL = 'docs/plan-exec/发布记录/.release-auto.lock';

function norm(rel) { return String(rel || '').replace(/\\/g, '/'); }

function shipWindowActive() {
  const abs = path.join(ROOT, LOCK_REL);
  try {
    const pid = Number(String(fs.readFileSync(abs, 'utf8')).trim());
    if (!pid) return false;
    try { process.kill(pid, 0); return true; } catch (eK) { return false; }
  } catch (e) { return false; }
}

function planFromSignal(sig) {
  const s = sig || {};
  const t = norm(s.target);
  if (/\.md$/i.test(t)) return t;
  const blob = [String(s.text || ''), String(s.next || '')].join(' ');
  const m = blob.match(/docs\/[\w./\-_]+\.md/);
  return m ? norm(m[0]) : '';
}

function signalKey(sg) {
  const s = sg || {};
  const r = s.route || {};
  return [
    String(s.machine || ''), String(s.consoleRunId || ''), String(s.runId && s.machine==='ship' ? s.runId : ''),
    String(s.phase || ''),
    String(r.kind || s.kind || ''),
    norm(s.target),
    String(s.text || '').slice(0, 96),
    r.defer ? 'defer' : '',
  ].join('|');
}

/** 待办去重：同键合并，保留 rep + count */
function dedupePending(list) {
  const map = {};
  (list || []).forEach(function (sg) {
    const k = signalKey(sg);
    if (!map[k]) map[k] = { rep: sg, count: 0, plans: {} };
    map[k].count += 1;
    const p = planFromSignal(sg);
    if (p) map[k].plans[p] = 1;
  });
  return Object.keys(map).map(function (k) {
    const row = map[k];
    row.plans = Object.keys(row.plans);
    return row;
  });
}

// Never borrow the active project's latest release for a historical signal.
function releaseReadback(signal) {
  const cmd=require('./tenonrail-release-resume-hint.cjs').statusFor(signal.consoleRunId);
  return cmd || '缺原派发绑定，保留原信号待核。不触发重新派发';
}

function cmdForIntake(route, sig, opts) {
  const r = route || {};
  const s = sig || {};
  const kind = String(r.kind || s.kind || '');
  const t = norm(s.target);
  const plan = planFromSignal(s);
  const dupN = opts && opts.count > 1 ? Number(opts.count) : 1;

  if (s.machine==='ship' && s.kind==='ship-chain-red') return releaseReadback(s);
  if (r.defer) {
    return '发版在跑：脏产品树预期内 → node scripts/tenonrail-ship-machine.cjs --status（等 release-auto 收口，勿 --renew/--deliver）';
  }

  if (kind === 'draft-machine-gap' || (kind === 'tool-anomaly' && /fill-heart|语义槽|heartUnfillable/i.test(s.text + t))) {
    if (plan) {
      if (dupN >= 2) {
        if (shipWindowActive()) {
          return '发版窗：收口后 node scripts/tenonrail-draft-machine.cjs --renew --plan=' + plan
            + ' --write，再 --resume --follow --plan=' + plan + '（重复 gap×' + dupN + '）';
        }
        return 'node scripts/tenonrail-draft-machine.cjs --renew --plan=' + plan
          + ' --write；再 node scripts/tenonrail-draft-machine.cjs --resume --follow --plan=' + plan
          + '（重复 gap×' + dupN + '：先重钉行号）';
      }
      return 'node scripts/tenonrail-draft-machine.cjs --resume --follow --plan=' + plan
        + '（机械槽；语义槽仍须 scripts/ 施工口或进化快稿）';
    }
    return '机器件缺口：node scripts/tenonrail-evolution-machine.cjs --heal --hours=1 --takeover（或起进化快稿改 scripts/）';
  }

  if (kind === 'draft-structure' && plan) {
    return 'node scripts/tenonrail-draft-machine.cjs --resume --follow --plan=' + plan
      + '（或单步 --renew ' + plan + ' --write）';
  }

  if (kind === 'part-gap' && /产品面树不干净|treeDirty|树不干净|C 层状态槽/.test(String(s.text || ''))) {
    if (shipWindowActive()) {
      return '发版窗：等产品脏树自然收口；看 node scripts/tenonrail-ship-machine.cjs --status';
    }
    return 'node scripts/tenonrail-single-writer.cjs --check（产品树脏：点名提交或等发版收口）';
  }

  /* 排障机的未建层剧本：机器件缺口，不能被 part-gap 的 owner=draft-machine 引去写产品稿 */
  if (kind === 'debug-layer-gap') {
    return '排障机未建层剧本（机器件）：node scripts/tenonrail-evolution-machine.cjs --prescribe "'
      + String(s.text || '未建层剧本').slice(0, 80) + '"；补层走 scripts/lib/tenonrail-root-layer.cjs 施工口＋变异自证'
      + (t ? '（目标 ' + t + '）' : '');
  }

  switch (r.owner) {
    case 'draft-machine':
      if (/\.md$/i.test(t)) {
        return 'node scripts/tenonrail-draft-machine.cjs --resume --follow --plan=' + t
          + '（或 --renew ' + t + ' --write）';
      }
      return '先起提案稿：node scripts/tenonrail-draft-machine.cjs --seed <新稿路径> --title=改（产品路径）：要解决什么（体裁由分析器定，不收 --genre）'
        + '（正文写「根因＋修法＋自检用例」' + (t ? '，针对 ' + t : '') + '；落刀要人点头）';
    case 'suite-machine':
      return 'node scripts/tenonrail-suite-machine.cjs --next' + (t ? '；单件 --repair ' + t : '');
    case 'ledger-tool':
      return 'node scripts/tenonrail-clean-roster-sync.cjs';
    case 'ota-history':
      return releaseReadback(s);
    case 'env-isolation':
      return 'node scripts/lib/tenonrail-red-isolation.cjs --rerun "<命令>"';
    case 'edit-guard':
      return (t ? 'node scripts/lib/tenonrail-edit-guard.cjs --check ' + t : 'node scripts/lib/tenonrail-edit-guard.cjs --who <件>')
        + '（若实质是放宽拦截，属判据松紧，先问人）';
    case 'supervisor':
      if (kind === 'ship-chain-red' || /发版|preflight|qa_local|链红/i.test(String(s.text || ''))) {
        return releaseReadback(s);
      }
      return '（监督续修：看分诊 why，修闸/产品后按 ship-machine --status 续跑）';
    default:
      return '（转人：看上面「为什么不能自动」）';
  }
}

/** 重复 draft-machine-gap（同稿×N≥2）：先 renew 再 follow */
function pickRepeatGapRenewPlan(groups, minCount) {
  const min = minCount == null ? 2 : Number(minCount);
  const plans = {};
  (groups || []).forEach(function (g) {
    const sg = g.rep;
    const r = sg.route || {};
    if (r.defer) return;
    const k = String(sg.kind || '');
    const plan = planFromSignal(sg);
    if (!plan) return;
    if (!plans[plan]) plans[plan] = { gap: 0, structure: 0, other: 0 };
    if (k === 'draft-machine-gap') plans[plan].gap += g.count;
    else if (k === 'draft-structure') plans[plan].structure += g.count;
    else plans[plan].other += g.count;
  });
  const keys = Object.keys(plans).filter(function (p) {
    const st = plans[p];
    return st.gap >= min && st.structure === 0 && st.other === 0;
  });
  if (keys.length !== 1) return '';
  return keys[0];
}

/** 灰区写稿接盘：仅 draft-structure + 可选 defer 的脏树，对单一 plan 跑 follow */
function pickDraftTakeoverPlan(groups) {
  const plans = {};
  (groups || []).forEach(function (g) {
    const sg = g.rep;
  const r = sg.route || {};
    if (r.defer) return;
    const k = String(sg.kind || '');
    const plan = planFromSignal(sg);
    if (!plan) return;
    if (!plans[plan]) plans[plan] = { structure: 0, gap: 0, other: 0 };
    if (k === 'draft-structure') plans[plan].structure += g.count;
    else if (k === 'draft-machine-gap') plans[plan].gap += g.count;
    else plans[plan].other += g.count;
  });
  const keys = Object.keys(plans).filter(function (p) {
    const st = plans[p];
    return st.structure > 0 && st.other === 0 && st.gap === 0;
  });
  if (keys.length !== 1) return '';
  return keys[0];
}

function selfCheck() {
  const checks = [];
  function add(name, ok) { checks.push({ name: name, ok: !!ok }); }

  add('planFromSignal 认 target', planFromSignal({ target: 'docs/wip/a.md' }) === 'docs/wip/a.md');
  add('dedupe 合并两条同键', (function () {
    const a = { machine: 'draft', phase: 'fill', kind: 'draft-machine-gap', target: 'scripts/x.cjs',
      text: '语义槽：同', route: { kind: 'draft-machine-gap' } };
    const d = dedupePending([a, Object.assign({}, a)]);
    return d.length === 1 && d[0].count === 2;
  })());
  add('draft-machine-gap 下一步是 resume follow', /resume --follow/.test(
    cmdForIntake({ kind: 'draft-machine-gap', owner: 'edit-guard' },
      { kind: 'draft-machine-gap', target: 'scripts/lib/tenonrail-draft-fill-heart.cjs',
        text: '语义槽：x', next: 'node scripts/tenonrail-draft-machine.cjs --blueprint docs/wip/z.md' })));
  add('edit-guard 不是 fill-heart 默认下一步', !/--check scripts\/lib\/tenonrail-draft-fill-heart/.test(
    cmdForIntake({ kind: 'draft-machine-gap', owner: 'edit-guard' },
      { kind: 'draft-machine-gap', target: 'scripts/lib/tenonrail-draft-fill-heart.cjs', text: '语义槽' })));
  add('gap×2 下一步含 renew', /--renew --plan=docs\/wip\/g\.md --write/.test(
    cmdForIntake({ kind: 'draft-machine-gap', owner: 'draft-machine' },
      { kind: 'draft-machine-gap', target: 'docs/wip/g.md', text: '语义槽', next: '--plan=docs/wip/g.md' },
      { count: 3 })));
  add('pickRepeatGapRenewPlan 单稿', (function () {
    const sig = { kind: 'draft-machine-gap', target: 'docs/wip/x.md', text: 'a', next: 'plan=docs/wip/x.md' };
    const g = dedupePending([sig, sig, sig]);
    return pickRepeatGapRenewPlan(g) === 'docs/wip/x.md';
  })());
  add('发版及 OTA 信号只查本次派发，缺身份不借最新轮或执行处方',()=>{
    const signal={kind:'ship-chain-red',text:'qa_local 红',target:'local/foo',consoleRunId:'console-1234567890000-aabbccddee00'};
    return ['supervisor','ota-history'].every(owner=>{
      const next=cmdForIntake({kind:signal.kind,owner},signal);
      const missing=cmdForIntake({kind:signal.kind,owner},{...signal,consoleRunId:''});
      return next==='node scripts/tenonrail-console.cjs --status '+signal.consoleRunId
        && missing.includes('缺原派发绑定') && !/node |--apply|--exec/.test(missing);
    });
  });

  const ok = checks.every(function (c) { return c.ok; });
  return { ok: ok, checks: checks };
}

module.exports = {
  ROOT: ROOT,
  shipWindowActive: shipWindowActive,
  planFromSignal: planFromSignal,
  dedupePending: dedupePending,
  cmdForIntake: cmdForIntake,
  pickDraftTakeoverPlan: pickDraftTakeoverPlan,
  pickRepeatGapRenewPlan: pickRepeatGapRenewPlan,
  selfCheck: selfCheck,
};

if (require.main === module) {
  const sc = selfCheck();
  sc.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  process.exit(sc.ok ? 0 : 1);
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
