'use strict';
/**
 * 模拟器套件 · 内容对账。用公开 work.php 的标题/正文当字幕与标题的 oracle。
 * 取不到（站点慢/挂了）就 checked=false，只报「未核」，不冒充“匹配”。
 */
const https = require('https');

const BASE = 'https://example.com/your-project';
const cache = {};

function httpJson(url, timeoutMs) {
    return new Promise(function (resolve) {
        const req = https.get(url, { headers: { Accept: 'application/json' }, timeout: timeoutMs || 8000 }, function (res) {
            let b = '';
            res.on('data', function (c) { b += c; });
            res.on('end', function () {
                if (res.statusCode !== 200) return resolve(null);
                try { resolve(JSON.parse(b)); } catch (e) { resolve(null); }
            });
        });
        req.on('timeout', function () { req.destroy(); resolve(null); });
        req.on('error', function () { resolve(null); });
    });
}

async function getWork(id) {
    id = String(id || '');
    if (!id) return null;
    if (cache[id] !== undefined) return cache[id];
    const j = await httpJson(BASE + '/api/content/work.php?id=' + encodeURIComponent(id) + '&include_lyrics=1', 8000);
    const w = j && (j.data || j.work || j);
    cache[id] = w && (w.id || w.title || w.full_title) ? w : null;
    return cache[id];
}

function norm(s) {
    return String(s || '').replace(/[\s\p{P}\p{S}]/gu, '');
}

function stripTags(s) {
    return String(s || '').replace(/<[^>]*>/g, ' ');
}

function firstText(work) {
    if (!work) return '';
    /* 正文是播放器实际显示的那一列；rec_text 常是单句名句/评语，不能拿来当首行。 */
    const cand = work.yuanwen || work.rec_text || '';
    if (cand) return stripTags(cand);
    if (Array.isArray(work.lyrics)) {
        for (let i = 0; i < work.lyrics.length; i++) {
            const x = work.lyrics[i];
            if (x && (x.text || x.line)) return String(x.text || x.line);
        }
    }
    if (work.lyrics && typeof work.lyrics === 'string') return work.lyrics.split(/\r?\n/)[0];
    return '';
}

async function match(id, title, subtitleText, opts) {
    opts = opts || {};
    const work = await getWork(id);
    if (!work) return { checked: false, reason: 'no-work-oracle', titleOk: false, textOk: false };
    const workTitle = String(work.full_title || work.title || '');
    const t = norm(title);
    const wt = norm(workTitle);
    const titleOk = !!(t && wt && (t.indexOf(wt) >= 0 || wt.indexOf(t) >= 0));
    const expect = norm(firstText(work)).slice(0, 24);
    const got = norm(subtitleText);
    /* 音频开场白会先读“诗名，作者，朝代”，SRT 第一条就是它；它也是合法字幕。 */
    const intro = norm(String(work.title || ''));
    const introOk = !!(intro && got && got.indexOf(intro) >= 0);
    let textOk = (expect && got)
        ? (got.indexOf(expect) >= 0 || expect.indexOf(got.slice(0, 24)) >= 0 || introOk)
        : null;
    if (opts.requireText && textOk !== true) textOk = false;
    return { checked: true, titleOk: titleOk, textOk: textOk, workTitle: workTitle,
        expectHead: expect.slice(0, 24), gotHead: got.slice(0, 24), introOk: introOk,
        reason: textOk === null ? 'no-subtitle-or-expect' : (textOk === false ? 'subtitle-miss' : '') };
}

module.exports = { getWork, match, firstText, norm, BASE };
