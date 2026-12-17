'use strict';
/**
 * 债封（第 6 件第一批）：空 catch 三形、非播放热点的数字 setTimeout 只减不增。
 * 基线是 2026-10-30 开刀轮从 HEAD 现算的；新增即红，并列出现值。
 * 计数口径与 scripts/tenonrail-debt-board.cjs 同源，不另写一套。
 */
const fs = require('fs');
const { repoRoot } = require('../lib/repo-root.cjs');
const board = require('../../scripts/tenonrail-debt-board.cjs');

const BASELINE = {
    catchIgnore: 705,
    catchEmptyFn: 8,
    catchEmptyBare: 16,
    hotNumeric: {
        'content/js/home/home-catalog.js': 1,
        /* 2026-11-23：D「首页首屏一致性」这一刀在 home-guji.js 加了一处 600ms 收口延时
           （听单晚到一揭就把古籍推下去，必须一次延后收口），按第 6 件口径重开基线 5→6。 */
        'content/js/home/home-guji.js': 6,
        'content/js/home/home-tabs.js': 1,
        'content/js/tenonrailHomePageLoad.js': 1,
        'content/js/tenonrailHomeRecommendKick.js': 1,
        'content/js/tenonrailHomeVideo.js': 1
    }
};

async function run() {
    const root = repoRoot();
    const lines = [];
    let ok = true;
    function pass(name, cond, detail) {
        if (cond) lines.push('[OK] ' + name + (detail ? '（' + detail + '）' : ''));
        else { ok = false; lines.push('[FAIL] ' + name + (detail ? '（' + detail + '）' : '')); }
    }
    const cat = board.catches(board.jsFiles(root));
    pass('空 catch ignore 不增', cat.all.ignore <= BASELINE.catchIgnore,
        '现 ' + cat.all.ignore + ' / 基线 ' + BASELINE.catchIgnore);
    pass('空 catch 空 function 不增', cat.all.emptyFn <= BASELINE.catchEmptyFn,
        '现 ' + cat.all.emptyFn + ' / 基线 ' + BASELINE.catchEmptyFn);
    pass('空 catch 裸空 catch(e){} 不增', cat.all.emptyBare <= BASELINE.catchEmptyBare,
        '现 ' + cat.all.emptyBare + ' / 基线 ' + BASELINE.catchEmptyBare);
    const bareKeep = {
        'content/js/tenonrailLoginModal.js': 3,
        'content/js/divineModeEarlyInit.js': 2,
        'content/js/divineModeEarlyInit/screenRotationManager.js': 1,
        'content/js/home/home-recommend.js': 1,
        'content/js/tenonrailSocialMessage.js': 1,
        'content/js/tenonrailPersonalBehavior.js': 1
    };
    let bareMiss = 0;
    board.jsFiles(root).forEach(function (abs) {
        const rel = String(abs).replace(/\\/g, '/');
        const i = rel.indexOf('content/js/');
        if (i < 0) return;
        const fileRel = rel.slice(i);
        const now = board.catches([abs]).all.emptyBare;
        const want = fileRel === 'content/js/tenonrailHomeRecommendApply.js' ? 0 : (bareKeep[fileRel] || 0);
        if (now !== want) {
            bareMiss += 1;
            pass('裸空按文件钉住 ' + fileRel, false, '现 ' + now + ' / 钉 ' + want);
        }
    });
    pass('content/js 非播放页裸空与钉住表一致', bareMiss === 0, '偏离 ' + bareMiss);
    const hot = board.hotNumericTimeouts(root);
    Object.keys(BASELINE.hotNumeric).forEach(function (fileRel) {
        const now = Number(hot.per[fileRel] || 0);
        pass('数字 setTimeout 不增 ' + fileRel, now <= BASELINE.hotNumeric[fileRel],
            '现 ' + now + ' / 基线 ' + BASELINE.hotNumeric[fileRel]);
    });
    Object.keys(hot.per).forEach(function (fileRel) {
        if (fileRel in BASELINE.hotNumeric) return;
        pass('数字 setTimeout 不得出现在新文件 ' + fileRel, false, '现 ' + hot.per[fileRel]);
    });
    const selfSrc = fs.readFileSync(__filename, 'utf8');
    pass('L2 基线不许抬：ignore 形',
        !/catchIgnore:\s*(?:7[1-9]\d|[89]\d\d|\d{4,})/.test(selfSrc));
    pass('L2 基线不许抬：裸空形',
        !/catchEmptyBare:\s*(?:1[89]|[2-9]\d|\d{3,})/.test(selfSrc));
    lines.push('[INFO] 非播放热点数字 setTimeout 合计 ' + hot.total + ' / 基线 8（第二实参非零字面数字）');
    if (!ok) {
        lines.push('[FAIL] 债封：新增了空 catch 或非播放热点数字延时。要新增须重开方案并改基线（第 6 件口径）');
    }
    return { ok: ok, lines: lines };
}

module.exports = { name: 'locks/debt-freeze', run: run };
