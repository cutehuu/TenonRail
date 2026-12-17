'use strict';
/**
 * 第三方依赖清单扫描（离线）——完美 7·安全深度：
 *   件数 / 版本 / sha256 任一漂移即红；基线只许人工用 --write-baseline 重写。
 *   不联网、不查 CVE（未达终点：漏洞库比对需联网，见交接单）。
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const THIRD_PARTY_DIRS = ['content/js/vendor', 'content/js/three'];
const MIN_PATTERN = /\.min\.js$/;
const BASELINE_REL = 'regression/manifests/third-party-baseline.json';

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function extractVersion(fileName, text) {
  const base = path.basename(fileName);
  if (/html2canvas/i.test(base)) {
    const m = text.match(/html2canvas\s+v?(\d+\.\d+\.\d+)/i);
    return m ? m[1] : null;
  }
  if (/jspdf/i.test(base)) {
    const m = text.match(/\.version\s*=\s*["'](\d+\.\d+\.\d+)["']/);
    return m ? m[1] : null;
  }
  if (/three/i.test(base)) {
    const m = text.match(/REVISION\s*[:=]\s*["']([0-9a-z.]+)["']/i);
    return m ? 'r' + m[1].replace(/^r/i, '') : null;
  }
  return null;
}

/** 收集第三方件：只认 THIRD_PARTY_DIRS 下的 *.min.js，按路径排序 */
function collectDeps(root, dirs) {
  const out = [];
  (dirs || THIRD_PARTY_DIRS).forEach(function (rel) {
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) return;
    fs.readdirSync(abs).sort().forEach(function (name) {
      if (!MIN_PATTERN.test(name)) return;
      const full = path.join(abs, name);
      if (!fs.statSync(full).isFile()) return;
      const buf = fs.readFileSync(full);
      out.push({
        path: rel.replace(/\/$/, '') + '/' + name,
        name: name.replace(MIN_PATTERN, ''),
        version: extractVersion(name, buf.toString('utf8')),
        sha256: sha256(buf),
        bytes: buf.length,
      });
    });
  });
  out.sort(function (a, b) { return a.path < b.path ? -1 : a.path > b.path ? 1 : 0; });
  return out;
}

function readBaseline(absPath) {
  const text = fs.readFileSync(absPath, 'utf8');
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error('基线不是合法 JSON：' + e.message);
  }
  if (!data || typeof data !== 'object' || !data.files || typeof data.files !== 'object') {
    throw new Error('基线缺 files 表');
  }
  return data;
}

function serializeBaseline(deps) {
  const files = {};
  deps.forEach(function (d) {
    files[d.path] = { name: d.name, version: d.version, sha256: d.sha256, bytes: d.bytes };
  });
  return JSON.stringify({
    note: '第三方前端依赖清单锁（离线）：新增/删除/内容变化都必须显式改基线；CVE 匹配未做',
    dirs: THIRD_PARTY_DIRS,
    files: files,
  }, null, 2) + '\n';
}

/** 与基线比对：返回漂移列表（added/removed/changed），空数组＝一致 */
function compareToBaseline(baseline, current) {
  const known = (baseline && baseline.files) || {};
  const drift = [];
  const seen = {};
  current.forEach(function (c) {
    seen[c.path] = true;
    const b = known[c.path];
    if (!b) {
      drift.push({ path: c.path, reason: 'added', after: c.version });
      return;
    }
    if (b.sha256 !== c.sha256) {
      drift.push({ path: c.path, reason: 'changed', before: b.sha256, after: c.sha256, versionBefore: b.version, versionAfter: c.version });
      return;
    }
    if ((b.version || null) !== (c.version || null)) {
      drift.push({ path: c.path, reason: 'changed', before: b.version, after: c.version });
    }
  });
  Object.keys(known).sort().forEach(function (p) {
    if (!seen[p]) drift.push({ path: p, reason: 'removed', before: known[p].version });
  });
  return drift;
}

module.exports = {
  THIRD_PARTY_DIRS: THIRD_PARTY_DIRS,
  BASELINE_REL: BASELINE_REL,
  sha256: sha256,
  extractVersion: extractVersion,
  collectDeps: collectDeps,
  readBaseline: readBaseline,
  serializeBaseline: serializeBaseline,
  compareToBaseline: compareToBaseline,
};
