#!/usr/bin/env node
'use strict';
// 2026-12-23 保留 pass(name, ok, lines) 签名（与心脏生成器一致）。
const baseFor = require('../lib/product-root.cjs').baseFor;
/** 升壳 705 / 2.0.26 的判据。
 *
 * 为什么不是「原文已换掉（反向锁）」：本刀的针就是被换掉的那两行（旧的 versionCode / version_code），
 * 焊出来的反向锁在 apply 之前必红（deliver 就被它挡住，实测一次）。
 * 这两件真正要守的是「两处号始终同源、号与名成对、绝不回退」——apply 之后这三条都成立，
 * 所以它是本刀的**翻正锁**（开工后锁目标态）。
 * 注意：本件正文里不许出现旧号字面（`tenonrail-shell-version --check` 会把非产品锁里的旧号判成不同源）。
 * 形状由套件机单点给（scripts/tenonrail-suite-machine.cjs）：pass 记结果不抛错、ok 由结果算、name 带 local/。
 */
// 源稿：docs/wip/_drafts/壳号升-705-2-0-26-内测通道绑定那四件落完后出新包-mobil-2026-11-25.md
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const results = [];
function pass(name, ok, lines) {
  results.push({ name: name, ok: !!ok });
}
function run() {
  const lines = [];
  const g = fs.readFileSync(path.join(baseFor(ROOT, 'mobile/android/app/build.gradle'), 'mobile/android/app/build.gradle'), 'utf8');
  const p = fs.readFileSync(path.join(baseFor(ROOT, 'includes/tenonrail_app_version.php'), 'includes/tenonrail_app_version.php'), 'utf8');
  const gc = /versionCode\s+(\d+)/.exec(g);
  const gn = /versionName\s+"([^"]+)"/.exec(g);
  const pc = /'version_code'\s*=>\s*(\d+)/.exec(p);
  const pn = /'version_name'\s*=>\s*'([^']+)'/.exec(p);
  pass('两处壳号同源（gradle = app_version）', !!(gc && pc && gc[1] === pc[1]));
  pass('两处版本名同源（gradle = app_version）', !!(gn && pn && gn[1] === pn[1]));
  /* 2026-11-27：本刀 705/2.0.26 是**历史底线**，不是永久目标——后续升号（706/2.0.27…）
     仍要绿。守的语义是「号≥705、号名成对、两处同源」，不再钉死 705 字面。
     否则 tenonrail-shell-version --apply 升号后这把锁必假红（它扫 '70[0-4]' 反锁串，没同步这里）。 */
  const baseCode = 705;
  const curCode = gc ? Number(gc[1]) : 0;
  function verGE(a, b) {
    const pa = String(a || '').split('.').map(Number);
    const pb = String(b || '').split('.').map(Number);
    for (let i = 0; i < pb.length; i++) if ((pa[i] || 0) < pb[i]) return false;
    return true;
  }
  pass('本刀已升到 ≥705 / 2.0.26（号与名成对）',
    !!(gc && gn && pc && pn && curCode >= baseCode && verGE(gn[1], '2.0.26')
      && gc[1] === pc[1] && gn[1] === pn[1]));
  /* L2 真禁形（ASCII）：四行都不许出现回退号。 */
  pass('L2 禁 壳号回退到 705 以下', !/versionCode\s+70[0-4]\b/.test(g) && !/'version_code'\s*=>\s*70[0-4]\b/.test(p));
  pass('L2 禁 版本名回退到 2.0.26 以下', !/versionName\s+"2\.0\.2[0-5]"/.test(g) && !/'version_name'\s*=>\s*'2\.0\.2[0-5]'/.test(p));
  const ok = results.every(function (r) { return r.ok; });
  results.forEach(function (r) { lines.push((r.ok ? '[OK] ' : '[FAIL] ') + r.name); });
  return { ok: ok, lines: lines };
}
module.exports = { name: 'local/mobil-heart', run: run };
if (require.main === module) {
  const r = run();
  console.log(r.lines.join('\n'));
  process.exit(r.ok ? 0 : 1);
}
