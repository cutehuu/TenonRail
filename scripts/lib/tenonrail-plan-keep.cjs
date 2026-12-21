'use strict';

/**
 * 无故筛掉已有优化（规范 §4.2-368 · 文档≥2026-10-03d）。
 * 方案写「不再拉字幕 / 删掉 pullLyrics / 字幕不走预取」一类，或回退
 * 随机开页 `return false` / 开池 n=1 / 关层必 playRandom，必须独立节写清
 * 覆盖了哪份已开刀方案、人看见的行为仍由哪条赋值承担，或人原句点名撤销。
 * 确需覆盖且非人点名撤销：必须论证新的优化效果和实现路径优于旧有优化。
 * 闸仍不理解语义（§4.3）：只认节名和必有词，不打开产品函数。
 */

const fs = require('fs');
const path = require('path');
const { planDocVer, extractSection } = require('./tenonrail-impl-audit.cjs');

const PIT = '无故筛掉已有优化';

const STRIP_LYRIC = /不再拉字幕|预取不再拉字幕|预取零字幕|字幕不走预取|字幕不进预取|删掉\s*`?pullLyrics`?|去掉\s*`?lyricsOnCard`?|禁止\s*`?pullLyrics`?|筛掉已有/;
const STRIP_RANDOM = /held = false;\s*`?return false`?|adoptWhenReady`? 假则 `?return false|没备好就 return false|没就绪就 return false|openUrl\(cfg\.apiBase,\s*1\)|开池 n=1|开页 `n=1`|关层必 `?playRandom|关自选必换队|关自选必重拉/;
const STRIP = new RegExp(STRIP_LYRIC.source + '|' + STRIP_RANDOM.source);
const KEEP_RANDOM_PLAN = 'docs/鲁班锁-随机页开页自选下一首实施方案.md';

function needsKeep(ver) {
  if (!ver) return false;
  const day = String(ver).slice(0, 10);
  const letter = String(ver).slice(10) || '';
  if (day > '2026-10-03') return true;
  return day === '2026-10-03' && letter >= 'd';
}

function stripsOpt(md) {
  return STRIP.test(String(md || ''));
}

function checkKeep(md) {
  const fails = [];
  if (!needsKeep(planDocVer(md))) return fails;
  if (!stripsOpt(md)) return fails;
  const sec = extractSection(md, /覆盖已有优化/);
  if (!sec || sec.length < 40) {
    fails.push('筛掉或禁止已有优化必须有独立节「覆盖已有优化」（规范 §4.2-368）');
    return fails;
  }
  if (!/实施方案\.md/.test(sec)) {
    fails.push('覆盖已有优化必须点名被覆盖的方案路径（规范 §4.2-368）');
  }
  if (!/(主人|人)看见的行为仍由|(主人|人)原句点名撤销/.test(sec)) {
    fails.push('覆盖已有优化必须写主人看见的行为仍由哪条赋值承担，或主人原句点名撤销（规范 §4.2-368 / §4.2-532）');
  }
  if (/不再拉字幕|字幕不走预取|字幕不进预取|预取零字幕/.test(md)
      && !/prefetchNextLyrics|当前和下一首字幕|下一首车道/.test(sec)) {
    fails.push('禁止预取字幕时，覆盖节必须写下一首字幕由谁承担（规范 §4.2-368）');
  }
  if (STRIP_RANDOM.test(md) && !/随机页开页自选下一首/.test(md)
      && !/随机页开页自选下一首实施方案\.md/.test(sec)) {
    fails.push('回退开页 playAt / 关自选比 keys / 开池 n=10 必须点名 ' + KEEP_RANDOM_PLAN + '（规范 §4.2-389）');
  }
  if (!/(主人|人)原句点名撤销/.test(sec)) {
    if (!/效果/.test(sec) || !/实现路径/.test(sec) || !/优于|好于|强于/.test(sec)) {
      fails.push('覆盖已有优化必须论证新的优化效果和实现路径优于旧有优化（规范 §4.2-368）');
    }
  }
  const cited = sec.match(/docs\/[\w.、-]*实施方案\.md/g) || [];
  const root = path.join(__dirname, '..', '..');
  cited.forEach(function (rel) {
    const abs = path.join(root, rel.replace(/\//g, path.sep));
    if (!fs.existsSync(abs)) {
      fails.push('覆盖已有优化点名的方案不存在：' + rel);
    }
  });
  return fails;
}

function checkArgueKeep(md, fails) {
  if (!needsKeep(planDocVer(md))) return;
  if (!stripsOpt(md)) return;
  const argue = extractSection(md, /论证/) || '';
  if (!/覆盖已有优化|邻居方案/.test(argue)) {
    fails.push('论证必须写清覆盖了哪份邻居方案的必改，禁止只写可修（规范 §4.2-368）');
  }
  const cov = extractSection(md, /覆盖已有优化/) || '';
  if (!/(主人|人)原句点名撤销/.test(cov + argue) && !/优于|好于|强于/.test(argue)) {
    fails.push('论证必须写新的优化效果和实现路径优于旧有优化（规范 §4.2-368）');
  }
}

function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else {
      ok = false;
      lines.push('[FAIL] ' + name);
    }
  }
  const bare = [
    '文档版本：2026-10-03d',
    '字幕不走预取，留给 fillTrackLyrics。',
    '## 论证',
    '可修。不可修补探针。风险已写入。只改不发版。最后一轮 APK。'
  ].join('\n');
  const keepFails = checkKeep(bare);
  pass('无覆盖节红', keepFails.some(function (f) { return /覆盖已有优化/.test(f); }));
  const covered = [
    '文档版本：2026-10-03d',
    '字幕不走预取。',
    '## 覆盖已有优化',
    '被覆盖：docs/鲁班锁-连点下一首字幕实施方案.md。人看见的行为仍由下一首车道 `prefetchNextLyrics` 承担。',
    '新的优化效果优于旧：连点仍有字且出声不堵。实现路径优于旧：补拉不进格子预取。'
  ].join('\n');
  pass('有覆盖节绿', checkKeep(covered).length === 0);
  const noBetter = [
    '文档版本：2026-10-03d',
    '字幕不走预取。',
    '## 覆盖已有优化',
    '被覆盖：docs/鲁班锁-连点下一首字幕实施方案.md。人看见的行为仍由下一首车道 `prefetchNextLyrics` 承担。'
  ].join('\n');
  pass('覆盖节缺优于红', checkKeep(noBetter).some(function (f) { return /效果和实现路径优于/.test(f); }));
  const noNext = [
    '文档版本：2026-10-03d',
    '字幕不走预取。',
    '## 覆盖已有优化',
    '被覆盖：docs/鲁班锁-连点下一首字幕实施方案.md。人看见的行为仍由点播承担。'
  ].join('\n');
  pass('覆盖节缺下一首红', checkKeep(noNext).some(function (f) { return /下一首字幕/.test(f); }));
  const revoked = [
    '文档版本：2026-10-03e',
    '字幕不走预取。',
    '## 覆盖已有优化',
    '被覆盖：docs/鲁班锁-连点下一首字幕实施方案.md。人原句点名撤销预取字幕。prefetchNextLyrics 不再承担。'
  ].join('\n');
  pass('人点名撤销可无优于', checkKeep(revoked).length === 0);
  const old = '文档版本：2026-10-03\n字幕不走预取。';
  pass('旧文档不追溯', checkKeep(old).length === 0);
  const revertBare = [
    '文档版本：2026-10-04j',
    '开页 take 失败改回 held = false; return false。',
    '## 论证',
    '可修。不可修补探针。风险已写入。只改不发版。最后一轮 APK。'
  ].join('\n');
  pass('回退开页无覆盖红', checkKeep(revertBare).some(function (f) { return /覆盖已有优化/.test(f); }));
  const revertWrongCite = [
    '文档版本：2026-10-04j',
    '开页改回 openUrl(cfg.apiBase, 1)。',
    '## 覆盖已有优化',
    '被覆盖：docs/鲁班锁-随机页打开延迟维修实施方案.md。人看见的行为仍由 openUrl 承担。',
    '新的优化效果优于旧：少拉。实现路径优于旧：n=1。'
  ].join('\n');
  pass('回退开池须点名388方案', checkKeep(revertWrongCite).some(function (f) { return /随机页开页自选下一首/.test(f); }));
  const revertCovered = [
    '文档版本：2026-10-04j',
    '关层必 playRandom。',
    '## 覆盖已有优化',
    '被覆盖：docs/鲁班锁-随机页开页自选下一首实施方案.md。人原句点名撤销关自选比 keys。'
  ].join('\n');
  pass('回退点名388绿', checkKeep(revertCovered).length === 0);
  const keepForbid = [
    '文档版本：2026-10-04j',
    '禁止只 toast。失败仍 playAt(0, { force: true })。',
    '## 论证',
    '可修。不可修补探针。风险已写入。只改不发版。最后一轮 APK。'
  ].join('\n');
  pass('只写禁止回退不触发', checkKeep(keepForbid).length === 0);
  return { ok: ok, lines: lines };
}

module.exports = {
  PIT: PIT,
  STRIP: STRIP,
  STRIP_LYRIC: STRIP_LYRIC,
  STRIP_RANDOM: STRIP_RANDOM,
  KEEP_RANDOM_PLAN: KEEP_RANDOM_PLAN,
  needsKeep: needsKeep,
  stripsOpt: stripsOpt,
  checkKeep: checkKeep,
  checkArgueKeep: checkArgueKeep,
  selfCheck: selfCheck
};
