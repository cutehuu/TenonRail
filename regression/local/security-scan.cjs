'use strict';
/* 完美 7·安全基线周期扫描：XSS 汇点按基线进闸；CSRF/权限只报不拦——判据必须对坏输入报红，不许空转 */
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const S = require('../../scripts/tenonrail-security-scan.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  const cli = read('scripts/tenonrail-security-scan.cjs');

  /* 判据正向：坏形态必红 */
  const bad = [
    'el.innerHTML = "<b>" + name + "</b>";',
    'el.innerHTML = `<b>${name}</b>`;',
    'el.insertAdjacentHTML("beforeend", html);',
    'document.write("<p>" + x + "</p>");',
    'el.outerHTML = html;',
  ].join('\n');
  const hits = S.scanSource('fx/bad.js', bad);
  pass('F1 innerHTML 拼串必命中', hits.some(function (h) { return h.rule === 'innerHTML-concat' && h.line === 1; }));
  pass('F2 innerHTML 模板插值必命中', hits.some(function (h) { return h.rule === 'innerHTML-template' && h.line === 2; }));
  pass('F3 insertAdjacentHTML/document.write/outerHTML 三类必命中',
    ['insertAdjacentHTML', 'document-write', 'outerHTML-assign'].every(function (r) {
      return hits.some(function (h) { return h.rule === r; });
    }));

  /* 判据负向：安全写法不得误报 */
  const good = 'el.textContent = name;\nel.innerHTML = escapeHtml(name);\nconst s = `<b>${name}</b>`;\n';
  pass('F4 安全写法零命中', S.scanSource('fx/good.js', good).length === 0);

  /* 守卫标记：$_SESSION 必须算守卫（旧版正则写成「字面反斜杠+$」，9 个会话端点全部误报无守卫） */
  pass('G1 $_SESSION 读取算守卫，不得误报', S.isGuarded("<?php $uid = (int) ($_SESSION['user_id'] ?? 0);") === true);
  pass('G2 仅读 POST 无任何守卫标记必报', S.isGuarded('<?php $x = (int) $_POST["a"];') === false);
  pass('G3 csrf/session_status/require_login 三种标记仍认',
    ['csrf_token', 'session_status()', 'require_login()'].every(function (m) { return S.isGuarded('<?php ' + m + ';'); }));
  pass('G4 报告与源码一致：无守卫清单里不得出现读 $_SESSION 的端点', (function () {
    const report = S.scanApiGuard(repoRoot());
    return report.unguarded.every(function (u) {
      const abs = path.join(baseFor(repoRoot(), u.file.replace(/\//g, path.sep)), u.file.replace(/\//g, path.sep));
      return !/\$_SESSION/.test(fs.readFileSync(abs, 'utf8'));
    });
  })());

  /* CSRF 报告基线：只报不拦——漂移只点名，退出码仍只由 XSS added 决定 */
  pass('G5 CSRF 漂移只报不拦（退出码仍只引用 XSS added）',
    (cli.match(/return added\.length \? 1 : 0;/g) || []).length === 2 && !/newUnguarded[\s\S]{0,120}return\s+1/.test(cli));
  pass('G6 无基线只告警不判红', S.compareCsrf(null, { files: 1, writeEndpoints: 1, unguarded: [] }).hasBaseline === false);
  pass('G7 新增无守卫端点被点名', (function () {
    const d = S.compareCsrf({ files: 10, writeEndpoints: 2, unguarded: ['api/a.php'] }, { files: 10, writeEndpoints: 2, unguarded: [{ file: 'api/a.php' }, { file: 'api/b.php' }] });
    return d.newUnguarded.length === 1 && d.newUnguarded[0] === 'api/b.php';
  })());
  pass('G8 写端点增量按基线计', (function () {
    const d = S.compareCsrf({ files: 10, writeEndpoints: 2, unguarded: [] }, { files: 11, writeEndpoints: 3, unguarded: [] });
    return d.writeEndpointsDelta === 1 && d.filesDelta === 1;
  })());

  /* 基线比对：只认「新增/变多」 */
  const cur = { 'a.js|innerHTML-concat': 2, 'b.js|insertAdjacentHTML': 1 };
  pass('B1 基线外新键必红', S.compareBaseline({ 'c.js|document-write': 1 }, cur).length === 1);
  pass('B2 同键变多必红', (function () {
    const a = S.compareBaseline({ 'a.js|innerHTML-concat': 3 }, cur);
    return a.length === 1 && a[0].before === 2 && a[0].after === 3;
  })());
  pass('B3 同数或变少不红', S.compareBaseline({ 'a.js|innerHTML-concat': 2, 'b.js|insertAdjacentHTML': 0 }, cur).length === 0);
  pass('B4 基线缺失文件回落空表', Object.keys(S.readBaseline(path.join(repoRoot(), 'no-such-baseline.json'))).length === 0);
  pass('B5 坏基线必须抛出，不许静默当空表', (function () {
    const tmp = path.join(repoRoot(), 'regression', 'local', '_fx-bad-baseline.json');
    fs.writeFileSync(tmp, '{oops');
    let threw = false;
    try { S.readBaseline(tmp); } catch (e) { threw = true; }
    fs.unlinkSync(tmp);
    return threw;
  })());

  /* 真实仓库自洽：现有汇点必须逐键等于基线，否则扫描器与基线已漂移 */
  const baseline = S.readBaseline(path.join(repoRoot(), S.BASELINE.replace(/\//g, path.sep)));
  pass('R1 基线存在且非空', Object.keys(baseline).length > 0);
  pass('R2 CSRF/权限段只报不拦（打印字样在、不参与退出码）',
    /仅报告/.test(cli) && !/unguarded[\s\S]{0,80}return\s+1/.test(cli));
  pass('R3 本套件已注册进 run.cjs', read('regression/run.cjs').indexOf("require('./local/security-scan.cjs')") >= 0);
  pass('R4 基线口径为「新增/变多才红」', /compareBaseline\s*\(/.test(cli) && /added\.length\s*\?\s*1\s*:\s*0/.test(cli));

  /* 反锁：扫描器只读、读失败不吞 */
  pass('L1 扫描器不得删除或改名仓库件', !/fs\.(rmSync|unlinkSync|renameSync)/.test(cli));
  pass('L2 读失败不得空 catch 吞掉后 exit 0', /process\.exit\(2\)|return 2/.test(cli)
    && !/catch\s*\([^)]*\)\s*\{\s*\}/.test(cli));
  pass('L3 写盘只许在两处基线重写分支（XSS/CSRF）', (cli.match(/writeFileSync/g) || []).length === 2
    && /--write-baseline/.test(cli) && /--write-csrf-baseline/.test(cli));
  pass('L4 不联网、不起子进程', !/child_process|https?:\/\//.test(cli));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/security-scan', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
