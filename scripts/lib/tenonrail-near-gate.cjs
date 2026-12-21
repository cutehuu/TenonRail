'use strict';

/**
 * 近端闸两道（pre-commit 的第三、四道），挂 `tenonrail-single-writer.cjs --pre-commit`。
 *
 *   A 原生改动须同笔升号
 *     暂存面动到 mobile/android 下的 .java/.kt/build.gradle ⇒ 同笔必须改
 *     app/build.gradle 的 versionCode，且新号严格大于 HEAD 的号。
 *     2026-11-16 实证：改了两处 Java 常量（缓冲下界 300ms/750ms）却没升号，
 *     构建出的 APK 与上一版同号，OTA 端无法区分新旧包。
 *
 *   B 新增回归套件须同笔进 ci-subset.json
 *     暂存面新增 regression/local/*.cjs ⇒ 必须出现在 ci-subset.json 的
 *     incloud 或 localOnly 里。2026-11-16 实证：五个新套件没登记，
 *     `--shards` 把它们判成「不存在」，给出的绿灯是假的。
 *
 *   近端闸只检查暂存面。机器件恢复走中控的改机器件入口。
 *   用 Git 读取原提交，点名提交候选及现有原件摘要，交给直写者落盘核对。
 *   负向验证一律在临时仓库里做，不许拿真仓库当夹具。
 *
 *   node scripts/lib/tenonrail-near-gate.cjs --check
 *   node scripts/lib/tenonrail-near-gate.cjs --self-check
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const GRADLE_REL = 'mobile/android/app/build.gradle';
const NATIVE_RE = /^mobile\/android\/(?:app\/src\/main\/(?:java|kotlin)\/.+\.(?:java|kt)|app\/build\.gradle(?:\.kts)?)$/;
const SUITE_RE = /^regression\/local\/[^/]+\.cjs$/;
const SUB_REL = 'regression/ci-subset.json';
const RUN_REL = 'regression/run.cjs';
const CLEAN_REL = 'regression/manifests/ci-clean-smoke.json';

function norm(p) { return String(p || '').replace(/\\/g, '/'); }

/** 从 gradle 文本取 versionCode / versionName；取不到返回 null。 */
function versionOf(text) {
  const src = String(text || '');
  const code = /versionCode\s+(\d+)/.exec(src);
  const name = /versionName\s+"([^"]+)"/.exec(src);
  if (!code) return null;
  return { code: Number(code[1]), name: name ? name[1] : '' };
}

/**
 * A 判：原生改动须升号。纯函数。
 * @param {Array<{path:string,status:string}>} staged
 * @param {{code:number,name:string}|null} headVer   HEAD 里的版本；无 HEAD 传 null 视为不判
 * @param {{code:number,name:string}|null} nowVer    暂存后的版本
 */
function judgeNative(staged, headVer, nowVer) {
  const native = (staged || []).filter(function (s) { return NATIVE_RE.test(norm(s.path)); });
  if (!native.length) return { ok: true, code: 'no-native', fails: [] };
  const fails = [];
  const touchedGradle = native.some(function (s) { return norm(s.path) === GRADLE_REL; });
  if (!touchedGradle) {
    fails.push('改了原生件却没同笔改 ' + GRADLE_REL + ' 的 versionCode：' + native.map(function (s) { return s.path; }).slice(0, 5).join('、'));
  } else if (!nowVer) {
    fails.push('读不到暂存后 ' + GRADLE_REL + ' 的 versionCode');
  } else if (headVer && !(nowVer.code > headVer.code)) {
    fails.push('原生改动未升号：HEAD=' + headVer.code + '，本次=' + nowVer.code + '（须严格大于）');
  }
  return { ok: fails.length === 0, code: fails.length ? 'native-no-bump' : 'native-bumped', fails: fails, native: native.map(function (s) { return s.path; }) };
}

/**
 * B 判：新增套件须进 ci-subset.json。纯函数。
 * @param {Array<{path:string,status:string}>} staged
 * @param {{incloud:string[],localOnly:Array<string|{path:string}>}} subset
 */
function judgeSubset(staged, subset, labels, runnerSrc, contents) {
  const added = (staged || []).filter(function (s) { return String(s.status).charAt(0) === 'A' && SUITE_RE.test(norm(s.path)); });
  if (!added.length) return { ok: true, code: 'no-new-suite', fails: [] };
  const registered = {};
  ((subset && subset.incloud) || []).forEach(function (x) { registered[norm(x)] = 1; });
  /* 2026-11-23：`--add` 写的 localOnly 条目用的是 `file` 键，这里原来只认 `path`
     ⇒ 工具刚登记过、闸仍判「未进 ci-subset」（假红）。与 judgeLedgerConsistency 同口径。 */
  ((subset && subset.localOnly) || []).forEach(function (x) { registered[norm(typeof x === 'string' ? x : (x && (x.path || x.file)))] = 1; });
  const missing = added.filter(function (s) { return !registered[norm(s.path)]; }).map(function (s) { return norm(s.path); });
  /* 2026-11-19 实证：只查了 ci-subset，没查 suite-labels ⇒ 新套件三件缺一件（标签），
     clean 里报「S6-F3 在册无标签」，白等 12 分钟。三件齐才是真的齐。 */
  const noLabel = (labels ? added.filter(function (s) {
    const base = path.basename(norm(s.path)).replace(/\.cjs$/i, '');
    /* 口径统一：运行时标签按套件自报的 s.name 查（local/x），历史裸名也认，
       否则新套件明明打了标签还被判「没打」——2026-11-20 实证。 */
    return !labels[base] && !labels['local/' + base];
  }).map(function (s) { return '新增套件没打标签：' + norm(s.path) + '（regression/suite-labels.json 补 reads/domains/always 之一）'; }) : []);
  /* 2026-11-20：同一族的另一半——只查 ci-subset 不查 run.cjs。
     实证：assert-contract-sync 进了 ci-subset、打了标签，却没写 require 行 ⇒ 孤儿套件 ⇒
     clean pass=459/fail=64 一片连锁红。工具已改成 --add 同笔写注册行；这里再拦一道，
     谁绕过工具手工加，提交时就红，不用等 13 分钟的 clean。
     另：noLabel 原来是算了却没并进 fails 的死变量（标签缺了根本不拦），同笔修掉。 */
  const noRunner = added.filter(function (s) {
    const base = path.basename(norm(s.path)).replace(/\.cjs$/i, '');
    return String(runnerSrc || '').indexOf("require('./local/" + base + ".cjs')") < 0;
  }).map(function (s) {
    return '新增套件没写 run.cjs 注册行：' + norm(s.path) + '（--add 会自动写；手工加须补 require 行，否则是孤儿、clean 才报）';
  });
  /* 2026-11-20：第四道——name 导出。近 3 天 6–7 轮发版红在「套件缺 name 出口」，
     运行时只显示 (unnamed)，所有人都得翻文件找是哪个。提交时静态就能判。
     只判**新增**套件（老套件改了 name 不在这一刀范围，交给套件机 --check）。 */
  let passScopeFails = [];
  try {
    const ps = require('./tenonrail-suite-pass-scope.cjs');
    passScopeFails = (contents ? added.filter(function (st) {
      const p2 = norm(st.path);
      const src = contents[p2];
      if (!src) return false;
      return !ps.diagnosePassScope(src).ok;
    }).map(function (st) {
      return '套件 pass 在 run 外却用 results[]：' + norm(st.path)
        + '（node scripts/tenonrail-suite-machine.cjs --repair '
        + path.basename(norm(st.path)).replace(/\.cjs$/i, '') + '）';
    }) : []);
  } catch (ePs) { passScopeFails = []; }
  const noName = (contents ? added.filter(function (st) {
    const p2 = norm(st.path);
    const base = path.basename(p2).replace(/\.cjs$/i, '');
    const src = contents[p2];
    if (!src) return false;                 /* 读不到内容不判（git show 失败等） */
    return src.indexOf("name: 'local/" + base + "'") < 0
      && src.indexOf('name: "local/' + base + '"') < 0
      && src.indexOf("name: '" + base + "'") < 0
      && src.indexOf('name: "' + base + '"') < 0;
  }).map(function (st) {
    return '新增套件没导出 name：' + norm(st.path)
      + '（module.exports 里写 name: \'local/'
      + path.basename(norm(st.path)).replace(/\.cjs$/i, '')
      + '\'，否则 clean 里只会显示 (unnamed)）';
  }) : []);
  const fails = missing.map(function (p) { return '新增套件未进 ' + SUB_REL + '：' + p + '（--add 登记，或 --local-only --reason 说明不上云）'; })
    .concat(noLabel)
    .concat(noRunner)
    .concat(noName)
    .concat(passScopeFails);
  return {
    ok: fails.length === 0,
    code: fails.length ? 'suite-unregistered' : 'suite-registered',
    /* 2026-11-24：把「缺登记」的原件暴露出来，好让提交路径**机器自愈**（自动 --add），
       而不是只报错等人。 */
    missing: missing,
    fails: fails
  };
}

/* C 判（2026-11-21 夜）：账本自洽。根治「手工改 ci-subset 造双登记、直到发版才红」——
   暂存版里同一件同时进两本账、或 total 与数组和不符，提交时就拒；
   同时核 clean 报告 total 与 incloud 一致（报告该覆盖当前账，不是旧账）。
   只在本次提交动了这两件账时才查，避免把「等重跑的旧报告」变成拦所有人的闸。 */
function judgeLedgerConsistency(subset, clean, opts) {
  const o = opts || {};
  const fails = [];
  if (!subset) return { ok: true, code: 'no-subset', fails: [] };
  const inc = (subset.incloud || []).map(norm).filter(Boolean);
  const loc = (subset.localOnly || []).map(function (x) {
    return norm(typeof x === 'string' ? x : (x && (x.path || x.file)));
  }).filter(Boolean);
  const seen = {};
  inc.forEach(function (p) { if (seen[p]) fails.push('incloud 内重复登记：' + p); seen[p] = 1; });
  loc.forEach(function (p) { if (seen[p]) fails.push('既在 incloud 又在 localOnly：' + p); seen[p] = 1; });
  const sum = inc.length + loc.length;
  if (Number(subset.total) !== sum) {
    fails.push('ci-subset total ' + subset.total + ' ≠ incloud ' + inc.length + ' + localOnly ' + loc.length);
  }
  /* 2026-11-22 修盲区（第二版）：判据锚到**报告自己量的那个 HEAD**，不锚工作树。
     理由（主人 2026-11-22 指出）：发版发的是 HEAD 那个版本；工作树里新增/删除的套件
     对那个版本本来就不存在，所以「报告 total ≠ 工作树 incloud」是应然，不该拦。
     真正该问的是：这份报告与它量过的那棵树自洽吗？
       · clean.head 可取 → 比 `incloudAt(clean.head)`；相等＝自洽（绿），不等＝报告被改坏（红）；
       · clean.head 取不到（老报告）→ 退回原判据，比工作树账，保证不放过真旧报告。
     另给一条提示（不判红）：工作树账与报告账不同时，说明新登记还没被这轮 clean 跑到，
     下次发版前重跑一次即可——这是指路，不是闸。 */
  let note = '';
  if (clean && clean.total != null) {
    const cleanHead = clean.head ? String(clean.head) : '';
    let anchor = null;
    if (cleanHead) anchor = incloudAt(o.root, cleanHead);
    if (anchor != null) {
      if (Number(clean.total) !== anchor) {
        fails.push('clean 报告 total ' + clean.total + ' ≠ 它量的那个 HEAD(' + cleanHead.slice(0, 9) + ') 的 incloud ' + anchor + '（报告与所量之树不自洽）');
      }
      if (anchor !== inc.length) {
        note = '工作树账 ' + inc.length + ' 个套件，与报告所量 HEAD 的 ' + anchor +
          ' 个不同（差 ' + (inc.length - anchor) + '）——新增/删除的套件对本轮发版版本不存在，不拦；下次发版前重跑一次全量 clean 覆盖它即可。';
      }
    } else if (Number(clean.total) !== inc.length) {
      fails.push('clean 报告 total ' + clean.total + ' ≠ incloud ' + inc.length + '（重跑全量再入库）');
    }
  }
  return {
    ok: fails.length === 0,
    code: fails.length ? 'ledger-inconsistent' : 'ledger-consistent',
    fails: fails,
    note: note
  };
}

/** 某个 sha 上 ci-subset 的 incloud 条数；取不到返回 null。 */
function incloudAt(root, sha) {
  if (!root || !sha) return null;
  try {
    const r = git(root, ['show', sha + ':' + SUB_REL]);
    if (r.status !== 0) return null;
    const j = JSON.parse(r.out);
    return (j.incloud || []).length;
  } catch (e) {
    return null;
  }
}

function git(root, args) {
  const r = cp.spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  return { status: r.status, out: r.stdout || '', err: r.stderr || '' };
}

function stagedEntries(root) {
  const r = git(root, ['-c', 'core.quotePath=false', 'diff', '--cached', '--name-status', '-z', '--diff-filter=ACMRD']);
  if (r.status !== 0) return [];
  const parts = String(r.out).split('\0').filter(function (s) { return s.length > 0; });
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const st = parts[i].charAt(0);
    if (st === 'R' || st === 'C') { const src = parts[++i]; const dst = parts[++i]; if (dst) out.push({ path: dst, status: st, from: src }); continue; }
    const rel = parts[++i];
    if (rel) out.push({ path: rel, status: st });
  }
  return out;
}

/** 产品暂存面和 HEAD 必须来自同一个根。禁止借机器仓旧副本或借工作树掩盖漏暂存。 */
function gradleTexts(root) {
  const productRoot=require('../../regression/lib/product-root.cjs');
  const owner = productRoot.productGitRoot(root);
  const pinned = productRoot.productGitRef(root);
  const env = {...process.env};
  if (path.relative(root,owner)!=='') {
    for (const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY','GIT_ALTERNATE_OBJECT_DIRECTORIES','GIT_PREFIX']) delete env[k];
  }
  const read = spec => {
    const result=cp.spawnSync('git',['show',spec+':'+GRADLE_REL],{cwd:owner,env,windowsHide:true,encoding:'utf8'});
    return result.status===0 ? result.stdout : null;
  };
  if (pinned) {
    if (!/^[\da-f]{40,64}$/i.test(pinned)) throw Error('冻结产品提交无效');
    const frozen=read(pinned);
    return {now:frozen,head:frozen,owner};
  }
  return {now:read(''), head:read('HEAD'), owner};
}

/* C 断言同步（2026-11-20 · 制度层 3，见 docs/03-参考-鲁班锁-断言与现网同步制度-2026-11-20.md）
   产品件里某段字面被断言硬锁着（登记在 assert-contracts.json）。改了产品，就必须同笔改那条断言，
   或者更新契约表并写清新依据。2026-11-19 一晚四次红全是「产品改了、断言没跟」，
   每次靠人工发现人工补，其中一次还反过来把产品改坏了去迁就错断言（§4.2-764）。 */
const CONTRACT_REL = 'regression/domains/assert-contracts.json';

function judgeAssertSync(staged, contracts) {
  const fails = [];
  const changed = {};
  (staged || []).forEach(function (s) { changed[norm(s.path)] = 1; });
  const tableTouched = !!changed[CONTRACT_REL];
  const rows = (contracts && contracts.contracts) || [];
  rows.forEach(function (r) {
    if (!r || !r.productPath || !r.assertFile) return;
    if (!changed[norm(r.productPath)]) return;
    if (changed[norm(r.assertFile)] || tableTouched) return;
    fails.push('改了 ' + r.productPath + ' 但没同笔改它锁的断言 ' + r.assertFile
      + '（契约字面：' + String(r.literal).slice(0, 60) + '）⇒ 同笔改断言，或在 '
      + CONTRACT_REL + ' 里更新这条契约并写清新依据');
  });
  return { ok: fails.length === 0, code: fails.length ? 'assert-not-synced' : 'assert-synced', fails: fails };
}

function judge(root) {
  const staged = stagedEntries(root);
  // 非原生暂存不需要任何壳号，纯机器提交和隔离单写者仓不依赖产品配置。
  const g = staged.some(item=>NATIVE_RE.test(norm(item.path)))
    ? gradleTexts(root) : {now:null,head:null,owner:root};
  const a = judgeNative(staged, versionOf(g.head), versionOf(g.now));
  if (path.relative(root,g.owner)!=='' && staged.some(item=>NATIVE_RE.test(norm(item.path)))) {
    a.ok=false;
    a.code='wrong-product-root';
    (a.fails ||= []).push('原生改动必须进入所属产品仓的暂存面，拒绝机器仓同名副本');
  }
  /* 2026-11-19 实证：本闸原来只查「动了原生件必须升号」。升了号、但 14 个写死位没一起带齐，
     clean 一次性出 12 条红（android10-heart／iron-rules／version-lists-single-source／
    native-host-lifecycle… 全是同一个根因）。号一变就把写死位一起核，别等 clean。 */
  const vHead = versionOf(g.head);
  const vNow = versionOf(g.now);
  if (vHead && vNow && (vHead.code !== vNow.code || vHead.name !== vNow.name)) {
    try {
      const sv = require('./tenonrail-shell-version.cjs');
      const errs = (typeof sv.lagErrors === 'function' ? sv.lagErrors(root) : []) || [];
      if (errs.length) {
        a.ok = false;
        a.code = 'shell-lag';
        a.fails = (a.fails || []).concat(errs.map(function (e) {
          return '壳号升了但写死位没带齐：' + String(e)
            + '（跑 node scripts/tenonrail-shell-version.cjs --apply --code ' + vNow.code + ' --name ' + vNow.name + ' 一次带齐）';
        }));
      }
    } catch (e) { /* 壳号零件不可用时不在本闸阻断，由 clean 兜底 */ }
  }
  let subset = null;
  try {
    const raw = git(root, ['show', ':' + SUB_REL]);
    subset = JSON.parse(raw.status === 0 && raw.out ? raw.out : fs.readFileSync(path.join(root, SUB_REL.split('/').join(path.sep)), 'utf8'));
  } catch (e) { subset = null; }
  let labels = null;
  try {
    labels = JSON.parse(fs.readFileSync(path.join(root, 'regression', 'suite-labels.json'), 'utf8'));
  } catch (e) { labels = null; }
  /* 注册行读暂存面那份（没有就退回磁盘），与 ci-subset 同源 */
  let runnerSrc = '';
  try {
    const rawR = git(root, ['show', ':' + RUN_REL]);
    runnerSrc = rawR.status === 0 && rawR.out
      ? rawR.out
      : fs.readFileSync(path.join(root, RUN_REL.split('/').join(path.sep)), 'utf8');
  } catch (eR) { runnerSrc = ''; }
  /* 新增套件的 name 导出：读暂存面那份（与 ci-subset 同源），提交时就判形态 */
  const suiteContents = {};
  (staged || []).forEach(function (st) {
    const p3 = norm(st.path);
    if (String(st.status).charAt(0) !== 'A' || !SUITE_RE.test(p3)) return;
    try {
      const rawS = git(root, ['show', ':' + p3]);
      suiteContents[p3] = rawS.status === 0 && rawS.out ? rawS.out : '';
    } catch (eS) { suiteContents[p3] = ''; }
  });
  const b = subset
    ? judgeSubset(staged, subset, labels, runnerSrc, suiteContents)
    : { ok: true, code: 'subset-unreadable', fails: [] };
  let contracts = null;
  try {
    const rawC = git(root, ['show', ':' + CONTRACT_REL]);
    contracts = JSON.parse(rawC.status === 0 && rawC.out
      ? rawC.out
      : fs.readFileSync(path.join(root, CONTRACT_REL.split('/').join(path.sep)), 'utf8'));
  } catch (e) { contracts = null; }
  const c = contracts
    ? judgeAssertSync(staged, contracts)
    : { ok: true, code: 'contract-table-unreadable', fails: [] };
  let cleanSub = null;
  try {
    const rawCl = git(root, ['show', ':' + CLEAN_REL]);
    cleanSub = JSON.parse(rawCl.status === 0 && rawCl.out
      ? rawCl.out
      : fs.readFileSync(path.join(root, CLEAN_REL.split('/').join(path.sep)), 'utf8'));
  } catch (eCl) { cleanSub = null; }
  const touchedLedger = (staged || []).some(function (s) {
    const p4 = norm(s.path);
    return p4 === SUB_REL || p4 === CLEAN_REL;
  });
  const d = touchedLedger
    ? judgeLedgerConsistency(subset, cleanSub, { root: root })
    : { ok: true, code: 'ledger-untouched', fails: [] };
  /* 第五件（2026-11-25 实测事故）：清单/派生表自洽——坏 JSON、过期路径、漏登记的表都不许提交。
     另一窗把 `red-prevention-classes.json` 写出尾逗号，坏 JSON 让所有防红类读成 0，
     clean 里 coverage/audit 一起红，却是到发版才发现。这里把它提前到提交门口。 */
  let registry = { ok: true, code: 'registry-unchecked', fails: [] };
  try {
    /* e2e 夹具在**临时仓库**里跑提交（root ≠ 真仓）：清单/派生表检查只能对真仓做，
       否则真仓一时的红会让 e2e 全红（实测 single-writer 的 e2e-holder/docs-only/draft-seeded）。 */
    /* e2e 夹具（单写者套件把整树拷进临时目录）显式用 TENONRAIL_NEAR_GATE_REGISTRY=0 关掉本项：
       它们不模拟真实清单，跑只会红。真仓提交永不设这个变量。 */
    if (String(process.env.TENONRAIL_NEAR_GATE_REGISTRY || '') !== '0' && path.resolve(root) === path.resolve(ROOT)) {
      const rr = cp.spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'tenonrail-registry-sync.cjs'), '--check'], {
        cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
      });
      if (rr.status !== 0) {
        const lines = String(rr.stderr || '').trim().split(/\r?\n/).filter(function (l) { return /^\s+\S/.test(l) || /红：/.test(l); });
        registry = { ok: false, code: 'registry-stale', fails: ['清单/派生表未跟上：' + (lines.slice(1, 4).join('；') || String(rr.stderr || '').slice(0, 160))] };
      }
    }
  } catch (eReg) { /* 工具不在盘时不阻断（由 clean 兜底） */ }
  return { ok: a.ok && b.ok && c.ok && d.ok && registry.ok, native: a, subset: b, assertSync: c, ledger: d, registry: registry, staged: staged };
}

/** 保留旧模块入口，使调用方得到可辨认的拒绝回执。 */
function restore() {
  return {ok:false,reason:'[BLOCKED] 近端闸只检查暂存面。恢复机器件请经中控改机器件，点名路径、候选和原件摘要。'};
}

/* 负向验证一律在临时仓库里造，绝不改真仓库（类型三事故的唯一根治办法）。 */
function selfCheck() {
  const lines = [];
  let ok = true;
  function pass(name, cond) { lines.push((cond ? '[OK] ' : '[FAIL] ') + name); if (!cond) ok = false; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tenonrail-near-'));
  const gradle = function (code) { return 'android {\n    defaultConfig {\n        versionCode ' + code + '\n        versionName "9.9.' + code + '"\n    }\n}\n'; };
  fs.mkdirSync(path.join(dir, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'x'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'regression', 'local'), { recursive: true });
  fs.writeFileSync(path.join(dir, GRADLE_REL.split('/').join(path.sep)), gradle(100));
  fs.writeFileSync(path.join(dir, 'mobile', 'android', 'app', 'src', 'main', 'java', 'com', 'x', 'A.java'), 'class A {}\n');
  fs.writeFileSync(path.join(dir, SUB_REL.split('/').join(path.sep)), JSON.stringify({ total: 1, incloud: ['regression/local/old.cjs'], localOnly: [] }));

  const J = 'mobile/android/app/src/main/java/com/x/A.java';
  const STAGED_NATIVE = [{ path: J, status: 'M' }];
  const STAGED_GRADLE = [{ path: J, status: 'M' }, { path: GRADLE_REL, status: 'M' }];

  pass('A 原生改动 + 未动 gradle ⇒ 红', !judgeNative(STAGED_NATIVE, { code: 100 }, { code: 100 }).ok);
  pass('A 原生改动 + gradle 号没变 ⇒ 红', !judgeNative(STAGED_GRADLE, { code: 100 }, { code: 100 }).ok);
  pass('A 原生改动 + 号降了 ⇒ 红', !judgeNative(STAGED_GRADLE, { code: 100 }, { code: 99 }).ok);
  pass('A 原生改动 + 号升了 ⇒ 绿', judgeNative(STAGED_GRADLE, { code: 100 }, { code: 101 }).ok);
  pass('A 只改非原生件 ⇒ 不判（绿）', judgeNative([{ path: 'content/js/a.js', status: 'M' }], { code: 100 }, { code: 100 }).ok);

  /* 第四件「注册行」：2026-11-20 实证——进了 ci-subset、打了标签、却没写 run.cjs 的
     require 行 ⇒ 孤儿套件 ⇒ clean pass=459/fail=64。下面这些用例都带上 runnerSrc。 */
  const RUNNER_OK = "    require('./local/new.cjs'),";
  pass('B 新增套件未登记 ⇒ 红', !judgeSubset([{ path: 'regression/local/new.cjs', status: 'A' }], { incloud: ['regression/local/old.cjs'], localOnly: [] }, null, RUNNER_OK).ok);
  pass('B 新增套件已进 incloud ⇒ 绿', judgeSubset([{ path: 'regression/local/new.cjs', status: 'A' }], { incloud: ['regression/local/new.cjs'], localOnly: [] }, null, RUNNER_OK).ok);
  pass('B 新增套件已进 localOnly ⇒ 绿', judgeSubset([{ path: 'regression/local/new.cjs', status: 'A' }], { incloud: [], localOnly: [{ path: 'regression/local/new.cjs', reason: 'AVD' }] }, null, RUNNER_OK).ok);
  pass('B 改老套件不是新增 ⇒ 不判（绿）', judgeSubset([{ path: 'regression/local/old.cjs', status: 'M' }], { incloud: [], localOnly: [] }, null, RUNNER_OK).ok);
  /* 2026-11-19 实证：只查 ci-subset 不查 suite-labels，新套件三件缺一件（标签），
     clean 报「在册无标签」白等一轮。这两条把「三件齐」补成真的齐。 */
  pass('B 新增套件登记了但没标签 ⇒ 红', !judgeSubset(
    [{ path: 'regression/local/new.cjs', status: 'A' }],
    { incloud: ['regression/local/new.cjs'], localOnly: [] },
    { old: { always: true } }, RUNNER_OK).ok);
  pass('B 新增套件登记且带标签 ⇒ 绿', judgeSubset(
    [{ path: 'regression/local/new.cjs', status: 'A' }],
    { incloud: ['regression/local/new.cjs'], localOnly: [] },
    { new: { reads: ['regression/local/new.cjs'] } }, RUNNER_OK).ok);
  pass('B 登记了、带标签、但没写注册行 ⇒ 红（孤儿套件在提交时就拦，不用等 clean）', !judgeSubset(
    [{ path: 'regression/local/new.cjs', status: 'A' }],
    { incloud: ['regression/local/new.cjs'], localOnly: [] },
    { new: { always: true } }, '').ok);

  /* 2026-11-20：第四道——name 导出。近 3 天 6–7 轮发版红在「套件缺 name 出口」，
     运行时只显示 (unnamed)。提交时静态就能判，不必等到 clean。 */
  pass('B 新增套件没导出 name ⇒ 红（提交时就拦，不用等 clean 报 unnamed）', !judgeSubset(
    [{ path: 'regression/local/new.cjs', status: 'A' }],
    { incloud: ['regression/local/new.cjs'], localOnly: [] },
    { new: { always: true } }, RUNNER_OK,
    { 'regression/local/new.cjs': 'module.exports = { run }' }).ok);
  pass('B 新增套件导出 name ⇒ 绿', judgeSubset(
    [{ path: 'regression/local/new.cjs', status: 'A' }],
    { incloud: ['regression/local/new.cjs'], localOnly: [] },
    { new: { always: true } }, RUNNER_OK,
    { 'regression/local/new.cjs': "module.exports = { name: 'local/new', run }" }).ok);

  /* 临时仓库实测拒绝回滚保留工作文件和索引，随后用 Git 恢复本测试夹具。 */
  git(dir, ['init', '-q']);
  git(dir, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A']);
  git(dir, ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'base', '--no-verify']);
  fs.writeFileSync(path.join(dir, J.split('/').join(path.sep)), 'class A { int broken = 1; }\n');
  /* 端到端：真跑一次「读 git 暂存面」的路径。纯函数对只证明判据对，证明不了接得上 git。 */
  git(dir, ['add', '-A']);
  /* 夹具自带双项目登记，验证显式选择在真实多项目环境下仍能得到本次产品目录。 */
  const fixtureRegistry = path.join(dir, '.git', 'near-gate-registry.json');
  fs.writeFileSync(fixtureRegistry, JSON.stringify({ projects: [
    { project: 'fixture', projectHome: dir, takenOver: true },
    { project: 'other', projectHome: ROOT, takenOver: true }
  ] }));
  const keys=['TENONRAIL_PROJECT_HOME','TENONRAIL_SHIP_READ_ROOT','TENONRAIL_CLEAN_VERIFY_ROOT','TENONRAIL_PROJECT','TENONRAIL_PROJECTS_FILE'];
  const saved=keys.map(k=>process.env[k]);
  try {
    process.env.TENONRAIL_PROJECTS_FILE=fixtureRegistry;
    process.env.TENONRAIL_PROJECT='fixture';
    delete process.env.TENONRAIL_SHIP_READ_ROOT;
    delete process.env.TENONRAIL_CLEAN_VERIFY_ROOT;
    process.env.TENONRAIL_PROJECT_HOME=dir;
    const selected=gradleTexts(ROOT);
    pass('机器根同名文件不抢产品暂存与 HEAD', !path.relative(selected.owner,dir)
      && selected.now===git(dir,['show',':'+GRADLE_REL]).out && selected.head===git(dir,['show','HEAD:'+GRADLE_REL]).out);
    const missing=path.join(dir,'empty-project');
    fs.mkdirSync(missing);
    process.env.TENONRAIL_PROJECT_HOME=missing;
    pass('独立夹具不回落到其他产品', !path.relative(gradleTexts(dir).owner,dir));
  } finally {
    keys.forEach((k,i)=>{ if (saved[i]===undefined) delete process.env[k]; else process.env[k]=saved[i]; });
  }
  const e2eRed = judge(dir);
  pass('端到端：暂存面原生改动未升号 ⇒ 红', e2eRed.ok === false && e2eRed.native.ok === false);
  const java=path.join(dir,J.split('/').join(path.sep));
  const before=fs.readFileSync(java);
  const indexBefore=git(dir,['ls-files','--stage','--',J]);
  const rs=restore(dir,[J]);
  pass('--restore 点名也拒绝且不改工作文件和暂存索引',!rs.ok && rs.reason.startsWith('[BLOCKED]')
    && before.equals(fs.readFileSync(java)) && indexBefore.out===git(dir,['ls-files','--stage','--',J]).out);
  pass('--restore 不点名路径 ⇒ 拒',!restore(dir,[]).ok);
  const nativeGit=git(dir,['checkout','HEAD','--',J]);
  pass('端到端：夹具用 Git 恢复后，近端闸复查通过',nativeGit.status===0 && judge(dir).ok);
  fs.rmSync(dir, { recursive: true, force: true });
  /* C 断言同步（2026-11-20 新增）：改了契约锁的产品件必须同笔改断言或改契约表 */
  const C_TABLE = { contracts: [{ productPath: 'content/js/p.js', assertFile: 'regression/local/a.cjs', literal: 'x' }] };
  pass('C 改了契约产品件、没改断言 ⇒ 红',
    !judgeAssertSync([{ path: 'content/js/p.js', status: 'M' }], C_TABLE).ok);
  pass('C 同笔改了断言 ⇒ 绿',
    judgeAssertSync([{ path: 'content/js/p.js', status: 'M' }, { path: 'regression/local/a.cjs', status: 'M' }], C_TABLE).ok);
  pass('C 同笔改契约表也算同步 ⇒ 绿',
    judgeAssertSync([{ path: 'content/js/p.js', status: 'M' }, { path: CONTRACT_REL, status: 'M' }], C_TABLE).ok);
  pass('C 没碰契约产品件 ⇒ 不判（绿）',
    judgeAssertSync([{ path: 'content/js/other.js', status: 'M' }], C_TABLE).ok);

  /* D 判（2026-11-21 夜）：账本自洽——双登记 / total / 报告 total 与 incloud */
  pass('D 双登记 ⇒ 红', !judgeLedgerConsistency({
    total: 2, incloud: ['regression/local/a.cjs'],
    localOnly: [{ file: 'regression/local/a.cjs', reason: 'x' }],
  }, null).ok);
  pass('D total 与数组和不符 ⇒ 红', !judgeLedgerConsistency({
    total: 9, incloud: ['regression/local/a.cjs'], localOnly: [],
  }, null).ok);
  pass('D 自洽 ⇒ 绿', judgeLedgerConsistency({
    total: 1, incloud: ['regression/local/a.cjs'], localOnly: [],
  }, { total: 1 }).ok);
  pass('D 报告 total 与 incloud 不符 ⇒ 红', !judgeLedgerConsistency({
    total: 1, incloud: ['regression/local/a.cjs'], localOnly: [],
  }, { total: 2 }).ok);

  return { ok: ok, lines: lines };
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.some(arg=>/^--restore(?:=|$)/.test(arg))) {
    console.error(restore().reason);
    return 7;
  }
  const rootArg = argv.filter(function (a) { return a.indexOf('--root=') === 0; })[0];
  const root = rootArg ? path.resolve(rootArg.slice('--root='.length)) : ROOT;
  if (argv.indexOf('--self-check') >= 0) {
    const r = selfCheck();
    r.lines.forEach(function (l) { console.log(l); });
    return r.ok ? 0 : 1;
  }
  const v = judge(root);
  v.native.fails.concat(v.subset.fails).forEach(function (f) { console.error('[近端闸] ' + f); });
  if (v.ok) console.log('[近端闸] 通过（原生升号 ' + v.native.code + '、套件登记 ' + v.subset.code + '）');
  return v.ok ? 0 : 1;
}

module.exports = {
  GRADLE_REL: GRADLE_REL,
  NATIVE_RE: NATIVE_RE,
  SUITE_RE: SUITE_RE,
  SUB_REL: SUB_REL,
  versionOf: versionOf, gradleTexts,
  judgeNative: judgeNative,
  judgeSubset: judgeSubset,
  judgeAssertSync: judgeAssertSync,
  judgeLedgerConsistency: judgeLedgerConsistency,
  CONTRACT_REL: CONTRACT_REL,
  judge: judge,
  restore: restore,
  selfCheck: selfCheck
};

if (require.main === module) process.exit(main());
