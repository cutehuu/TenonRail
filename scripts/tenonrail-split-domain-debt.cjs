#!/usr/bin/env node
'use strict';

/**
 * 改到 path-map 域时，把 crash-log-accept.cjs 里对得上的 check/checkNot 迁到 locks/<域>-debt.cjs。
 *
 *   node scripts/tenonrail-split-domain-debt.cjs
 *   node scripts/tenonrail-split-domain-debt.cjs --dry
 *   node scripts/tenonrail-split-domain-debt.cjs --domain=home
 */

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../regression/lib/repo-root.cjs');
const m = require('./lib/tenonrail-qa-path-map.cjs');
const { parseMonolithChecks } = require('./lib/tenonrail-parse-crash-checks.cjs');
const { formatRoundReport } = require('./lib/tenonrail-qa-round-report.cjs');

const ACCEPT_REL = 'regression/local/crash-log-accept.cjs';
const FREEZE_REL = 'regression/local/crash-log-accept-freeze.cjs';

function argVal(name) {
  const argv = process.argv.slice(2);
  const key = '--' + name;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === key && argv[i + 1]) return String(argv[i + 1]);
    if (argv[i].indexOf(key + '=') === 0) return argv[i].slice(key.length + 1);
  }
  return '';
}

function isDry() {
  return process.argv.indexOf('--dry') >= 0;
}

function lockHeader(id) {
  return [
    "'use strict';",
    '',
    'const fs = require(\'fs\');',
    'const path = require(\'path\');',
    'const { repoRoot } = require(\'../lib/repo-root.cjs\');',
    '',
    'function readRel(root, rel) {',
    '  const abs = path.join(root, rel);',
    '  if (!fs.existsSync(abs)) return null;',
    '  return fs.readFileSync(abs, \'utf8\');',
    '}',
    '',
    'async function run() {',
    '  const root = repoRoot();',
    '  const lines = [];',
    '  let ok = true;',
    '  const { pendingNames, pendingRels } = require(\'../local/crash-pending.cjs\');',
    '  function miss(rel, name) {',
    '    if (pendingRels.has(rel) || pendingNames.has(name)) {',
    '      lines.push(\'[PENDING] missing \' + rel);',
    '      return;',
    '    }',
    '    ok = false;',
    '    lines.push(\'[FAIL] missing \' + rel + \' \' + name);',
    '  }',
    '  function staleOrFail(name) {',
    '    if (pendingNames.has(name)) {',
    '      lines.push(\'[PENDING] \' + name);',
    '      return;',
    '    }',
    '    ok = false;',
    '    lines.push(\'[FAIL] \' + name);',
    '  }',
    '  function checkNot(rel, name, re) {',
    '    const src = readRel(root, rel);',
    '    if (src == null) { miss(rel, name); return; }',
    '    if (re.test(src)) staleOrFail(name);',
    '    else lines.push(\'[OK] \' + name);',
    '  }',
    '  function check(rel, name, re) {',
    '    const src = readRel(root, rel);',
    '    if (src == null) { miss(rel, name); return; }',
    '    if (re.test(src)) lines.push(\'[OK] \' + name);',
    '    else staleOrFail(name);',
    '  }',
    '',
    '',
  ].join('\n');
}

function lockFooter(id) {
  return [
    '',
    '  return { ok: ok, lines: lines };',
    '}',
    '',
    'module.exports = { name: \'locks/' + id + '-debt\', run };',
    '',
  ].join('\n');
}

function longestDomain(rel, hitSet, map) {
  let best = '';
  let bestLen = -1;
  (map.domains || []).forEach(function (d) {
    if (!hitSet[d.id]) return;
    (d.paths || []).forEach(function (p) {
      if (!m.pathHitsPrefix(rel, p)) return;
      const n = String(p).length;
      if (n > bestLen) {
        bestLen = n;
        best = d.id;
      }
    });
  });
  return best;
}

function countCheckParen(src) {
  return (String(src || '').match(/^\s*check\s*\(/gm) || []).length;
}

function main() {
  const root = repoRoot();
  const map = m.loadPathMap(root);
  const dry = isDry();
  const only = argVal('domain');
  const changed = process.argv.indexOf('--all') >= 0 ? m.gitChanged(root) : m.gitChanged(root, true);
  const hitSet = {};
  if (only) {
    hitSet[only] = 1;
  } else {
    changed.forEach(function (rel) {
      if (m.skipRel(rel, map)) return;
      m.domainsFor(rel, map).forEach(function (id) { hitSet[id] = 1; });
    });
  }
  const hit = Object.keys(hitSet);
  if (!hit.length) {
    console.log('本轮未命中质检域，不拆巨石');
    return;
  }

  const abs = path.join(root, ACCEPT_REL.replace(/\//g, path.sep));
  const src = fs.readFileSync(abs, 'utf8');
  const calls = parseMonolithChecks(src);
  const byDom = {};
  hit.forEach(function (id) { byDom[id] = []; });
  calls.forEach(function (c, idx) {
    const id = longestDomain(c.rel, hitSet, map);
    if (!id) return;
    byDom[id].push(idx);
  });

  let any = false;
  Object.keys(byDom).forEach(function (id) {
    if (byDom[id].length) any = true;
  });
  if (!any) {
    console.log('该域巨石无对得上的 check');
    return;
  }

  const remove = [];
  Object.keys(byDom).forEach(function (id) {
    const idxs = byDom[id];
    if (!idxs.length) return;
    console.log('域 ' + id + ' 迁 ' + idxs.length + ' 条');
    if (dry) return;
    const chunks = idxs.map(function (i) {
      return src.slice(calls[i].start, calls[i].end).replace(/\s+$/, '') + '\n';
    });
    const lockRel = 'regression/locks/' + id + '-debt.cjs';
    const lockAbs = path.join(root, lockRel.replace(/\//g, path.sep));
    let body = '';
    if (fs.existsSync(lockAbs)) {
      const old = fs.readFileSync(lockAbs, 'utf8');
      const cut = old.lastIndexOf('  return { ok: ok, lines: lines };');
      if (cut > 0) body = old.slice(0, cut) + chunks.join('\n') + old.slice(cut);
      else body = lockHeader(id) + chunks.join('\n') + lockFooter(id);
    } else {
      body = lockHeader(id) + chunks.join('\n') + lockFooter(id);
    }
    fs.writeFileSync(lockAbs, body);
    idxs.forEach(function (i) { remove.push(calls[i]); });
  });
  if (dry) return;

  remove.sort(function (a, b) { return b.start - a.start; });
  let next = src;
  remove.forEach(function (c) {
    next = next.slice(0, c.start) + next.slice(c.end);
    next = next.replace(/\n{3,}/g, '\n\n');
  });
  fs.writeFileSync(abs, next);
  const n = countCheckParen(next);
  const freezeAbs = path.join(root, FREEZE_REL.replace(/\//g, path.sep));
  let freeze = fs.readFileSync(freezeAbs, 'utf8');
  freeze = freeze.replace(/const MAX_CHECK = \d+;/, 'const MAX_CHECK = ' + n + ';');
  fs.writeFileSync(freezeAbs, freeze);
  console.log('MAX_CHECK=' + n);
  applyCursorGlobs(root, hitSet, map);
  const after = formatRoundReport(root, {
    hooked: [],
    missHook: [],
    exempt: [],
    probesOk: [],
    probesMiss: [],
    hitIds: hit,
    pendingByDomain: {},
  });
  after.lines.forEach(function (l) { console.log(l); });
}

const RULE_FILES = {
  'splash-boot': '.cursor/rules/splash-hold-gate.mdc',
  'app-shell': '.cursor/rules/tenonrail-sab-bar.mdc',
};

function applyCursorGlobs(root, hitSet, map) {
  Object.keys(RULE_FILES).forEach(function (id) {
    if (!hitSet[id]) return;
    const rel = RULE_FILES[id];
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) return;
    let txt = fs.readFileSync(abs, 'utf8');
    if (!/^---\n[\s\S]*?alwaysApply:\s*true/m.test(txt)) return;
    const d = (map.domains || []).filter(function (x) { return x.id === id; })[0];
    if (!d) return;
    const globs = (d.paths || []).filter(function (p) {
      return !/regression\//.test(p) && !/\.cjs$/.test(p);
    }).map(function (p) { return '  - ' + p; });
    if (!globs.length) return;
    txt = txt.replace(/alwaysApply:\s*true\s*\n/, 'globs:\n' + globs.join('\n') + '\n');
    fs.writeFileSync(abs, txt);
    console.log('规则改 glob ' + rel);
  });
}

main();
