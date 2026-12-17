'use strict';
/**
 * 判据：机器咬合表（2026-11-24 主人令「把其他机器的咬合都对上」）
 *
 * 咬合＝上游产出 → 下游接收。只写文档不算咬合：
 *   ① status=enforced 的行，enforcedBy 必须指向真实文件，且文件里能找到那条判断的关键片段；
 *   ② status=gap 的行必须写清缺什么（evidence 非空），不许空着混过去；
 *   ③ 每一行的 guard（判据件）必须存在——咬合本身要有回归；
 *   ④ 表里不许两行同 from/to（一处咬合只登记一次）；
 *   ⑤ 覆盖度：写稿→落刀、落刀→套件、套件→写稿、编排→落刀、发修→进化、发版→提交、写稿→套件 七条必须在册。
 */
const fs = require('fs');
const path = require('path');
/* 2026-11-24：探路子进程必须带净环境（ship-machine E7 的探路闸钉着） */
const PROBE_ENV = Object.assign({}, process.env, { TENONRAIL_SWEEP_OFF: '1', TENONRAIL_NO_WORK_REPORT: '1', TENONRAIL_NO_EVOLUTION: '1' });

const ROOT = path.join(__dirname, '..', '..');
const MANIFEST = path.join(ROOT, 'regression', 'manifests', 'machine-interlock.json');

/* 每条 enforced 行的「证据片段」：按 from→to 精确匹配（同一台上游咬合到不同下游，证据不同）
   必须在该行 enforcedBy 指定的文件里出现，否则咬合是假的。 */
const PROOF = {
  '写稿机→落刀机': /checkMove\(rel, 'open'\)|draft-delivered/,
  '落刀机→套件机': /ALLOWED\.opened|appliedOf/,
  '套件机→写稿机': /tested-red|derive/,
  '编排层→落刀机': /checkMove\(cell\.id, 'cut'\)|cell-not-ready/,
  '修红器→进化机': /CLASS_FIX|fix-exhausted/,
  '发版机→提交口': /cand\.map\(row => row\.path\)/,
  '写稿机→套件机': /snipOf|本刀已删该行|selfCheck/,
  /* 排障→写稿：产品根因直连写稿机正门（不经进化机），机器件拒交接 */
  '排障机→写稿机': /tenonrail-draft-machine\.cjs --ask|route: 'refuse'|根因定了下一拍才是写稿机/,
};

const REQUIRED_HANDOFFS = [
  '写稿机→落刀机', '落刀机→套件机', '套件机→写稿机', '编排层→落刀机',
  '修红器→进化机', '发版机→提交口', '写稿机→套件机',
];

function suite() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  let m = { rows: [] };
  try { m = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch (e) { m = { rows: [] }; }
  const rows = m.rows || [];

  /* ④ 无重复 */
  const seen = {};
  const dup = [];
  rows.forEach(function (r) {
    const k = r.from + '→' + r.to;
    if (seen[k]) dup.push(k);
    seen[k] = 1;
  });
  pass('④ 一处咬合只登记一次（无重复行）', dup.length === 0, dup.join(', '));

  /* ①②③ 逐行验 */
  const enforced = rows.filter(function (r) { return r.status === 'enforced'; });
  const gaps = rows.filter(function (r) { return r.status === 'gap'; });
  const badEnforced = enforced.filter(function (r) {
    const f = path.join(ROOT, String(r.enforcedBy || ''));
    if (!r.enforcedBy || !fs.existsSync(f)) return true;
    const src = (function () { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } })();
    const pat = PROOF[r.from + '\u2192' + r.to];
    return pat ? !pat.test(src) : src.length === 0;
  });
  pass('① enforced 行真能在下游代码里找到那条判断（不是写在表里就算）',
    enforced.length >= 7 && badEnforced.length === 0,
    badEnforced.length ? badEnforced.map(function (r) { return r.from + '→' + r.to; }).join(',') : enforced.length + ' 条全过');

  pass('② gap 行写清缺什么（不许空着）',
    gaps.every(function (r) { return String(r.evidence || '').length >= 20; }),
    gaps.length ? gaps.map(function (r) { return r.from + '→' + r.to; }).join(',') : '无 gap');

  const badGuard = enforced.filter(function (r) { return !r.guard || !fs.existsSync(path.join(ROOT, r.guard)); });
  pass('③ enforced 行都挂了判据件（咬合要能回归）', badGuard.length === 0,
    badGuard.map(function (r) { return r.from + '→' + r.to; }).join(',') || '全有');

  /* ⑤ 覆盖度 */
  const missing = REQUIRED_HANDOFFS.filter(function (k) { return !seen[k]; });
  pass('⑤ 七条关键咬合都在册', missing.length === 0, missing.join(', '));

  pass('⑤ gap 数量已知（当前 ' + gaps.length + ' 条，属未咬合，不假称对齐）', gaps.length <= 2,
    gaps.map(function (r) { return r.from + '→' + r.to; }).join(', '));

  /* L2 反锁（2026-11-24 还欠账）：咬合表两处**绝不允许**的写法——
     ① gap 行留空 evidence（空着混过去等于"假装对齐"）；
     ② enforced 行没有判据件（咬合不可回归）。 */
  const manSrc = fs.readFileSync(MANIFEST, 'utf8');
  pass('L2 gap 行不许留空 evidence', !/"status": "gap"[\s\S]{0,120}"evidence": ""[\s\S]{0,40}/.test(manSrc));
  pass('L2 enforced 行不许没有 guard', !/"status": "enforced"[\s\S]{0,200}"guard": ""[\s\S]{0,40}/.test(manSrc));

  /* 2026-12-01 主人令：解令牌必须主人口令，agent 不能自解。
     验产生端：ro-lock --unlock 只认 --master 口令，不认中控台令牌（agent 能自签⇒形同虚设）。 */
  const lockSrc = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-ro-lock.cjs'), 'utf8');
  /* 2026-12-01 主人令终版：彻底废除全局解锁——没有 --unlock，令牌/口令都不能解开。
     agent 永远没有全局解锁能力，只有 console 直写者逐件临时解锁(写后恢复)。 */
  pass('全局解锁已废除（无--unlock口子，agent不能自解）',
    lockSrc.indexOf('全局解锁已废除') > 0
    && lockSrc.indexOf('process.exit(7)') > 0
    && lockSrc.indexOf('gate.verify(tok)') < 0
    && lockSrc.indexOf('--master=') < 0);

  return { name: 'local/machine-interlock', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/machine-interlock', run: suite };
if (require.main === module) {
  const res = suite();
  res.lines.forEach(function (l) { console.log(l); });
  process.exit(res.ok ? 0 : 1);
}
