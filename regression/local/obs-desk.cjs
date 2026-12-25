'use strict';

const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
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

  const php = read('includes/tenonrail_crash_log.php') + '\n' + fs.readdirSync(path.join(baseFor(repoRoot(), 'includes', 'crash-log'), 'includes', 'crash-log')).filter(function (n) {
    return n.slice(-4) === '.php';
  }).map(function (n) {
    return read('includes/crash-log/' + n);
  }).join('\n');
  const api = read('api/crash-log.php');
  const query = read('scripts/query-crash-logs.cjs');
  const freeze = read('regression/local/crash-log-accept-freeze.cjs');
  const plan = read('docs/鲁班锁-质检排障观测实施方案.md');
  const fr = read('api/follow-read/probe.php');
  const silentQ = read('scripts/query-silent-probes.cjs');
  const orch = read('scripts/deploy-orchestrator.cjs');
  const runLocal = read('regression/run.cjs');

  pass('plan exists', /质检排障观测/.test(plan) && /tenonrail_crash_log_should_skip_sample/.test(plan));
  pass(
    'home html still joins probe desk and issue desk',
    /function tenonrail_crash_log_send_home_html/.test(php)
      && /tenonrail_crash_log_probe_desk/.test(api)
      && /tenonrail_crash_log_issue_desk/.test(api)
  );
  pass(
    'accept sample skip still exists',
    /function tenonrail_crash_log_should_skip_sample/.test(php)
      && /INTERVAL 6 HOUR/.test(php)
  );
  pass(
    'accept skip identity uses reason key branch',
    /function tenonrail_crash_log_accept_ident/.test(php)
      && /\$ex\['reason'\]/.test(php)
      && /\$ex\['branch'\]/.test(php)
  );
  pass('probe catalog reads accept-node-probes.json', /accept-node-probes\.json/.test(php));
  pass('query-crash-logs has time window', /mustTime/.test(query) && /tenonrail_crash_logs/.test(query));
  pass(
    'query then settle gate',
    /tenonrail-debug-settle\.cjs/.test(query)
      && /不准回人/.test(read('scripts/tenonrail-debug-settle.cjs'))
      && /probes-ready/.test(read('scripts/tenonrail-debug-settle.cjs'))
  );
  pass(
    'query-crash-logs filters probe source user ota apk with row cap',
    /argVal\('probe'\)/.test(query)
      && /argVal\('source'\)/.test(query)
      && /argVal\('user'\)/.test(query)
      && /argVal\('ota'\)/.test(query)
      && /argVal\('apk'\)/.test(query)
      && /AND message LIKE \?/.test(query)
      && /AND source = \?/.test(query)
      && /AND user_id = \?/.test(query)
      && /AND ota_revision = \?/.test(query)
      && /AND app_version = \?/.test(query)
      && /这个时间窗没有崩溃日志/.test(query)
      && /\. "ORDER BY id DESC";/.test(query)
      && /\$sql \.= " LIMIT " \. \$detailLimit;/.test(query)
      && /\$sqlA \.= " LIMIT " \. \$detailLimit;/.test(query)
  );
  pass('crash-log-accept freeze forbids growth', /const MAX_CHECK = \d+/.test(freeze) && /只许减少/.test(freeze));
  pass('follow-read probe file still present', /tenonrail_accept_event_insert/.test(fr) && /tenonrail_crash_log_should_skip_sample/.test(fr));
  pass(
    'follow-read probe stays own URL into accept table',
    /POST api\/follow-read\/probe\.php/.test(fr)
      && /\$extra\['via'\] = 'probe\.php'/.test(fr)
      && /tenonrail_accept_event_insert\(\$pdo, \$row\)/.test(fr)
      && /follow-read\/probe\.php/.test(read('content/js/tenonrailCrashLog.js'))
      && /function postFollowProbe/.test(read('content/js/tenonrailCrashLog.js'))
      && !/crash-log\.php/.test(fr)
  );
  pass(
    'desk home and probes filter apk like query --apk',
    /\$apk = tenonrail_crash_log_apk_norm\(\(string\) \(\$_GET\['apk'\] \?\? ''\)\)/.test(api)
      && /tenonrail_crash_log_probe_desk\(\$pdo, \$apk\)/.test(api)
      && /tenonrail_crash_log_issue_desk\(\$pdo, \$apk/.test(api)
      && /input name="apk"/.test(php)
      && /空=全部壳/.test(php)
  );
  pass(
    'query --ota stays AND ident formula unchanged',
    /argVal\('ota'\)/.test(query)
      && /function tenonrail_crash_log_accept_ident/.test(php)
      && /\$ex\['reason'\]/.test(php)
      && /\$ex\['branch'\]/.test(php)
  );
  pass(
    'extra redact token and phone on insert',
    /function tenonrail_crash_log_redact_extra/.test(php)
      && /function tenonrail_crash_log_secret_keys/.test(php)
      && /'phone'/.test(php)
      && /'token'/.test(php)
      && /redactExtra/.test(read('content/js/tenonrailCrashLog.js'))
  );
  pass(
    'retain prune is staff POST not silent GET',
    /function tenonrail_crash_log_retain_days/.test(php)
      && /function tenonrail_crash_log_retain_preview/.test(php)
      && /function tenonrail_crash_log_retain_prune/.test(php)
      && /没有超过保留期的日志/.test(php)
      && /retain_prune/.test(api)
      && /view === 'retain'/.test(api)
  );
  pass(
    'critical issues notify staff via owner dm',
    /function tenonrail_crash_log_issue_notify/.test(php)
      && /tenonrail_crash_log_issue_severity/.test(php)
      && /tenonrail_owner_send_dm/.test(php)
      && /没有可通知的站长或管理员/.test(php)
  );
  pass(
    'user card groups sessions by OTA and shows native_engine',
    /function tenonrail_crash_log_user_sessions/.test(php)
      && /native_engine/.test(php)
      && /打开 · /.test(php)
      && /OTA 空/.test(php)
      && /打开号空/.test(php)
  );
  pass(
    'crash log crumbs extra.open and seq',
    /function attachCrumb/.test(read('content/js/tenonrailCrashLog.js'))
      && /tenonrail_crash_open_v1/.test(read('content/js/tenonrailCrashLog.js'))
      && /function tenonrail_crash_log_row_open/.test(php)
      && /function tenonrail_crash_log_row_seq/.test(php)
  );
  pass(
    'silent probe query is opt-in mainline after verify',
    /TENONRAIL_CHECK_SILENT_PROBES/.test(silentQ)
      && /silent-mainline\.json/.test(silentQ)
      && /hasFlag\('mainline'\)/.test(silentQ)
      && /accept-node-probes\.json/.test(silentQ)
      && /tenonrail_crash_logs WHERE source/.test(silentQ)
      && /TENONRAIL_CHECK_SILENT_PROBES === '1'/.test(orch)
      && /--mainline/.test(orch)
      && /silent-mainline\.json/.test(orch)
      && /query-silent-probes\.cjs/.test(orch)
      && !/query-silent-probes/.test(runLocal)
      && fs.existsSync(path.join(baseFor(repoRoot(), 'regression', 'local', 'silent-mainline.json'), 'regression', 'local', 'silent-mainline.json'))
  );
  let mainlineOk = false;
  try {
    const mainline = JSON.parse(read('regression/local/silent-mainline.json'));
    const cat = JSON.parse(read('regression/local/accept-node-probes.json'));
    const set = {};
    (cat.nodes || []).forEach(function (n) {
      if (n && n.probe) set[String(n.probe)] = 1;
    });
    const probes = Array.isArray(mainline.probes) ? mainline.probes : [];
    mainlineOk = probes.length >= 8 && probes.length < 80 && probes.every(function (p) {
      return set[String(p)];
    });
  } catch (eMain) {
    mainlineOk = false;
  }
  pass('silent-mainline is a registered subset', mainlineOk);
  pass(
    'qa change gate uses path-map',
    /qa-change-gate/.test(runLocal)
      && /tenonrail-split-domain-debt/.test(read('scripts/tenonrail-split-domain-debt.cjs'))
      && /"id": "home"/.test(read('regression/domains/path-map.json'))
  );
  pass(
    'qa round report prints probe and monolith remainder',
    /本轮质检报告/.test(read('scripts/lib/tenonrail-qa-round-report.cjs'))
      && /巨石剩余/.test(read('scripts/lib/tenonrail-qa-round-report.cjs'))
      && /formatRoundReport/.test(read('regression/local/qa-change-gate.cjs'))
  );
  const jsCrash = read('content/js/tenonrailCrashLog.js');
  pass(
    'crash log appVersion skips stub 1.0 UA',
    /function isStubApkLabel/.test(jsCrash)
      && /tenonrail_crash_log_ver_blank/.test(php)
      && /'1\.0'/.test(php)
  );
  pass(
    'accept level warn for noise reasons and desk can show noise',
    /function tenonrail_crash_log_accept_level/.test(php)
      && /function acceptLevel/.test(jsCrash)
      && /includeNoise/.test(api)
      && /noise=1/.test(php)
      && /显示成功验收/.test(php)
      && /隐藏成功验收/.test(php)
      && /tenonrail_crash_log_accept_level/.test(fr)
      && /tenonrail_crash_log_accept_level/.test(read('includes/tenonrail_follow_read.php'))
  );

  let cq = null;
  let cqErr = '';
  try {
    cq = require(path.join(baseFor(repoRoot(), 'scripts', 'query-crash-logs.cjs'), 'scripts', 'query-crash-logs.cjs'));
  } catch (eReq) {
    cqErr = String((eReq && eReq.message) || eReq).slice(0, 200);
  }
  const own = read('regression/local/obs-desk.cjs');
  const cqReady = !!cq
    && typeof cq.normalizeTime === 'function'
    && typeof cq.mustTime === 'function'
    && typeof cq.plusOneSecond === 'function'
    && typeof cq.windowPlan === 'function'
    && typeof cq.parseIdList === 'function'
    && typeof cq.escapeLike === 'function'
    && typeof cq.classifyQueryOutput === 'function'
    && typeof cq.phpBody === 'string';
  const cqWin = cqReady
    ? cq.windowPlan('2026-11-02 00:00', '2026-11-02 23:59', {})
    : null;
  pass(
    '取数件可离线 require（纯函数导出口在）',
    cqReady
      && typeof cq.normalizeTime === 'function'
      && typeof cq.plusOneSecond === 'function'
      && typeof cq.windowPlan === 'function'
      && typeof cq.escapeLike === 'function'
      && typeof cq.classifyQueryOutput === 'function'
  );
  if (!cq) lines.push('[FAIL] 取数件 require 抛错：' + cqErr);
  pass(
    'until 分钟形上界补到 :59（日窗尾秒不再缺）',
    cqReady
      && cq.normalizeTime('until', '2026-11-02 23:59', 'end') === '2026-11-02 23:59:59'
      && cq.normalizeTime('since', '2026-11-02 23:59', 'start') === '2026-11-02 23:59:00'
  );
  pass(
    '右端取到下一秒（半开区间的操作数）',
    cqReady && cqWin
      && cqWin.untilExclusive === '2026-11-03 00:00:00'
      && cq.plusOneSecond('2026-10-31 23:59:59') === '2026-11-01 00:00:00'
      && cq.plusOneSecond('2026-11-02 20:00:59') === '2026-11-02 20:01:00'
  );
  pass(
    '时间窗仍只收严格两形（没为过闸放宽）',
    cqReady &&
      (function () {
        let leaked = 0;
        ['2026-11-02 24:00', '11-02 23:59', '2026-11-02 23:59:5', '', '2026-11-02T23:59:99'].forEach(function (s) {
          try {
            cq.normalizeTime('until', s, 'end');
            leaked += 1;
          } catch (eBad) { /* 该红 */ }
        });
        return leaked === 0 && cq.normalizeTime('until', '2026-11-02T23:59', 'end') === '2026-11-02 23:59:59';
      })()
  );
  pass(
    '窗口两处都左闭右开且带出右端操作数',
    cqReady &&
      (cq.phpBody.match(/created_at >= \? AND created_at < \?/g) || []).length === 2
      && (cq.phpBody.match(/\[\$since, \$untilX\];/g) || []).length === 2
      && /'untilExclusive' => \$untilX,/.test(cq.phpBody)
      && /（查询用 created_at < /.test(query)
  );
  pass('!/ 两端闭区间窗口已退出', !/created_at >= \? AND created_at <= \?/.test(query));
  pass('!/ 两端一律补 :00 的旧归一已退出', !/return s\.length === 16 \? s \+ ':00' : s;/.test(query));
  pass(
    'as-of 回填仍用 created_at <= ?（版本回填不是窗口）',
    /created_at <= \? ORDER BY id DESC LIMIT 1/.test(query) && /apk_asof/.test(query) && /ota_asof/.test(query)
  );
  pass(
    '明细按 detailLimit 收口且超限显形',
    cqReady &&
      /MAX_ROWS_DEFAULT = 3000/.test(query)
      && /'countOnly' => (true|false),/.test(cq.phpBody)
      && /'maxRows' => \d+,/.test(cq.phpBody)
      && /'detailLimit' => \$detailLimit,/.test(cq.phpBody)
      && /'truncated' => \$truncated,/.test(cq.phpBody)
      && /\$truncated = false;/.test(cq.phpBody)
      && /\$crashCount > count\(\$items\)/.test(cq.phpBody)
      && /\$acceptCount > count\(\$acc\)/.test(cq.phpBody)
  );
  pass(
    '聚合面出天数／用户数／探针分布三种 GROUP BY，明细腿独立',
    cqReady &&
      /'aggregate' => \$agg,/.test(cq.phpBody)
      && /'aggregateUser' => \$aggUser,/.test(cq.phpBody)
      && /'aggregateProbe' => \$aggProbe,/.test(cq.phpBody)
      && (cq.phpBody.match(/GROUP BY day ORDER BY day DESC LIMIT 400/g) || []).length === 2
      && (cq.phpBody.match(/GROUP BY user_id ORDER BY n DESC LIMIT 200/g) || []).length === 2
      && (cq.phpBody.match(/GROUP BY fp ORDER BY n DESC LIMIT 200/g) || []).length === 2
      && (cq.phpBody.match(/SUBSTRING_INDEX\(message, ' ', -1\)/g) || []).length === 2
      && /\$aggCapped = \(count\(\$agg\) >= 400 \|\| count\(\$aggUser\) >= 200 \|\| count\(\$aggProbe\) >= 200\);/.test(cq.phpBody)
      && /'aggregateCapped' => \$aggCapped,/.test(cq.phpBody)
  );
  pass(
    '面由窗口宽度定：宽窗自动聚合、窄窗才拉明细',
    cqReady &&
      cq.windowPlan('2026-11-02 00:00', '2026-11-02 23:59', {}).mode === 'aggregate'
      && cq.windowPlan('2026-11-02 00:00', '2026-11-02 23:59', {}).autoAggregate === true
      && cq.windowPlan('2026-11-02 00:00', '2026-11-02 23:59', { forceDetail: true }).mode === 'detail'
      && cq.windowPlan('2026-11-02 20:00', '2026-11-02 21:00', {}).mode === 'detail'
      && cq.windowPlan('2026-11-02 20:00', '2026-11-02 21:00', { countOnly: true }).mode === 'aggregate'
      && /plan\.mode === 'aggregate' \? 0 : maxRows/.test(query)
      && /--count-only 与 --detail 冲突/.test(query) && /--count-only/.test(query) && /--detail/.test(query)
  );
  pass(
    '按 id 取明细这一面不套时间窗（收窄到某枚 id）',
    cqReady &&
      cq.windowPlan('2026-10-27 00:00', '2026-11-02 23:59', { ids: cq.parseIdList('64569, 64570') }).mode === 'by_id'
      && cq.parseIdList('64569,64570').join(',') === '64569,64570'
      && (function () {
        let leaked = 0;
        ['abc', '64569;DROP', '64569 x', ' ' + '-1'].forEach(function (s) {
          try {
            cq.parseIdList(s);
            leaked += 1;
          } catch (eId) { /* 该红 */ }
        });
        return leaked === 0;
      })()
      && (cq.phpBody.match(/AND id IN \(' \. \$idIn/g) || []).length === 2
      && /\$idIn = ""/.test(cq.phpBody)
      && /\$aggFull = false;/.test(cq.phpBody)
  );
  pass(
    'probe 的 % _ 反斜杠按 LIKE 转义（不再删字符造假零）',
    cqReady &&
      cq.escapeLike('moments_image_upload') === 'moments\\_image\\_upload'
      && /'%' \. \$probeLike \. '%'/.test(cq.phpBody)
      && /'probeLike' => \$probeLike,/.test(cq.phpBody)
  );
  pass('!/ 探针名被吃掉下划线的旧形已退出', !/\.replace\(\/\[%_/.test(query));
  pass(
    '取数失败具名分类（Fatal 与没 JSON 都不算「窗内没病」）',
    cqReady &&
      cq.classifyQueryOutput('Fatal error: Allowed memory size of 134217728 bytes exhausted (tried to allocate 20480 bytes)').kind === 'php_fatal'
      && cq.classifyQueryOutput('PHP Parse error:  syntax error, unexpected').kind === 'php_parse'
      && cq.classifyQueryOutput('no pdo').kind === 'no_pdo'
      && cq.classifyQueryOutput('not json at all').kind === 'unparsed'
      && cq.classifyQueryOutput(JSON.stringify({ table: false, items: [] })).kind === 'no_table'
      && cq.classifyQueryOutput(JSON.stringify({ windowCount: 3 })).kind === 'ok'
  );
  pass(
    '失败路径不印成功横幅、具名退非零',
    /if \(!verdict\.ok\) \{/.test(query)
      && /failNamed\(verdict\.kind, verdict\.detail\)/.test(query)
      && /process\.exit\(code > 0 \? code : 2\)/.test(query)
      && /这不算读数/.test(query)
  );
  pass('!/ 裸 console.error 吞掉取数失败已退出', !/console\.error\(/.test(query));
  pass(
    '只在 CLI 入口连库（自测面可离线取纯函数）',
    /if \(require\.main === module\) \{/.test(query)
      && /conn\.connect\(\{/.test(query)
      && /SSH2_PATH/.test(query)
      && /窗宽 /.test(query)
  );
  ['windowPlan', 'detailLimit', 'untilExclusive', 'escapeLike', 'classifyQueryOutput',
    'normalizeTime', 'plusOneSecond', 'require.main === module', 'MAX_ROWS_DEFAULT',
    'parseIdList', 'SUBSTRING_INDEX', 'aggregateProbe', 'autoAggregate',
    'scripts/query-crash-logs.cjs', 'regression/local/obs-desk.cjs'].forEach(function (tok) {
    pass('act ' + tok, own.indexOf(tok) >= 0);
  });

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/obs-desk', run };
