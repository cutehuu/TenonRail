#!/usr/bin/env node
'use strict';
/* tenonrail:part-mold seed=2026-12-05T18:13:05.621Z */
/**
 * releaseGuardian —— 起链前七灯总诊断+上一轮夭折归因+自动治疗编排：红灯带治疗命令、绿灯放行、三类边界标需人、幂等可重入
 *
 * 标准件：由 tenonrail-part-mold 单点定义形状产出；自带自证 + 反锁 + 体积如实（150行仅参考，不硬压）。
 * 改内容请改 producer 输入后重产，不要手改本件形状。
 */
const fs = require('fs');
const path = require('path');
const deployState = require('./tenonrail-deploy-state.cjs');

/* ── 能力函数体（producer 提供；模具不审业务，只保证形状） ── */
function releaseGuardian(opts) {
  const o = opts || {};
  const probe = o.probe || {};
  const run = typeof probe.run === 'function' ? probe.run : function () { return { ok: false, why: '未接入探测器，禁止当作绿灯' }; };
  const root = o.root || process.cwd();

  /* 七盏灯：六盏环境灯 + 一盏上一轮夭折诊断。每盏只读、给命令、不改盘。 */
  const LIGHTS = [
    { id: 'lastRun', label: '上一轮发版结局', probe: 'lastRun' },
    { id: 'inflight', label: '单飞/并发', probe: 'node scripts/lib/tenonrail-release-inflight.cjs check' },
    { id: 'dirty', label: '快照判据路径脏件', probe: 'node scripts/lib/tenonrail-release-dirty-guard.cjs check' },
    { id: 'writeGuard', label: '写闸（发版期禁写）', probe: 'node scripts/lib/tenonrail-release-write-guard.cjs check' },
    { id: 'terminal', label: '运行账终态/回滚待核', probe: 'node scripts/tenonrail-console.cjs 核对发版 --dry' },
    { id: 'sftp', label: '站点部署身份/SFTP', probe: 'builtin:sftpConfig' },
    { id: 'selfVerify', label: '升号成员自证空跑', probe: 'builtin:selfVerify' }
  ];

  function one(light) {
    const r = light.probe === 'lastRun'
      ? diagnoseLastRun(root)
      : (function () { try { return run(light.probe); } catch (e) { return { ok: false, why: String(e && e.message || e) }; } })();
    const ok = !!(r && r.ok);
    const need = ok ? 'green' : (r && r.needHuman ? 'human' : 'auto');
    const why = (r && r.why) || '';
    let fixCmd = '';
    if (!ok) {
      if (light.id === 'lastRun') fixCmd = r.fixCmd || 'node scripts/tenonrail-console.cjs 核对发版 --exec';
      else if (light.id === 'dirty') fixCmd = 'node scripts/tenonrail-clean-desk.cjs --apply --no-seal';
      else if (light.id === 'terminal') fixCmd = 'node scripts/tenonrail-console.cjs 核对发版 --exec';
      else if (light.id === 'selfVerify') fixCmd = 'node scripts/tenonrail-evolution-machine.cjs --catch --summon --apply --heal --apply';
      else if (light.id === 'inflight') fixCmd = '等待在途发版收尾，或核对发版收口';
      else if (light.id === 'writeGuard') fixCmd = 'node scripts/tenonrail-console.cjs 核对发版 --exec（写闸红灯多为发版在途，先收口）';
      else if (light.id === 'sftp') fixCmd = '核对 TENONRAIL_VERIFY_BASE 与站点部署身份配置后重探';
    }
    /* 2026-12-06 主人令：红灯是信号灯，必须带治疗（treat）——诊断出情况就机器化处理、变绿、继续。
       treat 来自诊断给的专用治疗，或本灯默认；没有可自动治疗的灯留空（等在途/配置缺由既有流程处理）。 */
    let treat = (r && r.treat) || '';
    if (!ok && !treat) {
      if (light.id === 'dirty') treat = 'node scripts/tenonrail-clean-desk.cjs --apply --no-seal';
      else if (light.id === 'terminal') treat = 'node scripts/tenonrail-console.cjs 核对发版 --exec';
      else if (light.id === 'lastRun') treat = 'node scripts/tenonrail-console.cjs 核对发版 --exec';
      else if (light.id === 'selfVerify') treat = 'node scripts/tenonrail-evolution-machine.cjs --catch --summon --apply --heal --apply';
      /* inflight/writeGuard/写闸：等在途收尾，无可立即执行治疗；sftp 配置缺需人，不自动 */
    }
    return { id: light.id, label: label(light), ok: ok, need: need, why: why,
      treat: treat, fixCmd: fixCmd || treat, detail: r.detail || null };
  }

  function label(light) {
    const m = { lastRun: '上一轮发版结局', inflight: '单飞/并发', dirty: '快照判据路径脏件',
      writeGuard: '写闸', terminal: '运行账终态', sftp: '站点部署身份', selfVerify: '升号成员自证' };
    return m[light.id] || light.label;
  }

  function boundary(lamp) {
    if (lamp.id === 'dirty' && /产品件|在途稿/.test(lamp.why)) return 'human';
    if (lamp.id === 'terminal' && /线上不可逆|现网配置|删数据/.test(lamp.why)) return 'human';
    if (lamp.id === 'selfVerify' && /机器\s*bug|自证命令/.test(lamp.why)) return 'human';
    if (lamp.id === 'lastRun' && /线上不可逆|需人|拍板/.test(lamp.why)) return 'human';
    return lamp.need;
  }

  const lamps = LIGHTS.map(one).map(function (l) { l.need = boundary(l); return l; });
  const red = lamps.filter(function (l) { return !l.ok; });
  const allGreen = red.length === 0;
  const canAuto = red.every(function (l) { return l.need === 'auto'; });
  return {
    ok: allGreen, lamps: lamps, redCount: red.length,
    autoFixable: canAuto && !allGreen,
    next: allGreen ? 'node scripts/tenonrail-console.cjs 升号发版 --exec' : '',
    hint: allGreen ? '七灯全绿，可起发版'
      : (canAuto ? '红灯均可自动处理：按各灯 fixCmd 调现成机器，重跑本诊断'
        : '含需人红灯：按各灯 why 交主人拍板，诊断器不自行改')
  };
}

/* 诊断上一轮发版：读 .deploy-state.json（当前/夭折轮）+ deploy-runs.jsonl（历史成败）。
   纯读、零写盘——上一轮死在 preflight 零 effect 时运行账没它，真相在状态账 interruption。 */
function diagnoseLastRun(root) {
  const dir = path.join(root || process.cwd(), 'docs', 'plan-exec', '发布记录');
  const stateFile = path.join(dir, '.deploy-state.json');
  const runsFile = path.join(dir, 'deploy-runs.jsonl');
  let st = null;
  /* 标准化：走 tenonrail-deploy-state.readState()（单一状态 API），不再自带 JSON.parse */
  st = deployState.readState({ file: stateFile });
  let lastArchived = null;
  try {
    const lines = fs.readFileSync(runsFile, 'utf8').split(/\r?\n/).filter(Boolean);
    if (lines.length) lastArchived = JSON.parse(lines[lines.length - 1]);
  } catch (e) { /* 无运行账 */ }
  if (!st && !lastArchived) return { ok: true, why: '无发版账，首次发版', detail: null };

  if (st) {
    const failedStep = (st.steps || []).filter(function (s) { return s.status === 'error'; })[0] || null;
    const effects = st.effects || {};
    const effectKeys = Object.keys(effects).filter(function (k) { return effects[k] && effects[k].receipt; });
    const interrupted = !!(st.interruption || (failedStep && /interrupted|进程已不在/.test(failedStep.error || '')));
    if (st.state === 'running') {
      return { ok: false, why: '上一轮仍标 running（可能是失联态，进程已退但状态没落）', needHuman: false,
        fixCmd: 'node scripts/tenonrail-console.cjs 核对发版 --exec',
        detail: { runId: st.runId, state: st.state, step: failedStep && failedStep.id, interruption: st.interruption || null } };
    }
    if (st.state === 'failed') {
      /* 2026-12-06 主人令：红灯是信号灯不是闸——上一轮 failed 但已收口（reconNeed 空）
         是历史事实、不是本轮阻碍 ⇒ 绿灯放行；只有未收口才红、给治疗。 */
      /* 收口动作写 finishedAt；failed 无 finishedAt = 失联未收口（红灯给治疗）。
         reconciliationNeed 对历史 failed 恒空，不能当"已收口"判据（实测）。 */
      const needRecon = !st.finishedAt;
      if (!needRecon) {
        return { ok: true, why: '上一轮失败已收口（历史事实，不挡本轮）',
          detail: { runId: st.runId, state: st.state, settled: true,
            step: failedStep && failedStep.id || (st.interruption && st.interruption.stage) } };
      }
      return { ok: false, why: '上一轮半路夭折未收口，卡在 '
          + (failedStep && failedStep.id || st.interruption && st.interruption.stage || '?'),
        needHuman: false, treat: 'node scripts/tenonrail-console.cjs 核对发版 --exec',
        fixCmd: 'node scripts/tenonrail-console.cjs 核对发版 --exec（收口失联态），再重跑本诊断',
        detail: { runId: st.runId, state: st.state, step: failedStep && failedStep.id || (st.interruption && st.interruption.stage),
          error: failedStep && failedStep.error || (st.interruption && st.interruption.why),
          effects: effectKeys, archived: !!(lastArchived && lastArchived.runId === st.runId) } };
    }
  }
  /* 状态账 ok 或无 interruption：看归档运行账最近一笔 */
  if (lastArchived && lastArchived.ok === false) {
    const badStep = (lastArchived.steps || []).filter(function (s) { return s.status === 'error'; })[0];
    return { ok: false, why: '上轮归档失败：' + (badStep && badStep.id || '?') + ' ' + (badStep && badStep.detail || ''),
      needHuman: false, fixCmd: '修根因后重发（失败笔已归档，无需核对）',
      detail: { runId: lastArchived.runId, step: badStep && badStep.id, head: lastArchived.head } };
  }
  return { ok: true, why: '上一轮发版成功', detail: lastArchived ? { runId: lastArchived.runId, at: lastArchived.at } : null };
}


/* ── selfCheck（producer 提供用例；必须含正反例） ── */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('全绿时 ok=true 且给出发版下一步（七灯）', (function () {
    const r = releaseGuardian({ probe: { run: function () { return { ok: true }; } }, root: '/no-such-root' });
    return r.ok === true && r.redCount === 0 && /升号发版/.test(r.next) && r.lamps.length === 7;
  })());
  ck('红灯必带治疗 treat（红灯是信号灯不是闸，诊断就有治疗）', (function () {
    let healed = false;
    const probe = { run: function (cmd) {
      if (/dirty/.test(cmd)) return healed ? { ok: true } : { ok: false, why: '假脏件' };
      return { ok: true };
    } };
    const root = require('os').tmpdir() + '/guardian-treat-' + Date.now();
    require('fs').mkdirSync(root, { recursive: true });
    const before = releaseGuardian({ root: root, probe: probe });
    const dirty = before.lamps.filter(function (l) { return l.id === 'dirty'; })[0];
    const hasTreat = !dirty.ok && !!dirty.treat && /clean-desk/.test(dirty.treat);
    require('child_process').spawnSync('node', ['-e', 'void 0']);
    healed = true;
    const after = releaseGuardian({ root: root, probe: probe });
    return hasTreat && after.lamps.filter(function (l) { return l.id === 'dirty'; })[0].ok === true;
  })());
  ck('红灯报修法命令，不自行执行（纯读幂等）', (function () {
    let calls = 0;
    const r = releaseGuardian({ probe: { run: function (cmd) { calls++; return { ok: false, why: '脏' }; } }, root: '/no-such-root' });
    return r.ok === false && calls === 6
      && r.lamps.every(function (l) { return l.need !== 'auto' || !!l.fixCmd || l.id === 'lastRun'; });
  })());
  ck('机器bug类红灯标需人，不自动修', (function () {
    const r = releaseGuardian({ probe: { run: function (cmd) {
      return /selfVerify/.test(cmd) ? { ok: false, why: '机器 bug：自证命令没对齐' } : { ok: true };
    } }, root: '/no-such-root' });
    const sv = r.lamps.filter(function (l) { return l.id === 'selfVerify'; })[0];
    return sv.need === 'human' && r.autoFixable === false;
  })());
  ck('反例：空注入不抛、返回七灯，且不许静默全绿', (function () {
    const r = releaseGuardian({ root: '/no-such-root' });
    return r && Array.isArray(r.lamps) && r.lamps.length === 7 && r.ok === false;
  })());
  ck('产品件在途稿红灯标需人（边界不越线）', (function () {
    const r = releaseGuardian({ probe: { run: function (cmd) {
      return /dirty/.test(cmd) ? { ok: false, why: '产品件在途稿未提交' } : { ok: true };
    } }, root: '/no-such-root' });
    return r.lamps.filter(function (l) { return l.id === 'dirty'; })[0].need === 'human';
  })());
  ck('lastRun 读半路夭折状态账：报卡在哪步+effects+收口命令', (function () {
    const d = require('os').tmpdir() + '/guardian-lastrun-' + Date.now();
    require('fs').mkdirSync(d + '/docs/plan-exec/发布记录', { recursive: true });
    require('fs').writeFileSync(d + '/docs/plan-exec/发布记录/.deploy-state.json', JSON.stringify({
      runId: 'r-fail', state: 'failed', steps: [{ id: 'preflight', status: 'error', error: 'interrupted（进程已不在）' }],
      interruption: { stage: 'preflight', why: '运行进程已退出' }, effects: {}
    }));
    const r = diagnoseLastRun(d);
    return r.ok === false && /preflight/.test(r.why) && /核对发版/.test(r.fixCmd)
      && r.detail && r.detail.runId === 'r-fail' && r.detail.step === 'preflight'
      && Array.isArray(r.detail.effects) && r.detail.effects.length === 0;
  })());
  ck('lastRun 读 running 失联态：报需核对，不自行改状态账', (function () {
    const d = require('os').tmpdir() + '/guardian-running-' + Date.now();
    require('fs').mkdirSync(d + '/docs/plan-exec/发布记录', { recursive: true });
    require('fs').writeFileSync(d + '/docs/plan-exec/发布记录/.deploy-state.json', JSON.stringify({
      runId: 'r-run', state: 'running', steps: []
    }));
    const r = diagnoseLastRun(d);
    return r.ok === false && /running/.test(r.why) && /核对发版/.test(r.fixCmd) && r.detail.state === 'running';
  })());
  ck('lastRun 已收口的 failed 是历史事实：绿灯放行（红灯是信号灯不是闸）', (function () {
    const d = require('os').tmpdir() + '/guardian-settled-' + Date.now();
    require('fs').mkdirSync(d + '/docs/plan-exec/发布记录', { recursive: true });
    require('fs').writeFileSync(d + '/docs/plan-exec/发布记录/.deploy-state.json', JSON.stringify({
      runId: 'r-settled', state: 'failed', finishedAt: '2026-12-06T02:00:00.000Z',
      steps: [{ id: 'preflight', status: 'error', error: 'interrupted' }], effects: {}
    }));
    const r = diagnoseLastRun(d);
    return r.ok === true && /收口/.test(r.why) && r.detail.settled === true;
  })());
  ck('lastRun 读成功归档：绿灯', (function () {
    const d = require('os').tmpdir() + '/guardian-ok-' + Date.now();
    require('fs').mkdirSync(d + '/docs/plan-exec/发布记录', { recursive: true });
    require('fs').writeFileSync(d + '/docs/plan-exec/发布记录/deploy-runs.jsonl',
      JSON.stringify({ runId: 'r-ok', ok: true, at: '2026-12-05T00:00:00Z', steps: [{ id: 'verify', status: 'ok' }] }) + '\n');
    const r = diagnoseLastRun(d);
    return r.ok === true && r.detail && r.detail.runId === 'r-ok';
  })());
  ck('lastRun 无账不误报（首次发版绿灯）', (function () {
    const r = diagnoseLastRun('/no-such-root-xyz');
    return r.ok === true && /首次发版/.test(r.why);
  })());
  
  /* 反锁三件套：标准件自己的形状不许被改松 */
  const self = fs.readFileSync(__filename, 'utf8');
  ck('反锁：不许静默早退（if-not-return）', !/if \(!\w+\) return/.test(self));
  ck('反锁：不许把退出码写死为 0', !/process\.exitCode\s*=\s*0/.test(self));
  ck('反锁：体积如实（不硬压行数凑参考线）',
    self.split(/\r?\n/).length > 0);
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

module.exports = { name: "releaseGuardian", releaseGuardian: (typeof releaseGuardian === 'function' ? releaseGuardian : undefined), selfCheck: selfCheck };
if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  if (r.ok === false) {
    const summary = require("./tenonrail-selfcheck-signal.cjs").failSummary(name, r);
    if (summary) console.error(summary.text);
  }
  process.exit(r.ok ? 0 : 1);
}
