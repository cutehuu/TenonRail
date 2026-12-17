'use strict';
/* 完美 7·安全深度：第三方依赖清单扫描（离线）——件数/版本/哈希漂移必红，判据不许空转 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');
const { baseFor } = require('../lib/product-root.cjs');
const D = require('../../scripts/lib/tenonrail-dep-scan.cjs');

function read(rel) {
  const abs = path.join(baseFor(repoRoot(), rel.replace(/\//g, path.sep)), rel.replace(/\//g, path.sep));
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
}

function mkFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-dep-scan-'));
  const vendor = path.join(root, 'content', 'js', 'vendor');
  const three = path.join(root, 'content', 'js', 'three');
  fs.mkdirSync(vendor, { recursive: true });
  fs.mkdirSync(three, { recursive: true });
  fs.writeFileSync(path.join(vendor, 'html2canvas.min.js'), '/*!\n * html2canvas 1.4.1 <https://html2canvas.hertzen.com>\n */\nvar x=1;\n');
  fs.writeFileSync(path.join(vendor, 'jspdf.umd.min.js'), 'var M={};M.API={events:[]},M.version="2.5.2";\n');
  fs.writeFileSync(path.join(three, 'three.min.js'), 'const REVISION = "171";\n');
  fs.writeFileSync(path.join(vendor, 'local-helper.js'), 'var helper = 1;\n');
  return root;
}

function run() {
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }

  /* 版本抽取 */
  pass('F1 html2canvas 头部版本可抽', D.extractVersion('html2canvas.min.js', 'html2canvas 1.4.1 <https://x>') === '1.4.1');
  pass('F2 jsPDF .version 可抽', D.extractVersion('jspdf.umd.min.js', 'M.version="2.5.2";') === '2.5.2');
  pass('F3 three REVISION 可抽为 r 前缀', D.extractVersion('three.min.js', 'const REVISION = "171";') === 'r171');
  pass('F4 未知库版本为 null 不误判', D.extractVersion('other.min.js', 'no header') === null);

  const root = mkFixture();
  try {
    const deps = D.collectDeps(root, ['content/js/vendor', 'content/js/three']);
    pass('C1 只收 *.min.js（非 min 的本地辅助件被忽略）', deps.length === 3 && !deps.some(function (d) { return /local-helper/.test(d.path); }));
    pass('C2 按路径排序且字段齐（name/version/sha256/bytes）', (function () {
      const paths = deps.map(function (d) { return d.path; });
      const sorted = paths.slice().sort();
      return JSON.stringify(paths) === JSON.stringify(sorted)
        && deps.every(function (d) { return d.name && /^[0-9a-f]{64}$/.test(d.sha256) && d.bytes > 0 && 'version' in d; });
    })());
    pass('C3 目录缺席不抛错只跳过', D.collectDeps(root, ['content/js/no-such-dir']).length === 0);

    const baseline = JSON.parse(D.serializeBaseline(deps));
    pass('B1 序列化含 note/dirs/files 三段', !!baseline.note && Array.isArray(baseline.dirs) && Object.keys(baseline.files).length === 3);
    pass('B2 同内容零漂移', D.compareToBaseline(baseline, deps).length === 0);
    pass('B3 多一件必红（added）', (function () {
      const extra = deps.concat([{ path: 'content/js/vendor/evil.min.js', name: 'evil', version: '9.9.9', sha256: 'a'.repeat(64), bytes: 1 }]);
      const d = D.compareToBaseline(baseline, extra);
      return d.length === 1 && d[0].reason === 'added' && /evil\.min\.js$/.test(d[0].path);
    })());
    pass('B4 内容变化必红（changed，带前后哈希）', (function () {
      const mutated = deps.map(function (d) {
        if (!/three\.min\.js$/.test(d.path)) return d;
        return Object.assign({}, d, { sha256: 'b'.repeat(64) });
      });
      const d = D.compareToBaseline(baseline, mutated);
      const orig = deps.filter(function (x) { return /three\.min\.js$/.test(x.path); })[0];
      return d.length === 1 && d[0].reason === 'changed' && d[0].before === orig.sha256 && d[0].after === 'b'.repeat(64);
    })());
    pass('B5 少一件必红（removed）', (function () {
      const d = D.compareToBaseline(baseline, deps.slice(1));
      return d.length === 1 && d[0].reason === 'removed';
    })());
    pass('B6 空基线遇到存量件全判 added（不许空表放行）', D.compareToBaseline({ files: {} }, deps).length === 3);
    pass('B7 坏基线必须抛出，不许静默当空表', (function () {
      const bad = path.join(root, 'bad-baseline.json');
      fs.writeFileSync(bad, '{oops');
      const noFiles = path.join(root, 'nofiles-baseline.json');
      fs.writeFileSync(noFiles, '{"note":"x"}');
      let threw = 0;
      try { D.readBaseline(bad); } catch (e) { threw += 1; }
      try { D.readBaseline(noFiles); } catch (e) { threw += 1; }
      return threw === 2;
    })());
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }

  /* 真实仓库自洽：基线必须与盘上逐字节推导结果一致 */
  const abs = path.join(baseFor(repoRoot(), D.BASELINE_REL.replace(/\//g, path.sep)), D.BASELINE_REL.replace(/\//g, path.sep));
  pass('R1 真实基线在盘且可解析', fs.existsSync(abs));
  pass('R2 真实基线＝盘上现算结果（防手改/防过期）', (function () {
    const cur = D.collectDeps(repoRoot());
    return D.serializeBaseline(cur) === fs.readFileSync(abs, 'utf8');
  })());
  const real = D.readBaseline(abs);
  pass('R3 真实基线覆盖 ≥5 件且逐件有 64 位哈希', Object.keys(real.files).length >= 5
    && Object.keys(real.files).every(function (p) { return /^[0-9a-f]{64}$/.test(real.files[p].sha256); }));
  pass('R4 本套件已注册进 run.cjs', read('regression/run.cjs').indexOf("require('./local/dep-scan.cjs')") >= 0);

  /* 反锁：扫描器只读、不联网、读失败不吞、写盘只许一条枝 */
  const cli = read('scripts/tenonrail-dep-scan.cjs');
  pass('L1 扫描器不得删除或改名仓库件', !/fs\.(rmSync|unlinkSync|renameSync)/.test(cli));
  pass('L2 写盘只许 --write-baseline 一枝', (cli.match(/writeFileSync/g) || []).length === 1 && /--write-baseline/.test(cli));
  pass('L3 不联网、不起子进程', !/child_process|https?:\/\//.test(cli));
  pass('L4 读基线失败退 2 且不得空 catch 吞掉', /return 2/.test(cli) && !/catch\s*\([^)]*\)\s*\{\s*\}/.test(cli));

  return { ok: ok, lines: lines };
}

module.exports = { name: 'local/dep-scan', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
