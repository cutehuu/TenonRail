'use strict';
/**
 * 防红：退出码口径（2026-11-23 主人令「只有真坏才用 1，红灯和正常流程用别的码，并且要有类型说明」）
 *
 * 这条为什么会红：以前所有非绿路径都 `process.exit(1)`，调用方看到 `node exited with code 1`
 * 分不清「有断言红（正常流程，等人修）」和「工具自己崩了（真坏）」，只能人肉翻日志。
 * 本件钉三件事：
 *   ① 词表只有一处（scripts/lib/tenonrail-exit-codes.cjs），1 只给 BROKEN；
 *   ② 发版链与修红器退出前必须打 `[exit] code=… type=… 说明=…`；
 *   ③ 不许再出现「正常流程用 1」的裸退出。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const EXIT_REL = 'scripts/lib/tenonrail-exit-codes.cjs';

function read(rel) { return fs.readFileSync(path.join(ROOT, rel), 'utf8'); }

function run() {
  const lines = [];
  const results = [];
  function pass(name, ok, detail) {
    results.push({ name: name, ok: !!ok });
    lines.push((ok ? '[OK] ' : '[FAIL] ') + name + (detail ? '　' + detail : ''));
  }
  const src = read(EXIT_REL);
  const mod = require(path.join(ROOT, EXIT_REL));
  pass('词表件在盘且可解析',!!src && Object.hasOwn(mod,'CODES') && typeof mod.CODES==='object'
    && ['describe','emit','childExit'].every(key=>typeof mod[key]==='function'));
  pass('执行异常、信号、缺码与整数溢出不得折成成功', [undefined,null,'0',NaN,256,-1,1.5].every(n=>mod.childExit(n)!==0)
    && mod.childExit(0,'SIGTERM')!==0 && mod.childExit(0,null,new Error('spawn'))!==0
    && [0,1,3,7,255].every(n=>mod.childExit(n)===n));
  pass('BROKEN 且只有 BROKEN 是 1', mod.CODES.BROKEN === 1
    && Object.keys(mod.CODES).filter(function (k) { return mod.CODES[k] === 1; }).length === 1);
  pass('正常流程的红灯有自己的码（3/4/5）', mod.CODES.RED_NEEDS_SESSION === 3
    && mod.CODES.RED_DELIVERY_TIMEOUT === 4 && mod.CODES.RED_AUTOFIX_FAILED === 5);
  pass('被打断与被挡住不算坏（6/7）', mod.CODES.INTERRUPTED === 6 && mod.CODES.BLOCKED === 7);
  pass('每个码都有类型说明', Object.keys(mod.CODES).every(function (k) {
    const d = mod.describe(mod.CODES[k]);
    return d.type && d.type !== 'UNKNOWN' && /[^\s]/.test(String(d.text || ''));
  }));

  const rel = read('scripts/tenonrail-release-auto.cjs');
  pass('发版链：真坏才走 BROKEN，且打类型行', /EXIT\.emit\(EXIT\.CODES\.BROKEN/.test(rel)
    && /process\.exit\(EXIT\.emit\(code/.test(rel));
  pass('发版链：没有裸 process.exit(1)', !/process\.exit\(1\)/.test(rel));
  const rep = read('scripts/tenonrail-red-repair-machine.cjs');
  pass('修红器：撤单被拒＝BLOCKED(7) 而不是 1/2', /EXIT\.CODES\.BLOCKED/.test(rep)
    && /EXIT\.emit\(/.test(rep) && !/process\.exit\(1\)/.test(rep));
  return { name: 'local/exit-code-vocabulary', ok: results.every(function (r) { return r.ok; }), lines: lines };
}

module.exports = { name: 'local/exit-code-vocabulary', run: run };
if (require.main === module) {
  const r = run();
  r.lines.forEach(function (l) { console.log(l); });
  process.exit(r.ok ? 0 : 1);
}
