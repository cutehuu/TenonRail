'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execSync } = require('child_process');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function planHit() {
  return 'citedLineTouched';
}

function sh(cmd) {
  return execSync(cmd, { cwd: require('../lib/product-root.cjs').productGitRoot(repoRoot()), encoding: 'utf8' });
}

function parseCites(md) {
  const cites = [];
  md.split(/\n/).forEach(function (line, i) {
    const re = /`([^`]+\.(?:js|php|css|java))`|第\s*([0-9、，,\s]+)\s*行/g;
    let lastFile = '';
    let m;
    while ((m = re.exec(line))) {
      if (m[1]) lastFile = m[1];
      if (m[2] && lastFile) {
        m[2].split(/[、，,\s]+/).filter(Boolean).forEach(function (n) {
          const num = Number(n);
          if (num > 0) cites.push({ file: lastFile, line: num, row: line, at: i + 1 });
        });
      }
    }
  });
  return cites;
}

function fileIndex() {
  const map = {};
  sh('git -c core.quotepath=false ls-files').split(/\n/).forEach(function (rel) {
    if (!rel) return;
    const base = rel.split('/').pop();
    if (!map[base]) map[base] = [];
    map[base].push(rel);
  });
  return map;
}

function resolveRel(map, name) {
  const base = String(name || '').replace(/\\/g, '/').split('/').pop();
  const hits = map[base] || map[name] || [];
  const prefer = hits.filter(function (x) { return x.indexOf('mobile/www/') !== 0; });
  return prefer[0] || hits[0] || '';
}

function codeTicks(row) {
  const out = [];
  const re = /`([^`]{4,80})`/g;
  let m;
  while ((m = re.exec(row))) {
    if (/\.(?:js|php|css|java)$/.test(m[1])) continue;
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  return out;
}

function hunksOf(sha, rel) {
  let diff = '';
  try {
    diff = sh('git -c core.quotepath=false diff -U0 ' + sha + '^ ' + sha + ' -- "' + rel + '"');
  } catch (e) {
    return [];
  }
  const ranges = [];
  diff.split(/\n/).forEach(function (ln) {
    const h = ln.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (!h) return;
    const start = Number(h[1]);
    const count = h[2] === undefined ? 1 : Number(h[2]);
    ranges.push(count === 0 ? [start, start] : [start, start + count - 1]);
  });
  return ranges;
}

function nearLine(src, line, tok) {
  const lines = src.split(/\n/);
  const a = Math.max(0, line - 16);
  const b = Math.min(lines.length, line + 15);
  return lines.slice(a, b).join('\n').indexOf(tok) >= 0;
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
  const got = vm.runInNewContext('(' + planHit.toString() + ')()', {});
  pass('对照标记', got === 'citedLineTouched');
  const ref = parseCites('示例 \x60trace.js\x60 第 1、3 行 \x60reload()\x60');
  pass('同一文件多行引用都要解析',ref.length===2 && ref[0].file==='trace.js' && ref[1].line===3);
  pass('没有文件的行号不能生成引用',!parseCites('第 1 行').length);
  pass('解析正文的动作时排除文件名',codeTicks(ref[0].row).join()==='reload()');
  pass('引用位置附近的原文变更必须可辨',nearLine('reload()\n',1,'reload()') && !nearLine('other()\n',1,'reload()'));
  if (!require('../lib/project-cases.cjs').productCases('behavior-table-sync')) {
    lines.push('[INFO] 对应项目没有登记，跳过行为表与真实产品提交比对');
    return {ok,lines};
  }
  const product = require('../lib/product-root.cjs')(repoRoot());
  const tableRel = 'docs/鲁班锁-行为表.md';
  const tableAbs = path.join(product, tableRel);
  const table = fs.readFileSync(tableAbs, 'utf8');
  pass('行为表还在', table.indexOf('## 目录') >= 0 && table.indexOf('回目录') >= 0);
  pass('铁规则与迷你条视觉', /## 铁规则/.test(table)
    && /不碰哪一行/.test(table)
    && /对不上就返回去重改/.test(table)
    && /开工前先查目录完成度/.test(table)
    && /改了主人看见的行为，必须同提交写回本表/.test(table)
    && /不限实施方案/.test(table)
    && /已经解决掉，就只写「无」/.test(table)
    && /写在这张表下面/.test(table)
    && /\| 完成度 \|/.test(table)
    && /2vw/.test(table)
    && /#mini-player/.test(table)
    && /calc\(56px \+ var\(--tenonrail-sab\)\)/.test(table)
    && !/calc\(56px \+ 8px/.test(table)
    && /showBar\(items\[0\]\)/.test(fs.readFileSync(path.join(product, 'content', 'js', 'tenonrailHomeWarmPull.js'), 'utf8'))
    && !/\*\*现网没有\*\*[^\n]*种子池/.test(table)
    && /网页和 App 各写各的/.test(table)
    && /只写「同一套 JS \/ 都进了 OTA」不算分写/.test(table)
    && /小改动也要改表/.test(table)
    && /回主人必须写「行为表：」写入情况/.test(table)
    && fs.existsSync(path.join(product, '.cursor', 'rules', 'behavior-table-daily.mdc'))
    && /日常也写回行为表/.test(fs.readFileSync(path.join(product, '.cursor', 'rules', 'behavior-table-daily.mdc'), 'utf8'))
    && /小改动也要改表/.test(fs.readFileSync(path.join(product, '.cursor', 'rules', 'behavior-table-daily.mdc'), 'utf8'))
    && /回主人必须有「行为表：」一句/.test(fs.readFileSync(path.join(product, '.cursor', 'rules', 'behavior-table-daily.mdc'), 'utf8'))
    && /铁规则 6/.test(fs.readFileSync(path.join(product, '.cursor', 'rules', 'behavior-table-daily.mdc'), 'utf8'))
    && /8\. \*\*人看见的不同现象各写一行/.test(table)
    && /已完整就是冻结合同/.test(table)
    && /冻结表不是单元测试/.test(table)
    && /\| 冻结 \|/.test(table)
    && /不要抄方案执行格/.test(table)
    && /## 播放页 · 进页字幕正文/.test(table)
    && /applySplitMissFallback/.test(table)
    && /不要抄维修单进表/.test(fs.readFileSync(path.join(product, '.cursor', 'rules', 'behavior-table-daily.mdc'), 'utf8')));
  const dirRows = require(path.join(repoRoot(), 'scripts', 'tenonrail-plan-gate.cjs')).behaviorDirRows(table);
  pass('目录每一项都标了完成度', dirRows.length >= 40
    && dirRows.every(function (r) { return /^(完整|未完整)/.test(r.mark); })
    && dirRows.some(function (r) { return r.names.indexOf('唱片') >= 0 && /^完整/.test(r.mark); }));
  const cites = parseCites(table);
  pass('点名行还能认出来', cites.length >= 50);
  const sha = sh('git -c core.quotepath=false log -1 --format=%H -- content api includes mobile/android').trim();
  const names = sh('git -c core.quotepath=false show --name-only --pretty=format: ' + sha)
    .split(/\n/).map(function (s) { return s.trim(); }).filter(Boolean);
  const tableIn = names.indexOf(tableRel) >= 0;
  const map = fileIndex();
  const hunkCache = {};
  names.forEach(function (rel) {
    if (!/\.(js|php|css|java)$/.test(rel)) return;
    if (rel.indexOf('mobile/www/') === 0) return;
    hunkCache[rel] = hunksOf(sha, rel);
  });
  const misses = [];
  cites.forEach(function (c) {
    const rel = resolveRel(map, c.file);
    if (!rel || !hunkCache[rel]) return;
    const inside = hunkCache[rel].some(function (r) {
      return c.line >= r[0] - 2 && c.line <= r[1] + 2;
    });
    if (!inside) return;
    if (!tableIn) {
      misses.push(rel + ':' + c.line + ' 同一次提交没有改行为表');
      return;
    }
    const ticks = codeTicks(c.row);
    if (!ticks.length) return;
    const src = fs.readFileSync(path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep)), 'utf8');
    const hit = ticks.some(function (tk) { return nearLine(src, c.line, tk); });
    if (!hit) misses.push(rel + ':' + c.line + ' 行为表这一行对不上');
  });
  pass('点名行要么没改，要么表已一起改并且赋值还在附近', misses.length === 0);
  if (misses.length) lines.push('[FAIL] ' + misses.slice(0, 8).join('；'));
  const leave = fs.readFileSync(path.join(product, 'content', 'js', 'tenonrailAudioLeave.js'), 'utf8');
  pass('关页点名已迁到 tenonrailAudioLeave', /tenonrailAudioLeave\.js/.test(table)
    && /第 50 行/.test(table)
    && /第 42 行/.test(table)
    && !/leaveRun` 第 166 行/.test(table)
    && !/第 166 行 `restore\(false\)/.test(table)
    && /restore\(false\)/.test(leave)
    && /function leaveRun/.test(leave));
  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/behavior-table-sync', run };
