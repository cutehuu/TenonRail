#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 全局名依赖图（只读）
 * 本仓页面是 IIFE + 全局名，没有真正的 import；这里把「文件对 global.X 的写/读」当依赖边：
 *   写者 W 给读者 R 提供符号 S ⇒ 边 W→R（依赖方向：R 依赖 W）。
 * 输出：文件/符号/边统计、强连通分量（SCC 节点数/最大分量）、跨域边、多写者符号、未登记域的文件。
 *
 *   node scripts/tenonrail-dep-graph.cjs [--json] [--top=20]
 *   node scripts/tenonrail-dep-graph.cjs --edges-full            逐条边：写者 \t 读者 \t 符号（多符号分行）
 *       补丁行（kind=patch）、按需加载行（kind=script）多一列：写者 \t 读者 \t 符号 \t patch|script。
 *       def 行恒三列（判据钉在 $3，不许动位置）；尺子口径一律看 JSON 的 counted。
 *   node scripts/tenonrail-dep-graph.cjs --impact=<file>         某文件的全部读者（改它会牵到谁）
 *   加 --json 则 --edges-full / --impact 均输出 JSON。
 *
 * 写者口径三条（2026-11-17 B-09 补齐后两条；缺一条就出假阴性）：
 *   ① `global.X =` / `window.X =`（WRITE_RE）——显式挂载；
 *   ② 经典脚本：`content/version-lists/js-*.php` 是首包装载顺序账，列出的每个 'js/x.js' 都由
 *      `<script src>` 直载 ⇒ 该文件顶层 `var X =` 会落成 window.X。
 *      只认清单内的文件——本仓大量 IIFE 体不缩进（content/js/message-detail/message-utils.js:111
 *      的 const AvatarHelper 就在 IIFE 体内），行首启发式会把它误判成全局写者、顺手把真边吃掉；
 *   ③ 按需加载清单：host 的 `scripts:[{name,src}]` 声明 src 提供 global.<name>，且 src 自己真在
 *      顶层定义它。这些 src 是懒加载岛件、不在首包清单里，② 覆盖不到——about-island.js 曾经
 *      因此 readers=0（假阴性），本条目就是它的解。
 * 按需加载边（kind=script）方向取「被加载件 → 宿主」，只进 edgeList 供 --impact/--edges-full，
 * 不进 adj/edgeCount/跨域计数：「谁装载谁」是装载序事实，混进尺子会让跨域边平白涨 46 条、
 * 还会拿装载序去造假环（sccNodes=207 是本线的硬锚）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = require('../regression/lib/product-root.cjs').productRoot(ROOT);
const CONTENT = path.join(SOURCE, 'content');
const PATH_MAP = path.join(ROOT, 'regression', 'domains', 'path-map.json');
const BUILTIN_FILE = path.join(ROOT, 'regression', 'domains', 'builtin-globals.json');

const WRITE_RE = /(?:global|window)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g;
const READ_RE = /(?:global|window)\.([A-Za-z_$][\w$]*)/g;
// 覆盖式赋值的注解（B2）：`// @patch-global: fetch — 理由`，必须紧邻覆盖行上方、带理由。
const PATCH_RE = /^\s*\/\/\s*@patch-global:\s*([A-Za-z_$][\w$]*)\s*(?:—|--)\s*(\S.{5,})\s*$/;
// 按需加载清单：host 里 `{ name: 'SdyVueX', src: 'content/js/...js' }`（src 可能是本地字符串常量）
const MANIFEST_RE = /\bname\s*:\s*['"]([A-Za-z_$][\w$]*)['"]\s*,\s*src\s*:\s*(?:['"]([^'"]+\.js)['"]|([A-Za-z_$][\w$]*))/g;
// 清单里的路径常量：var SRC_ISLAND = 'content/js/vue-islands/x-island.js';（account/discover 等 10 个宿主这么写）
const SRC_CONST_RE = /^\s*(?:var|const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*['"]([^'"]+\.js)['"]/gm;
// 经典脚本的顶层声明（行首、无缩进）：只有 ② 认的那些文件才算全局写者
const TOPDEF_RE = /^(?:var|const|let)\s+([A-Za-z_$][\w$]*)\s*=(?!=)/gm;

/**
 * 内建名白名单：缺件不许静默落空（空名单 = 假边全回来而一条红都没有）。
 * 每条必须带 symbol / standard / reason，standard 空则红——防「我觉得它是内建」（坑 #30 同类病）。
 */
function loadBuiltins(preview, profile) {
    function refuse() {
        if (preview) throw Error('依赖图白名单无效');
        process.exit(2);
    }
    if (!fs.existsSync(BUILTIN_FILE)) {
        console.error('[dep-graph] 缺白名单件：' + rel(BUILTIN_FILE));
        console.error('[dep-graph] 缺件不等于「没有内建名」，拒绝静默落空。');
        refuse();
    }
    let obj;
    try {
        obj = JSON.parse(fs.readFileSync(BUILTIN_FILE, 'utf8'));
    } catch (e) {
        console.error('[dep-graph] 白名单件解析失败：' + e.message);
        refuse();
    }
    const list = obj && obj.globals;
    if (!Array.isArray(list)) {
        console.error('[dep-graph] 白名单件缺 globals 数组');
        refuse();
    }
    const bySym = {};
    list.forEach(function (g) {
        const bad = [];
        if (!g || !g.symbol) bad.push('symbol');
        if (!g || !g.standard) bad.push('standard');
        if (!g || !g.reason) bad.push('reason');
        if (bad.length) {
            console.error('[dep-graph] 白名单项缺字段（' + bad.join('/') + '）：' + JSON.stringify(g));
            refuse();
        }
        if (bySym[g.symbol]) {
            console.error('[dep-graph] 白名单重复条目：' + g.symbol);
            refuse();
        }
        bySym[g.symbol] = g;
    });
    if (profile) {
        const declared = Object.keys(profile.patches);
        if (declared.length !== list.length || declared.some(name => !Object.hasOwn(bySym,name)))
            throw Error('登记依赖图补丁符号与机器内建名不符');
        for (const g of list) bySym[g.symbol] = {...g,patches:profile.patches[g.symbol]};
    }
    return bySym;
}

/** 行首偏移表 + 二分，用于把正则匹配位点换算成行号（全文 exec 不变，不动现有匹配行为）。 */
function buildLineIndex(src) {
    const starts = [0];
    for (let i = 0; i < src.length; i += 1) {
        if (src.charCodeAt(i) === 10) starts.push(i + 1);
    }
    return starts;
}

function lineOf(starts, index) {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= index) lo = mid;
        else hi = mid - 1;
    }
    return lo + 1;
}

/**
 * 整行注释里的 `window.X` 不算读点：`* factory: function () { return window.SdyVueAbout; }`
 * 是文档不是耦合。只排「行首到匹配位之间只有空白 // * /*」的行——行尾注释（`var a = 1; // window.X`）
 * 仍算读点：那种写法确实是活的引用。不排的话 ③ 一开就把 island-host.js 的注释示例认成真读者。
 */
function inCommentLine(src, starts, index) {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= index) lo = mid;
        else hi = mid - 1;
    }
    return /^\s*(?:\/\/|\*|\/\*)/.test(src.slice(starts[lo], index));
}

/**
 * 经典脚本集合（② 的分母）：content/version-lists/js-*.php 是首包装载顺序账，
 * 里面每个 'js/xxx.js' 都由 `<script src>` 直载 ⇒ 该文件顶层 `var X =` 落成 window.X。
 * 返回 file(相对仓库根、正斜杠) → 清单文件名，缺目录则空集（缺件不等于「没有经典脚本」，调用侧报数）。
 */
function loadClassicScripts(edits) {
    const out = {};
    const dir = path.join(SOURCE, 'content', 'version-lists');
    let names = [];
    try { names = fs.readdirSync(dir); } catch (e) { return out; }
    if (edits) for (const file of edits.keys()) {
        if (file.startsWith('content/version-lists/') && !names.includes(path.basename(file))) names.push(path.basename(file));
    }
    names.filter(function (n) { return /^js-.*\.php$/.test(n); }).forEach(function (n) {
        const txt = edits?.get('content/version-lists/'+n) ?? fs.readFileSync(path.join(dir, n), 'utf8');
        const re = /['"](js\/[^'"]+\.js)['"]/g;
        let m;
        while ((m = re.exec(txt))) {
            if (!out['content/' + m[1]]) out['content/' + m[1]] = n;
        }
    });
    return out;
}

/**
 * ② 的第二道闸：文件本身不是 IIFE 包裹的（首个代码 token 不是 `(function` / `!function` / `((`）。
 * 光有「在版本清单里」不够——content/js/message-detail/message-utils.js 确实在 js-04-messages.php 里，
 * 却整件包在 `(function (global) {` 中且**体内不缩进**，行首 `const AvatarHelper = {`（:111）会被
 * 误判成全局写者：真边 avatar-helper.js → message-utils.js 被写成「message-utils 是写者」而丢掉。
 * 只看首个代码 token，不做括号深度解析（正则/字符串里的括号会让栈式扫描误判，比这里更脆）。
 */
function startsWithIife(src) {
    const pre = src.slice(0, 4000)
        .replace(/^\uFEFF/, '')
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/(^|\n)\s*\/\/[^\n]*/g, '$1')
        .trim();
    let t = pre;
    for (let i = 0; i < 3; i += 1) {
        const m = /^(['"])use strict\1\s*;?\s*/.exec(t);
        if (!m) break;
        t = t.slice(m[0].length);
    }
    return /^(?:\(\s*(?:async\s+)?function\b|!\s*function\b|\(\s*(?:async\s*)?\(\)\s*=>|\(\s*\(\s*\)\s*=>)/.test(t);
}

/**
 * ③ 的取证：src 文件自己必须真定义这个名字（顶层 `var X =` 或 `global.X =`），
 * 否则清单只是一句承诺，不能凭它造一条 def 边（承诺不兑现＝按需加载边照留、def 边不造）。
 */
function declaresGlobal(src, symbol) {
    const esc = symbol.replace(/\$/g, '\\$');
    if (new RegExp('^(?:var|const|let)\\s+' + esc + '\\s*=(?!=)', 'm').test(src)) return true;
    return new RegExp('(?:global|window)\\.' + esc + '\\s*=(?!=)').test(src);
}

/**
 * 扫注解：返回 Map<目标代码行号, {symbol, reason, annoLine}>。
 * 「紧邻上方」＝注解行往下跳过空行与其它注释后的第一条代码行。
 * 两条注解抢同一目标行 ⇒ 直接报错（归属说不清就是说不清，不许猜）。
 */
function patchAnnotations(src, bad) {
    const lines = src.split(/\r?\n/);
    const out = new Map();
    for (let i = 0; i < lines.length; i += 1) {
        const m = PATCH_RE.exec(lines[i]);
        if (!m) continue;
        let j = i + 1;
        while (j < lines.length && (/^\s*$/.test(lines[j]) || /^\s*\/\//.test(lines[j]))) {
            if (PATCH_RE.test(lines[j])) {
                bad.push('第 ' + (i + 1) + ' 行与第 ' + (j + 1) + ' 行两条注解抢同一目标行');
                break;
            }
            j += 1;
        }
        if (j < lines.length && !out.has(j + 1)) {
            out.set(j + 1, { symbol: m[1], reason: m[2], annoLine: i + 1 });
        }
    }
    return out;
}

function argVal(name, dflt) {
    const p = '--' + name + '=';
    for (const a of process.argv.slice(2)) {
        if (a.indexOf(p) === 0) return a.slice(p.length);
    }
    return dflt;
}

function walk(dir, out) {
    for (const name of fs.readdirSync(dir)) {
        const abs = path.join(dir, name);
        const st = fs.statSync(abs);
        if (st.isDirectory()) {
            if (name === 'vendor' || name === 'three' || name === 'node_modules') continue;
            walk(abs, out);
            continue;
        }
        if (!/\.js$/i.test(name) || /\.min\.js$/i.test(name)) continue;
        out.push(abs);
    }
    return out;
}

function rel(abs) {
    return path.relative(SOURCE, abs).replace(/\\/g, '/');
}

// 依赖图参数只接受机器登记里的本项目数据。鲁班锁和历史未配置路径原样读在册三件。
function registeredGraph() {
    const paths = require('./lib/tenonrail-paths.cjs');
    const selected = paths.currentProject();
    if (!selected || !Object.hasOwn(selected, 'dependencyGraph')) return null;
    const profile = selected.dependencyGraph;
    const config = require('./lib/tenonrail-project-config.cjs');
    const owner = config.projectAtRoot(SOURCE);
    const reserved = entry => [entry.project, ...(Array.isArray(entry.aliases) ? entry.aliases : [])]
        .some(alias => String(alias).toLowerCase() === 'your-project');
    const collision = config.registry().projects.some(item => {
        if (!item || !reserved(item) || !item.projectHome || !path.isAbsolute(item.projectHome)) return false;
        let home;
        try { home = fs.realpathSync.native(item.projectHome); } catch { home = path.resolve(item.projectHome); }
        const relative = path.relative(home, fs.realpathSync.native(SOURCE));
        return !relative || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
    });
    if (!owner || reserved(selected) || collision || owner.project !== selected.project ||
        !Array.isArray(owner.productDirs) || !owner.productDirs.includes('content') ||
        !profile || profile.schema !== 'tenonrail-dependency.v1' || profile.project !== owner.project)
        throw Error('依赖图项目与登记根不符，鲁班锁沿用原有依赖图');
    const valid = value => value && typeof value === 'object' && !Array.isArray(value);
    const keys = require('./lib/dep-ratchet.cjs').KEYS;
    const baseline = profile.baseline;
    if (!valid(baseline) || Object.keys(baseline).length !== keys.length ||
        keys.some(key => !Object.hasOwn(baseline,key) || !Number.isSafeInteger(baseline[key]) || baseline[key] < 0))
        throw Error('登记依赖图须明确五项非负整数基线');
    const content = p => typeof p === 'string' && /^content\/(?:[^/\\:\x00-\x1f]+\/)*(?:[^/\\:\x00-\x1f]+\.js)?$/.test(p)
        && path.posix.normalize(p) === p && p.split('/').every(part => !part.startsWith('.'));
    const prefixes = new Set(), ids = new Set();
    if (!Array.isArray(profile.domains) || !profile.domains.length) throw Error('登记依赖图缺少产品域');
    for (const domain of profile.domains) {
        if (!valid(domain) || typeof domain.id !== 'string' || !/^[a-zA-Z0-9][\w-]*$/.test(domain.id) ||
            ids.has(domain.id) || !Array.isArray(domain.paths) || !domain.paths.length) throw Error('登记依赖图产品域无效');
        ids.add(domain.id);
        for (const item of domain.paths) {
            if (!content(item) || prefixes.has(item)) throw Error('登记依赖图产品路径冲突或无效');
            prefixes.add(item);
        }
    }
    const patches = profile.patches;
    if (!valid(patches) || Object.values(patches).some(items => !Array.isArray(items) ||
        new Set(items).size !== items.length || items.some(file => !content(file) || !file.endsWith('.js'))))
        throw Error('登记依赖图补丁清单无效');
    return profile;
}

function loadDomains(profile) {
    const map = profile || JSON.parse(fs.readFileSync(PATH_MAP, 'utf8'));
    const of = {};
    const pre = {};
    (map.domains || []).forEach(function (d) {
        (d.paths || []).forEach(function (p) {
            if (p.slice(-1) === '/') pre[p] = d.id;
            else of[p] = d.id;
        });
    });
    const prefixes = Object.keys(pre).sort(function (a, b) {
        return b.length - a.length || (a < b ? 1 : -1);
    });
    return function domainOf(file) {
        if (of[file]) return of[file];
        for (let i = 0; i < prefixes.length; i += 1) {
            if (file.indexOf(prefixes[i]) === 0) return pre[prefixes[i]];
        }
        return null;
    };
}

function previewCut(productRoot, files, cycleOwner) {
    if (path.resolve(productRoot) !== path.resolve(SOURCE)) throw Error('依赖预演根与产品仓不符');
    const edits = new Map();
    for (const [file, bag] of Object.entries(files)) {
        if (!bag.dirty || !/^content\/(?:.+\.js|version-lists\/js-[^/]+\.php)$/i.test(file)) continue;
        if (/\/(?:vendor|three|node_modules)\/|\.min\.js$/i.test(file)) continue;
        if (path.posix.normalize(file)!==file || file.includes('\\') || typeof bag.text!=='string')
            throw Error('依赖预演路径或正文无效');
        edits.set(file,bag.text);
    }
    if (!edits.size) return null;
    const profile = registeredGraph();
    const summary = main(edits,cycleOwner,profile);
    const ratchet = require('./lib/dep-ratchet.cjs');
    const base = profile ? profile.baseline : ratchet.readBaseline(fs.readFileSync(path.join(ROOT,'regression/domains/dep-baseline.json'),'utf8'));
    const verdict = ratchet.judge(summary,base);
    return {...verdict,summary};
}

function main(edits,cycleOwner,profile = registeredGraph()) {
    const topN = Number(argVal('top', 20)) || 20;
    const asJson = process.argv.indexOf('--json') >= 0;
    const domainOf = loadDomains(profile);
    const files = walk(CONTENT, []);

    const builtins = loadBuiltins(!!edits,profile);
    if (edits) for (const file of edits.keys()) {
        const abs = path.join(SOURCE,file);
        if (/\.js$/i.test(file) && !files.includes(abs)) files.push(abs);
    }
    const classic = loadClassicScripts(edits); // ② 的分母：版本清单直载的经典脚本
    const absOf = {}; // file(相对) → abs
    files.forEach(function (abs) { absOf[rel(abs)] = abs; });
    const writes = {}; // symbol -> Set(file)：真定义写者（产 def 边）
    const patchWrites = {}; // symbol -> Set(file)：覆盖式补丁写者（产 patch 边，不计尺子）
    const reads = {}; // symbol -> Set(file)
    const multi = {};
    const violations = []; // G1/G2 与注解错位：非空即硬红
    const topWrites = {}; // ② 候选：经典脚本顶层声明，只有真被 global.X 读到的名字才升成写者
    const manifests = {}; // host -> [{name, src}]：③ 的按需加载清单
    const manifestUnbacked = []; // ③ 清单承诺了名字、src 却没定义它

    files.forEach(function (abs) {
        const r = rel(abs);
        const src = edits?.get(r) ?? fs.readFileSync(abs, 'utf8');
        let m;
        const wrote = {};
        const lineStarts = buildLineIndex(src);
        const annos = patchAnnotations(src, violations);
        const consumed = {};
        WRITE_RE.lastIndex = 0;
        while ((m = WRITE_RE.exec(src))) {
            const s = m[1];
            const ln = lineOf(lineStarts, m.index);
            const anno = annos.get(ln);
            // 先写后读同文件不算读：patch 写点同样要置位，否则补丁文件自己会被算成它的读者
            wrote[s] = 1;
            if (Object.prototype.hasOwnProperty.call(builtins, s)) {
                if (!anno) continue; // 内建名 + 无注解 = 覆盖式赋值，默认不产边
                if (anno.symbol !== s) {
                    violations.push(r + ':' + ln + ' 注解写的是 ' + anno.symbol + '，实际覆盖的是 ' + s);
                    continue;
                }
                consumed[ln] = 1;
                (patchWrites[s] = patchWrites[s] || new Set()).add(r);
                continue;
            }
            if (anno) {
                violations.push(r + ':' + ln + ' @patch-global: ' + s + ' —— 不在内建名白名单（G1：注解只对内建名生效）');
                consumed[ln] = 1;
            }
            (writes[s] = writes[s] || new Set()).add(r);
        }
        annos.forEach(function (a, ln) {
            if (!consumed[ln]) {
                violations.push(r + ':' + ln + ' 注解 @patch-global: ' + a.symbol + ' 的正下方不是覆盖式赋值（注解放错位置）');
            }
        });
        if (classic[r] && !startsWithIife(src)) {
            TOPDEF_RE.lastIndex = 0;
            while ((m = TOPDEF_RE.exec(src))) {
                const s = m[1];
                if (Object.prototype.hasOwnProperty.call(builtins, s)) continue;
                (topWrites[s] = topWrites[s] || new Set()).add(r);
            }
        }
        /* 2026-11-25（岛脚本基址改成运行时拼接后）：清单一侧的 src 不再是纯字面量，形如
           `String((global.TENONRAIL_CONTENT_CONFIG || {}).contentJsBase || 'js/') + 'vue-islands/x-bridge.js'`。
           两条正则都只认字面量/标识符，于是 47 个岛全落 manifestUnbacked、按需加载边也失配。
           解析前先把这种动态形态**归一回真实文件路径**；基址怎么拼不影响「这是哪一件」。 */
        const srcNorm = String(src).replace(
            /String\(\(global\.TENONRAIL_CONTENT_CONFIG \|\| \{\}\)\.contentJsBase \|\| 'js\/'\)\s*\+\s*'(vue-islands\/[A-Za-z0-9._-]+\.js)'/g,
            "'content/js/$1'"
        );
        const consts = {};
        SRC_CONST_RE.lastIndex = 0;
        while ((m = SRC_CONST_RE.exec(srcNorm))) consts[m[1]] = m[2];
        /* 原样（未归一）能解析出的条目＝静态条目；只给它们造 def 边，
           保证与第二套算法（plan-impact R1）边数不漂。动态基址条目只用于「清单兑现/按需加载边」。 */
        const staticNames = {};
        SRC_CONST_RE.lastIndex = 0;
        const constsRaw = {};
        while ((m = SRC_CONST_RE.exec(src))) constsRaw[m[1]] = m[2];
        MANIFEST_RE.lastIndex = 0;
        while ((m = MANIFEST_RE.exec(src))) {
            const raw = m[2] || constsRaw[m[3]] || '';
            if (raw) staticNames[m[1]] = 1;
        }
        MANIFEST_RE.lastIndex = 0;
        while ((m = MANIFEST_RE.exec(srcNorm))) {
            const t = String(m[2] || consts[m[3]] || '').replace(/^\/+/, '');
            (manifests[r] = manifests[r] || []).push({
                name: m[1],
                src: t,
                dynamic: !staticNames[m[1]],
            });
        }
        READ_RE.lastIndex = 0;
        while ((m = READ_RE.exec(src))) {
            const s = m[1];
            if (wrote[s]) continue;
            if (inCommentLine(src, lineStarts, m.index)) continue;
            (reads[s] = reads[s] || new Set()).add(r);
        }
    });

    // G2：注解与白名单条目一一对应——缺条目在上面按 G1 报，僵尸条目在这里报
    Object.keys(builtins).forEach(function (s) {
        const declared = (builtins[s].patches || []).map(function (p) { return String(p).replace(/\\/g, '/'); });
        const actual = patchWrites[s] ? Array.from(patchWrites[s]).sort() : [];
        declared.forEach(function (f) {
            if (actual.indexOf(f) < 0) {
                violations.push('白名单件 ' + s + ' 列了 ' + f + '，但该文件里没有对应注解（僵尸条目）');
            }
        });
        actual.forEach(function (f) {
            if (declared.indexOf(f) < 0) {
                violations.push(f + ' 有 ' + s + ' 的注解，但白名单件没列该文件（G2：缺条目）');
            }
        });
    });

    if (violations.length) {
        if (edits) throw Error('补丁注解校验失败 '+violations.slice(0,3).join('、'));
        console.error('[dep-graph] 补丁注解校验失败（' + violations.length + ' 条）：');
        violations.forEach(function (v) { console.error('  - ' + v); });
        console.error('[dep-graph] 规则见 docs/wip/_drafts/B2注解格式与edges-full共存设计-2026-11-08.md §5');
        process.exit(2);
    }

    // ② 顶层声明只是候选：只有真被 global.X / window.X 读到的名字才是公共面。
    //    不筛会把每个经典脚本里的 state/mods 这类同名局部量都算成写者，多写者读数立刻失真。
    Object.keys(topWrites).forEach(function (sym) {
        if (!reads[sym] || !reads[sym].size) return;
        topWrites[sym].forEach(function (f) { (writes[sym] = writes[sym] || new Set()).add(f); });
    });
    // ③ 清单声明的全局名：src 自己真定义它才算写者（承诺不兑现只留按需加载边，并记进 manifestUnbacked）。
    Object.keys(manifests).forEach(function (host) {
        manifests[host].forEach(function (it) {
            const abs = it.src ? absOf[it.src] : null;
            if (!abs) { manifestUnbacked.push(host + ' -> ' + (it.src || '(空)')); return; }
            let tsrc = '';
            try { tsrc = edits?.get(it.src) ?? fs.readFileSync(abs, 'utf8'); } catch (e) { manifestUnbacked.push(host + ' -> ' + it.src); return; }
            if (!declaresGlobal(tsrc, it.name)) { manifestUnbacked.push(host + ' -> ' + it.src + ' 未定义 global.' + it.name); return; }
            if (!reads[it.name] || !reads[it.name].size) return;
            (writes[it.name] = writes[it.name] || new Set()).add(it.src);
        });
    });

    Object.keys(writes).forEach(function (s) {
        if (writes[s].size > 1) multi[s] = writes[s].size;
    });

    const adj = {}; // file -> Set(file)：只含 def 边（patch 边不参与环——补丁不是模块耦合）
    const edgeList = []; // 逐条符号边 { w, r, s, kind }：含 patch，供 --impact 用
    let edgeCount = 0; // 只计 def（尺子口径）
    let patchEdgeCount = 0;
    let scriptEdgeCount = 0;
    const crossPairs = {}; // 只计 def

    function emit(sym, writers, kind) {
        const rs = reads[sym] ? Array.from(reads[sym]) : [];
        writers.forEach(function (w) {
            rs.forEach(function (rd) {
                if (w === rd) return;
                edgeList.push({ w: w, r: rd, s: sym, kind: kind });
                if (kind !== 'def') { patchEdgeCount += 1; return; }
                (adj[w] = adj[w] || new Set()).add(rd);
                edgeCount += 1;
                const dw = domainOf(w) || '(unmapped)';
                const dr = domainOf(rd) || '(unmapped)';
                if (dw !== dr) {
                    const k = dw + ' -> ' + dr;
                    crossPairs[k] = (crossPairs[k] || 0) + 1;
                }
            });
        });
    }

    Object.keys(writes).forEach(function (s) { emit(s, Array.from(writes[s]), 'def'); });
    Object.keys(patchWrites).forEach(function (s) { emit(s, Array.from(patchWrites[s]), 'patch'); });
    // 按需加载边（③）：w=被加载件、r=装载它的宿主。只进 edgeList，不进 adj/edgeCount/crossPairs。
    Object.keys(manifests).forEach(function (host) {
        manifests[host].forEach(function (it) {
            if (!it.src || !absOf[it.src] || it.src === host) return;
            edgeList.push({ w: it.src, r: host, s: '@script', kind: 'script' });
            scriptEdgeCount += 1;
        });
    });

    // —— 逐边输出（--edges-full）：多符号分行，不覆盖 ——
    // K38 契约登记与 S6 --impact 共用此底座。旧实现用 edgeSym 的「写者->读者」拼接键做对象聚合，
    // 同一对文件由多个符号撑起时只剩最后一个（坑 #20 的形态），所以拿它登记是半份账。
    // 注：这段说明刻意不写旧代码原文——`regression/local/s6-impact.cjs` 有一条禁形正则盯着
    // 「不许退回对象键聚合」，注释里写原文会让那条禁形假红（坑 #21 的镜像：注释不是代码）。
    if (!edits && process.argv.indexOf('--edges-full') >= 0) {
        if (asJson) {
            process.stdout.write(JSON.stringify(edgeList.map(function (e) {
                var dw = domainOf(e.w) || '(unmapped)';
                var dr = domainOf(e.r) || '(unmapped)';
                return {
                    writer: e.w,
                    reader: e.r,
                    symbol: e.s,
                    writerDomain: dw,
                    readerDomain: dr,
                    crossDomain: dw !== dr, // 物理事实：patch 行照报（两文件确实不同域）
                    kind: e.kind, // 'def' | 'patch'
                    counted: e.kind === 'def' // 尺子口径：凡算 edges/cross/maxScc 一律只统计 counted
                };
            }), null, 2) + '\n');
            return;
        }
        // def 行三列不变（`awk -F'\t' '$3==...'` 判据位置不许动）；patch 行追加第四列
        edgeList.forEach(function (e) {
            console.log(e.w + '\t' + e.r + '\t' + e.s + (e.kind === 'def' ? '' : '\t' + e.kind));
        });
        return;
    }

    // —— 单文件影响面（--impact=<file>）：列出该文件作为写者的全部读者，多符号分行 ——
    const impactFile = edits ? null : argVal('impact', null);
    if (impactFile) {
        const target = String(impactFile).replace(/\\/g, '/');
        const known = files.map(rel);
        if (known.indexOf(target) < 0) {
            console.error('[impact] 文件不在图里：' + target);
            console.error('[impact] 路径须相对仓库根、正斜杠，例：--impact=content/js/native/native-ota.js');
            process.exitCode = 2;
            return;
        }
        const rows = edgeList.filter(function (e) { return e.w === target; });
        const byReader = {};
        let scriptRows = 0;
        rows.forEach(function (e) {
            if (e.kind === 'script') scriptRows += 1;
            (byReader[e.r] = byReader[e.r] || []).push(e.s);
        });
        const readers = Object.keys(byReader).sort();
        if (asJson) {
            process.stdout.write(JSON.stringify({
                file: target,
                readers: readers.length,
                symbolEdges: rows.length,
                scriptEdges: scriptRows,
                edges: readers.map(function (r) {
                    return { reader: r, symbols: byReader[r].slice().sort() };
                })
            }, null, 2) + '\n');
            return;
        }
        console.log('[impact] ' + target + '  domain=' + (domainOf(target) || '(unmapped)'));
        console.log('[impact] readers=' + readers.length + ' symbolEdges=' + rows.length
            + (scriptRows ? ' 按需加载边=' + scriptRows : '')
            + (rows.length === 0 ? '  (无读者：改这个文件不牵其它文件)' : ''));
        readers.forEach(function (r) {
            byReader[r].slice().sort().forEach(function (s) {
                // [door] 是近似：门牌符号按命名约定（Sdy*Door）判定，不是真实的调用链分析
                if (s === '@script') { console.log('  ' + r + '  <= [按需加载]'); return; }
                console.log('  ' + r + '  <= ' + s + (/Door$/.test(s) ? '  [door]' : ''));
            });
        });
        return;
    }

    // 强连通分量（Tarjan 迭代版）：环的口径＝非平凡 SCC 的节点数与最大分量
    const index = {};
    const low = {};
    const onStack = {};
    const tarjanStack = [];
    const sccs = [];
    let seq = 0;
    Object.keys(adj).forEach(function (root) {
        if (index[root] !== undefined) return;
        const work = [[root, 0]];
        while (work.length) {
            const frame = work[work.length - 1];
            const node = frame[0];
            if (frame[1] === 0) {
                index[node] = seq;
                low[node] = seq;
                seq += 1;
                tarjanStack.push(node);
                onStack[node] = true;
            }
            const outs = adj[node] ? Array.from(adj[node]) : [];
            let advanced = false;
            while (frame[1] < outs.length) {
                const next = outs[frame[1]];
                frame[1] += 1;
                if (index[next] === undefined) {
                    work.push([next, 0]);
                    advanced = true;
                    break;
                }
                if (onStack[next]) low[node] = Math.min(low[node], index[next]);
            }
            if (advanced) continue;
            if (low[node] === index[node]) {
                const comp = [];
                let w;
                do {
                    w = tarjanStack.pop();
                    onStack[w] = false;
                    comp.push(w);
                } while (w !== node);
                sccs.push(comp);
            }
            work.pop();
            if (work.length) {
                const parent = work[work.length - 1][0];
                low[parent] = Math.min(low[parent], low[node]);
            }
        }
    });
    const nontrivialScc = sccs.filter(function (c) { return c.length > 1; });
    const intraDomainSccs = nontrivialScc.filter(function (c) {
        const d = domainOf(c[0]);
        return !!d && c.every(function (f) { return domainOf(f) === d; });
    });
    const intraDomainSccCount = intraDomainSccs.length;
    const intraDomainSccNodes = intraDomainSccs.reduce(function (a, c) { return a + c.length; }, 0);
    const intraDomainMaxScc = intraDomainSccs.length ? intraDomainSccs[0].length : 0;
    nontrivialScc.sort(function (a, b) { return b.length - a.length; });
    const sccNodes = nontrivialScc.reduce(function (a, c) { return a + c.length; }, 0);
    const maxScc = nontrivialScc.length ? nontrivialScc[0].length : 0;

    const unmapped = files.map(rel).filter(function (f) { return !domainOf(f); });
    // 「有多少符号被人写过」= writes ∪ patchWrites：patch 也是写点，口径不该被分类动作影响
    const syms = Object.keys(writes).concat(Object.keys(patchWrites).filter(function (s) {
        return !Object.prototype.hasOwnProperty.call(writes, s);
    }));

    const summary = {
        files: files.length,
        symbolsWithWrites: syms.length,
        edges: edgeCount,
        patchEdges: patchEdgeCount,
        scriptEdges: scriptEdgeCount,
        classicScripts: Object.keys(classic).length,
        manifestUnbacked: manifestUnbacked.slice().sort(),
        sccCount: nontrivialScc.length,
        intraDomainSccCount: intraDomainSccCount,
        intraDomainSccNodes: intraDomainSccNodes,
        intraDomainMaxScc: intraDomainMaxScc,
        sccNodes: sccNodes,
        maxScc: maxScc,
        largestSccSample: nontrivialScc.length ? nontrivialScc[0].slice(0, 5) : [],
        multiWriterSymbols: Object.keys(multi).length,
        unmappedFiles: unmapped.length,
        crossDomainEdges: Object.values(crossPairs).reduce(function (a, b) { return a + b; }, 0),
        topCrossDomain: Object.keys(crossPairs).sort(function (a, b) { return crossPairs[b] - crossPairs[a]; }).slice(0, topN)
            .map(function (k) { return { pair: k, n: crossPairs[k] }; }),
        topMultiWriter: Object.keys(multi).sort(function (a, b) { return multi[b] - multi[a]; }).slice(0, topN)
            .map(function (k) { return { symbol: k, writers: multi[k] }; })
    };

    if (edits && cycleOwner) {
        const group=nontrivialScc.find(c=>c.includes(cycleOwner)) || [];
        summary.cycleMembers=group.filter(file=>file===cycleOwner || adj[file]?.has(cycleOwner)
            || adj[cycleOwner]?.has(file)).sort();
    }
    if (edits && profile) {
        // 独立项目逐项比较实际读写端，边数不变也不能偷换读者、补丁或契约。
        const proof = JSON.stringify({reads,writes,manifests,patchWrites,edgeList},
            (_,value) => value instanceof Set ? [...value].sort() : value);
        summary.contractSha256 = require('node:crypto').createHash('sha256').update(proof).digest('hex');
    }
    if (edits) return summary;
    if (asJson) {
        process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
        return;
    }
    console.log('[dep-graph] files=' + summary.files + ' symbols=' + summary.symbolsWithWrites
        + ' edges=' + summary.edges + ' patchEdges=' + summary.patchEdges
        + ' scriptEdges=' + summary.scriptEdges + ' classic=' + summary.classicScripts
        + ' sccCount=' + summary.sccCount
        + ' sccNodes=' + summary.sccNodes + ' maxScc=' + summary.maxScc
        + ' multiWriter=' + summary.multiWriterSymbols + ' unmapped=' + summary.unmappedFiles
        + ' crossDomainEdges=' + summary.crossDomainEdges);
    if (summary.manifestUnbacked.length) {
        console.log('[dep-graph] 清单承诺了但 src 没定义的名字（只留按需加载边，不造 def 边）：');
        summary.manifestUnbacked.forEach(function (x) { console.log('  ' + x); });
    }
    console.log('[dep-graph] top cross-domain:');
    summary.topCrossDomain.forEach(function (x) { console.log('  ' + x.pair + ' ×' + x.n); });
    console.log('[dep-graph] top multi-writer symbols:');
    summary.topMultiWriter.forEach(function (x) { console.log('  ' + x.symbol + ' ×' + x.writers); });
    if (summary.maxScc) {
        console.log('[dep-graph] largest SCC sample:');
        console.log('  ' + summary.largestSccSample.join(', '));
    }
}

function fileWroteSymbol(src, symbol) {
    var re = new RegExp(WRITE_RE.source, 'g');
    var m;
    while ((m = re.exec(src))) {
        if (m[1] === symbol) return true;
    }
    return false;
}

function fileReadsSymbol(src, symbol) {
    if (fileWroteSymbol(src, symbol)) return false;
    var re = new RegExp(READ_RE.source, 'g');
    var m;
    while ((m = re.exec(src))) {
        if (m[1] === symbol) return true;
    }
    return false;
}

module.exports = {
    registeredGraph, previewCut,
    lineOf,
    WRITE_RE: WRITE_RE,
    READ_RE: READ_RE,
    fileWroteSymbol: fileWroteSymbol,
    fileReadsSymbol: fileReadsSymbol
};

if (require.main === module) main();
