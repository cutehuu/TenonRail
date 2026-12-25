'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
/**
 * 四层拆分方案闸：开刀前锁现网零件仍在 + 方案合同。
 * 开刀后按 docs/鲁班锁-质检观测四层拆分实施方案.md 改对应断言。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function exists(rel) {
  return fs.existsSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)));
}

async function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const planRel = 'docs/鲁班锁-质检观测四层拆分实施方案.md';
  const plan = read(planRel);
  pass(
    'split plan exists with standard mark',
    exists(planRel) && /对照标准：docs\/鲁班锁-实施方案标准规范.md/.test(plan)
  );
  pass(
    'plan rejects test db and experiments',
    /独立测试/.test(plan) && /实验平台/.test(plan) && /否决/.test(plan)
  );
  pass(
    'plan empty copy',
    /观测已关闭/.test(plan)
      && /验收事件表还没有行/.test(plan)
      && /开关未下发时观测保持开启/.test(plan)
  );

  const contracts = read('regression/domains/crash-obs/contracts.json');
  pass(
    'crash-obs contracts empty copy',
    /观测已关闭/.test(contracts)
      && /验收事件表还没有行/.test(contracts)
      && /开关未下发时观测保持开启/.test(contracts)
      && /这个时间窗没有崩溃日志/.test(contracts)
  );

  const js = read('content/js/tenonrailCrashLog.js');
  const php = read('includes/tenonrail_crash_log.php') + '\n' + fs.readdirSync(path.join(baseFor(repoRoot(), 'includes', 'crash-log'), 'includes', 'crash-log')).filter(function (n) {
    return n.slice(-4) === '.php';
  }).map(function (n) {
    return read('includes/crash-log/' + n);
  }).join('\n');
  const api = read('api/crash-log.php');
  const gate = read('regression/local/qa-change-gate.cjs');
  const settle = read('scripts/tenonrail-debug-settle.cjs');
  const query = read('scripts/query-crash-logs.cjs');
  const runLocal = read('regression/run.cjs');
  const fr = read('api/follow-read/probe.php');
  const map = read('scripts/lib/tenonrail-qa-path-map.cjs');

  pass('persist still exists', /function persist\(item\)/.test(js));
  pass('accept fail-only', /function acceptIsFailReason/.test(js) && /if \(!acceptIsFailReason\(reason\)\)/.test(js) && !/var everyHit/.test(js));
  pass('insert still tenonrail_crash_logs', /INSERT INTO tenonrail_crash_logs/.test(php));
  pass('redact still on insert', /tenonrail_crash_log_redact_extra/.test(php) && /function tenonrail_crash_log_secret_keys/.test(php));
  pass('sample skip still heartbeat only', /function tenonrail_crash_log_should_skip_sample/.test(php));
  pass('follow-read probe still insert', /tenonrail_accept_event_insert/.test(fr) && /POST api\/follow-read\/probe\.php/.test(fr));
  pass('desk home does not insert crash.obs.desk', /\$deskProbe = 'crash\.obs\.desk'/.test(api) && !/tenonrail_crash_log_insert\(\$pdo, \$deskRow\)/.test(api) && !/tenonrail_accept_event_insert\(\$pdo, \$deskRow\)/.test(api));
  pass('accept events table insert', /INSERT INTO tenonrail_accept_events/.test(php) && /function tenonrail_accept_event_insert/.test(php));
  pass('accept_events view empty copy', /view === 'accept_events'/.test(api) && /验收事件表还没有行/.test(api));
  pass('qa-change-gate still uses hasAcceptHook', /hasAcceptHook/.test(gate) && /function hasAcceptHook/.test(map));
  pass('qa-change-gate missing hook is FAIL', /pass\('挂钩 ' \+ rel, false\)/.test(gate) && !/挂钩不强制/.test(gate));
  pass('settle still forbids reply without fill', /不准回人/.test(settle));
  pass('query settle spawn is opt-in', /TENONRAIL_SETTLE/.test(query) && /--debug/.test(query) && /if \(!wantSettle\)/.test(query));
  pass('query-crash-logs reads tenonrail_accept_events', /tenonrail_accept_events/.test(query));
  pass('persist off returns without throw', /obsKnownOff/.test(js) && /catch \(ePersist\)/.test(js));
  pass('api GET obs_gate before login', /viewEarly === 'obs_gate'/.test(api) && /function tenonrail_obs_gate_enabled/.test(php));
  pass('api POST obs_gate staff', /\$action === 'obs_gate'/.test(api));
  pass(
    'local regression does not require query-crash-logs suite',
    !/query-crash-logs\.cjs/.test(runLocal.split('remote:')[0] || runLocal)
  );
  pass(
    'plan each-knife risk table',
    /## 4\.1 各刀风险与降低/.test(plan)
      && /\| A 尾巴 \|/.test(plan)
      && /\| B \|/.test(plan)
      && /\| C \|/.test(plan)
      && /\| D \|/.test(plan)
      && /失败当开/.test(plan)
  );
  pass('plan forbids 29th domain', /禁止第 29/.test(plan));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/crash-obs-split', run };
