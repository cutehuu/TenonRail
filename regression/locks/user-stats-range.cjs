'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
  const abs = path.join(repoRoot(), rel.replace(/\//g, path.sep));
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

  const php = read('api/user-stats.php');
  pass(
    'today 7d 30d read wall-clock detail',
    /\$range === 'all'/.test(php)
      && /sdy_user_stats_hybrid_all/.test(php)
      && /sdy_user_stats_wall_clock/.test(php)
      && /\$statFrom = 'detail'/.test(php)
  );
  pass('user-stats returns stat_from', /'stat_from' => \$statFrom/.test(php));
  pass(
    'today 7d 30d rank uses detail pack',
    /sdy_listening_rank_pack\(\$link, \$start, \$end\)/.test(php)
      && /sdy_online_rank_pack\(\$link, \$start, \$end\)/.test(php)
      && /sdy_listening_rank_pack_daily\(\$link, null, null\)/.test(php)
  );
  pass('rank packs live in include', /function sdy_online_rank_pack\(/.test(read('includes/sdy_user_rank_pack.php')));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/user-stats-range', run };
