'use strict';

/**
 * 刀 B 三类低级错误：sheet 枚举、封面正门、SELECT 失败不整表空。
 * 只读 content/ api/ includes/，禁止扫 mobile/www。
 */
const fs = require('fs');
const path = require('path');

function readAbs(abs) {
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function extractOpenSheetKinds(src) {
  const kinds = [];
  let from = 0;
  const token = 'openNativeWebSheet(';
  while (from < src.length) {
    const i = src.indexOf(token, from);
    if (i < 0) break;
    const slice = src.slice(i, i + 480);
    if (/openNativeWebSheet\(\s*openFn\s*,\s*kind\s*\)/.test(slice)) {
      from = i + token.length;
      continue;
    }
    const m = slice.match(/openNativeWebSheet\([\s\S]{0,400}?,\s*['"]([a-z0-9-]+)['"]\s*\)/);
    if (m) kinds.push(m[1]);
    from = i + token.length;
  }
  return kinds;
}

function nativeKindBody(src) {
  const start = src.indexOf('function nativeWebSheetKind()');
  if (start < 0) return '';
  const brace = src.indexOf('{', start);
  if (brace < 0) return '';
  let n = 0;
  for (let i = brace; i < src.length; i++) {
    const ch = src.charAt(i);
    if (ch === '{') n += 1;
    else if (ch === '}') {
      n -= 1;
      if (n === 0) return src.slice(brace, i + 1);
    }
  }
  return '';
}

function assertSheetKinds(root, files, opts) {
  const lines = [];
  let ok = true;
  opts = opts || {};
  const npAbs = path.join(root, 'content', 'js', 'nativePlayerWebSheet.js');
  const np = readAbs(npAbs);
  const body = nativeKindBody(np);
  if (!body) {
    return { ok: false, lines: ['[FAIL] nativeWebSheetKind missing'] };
  }
  const seen = {};
  files.forEach(function (rel) {
    if (/mobile\/www/.test(rel)) {
      ok = false;
      lines.push('[FAIL] low-level must not scan ' + rel);
      return;
    }
    const src = readAbs(path.join(root, rel.replace(/\//g, path.sep)));
    extractOpenSheetKinds(src).forEach(function (kind) {
      if (kind === 'sheet') return;
      if (seen[kind]) return;
      seen[kind] = 1;
      const re = new RegExp("return '" + kind + "'");
      const hit = re.test(body);
      if (hit) lines.push('[OK] sheet kind ' + kind);
      else {
        ok = false;
        lines.push('[FAIL] sheet kind ' + kind + ' not in nativeWebSheetKind');
      }
    });
  });
  if (!Object.keys(seen).length) {
    if (opts.optional) {
      lines.push('[OK] no openNativeWebSheet kinds in listed files');
    } else {
      ok = false;
      lines.push('[FAIL] no openNativeWebSheet kinds found');
    }
  }
  return { ok: ok, lines: lines };
}

function assertCoverHelpers(root, files) {
  const lines = [];
  let ok = true;
  const helper = /tenonrailWorkCoverUrl|tenonrailWorkCoverFromRow|tenonrailTingdanCoverUrl|tenonrailMediaPublicPath|tenonrail_home_recommend_h/;
  files.forEach(function (rel) {
    if (/mobile\/www/.test(rel)) {
      ok = false;
      lines.push('[FAIL] low-level must not scan ' + rel);
      return;
    }
    const src = readAbs(path.join(root, rel.replace(/\//g, path.sep)));
    if (!src) {
      ok = false;
      lines.push('[FAIL] missing ' + rel);
      return;
    }
    if (!/cover_url/.test(src)) {
      lines.push('[OK] ' + rel + ' no cover_url');
      return;
    }
    if (/'cover_url'\s*=>\s*\$tu\b/.test(src)) {
      ok = false;
      lines.push('[FAIL] ' + rel + ' raw tu assigned to cover_url');
      return;
    }
    if (helper.test(src)) lines.push('[OK] ' + rel + ' cover helper');
    else {
      ok = false;
      lines.push('[FAIL] ' + rel + ' cover_url without helper');
    }
  });
  return { ok: ok, lines: lines };
}

function assertListCatch(root, files) {
  const lines = [];
  let ok = true;
  files.forEach(function (rel) {
    if (/mobile\/www/.test(rel)) {
      ok = false;
      lines.push('[FAIL] low-level must not scan ' + rel);
      return;
    }
    const src = readAbs(path.join(root, rel.replace(/\//g, path.sep)));
    if (!src) {
      ok = false;
      lines.push('[FAIL] missing ' + rel);
      return;
    }
    if (/catch\s*\(\s*(Throwable|Exception|PDOException)/.test(src)) {
      lines.push('[OK] ' + rel + ' list catch');
    } else {
      ok = false;
      lines.push('[FAIL] ' + rel + ' list catch');
    }
  });
  return { ok: ok, lines: lines };
}

function mergeGateResults(parts) {
  const lines = [];
  let ok = true;
  parts.forEach(function (p) {
    if (!p || p.ok === false) ok = false;
    (p && p.lines ? p.lines : []).forEach(function (l) {
      lines.push(l);
    });
  });
  return { ok: ok, lines: lines };
}

function assertExtrasZ(root) {
  const lines = [];
  let ok = true;
  const css = readAbs(path.join(root, 'content', 'css', 'content-app.css'));
  const extras = /#study-extras-overlay\s*\{[\s\S]{0,80}z-index:\s*2411/.test(css);
  const player = /\.panel-player\.is-expanded,[\s\S]{0,80}z-index:\s*140/.test(css);
  if (extras) lines.push('[OK] extras overlay z-index 2411');
  else {
    ok = false;
    lines.push('[FAIL] extras overlay z-index 2411');
  }
  if (player) lines.push('[OK] expanded player z-index 140');
  else {
    ok = false;
    lines.push('[FAIL] expanded player z-index 140');
  }
  const fp = readAbs(path.join(root, 'content', 'player-shell', 'fullPlayerView.js'))
    + readAbs(path.join(root, 'content', 'player-shell', 'fullPlayerStudyExtras.js'));
  const http = /reason:\s*\(data && data\.message\) \|\| 'http'/.test(fp);
  const fetch = /reason:\s*\(err && err\.message\) \|\| 'fetch'/.test(fp);
  if (http && fetch) lines.push('[OK] extras fail reason http/fetch');
  else {
    ok = false;
    lines.push('[FAIL] extras fail reason http/fetch');
  }
  const empty = fp.indexOf('这篇没有相关资料') !== -1;
  if (empty) lines.push('[OK] extras empty copy');
  else {
    ok = false;
    lines.push('[FAIL] extras empty copy');
  }
  return { ok: ok, lines: lines };
}

function assertSelectNotWipe(root) {
  const lines = [];
  let ok = true;
  const php = readAbs(path.join(root, 'api', 'work-extras.php'));
  const four = /SELECT jianjie, zhushi, jianxi, shangxi FROM yp/.test(php);
  const sdk = /SELECT sdkshuo FROM yp/.test(php);
  const keep = /\$sdkshuo = ''/.test(php) && /catch \(Throwable \$eSdk\)/.test(php);
  if (four) lines.push('[OK] extras four-col select first');
  else {
    ok = false;
    lines.push('[FAIL] extras four-col select first');
  }
  if (sdk && keep) lines.push('[OK] sdkshuo failure does not wipe row');
  else {
    ok = false;
    lines.push('[FAIL] sdkshuo failure does not wipe row');
  }
  if (php.indexOf('这篇没有相关资料') !== -1) lines.push('[OK] extras empty copy php');
  else {
    ok = false;
    lines.push('[FAIL] extras empty copy php');
  }
  return { ok: ok, lines: lines };
}

function assertCoverDoor(root) {
  const lines = [];
  let ok = true;
  const php = readAbs(path.join(root, 'api', 'follow-read', 'list.php'));
  if (/tenonrailWorkCoverUrl\(/.test(php)) lines.push('[OK] list uses tenonrailWorkCoverUrl');
  else {
    ok = false;
    lines.push('[FAIL] list uses tenonrailWorkCoverUrl');
  }
  if (/'cover_url'\s*=>\s*\$coverUrl/.test(php)) lines.push('[OK] cover_url is helper result');
  else {
    ok = false;
    lines.push('[FAIL] cover_url is helper result');
  }
  if (/'cover_url'\s*=>\s*\$cover\s*,/.test(php) && !/tenonrailWorkCoverUrl\(/.test(php)) {
    ok = false;
    lines.push('[FAIL] raw tu assigned to cover_url');
  }
  return { ok: ok, lines: lines };
}

module.exports = {
  extractOpenSheetKinds,
  nativeKindBody,
  assertSheetKinds,
  assertCoverHelpers,
  assertListCatch,
  mergeGateResults,
  assertExtrasZ,
  assertSelectNotWipe,
  assertCoverDoor,
};
