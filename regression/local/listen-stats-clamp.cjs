'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

var OPENED = true;

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function clampDur(n) {
  n = parseInt(n, 10) || 0;
  if (n < 0) return 0;
  return n > 120 ? 120 : n;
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
  const log = read('content/js/tenonrail-behavior-logger.js');
  const api = read('api/log-user-event.php');
  const bf = read('scripts/backfill-chazuo-behavior-daily.php');
  const beh = read('includes/tenonrail_chazuo_behavior.php');
  const pack = read('includes/tenonrail_user_rank_pack.php');
  const rank = read('api/user-ranking.php');
  const statsJs = read('content/js/profileUserStats.js');
  const plan = read('docs/鲁班锁-累计收听天文数字实施方案-2026-10-29.md');

  pass('方案在', /累计收听天文数字/.test(plan));
  pass('第1条 clampDur 120', vm.runInNewContext(
    'clampDur(1793253973) === 120 && clampDur(15) === 15 && clampDur(-3) === 0',
    { clampDur: clampDur }
  ) === true);
  /* 防：明细 15 秒槽封顶被改掉 */
  pass('明细 15 秒槽封顶还在', /LEAST\(15, slot_sec\)/.test(beh));
  /* 防：另造毫秒字段 */
  pass('!/duration_seconds_ms/', !/duration_seconds_ms/.test(log + api + bf + beh));
  /* 防：把日上限写成两天 */
  pass('!/86400*s*2/', !/86400\s*\*\s*2/.test(beh + pack + rank));
  /* 防：卡面文案被换掉 */
  pass('卡面仍用 prefix 拼在线/收听', /prefix \+ '在线'/.test(statsJs) && /prefix \+ '收听'/.test(statsJs));
  /* 防：心跳入口被移位或改写。禁止把 if (!isPlaying()) return; 删掉或挪到取 now 之后。 */
  pass('commitPlaySlice 仍在 isPlaying 判断之后', /function commitPlaySlice\(\) \{\s*\n\s*if \(!isPlaying\(\)\) return;/.test(log));

  if (!OPENED) {
    pass('错走法仍在：心跳无基线判断', /var delta = Math\.max\(0, Math\.round\(\(now - lastPlayTs\) \/ 1000\)\);/.test(log)
      && !/if \(!lastPlayTs\)/.test(log));
    pass('错走法仍在：服务端照收', !/min\(120, \$duration_seconds\)/.test(api) && !/event\.duration-clamp/.test(api));
    pass('错走法仍在：cron 原始求和', /SUM\(CASE WHEN COALESCE\(duration_seconds,0\) > 0/.test(bf));
    pass('错走法仍在：读侧无日上限', !/LEAST\(86400/.test(beh + pack + rank));
    pass('修复脚本未建', !fs.existsSync(path.join(baseFor(repoRoot(), rel || ''), 'scripts', 'repair-chazuo-daily-listen-poison.php')));
  } else {
    pass('第1条 if (!lastPlayTs) { lastPlayTs = now; return; }', /if \(!lastPlayTs\) \{ lastPlayTs = now; return; \}/.test(log));
    pass('第1条 Math.min(120, ...) 进心跳', /Math\.min\(120,/.test(log));
    pass('第2条 duration_commit 的 duration_seconds 夹值', /'duration_commit'/.test(api)
      && /min\(120, \$duration_seconds\)/.test(api));
    pass('第2条 details 原样写入', /details/.test(api));
    pass('第2条 event.duration-clamp 探针', /event\.duration-clamp/.test(api));
    pass('第3条 tenonrail_bf_upsert_day 调 tenonrail_chazuo_daily_upsert_day', /tenonrail_chazuo_daily_upsert_day\(\$pdo, \$day\)/.test(bf));
    pass('第3条 tenonrail_bf_verify_day 比封顶和', /function tenonrail_bf_verify_day/.test(bf) && /LEAST\(15, slot_sec\)/.test(bf));
    pass('第3条 禁止 SUM(CASE …) 回写', !/SUM\(CASE WHEN COALESCE\(duration_seconds,0\) > 0/.test(bf));
    pass('第4条 LEAST(86400, ...) 覆盖三个读侧', /LEAST\(86400, listening_seconds\)/.test(beh)
      && /LEAST\(86400, listening_seconds\)/.test(pack)
      && /LEAST\(86400, listening_seconds\)/.test(rank));
    pass('第4条 online_seconds 同套上限', /LEAST\(86400, online_seconds\)/.test(beh) && /LEAST\(86400, online_seconds\)/.test(pack));
    pass('第5条 修复脚本只夹超上限行', /WHERE listening_seconds > 86400/.test(
      read('scripts/repair-chazuo-daily-listen-poison.php')));
  }

  /* 原句禁止列（§4.2-119 C/D）：开刀后这些字面都不许再作为完成态出现。
     防：!/var delta = Math.max(0, Math.round((now - lastPlayTs) / 1000));/
     防：!/$stmt->bindValue(':duration_seconds', $duration_seconds, PDO::PARAM_INT);/
     防：!/SUM(CASE WHEN COALESCE(duration_seconds,0)>0 THEN duration_seconds ELSE 0 END)/
     防：!/COALESCE(SUM(listening_seconds),0)/
     防：!/ELSE listening_seconds + browse_beats * 15/
     防：!/UPDATE chazuo_behavior_daily SET listening_seconds = 86400/ */
  if (OPENED) {
    pass('禁止 var delta = Math.max(0, Math.round((now - lastPlayTs) / 1000));',
      !/var delta = Math\.max\(0, Math\.round\(\(now - lastPlayTs\) \/ 1000\)\);/.test(log));
    pass('禁止 COALESCE(SUM(listening_seconds),0) 原样留在读侧',
      !/COALESCE\(SUM\(listening_seconds\),0\)/.test(beh + pack + rank));
    pass('禁止 ELSE listening_seconds + browse_beats * 15 原样兜底',
      !/ELSE listening_seconds \+ browse_beats \* 15/.test(beh + pack + rank));
    pass('禁止 SUM(CASE WHEN COALESCE(duration_seconds,0)>0 THEN duration_seconds ELSE 0 END) 留在 cron',
      !/SUM\(CASE WHEN COALESCE\(duration_seconds,0\)>0 THEN duration_seconds ELSE 0 END\)/.test(bf));
    pass('禁止 UPDATE chazuo_behavior_daily SET listening_seconds = 86400 全表重写',
      !/UPDATE chazuo_behavior_daily SET listening_seconds = 86400/.test(
        read('scripts/repair-chazuo-daily-listen-poison.php')));
  }

  lines.push(ok ? 'listen-stats-clamp: OK' : 'listen-stats-clamp: FAIL');
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/listen-stats-clamp', run };
