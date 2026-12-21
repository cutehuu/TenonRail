'use strict';

/**
 * 事故锁：听写明细清理不得改榜累计；meta=1 后禁止再用 SUM 覆盖计数。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function phpFn(src, name) {
  const needle = 'function ' + name;
  const start = src.indexOf(needle);
  if (start < 0) return '';
  const next = src.indexOf('\nfunction ', start + needle.length);
  return next < 0 ? src.slice(start) : src.slice(start, next);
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

  const beh = read('includes/sdy_chazuo_behavior.php');
  const snap = read('includes/sdy_discover_snap.php');
  const logEv = read('api/log-user-event.php');
  const ranks = read('api/discover/ranks.php') + read('includes/sdy_discover_ranks_http.php');
  const guestFn = phpFn(beh, 'sdy_chazuo_behavior_cleanup_guests');
  const rollFn = phpFn(beh, 'sdy_chazuo_behavior_rollup_stale');
  const backfillFn = phpFn(snap, 'sdy_discover_rank_backfill_once');
  const bumpFn = phpFn(snap, 'sdy_discover_rank_bump_listen');

  pass('lock files exist', !!(guestFn && rollFn && backfillFn && bumpFn && logEv && ranks));
  pass(
    'guest cleanup only chazuo_behavior',
    /DELETE FROM chazuo_behavior/.test(guestFn)
      && /user_id = 0/.test(guestFn)
      && !/sdy_rank_/.test(guestFn)
      && !/sdy_discover_/.test(guestFn)
  );
  pass(
    'rollup cleanup only chazuo_behavior',
    /DELETE FROM chazuo_behavior/.test(rollFn)
      && /event_type = 'duration_commit'/.test(rollFn)
      && !/sdy_rank_/.test(rollFn)
      && !/sdy_discover_/.test(rollFn)
  );
  pass(
    'meta 1 returns before backfill SUM',
    /rank_counters_v1/.test(backfillFn)
      && backfillFn.indexOf("=== '1'") < backfillFn.indexOf('INSERT INTO sdy_rank_work')
      && backfillFn.indexOf('return;') < backfillFn.indexOf('INSERT INTO sdy_rank_work')
  );
  pass(
    'bump accumulates seconds',
    /listen_seconds = listen_seconds \+ VALUES\(listen_seconds\)/.test(bumpFn)
  );
  pass(
    'GET ranks does not SUM or DELETE counters',
    /sdy_discover_snap_read/.test(ranks)
      && !/SUM\s*\(/.test(ranks)
      && !/DELETE FROM sdy_rank/.test(ranks)
      && !/sdy_discover_rank_backfill/.test(ranks)
  );
  pass(
    'log-user-event still bumps after cleanup',
    logEv.indexOf('sdy_chazuo_behavior_cleanup_guests') >= 0
      && logEv.indexOf('sdy_chazuo_behavior_cleanup_guests') < logEv.indexOf('sdy_discover_on_behavior')
  );
  pass(
    'backfill never reads daily table',
    /FROM chazuo_behavior/.test(backfillFn) && !/chazuo_behavior_daily/.test(backfillFn)
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/discover-rank-cleanup', run };
