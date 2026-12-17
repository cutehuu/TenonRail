'use strict';
// 队列打勾清单生成器／对账器（主窗 2026-11-01 23:4x，主人令：清单挂到同步窗）
//   node scripts/tenonrail-queue-checklist.cjs --write   生成 docs/02-在途-鲁班锁-队列与三表打勾清单-<日期>.md
//   node scripts/tenonrail-queue-checklist.cjs --check   与现读队列对账（漂移即 exit 2，供 workflow-audit A13 调）
// 列与 2026-10-31 版一致： # | 队列项 | 状态／依赖 | 写稿派单节点 | 时长（预估／实际） | 完成后三表可打勾
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const Q = path.join(ROOT, 'docs/wip/_队列.json');
const OUT_REL = 'docs/02-在途-鲁班锁-队列与三表打勾清单-2026-11-01.md';

// 执行次序（主窗定，不等于队列数组序）：先关键路径，再 hygiene 串行，再写稿队列，最后暂缓面
const ORDER = [
  'PHPGATE',
  'MOUNT-INTACT',
  'CRASH-M3',
  'CRASH-M3-FIX',
  'E2E-MARKFRESH',
  'CRASH-M3-SYNC',
  'NATIVE-MARKBAG',
  'N2-DEFER-EVID',
  'N2-BOOT-EXC',
  'N2-CATCH200',
  'DEBT-TEETH',
  'CRLFLOCK',
  'DISPATCH-PROOF',
  'N6',
  'CLEANLATCH',
  'N3',
  'B2',
  'T6b',
  'T7c',
  'A10',
  'CI-SUBSET-RECON'
];

const LABEL = {
  done: '已收',
  cutting: '开刀中',
  ready: '可开刀',
  deferred: '暂缓',
  blocked: '阻塞',
  'pending-decision': '待定',
  skipped: '跳过'
};

function load() {
  return JSON.parse(fs.readFileSync(Q, 'utf8'));
}

function label(i) {
  if (i.status === 'waiting-writer') return i.writer === 'dispatched' ? '写稿中' : '待派写稿';
  return LABEL[i.status] || i.status;
}

function duration(i) {
  const eta = i.eta ? String(i.eta) : '—';
  const actual = i.actual ? '实际 ' + String(i.actual) : '';
  if (actual && eta !== '—') return '估 ' + eta + '；' + actual;
  return actual || '估 ' + eta;
}

function statusOf(byId, id) {
  const i = byId[id];
  return i ? i.status : '未知';
}

function statusCell(i, byId) {
  const deps = i.depends || [];
  const dep = deps.length
    ? deps.map(function (d) { return d + '（现 ' + statusOf(byId, d) + '）'; }).join('＋')
    : '无';
  const bits = ['**' + label(i) + '**', '依赖 ' + dep];
  if (i.status === 'done' && i.commit) bits.push('`' + i.commit + '`');
  if (i.status === 'done' && i.clean) bits.push('clean ' + i.clean);
  return bits.join('；');
}

function dispatchNote(i, byId) {
  if (i.status === 'done') return '不派（已收）';
  if (i.status === 'ready' || i.status === 'cutting') return '不派（稿已齐）';
  if (i.status === 'waiting-writer') {
    if (i.writer === 'dispatched') return '已派（队列驱动）';
    const blocked = (i.depends || []).filter(function (d) { return statusOf(byId, d) !== 'done'; });
    if (blocked.length) return '排队不派（依赖未 done：' + blocked.map(function (d) { return d + '＝' + statusOf(byId, d); }).join('、') + '）';
    return i.dispatch_prompt_file ? '待派（队列驱动，下一拍可投）' : '待补派单件';
  }
  return '不派';
}

function row(n, i, byId, why) {
  return '| ' + n + ' | **' + i.id + '** ' + String(i.title || '')
    + ' | ' + statusCell(i, byId) + (why ? '；' + why : '')
    + ' | ' + dispatchNote(i, byId)
    + ' | ' + duration(i)
    + ' | ' + (i.table || '无')
    + ' |';
}

const HEAD = '| # | 队列项 | 状态／依赖 | 写稿派单节点 | 时长（预估／实际） | 完成后三表可打勾 |';
const SEP = '|---|---|---|---|---|---|';

// 拓扑序：被依赖者排到依赖它的那件前面（保持 ORDER 的相对偏好；遇环原序放过）
function toposort(list) {
  const map = {};
  list.forEach(function (i) { map[i.id] = i; });
  const out = [];
  const settled = {};
  function visit(id, stack) {
    if (settled[id] || !map[id] || stack[id]) return;
    stack[id] = 1;
    (map[id].depends || []).forEach(function (d) { visit(d, stack); });
    delete stack[id];
    settled[id] = 1;
    out.push(map[id]);
  }
  list.forEach(function (i) { visit(i.id, {}); });
  return out;
}

// 取件顺序的单一来源（主窗 2026-11-02 23:2x，主人令「把表格按真正的队列顺序改」）
//   旧形：`open` 直接按 ORDER rank ＋ 数组序排 ⇒ 11-01 那份硬编码 ORDER 把 CLEANLATCH／N3／B2 钉在第 1–3 行，
//        而这三条一个 `deferred` 两个 `blocked`，根本不在取件面上 ⇒ 从上往下读会误判"前三条该切没切"。
//   新形：先按状态分桶（与 `tenonrail-queue-next.cjs` 的 compute 同一套过滤器），桶内才用 ORDER rank ＋ 数组序，
//        再跑 toposort 把被依赖者拉到前面；不在跑面的三条单独沉到最后一节并写明原因。
const BUCKETS = [
  { key: 'cutting', group: '一、开刀面（第 1 行＝`next` 指向的那把，与 `tenonrail-queue-next.cjs` 同轴）', test: function (i, dep) { return i.status === 'cutting'; } },
  { key: 'ready-open', group: '一、开刀面（第 1 行＝`next` 指向的那把，与 `tenonrail-queue-next.cjs` 同轴）', test: function (i, dep) { return i.status === 'ready' && dep(i); } },
  { key: 'ready-wait', group: '一、开刀面（第 1 行＝`next` 指向的那把，与 `tenonrail-queue-next.cjs` 同轴）', test: function (i, dep) { return i.status === 'ready' && !dep(i); } },
  { key: 'writing', group: '二、写稿面（派单窗按数组序取件）', test: function (i, dep) { return i.status === 'waiting-writer' && i.writer === 'dispatched'; } },
  { key: 'to-write', group: '二、写稿面（派单窗按数组序取件）', test: function (i, dep) { return i.status === 'waiting-writer' && i.writer !== 'dispatched' && dep(i); } },
  { key: 'to-write-blocked', group: '二、写稿面（派单窗按数组序取件）', test: function (i, dep) { return i.status === 'waiting-writer' && i.writer !== 'dispatched' && !dep(i); } },
  { key: 'off-face', group: '三、不在取件面上（阻塞／暂缓／待定——别按行号当"该切没切"读）', test: function (i, dep, cls) { return cls === 'blocked' || cls === 'deferred' || cls === 'pending-decision'; } },
  { key: 'rest', group: '四、其它状态（未分类，照数组序）', test: function () { return true; } }
];

function offFaceWhy(i, byId) {
  const unmet = (i.depends || []).filter(function (d) { return !byId[d] || byId[d].status !== 'done'; });
  if (i.status === 'deferred') return '主窗裁定 park（前提未打破，理由见条目 note）';
  if (i.status === 'pending-decision') return '等产品档位点名';
  if (unmet.length) return '依赖未 done：' + unmet.map(function (d) { return d + '（现 ' + (byId[d] ? byId[d].status : '缺条') + '）'; }).join('＋');
  return '阻塞且无依赖＝外部/人做的事，工具不代做（具体理由看条目 note，本表不猜）';
}

function rankOf(id) {
  const i = ORDER.indexOf(id);
  return i < 0 ? ORDER.length : i;
}

// 与 `tenonrail-queue-next.cjs` 的 compute() 同一条流水线：先对"全部未收"整表排序（ORDER rank ＋ 数组序）
// 再 toposort（被依赖者拉前），最后按状态分桶**保持这个次序**——先分桶再排会得出与 next 不同的第 1 行
// （23:3x 实测踩过：N3 因排在硬编码 ORDER 里而显示成第一节第 1 行，而 next 仍是 ROLLBACK-ZIP-MISSING）。
function bucketize(openAll, byId, nextId) {
  const depDone = function (i) {
    return (i.depends || []).every(function (d) { return byId[d] && byId[d].status === 'done'; });
  };
  let sorted = toposort(openAll.slice().sort(function (a, b) {
    return (rankOf(a.id) - rankOf(b.id)) || ((a.__idx || 0) - (b.__idx || 0));
  }));
  // `next` 顶到最前：compute() 在有锁面「当前项」时会短路取那一把，rank 序此时不作数
  // （23:3x 实测：N3 因排在硬编码 ORDER 里 rank 最优，但 89 轮取的是 `next`＝ROLLBACK-ZIP-MISSING）。
  if (nextId) {
    const hit = sorted.filter(function (i) { return i.id === nextId; });
    if (hit.length) sorted = hit.concat(sorted.filter(function (i) { return i.id !== nextId; }));
  }
  const taken = {};
  const out = [];
  BUCKETS.forEach(function (b) {
    const bucket = sorted.filter(function (i) { return !taken[i.id] && b.test(i, depDone, i.status); });
    bucket.forEach(function (i) { taken[i.id] = 1; });
    out.push({ group: b.group, key: b.key, items: bucket });
  });
  return out;
}

function build() {
  const q = load();
  const byId = {};
  q.items.forEach(function (i, n) { i.__idx = n; byId[i.id] = i; }); // 数组序＝取件序的 tie-break，和 compute() 一样每次现算
  const ordered = [];
  const taken = {};
  ORDER.forEach(function (id) { if (byId[id] && !taken[id]) { ordered.push(byId[id]); taken[id] = 1; } });
  q.items.forEach(function (i) { if (!taken[i.id]) { ordered.push(i); taken[i.id] = 1; } });

  const openAll = q.items.filter(function (i) { return i.status !== 'done' && i.status !== 'skipped'; });
  const buckets = bucketize(openAll, byId, q.next);
  const done = ordered.filter(function (i) { return i.status === 'done'; }).reverse();
  const skip = ordered.filter(function (i) { return i.status === 'skipped'; });

  const stamp = new Date();
  const pad = function (n) { return (n < 10 ? '0' : '') + n; };
  const now = stamp.getFullYear() + '-' + pad(stamp.getMonth() + 1) + '-' + pad(stamp.getDate())
    + ' ' + pad(stamp.getHours()) + ':' + pad(stamp.getMinutes());

  const L = [];
  L.push('# 鲁班锁 · 队列与三表打勾清单（' + now + '）');
  L.push('');
  L.push('来源：`docs/wip/_队列.json`（' + q.items.length + ' 条，updated=' + q.updated + '）。'
    + '**本件由 `node scripts/tenonrail-queue-checklist.cjs --write` 生成，勿手改**——手改/漏刷会在整点同步窗的 '
    + '`tenonrail-workflow-audit --check` 里被 **A13 清单** 点名为漂移。');
  L.push('');
  L.push('口径：**已收=入库且收口；开刀中=正在改；可开刀=稿已过闸待切；写稿中/待派写稿=写窗通道；暂缓/阻塞/待定/跳过=不在跑面**。'
    + '三表只认 commit 证据；未收前不改表。');
  L.push('');
  L.push('**顺序口径（2026-11-02 23:2x 改）**：本表**先按状态分桶、桶内才按 `ORDER` rank ＋ 数组序**，与 `scripts/tenonrail-queue-next.cjs` 的 `compute()` 同一套过滤器 ⇒ **第一节第 1 行就是 `next` 指向的那把**。'
    + '旧形把 11-01 那份硬编码 `ORDER` 直接当显示序，于是 `CLEANLATCH`（暂缓）／`B2`（阻塞）／`N3`（阻塞）长期顶在第 1–3 行，看着像"该切没切"——它们其实根本不在取件面上，已沉到第三节并写明原因。');
  L.push('');
  let n = 0;
  let lastGroup = '';
  buckets.forEach(function (b) {
    if (!b.items.length) return;
    if (b.group !== lastGroup) { L.push('## ' + b.group); L.push(''); lastGroup = b.group; }
    L.push(HEAD);
    L.push(SEP);
    b.items.forEach(function (i) {
      n += 1;
      L.push(row(n, i, byId, b.key === 'off-face' ? offFaceWhy(i, byId) : ''));
    });
    L.push('');
  });
  L.push('### 非队列里程碑（不占队列条目，排在开刀面之后、写稿面之前）');
  L.push('');
  L.push('- **AVD 复跑**（验收步）＝`CRASH-M3-FIX` 切完后同序列跑，要求 0 条 `PlayerInfo.java:381` 栈；真机 A10 按裁定跳过。');
  L.push('- **发版（本次）**＝前置 `PHPGATE`＋`CRASH-M3`＋`CRASH-M3-FIX`＋AVD 全绿，**并排在 N2 收尾三件之后**（主人 2026-11-01 23:4x 令「N2 往前提、把大工程收尾」）；'
    + '内容 93 件 `api/**`＋2 件 `content/**`（N2 收尾若再动 `api/**`，以发版前 `git diff` 实算为准），必须带 OTA；'
    + '步骤 五检 → `ship-native-app --check` → `tenonrail-backup --all --keep 8` → 一次 `deploy:fast`；**出 APK 686/2.0.7 与 OTA 同发**（CRASH-M3-FIX 含 2 件 Java，Java 面不能靠 OTA；code＋name 同升、min_shell 上 686）。按主人 11-02 口径，**这一步＝内测发布**（内部与测试用户先装先用，不等于上线）；**转正式版本＝切 `stable`，由站长手动**，是另一件事、不并入本步。');
  L.push('');
  L.push('## 附一、已收口（新→旧）');
  L.push('');
  L.push(HEAD);
  L.push(SEP);
  done.forEach(function (i, n) { L.push(row(n + 1, i, byId)); });
  if (skip.length) {
    L.push('');
    L.push('## 附二、跳过（不计入未完成）');
    L.push('');
    L.push(HEAD);
    L.push(SEP);
    skip.forEach(function (i, n) { L.push(row(n + 1, i, byId)); });
  }
  L.push('');
  L.push('## 附三、停点（仍等主人/站长）');
  L.push('');
  L.push('线上数据库写、商店账号提交、DNS、支付、删数据、`stable` 切换。发版本身已预授权（守 APK→OSS→OTA＋五检＋备份）。');
  L.push('');
  return L.join('\n');
}

function check() {
  const q = load();
  const abs = path.join(ROOT, OUT_REL);
  const lines = [];
  if (!fs.existsSync(abs)) {
    return { ok: false, total: q.items.length, lines: ['清单件不存在：' + OUT_REL]} ;
  }
  const text = fs.readFileSync(abs, 'utf8');
  const rows = text.split('\n').filter(function (l) { return l.indexOf('| **') >= 0; });
  const drift = [];
  let checked = 0;
  q.items.forEach(function (i) {
    if (i.status === 'skipped') return;
    checked += 1;
    const hit = rows.filter(function (l) { return l.indexOf('**' + i.id + '**') >= 0; });
    if (!hit.length) { drift.push(i.id + '（清单缺行）'); return; }
    const want = label(i);
    if (hit[0].indexOf('**' + want + '**') < 0) drift.push(i.id + '（状态不一致：清单未写「' + want + '」，队列=' + i.status + '/' + (i.writer || '-') + '）');
  });
  if (drift.length) {
    lines.push('清单与队列漂移 ' + drift.length + ' 处：' + drift.slice(0, 6).join('；') + (drift.length > 6 ? '…' : '')
      + ' ⇒ 主窗跑 `node scripts/tenonrail-queue-checklist.cjs --write` 重刷');
  }
  return { ok: drift.length === 0, total: checked, lines: lines };
}

function main() {
  const args = process.argv.slice(2);
  if (args.indexOf('--write') >= 0) {
    const abs = path.join(ROOT, OUT_REL);
    const tmp = abs + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, build());
    fs.renameSync(tmp, abs);
    console.log('[OK] 已生成 ' + OUT_REL + '（' + load().items.length + ' 条队列）');
    return;
  }
  if (args.indexOf('--check') >= 0) {
    const r = check();
    if (!r.ok) { r.lines.forEach(function (l) { console.error('[FAIL] ' + l); }); process.exit(2); }
    console.log('[OK] 清单与队列一致（' + r.total + ' 条）');
    return;
  }
  console.log('用法: --write | --check');
}

if (require.main === module) main();
module.exports = { name: 'tenonrail-queue-checklist', build: build, check: check, OUT_REL: OUT_REL, ORDER: ORDER, toposort: toposort };
