'use strict';

/**
 * 发版套件选择（2026-11-11 域收窄「有牙」改造）
 *
 * 旧行为：reads 命中 OR domains 命中，任一即跑；而域标签普遍一挂 10–14 个域，
 *   于是 changed=102 时选出 419/450（93%）——收窄名义存在、实际等于全量。
 *
 * 新行为（三段，越往后越粗，粗段只用来兜住「reads 管不到的文件」）：
 *   1. `always:true` ⇒ 恒跑（32 条，不动）；
 *   2. 有 `reads` ⇒ **只认文件级命中**（精确；命中后把该文件标记为「已覆盖」）；
 *      没有 `reads` ⇒ 退回按域命中（粗，且不标记覆盖）；
 *   3. 前两段都没覆盖到的改动文件＝孤儿文件：只对孤儿文件启用域兜底，
 *      把它们所在域上的套件补进来，并在报告里逐个点名。
 *
 * 为什么这样不会漏：一条改动文件只要被某个套件的 reads 命中，它就是「已覆盖」，
 * 不再激起域兜底；没被任何 reads 命中的文件一定走域兜底（等于老行为）。
 * 精度来自 reads，安全来自孤儿兜底。
 */
const { domainsFor } = require('../../scripts/lib/tenonrail-qa-path-map.cjs');

function selectShipSuites(suites, changedRels, map, reportOut) {
  function normRel(rel) {
    return String(rel || '').replace(/\\/g, '/').replace(/^\.\//, '');
  }
  const list = Array.isArray(suites) ? suites : [];
  const changed = [];
  (changedRels || []).forEach(function (rel) {
    const n = normRel(rel);
    if (n && changed.indexOf(n) < 0) changed.push(n);
  });
  if (!changed.length) {
    if (reportOut) {
      reportOut.total = list.length;
      reportOut.selected = list.length;
      reportOut.reason = 'no-changed';
      reportOut.orphans = [];
      reportOut.readHits = 0;
      reportOut.domainHits = 0;
      reportOut.orphanHits = 0;
    }
    return list.slice();
  }

  const domOf = {};
  changed.forEach(function (rel) {
    domOf[rel] = domainsFor(rel, map || { domains: [] });
  });

  const covered = {};
  const selected = [];
  let readHits = 0;
  let domainHits = 0;

  function take(s) {
    if (selected.indexOf(s) >= 0) return;
    selected.push(s);
  }

  list.forEach(function (s) {
    if (!s) return;
    if (s.always === true) { take(s); return; }
    const name = String(s.name || '');
    const own = /^(?:local|locks)\//.test(name) ? 'regression/' + name + '.cjs'
      : 'regression/local/' + name + '.cjs';
    if (changed.includes(own)) { take(s); covered[own] = 1; }
    const reads = (s.reads || []).map(normRel);
    const domains = s.domains || [];
    if (!reads.length && !domains.length) { take(s); return; }
    if (reads.length) {
      let hit = false;
      reads.forEach(function (r) {
        changed.forEach(function (rel) {
          if (rel === r || (r.endsWith('/') && rel.startsWith(r))) { hit = true; covered[rel] = 1; }
        });
      });
      if (hit) { take(s); readHits += 1; }
      return;
    }
    const hitD = domains.some(function (d) {
      return changed.some(function (rel) { return domOf[rel].indexOf(d) >= 0; });
    });
    if (hitD) { take(s); domainHits += 1; }
  });

  /* 孤儿文件：没有任何 reads 认领 ⇒ 按域兜底（老行为覆盖这一段） */
  const orphans = changed.filter(function (rel) { return !covered[rel]; });
  const orphanDomains = {};
  orphans.forEach(function (rel) {
    domOf[rel].forEach(function (d) { orphanDomains[d] = 1; });
  });
  let orphanHits = 0;
  if (orphans.length) {
    list.forEach(function (s) {
      if (!s || s.always === true) return;
      const domains = s.domains || [];
      if (!domains.length) return;
      if (domains.some(function (d) { return orphanDomains[d]; })) {
        const before = selected.length;
        take(s);
        if (selected.length > before) orphanHits += 1;
      }
    });
  }

  /* 离开全量：改动全部落在 claim 套件的围墙（content/）内时，只跑地板 + 本块认领。
     地板 = always:true + 无 reads 无 domains。邻居只因 reads 撞上围墙的不跑。
     混改（有围墙外文件）走上面的旧行为。不改发版闸、不改 cleanFresh。 */
  const claimedWall = [];
  list.forEach(function (s) {
    if (!s || s.claim !== true) return;
    (s.reads || []).forEach(function (r) {
      const n = normRel(r);
      if (n.indexOf('content/') === 0 && claimedWall.indexOf(n) < 0) claimedWall.push(n);
    });
  });
  const allClaimed = changed.length > 0 && claimedWall.length > 0
    && changed.every(function (f) { return claimedWall.indexOf(f) >= 0; });
  let claimExclusive = false;
  if (allClaimed) {
    const kept = [];
    selected.forEach(function (s) {
      if (!s) return;
      if (s.always === true) { kept.push(s); return; }
      if (s.claim === true) { kept.push(s); return; }
      const rs = s.reads || [];
      const ds = s.domains || [];
      if (!rs.length && !ds.length) { kept.push(s); return; }
    });
    selected.length = 0;
    kept.forEach(function (s) { selected.push(s); });
    claimExclusive = true;
  }

  if (reportOut) {
    reportOut.total = list.length;
    reportOut.selected = selected.length;
    reportOut.orphans = orphans;
    reportOut.readHits = readHits;
    reportOut.domainHits = domainHits;
    reportOut.orphanHits = orphanHits;
    reportOut.covered = Object.keys(covered).length;
    reportOut.claimExclusive = claimExclusive;
  }
  return selected;
}

/** 带报告版本：报告放在第 4 个参数里（selectShipSuites 本身自足，方便被 vm 单测单独抽出来跑） */
function selectShipSuitesWithReport(suites, changedRels, map) {
  const report = {};
  const list = selectShipSuites(suites, changedRels, map, report);
  return { suites: list, report: report };
}

module.exports = { selectShipSuites, selectShipSuitesWithReport };
