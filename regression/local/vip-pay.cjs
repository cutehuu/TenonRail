'use strict';
/**
 * vip-pay · 域内独立套件（Q2 第 6 个新写的）
 *
 * 为什么这个域能测深：本域 6 个 js 里，`tenonrailVipGate.js`（121 行）**DOM 操作为 0**，
 * 全是「谁能听 / 谁能缓存 / 谁能下载 / 等级怎么画」的判断逻辑——正好是付费闸的核心。
 * 重 DOM 的那几个件（`vipIntroModule` 12、`tenonrailVipPay` 13）本轮不做深测，只由本套件的
 * 门面断言兜底（见末尾两条）。
 *
 * 六条业务契约（都是真调函数，不是锁源码文本）：
 *   ① 免费作品一律放行——不能因为「没登录」把免费内容也判死。
 *   ② **普通会员不许听 VIP 作品**。这是收费边界本身：白名单只有 5 个等级，
 *      `会员` 不在其中（`会员` 是普通会员，能缓存不能听 VIP）。
 *   ③ **能缓存 ≠ 能下载**。缓存（软件内）给到高级会员，下载（到本机）只给永久 VIP；
 *      放宽一条就等于把付费墙拆了。
 *   ④ `高级会员 + is_vip === false`（降级残留）必须挡住缓存；但 `is_vip` 缺省时**不许**误挡。
 *   ⑤ 拒绝要留痕：`denyPlay` 必须上报 + 提示 + 返回 false，且上报 key 带 workId（可归因）。
 *   ⑥ 免费频道不许暴露付费身份：`高级会员`/`永久VIP` 在免费频道都画成「会员」+ `level-vip`。
 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

const GATE = 'content/js/tenonrailVipGate.js';

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel), rel);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function loadGate() {
  const abs = path.join(repoRoot(), GATE);
  delete require.cache[require.resolve(abs)];
  delete globalThis.SdyVipGate;
  require(abs);
  return globalThis.SdyVipGate;
}

/* 造一个 attach 上下文：等级由 currentUser 决定，toast/上报都记下来 */
function makeCtx(user) {
  const rec = { toasts: [], denies: [] };
  const gate = loadGate();
  rec.api = gate.attach({
    currentUser: function () { return user; },
    toast: function (m) { rec.toasts.push(m); },
    reportAccessDeny: function (kind, extra) { rec.denies.push({ kind: kind, extra: extra }); },
  });
  return rec;
}

const VIP_WORK = { id: 9001, vip: true };
const FREE_WORK = { id: 9002, vip: false };

async function run() {
  const lines = [];
  const fails = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) { lines.push('[OK] ' + name); return; }
    ok = false;
    lines.push('[FAIL] ' + name);
    fails.push(name);
  }

  const src = read(GATE);

  /* ── ⓪ 域在册 ───────────────────────────────────────────── */
  const map = JSON.parse(read('regression/domains/path-map.json') || '{}');
  const d = (map.domains || []).filter(function (x) { return x.id === 'vip-pay'; })[0];
  const paths = (d && d.paths) || [];
  pass('域 vip-pay 在册', !!d);
  pass('paths 覆盖 tenonrailVipGate.js（本套件被测的支付判断件）', paths.indexOf(GATE) >= 0);

  const gate = loadGate();
  pass('零件可加载且暴露 attach', typeof gate.attach === 'function');
  pass('attach 返回 9 个 API（对外面）', (function () {
    const api = makeCtx(null).api;
    return ['allowPlay', 'denyPlay', 'canPlayVipWork', 'canCacheAudio', 'canDownloadAudio',
      'foreverDownloadToast', 'cacheDenyToast', 'listingLevelPaint', 'listingLevelPaintFree']
      .every(function (k) { return typeof api[k] === 'function'; });
  })());

  /* ── ① 免费作品：不登录也必须放行 ─────────────────────────── */
  const anon = makeCtx(null).api;
  pass('免费作品未登录也放行（不能把免费内容判死）', anon.allowPlay(FREE_WORK) === true);
  pass('空作品对象放行（上游未就绪时不许炸/不许误拦）', anon.allowPlay(null) === true);

  /* ── ② 收费边界：普通会员不许听 VIP ──────────────────────── */
  const member = makeCtx({ logged_in: true, level: '会员' }).api;
  pass('普通会员不许听 VIP 作品（收费边界本身）', member.canPlayVipWork(VIP_WORK) === false);
  pass('高级会员可以听 VIP 作品', makeCtx({ logged_in: true, level: '高级会员' }).api.canPlayVipWork(VIP_WORK) === true);
  pass('永久VIP 可以听 VIP 作品', makeCtx({ logged_in: true, level: '永久VIP' }).api.canPlayVipWork(VIP_WORK) === true);
  pass('未登录不许听 VIP 作品', anon.canPlayVipWork(VIP_WORK) === false);

  /* ── ③ 能缓存 ≠ 能下载 ───────────────────────────────────── */
  const senior = makeCtx({ logged_in: true, level: '高级会员' }).api;
  const forever = makeCtx({ logged_in: true, level: '永久VIP' }).api;
  pass('高级会员能缓存（软件内）', senior.canCacheAudio() === true);
  pass('高级会员不能下载到本机（下载只给永久）', senior.canDownloadAudio() === false);
  pass('永久VIP 能下载到本机', forever.canDownloadAudio() === true);
  pass('未登录既不能缓存也不能下载',
    anon.canCacheAudio() === false && anon.canDownloadAudio() === false);

  /* ── ④ 降级残留要挡，但 is_vip 缺省不许误挡 ──────────────── */
  const downgraded = makeCtx({ logged_in: true, level: '高级会员', is_vip: false }).api;
  pass('高级会员 + is_vip=false（降级残留）不许缓存', downgraded.canCacheAudio() === false);
  const legacy = makeCtx({ logged_in: true, level: '高级会员' }).api;   // is_vip 缺省
  pass('is_vip 缺省时不许误挡（老数据没有这个字段）', legacy.canCacheAudio() === true);
  const byUserLevel = makeCtx({ logged_in: true, user_level: '永久VIP' }).api;
  pass('user_level 字段也认（兼容旧快照）', byUserLevel.canCacheAudio() === true);

  /* ── ⑤ 拒绝必须留痕、可归因、返回 false ─────────────────── */
  const denyCtx = makeCtx({ logged_in: true, level: '会员' });
  const ret = denyCtx.api.denyPlay(VIP_WORK);
  pass('denyPlay 返回 false（调用方据此中断播放）', ret === false);
  pass('denyPlay 必须上报（不报就无法知道被拦了多少次）',
    denyCtx.denies.length === 1 && denyCtx.denies[0].kind === 'vip-work');
  pass('denyPlay 上报的 key 带 workId（可按作品归因）',
    /deny-vip-9001/.test(String(denyCtx.denies[0].extra && denyCtx.denies[0].extra.key)));
  pass('denyPlay 必须给用户提示（不能静默失败）', denyCtx.toasts.length === 1);
  const denyEmpty = makeCtx(null);
  denyEmpty.api.denyPlay(null);
  pass('denyPlay 空作品时 key 是 deny-vip-（不许出现 undefined）',
    String(denyEmpty.denies[0].extra.key) === 'deny-vip-');

  /* ── ⑥ 免费频道不许暴露付费身份 ─────────────────────────── */
  const freeSenior = gate.listingLevelPaintFree('高级会员');
  const freeForever = gate.listingLevelPaintFree('永久VIP');
  pass('免费频道：高级会员画成「会员」+ level-vip（不暴露付费档位）',
    freeSenior.text === '会员' && freeSenior.cls === 'level-vip');
  pass('免费频道：永久VIP 也画成「会员」+ level-vip（不暴露永久身份）',
    freeForever.text === '会员' && freeForever.cls === 'level-vip');
  const paidForever = gate.listingLevelPaint('永久VIP');
  pass('付费频道：永久VIP 才区分出 level-permanent-vip', paidForever.cls === 'level-permanent-vip');
  pass('免费频道：未知等级回落「会员」，不原样吐出输入',
    gate.listingLevelPaintFree('游客').text === '会员');
  pass('等级徽章写入节点：className 前缀 user-level',
    (function () {
      const node = { textContent: '', className: '' };
      gate.applyUserLevelBadge(node, '站长');
      return node.textContent === '站长' && node.className === 'user-level level-owner';
    })());
  pass('等级徽章：node 为空时不炸', (function () {
    try { gate.applyUserLevelBadge(null, '站长'); return true; } catch (e) { return false; }
  })());

  /* ── ⑦ 禁形（纯 ASCII，必须以 !/…/.test() 起手）─────────────
     注：产品里等级名是中文，禁形正则**不能带中文**（isRealProductForbid 见 CJK 即判假），
     所以两条禁形都锚 ASCII 标记。 */
  pass('禁形：免费频道绘制不得输出 level-permanent-vip（付费身份不许泄露到免费态）',
    !/function listingLevelPaintFree[\s\S]{0,900}?level-permanent-vip/.test(src));
  /* ⚠ 禁形正则不能只是裸标识符：isRealProductForbid 见「纯 A-Za-z0-9_ 且 <16 字符」即判假禁形
     （`!/localStorage/.test` 会被判假、below2 跟着红）。必须带转义或结构。 */
  pass('禁形：本闸不得读 localStorage 判等级（付费墙不许信本地可改的数据）',
    !/localStorage\s*\.\s*(getItem|setItem|removeItem)/.test(src));

  return { ok: ok, lines: lines, fails: fails };
}

module.exports = { name: 'local/vip-pay', run: run };

if (require.main === module) {
  run().then(function (r) {
    r.lines.forEach(function (x) { console.log(x); });
    process.exit(r.ok ? 0 : 1);
  });
}
