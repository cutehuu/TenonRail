'use strict';

const fs = require('fs');
const path = require('path');
const { normRel, canonicalProductRel } = require('./tenonrail-qa-path-map.cjs');

const NAME_RE = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+$/i;
const LAYER_RE = /\b(nJ0|nZ0|nJx0|nSx0|nSdk0|nFill|hasRow|nest|suc|keyN|via|gate|ossError|ossRetryable|httpStatus|status)\b/;

// 探针清单在机器仓。源码按同一归属规则取址，冻结根和隔离夹具不得回落活仓。
function probeFile(root, rel) {
  const file=normRel(rel);
  if (path.posix.isAbsolute(file) || file.split('/').includes('..') || file.includes(':')) throw Error('验收文件路径非法');
  const key=['api','includes'].includes(file) ? file+'/' : file;
  return path.join(require('../../regression/lib/product-root.cjs').baseFor(root,key),file);
}

function catalogPath(root) {
  return path.join(root, 'regression', 'local', 'accept-node-probes.json');
}

function loadRaw(root) {
  return JSON.parse(fs.readFileSync(catalogPath(root), 'utf8'));
}

function loadNodes(root) {
  const raw = loadRaw(root);
  return Array.isArray(raw.nodes) ? raw.nodes : [];
}

function probeKey(probe, file) {
  return String(probe || '') + '\n' + normRel(file);
}

function findHookSlices(src, probe) {
  const want = String(probe || '');
  if (!want || !src) return [];
  const needles = [
    ".accept('" + want + "'",
    '.accept("' + want + '"',
    "acceptOnce('" + want + "'",
    'acceptOnce("' + want + '"',
    "accept('" + want + "'",
    'accept("' + want + '"',
    "'[accept] " + want,
    '"[accept] ' + want,
    "[accept] " + want,
    "$probe = '" + want + "'",
    '$probe = "' + want + '"',
  ];
  const idx = {};
  needles.forEach(function (n) {
    let from = 0;
    while (from < src.length) {
      const i = src.indexOf(n, from);
      if (i < 0) break;
      idx[i] = 1;
      from = i + n.length;
    }
  });
  return Object.keys(idx).map(function (k) {
    return Number(k);
  }).sort(function (a, b) { return a - b; }).map(function (i) {
    const fnA = src.lastIndexOf('\n        function ', i);
    const fnB = src.lastIndexOf('\n    function ', i);
    const fnC = src.lastIndexOf('\nfunction ', i);
    const start = Math.max(0, Math.max(fnA, fnB, fnC, i - 1800));
    const around = src.slice(Math.max(0, i - 12), i + 24);
    const isCall = around.indexOf('.accept') !== -1 || around.indexOf('acceptOnce') !== -1;
    const end = isCall ? Math.min(src.length, i + 88) : Math.min(src.length, i + 2200);
    return src.slice(start, end);
  });
}

function hookHasLayer(src, probe) {
  const slices = findHookSlices(src, probe);
  if (!slices.length) return false;
  for (let i = 0; i < slices.length; i++) {
    if (!LAYER_RE.test(slices[i])) return false;
  }
  return true;
}

function nodeFileHasProbe(root, n) {
  const rel = normRel(n && n.file);
  const abs = probeFile(root, rel);
  if (!rel || !fs.existsSync(abs)) return false;
  let src = '';
  try {
    src = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    return false;
  }
  const p = String(n.probe || '');
  return src.indexOf("'" + p + "'") !== -1 || src.indexOf('"' + p + '"') !== -1 || src.indexOf('[accept] ' + p) !== -1;
}

function catalogNodesForFile(root, rel) {
  const want = canonicalProductRel(normRel(rel));
  return loadNodes(root).filter(function (n) {
    return canonicalProductRel(normRel(n.file)) === want;
  });
}

function probeRegisteredOnFile(root, probe, rel) {
  const want = canonicalProductRel(normRel(rel));
  return loadNodes(root).some(function (n) {
    return String(n.probe) === String(probe) && canonicalProductRel(normRel(n.file)) === want;
  });
}

function validateCatalog(root) {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const nodes = loadNodes(root);
  pass('catalog has nodes', nodes.length > 0);
  const seen = {};
  const dups = [];
  const badName = [];
  const missFile = [];
  const missLit = [];
  nodes.forEach(function (n, i) {
    const probe = String((n && n.probe) || '');
    const file = normRel(n && n.file);
    const see = String((n && n.see) || '').trim();
    if (!see) {
      ok = false;
      lines.push('[FAIL] node ' + i + ' missing see');
    }
    if (!NAME_RE.test(probe)) badName.push(probe || ('#' + i));
    const k = probeKey(probe, file);
    if (seen[k]) dups.push(probe + ' @ ' + file);
    seen[k] = 1;
    const abs = probeFile(root, file);
    if (!file || !fs.existsSync(abs)) missFile.push(probe + ' @ ' + file);
    else if (!nodeFileHasProbe(root, n)) missLit.push(probe + ' @ ' + file);
  });
  pass('probe names are dotted region.action', badName.length === 0);
  if (badName.length) lines.push('[FAIL] names ' + badName.slice(0, 8).join(','));
  pass('unique probe+file', dups.length === 0);
  if (dups.length) lines.push('[FAIL] dups ' + dups.slice(0, 8).join(' | '));
  pass('catalog files exist', missFile.length === 0);
  if (missFile.length) lines.push('[FAIL] missing ' + missFile.slice(0, 8).join(' | '));
  pass('catalog file contains probe literal', missLit.length === 0);
  if (missLit.length) {
    lines.push('[FAIL] literal ' + missLit.slice(0, 8).join(' | '));
    missLit.slice(0, 8).forEach(function (row) {
      const probe = String(row).split(' @ ')[0];
      const hits = filesWithHook(root, probe);
      if (hits.length) {
        lines.push('[FAIL] ' + probe + ' 挂钩在 ' + hits.slice(0, 6).join(','));
      } else {
        lines.push('[FAIL] ' + probe + ' 全仓无此挂钩');
      }
    });
  }
  return { ok: ok, lines: lines, dups: dups, badName: badName };
}

function extractAcceptNames(src) {
  const names = {};
  const re = /\.accept\(\s*['"]([a-zA-Z0-9._-]+)['"]/g;
  const reBare = /\baccept\(\s*['"]([a-zA-Z0-9._-]+)['"]/g;
  const re2 = /acceptOnce\(\s*['"]([a-zA-Z0-9._-]+)['"]/g;
  const re3 = /\[accept\]\s+([a-zA-Z0-9._-]+)/g;
  const re4 = /\$probe\s*=\s*['"]([a-zA-Z0-9._-]+)['"]/g;
  let mm;
  const s = String(src || '');
  while ((mm = re.exec(s))) names[mm[1]] = 1;
  while ((mm = reBare.exec(s))) names[mm[1]] = 1;
  while ((mm = re2.exec(s))) names[mm[1]] = 1;
  while ((mm = re3.exec(s))) names[mm[1]] = 1;
  while ((mm = re4.exec(s))) names[mm[1]] = 1;
  return Object.keys(names);
}

function filesWithHook(root, probe) {
  const want = String(probe || '');
  const out = [];
  if (!want) return out;
  walkProductFiles(root).forEach(function (rel) {
    const abs = probeFile(root, rel);
    let src = '';
    try {
      src = fs.readFileSync(abs, 'utf8');
    } catch (e) {
      return;
    }
    if (extractAcceptNames(src).indexOf(want) >= 0) out.push(rel);
  });
  return out;
}

function walkProductFiles(root) {
  const out = [];
  function walk(rel) {
    const abs = probeFile(root, rel);
    if (!fs.existsSync(abs)) return;
    const st = fs.statSync(abs);
    if (st.isFile()) {
      if (/\.(js|php)$/.test(rel) && !/\.min\.js$/.test(rel)) out.push(normRel(rel));
      return;
    }
    fs.readdirSync(abs).forEach(function (name) {
      if (name === 'node_modules' || name === '.git' || name === 'vendor' || name === 'three' || name === 'www') return;
      walk(rel.replace(/\\/g, '/') + '/' + name);
    });
  }
  walk('content/js');
  walk('content/player-shell');
  walk('api');
  walk('includes');
  return out;
}

function listOrphans(root) {
  const { loadPathMap, domainsFor, skipRel } = require('./tenonrail-qa-path-map.cjs');
  const map = loadPathMap(root);
  const orphans = [];
  const unmapped = [];
  walkProductFiles(root).forEach(function (rel) {
    if (skipRel(rel, map)) return;
    const abs = probeFile(root, rel);
    let src = '';
    try {
      src = fs.readFileSync(abs, 'utf8');
    } catch (e) {
      return;
    }
    const names = extractAcceptNames(src);
    if (!names.length) return;
    const doms = domainsFor(rel, map);
    if (!doms.length) unmapped.push(rel);
    names.forEach(function (probe) {
      if (probe.indexOf('chazuo.') === 0) return;
      if (!NAME_RE.test(probe)) return;
      if (probeRegisteredOnFile(root, probe, rel)) return;
      orphans.push({ probe: probe, file: rel, see: '挂钩登记 ' + probe });
    });
  });
  return { orphans: orphans, unmapped: unmapped };
}

function writeOrphans(root) {
  const raw = loadRaw(root);
  const nodes = Array.isArray(raw.nodes) ? raw.nodes.slice() : [];
  const seen = {};
  nodes.forEach(function (n) {
    seen[probeKey(n.probe, n.file)] = 1;
  });
  const found = listOrphans(root);
  found.orphans.forEach(function (n) {
    const k = probeKey(n.probe, n.file);
    if (seen[k]) return;
    seen[k] = 1;
    nodes.push({ see: n.see, probe: n.probe, file: n.file });
  });
  nodes.sort(function (a, b) {
    const pa = String(a.probe);
    const pb = String(b.probe);
    if (pa < pb) return -1;
    if (pa > pb) return 1;
    const fa = String(a.file);
    const fb = String(b.file);
    if (fa < fb) return -1;
    if (fa > fb) return 1;
    return 0;
  });
  raw.nodes = nodes;
  fs.writeFileSync(catalogPath(root), JSON.stringify(raw, null, 2) + '\n');
  return found;
}

function fillFilesForProbe(root, probe) {
  const want = String(probe || '');
  const files = [];
  const seen = {};
  loadNodes(root).forEach(function (n) {
    if (String(n.probe) !== want) return;
    const r = normRel(n.file);
    if (!r || seen[r]) return;
    seen[r] = 1;
    files.push(r);
  });
  return files;
}

module.exports = {
  probeFile,
  LAYER_RE,
  NAME_RE,
  loadNodes,
  loadRaw,
  findHookSlices,
  hookHasLayer,
  validateCatalog,
  fillFilesForProbe,
  catalogNodesForFile,
  probeRegisteredOnFile,
  listOrphans,
  writeOrphans,
  extractAcceptNames,
  filesWithHook,
};

if (require.main === module) {
  const root = path.join(__dirname, '..', '..');
  if (process.argv.indexOf('--write-orphans') >= 0) {
    const found = writeOrphans(root);
    process.stdout.write(JSON.stringify({
      added: found.orphans.length,
      unmapped: found.unmapped,
    }, null, 2) + '\n');
    process.exit(0);
  }
  const v = validateCatalog(root);
  const o = listOrphans(root);
  process.stdout.write(v.lines.join('\n') + '\n');
  process.stdout.write('orphans=' + o.orphans.length + ' unmapped=' + o.unmapped.length + '\n');
  process.exit(v.ok && o.orphans.length === 0 ? 0 : 1);
}
