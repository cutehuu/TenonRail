'use strict';
/**
 * 判据：产品面占用牌（2026-11-23 主人令）
 *
 * 主人原话：「做成机器能力，识别哪个文件在被占着，如果你要改的和他的不重合，那你就可以改。」
 *
 * 钉五件事：
 *   ① 工具在盘，能列占用面（`--list` 默认动作）且只认产品件；
 *   ② `--check=<paths>` 有重合 ⇒ exit 7 并点名；不重合 ⇒ exit 0；
 *   ③ 稿里清单为空且占用面非空 ⇒ 保守停（不许凭空断言"不重合"）；
 *   ④ 写稿机三个门（fill-heart／fill-claims／deliver）都改成"按重合判"，不再整片拦；
 *   ⑤ 旧口径（"产品面树不干净"一刀切）不许回潮。
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const laneRel = 'scripts/tenonrail-product-lane.cjs';
  pass('① 占用牌工具在盘且可 JSON 输出', fs.existsSync(path.join(ROOT, laneRel)) && /--json/.test(read(laneRel)));
  const j = (function () {
    const r = cp.spawnSync(process.execPath, [path.join(ROOT, laneRel), '--json'], { cwd: ROOT, encoding: 'utf8' });
    try { return JSON.parse(String(r.stdout || '{}')); } catch (e) { return null; }
  })();
  pass('① 只认产品件（占用面里没有 scripts/ docs/）', !!j && (j.occupied || []).every(function (o) {
    return !/^(scripts|docs|regression)\//.test(o.file);
  }), j ? ('占用 ' + (j.occupied || []).length + ' 件') : '取不到');

  /* ② 用真实占用面自证两个方向：拿占用件自身当"本刀" ⇒ 必须被挡；拿一件不存在的产品路径 ⇒ 放行 */
  const occFile = j && (j.occupied || [])[0] && j.occupied[0].file;
  if (occFile) {
    const blocked = cp.spawnSync(process.execPath, [path.join(ROOT, laneRel), '--check=' + occFile], { cwd: ROOT, encoding: 'utf8' });
    pass('② 重合 ⇒ exit 7 并点名', blocked.status === 7 && String(blocked.stderr || '').indexOf(occFile) >= 0);
  } else {
    pass('② 重合判定（当前占用面为空，跳过实跑；判据形状在）', /overlap\.length > 0/.test(read(laneRel)));
  }
  const free = cp.spawnSync(process.execPath, [path.join(ROOT, laneRel), '--check=content/js/__not_a_real_file__.js'], { cwd: ROOT, encoding: 'utf8' });
  pass('② 不重合 ⇒ exit 0', free.status === 0);

  /* ③ 清单未知 + 占用非空：**分阶段处理**（2026-11-23 实测后细化）——
     填槽阶段只告警（写的是稿），交付阶段才严格停；否则"清单本来就要靠填槽产生"会死锁。 */
  const laneSrc = read(laneRel);
  const dvSrc = read('scripts/lib/tenonrail-draft-deliver.cjs');
  pass('③ 清单未知的风险分阶段：工具只报 scopeUnknownRisk，交付门才严格停',
    /scopeUnknownRisk/.test(laneSrc)
    && (dvSrc.match(/scopeUnknownRisk/g) || []).length >= 2);

  /* ④ 三个门都接上 */
  const fh = read('scripts/lib/tenonrail-draft-fill-heart.cjs');
  const fc = read('scripts/lib/tenonrail-draft-fill-claims.cjs');
  const dv = read('scripts/lib/tenonrail-draft-deliver.cjs');
  pass('④ 写稿机三门都按重合判（fill-heart／claims／deliver）',
    /tenonrail-product-lane/.test(fh) && /tenonrail-product-lane/.test(fc)
    && (dv.match(/tenonrail-product-lane/g) || []).length >= 2);

  /* ⑤ 旧口径不许回潮：一刀切文案只许留在"重合"的说明里 */
  const oldCut = [fh, fc, dv].filter(function (s) { return /产品面树不干净/.test(s); });
  pass('⑤ 旧口径不回潮（“产品面树不干净”一刀切已换成重合判）', oldCut.length === 0, oldCut.length ? '仍有 ' + oldCut.length + ' 处' : '');
  return { name: 'local/product-lane', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/product-lane', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
