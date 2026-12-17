'use strict';
/* 收藏 / 历史列表纯函数抽出（方案 docs/wip/_drafts/B-07-收藏纯函数抽出第一刀-2026-11-17.md）
   骨在 content/sync/userWorksPure.js：只算下一份列表，不碰 localStorage / DOM / window。
   皮在 content/js/tenonrailUserWorks.js：读写留下，算法转调骨。 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

/* 只给骨、不给 window 与 localStorage：能加载并跑出结果，才说明它真是纯的。 */
function loadBone(rel) {
  const sandbox = {};
  try {
    vm.runInNewContext(read(rel), sandbox, { filename: rel });
  } catch (e) {
    return null;
  }
  return sandbox.SdyUserWorksPure || null;
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }

  const boneRel = 'content/sync/userWorksPure.js';
  const skinRel = 'content/js/tenonrailUserWorks.js';
  const listRel = 'content/version-lists/js-07-sync-library.php';
  const bone = read(boneRel);
  const skin = read(skinRel);
  const list = read(listRel);

  /* 1 骨文件在盘且是不带 window / localStorage 的纯件 */
  pass('骨文件在', bone.length > 0);
  pass('!/ 骨不碰 localStorage', !/localStorage/.test(bone));
  pass('!/ 骨不碰 DOM（document / getElementById / querySelector）',
    !/document\.|getElementById|querySelector|innerHTML/.test(bone));
  pass('!/ 骨不取业务单例（不含 TENONRAIL_ / TenonRail / Sdy 前缀的读取）',
    !/global\.(?:TENONRAIL_|TenonRail|Sdy)[A-Za-z]*\s*&&/.test(bone) && !/global\.(?:TENONRAIL_|TenonRail|Sdy)[A-Za-z]*\./.test(bone));

  /* 2 皮文件旧读法归零 */
  /* 防：!/function rowId\(/ 行号归一不得在皮文件留第二份 */
  pass('!/ 皮不再自带 rowId', !/function rowId\(/.test(skin));
  /* 防：!/slice\(0, 100\)/ 四个截断点不得各写一份上限 */
  pass('!/ 皮不再写 100 截断', !/slice\(0, ?100\)/.test(skin));
  /* 防：!/data\.ids\.forEach/ 云端 id 去重循环不得留在皮文件 */
  pass('!/ 皮不再做云端 id 去重循环', !/data\.ids\.forEach/.test(skin));
  /* 防：!/var tomb = opts\.tombKind \? readTomb/ 墓碑表拼装不得留在皮文件 */
  pass('!/ 皮不再拼墓碑表', !/var tomb = opts\.tombKind \? readTomb/.test(skin));

  /* 3 四处转调逐字在 */
  pass('readTomb 转调骨', skin.indexOf('return pure.tombMap(readJsonList(tombStorageKey(kind)));') >= 0);
  pass('rememberFav 转调骨（会员口径 favCap）', skin.indexOf('pure.mergeFavList(readJsonList(favKey()), id, add, snap, favCap())') >= 0);
  pass('stageRead 转调骨', skin.indexOf('pure.pushRead(readJsonList(readKey()), row, pure.CAP)') >= 0);
  pass('finishRead 转调骨', skin.indexOf('pure.markReadDone(readJsonList(readKey()), clientKey, id)') >= 0);
  pass('patchRead 转调骨', skin.indexOf('pure.patchReadList(readJsonList(readKey()), clientKey, patch, pure.CAP)') >= 0);
  pass('syncByIds 两段都转调骨（applyFills 走传入 cap）',
    skin.indexOf('var plan = pure.planSync(data.ids, local, opts.tombKind ? readTomb(opts.tombKind) : {});') >= 0
    && skin.indexOf('pure.applyFills(plan, items, opts.cap != null ? opts.cap : pure.CAP)') >= 0);

  /* 4 清单顺序：骨在皮之前 */
  const iBone = list.indexOf("'sync/userWorksPure.js',");
  const iSkin = list.indexOf("'js/tenonrailUserWorks.js',");
  pass('js-07 已登记骨', iBone >= 0);
  pass('骨在皮之前加载', iBone >= 0 && iSkin > iBone);

  /* 5 行为：骨单独跑（沙箱里没有 window / localStorage） */
  const api = loadBone(boneRel);
  pass('骨可独立加载（无 window 也能跑）', !!api);
  const A = api || {};

  const merged = typeof A.mergeFavList === 'function'
    ? A.mergeFavList([{ id: 1, title: 'A' }, { id: 2, title: 'B' }], 2, true, { title: 'B新' }, 100)
    : null;
  pass('A-1 同 id 先剔掉再放最前', Array.isArray(merged) && merged.length === 2
    && merged[0].id === 2 && merged[0].title === 'B新' && merged[1].id === 1);
  const removed = typeof A.mergeFavList === 'function'
    ? A.mergeFavList([{ id: 1, title: 'A' }, { id: 2, title: 'B' }], 1, false, null, 100)
    : null;
  pass('A-2 取消收藏只剔不插', Array.isArray(removed) && removed.length === 1 && removed[0].id === 2);
  const capped = typeof A.mergeFavList === 'function'
    ? A.mergeFavList(new Array(120).fill(0).map(function (x, i) { return { id: i + 1 }; }), 999, true, null, A.CAP)
    : null;
  pass('A-3 上限由 CAP 一处给定（100）', A.CAP === 100 && Array.isArray(capped) && capped.length === 100 && capped[0].id === 999);

  const tomb = typeof A.tombMap === 'function' ? A.tombMap(['3', 0, 'x', 5]) : null;
  pass('A-4 墓碑表只收可解析的正 id', !!tomb && tomb['3'] === 1 && tomb['5'] === 1 && !tomb['0'] && !tomb['x']);

  const plan = typeof A.planSync === 'function'
    ? A.planSync(
      [{ id: 1, updated_at: 'a1' }, { id: 2, updated_at: 'b2' }, { id: 3, updated_at: 'c3' }, { id: 2, updated_at: 'b2' }],
      [{ id: 1, title: 'A本机', updated_at: 'a1' }, { id: 2, title: '', updated_at: 'old' }, { id: 9, title: '本机多' }, { id: 0, pending: 1 }],
      { 3: 1 }
    )
    : null;
  pass('A-5 云端顺序去重', !!plan && JSON.stringify(plan.order) === JSON.stringify([1, 2, 3]));
  pass('A-6 缺标题/时间戳变了才算要补', !!plan && JSON.stringify(plan.missing) === JSON.stringify([2]));
  pass('A-7 墓碑里的进删除队列、不进补齐', !!plan && JSON.stringify(plan.dropIds) === JSON.stringify([3]));
  pass('A-8 本机多出来的进备份队列（不含墓碑）', !!plan && JSON.stringify(plan.extraLocal) === JSON.stringify([9]));
  pass('A-9 没 id 的待传单独拎出', !!plan && plan.pending.length === 1 && plan.pending[0].pending === 1);

  const done = typeof A.applyFills === 'function' && plan
    ? A.applyFills(plan, [{ id: 2, title: 'B云' }], 100)
    : null;
  pass('A-10 云端顺序在前、本机多的在后（本机多的仍在本地列表里，等云端回写）',
    !!done && JSON.stringify(done.next.map(function (x) { return x.id; })) === JSON.stringify([1, 2, 9]));
  pass('A-11 待传排最前且不受截断影响',
    !!done && done.kept.length === 4 && done.kept[0].id === 0 && done.list.length === 4);
  const emptyPlan = typeof A.planSync === 'function' ? A.planSync([], [], {}) : null;
  const emptyDone = typeof A.applyFills === 'function' && emptyPlan ? A.applyFills(emptyPlan, [], 100) : null;
  pass('A-12 云端空且本机空时 next 为空（keepLocalOnEmpty 判据靠它）',
    !!emptyDone && emptyDone.next.length === 0);

  const readPushed = typeof A.pushRead === 'function'
    ? A.pushRead(new Array(100).fill(0).map(function (x, i) { return { id: i + 1 }; }), { id: 999 }, A.CAP)
    : null;
  pass('A-13 历史新记录插最前并截到 CAP', Array.isArray(readPushed) && readPushed.length === 100 && readPushed[0].id === 999);
  const readDone = typeof A.markReadDone === 'function'
    ? A.markReadDone([{ clientKey: 'c1', pending: 1, wavPath: '/x.wav', title: '读1' }, { clientKey: 'c2', pending: 1 }], 'c1', 77)
    : null;
  pass('A-14 拿到云端 id 后补 id/清 pending/去 wavPath，别条不动',
    Array.isArray(readDone) && readDone[0].id === 77 && readDone[0].take_id === 77 && readDone[0].pending === 0
    && !('wavPath' in readDone[0]) && readDone[0].title === '读1' && readDone[1].pending === 1 && readDone[1].id === undefined);
  const patchedHit = typeof A.patchReadList === 'function'
    ? A.patchReadList([{ clientKey: 'c2', pending: 1, a: 'keep' }], 'c2', { pending: 0 }, A.CAP)
    : null;
  pass('A-15 命中就按 patch 改、别的字段留', Array.isArray(patchedHit) && patchedHit.length === 1
    && patchedHit[0].pending === 0 && patchedHit[0].a === 'keep');
  const patchedMiss = typeof A.patchReadList === 'function'
    ? A.patchReadList([{ clientKey: 'c2', pending: 1 }], 'c9', { title: '补插' }, A.CAP)
    : null;
  pass('A-16 一条都没命中就插一条待传', Array.isArray(patchedMiss) && patchedMiss.length === 2
    && patchedMiss[0].clientKey === 'c9' && patchedMiss[0].pending === 1 && patchedMiss[0].title === '补插');

  /* 6 皮文件必须按骨给的顺序用，不许自己再算一遍 */
  const skinSync = skin.slice(skin.indexOf('function syncByIds'), skin.indexOf('function snapshotWork'));
  pass('!/ 皮不再自算 next 顺序', skinSync.indexOf('var next = [];') < 0);
  pass('!/ 皮不再自算 missing', skinSync.indexOf('var missing = [];') < 0);
  pass('皮把骨给的 next 用于 early-return 判断', skinSync.indexOf('!done.next.length') >= 0);

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/user-works-pure', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
