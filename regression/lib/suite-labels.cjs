'use strict';

const fs = require('fs');
const path = require('path');

function loadSuiteLabels(rootDir) {
  const abs = rootDir
    ? path.join(rootDir, 'regression', 'suite-labels.json')
    : path.join(__dirname, '..', 'suite-labels.json');
  try {
    const raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch (e) {
    return {};
  }
}

/**
 * 运行时的唯一事实源是套件自报的 `s.name`（`local/x` / `locks/x` / 裸名三种形态）。
 * 历史标签里混进过 `local/x.cjs` 这种**带后缀的键**——按 `s.name` 直查就查不到，标签被
 * **静默丢弃**（2026-11-17 B-08 实测 31 条，套件于是退回恒跑，藏在地板读数里没人发现：
 * 自检工具数的是「标签键」，运行时分母是「在册套件」，两套分母各报各的 ⇒ 报「裸奔 0」而实际 46 把无标签）。
 *
 * 兜底方向：漂的是**键**（多写了 `.cjs`），不是套件名 ⇒ 查不到原名时补一次后缀形。
 * 函数必须自足：`suite-domain-label` 把这一段抽进 vm 沙箱单跑，调用外部 helper 会直接 ReferenceError。
 */
function applySuiteLabels(list, labels) {
  const map = labels && typeof labels === 'object' ? labels : {};
  const out = [];
  (Array.isArray(list) ? list : []).forEach(function (s) {
    if (!s) return;
    const key = String(s.name || '');
    const primary = key.replace(/\.cjs$/, '');
    // 历史裸名属于 local。命名明确的 locks 与 remote 保持各自的匹配面。
    const localAlias = /^local\/[\w.-]+$/.test(primary) ? primary.slice('local/'.length)
      : (/^[\w.-]+$/.test(primary) ? 'local/' + primary : '');
    const candidates = [key, primary, primary + '.cjs'];
    if (localAlias) candidates.push(localAlias, localAlias + '.cjs');
    const found = candidates.find(name => Object.prototype.hasOwnProperty.call(map, name));
    const lab = found ? map[found] : undefined;
    if (!lab || typeof lab !== 'object') {
      out.push(s);
      return;
    }
    // 懒装载的套件用 getter 转发元数据，浅拷贝只会保留它自己的 name/run 等字段。
    const next = { ...s, timeoutMs: s.timeoutMs, always: s.always, claim: s.claim,
      domains: s.domains, reads: s.reads };
    if (lab.always === true) next.always = true;
    if (lab.claim === true) next.claim = true;
    if (Array.isArray(lab.domains) && lab.domains.length) next.domains = lab.domains.slice();
    if (Array.isArray(lab.reads) && lab.reads.length) next.reads = lab.reads.slice();
    out.push(next);
  });
  return out;
}

module.exports = { loadSuiteLabels: loadSuiteLabels, applySuiteLabels: applySuiteLabels };
