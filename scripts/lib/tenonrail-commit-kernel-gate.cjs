'use strict';
/**
 * 提交内核 · apply 前权威闸（堵裸 tenonrail-commit 旁路产品/稿）
 */
const LOCK_RE = /^docs\/wip\/.+?(gap3|check3)\.lock$/;

function checkKernelApply(files, env) {
  const e = env || process.env;
  const list = (files || []).map(function (f) {
    return String(f || '').replace(/\\/g, '/');
  }).filter(Boolean);

  const auth = String(e.TENONRAIL_COMMIT_AUTHORITY || '').trim();
  /* 2026-11-25（进化清单 A1）：env 不再是裸通行证。
     - 发版旁路必须 release-commit 同笔设的 authority=release-ship 陪跑；
     - heal-loop / edit-tail 的 allowDuringShip 仍经 seal-commit，带 FROM_SEAL=1 也算合法；
     - 裸 TENONRAIL_DEPLOY_COMMIT_DURING_SHIP=1（无任何权威）与任意 plan-* 前缀一律拒。 */
  /* 2026-11-25b（第四轮自查）：上一版仍留两个「一个 env 就绕过分桶」的洞——
     ① FROM_SEAL=1 但不带 authority（门面正常会填 seal-explicit，裸调不会）⇒ 产品件被放行；
     ② authority=release-ship 但不带 ship env ⇒ 产品件被放行。
     现在两个 env 必须成对出现；空 authority 不再当 explicit 默认。 */
  const PLAN_AUTH = { 'plan-cut': 1, 'plan-write': 1 };
  const SEAL_AUTH_OK = auth === 'seal-explicit' || !!PLAN_AUTH[auth];
  const SHIP_ENV = e.TENONRAIL_DEPLOY_COMMIT_DURING_SHIP === '1';
  if (SHIP_ENV) {
    if (auth === 'release-ship') return { ok: true, via: 'release-ship-env' };
    if (e.TENONRAIL_COMMIT_FROM_SEAL === '1' && SEAL_AUTH_OK) {
      return { ok: true, via: 'ship-env+seal:' + auth };
    }
    return {
      ok: false,
      status: 2,
      lines: ['[FAIL] 内核拒：ship env 须 authority=release-ship 经 release-commit 设置，或经 seal-commit 带 FROM_SEAL=1 + 明确 authority（当前 authority=' + (auth || '空') + '）'],
    };
  }
  if (e.TENONRAIL_COMMIT_FROM_SEAL === '1' && SEAL_AUTH_OK) {
    return { ok: true, via: 'seal-commit:' + auth };
  }
  if (auth === 'release-ship') {
    return {
      ok: false,
      status: 2,
      lines: ['[FAIL] 内核拒：release-ship 权威须 TENONRAIL_DEPLOY_COMMIT_DURING_SHIP=1 陪跑（仅 release-commit 同笔设置）'],
    };
  }
  if (auth === 'lock-seal') {
    const bad = list.filter(function (f) { return !LOCK_RE.test(f); });
    if (bad.length) {
      return { ok: false, status: 2, lines: ['[FAIL] lock-seal 权威：仅 gap3/check3 锁件', bad.join(', ')] };
    }
    return { ok: true, via: auth };
  }
  if (auth === 'listing-facts') {
    /* 2026-11-25b：原来只校验「单件且等于 ALLOW_FILE」，allow 指向产品件也放行——
       特权名是"成熟度文档"，就按文档口径校验，不能把 allow file 当任意文件通行证。 */
    const only = String(e.TENONRAIL_COMMIT_ALLOW_FILE || '').replace(/\\/g, '/');
    const bad = list.filter(function (f) { return only && f !== only; });
    const isFactDoc = /^docs\//.test(only) && /\.md$/i.test(only);
    if (!isFactDoc || !only || bad.length || list.length !== 1) {
      return {
        ok: false,
        status: 2,
        lines: ['[FAIL] listing-facts 权威：仅允许单件 docs/ 下 .md 成熟度文档 ' + (only || '(未设)')],
      };
    }
    return { ok: true, via: auth };
  }

  /* 2026-11-25（实测：内核把「没改的件」判 phantom 而拒，等于用「有没有改」冒充「能不能提交」）：
     内容与 HEAD 相同的件没有可提交内容，是 no-op，不构成绕过入库。先剔掉再判桶。 */
  let effective = list;
  try {
    const hyg = require('../tenonrail-git-hygiene.cjs');
    const cls = hyg.classifyPaths(list);
    const ph = {};
    (cls.phantom || []).forEach(function (f) { ph[f] = 1; });
    effective = list.filter(function (f) { return !ph[f]; });
  } catch (e) { effective = list; }
  if (!effective.length) {
    /* 全是无改动件：机器件是 no-op（放行）；但**产品/稿/交付面**即使没改也不许裸提交
       （点名产品件本身就是绕过入库的尝试，不能靠「恰好没改」洗白）。 */
    try {
      const bucketMod = require('./tenonrail-seal-bucket.cjs');
      const pathOnly = bucketMod.classifyPathsListed(list, { phantomSet: {}, realMap: {}, untrackedSet: {} });
      const blocked = pathOnly.filter(function (x) { return String(x.bucket).indexOf('block-') === 0 || x.bucket === 'product'; });
      if (blocked.length) {
        const lines = ['[FAIL] 内核拒：禁止裸 tenonrail-commit 提交非 auto 桶路径（须经 tenonrail-seal-commit / 发版收口 / 落刀交付）'];
        blocked.forEach(function (b) { lines.push('  - ' + b.path + ' → ' + b.bucket); });
        return { ok: false, status: 2, lines: lines };
      }
    } catch (e2) { /* 分类失败按原有逻辑 */ }
    return { ok: true, via: 'no-changes' };
  }
  const bucket = require('./tenonrail-seal-bucket.cjs');
  const g = bucket.validateExplicitPaths(effective);
  if (!g.ok) {
    const lines = ['[FAIL] 内核拒：禁止裸 tenonrail-commit 提交非 auto 桶路径（须经 tenonrail-seal-commit / 发版收口 / 落刀交付）'];
    g.blocked.forEach(function (b) { lines.push('  - ' + b.path + ' → ' + b.bucket); });
    return { ok: false, status: 2, lines: lines };
  }
  return { ok: true, via: 'auto-bucket' };
}

module.exports = {
  LOCK_RE: LOCK_RE,
  checkKernelApply: checkKernelApply,
};