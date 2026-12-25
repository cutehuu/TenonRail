const { baseFor } = require('../lib/product-root.cjs');
'use strict';
/**
 * 防红：`*-heart.cjs` 的锚点必须与盘上原文一致（2026-11-23）。
 *
 * 为什么要有这把：本轮发版红了一次 `d1-79b7f5-heart — player-native-wiring.cjs:25 原文仍在（正锁）`，
 * 原因是被盯文件里加了几行注释，行号从 25 漂到 27，判据本身没坏、只是**钉偏了**。
 * 这类红的特点：不影响产品，但会把发版链挡一次（十几分钟）。修法不是删断言，而是重钉。
 * 所以把「重钉」变成提交时就跑的机器判据：所有 heart 的 `路径:行号` 引文必须真的在那一行。
 *
 * 豁免：`locks/**`、非 heart 的套件不在本件范围（它们大多按内容断言，不钉行号）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const HEART_DIR = path.join(ROOT, 'regression', 'local');

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const hearts = fs.readdirSync(HEART_DIR).filter(function (f) { return /-heart\.cjs$/.test(f); });
  pass('heart 套件在盘（' + hearts.length + ' 份）', hearts.length > 0);
  let anchors = 0;
  let bad = 0;
  const badList = [];
  hearts.forEach(function (f) {
    const src = fs.readFileSync(path.join(HEART_DIR, f), 'utf8');
    /* 形如 `pass('content/js/x.js:42 原文仍在（正锁）', s0.indexOf("原文") >= 0, ...)`
       只认「路径:行号 原文…」这种题面 + indexOf 里的字面。 */
    /* 只核**正锁**（题面写「原文仍在」）。反向锁（「原文已删」）断言的是"这行不在了"，
       拿它去核「该行有没有这段文字」正好反了——2026-11-23 实测：d5-heart 的 __tenonrailSwitchAccount
       就是被这条误判成红（它本来就是「已删」锁，且盘上确实没有）。 */
    const re = /pass\(\s*'([^']*?):(\d+)\s+(原文仍在[^']*?)'[\s\S]{0,400}?indexOf\(\s*("([^"]*)"|'([^']*)')/g;
    let m;
    while ((m = re.exec(src))) {
      const rel = m[1];
      const lineNo = Number(m[2]);
      const lit = m[5] != null ? m[5] : (m[6] != null ? m[6] : '');
      if (!/\.(js|cjs|php|css|json|html)$/.test(rel) && !/^regression\//.test(rel)) continue;
      const abs = path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
      if (!fs.existsSync(abs)) { anchors += 1; bad += 1; badList.push(f + ' → ' + rel + ' 不存在'); continue; }
      anchors += 1;
      const fileLines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
      const at = fileLines[lineNo - 1] || '';
      if (!lit) continue;                     /* 没有引文可核（只钉行号）：跳过，不算红 */
      /* 引文里带反斜杠＝原本是多行 HTML/正则、被截断成半截：这种锚点核不了，跳过（不算绿也不算红）。
         2026-11-23 实测：fetch-heart 的 `<div id="` 就是这么被误判成「钉偏」的。 */
      if (/\\/.test(lit)) continue;
      if (at.indexOf(lit) < 0) {
        bad += 1;
        badList.push(f + ' → ' + rel + ':' + lineNo + ' 该行没有「' + lit.slice(0, 48) + '」');
      }
    }
  });
  pass('锚点可核（' + anchors + ' 处）', anchors > 0);
  pass('锚点全部与盘上一致（钉偏 = 红，修法是重钉不是删断言）', bad === 0, bad ? badList.slice(0, 6).join('；') : '');
  return { name: 'heart-anchor-fresh', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/heart-anchor-fresh', run: run };
if (require.main === module) {
  if (process.argv.indexOf('--fix') >= 0) {
    /* 重钉：引文在文件里唯一出现时，把 `路径:行号` 的行号改到它真正所在行。
       引文找不到 / 出现多次 ⇒ 不动，交人判（那是断言本身过期，不是钉偏）。 */
    const hearts = fs.readdirSync(HEART_DIR).filter(function (f) { return /-heart\.cjs$/.test(f); });
    let fixed = 0;
    const cannot = [];
    hearts.forEach(function (f) {
      const abs = path.join(HEART_DIR, f);
      let src = fs.readFileSync(abs, 'utf8');
      const re = /'([^']*?):(\d+)\s+([^']*?)'([\s\S]{0,400}?)indexOf\(\s*("([^"]*)"|'([^']*)')/g;
      let m;
      const edits = [];
      while ((m = re.exec(src))) {
        const rel = m[1];
        const lineNo = Number(m[2]);
        const lit = m[6] != null ? m[6] : (m[7] != null ? m[7] : '');
        if (!lit) continue;
        const fileAbs = path.join(baseFor(ROOT, rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
        if (!fs.existsSync(fileAbs)) { cannot.push(f + ' → ' + rel + ' 不存在'); continue; }
        const fl = fs.readFileSync(fileAbs, 'utf8').split(/\r?\n/);
        if ((fl[lineNo - 1] || '').indexOf(lit) >= 0) continue;
        const hits = [];
        fl.forEach(function (l, i) { if (l.indexOf(lit) >= 0) hits.push(i + 1); });
        if (hits.length !== 1) { cannot.push(f + ' → ' + rel + ' 「' + lit.slice(0, 32) + '」命中 ' + hits.length + ' 行'); continue; }
        edits.push({ from: rel + ':' + lineNo, to: rel + ':' + hits[0] });
      }
      edits.forEach(function (e) { src = src.split(e.from).join(e.to); });
      if (edits.length) { fs.writeFileSync(abs, src, 'utf8'); fixed += edits.length; console.log('[fix] ' + f + ' 重钉 ' + edits.length + ' 处'); }
    });
    console.log('[fix] 共重钉 ' + fixed + ' 处' + (cannot.length ? '；无法自动重钉 ' + cannot.length + ' 处：' + cannot.slice(0, 5).join('；') : ''));
    const r = run();
    r.lines.forEach(function (l) { console.log(l); });
    process.exit(r.ok ? 0 : 1);
  }
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
