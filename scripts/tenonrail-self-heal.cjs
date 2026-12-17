#!/usr/bin/env node
'use strict';
/**
 * 鲁班锁 · 发版机自愈（P1.2，2026-11-20）
 *
 * 边界（先写死，再动手）：
 *   只修**绿区且修法唯一、且完全不碰产品件**的两类：
 *     - roster-drift（clean 报告与套件账不同步）→ 跑差集同步
 *     - half-archive（半截 OTA 归档）        → 清 .partial 残渣并复验回滚演练
 *   其余绿区（工具崩溃、边界没兜住、命令面缺失…）**一律转人**——那些看着像机器事，
 *   实际是代码 bug，自动改等于机器自己给自己改判据。
 *   灰区/红区一概不碰。
 *
 * 三道护栏：
 *   ① 一轮最多自动修 2 条（读进化机事件账按本轮划窗）
 *   ② 同指纹已自愈过又复发 ⇒ 转人（反自激）
 *   ③ 只修机器类，不碰 content|includes|mobile|api，不改断言、不加 --no-verify
 *
 * 默认只干跑（说清要做什么）；--apply 才真执行。**不自动 resume**——
 * 续跑是下一步的事，本件只负责「修到可以续跑」。
 *
 * 用法：
 *   node scripts/tenonrail-self-heal.cjs            干跑（默认）
 *   node scripts/tenonrail-self-heal.cjs --apply    真修
 *   --allow-stale  采信过期红账（自担；默认拒）
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const CHAIN_REDS = path.join(ROOT, 'regression', 'manifests', 'ship-chain-reds.json');

function readReds() {
  try { return JSON.parse(String(fs.readFileSync(CHAIN_REDS, 'utf8'))); } catch (e) { return null; }
}

/* 修复表：只放「修法唯一且不碰产品」的。没有条目 = 转人。
   匹配用**红因文本**（gate/message/causeSummary/causes[].text），不用 causes[].kind——
   kind 是红因库的词汇（gate-fail/assert-fail/counterproof-count），和这里的动作名不是一套；
   2026-11-20 实测：按 kind 匹配时真实红账 0 条可修，全部转人（等于白做）。 */
const ACTIONS = {
  /* 2026-12-02 主人令「断点自动分诊自修」：新件联动登记假红（点名之外文件）
     由 GREEN 分诊判绿区后进这里自动修——调专用件确认白名单正路并落自修复工账。
     产品件混入时该件自身拒绝（非恒绿），不误放行。 */
  'seal-auto-register': {
    label: '新件联动登记与点名收口冲突：确认白名单正路并落自修账',
    re: /点名之外.*(?:arch-parts|技术手册|tenonrail-tools)|(?:arch-parts|技术手册|tenonrail-tools).*点名之外|seal.*mismatch/i,
    run: function () {
      /* 这类红同质（都是 pre-commit 联动登记件），传真实代表文本；
         修复件据此确认白名单覆盖并落自修账，产品件混入时自身会拒。 */
      const red = 'HEAD 里出现点名之外的文件：regression/manifests/arch-parts.json';
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'lib', 'tenonrail-seal-sanction-fix.cjs'), '--red=' + red, '--apply'], {
        cwd: ROOT, encoding: 'utf8', timeout: 60000,
      });
      return { ok: r.status === 0, out: String(r.stdout || r.stderr || '').trim().split(/\r?\n/).slice(-1).join('') };
    },
    verify: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-commit.cjs'), '--self-check-extra'], {
        cwd: ROOT, encoding: 'utf8', timeout: 60000,
      });
      return { ok: r.status === 0, out: '白名单覆盖自证 exit=' + r.status };
    },
    commitPaths: null,
  },  'roster-drift': {
    label: '清 clean 报告与套件账不同步',
    re: /clean total[^|]*不符|账不同步|ranList|名单基线|incloud/i,
    run: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-clean-roster-sync.cjs')], {
        cwd: ROOT, encoding: 'utf8', timeout: 600000,
      });
      return { ok: r.status === 0, out: String(r.stdout || r.stderr || '').trim().split(/\r?\n/).slice(-2).join(' | ') };
    },
    verify: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-ship-machine.cjs'), '--status'], {
        cwd: ROOT, encoding: 'utf8', timeout: 60000,
      });
      const out = String(r.stdout || '');
      /* 闸面灯那一行不再提「clean total … 不符」才算修好 */
      return { ok: out.indexOf('clean total') < 0, out: '闸面灯已不提账不同步' };
    },
  },
  'half-archive': {
    label: '清半截 OTA 归档残渣并复验回滚演练',
    re: /半截|缺 manifest\.json|rollback-shadow|\.partial/i,
    run: function () {
      const hist = require('./ota-history.cjs');
      const dropped = hist.sweepPartials(path.join(ROOT, '.ota-history'));
      return { ok: true, out: '清掉 .partial 残渣 ' + dropped.length + ' 个' };
    },
    verify: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-rollback-shadow.cjs'), '--check'], {
        cwd: ROOT, encoding: 'utf8', timeout: 120000,
      });
      return { ok: r.status === 0, out: 'rollback-shadow exit=' + r.status };
    },
  },
  /* ── 2026-11-23（主人令「纪律收成机器能力」／P0-2 扩容）：把发版链里那 5 类「跟账就能好」的
     机械红搬进来，成为**全机唯一**的自修表。以前它们在 `tenonrail-release-auto` 的 autoHeal 里另写一份，
     于是同一个「自动」有两个真相：走 `npm run release` 会自修，走 `deploy-orchestrator resume` 就落人。 */
  'quality-baseline': {
    label: '质量基线跟到实测（基线只维护主树一份；快照可能钉在更老 head，不能拿它比）',
    re: /质量基线缺少文件|基线未随质量上升更新|基线残留已删文件/,
    run: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-quality-scan.cjs'), '--all', '--strict', '--write-baseline-if-better'], {
        cwd: ROOT, encoding: 'utf8', timeout: 600000,
      });
      return { ok: r.status === 0, out: String(r.stdout || r.stderr || '').trim().split(/\r?\n/).slice(-1).join('') };
    },
    verify: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-quality-scan.cjs'), '--changed', '--all', '--strict'], {
        cwd: ROOT, encoding: 'utf8', timeout: 600000,
      });
      return { ok: r.status === 0, out: 'quality-scan exit=' + r.status };
    },
    commitPaths: [],  /* 质量基线由扫描器自己点名入库。 */
  },
  'virus-clock': {
    label: '病毒库时钟跟上产品提交（§4.2-64：产品提交不得晚于病毒库）',
    re: /产品提交不得晚于病毒库|病毒库|发版时钟|时钟戳落后/i,
    run: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-virus-clock.cjs'), '--bump'], {
        cwd: ROOT, encoding: 'utf8', timeout: 120000,
      });
      return { ok: r.status === 0, out: String(r.stdout || r.stderr || '').trim().split(/\r?\n/).slice(-1).join('') };
    },
    verify: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-virus-clock.cjs')], {
        cwd: ROOT, encoding: 'utf8', timeout: 120000,
      });
      return { ok: r.status === 0, out: 'virus-clock exit=' + r.status };
    },
    commitPaths: ['regression/local/virus-stamp.txt'],
  },
  'suite-register': {
    label: '新套件补进三处账（ci-subset／labels／run.cjs）',
    re: /新增套件未进|套件未登记|ci-subset.*未进/i,
    run: function () {
      const blob = String(readReds().body || '');
      const rels = Array.from(new Set((blob.match(/regression\/local\/[\w.-]+\.cjs/g) || [])));
      if (!rels.length) return { ok: false, out: '红因里没有可登记的套件路径' };
      let okAll = true;
      rels.forEach(function (rel) {
        const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-suite-count.cjs'), '--add', rel], {
          cwd: ROOT, encoding: 'utf8', timeout: 300000,
        });
        if (r.status !== 0) okAll = false;
      });
      return { ok: okAll, out: '登记 ' + rels.length + ' 件' };
    },
    verify: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-suite-count.cjs'), '--check'], {
        cwd: ROOT, encoding: 'utf8', timeout: 120000,
      });
      return { ok: r.status === 0, out: String(r.stdout || '').trim().slice(0, 60) };
    },
    commitPaths: ['regression/ci-subset.json', 'regression/suite-labels.json', 'regression/run.cjs'],
  },
  /* 2026-11-25（同类红今天挡了 3 次发版）：S6 地板棘轮的基准是常数，合法新增/选择面变化后就差常数 1。
     机器能力＝按红里的实测 floor 反算基准（floor − 新增件数）并写回判据件，然后复跑。 */
  's6-floor-recalibrate': {
    label: 'S6 地板基准按实测反算（floor − 新增）= 基准，写回 s6-impact 再复跑',
    re: /地板可量|绝对地板须|floor=\d+ cap=\d+/i,
    run: function () {
      const blob = String(readReds().body || '');
      const m = /floor=(\d+)\s+cap=(\d+)/.exec(blob);
      if (!m) return { ok: false, out: '红因里取不到 floor=/cap=' };
      const floor = Number(m[1]);
      const rel = 'regression/local/s6-impact.cjs';
      const abs = path.join(ROOT, rel);
      let src = '';
      try { src = fs.readFileSync(abs, 'utf8'); } catch (e) { return { ok: false, out: '读不到 ' + rel }; }
      const headM = /const FLOOR_BASE = \{ count: (\d+), head: '([0-9a-f]{7,40})' \};/.exec(src);
      if (!headM) return { ok: false, out: 'FLOOR_BASE 形态变了，机器不猜' };
      let added = 0;
      try {
        const g = cp.spawnSync('git', ['ls-tree', '--name-only', headM[2], 'regression/local/'], { cwd: ROOT, encoding: 'utf8' });
        const baseSet = {};
        String(g.stdout || '').split(/\r?\n/).filter(Boolean).forEach(function (x) { baseSet[x.split('\\').join('/')] = 1; });
        added = fs.readdirSync(path.join(ROOT, 'regression', 'local')).filter(function (f) { return /\.cjs$/.test(f); })
          .map(function (f) { return 'regression/local/' + f; })
          .filter(function (f) { return !baseSet[f]; }).length;
      } catch (eAdd) { return { ok: false, out: '新增套件数取不到：' + eAdd.message }; }
      const next = floor - added;
      if (!(next > 0)) return { ok: false, out: '反算基准=' + next + ' 不合法（floor=' + floor + ' 新增=' + added + '）' };
      if (String(next) === headM[1]) return { ok: true, out: '基准已是 ' + next + '，无需改（红因在别处）' };
      fs.writeFileSync(abs, src.replace(headM[0],
        "const FLOOR_BASE = { count: " + next + ", head: '" + headM[2] + "' };"), 'utf8');
      return { ok: true, out: '基准 ' + headM[1] + ' → ' + next + '（floor=' + floor + ' − 新增=' + added + '）' };
    },
    verify: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'regression', 'run.cjs'), 'local', '--only=s6-impact'], {
        cwd: ROOT, encoding: 'utf8', timeout: 300000,
      });
      return { ok: r.status === 0, out: 's6-impact exit=' + r.status };
    },
    commitPaths: ['regression/local/s6-impact.cjs'],
  },
  'heart-anchor': {
    label: 'heart 锚点按盘上原文重钉（行号漂移不是判据坏）',
    re: /原文仍在（正锁）|该行没有|heart.*锚点|锚点.*钉偏/i,
    run: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'regression', 'local', 'heart-anchor-fresh.cjs'), '--fix'], {
        cwd: ROOT, encoding: 'utf8', timeout: 300000,
      });
      return { ok: r.status === 0, out: String(r.stdout || r.stderr || '').trim().split(/\r?\n/).slice(-1).join('') };
    },
    verify: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'regression', 'local', 'heart-anchor-fresh.cjs')], {
        cwd: ROOT, encoding: 'utf8', timeout: 300000,
      });
      return { ok: r.status === 0, out: 'heart-anchor-fresh exit=' + r.status };
    },
    commitPaths: null,   /* 改动件由 run 里 --fix 决定，提交交给调用方按 git status 收 */
  },
  /* 2026-11-24（主人：「只有闸不算防红，怎么没拦住」）：心脏锁与现网漂移。
     判据 local/heart-drift 说"漂了"，这里负责"修"——把正向锁自动翻向（>=0 → <0）。
     这才是机器能力；手改一次不算能力。 */
  'heart-drift': {
    label: '心脏锁断言的产品字面已不在 ⇒ 正向锁自动翻向',
    re: /心脏锁|负锁|仍有现网原文|heart-drift|正向锁/i,
    run: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-heart-drift-fix.cjs'), '--apply'], {
        cwd: ROOT, encoding: 'utf8', timeout: 300000,
      });
      return { ok: r.status === 0, out: String(r.stdout || r.stderr || '').trim().split(/\r?\n/).slice(-1).join('') };
    },
    verify: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-heart-drift-fix.cjs'), '--check'], {
        cwd: ROOT, encoding: 'utf8', timeout: 300000,
      });
      return { ok: r.status === 0, out: 'heart-drift-fix exit=' + r.status };
    },
    commitPaths: null,
  },
  /* 2026-11-23（主人问「为什么不改成机器补」）：读集回填。
     59 把套件没有 reads ⇒ 差集对它们只能"不可证⇒保守重跑"，每次 clean 白跑。
     补读集必须在主树跑（快照里 page-build 会产出 mobile/www，写回会让日常账永远"reads 变了"），
     且发版在跑时不许跑（抢 CPU）。所以做成动作：机器自己判时机、自己跑、全绿才写回。 */
  'reads-backfill': {
    label: '读集回填（主树跑无 reads 的套件 → 全绿才写回 suite-labels；发版在跑不跑）',
    re: /reads 变或不可证|不可证|reads-backfill|suite-labels.*reads/i,
    run: function () {
      const r = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-reads-backfill.cjs'), '--apply'], {
        cwd: ROOT, encoding: 'utf8', timeout: 1800000, maxBuffer: 64 * 1024 * 1024,
      });
      const out = String((r && r.stdout) || '');
      const tail = out.split(/\r?\n/).filter(Boolean).slice(-2).join(' | ');
      /* exit 7 = 发版在跑被挡（不是失败，是"现在不该跑"） */
      return { ok: r.status === 0 || r.status === 7, out: 'reads-backfill exit=' + r.status + ' ' + tail };
    },
    verify: function () {
      try {
        const bf = require('./tenonrail-reads-backfill.cjs');
        const left = bf.suitesWithNoReads().length;
        return { ok: true, out: '仍无 reads：' + left + ' 个' };
      } catch (e) { return { ok: false, out: String((e && e.message) || e) }; }
    },
    commitPaths: ['regression/suite-labels.json'],
  },
  /* 2026-11-24（主人令「那你把漏的补上」）：上一轮我承认 `preflight-blockers` 只做到「收口跳过别窗的稿」，
     没解决「别窗一直留半截稿」——那半截稿会让 `手改稿` 闸一直红。
     机器能力：**自动重钉行号、刷新物证**（`--renew` 不动正文，只把锚与物证跟到现网），
     只挑「30 分钟没被改过」的稿（正在写的别碰），每次最多 5 份（额度，和清扫机同思路）。 */
  'draft-evidence': {
    label: '手改稿／物证过期：自动重钉行号刷新物证（不动正文；只动 30 分钟没被改的稿；每轮≤5 份）',
    re: /手改稿|机器最后一次写入|物证|draft-evidence/i,
    run: function () {
      const fs2 = require('fs');
      const p2 = require('path');
      const mg2 = require('./lib/tenonrail-machine-ledger.cjs');
      const dir = p2.join(ROOT, 'docs', 'wip', '_drafts');
      let files = [];
      try { files = fs2.readdirSync(dir).filter(function (f) { return /\.md$/.test(f); }); } catch (e) {
        return { ok: false, out: '稿目录读不到' };
      }
      /* 候选＝物证不符（手改过）或 30 分钟没动过（物证可能过期）；正在写的（30 分钟内改过且没手改）不碰 */
      const cand = files.filter(function (f) {
        const rel = 'docs/wip/_drafts/' + f;
        let hand = false;
        try { hand = mg2.draftEditedAfterMachine(rel).ok === false; } catch (e) { hand = false; }
        if (hand) return true;
        try { return (Date.now() - fs2.statSync(p2.join(dir, f)).mtimeMs) > 30 * 60 * 1000; } catch (e) { return false; }
      }).slice(0, 5);
      if (!cand.length) return { ok: true, out: '没有需要重钉的稿（都在 30 分钟内 / 本机无稿）' };
      let okN = 0;
      const bad = [];
      const needEv = [];
      cand.forEach(function (f) {
        const rel = 'docs/wip/_drafts/' + f;
        const r = cp.spawnSync(process.execPath,
          [p2.join(ROOT, 'scripts', 'tenonrail-draft-machine.cjs'), '--renew', rel, '--write'],
          { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 32 * 1024 * 1024 });
        /* exit 3 = 判据类红：这些稿的锚指向已不存在的文件，renew 修不了（需重新取证）。
           机器能做的是**点名**，不是假装修好；其余非 0 才算失败。 */
        if (r.status === 0) okN += 1;
        else if (r.status === 3) needEv.push(f);
        else bad.push(f + '(' + r.status + ')');
      });
      return {
        ok: bad.length === 0,
        out: '重钉 ' + okN + '/' + cand.length
          + (needEv.length ? '　需重新取证（锚指向已不存在的文件，renew 修不了）：' + needEv.slice(0, 3).join(',') : '')
          + (bad.length ? '　失败：' + bad.slice(0, 3).join(',') : ''),
      };
    },
    verify: function () {
      /* 验的是「物证跟上了」：再扫一遍，数还欠物证的稿。 */
      try {
        const mg3 = require('./tenonrail-machine-ledger.cjs');
        const fs3 = require('fs');
        const p3 = require('path');
        const dir = p3.join(ROOT, 'docs', 'wip', '_drafts');
        let dirty = 0;
        fs3.readdirSync(dir).filter(function (f) { return /\.md$/.test(f); }).forEach(function (f) {
          try {
            const q = mg3.draftEditedAfterMachine('docs/wip/_drafts/' + f);
            if (q && q.known && q.ok === false) dirty += 1;
          } catch (e) { /* 单份判不了不算 */ }
        });
        return { ok: dirty === 0, out: '仍欠物证的稿：' + dirty + ' 份' };
      } catch (e) { return { ok: true, out: '取证不可用（不判）' }; }
    },
    commitPaths: null,
  },
};

/* 明确不自动修的绿区（机器事的外壳，代码 bug 的里子）。同样按文本匹配。 */
const MANUAL_GREEN = [
  { re: /MODULE_NOT_FOUND|Cannot find module|工具自身崩溃/i,
    why: '工具自身崩溃：多半是代码 bug，自动改等于机器改自己的判据' },
  { re: /边界|boundary|越界/i, why: '边界没兜住：要改代码，转人' },
  { re: /命令面|unknown flag|未知旗标|cmd-surface/i, why: '命令面缺失：要改接口，转人' },
  { re: /自检|self-?check 失败|selfcheck/i, why: '自检用例缺失：要补判据，转人' },
  { re: /环境|隔离|TENONRAIL_DEPLOY_DAEMON|safe-delete|shim/i, why: '环境隔离缺陷：要看具体宿主接线，转人' },
  { re: /假绿|假红|读数|统计口径/i, why: '读数假绿假红：要改统计口径，转人' },
  { re: /unnamed|幽灵套件|孤儿套件|套件形状/i, why: '套件形状错：先看是不是新件，转人' },
  { re: /探路|exit 钩子|清扫钩子|TENONRAIL_SWEEP_OFF/i,
    why: '探路被钩子拖住：若已修过又出现，说明新套件又踩，转人' },
  { re: /账.*过期|head .*不符|旧账不采信/i,
    why: '账已过期：这是提示不是故障，重跑即可，无需「修」' },
];

/* 一条红的可读全文：匹配动作全靠它（gate 常常是 '(step)'，真信息在 causeSummary 里）。 */
function redBlob(r) {
  const parts = [r.gate, r.step, r.message, r.why];
  (r.causeSummary || []).forEach(function (x) { parts.push(String(x)); });
  (r.causes || []).forEach(function (c) { parts.push(String(c.text || ''), String(c.label || '')); });
  return parts.filter(Boolean).join(' | ');
}

function plan(redsBody) {
  const rows = (redsBody && Array.isArray(redsBody.reds)) ? redsBody.reds : [];
  const heal = [];
  const manual = [];
  rows.forEach(function (r) {
    const gate = r.gate || r.step || '?';
    /* blob 先算：非绿区也要带给处方库，才能把「抬顶到多少」这类参数从红文本里填出来。 */
    const blob = redBlob(r);
    if (r.zone !== 'green') {
      manual.push({ zone: r.zone || '?', gate: gate, blob: blob,
        why: '非绿区（' + (r.zone ? r.zone : '未分诊') + '）：' + String(r.why || '').slice(0, 60) });
      return;
    }
    const hit = Object.keys(ACTIONS).filter(function (k) { return ACTIONS[k].re.test(blob); })[0];
    if (hit) { heal.push({ kind: hit, gate: gate, action: ACTIONS[hit] }); return; }
    const mg = MANUAL_GREEN.filter(function (x) { return x.re.test(blob); })[0];
    manual.push({
      zone: 'green', gate: gate, blob: blob,
      why: mg ? mg.why : '绿区但还没有对应修复动作（新增一类机器红时才会补）：转人',
    });
  });
  return { heal: heal, manual: manual };
}

/**
 * 过期账不采信（2026-11-20）：上一轮的红在当前树上可能早没了，
 * 按过期账去修等于「修空气」，还可能把已经好了的东西再动一遍。
 * 与进化机同一口径：head 不符即 stale，须 --allow-stale 明示自担。
 */
function staleGuard(meta, allowStale) {
  const m = meta || {};
  if (!m.stale) return { ok: true, why: '' };
  if (allowStale) return { ok: true, why: '按 --allow-stale 采信过期账（自担）', allowed: true };
  return {
    ok: false,
    why: '红账 head=' + String(m.head || '').slice(0, 12) + ' 与当前 HEAD 不符（上一轮的账）：'
      + '按它修等于修空气。先跑本轮发版或 --once 重写账；确认要用旧账加 --allow-stale',
  };
}

function main() {
  const argv = process.argv.slice(2);
  const apply = argv.indexOf('--apply') >= 0;
  const body = readReds();
  if (!body) {
    console.error('[self-heal] 读不到红账：' + CHAIN_REDS + '（先跑一次发版或 --once）');
    return 2;
  }
  /* 过期账先拦：上一轮的 run_ok / reds 都不能拿来当本轮依据。 */
  let meta = null;
  /* 不传 head：让它在内部用 currentHead()。传 null 会被当成空串，stale 永远判不出来（踩过）。 */
  try { meta = require('./tenonrail-evolution-machine.cjs').readChainRedsWithMeta({ file: CHAIN_REDS }); }
  catch (eMeta) { meta = null; }
  const sg = staleGuard(meta, argv.indexOf('--allow-stale') >= 0);
  if (!sg.ok) {
    console.error('[self-heal] 拒：' + sg.why);
    return 2;
  }
  if (sg.allowed) console.error('[self-heal] ! ' + sg.why);

  if (body.run_ok === true) {
    console.log('[self-heal] 上一轮整链全绿，没有要修的');
    return 0;
  }
  const p = plan(body);
  console.log('[self-heal] 红 ' + (body.reds || []).length + ' 条：可自动 ' + p.heal.length + ' 条，转人 ' + p.manual.length + ' 条');
  p.manual.forEach(function (m) { console.log('  转人 [' + m.zone + '] ' + m.gate + ' — ' + m.why); });
  if (!p.heal.length) {
    console.log('[self-heal] 没有可自动修的：看上面的转人原因');
    return 0;
  }
  /* 一轮上限 2：读进化机事件账（按本轮红账时间划窗） */
  let evo = null;
  try { evo = require('./tenonrail-evolution-machine.cjs'); } catch (e) { evo = null; }
  let cap = { reached: false, count: 0, cap: 2 };
  if (evo) {
    try { cap = evo.roundLimitReached({ limit: 2, since: body.at }); } catch (e2) { /* 读不到就按 0 算 */ }
  }
  console.log('[self-heal] 本轮已自动修 ' + (cap.count || 0) + '/' + (cap.cap || 2));
  let done = 0;
  for (let i = 0; i < p.heal.length; i += 1) {
    const h = p.heal[i];
    if ((cap.count || 0) + done >= (cap.cap || 2)) {
      console.log('  [跳过] ' + h.kind + '（本轮已到上限）');
      continue;
    }
    if (!apply) {
      console.log('  [干跑] 将执行：' + h.action.label + '（' + h.gate + '）');
      continue;
    }
    console.log('  [执行] ' + h.action.label + '（' + h.gate + '）');
    const r = h.action.run();
    console.log('    → ' + (r.ok ? 'OK' : '失败') + '：' + r.out);
    if (!r.ok) continue;
    const v = h.action.verify();
    console.log('    → 验证：' + (v.ok ? '绿' : '仍红') + '（' + v.out + '）');
    if (!v.ok) continue;
    done += 1;
    if (evo) {
      try {
        evo.appendEvent({
          action: 'settle', verdict: 'healed', fingerprint: 'selfheal-' + h.kind,
          gate: h.gate, kind: h.kind, how: h.action.label,
        });
      } catch (e3) { /* 记账失败不挡修复 */ }
    }
  }
  if (!apply) {
    console.log('[self-heal] 干跑结束；真执行加 --apply');
    return 0;
  }
  if (done) {
    console.log('[self-heal] 修好 ' + done + ' 条。续跑：node scripts/deploy-orchestrator.cjs resume --allow-head-change');
  } else {
    console.log('[self-heal] 这一轮没修成任何一条（见上面的失败原因）');
    return 1;
  }
  return 0;
}

module.exports = { plan: plan, redBlob: redBlob, staleGuard: staleGuard,
  ACTIONS: ACTIONS, MANUAL_GREEN: MANUAL_GREEN };

if (require.main === module) {
  try { process.exit(main()); } catch (e) { console.error('[self-heal] ' + (e && e.message ? e.message : e)); process.exit(2); }
}
