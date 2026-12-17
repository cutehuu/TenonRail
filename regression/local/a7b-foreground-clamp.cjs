'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
// regression/local/a7b-foreground-clamp.cjs
// reads content/js/tenonrailScrollHoldIo.js
// reads content/js/tenonrailContentNav.js
// reads docs/鲁班锁-行为表.md
const fs = require('fs');
const path = require('path');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
    return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}

/** 与 tenonrailScrollHoldIo.writeY 入口同口径的夹位纯函数：可滚范围上限 + 非负。 */
function clampY(want, scrollHeight, clientHeight) {
    var y = Number(want) || 0;
    var maxY = Math.max(0, (Number(scrollHeight) || 0) - (Number(clientHeight) || 0));
    if (y > maxY) y = maxY;
    if (y < 0) y = 0;
    return y;
}

function run() {
    const lines = [];
    let ok = true;
    function pass(name, cond) {
        lines.push((cond ? '[OK] ' : '[FAIL] ') + name);
        if (!cond) ok = false;
    }
    const io = read('content/js/tenonrailScrollHoldIo.js');
    const nav = read('content/js/tenonrailContentNav.js');
    const behavior = read('docs/鲁班锁-行为表.md');

    // X1 夹位纯函数：超长夹到末尾、负数夹到 0、范围内不变、列表变短夹末尾
    pass('X1 超长夹到可滚上限', clampY(500, 300, 100) === 200);
    pass('X2 负数夹到 0', clampY(-9, 300, 100) === 0);
    pass('X3 范围内原值不变', clampY(50, 300, 100) === 50);
    pass('X4 列表变短夹末尾', clampY(180, 150, 100) === 50);
    // X5 writeY 公共出口真的做了夹位（不是只在本套件算）
    pass('X5 writeY 入口夹位在位', /function\s+writeY\s*\(\s*row\s*,\s*y\s*\)\s*\{[\s\S]{0,400}?scrollHeight[\s\S]{0,160}?clientHeight/.test(io));
    pass('X6 writeY 用 max\(0, …\) 非负上限', /Math\.max\s*\(\s*0\s*,/.test(io));
    // X7 回前台监听挂在 install，调已修的 restoreTabScroll，不写 storage
    pass('X7 visibilitychange 监听在位', /addEventListener\(\s*['"]visibilitychange['"]/.test(nav));
    pass('X8 回前台调 restoreTabScroll', /visibilityState\s*!==\s*['"]visible['"][\s\S]{0,200}?restoreTabScroll/.test(nav));
    // X9 底栏已修形仍在，未被本刀改坏
    pass('X9 底栏记位函数仍在', /function\s+rememberTabScroll\s*\(/.test(nav) && /function\s+restoreTabScroll\s*\(/.test(nav));
    // X10 行为表规格在位
    pass('X10 行为表两形在位', behavior.indexOf('App 后台回前台也保留') >= 0 && behavior.indexOf('列表变短夹到末尾') >= 0);
    // 负向反锁：把夹位去掉后 X5 必须红（防恒真夹具）
    var stripped = io.replace(/var maxY = Math\.max\(0,[\s\S]{0,160}?\);/g, '');
    pass('L2 负向：去夹位后 X5 红', !/function\s+writeY\s*\(\s*row\s*,\s*y\s*\)\s*\{[\s\S]{0,400}?scrollHeight[\s\S]{0,160}?clientHeight/.test(stripped));

    lines.forEach(function (ln) { console.log(ln); });
    return { ok: ok, lines: lines };
}
module.exports = { name: 'a7b-foreground-clamp', run: run, clampY: clampY };
if (require.main === module) {
    const r = run();
    process.exitCode = r.ok ? 0 : 1;
}
