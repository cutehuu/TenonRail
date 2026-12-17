#!/usr/bin/env node
'use strict';

/**
 * 开新质检域架子。不自动写草稿域名。缺参打印：域脚手架缺少 id 或 paths
 *
 *   node scripts/tenonrail-domain-scaffold.cjs --id=foo --paths=content/js/foo.js,api/foo.php --label=中文
 */

const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../regression/lib/repo-root.cjs');
const m = require('./lib/tenonrail-qa-path-map.cjs');

const COPY_SCAFFOLD = 'scan.scaffold.need';

function argVal(argv, name) {
  const p = '--' + name + '=';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].indexOf(p) === 0) return argv[i].slice(p.length);
  }
  return '';
}

function main() {
  const root = repoRoot();
  const argv = process.argv.slice(2);
  const id = String(argVal(argv, 'id') || '').trim();
  const pathsRaw = String(argVal(argv, 'paths') || '').trim();
  const label = String(argVal(argv, 'label') || id).trim();
  if (!id || !pathsRaw) {
    console.log('域脚手架缺少 id 或 paths');
    process.exit(1);
  }
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(id)) {
    console.log('域脚手架缺少 id 或 paths');
    process.exit(1);
  }
  const paths = pathsRaw.split(',').map(function (s) { return s.trim().replace(/\\/g, '/'); }).filter(Boolean);
  if (!paths.length) {
    console.log('域脚手架缺少 id 或 paths');
    process.exit(1);
  }

  const mapAbs = path.join(root, 'regression', 'domains', 'path-map.json');
  const map = JSON.parse(fs.readFileSync(mapAbs, 'utf8'));
  if (m.domainById(map, id)) {
    console.log('[FAIL] 质检域已存在 ' + id);
    process.exit(1);
  }
  const lockRel = 'regression/locks/' + id + '-scaffold.cjs';
  map.domains.push({
    id: id,
    label: label,
    paths: paths.concat([lockRel]),
  });
  fs.writeFileSync(mapAbs, JSON.stringify(map, null, 2) + '\n');

  const domDir = path.join(root, 'regression', 'domains', id);
  if (!fs.existsSync(domDir)) fs.mkdirSync(domDir, { recursive: true });
  fs.writeFileSync(path.join(domDir, 'prophecy.md'), '# 域 · ' + label + '\n\npath-map 含 id `' + id + '`。\n');
  fs.writeFileSync(path.join(domDir, 'contracts.json'), JSON.stringify({
    domain: id,
    empty: {
      'scan.domain.missing': '没有这个质检域',
      'scan.unmap': '未入质检域：',
      'scan.files.empty': '本域没有源文件',
    },
  }, null, 2) + '\n');

  const lockAbs = path.join(root, lockRel.replace(/\//g, path.sep));
  fs.writeFileSync(lockAbs, [
    "'use strict';",
    "const fs = require('fs');",
    "const path = require('path');",
    "const { repoRoot } = require('../lib/repo-root.cjs');",
    "async function run() {",
    "  const abs = path.join(repoRoot(), 'regression', 'domains', 'path-map.json');",
    "  const map = JSON.parse(fs.readFileSync(abs, 'utf8'));",
    "  const ok = (map.domains || []).some(function (d) { return d && d.id === '" + id + "'; });",
    "  return { ok: ok, lines: [ok ? '[OK] path-map has " + id + "' : '[FAIL] path-map missing " + id + "'] };",
    "}",
    "module.exports = { name: 'locks/" + id + "-scaffold', run };",
    "",
  ].join('\n'));

  const readmeAbs = path.join(root, 'regression', 'domains', 'README.md');
  let readme = fs.readFileSync(readmeAbs, 'utf8');
  if (readme.indexOf('| ' + id + ' |') < 0) {
    readme = readme.replace(
      /(\| platform-infra \|)/,
      '| ' + id + ' | ' + label + ' | `' + id + '/` | `locks/' + id + '-scaffold` |\n$1'
    );
    fs.writeFileSync(readmeAbs, readme);
  }

  console.log('[OK] scaffold ' + id);
}

main();
