'use strict';

/**
 * 现网负锁两态。未开刀用 beforeRe（错代码还在才绿）。
 * 已开刀用 afterRe（目标句在才绿）。落刀只把 OPENED 从 false 改成 true。
 * 目标句必须在代码还没改的时候写进套件。
 */

function openedLock(opened, text, beforeRe, afterRe) {
  const src = String(text || '');
  if (!opened) return beforeRe.test(src);
  if (typeof afterRe === 'function') return afterRe(src) === true;
  return afterRe.test(src);
}

function selfCheck() {
  const text = 'return waitHit(plug, id);';
  const before = /return waitHit\(plug, id\)/;
  const after = /pending \? waitHit\(plug, id\) : onceSeek\(plug, id\)/;
  const lines = [];
  let ok = true;
  function pass(name, cond) {
    if (cond) lines.push('[OK] ' + name);
    else { ok = false; lines.push('[FAIL] ' + name); }
  }
  pass('未开刀认旧句', openedLock(false, text, before, after) === true);
  pass('已开刀不认旧句', openedLock(true, text, before, after) === false);
  pass('已开刀认目标句', openedLock(true, 'pending ? waitHit(plug, id) : onceSeek(plug, id)', before, after) === true);
  return { ok: ok, lines: lines };
}

module.exports = { openedLock: openedLock, selfCheck: selfCheck };

if (require.main === module) {
  const r = selfCheck();
  r.lines.forEach(function (l) { process.stdout.write(l + '\n'); });
  process.exit(r.ok ? 0 : 1);
}
