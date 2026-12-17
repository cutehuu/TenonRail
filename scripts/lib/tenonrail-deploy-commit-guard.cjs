'use strict';
/**
 * 发版链 running 时拦产品/回归/发版脚本提交（清单#4）。
 * 发版跑着改代码、签锁、跑套件会把 preflight 拖死或让 clean 报告作废。
 */
const deployState = require('./tenonrail-deploy-state.cjs');
const BYPASS_ENV = 'TENONRAIL_DEPLOY_COMMIT_DURING_SHIP';

function touchesDeploySurface(rel) {
  const x = String(rel).replace(/\\/g, '/');
  if (/^(content|api|includes|mobile|tools)\//.test(x)) return true;
  if (x.indexOf('regression/') === 0) return true;
  if (/^scripts\/(deploy|ship|sync-content|tenonrail-page-build|publish-mobile|tenonrail-release|tenonrail-ship|tenonrail-virus|tenonrail-quality|tenonrail-deploy)/.test(x)) return true;
  return false;
}

/**
 * @param {string[]} stagedPaths
 */
function judge(stagedPaths) {
  const paths = (stagedPaths || []).map(function (p) { return String(p).replace(/\\/g, '/'); });
  if (String(process.env[BYPASS_ENV] || '') === '1') {
    return { ok: true, code: 'bypass', warn: BYPASS_ENV + '=1 已显式绕过（发版跑时改表面自承风险）' };
  }
  /* 2026-11-22 下线：快照发版密封之后，主树改动不进本轮（镜像也在快照内自建），
     所以「发版跑着就不许提交」这条整片拦已经没有必要——它挡住的只是正当的工作。
     当初它真正要防的是「发版把我正在改的半成品一起提交掉」，那件事现在由
     `tenonrail-release-commit` 的 **mtime 边界**兜住：mtime 晚于本轮起跑时刻的件不进自动提交。
     所以这里只留提示，不再拒提。 */
  let act;
  try { act = deployState.activeRun(); } catch (e) { return { ok: true, code: 'no-state' }; }
  if (!act.running || !act.alive) return { ok: true, code: 'idle' };
  const hit = paths.filter(touchesDeploySurface);
  if (!hit.length) return { ok: true, code: 'ship-running-harmless' };
  return {
    ok: true,
    code: 'ship-running-allowed',
    warn: '发版在跑（步=' + (act.step && act.step.id ? act.step.id : '?') + '）：放行提交；'
      + '在飞的改动不会进本轮自动提交（tenonrail-release-commit 的 mtime 边界）',
  };
}

/** 历史入口保留（有调用方可能直接问「这条路径在发版时能不能提」）。 */
function judgeLegacyBlock(stagedPaths) {
  let act;
  try { act = deployState.activeRun(); } catch (e) { return { ok: true, code: 'no-state' }; }
  if (!act.running || !act.alive) return { ok: true, code: 'idle' };
  const hit = paths.filter(touchesDeploySurface);
  if (!hit.length) return { ok: true, code: 'ship-running-harmless' };
  const step = act.step && act.step.id ? act.step.id : '(未知步)';
  return {
    ok: false,
    code: 'ship-running',
    preset: act.preset || '',
    step: step,
    head: act.head || '',
    pid: act.pid || 0,
    paths: hit,
  };
}

/** 收口时过滤掉会碰发版面的件（碰发版面的并行提交会互相污染）。 */
function filterConcurrentSafe(paths) {
  try { return (paths || []).filter(function (p) { return !touchesDeploySurface(p); }); }
  catch (e) { return (paths || []).slice(); }
}

/** 路径判定告警文本（空串=无告警）。 */
function judgePathsWarn(paths) {
  try { const j = judge(paths); return j.warn ? String(j.warn) : ''; }
  catch (e) { return ''; }
}

module.exports = {
  BYPASS_ENV: BYPASS_ENV,
  touchesDeploySurface: touchesDeploySurface,
  judge: judge,
  filterConcurrentSafe: filterConcurrentSafe,
  judgePathsWarn: judgePathsWarn,
};