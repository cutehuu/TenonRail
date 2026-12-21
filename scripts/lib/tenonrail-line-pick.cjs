'use strict';
/**
 * 鲁班锁 · 流水线共用选格（2026-11-16v）
 *
 * 为什么另住一件：
 *   两机原先各写一份 pick——落刀 `scripts/lib/tenonrail-knife-line.cjs` 只认 `knife`，
 *   写稿 `scripts/lib/tenonrail-draft-machine.cjs` 认 `{knife, evidence}`。**两份实现，各说各话**
 *   （与 `tenonrail-plan-preflight.cjs` 头部写过的病因同形）。今天三个 evidence 格全 `left`
 *   所以不显形；换一批刀就会出现「写稿机器说下一格是 P2-05，落刀机器说下一格是 P3-01」。
 *
 * 本件只做一件事：把「哪些 kind 可选」变成**调用方显式传的参数**，实现只有一份。
 *   落刀机器传 KNIFE_KINDS（它不落取证件），写稿机器传 DRAFT_KINDS（取证件也要稿）。
 *   流水线上由编排层（`scripts/tenonrail-line-orchestrator.cjs`）按 DRAFT_KINDS 统一选格，
 *   再把格 id 显式传给两机——**流水只有一处选格，两机不再各自猜**。
 *
 * 停点格（device／hold／stamp／out）永不被任何 kind 列表包含：
 *   这不是靠调用方记得，而是本件对 `kind` 做白名单——传进来不在白名单的 kind 一律不选。
 *
 * 纯函数：不读盘、不写盘、不 spawn、不 exit。
 */

/** 写稿机器可写的格：产品刀与取证件。 */
const DRAFT_KINDS = ['knife', 'evidence'];
/** 落刀机器可落的格：只有产品刀。取证件没有产品步，落刀机器碰它只会误判。 */
const KNIFE_KINDS = ['knife'];

/** 认得的 kind 全集。别的一律当停点格（device/hold/stamp/out/拼错）。 */
const KNOWN_KINDS = ['knife', 'evidence', 'device', 'hold', 'stamp', 'out'];

function kindList(allowKinds, fallback) {
  if (!Array.isArray(allowKinds) || !allowKinds.length) return fallback.slice();
  /* 调用方给的 kind 必须都在已知集里：拼错一个就整份不选，宁可空也不悄悄放宽。 */
  const bad = allowKinds.filter(function (k) { return KNOWN_KINDS.indexOf(k) < 0; });
  if (bad.length) return [];
  return allowKinds.slice();
}

/**
 * 选下一格。规则与两机原实现逐条相同：跳过 `pointer === 'left'`、跳过不在白名单的 kind。
 * @param cells 格位表 cells[]
 * @param allowKinds 可选 kind 白名单；缺省＝KNIFE_KINDS（最严）
 */
function pick(cells, allowKinds) {
  const allow = kindList(allowKinds, KNIFE_KINDS);
  const list = Array.isArray(cells) ? cells : [];
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (!c || typeof c !== 'object') continue;
    if (c.pointer === 'left') continue;
    if (allow.indexOf(c.kind) < 0) continue;
    return c;
  }
  return null;
}

/** 未 left 且不可选的格——打印用，证明「不是没格，是这些格不被选」。 */
function stops(cells, allowKinds) {
  const allow = kindList(allowKinds, KNIFE_KINDS);
  return (Array.isArray(cells) ? cells : []).filter(function (c) {
    return c && c.pointer !== 'left' && allow.indexOf(c.kind) < 0;
  }).map(function (c) { return c.id + '(' + c.kind + ')'; });
}

/** 显式钉格：编排层用它把「这一圈处理哪一格」钉死，不让两机各自 pick。 */
function byId(cells, id) {
  const want = String(id || '');
  if (!want) return null;
  const list = Array.isArray(cells) ? cells : [];
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].id === want) return list[i];
  }
  return null;
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
    if (!cond) ok = false;
  }
  const cells = [
    { id: 'd', kind: 'device', draft: 'd.md' },
    { id: 'k1', kind: 'knife', pointer: 'left', suite: 's' },
    { id: 'e1', kind: 'evidence', draft: 'e.md' },
    { id: 'k2', kind: 'knife', draft: 'p.md', suite: 's' }
  ];
  pass('落刀口径跳过 evidence', (pick(cells, KNIFE_KINDS) || {}).id === 'k2');
  pass('写稿口径先取 evidence', (pick(cells, DRAFT_KINDS) || {}).id === 'e1');
  pass('缺省口径＝最严（只认 knife）', (pick(cells) || {}).id === 'k2');
  pass('停点格永不被选', pick([{ id: 'x', kind: 'device' }, { id: 'y', kind: 'stamp' }], DRAFT_KINDS) === null);
  pass('拼错的 kind 整份不选，不放宽', pick(cells, ['knife', 'knfe']) === null);
  pass('stops 只列未 left 且不可选', stops(cells, KNIFE_KINDS).join(',') === 'd(device),e1(evidence)');
  pass('byId 钉格命中', (byId(cells, 'e1') || {}).id === 'e1');
  pass('byId 钉不存在的格返回 null', byId(cells, 'nope') === null);
  pass('空表不抛', pick(null, DRAFT_KINDS) === null);
  return { ok: ok, lines: lines };
}

module.exports = {
  DRAFT_KINDS: DRAFT_KINDS,
  SELECTABLE: DRAFT_KINDS,
  KNIFE_KINDS: KNIFE_KINDS,
  KNOWN_KINDS: KNOWN_KINDS,
  pick: pick,
  stops: stops,
  byId: byId,
  selfCheck: selfCheck
};
