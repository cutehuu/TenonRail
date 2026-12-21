'use strict';

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;

  const htaccess = path.join(root, 'includes', '.htaccess');
  if (fs.existsSync(htaccess)) {
    const c = fs.readFileSync(htaccess, 'utf8');
    if (/deny|Require all denied/i.test(c)) {
      lines.push('[OK] includes/.htaccess denies direct access');
    } else {
      ok = false;
      lines.push('[FAIL] includes/.htaccess does not deny access');
    }
  } else {
    ok = false;
    lines.push('[FAIL] missing includes/.htaccess');
  }

  const examples = [
    'includes/tenonrail_db_config.example.php',
    'includes/tenonrail_pay_config.example.php',
  ];
  examples.forEach((rel) => {
    if (fs.existsSync(path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)))) {
      lines.push('[OK] ' + rel);
    } else {
      ok = false;
      lines.push('[FAIL] missing ' + rel);
    }
  });

  const localDb = path.join(root, 'includes', 'tenonrail_db_config.local.php');
  if (fs.existsSync(localDb)) {
    const c = fs.readFileSync(localDb, 'utf8');
    if (c.includes('CHANGE_ME')) {
      lines.push('[WARN] tenonrail_db_config.local.php still has CHANGE_ME placeholder');
    } else {
      lines.push('[OK] tenonrail_db_config.local.php present (gitignored)');
    }
  } else {
    lines.push('[WARN] tenonrail_db_config.local.php not in repo (expected gitignored)');
  }

  return { ok, lines };
}

module.exports = { name: 'local/includes-security', run };
