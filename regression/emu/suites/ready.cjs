'use strict';
const D = require('../lib/device.cjs');

async function caseSession(ctx) {
    const r = await D.emu.evalIn(ctx.ws, `(function(){
        var u = (window.TENONRAIL_BOOTSTRAP && TENONRAIL_BOOTSTRAP.user) || {};
        var hasD = !!(window.SdyPlayDirectFetch && SdyPlayDirectFetch.admit);
        return { user: String(u.username || ''), logged: !!u.logged_in, level: String(u.user_level || u.level || ''), hasD: hasD,
            href: String(location.href || '').slice(0, 140), ota: String(window.__TENONRAIL_OTA_REVISION__ || '') };
    })()`);
    return { ok: r.logged && r.user === ctx.args.owner && r.hasD, detail: r,
        reason: !r.logged ? 'not-logged' : (!r.hasD ? 'no-direct-fetch' : (r.user !== ctx.args.owner ? 'wrong-user' : '')) };
}

async function caseApk(ctx) {
    const target = ctx.targetApk;
    const out = String(D.adb(['shell', 'dumpsys', 'package', 'com.tenonrail.app']).stdout || '');
    const code = Number((out.match(/versionCode=(\d+)/) || [])[1] || 0);
    const name = String((out.match(/versionName=([^\s]+)/) || [])[1] || '');
    return { ok: code >= target.code, reason: code >= target.code ? '' : 'apk-old', detail: { code: code, name: name, target: target } };
}

async function caseUi(ctx) {
    const r = await D.emu.evalIn(ctx.ws, `(function(){
        return { ready: String(document.readyState || ''), grid: document.querySelectorAll('#home-work-grid .home-work-item[data-work-id]').length,
            native: !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()) };
    })()`);
    return { ok: r.ready === 'complete' && r.grid > 0, reason: r.grid > 0 ? '' : 'no-home-grid', detail: r };
}

module.exports = {
    id: 'ready',
    title: '开跑前：壳/登录/页面',
    cases: [
        { id: 'apk-target', title: '装的是目标壳', run: caseApk },
        { id: 'session', title: '诵读客/站长已登录', run: caseSession },
        { id: 'ui-ready', title: '首页网格已就绪', run: caseUi }
    ]
};
