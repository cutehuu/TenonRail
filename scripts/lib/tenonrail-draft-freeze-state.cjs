'use strict';

/**
 * 鲁班锁 · 冻结窗与凭据（写稿机勘误 A-2 / A-3，2026-11-20）
 *
 * 病：`--deliver` 凭据齐（planVer/head/slotsVersion）不等于对着当前冻结态；
 *     R1–R3 改稿后 plan-freeze.lock 的 sha256 已更新，slotsVersion 未必变，旧凭据仍绿会误导。
 * 法：有 plan-freeze.lock 时，交付门核「现稿 sha256＝锁内 sha256」且 slotsVersion 与锁一致（锁有记时）；
 *     凭据写入 freezeSha256/freezeLock，落刀 verify 拒「锁已更新而凭据仍旧」。
 *
 * 规格：`docs/鲁班锁-写稿机技术手册-2026-11-16.md` §3 `--deliver`（A-3）
 * 固定流程：`docs/鲁班锁-方案审后开刀固定流程-2026-10-29.md` 冻结哈希
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const WIP = path.join(ROOT, 'docs', 'wip');

function norm(rel) {
  return String(rel || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function isPlanFreezeLockRel(rel) {
  const n = norm(rel);
  return n.indexOf('docs/wip/') === 0 && /-plan-freeze\.lock$/i.test(n);
}

function planSha256(text) {
  return crypto.createHash('sha256')
    .update(String(text || '').replace(/\r\n/g, '\n'), 'utf8')
    .digest('hex');
}

/** 冻结锁单行 key=value（与固定流程产物同形）。 */
function parseFreezeLine(line) {
  const out = {};
  String(line || '').trim().split(/\s+/).forEach(function (tok) {
    const i = tok.indexOf('=');
    if (i > 0) out[tok.slice(0, i)] = tok.slice(i + 1);
  });
  return out;
}

function readPlanText(root, planRel) {
  const abs = path.isAbsolute(planRel) ? planRel : path.join(root, norm(planRel));
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch (e) {
    return null;
  }
}

/**
 * 找与本稿 plan= 一致的 plan-freeze.lock（优先精确路径匹配）。
 * @returns {Array<{file:string, parsed:object, line:string}>}
 */
function findFreezeLocksForPlan(root, planRel) {
  const want = norm(planRel);
  const base = path.basename(want);
  const wip = path.join(root, 'docs', 'wip');
  const exact = [];
  const loose = [];
  let names = [];
  try {
    names = fs.readdirSync(wip);
  } catch (e) {
    return [];
  }
  names.forEach(function (name) {
    if (!/-plan-freeze\.lock$/i.test(name)) return;
    const file = path.join(wip, name);
    let line = '';
    try {
      line = fs.readFileSync(file, 'utf8').split(/\r?\n/)[0] || '';
    } catch (e) {
      return;
    }
    const parsed = parseFreezeLine(line);
    const lp = norm(parsed.plan || '');
    if (!lp) return;
    const hit = { file: 'docs/wip/' + name, parsed: parsed, line: line };
    if (lp === want) exact.push(hit);
    else if (lp === base || path.basename(lp) === base) loose.push(hit);
  });
  return exact.length ? exact : loose;
}

/**
 * 读盘解析冻结上下文（供 deliverOne / verify 调用）。
 */
function isOpenedHead(text) {
  return /^状态：已开刀/m.test(String(text || '').slice(0, 4000));
}

/** 已冻结（plan-freeze.lock）且文首未开刀（§8 第二窗）。 */
function resolveWindow(root, planRel) {
  const ctx = resolveFreezeContext(root, planRel);
  const text = readPlanText(root, planRel);
  const opened = text != null && isOpenedHead(text);
  const frozenNotOpened = !!(ctx.lock && ctx.lock.sha256) && !opened;
  return Object.assign({}, ctx, { opened: opened, frozenNotOpened: frozenNotOpened });
}

function semanticFillAllowedInFreeze(win, opts) {
  if (!win || !win.frozenNotOpened) return true;
  return !!(opts && String(opts.claimsRel || '').trim());
}

/** --renew --write 写盘前：冻结窗须现稿 sha 与锁一致。 */
function preWriteFreezeAlign(win) {
  if (!win || !win.frozenNotOpened) return { ok: true, skipped: true };
  if (!win.lock || !win.lock.sha256) {
    return { ok: false, why: '已冻结未开刀但无 plan-freeze.lock，禁止写盘' };
  }
  if (win.planSha256 && win.planSha256 !== win.lock.sha256) {
    return {
      ok: false,
      why: '写盘前现稿 sha256 与 plan-freeze.lock 不一致，先对齐锁或恢复稿',
    };
  }
  return { ok: true, skipped: false };
}

function gitBlobHash(root, planRel) {
  const abs = path.isAbsolute(planRel) ? planRel : path.join(root || ROOT, norm(planRel));
  try {
    return String(cp.execFileSync('git', ['hash-object', abs], {
      cwd: root || ROOT, encoding: 'utf8',
    })).trim();
  } catch (e) {
    return '';
  }
}

function serializeFreezeLine(parsed) {
  const order = ['plan', 'version', 'sha256', 'blob', 'frozen', 'refrozen', 'gates', 'owner', 'note', 'slotsVersion'];
  const keys = order.filter(function (k) { return parsed[k]; });
  Object.keys(parsed).forEach(function (k) {
    if (keys.indexOf(k) < 0 && parsed[k]) keys.push(k);
  });
  return keys.map(function (k) { return k + '=' + parsed[k]; }).join(' ') + '\n';
}

/** 写盘后刷新既有 plan-freeze.lock（不新建）。 */
function refreshFreezeLock(root, planRel) {
  const r = root || ROOT;
  const win = resolveWindow(r, planRel);
  if (!win.lockFile) return { ok: false, why: '无 plan-freeze.lock，不自动建' };
  const text = readPlanText(r, planRel);
  if (text == null) return { ok: false, why: '稿读不到' };
  const sha = planSha256(text);
  const blob = gitBlobHash(r, planRel);
  const lockPath = path.join(r, win.lockFile.replace(/\//g, path.sep));
  let line = '';
  try {
    line = fs.readFileSync(lockPath, 'utf8').split(/\r?\n/)[0] || '';
  } catch (e) {
    return { ok: false, why: '锁读不到：' + e.message };
  }
  const parsed = parseFreezeLine(line);
  parsed.sha256 = sha;
  if (blob) parsed.blob = blob;
  const stamp = new Date();
  const off = -stamp.getTimezoneOffset();
  const sign = off >= 0 ? '+' : '-';
  const pad = function (n) { return (n < 10 ? '0' : '') + n; };
  const zh = pad(Math.floor(Math.abs(off) / 60));
  const zm = pad(Math.abs(off) % 60);
  parsed.refrozen = stamp.getFullYear() + '-' + pad(stamp.getMonth() + 1) + '-' + pad(stamp.getDate())
    + 'T' + pad(stamp.getHours()) + ':' + pad(stamp.getMinutes()) + ':' + pad(stamp.getSeconds())
    + sign + zh + ':' + zm;
  try {
    fs.writeFileSync(lockPath, serializeFreezeLine(parsed), 'utf8');
  } catch (e) {
    return { ok: false, why: '锁写不下：' + e.message };
  }
  return { ok: true, sha256: sha, blob: blob, lockFile: win.lockFile };
}

function resolveFreezeContext(root, planRel) {
  const r = root || ROOT;
  const plan = norm(planRel);
  const text = readPlanText(r, plan);
  const planSha = text != null ? planSha256(text) : '';
  const locks = findFreezeLocksForPlan(r, plan);
  const lock = locks[0] || null;
  return {
    plan: plan,
    planSha256: planSha,
    planReadable: text != null,
    lock: lock ? lock.parsed : null,
    lockFile: lock ? lock.file : '',
    locksN: locks.length,
  };
}

/**
 * 冻结凭据门（纯函数，自检喂假 ctx）。
 * @param {object} check --check 读数（含 slotsVersion）
 * @param {object} ctx resolveFreezeContext 或手造 { lock, planSha256, lockFile }
 */
function freezeCredentialGate(check, ctx) {
  const c = ctx || {};
  const lock = c.lock;
  if (!lock || !lock.sha256) {
    return { ok: true, skipped: true, reason: '' };
  }
  const lockSha = String(lock.sha256 || '').trim();
  const liveSha = String(c.planSha256 || '').trim();
  if (liveSha && lockSha && liveSha !== lockSha) {
    return {
      ok: false,
      skipped: false,
      reason: '现稿 sha256 与 plan-freeze.lock 不一致：先按固定流程更新冻结哈希或恢复稿到冻结态',
      exitHint: 3,
    };
  }
  const chkSlots = String((check && check.slotsVersion) || '').trim();
  const lockSlots = String(lock.slotsVersion || '').trim();
  if (lockSlots && chkSlots && lockSlots !== chkSlots) {
    return {
      ok: false,
      skipped: false,
      reason: '凭据对着旧冻结态：slotsVersion 与 plan-freeze.lock 不一致，先重跑 --check 重派生',
      exitHint: 3,
    };
  }
  return {
    ok: true,
    skipped: false,
    freezeSha256: lockSha,
    freezeLock: String(c.lockFile || '').trim(),
    freezeBlob: String(lock.blob || '').trim(),
    slotsVersionLock: lockSlots,
  };
}

function selfCheck() {
  const checks = [];
  const lines = [];
  function ck(name, ok, detail) {
    checks.push({ name: name, ok: !!ok, detail: detail || '' });
    lines.push((ok ? 'OK' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : ''));
  }
  const parsed = parseFreezeLine(
    'plan=docs/x.md version=1 sha256=abc blob=def frozen=2026 slotsVersion=sv1');
  ck('parseFreezeLine：plan/sha256/slotsVersion',
    parsed.plan === 'docs/x.md' && parsed.sha256 === 'abc' && parsed.slotsVersion === 'sv1', '');
  const chk = { slotsVersion: 'sv1' };
  ck('freezeCredentialGate：无锁放行',
    freezeCredentialGate(chk, { lock: null }).ok === true, '');
  ck('freezeCredentialGate：现稿与锁 sha 不一致拒',
    freezeCredentialGate(chk, { lock: { sha256: 'aaa' }, planSha256: 'bbb' }).ok === false, '');
  ck('freezeCredentialGate：slotsVersion 与锁不一致拒',
    freezeCredentialGate({ slotsVersion: 'sv2' },
      { lock: { sha256: 'x', slotsVersion: 'sv1' }, planSha256: 'x' }).ok === false, '');
  ck('freezeCredentialGate：对齐放行并出 freezeSha256',
    (function () {
      const r = freezeCredentialGate(chk, {
        lock: { sha256: 'same', blob: 'b1' },
        planSha256: 'same',
        lockFile: 'docs/wip/_t-plan-freeze.lock',
      });
      return r.ok && r.freezeSha256 === 'same' && r.freezeLock.indexOf('plan-freeze') > 0;
    })(), '');
  ck('planSha256：换行归一',
    planSha256('a\r\nb') === planSha256('a\nb'), '');
  let ctxHit = null;
  try {
    ctxHit = resolveFreezeContext(ROOT, 'docs/鲁班锁-内容取数有界缓存实施方案-2026-10-29.md');
  } catch (e) {
    ctxHit = { locksN: -1 };
  }
  ck('resolveFreezeContext：历史锁可读（locksN≥0）',
    ctxHit && typeof ctxHit.locksN === 'number' && ctxHit.locksN >= 0, '');
  ck('resolveWindow：有锁且未开刀 ⇒ frozenNotOpened',
    (function () {
      let dir = '';
      try {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-freeze-win-'));
        const wip = path.join(dir, 'docs', 'wip');
        fs.mkdirSync(wip, { recursive: true });
        const planRel = 'docs/wip/_selfcheck-frozen.md';
        const planAbs = path.join(dir, planRel.replace(/\//g, path.sep));
        const body = '状态：未开刀\n\n正文（自检夹具）\n';
        fs.writeFileSync(planAbs, body, 'utf8');
        const sha = planSha256(body);
        fs.writeFileSync(
          path.join(wip, '_selfcheck-frozen-plan-freeze.lock'),
          'plan=' + planRel + ' sha256=' + sha + ' frozen=2026-11-20\n',
          'utf8');
        const w = resolveWindow(dir, planRel);
        const wOpen = resolveWindow(dir, 'docs/x.md');
        return w.frozenNotOpened === true && w.opened === false
          && wOpen.frozenNotOpened === false;
      } finally {
        try { if (dir) fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 临时树 */ }
      }
    })(), '');
  ck('resolveWindow：已开刀 ⇒ frozenNotOpened 为假（即使有锁）',
    (function () {
      let dir = '';
      try {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-freeze-win-open-'));
        const wip = path.join(dir, 'docs', 'wip');
        fs.mkdirSync(wip, { recursive: true });
        const planRel = 'docs/wip/_selfcheck-opened.md';
        const planAbs = path.join(dir, planRel.replace(/\//g, path.sep));
        const body = '状态：已开刀\n\n正文\n';
        fs.writeFileSync(planAbs, body, 'utf8');
        const sha = planSha256(body);
        fs.writeFileSync(
          path.join(wip, '_selfcheck-opened-plan-freeze.lock'),
          'plan=' + planRel + ' sha256=' + sha + ' frozen=2026-11-20\n',
          'utf8');
        const w = resolveWindow(dir, planRel);
        return w.frozenNotOpened === false && w.opened === true;
      } finally {
        try { if (dir) fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 临时树 */ }
      }
    })(), '');
  ck('semanticFillAllowedInFreeze：无 --claims 不许语义填',
  !semanticFillAllowedInFreeze({ frozenNotOpened: true }, {})
    && semanticFillAllowedInFreeze({ frozenNotOpened: true }, { claimsRel: 'c.txt' }), '');
  ck('preWriteFreezeAlign：sha 不齐拒写',
    preWriteFreezeAlign({ frozenNotOpened: true, lock: { sha256: 'a' }, planSha256: 'b' }).ok === false, '');
  ck('isPlanFreezeLockRel：只认 docs/wip/*-plan-freeze.lock',
    isPlanFreezeLockRel('docs/wip/foo-plan-freeze.lock')
      && !isPlanFreezeLockRel('docs/wip/foo.lock')
      && !isPlanFreezeLockRel('docs/foo-plan-freeze.lock'), '');
  return {
    ok: checks.every(function (c) { return c.ok; }),
    checks: checks,
    lines: lines,
    isArtifact: false,
  };
}

module.exports = {
  ROOT: ROOT,
  WIP: WIP,
  norm: norm,
  isPlanFreezeLockRel: isPlanFreezeLockRel,
  planSha256: planSha256,
  parseFreezeLine: parseFreezeLine,
  findFreezeLocksForPlan: findFreezeLocksForPlan,
  resolveFreezeContext: resolveFreezeContext,
  resolveWindow: resolveWindow,
  isOpenedHead: isOpenedHead,
  semanticFillAllowedInFreeze: semanticFillAllowedInFreeze,
  preWriteFreezeAlign: preWriteFreezeAlign,
  refreshFreezeLock: refreshFreezeLock,
  freezeCredentialGate: freezeCredentialGate,
  selfCheck: selfCheck,
  isArtifact: false,
};