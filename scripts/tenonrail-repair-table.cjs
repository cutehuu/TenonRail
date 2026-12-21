#!/usr/bin/env node
/**
 * 鲁班锁 · 维修单
 *
 * 人说「维修单」：查日志，总结时段内问题，打印
 *   现象（人可能看见） | 原因（对着 extra + 探针判定） | 怎么修 | 铁证
 *
 *   node scripts/tenonrail-repair-table.cjs  # 仅用法
 *   node scripts/tenonrail-repair-table.cjs --hours=3
 *   node scripts/tenonrail-repair-table.cjs --since="2026-09-22 19:22:00" --until="2026-09-22 19:42:00" --ota=1790076134
 *   node scripts/tenonrail-repair-table.cjs --user=137 --apk=1.4.565 --hours=6
 *   node scripts/tenonrail-repair-table.cjs --users=115,137 --since="…" --until="…"
 *   node scripts/tenonrail-repair-table.cjs --dump .tmp-crash-logs.json --ota=1790077397
 *
 * 固定用法：某时段 / 某用户某版本 / 一批用户同一时段。别名 --from --to --rev --ver --uid --hours。
 * 脚本末尾打印「判定」：维修单即可，或建议写维修方案（过 plan-gate）。
 * 不是实施方案。人没写「实施方案」不要自己开方案文。
 * 「补探针」只说明 extra 没点名那一层。先穷扫到赋值。不准把它当成查完，也不准按 reason 字面改产品。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const REPO = path.join(__dirname, '..');

function argVal(name) {
  const argv = process.argv.slice(2);
  const keys = [name, '--' + name];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    for (let k = 0; k < keys.length; k++) {
      const key = keys[k];
      if (a === key && argv[i + 1]) return String(argv[i + 1]).trim();
      if (a.indexOf(key + '=') === 0) return a.slice(key.length + 1).trim();
    }
  }
  return '';
}

function parseExtra(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  const s = String(raw || '').trim();
  if (!s) return {};
  try {
    const j = JSON.parse(s);
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
  } catch (e) {
    return {};
  }
}

function probeOf(it) {
  return require('./lib/tenonrail-crash-log-probe.cjs').probeName(it);
}

function geomAllZero(ex) {
  const keys = ['sleepGY', 'sleepH', 'playGY', 'playH', 'screenH', 'navB'];
  let n = 0;
  for (let i = 0; i < keys.length; i++) {
    if (Object.prototype.hasOwnProperty.call(ex, keys[i])) n += 1;
    if (Number(ex[keys[i]]) !== 0) return false;
  }
  return n >= 4;
}

const LOG_WHITELIST = {
  'tab.data-first': ['home', 'library', 'discover', 'moments', 'profile'],
  'lyric.split': ['miss', 'prefetch', 'exists', 'yuanwen-arrived', 'saved', 'load-cut-local'],
  'home.recommend': ['kick'],
  'home.rec-swipe': ['h-rec', 'edge-tab'],
  'playlist.book-tab': ['dot', 'plain'],
  'net.sched': ['release', 'id-miss', 'stale-prefetch-abort'],
  'player-guest.other': ['login', 'guest-login'],
  'message.list.disk': ['keep'],
  'message.composer.thread': ['thread'],
  'message.composer.flash': ['load-paint', 'load-skip'],
  'message.composer.send-side': ['send-side'],
  'message.composer.send-on': ['send-on'],
  'message.composer.expand': ['icon'],
  'message.composer.grow': ['grow'],
  'message.composer.lift': ['lift'],
  'native-play.cut': ['stale-drop'],
  'play.open.cues': ['id-miss'],
  'playlist.sheet': ['keep'],
  'scroll.hold': ['stash-zero'],
  'apk-gate.ota': ['skip-ota'],
  'tenonrail.ptr': ['region'],
  'mini-bar.loading': ['loading-on', 'loading-off'],
  'splash.gif': ['skip-home'],
  'native-play.prefetch': ['added']
};

function classify(probe, reason, ex) {
  const r = String(reason || '');
  if (probe === 'native-play.cut' && (r === 'cut-stuck' || r === 'cut-timeout')) {
    return {
      kind: 'probe',
      现象: r === 'cut-stuck' ? '切曲卡住' : '切曲超时',
      原因: '目标 ' + (ex.wantId || ex.cutWant || '未知') + '，引擎读数 ' + (ex.engTid || '未知') +
        '，上一曲 ' + (ex.cutFromId || '未知') + '。单次读数不能证明实际音源或最终播放结果。',
      修: '按同次点选核对取址返回顺序、原生实际音源和最新意图。'
    };
  }
  if (probe === 'playlist.pick' && (r === 'seek-miss' || r === 'fail')) {
    return {
      kind: 'probe',
      现象: r === 'fail' ? '列表点选未成功' : '列表点选未命中预载',
      原因: '目标 ' + (ex.trackId || '未知') + '，耗时 ' + (ex.totalMs ?? '未知') + ' ms。未命中预载仍可能在后续加载成功。',
      修: '按同次点选核对切曲、回退加载及出声回执。'
    };
  }
  const white = LOG_WHITELIST[probe];
  if (white && white.indexOf(r) >= 0) {
    return {
      kind: 'not-bug',
      现象: '白名单：这条不是错误',
      原因: probe + ' reason=' + r,
      修: '已进白名单。只调日志规则。'
    };
  }
  if (r === 'write-fail' && /SQLSTATE|Unknown column/.test(String(ex && ex.err || ''))) {
    return {
      kind: 'iron',
      现象: '发现榜写路 SQL 失败、三榜空',
      原因: 'extra.err=' + String(ex.err).slice(0, 80),
      修: '只改报错那条 SELECT 的列，对照作者榜 yp 字段。'
    };
  }
  if (r === 'ok' || r === 'gl'
      || (probe.indexOf('discover.') === 0 && (r === 'ok' || r === 'live-ok' || r === 'browse' || r === 'empty'))) {
    return {
      kind: 'not-bug',
      现象: '验收成功或路径标记',
      原因: probe + ' reason=' + (r || '空'),
      修: '不当故障。成功路径不要 persist。'
    };
  }
  if (probe === 'player-skin.pack' && r === 'timing') {
    return {
      kind: 'not-bug',
      现象: '皮肤 zip 分段耗时（测速）',
      原因: 'extra.signMs/fetchMs/shaMs/unzipMs/applyMs/writeMs/persistMs/totalMs',
      修: '不当故障。对最大的 ms 段再优化。'
    };
  }
  if (probe === 'apk-gate.purge' && (!r || r === 'ok')) {
    return {
      kind: 'not-bug',
      现象: '热更清门禁缓存',
      原因: 'purge 成功也会 accept，extra 常无 reason',
      修: '不当播放故障。'
    };
  }
  if (
    (probe === 'native-gl.bg' &&
      (r === 'fog-hollow' ||
        r === 'fog-hard-top' ||
        r === 'too-dim' ||
        r === 'fog-mottle' ||
        r === 'fog-egg' ||
        r === 'fog-static' ||
        r === 'fog-full-screen')) ||
    (probe.indexOf('native-fog.') === 0 && (r === 'mottle' || r === 'hollow'))
  ) {
    return {
      kind: 'not-bug',
      现象: '雾公式相关不入库、维修单标不是故障',
      原因: probe + ' reason=' + r,
      修: '不当故障。不改 shader。'
    };
  }
  if (probe === 'native-chrome.sleep' && r === 'nav-zero' && !(Number(ex.screenH) > 8)) {
    return {
      kind: 'not-bug',
      现象: '几何全 0 不当定时钮没了',
      原因: 'screenH=' + String(ex.screenH),
      修: '没量到几何，不当故障。'
    };
  }
  if (probe === 'native-play.buffer' && r === 'id-mismatch' && ex.engineTid && ex.wantTid) {
    return {
      kind: 'iron',
      现象: '页上要的曲和引擎正在播的曲不是同一首',
      原因: 'engineTid=' + ex.engineTid + ' wantTid=' + ex.wantTid,
      修: 'App 切曲让引擎跟上 wantTid，再推字幕。网页枝是 playerCore 队列。'
    };
  }
  if (probe === 'native-lyrics.open' && r === 'native-empty' && Number(ex.jsEmpty) === 0 && Number(ex.natEmpty) === 1) {
    return {
      kind: 'iron',
      现象: 'JS 已有第一句，原生字幕空',
      原因: 'jsEmpty=0 natEmpty=1',
      修: '先对齐引擎 id，再 pushNativePlayerUi。不要先改 SRT 解析。'
    };
  }
  if (probe === 'native-lyrics.chrome' && r === 'buttons-gone') {
    if (ex.showing == null && ex.pyT == null && ex.pyW == null) {
      return {
        kind: 'probe',
        现象: '日志说拼音/译文钮没了（人可能看得见）',
        原因: '只写了 pyVisible=0，没有 showing / 钮 T/W/H，揭页前也会 0',
        修: '补 showing、pyVis、钮几何；showing 不为真不要 persist。禁止先改钮布局。'
      };
    }
    if (Number(ex.showing) !== 1) {
      return {
        kind: 'probe',
        现象: '日志 buttons-gone，页可能还没 showing',
        原因: 'showing=' + String(ex.showing),
        修: '不当真缺钮。探针跳过未揭页。'
      };
    }
    return {
      kind: 'iron',
      现象: '揭页后拼音/译文钮不可见',
      原因: 'showing=1 且 pyVisible=0',
      修: '只对 native 拼音/译文 View 显隐，短/长/横分开。'
    };
  }
  if (probe === 'random.page' && r === 'enter-fail') {
    if (ex.modeOk == null && ex.hasTrack == null) {
      return {
        kind: 'probe',
        现象: '随机已出声或第二次才出页',
        原因: 'enter-fail 只有 native=1，没有 modeOk / hasTrack',
        修: '补 setMode 返回值、getState().track、openFullPlayer 是否因无 track 返回。'
      };
    }
    return {
      kind: 'iron',
      现象: '随机页没开成（已有曲仍 setMode 失败）',
      原因: 'modeOk=' + String(ex.modeOk) + ' hasTrack=' + String(ex.hasTrack),
      修: '对着 applyMode/enqueueSwitch 为何对 random 返回 false。不要改迷你条。'
    };
  }
  if (probe === 'random.page' && r === 'ui-miss') {
    return {
      kind: 'iron',
      现象: '随机页控件错位或播放钮看不见',
      原因: 'rHostV=' + String(ex.rHostV) + ' rPlayW=' + String(ex.rPlayW) + ' rPlayOn=' + String(ex.rPlayOn) + ' playing=' + String(ex.playing),
      修: 'App 随机 chrome 播放钮/host；网页枝 tenonrailRandomWebUi。rPlayW=0 只动播放钮那一层。'
    };
  }
  if (
    probe === 'home-chrome.close' &&
    (r === 'bot-hidden' || r === 'bot-none') &&
    /tenonrail-catalog-open|show-moment-detail/.test(String(ex.navHide || ''))
  ) {
    return {
      kind: 'not-bug',
      现象: '关播放页时目录或动态详情开着，底栏本来该藏',
      原因: 'navHide=' + String(ex.navHide) + ' reason=' + r,
      修: '不当首页底栏丢了。close 探针应跳过浮层。'
    };
  }
  if (Number(ex.wrapY) < 0 && /^home/.test(String(probe || ''))) {
    return {
      kind: 'not-bug',
      现象: '首页横条 wrapY<0（滑出屏）',
      原因: 'wrapY=' + String(ex.wrapY),
      修: '不是故障。横条滑出屏不入库。'
    };
  }
  if (probe === 'home-chrome.close' && r === 'catnav-short') {
    return {
      kind: 'iron',
      现象: '关播放页后首页分类条高度不对',
      原因: 'phase=close catVis 可见但 catH=' + String(ex.catH) + ' barH=' + String(ex.barH),
      修: '只对首页分类条在 close 后的高度，不要改底栏 --tenonrail-sab。'
    };
  }
  if ((probe === 'native-seek.row' || probe === 'native-chrome.split') && r === 'progress-stack'
      && (ex.progressInline != null || String(ex.layout || '') === 'short')) {
    return {
      kind: 'iron',
      现象: '短字幕进度条不在一行',
      原因: 'layout=short progressInline=' + String(ex.progressInline),
      修: '只改 App 短布局进度行。网页短字幕 CSS 另枝。'
    };
  }
  if (probe === 'native-chrome.sleep' && r === 'sleep-gone' && geomAllZero(ex)) {
    return {
      kind: 'probe',
      现象: '短字幕定时钮像没了',
      原因: 'cloudSleepVis=0 且 sleep/play/screen 几何全 0，分不清没量到还是真没画',
      修: '补 laidOut；screenH=0 不要报 sleep-gone。'
    };
  }
  if (probe === 'follow-read.sleep' && r === 'sleep-off-missing') {
    return {
      kind: 'probe',
      现象: '未开跟读也报定时缺',
      原因: 'followRead=' + String(ex.followRead) + ' sleepVis=' + String(ex.sleepVis),
      修: '分开 cloudSleepVis / playerSleepVis。禁止先改跟读 hint。'
    };
  }
  if (probe === 'native-skin.bg' && r === 'fire-reuse' && Number(ex.fireReuse) === 1) {
    return {
      kind: 'iron',
      现象: '壁炉火复用旧纹理',
      原因: 'fireDrawn=1 fireReuse=1',
      修: '只动 App GL 火 surf 复用。fireLand=0 时不要改 land 枝。'
    };
  }
  if (probe === 'native-fog.jank' && r === 'jank' && ex.jankSrc == null) {
    return {
      kind: 'probe',
      现象: '雾卡顿',
      原因: 'over/maxGap/p95 证明超时，没有 jankSrc',
      修: '补 shader/swap/主线程来源。没源不准改雾公式。'
    };
  }
  if (probe === 'native-play.buffer' && r === 'rebuf' && ex.buffered == null) {
    return {
      kind: 'probe',
      现象: '播到一半停一下',
      原因: 'BUFFERING，无 buffered/http/cacheHit',
      修: '补缓冲层字段。不要先改 Exo 线程。'
    };
  }
  return {
    kind: 'probe',
    现象: probe + ' ' + r,
    原因: 'extra 未能区分是哪一层（只有 reason 或复述现象）',
    修: 'extra 没点名层。记账行不是根因。先查是谁让错枝成立。走到头仍不能从分支得到才补字段。'
  };
}

function prefixOf(probe) {
  const i = String(probe || '').indexOf('.');
  return i > 0 ? probe.slice(0, i) : String(probe || 'other');
}

function judgePlan(classified) {
  const irons = classified.filter(function (c) {
    return c.kind === 'iron';
  });
  const probes = classified.filter(function (c) {
    return c.kind === 'probe';
  });
  const prefixes = {};
  irons.forEach(function (c) {
    prefixes[prefixOf(c.probe)] = true;
  });
  probes.forEach(function (c) {
    prefixes[prefixOf(c.probe)] = true;
  });
  const nPref = Object.keys(prefixes).length;
  const hard = classified.filter(function (c) {
    const p = c.probe;
    const r = c.reason;
    return (
      (p === 'native-play.buffer' && r === 'id-mismatch') ||
      (p.indexOf('native-play.enter') === 0 && r === 'enter-fail') ||
      p.indexOf('native-player.close') === 0 ||
      p === 'tenonrail-random.leave' ||
      (p.indexOf('native-fog.') === 0 && r === 'jank')
    );
  });
  if (nPref >= 3 || (hard.length >= 2 && nPref >= 2) || irons.length >= 4) {
    return {
      level: 'plan',
      text:
        '判定：**建议写维修方案**。日常脚本不调方案闸。等主人写实施方案后另跑 `tenonrail-plan-gate.cjs --text` → `--shell` → `--check`。能修行跨 ' +
        nPref +
        ' 个域（' +
        Object.keys(prefixes).join('、') +
        '），维修单没有方案闸，直接改容易串切曲/进页/关页/雾。'
    };
  }
  return {
    level: 'dan',
    text:
      '判定：**维修单即可**。能修 ' +
      irons.length +
      '、补探针 ' +
      probes.length +
      '，域不多。小问题当轮对着 extra 改或加探针；不要扩到没点名的层。'
  };
}

// 与查库参数保持一致，右端只给到分钟时包含整分钟。
function clock(raw, end) {
  if (!raw) return '';
  let t = String(raw).replace('T', ' ');
  if (t.length === 16) t += end ? ':59' : ':00';
  const parsed = Date.parse(t.replace(' ', 'T') + 'Z');
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 19).replace('T', ' ') !== t)
    throw Error('非法日志时间');
  return t;
}

// 维修表、定层和结案共用同一份筛后记录。查库统计仍指原窗口。
function selectRepairData(data, filters = {}) {
  if (!data || !Array.isArray(data.items) || data.table === false) throw Error('未取得日志明细');
  const ota = String(filters.ota || filters.rev || '');
  const apk = String(filters.apk || filters.ver || '');
  const user = [filters.users,filters.user,filters.uid].find(x => x != null && x !== '');
  const uids = String(user ?? '').trim().split(/[,\s]+/).filter(Boolean);
  if ((user && !uids.length) || uids.some(id => !/^\d+$/.test(id))) throw Error('非法日志用户筛选');
  let since = clock(filters.since || filters.from, false);
  let until = clock(filters.until || filters.to, true);
  if (since && until && since > until) throw Error('日志时间窗颠倒');
  if (filters.dump) {
    // 回放只能在给定明细的时段和版本内缩小，不以当前机器时间推算“近几小时”。
    const logs = require('./lib/tenonrail-log-auto-query.cjs');
    const opts = { apk, ota, since, until, hours:filters.hours };
    const range = logs.replayScope(data, opts, logs.filtersFor('', opts));
    since = range.since;
    until = range.until;
  }
  const probe = String(filters.probe || '').toLowerCase();
  const items = data.items.filter(function (it) {
    const ex = parseExtra(it.extra);
    if (ota && String(it.ota_revision || it.ota_raw || ex.ota || '') !== ota) return false;
    if (apk && String(it.app_version || it.apk_raw || ex.apk || '') !== apk) return false;
    if (uids.length && !uids.includes(String(it.user_id ?? ''))) return false;
    if (filters.source && it.source !== filters.source) return false;
    if (probe && !String(it.message || '').toLowerCase().includes(probe)) return false;
    if (since || until) {
      const at = clock(String(it.created_at || '').slice(0, 19), false);
      if (!at || (since && at < since) || (until && at > until)) return false;
    }
    return true;
  });
  return { ...data, items };
}

// 中间步骤仅生成表。不得在生成候选行时提前调用结案，也不提供跳过结案的命令行开关。
function renderRepairTable(data) {
  const items = data.items.filter(it => it.level !== 'warn' || parseExtra(it.extra).reason !== 'login-required');
  const groups = {};
  items.forEach(function (it) {
    const ex = parseExtra(it.extra);
    const probe = probeOf(it);
    const reason = String(ex.reason || '');
    const key = probe + '\t' + reason;
    if (!groups[key]) {
      groups[key] = { probe: probe, reason: reason, n: 0, ids: [], sample: it, extra: ex };
    }
    groups[key].n += 1;
    if (groups[key].ids.length < 3) groups[key].ids.push(it.id);
  });
  const rows = Object.keys(groups).map(function (k) { return groups[k]; });
  rows.sort(function (a, b) {
    return Number(b.sample.id) - Number(a.sample.id);
  });

  let iron = 0;
  let probeN = 0;
  let skip = 0;
  const classified = [];
  const lines = [];
  lines.push('');
  lines.push('# 维修单（去重 probe+reason，id 新→旧）');
  lines.push('');
  lines.push('| # | 现象（人可能看见） | 原因（对着 extra + 探针判定） | 怎么修 | 铁证 | 次数 | 样例 id | apk/ota |');
  lines.push('|---|---|---|---|---|---|---|---|');
  rows.forEach(function (g, i) {
    const c = classify(g.probe, g.reason, g.extra);
    const tag = c.kind === 'iron' ? '能修' : (c.kind === 'not-bug' ? '不是故障' : '待取证');
    if (c.kind === 'iron') iron += 1;
    else if (c.kind === 'not-bug') skip += 1;
    else probeN += 1;
    classified.push({ kind: c.kind, probe: g.probe, reason: g.reason });
    const it = g.sample;
    lines.push(
      '| ' + (i + 1) + ' | ' + c.现象 + ' | ' + c.原因 + ' | ' + c.修 + ' | **' + tag + '** | ' +
      g.n + ' | ' + g.ids.join(',') + ' | ' + String(it.apk_raw || '空') + ' / ' + String(it.ota_raw || '空') + ' |'
    );
  });
  lines.push('');
  lines.push('窗内 ' + items.length + ' 行，去重 ' + rows.length + '：能修 ' + iron + '，待取证 ' + probeN + '，不是故障 ' + skip + '。');
  if (probeN > 0) {
    lines.push('**不足以一次全修。** 「补探针」只说明 extra 还没点名那一层，不是停点。先穷扫决定现象的那一层。写出 reason 的那一行是记账，不是根因。只有走到头仍不能从分支得到，才补字段。禁止按 reason 字面改产品。');
  } else if (iron > 0) {
    lines.push('能修的行可以对着 extra 改那一层。仍按一词一对象，不要合成一张工单。');
  }
  if (data.mode === 'aggregate' || data.countOnly || data.truncated) lines.push('明细不完整，需缩小查询范围后再核实。');
  else if (!items.length) lines.push('本次没有匹配记录，不能据此认定已解决。');
  else lines.push(judgePlan(classified).text);
  lines.push(
    '**每一轮回复：** 上一轮改了什么 → 旧问题（已解决 / 未解决+准备怎么处理）→ 给主人的表必须有「深层根因」列（为什么那次赋值会成立）。本表只是索引。禁止只写赋值位置，禁止只在表外口头说。'
  );
  lines.push('');
  return lines.join('\n');
}

function selfCheck() {
  const assert = require('node:assert/strict');
  const row = { id:1, message:'[accept] native-play.cut cut-stuck', created_at:'2026-12-15 21:15:59',
    ota_revision:'10', app_version:'2.0.119', user_id:5, extra:'{"reason":"cut-stuck","ota":"9","wantId":"a","engTid":"b"}' };
  const source = { items:[row, {...row, id:2, ota_revision:'9'}, {...row, id:3, user_id:4}] };
  const data = selectRepairData(source,{ota:'10',apk:'2.0.119',since:'2026-12-15 21:15',until:'2026-12-15 21:15',user:'5'});
  assert.deepEqual(data.items,[row]);
  assert.equal(source.items.length,3);
  assert.deepEqual(selectRepairData(source,{rev:'9',uid:5}).items.map(x=>x.id),[2]);
  assert.equal(selectRepairData(source,{probe:'playlist.pick'}).items.length,0);
  assert.throws(()=>selectRepairData(source,{users:'invalid'}));
  assert.throws(()=>selectRepairData(source,{since:'2026-12-15 21:16',until:'2026-12-15 21:15'}));
  const replay = {since:'2026-12-15 20:00:00',until:'2026-12-15 22:00:00',apk:'2.0.119',
    items:[row, {...row, id:2, created_at:'2026-12-15 20:59:59'}]};
  assert.deepEqual(selectRepairData(replay,{dump:'history.json',hours:1}).items,[row]);
  assert.throws(()=>selectRepairData(replay,{dump:'history.json',hours:3}));
  assert.throws(()=>selectRepairData(replay,{dump:'history.json',to:'2026-12-15 22:00:01'}));
  assert.throws(()=>selectRepairData(replay,{dump:'history.json',ver:'2.0.118'}));
  const line = renderRepairTable(data).split('\n').find(x=>x.includes('切曲卡住'));
  assert.ok(line && line.includes('待取证') && !line.includes('不是故障'));
  assert.match(renderRepairTable({items:[],truncated:true}),/明细不完整/);
  console.log('[维修单] 筛选、版本优先级、切曲证据、空窗与不完整明细自检通过。');
}

function main() {
  if (process.argv.includes('--self-check')) return selfCheck();
  const filters = {};
  const args = [];
  for (const key of ['since','from','until','to','hours','ota','rev','apk','ver','probe','source','user','users','uid']) {
    const value = argVal(key);
    if (value) {
      filters[key] = value;
      args.push('--' + key + '=' + value);
    }
  }
  const dump = argVal('dump');
  if (!dump && !args.length) {
    console.log('维修单 --dump=<已查日志> 或 --hours=<小时> 或 --since=<起点> --until=<终点>，可选 --probe= --apk= --ota= --user= --source= --falsify=<证伪文件>，自检 --self-check');
    if (process.argv.length > 2 && !process.argv.includes('--help') && !process.argv.includes('--usage')) process.exitCode = 2;
    return;
  }
  function report(raw) {
    const data = selectRepairData(raw, filters);
    process.stdout.write(renderRepairTable(data));
    const settle = require('./tenonrail-debug-settle.cjs');
    const digest = require('node:crypto').createHash('sha256').update(JSON.stringify(data)).digest('hex');
    const result = settle.assessEvidence({ dump: data, probe: filters.probe, digest, falsifyPath: argVal('falsify') });
    settle.printResult(result);
    if (!result.ok) process.exitCode = 2;
  }
  if (dump) {
    filters.dump = dump;
    return report(JSON.parse(fs.readFileSync(path.resolve(REPO, dump),'utf8')));
  }
  selectRepairData({ items: [] }, filters);
  return require('./lib/tenonrail-log-auto-query.cjs').withQuery(args.concat('--detail'), (_, raw) => report(raw));
}

module.exports = { renderRepairTable, selectRepairData, selfCheck };
if (require.main === module) main();
