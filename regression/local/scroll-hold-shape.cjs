'use strict';
/**
 * 滚动位存零分形夹具（刀 S）
 *
 * 判法：把 `content/js/tenonrailScrollHoldIo.js` 与 `content/js/tenonrailScrollHold.js` 两份**真实源码**
 * 依次灌进同一个 vm 沙箱（假 document 决定"该页的根在不在、可见吗、读回几"），
 * 只认 `TenonRailCrashLog.accept` 真收到的那一堆行——不等真机、不等上报。
 * 主人 2026-10-23：「上报不能实时，你先确保改对，手测只是最终验证」。
 *
 * 禁止串（逐字节留档，规范 §4.2-119D）：
 *   !/reason: 'stash-zero', tab: held.tab, rootN: rows.length, y0: 0, key: 'scroll-hold'
 *   !/'scroll.hold': ['stash-zero', 'stash-miss']
 *   !/把没存上当常态
 *   !/rows.length 当"读到了根"
 *   !/把 hidden 的块读来的 0 当在顶
 *   !/在顶之外又多记一条
 *   !/改 pin 的写回条件
 *   !/白名单不动当"没什么可验"
 *   !/把 hidden 的块读来的 0 当在顶
 *   !/rows.length 当读到了根
 *   !/在顶之外又多记一条
 *   !/改 pin 的写回条件
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const HOLD_REL = 'content/js/tenonrailScrollHold.js';
const IO_REL = 'content/js/tenonrailScrollHoldIo.js';
const OLD_ONE_SHAPE = "reason: 'stash-zero', tab: held.tab, rootN: rows.length, y0: 0, key: 'scroll-hold'";

function read(root, rel) {
  const abs = path.join(baseFor(root, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* 改前的码发不出新形时，取值必须读成"空行"而不是抛异常——否则套件红成崩溃，看不出是哪一格 */
function firstRow(st, reason) {
  const r = st.rows(reason);
  return r.length ? r[0] : { extra: {}, node: '' };
}

function mkEl(props) {
  const el = {
    scrollTop: 0,
    hidden: false,
    getAttribute: function () { return ''; },
    classList: {
      contains: function () { return false; },
      add: function () { }, remove: function () { }, toggle: function () { }
    },
    style: { removeProperty: function () { }, setProperty: function () { } }
  };
  const p = props || {};
  Object.keys(p).forEach(function (k) { el[k] = p[k]; });
  return el;
}

/* 场景：tab＝当前页签；home＝body 带 tenonrail-tab-home；ids／qs＝该页根在不在；
   hiddenProfile＝根在但整块 hidden；y＝各根读回的 scrollTop；docY／winY＝文档级兜底根读数 */
function scenario(sc) {
  const s = sc || {};
  const profile = s.noProfile ? null : mkEl({
    hidden: !!s.hiddenRoot,
    scrollTop: s.rootY || 0,
    id: 'panel-profile'
  });
  const discover = s.noDiscover ? null : mkEl({ scrollTop: s.rootY || 0, id: 'panel-discover' });
  const moments = s.noMoments ? null : mkEl({ scrollTop: s.rootY || 0, id: 'panel-moments' });
  const discoverScroll = s.discoverScroll ? mkEl({ scrollTop: s.rootY || 0 }) : null;
  const nav = s.tab === '' ? null : { getAttribute: function () { return s.tab; } };
  const body = mkEl({ scrollTop: s.docY || 0 });
  if (s.home) {
    body.classList.contains = function (c) { return c === 'tenonrail-tab-home'; };
  }
  const html = mkEl({ scrollTop: s.docY || 0 });
  const byId = { 'panel-profile': profile, 'panel-discover': discover, 'panel-moments': moments };
  const bySel = { '.bottom-nav-item.is-active': nav, '#panel-discover .catalog-page-scroll': discoverScroll };
  return {
    body: body, html: html, byId: byId, bySel: bySel,
    els: { profile: profile, discover: discover, moments: moments, scroll: discoverScroll }
  };
}

function boot(sc, holdSrc) {
  const root = repoRoot();
  const ioSrc = read(root, IO_REL);
  const hold = holdSrc || read(root, HOLD_REL);
  if (!ioSrc || !hold) return null;
  const S = scenario(sc);
  const st = { accepts: [], scrollTo: [], rafs: [] };
  const doc = {
    hidden: false,
    body: S.body,
    documentElement: S.html,
    scrollingElement: S.html,
    addEventListener: function () { },
    getElementById: function (id) { return Object.prototype.hasOwnProperty.call(S.byId, id) ? (S.byId[id] || null) : null; },
    querySelector: function (sel) { return Object.prototype.hasOwnProperty.call(S.bySel, sel) ? (S.bySel[sel] || null) : null; }
  };
  const g = {};
  g.document = doc;
  g.pageYOffset = sc && sc.winY ? sc.winY : 0;
  g.scrollTo = function (x, y) { st.scrollTo.push(y); };
  g.requestAnimationFrame = function (cb) { st.rafs.push(cb); };
  g.setTimeout = function () { return 0; };
  g.Date = Date;
  g.window = g;
  g.TenonRailCrashLog = {
    accept: function (node, extra) { st.accepts.push({ node: node, extra: extra || {} }); }
  };
  vm.createContext(g);
  vm.runInContext(ioSrc, g, { filename: IO_REL });
  vm.runInContext(hold, g, { filename: HOLD_REL });
  st.hold = g.SdyScrollHold;
  st.io = g.SdyScrollHoldIo;
  st.els = S.els;
  st.rows = function (reason) {
    return st.accepts.filter(function (a) { return !reason || a.extra.reason === reason; });
  };
  return st;
}

/* 反向夹具：把真源码里的"两形出口"改回旧单形（整段字符串手术，不改判据本身），
   用来证明这套用例真能咬住"合回一形"。 */
function mutateToOldShape(src) {
  const start = src.indexOf("        if (maxY > 0 || !tab) return;");
  const end = src.indexOf("    function pin() {");
  if (start < 0 || end < 0 || end <= start) return '';
  return src.slice(0, start)
    + "        if (maxY <= 0 && held.tab) {\n"
    + "            accept({ via: 'js', " + OLD_ONE_SHAPE + " });\n        }\n    }\n"
    + src.slice(end);
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function rowPass(name, cond) {
    if (cond) lines.push('[OK] ' + name); else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const good = boot({ tab: 'profile' });
  rowPass('该绿：沙箱能装起两份真模块', !!good && typeof good.hold.stash === 'function' && typeof good.io.pickRoots === 'function');
  good.hold.stash();
  rowPass('该绿：假 document 真被 pickRoots 读到（win 行必在列）',
    good.io.pickRoots().some(function (r) { return r.tag === 'win'; }));
  good.hold.stash();
  rowPass('该绿：同一场景两次 stash 各发一行（不靠缓存骗过用例）', good.rows().length === 2);
  const realMiss = boot({ tab: 'profile', noProfile: true });
  realMiss.hold.stash();
  rowPass('该红：真源码在根缺失时不再发 stash-zero',
    realMiss.rows('stash-zero').length === 0 && realMiss.rows('stash-miss').length === 1);
  const mutated = mutateToOldShape(read(repoRoot(), HOLD_REL));
  rowPass('该红：改回旧单形后这条用例必须能看到 stash-zero 复发', (function () {
    if (!mutated) return false;
    const m = boot({ tab: 'profile', noProfile: true }, mutated);
    m.hold.stash();
    return m.rows('stash-zero').length === 1 && m.rows('stash-miss').length === 0;
  })());
  return { ok: ok, lines: lines, count: lines.length };
}

async function run() {
  const root = repoRoot();
  const lines = [];
  let ok = true;
  function pass(msg, cond) {
    if (arguments.length >= 2 && !cond) { ok = false; lines.push('[FAIL] ' + msg + '（判据为假）'); return; }
    lines.push('[OK] ' + msg);
  }
  function fail(msg) { ok = false; lines.push('[FAIL] ' + msg); }

  const hold = read(root, HOLD_REL);
  const io = read(root, IO_REL);
  const repair = read(root, 'scripts/tenonrail-repair-table.cjs');
  const host = read(root, 'content/js/nativePlayerHost.js');
  const openClose = read(root, 'content/player-shell/tenonrailPlayerOpenClose.js');
  const closeChrome = read(root, 'content/js/nativePlayerCloseChrome.js');
  const restore = read(root, 'content/js/tenonrailScrollHoldRestore.js');
  const nodes = read(root, 'regression/local/accept-node-probes.json');

  /* ---- 静态面：分形与耦合钉 ---- */
  pass('兜底根名单只此一份（S-1）', hold.indexOf('var DOC_LEVEL_TAGS = { doc: 1, body: 1, win: 1 };') >= 0);
  pass('该页根过滤读 tag（S-1）', hold.indexOf('if (!DOC_LEVEL_TAGS[rows[i].tag]) out.push(rows[i]);') >= 0);
  pass('可见性过滤读 el.hidden（S-1）', hold.indexOf('if (!(rows[i].el && rows[i].el.hidden === true)) out.push(rows[i]);') >= 0);
  pass('只在存到 0 且页签已知时开判（S-1）', hold.indexOf('if (maxY > 0 || !tab) return;') >= 0);
  pass('在顶形带 why=at-top（活路标改动作）', /why: 'at-top'/.test(hold)
    && hold.indexOf("reason: 'stash-zero', tab: tab, rootN: rows.length, y0: 0,") >= 0);
  pass('没存上形独立 reason 与 mineN（S-1）', hold.indexOf("reason: 'stash-miss'") >= 0 && hold.indexOf('mineN: mine.length') >= 0);
  pass('没存上形分 no-root／all-hidden（S-1）', hold.indexOf("why: mine.length ? 'all-hidden' : 'no-root'") >= 0);
  pass('旧单形未回流（禁止把两种事实写成一条形）', !/reason: 'stash-zero', tab: held\.tab, rootN: rows\.length, y0: 0,/.test(hold));
  pass('首页早退字面未动（规范 §4.2-85 的闸面字面）',
    hold.indexOf("if (!api || api.tabName() === 'home') { held = null; return; }") >= 0);
  pass('写回条件与写回循环未改（只登记不改层）',
    hold.indexOf('for (i = 0; i < rows.length; i++) api.writeY(rows[i], rows[i].y);') >= 0
    && hold.indexOf("if (!api || !held || held.tab === 'home' || !held.rows || !held.rows.length) return false;") >= 0
    && !/if \(maxY <= 0 && held\.tab\) \{/.test(hold));
  pass('取根引擎仍只有 pickRoots 一处（S-1 未越界）', (io.match(/function pickRoots\(\) \{/g) || []).length === 1
    && io.indexOf('global.SdyScrollHoldIo = { tabName: tabName, pickRoots: pickRoots, readY: readY, writeY: writeY };') >= 0);
  pass('兜底三行仍在生成处（名单与源码不许漂）',
    io.indexOf("add(doc.scrollingElement || doc.documentElement, 'doc');") >= 0
    && io.indexOf('if (doc.body) add(doc.body, \'body\');') >= 0
    && io.indexOf("out.push({ el: null, tag: 'win', win: 1 });") >= 0);
  /* 防：!/'scroll.hold': ['stash-zero', 'stash-miss'] —— 把没存上当常态 */
  pass('维修单白名单仍只认在顶形（不是"不动当没验"）', repair.indexOf("  'scroll.hold': ['stash-zero'],") >= 0
    && !/'scroll\.hold': \['stash-zero', 'stash-miss'\]/.test(repair));
  pass('两个 stash 入口仍在（App枝与网页枝同判）',
    host.indexOf('global.SdyScrollHold.stash()') >= 0
    && openClose.indexOf('global.SdyScrollHold.stash()') >= 0);
  pass('写回三处入口未被本刀动过', closeChrome.indexOf('global.SdyScrollHold.pin()') >= 0
    && host.indexOf('global.SdyScrollHold.restore()') >= 0);
  pass('restore 的三条形仍在（本刀不碰那半截）',
    restore.indexOf("reason: 'flashed'") >= 0 && restore.indexOf("reason: 'ui-miss'") >= 0
    && restore.indexOf("reason: 'post-raf-zero'") >= 0);
  pass('探针节点仍在登记表（不新增节点）', /"probe": "scroll\.hold"/.test(nodes));

  /* ---- 行为面：真模块进沙箱 ---- */
  const at = boot({ tab: 'profile' });
  if (!at || !io) fail('两份真源码读不到：' + HOLD_REL + ' / ' + IO_REL);
  else {
    at.hold.stash();
    pass('① 该页根在、可见、读回 0 ⇒ 只发一行 stash-zero', at.rows().length === 1 && at.rows('stash-zero').length === 1);
    pass('① 那行带 root=profile 与 why=at-top', firstRow(at, 'stash-zero').extra.root === 'profile'
      && firstRow(at, 'stash-zero').extra.why === 'at-top');

    const miss = boot({ tab: 'profile', noProfile: true });
    miss.hold.stash();
    pass('② 该页根不在 DOM ⇒ 发 stash-miss，不发 stash-zero',
      miss.rows('stash-zero').length === 0 && miss.rows('stash-miss').length === 1);
    pass('② 失败行带 why=no-root 与 mineN=0', firstRow(miss, 'stash-miss').extra.why === 'no-root'
      && firstRow(miss, 'stash-miss').extra.mineN === 0);

    const hid = boot({ tab: 'profile', hiddenRoot: true });
    hid.hold.stash();
    pass('③ 根在但整块 hidden ⇒ stash-miss／all-hidden',
      hid.rows('stash-zero').length === 0 && hid.rows('stash-miss').length === 1
      && firstRow(hid, 'stash-miss').extra.why === 'all-hidden'
      && firstRow(hid, 'stash-miss').extra.mineN === 1);

    const deep = boot({ tab: 'profile', rootY: 300 });
    deep.hold.stash();
    pass('④ 读回 300 ⇒ 一条都不发（正常形态不进故障计数）', deep.rows().length === 0);

    const home = boot({ tab: 'profile', home: true });
    home.hold.stash();
    pass('⑤ 首页仍整块跳过，且不发行（改前语义）', home.rows().length === 0 && home.hold.pin() === false);

    const nonav = boot({ tab: '' });
    nonav.hold.stash();
    pass('⑥ 底栏无选中项（tab 空）⇒ 保持改前的静默', nonav.rows().length === 0);

    const disc = boot({ tab: 'discover', noDiscover: false, discoverScroll: true, rootY: 0 });
    disc.hold.stash();
    pass('⑦ 发现页内层滚条在 ⇒ 记在顶且 root 取到内层那块',
      disc.rows('stash-zero').length === 1 && firstRow(disc, 'stash-zero').extra.root === 'discover-scroll');

    const discOnly = boot({ tab: 'discover', discoverScroll: false });
    discOnly.hold.stash();
    pass('⑦ 只有外层面板也算读到根（不误报成没存上）',
      discOnly.rows('stash-zero').length === 1 && firstRow(discOnly, 'stash-zero').extra.root === 'discover');

    const mom = boot({ tab: 'moments', noMoments: true });
    mom.hold.stash();
    pass('⑧ 动态页面板没挂出来 ⇒ 同一形（no-root），不许写回 0 当在顶',
      mom.rows('stash-miss').length === 1 && firstRow(mom, 'stash-miss').extra.why === 'no-root');

    const unknown = boot({ tab: 'search' });
    unknown.hold.stash();
    pass('⑨ 无取根分支的页签 ⇒ stash-miss／no-root',
      unknown.rows('stash-miss').length === 1 && firstRow(unknown, 'stash-miss').extra.mineN === 0);

    /* 只登记不改层：没存上之后 pin() 仍按原 rows 逐条写回 */
    const back = boot({ tab: 'profile', noProfile: true });
    back.hold.stash();
    const before = back.scrollTo.length;
    const wroteBack = back.hold.pin();
    pass('⑩ 发过 stash-miss 后 pin() 仍照旧写回（本刀没挡写回）',
      wroteBack === true && back.scrollTo.length === before + 1 && back.scrollTo[before] === 0);

    const keepY = boot({ tab: 'profile', rootY: 300 });
    keepY.hold.stash();
    keepY.hold.pin();
    pass('⑪ 存到 300 的页签写回仍是 300（写回值一字未变）', keepY.els.profile.scrollTop === 300);

    const nodeShape = boot({ tab: 'profile', noProfile: true });
    nodeShape.hold.stash();
    pass('⑫ 两形共用一个节点 scroll.hold 与 key（不新开探针名）',
      firstRow(nodeShape, 'stash-miss').node === 'scroll.hold'
      && firstRow(nodeShape, 'stash-miss').extra.key === 'scroll-hold'
      && firstRow(nodeShape, 'stash-miss').extra.via === 'js');
  }

  const sc = selfCheck();
  sc.lines.forEach(function (l) { lines.push('    ' + l); });
  if (!sc.ok) fail('夹具自证不通过＝本套件是假的');
  else pass('夹具自证：真模块与反向手术都能跑（' + sc.count + ' 条）');
  /* 防：!/return { ok: true, lines: [] }; —— 判行为不判自身 */
  pass('夹具不许空跑（判行为）', sc.count >= 2 && selfCheck.toString().indexOf('该红') >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/scroll-hold-shape', run, selfCheck, boot, mutateToOldShape };
if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
    process.exit(r.ok ? 0 : 1);
  });
}
