'use strict';
const baseFor = require('../lib/product-root.cjs').baseFor;
// regression/local/a12-guest-flicker.cjs
// reads content/js/native/native-bootstrap.js
// reads content/js/tenonrailProfileView.js
// reads content/js/tenonrailContentBoot.js
//
// A12：打开个人主页先显示「游客」几秒。
// 真因（2026-11-16 设备实测，见 docs/03-参考-鲁班锁-A12首屏游客闪真因与读数-2026-11-16.md）：
//   ① bootstrap 请求失败被当成「未登录」⇒ 画游客（未知压成否定）；
//   ② 网络恢复无自愈，只能靠进「我的」页 force 刷新（实测 +2199ms 才变昵称）。
// 本套件把三个模块真跑进 vm，不靠字符串猜：
//   bootstrap 失败必须带 unknown；渲染层见 unknown 不得改视图；boot 必须在 online/回前台补一次 force 刷新。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { repoRoot } = require('../lib/repo-root.cjs');

function read(rel) {
    return fs.readFileSync(path.join(baseFor(repoRoot(), rel || ''), rel.replace(/\//g, path.sep)), 'utf8');
}
function tick(p) { return Promise.resolve(p); }

const SESS_KEY = 'tenonrail_native_php_sess_v1';

/** 假 localStorage：只实现 get/set/remove，够 bootstrap 用。 */
function makeStorage(seed) {
    const map = Object.assign({}, seed || {});
    return {
        getItem: function (k) { return Object.prototype.hasOwnProperty.call(map, k) ? map[k] : null; },
        setItem: function (k, v) { map[k] = String(v); },
        removeItem: function (k) { delete map[k]; },
        keys: function () { return Object.keys(map); },
        raw: map,
    };
}

/** 把 native-bootstrap.js 跑进沙箱。opts.fetch：'fail' | 返回体。 */
function bootBootstrap(opts) {
    const o = opts || {};
    const sandbox = {
        Promise: Promise, Date: Date, JSON: JSON, Object: Object, String: String, parseInt: parseInt,
        console: console,
        localStorage: makeStorage(o.storage),
        document: { documentElement: { classList: { toggle: function () {} } } },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.fetch = function () {
        if (o.fetch === 'fail') return Promise.reject(new Error('net-down'));
        return Promise.resolve({
            json: function () { return Promise.resolve(o.fetch || { success: true, user: { logged_in: false } }); },
        });
    };
    const parts = {};
    sandbox.SdyNativeConfig = {
        isNative: function () { return o.native !== false; },
        nativePart: function (name) {
            return parts[name] || (parts[name] = {
                SESSION_KEY: SESS_KEY,
                readNativeSession: function () { return sandbox.localStorage.getItem(SESS_KEY) || ''; },
                nativeRequestHeaders: function (h) { return h || {}; },
            });
        },
        nativePartRegister: function () {},
        absApi: function (p) { return 'https://tenonrail.test/' + p; },
        parseJsonResponse: function (r) { return r.json(); },
    };
    vm.createContext(sandbox);
    vm.runInContext(read('content/js/native/native-bootstrap.js'), sandbox, { filename: 'native-bootstrap.js' });
    return sandbox;
}

/** 假 DOM 元素：只实现 profile view 会碰的字段。 */
function el(tag, init) {
    const node = Object.assign({
        textContent: '', hidden: false, src: '', className: '',
        classList: { toggle: function () {}, remove: function () {} },
    }, init || {});
    node.__tag = tag;
    return node;
}

/** 把 tenonrailProfileView.js 跑进沙箱并拿 attach(ctx)。 */
function bootProfileView(mutator) {
    const raw = read('content/js/tenonrailProfileView.js');
    const code = typeof mutator === 'function' ? mutator(raw) : raw;
    const els = {
        profileName: el('name', { textContent: '用户' }),
        profileAvatar: el('avatar', { textContent: '我' }),
        profileAvatarUser: el('avatarUser', { textContent: '我' }),
        profileAvatarImg: el('img', { hidden: true }),
        profileVipBadge: el('vip', { hidden: true }),
        profileVipExpire: el('expire', { hidden: true }),
        profileLevel: el('level', { textContent: '会员' }),
        profilePromoterTitle: el('promo', { hidden: true }),
        btnProfileVip: el('btnvip', { hidden: true }),
    };
    const applies = [];
    const sandbox = {
        Promise: Promise, Date: Date, JSON: JSON, Object: Object, String: String, URL: URL,
        console: console,
        document: {
            documentElement: { classList: { toggle: function () {} } },
            body: { classList: { toggle: function () {} } },
            getElementById: function () { return null; },
            querySelector: function () { return null; },
            querySelectorAll: function () { return []; },
        },
        SdyStateWrite: { reveal: function (n) { if (n) n.hidden = false; } },
        SdyProfileCenter: {},
        SdyVipGate: {
            applyUserLevelBadge: function (n, lv) { if (n) n.textContent = String(lv || ''); },
        },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(code, sandbox, { filename: 'tenonrailProfileView.js' });
    const api = sandbox.SdyProfileView.attach({
        el: els,
        state: {},
        app: {
            bootstrap: function (force) {
                applies.push({ force: !!force });
                return Promise.resolve(sandbox.__nextBoot);
            },
            currentUser: function () { return sandbox.__nextBoot && sandbox.__nextBoot.user ? sandbox.__nextBoot.user : {}; },
        },
        refreshUserWorksPanels: function () {},
    });
    return { api: api, els: els, sandbox: sandbox, bootCalls: applies };
}

/** 把 tenonrailContentBoot.js 跑进沙箱，返回 install 出来的 box。 */
function bootContentBoot(opts) {
    const o = opts || {};
    const listeners = {};
    const sandbox = {
        Promise: Promise, Date: Date, JSON: JSON, Object: Object, String: String,
        console: console,
        location: { search: '' },
        URLSearchParams: function () { this.get = function () { return ''; }; },
        localStorage: makeStorage(o.storage),
        document: {
            addEventListener: function (t, f) { (listeners['doc:' + t] = listeners['doc:' + t] || []).push(f); },
            getElementById: function () { return null; },
        },
        addEventListener: function (t, f) { (listeners[t] = listeners[t] || []).push(f); },
        __fire: function (t) {
            const arr = (listeners[t] || []).concat(listeners['doc:' + t] || []);
            arr.forEach(function (f) { f({ type: t }); });
            return arr.length;
        },
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(read('content/js/tenonrailContentBoot.js'), sandbox, { filename: 'tenonrailContentBoot.js' });
    const calls = [];
    const box = {
        state: { tab: 'home' },
        app: { bootstrap: function () { return Promise.resolve({ success: true, user: { logged_in: false } }); },
            currentUser: function () { return {}; } },
        refreshProfile: function (force) { calls.push(!!force); return Promise.resolve(); },
        markWebRoot: function () {},
        notifyHomePlaying: function () {},
        refreshOfflinePanel: function () {},
        acceptWebTabRestore: function () {},
        readPersistedWebTab: function () { return ''; },
        switchTab: function () {},
        toast: function () {},
        TAB_LABELS: { home: '首页', profile: '我的' },
        cfg: {},
        api: '',
        fetchJson: function () { return Promise.resolve({}); },
        escapeHtml: function (s) { return String(s); },
    };
    sandbox.SdyContentBoot.install(box);
    return { box: box, sandbox: sandbox, calls: calls, fire: sandbox.__fire };
}

function run() {
    const lines = [];
    let ok = true;
    function pass(name, cond) { lines.push((cond ? '[OK] ' : '[FAIL] ') + name); if (!cond) ok = false; }

    return Promise.resolve()
        // ── ① bootstrap：失败 ≠ 未登录 ────────────────────
        .then(function () {
            const sb = bootBootstrap({ fetch: 'fail', storage: { [SESS_KEY]: 'sess-abc' } });
            return tick(sb.SdyNativeBootstrap.bootstrap(false)).then(function (r) {
                pass('X1 请求失败：带 unknown 标记', !!r && r.unknown === true);
                pass('X2 请求失败：success 不为 true', !!r && r.success !== true);
                pass('X3 请求失败：不写登录缓存（不伪造已登录）', sb.localStorage.getItem('tenonrail_native_bootstrap_v1') === null);
            });
        })
        .then(function () {
            const sb = bootBootstrap({ fetch: { success: true, user: { logged_in: false } } });
            return tick(sb.SdyNativeBootstrap.bootstrap(true)).then(function (r) {
                pass('X4 成功但未登录：不带 unknown（真游客仍可画）', !!r && r.unknown !== true && r.user && r.user.logged_in === false);
            });
        })
        .then(function () {
            const sb = bootBootstrap({ fetch: { success: true, user: { logged_in: true, id: 7, username: '诵读客' } } });
            return tick(sb.SdyNativeBootstrap.bootstrap(true)).then(function (r) {
                pass('X5 成功且登录：不带 unknown', !!r && r.unknown !== true && r.user.logged_in === true);
                pass('X6 成功且登录：写缓存', (sb.localStorage.getItem('tenonrail_native_bootstrap_v1') || '').indexOf('诵读客') >= 0);
            });
        })
        // ── ② 渲染层：unknown 不改视图 ────────────────────
        .then(function () {
            const pv = bootProfileView();
            pv.sandbox.__nextBoot = { success: false, unknown: true, user: { logged_in: false } };
            return tick(pv.api.refreshProfile(false)).then(function () {
                pass('X7 unknown：不把「用户」改写成「游客」', pv.els.profileName.textContent === '用户');
                pass('X8 unknown：头像不改成「访」', pv.els.profileAvatarUser.textContent === '我');
            });
        })
        .then(function () {
            const pv = bootProfileView();
            pv.sandbox.__nextBoot = { success: true, user: { logged_in: false } };
            return tick(pv.api.refreshProfile(false)).then(function () {
                pass('X9 明确未登录：仍画「游客」（防过度修）', pv.els.profileName.textContent === '游客');
            });
        })
        .then(function () {
            const pv = bootProfileView();
            pv.sandbox.__nextBoot = { success: true, user: { logged_in: true, nickname: '诵读客', level: '会员' } };
            return tick(pv.api.refreshProfile(false)).then(function () {
                pass('X10 登录：画昵称', pv.els.profileName.textContent === '诵读客');
            });
        })
        // ── ③ boot：失败后自愈 ───────────────────────────
        .then(function () {
            const bc = bootContentBoot({ storage: { [SESS_KEY]: 'sess-abc' } });
            bc.sandbox.TENONRAIL_BOOTSTRAP = { success: false, unknown: true, user: { logged_in: false } };
            const armed = typeof bc.box.armAuthRetry === 'function';
            pass('X11 boot 暴露 armAuthRetry', armed);
            if (!armed) return null;
            bc.box.armAuthRetry(bc.box);
            const n = bc.fire('online');
            pass('X12 有会话 + unknown：online 补一次 force 刷新', n > 0 && bc.calls.length === 1 && bc.calls[0] === true);
            return null;
        })
        .then(function () {
            const bc = bootContentBoot({ storage: {} });
            bc.sandbox.TENONRAIL_BOOTSTRAP = { success: false, unknown: true, user: { logged_in: false } };
            if (typeof bc.box.armAuthRetry !== 'function') { pass('X13 无会话：不补刷新', false); return null; }
            bc.box.armAuthRetry(bc.box);
            bc.fire('online');
            pass('X13 无会话（真游客）：online 不打扰', bc.calls.length === 0);
            return null;
        })
        .then(function () {
            const bc = bootContentBoot({ storage: { [SESS_KEY]: 'sess-abc' } });
            bc.sandbox.TENONRAIL_BOOTSTRAP = { success: false, unknown: true, user: { logged_in: false } };
            if (typeof bc.box.armAuthRetry !== 'function') { pass('X14 回前台补刷新', false); return null; }
            bc.box.armAuthRetry(bc.box);
            const n = bc.fire('visibilitychange');
            pass('X14 有会话 + unknown：回前台补一次 force 刷新', n > 0 && bc.calls.length === 1 && bc.calls[0] === true);
            return null;
        })
        .then(function () {
            const bc = bootContentBoot({ storage: { [SESS_KEY]: 'sess-abc' } });
            bc.sandbox.TENONRAIL_BOOTSTRAP = { success: true, user: { logged_in: true, id: 7 } };
            if (typeof bc.box.armAuthRetry !== 'function') { pass('X15 已登录不重复刷', false); return null; }
            bc.box.armAuthRetry(bc.box);
            bc.fire('online');
            pass('X15 已登录且非 unknown：online 不重复刷', bc.calls.length === 0);
            return null;
        })
        .then(function () {
            const behavior = read('docs/鲁班锁-行为表.md');
            pass('X16 行为表口径在位：刷新失败不落可见文案', behavior.indexOf('刷新失败不落可见文案') >= 0);
            pass('X17 行为表口径在位：取不到不是未登录', behavior.indexOf('「取不到」不是「未登录」') >= 0);
        })
        // ── 负向：产品件里不许退回「失败画游客」的写法 ─────────
        .then(function () {
            const viewSrc = read('content/js/tenonrailProfileView.js');
            const bootSrc = read('content/js/native/native-bootstrap.js');
            const contentBootSrc = read('content/js/tenonrailContentBoot.js');
            pass('L3 反锁：unknown 分支不得紧接 applyProfileView(false)',
                !/data\.unknown[\s\S]{0,160}?applyProfileView\(\s*false/.test(viewSrc));
            pass('L4 反锁：bootstrap 的 catch 不得返回 success: true',
                !/\.catch\([\s\S]{0,240}?success:\s*true/.test(bootSrc));
            pass('L5 反锁：online 重试不得直接落 applyProfileView(false)',
                !/addEventListener\(\s*'online'[\s\S]{0,200}?applyProfileView\(\s*false/.test(contentBootSrc));
        })
        // ── 负向 ─────────────────────────────────────────
        .then(function () {
            // L1：抽掉 unknown 标记 ⇒ X1 必红
            const sb = bootBootstrap({ fetch: 'fail', storage: { [SESS_KEY]: 'sess-abc' },
                mutator: null });
            const raw = read('content/js/native/native-bootstrap.js');
            const mutated = raw.replace(/unknown:\s*true,\s*/g, '');
            const sandbox = bootBootstrap({ fetch: 'fail', storage: { [SESS_KEY]: 'sess-abc' } });
            vm.runInContext(mutated, sandbox, { filename: 'native-bootstrap-nounknown.js' });
            return tick(sandbox.SdyNativeBootstrap.bootstrap(false)).then(function (r) {
                pass('L1 负向：去掉 unknown 后失败态无标记（X1 会红）', !!r && r.unknown !== true);
            });
        })
        .then(function () {
            // L2：抽掉 online 监听 ⇒ X12 必红
            const raw = read('content/js/tenonrailContentBoot.js');
            const mutated = raw.replace(/'online'/g, "'__none'");
            const bc = bootContentBoot({ storage: { [SESS_KEY]: 'sess-abc' } });
            vm.runInContext(mutated, bc.sandbox, { filename: 'tenonrailContentBoot-noonline.js' });
            const box2 = Object.assign({}, bc.box);
            bc.sandbox.SdyContentBoot.install(box2);
            if (typeof box2.armAuthRetry !== 'function') {
                pass('L2 负向：无 armAuthRetry（X12 会红）', false);
                return null;
            }
            const calls2 = [];
            box2.refreshProfile = function (f) { calls2.push(!!f); return Promise.resolve(); };
            box2.armAuthRetry(box2);
            bc.fire('online');
            pass('L2 负向：去掉 online 后不再刷（X12 会红）', calls2.length === 0);
            return null;
        })
        .then(function () {
            lines.push('');
            lines.push(ok ? '[PASS] a12-guest-flicker 全部通过' : '[FAIL] a12-guest-flicker 有红项');
            console.log(lines.join('\n'));
            return { ok: ok, lines: lines };
        });
}

module.exports = { name: 'local/a12-guest-flicker', run: run };
if (require.main === module) {
    run().then(function (r) { process.exitCode = r.ok ? 0 : 1; }, function (e) {
        console.log('[FAIL] 套件异常：' + (e && e.message));
        process.exitCode = 1;
    });
}
