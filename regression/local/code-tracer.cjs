'use strict';
/**
 * 判据：代码追踪器（2026-11-26）——守"教排障机打开代码"而非"喂答案表"。
 *   · tracer 真扫 content/、真打开、真找赋值、真 git blame；
 *   · root-layer 里没有"探针→路径"答案表（有则红：那是给答案不是教方法）；
 *   · 排障机 attachLayer 在 open 空时调 tracer（真接进工作链）；
 *   · 变异自证：噪声词不硬凑候选。
 */
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const tr = require(path.join(ROOT, 'scripts', 'lib', 'tenonrail-code-tracer.cjs'));

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const rlSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-root-layer.cjs'), 'utf8');
  const dbgSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'tenonrail-daily-debug.cjs'), 'utf8');
  pass('无"探针→路径"答案表（教方法不是喂答案）',
    !/PROBE_SCRIPTS/.test(rlSrc) && !/const\s+ANSWER|探针.*路径表/.test(rlSrc));
  pass('排障机在 open 空时真调代码追踪器',
    /tenonrail-code-tracer/.test(dbgSrc) && /tracer\.trace\(/.test(dbgSrc));
  pass('真扫 content 代码（非空恒绿）', tr.jsFiles().length > 100);
  const opened = tr.open({ symptom: '迷你条 文字按钮' }, { limit: 10 });
  pass('open 自己打开文件命中真实代码行',
    opened.ok === true && opened.hits[0].file.indexOf('content/') === 0
    && /^[\w./-]+:\d+$/.test(opened.hits[0].file + ':' + opened.hits[0].line));
  const traced = tr.trace({ probe: 'page.last', reason: 'fail' }, { top: 5, maxCites: 5 });
  pass('trace 走到赋值并带 git 证据', traced.ok === true && traced.cites.length > 0
    && traced.cites.some(function (c) { return c.git.ok === true && /^[0-9a-f]{7,}$/.test(c.git.sha); }));
  const trSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'tenonrail-code-tracer.cjs'), 'utf8');
  pass('追踪器不写盘不改产品（真禁形）',
    !/writeFileSync\(/.test(trSrc) && !/spawnSync\(.*git.*apply\(/.test(trSrc));
  pass('追踪不靠硬编码答案（真禁形）',
    !/KNOWN_ANSWERS\s*=/.test(trSrc) && !/return\s+\[['"]content\/js\//.test(trSrc));
  pass('变异自证：噪声词不硬凑候选（非恒绿）',
    tr.open({ symptom: '的 了 和' }).ok === false && traced.ok === true);
  /* 无词典 + 跨项目可复用（2026-11-26 主人三问）：代码里写什么语言就匹配什么 */
  pass('无"症状→词"人工对照表（教机器自己分析）',
    !/TERMS/.test(trSrc) && !/迷你条.*mini/.test(trSrc) && !/封面.*player-shell/.test(trSrc));
  const os = require('os');
  const tmpd = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-tracer-port-'));
  const ext = path.join(tmpd, 'order.cjs');
  fs.writeFileSync(ext, '// 订单结算按钮点了没反应\nvar b = document.getElementById("x");\nb.onclick = function () { return submitOrder(); };\n');
  const extOpen = tr.open({ symptom: '订单结算按钮点了没反应' }, { files: [ext], limit: 5 });
  pass('跨项目可复用：无关项目代码自己打开+追赋值',
    extOpen.ok === true && extOpen.hits[0].file === ext
    && tr.trace({ symptom: '订单结算按钮点了没反应' }, { files: [ext], top: 2, maxCites: 2 }).cites.length > 0);
  fs.rmSync(tmpd, { recursive: true, force: true });
  return { name: 'local/code-tracer', ok: results.every(function (x) { return x.ok; }), lines: lines };
}

module.exports = { name: 'local/code-tracer', run: run };

if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  console.log('[code-tracer] ' + (r.ok ? 'OK' : 'FAIL') + ' asserts=' + r.lines.length);
  process.exit(r.ok ? 0 : 1);
}
