#!/usr/bin/env node
'use strict';

/**
 * 套件登记与计数自洽（唯一账本：regression/ci-subset.json）。
 *
 * 2026-11-17 类型四改造：计数**不再写死在套件断言里**。
 *   旧法：十几个套件写 `j.total === 534 && ...`，靠本工具 --write「一处改、十四处跟」。
 *        每加一个套件都要先刷一遍，漏一处就在 clean 最后一刻红（11-01／11-02／11-08 各咬过一次）。
 *   新法：套件调 `scripts/lib/tenonrail-suite-count-lib.cjs:verify()` 现读账本 + 现扫目录，
 *        判四条结构自洽（total=incloud+localOnly、无一稿两处、无幽灵、无孤儿）。
 *        加套件只需 `--add`，不必再动任何套件文件。
 *
 *   node scripts/tenonrail-suite-count.cjs --check                 自洽检查（红则 EXIT=1）
 *   node scripts/tenonrail-suite-count.cjs --write                 只修 total 字段（数组不动）
 *   node scripts/tenonrail-suite-count.cjs --add regression/local/foo.cjs
   node scripts/tenonrail-suite-count.cjs --remove regression/local/ghost.cjs   注销幽灵（盘上无实物才准摘）
 *   node scripts/tenonrail-suite-count.cjs --add regression/local/foo.cjs --local-only --reason "AVD"
 *   node scripts/tenonrail-suite-count.cjs --audit                 扫全仓：还有谁在裸写三段计数
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const countLib = require('./lib/tenonrail-suite-count-lib.cjs');
const REGISTRY_SYNC = /* @fixture-child */ 'scripts/tenonrail-registry-sync.cjs';
const READS_BACKFILL = /* @fixture-child */ 'tenonrail-reads-backfill.cjs';
const SUB = countLib.SUB_REL;
const IDENTITY = 'regression/manifests/local-suite-registry.json';

const originalSub = new WeakMap();
function readSub() {
  const raw=fs.readFileSync(path.join(ROOT,SUB),'utf8');
  const sub=JSON.parse(raw);
  originalSub.set(sub,raw);
  return sub;
}
function counts(sub) { return countLib.counts(sub); }
function triple(c) { return countLib.triple(c); }

function writeSub(sub) {
  require('./lib/tenonrail-suite-triad.cjs').writeText(ROOT,SUB,JSON.stringify(sub,null,2)+'\n',originalSub.get(sub));
}

/**
 * 自洽判定。兼容旧签名 `sync({write, old})`：old 已无意义（不再有「上一版值」要跟）。
 * --write 时只做一件事：total 与数组和不符就把 total 改对。
 */
function sync(opts) {
  const v = countLib.verify(ROOT);
  const c = v.counts || { total: -1, incloud: -1, localOnly: -1 };
  if (opts && opts.write) {
    const sub = readSub();
    const sum = (sub.incloud || []).length + (sub.localOnly || []).length;
    if (Number(sub.total) !== sum) { sub.total = sum; writeSub(sub); }
  }
  return { counts: c, fails: v.fails.slice() };
}

function stageLockPromotion(rel, localOnly, src) {
  const file = path.join(ROOT, IDENTITY);
  if (!fs.existsSync(file)) return null;
  const registry = JSON.parse(fs.readFileSync(file, 'utf8'));
  const name = path.basename(rel);
  const entry = registry.entries.find(row => row.file === name);
  if (!entry || localOnly) return null;
  const after = /^const (?:PHASE|phase) = ['"]after['"];$/m.test(src);
  if (entry.status !== 'stage-lock' && !(entry.status === 'prewrite' && after)) return null;
  if (!after || !src.includes(entry.evidence)
      || (entry.status === 'prewrite' && !require('./tenonrail-ci-subset.cjs').suiteShape(src).name)) {
    throw new Error('阶段锁未证实已开刀或缺少可运行出口：' + rel);
  }
  return { file, registry: { ...registry,
    entries: registry.entries.filter(row => row.file !== name) } };
}

function addSuite(rel, localOnly, reason) {
  const p = String(rel || '').replace(/\\/g, '/');
  if (p.indexOf('regression/local/') !== 0 || !/\.cjs$/.test(p)) throw new Error('--add 只收 regression/local/*.cjs');
  if (!fs.existsSync(path.join(ROOT, p.split('/').join(path.sep)))) throw new Error('文件不存在：' + p);
  const sub = readSub();
  countLib.assertRegisteredSuites(ROOT,sub);
  const src = fs.readFileSync(path.join(ROOT, p), 'utf8');
  const promotion = stageLockPromotion(p, localOnly, src);
  require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);
  /* 2026-11-26：新判据**必须**走锻造机（四级优先级规则）——真正强制，不再只提示。
     ① 有 @forge-generated 标记 ⇒ level 必须 1..4，缺/越界＝伪造标记当场拒；
     ② 无标记且是老套件（suite-labels 已登记）⇒ 豁免（存量不追溯）；
     ③ 无标记且 labels 里没有（＝新套件）⇒ 拒，给锻造机正路命令。
     之前②对全部无标记件只提示不拒＝半套（能手写绕过）；现在按老/新分流。 */
  {
    const fm = /@forge-generated\s+level=(\d)/.exec(src);
    if (fm) {
      const lv = Number(fm[1]);
      if (!(lv >= 1 && lv <= 4)) throw new Error('伪造锻造标记：level=' + lv + '（须 1..4）');
    } else {
      let labels = {};
      try {
        const lj = JSON.parse(fs.readFileSync(path.join(ROOT, 'regression', 'suite-labels.json'), 'utf8'));
        labels = lj.labels || lj;
      } catch (eL) { labels = {}; }
      const base = path.basename(p, '.cjs');
      const isOld = !!(labels[base] || labels['local/' + base]);
      if (!isOld) {
        throw new Error('新判据必须走锻造机（四级优先级：行为→结构→语义→文本）。正路：\n'
          + '  node scripts/tenonrail-console.cjs 造零件 --exec --emit ' + base + ' --plan="<契约>" --kind=pure|cli|orchestration|text\n'
          + '生成后骨架自带 @forge-generated 标记，再 --add 登记。');
      }
    }
  }
  /* 两本账互斥（2026-11-21 夜）：一件套件只许在一本账里。以前 --add 把已在 localOnly
     的件“转正”进 incloud 时不摘旧条目 → total 虚高、ship_ready 报「既在 incloud 又在
     localOnly」（真实事故：domain-fold 双登记）。这里写时就做迁移，不再等闸来抓。 */
  const inLocal = function (x) { return (typeof x === 'string' ? x : (x.file || x.path)) === p; };
  if (localOnly) {
    if (!reason) throw new Error('--local-only 须带 --reason');
    if ((sub.incloud || []).indexOf(p) >= 0) {
      sub.incloud = sub.incloud.filter(function (x) { return x !== p; });
      console.log('[suite-count] 从 incloud 移出（转 localOnly）：' + p);
    }
    const hit = (sub.localOnly || []).filter(inLocal)[0];
    if (!hit) { sub.localOnly = sub.localOnly || []; sub.localOnly.push({ file: p, reason: reason }); }
    else if (hit.reason !== reason) {
      /* 2026-11-26：已在 localOnly 时也更新 reason——原来只在新加时写，
         改 reason 重跑 --add 不生效，C5 合形红只能手改账（产生端没做对）。 */
      hit.reason = reason;
      console.log('[suite-count] 更新 localOnly reason：' + p);
    }
  } else {
    const before = (sub.localOnly || []).filter(inLocal).length;
    sub.localOnly = (sub.localOnly || []).filter(function (x) { return !inLocal(x); });
    if (before) console.log('[suite-count] 从 localOnly 移出（转 incloud）：' + p);
    sub.incloud = sub.incloud || [];
    if (sub.incloud.indexOf(p) < 0) sub.incloud.push(p);
  }
  sub.incloud.sort();
  (sub.localOnly || []).sort(function (a, b) {
    return String(a.file || a.path || a).localeCompare(String(b.file || b.path || b));
  });
  sub.total = sub.incloud.length + (sub.localOnly || []).length;
  writeSub(sub);
  const triad = require('./lib/tenonrail-suite-triad.cjs');
  /* 2026-11-26：incloud→localOnly 迁移时同笔把 suite-labels 的 always 翻 false，
     不许登记转了、标签还留 always:true 让 clean 继续跑它（预写套件发版红的根因）。 */
  const lbl = triad.registerLabel(ROOT, triad.baseName(p), !localOnly);
  if (!lbl.ok) throw new Error(lbl.err || 'labels 登记失败');
  /* 2026-11-20 补第三道账：只写 ci-subset 不写 run.cjs 注册行 ⇒ 套件成了孤儿
     （clean 报「孤儿套件（在 regression/local/ 里但从没被 run.cjs 跑过）」，
     一片连锁红）。上面第 12 行注释写着「加套件只需 --add，不必再动任何套件文件」，
     那就必须连注册行一起写，否则这句话是假的。 */
  const reg = registerInRunner(p, !!promotion);
  if (!reg.ok) throw new Error(reg.why || '运行器登记失败');
  const cp = require('child_process');
  const regenerate = function (filename) {
    const result = cp.spawnSync(process.execPath, [path.join(__dirname, filename), '--write'], {
      cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024,
    });
    if (result.status !== 0) {
      throw new Error(filename + ' 派生失败：' + String(result.stderr || result.stdout || result.error || '').trim().slice(-800));
    }
  };
  // 套件分类与入口登记同一份候选。分轨在 reads 回写后生成，并随该批入库。
  regenerate(/* @fixture-child */ 'tenonrail-ci-subset.cjs');
  /* 2026-11-22：登记形状的第三件最容易漏——`<2 的套页数` 数的是 pass() 条件里的 ASCII
     `!/…/` 真禁形（中文禁形不计入 realStrongForbid）。在登记这一刻就报出来并指路，
     不必等 15 分钟后的全量 clean 才知道（实测 4 把新套件全漏，一路红到 clean）。 */
  try {
    const l2 = require('./lib/tenonrail-plan-l2.cjs');
    const srcSu = fs.readFileSync(path.join(ROOT, p), 'utf8');
    const st = l2.analyzeSuiteL2 ? l2.analyzeSuiteL2(srcSu) : null;
    if (st && (st.realStrongForbid || 0) < 2) {
      console.log('[suite-count] 指路：' + p + ' 的 realStrongForbid=' + (st.realStrongForbid || 0) + ' < 2');
      console.log('  后果：`<2 的套页数只减不增` 会越线（中文禁形不计入）。');
      console.log('  正路：在 pass(...) 的条件里写 2 条 ASCII 真禁形，例如 !/bareReplace\\(fromSeg/');
    }
  } catch (eL2) { /* 判不了不挡登记 */ }
  const r = sync({ write: true });
  r.registeredInRunner = reg;
  /* 2026-11-23（主人问「账上新加的，也没有机器补 reads 这个能力吗」）：
     新套件登记时必然**没有 reads** ⇒ 差集判它「不可证 ⇒ 保守重跑」，而且以前只能等一次
     主树日常 clean 才补上（今天所有 clean 都是发版链，于是永久空缺）。
     现在登记这一步就把读集补掉：单独跑这一把 + `--record-reads`，绿了立刻写回。
     发版在跑时 reads-backfill 会 exit 7（不抢 CPU），这时只提示、留给 self-heal 的 reads-backfill 动作。 */
  try {
    const bf = require('./tenonrail-reads-backfill.cjs');
    const one = String(p).replace(/\.cjs$/, '');
    const stillNo = bf.suitesWithNoReads().indexOf(one) >= 0 || bf.suitesWithNoReads().indexOf(String(p)) >= 0;
    if (stillNo) {
      const cpSpawnSync = require('child_process').spawnSync;
      const rc = cpSpawnSync(process.execPath, [path.join(ROOT, 'scripts', READS_BACKFILL), '--apply', '--only=' + one], {
        cwd: ROOT, encoding: 'utf8', timeout: 600000, maxBuffer: 32 * 1024 * 1024,
      });
      const outOne = String((rc && rc.stdout) || '').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || '';
      if (rc && rc.status === 0) console.log('[suite-count] 读集已随登记补上：' + one + '（' + outOne.slice(0, 80) + '）');
      else if (rc && rc.status === 7) console.log('[suite-count] 发版在跑，读集留给 self-heal 的 reads-backfill 补：' + one);
      else console.log('[suite-count] 读集未补成（' + (rc ? rc.status : '?') + '）：' + outOne.slice(0, 100));
    }
  } catch (eBf) { /* 补不上不挡登记：空缺只会让它保守重跑，不会漏跑 */ }
  regenerate(/* @fixture-child */ 'tenonrail-ship-rail.cjs');
  if (promotion) {
    if (r.fails.length || !readSub().incloud.includes(p)) throw new Error('阶段锁尚未进入 CI 清单：' + p);
    fs.writeFileSync(promotion.file, JSON.stringify(promotion.registry, null, 2) + '\n');
  }
  r.patched = [SUB, 'regression/run.cjs', 'regression/suite-labels.json', require('./tenonrail-ship-rail.cjs').OUT_REL]
    .concat(promotion ? [IDENTITY] : [p], lbl.patched || [])
    .filter(function (x, i, a) { return x && a.indexOf(x) === i; })
    .map(function (x) { return String(x).replace(/\\/g, '/'); });
  return r;
}

/**
 * 注销幽灵套件（2026-12-05 主人令：没有 --remove 幽灵的正路就补上）。
 * 只认盘上确实不存在的注册行——盘上还在的件是正常套件，绝不许借此误删登记。
 * 对称清四处：ci-subset 两栏、suite-labels 两种形态键、run.cjs require 行；
 * 派生表（ship-rail 等）交给随后的 registry-sync --write 重生成。
 */
function removeSuite(rel) {
  const p = String(rel || '').replace(/\\/g, '/');
  if (p.indexOf('regression/local/') !== 0 || !/\.cjs$/.test(p)) throw new Error('--remove 只收 regression/local/*.cjs');
  if (fs.existsSync(path.join(ROOT, p.split('/').join(path.sep)))) {
    throw new Error('拒绝注销：' + p + ' 仍在盘上（正常套件不许摘登记；真要退役先走退役流程）');
  }
  require('./lib/tenonrail-ro-guard.cjs').install(module, __filename);
  const withdrawn=require('./lib/tenonrail-suite-triad.cjs').withdrawSuite(ROOT,p);
  if (!withdrawn.patched.length) throw Error('注销失败：' + p + ' 已不在三表内');
  const rail=require('./tenonrail-ship-rail.cjs');
  const updated=require('node:child_process').spawnSync(process.execPath,[path.join(__dirname,'tenonrail-ship-rail.cjs'),'--write'],{cwd:ROOT,encoding:'utf8',windowsHide:true});
  if (updated.status!==0) throw Error('注销后分轨未同步：'+String(updated.stderr || updated.error));
  const index=JSON.parse(fs.readFileSync(path.join(ROOT,rail.OUT_REL),'utf8')).rail;
  const base=path.basename(p,'.cjs');
  if (Object.hasOwn(index,base) || Object.hasOwn(index,'local/'+base)) throw Error('分轨仍引用：'+p);
  withdrawn.patched.push(rail.OUT_REL);
  const v=countLib.verify(ROOT);
  return {file:p,...withdrawn,counts:v.counts,fails:v.fails.slice()};
}

/** 把新套件的 require 行写进 regression/run.cjs 的 MODES.local（幂等）。 */
function registerInRunner(rel, stageLock = false) {
  const p = String(rel || '').replace(/\\/g, '/');
  const base = path.basename(p).replace(/\.cjs$/i, '');
  const full = path.join(ROOT, 'regression', 'run.cjs');
  if (!fs.existsSync(full)) return { ok: false, why: 'regression/run.cjs 不在' };
  const src = fs.readFileSync(full, 'utf8');
  if (src.indexOf("require('./local/" + base + ".cjs')") >= 0) return { ok: true, already: true };
  const anchor = "    require('./local/accept-req-gate.cjs'),";
  if (src.indexOf(anchor) < 0) return { ok: false, why: 'run.cjs 里找不到锚 accept-req-gate' };
  const load = "require('./local/" + base + ".cjs')";
  const entry = stageLock ? "Object.assign(" + load + ", { name: 'local/" + base + "' })" : load;
  require('./lib/tenonrail-suite-triad.cjs').writeText(ROOT,'regression/run.cjs',src.replace(anchor,anchor+'\n    '+entry+','),src);
  return { ok: true, added: true };
}

/* 回潮审计：谁还在裸写三段计数，就点名（并给出应改成的调法）。 */
function audit(argv) {
  const allow = argv.filter(function (a) { return a.indexOf('--allow=') === 0; })
    .map(function (a) { return a.slice('--allow='.length).replace(/\\/g, '/'); });
  const known = {};
  /* 判据源/文案源：lib 自身写着示例数，本件写着修法说明。 */
  known['scripts/lib/tenonrail-suite-count-lib.cjs'] = 1;
  known['scripts/tenonrail-suite-count.cjs'] = 1;
  known['regression/local/suite-count-source.cjs'] = 1;
  /* 规范条款号引用计数不算裸写 */
  known['regression/local/ship-spec-lock.cjs'] = 1;
  known['regression/local/ci-subset.cjs'] = 1;
  allow.forEach(function (r) { known[r] = 1; });
  const RE = /j\.total === \d+ && j\.incloud\.length === \d+|const EXPECT = \{ total: \d+, incloud: \d+/;
  const hits = [];
  ['regression', 'scripts'].forEach(function (top) {
    const stack = [path.join(ROOT, top)];
    while (stack.length) {
      const dir = stack.pop();
      let ents = [];
      try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
      ents.forEach(function (ent) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          if (ent.name === 'node_modules' || ent.name.charAt(0) === '.') return;
          stack.push(full);
          return;
        }
        if (!/\.cjs$/.test(ent.name)) return;
        let src = '';
        try { src = fs.readFileSync(full, 'utf8'); } catch (e) { return; }
        if (!RE.test(src)) return;
        const rel = path.relative(ROOT, full).replace(/\\/g, '/');
        if (!known[rel]) hits.push(rel);
      });
    }
  });
  if (hits.length) {
    console.log('[suite-count] 还有 ' + hits.length + ' 处在裸写计数：');
    hits.forEach(function (r) { console.log('  - ' + r); });
    console.log('  修法：改成 `countLib.verify(path.join(__dirname, "..", "..")).ok`（现读账本＋扫盘）。');
    process.exit(1);
  }
  console.log('[suite-count] 审计通过：计数只在现读实现里，套件里无裸写');
}

function main() {
  const args = process.argv.slice(2);
  if (args.indexOf('--audit') >= 0) return audit(args);
  if (args.indexOf('--remove') >= 0) {
    const i = args.indexOf('--remove');
    const r = removeSuite(args[i + 1]);
    console.log('[suite-count] 已注销幽灵 ' + args[i + 1] + '（摘账 ' + r.removed + ' 行、labels ' + r.labels + '、runner ' + r.runner + '）→ ' + triple(r.counts));
    if (r.fails.length) { r.fails.forEach(function (f) { console.error('[FAIL] ' + f); }); }
    if (r.patched.length && args.indexOf('--no-commit') < 0) {
      const mcommit = require('./lib/tenonrail-machine-commit.cjs');
      const c2 = mcommit.commitMachineEdit({ files: r.patched, message: 'suite-count: remove ghost ' + args[i + 1] });
      if (!c2.ok) throw new Error('幽灵注销入库失败：' + (c2.why || c2.code || '点名入库未通过'));
      if (c2.sha) console.log('[suite-count] [入库] ' + c2.sha);
    }
    if (!process.env.TENONRAIL_REGISTRY_SYNC_INNER) {
      try {
        const cp2 = require('child_process');
        const path2 = require('path');
        const sy = cp2.spawnSync(process.execPath, [REGISTRY_SYNC, '--write'], {
          cwd: path2.join(__dirname, '..'), encoding: 'utf8',
          env: Object.assign({}, process.env, { TENONRAIL_REGISTRY_SYNC_INNER: '1' }), maxBuffer: 32 * 1024 * 1024,
        });
        if (sy.status === 0) console.log('[suite-count] 派生表已跟上（registry-sync --write）');
        else console.warn('[suite-count] 派生表同步失败：' + String(sy.stderr || '').trim().slice(0, 160));
      } catch (eSy) { /* 同步失败不挡，clean 会兜 */ }
    }
    return r.fails.length ? 1 : 0;
  }
  if (args.indexOf('--add') >= 0) {
    const i = args.indexOf('--add');
    const reasonIdx = args.indexOf('--reason');
    const r = addSuite(args[i + 1], args.indexOf('--local-only') >= 0, reasonIdx >= 0 ? args[reasonIdx + 1] : '');
    console.log('[suite-count] 已加 ' + args[i + 1] + ' → ' + triple(r.counts));
    if (r.fails.length) { r.fails.forEach(function (f) { console.error('[FAIL] ' + f); }); process.exit(1); }
    if (r.patched && r.patched.length && args.indexOf('--no-commit') < 0) {
      const mcommit = require('./lib/tenonrail-machine-commit.cjs');
      const uniq = r.patched.filter(function (x, i, a) { return x && a.indexOf(x) === i; });
      const c2 = mcommit.commitMachineEdit({ files: uniq, message: 'suite-count: add ' + args[i + 1] });
      if (!c2.ok) throw new Error('套件及分轨入库失败：' + (c2.why || c2.code || '点名入库未通过'));
      if (c2.sha) console.log('[suite-count] [入库] ' + c2.sha);
    }
    /* 2026-11-24 主人令（「让表能实时跟，新套件必须跟表」）：加套件＝同步所有派生表。
       新宿主表、发版三轨、计数四处一次性重生成；内层调用（registry-sync 补登记）用环境变量防递归。 */
    if (!process.env.TENONRAIL_REGISTRY_SYNC_INNER) {
      try {
        const cp2 = require('child_process');
        const path2 = require('path');
        const env2 = Object.assign({}, process.env, { TENONRAIL_REGISTRY_SYNC_INNER: '1' });
        const sy = cp2.spawnSync(process.execPath, [REGISTRY_SYNC, '--write'], {
          cwd: path2.join(__dirname, '..'), encoding: 'utf8', env: env2, maxBuffer: 32 * 1024 * 1024,
        });
        if (sy.status === 0) console.log('[suite-count] 派生表已跟上（registry-sync --write）');
        else console.warn('[suite-count] 派生表同步失败（须手跑 registry-sync --write）：' + String(sy.stderr || '').trim().slice(0, 160));
      } catch (eSy) { /* 同步失败不挡 add，但 clean 里 registry-sync 会红 */ }
    }
    return;
  }
  const write = args.indexOf('--write') >= 0;
  const r = sync({ write: write });
  if (r.fails.length) {
    r.fails.forEach(function (f) { console.error('[FAIL] ' + f); });
    process.exit(1);
  }
  console.log('[suite-count] ' + triple(r.counts) + (write ? ' 已同步' : ' 自洽'));
}

module.exports = { readSub: readSub, counts: counts, sync: sync, addSuite: addSuite, removeSuite: removeSuite };
if (require.main === module) main();
