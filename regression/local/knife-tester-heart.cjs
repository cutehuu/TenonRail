'use strict';
/**
 * 落刀测试器：开工链末步接模拟器；维修稿只许测试器起。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const kickoff = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-kickoff-cut.cjs'), 'utf8');
const tester = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-knife-tester.cjs'), 'utf8');
const repair = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-repair-draft.cjs'), 'utf8');

function ok(msg) { return { ok: true, detail: msg }; }
function fail(msg) { return { ok: false, detail: msg }; }

function run() {
    const hits = [];
    if (!/runKnifeTest/.test(kickoff) || !/knife-test/.test(kickoff)) {
      hits.push('kickoff-cut 未接测试器末步');
    }
    if (!/tenonrail-emu-gate/.test(tester)) hits.push('测试器未调模拟器门');
    if (!/knife-close/.test(tester)) hits.push('测试器未写结案台账');
    if (!/维修稿只能由测试器起稿/.test(repair)) hits.push('维修稿人手禁 seed 文案缺失');
    const lib = require(path.join(ROOT, 'scripts/lib/tenonrail-knife-tester.cjs'));
    const sc = lib.selfCheck && lib.selfCheck();
    if (!sc || !sc.ok) hits.push('knife-tester selfCheck 红');
    const deep = require(path.join(ROOT, 'scripts/lib/tenonrail-plan-deep-root.cjs'));
    if (deep.KIND_LIST.indexOf('维修稿') < 0) hits.push('体裁表缺维修稿');
    const seed = fs.readFileSync(path.join(ROOT, 'scripts/lib/tenonrail-draft-seed.cjs'), 'utf8');
    if (!/assertTesterMaySeed/.test(seed) || !/meta\.genre === ['\"]维修稿['\"]/.test(seed)) {
      hits.push('写稿机 --seed 未禁人手维修稿');
    }
    const lane = require(path.join(ROOT, 'scripts/lib/tenonrail-plan-repair-lane.cjs'));
    const self = lane.selfTest && lane.selfTest();
    if (!self || !self.ok) hits.push('维修稿通道 selfTest 红');
    const rmd = require(path.join(ROOT, 'scripts/lib/tenonrail-repair-draft.cjs')).buildRepairMarkdown({ parentPlan: 'docs/x.md' });
    const wd = require(path.join(ROOT, 'scripts/lib/tenonrail-plan-write-shell.cjs')).checkWriteDraft(rmd);
    if (!wd.missing || wd.missing.some(function (m) { return /根因确认|修法对照|函数推演/.test(m); })) {
      hits.push('写稿写完门仍把维修稿当维修实施方案（/维修|排障/ 误入）');
    }
    if (hits.length) return { ok: false, lines: hits.map(function (h) { return '[FAIL] ' + h; }) };
    return { ok: true, lines: ['[OK] 落刀测试器+维修稿通道已咬合写稿机/落刀机'] };
}

module.exports = { name: 'local/knife-tester-heart', run: run };