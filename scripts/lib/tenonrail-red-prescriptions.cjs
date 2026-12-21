#!/usr/bin/env node
'use strict';
/**
 * 修红处方库（2026-11-20f）
 *
 * 病：修红这件事一直靠人记——红是一段文字，怎么修散在四五个地方
 *     （`tenonrail-self-heal` 的 ACTIONS、`tenonrail-work-report` 的 SIGNAL_ROUTES、各手册、人的脑子）。
 *     同一个「跨域边涨了」，今天要现查 `--raise` 的参数，明天又查一遍。
 *
 * 法：红文本 → 处方（一条红一段可粘命令，参数尽量从红文本里解析出来）。
 *     三类边界沿用既有拍板，不新开口子：
 *       auto    绿区、且动作不改产品/不放宽棘轮 —— 可由 `--heal --apply` 真跑；
 *       human*  改产品件、抬顶（放宽棘轮）、改判据 —— 只给「参数已填好的命令 + 缺什么」；
 *       rerun   账过期/报告过期 —— 给重跑命令，不叫「修」。
 *
 * 归属：进化机的零件（不是第九台机器）。可自动修法由 **修红器** 执行：
 *       `scripts/tenonrail-red-repair-machine.cjs`（进化机/heal-loop 固定调用）。
 *       本库仍供「转人」处方与参数填空；`--prescribe "<红文本>"` 单查。
 *
 * 用法：
 *   node scripts/lib/tenonrail-red-prescriptions.cjs                     列全部处方
 *   node scripts/lib/tenonrail-red-prescriptions.cjs "<红文本>" [--json]   查一条
 */
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

/** 从红文本里抓数字：to 取最大值、base 取最小值（两种措辞都能覆盖，抓不到就留空让人填）。 */
function numsOf(text) {
  const ns = (String(text || '').match(/\d{2,6}/g) || []).map(Number);
  if (!ns.length) return { to: '', base: '' };
  return { to: String(Math.max.apply(null, ns)), base: String(Math.min.apply(null, ns)) };
}

function suiteOf(text) {
  const m = String(text || '').match(/regression\/local\/([a-z0-9-]+)\.cjs/) || String(text || '').match(/(?:套件|suite)[：:\s]*([a-z][a-z0-9-]{2,})/);
  return m ? m[1] : '';
}

/**
 * 处方表。顺序即优先级：先命中先返回。
 * build(blob) → { cmd, verify, missing[], why }
 */
const PRESCRIPTIONS = [
  /* ── 排障机的未建层剧本（机器件缺口；2026-11-25 实战补）────────
     非自动：补层=改机器件判据语义，须变异自证 + 监督方/施工口，不能 --heal 抹绿。 */
  { id: 'debug-layer-gap', auto: false, zone: 'gray',
    match: /未建层剧本|层=unknown|缺层剧本零件|排障机.*层剧本/i,
    build: function (blob) {
      return {
        cmd: 'node scripts/tenonrail-daily-debug.cjs --hours=0.5（定层点名）→ 在 scripts/lib/tenonrail-root-layer.cjs 补 LAYER_KEYS/classify 剧本 + 补自检 → node scripts/tenonrail-daily-debug.cjs --self-check（变异自证）→ 重跑同窗排障（收工账自动消账）',
        verify: 'node scripts/tenonrail-daily-debug.cjs --self-check && node scripts/tenonrail-daily-debug.cjs --hours=0.5 2>&1 | grep "层=unknown" | wc -l（应下降）',
        missing: [],
        why: '未建层剧本是 scripts/lib 机器件缺口：补层要变异自证，走施工口；不是产品稿、不涂绿',
      };
    } },

  /* ── 可自动（绿区，动作不碰产品、不放宽棘轮）────────────────── */
  { id: 'suite-shape', auto: true, zone: 'green',
    /* 收紧：原先只写 /未登记/，会把「未登记的跨域边」误判成套件形状（那是抬顶类）。 */
    match: /套件.*(未登记|漏注册)|未登记.*套件|没打标签|缺机器标记|name.*前缀|套件形状|ci-subset|suite-labels|run\.cjs 注册/i,
    build: function (blob) {
      const n = suiteOf(blob);
      return {
        cmd: 'node scripts/tenonrail-suite-machine.cjs --repair ' + (n || '<套件名>'),
        verify: 'node scripts/tenonrail-suite-machine.cjs --check ' + (n || '<套件名>'),
        missing: n ? [] : ['<套件名>（红文本里没带 suite 名）'],
        why: '套件三道账/名字前缀由套件机一次补齐，判据内容不代改',
      };
    } },

  /* ── 抬顶：放宽棘轮，必须人点头 ─────────────────────────────── */
  { id: 'dep-raise-cross', auto: false, zone: 'human-raise',
    match: /crossDomainEdges|跨域边/i,
    build: function (blob) {
      const ra = require('./tenonrail-red-policy.cjs').raiseOf(blob) || {};
      return {
        cmd: 'node scripts/tenonrail-dep-baseline.cjs --raise --key=crossDomainEdges --to=' + (ra.to || '<现读>')
          + ' --knife=<刀名> --why="<为什么涨>" --write',
        verify: 'node regression/run.cjs local --only=dep-graph',
        missing: ['--knife=<刀名>', '--why="<为什么涨>"'],
        why: '抬顶＝放宽棘轮：要么消掉新增边，要么申报后抬顶（带 knife 与理由）',
      };
    } },
  { id: 'dep-raise-scc', auto: false, zone: 'human-raise',
    match: /sccNodes|maxScc|SCC|大团/i,
    build: function (blob) {
      const ra = require('./tenonrail-red-policy.cjs').raiseOf(blob) || {};
      return {
        cmd: 'node scripts/tenonrail-dep-baseline.cjs --raise --key=sccNodes --to=' + (ra.to || '<现读>')
          + ' --knife=<刀名> --why="<为什么涨>" --write（maxScc 同值）',
        verify: 'node regression/run.cjs local --only=dep-graph',
        missing: ['--knife=<刀名>', '--why="<为什么涨>"'],
        why: 'SCC 涨通常是「新增边把节点拉进大团」，与 dep-raise-cross 同源，先看那 5 条边',
      };
    } },
  { id: 'suite-ceiling', auto: false, zone: 'human-raise',
    match: /只减不增|套页数/i,
    build: function () {
      return {
        cmd: '改 regression/local/suite-name-forbid-survive.cjs 的上限（229）——套件数上限只许人调',
        verify: 'node regression/run.cjs local --only=suite-name-forbid-survive',
        missing: ['<新上限>', '<为什么涨>'],
        why: '套件数上限是防膨胀的闸，抬它等于改判据',
      };
    } },

  { id: 'contract-raise', auto: false, zone: 'human-raise',
    match: /未登记.*(跨域|边)|申报表|registry/i,
    build: function (blob) {
      const n = numsOf(blob);
      return {
        cmd: '补申报表（条数 ' + (n.to || '<现读>') + '，要写为什么新增这些边），再按 dep-raise-cross 抬顶',
        verify: 'node regression/run.cjs local --only=contract-registry',
        missing: ['<每条边的申报理由>'],
        why: '新增跨域边要申报（带理由），不是放宽判据',
      };
    } },

  /* ── 改产品件：机器只给「走哪条路」 ─────────────────────────── */
  { id: 'empty-catch', auto: false, zone: 'human-product',
    match: /空\s*catch|catch\s*ignore/i,
    build: function (blob) {
      const mCur = /现\s*[:：]?\s*(\d+)/.exec(blob) || /现读\s*(\d+)/.exec(blob);
      const mBase = /基线\s*[:：]?\s*(\d+)/.exec(blob);
      const pair = (mBase ? mBase[1] : '705') + '→' + (mCur ? mCur[1] : '<现读>');
      return {
        cmd: '两条路：①改产品件（走写稿机 --seed→--fill→--deliver，再落刀）②重开方案改 debt 基线 '
          + pair + '（要 knife+why）',
        verify: 'node regression/run.cjs local --only=debt-freeze',
        missing: ['<选①还是②>'],
        why: '产品件新增空 catch：机器不代改产品，也不替人决定抬基线',
      };
    } },
  { id: 'product-fail', auto: false, zone: 'human-product',
    match: /断言红|产品.*(行为|不符)|点击无响应|paid notify/i,
    build: function (blob) {
      return {
        cmd: '看断言原文，判「改产品」还是「改断言」：node scripts/tenonrail-daily-debug.cjs --text "<套件名>"',
        verify: '',
        missing: ['<人判：改产品 or 改断言>'],
        why: '产品行为与断言不符，机器不替人拍板',
      };
    } },

  /* ── 流程/并发：入库被拦、闸拦住 —— 不是代码坏，别引施工口 ── */
  { id: 'commit-blocked', auto: false, zone: 'human-flow',
    match: /入库未绿|点名提交|暂存面|pre-commit|树不干净|treeDirty/i,
    build: function () {
      return {
        cmd: 'git status --short 看暂存面（是不是别人的件/手改稿）；本笔只提交自己的路径：'
          + 'git commit -m "<刀名>" -- <路径>',
        verify: '重跑收工那条命令（如 --deliver / --once）',
        missing: ['<本笔要提交的路径>'],
        why: '入库被拦是并发窗或手改稿，不是写稿机代码坏——别去改 scripts',
      };
    } },
  { id: 'gate-mismatch', auto: false, zone: 'human-gate',
    match: /闸.*(误判|拦住|拖死)|ready 红|gate FAIL|全仓闸|假红|假绿/i,
    build: function () {
      return {
        cmd: 'node scripts/tenonrail-plan-gate.cjs --cut-guard <稿>（先拿闸口径，再判是误判还是真红）',
        verify: 'node scripts/tenonrail-plan-gate.cjs --cut-guard <稿>',
        missing: ['<稿路径>'],
        why: '闸红先读判据；禁止打开闸源码消红',
      };
    } },

  /* ── 账/报告过期：给重跑，不叫修 ───────────────────────────── */
  { id: 'stale-clean', auto: false, zone: 'rerun',
    match: /报告过期|过期报告|clean.*head|旧账不采信/i,
    build: function () {
      return {
        cmd: 'node scripts/tenonrail-ci-clean-smoke.cjs（全量 527 套件，非沙箱跑）',
        verify: 'node scripts/lib/tenonrail-clean-reds.cjs',
        missing: [],
        why: '过期快照只作线索：先重跑再谈修，否则修的是历史',
      };
    } },
  { id: 'half-archive', auto: true, zone: 'green',
    match: /半截|缺 manifest\.json|\.partial/i,
    build: function () {
      return {
        cmd: 'node scripts/tenonrail-self-heal.cjs --apply（sweepPartials）',
        verify: 'node scripts/tenonrail-rollback-shadow.cjs --check',
        missing: [],
        why: '半截归档是残渣，清掉即可（已在 self-heal 的 ACTIONS 里）',
      };
    } },
  { id: 'roster-drift', auto: true, zone: 'green',
    match: /clean total[^|]*不符|账不同步|ranList|名单基线/i,
    build: function () {
      return {
        cmd: 'node scripts/tenonrail-clean-roster-sync.cjs',
        verify: 'node scripts/tenonrail-ship-machine.cjs --status',
        missing: [],
        why: '账与树同步（已在 self-heal 的 ACTIONS 里）',
      };
    } },

  /* ── 工具自身/环境：改机器代码，走施工口 ──────────────────── */
  { id: 'tool-anomaly', auto: false, zone: 'human-code',
    match: /MODULE_NOT_FOUND|Cannot find module|TypeError|工具自身|undefined is not/i,
    build: function () {
      return {
        cmd: 'node scripts/lib/tenonrail-edit-guard.cjs --check <文件> --from <首行> --to <尾行>，改完 --verify 记账',
        verify: 'node scripts/lib/tenonrail-edit-guard.cjs --self-check',
        missing: ['<文件与行号>'],
        why: '机器代码异常：走施工口，改完必须变异自证',
      };
    } },
  { id: 'env-anomaly', auto: false, zone: 'human-env',
    match: /沙箱|写盘慢|锁残留|端口占用|TENONRAIL_DEPLOY_DAEMON|safe-delete/i,
    build: function () {
      return {
        cmd: 'node scripts/tenonrail-env-capability.cjs（先判环境是否合格，再谈是不是产品红）',
        verify: 'node scripts/tenonrail-env-capability.cjs',
        missing: [],
        why: '环境不合格时所有红都不可信：先净环境重跑',
      };
    } },
];

/** 红 → 处方（抓不到就返回 null，调用方照旧「转人」）。 */
function prescribe(input) {
  const blob = String((input && (input.blob || input.text || input.message || input)) || '');
  for (let i = 0; i < PRESCRIPTIONS.length; i += 1) {
    const p = PRESCRIPTIONS[i];
    if (!p.match.test(blob)) continue;
    const b = p.build(blob) || {};
    let prevent = b.prevent || '';
    if (!prevent) {
      try {
        prevent = require('./tenonrail-red-repair-prevent.cjs').prescriptionPreventForId(p.id);
      } catch (ePr) { prevent = 'node regression/run.cjs local --only=red-prevention-guards'; }
    }
    return {
      id: p.id, auto: p.auto === true, zone: p.zone,
      cmd: b.cmd || '', verify: b.verify || '', prevent: prevent,
      missing: Array.isArray(b.missing) ? b.missing : [],
      why: b.why || '',
      /* 参数齐了没有：缺参数就只能人补，机器不猜 */
      ready: !(Array.isArray(b.missing) && b.missing.length),
    };
  }
  return null;
}

module.exports = { ROOT: ROOT, PRESCRIPTIONS: PRESCRIPTIONS, prescribe: prescribe, numsOf: numsOf, suiteOf: suiteOf };

if (require.main === module) {
  const argv = process.argv.slice(2);
  const text = argv.filter(function (a) { return a.charAt(0) !== '-'; }).join(' ');
  if (argv.indexOf('--json') >= 0) {
    process.stdout.write(JSON.stringify(text ? prescribe({ blob: text }) : PRESCRIPTIONS.map(function (p) { return { id: p.id, auto: p.auto, zone: p.zone }; }), null, 2) + '\n');
  } else if (text) {
    const p = prescribe({ blob: text });
    if (!p) { console.log('[处方] 没有匹配（未登记的红类：先补 PRESCRIPTIONS，别猜）'); process.exit(0); }
    console.log('[处方] ' + p.id + '（' + p.zone + '，' + (p.auto ? '可自动' : '转人') + '）');
    console.log('  命令：' + p.cmd);
    if (p.verify) console.log('  自证：' + p.verify);
    if (p.missing.length) console.log('  还缺：' + p.missing.join(' '));
    console.log('  理由：' + p.why);
    if (p.prevent) console.log('  防红：' + p.prevent);
  } else {
    console.log('[处方库] ' + PRESCRIPTIONS.length + ' 条');
    PRESCRIPTIONS.forEach(function (p) {
      console.log('  ' + String(p.id).padEnd(18) + String(p.zone).padEnd(15) + (p.auto ? '可自动' : '转人'));
    });
  }
}
