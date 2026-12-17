'use strict';
/**
 * 发版窗「快照父 SHA」：deploy-state.startHead 与当前 HEAD 比对。
 * 第二段快照发版拍板 5：窗内拒旁路落刀改树，续跑须 --allow-head-change。
 */
const deployState = require('./tenonrail-deploy-state.cjs');

function headSha() {
  return deployState.headSha ? deployState.headSha() : '';
}

/**
 * @param {{ allowDrift?: boolean }} opts
 * @returns {{ ok: boolean, skip?: boolean, why?: string, startHead?: string, curHead?: string }}
 */
function judgeWindowHead(opts) {
  const o = opts || {};
  const allow = o.allowDrift === true
    || process.env.TENONRAIL_DEPLOY_ALLOW_HEAD_DRIFT === '1';
  const readOpts = o.stateFile ? { file: o.stateFile } : undefined;
  const st = deployState.readState(readOpts);
  if (!st || st.state !== 'running') return { ok: true, skip: true, why: '无运行中发版账' };
  const start = String(st.startHead || '');
  const cur = headSha();
  if (!start || !cur) return { ok: false, why: '取不到 startHead 或 HEAD' };
  if (start === cur) return { ok: true, startHead: start, curHead: cur };
  if (allow) {
    return { ok: true, drift: true, startHead: start, curHead: cur, why: '已放行 HEAD 漂移' };
  }
  return {
    ok: false,
    startHead: start,
    curHead: cur,
    why: '发版窗 HEAD 已变（' + start.slice(0, 12) + '→' + cur.slice(0, 12)
      + '）；续跑须 deploy-orchestrator resume --allow-head-change',
  };
}

module.exports = { judgeWindowHead: judgeWindowHead, headSha: headSha };

/* 2026-12-08：补形状自检 —— 本件原先完全无自检。
   范围诚实：只验导出齐全与类型；业务正确性由调用方/落刀自证承担。 */
function selfCheck() {
  const checks = [];
  function ck(n, ok) { checks.push({ name: n, ok: !!ok }); }
  ck('导出 judgeWindowHead 可调用（形状自检，不验业务）', typeof judgeWindowHead === 'function');
  ck('导出 headSha 可调用（形状自检，不验业务）', typeof headSha === 'function');
  return { ok: checks.every(function (c) { return c.ok; }), checks: checks };
}

if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + c.name); });
  console.log('[自检] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}
