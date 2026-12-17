'use strict';
/**
 * 鲁班锁 · 红轮次决策（red-round IR，2026-12-06 主人令）
 *
 * 病：红→修→重发这套循环过去只有"捕获"，没有"第几轮、该不该再修、该用什么修法"的单一真相。
 * 主人拍板的规则（2026-12-06）：
 *   ① 最多 4 次发版；
 *   ② 第一次正常修；旧红复现 → 第二次论证后修（修法必须不同，且不能只动判据）；
 *   ③ 第三次起是"大修"：停下复盘、重新论证、再修；
 *   ④ 大修后仍红 → 停，等主人（附复盘单）；
 *   ⑤ 无法修复的故障（服务器崩/上传不可用/凭据失效/网络/磁盘等）→ 立刻停，不跑满 4 次；
 *   ⑥ 新红（旧红全部消失、只出现新红）→ 按正常修，不升级。
 *
 * 本件只做判断，不写盘、不发版、不修东西——副作用全在调用方。
 */

/* 红指纹：step|gate|归一化 message。**不含时间**，否则同一条红每轮都是"新"的。 */
function redKey(red) {
  const r = red || {};
  const step = String(r.step || '');
  const gate = String(r.gate || '?/?');
  const msg = String(r.message || (Array.isArray(r.causeSummary) ? r.causeSummary.join(' ') : ''))
    .replace(/\d{4}-\d{2}-\d{2}T[\d:.-]+Z?/g, '<ts>')  /* 抹掉时间戳 */
    .replace(/0x[0-9a-f]+/gi, '<hex>')
    .replace(/\b\d+\b/g, '<n>')                          /* 抹掉所有数字（行号/pid/字节数/计数） */
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  return step + '|' + gate + '|' + msg;
}

/* 不可修复故障：环境/基础设施/凭据/第三方。命中即停，不耗返工次数。 */
const UNFIXABLE = [
  { id: 'network', re: /ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|connect\s*timeout|网络不可达|连接超时|DNS/i },
  { id: 'auth', re: /\b401\b|\b403\b|Unauthorized|Forbidden|token\s*(?:has\s*)?(?:expired|invalid)|凭据.*(?:失效|过期|无效)|密钥.*(?:失效|过期|无效)/i },
  { id: 'server', re: /\b50[0234]\b|Service\s*Unavailable|Bad\s*Gateway|服务器.*(?:崩|宕|不可用|维护|故障)/i },
  { id: 'disk', re: /ENOSPC|No\s*space\s*left|磁盘.*(?:满|不足)/i },
  { id: 'oss', re: /\boss\b.*\b(?:40[34]|5\d\d)\b|bucket.*(?:不存在|无权限)/i },
  { id: 'quota', re: /quota|配额.*(?:超|满|不足)/i },
];

/**
 * 判定单条红是否"非修复能解决"。
 * @returns {{unfixable:boolean, kind?:string, why?:string}}
 */
function classifyUnfixable(red) {
  const text = [
    red && red.message,
    red && red.why,
    Array.isArray(red && red.causeSummary) ? red.causeSummary.join(' ') : '',
    Array.isArray(red && red.causes) ? red.causes.map(function (c) { return (c && (c.label || '') + ' ' + (c.text || '')); }).join(' ') : '',
  ].filter(Boolean).join(' ');
  for (const rule of UNFIXABLE) {
    if (rule.re.test(text)) return { unfixable: true, kind: rule.id, why: '命中不可修复故障类「' + rule.id + '」' };
  }
  return { unfixable: false };
}

/**
 * 决定下一轮做什么。
 * @param {object} input
 *   attempt    已完成的发版次数（1 表示刚跑完第 1 次）
 *   fixRound   已完成的修复轮次（0 表示还没修过）
 *   prevKeys   上一轮红指纹集合（数组）
 *   curKeys    本轮红指纹集合（数组）
 *   reds       本轮红对象（用来判不可修复）
 * @returns {{verdict:string, fixRound:number, why:string, recur:string[], fresh:string[], unfixable:object[]}}
 *   verdict ∈ 'stop-unfixable' | 'stop-exhausted' | 'fix-normal' | 'fix-argue' | 'fix-major'
 */
function decide(input) {
  const o = input || {};
  const attempt = Math.max(0, Number(o.attempt) || 0);
  const fixRound = Math.max(0, Number(o.fixRound) || 0);
  const prevKeys = Array.isArray(o.prevKeys) ? o.prevKeys : [];
  const curKeys = Array.isArray(o.curKeys) ? o.curKeys : [];
  const reds = Array.isArray(o.reds) ? o.reds : [];

  const recur = curKeys.filter(function (k) { return prevKeys.indexOf(k) >= 0; });
  const fresh = curKeys.filter(function (k) { return prevKeys.indexOf(k) < 0; });

  /* ⑤ 不可修复故障优先：先停，别浪费返工次数。 */
  const unfixable = reds.map(classifyUnfixable).filter(function (x) { return x.unfixable; });
  if (unfixable.length) {
    return { verdict: 'stop-unfixable', fixRound: fixRound,
      why: '不可修复故障 ' + unfixable.length + ' 处（' + unfixable.map(function (u) { return u.kind; }).join('、') + '），停止发版，等主人',
      recur: recur, fresh: fresh, unfixable: unfixable };
  }

  /* ① 次数上限：最多 4 次发版；④ 大修（fixRound=3）之后仍红 → 停。 */
  if (attempt >= 4) {
    return { verdict: 'stop-exhausted', fixRound: fixRound,
      why: '已用满 4 次发版（红 ' + curKeys.length + ' 处），停止发版，等主人复盘', recur: recur, fresh: fresh, unfixable: [] };
  }
  if (fixRound >= 3) {
    return { verdict: 'stop-exhausted', fixRound: fixRound,
      why: '大修后仍红（第 ' + attempt + ' 次发版，红 ' + curKeys.length + ' 处），停止发版，等主人复盘', recur: recur, fresh: fresh, unfixable: [] };
  }

  /* ⑥ 新红（旧红全部消失）：正常修，不升级。 */
  if (!recur.length) {
    return { verdict: 'fix-normal', fixRound: 1,
      why: prevKeys.length ? '旧红全部消失、出现新红 ' + fresh.length + ' 处 → 正常修' : '首轮红 ' + curKeys.length + ' 处 → 正常修',
      recur: recur, fresh: fresh, unfixable: [] };
  }

  /* ② 旧红复现：第一次 → 论证后修；第三次起 → 大修。 */
  if (fixRound <= 1) {
    return { verdict: 'fix-argue', fixRound: 2,
      why: '旧红复现 ' + recur.length + ' 处（新红 ' + fresh.length + ' 处）→ 论证后修：必须说清产生条件、上次为何没消掉、这次改产生端哪一处',
      recur: recur, fresh: fresh, unfixable: [] };
  }
  return { verdict: 'fix-major', fixRound: 3,
    why: '第二次修后旧红仍复现 ' + recur.length + ' 处 → 大修：停下复盘，逐条说明前两次修法各错在哪个假设上',
    recur: recur, fresh: fresh, unfixable: [] };
}

/**
 * 自检：把主人拍板的六条规则逐条验一遍（不碰磁盘）。
 */
function selfCheck() {
  const fails = [];
  const P = ['a|g1|boom'];
  const push = function (name, cond, got) { if (!cond) fails.push(name + '（实际 ' + JSON.stringify(got) + '）'); };

  let r = decide({ attempt: 1, fixRound: 0, prevKeys: [], curKeys: P.map(function (k) { return k; }), reds: [{ message: 'boom' }] });
  push('首轮 → 正常修', r.verdict === 'fix-normal', r.verdict);

  r = decide({ attempt: 2, fixRound: 1, prevKeys: P, curKeys: ['b|g2|new'], reds: [{ message: 'new' }] });
  push('新红 → 正常修不升级', r.verdict === 'fix-normal', r.verdict);

  r = decide({ attempt: 2, fixRound: 1, prevKeys: P, curKeys: P, reds: [{ message: 'boom' }] });
  push('旧红复现 → 论证后修', r.verdict === 'fix-argue' && r.fixRound === 2, r);

  r = decide({ attempt: 3, fixRound: 2, prevKeys: P, curKeys: P, reds: [{ message: 'boom' }] });
  push('第二次后仍复现 → 大修', r.verdict === 'fix-major' && r.fixRound === 3, r);

  r = decide({ attempt: 4, fixRound: 3, prevKeys: P, curKeys: P, reds: [{ message: 'boom' }] });
  push('大修后仍红 → 停', r.verdict === 'stop-exhausted', r.verdict);

  r = decide({ attempt: 2, fixRound: 1, prevKeys: P, curKeys: ['x|g|ECONNREFUSED'], reds: [{ message: 'connect ECONNREFUSED' }] });
  push('不可修复故障 → 立刻停', r.verdict === 'stop-unfixable', r.verdict);

  r = decide({ attempt: 1, fixRound: 0, prevKeys: [], curKeys: ['x|g|50 3'], reds: [{ message: '503 Service Unavailable' }] });
  push('服务器不可用 → 立刻停', r.verdict === 'stop-unfixable', r.verdict);

  const k1 = redKey({ step: 'qa_local', gate: 'a/b', message: 'line 42 pid 123456 at 2026-12-06T17:00:00Z' });
  const k2 = redKey({ step: 'qa_local', gate: 'a/b', message: 'line 99 pid 987654 at 2026-12-07T01:00:00Z' });
  push('指纹抹掉时间/行号/pid', k1 === k2, [k1, k2]);

  return { ok: fails.length === 0, fails: fails };
}

module.exports = { redKey, classifyUnfixable, decide, selfCheck, UNFIXABLE };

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
