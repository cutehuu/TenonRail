#!/usr/bin/env node
/**
 * 鲁班锁 · 全局目录与主人表生成器（只读现网，不写产品文件）
 * 用法：node scripts/tenonrail-global-map.cjs [--online]
 * 产出：docs/鲁班锁-全局目录与主人表.md
 * 规矩：表里的数字一律由本件算出，禁止手改；判据改动只改本文件。
 */
'use strict';
const SDY_HOST = require('./lib/tenonrail-project-config.cjs').host();
const fs = require('fs');
const path = require('path');
const https = require('https');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'docs', '鲁班锁-全局目录与主人表.md');
const ONLINE = process.argv.indexOf('--online') >= 0;

const MIRROR_ROOTS = [
  { id: 'authoring', rel: 'content' },
  { id: 'apk-bundle', rel: path.join('mobile', 'www', 'app', 'sample-project') },
  { id: 'ota-channel', rel: path.join('app', 'mobile', 'native') }
];
const SCAN_DIRS = ['content/js', 'content/player-shell', 'content/js/native', 'api', 'includes'];

const productRoot=require('../regression/lib/product-root.cjs');
function abs(rel) { return path.join(productRoot.baseFor(ROOT,rel), rel.replace(/\//g, path.sep)); }
function toRel(p) { return path.relative(productRoot(ROOT), p).replace(/\\/g, '/'); }

function walk(dir, out) {
  const absDir = abs(dir);
  if (!fs.existsSync(absDir)) return out;
  for (const name of fs.readdirSync(absDir)) {
    const full = path.join(absDir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(toRel(full), out);
    else if (/\.(js|cjs|php)$/.test(name)) out.push(toRel(full));
  }
  return out;
}

const cache = new Map();
function read(rel) {
  if (!cache.has(rel)) {
    try { cache.set(rel, fs.readFileSync(abs(rel), 'utf8')); } catch (e) { cache.set(rel, ''); }
  }
  return cache.get(rel);
}

/* 1) 探针榜：谁打了什么点，带不带时长 */
function probes() {
  const files = walk('content/js', []).concat(walk('content/player-shell', []));
  const map = new Map();
  const re = /\.accept\(\s*'([a-z0-9._-]+)'/gi;
  for (const f of files) {
    const lines = read(f).split('\n');
    lines.forEach(function (line, i) {
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(line))) {
        const name = m[1];
        if (!map.has(name)) map.set(name, { calls: 0, timed: 0, sites: [] });
        const row = map.get(name);
        row.calls++;
        const near = lines.slice(i, Math.min(i + 12, lines.length)).join(' ');
        if (/(Ms|ms\b|duration|totalMs|elapsed)/.test(near)) row.timed++;
        if (row.sites.length < 3) row.sites.push(f + ':' + (i + 1));
      }
    });
  }
  return map;
}

/* 2) 主人榜：同一状态有多少个写入点，判据有没有替用户按按钮 */
function owners() {
  const tokens = [
    '__sdyUserQueueTab', '__sdyUserQueueItems', '__sdyPendingActivate',
    '_loadWantId', '_cutPending', 'playback_url', '_audioExpiresAt',
    'playlistType', 'scrollTop', "classList.add('is-active')", 'hidden = false'
  ];
  const files = walk('content/js', []).concat(walk('content/player-shell', []));
  const out = {};
  for (const t of tokens) {
    const hits = [];
    for (const f of files) {
      const lines = read(f).split('\n');
      lines.forEach(function (line, i) {
        if (line.indexOf(t) >= 0) hits.push({ f: f, n: i + 1, src: line.trim().slice(0, 90) });
      });
    }
    out[t] = hits;
  }
  const clickers = [];
  for (const f of files) {
    const lines = read(f).split('\n');
    lines.forEach(function (line, i) {
      if (/\b(btn|el|node|tab)\w*\.click\(\)/.test(line)) clickers.push({ f: f, n: i + 1, src: line.trim().slice(0, 90) });
    });
  }
  return { tokens: out, clickers: clickers };
}

/* 3) 结构榜：定义了却没人调的函数 */
function deadFns() {
  const files = walk('content/js', []).concat(walk('content/player-shell', []));
  const defs = [];
  for (const f of files) {
    const lines = read(f).split('\n');
    lines.forEach(function (line, i) {
      const m = line.match(/^\s*(?:function\s+([A-Za-z_$][\w$]*)\s*\(|var\s+([A-Za-z_$][\w$]*)\s*=\s*function\s*\(([^)]*)\)\s*\{)/);
      if (!m) return;
      const name = m[1] || m[2];
      if (!name || name === 'run' || name === 'flush' || name.length < 5) return;
      defs.push({ f: f, n: i + 1, name: name });
    });
  }
  const corpus = files.map(read).join('\n');
  const dead = [];
  for (const d of defs) {
    const calls = (corpus.match(new RegExp('\\b' + d.name.replace(/\$/g, '\\$') + '\\s*\\(', 'g')) || []).length;
    const refs = (corpus.match(new RegExp('\\b' + d.name.replace(/\$/g, '\\$') + '\\b', 'g')) || []).length;
    if (calls <= 1 && refs <= 2) dead.push(Object.assign({}, d, { calls: calls, refs: refs }));
  }
  dead.sort(function (a, b) { return a.f.localeCompare(b.f) || a.n - b.n; });
  return dead;
}

/* 4) 镜像榜：三处镜像逐字节比（覆盖 js、css、player-shell、partials、vendor、version-lists） */
const MIRROR_SUBS = ['js', 'css', 'player-shell', 'partials', 'vendor', 'version-lists'];

function listFiles(dirAbs, base, out) {
  if (!fs.existsSync(dirAbs)) return out;
  for (const name of fs.readdirSync(dirAbs)) {
    const full = path.join(dirAbs, name);
    if (fs.statSync(full).isDirectory()) listFiles(full, base, out);
    else out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out;
}

function mirrors() {
  const byTail = new Map();
  for (const m of MIRROR_ROOTS) {
    const rootAbs = abs(m.rel);
    for (const sub of MIRROR_SUBS) {
      const files = listFiles(path.join(rootAbs, sub), rootAbs, []);
      for (const rel of files) {
        if (!/\.(js|css|php|json|html)$/.test(rel)) continue;
        if (!byTail.has(rel)) byTail.set(rel, new Map());
        byTail.get(rel).set(m.id, path.join(m.rel, rel).replace(/\\/g, '/'));
      }
    }
  }
  const drift = [];
  const missing = [];
  for (const [tail, roots] of byTail) {
    const seen = new Map();
    for (const m of MIRROR_ROOTS) {
      const p = roots.get(m.id);
      if (!p) { missing.push({ side: m.id, file: tail }); continue; }
      const buf = fs.readFileSync(abs(p));
      const key = buf.length + ':' + require('crypto').createHash('sha256').update(buf).digest('hex').slice(0, 16);
      if (!seen.has(key)) seen.set(key, []);
      seen.get(key).push(m.id);
    }
    if (seen.size > 1) drift.push({ file: tail, groups: [...seen.values()].map(g => g.join('=')).join(' | ') });
  }
  drift.sort(function (a, b) { return a.file.localeCompare(b.file); });
  return { drift: drift, missing: missing };
}

/* 4b) 补丁形状榜：数现网里"绕过根因"的写法还有多少 */
const PATCH_FAMILIES = [
  ['恒真标志列（说有了其实没带）', /1 AS [a-z_]+/gi, ['api', 'includes', 'content'], /\.(php)$/],
  ['靠重试猜时序（量不到就再试 N 次）', /\b(?:n|tries|attempt|round) < \d+/g, ['content/js', 'content/player-shell'], /\.(js)$/],
  ['判据替用户按按钮', /\b(?:btn|el|node|tab|card|row)\w*\.click\(\)/g, ['content/js', 'content/player-shell'], /\.(js)$/],
  ['静默哨兵（窄：只算 return -1 与空串）', /return\s+(?:-1|"")\s*;/g, ['content/js', 'content/player-shell'], /\.(js)$/],
  ['返回空值兜底（宽档：含 null/false，只当背景数，别当补丁定罪）', /return\s+(?:null|false)\s*;/g, ['content/js', 'content/player-shell'], /\.(js)$/],
  ['全局共享袋（并发串味）', /\b(?:var\s+lastAuth|\.lastAuth)\b/g, ['content/js', 'content/player-shell'], /\.(js)$/],
  ['拿阈值当判据（藏慢的入口）', /(?:total|ms|Ms)\s*[<>]=?\s*\d{3,}/g, ['content/js', 'content/player-shell'], /\.(js)$/],
  ['自己写了权宜或止血', /(?:权宜|止血|临时|先这样|暂不|TODO|FIXME)/g, ['content/js', 'content/player-shell', 'api', 'includes'], /\.(js|php)$/]
];

function patches() {
  const out = [];
  for (const fam of PATCH_FAMILIES) {
    const sites = [];
    let count = 0;
    for (const dir of fam[2]) {
      for (const f of walk(dir, [])) {
        if (!fam[3].test(f)) continue;
        const lines = read(f).split('\n');
        lines.forEach(function (line, i) {
          const re = new RegExp(fam[1].source, fam[1].flags);
          const hits = line.match(re);
          if (!hits) return;
          count += hits.length;
          if (sites.length < 6) sites.push('`' + f + ':' + (i + 1) + '` ' + line.trim().replace(/\|/g, '\\|').slice(0, 78));
        });
      }
    }
    out.push({ name: fam[0], count: count, sites: sites });
  }
  out.sort(function (a, b) { return b.count - a.count; });
  return out;
}

/* 5) 发布面榜 */
function numbers() {
  const out = { apkBundled: '', otaChannel: '', shellCode: '', shellName: '' };
  try { out.apkBundled = String(JSON.parse(read(path.join('mobile', 'www', 'app', 'sample-project', 'asset-index.json'))).revision); } catch (e) { out.apkBundled = '读不到'; }
  try { out.otaChannel = String(JSON.parse(read(path.join('app', 'mobile', 'native', 'asset-index.json'))).revision); } catch (e) { out.otaChannel = '读不到'; }
  const gradle = read(path.join('mobile', 'android', 'app', 'build.gradle'));
  const vc = gradle.match(/versionCode\s+(\d+)/);
  const vn = gradle.match(/versionName\s+"([^"]+)"/);
  out.shellCode = vc ? vc[1] : '读不到';
  out.shellName = vn ? vn[1] : '读不到';
  return out;
}

function fetchJson(url) {
  return new Promise(function (resolve) {
    if (!ONLINE) return resolve(null);
    const req = https.get(url, { timeout: 15000 }, function (res) {
      let s = '';
      res.on('data', function (d) { s += d; });
      res.on('end', function () { try { resolve(JSON.parse(s)); } catch (e) { resolve(null); } });
    });
    req.on('error', function () { resolve(null); });
    req.on('timeout', function () { req.destroy(); resolve(null); });
  });
}

(async function main() {
  const P = probes();
  const O = owners();
  const D = deadFns();
  const M = mirrors();
  const N = numbers();
  const X = patches();
  const stable = await fetchJson('https://' + SDY_HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/api/native-ota-manifest.php');
  const latest = await fetchJson('https://' + SDY_HOST + require('./lib/tenonrail-project-config.cjs').get(undefined,'server.webBase') + '/app/mobile/native/manifest.json');

  const names = [...P.keys()].sort();
  const timed = names.filter(n => P.get(n).timed > 0);
  const blind = names.filter(n => P.get(n).timed === 0);

  const L = [];
  L.push('# 鲁班锁 · 全局目录与主人表');
  L.push('');
  L.push('本件由 `scripts/tenonrail-global-map.cjs` 扫现网生成。**表里的数字禁止手改**：要改判据就改生成器，再重跑 `node scripts/tenonrail-global-map.cjs --online`。');
  L.push('生成口径：只读 `content/js`、`content/player-shell`、三处镜像、壳号文件与两个发布端点；不打开产品语义，不做修改。');
  L.push('');
  L.push('## 〇 体检期冻结令');
  L.push('');
  L.push('1. 本表产出到清空现象榜之前，**不开产品刀**：只允许两类改动——加读数（探针与时长字段）、把状态收成单一主人。');
  L.push('2. 每把刀硬约束：**文件面不超过 5 个**；必须带一对"改前读数 / 改后读数"；**不许拿"闸绿"当完工**。');
  L.push('3. 排序按 严重度 × 面积，不按现象出现先后。');
  L.push('4. 加一条新规范条文，必须同时撤或并一条旧条文（棘轮朝下）。');
  L.push('');
  L.push('## 一 规模刻度（现算）');
  L.push('');
  L.push('| 项 | 值 |');
  L.push('|---|---|');
  L.push('| 探针名总数 | ' + names.length + ' |');
  L.push('| 带时长字段的探针名 | ' + timed.length + ' |');
  L.push('| **量不到时长的探针名** | ' + blind.length + ' |');
  L.push('| 定义了却没人调的函数 | ' + D.length + ' |');
  L.push('| 三镜像逐字节不一致的文件 | ' + M.drift.length + ' |');
  L.push('| 三镜像单边缺文件 | ' + M.missing.length + ' |');
  const missBy = {};
  M.missing.forEach(function (m) { missBy[m.side] = (missBy[m.side] || 0) + 1; });
  L.push('');
  L.push('## 二 发布面榜（一致性成本在这里）');
  L.push('');
  L.push('| 发布面 | 现在的号 | 权威来源 |');
  L.push('|---|---|---|');
  L.push('| 手机壳（APK） | ' + N.shellName + ' / ' + N.shellCode + ' | `mobile/android/app/build.gradle` |');
  L.push('| 壳内自带网页 | ' + N.apkBundled + ' | `mobile/www/app/sample-project/asset-index.json` |');
  L.push('| 热更候选架（latest） | ' + (ONLINE ? (latest ? latest.revision : '读不到') : '未联网核') + ' | `app/mobile/native/manifest.json` |');
  L.push('| 热更正式架（stable，App 实际读的） | ' + (ONLINE ? (stable ? stable.revision : '读不到') : '未联网核') + ' | `api/native-ota-manifest.php` |');
  L.push('| 候选架本地包 | ' + N.otaChannel + ' | `app/mobile/native/asset-index.json` |');
  L.push('');
  L.push('读法：四个号**互不相等是常态**，所以"改好了"必须逐端点各读一次号；只核一个端点等于没核。');
  L.push('');
  L.push('## 三 主人榜（谁在写同一个状态）');
  L.push('');
  L.push('| 状态字段 | 现网写入/出现点 | 判定 |');
  L.push('|---|---|---|');
  for (const t of Object.keys(O.tokens)) {
    const hits = O.tokens[t];
    const judge = hits.length > 3 ? '**多点并写，需收成一个主人**' : (hits.length > 1 ? '两处，需点明主人' : '单点');
    L.push('| `' + t + '` | ' + hits.length + '：' + hits.slice(0, 4).map(h => '`' + h.f + ':' + h.n + '`').join(' ') + ' | ' + judge + ' |');
  }
  L.push('');
  L.push('### 判据替用户按按钮的点（这类必须先卸）');
  L.push('');
  L.push('| 位置 | 原文 |');
  L.push('|---|---|');
  if (!O.clickers.length) L.push('| 无 | — |');
  O.clickers.forEach(c => L.push('| `' + c.f + ':' + c.n + '` | `' + c.src.replace(/\|/g, '\\|') + '` |'));
  L.push('');
  L.push('## 四 现象榜（听感 → 环 → 读数是否可得）');
  L.push('');
  L.push('| 现象 | 主环 | 读数探针 | 该探针有没有时长 |');
  L.push('|---|---|---|---|');
  const lines = [
    ['出字幕慢', 'content/player-shell/lyrics-panel/lyrics-srt.js', 'lyric.split'],
    ['点播放列表定位当前作品慢', 'content/player-shell/miniPlayerBar.js', 'playlist.window'],
    ['切曲慢', 'content/js/sample-projectAudioAccess.js', 'player-start.work'],
    ['点下一首点不出来', 'content/js/sdyQueueActivate.js', 'native-play.list'],
    ['动态页面出内容慢', 'content/js/sdyContentNav.js', 'tab.data-first'],
    ['发现页很慢', 'content/js/sdyContentNav.js', 'tab.data-first'],
    ['个人统计很慢', 'content/js/profileUserStats.js', 'tab.data-first'],
    ['很多地方一起慢（并发互等）', 'api/_session.php', '（无对应读数）']
  ];
  for (const r of lines) {
    const p = r[2];
    const has = P.get(p);
    const verdict = !has ? '**量不到（没有这个探针）**' : (has.timed === 0 ? '**量不到时长**（只有状态字段）' : '有时长 ' + has.timed + '/' + has.calls + ' 处');
    L.push('| ' + r[0] + ' | `' + r[1] + '` | `' + p + '` | ' + verdict + ' |');
  }
  L.push('');
  L.push('## 五 结构榜：定义了没人调的函数（前 60 条，全 ' + D.length + ' 条）');
  L.push('');
  L.push('| 文件:行号 | 函数 | 引用计数 |');
  L.push('|---|---|---|');
  D.slice(0, 60).forEach(d => L.push('| `' + d.f + ':' + d.n + '` | `' + d.name + '` | ' + d.calls + ' |'));
  L.push('');
  L.push('## 六 镜像榜：三处镜像漂移（前 40 条，全 ' + M.drift.length + ' 条）');
  L.push('');
  L.push('单边缺（按面计）：`authoring(content/)` ' + (missBy.authoring || 0) + ' 个、`apk-bundle(壳内)` ' + (missBy['apk-bundle'] || 0) + ' 个、`ota-channel(候选架)` ' + (missBy['ota-channel'] || 0) + ' 个。三处面本就不对称，所以"改一处"不等于"改到全部三处"。');
  L.push('');
  L.push('| 文件 | 不一致的几组 |');
  L.push('|---|---|');
  if (!M.drift.length) L.push('| 无 | 三处镜像逐字节一致 |');
  M.drift.slice(0, 40).forEach(d => L.push('| `' + d.file + '` | ' + d.groups.join('<br>') + ' |'));
  L.push('');
  L.push('## 七 量不到清单（下一步体检要先补的读数）');
  L.push('');
  L.push('| 探针名 | 调用点 | 带时长 |');
  L.push('|---|---|---|');
  blind.slice(0, 40).forEach(n => L.push('| `' + n + '` | ' + P.get(n).calls + ' | 0 |'));
  L.push('');
  L.push('共 ' + blind.length + ' 个探针名不带任何时长字段——**这些现象永远只能靠感觉判好坏**。');
  L.push('');
  const patchTotal = X.reduce(function (a, r) { return a + r.count; }, 0);
  L.push('## 八 补丁形状榜（现网里"绕过根因"的写法）');
  L.push('');
  L.push('| 形状 | 出现次数 | 例子（前 6 处） |');
  L.push('|---|---|---|');
  X.forEach(function (r) {
    L.push('| ' + r.name + ' | **' + r.count + '** | ' + (r.sites.join('<br>') || '—') + ' |');
  });
  L.push('');
  L.push('合计 ** ' + patchTotal + ' 处**，其中"返回空值兜底"是宽档背景数（普通守卫也算，不能当补丁定罪）。**其余几档才是补丁形状**：每一处都意味着"真正的根因没被处理，用一层绕过顶过去了"。体检期新刀不许新增这些形状；确实需要权宜的，必须在 §权宜账 里写明回收笔号（沿用规范 §4.2-592 的"写了权宜须同行不选："口径）。');
  L.push('');
  fs.writeFileSync(OUT, L.join('\n'), 'utf8');
  console.log('已生成 ' + toRel(OUT));
  console.log('探针名 ' + names.length + '（带时长 ' + timed.length + ' / 量不到 ' + blind.length + '）');
  console.log('没人调的函数 ' + D.length + '；镜像漂移 ' + M.drift.length + '；单边缺 ' + M.missing.length);
  console.log('补丁形状合计 ' + patchTotal + ' 处：' + X.map(function (r) { return r.name.split('（')[0] + ' ' + r.count; }).join('、'));
})();
