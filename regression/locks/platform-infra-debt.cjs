'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function readRel(root, rel) {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  return fs.readFileSync(abs, 'utf8');
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  const { pendingNames, pendingRels } = require('../local/crash-pending.cjs');
  function miss(rel, name) {
    if (pendingRels.has(rel) || pendingNames.has(name)) {
      lines.push('[PENDING] missing ' + rel);
      return;
    }
    ok = false;
    lines.push('[FAIL] missing ' + rel + ' ' + name);
  }
  function staleOrFail(name) {
    if (pendingNames.has(name)) {
      lines.push('[PENDING] ' + name);
      return;
    }
    ok = false;
    lines.push('[FAIL] ' + name);
  }
  function checkNot(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) staleOrFail(name);
    else lines.push('[OK] ' + name);
  }
  function check(rel, name, re) {
    const src = readRel(root, rel);
    if (src == null) { miss(rel, name); return; }
    if (re.test(src)) lines.push('[OK] ' + name);
    else staleOrFail(name);
  }

  check(
    'includes/tenonrail_share_meta.php',
    'wechat share card reads work title author cover',
    /function tenonrail_share_work_meta[\s\S]*og:title[\s\S]*itemprop="image"/
  );

  check(
    'api/cover-proxy.php',
    'cover proxy allowlists songduke cover paths',
    /ava\|avatar\|tu\|avasuiji\|avafav/
  );

  check(
    'includes/sdy_cover_hex.php',
    'cover proxy can return dominant hex',
    /function sdy_cover_dominant_hex/
  );
  check(
    'api/cover-proxy.php',
    'cover proxy calls dominant hex',
    /sdy_cover_dominant_hex\(/
  );

  check(
    'includes/sdy_device_marketing_map_a.php',
    'crash log maps Huawei model codes to marketing names',
    /ALN-AL00' => '华为 Mate 60/
  );

  check(
    'api/app-users.php',
    'app-users 500 writes accept extra',
    /sdy_crash_log_insert[\s\S]*app-users\.list[\s\S]*'key' => 'sql'/
  );

  check(
    'includes/tenonrail_device_names.php',
    'device code sort casts keys before strlen',
    /strlen\(\(string\) \$b\) <=> strlen\(\(string\) \$a\)/
  );

  return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/platform-infra-debt', run };
