'use strict';
const home = require('./home.cjs');
const random = require('./random.cjs');

function call(mod, caseId, ctx, overrides) {
    const c = mod.cases.filter(function (x) { return x.id === caseId; })[0];
    if (!c) return Promise.resolve({ ok: false, reason: 'case-missing:' + caseId });
    const args = Object.assign({}, ctx.args, overrides || {});
    return c.run(Object.assign({}, ctx, { args: args }));
}

const stressN = 100;
const nextN = 50;

const BAR = { limit: 1000, lyricMs: 1000, strictLyric: true };

module.exports = {
    id: 'stress',
    title: '极限：1 秒内出声并且核字幕',
    cases: [
        { id: 'home-100', title: '首页推荐格连点（默认100）', run: function (ctx) { return call(home, 'grid-each', ctx, Object.assign({ grid: ctx.args.stress || stressN, domClick: true, expand: true }, BAR)); } },
        { id: 'next-50', title: '连点下一首（默认50）', run: function (ctx) { return call(home, 'next', ctx, Object.assign({ next: ctx.args.next || nextN }, BAR)); } },
        { id: 'random-toggle-100', title: '随机页反复开关（默认100）', run: function (ctx) { return call(random, 'toggle', ctx, Object.assign({ stress: ctx.args.stress || stressN }, BAR)); } },
        { id: 'random-next-50', title: '随机页连点下一首（默认50）', run: function (ctx) { return call(random, 'next', ctx, Object.assign({ next: ctx.args.next || nextN }, BAR)); } },
        { id: 'random-tags', title: '自选标签开/勾/关', run: function (ctx) { return call(random, 'pick', ctx, BAR); } }
    ]
};
