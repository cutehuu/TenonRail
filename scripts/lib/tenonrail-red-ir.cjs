'use strict';
/**
 * 鲁班锁 · 红单 IR（red IR，2026-12-06）
 *
 * 病：红单结构散在两台机器——进化机 signalsToReds 产出、triage 分类、signalText 取文本；
 *     修红机 redBlob 消费、拼标识。各自假设字段、各自拼串，没有一份「红单长什么样」的单一声明。
 *
 * 产生端正解：红单字段收拢到本件（RED_FIELDS/RED_ZONES），
 *   产出统一走 normalize()，校验统一走 validate()，
 *   两种读法统一走本件的 signalText()（分诊取文本）与 blob()（修红取标识）。
 */
const RED_ZONES = ['red', 'green', 'gray'];
const RED_FIELDS = ['zone', 'gate', 'step', 'message', 'why', 'causeSummary', 'causes', 'fingerprint', 'original', 'signal'];

function normalize(r) {
  const x = r || {};
  return {
    zone: RED_ZONES.indexOf(String(x.zone)) >= 0 ? String(x.zone) : 'gray',
    gate: String(x.gate || '?/?'),
    step: x.step == null ? '' : String(x.step),
    message: String(x.message || ''),
    why: String(x.why || ''),
    causeSummary: Array.isArray(x.causeSummary) ? x.causeSummary.slice() : [],
    causes: Array.isArray(x.causes) ? x.causes.slice() : [],
    fingerprint: String(x.fingerprint || ''),
    original: x.original || null,
    signal: typeof x.signal === 'string' ? x.signal : '',
  };
}

function validate(r) {
  const fails = [];
  const x = r || {};
  if (RED_ZONES.indexOf(String(x.zone)) < 0) fails.push('zone 非法：' + x.zone);
  if (!x.gate) fails.push('缺 gate');
  if (!x.message) fails.push('缺 message');
  if (x.causeSummary && !Array.isArray(x.causeSummary)) fails.push('causeSummary 须数组');
  if (x.causes && !Array.isArray(x.causes)) fails.push('causes 须数组');
  return fails;
}

/** 进化机口径：分诊取文本（causeSummary/causes/message/gate/signal 拼串）。 */
function signalText(r) {
  if (!r) return '';
  const parts = [];
  if (Array.isArray(r.causeSummary)) parts.push(r.causeSummary.join(' '));
  if (Array.isArray(r.causes)) parts.push(r.causes.map(function (c) { return (c.label || '') + ' ' + (c.text || ''); }).join(' '));
  if (r.message) parts.push(String(r.message));
  if (r.gate) parts.push(String(r.gate));
  if (r.signal && typeof r.signal === 'string') parts.push(r.signal);
  return parts.join(' ').trim();
}

/** 修红机口径：标识串（gate/step/message/why/causeSummary/causes）。 */
function blob(r) {
  const parts = [r && r.gate, r && r.step, r && r.message, r && r.why];
  ((r && r.causeSummary) || []).forEach(function (x) { parts.push(String(x)); });
  ((r && r.causes) || []).forEach(function (c) { parts.push(String(c.text || ''), String(c.label || '')); });
  return parts.filter(Boolean).join(' | ');
}

function selfCheck() {
  const t = [];
  function ck(n, ok) { t.push([n, !!ok]); }
  const r = normalize({ zone: 'red', gate: 'a/b', message: 'x', why: 'y' });
  ck('normalize 补默认', r.zone === 'red' && r.gate === 'a/b' && Array.isArray(r.causeSummary));
  ck('normalize 非法 zone 退 gray', normalize({ zone: 'nope' }).zone === 'gray');
  ck('validate 收合法红', validate(r).length === 0);
  ck('validate 拒缺 gate/message', validate({ zone: 'red' }).length >= 1);
  ck('signalText 取文本', signalText({ gate: 'a/b', message: 'x' }) === 'x a/b');
  ck('blob 成串', blob({ gate: 'a/b', message: 'x' }) === 'a/b | x');
  return { ok: t.every(function (x) { return x[1]; }), checks: t };
}

module.exports = { RED_ZONES: RED_ZONES, RED_FIELDS: RED_FIELDS, normalize: normalize, validate: validate, signalText: signalText, blob: blob, selfCheck: selfCheck };

if (require.main === module) {
  const r = selfCheck();
  r.checks.forEach(function (c) { console.log((c[1] ? '[OK] ' : '[FAIL] ') + c[0]); });
  console.log('[red-IR] ' + (r.ok ? '全绿' : '有红'));
  process.exit(r.ok ? 0 : 1);
}

/* 2026-12-08：补 --self-check 入口 —— 本件有 selfCheck 却一直没有 CLI，基线从不采它。 */
if (require.main === module && process.argv.indexOf('--self-check') >= 0) {
  let r;
  try { r = selfCheck(); }
  catch (e) { console.log('[FAIL] 自检抛错：' + String(e.message).slice(0, 160)); process.exit(1); }
  const ok = (r && typeof r === 'object') ? r.ok : r;
  if (r && Array.isArray(r.checks)) r.checks.forEach(function (c) { console.log((c.ok ? '[OK] ' : '[FAIL] ') + (c.name || c.n || '')); });
  console.log('[自检] ' + (ok ? '全绿' : '有红'));
  process.exit(ok ? 0 : 1);
}
