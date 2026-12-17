'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

function loadPathMap(root) {
  const abs = path.join(root, 'regression', 'domains', 'path-map.json');
  const raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
  return raw;
}

function normRel(rel) {
  return String(rel || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function skipRel(rel, map) {
  const r = normRel(rel);
  if (!r) return true;
  const skips = map.skipPrefixes || [];
  for (let i = 0; i < skips.length; i++) {
    if (r.indexOf(skips[i]) === 0) return true;
  }
  if (/\.min\.js$/i.test(r)) return true;
  return false;
}

function pathHitsPrefix(rel, prefix) {
  const r = normRel(rel);
  const p = normRel(prefix);
  if (!r || !p) return false;
  if (p.charAt(p.length - 1) === '/') return r.indexOf(p) === 0;
  if (r === p) return true;
  if (r.indexOf(p) === 0 && (r.charAt(p.length) === '/' || r.charAt(p.length) === '.')) return true;
  return r.indexOf(p) === 0;
}

function domainsFor(rel, map) {
  const r = normRel(rel);
  const out = [];
  const seen = {};
  (map.domains || []).forEach(function (d) {
    if (!d || !d.id) return;
    const paths = d.paths || [];
    for (let i = 0; i < paths.length; i++) {
      if (pathHitsPrefix(r, paths[i])) {
        if (!seen[d.id]) {
          seen[d.id] = 1;
          out.push(d.id);
        }
        break;
      }
    }
  });
  return out;
}

function gitChanged(root, cachedOnly) {
  const { spawnSync } = require('child_process');
  const opts = { encoding: 'utf8', cwd: root };
  const parts = [];
  if (!cachedOnly) {
    parts.push(String(spawnSync('git', ['diff', '--name-only', 'HEAD'], opts).stdout || ''));
  }
  parts.push(String(spawnSync('git', ['diff', '--name-only', '--cached'], opts).stdout || ''));
  const set = {};
  parts.join('\n').split(/\r?\n/).map(function (s) { return normRel(s.trim()); }).filter(Boolean).forEach(function (n) { set[n] = 1; });
  return Object.keys(set);
}

function canonicalProductRel(rel) {
  return normRel(rel)
    .replace(/^mobile\/www\/app\/tenonrail\/js\//, 'content/js/')
    .replace(/^mobile\/www\/app\/tenonrail\/player-shell\//, 'content/player-shell/');
}

function isCssOnly(rel) {
  return /\.css$/i.test(normRel(rel));
}

function isProductJs(rel) {
  const r = normRel(rel);
  if (!/\.(js|cjs)$/i.test(r)) return false;
  if (r.indexOf('content/js/') === 0) return true;
  if (r.indexOf('content/player-shell/') === 0) return true;
  return false;
}

function hasAcceptHook(src) {
  const s = String(src || '');
  return /TenonRailCrashLog\.accept\s*\(/.test(s)
    || /\baccept\s*\(\s*['"]/.test(s)
    || /acceptOnce\s*\(/.test(s)
    || /sheetAccept\s*\(/.test(s);
}

/**
 * §4.2-628：先分类，再决定要不要读文件。
 * 旧口径 `src = exists ? read : ''` 让被删的产品 JS 读成空串 ⇒「缺挂钩」，
 * 于是「留着要挂钩、删了也缺挂钩」两头堵，只能靠假探针或偷偷改豁免表过闸。
 */
function pathExistsAt(root, rel, ref) {
  const { spawnSync } = require('child_process');
  const r = spawnSync('git', ['cat-file', '-e', String(ref || 'HEAD') + ':' + normRel(rel)], {
    cwd: root,
    encoding: 'utf8',
  });
  return r.status === 0;
}

function judgeProductJsChange(o) {
  o = o || {};
  if (!o.isProduct) return 'none';
  if (o.existsAtRef && !o.existsNow) return 'deleted';
  if (!o.existsAtRef && !o.existsNow) return 'none';
  if (o.isExempt) return 'exempt';
  return o.hasHook ? 'hooked' : 'needs-hook';
}

function classifyProductJsChange(root, rel, ref) {
  const abs = path.join(root, normRel(rel).replace(/\//g, path.sep));
  const existsNow = fs.existsSync(abs) && fs.statSync(abs).isFile();
  return judgeProductJsChange({
    isProduct: isProductJs(rel),
    existsAtRef: pathExistsAt(root, rel, ref),
    existsNow: existsNow,
    isExempt: isExemptFile(canonicalProductRel(rel), loadExempt(root)),
    hasHook: existsNow ? hasAcceptHook(fs.readFileSync(abs, 'utf8')) : false,
  });
}

/** 豁免登记须写明理由；理由对不对由人判，「没写理由」由闸判（§4.2-624 同口径：触发即人工核，非自动豁免）。 */
function exemptWhyFor(rel, root) {
  const ex = loadExempt(root || path.join(__dirname, '..', '..'));
  const bag = (ex && ex.why) || {};
  return String(bag[normRel(rel)] || '');
}

function extractProbeNamesFromDiff(root, rel) {
  const { spawnSync } = require('child_process');
  const opts = { encoding: 'utf8', cwd: root };
  const d = spawnSync('git', ['diff', 'HEAD', '-U0', '--', rel], opts);
  const names = {};
  String(d.stdout || '').split(/\n/).forEach(function (line) {
    if (line.charAt(0) !== '+') return;
    if (line.indexOf('+++') === 0) return;
    const re = /\.accept\(\s*['"]([a-zA-Z0-9._-]+)['"]/g;
    let mm;
    while ((mm = re.exec(line))) {
      if (mm[1] && !/\.$/.test(mm[1])) names[mm[1]] = 1;
    }
    const reBare = /\baccept\(\s*['"]([a-zA-Z0-9._-]+)['"]/g;
    while ((mm = reBare.exec(line))) {
      if (mm[1] && !/\.$/.test(mm[1])) names[mm[1]] = 1;
    }
    const re2 = /acceptOnce\(\s*['"]([a-zA-Z0-9._-]+)['"]/g;
    while ((mm = re2.exec(line))) {
      if (mm[1] && !/\.$/.test(mm[1])) names[mm[1]] = 1;
    }
  });
  return Object.keys(names);
}

function loadProbeCatalog(root) {
  const abs = path.join(root, 'regression', 'local', 'accept-node-probes.json');
  const raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
  const set = {};
  (raw.nodes || []).forEach(function (n) {
    if (n && n.probe) set[String(n.probe)] = n;
  });
  return set;
}

function loadExempt(root) {
  const abs = path.join(root, 'regression', 'local', 'qa-probe-exempt.json');
  if (!fs.existsSync(abs)) return { files: [] };
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
}

function mustMapRel(rel, map) {
  const r = normRel(rel);
  if (!r || skipRel(r, map)) return false;
  if (r.indexOf('mobile/www/') === 0) return false;
  return /^(content|api|includes|mobile\/android)\//.test(r);
}

function domainById(map, id) {
  const want = String(id || '');
  const list = (map && map.domains) || [];
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === want) return list[i];
  }
  return null;
}

function domainHasSuite(d) {
  const paths = (d && d.paths) || [];
  for (let i = 0; i < paths.length; i++) {
    const p = normRel(paths[i]);
    if (/^regression\/(local|locks|domains)\//.test(p)) return true;
  }
  return false;
}

function suiteRelsForDomain(d) {
  const out = [];
  const seen = {};
  ((d && d.paths) || []).forEach(function (p) {
    const n = normRel(p);
    if (!/^regression\/(local|locks)\//.test(n)) return;
    if (!/\.cjs$/.test(n)) return;
    if (seen[n]) return;
    seen[n] = 1;
    out.push(n);
  });
  return out;
}

function walkFiles(root, rel, out) {
  const r = normRel(rel);
  if (!r) return;
  const abs = path.join(root, r.replace(/\//g, path.sep));
  if (!fs.existsSync(abs)) return;
  let st;
  try {
    st = fs.statSync(abs);
  } catch (e) {
    return;
  }
  if (st.isFile()) {
    out.push(r);
    return;
  }
  if (!st.isDirectory()) return;
  let names = [];
  try {
    names = fs.readdirSync(abs);
  } catch (e2) {
    return;
  }
  names.forEach(function (name) {
    if (name === 'node_modules' || name === '.git' || name === 'www') return;
    walkFiles(root, (r.charAt(r.length - 1) === '/' ? r : r + '/') + name, out);
  });
}

function filesForDomain(root, id, map) {
  const d = domainById(map, id);
  if (!d) return null;
  const out = [];
  const seen = {};
  (d.paths || []).forEach(function (p) {
    if (skipRel(p, map)) return;
    if (normRel(p).indexOf('mobile/www/') === 0) return;
    const acc = [];
    walkFiles(root, p, acc);
    acc.forEach(function (f) {
      if (skipRel(f, map)) return;
      if (seen[f]) return;
      seen[f] = 1;
      out.push(f);
    });
  });
  return out;
}

function isExemptFile(rel, exempt) {
  const r = normRel(rel);
  const files = (exempt && exempt.files) || [];
  for (let i = 0; i < files.length; i++) {
    const p = normRel(files[i]);
    if (!p) continue;
    if (p.charAt(p.length - 1) === '/') {
      if (r.indexOf(p) === 0) return true;
    } else if (r === p) {
      return true;
    }
  }
  return false;
}

module.exports = {
  loadPathMap,
  skipRel,
  domainsFor,
  gitChanged,
  isCssOnly,
  isProductJs,
  hasAcceptHook,
  pathExistsAt,
  judgeProductJsChange,
  classifyProductJsChange,
  exemptWhyFor,
  extractProbeNamesFromDiff,
  loadProbeCatalog,
  loadExempt,
  isExemptFile,
  normRel,
  canonicalProductRel,
  pathHitsPrefix,
  mustMapRel,
  domainById,
  domainHasSuite,
  suiteRelsForDomain,
  filesForDomain,
};
